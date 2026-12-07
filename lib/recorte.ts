// Recorte (filtro "Onde", DESIGN.md 13.1): uma parte da Região (o Município de Bonito, a Bacia do Rio da Prata) que limita o que TODAS as
// camadas mostram. O recorte é uma camada de áreas do catálogo marcada por quem administra ("Serve de recorte", no editor); o que
// encosta nas áreas dela aparece inteiro (uma propriedade na divisa não é cortada ao meio). A mesma regra vale na tela e no servidor.

type Json = Record<string, any> | null | undefined

/** A camada está marcada como recorte no catálogo. */
export const isRecorte = (visualConfig: Json): boolean => visualConfig?.recorte === true

/**
 * Só camada de áreas guardada em `layer_data` pode ser recorte: é de onde o servidor lê a geometria para filtrar as outras.
 * As tabelas do sistema (Propriedades, Ações…) são o que se filtra, não o que filtra.
 */
export const canBeRecorte = (schemaConfig: Json, shape: string | undefined): boolean =>
  schemaConfig?.sourceType !== 'table' && shape === 'fill'

const SLUG = /^[A-Za-z0-9_-]{1,100}$/
/** Tem cara de nome de camada (o que a URL e o navegador aceitam guardar). */
export const isRecorteSlug = (v: unknown): v is string => typeof v === 'string' && SLUG.test(v)

/** Lê `?recorte=` de uma URL: ausente ou vazio é "a região toda"; um valor que não é um nome de camada é recusado. */
export function parseRecorteParam(params: URLSearchParams): { ok: true; slug: string | null } | { ok: false } {
  const raw = params.get('recorte')
  if (raw === null || raw === '') return { ok: true, slug: null }
  return SLUG.test(raw) ? { ok: true, slug: raw } : { ok: false }
}
