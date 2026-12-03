// As estações de tempo da tela, pelo Weather Underground (estações pessoais, PWS): as contas, puras e sem dependência. Rodam na
// Edge Function tela-clima-sync (Deno) e no teste do app (Jest).
//
// A COTA manda (correção: "só temos 1500 por mês e ainda vou colocar mais estações"). Cada estação custa UM pedido por leitura (o
// histórico por hora traz tudo: a chuva de cada hora, a temperatura, o vento), e o intervalo entre leituras sai da cota dividida
// pelo número de estações (intervaloDeLeitura): mais estações, leituras mais espaçadas, o mesmo gasto no mês.

/** a cota de pedidos por mês da chave do Weather Underground */
export const COTA_MES_PADRAO = 1500
/** quanto da cota a tela se permite: o resto fica para a lista semanal das estações, para testes e para imprevistos */
const USO_DA_COTA = 0.8
/** a estação cuja última leitura é mais velha que o intervalo mais isso está desligada: não aparece */
export const FOLGA_DESLIGADA_MS = 3 * 3600_000

export interface HoraWU {
  obsTimeUtc: string
  /** de onde o vento vem, em média na hora (0 = norte) */
  winddirAvg?: number | null
  metric: {
    precipTotal: number | null
    tempHigh: number | null
    tempLow: number | null
    tempAvg?: number | null
    windspeedAvg?: number | null
    /** a maior intensidade da chuva na hora, mm/h */
    precipRate?: number | null
  }
}

/**
 * De quanto em quanto tempo cada estação é lida para caber na cota do mês: estações × leituras no mês ≤ 80% da cota. De meia em
 * meia hora, nunca menos de uma hora. Com 1500 por mês: 3 estações, de 2 em 2 horas; 6 estações, de 4 em 4.
 */
export function intervaloDeLeitura(estacoes: number, cotaMes: number = COTA_MES_PADRAO): number {
  const leiturasNoMes = (cotaMes * USO_DA_COTA) / Math.max(1, estacoes)
  const horas = Math.max(1, (30 * 24) / leiturasNoMes)
  return (Math.ceil(horas * 2) / 2) * 3600_000
}

/** a chuva de uma hora: quando a hora terminou (ISO) e quanto choveu nela, em mm */
export interface HoraDeChuva {
  fim: string
  mm: number
}

/**
 * A chuva de cada hora nas últimas 24 horas, da mais velha para a mais nova. O Weather Underground dá o acumulado do dia (zera à
 * meia-noite local) no fim de cada hora; a chuva de cada hora é a diferença para a hora anterior (no começo do dia, o próprio
 * acumulado). Só as horas que terminaram dentro da janela (agora − 24 h, agora]. Vem no mesmo pedido de sempre: não gasta cota.
 */
export function chuvaPorHora(horas: HoraWU[], agora: Date): HoraDeChuva[] {
  const desde = agora.getTime() - 24 * 3600_000
  const ordenadas = [...horas].filter((h) => h.metric?.precipTotal != null).sort((a, b) => a.obsTimeUtc.localeCompare(b.obsTimeUtc))
  const saida: HoraDeChuva[] = []
  for (let i = 0; i < ordenadas.length; i++) {
    const t = new Date(ordenadas[i].obsTimeUtc).getTime()
    const total = ordenadas[i].metric.precipTotal as number
    const anterior = i > 0 ? (ordenadas[i - 1].metric.precipTotal as number) : 0
    // o acumulado caiu: virou o dia e zerou, então a hora vale o acumulado novo
    const daHora = total >= anterior ? total - anterior : total
    if (t > desde && t <= agora.getTime()) saida.push({ fim: ordenadas[i].obsTimeUtc, mm: Math.round(daHora * 100) / 100 })
  }
  return saida
}

/** chuva medida nas últimas 24 horas: a soma das horas (chuvaPorHora); sem nenhuma hora na janela, null */
export function chuvaDas24h(horas: HoraWU[], agora: Date): number | null {
  const daJanela = chuvaPorHora(horas, agora)
  if (daJanela.length === 0) return null
  return Math.round(daJanela.reduce((s, h) => s + h.mm, 0) * 10) / 10
}

/** máxima e mínima das horas dentro das últimas 24 horas */
export function extremosDas24h(horas: HoraWU[], agora: Date): { tMax: number | null; tMin: number | null } {
  const desde = agora.getTime() - 24 * 3600_000
  const janela = horas.filter((h) => {
    const t = new Date(h.obsTimeUtc).getTime()
    return t > desde && t <= agora.getTime()
  })
  const altas = janela.map((h) => h.metric.tempHigh).filter((v): v is number => v != null)
  const baixas = janela.map((h) => h.metric.tempLow).filter((v): v is number => v != null)
  return { tMax: altas.length ? Math.max(...altas) : null, tMin: baixas.length ? Math.min(...baixas) : null }
}

/** a leitura de uma estação, do jeito que a tela mostra */
export interface LeituraEstacao {
  temperatura: number | null
  tMax24h: number | null
  tMin24h: number | null
  chuva24h: number | null
  /** a chuva de cada hora das últimas 24 horas, da mais velha para a mais nova */
  chuvaHoras: HoraDeChuva[]
  /** a maior intensidade da chuva na última hora, mm/h */
  chuvaAgora: number | null
  /** de onde o vento vem, em graus (0 = norte) */
  ventoDe: number | null
  ventoKmh: number | null
  /** a hora da última leitura (ISO) */
  leituraEm: string
}

/**
 * O histórico por hora de uma estação vira a leitura da tela. As 24 horas são as que terminam na última leitura: entre um pedido
 * e outro a janela não anda sozinha e não "perde" a chuva que ainda não foi lida. Sem nenhuma hora, null.
 */
export function leituraDaEstacao(horas: HoraWU[]): LeituraEstacao | null {
  const h = [...horas].sort((a, b) => a.obsTimeUtc.localeCompare(b.obsTimeUtc))
  const ultima = h[h.length - 1]
  if (!ultima) return null
  const fim = new Date(ultima.obsTimeUtc)
  const { tMax, tMin } = extremosDas24h(h, fim)
  return {
    temperatura: ultima.metric?.tempAvg ?? null,
    tMax24h: tMax,
    tMin24h: tMin,
    chuva24h: chuvaDas24h(h, fim),
    chuvaHoras: chuvaPorHora(h, fim),
    chuvaAgora: ultima.metric?.precipRate ?? null,
    ventoDe: ultima.winddirAvg ?? null,
    ventoKmh: ultima.metric?.windspeedAvg ?? null,
    leituraEm: ultima.obsTimeUtc,
  }
}
