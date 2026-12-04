import {
  chuva24hNaEstacao,
  chuvaPorDiaNaEstacao,
  diasDoGrafico,
  diasFechados,
  estadoDoBalneario,
  estadoFormoso,
  pontosDosRios,
  serieDoFormoso,
  DIAS_GRAFICO,
  type DiaFormoso,
  type FormosoTela,
  type TelemetriaRio,
} from "../rios"

// 3 de dezembro de 2026, 18h no horário de Campo Grande
const HOJE = new Date("2026-12-03T22:00:00Z")

/** o normal de dezembro e de novembro como na planilha de 2024 para cá; os outros meses sem medida */
const NORMAL: FormosoTela["normal"] = Array.from({ length: 12 }, (_, i) =>
  i === 11 ? { transparencia: { p10: 1.74, p50: 3.2, p90: 3.36 }, nivel: { p10: 1, p50: 1.1, p90: 1.2 } }
    : i === 10 ? { transparencia: { p10: 1.28, p50: 3.2, p90: 3.5 }, nivel: { p10: 0.96, p50: 1.06, p90: 1.3 } }
      : { transparencia: null, nivel: null })

const dia = (data: string, extra: Partial<DiaFormoso> = {}): DiaFormoso => ({ data, transparencia: 3.5, nivel: 1.18, chuva: 0, observacao: null, ...extra })
const formoso = (dias: DiaFormoso[]): FormosoTela => ({ dias, normal: NORMAL })

// novembro de 2026 como foi: água clara até as chuvas, o balneário interditado de 19/11 a 1/12 (um dia sem anotação no meio)
const NOVEMBRO = formoso([
  dia("2026-11-14", { transparencia: 3.5, nivel: 1.2 }),
  dia("2026-11-19", { transparencia: 1.6, nivel: 1.3, chuva: 30, observacao: "Interditado" }),
  dia("2026-11-20", { transparencia: 1.05, nivel: 1.34, observacao: "Interditado" }),
  dia("2026-11-21", { transparencia: 2, nivel: 1.3, observacao: "Interditado" }),
  dia("2026-11-22", { transparencia: 2.5, nivel: 1.28, chuva: 2 }),
  dia("2026-11-23", { transparencia: 0.6, nivel: 1.35, chuva: 58, observacao: "Interditado" }),
  ...["24", "25", "26", "27", "28", "29", "30"].map((d) => dia(`2026-11-${d}`, { transparencia: 1, nivel: 1.4, observacao: "Interditado" })),
  dia("2026-12-01", { transparencia: 1.5, nivel: 1.39, observacao: "interditado" }),
  dia("2026-12-02", { transparencia: 1.8, nivel: 1.37 }),
  dia("2026-12-03", { transparencia: 1.7, nivel: 1.39, chuva: 15 }),
])

describe("o balneário", () => {
  it("interditado no último dia da planilha: desde quando, contando os dias sem anotação no meio", () => {
    const hoje = formoso(NOVEMBRO.dias.filter((d) => d.data <= "2026-12-01"))
    expect(estadoDoBalneario(hoje, HOJE)).toEqual({ tom: "crit", frase: "Balneário interditado desde 19 de novembro", fechado: true })
  })

  it("reaberto há pouco: a notícia de que voltou, com quantos dias ficou fechado", () => {
    expect(estadoDoBalneario(NOVEMBRO, HOJE)).toEqual({ tom: "ok", frase: "Balneário reaberto ontem, depois de 13 dias interditado", fechado: false })
  })

  it("reaberto há mais de uma semana, ou nunca fechado: nada a dizer; fechado para manutenção é fechado", () => {
    expect(estadoDoBalneario(formoso([dia("2026-11-10", { observacao: "Interditado" }), dia("2026-11-20")]), HOJE)).toBeNull()
    expect(estadoDoBalneario(formoso([dia("2026-12-03")]), HOJE)).toBeNull()
    expect(estadoDoBalneario(formoso([dia("2026-12-03", { observacao: "Fechado para manutenção." })]), HOJE)).toMatchObject({
      frase: "Balneário fechado hoje", fechado: true,
    })
    expect(estadoDoBalneario(formoso([dia("2026-12-03", { observacao: "Medições não realizadas" })]), HOJE)).toBeNull()
  })

  it("os dias fechados no gráfico, com o começo cortado no primeiro dia dele", () => {
    expect(diasFechados(NOVEMBRO, HOJE)).toEqual([{ de: "2026-11-19", ate: "2026-12-01", como: "interditado" }])
    const antigo = formoso([dia("2026-10-20", { observacao: "Interditado" }), dia("2026-11-06", { observacao: "Interditado" })])
    expect(diasFechados(antigo, HOJE)).toEqual([{ de: "2026-11-06", ate: "2026-11-06", como: "interditado" }])
  })
})

describe("o Formoso dia a dia", () => {
  it("a água pela transparência, comparada com o normal do mês; a régua acima do normal é rio alto", () => {
    expect(estadoFormoso(NOVEMBRO, HOJE)).toEqual({
      tom: "atencao",
      resumo: "Pouco turva",
      frase: "Água um pouco turva, rio alto",
      apoio: "Hoje dá para ver 1,7 m de fundo; o normal em dezembro é 3,2 m",
      recente: true,
    })
  })

  it("interditado, a coluna da lista diz isso (é o que mais importa) e o tom é o do balneário", () => {
    const fechado = formoso([dia("2026-12-03", { transparencia: 3.4, nivel: 1.1, observacao: "Interditado" })])
    expect(estadoFormoso(fechado, HOJE)).toMatchObject({ tom: "crit", resumo: "Interditado", frase: "Água clara" })
  })

  it("a medida de ontem diz que é de ontem; sem medida há mais de um mês, diz quando foi a última", () => {
    expect(estadoFormoso(formoso([dia("2026-12-02", { transparencia: 3 })]), HOJE).apoio).toBe("Ontem dá para ver 3,0 m de fundo; o normal em dezembro é 3,2 m")
    expect(estadoFormoso(formoso([dia("2026-10-01")]), HOJE)).toMatchObject({ tom: "neutro", resumo: "Sem coleta", recente: false })
  })

  it("a série do gráfico: um valor por dia dos últimos 30, null no dia sem anotação", () => {
    const s = serieDoFormoso(NOVEMBRO, HOJE, "transparencia")
    expect(s).toHaveLength(DIAS_GRAFICO)
    expect(s[s.length - 1]).toEqual({ dia: "2026-12-03", valor: 1.7 })
    expect(s.find((d) => d.dia === "2026-11-17")).toEqual({ dia: "2026-11-17", valor: null })
    expect(diasDoGrafico(HOJE)[0]).toBe("2026-11-04")
  })

  it("o ponto do balneário usa o dia a dia quando ele veio", () => {
    const [p] = pontosDosRios([], [{ chave: "formoso", nome: "Rio Formoso", data: "2026-12-03", turbidez: null, secchi: 1.7, visibilidade: null, ponto: [-56.45, -21.17] }], HOJE, NOVEMBRO)
    expect(p).toMatchObject({ id: "coleta-formoso", formoso: NOVEMBRO, balneario: { fechado: false } })
    expect(p.estado.frase).toBe("Água um pouco turva, rio alto")
  })
})

describe("a chuva na estação da ANA", () => {
  it("a soma das horas de cada dia daqui; dia sem leitura de chuva é null, não zero", () => {
    const hora = (iso: string, chuva: number | null) => ({ quando: iso, cm: 500, vazao: null, chuva })
    const t: TelemetriaRio = {
      estacao: "66900000", nome: "Rio Miranda", onde: "Estrada MT-738", ponto: [-56.09, -20.76],
      leituras: [hora("2026-11-25T14:00:00Z", 20), hora("2026-11-25T15:00:00Z", 39.8), hora("2026-11-26T14:00:00Z", 0), hora("2026-11-27T14:00:00Z", null)],
    }
    const s = chuvaPorDiaNaEstacao(t, HOJE)
    expect(s.find((d) => d.dia === "2026-11-25")?.valor).toBeCloseTo(59.8)
    expect(s.find((d) => d.dia === "2026-11-26")?.valor).toBe(0)
    expect(s.find((d) => d.dia === "2026-11-27")?.valor).toBeNull()
  })

  it("as últimas 24 horas para o círculo da cena da chuva; estação parada há mais de 3 horas não mostra medida", () => {
    const hora = (iso: string, chuva: number | null) => ({ quando: iso, cm: 500, vazao: null, chuva })
    const t = (leituras: ReturnType<typeof hora>[]): TelemetriaRio => ({ estacao: "66900000", nome: "Rio Miranda", onde: "Estrada MT-738", ponto: [-56.09, -20.76], leituras })
    // a leitura de anteontem fica de fora; a de hora sem chuva mandada não conta
    expect(chuva24hNaEstacao(t([hora("2026-12-02T10:00:00Z", 30), hora("2026-12-03T04:00:00Z", 12.5), hora("2026-12-03T20:00:00Z", 0.4), hora("2026-12-03T21:00:00Z", null)]), HOJE)).toBeCloseTo(12.9)
    expect(chuva24hNaEstacao(t([hora("2026-12-03T21:00:00Z", 0)]), HOJE)).toBe(0)
    expect(chuva24hNaEstacao(t([hora("2026-12-03T17:00:00Z", 5)]), HOJE)).toBeNull()
    expect(chuva24hNaEstacao(t([hora("2026-12-03T21:00:00Z", null)]), HOJE)).toBeNull()
  })
})
