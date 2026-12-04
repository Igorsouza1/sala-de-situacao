import {
  chuva24h,
  chuvaDas24hNasEstacoes,
  chuvaHoraAHora,
  chuvaDeAgora,
  linhaDas24h,
  proximasHoras,
  vaiChover,
  type HoraPrevisao,
  contarFocos,
  focosPorDia,
  focosPorImovel,
  fraseDoImovel,
  historicoDeFocos,
  historicoDeDesmate,
  alertasPorImovel,
  fraseDoDesmate,
  nomeDoImovel,
  type ImovelTela,
  desatualizado,
  diaDaPrevisao,
  estadoDesmatamento,
  estadoEstacao,
  estadoFocos,
  intensidadeCalor,
  intensidadeChuva,
  vento,
  daEsquerdaParaDireita,
  montarBoletim,
  previsao,
  ultimas24h,
  type AlertaTela,
  type EstacaoClima,
  type DadosTela,
  type FocoTela,
} from "@/lib/tela/boletim"
import { lerResposta } from "@/lib/tela/previsao"

// quinta-feira, 3 de dezembro de 2026, meio-dia
const HOJE = new Date(2026, 11, 3, 12, 0, 0)
const BBOX: [number, number, number, number] = [-56.9, -21.4, -56.1, -20.5]

const foco = (data: string, codImovel: string | null = null): FocoTela => ({ lat: -21, lon: -56.5, data, hora: "0412", codImovel })

const base = (extra: Partial<DadosTela> = {}): DadosTela => ({
  regiao: { id: 1, nome: "Bonito", uf: "MS", brasaoUrl: null, bbox: BBOX, centro: [-56.5, -21], contorno: null, vizinhos: null, unidades: [] },
  nuvens: null,
  focos: [],
  imoveis: [],
  focosDesde: null,
  desmatamentoDesde: null,
  alertas: [],
  estacoes: [],
  clima: [],
  previsao: null,
  geradoEm: HOJE.toISOString(),
  ...extra,
})

describe("chuva das últimas 24 horas", () => {
  it("diz em palavras, do seco ao muito forte", () => {
    expect(chuva24h(null)).toEqual({ tom: "neutro", frase: "Sem leitura de chuva" })
    expect(chuva24h(0)).toEqual({ tom: "ok", frase: "Não choveu nas últimas 24 horas" })
    expect(chuva24h(2.4).frase).toBe("Chuva fraca nas últimas 24 horas: 2,4 mm")
    expect(chuva24h(12).frase).toBe("Choveu 12 mm nas últimas 24 horas")
    expect(chuva24h(22)).toEqual({ tom: "ok", frase: "Choveu 22 mm nas últimas 24 horas" })
    expect(chuva24h(31)).toEqual({ tom: "atencao", frase: "Chuva volumosa nas últimas 24 horas: 31 mm" })
    expect(chuva24h(60)).toEqual({ tom: "crit", frase: "Chuva forte nas últimas 24 horas: 60 mm" })
  })
})

describe("previsão", () => {
  it("o dia em palavras", () => {
    expect(diaDaPrevisao("2026-12-03", HOJE)).toBe("hoje")
    expect(diaDaPrevisao("2026-12-04", HOJE)).toBe("amanhã")
    expect(diaDaPrevisao("2026-12-05", HOJE)).toBe("no sábado")
    expect(diaDaPrevisao("2026-12-07", HOJE)).toBe("na segunda-feira")
  })

  it("avisa a chuva forte antes da fraca", () => {
    const dias = [
      { data: "2026-12-03", chuvaMm: 0, probabilidade: 10, tMax: 33, tMin: 22 },
      { data: "2026-12-04", chuvaMm: 4, probabilidade: 60, tMax: 30, tMin: 21 },
      { data: "2026-12-05", chuvaMm: 35, probabilidade: 80, tMax: 27, tMin: 20 },
    ]
    expect(previsao(dias, HOJE)).toEqual({ tom: "atencao", frase: "Chuva volumosa prevista no sábado: 35 mm" })
    expect(previsao(dias.slice(0, 2), HOJE)).toEqual({ tom: "ok", frase: "Previsão de chuva amanhã: 4 mm" })
  })

  it("a mesma régua da chuva que caiu: 22 mm é chuva comum, 50 é forte e vem antes da volumosa", () => {
    const dia = (data: string, chuvaMm: number) => ({ data, chuvaMm, probabilidade: 80, tMax: 30, tMin: 21 })
    expect(previsao([dia("2026-12-04", 22)], HOJE)).toEqual({ tom: "ok", frase: "Previsão de chuva amanhã: 22 mm" })
    expect(previsao([dia("2026-12-04", 30), dia("2026-12-05", 55)], HOJE)).toEqual({ tom: "crit", frase: "Chuva forte prevista no sábado: 55 mm" })
  })

  it("chuva pouco provável não conta", () => {
    const dias = [{ data: "2026-12-04", chuvaMm: 3, probabilidade: 20, tMax: 30, tMin: 21 }]
    expect(previsao(dias, HOJE).frase).toBe("Sem previsão de chuva nos próximos dias")
  })

  it("dia que já passou não é previsão", () => {
    const dias = [{ data: "2026-12-02", chuvaMm: 40, probabilidade: 90, tMax: 30, tMin: 21 }]
    expect(previsao(dias, HOJE).frase).toBe("Sem previsão de chuva nos próximos dias")
  })
})

describe("focos de calor", () => {
  it("conta desde ontem, na semana e no mês", () => {
    const focos = [foco("2026-12-03"), foco("2026-12-02"), foco("2026-11-30"), foco("2026-11-10")]
    expect(contarFocos(focos, HOJE)).toEqual({ desdeOntem: 2, semana: 3, mes: 4, ultimo: "2026-12-03" })
  })

  it("foco desde ontem é crítico; só na semana, atenção; só no mês, tudo certo", () => {
    expect(estadoFocos([foco("2026-12-02")], HOJE)).toMatchObject({ tom: "crit", frase: "1 foco de calor desde ontem" })
    expect(estadoFocos([foco("2026-11-29")], HOJE)).toMatchObject({ tom: "atencao", frase: "1 foco de calor nos últimos 7 dias", apoio: "Último foco há 4 dias" })
    expect(estadoFocos([foco("2026-11-15")], HOJE)).toMatchObject({ tom: "ok", frase: "Nenhum foco de calor nos últimos 7 dias" })
    expect(estadoFocos([], HOJE)).toMatchObject({ tom: "ok", frase: "Nenhum foco de calor nos últimos 30 dias" })
  })
})

describe("focos por imóvel rural", () => {
  const imovel = (cod: string, extra: Partial<ImovelTela> = {}): ImovelTela => ({
    cod, nome: null, areaHa: 1240, bbox: [-56.6, -21.1, -56.5, -21], centro: [-56.55, -21.05], geometria: null,
    focosPorAno: [], alertas: [], desmatePorAno: [], ...extra,
  })

  it("agrupa os 30 dias por imóvel: mais focos primeiro, no empate o mais novo; conta os de fora", () => {
    const focos = [
      foco("2026-12-01", "A"), foco("2026-11-20", "A"),
      foco("2026-12-02", "B"), foco("2026-12-03", "C"), foco("2026-11-28", "C"),
      foco("2026-12-03"), foco("2026-10-01", "B"), foco("2026-12-01", "SEM-DESENHO"),
    ]
    const r = focosPorImovel(focos, [imovel("A"), imovel("B"), imovel("C")], HOJE)
    expect(r.imoveis.map((g) => [g.imovel.cod, g.focos, g.ultimo])).toEqual([["C", 2, "2026-12-03"], ["A", 2, "2026-12-01"], ["B", 1, "2026-12-02"]])
    expect(r.fora).toBe(1)
    expect(r.imoveis[0].porDia).toHaveLength(31)
    expect(r.imoveis[0].porDia[30]).toBe(1)
  })

  it("o dia de 30 dias atrás é o primeiro traço; hoje, o último", () => {
    const d = focosPorDia([foco("2026-11-03"), foco("2026-12-03"), foco("2026-12-03")], HOJE)
    expect([d[0], d[30]]).toEqual([1, 2])
  })

  it("o nome é o dado ao imóvel, senão o tamanho; nunca o código do CAR", () => {
    expect(nomeDoImovel(imovel("MS-1", { nome: "Fazenda Boa Vista" }))).toBe("Fazenda Boa Vista")
    expect(nomeDoImovel(imovel("MS-1"))).toBe("Imóvel de 1.240 hectares")
    expect(nomeDoImovel(imovel("MS-1", { areaHa: null }))).toBe("Imóvel rural sem nome")
  })

  it("a frase diz quantos e quando foi o último; o tamanho vai embaixo só se o nome não disse", () => {
    const g = (n: number, nome: string | null) => ({ imovel: imovel("A", { nome }), focos: n, ultimo: "2026-12-01", porDia: [] })
    expect(fraseDoImovel(g(3, "Fazenda Boa Vista"), HOJE)).toEqual({ frase: "3 focos de calor, o último há 2 dias", apoio: "Imóvel de 1.240 hectares" })
    expect(fraseDoImovel(g(1, null), HOJE)).toEqual({ frase: "1 foco de calor, há 2 dias", apoio: null })
  })

  it("o histórico mostra os três últimos anos, sem começar antes do primeiro foco que temos", () => {
    const i = imovel("A", { focosPorAno: [{ ano: 2024, focos: 12 }, { ano: 2026, focos: 5 }] })
    expect(historicoDeFocos(i, "2020-01-01", HOJE)).toEqual([
      { ano: 2024, valor: 12, atual: false }, { ano: 2025, valor: 0, atual: false }, { ano: 2026, valor: 5, atual: true },
    ])
    expect(historicoDeFocos(i, "2025-08-10", HOJE).map((a) => a.ano)).toEqual([2025, 2026])
    // dado só deste ano: uma barra, a deste ano
    expect(historicoDeFocos(i, "2026-03-01", HOJE).map((a) => a.ano)).toEqual([2026])
  })

  it("a cena dos focos: a visão dos 30 dias e depois até 4 imóveis, um de cada vez, somando o tempo", () => {
    const cods = ["A", "B", "C", "D", "E"]
    const focos = cods.flatMap((c, k) => Array.from({ length: 5 - k }, () => foco("2026-12-01", c)))
    const b = montarBoletim(base({ focos, imoveis: cods.map((c) => imovel(c)) }), HOJE)
    const cena = b.cenas.find((c) => c.id === "focos")!
    expect(cena.passos?.map((p) => p.imovel)).toEqual([null, "A", "B", "C", "D"])
    expect(cena.segundos).toBe(8 + 4 * 9)
    expect(cena.passos?.[0].enquadrar).toEqual(cena.enquadrar)
    // o imóvel inteiro, com folga em volta
    const [x0, y0, x1, y1] = cena.passos![1].enquadrar
    expect(x0).toBeLessThan(-56.6)
    expect(y1).toBeGreaterThan(-21)
    expect(x1 - x0).toBeLessThan(0.2)
  })

  it("sem foco em imóvel, a cena fica numa vez só, como antes", () => {
    const b = montarBoletim(base({ focos: [foco("2026-12-01")] }), HOJE)
    const cena = b.cenas.find((c) => c.id === "focos")!
    expect(cena.passos).toBeUndefined()
    expect(cena.segundos).toBe(15)
  })
})

describe("desmatamento por imóvel rural", () => {
  const alerta = (id: string, data: string, ha: number): AlertaTela => ({ id, ha, data, centro: [-56.5, -21], geometria: null })
  const imovel = (cod: string, alertas: { id: string; ha: number }[], extra: Partial<ImovelTela> = {}): ImovelTela => ({
    cod, nome: null, areaHa: 800, bbox: [-56.6, -21.1, -56.5, -21], centro: [-56.55, -21.05], geometria: null,
    focosPorAno: [], alertas, desmatePorAno: [], ...extra,
  })

  it("agrupa os alertas do mês pelo pedaço dentro de cada imóvel: mais hectares primeiro; conta os de fora", () => {
    const alertas = [alerta("1", "2026-11-25", 10), alerta("2", "2026-12-01", 3), alerta("3", "2026-11-20", 4), alerta("4", "2026-06-01", 50)]
    const imoveis = [
      imovel("A", [{ id: "2", ha: 3 }]),
      // o alerta 1 na divisa: 6 hectares em B, 4 em C
      imovel("B", [{ id: "1", ha: 6 }]),
      imovel("C", [{ id: "1", ha: 4 }, { id: "4", ha: 50 }]),
      // só o fio da divisa: não conta
      imovel("D", [{ id: "2", ha: 0.01 }]),
    ]
    const r = alertasPorImovel(alertas, imoveis, HOJE)
    expect(r.imoveis.map((g) => [g.imovel.cod, g.ha, g.ultimo])).toEqual([["B", 6, "2026-11-25"], ["C", 4, "2026-11-25"], ["A", 3, "2026-12-01"]])
    expect(r.fora).toEqual({ alertas: 1, ha: 4 })
  })

  it("a frase diz quantos hectares e quando; com mais de um alerta, quantos", () => {
    const g = (n: number) => ({
      imovel: imovel("A", [], { nome: "Fazenda Boa Vista" }),
      alertas: Array.from({ length: n }, (_, k) => ({ id: String(k), ha: 2, data: "2026-12-01" })),
      ha: 2 * n,
      ultimo: "2026-12-01",
    })
    expect(fraseDoDesmate(g(1), HOJE)).toEqual({ frase: "2 hectares desmatados, há 2 dias", apoio: "Imóvel de 800 hectares" })
    expect(fraseDoDesmate(g(3), HOJE).frase).toBe("6 hectares em 3 alertas, o último há 2 dias")
  })

  it("o histórico soma os hectares de cada ano, sem começar antes do primeiro alerta que temos", () => {
    const i = imovel("A", [], { desmatePorAno: [{ ano: 2025, ha: 7.5 }] })
    expect(historicoDeDesmate(i, "2019-01-01", HOJE).map((a) => [a.ano, a.valor])).toEqual([[2024, 0], [2025, 7.5], [2026, 0]])
  })

  it("a cena do desmatamento anda como a dos focos: a visão do mês e um imóvel de cada vez", () => {
    const b = montarBoletim(base({
      alertas: [alerta("1", "2026-11-25", 10), alerta("2", "2026-12-01", 3)],
      imoveis: [imovel("A", [{ id: "2", ha: 3 }]), imovel("B", [{ id: "1", ha: 9 }])],
    }), HOJE)
    const cena = b.cenas.find((c) => c.id === "desmatamento")!
    expect(cena.passos?.map((p) => p.imovel)).toEqual([null, "B", "A"])
    expect(cena.segundos).toBe(8 + 2 * 9)
    expect(cena.tom).toBe("atencao")
  })
})

describe("desmatamento", () => {
  const alerta = (data: string, ha: number) => ({ id: data, ha, data, centro: [-56.5, -21] as [number, number], geometria: null })

  it("alerta do último mês pede atenção, com a área somada", () => {
    const r = estadoDesmatamento([alerta("2026-11-20", 3.2), alerta("2026-11-25", 1.3), alerta("2026-05-01", 9)], HOJE)
    expect(r).toMatchObject({ tom: "atencao", frase: "2 alertas de desmatamento no último mês", apoio: "4,5 hectares no total" })
  })

  it("sem alerta recente diz quando foi o último", () => {
    expect(estadoDesmatamento([alerta("2026-09-01", 12)], HOJE)).toMatchObject({ tom: "ok", apoio: "Último alerta em 1 de setembro de 2026, com 12 hectares" })
  })
})

describe("estações", () => {
  it("leitura velha não descreve o rio de agora", () => {
    const e = { chave: "formoso" as const, nome: "Rio Formoso", turbidez: 2, visibilidade: null }
    expect(estadoEstacao({ ...e, data: "2026-12-01" }, HOJE)).toMatchObject({ tom: "ok", frase: "Água clara", recente: true })
    expect(estadoEstacao({ ...e, data: "2026-09-01" }, HOJE)).toMatchObject({ tom: "neutro", frase: "Sem coleta recente", recente: false })
    expect(estadoEstacao({ ...e, data: null }, HOJE)).toMatchObject({ frase: "Sem coletas", recente: false })
  })
})

describe("montarBoletim", () => {
  it("sempre abre com a visão geral da região", () => {
    const b = montarBoletim(base(), HOJE)
    expect(b.cenas[0]).toMatchObject({ id: "abertura", titulo: "Bonito agora", enquadrar: BBOX })
  })

  it("assunto sem novidade não vira cena, só linha da abertura; a chuva, os focos e o desmatamento valem o ano inteiro", () => {
    const b = montarBoletim(base(), HOJE)
    expect(b.cenas.map((c) => c.id)).toEqual(["abertura", "tempo", "desmatamento", "focos"])
    expect(b.cenas.find((c) => c.id === "tempo")?.segundos).toBe(32)
    // sem foco nem alerta no mês, as duas cenas são curtas e enquadram o município
    expect(b.cenas.find((c) => c.id === "focos")).toMatchObject({ tom: "ok", segundos: 8, enquadrar: BBOX })
    expect(b.cenas.find((c) => c.id === "desmatamento")).toMatchObject({ tom: "ok", segundos: 8, enquadrar: BBOX })
    expect(b.manchetes.map((m) => m.assunto)).toEqual(["focos", "desmatamento"])
  })

  it("a ordem é fixa, mesmo com foco grave: agora, chuva, desmatamento, focos; o mapa enquadra os focos", () => {
    const b = montarBoletim(base({
      focos: [foco("2026-12-03", "MS-123")],
      previsao: { chuva24h: 0, dias: [{ data: "2026-12-04", chuvaMm: 0, probabilidade: 0, tMax: 34, tMin: 23 }], horas: [] },
    }), HOJE)
    expect(b.cenas.map((c) => c.id)).toEqual(["abertura", "tempo", "desmatamento", "focos"])
    const focos = b.cenas[3]
    expect(focos.enquadrar).toEqual([-56.54, -21.04, -56.46, -20.96])
    expect(focos.linhas.map((l) => l.frase)).toContain("1 foco caiu dentro de imóvel rural do CAR")
    expect(b.cenas[0].tom).toBe("crit")
  })

  it("rios só viram cena com coleta recente", () => {
    const velho = montarBoletim(base({ estacoes: [{ chave: "prata", nome: "Rio da Prata", data: "2026-06-01", turbidez: 1, visibilidade: null }] }), HOJE)
    expect(velho.cenas.map((c) => c.id)).not.toContain("rios")
    const novo = montarBoletim(base({ estacoes: [{ chave: "prata", nome: "Rio da Prata", data: "2026-12-02", turbidez: 9, visibilidade: null }] }), HOJE)
    expect(novo.cenas.find((c) => c.id === "rios")?.frase).toBe("Rio da Prata: água turva")
  })
})

describe("últimas 24 horas (a abertura)", () => {
  const alerta24 = (data: string, ha: number): AlertaTela => ({ id: data, ha, data, centro: [-56.5, -21], geometria: null })
  const chuva = (mm: number | null) => ({ chuva24h: mm, dias: [], horas: [] })

  it("dia calmo: o que aconteceu primeiro, o que não aconteceu junto numa frase só", () => {
    const r = ultimas24h(base({ previsao: chuva(9.6) }), HOJE)
    expect(r.frase).toBe("Choveu 9,6 mm. Nenhum foco de calor e nenhum alerta de desmatamento.")
    expect(r.placar.map((p) => [p.assunto, p.valor, p.unidade, p.tom])).toEqual([
      ["chuva", "9,6", "mm", "ok"],
      ["focos", "0", "focos", "ok"],
      ["desmatamento", "0", "alertas", "ok"],
    ])
  })

  it("o grave vem antes da chuva, e o foco antigo não conta", () => {
    const r = ultimas24h(base({
      previsao: chuva(0),
      focos: [foco("2026-12-03", "MS-1"), foco("2026-12-02"), foco("2026-11-20")],
      alertas: [alerta24("2026-12-03", 14.2), alerta24("2026-10-01", 3)],
    }), HOJE)
    expect(r.frase).toBe("2 focos de calor desde ontem. 1 alerta de desmatamento novo, com 14 hectares. Não choveu.")
    expect(r.placar[1]).toMatchObject({ valor: "2", unidade: "focos", tom: "crit", apoio: "1 em imóvel rural" })
    expect(r.placar[2]).toMatchObject({ valor: "1", unidade: "alerta", tom: "atencao", apoio: "14 hectares" })
  })

  it("sem leitura de chuva não inventa número", () => {
    const r = ultimas24h(base(), HOJE)
    expect(r.frase).toBe("Nenhum foco de calor e nenhum alerta de desmatamento.")
    expect(r.placar[0]).toMatchObject({ valor: null, tom: "neutro" })
  })

  it("a chuva medida nas estações vale mais que a estimada, e diz o maior registro", () => {
    const est = (id: string, chuva: number | null): EstacaoClima => ({
      id, ponto: [-56.5, -21], temperatura: 27, tMax24h: 31, tMin24h: 21, chuva24h: chuva, chuvaAgora: null, ventoDe: null, ventoKmh: null, leituraEm: HOJE.toISOString(),
    })
    const r = ultimas24h(base({ previsao: chuva(9.6), clima: [est("a", 0.8), est("b", 8), est("c", null)] }), HOJE)
    expect(r.frase).toBe("Choveu até 8 mm. Nenhum foco de calor e nenhum alerta de desmatamento.")
    expect(r.placar[0]).toMatchObject({ valor: "8", apoio: "O maior registro entre 2 estações" })
    const uma = ultimas24h(base({ clima: [est("a", 3)] }), HOJE)
    expect(uma.frase.startsWith("Chuva fraca") || uma.frase.startsWith("Choveu 3 mm")).toBe(true)
    expect(uma.placar[0].apoio).toBe("Medida na estação do tempo")
  })

  it("a abertura fala com a mesma frase", () => {
    expect(montarBoletim(base({ previsao: chuva(9.6) }), HOJE).cenas[0].frase).toBe("Choveu 9,6 mm. Nenhum foco de calor e nenhum alerta de desmatamento.")
  })
})

describe("desatualizado", () => {
  it("dado de mais de uma hora é dito como velho", () => {
    expect(desatualizado(new Date(HOJE.getTime() - 30 * 60_000).toISOString(), HOJE)).toBe(false)
    expect(desatualizado(new Date(HOJE.getTime() - 90 * 60_000).toISOString(), HOJE)).toBe(true)
  })
})

describe("leitura do Open-Meteo", () => {
  it("soma só as horas das últimas 24 horas, no fuso da região", () => {
    // Campo Grande é UTC-4: 12h locais de 3/12 = 16h UTC
    const agora = new Date(Date.UTC(2026, 11, 3, 16, 0, 0))
    const r = lerResposta({
      utc_offset_seconds: -4 * 3600,
      hourly: {
        time: ["2026-12-02T12:00", "2026-12-02T13:00", "2026-12-03T12:00", "2026-12-03T13:00"],
        precipitation: [5, 2, 1.5, 9],
      },
      daily: { time: ["2026-12-03"], precipitation_sum: [3], precipitation_probability_max: [40], temperature_2m_max: [31], temperature_2m_min: [21] },
    }, agora)
    // 12h de ontem fica de fora (exatamente 24 h atrás); 13h de ontem e 12h de hoje entram; 13h de hoje ainda não terminou
    expect(r.chuva24h).toBe(3.5)
    // hoje é o que falta até a meia-noite: só a hora "13:00", que ainda corre (sem chance por hora, fica a do dia)
    expect(r.dias).toEqual([{ data: "2026-12-03", chuvaMm: 9, probabilidade: 40, tMax: 31, tMin: 21 }])
  })

  it("hoje é o resto do dia: às 22h, a chuva da madrugada que o modelo somou não conta mais", () => {
    // 22h locais de 3/12 = 2h UTC de 4/12
    const agora = new Date(Date.UTC(2026, 11, 4, 2, 0, 0))
    const r = lerResposta({
      utc_offset_seconds: -4 * 3600,
      hourly: {
        time: ["2026-12-03T03:00", "2026-12-03T04:00", "2026-12-03T23:00", "2026-12-04T00:00", "2026-12-04T01:00"],
        precipitation: [10, 5, 0.2, 0.3, 8],
        precipitation_probability: [90, 90, 20, 30, 95],
      },
      daily: { time: ["2026-12-03", "2026-12-04"], precipitation_sum: [15, 20], precipitation_probability_max: [90, 95] },
    }, agora)
    // entram as horas que terminam às 23h e à meia-noite; a de 1h já é amanhã, e amanhã fica com o total do modelo
    expect(r.dias.map((d) => [d.data, d.chuvaMm, d.probabilidade])).toEqual([["2026-12-03", 0.5, 30], ["2026-12-04", 20, 95]])
  })

  it("as próximas horas começam na hora que está correndo, com a hora local em que cada uma começa", () => {
    // 12h30 locais: a hora "13:00" (chuva das 12h às 13h) ainda corre; a "12:00" já terminou
    const agora = new Date(Date.UTC(2026, 11, 3, 16, 30, 0))
    const r = lerResposta({
      utc_offset_seconds: -4 * 3600,
      hourly: { time: ["2026-12-03T12:00", "2026-12-03T13:00", "2026-12-03T14:00"], precipitation: [1, 0.2, null], precipitation_probability: [90, 30, 80] },
    }, agora)
    expect(r.horas).toEqual([
      { inicio: "2026-12-03T12:00", chuvaMm: 0.2, probabilidade: 30 },
      { inicio: "2026-12-03T13:00", chuvaMm: 0, probabilidade: 80 },
    ])
  })
})

describe("a cor do círculo da estação", () => {
  it("o calor vai do leve (até 20°) ao cheio (36° ou mais)", () => {
    expect(intensidadeCalor(15)).toBe(0)
    expect(intensidadeCalor(20)).toBe(0)
    expect(intensidadeCalor(28)).toBeCloseTo(0.5)
    expect(intensidadeCalor(36)).toBe(1)
    expect(intensidadeCalor(41)).toBe(1)
    expect(intensidadeCalor(null)).toBeNull()
  })

  it("a chuva: seco é zero, 2 mm já se nota, 25 mm ou mais é cheio", () => {
    expect(intensidadeChuva(0)).toBe(0)
    expect(intensidadeChuva(0.1)).toBe(0)
    expect(intensidadeChuva(2)!).toBeGreaterThan(0.25)
    expect(intensidadeChuva(25)).toBe(1)
    expect(intensidadeChuva(60)).toBe(1)
    expect(intensidadeChuva(null)).toBeNull()
  })
})

describe("o vento da estação", () => {
  it("a seta aponta para onde o vento vai: o vento que vem do norte aponta para o sul", () => {
    expect(vento(0, 12)).toEqual({ giro: 180, texto: "12 km/h", rumo: "vem do norte" })
    expect(vento(315, 8.4)).toEqual({ giro: 135, texto: "8 km/h", rumo: "vem do noroeste" })
  })

  it("quase parado é calmo, sem seta", () => {
    expect(vento(90, 1.2)).toEqual({ giro: null, texto: "Calmo", rumo: null })
  })

  it("sem velocidade, nada; sem direção, só a velocidade", () => {
    expect(vento(90, null)).toBeNull()
    expect(vento(null, 10)).toEqual({ giro: null, texto: "10 km/h", rumo: null })
  })
})

describe("a ordem das estações no painel", () => {
  it("é a do mapa: da esquerda (oeste) para a direita (leste)", () => {
    const e = (id: string, lon: number) => ({ id, ponto: [lon, -21] as [number, number] })
    expect(daEsquerdaParaDireita([e("cidade", -56.48), e("leste", -56.3), e("oeste", -56.7)]).map((x) => x.id)).toEqual(["oeste", "cidade", "leste"])
  })
})

describe("vai chover? a frase diz o dia, e a barra acesa é esse dia", () => {
  const h = (inicio: string, mm: number): HoraPrevisao => ({ inicio, chuvaMm: mm, probabilidade: 90 })
  const d = (data: string, chuvaMm: number) => ({ data, chuvaMm, probabilidade: 80, tMax: 30, tMin: 21 })
  // hoje 5,2 (o que falta do dia), amanhã 14, sábado 15: antes a frase falava de amanhã e a barra acesa era a de sábado
  const dias = [d("2026-12-03", 5.2), d("2026-12-04", 14), d("2026-12-05", 15), d("2026-12-06", 13)]

  it("chuva nas próximas horas: diz o dia e acende ele", () => {
    const horas = [h("2026-12-03T13:00", 0), h("2026-12-04T02:00", 0), h("2026-12-04T03:00", 3), h("2026-12-04T04:00", 0)]
    expect(vaiChover(horas, dias, HOJE)).toEqual({ tom: "ok", frase: "Chuva amanhã, a partir das 3h", apoio: null, destaque: "2026-12-04" })
    expect(vaiChover([h("2026-12-03T13:00", 0), h("2026-12-03T19:00", 12)], dias, HOJE)).toMatchObject({ tom: "atencao", frase: "Chuva forte hoje, a partir das 19h", destaque: "2026-12-03" })
    expect(vaiChover([h("2026-12-03T12:00", 2), h("2026-12-03T13:00", 2), h("2026-12-03T14:00", 0)], dias, HOJE)).toMatchObject({ frase: "Chuva agora, até as 14h", destaque: "2026-12-03" })
  })

  it("sem chuva nas próximas horas: o próximo dia com chuva (hoje é só o que falta dele)", () => {
    // a chuva de hoje já caiu: o resto do dia vem sem chuva
    const semResto = [d("2026-12-03", 0), ...dias.slice(1)]
    expect(vaiChover([h("2026-12-03T13:00", 0)], semResto, HOJE)).toEqual({ tom: "ok", frase: "Próxima chuva amanhã: 14 mm", apoio: null, destaque: "2026-12-04" })
    // chuva no fim do dia, depois das horas que a frase olha: hoje mesmo
    expect(vaiChover([h("2026-12-03T13:00", 0)], dias, HOJE)).toMatchObject({ frase: "Próxima chuva hoje: 5,2 mm", destaque: "2026-12-03" })
    expect(vaiChover(null, dias, HOJE)).toMatchObject({ frase: "Chuva prevista hoje: 5,2 mm", destaque: "2026-12-03" })
  })

  it("a chuva forte de outro dia vira o apoio, e o estado pega o mais grave", () => {
    const horas = [h("2026-12-03T13:00", 0), h("2026-12-04T03:00", 3)]
    expect(vaiChover(horas, [d("2026-12-04", 6), d("2026-12-05", 60)], HOJE)).toEqual({
      tom: "crit", frase: "Chuva amanhã, a partir das 3h", apoio: "Chuva forte prevista no sábado: 60 mm", destaque: "2026-12-04",
    })
  })

  it("sem chuva nenhuma, nada aceso", () => {
    expect(vaiChover([h("2026-12-03T13:00", 0)], [d("2026-12-04", 0)], HOJE)).toEqual({ tom: "ok", frase: "Sem chuva nos próximos dias", apoio: null, destaque: null })
    expect(vaiChover(null, null, HOJE)).toMatchObject({ tom: "neutro", frase: "Sem previsão do tempo" })
  })
})

describe("vai chover nas próximas horas?", () => {
  // as horas a partir das 12h de 3/12
  const horas = (mm: number[], prob: (number | null)[] = []): HoraPrevisao[] =>
    mm.map((v, i) => ({ inicio: `2026-12-03T${String(12 + i).padStart(2, "0")}:00`, chuvaMm: v, probabilidade: prob[i] ?? 80 }))

  it("sem a previsão por hora, quem responde são os dias", () => {
    expect(proximasHoras([], HOJE)).toBeNull()
  })

  it("diz a partir de quando", () => {
    expect(proximasHoras(horas([0, 0, 0, 2, 3, 0]), HOJE)).toEqual({ tom: "ok", frase: "Chuva prevista a partir das 15h" })
  })

  it("chuva que já começa: até quando, ou o tempo todo", () => {
    expect(proximasHoras(horas([1, 2, 0]), HOJE)).toEqual({ tom: "ok", frase: "Chuva prevista agora, até as 14h" })
    expect(proximasHoras(horas([1, 2, 3]), HOJE)).toEqual({ tom: "ok", frase: "Chuva prevista agora e nas próximas horas" })
  })

  it("chuva de 10 mm numa hora é forte e pede atenção", () => {
    expect(proximasHoras(horas([0, 12, 4, 0]), HOJE)).toEqual({ tom: "atencao", frase: "Chuva forte prevista a partir das 13h" })
  })

  it("chance baixa ou garoa não contam", () => {
    expect(proximasHoras(horas([3, 0.2, 0], [20, 90, 90]), HOJE)).toEqual({ tom: "ok", frase: "Sem chuva prevista nas próximas horas" })
  })

  it("passando da meia-noite", () => {
    const h = (inicio: string, mm: number): HoraPrevisao => ({ inicio, chuvaMm: mm, probabilidade: 90 })
    expect(proximasHoras([h("2026-12-03T23:00", 0), h("2026-12-04T00:00", 0), h("2026-12-04T01:00", 0), h("2026-12-04T02:00", 4)], HOJE)?.frase).toBe("Chuva prevista a partir das 2h de amanhã")
    expect(proximasHoras([h("2026-12-03T23:00", 0), h("2026-12-04T00:00", 4)], HOJE)?.frase).toBe("Chuva prevista a partir da meia-noite")
    expect(proximasHoras([h("2026-12-03T23:00", 4), h("2026-12-04T00:00", 4), h("2026-12-04T01:00", 0)], HOJE)?.frase).toBe("Chuva prevista agora, até a 1h de amanhã")
  })
})

describe("a chuva nas estações, por hora e nas 24 horas", () => {
  const est = (id: string, porHora: number | null, h24: number | null, leitura = "2026-12-03T15:19:00Z", horas: { fim: string; mm: number }[] | null = null): EstacaoClima => ({
    id, ponto: [-56.5, -21], temperatura: 27, tMax24h: 31, tMin24h: 21, chuva24h: h24, chuvaAgora: porHora, ventoDe: null, ventoKmh: null,
    leituraEm: leitura, chuvaHoras: horas,
  })
  // 15h19 UTC é 11h19 em Campo Grande; o teste roda no fuso da máquina, então a hora esperada vem do mesmo Date
  const h = (iso: string) => `${new Date(iso).getHours()}h`

  it("está chovendo? em palavras, sem mm por hora, dizendo onde e de que leitura é", () => {
    expect(chuvaDeAgora([est("a", 1.2, 3), est("b", 0, 0), est("c", 0.4, 1, "2026-12-03T14:19:00Z")])).toEqual({
      tom: "ok", frase: "Chuva fraca agora", apoio: `Em 2 de 3 estações, na leitura das ${h("2026-12-03T15:19:00Z")}`,
    })
    expect(chuvaDeAgora([est("a", 3, 8)])).toMatchObject({ frase: "Chuva moderada agora", apoio: `Na estação, na leitura das ${h("2026-12-03T15:19:00Z")}` })
    expect(chuvaDeAgora([est("a", 12, 30)])).toMatchObject({ tom: "atencao", frase: "Chuva forte agora" })
    expect(chuvaDeAgora([est("a", 0, 0), est("b", 0, 0)])).toEqual({ tom: "ok", frase: "Não está chovendo", apoio: `Na leitura das ${h("2026-12-03T15:19:00Z")}` })
    expect(chuvaDeAgora([est("a", null, 0)])).toEqual({ tom: "neutro", frase: "Sem leitura de chuva agora", apoio: null })
  })

  it("hora a hora: o maior registro entre as estações em cada hora, as 24 horas que terminam na mais nova", () => {
    const serie = chuvaHoraAHora([
      est("a", 0, 1, undefined, [{ fim: "2026-12-03T13:19:00Z", mm: 0.4 }, { fim: "2026-12-03T14:19:00Z", mm: 0.2 }, { fim: "2026-12-03T15:19:00Z", mm: 0 }]),
      // fecha a hora em outro minuto: 13h51 é a hora que começou às 12h51, a mesma das 13h
      est("b", 0, 1, undefined, [{ fim: "2026-12-03T13:51:00Z", mm: 0.9 }]),
    ])
    expect(serie).toHaveLength(24)
    expect(serie?.slice(-3).map((x) => [x.inicio.toISOString(), x.mm])).toEqual([
      ["2026-12-03T12:00:00.000Z", 0.4],
      ["2026-12-03T13:00:00.000Z", 0.9],
      ["2026-12-03T14:00:00.000Z", 0],
    ])
    expect(serie?.[0].mm).toBeNull()
    expect(chuvaHoraAHora([est("a", 0, 1)])).toBeNull()
  })

  it("24 horas: quanto (o maior registro) e entre que horas choveu", () => {
    const serie = chuvaHoraAHora([est("a", 0, 1, undefined, [{ fim: "2026-12-03T13:19:00Z", mm: 0.6 }, { fim: "2026-12-03T14:19:00Z", mm: 0.4 }])])
    expect(chuvaDas24hNasEstacoes([est("a", 0, 1), est("b", 0, 0.8)], serie)).toEqual({
      tom: "ok", frase: "Choveu até 1 mm", apoio: `Entre ${h("2026-12-03T12:00:00Z")} e ${h("2026-12-03T14:00:00Z")}`,
    })
    expect(chuvaDas24hNasEstacoes([est("a", 0, 1), est("b", 0, 0.8)], null)).toMatchObject({ apoio: "O maior registro entre 2 estações" })
    expect(chuvaDas24hNasEstacoes([est("a", 0, 60)], null)).toEqual({ tom: "crit", frase: "Chuva forte: 60 mm", apoio: null })
    expect(chuvaDas24hNasEstacoes([est("a", 0, 0), est("b", 0, 0.1)], null)).toEqual({ tom: "ok", frase: "Não choveu", apoio: "Em nenhuma das 2 estações" })
  })

  it("24 horas numa linha só: quanto e, com a série, das tantas às tantas", () => {
    const serie = chuvaHoraAHora([est("a", 0, 1, undefined, [{ fim: "2026-12-03T13:19:00Z", mm: 0.6 }, { fim: "2026-12-03T14:19:00Z", mm: 0.4 }])])
    expect(linhaDas24h([est("a", 0, 1), est("b", 0, 0.8)], serie)).toEqual({
      tom: "ok", texto: `Choveu até 1 mm, das ${h("2026-12-03T12:00:00Z")} às ${h("2026-12-03T14:00:00Z")}`,
    })
    expect(linhaDas24h([est("a", 0, 1), est("b", 0, 0.8)], null)).toEqual({ tom: "ok", texto: "Choveu até 1 mm" })
    expect(linhaDas24h([est("a", 0, 0)], serie)).toEqual({ tom: "ok", texto: "Não choveu" })
    expect(linhaDas24h([est("a", 0, null)], null)).toEqual({ tom: "neutro", texto: "Sem leitura de chuva" })
  })
})
