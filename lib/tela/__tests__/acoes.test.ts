import {
  acoesDaCena,
  caminhoDasAcoes,
  coordenada,
  nomeDoPonto,
  diaDaAcao,
  fazendasDasAcoes,
  montarBoletim,
  nomeDaFazenda,
  passoDaAcao,
  SEGUNDOS_PASSO,
  SEM_IMOVEL,
  type AcaoTela,
  type DadosTela,
  type FazendaDaAcao,
} from "@/lib/tela/boletim"

// quinta-feira, 3 de dezembro de 2026, meio-dia
const HOJE = new Date(2026, 11, 3, 12, 0, 0)
const BBOX: [number, number, number, number] = [-56.9, -21.4, -56.1, -20.5]

const base = (acoes: AcaoTela[]): DadosTela => ({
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
  acoes,
  geradoEm: HOJE.toISOString(),
})

const fazenda = (cod: string, nome: string | null, areaHa: number | null = 600): FazendaDaAcao => ({
  cod, nome, areaHa, bbox: [-56.6, -21, -56.5, -20.9], geometria: null,
})

let id = 0
const acao = (extra: Partial<AcaoTela> = {}): AcaoTela => ({
  id: ++id,
  codigo: `XX ${id}`,
  prioridade: "imediata",
  titulo: "área de atenção",
  oQueSeVe: "Vegetação derrubada na borda da mata.",
  porQueImporta: null,
  proximoPasso: "Prioridade 1: checar ASV e CAR da área",
  mitigacao: null,
  mitigacaoEstado: null,
  fotoUrl: null,
  observadoEm: "2026-08-04T18:43:00.000Z",
  ponto: [-56.58, -20.98],
  foraDoMunicipio: false,
  fazenda: fazenda("MS-1", "Fazenda Santa Marta"),
  ...extra,
})

describe("o nome da fazenda na tela", () => {
  it("tira o \"em Bonito - MS\" que o CAR repete no fim", () => {
    expect(nomeDaFazenda(fazenda("a", "Fazenda Vale Do Prata em Bonito - MS"))).toBe("Fazenda Vale Do Prata")
    expect(nomeDaFazenda(fazenda("a", "Fazenda Beira Rio em Jardim - MS"))).toBe("Fazenda Beira Rio")
    expect(nomeDaFazenda(fazenda("a", "Fazenda Aruanã"))).toBe("Fazenda Aruanã")
  })

  it("sem nome, o tamanho; fora de imóvel, nada (a tela diz de outro jeito)", () => {
    expect(nomeDaFazenda(fazenda("a", null, 1028.955))).toBe("Imóvel de 1.029 hectares")
    expect(nomeDaFazenda(fazenda("a", "  ", null))).toBe("Imóvel rural sem nome")
    expect(nomeDaFazenda(null)).toBeNull()
  })
})

describe("o próximo passo", () => {
  it("sem o \"Prioridade 1:\" do levantamento, com maiúscula e ponto final", () => {
    expect(passoDaAcao("Prioridade 1: checar ASV e CAR, vistoria com a PMA, embargo da área se irregular.")).toBe(
      "Checar ASV e CAR, vistoria com a PMA, embargo da área se irregular.",
    )
    expect(passoDaAcao("Comunicar Jardim e IMASUL; pedir cercamento da APP")).toBe("Comunicar Jardim e IMASUL; pedir cercamento da APP.")
  })
})

describe("o dia em que a equipe viu", () => {
  it("dia e mês; o ano só quando não é o deste", () => {
    expect(diaDaAcao("2026-08-04T18:43:00.000Z", HOJE)).toBe("4 de agosto")
    expect(diaDaAcao("2025-03-18T14:35:00.000Z", HOJE)).toBe("18 de março de 2025")
    expect(diaDaAcao(null, HOJE)).toBeNull()
  })
})

describe("as fazendas de uma cena", () => {
  it("na ordem da cena, com quantos lugares de cada prioridade; fora de imóvel numa linha só, no fim", () => {
    const lista = [
      acao({ fazenda: fazenda("MS-2", "Fazenda Rancho Mimoso") }),
      acao({ fazenda: null }),
      acao({ fazenda: fazenda("MS-2", "Fazenda Rancho Mimoso"), prioridade: "acompanhar" }),
      acao({ fazenda: fazenda("MS-3", "Fazenda Beira Rio em Jardim - MS"), foraDoMunicipio: true }),
      acao({ fazenda: null, prioridade: "acompanhar" }),
    ]
    expect(fazendasDasAcoes(lista)).toEqual([
      { nome: "Fazenda Rancho Mimoso", imediatas: 1, acompanhar: 1, foraDoMunicipio: false },
      { nome: "Fazenda Beira Rio", imediatas: 1, acompanhar: 0, foraDoMunicipio: true },
      { nome: SEM_IMOVEL, imediatas: 1, acompanhar: 1, foraDoMunicipio: false },
    ])
  })
})

describe("a cena das ações", () => {
  it("uma cena só, no fim da volta: a visão e depois um lugar de cada vez, cada um no tempo da prioridade dele", () => {
    const imediatas = [acoe("2026-08-04T18:43:00Z"), acoe("2026-03-18T14:35:00Z", { fazenda: fazenda("MS-2", "Fazenda Rancho Mimoso") })]
    const acompanhar = [acoe("2026-08-06T14:16:00Z", { prioridade: "acompanhar", fazenda: null })]
    const b = montarBoletim(base([...imediatas, ...acompanhar]), HOJE)
    expect(b.cenas.map((c) => c.id)).toEqual(["abertura", "tempo", "desmatamento", "focos", "acoes"])

    const cena = b.cenas.find((c) => c.id === "acoes")!
    expect(cena).toMatchObject({ titulo: "Ações por fazenda", tom: "crit", frase: "2 lugares pedem ação imediata, 1 para verificar, em 2 fazendas" })
    expect(cena.passos).toHaveLength(4)
    expect(cena.segundos).toBe(SEGUNDOS_PASSO.visao + 2 * SEGUNDOS_PASSO.imediata + SEGUNDOS_PASSO.acompanhar)
  })

  it("fazenda por fazenda: os lugares da mesma fazenda juntos, o imediato antes; na frente a fazenda com mais ação imediata", () => {
    const santaMarta = fazenda("MS-1", "Fazenda Santa Marta")
    const mimoso = fazenda("MS-2", "Fazenda Rancho Mimoso")
    const lista = [
      acoe("2026-08-04T18:43:00Z", { codigo: "SM acompanhar", prioridade: "acompanhar", fazenda: santaMarta, ponto: [-56.58, -20.9] }),
      acoe("2026-08-04T18:43:00Z", { codigo: "MI 1", fazenda: mimoso, ponto: [-56.51, -21.0] }),
      acoe("2026-08-04T18:43:00Z", { codigo: "SM 1", fazenda: santaMarta, ponto: [-56.58, -20.98] }),
      acoe("2026-08-04T18:43:00Z", { codigo: "dreno", prioridade: "acompanhar", fazenda: null, ponto: [-56.5, -20.5] }),
      acoe("2026-08-04T18:43:00Z", { codigo: "MI 2", fazenda: mimoso, ponto: [-56.52, -21.01] }),
      acoe("2026-08-04T18:43:00Z", { codigo: "rio", fazenda: null, ponto: [-56.4, -21.3] }),
    ]
    // o Rancho Mimoso tem duas imediatas; a Santa Marta, uma imediata e uma para acompanhar (o imediato passa antes, mesmo mais
    // ao sul); o ponto do rio, uma imediata sozinha; o dreno, só para acompanhar, fica por último
    expect(acoesDaCena(lista).map((a) => a.codigo)).toEqual(["MI 1", "MI 2", "SM 1", "SM acompanhar", "rio", "dreno"])
  })

  it("um caminho pelo mapa: começa pela mais ao norte e vai sempre para a mais perto (sem subir e descer)", () => {
    // os lugares do levantamento: Santa Marta e Rancho Mimoso ao norte, Rio da Prata ao sul
    const lista = [
      acoe("2026-02-06T17:42:00Z", { codigo: "PR 09", ponto: [-56.502935, -21.430906] }),
      acoe("2026-08-04T18:43:00Z", { codigo: "BJ 08", ponto: [-56.588981, -20.980711] }),
      acoe("2026-05-19T14:24:00Z", { codigo: "RP 03", ponto: [-56.561634, -21.420117] }),
      acoe("2026-03-18T14:35:00Z", { codigo: "MI 11", ponto: [-56.515977, -20.996826] }),
    ]
    expect(caminhoDasAcoes(lista).map((a) => a.codigo)).toEqual(["BJ 08", "MI 11", "RP 03", "PR 09"])
  })

  it("sem ação, sem cena; só para acompanhar, a cena é âmbar e diz isso", () => {
    expect(montarBoletim(base([]), HOJE).cenas.map((c) => c.id)).not.toContain("acoes")
    const soAcompanhar = montarBoletim(base([acoe("2026-08-06T14:16:00Z", { prioridade: "acompanhar" })]), HOJE)
    expect(soAcompanhar.cenas.find((c) => c.id === "acoes")).toMatchObject({ tom: "atencao", frase: "1 lugar para verificar em 1 fazenda" })
  })
})

describe("o que não vai para a TV", () => {
  it("as ações de fora do município ficam de fora das cenas e da conta", () => {
    const lista = [acoe("2026-08-04T18:43:00Z"), acoe("2026-02-06T17:09:00Z", { foraDoMunicipio: true })]
    expect(acoesDaCena(lista)).toHaveLength(1)
    const so = montarBoletim(base([acoe("2026-02-06T17:09:00Z", { foraDoMunicipio: true })]), HOJE)
    expect(so.cenas.map((c) => c.id)).not.toContain("acoes")
  })

  it("o nome do ponto só quando diz alguma coisa", () => {
    expect(nomeDoPonto("Ponto de informação")).toBeNull()
    expect(nomeDoPonto("área de atenção")).toBeNull()
    expect(nomeDoPonto("ponto de atenção")).toBeNull()
    expect(nomeDoPonto("dreno da São Francisco e Gramado")).toBe("Dreno da São Francisco e Gramado")
  })
})

describe("a coordenada do lugar", () => {
  it("em latitude e longitude decimais, com vírgula", () => {
    expect(coordenada([-56.502935, -21.430906])).toBe("Lat -21,43091 · Lon -56,50294")
    expect(coordenada([-56.5, -21])).toBe("Lat -21,00000 · Lon -56,50000")
  })
})

function acoe(observadoEm: string, extra: Partial<AcaoTela> = {}): AcaoTela {
  return acao({ observadoEm, ...extra })
}
