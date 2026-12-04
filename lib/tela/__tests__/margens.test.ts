import type { Bbox } from "../boletim"
import {
  caixaDaFazenda,
  caixaDaMargem,
  cenaDasMargens,
  fraseDaMargem,
  nomeCurtoDaMargem,
  nomeDaMargem,
  nomeDoPasseio,
  notasDaMargem,
  parteDasFazendas,
  pontoDaMargem,
  quantoFalta,
  type FazendaDaMargem,
  type MargensTela,
} from "../margens"
import margensDeBonito from "../dados/margens.json"

const fazenda = (o: Partial<FazendaDaMargem> = {}): FazendaDaMargem => ({
  cod: "MS-1",
  nome: "Fazenda Boa Vista",
  semMataHa: 4,
  margemHa: 40,
  declividade: 3,
  rio: "Rio Formoso",
  passeios: ["Balneário Municipal de Bonito"],
  caixa: [-56.5, -21.1, -56.4, -21.0],
  contorno: null,
  centro: null,
  travessias: [],
  areas: { type: "MultiPolygon", coordinates: [[[[-56.5, -21.1], [-56.4, -21.1], [-56.4, -21.0], [-56.5, -21.1]]]] },
  ...o,
})

const margens = (fazendas: FazendaDaMargem[], o: Partial<MargensTela> = {}): MargensTela => ({
  calculadoEm: "2026-12-04",
  fonte: "CAR",
  semMataHa: 800,
  fazendasComFalta: 180,
  fazendasAcimaDePasseio: 50,
  semMataAcimaDePasseioHa: 140,
  travessias: 270,
  travessiasAcimaDePasseio: 80,
  fazendas,
  ...o,
})

const REGIAO: Bbox = [-57, -21.5, -56, -20.5]

describe("nome da fazenda", () => {
  it("arruma as ligações, o número romano e a abreviação", () => {
    expect(nomeDaMargem({ nome: "Fazenda Lomba E Belo Horizonte Ii" })).toBe("Fazenda Lomba e Belo Horizonte II")
    expect(nomeDaMargem({ nome: "Faz. Cedro, Faz. Jatobá E Parte Faz. Santa Marta" })).toBe("Fazenda Cedro, Faz. Jatobá e Parte Faz. Santa Marta")
    expect(nomeDaMargem({ nome: "Fazenda São João - Gleba 05" })).toBe("Fazenda São João - Gleba 05")
    expect(nomeDaMargem({ nome: "Fazenda Vale Do Formoso" })).toBe("Fazenda Vale do Formoso")
  })

  it("na lista, o nome longo fica com o primeiro imóvel", () => {
    expect(nomeCurtoDaMargem({ nome: "Fazenda Varjão E Fazenda Santa Terezinha" })).toBe("Fazenda Varjão")
    expect(nomeCurtoDaMargem({ nome: "Faz. Cedro, Faz. Jatobá E Parte Faz. Santa Marta" })).toBe("Fazenda Cedro")
    expect(nomeCurtoDaMargem({ nome: "Fazenda Ouro Fino" })).toBe("Fazenda Ouro Fino")
  })

  it("sem nome, diz que não tem", () => {
    expect(nomeDaMargem({ nome: null })).toBe("Fazenda sem nome")
    expect(nomeDaMargem({ nome: "  " })).toBe("Fazenda sem nome")
  })

  it("o passeio perde o parêntese", () => {
    expect(nomeDoPasseio("Refúgio da Barra (Barra do Sucuri)")).toBe("Refúgio da Barra")
    expect(nomeDoPasseio("Balneário do Assis")).toBe("Balneário do Assis")
  })
})

describe("frases da fazenda", () => {
  it("diz para onde a terra desce e o passeio mais perto rio abaixo", () => {
    expect(fraseDaMargem(fazenda())).toEqual({ frase: "A terra desce para o Rio Formoso", apoio: "Rio abaixo: Balneário Municipal de Bonito" })
    expect(fraseDaMargem(fazenda({ passeios: ["Praia da Figueira", "Refúgio da Barra (Barra do Sucuri)", "Bosque das Águas"] })).apoio).toBe(
      "Rio abaixo: Praia da Figueira e mais 2 passeios",
    )
    expect(fraseDaMargem(fazenda({ passeios: ["A", "B"] })).apoio).toBe("Rio abaixo: A e mais 1 passeio")
  })

  it("quanto falta, em palavras", () => {
    expect(quantoFalta({ semMataHa: 39, margemHa: 40 })).toBe("Falta mata em quase toda a margem")
    expect(quantoFalta({ semMataHa: 35, margemHa: 57 })).toBe("Falta mata em mais da metade da margem")
    expect(quantoFalta({ semMataHa: 18, margemHa: 40 })).toBe("Falta mata em metade da margem")
    expect(quantoFalta({ semMataHa: 12, margemHa: 40 })).toBe("Falta mata em um terço da margem")
    expect(quantoFalta({ semMataHa: 10, margemHa: 40 })).toBe("Falta mata em um quarto da margem")
    expect(quantoFalta({ semMataHa: 5, margemHa: 136 })).toBe("Falta mata em trechos da margem")
    expect(quantoFalta({ semMataHa: 5, margemHa: 0 })).toBe("Falta mata em trechos da margem")
  })

  it("as notas: a encosta e a estrada de terra só quando há", () => {
    expect(notasDaMargem(fazenda())).toEqual(["Falta mata em trechos da margem"])
    expect(notasDaMargem(fazenda({ declividade: 9, travessias: [[-56.45, -21.05]] }))).toEqual([
      "Falta mata em trechos da margem",
      "Em encosta: a terra desce mais fácil",
      "A estrada de terra cruza o rio aqui",
    ])
    expect(notasDaMargem(fazenda({ travessias: [[-56.45, -21.05], [-56.44, -21.04]] }))[1]).toBe("A estrada de terra cruza o rio em 2 lugares")
  })

  it("quanto as fazendas da lista somam", () => {
    const lista = [fazenda({ semMataHa: 35 }), fazenda({ semMataHa: 30 })]
    expect(parteDasFazendas(margens(lista))).toBe("As 2 da lista têm quase metade")
    expect(parteDasFazendas(margens([fazenda({ semMataHa: 130 })]))).toBe("A da lista tem quase tudo")
    expect(parteDasFazendas(margens([fazenda({ semMataHa: 75 })]))).toBe("A da lista tem metade")
    expect(parteDasFazendas(margens([fazenda({ semMataHa: 5 })]))).toBeNull()
  })
})

describe("a cena", () => {
  it("sem arquivo ou sem fazenda, não há cena", () => {
    expect(cenaDasMargens(null, REGIAO)).toBeNull()
    expect(cenaDasMargens(margens([]), REGIAO)).toBeNull()
  })

  it("a visão do município e depois uma fazenda de cada vez", () => {
    const c = cenaDasMargens(margens([fazenda({ cod: "A" }), fazenda({ cod: "B" })]), REGIAO)!
    expect(c.id).toBe("margens")
    expect(c.tom).toBe("atencao")
    expect(c.frase).toBe("140 hectares de margem sem mata acima dos passeios")
    expect(c.passos!.map((p) => p.imovel)).toEqual([null, "A", "B"])
    // a visão enquadra as fazendas, não o município inteiro
    expect(c.passos![0].enquadrar).toEqual(caixaDaMargem(fazenda().caixa))
    expect(c.segundos).toBe(c.passos!.reduce((s, p) => s + p.segundos, 0))
  })

  it("a caixa da fazenda tem folga e um tamanho mínimo", () => {
    const [x0, y0, x1, y1] = caixaDaMargem([-56.5, -21.1, -56.4999, -21.0999])
    expect(x1 - x0).toBeCloseTo(0.0121, 4)
    expect(y1 - y0).toBeCloseTo(0.0121, 4)
  })

  it("a vez da fazenda mostra também onde a estrada cruza o rio", () => {
    const f = fazenda({ caixa: [-56.5, -21.1, -56.4, -21.0], travessias: [[-56.3, -21.05]] })
    const [, , x1] = caixaDaFazenda(f)
    expect(x1).toBeGreaterThan(-56.3)
    expect(caixaDaFazenda(fazenda())).toEqual(caixaDaMargem(fazenda().caixa))
  })

  it("o número cai sobre a maior margem", () => {
    const f = fazenda({
      areas: {
        type: "MultiPolygon",
        coordinates: [
          [[[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]]],
          [[[1, 1], [1.2, 1], [1.2, 1.1], [1, 1]]],
        ],
      },
    })
    const [x, y] = pontoDaMargem(f)
    expect(x).toBeGreaterThanOrEqual(1)
    expect(y).toBeGreaterThanOrEqual(1)
  })
})

describe("o arquivo calculado", () => {
  it("tem o que a tela precisa", () => {
    const m = margensDeBonito as unknown as MargensTela
    expect(m.fazendas.length).toBeGreaterThan(0)
    expect(m.semMataAcimaDePasseioHa).toBeGreaterThan(0)
    for (const f of m.fazendas) {
      expect(f.semMataHa).toBeGreaterThan(0)
      expect(f.passeios.length).toBeGreaterThan(0)
      expect(f.areas.type).toBe("MultiPolygon")
      expect(f.caixa[0]).toBeLessThan(f.caixa[2])
      expect(f.caixa[1]).toBeLessThan(f.caixa[3])
      // toda margem tem o rio ao lado, no mapa
      expect(f.agua?.type).toBe("MultiLineString")
    }
    // da que mais pesa para a que menos: a primeira tem mais margem sem mata que a última
    expect(m.fazendas[0].semMataHa).toBeGreaterThanOrEqual(m.fazendas[m.fazendas.length - 1].semMataHa)
  })
})
