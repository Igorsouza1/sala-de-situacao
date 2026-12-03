import { dataDaAna, leiturasDaAna } from "@/supabase/functions/_shared/tela-rios"
import { montarBoletim, type DadosTela, type EstacaoTela } from "../boletim"
import { estadoColeta, estadoTelemetria, picoRecente, pontosDosRios, tendenciaDoNivel, type TelemetriaRio } from "../rios"

// 3 de dezembro de 2026, 18h no horário de Campo Grande
const HOJE = new Date("2026-12-03T22:00:00Z")

/** uma leitura por hora, de `horas` atrás até agora, com o nível dado pela função de quantas horas atrás */
function miranda(horas: number, nivel: (h: number) => number): TelemetriaRio {
  const leituras = Array.from({ length: horas + 1 }, (_, k) => {
    const h = horas - k
    return { quando: new Date(HOJE.getTime() - h * 3_600_000).toISOString(), cm: nivel(h), vazao: null }
  })
  return { estacao: "66900000", nome: "Rio Miranda", onde: "Estrada MT-738", ponto: [-56.09, -20.76], leituras }
}

describe("a telemetria da ANA", () => {
  const xml = `<DocumentElement>
    <DadosHidrometereologicos diffgr:id="1"><CodEstacao>66900000</CodEstacao><DataHora>2026-12-03 19:45:00 </DataHora><Vazao>421.82</Vazao><Nivel>554.00</Nivel><Chuva>0.00</Chuva></DadosHidrometereologicos>
    <DadosHidrometereologicos diffgr:id="2"><CodEstacao>66900000</CodEstacao><DataHora>2026-12-03 19:30:00 </DataHora><Vazao /><Nivel /><Chuva /></DadosHidrometereologicos>
  </DocumentElement>`

  it("lê nível, vazão e chuva; a hora de Brasília vira UTC; leitura vazia fica de fora", () => {
    expect(leiturasDaAna(xml)).toEqual([
      { estacao: "66900000", leitura_em: "2026-12-03T22:45:00.000Z", nivel_cm: 554, vazao_m3s: 421.82, chuva_mm: 0 },
    ])
  })

  it("pede as datas como a ANA quer", () => {
    expect(dataDaAna(new Date("2026-12-03T10:00:00Z"))).toBe("03/12/2026")
  })
})

describe("o nível do Miranda", () => {
  it("compara com o normal do mês: em dezembro, 5,5 m é acima do normal; baixando, se caiu nas últimas 6 horas", () => {
    const t = miranda(48, (h) => 554 + h * 3)
    expect(tendenciaDoNivel(t.leituras)).toBe("baixando")
    expect(estadoTelemetria(t, HOJE)).toMatchObject({ tom: "atencao", resumo: "Alto", frase: "Acima do normal para dezembro, baixando", recente: true })
  })

  it("acima de quase todos os dias do mês é cheia; normal e estável não diz tendência", () => {
    expect(estadoTelemetria(miranda(12, () => 830), HOJE)).toMatchObject({ tom: "crit", resumo: "Cheia", frase: "Cheia: muito acima do normal para dezembro" })
    expect(estadoTelemetria(miranda(12, () => 160), HOJE)).toMatchObject({ tom: "ok", resumo: "Normal", frase: "Normal para dezembro" })
    expect(estadoTelemetria(miranda(12, () => 90), HOJE)).toMatchObject({ tom: "atencao", resumo: "Baixo" })
  })

  it("lembra o pico dos últimos dias quando ele foi bem acima de agora", () => {
    const t = miranda(24 * 6, (h) => (h === 24 * 5 ? 830 : 554))
    expect(picoRecente(t, HOJE)?.cm).toBe(830)
    expect(estadoTelemetria(t, HOJE).apoio).toBe("5,5 m agora, chegou a 8,3 m há 5 dias")
  })

  it("sem leitura há mais de um dia e meio, diz quando foi a última e não conta como de agora", () => {
    const t = miranda(4, () => 300)
    const velho = { ...t, leituras: t.leituras.map((l) => ({ ...l, quando: new Date(new Date(l.quando).getTime() - 3 * 86_400_000).toISOString() })) }
    expect(estadoTelemetria(velho, HOJE)).toMatchObject({ tom: "neutro", resumo: "Sem leitura", recente: false, apoio: "Última leitura há 3 dias" })
  })
})

describe("as coletas", () => {
  const formoso = (data: string | null, turbidez: number | null, secchi: number | null = null): EstacaoTela =>
    ({ chave: "formoso", nome: "Rio Formoso", data, turbidez, secchi, visibilidade: null, ponto: [-56.45, -21.17] })

  it("a turbidez vira palavra; a visibilidade do disco vira profundidade", () => {
    expect(estadoColeta(formoso("2026-12-01", 2.1, 3.5), HOJE)).toMatchObject({
      tom: "ok", resumo: "Clara", frase: "Água clara", apoio: "Coleta há 2 dias, dá para ver 3,5 m de profundidade",
    })
    expect(estadoColeta(formoso("2026-12-01", 12), HOJE)).toMatchObject({ tom: "atencao", resumo: "Turva" })
  })

  it("o Formoso, que não mede turbidez, é dito pela transparência do disco", () => {
    expect(estadoColeta(formoso("2026-12-03", null, 1.7), HOJE)).toMatchObject({
      tom: "atencao", resumo: "Pouco turva", apoio: "Coleta hoje, dá para ver 1,7 m de profundidade", recente: true,
    })
    expect(estadoColeta(formoso("2026-12-03", null, 3.4), HOJE)).toMatchObject({ tom: "ok", resumo: "Clara" })
    expect(estadoColeta(formoso("2026-12-03", null, 0.5), HOJE)).toMatchObject({ tom: "crit", resumo: "Muito turva" })
  })

  it("coleta de mais de um mês diz quando foi a última", () => {
    expect(estadoColeta(formoso("2026-09-10", 2), HOJE)).toMatchObject({ tom: "neutro", resumo: "Sem coleta", recente: false })
  })

  it("os pontos: o nível primeiro, depois as coletas; o Formoso acende o Rio Formoso e o Cure, o Rio da Prata", () => {
    const pontos = pontosDosRios([miranda(12, () => 160)], [
      formoso("2026-12-01", 2),
      { chave: "cure", nome: "Ponte do Cure", data: "2026-12-02", turbidez: null, visibilidade: "cristalino", ponto: [-56.5, -21.4] },
      { chave: "prata", nome: "Rio da Prata", data: null, turbidez: null, visibilidade: null, ponto: null },
    ], HOJE)
    expect(pontos.map((p) => [p.id, p.rio, p.titulo])).toEqual([
      ["ana-66900000", "Rio Miranda", "Rio Miranda"],
      ["coleta-formoso", "Rio Formoso", "Rio Formoso"],
      ["coleta-cure", "Rio da Prata", "Ponte do Cure"],
    ])
  })
})

describe("a cena dos rios", () => {
  const BBOX: [number, number, number, number] = [-56.9, -21.5, -56, -20.5]
  const base = (extra: Partial<DadosTela> = {}): DadosTela => ({
    regiao: { id: 1, nome: "Bonito", uf: "MS", brasaoUrl: null, bbox: BBOX, centro: [-56.5, -21], contorno: null, vizinhos: null, unidades: [] },
    focos: [], imoveis: [], focosDesde: null, alertas: [], desmatamentoDesde: null, estacoes: [], clima: [], previsao: null, nuvens: null,
    geradoEm: HOJE.toISOString(), ...extra,
  })

  it("com o nível de agora: a visão do município e depois o trecho de cada rio onde se mede, no fim da volta", () => {
    const b = montarBoletim(base({
      rios: [miranda(12, () => 554)],
      estacoes: [{ chave: "formoso", nome: "Rio Formoso", data: "2026-12-01", turbidez: 2, visibilidade: null, ponto: [-56.45, -21.17] }],
    }), HOJE)
    const rios = b.cenas.find((c) => c.id === "rios")!
    expect(b.cenas[b.cenas.length - 1].id).toBe("rios")
    expect(rios.passos?.map((p) => p.imovel)).toEqual([null, "ana-66900000", "coleta-formoso"])
    expect(rios.segundos).toBe(8 + 10 + 10)
    expect(rios.tom).toBe("atencao")
    expect(b.manchetes.find((m) => m.assunto === "rios")?.frase).toBe("Rio Miranda: acima do normal para dezembro")
  })

  it("sem nenhuma medida de agora, não vira cena", () => {
    const b = montarBoletim(base({
      estacoes: [{ chave: "formoso", nome: "Rio Formoso", data: "2026-08-01", turbidez: 2, visibilidade: null, ponto: [-56.45, -21.17] }],
    }), HOJE)
    expect(b.cenas.map((c) => c.id)).not.toContain("rios")
  })
})
