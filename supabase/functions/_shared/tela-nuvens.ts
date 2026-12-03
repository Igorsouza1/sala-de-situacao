// As nuvens da tela, pelo satélite GOES-East (infravermelho, a cada 10 minutos, de dia e de noite), servido de graça e sem chave
// pela NASA (GIBS). Puro e sem dependência: roda na Edge Function tela-nuvens-sync (Deno, que desenha as imagens e lê a chuva,
// para a TV só mostrar) e no teste do app (Jest). A TV não importa nada daqui além dos tipos.
//
// 1) a cor de cada ponto da imagem volta a ser a temperatura do topo da nuvem, pela paleta oficial (PALETA_IR);
// 2) os ladrilhos que cobrem o município e o entorno viram UM campo de temperatura (cada ponto tem ~2,3 km aqui);
// 3) o campo é ampliado com uma curva suave (não em blocos), ganha textura fina e o sombreado do relevo do topo, e vira nuvem:
//    branca e opaca quando alta e fria, leve quando baixa, transparente no chão;
// 4) onde o topo é frio o bastante para chover, a nuvem ganha a cor da chuva provável: azul do claro ao cheio, e o vermelho do
//    crítico só para a tempestade. A mesma régua de cor dos círculos das estações (mais chuva, mais azul);
// 5) a leitura em palavras: chove dentro do município? onde? há nuvem de chuva por perto?
//
// A lógica da cor e do desenho veio de gerar_nuvens_bonito.py (ANA-BAP), conferida sobre os ladrilhos de 03/12/2026.
// Não há radar cobrindo Bonito: a chuva aqui é ESTIMADA pelo topo da nuvem (limiar de −38 °C do GOES Precipitation Index;
// faixas do Auto-Estimator da NOAA). Pode marcar chuva sob a "bigorna" fria de uma tempestade e não pega a chuva fraca de
// nuvem baixa: por isso a tela diz "provável" e as estações confirmam no chão.

/** oeste, sul, leste, norte (graus) */
export type Bbox = [number, number, number, number]
type Posicao = number[]
/** o pedaço do GeoJSON que a máscara do município usa (sem o pacote de tipos, que o Deno não tem) */
export type Geometria =
  | { type: "Polygon"; coordinates: Posicao[][] }
  | { type: "MultiPolygon"; coordinates: Posicao[][][] }
  | { type: "GeometryCollection"; geometries: Geometria[] }

/** as cores do DESIGN.md (app/globals.css): --color-water, --color-crit, --color-card, --color-foreground */
export const CORES_DO_PRODUTO: CoresNuvens = { agua: [42, 125, 166], crit: [200, 67, 26], card: [255, 255, 255], grafite: [24, 26, 25] }

// ── A paleta ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// A paleta oficial da NASA para o infravermelho do GOES (banda 13, "Clean Longwave Infrared Window"): cada cor da imagem e a
// temperatura do topo da nuvem que ela representa, em °C. Aqui a tabela é usada ao contrário: lê a cor e volta à temperatura.
// Gerada de https://gibs.earthdata.nasa.gov/colormaps/v1.3/Clean_Longwave_Infrared_Window_Band.xml em 2026-12-03, da mais fria
// para a mais quente. Se a NASA mudar a paleta, as nuvens saem erradas: gere de novo.
export const PALETA_IR: readonly (readonly [number, number, number, number])[] = [
  [255, 255, 255, -91.6], [127, 0, 127, -90.6], [140, 13, 135, -89.6], [153, 25, 142, -88.6], [165, 38, 150, -87.6], [178, 51, 157, -86.6], [191, 64, 165, -85.6], [204, 76, 173, -84.6],
  [217, 89, 180, -83.6], [229, 102, 188, -82.6], [242, 114, 195, -81.6], [255, 127, 203, -80.6], [230, 230, 230, -79.6], [204, 204, 204, -78.6], [177, 177, 177, -77.6], [155, 155, 155, -76.6],
  [129, 129, 129, -75.6], [102, 102, 102, -74.6], [76, 76, 76, -73.6], [54, 54, 54, -72.6], [27, 27, 27, -71.6], [5, 5, 5, -70.6], [26, 0, 0, -69.6], [51, 0, 0, -68.6],
  [77, 0, 0, -67.6], [102, 0, 0, -66.6], [128, 0, 0, -65.6], [153, 0, 0, -64.6], [179, 0, 0, -63.6], [204, 0, 0, -62.6], [230, 0, 0, -61.6], [255, 0, 0, -60.6],
  [255, 26, 0, -59.6], [255, 51, 0, -58.6], [255, 77, 0, -57.6], [255, 102, 0, -56.6], [255, 128, 0, -55.6], [255, 153, 0, -54.6], [255, 179, 0, -53.6], [255, 204, 0, -52.6],
  [255, 230, 0, -51.6], [255, 255, 0, -50.6], [230, 255, 0, -49.6], [204, 255, 0, -48.6], [179, 255, 0, -47.6], [153, 255, 0, -46.6], [128, 255, 0, -45.6], [102, 255, 0, -44.6],
  [77, 255, 0, -43.6], [51, 255, 0, -42.6], [26, 255, 0, -41.6], [0, 255, 0, -40.6], [0, 234, 10, -39.6], [0, 212, 19, -38.6], [0, 191, 29, -37.6], [0, 170, 38, -36.6],
  [0, 149, 48, -35.6], [0, 128, 58, -34.6], [0, 106, 67, -33.6], [0, 85, 77, -32.6], [0, 64, 86, -31.6], [0, 42, 96, -30.85], [0, 21, 105, -30.35], [0, 0, 115, -29.85],
  [0, 0, 125, -29.35], [0, 13, 122, -28.85], [0, 26, 129, -28.35], [0, 38, 136, -27.85], [0, 51, 143, -27.35], [0, 64, 150, -26.85], [0, 76, 157, -26.35], [0, 89, 164, -25.85],
  [0, 102, 171, -25.35], [0, 115, 178, -24.85], [0, 128, 185, -24.35], [0, 140, 192, -23.85], [0, 153, 199, -23.35], [0, 166, 206, -22.85], [0, 178, 213, -22.35], [0, 191, 220, -21.85],
  [0, 204, 227, -21.35], [0, 217, 234, -20.85], [0, 230, 241, -20.35], [0, 242, 248, -19.85], [0, 255, 255, -19.35], [197, 197, 197, -18.85], [196, 196, 196, -18.35], [194, 194, 194, -17.85],
  [193, 193, 193, -17.35], [192, 192, 192, -16.85], [191, 191, 191, -16.35], [189, 189, 189, -15.85], [188, 188, 188, -15.35], [187, 187, 187, -14.85], [185, 185, 185, -14.35], [184, 184, 184, -13.85],
  [183, 183, 183, -13.35], [181, 181, 181, -12.85], [180, 180, 180, -12.35], [179, 179, 179, -11.85], [178, 178, 178, -11.35], [176, 176, 176, -10.85], [175, 175, 175, -10.35], [174, 174, 174, -9.85],
  [172, 172, 172, -9.35], [171, 171, 171, -8.85], [170, 170, 170, -8.35], [169, 169, 169, -7.85], [167, 167, 167, -7.35], [166, 166, 166, -6.85], [165, 165, 165, -6.35], [163, 163, 163, -5.85],
  [162, 162, 162, -5.35], [161, 161, 161, -4.85], [159, 159, 159, -4.35], [158, 158, 158, -3.85], [157, 157, 157, -3.35], [156, 156, 156, -2.85], [154, 154, 154, -2.35], [153, 153, 153, -1.85],
  [152, 152, 152, -1.35], [150, 150, 150, -0.85], [149, 149, 149, -0.35], [148, 148, 148, 0.15], [147, 147, 147, 0.65], [145, 145, 145, 1.15], [144, 144, 144, 1.65], [143, 143, 143, 2.15],
  [141, 141, 141, 2.65], [140, 140, 140, 3.15], [139, 139, 139, 3.65], [138, 138, 138, 4.15], [136, 136, 136, 4.65], [135, 135, 135, 5.15], [134, 134, 134, 5.65], [132, 132, 132, 6.15],
  [131, 131, 131, 6.65], [130, 130, 130, 7.15], [128, 128, 128, 7.65], [127, 127, 127, 8.15], [126, 126, 126, 8.65], [125, 125, 125, 9.15], [123, 123, 123, 9.65], [122, 122, 122, 10.15],
  [121, 121, 121, 10.65], [119, 119, 119, 11.15], [118, 118, 118, 11.65], [117, 117, 117, 12.15], [116, 116, 116, 12.65], [114, 114, 114, 13.15], [113, 113, 113, 13.65], [112, 112, 112, 14.15],
  [110, 110, 110, 14.65], [109, 109, 109, 15.15], [108, 108, 108, 15.65], [106, 106, 106, 16.15], [105, 105, 105, 16.65], [104, 104, 104, 17.15], [103, 103, 103, 17.65], [101, 101, 101, 18.15],
  [100, 100, 100, 18.65], [99, 99, 99, 19.15], [97, 97, 97, 19.65], [96, 96, 96, 20.15], [95, 95, 95, 20.65], [94, 94, 94, 21.15], [92, 92, 92, 21.65], [91, 91, 91, 22.15],
  [90, 90, 90, 22.65], [88, 88, 88, 23.15], [87, 87, 87, 23.65], [86, 86, 86, 24.15], [84, 84, 84, 24.65], [83, 83, 83, 25.15], [82, 82, 82, 25.65], [81, 81, 81, 26.15],
  [79, 79, 79, 26.65], [78, 78, 78, 27.15], [77, 77, 77, 27.65], [75, 75, 75, 28.15], [74, 74, 74, 28.65], [73, 73, 73, 29.15], [72, 72, 72, 29.65], [70, 70, 70, 30.15],
  [69, 69, 69, 30.65], [68, 68, 68, 31.15], [66, 66, 66, 31.65], [65, 65, 65, 32.15], [64, 64, 64, 32.65], [62, 62, 62, 33.15], [61, 61, 61, 33.65], [60, 60, 60, 34.15],
  [59, 59, 59, 34.65], [57, 57, 57, 35.15], [56, 56, 56, 35.65], [55, 55, 55, 36.15], [53, 53, 53, 36.65], [52, 52, 52, 37.15], [51, 51, 51, 37.65], [50, 50, 50, 38.15],
  [48, 48, 48, 38.65], [47, 47, 47, 39.15], [46, 46, 46, 39.65], [44, 44, 44, 40.15], [43, 43, 43, 40.65], [42, 42, 42, 41.15], [41, 41, 41, 41.65], [39, 39, 39, 42.15],
  [38, 38, 38, 42.65], [37, 37, 37, 43.15], [35, 35, 35, 43.65], [34, 34, 34, 44.15], [33, 33, 33, 44.65], [31, 31, 31, 45.15], [30, 30, 30, 45.65], [29, 29, 29, 46.15],
  [28, 28, 28, 46.65], [26, 26, 26, 47.15], [25, 25, 25, 47.65], [24, 24, 24, 48.15], [22, 22, 22, 48.65], [21, 21, 21, 49.15], [20, 20, 20, 49.65], [19, 19, 19, 50.15],
  [17, 17, 17, 50.65], [16, 16, 16, 51.15], [15, 15, 15, 51.65], [13, 13, 13, 52.15], [12, 12, 12, 52.65], [11, 11, 11, 53.15], [9, 9, 9, 53.65], [8, 8, 8, 54.15],
  [7, 7, 7, 54.65], [6, 6, 6, 55.15], [4, 4, 4, 55.65], [3, 3, 3, 56.15], [2, 2, 2, 56.65],
]

// ── Contas de lugar ───────────────────────────────────────────────────────────────────────────────────────────────────

const RAD = Math.PI / 180
export function distanciaKm(a: [number, number], b: [number, number]): number {
  const dLat = (b[1] - a[1]) * RAD
  const dLon = (b[0] - a[0]) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

function dentroDoAnel(p: [number, number], anel: Posicao[]): boolean {
  let dentro = false
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i]
    const [xj, yj] = anel[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

/** o ponto cai dentro do município? (polígono com buracos, multipolígono ou coleção) */
export function pontoDentro(p: [number, number], g: Geometria | null): boolean {
  if (!g) return true
  switch (g.type) {
    case "Polygon":
      return dentroDoAnel(p, g.coordinates[0]) && !g.coordinates.slice(1).some((buraco) => dentroDoAnel(p, buraco))
    case "MultiPolygon":
      return g.coordinates.some((poli) => pontoDentro(p, { type: "Polygon", coordinates: poli }))
    case "GeometryCollection":
      return g.geometries.some((x) => pontoDentro(p, x))
    default:
      return false
  }
}

// ── A fonte ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** o infravermelho do GOES na GIBS existe até o zoom 6 (~2,3 km por ponto na latitude de Bonito) */
export const ZOOM_NATIVO = 6
/** a NASA publica uma imagem a cada 10 minutos; a tela usa uma a cada 20 (a nuvem ainda se vê andando, com metade do trabalho) */
export const ESPACO_MIN = 20
/** duas horas de imagens */
export const QUADROS = 6
/** a imagem chega à GIBS com uns 30 minutos de atraso: não adianta pedir a de menos de 20 minutos atrás */
const ATRASO_MIN = 20
const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default/"

export function urlLadrilho(quando: Date, x: number, y: number): string {
  return `${GIBS}${quando.toISOString().slice(0, 16)}:00Z/GoogleMapsCompatible_Level6/${ZOOM_NATIVO}/${y}/${x}.png`
}

/** os horários das duas últimas horas que a tela quer (múltiplos de 20 minutos), do mais novo para o mais velho */
export function horariosDaJanela(agora: Date): Date[] {
  const passo = ESPACO_MIN * 60_000
  const ultimo = Math.floor((agora.getTime() - ATRASO_MIN * 60_000) / passo) * passo
  return Array.from({ length: QUADROS }, (_, k) => new Date(ultimo - k * passo))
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

/** as cores do produto que a chuva usa, em rgb (a função não lê o CSS: estão em CORES_DO_PRODUTO) */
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

/**
 * De quanto a imagem é ampliada: o lado maior fica perto de `lado` pontos. 640 é o meio-termo medido: a nuvem continua macia na
 * TV (o mapa amplia o resto) e a imagem fica em ~230 KB; com 768 passava de 400 KB.
 */
export function ampliacao(area: AreaNuvens, lado = 640): number {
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
      // em degraus de 4: o PNG fica com quase metade do tamanho, e a textura esconde a diferença
      px[i] = Math.round(r / 4) * 4
      px[i + 1] = Math.round(g / 4) * 4
      px[i + 2] = Math.round(b / 4) * 4
      px[i + 3] = Math.round((255 * alfa) / 4) * 4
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
export function mascaraDoMunicipio(area: AreaNuvens, contorno: Geometria | null): Uint8Array {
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
