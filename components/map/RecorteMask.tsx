'use client'

import { useMemo } from 'react'
import { Layer, Source } from 'react-map-gl/maplibre'
import type { FeatureCollection } from 'geojson'
import type { BasemapKey } from './helpers/basemaps'
import { maskOutside } from './helpers/recorte-mask'
import { useOverlayInk } from './helpers/use-overlay-ink'

// O recorte do filtro "Onde" no mapa (13.1): fora da área, o mapa recua (escurece no satélite, clareia nas bases claras, com a cor do fio
// de contorno de cada base); a borda da área leva o mesmo contorno da seleção do Explorar. A pessoa vê onde está olhando sem ler nada.
export function RecorteMask({ shape, basemap }: { shape: FeatureCollection; basemap: BasemapKey }) {
  const ink = useOverlayInk(basemap)
  const mask = useMemo(() => maskOutside(shape), [shape])
  if (!mask) return null
  return (
    <>
      <Source id="recorte-fora" type="geojson" data={mask}>
        <Layer id="recorte-fora-fill" type="fill" paint={{ 'fill-color': ink.casingColor, 'fill-opacity': 0.45 }} />
      </Source>
      <Source id="recorte-borda" type="geojson" data={shape}>
        <Layer id="recorte-borda-casing" type="line" paint={{ 'line-color': ink.casingColor, 'line-width': 5, 'line-opacity': ink.casingOpacity }} />
        <Layer id="recorte-borda-line" type="line" paint={{ 'line-color': ink.lineColor, 'line-width': 2.5 }} />
      </Source>
    </>
  )
}
