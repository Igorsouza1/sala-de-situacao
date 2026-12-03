import { chuvaDas24h, extremosDas24h, pontoDentro, type HoraWU } from "@/lib/tela/clima"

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
