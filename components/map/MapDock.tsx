'use client'

import { createContext, forwardRef, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OverlayScroll } from '@/components/ui/overlay-scroll'
import { controlItem, controlSurface } from './helpers/control-style'
import { clampRect, clearWindow, moveRect, readWindow, resizeRect, saveWindow, type ResizeDir, type Viewport, type WinRect } from './helpers/window-rect'

// Dock do mapa (DESIGN.md 13): uma barra só, embaixo e centralizada, onde moram os grupos de funções (Camadas, Filtros…).
// Rótulo sempre visível: no celular não existe hover para o tooltip (11). Os painéis abrem para cima, a partir do botão
// que os abriu, um por vez, e não bloqueiam o mapa: fecham no X, no Esc ou ao abrir outro (8.4).

const DockContext = createContext<{ open: string | null; setOpen: (id: string | null) => void }>({ open: null, setOpen: () => {} })

export const useDock = () => useContext(DockContext)

// `open` e `onOpenChange` são opcionais: com eles o mapa abre um painel por fora (clicar numa ação abre o Explorar no registro).
export function MapDock({ children, above, open: controlled, onOpenChange }: { children: ReactNode; above?: ReactNode; open?: string | null; onOpenChange?: (id: string | null) => void }) {
  const [inner, setInner] = useState<string | null>(null)
  const open = controlled !== undefined ? controlled : inner
  const setOpen = (id: string | null) => { setInner(id); onOpenChange?.(id) }

  useEffect(() => {
    if (!open) return
    // um seletor ou menu aberto por dentro já tratou este Esc (o Radix chama preventDefault): fecha só ele, não o painel inteiro
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setOpen(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <DockContext.Provider value={{ open, setOpen }}>
      {/* o invólucro não captura clique: o mapa continua arrastável ao lado do dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-[1000] flex flex-col items-center gap-2 px-3">
        {/* a faixa de modo some enquanto um painel está aberto: os dois disputariam o mesmo lugar */}
        {above && !open && <div className="pointer-events-auto flex w-full max-w-xl justify-center">{above}</div>}
        <nav aria-label="Ferramentas do mapa" className={cn('pointer-events-auto flex items-stretch gap-0.5 rounded-md p-1', controlSurface)}>
          {children}
        </nav>
      </div>
    </DockContext.Provider>
  )
}

export function DockDivider() {
  return <div role="separator" aria-orientation="vertical" className="mx-1 my-1.5 w-px bg-border" />
}

// Cada ícone se move do seu jeito quando o mouse passa no botão (8.1): camadas sobem, o filtro desliza, a régua se inclina,
// a mira gira um quarto de volta, a folha da impressora desce, a lupa cresce. É o ícone que se move (o botão inteiro só sobe 1 px), com a mola do projeto.
export type DockMotion = 'rise' | 'slide' | 'tilt' | 'spin' | 'drop' | 'grow'
const MOTION: Record<DockMotion, string> = {
  rise: 'group-hover:-translate-y-[3px]',
  slide: 'group-hover:translate-x-[3px]',
  tilt: 'group-hover:-rotate-[18deg]',
  spin: 'group-hover:rotate-90',
  drop: 'group-hover:translate-y-[3px]',
  grow: 'group-hover:scale-[1.18] group-hover:-translate-x-px',
}

interface DockButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: LucideIcon
  label: string
  active?: boolean
  /** como o ícone se move no hover */
  motion?: DockMotion
  /** quantos filtros ou itens estão ligados: aparece como número no canto */
  badge?: number
  /** algo pede atenção dentro do painel (ponto âmbar no canto) */
  alert?: boolean
}

export const DockButton = forwardRef<HTMLButtonElement, DockButtonProps>(function DockButton({ icon: Icon, label, active, motion, badge, alert, className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn('group relative flex min-w-16 flex-col items-center gap-0.5 px-3 py-1.5 text-xs font-medium hover:-translate-y-px', controlItem(active), className)}
      {...props}
    >
      <Icon className={cn('h-[18px] w-[18px] transition-[translate,rotate] duration-300 ease-spring', motion && MOTION[motion])} aria-hidden />
      {label}
      {!!badge && (
        <span key={badge} className="animate-pop absolute right-1.5 top-1 flex h-4 min-w-4 items-center justify-center rounded-sm bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground">
          {badge}
          <span className="sr-only"> ativo{badge > 1 ? 's' : ''}</span>
        </span>
      )}
      {alert && (
        <span className="absolute right-2.5 top-1.5 h-2 w-2 rounded-full bg-warn">
          <span className="sr-only">Pede atenção</span>
        </span>
      )}
    </button>
  )
})

// Botão do dock que abre um painel. O conteúdo fica montado mesmo fechado: os filtros guardam o que a pessoa escolheu.
// As oito alças da janela (borda e canto). Fininhas, dentro do painel, e com o cursor do sistema (setas de redimensionar).
const HANDLES: Record<ResizeDir, { box: string; cursor: string }> = {
  n: { box: 'inset-x-3 top-0 h-1.5', cursor: 'ns-resize' },
  s: { box: 'inset-x-3 bottom-0 h-1.5', cursor: 'ns-resize' },
  e: { box: 'inset-y-3 right-0 w-1.5', cursor: 'ew-resize' },
  w: { box: 'inset-y-3 left-0 w-1.5', cursor: 'ew-resize' },
  ne: { box: 'right-0 top-0 size-3.5', cursor: 'nesw-resize' },
  sw: { box: 'bottom-0 left-0 size-3.5', cursor: 'nesw-resize' },
  nw: { box: 'left-0 top-0 size-3.5', cursor: 'nwse-resize' },
  se: { box: 'bottom-0 right-0 size-3.5', cursor: 'nwse-resize' },
}

export function DockPanelButton({ id, icon, label, side, wide, large, movable, resetWindow, accentTitle, titleIcon: TitleIcon, accent, motion, badge, alert, action, children }: { id: string; /** o painel abre no canto esquerdo, e não centrado no botão: para o que mostra algo que precisa do mapa ao lado (Explorar, 13.5) */ side?: boolean; /** painel mais largo (40rem) para conteúdo com gráficos: a Situação */ wide?: boolean; /** painel grande (até 48rem), centrado no dock e não no botão, para caber inteiro mesmo em tela menor: as Camadas */ large?: boolean; /** a janela se move pelo cabeçalho e se redimensiona pelas bordas (a partir de sm); lugar e tamanho ficam no aparelho e a janela reabre onde estava (13.1) */ movable?: boolean; /** muda a cada "Voltar ao padrão do mapa": a janela volta ao lugar e ao tamanho de origem */ resetWindow?: number; icon: LucideIcon; label: string; /** título do painel no modo especial (ex.: "Editar camadas"): o título troca em crossfade, não de uma vez */ accentTitle?: string; titleIcon?: LucideIcon; /** o painel está num modo especial (ex.: editando): o cabeçalho ganha cor, para o modo ser visto sem ler */ accent?: boolean; motion?: DockMotion; badge?: number; alert?: boolean; action?: ReactNode; children: ReactNode }) {
  const { open, setOpen } = useContext(DockContext)
  const isOpen = open === id
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const wasOpen = useRef(false)
  const panelId = useId()

  // ── Janela móvel (opcional) ────────────────────────────────────────────────────────────────────────────────────
  // `rect` é o que a pessoa escolheu; o que se mostra é sempre esse retângulo DENTRO da tela de agora (encolher o navegador não apaga o
  // lugar que ela deu à janela). Sem escolha, vale a posição de sempre: centrada acima do botão. Fechar e abrir de novo não mexe em nada.
  const [roomy, setRoomy] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(min-width: 640px)')
    const on = () => setRoomy(media.matches)
    on()
    media.addEventListener('change', on)
    return () => media.removeEventListener('change', on)
  }, [])
  const canMove = !!movable && !side && roomy
  const [vp, setVp] = useState<Viewport>({ w: 1280, h: 800 })
  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight })
    on()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  const [rect, setRect] = useState<WinRect | null>(null)
  useEffect(() => { if (movable) setRect(readWindow(id)) }, [id, movable])
  const shown = canMove && rect ? clampRect(rect, vp) : null
  const firstReset = useRef(true)
  useEffect(() => {
    if (firstReset.current) { firstReset.current = false; return }
    clearWindow(id)
    setRect(null)
  }, [resetWindow, id])

  const gesture = useRef<{ mode: 'move' | ResizeDir; x: number; y: number; start: WinRect } | null>(null)
  const live = useRef<WinRect | null>(null)
  const vpRef = useRef(vp)
  vpRef.current = vp
  const idRef = useRef(id)
  idRef.current = id
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const g = gesture.current
      if (!g) return
      const dx = e.clientX - g.x
      const dy = e.clientY - g.y
      const next = g.mode === 'move' ? moveRect(g.start, dx, dy, vpRef.current) : resizeRect(g.start, g.mode, dx, dy, vpRef.current)
      live.current = next
      setRect(next)
    }
    const up = () => {
      if (!gesture.current) return
      gesture.current = null
      document.body.style.userSelect = ''
      if (live.current) saveWindow(idRef.current, live.current) // só grava o que a pessoa mexeu; um clique no cabeçalho não grava nada
      live.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.style.userSelect = ''
    }
  }, [])
  const beginGesture = (e: React.PointerEvent, mode: 'move' | ResizeDir) => {
    const el = panel.current
    if (!el || !canMove || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    // a primeira vez parte de onde a janela está agora (a posição de sempre), e só vira "escolha" se a pessoa mexer
    const start = shown ?? { x: r.left, y: r.top, w: r.width, h: r.height }
    gesture.current = { mode, x: e.clientX, y: e.clientY, start }
    document.body.style.userSelect = 'none'
  }

  // O painel lateral nasce do botão e VIAJA até o canto (8.4: a pessoa vê de onde veio): fechado, ele fica pequeno em cima do botão;
  // o deslocamento é medido entre o botão e o canto onde o painel para. No celular o painel é de largura toda e não viaja.
  const [travel, setTravel] = useState<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    if (!side) return
    const measure = () => {
      const btn = trigger.current
      const parent = panel.current?.offsetParent as HTMLElement | null
      if (!btn || !parent || window.innerWidth < 640) { setTravel(null); return }
      const b = btn.getBoundingClientRect()
      const p = parent.getBoundingClientRect()
      // o canto de baixo à esquerda do painel (sm:left-3, mb-3) é a origem da transformação
      setTravel({ x: b.left + b.width / 2 - (p.left + 12), y: b.top - (p.top - 12) })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [side])

  // O painel grande fica centrado no dock (assim cabe na tela), mas continua nascendo DO BOTÃO (8.4): a origem da escala é o centro do botão
  const [origin, setOrigin] = useState<number | null>(null)
  useLayoutEffect(() => {
    if (!large || side) return
    const measure = () => {
      const btn = trigger.current
      const parent = panel.current?.offsetParent as HTMLElement | null
      if (!btn || !parent || window.innerWidth < 640) { setOrigin(null); return }
      const b = btn.getBoundingClientRect()
      const p = parent.getBoundingClientRect()
      setOrigin(b.left + b.width / 2 - (p.left + p.width / 2))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [large, side])

  // Foco (2.1.2, regra 8): ao abrir, vai para o painel; ao fechar com o foco dentro dele, volta ao botão.
  // Se o foco já saiu (abriu outro painel), não o tiramos de lá.
  useEffect(() => {
    if (isOpen) requestAnimationFrame(() => panel.current?.focus())
    else if (wasOpen.current && panel.current?.contains(document.activeElement)) trigger.current?.focus()
    wasOpen.current = isOpen
  }, [isOpen])

  return (
    // no celular o painel ancora no dock inteiro (largura toda); a partir de sm, no próprio botão
    <div className={side || large ? undefined : 'sm:relative'}>
      <DockButton
        ref={trigger}
        icon={icon}
        label={label}
        motion={motion}
        active={isOpen}
        badge={badge}
        alert={alert}
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setOpen(isOpen ? null : id)}
      />
      <div
        id={panelId}
        ref={panel}
        role="dialog"
        aria-modal="false"
        aria-label={label}
        tabIndex={-1}
        // fechado, o painel fica `inert` (sem foco nem clique, 8.4) e invisível; abre de baixo com leve subida e escala (200 ms) e fecha mais rápido (150 ms)
        inert={!isOpen}
        data-open={isOpen}
        style={shown ? { left: shown.x, top: shown.y, width: shown.w, height: shown.h } : side && travel && !isOpen ? { translate: `${travel.x}px ${travel.y}px`, scale: 0.2 } : large && origin !== null ? { transformOrigin: `calc(50% + ${origin}px) 100%` } : undefined}
        className={cn(
          'z-10 flex flex-col overflow-hidden rounded-lg outline-hidden',
          // movida ou redimensionada pela pessoa: solta na tela, no lugar e com o tamanho que ela deu (inline)
          shown ? 'fixed origin-bottom' : cn(
            'absolute bottom-full mb-3 max-sm:inset-x-3',
            // centrado no botão (o padrão) ou no canto esquerdo, deixando o mapa livre ao lado (lateral); no celular o lateral é mais baixo
            side ? cn('origin-bottom-left max-h-[55svh] sm:left-3 sm:max-h-[calc(100svh-10rem)]', wide ? 'sm:w-[40rem] sm:max-w-[calc(100vw-1.5rem)]' : 'sm:w-[26rem]') : cn('origin-bottom max-h-[75vh] sm:left-1/2 sm:-translate-x-1/2', large ? 'sm:w-[min(48rem,calc(100vw-1.5rem))]' : 'sm:w-[22rem]'),
          ),
          'transition-[opacity,translate,scale,visibility]',
          controlSurface,
          // abre com leve mola (a mesma curva dos botões); fecha mais rápido e sem mola, para não demorar a sair da frente (8.1)
          isOpen
            ? cn('visible scale-100 opacity-100 ease-spring', side ? 'duration-[320ms]' : 'duration-[240ms]')
            : cn('invisible opacity-0 ease-in', side ? 'duration-200' : 'duration-150', !(side && travel) && 'translate-y-2 scale-95'),
        )}
      >
        {/* as alças de redimensionar: fininhas, só no computador; o cursor do sistema (data-native-cursor) mostra a seta certa */}
        {canMove && (Object.keys(HANDLES) as ResizeDir[]).map((dir) => (
          <div
            key={dir}
            aria-hidden
            data-native-cursor
            onPointerDown={(e) => beginGesture(e, dir)}
            style={{ cursor: HANDLES[dir].cursor }}
            className={cn('absolute z-20 touch-none', HANDLES[dir].box)}
          />
        ))}
        <header
          onPointerDown={canMove ? (e) => { if (!(e.target as HTMLElement).closest('button, a, input, [role="switch"], [data-nodrag]')) beginGesture(e, 'move') } : undefined}
          title={canMove ? 'Arraste para mover' : undefined}
          className={cn('relative flex items-center justify-between gap-2 border-b py-2.5 pl-5 pr-3 transition-colors duration-300', canMove && 'touch-none select-none', accent ? 'border-primary/30 bg-secondary text-secondary-foreground' : 'border-border')}>
          {/* A troca "Camadas" → "Editar camadas" se VÊ acontecer (8.4): os dois títulos ocupam o mesmo lugar, um sobe e some enquanto o
              outro sobe e aparece; o lápis cresce em largura em vez de pular. Nunca quebra em duas linhas. */}
          {/* a alça de mover: uma barrinha no alto, que não toma lugar de nada no cabeçalho */}
          {canMove && <span aria-hidden className="pointer-events-none absolute left-1/2 top-1 h-1 w-8 -translate-x-1/2 rounded-full bg-border" />}
          <h3 className="flex items-center whitespace-nowrap text-base font-semibold">
            {TitleIcon && (
              <span aria-hidden className={cn('grid transition-[grid-template-columns,opacity] duration-300 ease-out', accent ? 'grid-cols-[1fr] opacity-100' : 'grid-cols-[0fr] opacity-0')}>
                <span className="min-w-0 overflow-hidden"><TitleIcon className="mr-2 h-4 w-4" /></span>
              </span>
            )}
            {accentTitle ? (
              <span className="grid">
                <span aria-hidden={accent} className={cn('col-start-1 row-start-1 transition-[opacity,translate] duration-300 ease-out', accent ? '-translate-y-1 opacity-0' : 'opacity-100')}>{label}</span>
                <span aria-hidden={!accent} className={cn('col-start-1 row-start-1 transition-[opacity,translate] duration-300 ease-out', accent ? 'opacity-100' : 'translate-y-1 opacity-0')}>{accentTitle}</span>
              </span>
            ) : (
              label
            )}
          </h3>
          <div className="flex items-center gap-1">
            {action}
            <button
              type="button"
              aria-label={`Fechar ${label}`}
              onClick={() => setOpen(null)}
              className={cn('flex h-8 w-8 items-center justify-center', controlItem())}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </header>
        {/* base em cinza suave: os cartões brancos de dentro mostram onde cada assunto começa e termina (6.2) */}
        {/* rolagem com a barra do projeto: a barra nativa não aceita o cursor Prisma (10) */}
        <OverlayScroll data-panel-scroll rootClassName={shown ? 'flex-1' : undefined} className="bg-muted/50 p-4">{children}</OverlayScroll>
        {canMove && (
          <svg aria-hidden viewBox="0 0 12 12" className="pointer-events-none absolute bottom-1 right-1 z-10 size-3 text-muted-foreground/60">
            <path d="M11 3 3 11M11 7 7 11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        )}
      </div>
    </div>
  )
}
