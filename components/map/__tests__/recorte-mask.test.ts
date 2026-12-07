import { maskOutside } from '../helpers/recorte-mask'

const ring = [[0, 0], [1, 0], [1, 1], [0, 0]]
const fc = (...geometries: any[]) => ({ type: 'FeatureCollection' as const, features: geometries.map((geometry) => ({ type: 'Feature' as const, properties: {}, geometry })) })

describe('maskOutside', () => {
  it('o mundo com um buraco por área: polígono e multipolígono', () => {
    const mask = maskOutside(fc({ type: 'Polygon', coordinates: [ring] }, { type: 'MultiPolygon', coordinates: [[ring], [ring]] }))
    expect(mask?.geometry.coordinates).toHaveLength(4)
    expect(mask?.geometry.coordinates[0][0]).toEqual([-180, -85])
  })

  it('a ilha de dentro (anel interno) não vira buraco', () => {
    const mask = maskOutside(fc({ type: 'Polygon', coordinates: [ring, [[0.2, 0.2], [0.4, 0.2], [0.4, 0.4], [0.2, 0.2]]] }))
    expect(mask?.geometry.coordinates).toHaveLength(2)
  })

  it('sem área (vazio, só pontos ou linhas): sem máscara', () => {
    expect(maskOutside(null)).toBeNull()
    expect(maskOutside(fc({ type: 'Point', coordinates: [0, 0] }, { type: 'LineString', coordinates: [[0, 0], [1, 1]] }))).toBeNull()
  })
})
