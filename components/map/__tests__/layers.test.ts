import { affectsLine, filterLine, filterNoteFor, initialVisibleSlugs, geometryKind, isLayerOn, onMapLine, restoreVisibleSlugs } from '../helpers/layers'

describe('initialVisibleSlugs', () => {
  const bonito = [
    { slug: 'propriedades' },
    { slug: 'banhado' },
    { slug: 'raw_firms' },
    { slug: 'acoes', groups: [{ id: 'agua' }, { id: 7 }] },
    { slug: 'estradas' },
  ]

  it('abre só com propriedades, focos, desmatamento e ações (e os grupos delas)', () => {
    expect(initialVisibleSlugs(bonito)).toEqual(['propriedades', 'raw_firms', 'acoes__agua', 'acoes__7', 'acoes'])
  })

  it('o catálogo manda: `true` liga uma camada fora da lista e `false` desliga uma da lista', () => {
    const catalogo = [
      { slug: 'propriedades', visualConfig: { defaultVisibility: false } },
      { slug: 'raw_firms' },
      { slug: 'estradas', visualConfig: { defaultVisibility: true } },
      { slug: 'banhado', visualConfig: { defaultVisibility: false } },
    ]
    expect(initialVisibleSlugs(catalogo)).toEqual(['raw_firms', 'estradas'])
  })

  it('se alguém desligou tudo de propósito, abre vazio (não liga tudo)', () => {
    expect(initialVisibleSlugs([{ slug: 'a', visualConfig: { defaultVisibility: false } }, { slug: 'b' }])).toEqual([])
  })

  it('valor que não é booleano no catálogo é ignorado', () => {
    expect(initialVisibleSlugs([{ slug: 'propriedades', visualConfig: { defaultVisibility: 'sim' } }, { slug: 'x' }])).toEqual(['propriedades'])
  })

  it('região sem nenhuma camada-padrão liga todas, em vez de abrir em branco', () => {
    expect(initialVisibleSlugs([{ slug: 'rede-amolar' }, { slug: 'rios' }])).toEqual(['rede-amolar', 'rios'])
  })
})

describe('isLayerOn', () => {
  it('conta a camada ligada se ela ou algum grupo dela está visível', () => {
    expect(isLayerOn('acoes', ['acoes__agua'])).toBe(true)
    expect(isLayerOn('acoes', ['acoes'])).toBe(true)
    expect(isLayerOn('acoes', ['acoes-extra', 'propriedades'])).toBe(false) // prefixo parecido não vale
  })
})

describe('filterNoteFor', () => {
  it('o período vale para 3 camadas e o tamanho para 1; as outras ignoram os dois', () => {
    expect(filterNoteFor('raw_firms', true, true)).toBe('período')
    expect(filterNoteFor('propriedades', true, true)).toBe('tamanho')
    expect(filterNoteFor('estradas', true, true)).toBeNull()
    expect(filterNoteFor('raw_firms', false, true)).toBeNull() // filtro desligado não marca a camada
  })
})

describe('filterLine', () => {
  it('diz quando o filtro deixou zero e quando só filtrou', () => {
    expect(filterLine('período', 0)).toBe('Nenhum resultado para o período escolhido.')
    expect(filterLine('tamanho', 12)).toBe('Filtrada pelo tamanho.')
    expect(filterLine('período', undefined)).toBe('Filtrada pelo período.') // ainda carregando
  })
})

describe('affectsLine', () => {
  it('lista as camadas em português corrente', () => {
    expect(affectsLine(['Focos', 'Desmatamento', 'Ações'], true)).toBe('Vale para: Focos, Desmatamento e Ações.')
    expect(affectsLine(['Propriedades'], true)).toBe('Vale para: Propriedades.')
  })

  it('avisa quando nenhuma está ligada e some quando a região não tem nenhuma', () => {
    expect(affectsLine(['Propriedades'], false)).toBe('Vale para: Propriedades. Nenhuma está ligada: ligue uma em Camadas para ver o efeito.')
    expect(affectsLine([], false)).toBeNull()
  })

  it('não repete o título quando o filtro vale para uma camada de mesmo nome', () => {
    expect(affectsLine(['Propriedades'], true, 'Propriedades')).toBeNull()
    expect(affectsLine(['Propriedades'], false, 'Propriedades')).toBe('Está desligada em Camadas: ligue para ver o efeito.')
    expect(affectsLine(['Focos', 'Ações'], true, 'Período')).toBe('Vale para: Focos e Ações.')
  })
})

describe('restoreVisibleSlugs', () => {
  const catalogo = [{ slug: 'propriedades' }, { slug: 'raw_firms' }, { slug: 'estradas' }, { slug: 'acoes', groups: [{ id: 'agua' }] }]

  it('sem nada salvo, abre no padrão', () => {
    expect(restoreVisibleSlugs(catalogo, undefined)).toEqual(initialVisibleSlugs(catalogo))
  })

  it('devolve o que a pessoa deixou ligado, sem ligar nada por conta própria', () => {
    expect(restoreVisibleSlugs(catalogo, ['estradas', 'acoes__agua'])).toEqual(['estradas', 'acoes__agua'])
  })

  it('ignora o que saiu do catálogo e mantém o resto', () => {
    expect(restoreVisibleSlugs(catalogo, ['estradas', 'camada-apagada'])).toEqual(['estradas'])
  })

  it('se tudo o que estava salvo sumiu, volta ao padrão', () => {
    expect(restoreVisibleSlugs(catalogo, ['camada-apagada'])).toEqual(initialVisibleSlugs(catalogo))
  })

  it('lista vazia salva é uma escolha (ocultou todas) e vale', () => {
    expect(restoreVisibleSlugs(catalogo, [])).toEqual([])
  })
})

describe('onMapLine', () => {
  it('diz quantas coisas a camada mostra, com o nome do que é', () => {
    expect(onMapLine(128, 'polygon')).toBe('128 áreas no mapa')
    expect(onMapLine(1, 'polygon')).toBe('1 área no mapa')
    expect(onMapLine(3, 'line')).toBe('3 trechos no mapa')
    expect(onMapLine(1, 'point')).toBe('1 ponto no mapa')
  })

  it('número grande com separador de milhar', () => {
    expect(onMapLine(12345, 'polygon')).toBe('12.345 áreas no mapa')
  })

  it('zero com filtro diz que o filtro escondeu tudo; o filtro que não zera fica na lista, não aqui', () => {
    expect(onMapLine(0, 'point', 'período')).toBe('Nenhum resultado para o período escolhido.')
    expect(onMapLine(40, 'point', 'período')).toBe('40 pontos no mapa')
  })

  it('sem contagem, zero sem filtro ou sem tipo (raster, mapa de calor): sem frase', () => {
    expect(onMapLine(undefined, 'polygon')).toBeNull()
    expect(onMapLine(0, 'polygon')).toBeNull()
    expect(onMapLine(5, undefined)).toBeNull()
  })
})

describe('geometryKind', () => {
  it('lê o tipo da primeira geometria, simples ou múltipla', () => {
    expect(geometryKind([{ geometry: { type: 'MultiPolygon' } }])).toBe('polygon')
    expect(geometryKind([{ geometry: null }, { geometry: { type: 'LineString' } }])).toBe('line')
    expect(geometryKind([{ geometry: { type: 'MultiPoint' } }])).toBe('point')
  })

  it('sem geometria, sem tipo', () => {
    expect(geometryKind([])).toBeUndefined()
    expect(geometryKind([{ geometry: { type: 'GeometryCollection' } }])).toBeUndefined()
  })
})
