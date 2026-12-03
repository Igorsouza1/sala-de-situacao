// as contas das estações moram na Edge Function tela-clima-sync (supabase/functions/_shared, sem dependência, para rodar no Deno)
import { chuvaDas24h, chuvaPorHora, extremosDas24h, intervaloDeLeitura, leituraDaEstacao, type HoraWU } from "@/supabase/functions/_shared/tela-clima"
import { pontoDentro } from "@/supabase/functions/_shared/tela-nuvens"

// o acumulado do dia, como o Weather Underground manda (zera à meia-noite local; Campo Grande é UTC-4)
const hora = (utc: string, total: number, alta = 25, baixa = 20): HoraWU => ({ obsTimeUtc: utc, metric: { precipTotal: total, tempHigh: alta, tempLow: baixa } })

describe("chuva medida nas últimas 24 horas", () => {
  // agora: 3/12 às 12h locais = 16h UTC
  const agora = new Date("2026-12-03T16:00:00Z")
  const horas = [
    hora("2026-12-02T14:59:57Z", 0),     // 10h59 de ontem: fora da janela
    hora("2026-12-02T15:59:57Z", 11.81), // 11h59 de ontem: fora (11,81 choveu antes das 12h de ontem)
    hora("2026-12-02T16:59:57Z", 16.99), // 12h59 de ontem: 5,18 dentro
    hora("2026-12-02T17:59:58Z", 19.0),  // 2,01 dentro
    hora("2026-12-03T03:59:57Z", 19.0),  // 23h59 de ontem
    hora("2026-12-03T04:59:57Z", 0),     // virou o dia: zerou
    hora("2026-12-03T07:59:58Z", 0.79),  // 0,79 hoje
    hora("2026-12-03T15:55:04Z", 0.79, 28.2, 26.8),
  ]

  it("soma a chuva de cada hora dentro da janela, atravessando a meia-noite", () => {
    expect(chuvaDas24h(horas, agora)).toBe(8)
  })

  it("sem horas, sem número", () => {
    expect(chuvaDas24h([], agora)).toBeNull()
  })

  it("a chuva de cada hora da janela, da mais velha para a mais nova (a que vira o dia vale o acumulado novo)", () => {
    expect(chuvaPorHora(horas, agora)).toEqual([
      { fim: "2026-12-02T16:59:57Z", mm: 5.18 },
      { fim: "2026-12-02T17:59:58Z", mm: 2.01 },
      { fim: "2026-12-03T03:59:57Z", mm: 0 },
      { fim: "2026-12-03T04:59:57Z", mm: 0 },
      { fim: "2026-12-03T07:59:58Z", mm: 0.79 },
      { fim: "2026-12-03T15:55:04Z", mm: 0 },
    ])
  })

  it("máxima e mínima só das últimas 24 horas", () => {
    expect(extremosDas24h(horas, agora)).toEqual({ tMax: 28.2, tMin: 20 })
  })
})

describe("ponto dentro do município", () => {
  const quadrado = { type: "Polygon" as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] }
  it("respeita o buraco e a coleção", () => {
    expect(pontoDentro([2, 2], quadrado)).toBe(true)
    expect(pontoDentro([5, 5], quadrado)).toBe(false)
    expect(pontoDentro([12, 2], quadrado)).toBe(false)
    expect(pontoDentro([2, 2], { type: "GeometryCollection", geometries: [quadrado] })).toBe(true)
  })
})

describe("cada estação lida a um intervalo que cabe na cota do mês", () => {
  const HORA = 3600_000
  const pedidosNoMes = (estacoes: number, cota: number) => estacoes * ((30 * 24 * HORA) / intervaloDeLeitura(estacoes, cota))

  it("com 1500 por mês: 3 estações de 2 em 2 horas, 6 de 4 em 4", () => {
    expect(intervaloDeLeitura(3, 1500)).toBe(2 * HORA)
    expect(intervaloDeLeitura(6, 1500)).toBe(4 * HORA)
  })

  it("mais estações não estouram a cota: o intervalo cresce", () => {
    for (const n of [1, 2, 3, 4, 5, 8, 12, 20]) expect(pedidosNoMes(n, 1500)).toBeLessThanOrEqual(1500 * 0.8)
  })

  it("nunca mais de uma leitura por hora, nem sem estação", () => {
    expect(intervaloDeLeitura(1, 45_000)).toBe(HORA)
    expect(intervaloDeLeitura(0, 1500)).toBeGreaterThanOrEqual(HORA)
  })
})

describe("o histórico por hora vira a leitura da tela", () => {
  const hora = (iso: string, precipTotal: number, extra: Partial<HoraWU["metric"]> = {}, winddirAvg: number | null = null): HoraWU => ({
    obsTimeUtc: iso,
    winddirAvg,
    metric: { precipTotal, tempHigh: 30, tempLow: 20, tempAvg: 25, windspeedAvg: 6, precipRate: 0, ...extra },
  })

  it("a última hora dá a temperatura, o vento e a chuva de agora; as 24 horas terminam nela", () => {
    const l = leituraDaEstacao([
      hora("2026-12-03T10:59:00Z", 2, { tempAvg: 24 }),
      hora("2026-12-03T12:59:00Z", 7, { tempAvg: 28, precipRate: 4.2, tempHigh: 31 }, 90),
      hora("2026-12-03T11:59:00Z", 5, { tempLow: 19 }),
    ])
    expect(l).toEqual({
      temperatura: 28,
      tMax24h: 31,
      tMin24h: 19,
      chuva24h: 7,
      chuvaHoras: [
        { fim: "2026-12-03T10:59:00Z", mm: 2 },
        { fim: "2026-12-03T11:59:00Z", mm: 3 },
        { fim: "2026-12-03T12:59:00Z", mm: 2 },
      ],
      chuvaAgora: 4.2,
      ventoDe: 90,
      ventoKmh: 6,
      leituraEm: "2026-12-03T12:59:00Z",
    })
  })

  it("sem nenhuma hora, não há leitura", () => {
    expect(leituraDaEstacao([])).toBeNull()
  })
})
