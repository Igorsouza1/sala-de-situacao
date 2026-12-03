// Os rios da tela (TV): o estado de cada ponto de medição, dito em palavras e em cor. Puro e testado; a cena monta com isto.
//
// Dois tipos de medida: a telemetria da ANA (o Rio Miranda, nível de 15 em 15 minutos, gravado pelo tela-rios-sync) e as
// coletas de campo (Formoso, Prata, Ponte do Cure: turbidez e visibilidade, de tempos em tempos). O nível só quer dizer algo
// comparado ao que é normal NAQUELE mês: 4 metros em dezembro é cheia, em fevereiro é comum. A régua de cada mês vem dos dias
// de 1969 a 2026 da mesma estação (banco do IHP, bap.serie_historica_diaria, estação 66900000).

import { format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import type { Geometry } from "geojson"
import { quando, turbidez, visibilidade, type Tom } from "@/components/situacao/estado"
import type { Bbox, EstacaoTela } from "./boletim"

/** a telemetria de um rio: as leituras de hora em hora, da mais velha para a mais nova */
export interface TelemetriaRio {
  estacao: string
  nome: string
  /** onde se mede, em palavras */
  onde: string
  ponto: [number, number]
  leituras: { quando: string; cm: number; vazao: number | null }[]
}

/** a linha de um rio no município, para o mapa acender o rio da vez */
export interface LinhaDeRio {
  nome: string
  geometria: Geometry
}

/** o nível do dia no mês (cm): 1 em 10 dias fica abaixo de p10, metade abaixo de p50, 1 em 10 acima de p90, 1 em 50 acima de p98 */
interface ReguaDoMes { p10: number; p50: number; p90: number; p98: number }

/** Rio Miranda, estação 66900000 (estrada MT-738), cota diária de 1969 a 2026: janeiro a dezembro */
export const REGUA_MIRANDA: ReguaDoMes[] = [
  { p10: 114, p50: 179, p90: 514, p98: 832 },
  { p10: 116, p50: 182, p90: 455, p98: 688 },
  { p10: 115, p50: 163, p90: 365, p98: 599 },
  { p10: 108, p50: 146, p90: 290, p98: 534 },
  { p10: 112, p50: 141, p90: 284, p98: 547 },
  { p10: 108, p50: 133, p90: 235, p98: 522 },
  { p10: 100, p50: 120, p90: 181, p98: 310 },
  { p10: 94, p50: 113, p90: 164, p98: 248 },
  { p10: 93, p50: 112, p90: 157, p98: 274 },
  { p10: 95, p50: 122, p90: 254, p98: 425 },
  { p10: 100, p50: 143, p90: 370, p98: 625 },
  { p10: 106, p50: 160, p90: 437, p98: 753 },
]

/** a leitura mais velha que isso não é "agora": a estação parou de mandar */
export const HORAS_LEITURA_VALE = 36
/** quanto o nível tem de andar em 6 horas para "subindo" ou "baixando" */
const CM_TENDENCIA = 5
/** os dias do gráfico do nível */
export const DIAS_NIVEL = 10

export const metros = (cm: number) => `${(cm / 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m`
const mesPorExtenso = (d: Date) => format(d, "MMMM", { locale: ptBR })

/** o estado de um ponto de rio, pronto para a lista: a palavra curta da coluna, a frase da linha aberta e o apoio */
export interface EstadoRio {
  tom: Tom
  /** a palavra da coluna da direita, na linha fechada */
  resumo: string
  frase: string
  apoio: string | null
  /** tem medida de agora (a cena aparece com pelo menos um) */
  recente: boolean
}

export function tendenciaDoNivel(leituras: TelemetriaRio["leituras"]): "subindo" | "baixando" | "estável" | null {
  const ultima = leituras[leituras.length - 1]
  if (!ultima) return null
  const alvo = new Date(ultima.quando).getTime() - 6 * 3_600_000
  // a leitura de 6 horas antes (ou a mais perto dela, até 9 horas antes): sem ela não há tendência
  const antes = [...leituras].reverse().find((l) => new Date(l.quando).getTime() <= alvo)
  if (!antes || alvo - new Date(antes.quando).getTime() > 3 * 3_600_000) return null
  const d = ultima.cm - antes.cm
  return d >= CM_TENDENCIA ? "subindo" : d <= -CM_TENDENCIA ? "baixando" : "estável"
}

/** o pico dos últimos dias, se ele foi bem acima de agora (a cheia que passou também é notícia) */
export function picoRecente(t: TelemetriaRio, hoje: Date): { cm: number; quando: string } | null {
  const ultima = t.leituras[t.leituras.length - 1]
  if (!ultima) return null
  const desde = hoje.getTime() - DIAS_NIVEL * 86_400_000
  const pico = t.leituras.filter((l) => new Date(l.quando).getTime() >= desde).reduce((m, l) => (l.cm > m.cm ? l : m), ultima)
  return pico.cm - ultima.cm >= 50 ? { cm: pico.cm, quando: pico.quando } : null
}

export function estadoTelemetria(t: TelemetriaRio, hoje: Date): EstadoRio {
  const ultima = t.leituras[t.leituras.length - 1]
  if (!ultima) return { tom: "neutro", resumo: "Sem leitura", frase: "Sem leitura do nível", apoio: "A estação da ANA não mandou dados", recente: false }
  const quandoUltima = new Date(ultima.quando)
  if (hoje.getTime() - quandoUltima.getTime() > HORAS_LEITURA_VALE * 3_600_000) {
    return { tom: "neutro", resumo: "Sem leitura", frase: "Sem leitura recente do nível", apoio: `Última leitura ${quando(ultima.quando, hoje)}`, recente: false }
  }
  const r = REGUA_MIRANDA[hoje.getMonth()]
  const mes = mesPorExtenso(hoje)
  const tendencia = tendenciaDoNivel(t.leituras)
  const base: Pick<EstadoRio, "tom" | "resumo" | "frase"> =
    ultima.cm >= r.p98 ? { tom: "crit", resumo: "Cheia", frase: `Cheia: muito acima do normal para ${mes}` }
      : ultima.cm >= r.p90 ? { tom: "atencao", resumo: "Alto", frase: `Acima do normal para ${mes}` }
        : ultima.cm <= r.p10 ? { tom: "atencao", resumo: "Baixo", frase: `Abaixo do normal para ${mes}` }
          : { tom: "ok", resumo: "Normal", frase: `Normal para ${mes}` }
  const pico = picoRecente(t, hoje)
  const apoio = [
    `${metros(ultima.cm)} agora`,
    pico ? `chegou a ${metros(pico.cm)} ${quando(pico.quando, hoje)}` : null,
  ].filter(Boolean).join(", ")
  return { ...base, frase: tendencia && tendencia !== "estável" ? `${base.frase}, ${tendencia}` : base.frase, apoio, recente: true }
}

/** as palavras curtas da coluna, a partir da frase da coleta */
const RESUMO_DA_COLETA: Record<string, string> = {
  "Água clara": "Clara",
  "Água cristalina": "Cristalina",
  "Água um pouco turva": "Pouco turva",
  "Água turva": "Turva",
  "Água muito turva": "Muito turva",
}

/** a coleta vale um mês: mais velha que isso, a tela diz quando foi a última */
export const DIAS_COLETA_VALE = 30

export function estadoColeta(e: EstacaoTela, hoje: Date): EstadoRio {
  if (!e.data) return { tom: "neutro", resumo: "Sem coleta", frase: "Sem coletas", apoio: null, recente: false }
  const dias = Math.floor((hoje.getTime() - parseISO(`${e.data}T12:00:00`).getTime()) / 86_400_000)
  if (dias > DIAS_COLETA_VALE) return { tom: "neutro", resumo: "Sem coleta", frase: "Sem coleta recente", apoio: `Última coleta ${quando(e.data, hoje)}`, recente: false }
  const r = e.chave === "cure" ? visibilidade(e.visibilidade) : turbidez(e.turbidez)
  const fundo = e.secchi != null && e.secchi > 0 ? `dá para ver ${metros(e.secchi * 100)} de profundidade` : null
  return {
    tom: r.tom,
    resumo: RESUMO_DA_COLETA[r.frase] ?? "Sem medida",
    frase: r.frase,
    apoio: [`Coleta ${quando(e.data, hoje)}`, fundo].filter(Boolean).join(", "),
    recente: true,
  }
}

/** um ponto da cena dos rios: a telemetria ou a coleta, com o rio a acender no mapa */
export interface PontoDeRio {
  id: string
  /** o nome do rio, como na camada dos rios ("Rio Miranda"), para acender a linha */
  rio: string
  /** o que a linha da lista diz: o rio e onde se mede */
  titulo: string
  onde: string
  ponto: [number, number] | null
  estado: EstadoRio
  telemetria: TelemetriaRio | null
}

const RIO_DA_COLETA: Record<EstacaoTela["chave"], { rio: string; onde: string }> = {
  formoso: { rio: "Rio Formoso", onde: "Balneário Municipal" },
  prata: { rio: "Rio da Prata", onde: "Deque de Pedras" },
  cure: { rio: "Rio da Prata", onde: "Ponte do Cure" },
}

/**
 * Os pontos da cena, na ordem da lista e do mapa: primeiro o nível (o Miranda), depois as coletas. Coleta sem nenhuma medida
 * não entra; coleta velha entra dizendo quando foi a última (é o que se sabe do rio).
 */
export function pontosDosRios(telemetria: TelemetriaRio[], estacoes: EstacaoTela[], hoje: Date): PontoDeRio[] {
  return [
    ...telemetria.map((t): PontoDeRio => ({
      id: `ana-${t.estacao}`, rio: t.nome, titulo: t.nome, onde: t.onde, ponto: t.ponto, estado: estadoTelemetria(t, hoje), telemetria: t,
    })),
    ...estacoes.filter((e) => e.data).map((e): PontoDeRio => ({
      id: `coleta-${e.chave}`,
      rio: RIO_DA_COLETA[e.chave].rio,
      titulo: e.chave === "cure" ? e.nome : RIO_DA_COLETA[e.chave].rio,
      onde: RIO_DA_COLETA[e.chave].onde,
      ponto: e.ponto ?? null,
      estado: estadoColeta(e, hoje),
      telemetria: null,
    })),
  ]
}

/** o nível de cada hora dos últimos dias, para o gráfico: do mais velho ao mais novo */
export function nivelDosDias(t: TelemetriaRio, hoje: Date): { quando: string; cm: number }[] {
  const desde = hoje.getTime() - DIAS_NIVEL * 86_400_000
  return t.leituras.filter((l) => new Date(l.quando).getTime() >= desde).map(({ quando, cm }) => ({ quando, cm }))
}

/** a régua do mês de agora, para a linha do "normal" no gráfico */
export const reguaDoMes = (hoje: Date): ReguaDoMes => REGUA_MIRANDA[hoje.getMonth()]

/** a caixa em volta do ponto de medição: o mapa aproxima o trecho do rio onde se mede (~9 km para cada lado) */
export function caixaDoPonto(p: [number, number], meia = 0.08): Bbox {
  return [p[0] - meia, p[1] - meia * 0.9, p[0] + meia, p[1] + meia * 0.9]
}
