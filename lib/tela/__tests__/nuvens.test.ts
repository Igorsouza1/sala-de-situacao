import type { Polygon } from "geojson"
// O cálculo das nuvens mora na Edge Function (supabase/functions/_shared/tela-nuvens.ts, sem dependência, para rodar no Deno); a
// frase e a tendência, no app (lib/tela/nuvens.ts). O teste é um só, porque a frase lê o que o cálculo produz.
import {
  areaDasNuvens,
  classeChuva,
  desenharNuvens,
  doPixel,
  ESPACO_MIN,
  horariosDaJanela,
  lerNuvens,
  mascaraDoMunicipio,
  montarCampo,
  PALETA_IR,
  paraPixel,
  rumo,
  temperaturaDaCor,
  urlLadrilho,
  ZOOM_NATIVO,
  type AreaNuvens,
} from "@/supabase/functions/_shared/tela-nuvens"
import { ESPACO_NUVENS_MIN, fraseDoSatelite, tendencia, type LeituraNuvens, type Rumo } from "@/lib/tela/nuvens"

// a caixa de Bonito (o município, não a região)
const BONITO: [number, number, number, number] = [-56.88, -21.45, -56.08, -20.48]
const CENTRO: [number, number] = [-56.48, -20.965]
const QUADRADO: Polygon = {
  type: "Polygon",
  coordinates: [[[BONITO[0], BONITO[1]], [BONITO[2], BONITO[1]], [BONITO[2], BONITO[3]], [BONITO[0], BONITO[3]], [BONITO[0], BONITO[1]]]],
}

describe("a cor da imagem volta a ser temperatura", () => {
  it("as cores da paleta dão a temperatura delas", () => {
    for (const [r, g, b, t] of PALETA_IR) {
      // o cinza frio da paleta (−80 a −70 °C) é igual ao cinza do chão: só a regra dos vizinhos o separa
      if (r === g && g === b) continue
      expect(temperaturaDaCor(r, g, b)).toBeCloseTo(t, 0)
    }
  })

  it("o cinza é chão ou nuvem baixa, quente", () => {
    expect(temperaturaDaCor(197, 197, 197)).toBeCloseTo(-18.85, 1)
    expect(temperaturaDaCor(3, 3, 3)).toBeCloseTo(56.15, 1)
  })
})

describe("o lugar das nuvens", () => {
  it("lon, lat → pixel → lon, lat", () => {
    const [x, y] = paraPixel(-56.48, -21.13, ZOOM_NATIVO)
    expect(Math.floor(x / 256)).toBe(21)
    expect(Math.floor(y / 256)).toBe(35)
    const [lon, lat] = doPixel(x, y, ZOOM_NATIVO)
    expect(lon).toBeCloseTo(-56.48, 6)
    expect(lat).toBeCloseTo(-21.13, 6)
  })

  it("a área de Bonito, com folga, pega os quatro ladrilhos em volta", () => {
    const a = areaDasNuvens(BONITO)
    expect(a.ladrilhos).toEqual([[21, 35], [22, 35], [21, 36], [22, 36]])
    expect(a.cantos[0][0]).toBeLessThan(BONITO[0] - 0.7)
    expect(a.cantos[2][1]).toBeLessThan(BONITO[1] - 0.7)
  })

  it("as duas horas de imagens, de 20 em 20 minutos, a partir da que já deve estar publicada", () => {
    const janela = horariosDaJanela(new Date(Date.UTC(2026, 11, 3, 18, 47, 12)))
    expect(janela.map((t) => t.toISOString().slice(11, 16))).toEqual(["18:20", "18:00", "17:40", "17:20", "17:00", "16:40"])
    // a TV conta o "vindo para cá" com o mesmo espaço entre as imagens
    expect(ESPACO_NUVENS_MIN).toBe(ESPACO_MIN)
  })

  it("o endereço da imagem", () => {
    const t = new Date(Date.UTC(2026, 11, 3, 18, 20))
    expect(urlLadrilho(t, 21, 35)).toBe(
      "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GOES-East_ABI_Band13_Clean_Infrared/default/2026-12-03T18:20:00Z/GoogleMapsCompatible_Level6/6/35/21.png",
    )
  })

  it("o rumo de um ponto visto de outro", () => {
    expect(rumo(CENTRO, [CENTRO[0], CENTRO[1] + 0.5])).toBe("norte")
    expect(rumo(CENTRO, [CENTRO[0] - 0.5, CENTRO[1]])).toBe("oeste")
    expect(rumo(CENTRO, [CENTRO[0] + 0.4, CENTRO[1] - 0.4])).toBe("sudeste")
  })
})

describe("a chuva provável pelo topo da nuvem", () => {
  it("as faixas", () => {
    expect(classeChuva(-20)).toBeNull()
    expect(classeChuva(-40)).toBe("fraca")
    expect(classeChuva(-55)).toBe("moderada")
    expect(classeChuva(-63)).toBe("forte")
    expect(classeChuva(-75)).toBe("tempestade")
  })
})

/** um campo de céu limpo do tamanho da área, com nuvens pintadas por `pintar(lon, lat)` */
function campoCom(area: AreaNuvens, pintar: (lon: number, lat: number) => number | null): Float32Array {
  const c = new Float32Array(area.largura * area.altura).fill(25)
  for (let j = 0; j < area.altura; j++) {
    for (let i = 0; i < area.largura; i++) {
      const [lon, lat] = doPixel(area.x0 + i + 0.5, area.y0 + j + 0.5, ZOOM_NATIVO)
      const t = pintar(lon, lat)
      if (t != null) c[j * area.largura + i] = t
    }
  }
  return c
}

describe("a leitura em palavras", () => {
  const area = areaDasNuvens(BONITO)
  const mascara = mascaraDoMunicipio(area, QUADRADO)
  /** uma mancha redonda de topo t, de raio r graus, em volta de [lon, lat] */
  const mancha = (lon: number, lat: number, r: number, t: number) => (x: number, y: number) => ((x - lon) ** 2 + (y - lat) ** 2 <= r * r ? t : null)

  it("céu limpo: sem nuvem de chuva por perto", () => {
    const l = lerNuvens(campoCom(area, () => null), area, mascara, CENTRO)
    expect(l).toEqual({ dentro: null, fora: null, classes: [] })
    expect(fraseDoSatelite(l)).toEqual({ tom: "ok", frase: "Sem nuvem de chuva por perto" })
  })

  it("chuva forte no norte do município", () => {
    const l = lerNuvens(campoCom(area, mancha(-56.48, -20.62, 0.12, -63)), area, mascara, CENTRO)
    expect(l.dentro).toMatchObject({ classe: "forte", onde: "norte" })
    expect(fraseDoSatelite(l)).toEqual({ tom: "atencao", frase: "Chuva forte provável no norte do município" })
  })

  it("um ponto frio sozinho não é tempestade", () => {
    const l = lerNuvens(campoCom(area, (lon, lat) => (Math.abs(lon - CENTRO[0]) < 0.01 && Math.abs(lat - CENTRO[1]) < 0.01 ? -80 : null)), area, mascara, CENTRO)
    expect(l.dentro).toBeNull()
  })

  it("nuvem cobrindo quase tudo: em boa parte do município", () => {
    const l = lerNuvens(campoCom(area, () => -45), area, mascara, CENTRO)
    expect(fraseDoSatelite(l).frase).toBe("Chuva provável em boa parte do município")
  })

  it("tempestade fora do município: de que lado", () => {
    const l = lerNuvens(campoCom(area, mancha(-57.3, -20.95, 0.1, -74)), area, mascara, CENTRO)
    expect(l.dentro).toBeNull()
    expect(l.fora).toMatchObject({ classe: "tempestade", rumo: "oeste" })
    expect(l.classes).toEqual(["tempestade"])
    expect(fraseDoSatelite(l)).toEqual({ tom: "ok", frase: "Nuvem de tempestade a oeste do município" })
  })

  it("a mesma nuvem chegando há meia hora: vindo para cá, e pede atenção se for forte", () => {
    const serie = [-57.4, -57.32, -57.24, -57.16].map((lon) => lerNuvens(campoCom(area, mancha(lon, -20.95, 0.1, -63)), area, mascara, CENTRO))
    expect(tendencia(serie)).toBe("chegando")
    expect(fraseDoSatelite(serie[3], "chegando")).toEqual({ tom: "atencao", frase: "Nuvem de chuva forte a oeste do município, vindo para cá" })
    expect(tendencia([...serie].reverse())).toBe("indo")
  })

  it("outra nuvem, do outro lado, não é a mesma chegando", () => {
    const fora = (rumo: Rumo, distanciaKm: number): LeituraNuvens =>
      ({ dentro: null, fora: { classe: "moderada", rumo, distanciaKm }, classes: ["moderada"] })
    expect(tendencia([fora("leste", 80), fora("leste", 75), fora("norte", 60), fora("norte", 50)])).toBeNull()
    // pouco tempo do mesmo lado também não basta
    expect(tendencia([fora("norte", 80), fora("norte", 50)])).toBeNull()
  })

  it("com imagens de 20 em 20 minutos, meia hora são duas imagens; com 10 em 10, não bastam", () => {
    const fora = (distanciaKm: number): LeituraNuvens =>
      ({ dentro: null, fora: { classe: "moderada", rumo: "oeste", distanciaKm }, classes: ["moderada"] })
    const serie = [fora(80), fora(60), fora(40)]
    expect(tendencia(serie, 20)).toBe("chegando")
    expect(tendencia(serie, 10)).toBeNull()
  })
})

describe("o desenho", () => {
  it("céu limpo é transparente; nuvem de chuva é azul e opaca; a tempestade puxa para o vermelho", () => {
    const area = areaDasNuvens(BONITO)
    const cores = { agua: [42, 125, 166] as [number, number, number], crit: [200, 67, 26] as [number, number, number], card: [255, 255, 255] as [number, number, number], grafite: [24, 26, 25] as [number, number, number] }
    const campo = campoCom(area, (lon) => (lon < -57 ? -75 : lon < -56.6 ? -62 : null))
    const f = 2
    const px = desenharNuvens(campo, area, f, cores)
    const W = area.largura * f
    const y = Math.floor((area.altura * f) / 2)
    const ponto = (lon: number) => {
      const x = Math.floor((paraPixel(lon, 0, ZOOM_NATIVO)[0] - area.x0) * f)
      return Array.from(px.slice(4 * (y * W + x), 4 * (y * W + x) + 4))
    }
    expect(ponto(-56.3)[3]).toBe(0)
    const chuva = ponto(-56.8)
    expect(chuva[3]).toBeGreaterThan(200)
    expect(chuva[2]).toBeGreaterThan(chuva[0])
    const tempestade = ponto(-57.2)
    expect(tempestade[0]).toBeGreaterThan(tempestade[2])
  })

  it("falta um ladrilho: não monta a imagem pela metade", () => {
    const area = areaDasNuvens(BONITO)
    expect(montarCampo(area, (x) => (x === 21 ? new Float32Array(256 * 256) : null))).toBeNull()
  })
})
