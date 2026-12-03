// Contas de lugar da tela, puras e sem nada de servidor: o servidor (as estações de tempo) e o navegador (as nuvens) usam as mesmas.
import type { Geometry, Position } from "geojson"

const RAD = Math.PI / 180
export function distanciaKm(a: [number, number], b: [number, number]): number {
  const dLat = (b[1] - a[1]) * RAD
  const dLon = (b[0] - a[0]) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

function dentroDoAnel(p: [number, number], anel: Position[]): boolean {
  let dentro = false
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i]
    const [xj, yj] = anel[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

/** o ponto cai dentro do município? (polígono com buracos, multipolígono ou coleção) */
export function pontoDentro(p: [number, number], g: Geometry | null): boolean {
  if (!g) return true
  switch (g.type) {
    case "Polygon":
      return dentroDoAnel(p, g.coordinates[0]) && !g.coordinates.slice(1).some((buraco) => dentroDoAnel(p, buraco))
    case "MultiPolygon":
      return g.coordinates.some((poli) => pontoDentro(p, { type: "Polygon", coordinates: poli }))
    case "GeometryCollection":
      return g.geometries.some((x) => pontoDentro(p, x))
    default:
      return false
  }
}
