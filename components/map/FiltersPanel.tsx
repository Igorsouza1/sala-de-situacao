'use client'

import { CalendarRange, LandPlot, MapPinned, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { DateFilterControl } from './DateFilterControl'
import { PanelCard } from './PanelCard'
import { PropertyFilterControl } from './PropertyFilterControl'
import { activeFilterCount, filterSummary, type AreaFilter } from './helpers/filters'
import { affectsLine } from './helpers/layers'

// Painel Filtros (DESIGN.md 13.1): tudo aplica na hora, o cartão de cima diz o que está valendo e "Limpar tudo" desfaz.
// Os filtros não são globais: cada um diz em que camadas vale, e avisa se nenhuma delas está ligada.
// O dock mostra quantos filtros estão ligados, para quem fechou o painel não achar que o mapa está vazio por acaso.
// Cada cartão tem um ícone (o assunto de relance) e diz "Ligado" quando está mexendo no mapa (regra 7).

interface Affected {
  /** nomes das camadas em que o filtro vale */
  names: string[]
  /** alguma delas está ligada */
  anyOn: boolean
}

interface FiltersPanelProps {
  startDate: Date | null
  endDate: Date | null
  onDateChange: (start: Date | null, end: Date | null) => void
  area: AreaFilter
  onAreaChange: (filter: AreaFilter) => void
  dateAffects: Affected
  areaAffects: Affected
  /** filtro "Onde" (lib/recorte.ts): as áreas que recortam o mapa e a escolhida (null: a região toda) */
  recortes: { slug: string; name: string }[]
  recorte: string | null
  onRecorteChange: (slug: string | null) => void
  /** quem pode marcar uma camada como recorte: sem nenhuma marcada, o cartão diz onde se faz isso */
  canSetUpRecorte?: boolean
}

export function FiltersPanel({ startDate, endDate, onDateChange, area, onAreaChange, dateAffects, areaAffects, recortes, recorte, onRecorteChange, canSetUpRecorte }: FiltersPanelProps) {
  const recorteName = recortes.find((r) => r.slug === recorte)?.name ?? null
  const count = activeFilterCount(startDate, endDate, area, recorteName)
  const dateActive = !!(startDate || endDate)
  const areaActive = area.minArea !== undefined || area.maxArea !== undefined
  const title = count === 0 ? 'Nenhum filtro ligado' : count === 1 ? '1 filtro ligado' : `${count} filtros ligados`
  const sentence = count === 0 ? 'O mapa mostra tudo.' : filterSummary(startDate, endDate, area, recorteName)

  // O título diz que o filtro é o tamanho; a frase diz a unidade e que dá para limitar só um lado (nada de decifrar "ha").
  const areaAffectsLine = affectsLine(areaAffects.names, areaAffects.anyOn, 'Propriedades')
  const areaCaption = <>Em hectares (ha). Deixe um lado vazio para não limitar.{areaAffectsLine && <> {areaAffectsLine}</>}</>

  return (
    <div className="panel-rise space-y-4">
      {/* Resumo: diz em cor e em frase se há filtro (verde claro) ou não (neutro). Só o texto é refeito e pisca em verde claro
          quando muda, para a pessoa ver o que o clique dela mudou (8.4); o cartão em si não pisca, para não perder o fundo. */}
      <section role="status" className={cn('flex items-center gap-3 rounded-lg border p-4 transition-colors duration-300', count > 0 ? 'border-primary/30 bg-secondary/60' : 'border-border bg-card')}>
        <span aria-hidden className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors duration-300', count > 0 ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h4 key={title} className="animate-in fade-in-0 text-sm font-semibold duration-300">{title}</h4>
          <p key={sentence} className="animate-found -mx-1 mt-0.5 rounded-sm px-1 text-xs leading-snug text-muted-foreground">{sentence}</p>
        </div>
      </section>

      {/* Onde: vem antes de tudo porque é o que mais muda o mapa (vale para todas as camadas). Só aparece quando há área para escolher,
          ou para quem pode marcar uma, com a frase de onde se faz isso. */}
      {(recortes.length > 0 || canSetUpRecorte) && (
        <PanelCard
          title="Onde"
          icon={MapPinned}
          active={!!recorteName}
          caption={recortes.length > 0 ? 'Vale para todas as camadas. O que encosta na área aparece inteiro.' : 'Nenhuma área para escolher ainda.'}
        >
          {recortes.length > 0 ? (
            <RecorteChoice options={recortes} value={recorteName ? recorte : null} onChange={onRecorteChange} />
          ) : (
            <p className="text-xs leading-snug text-muted-foreground">
              Em Camadas, toque em ⋯ e em Editar camadas, escolha uma camada de áreas e ligue “Serve de recorte” em Mais opções.
            </p>
          )}
        </PanelCard>
      )}

      <PanelCard title="Período" icon={CalendarRange} active={dateActive} caption={affectsLine(dateAffects.names, dateAffects.anyOn, 'Período')}>
        <DateFilterControl startDate={startDate} endDate={endDate} onChange={onDateChange} />
      </PanelCard>

      <PanelCard title="Tamanho da propriedade" icon={LandPlot} active={areaActive} caption={areaCaption}>
        <PropertyFilterControl value={area} onChange={onAreaChange} />
      </PanelCard>

      {/* numa div: o movimento de entrada do painel (.panel-rise) não pode pisar no hover do botão.
          pt-4 (padding, não margem) soma ao espaço de 16 e dá 32 antes da barra de ação (6.3, C16). */}
      <div className="pt-4">
        <Button
          variant="outline"
          size="sm"
          className="w-full gap-2"
          aria-disabled={count === 0}
          title={count === 0 ? 'Não há filtro para limpar.' : undefined}
          onClick={() => { if (count === 0) return; onDateChange(null, null); onAreaChange({}); onRecorteChange(null) }}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
          Limpar tudo
        </Button>
      </div>
    </div>
  )
}

// As áreas em linhas (alvo de 48 px), uma escolha só, com "A região toda" primeiro: é o padrão e a saída do recorte.
// O ponto da escolha cresce ao marcar e encolhe ao desmarcar (8.1); setas movem a escolha, como num grupo de rádio.
function RecorteChoice({ options, value, onChange }: { options: { slug: string; name: string }[]; value: string | null; onChange: (slug: string | null) => void }) {
  const all = [{ slug: null as string | null, name: 'A região toda' }, ...options]
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const next = all[(i + d + all.length) % all.length]
    onChange(next.slug)
    const group = e.currentTarget.parentElement
    requestAnimationFrame(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
  }
  return (
    <div role="radiogroup" aria-label="Onde" className="-mx-2.5">
      {all.map((o, i) => {
        const checked = o.slug === value
        return (
          <button
            key={o.slug ?? 'regiao'}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.slug)}
            onKeyDown={(e) => move(e, i)}
            className="flex min-h-12 w-full items-center gap-3 rounded-md px-2.5 text-left text-sm transition-colors duration-200 hover:bg-muted focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring/30"
          >
            <span aria-hidden className={cn('grid size-4 shrink-0 place-items-center rounded-full border-2 transition-colors duration-200', checked ? 'border-primary' : 'border-input')}>
              <span className={cn('size-2 rounded-full bg-primary transition-[scale] duration-200 ease-spring', checked ? 'scale-100' : 'scale-0')} />
            </span>
            <span className={cn('min-w-0 truncate', checked && 'font-medium')}>{o.name}</span>
          </button>
        )
      })}
    </div>
  )
}
