import type { Feature, FeatureCollection, Polygon, Position } from 'geojson'

// O que fica FORA do recorte do filtro "Onde" (lib/recorte.ts): o mundo com um buraco em cada área do recorte. O mapa pinta isso
// esmaecido, então a área escolhida aparece acesa e o resto recua, sem esconder nada (13.1).
// Só o anel de fora de cada polígono vira buraco: uma ilha dentro da área não precisa ficar escura.
const WORLD: Position[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]

export function maskOutside(fc: FeatureCollection | null | undefined): Feature<Polygon> | null {
  const holes: Position[][] = []
  for (const f of fc?.features ?? []) {
    const g = f.geometry
    if (g?.type === 'Polygon' && g.coordinates[0]?.length) holes.push(g.coordinates[0])
    else if (g?.type === 'MultiPolygon') for (const p of g.coordinates) if (p[0]?.length) holes.push(p[0])
  }
  if (holes.length === 0) return null
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [WORLD, ...holes] } }
}
