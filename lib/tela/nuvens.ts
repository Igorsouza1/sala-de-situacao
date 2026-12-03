// As nuvens da tela, pelo satélite GOES-East (infravermelho, a cada 10 minutos, de dia e de noite), servido de graça e sem chave
// pela NASA (GIBS). Puro, para o teste e para o worker que desenha (components/tela/nuvens.worker.ts):
//
// 1) a cor de cada ponto da imagem volta a ser a temperatura do topo da nuvem, pela paleta oficial (paleta-ir.ts);
// 2) os ladrilhos que cobrem o município e o entorno viram UM campo de temperatura (cada ponto tem ~2,3 km aqui);
// 3) o campo é ampliado com uma curva suave (não em blocos), ganha textura fina e o sombreado do relevo do topo, e vira nuvem:
//    branca e opaca quando alta e fria, leve quando baixa, transparente no chão;
// 4) onde o topo é frio o bastante para chover, a nuvem ganha a cor da chuva provável: azul do claro ao cheio, e o vermelho do
//    crítico só para a tempestade. A mesma régua de cor dos círculos das estações (mais chuva, mais azul);
// 5) a leitura em palavras: chove dentro do município? onde? há nuvem de chuva por perto, vindo para cá?
//
// A lógica da cor e do desenho veio de gerar_nuvens_bonito.py (ANA-BAP), conferida sobre os ladrilhos de 03/12/2026.
// Não há radar cobrindo Bonito: a chuva aqui é ESTIMADA pelo topo da nuvem (limiar de −38 °C do GOES Precipitation Index;
// faixas do Auto-Estimator da NOAA). Pode marcar chuva sob a "bigorna" fria de uma tempestade e não pega a chuva fraca de
// nuvem baixa: por isso a tela diz "provável" e as estações confirmam no chão.
import type { Geometry } from "geojson"
import type { Bbox } from "./boletim"
import { distanciaKm, pontoDentro } from "./geo"
import { PALETA_IR } from "./paleta-ir"

// ── A fonte ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** o infravermelho do GOES na GIBS existe até o zoom 6 (~2,3 km por ponto na latitude de Bonito) */
export const ZOOM_NATIVO = 6
/** uma imagem nova a cada 10 minutos; ela chega à GIBS com uns 30 minutos de atraso */
export const PASSO_MIN = 10
const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default/"

export function urlLadrilho(quando: Date, x: number, y: number): string {
  return `${GIBS}${quando.toISOString().slice(0, 16)}:00Z/GoogleMapsCompatible_Level6/${ZOOM_NATIVO}/${y}/${x}.png`
}

/** o horário de imagem (múltiplo de 10 minutos) que vem antes de `agora` */
export function horarioAnterior(agora: Date, passos = 0): Date {
  const t = Math.floor(agora.getTime() / (PASSO_MIN * 60_000)) * PASSO_MIN * 60_000
  return new Date(t - passos * PASSO_MIN * 60_000)
}

// ── 1) A cor volta a ser temperatura ──────────────────────────────────────────────────────────────────────────────────

const ehCinza = (r: number, g: number, b: number) => Math.abs(r - g) < 8 && Math.abs(g - b) < 8 && Math.abs(r - b) < 8

// A imagem vem suavizada: na borda das nuvens há cores misturadas (cinza + ciano). Por isso a cor é projetada no CAMINHO da
// paleta (o segmento entre duas cores vizinhas), e não na cor isolada mais próxima, que mandava essas bordas para −81 °C.
// A paleta usa cinza em dois trechos: chão e nuvem baixa (−19 a +56 °C) e topo de tempestade (−80 a −70 °C). O trecho cinza frio
// fica fora da projeção (senão o cinza esverdeado de borda virava tempestade) e só entra pela regra dos vizinhos (campoTemperatura).
const SEGMENTOS = (() => {
  const s: { a: readonly number[]; ab: [number, number, number]; l2: number; ta: number; tb: number }[] = []
  for (let i = 0; i < PALETA_IR.length - 1; i++) {
    const a = PALETA_IR[i]
    const b = PALETA_IR[i + 1]
    if (ehCinza(a[0], a[1], a[2]) && ehCinza(b[0], b[1], b[2]) && a[3] < -60) continue
    const ab: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    s.push({ a, ab, l2: ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1, ta: a[3], tb: b[3] })
  }
  return s
})()

const memoriaCor = new Map<number, number>()

/** a temperatura do topo da nuvem (°C) que a cor representa */
export function temperaturaDaCor(r: number, g: number, b: number): number {
  if (ehCinza(r, g, b)) {
    // a rampa quente da paleta: cinza 197 é −18,85 °C, quase preto (3) é +56,15 °C; o branco puro é o mais frio da paleta
    const v = (r + g + b) / 3
    return v > 212 ? -85 : -18.85 + ((197 - v) * 75) / 194
  }
  const chave = (r << 16) | (g << 8) | b
  const guardada = memoriaCor.get(chave)
  if (guardada !== undefined) return guardada
  let melhor = Infinity
  let t = 0
  for (const s of SEGMENTOS) {
    const dr = r - s.a[0]
    const dg = g - s.a[1]
    const db = b - s.a[2]
    const u = Math.max(0, Math.min(1, (dr * s.ab[0] + dg * s.ab[1] + db * s.ab[2]) / s.l2))
    const d = (dr - u * s.ab[0]) ** 2 + (dg - u * s.ab[1]) ** 2 + (db - u * s.ab[2]) ** 2
    if (d < melhor) {
      melhor = d
      t = s.ta + u * (s.tb - s.ta)
    }
  }
  memoriaCor.set(chave, t)
  return t
}

/** o céu limpo: o que fica fora do disco do satélite (ou sem dado) vira chão quente, sem nuvem */
const CEU_LIMPO = 30

/** os pixels RGBA de um ladrilho 256 x 256 viram a temperatura do topo da nuvem (°C) */
export function campoTemperatura(px: ArrayLike<number>): Float32Array {
  const W = 256
  const N = W * W
  const T = new Float32Array(N)
  const cinza = new Uint8Array(N)
  const vazio = new Uint8Array(N)
  for (let i = 0; i < N; i++) {
    const r = px[4 * i]
    const g = px[4 * i + 1]
    const b = px[4 * i + 2]
    if (px[4 * i + 3] < 10) {
      vazio[i] = 1
      T[i] = CEU_LIMPO
      continue
    }
    cinza[i] = ehCinza(r, g, b) ? 1 : 0
    T[i] = temperaturaDaCor(r, g, b)
  }
  // o cinza é quente, a não ser que tenha um vizinho colorido de topo abaixo de −60 °C a até 2 pontos: aí é o miolo cinza de
  // uma tempestade
  const original = T.slice()
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      if (!cinza[i] || vazio[i] || original[i] < -60) continue
      busca: for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const yy = y + dy
          const xx = x + dx
          if (yy < 0 || xx < 0 || yy >= W || xx >= W) continue
          const j = yy * W + xx
          if (!cinza[j] && !vazio[j] && original[j] < -60) {
            T[i] = -75
            break busca
          }
        }
      }
    }
  }
  return T
}

// ── 2) A área e o campo ───────────────────────────────────────────────────────────────────────────────────────────────

const RAD = Math.PI / 180

/** lon, lat → pixel global (Web Mercator, ladrilho de 256) no zoom z */
export function paraPixel(lon: number, lat: number, z: number): [number, number] {
  const n = 256 * 2 ** z
  const s = Math.sin(lat * RAD)
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]
}

/** pixel global → lon, lat */
export function doPixel(x: number, y: number, z: number): [number, number] {
  const n = 256 * 2 ** z
  return [(x / n) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD]
}

export interface AreaNuvens {
  /** o canto de cima à esquerda, em pixels globais do zoom nativo */
  x0: number
  y0: number
  largura: number
  altura: number
  /** os ladrilhos [x, y] que cobrem a área */
  ladrilhos: [number, number][]
  /** os cantos da imagem para o MapLibre: cima-esquerda, cima-direita, baixo-direita, baixo-esquerda */
  cantos: [[number, number], [number, number], [number, number], [number, number]]
}

/**
 * A área que a imagem cobre: o município com folga em volta (por padrão uns 85 km), para que a nuvem que vem chegando já
 * apareça e o mapa não termine a nuvem na borda do que se vê.
 */
export function areaDasNuvens(bbox: Bbox, folgaGraus = 0.8): AreaNuvens {
  const [xa, ya] = paraPixel(bbox[0] - folgaGraus, Math.min(85, bbox[3] + folgaGraus), ZOOM_NATIVO)
  const [xb, yb] = paraPixel(bbox[2] + folgaGraus, Math.max(-85, bbox[1] - folgaGraus), ZOOM_NATIVO)
  const x0 = Math.floor(xa)
  const y0 = Math.floor(ya)
  const x1 = Math.ceil(xb)
  const y1 = Math.ceil(yb)
  const ladrilhos: [number, number][] = []
  for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y1 - 1) / 256); ty++) {
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x1 - 1) / 256); tx++) ladrilhos.push([tx, ty])
  }
  return {
    x0,
    y0,
    largura: x1 - x0,
    altura: y1 - y0,
    ladrilhos,
    cantos: [doPixel(x0, y0, ZOOM_NATIVO), doPixel(x1, y0, ZOOM_NATIVO), doPixel(x1, y1, ZOOM_NATIVO), doPixel(x0, y1, ZOOM_NATIVO)],
  }
}

/** junta os ladrilhos (já em temperatura) num campo só, do tamanho da área; null se faltar algum */
export function montarCampo(area: AreaNuvens, ladrilho: (x: number, y: number) => Float32Array | null | undefined): Float32Array | null {
  const { x0, y0, largura: W, altura: H } = area
  const campo = new Float32Array(W * H)
  for (const [tx, ty] of area.ladrilhos) {
    const T = ladrilho(tx, ty)
    if (!T) return null
    const xi = Math.max(x0, tx * 256)
    const xf = Math.min(x0 + W, tx * 256 + 256)
    const yi = Math.max(y0, ty * 256)
    const yf = Math.min(y0 + H, ty * 256 + 256)
    for (let gy = yi; gy < yf; gy++) {
      for (let gx = xi; gx < xf; gx++) campo[(gy - y0) * W + (gx - x0)] = T[(gy - ty * 256) * 256 + (gx - tx * 256)]
    }
  }
  return mediana3(campo, W, H)
}

/** mediana 3 x 3: tira o ponto isolado lido como quente no meio da nuvem (de perto, virava um furo escuro) */
function mediana3(T: Float32Array, W: number, H: number): Float32Array {
  const S = new Float32Array(T.length)
  const v = new Float32Array(9)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let k = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) v[k++] = T[Math.max(0, Math.min(H - 1, y + dy)) * W + Math.max(0, Math.min(W - 1, x + dx))]
      }
      v.sort()
      S[y * W + x] = v[4]
    }
  }
  return S
}

// ── 3 e 4) O desenho ──────────────────────────────────────────────────────────────────────────────────────────────────

export type Rgb = [number, number, number]

/** as cores do produto que a chuva usa (o worker não lê CSS: quem chama lê os tokens e manda em rgb) */
export interface CoresNuvens {
  /** --color-water */
  agua: Rgb
  /** --color-crit */
  crit: Rgb
  /** --color-card (o branco) */
  card: Rgb
  /** --color-foreground (o grafite) */
  grafite: Rgb
}

const entre0e1 = (x: number) => Math.max(0, Math.min(1, x))
const suave = (x: number) => {
  const t = entre0e1(x)
  return t * t * (3 - 2 * t)
}
const misturar = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]

/** as faixas da chuva provável pelo topo da nuvem (°C): a partir daqui, a classe vale */
export const LIMIAR_CHUVA = { fraca: -38, moderada: -50, forte: -60, tempestade: -70 } as const
export type ClasseChuva = keyof typeof LIMIAR_CHUVA
const CLASSES: ClasseChuva[] = ["fraca", "moderada", "forte", "tempestade"]

export function classeChuva(t: number): ClasseChuva | null {
  if (t <= LIMIAR_CHUVA.tempestade) return "tempestade"
  if (t <= LIMIAR_CHUVA.forte) return "forte"
  if (t <= LIMIAR_CHUVA.moderada) return "moderada"
  if (t <= LIMIAR_CHUVA.fraca) return "fraca"
  return null
}

/** a rampa da chuva: do azul claro ao azul cheio, um azul fundo e o vermelho só na tempestade */
export function rampaDaChuva(c: CoresNuvens): { t: number; cor: Rgb }[] {
  return [
    { t: LIMIAR_CHUVA.fraca, cor: misturar(c.card, c.agua, 0.4) },
    { t: LIMIAR_CHUVA.moderada, cor: misturar(c.card, c.agua, 0.72) },
    { t: LIMIAR_CHUVA.forte, cor: c.agua },
    { t: -66, cor: misturar(c.agua, c.grafite, 0.35) },
    { t: LIMIAR_CHUVA.tempestade, cor: c.crit },
  ]
}

/** a cor da chuva no topo t, e quanto ela cobre a nuvem (0 = nuvem sem chuva) */
function corDaChuva(t: number, rampa: { t: number; cor: Rgb }[]): [number, number, number, number] {
  let cor = rampa[0].cor
  for (let i = 1; i < rampa.length; i++) {
    // a troca de faixa acontece em 2 °C: faixas nítidas, sem degrau duro
    const w = suave((rampa[i].t + 1 - t) / 2)
    if (w <= 0) break
    cor = misturar(cor, rampa[i].cor, w)
  }
  return [cor[0], cor[1], cor[2], 0.85 * suave((-36 - t) / 4)]
}

// a textura de nuvem: ruído em coordenadas do mundo (unidade = ponto do satélite), igual em todas as imagens
function hash(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function ruido(x: number, y: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const sy = fy * fy * (3 - 2 * fy)
  const a = hash(x0, y0)
  const b = hash(x0 + 1, y0)
  const c = hash(x0, y0 + 1)
  const d = hash(x0 + 1, y0 + 1)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}
const fbm = (x: number, y: number) => 0.5 * ruido(x / 2, y / 2) + 0.3 * ruido(x + 31.7, y + 11.3) + 0.2 * ruido(x * 2 + 17.3, y * 2 + 5.1) - 0.5

/** Catmull-Rom: a curva suave que passa pelos pontos do satélite */
function pesos(t: number): [number, number, number, number] {
  const t2 = t * t
  const t3 = t2 * t
  return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2]
}
function eixo(n: number, f: number, max: number): { idx: Int32Array; pes: Float32Array } {
  const idx = new Int32Array(n * 4)
  const pes = new Float32Array(n * 4)
  for (let o = 0; o < n; o++) {
    const s = (o + 0.5) / f - 0.5
    const i0 = Math.floor(s)
    const w = pesos(s - i0)
    for (let k = 0; k < 4; k++) {
      idx[o * 4 + k] = Math.max(0, Math.min(max - 1, i0 - 1 + k))
      pes[o * 4 + k] = w[k]
    }
  }
  return { idx, pes }
}

/** quanto a nuvem sem chuva aparece: o mapa embaixo continua legível, e a nuvem de chuva salta aos olhos */
const NUVEM_SEM_CHUVA = 0.5

/** de quanto a imagem é ampliada: o lado maior fica perto de `lado` pontos (a TV mostra o município com uns 800) */
export function ampliacao(area: AreaNuvens, lado = 768): number {
  return Math.max(2, Math.min(12, Math.round(lado / Math.max(area.largura, area.altura))))
}

/**
 * O campo de temperatura vira a imagem das nuvens, RGBA, `f` vezes maior que a área. A borda da imagem se apaga aos poucos: a
 * nuvem não termina numa reta se o mapa mostrar além da área.
 */
export function desenharNuvens(campo: Float32Array, area: AreaNuvens, f: number, cores: CoresNuvens): Uint8ClampedArray {
  const W = area.largura
  const H = area.altura
  const OW = W * f
  const OH = H * f
  const ex = eixo(OW, f, W)
  const ey = eixo(OH, f, H)
  // a temperatura interpolada na resolução da imagem
  const TT = new Float32Array(OW * OH)
  for (let oy = 0; oy < OH; oy++) {
    for (let ox = 0; ox < OW; ox++) {
      let s = 0
      for (let j = 0; j < 4; j++) {
        const linha = ey.idx[oy * 4 + j] * W
        const wy = ey.pes[oy * 4 + j]
        for (let k = 0; k < 4; k++) s += wy * ex.pes[ox * 4 + k] * campo[linha + ex.idx[ox * 4 + k]]
      }
      TT[oy * OW + ox] = s
    }
  }
  const rampa = rampaDaChuva(cores)
  const px = new Uint8ClampedArray(OW * OH * 4)
  const borda = 0.06 * Math.min(OW, OH)
  for (let oy = 0; oy < OH; oy++) {
    for (let ox = 0; ox < OW; ox++) {
      const m = oy * OW + ox
      const t = TT[m]
      const n = fbm(area.x0 + (ox + 0.5) / f, area.y0 + (oy + 0.5) / f)
      // ±6 °C de textura: a borda fica rendada, o miolo intacto
      const te = t + n * 12
      const s = entre0e1((12 - te) / 42)
      let alfa = s * s * (3 - 2 * s) * entre0e1(1 + 0.4 * n)
      if (alfa < 0.01) continue
      alfa *= suave(Math.min(ox, OW - 1 - ox, oy, OH - 1 - oy) / borda)
      // o topo mais frio é o mais alto: a luz vem do noroeste e o lado de lá fica na sombra
      const esq = TT[oy * OW + Math.max(0, ox - 1)]
      const dir = TT[oy * OW + Math.min(OW - 1, ox + 1)]
      const cima = TT[Math.max(0, oy - 1) * OW + ox]
      const baixo = TT[Math.min(OH - 1, oy + 1) * OW + ox]
      const luz = Math.tanh((-(dir - esq) / 2 - (baixo - cima) / 2) * f * 0.06)
      const v = (208 + 47 * entre0e1(-te / 50)) * (1 + 0.24 * luz + 0.16 * n)
      let r = v
      let g = v
      let b = v
      // a nuvem sem chuva fica meio apagada (num dia encoberto ela cobriria o mapa inteiro de branco); a de chuva vem cheia
      let veu = NUVEM_SEM_CHUVA
      if (t < -36) {
        const [cr, cg, cb, k] = corDaChuva(t, rampa)
        const sombra = 1 + 0.15 * luz + 0.08 * n
        r = r * (1 - k) + cr * sombra * k
        g = g * (1 - k) + cg * sombra * k
        b = b * (1 - k) + cb * sombra * k
        veu += (1 - NUVEM_SEM_CHUVA) * (k / 0.85)
      }
      alfa *= veu
      const i = 4 * m
      px[i] = r
      px[i + 1] = g
      px[i + 2] = b
      px[i + 3] = 255 * alfa
    }
  }
  return px
}

// ── 5) A leitura em palavras ──────────────────────────────────────────────────────────────────────────────────────────

/** quantos pontos do satélite (cada um ~5 km²) fazem uma classe valer: um ponto frio sozinho não é tempestade */
const MIN_PONTOS = 3
/** a chuva "no meio do município": o miolo dela fica a menos disso do centro */
const MEIO_KM = 10
/** a nuvem de fora que conta é a que está a até isso da mais perto (a de 80 km não descreve a que vem chegando) */
const FAIXA_KM = 40
/** quanto a nuvem de chuva precisa andar em uma hora para a tela dizer que vem vindo (ou que vai embora) */
const ANDOU_KM = 10

export type Rumo = "norte" | "nordeste" | "leste" | "sudeste" | "sul" | "sudoeste" | "oeste" | "noroeste"
const RUMOS: Rumo[] = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"]

/** o rumo de `b` visto de `a` */
export function rumo(a: [number, number], b: [number, number]): Rumo {
  const dx = (b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD)
  const dy = b[1] - a[1]
  const graus = (Math.atan2(dx, dy) / RAD + 360) % 360
  return RUMOS[Math.round(graus / 45) % 8]
}

export interface LeituraNuvens {
  /** a chuva provável dentro do município: a classe mais forte que cobre pelo menos alguns pontos, quanto dele e onde */
  dentro: { classe: ClasseChuva; fracao: number; onde: Rumo | "todo" | "meio" } | null
  /** a nuvem de chuva mais perto, fora do município: a classe, de que lado e a que distância do centro */
  fora: { classe: ClasseChuva; rumo: Rumo; distanciaKm: number } | null
  /** as classes que aparecem na imagem (a legenda mostra só o que está desenhado) */
  classes: ClasseChuva[]
}

/** quais pontos da área caem dentro do município (o mesmo para todas as imagens: calcula uma vez) */
export function mascaraDoMunicipio(area: AreaNuvens, contorno: Geometry | null): Uint8Array {
  const m = new Uint8Array(area.largura * area.altura)
  if (!contorno) return m
  for (let j = 0; j < area.altura; j++) {
    for (let i = 0; i < area.largura; i++) {
      if (pontoDentro(doPixel(area.x0 + i + 0.5, area.y0 + j + 0.5, ZOOM_NATIVO), contorno)) m[j * area.largura + i] = 1
    }
  }
  return m
}

/** a classe mais forte que tem pelo menos MIN_PONTOS pontos dela ou de uma mais forte */
function classeQueVale(contagem: Record<ClasseChuva, number>): ClasseChuva | null {
  let acumulado = 0
  for (let i = CLASSES.length - 1; i >= 0; i--) {
    acumulado += contagem[CLASSES[i]]
    if (acumulado >= MIN_PONTOS) return CLASSES[i]
  }
  return null
}

const zerada = (): Record<ClasseChuva, number> => ({ fraca: 0, moderada: 0, forte: 0, tempestade: 0 })

export function lerNuvens(campo: Float32Array, area: AreaNuvens, mascara: Uint8Array, centro: [number, number]): LeituraNuvens {
  const W = area.largura
  const H = area.altura
  const lons = Array.from({ length: W }, (_, i) => doPixel(area.x0 + i + 0.5, area.y0, ZOOM_NATIVO)[0])
  const lats = Array.from({ length: H }, (_, j) => doPixel(area.x0, area.y0 + j + 0.5, ZOOM_NATIVO)[1])
  const naArea = zerada()
  const dentro = zerada()
  let somaLon = 0
  let somaLat = 0
  let nDentro = 0
  let nMunicipio = 0
  const fora: { p: [number, number]; d: number; c: ClasseChuva }[] = []
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i
      if (mascara[k]) nMunicipio++
      const c = classeChuva(campo[k])
      if (!c) continue
      naArea[c]++
      const p: [number, number] = [lons[i], lats[j]]
      if (mascara[k]) {
        dentro[c]++
        somaLon += p[0]
        somaLat += p[1]
        nDentro++
      } else {
        fora.push({ p, d: distanciaKm(centro, p), c })
      }
    }
  }

  let leituraDentro: LeituraNuvens["dentro"] = null
  const classeDentro = classeQueVale(dentro)
  if (classeDentro && nMunicipio > 0) {
    const fracao = nDentro / nMunicipio
    const miolo: [number, number] = [somaLon / nDentro, somaLat / nDentro]
    const onde = fracao >= 0.5 ? "todo" : distanciaKm(centro, miolo) < MEIO_KM ? "meio" : rumo(centro, miolo)
    leituraDentro = { classe: classeDentro, fracao, onde }
  }

  let leituraFora: LeituraNuvens["fora"] = null
  if (fora.length >= MIN_PONTOS) {
    fora.sort((a, b) => a.d - b.d)
    // a distância é a do 3º ponto mais perto (um ponto frio sozinho não puxa a conta); o lado é o do miolo dos mais perto
    const distancia = fora[MIN_PONTOS - 1].d
    const perto = fora.slice(0, 8)
    const miolo: [number, number] = [perto.reduce((s, x) => s + x.p[0], 0) / perto.length, perto.reduce((s, x) => s + x.p[1], 0) / perto.length]
    const naFaixa = zerada()
    for (const x of fora) if (x.d <= distancia + FAIXA_KM) naFaixa[x.c]++
    leituraFora = { classe: classeQueVale(naFaixa) ?? "fraca", rumo: rumo(centro, miolo), distanciaKm: Math.round(distancia) }
  }

  return {
    dentro: leituraDentro,
    fora: leituraFora,
    classes: CLASSES.filter((c) => naArea[c] >= MIN_PONTOS),
  }
}

/** os rumos vizinhos (norte e nordeste) contam como o mesmo lado */
const mesmoLado = (a: Rumo, b: Rumo) => {
  const d = Math.abs(RUMOS.indexOf(a) - RUMOS.indexOf(b))
  return Math.min(d, 8 - d) <= 1
}

/**
 * A nuvem de chuva de fora está chegando ou indo embora? `leituras` vem da mais velha para a mais nova, uma a cada `passoMin`
 * minutos. Só vale a MESMA nuvem: anda-se para trás (até uma hora) enquanto ela continua do mesmo lado (com a imagem anterior, a
 * mais perto pode ser outra, do outro lado, e a conta diria "vindo" sem nada vir); precisa de pelo menos meia hora assim, e de ter
 * andado ANDOU_KM.
 */
export function tendencia(leituras: (LeituraNuvens | null | undefined)[], passoMin: number = PASSO_MIN): "chegando" | "indo" | null {
  const agora = leituras[leituras.length - 1]?.fora
  if (!agora) return null
  const maxPassos = Math.floor(60 / passoMin)
  const minPassos = Math.ceil(30 / passoMin)
  let antes = agora
  let passos = 0
  for (let i = leituras.length - 2; i >= 0 && passos < maxPassos; i--) {
    const f = leituras[i]?.fora
    if (!f || !mesmoLado(f.rumo, agora.rumo)) break
    antes = f
    passos++
  }
  if (passos < minPassos) return null
  const andou = agora.distanciaKm - antes.distanciaKm
  if (andou <= -ANDOU_KM) return "chegando"
  if (andou >= ANDOU_KM) return "indo"
  return null
}

const PARA_O: Record<Rumo, string> = {
  norte: "ao norte",
  nordeste: "a nordeste",
  leste: "a leste",
  sudeste: "a sudeste",
  sul: "ao sul",
  sudoeste: "a sudoeste",
  oeste: "a oeste",
  noroeste: "a noroeste",
}

export type TomNuvens = "ok" | "atencao" | "crit"

/** o que o satélite diz, numa frase: chove no município (e onde)? senão, há nuvem de chuva por perto, e ela vem vindo? */
export function fraseDoSatelite(l: LeituraNuvens, vindo: "chegando" | "indo" | null = null): { tom: TomNuvens; frase: string } {
  if (l.dentro) {
    const onde = l.dentro.onde === "todo" ? "em boa parte do município" : l.dentro.onde === "meio" ? "no meio do município" : `no ${l.dentro.onde} do município`
    if (l.dentro.classe === "tempestade") return { tom: "crit", frase: `Nuvem de tempestade ${onde}` }
    if (l.dentro.classe === "forte") return { tom: "atencao", frase: `Chuva forte provável ${onde}` }
    return { tom: "ok", frase: `Chuva provável ${onde}` }
  }
  if (l.fora) {
    const lado = `${PARA_O[l.fora.rumo]} do município`
    const grave = l.fora.classe === "forte" || l.fora.classe === "tempestade"
    const oQue = l.fora.classe === "tempestade" ? "Nuvem de tempestade" : l.fora.classe === "forte" ? "Nuvem de chuva forte" : "Nuvem de chuva"
    const movimento = vindo === "chegando" ? ", vindo para cá" : vindo === "indo" ? ", indo embora" : ""
    return { tom: vindo === "chegando" && grave ? "atencao" : "ok", frase: `${oQue} ${lado}${movimento}` }
  }
  return { tom: "ok", frase: "Sem nuvem de chuva por perto" }
}
