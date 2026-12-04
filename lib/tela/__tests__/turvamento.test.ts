import { FAIXAS, chuvaQuePesa, faixaDaChuva, previsaoDoTurvamento, vezes } from "../turvamento"
import type { EstacaoClima, PrevisaoTela } from "../boletim"
import type { DiaFormoso, FormosoTela } from "../rios"

// quinta, 3 de dezembro de 2026, 18h daqui
const HOJE = new Date(2026, 11, 3, 18, 0, 0)
const hora = (h: number, mm: number) => ({ fim: new Date(2026, 11, 3, h, 0, 0).toISOString(), mm })

const dia = (data: string, chuva: number | null, transparencia: number | null = 3): DiaFormoso => ({ data, transparencia, nivel: 1.2, chuva, observacao: null })
const formoso = (dias: DiaFormoso[]): FormosoTela => ({ dias, normal: Array.from({ length: 12 }, () => ({ transparencia: null, nivel: null })) })
const previsao = (hoje: number, amanha: number): PrevisaoTela => ({
  chuva24h: null,
  dias: [
    { data: "2026-12-03", chuvaMm: hoje, probabilidade: null, tMax: null, tMin: null },
    { data: "2026-12-04", chuvaMm: amanha, probabilidade: null, tMax: null, tMin: null },
  ],
  horas: [],
})
const estacao = (chuvaHoras: { fim: string; mm: number }[], chuva24h: number | null = null): EstacaoClima => ({
  id: "x", ponto: [-56.48, -21.12], temperatura: 28, tMax24h: null, tMin24h: null, chuva24h, chuvaHoras, chuvaAgora: null, ventoDe: null, ventoKmh: null,
  leituraEm: HOJE.toISOString(),
})
const SECO = formoso(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"].map((d) => dia(d, 0)))

describe("a conta da chuva que pesa", () => {
  it("a do dia inteira, cada dia antes 0,7 da do seguinte; só cinco dias contam", () => {
    expect(chuvaQuePesa([10, 10])).toBeCloseTo(17)
    expect(chuvaQuePesa([0, 0, 0, 0, 0, 100])).toBe(0)
    expect(chuvaQuePesa([null, 20])).toBeCloseTo(14)
  })

  it("as faixas: abaixo de 30 mm o risco é baixo, de 30 a 50 médio, de 50 para cima alto", () => {
    expect(faixaDaChuva(29.9).risco).toBe("baixo")
    expect(faixaDaChuva(30).risco).toBe("medio")
    expect(faixaDaChuva(50).risco).toBe("alto")
    expect(FAIXAS[FAIXAS.length - 1].ate).toBe(Infinity)
  })

  it("a conta da faixa em palavras", () => {
    expect(vezes(17, 1091)).toBe("quase nunca")
    expect(vezes(13, 89)).toBe("em 1 de cada 7 vezes")
    expect(vezes(27, 50)).toBe("em metade das vezes")
    expect(vezes(7, 10)).toBe("em 7 de cada 10 vezes")
  })
})

describe("a previsão do Formoso no balneário", () => {
  it("tempo seco: não deve turvar, com a conta de quase nunca", () => {
    const p = previsaoDoTurvamento(SECO, previsao(0, 2), [estacao([])], HOJE)!
    expect(p).toMatchObject({ tom: "ok", frase: "Não deve turvar nos próximos dois dias", apoio: "Com chuva assim, a água quase nunca turvou desde 2022" })
    expect(p.dias.map((d) => [d.rotulo, d.risco])).toEqual([["Amanhã cedo", "baixo"], ["Depois de amanhã", "baixo"]])
  })

  it("chuva forte hoje: o que as estações mediram desde a manhã e o que ainda vem somam na medida de amanhã", () => {
    // 30 mm nas estações desde as 7h (a média delas) e 25 mm previstos para o resto do dia
    const p = previsaoDoTurvamento(SECO, previsao(25, 0), [estacao([hora(6, 50), hora(9, 20), hora(10, 10)]), estacao([hora(9, 30)])], HOJE)!
    expect(p.dias[0]).toMatchObject({ risco: "alto", chuvaAteLa: 55 })
    expect(p).toMatchObject({ tom: "crit", frase: "Risco alto de turvar amanhã", apoio: "Com chuva assim, a água turvou em metade das vezes desde 2022" })
  })

  it("chuva prevista para amanhã: o risco é de depois de amanhã, com a chuva de antes pesando", () => {
    const molhado = formoso([...SECO.dias.slice(0, 4), dia("2026-12-03", 20)])
    const p = previsaoDoTurvamento(molhado, previsao(0, 25), [estacao([])], HOJE)!
    // amanhã: 0,7 × 20 = 14 (baixo); depois: 25 + 0,49 × 20 = 34,8 (médio)
    expect(p.dias.map((d) => d.risco)).toEqual(["baixo", "medio"])
    expect(p).toMatchObject({ tom: "atencao", frase: "Pode turvar depois de amanhã", apoio: "Com chuva assim, a água turvou em 1 de cada 7 vezes desde 2022" })
  })

  it("a água amanheceu turva hoje: amanhã fica no médio no mínimo, e a tela diz por quê", () => {
    const turva = formoso([...SECO.dias.slice(0, 4), dia("2026-12-03", 0, 0.9)])
    const p = previsaoDoTurvamento(turva, previsao(0, 0), [estacao([])], HOJE)!
    expect(p.dias[0].risco).toBe("medio")
    expect(p.apoio).toBe("A água amanheceu turva hoje; costuma clarear em um ou dois dias sem chuva")
  })

  it("sem a planilha de hoje, a chuva das últimas 24 horas das estações faz as vezes dela", () => {
    const semHoje = formoso(SECO.dias.slice(0, 4))
    const p = previsaoDoTurvamento(semHoje, previsao(0, 0), [estacao([], 40), estacao([], 30)], HOJE)!
    // 0,7 × 35 = 24,5 amanhã (baixo); depois, 0,49 × 35 = 17,2 (baixo)
    expect(p.dias.map((d) => d.risco)).toEqual(["baixo", "baixo"])
    const forte = previsaoDoTurvamento(semHoje, previsao(0, 0), [estacao([], 80)], HOJE)!
    expect(forte.dias[0].risco).toBe("alto")
  })

  it("sem a planilha ou sem a previsão, nada: a tela não inventa", () => {
    expect(previsaoDoTurvamento(null, previsao(0, 0), [], HOJE)).toBeNull()
    expect(previsaoDoTurvamento(SECO, null, [], HOJE)).toBeNull()
  })
})

describe("de madrugada", () => {
  it("antes das 7h a próxima medida é a de hoje cedo: a chuva prevista hora a hora até lá conta nela", () => {
    const madrugada = new Date(2026, 11, 4, 1, 0, 0)
    const horas = [2, 3, 4, 5, 6, 7, 8].map((h) => ({ inicio: `2026-12-04T${String(h).padStart(2, "0")}:00`, chuvaMm: 10, probabilidade: null }))
    const p = previsaoDoTurvamento(SECO, { chuva24h: null, dias: [{ data: "2026-12-04", chuvaMm: 70, probabilidade: null, tMax: null, tMin: null }], horas }, [estacao([])], madrugada)!
    // das 2h às 7h: 50 mm na medida de hoje cedo; o resto do dia (20 mm) vai para a de amanhã
    expect(p.dias.map((d) => [d.rotulo, d.risco, d.chuvaAteLa])).toEqual([["Hoje cedo", "alto", 50], ["Amanhã", "alto", 20]])
    expect(p.frase).toBe("Risco alto de turvar hoje cedo")
  })
})

describe("para onde a transparência caminha", () => {
  it("sai da última medida e anda pela chuva de cada medida que vem: pouca chuva quase não mexe, chuva forte derruba", () => {
    const hoje3m = formoso([...SECO.dias.slice(0, 4), dia("2026-12-03", 0, 3)])
    const seco = previsaoDoTurvamento(hoje3m, previsao(0, 0), [estacao([])], HOJE)!.caminho!
    expect(seco.desde).toEqual({ dia: "2026-12-03", transparencia: 3 })
    expect(seco.pontos.map((p) => [p.dia, p.transparencia])).toEqual([["2026-12-04", 3], ["2026-12-05", 3]])

    // 65 mm até amanhã cedo: a água cai para 0,56 da de hoje, com a faixa de 0,34 a 0,8
    const forte = previsaoDoTurvamento(hoje3m, previsao(65, 0), [estacao([])], HOJE)!.caminho!
    expect(forte.pontos[0]).toEqual({ dia: "2026-12-04", transparencia: 1.68, de: 1.02, ate: 2.4 })
  })

  it("sem medida nos últimos dias, sem linha: ela não sai de um valor velho", () => {
    const velho = formoso([dia("2026-11-25", 0, 3), ...["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"].map((d) => dia(d, 0, null))])
    expect(previsaoDoTurvamento(velho, previsao(0, 0), [estacao([])], HOJE)!.caminho).toBeNull()
  })
})
