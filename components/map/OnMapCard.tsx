'use client'

import { useMemo } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapse } from '@/components/ui/collapse'
import { cn } from '@/lib/utils'
import { flattenLayout, type MapLayout } from './helpers/layer-layout'
import { isLayerOn, onMapLine, type FilterNote, type GeometryKind } from './helpers/layers'
import { Legend, type LayerManagerOption, type LayerStatus } from './LayerManager'
import { PanelCard } from './PanelCard'

// "No mapa agora" (painel Camadas, 13.1): responde sem procurar o que a pessoa está vendo. Só as camadas ligadas, na ordem do mapa (a de cima
// primeiro), cada uma com a amostra e o que ela põe no mapa em palavras ("128 áreas no mapa"). O X desliga ali mesmo.
// Toda camada fica montada e só abre quando ligada: quem liga cresce, quem desliga encolhe e some (8.4), sem nada pular.

interface OnMapCardProps {
  options: LayerManagerOption[]
  layout?: MapLayout
  activeLayers: string[]
  counts?: Record<string, number>
  kinds?: Record<string, GeometryKind>
  /** a área do filtro "Onde" (lib/recorte.ts), quando há uma */
  recorteName?: string | null
  status?: Record<string, LayerStatus>
  filterNotes?: Record<string, FilterNote>
  onLayerToggle: (slug: string, isChecked: boolean) => void
  onGroupToggle?: (slugs: string[], isChecked: boolean) => void
  onHideAll: () => void
}

export function OnMapCard({ options, layout, activeLayers, counts, kinds, recorteName, status, filterNotes, onLayerToggle, onGroupToggle, onHideAll }: OnMapCardProps) {
  // a ordem da pilha (o que está em cima na lista está em cima no mapa); o que ainda não entrou na organização vem por último
  const ordered = useMemo(() => {
    if (!layout) return options
    const bySlug = new Map(options.map((o) => [o.slug, o]))
    const seen = new Set<string>()
    const out: LayerManagerOption[] = []
    for (const slug of flattenLayout(layout)) {
      const o = bySlug.get(slug)
      if (o && !seen.has(slug)) { out.push(o); seen.add(slug) }
    }
    for (const o of options) if (!seen.has(o.slug)) out.push(o)
    return out
  }, [options, layout])

  const on = (o: LayerManagerOption) => (o.subOptions?.length ? o.subOptions.some((s) => activeLayers.includes(s.slug)) : isLayerOn(o.slug, activeLayers))
  const shown = ordered.filter(on).length
  const turnOff = (o: LayerManagerOption) => {
    if (o.subOptions?.length) onGroupToggle?.(o.subOptions.map((s) => s.slug), false)
    else onLayerToggle(o.slug, false)
  }

  const line = (o: LayerManagerOption): { text: string; tone?: 'crit' } | null => {
    const s = status?.[o.slug]
    if (s === 'loading') return { text: 'Carregando…' }
    if (s === 'error') return { text: 'Não carregou. Tente de novo na lista.', tone: 'crit' }
    const text = onMapLine(counts?.[o.slug], kinds?.[o.slug], filterNotes?.[o.slug])
    return text ? { text } : null
  }

  return (
    <PanelCard
      title="No mapa agora"
      caption={
        // com um recorte, a frase diz que tudo aqui é só de dentro da área (o filtro mora em Filtros, longe deste cartão)
        (() => {
          const text = shown === 0
            ? 'Nada ligado. Ligue uma camada na lista.'
            : recorteName ? `Só o que está em ${recorteName}. A de cima primeiro.` : 'Na ordem do mapa: a de cima primeiro.'
          return <span key={text} className="animate-text-in block">{text}</span>
        })()
      }
    >
      <ul aria-label="Camadas ligadas">
        {ordered.map((o) => {
          const isOn = on(o)
          const l = isOn ? line(o) : null
          return (
            <li key={o.id}>
              <Collapse open={isOn} clip>
                <div className="flex min-h-12 items-center gap-3">
                  <Legend option={o} checked />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{o.label}</p>
                    {l && (
                      <p key={l.text} className={cn('animate-text-in mt-0.5 truncate text-xs leading-snug', l.tone === 'crit' ? 'text-crit' : 'text-muted-foreground')}>
                        {l.text}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    title="Desligar"
                    aria-label={`Desligar ${o.label}`}
                    onClick={() => turnOff(o)}
                    className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-[background-color,color,scale] duration-200 ease-spring hover:bg-muted hover:text-foreground active:scale-[0.94] focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring/30"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </Collapse>
            </li>
          )
        })}
      </ul>
      <Collapse open={shown > 1} clip>
        <Button variant="outline" size="sm" className="mt-3 w-full text-xs" onClick={onHideAll}>
          Desligar todas
        </Button>
      </Collapse>
    </PanelCard>
  )
}
