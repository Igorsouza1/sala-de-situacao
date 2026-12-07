"use client"

import "@/lib/maplibre-worker"
import * as maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { FeatureCollection, Geometry } from "geojson"
import { STATIC_STYLES } from "@/components/map/helpers/basemaps"
import type { Bbox, UnidadeTela } from "@/lib/tela/boletim"
import { rgbDoToken } from "./cor-token"

// O mapa da tela: o satélite suave (o padrão do mapa principal, DESIGN.md 13) no mapa inteiro, os vizinhos num tracejado leve, as unidades de conservação num tom por tipo, sem borda, o contorno do município por cima e
// TUDO o que a tela tem para mostrar, o tempo todo: focos e alertas dos últimos 30 dias, estações e a chuva.
// Ninguém mexe nele: sem controles, sem arrastar; a cada cena ele só voa até o enquadramento novo, devagar (DESIGN.md 8.4).

const VOO_MS = 2400

// Os processos auxiliares, que recortam os desenhos do mapa em ladrilhos a cada nível de aproximação do voo: dois, se o aparelho tem
// quatro núcleos ou mais (o Fire TV da sala tem quatro e usava pouco mais de meio), senão um. O MapLibre 6 abre um só (no Safari, até
// três). Cada fonte do mapa fica num deles: com dois, os recortes do voo se dividem. Vale antes do primeiro mapa (só a /tela importa
// este arquivo).
maplibregl.setWorkerCount(typeof navigator !== "undefined" && navigator.hardwareConcurrency >= 4 ? 2 : 1)
/**
 * a densidade da tela, até 2. A TV da sala diz ter 960 x 540 com densidade 2 (a tela de verdade é 1920 x 1080): com o mapa
 * desenhado em densidade 1, a TV esticava a imagem ao dobro e o satélite ficava borrado (correção: "a qualidade da imagem de
 * satélite na TV tá péssima"). Desenhando na densidade dela, o mapa tem os pixels da tela, nem mais, nem menos. Mais que 2
 * (uma TV 4K que se diga "retina") não: a área de desenho seria grande demais para a memória da TV
 */
const densidade = () => {
  // `?densidade=1` (ou 2) força a densidade do mapa, para medir na TV quanto custa desenhar o satélite nítido, sem publicar de novo
  const pedida = Number(new URLSearchParams(window.location.search).get("densidade"))
  if (pedida === 1 || pedida === 2) return pedida
  return Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)))
}
/**
 * quanto um nome do mapa leva para aparecer ou sumir quando encosta noutro. Com 0, o MapLibre refaz a checagem de sobreposição de
 * TODOS os nomes a cada quadro do voo (custa caro no processador da TV); com uma troca curta ele a refaz no máximo uma vez nesse
 * tempo, e o nome que entra ou sai clareia em vez de pular (DESIGN.md 8.1)
 */
const TROCA_ROTULO_MS = 300
/**
 * o mapa não se mexe (o mesmo enquadramento, ou um voo curto entre cenas): poucos ladrilhos na memória. Com densidade 2 a tela
 * usa ~4 vezes mais ladrilhos, cada um com metade do lado (o mesmo tanto de pixels de uma tela de 1080); 160 guarda a volta dos voos
 */
const LADRILHOS_GUARDADOS = 160

/**
 * o satélite no detalhe da tela: com densidade 2, cada ladrilho de 256 pixels ocupa 128 na tela, e o mapa pede o nível de zoom
 * seguinte (o dobro de detalhe). Sem isso, a densidade 2 só deixava o desenho nítido, e a foto continuava esticada
 */
function estiloDoSatelite(d: number): maplibregl.StyleSpecification {
  const base = STATIC_STYLES["satellite-soft"] as maplibregl.StyleSpecification
  const sources = Object.fromEntries(
    Object.entries(base.sources).map(([id, s]) => [id, s.type === "raster" ? { ...s, tileSize: 256 / d } : s]),
  ) as maplibregl.StyleSpecification["sources"]
  return { ...base, sources, glyphs: GLIFOS }
}

/**
 * as letras do mapa (o MapLibre desenha texto a partir de glifos em PBF, não das fontes da página): a Open Sans, servida pelo
 * servidor de demonstração do MapLibre. Só os nomes dos rios usam; sem conexão com ele, os nomes não aparecem e o resto continua
 */
const GLIFOS = "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf"
/** o nome do rio na tela, em pixels do desenho (a TV amplia junto com o resto: `escala`): pequeno, é só para identificar */
const TAMANHO_NOME_RIO = 11
/**
 * a partir de que aproximação o nome aparece (pedido: "é só pra identificação, quando der um zoom; o foco está no encontro de 2
 * rios, quais rios?"). Na visão do município não aparece (lá os rios são o fundo); quando o mapa aproxima um imóvel, um ponto de
 * coleta ou um alerta, em qualquer cena, ele acende junto com o voo, devagar, sem um gatilho próprio. A TV da sala mede a tela em
 * pixels maiores (960 x 540) e vê o município inteiro perto do zoom 8; aqui, perto do 9,5
 */
const ZOOM_NOME_RIO = { de: 10, ate: 10.8 }
/** a troca do rio da vez (o nome dele fica um pouco mais forte), devagar como o resto (8.1) */
const TROCA_NOME_RIO_MS = 900

/** o véu das unidades de conservação: o bastante para tingir o satélite, pouco para não virar assunto */
export const OPACIDADE_UNIDADES = 0.42
/** as nuvens já vêm com a transparência de cada uma (a nuvem sem chuva meio apagada); a camada inteira só um pouco menos */
const OPACIDADE_NUVENS = 0.9
/** a troca de uma imagem das nuvens para a outra: as duas se cruzam, nada pisca (DESIGN.md 8.1) */
const TROCA_NUVENS_MS = 450
/** os imóveis com foco entram e saem da cena dos focos devagar, e o da vez troca cruzando com o anterior */
const TROCA_IMOVEIS_MS = 700
/**
 * o véu dos imóveis, na cor do assunto (vermelho do fogo, âmbar do desmatamento): diz "aqui aconteceu" sem esconder o satélite, bem
 * mais leve que o alerta (0,65), para não ser confundido com ele; o da vez um pouco mais forte
 */
const VEU_IMOVEL = 0.12
const VEU_IMOVEL_ATIVO = 0.2
/** as margens sem mata: ocre quase cheio, vistas sobre a mata escura do satélite (a amostra da legenda usa o mesmo) */
export const OPACIDADE_MARGEM = 0.9
/** o mapa não aproxima até a rua; o imóvel pequeno pede mais perto que o município */
const ZOOM_MAX = 13

export interface Folga {
  top: number
  right: number
  bottom: number
  left: number
}

export interface PontoMapa {
  ponto: [number, number]
}

export interface AreaMapa {
  geometria: Geometry | null
}

/** uma etiqueta HTML presa num ponto do mapa (estação, chuva): desenhada pelo React, com as peças e os tokens do produto */
export interface Marca {
  id: string
  ponto: [number, number]
  ancora: "left" | "center" | "bottom"
  /** deslocamento em pixels de tela */
  deslocar?: [number, number]
  conteudo: React.ReactNode
}

function cores() {
  const v = (n: string) => `rgb(${rgbDoToken(n).join(", ")})`
  return {
    crit: v("--color-crit"),
    warn: v("--color-warn"),
    card: v("--color-card"),
    floresta: v("--color-primary"),
    agua: v("--color-water"),
    // a água clareada com o branco do cartão: o azul do token some sobre a mata escura do satélite; este é visto de longe
    aguaClara: (() => {
      const [a, b] = [rgbDoToken("--color-water"), rgbDoToken("--color-card")]
      return `rgb(${a.map((x, i) => Math.round(x * 0.65 + b[i] * 0.35)).join(", ")})`
    })(),
    mineral: v("--color-mineral"),
    foreground: v("--color-foreground"),
  }
}

const vazio: FeatureCollection = { type: "FeatureCollection", features: [] }

const focosFC = (focos: PontoMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: focos.map((f) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: f.ponto } })),
})

const alertasFC = (alertas: AreaMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: alertas.flatMap((a) => (a.geometria ? [{ type: "Feature" as const, properties: {}, geometry: a.geometria }] : [])),
})

const margensFC = (margens: MargemMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: [
    ...margens.map((a) => ({ type: "Feature" as const, properties: { cod: a.cod, tipo: "margem" }, geometry: a.geometria })),
    ...margens.flatMap((a) => (a.agua ? [{ type: "Feature" as const, properties: { cod: a.cod, tipo: "agua" }, geometry: a.agua }] : [])),
  ],
})
const soDoTipo = (tipo: "margem" | "agua"): maplibregl.FilterSpecification => ["==", ["get", "tipo"], tipo]

const imoveisFC = (imoveis: ImovelMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: imoveis.flatMap((i) =>
    i.geometria ? [{ type: "Feature" as const, properties: { id: i.id, focos: i.focos, desmatamento: i.desmatamento, acoes: i.acoes ?? false, margens: i.margens ?? false }, geometry: i.geometria }] : [],
  ),
})

/**
 * de quanto em quanto há um lugar para o nome ao longo do rio: perto, para que de perto (um imóvel, um foco) sempre caia um na
 * vista; de longe os lugares se encostam e o mapa esconde a maioria (a folga de cada nome, `text-padding`), sobram poucos
 */
const ESPACO_NOME_RIO_KM = 3
/** o rumo do nome é o do rio de 1,5 km antes a 1,5 km depois: as voltas pequenas não entortam o texto */
const RUMO_NOME_RIO_KM = 1.5

/**
 * os lugares do nome de cada rio: um ponto a cada ESPACO_NOME_RIO_KM, com o giro do rio ali (em graus, como o `text-rotate`, de
 * pé: o texto nunca fica de cabeça para baixo). O nome sai reto, girado no rumo do rio, ao lado da linha. Escrever o nome curvado
 * ao longo da linha (`symbol-placement: line`) não serviu: o MapLibre só escreve onde o rio é quase reto no comprimento do nome, e
 * os rios de Bonito, sinuosos, ficavam sem nome em quase todo zoom
 */
const nomesDosRiosFC = (rios: RioMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: rios.flatMap((r) => {
    const g = r.geometria
    const partes = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []
    return partes.flatMap((pts) => {
      if (pts.length < 2) return []
      // a distância de cada vértice desde o começo, em km (plano local: o município é pequeno)
      const kmLat = 111.32
      const kmLon = kmLat * Math.cos((pts[0][1] * Math.PI) / 180)
      const ate = [0]
      for (let i = 1; i < pts.length; i++) ate.push(ate[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * kmLon, (pts[i][1] - pts[i - 1][1]) * kmLat))
      const total = ate[ate.length - 1]
      // o ponto da linha a `km` do começo
      const em = (km: number): number[] => {
        const k = Math.min(Math.max(km, 0), total)
        let i = 1
        while (i < ate.length - 1 && ate[i] < k) i++
        const t = ate[i] === ate[i - 1] ? 0 : (k - ate[i - 1]) / (ate[i] - ate[i - 1])
        return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]
      }
      // um trecho curto demais não leva nome; o comprido leva um no meio de cada espaço
      if (total < RUMO_NOME_RIO_KM * 2) return []
      const quantos = Math.max(1, Math.floor(total / ESPACO_NOME_RIO_KM))
      const passo = total / quantos
      return Array.from({ length: quantos }, (_, n) => {
        const km = passo * (n + 0.5)
        const [ax, ay] = em(km - RUMO_NOME_RIO_KM)
        const [bx, by] = em(km + RUMO_NOME_RIO_KM)
        // giro no sentido do relógio a partir do leste; de pé: entre -90 e 90
        let giro = (-Math.atan2((by - ay) * kmLat, (bx - ax) * kmLon) * 180) / Math.PI
        if (giro > 90) giro -= 180
        if (giro <= -90) giro += 180
        return { type: "Feature" as const, properties: { nome: r.nome, giro }, geometry: { type: "Point" as const, coordinates: em(km) } }
      })
    })
  }),
})

/**
 * um nome para cada rio, para a cena dos rios (pedido: "na hora dos rios, 1 nome de rio para cada rio que temos"), escolhido na
 * tela de agora, em pixels: cada rio fica com o lugar visível mais perto do meio do comprimento dele que não encoste num nome já
 * escolhido nem num círculo ou número do mapa (`obstaculos`); os rios com menos lugares visíveis escolhem primeiro. Escolher em
 * quilômetros não serviu: na visão do município cada pixel vale centenas de metros (na TV, o dobro), e o Formoso caía em cima do
 * Mimoso, o Formosinho em cima do Sucuri, e o mapa escondia os dois
 */
function umNomePorRioFC(
  rios: RioMapa[],
  projetar: (c: [number, number]) => { x: number; y: number },
  area: { x0: number; y0: number; x1: number; y1: number },
  obstaculos: { x: number; y: number }[],
  tamanho: number,
): FeatureCollection {
  type Lugar = { f: FeatureCollection["features"][number]; i: number; x: number; y: number }
  const porRio = new Map<string, Lugar[]>()
  const todos = new Map<string, number>()
  for (const f of nomesDosRiosFC(rios).features) {
    const nome = String(f.properties?.nome)
    const i = todos.get(nome) ?? 0
    todos.set(nome, i + 1)
    const { x, y } = projetar((f.geometry as GeoJSON.Point).coordinates as [number, number])
    if (x < area.x0 || x > area.x1 || y < area.y0 || y > area.y1) continue
    porRio.set(nome, [...(porRio.get(nome) ?? []), { f, i, x, y }])
  }
  // meio comprimento do nome na tela (a letra tem ~0,55 do tamanho de largura)
  const meioNome = (nome: string) => nome.length * tamanho * 0.28
  const escolhidos: (Lugar & { meio: number })[] = []
  for (const [nome, lugares] of [...porRio.entries()].sort((a, b) => a[1].length - b[1].length)) {
    const meio = meioNome(nome)
    const meioDoRio = ((todos.get(nome) ?? 1) - 1) / 2
    // quanto falta para encostar: negativo encosta
    const folga = (l: Lugar) =>
      Math.min(
        Infinity,
        ...escolhidos.map((e) => Math.hypot(l.x - e.x, l.y - e.y) - (meio + e.meio) * 0.8),
        ...obstaculos.map((o) => Math.hypot(l.x - o.x, l.y - o.y) - (meio + tamanho * 2)),
      )
    const pelaOrdem = lugares.map((l) => ({ l, folga: folga(l) })).sort((a, b) => Math.abs(a.l.i - meioDoRio) - Math.abs(b.l.i - meioDoRio))
    const livre = pelaOrdem.find((c) => c.folga >= 0) ?? pelaOrdem.reduce((m, c) => (c.folga > m.folga ? c : m))
    escolhidos.push({ ...livre.l, meio })
  }
  return { type: "FeatureCollection", features: escolhidos.map((e) => e.f) }
}

const riosFC = (rios: RioMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: rios.map((r) => ({ type: "Feature", properties: { nome: r.nome }, geometry: r.geometria })),
})

/**
 * o fundo do mapa numa fonte só: o contorno do município, os vizinhos, as unidades de conservação e os rios, cada um com a
 * `camada` dele (as camadas do mapa filtram por ela). Eram quatro fontes, sempre à vista: a cada quadro dos voos o MapLibre calcula
 * quais ladrilhos cada fonte precisa e recorta cada uma a cada nível de aproximação. Numa fonte só é o mesmo desenho e uma conta só
 */
type CamadaDoFundo = "contorno" | "vizinhos" | "unidades" | "rios"
const daCamada = (camada: CamadaDoFundo): maplibregl.FilterSpecification => ["==", ["get", "camada"], camada]
/** um rio só (o aceso), pelo nome */
const soORio = (nome: string): maplibregl.FilterSpecification => ["all", ["==", ["get", "camada"], "rios"], ["==", ["get", "nome"], nome]]

const fundoFC = (contorno: Geometry | null, vizinhos: Geometry | null, unidades: UnidadeTela[], rios: RioMapa[]): FeatureCollection => {
  const daqui = (fc: FeatureCollection, camada: CamadaDoFundo) => fc.features.map((f) => ({ ...f, properties: { ...f.properties, camada } }))
  const uma = (g: Geometry | null, camada: CamadaDoFundo) => (g ? [{ type: "Feature" as const, properties: { camada }, geometry: g }] : [])
  return {
    type: "FeatureCollection",
    features: [...daqui(unidadesFC(unidades), "unidades"), ...uma(vizinhos, "vizinhos"), ...daqui(riosFC(rios), "rios"), ...uma(contorno, "contorno")],
  }
}

const unidadesFC = (unidades: UnidadeTela[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: unidades.map((u) => ({ type: "Feature", properties: { classe: u.classe }, geometry: u.geometria })),
})


export interface MapaTelaProps {
  contorno: Geometry | null
  /** os limites dos municípios vizinhos, em linhas */
  vizinhos: Geometry | null
  /** as unidades de conservação (parque, monumentos, RPPNs) */
  unidades: UnidadeTela[]
  enquadrar: Bbox
  focos: PontoMapa[]
  alertas: AreaMapa[]
  marcas: Marca[]
  /** o espaço que os painéis ocupam em volta, em pixels de tela: o enquadramento fica no espaço livre */
  folga: Folga
  /** as nuvens do satélite: uma imagem por horário, a `atual` aparece; fora da cena da chuva, nenhuma */
  nuvens?: NuvensMapa | null
  /** os imóveis rurais com foco ou alerta: ficam no mapa, apagados; os do assunto da cena aparecem (`imoveisDe`) */
  imoveis?: ImovelMapa[]
  imoveisDe?: AssuntoImovel | null
  /** o imóvel que a cena aproximou: o contorno dele acende */
  imovelAtivo?: string | null
  /** até onde o voo aproxima; sem ele, ZOOM_MAX */
  zoomMax?: number
  /** os rios principais: sempre à vista, finos; o da vez na cena dos rios (`rioAceso`) acende */
  rios?: RioMapa[]
  rioAceso?: string | null
  /** a cena dos rios: um nome para cada rio, mesmo de longe, no lugar dos nomes que só aparecem de perto */
  umNomePorRio?: boolean
  /** o modo de teste da tela: o mapa fica em `window.__mapaTela`, para olhar pelo console */
  depurar?: boolean
  /** quanto a TV amplia o desenho: o tamanho do nome dos rios acompanha as etiquetas, que são ampliadas pelo mesmo tanto */
  escala?: number
  /** os focos e o desmatamento só aparecem na vez deles (pedido): fora da cena, apagam devagar */
  focosVisiveis?: boolean
  alertasVisiveis?: boolean
  /** as margens de rio sem mata das fazendas da cena das margens: só aparecem na vez dela */
  margens?: MargemMapa[]
  margensVisiveis?: boolean
}

export interface MargemMapa {
  cod: string
  geometria: Geometry
  /** os rios e córregos em volta: os pequenos não estão no fundo do mapa, e sem eles a margem parece cair no meio do pasto */
  agua?: Geometry | null
}

export interface RioMapa {
  nome: string
  geometria: Geometry
}

export type AssuntoImovel = "focos" | "desmatamento" | "acoes" | "margens"

export interface ImovelMapa {
  id: string
  geometria: Geometry | null
  /** teve foco no mês (aparece na cena dos focos) */
  focos: boolean
  /** teve alerta de desmatamento no mês (aparece na cena do desmatamento) */
  desmatamento: boolean
  /** tem ação em aberto para o secretário (aparece nas cenas das ações) */
  acoes?: boolean
  /** tem margem de rio sem mata acima de passeio (aparece na cena das margens) */
  margens?: boolean
}

export interface NuvensMapa {
  quadros: { id: string; url: string }[]
  cantos: [[number, number], [number, number], [number, number], [number, number]]
  atual: number
  visivel: boolean
}

export function MapaTela({ contorno, vizinhos, unidades, enquadrar, focos, alertas, marcas, folga, nuvens, imoveis = [], imoveisDe = null, imovelAtivo = null, zoomMax = ZOOM_MAX, rios = [], rioAceso = null, umNomePorRio = false, depurar = false, escala = 1, focosVisiveis = true, alertasVisiveis = true, margens = [], margensVisiveis = false }: MapaTelaProps) {
  const caixa = useRef<HTMLDivElement>(null)
  const mapa = useRef<maplibregl.Map | null>(null)
  const pronto = useRef(false)
  // as camadas de nuvem dependem do estilo carregado: isto avisa os efeitos delas
  const [carregado, setCarregado] = useState(false)
  const nuvensNoMapa = useRef(new Set<string>())
  // os dados mais novos: quando o estilo termina de carregar, desenha o que já chegou
  const atuais = useRef({ focos, alertas, contorno, vizinhos, unidades, imoveis, rios, margens })
  atuais.current = { focos, alertas, contorno, vizinhos, unidades, imoveis, rios, margens }
  // o contorno aceso fica em duas camadas que se revezam: a que sai apaga enquanto a que entra acende (nada pisca)
  const aceso = useRef<{ camada: "a" | "b"; chave: string | null }>({ camada: "a", chave: null })

  /**
   * acende ou apaga um grupo de camadas que só aparece na vez dele (os focos, o desmatamento, os imóveis). A camada apagada ainda é
   * desenhada pelo MapLibre, e a fonte dela recortada e enviada à placa de vídeo a cada nível de aproximação dos voos; depois que ela
   * termina de apagar, sai do mapa (`visibility: none`) e a fonte para. Volta antes de acender: a entrada continua devagar
   */
  const saidas = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const naVez = (m: maplibregl.Map, grupo: string, camadas: string[], sim: boolean) => {
    clearTimeout(saidas.current.get(grupo))
    if (sim) {
      for (const id of camadas) m.setLayoutProperty(id, "visibility", "visible")
      return
    }
    saidas.current.set(grupo, setTimeout(() => {
      if (mapa.current !== m) return
      for (const id of camadas) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", "none")
    }, TROCA_IMOVEIS_MS + 100))
  }

  const aplicar = (m: maplibregl.Map) => {
    const d = atuais.current
    const fonte = (id: string) => m.getSource(id) as maplibregl.GeoJSONSource | undefined
    fonte("focos")?.setData(focosFC(d.focos))
    fonte("alertas")?.setData(alertasFC(d.alertas))
    fonte("fundo")?.setData(fundoFC(d.contorno, d.vizinhos, d.unidades, d.rios))
    fonte("imoveis")?.setData(imoveisFC(d.imoveis))
    fonte("rios-rotulo")?.setData(nomesDosRiosFC(d.rios))
    fonte("margens")?.setData(margensFC(d.margens))
  }

  useEffect(() => {
    if (!caixa.current) return
    const m = new maplibregl.Map({
      container: caixa.current,
      style: estiloDoSatelite(densidade()),
      bounds: enquadrar,
      fitBoundsOptions: { padding: folga },
      interactive: false,
      attributionControl: false,
      fadeDuration: TROCA_ROTULO_MS,
      pixelRatio: densidade(),
      maxTileCacheSize: LADRILHOS_GUARDADOS,
    })
    mapa.current = m
    m.on("load", () => {
      const c = cores()
      for (const id of ["fundo", "imoveis", "rios-rotulo", "rios-rotulo-um", "alertas", "focos", "margens"]) m.addSource(id, { type: "geojson", data: vazio })
      // as unidades de conservação: fundo, embaixo de tudo, como se fossem do próprio mapa. Um tom por tipo: o parque na floresta,
      // os monumentos (a gruta e o rio) na água, as reservas particulares no verde mineral. Um fio branco bem fino em volta separa
      // a área do satélite e deixa ver as pequenas. Dizem onde a terra é protegida sem competir com o fogo e o desmatamento
      m.addLayer({
        id: "unidades",
        type: "fill",
        source: "fundo",
        filter: daCamada("unidades"),
        paint: {
          "fill-color": ["match", ["get", "classe"], "parque", c.floresta, "monumento", c.agua, c.mineral],
          "fill-opacity": OPACIDADE_UNIDADES,
        },
      })
      m.addLayer({ id: "unidades-fio", type: "line", source: "fundo", filter: daCamada("unidades"), paint: { "line-color": c.card, "line-width": 0.6, "line-opacity": 0.56 } })
      // os municípios vizinhos: tracejado branco, fino e meio apagado, embaixo de tudo. Diz onde o município acaba e o que vem
      // depois sem competir com o contorno (o trecho colado nele não vem: lerVizinhosTela)
      m.addLayer({
        id: "vizinhos",
        type: "line",
        source: "fundo",
        filter: daCamada("vizinhos"),
        layout: { "line-cap": "round" },
        paint: { "line-color": c.card, "line-width": 1.5, "line-opacity": 0.6, "line-dasharray": [3, 3] },
      })
      // os imóveis rurais, cada assunto na sua cena: os de foco num véu vermelho leve, os de alerta num âmbar leve, os dois com fio
      // branco, como as unidades de conservação, para dizer "este imóvel" sem competir com os focos e os alertas. O da vez ganha
      // véu mais forte e fio grosso com sombra, que se revezam entre duas camadas (a e b) para o anterior apagar enquanto o novo
      // acende. Começam apagados
      const troca = { duration: TROCA_IMOVEIS_MS, delay: 0 }
      for (const [assunto, cor] of [["focos", c.crit], ["desmatamento", c.warn], ["acoes", c.warn], ["margens", c.warn]] as const) {
        const deles: maplibregl.FilterSpecification = ["==", ["get", assunto], true]
        m.addLayer({ id: `imoveis-${assunto}`, type: "fill", source: "imoveis", filter: deles, paint: { "fill-color": cor, "fill-opacity": 0, "fill-opacity-transition": troca } })
        m.addLayer({ id: `imoveis-${assunto}-fio`, type: "line", source: "imoveis", filter: deles, paint: { "line-color": c.card, "line-width": 1.2, "line-opacity": 0, "line-opacity-transition": troca } })
      }
      for (const k of ["a", "b"] as const) {
        const so: maplibregl.FilterSpecification = ["==", ["get", "id"], ""]
        m.addLayer({ id: `imovel-${k}`, type: "fill", source: "imoveis", filter: so, paint: { "fill-color": c.crit, "fill-opacity": 0, "fill-opacity-transition": troca } })
        m.addLayer({ id: `imovel-${k}-sombra`, type: "line", source: "imoveis", filter: so, paint: { "line-color": c.foreground, "line-width": 6, "line-blur": 3, "line-opacity": 0, "line-opacity-transition": troca } })
        m.addLayer({ id: `imovel-${k}-fio`, type: "line", source: "imoveis", filter: so, paint: { "line-color": c.card, "line-width": 2.5, "line-opacity": 0, "line-opacity-transition": troca } })
      }
      // os rios principais, sempre à vista (pedido): azul-água fino, para situar o resto; na cena dos rios o da vez acende, mais
      // grosso, com um fio branco por fora que o separa do satélite (de longe, o rio é visto mesmo sobre a mata escura)
      const trocaRio = { duration: TROCA_IMOVEIS_MS, delay: 0 }
      const soNenhum = soORio("")
      // as margens de rio sem mata (a cena das margens): ocre, embaixo do rio, para o rio azul correr entre as margens que faltam.
      // São faixas de uns 30 m: de longe só a linha grossa as mostra; de perto entram o preenchimento e um fio escuro sobre o satélite
      const trocaMargem = { duration: TROCA_IMOVEIS_MS, delay: 0 }
      m.addLayer({ id: "margens-fundo", type: "fill", source: "margens", filter: soDoTipo("margem"), paint: { "fill-color": c.warn, "fill-opacity": 0, "fill-opacity-transition": trocaMargem } })
      m.addLayer({
        id: "margens-fio",
        type: "line",
        source: "margens",
        filter: soDoTipo("margem"),
        layout: { "line-join": "round" },
        paint: { "line-color": c.warn, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 4, 12, 2.5, 14, 1.5], "line-opacity": 0, "line-opacity-transition": trocaMargem },
      })
      // os córregos das margens, no azul dos rios e por cima do ocre: a margem sem mata é vista ao lado da água que ela suja
      m.addLayer({
        id: "margens-agua",
        type: "line",
        source: "margens",
        filter: soDoTipo("agua"),
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": c.aguaClara, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.2, 12, 2, 14, 3], "line-opacity": 0, "line-opacity-transition": trocaMargem },
      })
      m.addLayer({ id: "rios", type: "line", source: "fundo", filter: daCamada("rios"), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.aguaClara, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 2.2, 14, 3.5], "line-opacity": 0.9 } })
      m.addLayer({ id: "rio-aceso-fio", type: "line", source: "fundo", filter: soNenhum, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.card, "line-width": 8, "line-opacity": 0, "line-opacity-transition": trocaRio } })
      m.addLayer({ id: "rio-aceso", type: "line", source: "fundo", filter: soNenhum, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": c.agua, "line-width": 4.5, "line-opacity": 0, "line-opacity-transition": trocaRio } })
      // contorno do município: fio branco com uma sombra escura por fora, para ser visto sobre o mato e sobre o campo, de longe
      m.addLayer({ id: "contorno-sombra", type: "line", source: "fundo", filter: daCamada("contorno"), paint: { "line-color": c.foreground, "line-width": 7, "line-opacity": 0.35, "line-blur": 3 } })
      m.addLayer({ id: "contorno", type: "line", source: "fundo", filter: daCamada("contorno"), paint: { "line-color": c.card, "line-width": 2.5 } })
      // o nome de cada rio ao lado da linha, no rumo dela, como nos mapas de referência: letra pequena, branca, com um halo escuro
      // leve que a separa do satélite; repete ao longo do rio (nomesDosRiosFC). Só de perto (ZOOM_NOME_RIO, no efeito abaixo).
      // Fica acima do contorno, para o fio do município não cortar as letras
      m.addLayer({
        id: "rios-nome",
        type: "symbol",
        source: "rios-rotulo",
        // abaixo dele o nome é transparente (ZOOM_NOME_RIO), mas o MapLibre ainda checaria a sobreposição das centenas de lugares
        // a cada quadro dos voos na visão do município; fora da camada, não entram na conta
        minzoom: ZOOM_NOME_RIO.de,
        layout: {
          "text-field": ["get", "nome"],
          "text-rotate": ["get", "giro"],
          "text-rotation-alignment": "map",
          // ao lado da linha, não em cima dela: o rio continua à vista
          "text-offset": [0, -0.8],
          "text-font": ["Open Sans Semibold"],
          "text-size": TAMANHO_NOME_RIO,
          "text-letter-spacing": 0.04,
          "text-padding": 90,
        },
        paint: {
          "text-color": c.card,
          "text-halo-color": c.foreground,
          "text-halo-width": 1,
          "text-halo-blur": 0.8,
          "text-opacity": 0,
          "text-opacity-transition": { duration: TROCA_NOME_RIO_MS, delay: 0 },
        },
      })
      // na cena dos rios: um nome para cada rio, mesmo de longe (umNomePorRioFC); a mesma letra, apagada fora da cena
      m.addLayer({
        id: "rios-nome-um",
        type: "symbol",
        source: "rios-rotulo-um",
        layout: {
          "text-field": ["get", "nome"],
          "text-rotate": ["get", "giro"],
          "text-rotation-alignment": "map",
          // ao lado da linha, não em cima dela: o rio continua à vista
          "text-offset": [0, -0.8],
          "text-font": ["Open Sans Semibold"],
          "text-size": TAMANHO_NOME_RIO,
          "text-letter-spacing": 0.04,
          // os lugares já foram escolhidos sem encostar (umNomePorRioFC): o mapa não esconde nenhum. A colisão do MapLibre mede o
          // texto girado por uma caixa maior que ele e escondia o Formoso, o Sucuri e o Chapena
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": c.card,
          "text-halo-color": c.foreground,
          "text-halo-width": 1,
          "text-halo-blur": 0.8,
          "text-opacity": 0,
          "text-opacity-transition": { duration: TROCA_NOME_RIO_MS, delay: 0 },
        },
      })
      // o alerta de desmatamento dos últimos 30 dias (a tela só recebe esses), cheio e com borda
      // os dois só aparecem na vez deles (focosVisiveis, alertasVisiveis): começam apagados e o efeito acende
      const vez = { duration: TROCA_IMOVEIS_MS, delay: 0 }
      m.addLayer({ id: "alertas-fundo", type: "fill", source: "alertas", paint: { "fill-color": c.warn, "fill-opacity": 0, "fill-opacity-transition": vez } })
      m.addLayer({ id: "alertas-borda", type: "line", source: "alertas", paint: { "line-color": c.foreground, "line-width": 1.2, "line-opacity": 0, "line-opacity-transition": vez } })
      // o foco dos últimos 30 dias, num estilo só, leve mas visível (pedidos: "tá quase imperceptível", depois "ficou chamativo
      // demais"): um ponto vermelho cheio com fio branco, que o separa do véu vermelho do imóvel e do mato. Cresce um pouco com a
      // aproximação, para não sumir no imóvel de perto
      m.addLayer({
        id: "focos",
        type: "circle",
        source: "focos",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 5, 15, 6.5],
          "circle-color": c.crit,
          "circle-opacity": 0,
          "circle-opacity-transition": vez,
          "circle-stroke-color": c.card,
          "circle-stroke-width": 1.5,
          "circle-stroke-opacity": 0,
          "circle-stroke-opacity-transition": vez,
        },
      })
      pronto.current = true
      aplicar(m)
      setCarregado(true)
    })
    return () => {
      pronto.current = false
      for (const t of saidas.current.values()) clearTimeout(t)
      saidas.current.clear()
      aceso.current = { camada: "a", chave: null }
      nuvensNoMapa.current.clear()
      setCarregado(false)
      m.remove()
      mapa.current = null
    }
    // o mapa nasce uma vez; as mudanças chegam pelos efeitos abaixo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!depurar || !mapa.current) return
    const janela = window as unknown as { __mapaTela?: maplibregl.Map }
    janela.__mapaTela = mapa.current
    // o registro de requisições do navegador guarda 250 e para: no teste, cabe uma volta inteira de ladrilhos
    performance.setResourceTimingBufferSize(5000)
    return () => {
      delete janela.__mapaTela
    }
  }, [depurar, carregado])

  useEffect(() => {
    if (mapa.current && pronto.current) aplicar(mapa.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focos, alertas, contorno, vizinhos, unidades, imoveis, rios, margens])

  // as margens sem mata acendem na cena delas e apagam fora dela
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current) return
    m.setPaintProperty("margens-fundo", "fill-opacity", margensVisiveis ? OPACIDADE_MARGEM : 0)
    m.setPaintProperty("margens-fio", "line-opacity", margensVisiveis ? OPACIDADE_MARGEM : 0)
    m.setPaintProperty("margens-agua", "line-opacity", margensVisiveis ? 0.95 : 0)
    naVez(m, "margens", ["margens-fundo", "margens-fio", "margens-agua"], margensVisiveis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, margensVisiveis])

  // os rios aparecem na cena deles; o da vez acende (a troca de filtro é com a camada apagando e acendendo, sem piscar)
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current) return
    const aceso = rioAceso
    if (aceso) {
      const so = soORio(aceso)
      m.setFilter("rio-aceso-fio", so)
      m.setFilter("rio-aceso", so)
    }
    m.setPaintProperty("rio-aceso-fio", "line-opacity", aceso ? 0.85 : 0)
    m.setPaintProperty("rio-aceso", "line-opacity", aceso ? 1 : 0)
  }, [carregado, rioAceso])

  // a cena dos rios: quando o mapa assenta na visão dela, escolhe um lugar para o nome de cada rio na tela de agora;
  // só então os nomes entram (devagar). Fora da cena, a escolha é esquecida
  const [nomesEscolhidos, setNomesEscolhidos] = useState(false)
  const marcasAgora = useRef(marcas)
  marcasAgora.current = marcas
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current) return
    if (!umNomePorRio) {
      setNomesEscolhidos(false)
      return
    }
    const escolher = () => {
      const { width, height } = m.getContainer().getBoundingClientRect()
      const area = { x0: folga.left, y0: folga.top, x1: width - folga.right, y1: height - folga.bottom }
      // os círculos das estações e os números dos pontos de coleta, que ficam por cima dos nomes
      const obstaculos = marcasAgora.current
        .filter((x) => x.id.startsWith("clima-") || (x.id.startsWith("rio-") && !x.id.startsWith("rio-nome-")))
        .map((x) => m.project(x.ponto))
      const fonte = m.getSource("rios-rotulo-um") as maplibregl.GeoJSONSource | undefined
      fonte?.setData(umNomePorRioFC(atuais.current.rios, (c) => m.project(c), area, obstaculos, TAMANHO_NOME_RIO * escala))
      setNomesEscolhidos(true)
    }
    // escolhe quando o mapa assenta (parado e desenhado): antes disso a tela ainda não é a da cena e os lugares saíam errados
    m.once("idle", escolher)
    m.triggerRepaint()
    return () => {
      m.off("idle", escolher)
    }
    // a escolha é uma por entrada na cena: os passos seguintes aproximam um rio e os nomes ficam onde estão
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, umNomePorRio, rios])

  // os nomes dos rios. Fora da cena dos rios: aparecem conforme o mapa aproxima (acendem durante o voo) e somem quando ele se
  // afasta; discretos. Na cena dos rios: um nome para cada rio, mesmo de longe, e os de perto apagam (um nome só por rio); o rio da
  // vez fica com o nome um pouco mais forte. A troca entre os dois é cruzada, devagar
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current || !m.getLayer("rios-nome") || !m.getLayer("rios-nome-um")) return
    m.setLayoutProperty("rios-nome", "text-size", TAMANHO_NOME_RIO * escala)
    m.setLayoutProperty("rios-nome-um", "text-size", TAMANHO_NOME_RIO * escala)
    const forca: maplibregl.ExpressionSpecification | number = rioAceso ? ["case", ["==", ["get", "nome"], rioAceso], 0.95, 0.7] : 0.8
    m.setPaintProperty("rios-nome", "text-opacity", umNomePorRio ? 0 : ["interpolate", ["linear"], ["zoom"], ZOOM_NOME_RIO.de, 0, ZOOM_NOME_RIO.ate, forca])
    m.setPaintProperty("rios-nome-um", "text-opacity", umNomePorRio && nomesEscolhidos ? forca : 0)
    // texto apagado ainda ocupa lugar no mapa (o MapLibre esconde um nome que encosta noutro, mesmo invisível): a camada que não é a
    // da vez sai de vez, senão os nomes de perto, apagados, escondiam o Formoso na cena dos rios
    m.setLayoutProperty("rios-nome", "visibility", umNomePorRio ? "none" : "visible")
    m.setLayoutProperty("rios-nome-um", "visibility", umNomePorRio ? "visible" : "none")
  }, [carregado, rioAceso, umNomePorRio, nomesEscolhidos, escala])

  // os focos e o desmatamento acendem na vez deles e apagam fora dela
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current) return
    m.setPaintProperty("focos", "circle-opacity", focosVisiveis ? 0.95 : 0)
    m.setPaintProperty("focos", "circle-stroke-opacity", focosVisiveis ? 0.9 : 0)
    m.setPaintProperty("alertas-fundo", "fill-opacity", alertasVisiveis ? 0.65 : 0)
    m.setPaintProperty("alertas-borda", "line-opacity", alertasVisiveis ? 1 : 0)
    naVez(m, "focos", ["focos"], focosVisiveis)
    naVez(m, "alertas", ["alertas-fundo", "alertas-borda"], alertasVisiveis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, focosVisiveis, alertasVisiveis])

  // os imóveis aparecem e somem com a cena do assunto deles; o da vez acende no lugar do anterior
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current) return
    for (const assunto of ["focos", "desmatamento", "acoes", "margens"] as const) {
      // nas margens a fazenda é só o fio: o ocre das margens é o que se olha, e o véu ocre por cima o apagaria
      m.setPaintProperty(`imoveis-${assunto}`, "fill-opacity", imoveisDe === assunto && assunto !== "margens" ? VEU_IMOVEL : 0)
      m.setPaintProperty(`imoveis-${assunto}-fio`, "line-opacity", imoveisDe === assunto ? 0.75 : 0)
      naVez(m, `imoveis-${assunto}`, [`imoveis-${assunto}`, `imoveis-${assunto}-fio`], imoveisDe === assunto)
    }
    // o imóvel da vez só existe nas cenas de imóveis
    naVez(m, "imovel", ["a", "b"].flatMap((k) => [`imovel-${k}`, `imovel-${k}-sombra`, `imovel-${k}-fio`]), imoveisDe != null)
    const quer = imoveisDe && imovelAtivo ? imovelAtivo : null
    const chave = quer ? `${imoveisDe}:${quer}` : null
    if (chave === aceso.current.chave) return
    const acender = (k: "a" | "b", sim: boolean) => {
      m.setPaintProperty(`imovel-${k}`, "fill-opacity", sim && imoveisDe !== "margens" ? VEU_IMOVEL_ATIVO : 0)
      m.setPaintProperty(`imovel-${k}-sombra`, "line-opacity", sim ? 0.35 : 0)
      m.setPaintProperty(`imovel-${k}-fio`, "line-opacity", sim ? 1 : 0)
    }
    const sai = aceso.current.camada
    const entra = sai === "a" ? "b" : "a"
    acender(sai, false)
    if (quer) {
      const so: maplibregl.FilterSpecification = ["==", ["get", "id"], quer]
      for (const id of [`imovel-${entra}`, `imovel-${entra}-sombra`, `imovel-${entra}-fio`]) m.setFilter(id, so)
      // o véu aceso na cor do assunto (a camada está apagada: a cor troca sem ser vista)
      m.setPaintProperty(`imovel-${entra}`, "fill-color", `rgb(${rgbDoToken(imoveisDe === "focos" ? "--color-crit" : "--color-warn").join(", ")})`)
      acender(entra, true)
    }
    aceso.current = { camada: entra, chave }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, imoveisDe, imovelAtivo])

  // as nuvens: cada horário é uma imagem no mapa, acima do satélite e das unidades de conservação e abaixo dos limites, do
  // desmatamento e dos focos (a nuvem não esconde o que a tela conta). Entram e saem conforme as duas horas andam
  const chaveNuvens = nuvens?.quadros.map((q) => q.id).join("|") ?? ""
  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current) return
    const querem = new Set(nuvens?.quadros.map((q) => q.id) ?? [])
    for (const id of [...nuvensNoMapa.current]) {
      if (querem.has(id)) continue
      m.removeLayer(`nuvem-${id}`)
      m.removeSource(`nuvem-${id}`)
      nuvensNoMapa.current.delete(id)
    }
    for (const q of nuvens?.quadros ?? []) {
      if (nuvensNoMapa.current.has(q.id)) continue
      m.addSource(`nuvem-${q.id}`, { type: "image", url: q.url, coordinates: nuvens!.cantos })
      m.addLayer(
        {
          id: `nuvem-${q.id}`,
          type: "raster",
          source: `nuvem-${q.id}`,
          paint: {
            "raster-opacity": 0,
            "raster-opacity-transition": { duration: TROCA_NUVENS_MS, delay: 0 },
            "raster-fade-duration": 0,
            "raster-resampling": "linear",
          },
        },
        "vizinhos",
      )
      nuvensNoMapa.current.add(q.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, chaveNuvens])

  useEffect(() => {
    const m = mapa.current
    if (!m || !carregado || !pronto.current || !nuvens) return
    nuvens.quadros.forEach((q, i) => {
      if (!nuvensNoMapa.current.has(q.id)) return
      const daVez = nuvens.visivel && i === nuvens.atual
      m.setPaintProperty(`nuvem-${q.id}`, "raster-opacity", daVez ? OPACIDADE_NUVENS : 0)
      naVez(m, `nuvem-${q.id}`, [`nuvem-${q.id}`], daVez)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregado, chaveNuvens, nuvens?.atual, nuvens?.visivel])

  // as etiquetas: o MapLibre segura a caixa no ponto; o React desenha dentro dela
  const [caixas, setCaixas] = useState<Record<string, HTMLElement>>({})
  const chaveMarcas = marcas.map((x) => `${x.id}:${x.ponto.join(",")}:${x.ancora}:${x.deslocar?.join(",") ?? ""}`).join("|")
  useEffect(() => {
    const m = mapa.current
    if (!m) return
    const criadas = marcas.map((x) => {
      const el = document.createElement("div")
      const marker = new maplibregl.Marker({ element: el, anchor: x.ancora, offset: x.deslocar ?? [0, 0] }).setLngLat(x.ponto).addTo(m)
      return { id: x.id, el, marker }
    })
    setCaixas(Object.fromEntries(criadas.map((c) => [c.id, c.el])))
    return () => criadas.forEach((c) => c.marker.remove())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveMarcas])

  const chaveFolga = `${folga.top},${folga.right},${folga.bottom},${folga.left}`
  useEffect(() => {
    const m = mapa.current
    if (!m) return
    const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    m.fitBounds(enquadrar, { padding: folga, duration: reduzir ? 0 : VOO_MS, maxZoom: zoomMax, essential: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enquadrar, chaveFolga, zoomMax])

  // o MapLibre põe `position: relative` no próprio contêiner: o posicionamento fica numa caixa por fora
  return (
    <div className="absolute inset-0" aria-hidden>
      <div ref={caixa} className="h-full w-full" />
      {marcas.map((x) => (caixas[x.id] ? createPortal(x.conteudo, caixas[x.id], x.id) : null))}
    </div>
  )
}
