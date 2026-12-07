import { canBeRecorte, isRecorte, parseRecorteParam } from '../recorte'

describe('isRecorte', () => {
  it('só vale com true explícito no catálogo', () => {
    expect(isRecorte({ recorte: true })).toBe(true)
    expect(isRecorte({ recorte: 'sim' })).toBe(false)
    expect(isRecorte({})).toBe(false)
    expect(isRecorte(null)).toBe(false)
  })
})

describe('canBeRecorte', () => {
  it('camada de áreas em layer_data pode', () => {
    expect(canBeRecorte({}, 'fill')).toBe(true)
    expect(canBeRecorte(null, 'fill')).toBe(true)
  })

  it('tabela do sistema (Propriedades) e camada que não é de áreas não podem', () => {
    expect(canBeRecorte({ sourceType: 'table', tableName: 'propriedades' }, 'fill')).toBe(false)
    expect(canBeRecorte({}, 'line')).toBe(false)
    expect(canBeRecorte({}, 'circle')).toBe(false)
    expect(canBeRecorte({}, undefined)).toBe(false)
  })
})

describe('parseRecorteParam', () => {
  const p = (q: string) => parseRecorteParam(new URLSearchParams(q))

  it('ausente ou vazio é a região toda', () => {
    expect(p('')).toEqual({ ok: true, slug: null })
    expect(p('recorte=')).toEqual({ ok: true, slug: null })
  })

  it('aceita o nome de uma camada', () => {
    expect(p('recorte=bacia-rio-da-prata')).toEqual({ ok: true, slug: 'bacia-rio-da-prata' })
    expect(p('recorte=municipio_bonito')).toEqual({ ok: true, slug: 'municipio_bonito' })
  })

  it('recusa o que não é nome de camada', () => {
    expect(p("recorte=x'; drop")).toEqual({ ok: false })
    expect(p(`recorte=${'a'.repeat(101)}`)).toEqual({ ok: false })
  })
})
