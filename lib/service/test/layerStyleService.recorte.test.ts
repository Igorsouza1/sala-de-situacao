jest.mock('@/db', () => ({ db: {} }))
jest.mock('@/lib/repositories/layerRepository', () => ({ findLayerEntryBySlug: jest.fn(), updateLayerEntry: jest.fn() }))
import { findLayerEntryBySlug, updateLayerEntry } from '@/lib/repositories/layerRepository'
import { updateLayerEdit, type LayerEditError } from '../layerStyleService'

const style = { shape: 'fill' as const, color: '#000000', fillColor: '#32a852', fillOpacity: 0.2, opacity: 1, weight: 1.5, radius: 6 }
const edit = { name: 'Bacia', category: 'Base Territorial' as const, defaultVisibility: false, style, recorte: true }
const superadmin = { tenantId: 'org-a', isSuperadmin: true }

beforeEach(() => {
  jest.resetAllMocks()
  ;(updateLayerEntry as jest.Mock).mockResolvedValue({ id: 1 })
})

describe('updateLayerEdit: "Serve de recorte"', () => {
  it('camada de áreas em layer_data pode ser recorte', async () => {
    ;(findLayerEntryBySlug as jest.Mock).mockResolvedValue({ id: 1, slug: 'bacia', tenantId: null, scope: 'global', schemaConfig: {}, visualConfig: { baseStyle: { type: 'polygon' } } })
    const out = await updateLayerEdit('bacia', edit, superadmin)
    expect(out.visualConfig.recorte).toBe(true)
  })

  it('tabela do sistema (Propriedades) não pode: 400 sem gravar', async () => {
    ;(findLayerEntryBySlug as jest.Mock).mockResolvedValue({ id: 2, slug: 'propriedades', tenantId: null, scope: 'global', schemaConfig: { sourceType: 'table', tableName: 'propriedades' }, visualConfig: { baseStyle: { type: 'polygon' } } })
    await expect(updateLayerEdit('propriedades', edit, superadmin)).rejects.toMatchObject({ status: 400 } as Partial<LayerEditError>)
    expect(updateLayerEntry).not.toHaveBeenCalled()
  })
})
