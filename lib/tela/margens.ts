// As margens de rio sem mata acima dos passeios: a fase 2 do turvamento (a fase 1 é a previsão no Formoso, lib/tela/turvamento.ts).
// O cálculo pesado é feito uma vez no banco local (scripts/calcular-margens.py) e vira lib/tela/dados/margens.json; aqui ficam as
// regras puras que transformam o arquivo em cena: as frases de cada fazenda, os passos do mapa e o nome arrumado.
//
// Pedido: o secretário de meio ambiente "entender do turvamento dos rios melhor que todos da cidade": onde a terra chega ao rio, de
// quem é a fazenda e qual passeio fica rio abaixo. Em palavras, sem código e sem conta na tela.

import type { Geometry, MultiPolygon } from "geojson"
import type { Bbox, Cena, PassoCena } from "./boletim"

export interface FazendaDaMargem {
  /** o código do imóvel no CAR */
  cod: string
  /** o nome da fazenda (do CAR e do Registro Rural); null sem nome */
  nome: string | null
  /** hectares de área de preservação de rio e nascente sem a vegetação nativa declarada */
  semMataHa: number
  /** hectares de área de preservação de rio e nascente da fazenda (com e sem mata) */
  margemHa: number
  /** declividade média em volta das margens sem mata, em % */
  declividade: number
  /** o rio do passeio mais perto rio abaixo */
  rio: string | null
  /** os passeios rio abaixo, do mais perto ao mais longe */
  passeios: string[]
  /** a caixa das margens sem mata [oeste, sul, leste, norte] */
  caixa: Bbox
  /** o contorno da fazenda, simplificado */
  contorno: Geometry | null
  /** um ponto dentro da fazenda, para o número dela no mapa [lon, lat] */
  centro: [number, number] | null
  /** os rios e córregos em volta da fazenda: o mapa da TV só desenha os rios com nome, e a margem sem mata fica quase sempre em córrego */
  agua?: Geometry | null
  /** onde a estrada de terra cruza o rio dentro da fazenda, acima de algum passeio [lon, lat] */
  travessias: [number, number][]
  /** as margens sem mata */
  areas: MultiPolygon
}

export interface MargensTela {
  /** AAAA-MM-DD */
  calculadoEm: string
  fonte: string
  /** hectares sem mata no município inteiro (acima de passeio ou não) */
  semMataHa: number
  fazendasComFalta: number
  /** fazendas com alguma margem sem mata que desce para um passeio */
  fazendasAcimaDePasseio: number
  semMataAcimaDePasseioHa: number
  /** lugares onde estrada de terra cruza rio no município */
  travessias: number
  travessiasAcimaDePasseio: number
  /** as fazendas da cena, da que mais pesa para a que menos */
  fazendas: FazendaDaMargem[]
}

/** de quanto em quanto a declividade conta como encosta: terra em encosta desce mais fácil para o rio */
export const ENCOSTA_PCT = 8
/** a cena passa por cada fazenda com calma: o nome, para onde a terra desce e as duas ou três notas */
export const SEGUNDOS_MARGEM = { visao: 10, fazenda: 12 } as const

const LIGACAO = new Set(["e", "de", "da", "do", "das", "dos"])
const ROMANO = /^(i{1,3}|iv|v|vi{1,3}|ix|x)$/i

/**
 * o nome da fazenda arrumado: o CAR escreve "Fazenda Lomba E Belo Horizonte Ii" e "Faz. Cedro, Faz. Jatobá E Parte Faz. Santa
 * Marta". As ligações ficam em minúscula, o número romano em maiúscula e a abreviação "Faz." vira "Fazenda" no começo
 */
export function nomeDaMargem(f: Pick<FazendaDaMargem, "nome">): string {
  const nome = (f.nome ?? "").replace(/\s+/g, " ").trim()
  if (!nome) return "Fazenda sem nome"
  const palavras = nome.split(" ").map((p, i) => {
    if (i > 0 && LIGACAO.has(p.toLowerCase())) return p.toLowerCase()
    if (ROMANO.test(p)) return p.toUpperCase()
    return p
  })
  return palavras.join(" ").replace(/^Faz\. /, "Fazenda ")
}

/**
 * o nome curto, para a lista do painel: o CAR junta imóveis num nome só ("Fazenda Varjão e Fazenda Santa Terezinha", "Faz. Cedro,
 * Faz. Jatobá e Parte Faz. Santa Marta"), que não cabe numa linha. A lista fica com o primeiro; o mapa mostra o nome inteiro
 */
export function nomeCurtoDaMargem(f: Pick<FazendaDaMargem, "nome">, caber = 26): string {
  const nome = nomeDaMargem(f)
  if (nome.length <= caber) return nome
  const primeiro = nome.split(/,\s*|\s+e\s+/)[0].trim()
  return primeiro.length >= 8 ? primeiro : nome
}

/** o nome do passeio sem o parêntese: "Refúgio da Barra (Barra do Sucuri)" vira "Refúgio da Barra" */
export const nomeDoPasseio = (nome: string) => nome.replace(/\s*\(.*?\)\s*/g, " ").trim()

/** quanto da margem falta, em palavras */
export function quantoFalta(f: Pick<FazendaDaMargem, "semMataHa" | "margemHa">): string {
  const r = f.margemHa > 0 ? f.semMataHa / f.margemHa : 0
  if (r >= 0.85) return "Falta mata em quase toda a margem"
  if (r >= 0.55) return "Falta mata em mais da metade da margem"
  if (r >= 0.45) return "Falta mata em metade da margem"
  if (r >= 0.3) return "Falta mata em um terço da margem"
  if (r >= 0.2) return "Falta mata em um quarto da margem"
  return "Falta mata em trechos da margem"
}

const hectares = (v: number) => `${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${v === 1 ? "hectare" : "hectares"}`

/** a frase da fazenda aberta (para onde a terra desce) e o apoio (o passeio que fica rio abaixo) */
export function fraseDaMargem(f: FazendaDaMargem): { frase: string; apoio: string | null } {
  const frase = f.rio ? `A terra desce para o ${f.rio}` : "A terra desce para um passeio"
  if (!f.passeios.length) return { frase, apoio: null }
  const primeiro = nomeDoPasseio(f.passeios[0])
  const mais = f.passeios.length - 1
  return { frase, apoio: mais > 0 ? `Rio abaixo: ${primeiro} e mais ${mais} ${mais === 1 ? "passeio" : "passeios"}` : `Rio abaixo: ${primeiro}` }
}

/** as notas da fazenda aberta, uma por linha: quanto falta, a encosta e a estrada de terra que cruza o rio */
export function notasDaMargem(f: FazendaDaMargem): string[] {
  const notas = [quantoFalta(f)]
  if (f.declividade >= ENCOSTA_PCT) notas.push("Em encosta: a terra desce mais fácil")
  const n = f.travessias.length
  if (n === 1) notas.push("A estrada de terra cruza o rio aqui")
  else if (n > 1) notas.push(`A estrada de terra cruza o rio em ${n} lugares`)
  return notas
}

/** quanto as fazendas da cena somam do que desce para os passeios, em palavras ("quase metade") */
export function parteDasFazendas(m: MargensTela): string | null {
  if (!m.semMataAcimaDePasseioHa || !m.fazendas.length) return null
  const r = m.fazendas.reduce((s, f) => s + f.semMataHa, 0) / m.semMataAcimaDePasseioHa
  const n = m.fazendas.length
  const quanto = r >= 0.85 ? "quase tudo" : r >= 0.55 ? "mais da metade" : r >= 0.5 ? "metade" : r >= 0.4 ? "quase metade" : r >= 0.3 ? "um terço" : r >= 0.2 ? "um quarto" : null
  return quanto ? `${n === 1 ? "A da lista tem" : `As ${n} da lista têm`} ${quanto}` : null
}

/** a caixa da margem com folga: as margens sem mata no meio, com a fazenda em volta para se situar (no mínimo uns 600 m de lado) */
export function caixaDaMargem([x0, y0, x1, y1]: Bbox, fracao = 0.3, minimo = 0.006): Bbox {
  const f = Math.max(minimo, fracao * Math.max(x1 - x0, y1 - y0))
  return [x0 - f, y0 - f, x1 + f, y1 + f]
}

/** o que a vez da fazenda mostra: as margens sem mata e os lugares onde a estrada de terra cruza o rio (a nota fala deles) */
export function oQueAFazendaMostra(f: Pick<FazendaDaMargem, "caixa" | "travessias">): Bbox {
  const [x0, y0, x1, y1] = f.caixa
  const xs = f.travessias.map((t) => t[0])
  const ys = f.travessias.map((t) => t[1])
  return [Math.min(x0, ...xs), Math.min(y0, ...ys), Math.max(x1, ...xs), Math.max(y1, ...ys)]
}

/** o enquadramento da vez da fazenda: o que ela mostra, com folga */
export const caixaDaFazenda = (f: Pick<FazendaDaMargem, "caixa" | "travessias">): Bbox => caixaDaMargem(oQueAFazendaMostra(f))

/**
 * a cena das margens: a visão do município com todas as margens da volta e depois uma fazenda de cada vez. Sem arquivo ou sem
 * fazenda acima de passeio, não há cena
 */
export function cenaDasMargens(m: MargensTela | null | undefined, regiao: Bbox): Cena | null {
  if (!m || !m.fazendas.length) return null
  // a visão enquadra as fazendas da volta, não o município inteiro: as margens são faixas de uns 30 m, que de longe somem
  const caixas = m.fazendas.map(caixaDaFazenda)
  const visao: Bbox = caixas.length
    ? [Math.min(...caixas.map((c) => c[0])), Math.min(...caixas.map((c) => c[1])), Math.max(...caixas.map((c) => c[2])), Math.max(...caixas.map((c) => c[3]))]
    : regiao
  const passos: PassoCena[] = [
    { imovel: null, enquadrar: visao, segundos: SEGUNDOS_MARGEM.visao },
    ...m.fazendas.map((f) => ({ imovel: f.cod, enquadrar: caixaDaFazenda(f), segundos: SEGUNDOS_MARGEM.fazenda })),
  ]
  return {
    id: "margens",
    titulo: "Margens sem mata",
    tom: "atencao",
    frase: `${hectares(m.semMataAcimaDePasseioHa)} de margem sem mata acima dos passeios`,
    fonte: "Cadastro Ambiental Rural e rios da ANA",
    linhas: [],
    enquadrar: visao,
    segundos: passos.reduce((s, p) => s + p.segundos, 0),
    passos,
  }
}

export { hectares as hectaresDaMargem }

/** onde vai o número da fazenda no mapa: sobre o maior trecho de margem sem mata (o meio da caixa pode cair fora da fazenda) */
export function pontoDaMargem(f: Pick<FazendaDaMargem, "areas" | "caixa">): [number, number] {
  let melhor: [number, number] | null = null
  let maior = -1
  for (const poligono of f.areas.coordinates) {
    const anel = poligono[0] ?? []
    if (!anel.length) continue
    const xs = anel.map((c) => c[0])
    const ys = anel.map((c) => c[1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const tamanho = (x1 - x0) * (y1 - y0)
    if (tamanho <= maior) continue
    maior = tamanho
    // o ponto do anel mais perto do meio da caixa dele: cai sobre a margem, não no vazio do meio de uma curva
    const meio = [(x0 + x1) / 2, (y0 + y1) / 2]
    const longe = (c: number[]) => Math.hypot(c[0] - meio[0], c[1] - meio[1])
    const perto = anel.reduce((p, c) => (longe(c) < longe(p) ? c : p), anel[0])
    melhor = [perto[0], perto[1]]
  }
  return melhor ?? [(f.caixa[0] + f.caixa[2]) / 2, (f.caixa[1] + f.caixa[3]) / 2]
}
