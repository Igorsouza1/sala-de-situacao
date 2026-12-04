// Os rios da tela (TV): o estado de cada ponto de medição, dito em palavras e em cor. Puro e testado; a cena monta com isto.
//
// Dois tipos de medida: a telemetria da ANA (o Rio Miranda, nível de 15 em 15 minutos, gravado pelo tela-rios-sync) e as
// coletas de campo (Formoso, Prata, Ponte do Cure: turbidez e visibilidade, de tempos em tempos). O nível só quer dizer algo
// comparado ao que é normal NAQUELE mês: 4 metros em dezembro é cheia, em fevereiro é comum. A régua de cada mês vem dos dias
// de 1969 a 2026 da mesma estação (banco do IHP, bap.serie_historica_diaria, estação 66900000).

import { differenceInCalendarDays, format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import type { Geometry } from "geojson"
import { aguaDaColeta, quando, type Tom } from "@/components/situacao/estado"
import type { Bbox, EstacaoTela } from "./boletim"

/** a telemetria de um rio: as leituras de hora em hora, da mais velha para a mais nova */
export interface TelemetriaRio {
  estacao: string
  nome: string
  /** onde se mede, em palavras */
  onde: string
  ponto: [number, number]
  /** a chuva é a soma da hora na estação (mm); null quando ela não mandou chuva nessa hora */
  leituras: { quando: string; cm: number; vazao: number | null; chuva?: number | null }[]
}

/** um dia do Formoso no Balneário Municipal (a planilha da equipe, uma linha por dia) */
export interface DiaFormoso {
  /** AAAA-MM-DD */
  data: string
  /** até que profundidade se vê o disco (Secchi), em metros */
  transparencia: number | null
  /** a régua do balneário, em metros */
  nivel: number | null
  /** o pluviômetro do balneário, em mm */
  chuva: number | null
  /** o que a equipe anotou: "Interditado", "Fechado para manutenção." */
  observacao: string | null
}

/** o normal de um mês: 1 em 10 dias abaixo de p10, metade abaixo de p50, 1 em 10 acima de p90 */
export interface FaixaNormal { p10: number; p50: number; p90: number }

/** o Formoso na tela: os últimos dias e o normal de cada mês (a planilha desde 2024, quando a régua passou a ser em metros) */
export interface FormosoTela {
  dias: DiaFormoso[]
  /** do mês 0 (janeiro) ao 11; null no mês sem medida bastante */
  normal: { transparencia: FaixaNormal | null; nivel: FaixaNormal | null }[]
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
/** os dias em que o pico ainda é notícia ("chegou a 8,3 m há 5 dias") */
export const DIAS_NIVEL = 10
/** os dias dos gráficos dos rios (pedido: "aquele gráfico feioso pequeno é a forma correta de mostrar?"): um mês dá para ver a
 * chuva chegar e o rio responder */
export const DIAS_GRAFICO = 30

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
  const r = aguaDaColeta(e)
  const fundo = e.secchi != null && e.secchi > 0 ? `dá para ver ${metros(e.secchi * 100)} de profundidade` : null
  return {
    tom: r.tom,
    resumo: RESUMO_DA_COLETA[r.frase] ?? "Sem medida",
    frase: r.frase,
    apoio: [`Coleta ${quando(e.data, hoje)}`, fundo].filter(Boolean).join(", "),
    recente: true,
  }
}

// ── O Formoso, dia a dia ──────────────────────────────────────────────────────────────────────────────────────────────

/** o balneário fechado na anotação do dia ("Interditado", "Fechado para manutenção."); "Medições não realizadas" não fecha */
const FECHADO = /interdit|fechad/i
const comoFechou = (obs: string) => (/interdit/i.test(obs) ? "interditado" : "fechado")
const diaPorExtenso = (iso: string) => format(parseISO(`${iso}T12:00:00`), "d 'de' MMMM", { locale: ptBR }).replace(/^1 de/, "1º de")
/** depois de reabrir, a tela ainda conta por estes dias que esteve fechado */
const DIAS_REABERTO = 7

/** os dias seguidos com o balneário fechado; um dia sem anotação no meio (a equipe esqueceu) não quebra a sequência */
function fechamentos(dias: DiaFormoso[]): { de: string; ate: string; como: string }[] {
  const out: { de: string; ate: string; como: string }[] = []
  const ordem = [...dias].sort((a, b) => a.data.localeCompare(b.data))
  for (const d of ordem) {
    if (!d.observacao || !FECHADO.test(d.observacao)) continue
    const ultimo = out[out.length - 1]
    if (ultimo && differenceInCalendarDays(parseISO(d.data), parseISO(ultimo.ate)) <= 2) ultimo.ate = d.data
    else out.push({ de: d.data, ate: d.data, como: comoFechou(d.observacao) })
  }
  return out
}

/**
 * o balneário na tela: fechado agora (vermelho) ou reaberto há pouco (a notícia de que voltou). Null quando não há o que dizer.
 * "Agora" é o último dia da planilha: se a equipe anotou "Interditado" nele, está interditado.
 */
export function estadoDoBalneario(f: FormosoTela | null | undefined, hoje: Date): { tom: Tom; frase: string; fechado: boolean } | null {
  const dias = (f?.dias ?? []).filter((d) => differenceInCalendarDays(hoje, parseISO(`${d.data}T12:00:00`)) >= 0)
  if (dias.length === 0) return null
  const ultimo = dias.reduce((m, d) => (d.data > m.data ? d : m))
  const f2 = fechamentos(dias)
  const ultimoFechamento = f2[f2.length - 1]
  if (ultimoFechamento && ultimoFechamento.ate === ultimo.data) {
    const desde = differenceInCalendarDays(hoje, parseISO(`${ultimoFechamento.de}T12:00:00`)) <= 0 ? "hoje" : `desde ${diaPorExtenso(ultimoFechamento.de)}`
    return { tom: "crit", frase: `Balneário ${ultimoFechamento.como} ${desde}`, fechado: true }
  }
  if (ultimoFechamento) {
    const reabriu = format(new Date(parseISO(`${ultimoFechamento.ate}T12:00:00`).getTime() + 86_400_000), "yyyy-MM-dd")
    const ha = differenceInCalendarDays(hoje, parseISO(`${reabriu}T12:00:00`))
    if (ha <= DIAS_REABERTO) {
      const fechados = differenceInCalendarDays(parseISO(ultimoFechamento.ate), parseISO(ultimoFechamento.de)) + 1
      return { tom: "ok", frase: `Balneário reaberto ${quando(reabriu, hoje)}, depois de ${fechados} ${fechados === 1 ? "dia" : "dias"} ${ultimoFechamento.como}`, fechado: false }
    }
  }
  return null
}

/** o normal do mês de um dia (o Formoso tem um por mês) */
export const normalDoFormoso = (f: FormosoTela, d: Date) => f.normal[d.getMonth()] ?? { transparencia: null, nivel: null }

/**
 * O Formoso pela planilha do dia (pedido: "é só um 1,70 em forma de texto?"): a água pela transparência, comparada com o normal do
 * mês, o rio alto quando a régua passa do que é comum, e o balneário fechado quando está.
 */
export function estadoFormoso(f: FormosoTela, hoje: Date): EstadoRio {
  const medidos = f.dias.filter((d) => d.transparencia != null || d.nivel != null)
  const ultimo = medidos.length ? medidos.reduce((m, d) => (d.data > m.data ? d : m)) : null
  if (!ultimo) return { tom: "neutro", resumo: "Sem coleta", frase: "Sem coletas", apoio: null, recente: false }
  const dias = differenceInCalendarDays(hoje, parseISO(`${ultimo.data}T12:00:00`))
  if (dias > DIAS_COLETA_VALE) return { tom: "neutro", resumo: "Sem coleta", frase: "Sem coleta recente", apoio: `Última coleta ${quando(ultimo.data, hoje)}`, recente: false }
  const n = normalDoFormoso(f, hoje)
  const agua = transparenciaDaAgua(ultimo.transparencia)
  const alto = ultimo.nivel != null && n.nivel != null && ultimo.nivel >= n.nivel.p90
  const balneario = estadoDoBalneario(f, hoje)
  const mes = mesPorExtenso(hoje)
  const dia = quando(ultimo.data, hoje)
  const fundo = ultimo.transparencia != null
    ? `${dia === "hoje" ? "Hoje" : (dia ?? "").charAt(0).toUpperCase() + (dia ?? "").slice(1)} dá para ver ${metros(ultimo.transparencia * 100)} de fundo` +
      (n.transparencia ? `; o normal em ${mes} é ${metros(n.transparencia.p50 * 100)}` : "")
    : `Coleta ${dia}`
  const tons = [agua.tom, alto ? "atencao" : "ok", balneario?.tom ?? "ok"] as Tom[]
  return {
    tom: tons.reduce((a, b) => (PESO_TOM[b] < PESO_TOM[a] ? b : a)),
    resumo: balneario?.fechado ? (balneario.frase.includes("interditado") ? "Interditado" : "Fechado") : RESUMO_DA_COLETA[agua.frase] ?? "Sem medida",
    frase: alto ? `${agua.frase}, rio alto` : agua.frase,
    apoio: fundo,
    recente: true,
  }
}

const PESO_TOM: Record<Tom, number> = { crit: 0, atencao: 1, ok: 2, neutro: 3 }

/** a água pela transparência do disco, com a régua de sempre (components/situacao/estado.ts) */
function transparenciaDaAgua(m: number | null): { tom: Tom; frase: string } {
  return m == null ? { tom: "neutro", frase: "Sem medida da água" } : aguaDaColeta({ chave: "formoso", turbidez: null, secchi: m, visibilidade: null })
}

// ── A série dos gráficos ──────────────────────────────────────────────────────────────────────────────────────────────

/** um dia do gráfico: AAAA-MM-DD no horário daqui e o valor (null sem medida nesse dia) */
export interface ValorDoDia { dia: string; valor: number | null }

/** os DIAS_GRAFICO dias até hoje, do mais velho ao mais novo (hoje é o último) */
export function diasDoGrafico(hoje: Date): string[] {
  return Array.from({ length: DIAS_GRAFICO }, (_, i) => format(new Date(hoje.getTime() - (DIAS_GRAFICO - 1 - i) * 86_400_000), "yyyy-MM-dd"))
}

/** a chuva de cada dia na estação da ANA: a soma das horas do dia; null no dia sem nenhuma leitura de chuva */
export function chuvaPorDiaNaEstacao(t: TelemetriaRio, hoje: Date): ValorDoDia[] {
  const soma = new Map<string, number>()
  for (const l of t.leituras) {
    if (l.chuva == null || !Number.isFinite(l.chuva)) continue
    const dia = format(new Date(l.quando), "yyyy-MM-dd")
    soma.set(dia, (soma.get(dia) ?? 0) + Math.max(0, l.chuva))
  }
  return diasDoGrafico(hoje).map((dia) => ({ dia, valor: soma.has(dia) ? soma.get(dia)! : null }))
}

/**
 * a chuva das últimas 24 horas na estação da ANA, para o círculo dela na cena da chuva, junto das estações do tempo. Null quando a
 * estação está parada (a última chuva mandada tem mais de 3 horas) ou não mandou chuva no dia: o círculo não mostra medida velha
 */
export function chuva24hNaEstacao(t: TelemetriaRio, hoje: Date): number | null {
  const agora = hoje.getTime()
  const doDia = t.leituras.filter((l) => l.chuva != null && Number.isFinite(l.chuva) && agora - new Date(l.quando).getTime() < 24 * 3_600_000)
  if (doDia.length === 0) return null
  const ultima = Math.max(...doDia.map((l) => new Date(l.quando).getTime()))
  if (agora - ultima > 3 * 3_600_000) return null
  return doDia.reduce((a, l) => a + Math.max(0, l.chuva!), 0)
}

/** uma medida do Formoso em cada dia do gráfico */
export function serieDoFormoso(f: FormosoTela, hoje: Date, campo: "transparencia" | "nivel" | "chuva"): ValorDoDia[] {
  const porDia = new Map(f.dias.map((d) => [d.data, d[campo]]))
  return diasDoGrafico(hoje).map((dia) => ({ dia, valor: porDia.get(dia) ?? null }))
}

/** os dias em que o balneário esteve fechado, dentro do gráfico (para a faixa vermelha atrás das linhas), com a palavra da equipe */
export function diasFechados(f: FormosoTela, hoje: Date): { de: string; ate: string; como: string }[] {
  const primeiro = diasDoGrafico(hoje)[0]
  return fechamentos(f.dias).filter((x) => x.ate >= primeiro).map(({ de, ate, como }) => ({ de: de < primeiro ? primeiro : de, ate, como }))
}

/** a faixa do normal do Miranda num dia (a régua do mês dele), em cm */
export const normalDoMiranda = (dia: string): FaixaNormal => REGUA_MIRANDA[parseISO(`${dia}T12:00:00`).getMonth()]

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
  /** o Formoso dia a dia, quando o ponto é o do Balneário Municipal */
  formoso: FormosoTela | null
  /** o balneário fechado ou reaberto há pouco */
  balneario: { tom: Tom; frase: string; fechado: boolean } | null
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
export function pontosDosRios(telemetria: TelemetriaRio[], estacoes: EstacaoTela[], hoje: Date, formoso?: FormosoTela | null): PontoDeRio[] {
  // o Formoso dia a dia, quando veio: diz mais do que a última coleta sozinha
  const dias = formoso && formoso.dias.length > 0 ? formoso : null
  return [
    ...telemetria.map((t): PontoDeRio => ({
      id: `ana-${t.estacao}`, rio: t.nome, titulo: t.nome, onde: t.onde, ponto: t.ponto, estado: estadoTelemetria(t, hoje), telemetria: t,
      formoso: null, balneario: null,
    })),
    ...estacoes.filter((e) => e.data).map((e): PontoDeRio => {
      const doFormoso = e.chave === "formoso" ? dias : null
      return {
        id: `coleta-${e.chave}`,
        rio: RIO_DA_COLETA[e.chave].rio,
        titulo: e.chave === "cure" ? e.nome : RIO_DA_COLETA[e.chave].rio,
        onde: RIO_DA_COLETA[e.chave].onde,
        ponto: e.ponto ?? null,
        estado: doFormoso ? estadoFormoso(doFormoso, hoje) : estadoColeta(e, hoje),
        telemetria: null,
        formoso: doFormoso,
        balneario: doFormoso ? estadoDoBalneario(doFormoso, hoje) : null,
      }
    }),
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
