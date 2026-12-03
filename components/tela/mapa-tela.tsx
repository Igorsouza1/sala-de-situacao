"use client"

import "@/lib/maplibre-worker"
import * as maplibregl from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { FeatureCollection, Geometry } from "geojson"
import { STATIC_STYLES } from "@/components/map/helpers/basemaps"
import type { Bbox, UnidadeTela } from "@/lib/tela/boletim"

// O mapa da tela: o satélite suave (o padrão do mapa principal, DESIGN.md 13) no mapa inteiro, os vizinhos num tracejado leve, as unidades de conservação num tom por tipo, sem borda, o contorno do município por cima e
// TUDO o que a tela tem para mostrar, o tempo todo: focos, alertas, estações e a chuva. O recente vem cheio; o mais velho, claro.
// Ninguém mexe nele: sem controles, sem arrastar; a cada cena ele só voa até o enquadramento novo, devagar (DESIGN.md 8.4).

const VOO_MS = 2400

/** o véu das unidades de conservação: o bastante para tingir o satélite, pouco para não virar assunto */
export const OPACIDADE_UNIDADES = 0.42

export interface Folga {
  top: number
  right: number
  bottom: number
  left: number
}

export interface PontoMapa {
  ponto: [number, number]
  recente: boolean
}

export interface AreaMapa {
  geometria: Geometry | null
  recente: boolean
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

/** O MapLibre não lê var() nem color-mix(): a cor do token é pintada num pixel e lida de volta em rgb. */
function rgb(css: string): string {
  const tela = document.createElement("canvas")
  tela.width = tela.height = 1
  const ctx = tela.getContext("2d")
  if (!ctx) return css
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

function cores() {
  const css = getComputedStyle(document.documentElement)
  const v = (n: string) => rgb(css.getPropertyValue(n).trim())
  return {
    crit: v("--color-crit"),
    warn: v("--color-warn"),
    card: v("--color-card"),
    floresta: v("--color-primary"),
    agua: v("--color-water"),
    mineral: v("--color-mineral"),
    foreground: v("--color-foreground"),
  }
}

const vazio: FeatureCollection = { type: "FeatureCollection", features: [] }

const focosFC = (focos: PontoMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: focos.map((f) => ({ type: "Feature", properties: { recente: f.recente }, geometry: { type: "Point", coordinates: f.ponto } })),
})

const alertasFC = (alertas: AreaMapa[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: alertas.flatMap((a) => (a.geometria ? [{ type: "Feature" as const, properties: { recente: a.recente }, geometry: a.geometria }] : [])),
})

const unidadesFC = (unidades: UnidadeTela[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: unidades.map((u) => ({ type: "Feature", properties: { classe: u.classe }, geometry: u.geometria })),
})

const recente = ["get", "recente"] as maplibregl.ExpressionSpecification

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
}

export function MapaTela({ contorno, vizinhos, unidades, enquadrar, focos, alertas, marcas, folga }: MapaTelaProps) {
  const caixa = useRef<HTMLDivElement>(null)
  const mapa = useRef<maplibregl.Map | null>(null)
  const pronto = useRef(false)
  // os dados mais novos: quando o estilo termina de carregar, desenha o que já chegou
  const atuais = useRef({ focos, alertas, contorno, vizinhos, unidades })
  atuais.current = { focos, alertas, contorno, vizinhos, unidades }

  const aplicar = (m: maplibregl.Map) => {
    const d = atuais.current
    const fonte = (id: string) => m.getSource(id) as maplibregl.GeoJSONSource | undefined
    fonte("focos")?.setData(focosFC(d.focos))
    fonte("alertas")?.setData(alertasFC(d.alertas))
    if (d.contorno) fonte("contorno")?.setData(d.contorno)
    fonte("vizinhos")?.setData(d.vizinhos ?? vazio)
    fonte("unidades")?.setData(unidadesFC(d.unidades))
  }

  useEffect(() => {
    if (!caixa.current) return
    const m = new maplibregl.Map({
      container: caixa.current,
      style: STATIC_STYLES["satellite-soft"] as maplibregl.StyleSpecification,
      bounds: enquadrar,
      fitBoundsOptions: { padding: folga },
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
    })
    mapa.current = m
    m.on("load", () => {
      const c = cores()
      for (const id of ["unidades", "vizinhos", "contorno", "alertas", "focos"]) m.addSource(id, { type: "geojson", data: vazio })
      // as unidades de conservação: fundo, embaixo de tudo, como se fossem do próprio mapa. Um tom por tipo: o parque na floresta,
      // os monumentos (a gruta e o rio) na água, as reservas particulares no verde mineral. Um fio branco bem fino em volta separa
      // a área do satélite e deixa ver as pequenas. Dizem onde a terra é protegida sem competir com o fogo e o desmatamento
      m.addLayer({
        id: "unidades",
        type: "fill",
        source: "unidades",
        paint: {
          "fill-color": ["match", ["get", "classe"], "parque", c.floresta, "monumento", c.agua, c.mineral],
          "fill-opacity": OPACIDADE_UNIDADES,
        },
      })
      m.addLayer({ id: "unidades-fio", type: "line", source: "unidades", paint: { "line-color": c.card, "line-width": 0.6, "line-opacity": 0.56 } })
      // os municípios vizinhos: tracejado branco, fino e meio apagado, embaixo de tudo. Diz onde o município acaba e o que vem
      // depois sem competir com o contorno (o trecho colado nele não vem: lerVizinhosTela)
      m.addLayer({
        id: "vizinhos",
        type: "line",
        source: "vizinhos",
        layout: { "line-cap": "round" },
        paint: { "line-color": c.card, "line-width": 1.5, "line-opacity": 0.6, "line-dasharray": [3, 3] },
      })
      // contorno do município: fio branco com uma sombra escura por fora, para ser visto sobre o mato e sobre o campo, de longe
      m.addLayer({ id: "contorno-sombra", type: "line", source: "contorno", paint: { "line-color": c.foreground, "line-width": 7, "line-opacity": 0.35, "line-blur": 3 } })
      m.addLayer({ id: "contorno", type: "line", source: "contorno", paint: { "line-color": c.card, "line-width": 2.5 } })
      // alerta do último mês cheio; o do ano, claro (o mapa mostra tudo o que temos, a idade fica na intensidade)
      m.addLayer({ id: "alertas-fundo", type: "fill", source: "alertas", paint: { "fill-color": c.warn, "fill-opacity": ["case", recente, 0.65, 0.45] } })
      m.addLayer({ id: "alertas-borda", type: "line", source: "alertas", paint: { "line-color": c.foreground, "line-width": ["case", recente, 1.2, 1], "line-opacity": ["case", recente, 1, 0.7] } })
      // o foco de desde ontem tem um halo para ser visto a três metros da TV; o do mês fica menor e mais claro
      m.addLayer({ id: "focos-halo", type: "circle", source: "focos", filter: recente, paint: { "circle-radius": 14, "circle-color": c.crit, "circle-opacity": 0.25 } })
      m.addLayer({
        id: "focos",
        type: "circle",
        source: "focos",
        paint: {
          "circle-radius": ["case", recente, 6, 4],
          "circle-color": c.crit,
          "circle-opacity": ["case", recente, 1, 0.6],
          "circle-stroke-color": c.card,
          "circle-stroke-width": ["case", recente, 2, 1],
          "circle-stroke-opacity": ["case", recente, 1, 0.6],
        },
      })
      pronto.current = true
      aplicar(m)
    })
    return () => {
      pronto.current = false
      m.remove()
      mapa.current = null
    }
    // o mapa nasce uma vez; as mudanças chegam pelos efeitos abaixo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (mapa.current && pronto.current) aplicar(mapa.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focos, alertas, contorno, vizinhos, unidades])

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
    m.fitBounds(enquadrar, { padding: folga, duration: reduzir ? 0 : VOO_MS, maxZoom: 13, essential: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enquadrar, chaveFolga])

  // o MapLibre põe `position: relative` no próprio contêiner: o posicionamento fica numa caixa por fora
  return (
    <div className="absolute inset-0" aria-hidden>
      <div ref={caixa} className="h-full w-full" />
      {marcas.map((x) => (caixas[x.id] ? createPortal(x.conteudo, caixas[x.id], x.id) : null))}
    </div>
  )
}
