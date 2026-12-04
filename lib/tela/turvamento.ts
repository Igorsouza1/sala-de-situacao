// A previsão do turvamento do Formoso no Balneário Municipal (pedido: "preciso entender do turvamento dos rios melhor que todos
// da cidade"). Puro e testado; a cena dos rios mostra com isto.
//
// Em Bonito o rio turva quando chove forte rio acima. A planilha do balneário tem, todo dia desde o fim de 2022, a chuva do
// pluviômetro de lá e até onde se vê o fundo (o disco de Secchi), medidos de manhã. Com ela se vê quanta chuva turva a água:
// a chuva de um dia pesa inteira e a de cada dia antes pesa 0,7 da do dia seguinte (a água demora a clarear). Somadas, dão "a chuva
// que pesa" na medida de um dia, e cada faixa dela tem a conta de quantas vezes a água ficou turva. Os números das faixas vêm de
// `npx tsx scripts/calibrar-turvamento.ts`, que relê a planilha inteira: rodar de novo quando o ano tiver mais dias.
//
// É risco, não medida: a mesma chuva às vezes turva, às vezes não (depende de onde caiu e do solo da época). A tela diz assim.

import { format } from "date-fns"
import type { Tom } from "@/components/situacao/estado"
import type { EstacaoClima, PrevisaoTela } from "./boletim"
import type { FormosoTela } from "./rios"

/** quanto a chuva de um dia antes pesa, comparada à do dia seguinte */
export const PESO_DO_DIA_ANTES = 0.7
/** quantos dias de chuva contam na água de um dia (o do próprio dia e os quatro antes) */
export const DIAS_QUE_CONTAM = 5
/** a água turva: menos de 1,5 m de fundo visível (a régua das coletas, components/situacao/estado.ts) */
export const TURVA_M = 1.5

export type Risco = "baixo" | "medio" | "alto"

/**
 * as faixas da chuva que pesa (mm) e, em cada uma, quantas medidas da planilha deram água turva, de quantas (calibração de
 * 28/11/2022 a 3/12/2026, scripts/calibrar-turvamento.ts)
 */
export const FAIXAS: { ate: number; risco: Risco; turvas: number; medidas: number }[] = [
  { ate: 30, risco: "baixo", turvas: 17, medidas: 1091 },
  { ate: 50, risco: "medio", turvas: 13, medidas: 89 },
  { ate: Infinity, risco: "alto", turvas: 27, medidas: 50 },
]

/**
 * como a transparência de uma medida anda da anterior, pela chuva anotada entre as duas (mm): quanto ela fica, em fração da de
 * antes, na mediana (`meio`) e no quarto de baixo e no de cima das medidas da planilha (`de`, `ateFaixa`). Pouca chuva quase não
 * mexe; de 35 mm para cima a água perde um terço ou mais. Sem chuva ela volta devagar (scripts/calibrar-turvamento.ts)
 */
export const PASSOS: { ate: number; meio: number; de: number; ateFaixa: number }[] = [
  { ate: 20, meio: 1, de: 1, ateFaixa: 1.03 },
  { ate: 35, meio: 0.94, de: 0.85, ateFaixa: 1 },
  { ate: 60, meio: 0.6, de: 0.43, ateFaixa: 0.93 },
  { ate: Infinity, meio: 0.56, de: 0.34, ateFaixa: 0.8 },
]
export const passoDaChuva = (mm: number) => PASSOS.find((p) => mm < p.ate) ?? PASSOS[PASSOS.length - 1]

/** a chuva que pesa na água de um dia: `chuvas[0]` é a do próprio dia, `chuvas[1]` a do dia antes, e assim por diante */
export function chuvaQuePesa(chuvas: (number | null | undefined)[]): number {
  return chuvas.slice(0, DIAS_QUE_CONTAM).reduce<number>((s, c, i) => s + Math.max(0, c ?? 0) * PESO_DO_DIA_ANTES ** i, 0)
}

export const faixaDaChuva = (mm: number) => FAIXAS.find((f) => mm < f.ate) ?? FAIXAS[FAIXAS.length - 1]

/** "quase nunca", "em 1 de cada 7 vezes", "em metade das vezes", "em 7 de cada 10 vezes": a conta da faixa em palavras */
export function vezes(turvas: number, medidas: number): string {
  const r = medidas > 0 ? turvas / medidas : 0
  if (r < 0.05) return "quase nunca"
  if (r < 0.3) return `em 1 de cada ${Math.round(1 / r)} vezes`
  if (r >= 0.45 && r <= 0.55) return "em metade das vezes"
  return `em ${Math.round(r * 10)} de cada 10 vezes`
}

export interface DiaDoTurvamento {
  /** AAAA-MM-DD do dia da medida que se prevê */
  dia: string
  /** como a tela chama a medida: "Hoje cedo", "Amanhã cedo", "Depois de amanhã" */
  rotulo: string
  risco: Risco
  /** a chuva que ainda vem até essa medida, desde a anterior, em mm (a que as estações já mediram e a prevista) */
  chuvaAteLa: number
}

/** um ponto da linha prevista da transparência: o valor do meio e a faixa do que costuma acontecer, em metros */
export interface PontoPrevisto {
  dia: string
  transparencia: number
  de: number
  ate: number
}

export interface PrevisaoTurvamento {
  tom: Tom
  /** a frase do card: "Risco alto de turvar amanhã" */
  frase: string
  /** por que: a conta da faixa, ou a água que já está turva */
  apoio: string
  dias: DiaDoTurvamento[]
  /**
   * para onde a transparência caminha: a última medida e as próximas, previstas pela chuva de cada uma (null sem medida nos
   * últimos dias, para a linha não sair de um valor velho)
   */
  caminho: { desde: { dia: string; transparencia: number }; pontos: PontoPrevisto[] } | null
}

const ORDEM: Record<Risco, number> = { baixo: 0, medio: 1, alto: 2 }
export const TOM_DO_RISCO: Record<Risco, Tom> = { baixo: "ok", medio: "atencao", alto: "crit" }
export const NOME_DO_RISCO: Record<Risco, string> = { baixo: "Risco baixo", medio: "Risco médio", alto: "Risco alto" }

/** a hora em que a equipe mede no balneário (a planilha é preenchida às 7h30) */
const HORA_DA_MEDIDA = 7

const dia = (d: Date) => format(d, "yyyy-MM-dd")
const maisDias = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000)
const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)
const daMedida = (d: Date) => {
  const x = new Date(d)
  x.setHours(HORA_DA_MEDIDA, 0, 0, 0)
  return x
}

/**
 * a chuva que já caiu depois de `desde`, nas estações do tempo: a média delas, para uma estação com chuva de bairro não valer
 * pela cidade inteira. Sem a chuva por hora, null
 */
function chuvaDesde(clima: EstacaoClima[], desde: Date): number | null {
  const porEstacao = clima.flatMap((e) =>
    e.chuvaHoras?.length ? [e.chuvaHoras.filter((h) => new Date(h.fim).getTime() > desde.getTime()).reduce((s, h) => s + h.mm, 0)] : [],
  )
  return media(porEstacao)
}

/** a chuva prevista de agora até `ate`, hora a hora; sem as horas, a do resto de hoje */
function previstaAte(previsao: PrevisaoTela, ate: Date, hoje: Date): number {
  if (previsao.horas.length === 0) return previsao.dias.find((x) => x.data === dia(hoje))?.chuvaMm ?? 0
  // a hora vem no fuso daqui, sem o sufixo: "2026-12-04T05:00" é a que começa às 5h
  return previsao.horas.filter((h) => new Date(`${h.inicio}:00`).getTime() < ate.getTime()).reduce((s, h) => s + h.chuvaMm, 0)
}

/**
 * O risco de o Formoso amanhecer turvo no balneário nas duas próximas medidas da equipe (às 7h): a de amanhã cedo e a de depois
 * de amanhã, ou, de madrugada, a de hoje cedo e a de amanhã.
 *
 * A próxima medida pesa a chuva desde a medida anterior (a que as estações já mediram e a que a previsão diz, hora a hora, até lá)
 * e a das medidas antes, como a planilha anotou; a seguinte pesa ainda a chuva prevista para o dia da próxima. Sem a planilha da
 * última medida (a equipe preenche às 7h30), a chuva das últimas 24 horas das estações faz as vezes dela. A água que amanheceu turva
 * na última medida deixa a próxima no médio, no mínimo: na planilha ela costuma levar um ou dois dias para clarear.
 *
 * Sem a planilha ou sem a previsão, null: a tela não inventa.
 */
export function previsaoDoTurvamento(
  f: FormosoTela | null | undefined,
  previsao: PrevisaoTela | null | undefined,
  clima: EstacaoClima[],
  hoje: Date,
): PrevisaoTurvamento | null {
  if (!f || f.dias.length === 0 || !previsao || previsao.dias.length === 0) return null
  const anotada = new Map(f.dias.map((d) => [d.data, d]))
  const deMadrugada = hoje.getTime() < daMedida(hoje).getTime()
  const proxima = daMedida(deMadrugada ? hoje : maisDias(hoje, 1))
  const ultima = maisDias(proxima, -1)
  const prevista = (d: string) => previsao.dias.find((x) => x.data === d)?.chuvaMm ?? 0

  // a chuva de cada medida antes da próxima, da última para trás: a planilha; a última, sem ela, a das estações em 24 horas
  const chuva24hEstacoes = media(clima.flatMap((e) => (e.chuva24h != null ? [e.chuva24h] : [])))
  const chuvaDaMedida = (d: string) => anotada.get(d)?.chuva ?? (d === dia(ultima) ? chuva24hEstacoes ?? previsao.chuva24h ?? 0 : 0)
  const antes = [1, 2, 3, 4].map((n) => chuvaDaMedida(dia(maisDias(proxima, -n))))

  const previstoAteLa = previstaAte(previsao, proxima, hoje)
  const ateAProxima = (chuvaDesde(clima, ultima) ?? 0) + previstoAteLa
  // de madrugada, a previsão do dia de hoje já tem as horas até as 7h, que ficaram na próxima medida
  const ateASeguinte = Math.max(0, prevista(dia(proxima)) - (deMadrugada ? previstoAteLa : 0))
  const turvaNaUltima = (anotada.get(dia(ultima))?.transparencia ?? Infinity) < TURVA_M

  const riscoDaProxima = faixaDaChuva(chuvaQuePesa([ateAProxima, ...antes])).risco
  const [primeira, segunda] = deMadrugada ? ["hoje cedo", "amanhã"] : ["amanhã", "depois de amanhã"]
  const dias: DiaDoTurvamento[] = [
    {
      dia: dia(proxima),
      rotulo: deMadrugada ? "Hoje cedo" : "Amanhã cedo",
      risco: turvaNaUltima && ORDEM[riscoDaProxima] < ORDEM.medio ? "medio" : riscoDaProxima,
      chuvaAteLa: arredonda(ateAProxima),
    },
    {
      dia: dia(maisDias(proxima, 1)),
      rotulo: deMadrugada ? "Amanhã" : "Depois de amanhã",
      risco: faixaDaChuva(chuvaQuePesa([ateASeguinte, ateAProxima, ...antes])).risco,
      chuvaAteLa: arredonda(ateASeguinte),
    },
  ]

  const pior = dias.reduce((a, b) => (ORDEM[b.risco] > ORDEM[a.risco] ? b : a))
  const quando = pior === dias[0] ? primeira : segunda
  const frase = pior.risco === "baixo"
    ? "Não deve turvar nos próximos dois dias"
    : pior.risco === "alto" ? `Risco alto de turvar ${quando}` : `Pode turvar ${quando}`
  const faixa = FAIXAS.find((x) => x.risco === pior.risco)!
  const apoio = turvaNaUltima && pior === dias[0] && riscoDaProxima !== "alto"
    ? `A água amanheceu turva ${deMadrugada ? "ontem" : "hoje"}; costuma clarear em um ou dois dias sem chuva`
    : vezes(faixa.turvas, faixa.medidas) === "quase nunca"
      ? "Com chuva assim, a água quase nunca turvou desde 2022"
      : `Com chuva assim, a água turvou ${vezes(faixa.turvas, faixa.medidas)} desde 2022`

  // o caminho: da última medida, dia a dia, cada passo pela chuva dele (a anotada; a prevista nas medidas que ainda vêm)
  const medidas = f.dias.filter((d) => d.transparencia != null && d.data <= dia(ultima)).sort((a, b) => a.data.localeCompare(b.data))
  const desde = medidas[medidas.length - 1]
  let caminho: PrevisaoTurvamento["caminho"] = null
  if (desde && desde.data >= dia(maisDias(ultima, -DIAS_SEM_MEDIDA))) {
    const inicio = desde.transparencia!
    const teto = Math.max(inicio, TETO_M)
    let v = inicio, de = inicio, ate = inicio
    const pontos: PontoPrevisto[] = []
    const passo = (d: string, mm: number) => {
      const p = passoDaChuva(mm)
      v *= p.meio
      de *= p.de
      ate = Math.min(teto, ate * p.ateFaixa)
      pontos.push({ dia: d, transparencia: arredonda2(v), de: arredonda2(de), ate: arredonda2(Math.max(ate, v)) })
    }
    for (let x = maisDias(parseDia(desde.data), 1); dia(x) <= dia(ultima); x = maisDias(x, 1)) passo(dia(x), chuvaDaMedida(dia(x)))
    passo(dias[0].dia, ateAProxima)
    passo(dias[1].dia, ateASeguinte)
    caminho = { desde: { dia: desde.data, transparencia: inicio }, pontos }
  }
  return { tom: TOM_DO_RISCO[pior.risco], frase, apoio, dias, caminho }
}

/** quantos dias sem medida ainda deixam a linha prevista sair da última (a planilha às vezes pula um fim de semana) */
const DIAS_SEM_MEDIDA = 3
/** até onde a faixa de cima sobe: a água mais clara que o Formoso costuma ter no balneário */
const TETO_M = 3.5
const parseDia = (d: string) => new Date(`${d}T12:00:00`)
const arredonda2 = (m: number) => Math.round(m * 100) / 100

const arredonda = (mm: number) => Math.round(mm * 10) / 10
