'use client'

import '@/lib/maplibre-worker'
import Map, {
  Source,
  Layer,
  Popup,
  Marker,
} from 'react-map-gl/maplibre'
import { FadeLayer } from './FadeLayer'
import { useRegion } from '@/context/RegionContext'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
} from 'react'
import * as LucideIcons from 'lucide-react'
import type { LayerResponseDTO, MapFeatureCollection } from '@/types/map-dto'
import {
  resolveLayerType,
  toFillPaint,
  toCirclePaint,
  toLinePaint,
  type MapLibreLayerType,
} from './helpers/maplibre-layer'
import type { LayerManagerOption, LayerStatus } from './LayerManager'
import { EditModeButton, LayersPanel } from './LayersPanel'
import { LayersMenu } from './LayersMenu'
import { Notice, type NoticeData } from './Notice'
import { DeleteLayerDialog, type DeleteLayerTarget } from './DeleteLayerDialog'
import { layerDeletability } from '@/lib/layer-delete'
import { Reveal } from '@/components/ui/collapse'
import { LayerEditor } from './LayerEditor'
import { GroupIconEditor } from './GroupIconEditor'
import { applyEdit, mainColor, personalCaps, personalize, readEdit, readStyle, ruleIcon, type LayerEdit } from '@/lib/layer-style'
import { FiltersPanel } from './FiltersPanel'
import { activeFilterCount, datesFromIntent, intentFromDates } from './helpers/filters'
import {
  clearBasemap,
  clearRegionPrefs,
  isInsideBounds,
  readBasemap,
  readRegionPrefs,
  saveBasemap,
  saveRegionPrefs,
} from './helpers/map-prefs'
import {
  AREA_SENSITIVE_SLUGS,
  DATE_SENSITIVE_SLUGS,
  filterNoteFor,
  geometryKind,
  initialVisibleSlugs,
  isDefaultOnSlug,
  isLayerOn,
  restoreVisibleSlugs,
  type FilterNote,
  type GeometryKind,
} from './helpers/layers'
import { Modal } from './Modal'
import { EditAcaoModal } from './EditAcaoModal'
import { FeatureDetails } from './feature-details'
import { DropImport, type ImportPreview } from './DropImport'
import { RasterLayers, type RasterSpec } from './RasterLayers'
import { YearRangeCard, type SeriesItem, type YearRangeItem } from './YearRangeCard'
import type { SeriesStats } from '@/lib/geo-import/class-series'
import { featureDate } from '@/lib/geo-import/geojson'
import { GerarMapa, type GerarMapaSession } from './GerarMapa'
import { GerarMapaButton } from './GerarMapaButton'
import { MaplibreIconMarkers } from './MaplibreIconMarkers'
import { ExplorePanel } from './ExplorePanel'
import { MapLegend, type LegendTarget } from './MapLegend'
import { LegendFlash } from './LegendFlash'
import { NewsBell } from './NewsBell'
import { AcoesResumo } from './AcoesResumo'
import { useNovidades } from './useNovidades'
import type { NewsItem } from './helpers/novidades'
import { buildRuleLegend, featuresForLegendEntry } from './helpers/legend-rules'
import { DRAG_PAN, KEY_MOVE_MS, mapKeyAction } from './helpers/map-feel'
import { useSmoothWheelZoom } from './helpers/use-smooth-wheel-zoom'
import { stackOrder } from './helpers/layer-order'
import {
  createFolder,
  deleteFolder,
  effectiveOpacity,
  layerStyleOf,
  moveLayer,
  nextFolderName,
  planFolderToggle,
  renameFolder,
  restoreFolder,
  setFolderOpen,
  stackFromLayout,
  type CatalogLayer,
  type LayoutFolder,
} from './helpers/layer-layout'
import { useFinePointer } from './helpers/use-fine-pointer'
import { useLayerLayout } from './useLayerLayout'
import { useLayerStack } from './useLayerStack'
import { RecorteMask } from './RecorteMask'
import { ExploreHighlight } from './ExploreHighlight'
import type { ConsultaBounds, ConsultaItem, ConsultaSelection } from '@/types/map-consulta'
import bbox from '@turf/bbox'
import type { Geometry } from 'geojson'
import { MapHoverPopups } from './MapHoverPopups'
import { createHoverStore, type HoverStore } from './helpers/hover-store'
import { ToolFeedback } from './ToolFeedback'
import { ToolMenu } from './ToolMenu'
import { isMeasureTool, type Tool } from './helpers/tools'
import { useMapContext } from '@/context/GeoDataContext'
import { useUserRole } from '@/hooks/useUserRole'
import { getLayerLegendInfo, resolveFeatureStyle } from './helpers/map-visuals'
import { Button } from '@/components/ui/button'
import { CameraControls } from './CameraControls'
import { DockPanelButton, DockDivider, MapDock } from './MapDock'
import { PrismCursor } from './PrismCursor'
import { UserAvatarMenu } from './UserAvatarMenu'
import { SituacaoPanel } from '@/components/situacao/SituacaoPanel'
import { alvoDaCamada, recorteDoClique, type Alvo, type Recorte } from '@/components/situacao/alvo'
import { canBeRecorte, isRecorte } from '@/lib/recorte'
import {
  BASEMAP_MAX_ZOOM,
  DEFAULT_BASEMAP,
  DEM_MAX_ZOOM,
  DEM_TILES,
  HILLSHADE_BASEMAPS,
  STATIC_STYLES,
  blankStyle,
  hillshadePaint,
  loadMineralStyle,
  readMapTokens,
  tintMineral,
  type BasemapKey,
} from './helpers/basemaps'
import {
  TERRAIN_EXAGGERATION,
  cameraFor,
  clearMode,
  modeFromPitch,
  readSavedMode,
  saveMode,
  type ViewMode,
} from './helpers/view-mode'

// ── Module-level cache — persists across SPA navigation within the same tab ──
// Cleared only on hard reload. Shared by all MapLibreMap mounts.
/** uma exclusão de camada esperando o aviso acabar (13.1): o que mostrar se voltar, e quais chaves estavam ligadas */
type PendingDelete = DeleteLayerTarget & { noticeId: number; wasOn: string[] }
/** a chave ligada é da camada (ela mesma ou uma área dela, "slug__área") */
const ownsKey = (slug: string, key: string) => key === slug || key.startsWith(`${slug}__`)

const _cache: {
  layers: LayerResponseDTO[]
  data: Record<string, MapFeatureCollection>
  dateFilterKey: string
  areaFilterKey: string
  /** o recorte do filtro "Onde" com que os dados em cache foram buscados ('' = a região toda) */
  recorteKey: string
} = { layers: [], data: {}, dateFilterKey: '', areaFilterKey: '', recorteKey: '' }

// Detecta se um layer deve ser renderizado como HTML markers com ícones Lucide.
// Condição 1: visual_config.maplibre.type === 'icon-marker'  (flag explícita MapLibre)
// Condição 2: visual_config.baseStyle.type === 'icon'         (compat com config Leaflet existente)
const isIconLayer = (vc: LayerResponseDTO['visualConfig']): boolean => {
  if ((vc as any)?.maplibre?.type === 'icon-marker') return true
  const base = (vc?.baseStyle || vc) as any
  return base?.type === 'icon'
}

// ── Measure helpers ──────────────────────────────────────────────────────────
type LngLat = [number, number] // [lng, lat]

const haversine = (p1: LngLat, p2: LngLat): number => {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(p2[1] - p1[1])
  const dLon = toRad(p2[0] - p1[0])
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(p1[1])) * Math.cos(toRad(p2[1])) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

const sphericalArea = (pts: LngLat[]): number => {
  if (pts.length < 3) return 0
  const R = 6378137
  const toRad = (d: number) => (d * Math.PI) / 180
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i]
    const p2 = pts[(i + 1) % pts.length]
    area +=
      (toRad(p2[0]) - toRad(p1[0])) *
      (2 + Math.sin(toRad(p1[1])) + Math.sin(toRad(p2[1])))
  }
  return Math.abs((area * R * R) / 2)
}

// ── Types ────────────────────────────────────────────────────────────────────
type MeasureMode = 'distance' | 'area' | null

interface MapLibreMapProps {
  /** [lat, lng] — mesma convenção do Leaflet */
  center?: [number, number]
  zoom?: number
  /** Override de região — passado via ?regiao_id= na URL (admin/superadmin) */
  regiaoId?: number
}

// Layers excluded from hover tooltip
const EXCLUDED_HOVER = ['propriedades', 'banhado']

// A Fauna entra no painel Camadas como camada, mas não vem do catálogo: tem busca e estado próprios
const FAUNA_HEATMAP = 'fauna__heatmap'
const FAUNA_LOCATIONS = 'fauna__locations'

export default function MapLibreMap({
  center = [-21.327773, -56.694734],
  zoom = 11,
  regiaoId,
}: MapLibreMapProps) {
  // Preferências da pessoa para esta região (DESIGN.md 13.2): lidas uma vez ao abrir; gravadas a cada ação dela, nunca por conta própria
  const [saved] = useState(() => readRegionPrefs(regiaoId))

  // ── Edição de camada (DESIGN.md 13.3): o estado fica aqui em cima porque o mapa e a busca de dados também o leem ──
  // O rascunho vale só na tela até a pessoa salvar: o mapa e a lista desenham a camada com ele (pré-visualização ao vivo).
  const [draft, setDraft] = useState<{ slug: string; /** a área em edição (ex.: um eixo de Ações), quando o que se edita é o ícone dela */ groupKey?: string; initial: LayerEdit; edit: LayerEdit } | null>(null)
  const [savingLayer, setSavingLayer] = useState(false)
  const [saveLayerError, setSaveLayerError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false) // "Editar": a lista vira "escolha a camada"
  const [notice, setNotice] = useState<NoticeData | null>(null)
  const [flashSlug, setFlashSlug] = useState<string | null>(null) // a linha da camada recém-editada pisca em verde claro (8.4)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flash = useCallback((slug: string) => {
    setFlashSlug(slug)
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlashSlug(null), 2000)
  }, [])

  // ── Core layer state (initialized from module cache for instant return nav) ──
  const [layers, setLayers] = useState<LayerResponseDTO[]>(() => _cache.layers)
  const [layerData, setLayerData] = useState<Record<string, MapFeatureCollection>>(() => ({ ..._cache.data }))
  const [visibleLayers, setVisibleLayers] = useState<string[]>([])
  // camadas que a pessoa acabou de excluir e que ainda podem voltar (o aviso com desfazer conta): fora da lista e do mapa
  const [hiddenSlugs, setHiddenSlugs] = useState<string[]>([])
  const [loadingLayers, setLoadingLayers] = useState(_cache.layers.length === 0)
  const [error, setError] = useState<string | null>(null)
  const [failedLayers, setFailedLayers] = useState<string[]>([])
  const [areaFilter, setAreaFilter] = useState<{
    minArea?: number
    maxArea?: number
  }>(() => saved.area ?? {})
  // filtro "Onde" (lib/recorte.ts): a camada-recorte escolhida; null é a região toda
  const [recorte, setRecorte] = useState<string | null>(() => saved.recorte ?? null)
  const fetchingRef = useRef<Set<string>>(new Set())
  const initializedRef = useRef(false)

  // ── Debounced batch flush for layer data (groups parallel fetches into 1 render) ─
  const pendingBatch = useRef<Record<string, MapFeatureCollection>>({})
  const batchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flushBatch = useCallback(() => {
    const updates = pendingBatch.current
    if (!Object.keys(updates).length) return
    pendingBatch.current = {}
    batchTimer.current = null
    setLayerData((prev) => ({ ...prev, ...updates }))
  }, [])

  const enqueueLayerData = useCallback((slug: string, data: MapFeatureCollection) => {
    pendingBatch.current[slug] = data
    _cache.data[slug] = data
    if (batchTimer.current) clearTimeout(batchTimer.current)
    batchTimer.current = setTimeout(flushBatch, 80)
  }, [flushBatch])

  // ── Context / auth ──────────────────────────────────────────────────────
  const { modalData, openModal, closeModal, dateFilter, setDateFilter } =
    useMapContext()
  const { isAdmin, canEdit, isSuperadmin } = useUserRole()
  const [selectedAcao, setSelectedAcao] = useState<any | null>(null)
  const [isEditOpen, setIsEditOpen] = useState(false)

  // Período salvo: o contexto abre em "Este ano"; se a pessoa deixou outra escolha, ela volta a valer (recalculada para hoje)
  useEffect(() => {
    if (saved.date) {
      const [s, e] = datesFromIntent(saved.date, new Date())
      setDateFilter(s, e)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleDateChange = useCallback(
    (start: Date | null, end: Date | null) => {
      setDateFilter(start, end)
      saveRegionPrefs(regiaoId, { date: intentFromDates(start, end, new Date()) })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [regiaoId],
  )

  const handleAreaChange = useCallback(
    (filter: { minArea?: number; maxArea?: number }) => {
      setAreaFilter(filter)
      saveRegionPrefs(regiaoId, { area: filter })
    },
    [regiaoId],
  )

  // ── Prévia de um arquivo solto no mapa (DropImport) ─────────────────────
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const previewGeoJSON = importPreview?.kind === 'vetor' ? importPreview : null

  // ── Camadas importadas com anos: o período de cada uma (padrão: o período todo) ──
  const [yearRanges, setYearRanges] = useState<Record<string, [number, number]>>({})
  // série de fogo por mês: o mês que cada uma mostra (ausente ou null: o ano todo)
  const [seriesMonths, setSeriesMonths] = useState<Record<string, number | null>>({})

  // ── Hover tooltip ───────────────────────────────────────────────────────
  // fora do estado do mapa: o mouse sobre uma feição troca isto a cada movimento (ver hover-store.ts)
  const hover = useRef<HoverStore>(null as unknown as HoverStore)
  if (!hover.current) hover.current = createHoverStore()

  // ── Coordinate inspector ────────────────────────────────────────────────
  const [activeTool, setActiveTool] = useState<Tool | null>(null)
  const coordInspectorActive = activeTool === 'coords'
  const propertyInfoActive = activeTool === 'property'
  const [inspectedCoord, setInspectedCoord] = useState<{
    lat: number
    lng: number
  } | null>(null)

  // ── Measure control ─────────────────────────────────────────────────────
  const measureMode: MeasureMode = activeTool === 'measure-distance' ? 'distance' : activeTool === 'measure-area' ? 'area' : null
  const [measurePoints, setMeasurePoints] = useState<LngLat[]>([])
  const [measureDrawing, setMeasureDrawing] = useState(false)
  const [measureCursorPos, setMeasureCursorPos] = useState<LngLat | null>(null)

  // ── Fauna heatmap ───────────────────────────────────────────────────────
  const [faunaData, setFaunaData] = useState<[number, number, number][]>([])
  const [faunaHeatmapActive, setFaunaHeatmapActive] = useState(() => saved.fauna?.heatmap ?? false)
  const [faunaLocationsActive, setFaunaLocationsActive] = useState(() => saved.fauna?.locations ?? false)
  const [faunaLoading, setFaunaLoading] = useState(false)
  const [faunaFetched, setFaunaFetched] = useState(false)
  const [faunaFailed, setFaunaFailed] = useState(false)

  // ── Property info mode ──────────────────────────────────────────────────
  const [hoveredPropertyId, setHoveredPropertyId] = useState<number | null>(null)
  const [hoveredPropertyBasic, setHoveredPropertyBasic] = useState<{
    nome?: string
    cod_imovel?: string
    municipio?: string
    num_area?: number
  } | null>(null)

  // ── Basemap ─────────────────────────────────────────────────────────────
  const [basemap, setBasemap] = useState<BasemapKey>(() => readBasemap() ?? DEFAULT_BASEMAP)
  const [mineralRaw, setMineralRaw] = useState<any>(null)
  const [mineralFailed, setMineralFailed] = useState(false)
  const tokens = useMemo(() => readMapTokens(), [])

  // Mineral indisponível: o mapa mostra Ruas e o seletor avisa; só volta quando o usuário escolher o Mineral de novo.
  const shownBasemap: BasemapKey = basemap === 'mineral' && mineralFailed ? 'streets' : basemap

  useEffect(() => {
    if (basemap !== 'mineral' || mineralRaw || mineralFailed) return
    let alive = true
    loadMineralStyle()
      .then((style) => alive && setMineralRaw(style))
      .catch(() => alive && setMineralFailed(true))
    return () => { alive = false }
  }, [basemap, mineralRaw, mineralFailed])

  const handleBasemapChange = useCallback((key: BasemapKey) => {
    setBasemap(key)
    saveBasemap(key)
    if (key === 'mineral') setMineralFailed(false)
  }, [])

  const mapStyle = useMemo(() => {
    if (shownBasemap !== 'mineral') return STATIC_STYLES[shownBasemap]
    return mineralRaw ? tintMineral(mineralRaw, tokens) : blankStyle(tokens.bg)
  }, [shownBasemap, mineralRaw, tokens])

  // ── Modo 2D/3D (salvo no navegador) ─────────────────────────────────────
  const [viewMode, setViewMode] = useState<ViewMode>(readSavedMode)
  // O relevo só desliga quando a câmera termina de achatar: nada some do nada (DESIGN.md 8.4).
  const [terrainOn, setTerrainOn] = useState(() => viewMode === '3d')
  const viewModeRef = useRef(viewMode)
  const autoMoveRef = useRef(false) // a animação de abertura não grava a preferência

  // ── Map ref & region bounds ─────────────────────────────────────────────
  const mapRef = useRef<any>(null)
  const [mapLoaded, setMapLoaded] = useState(false)
  const zoomBy = useSmoothWheelZoom(mapRef, mapLoaded)
  const fitBoundsDone = useRef(false)
  // o perfil da região vem do RegionProvider (um pedido só, também usado pela identidade da tela)
  const { region: regionBounds } = useRegion()

  // ── Explorar (DESIGN.md 13.5): o registro aberto no painel e o que ele desenha no mapa ──────────────────────────
  const [dockOpen, setDockOpen] = useState<string | null>(null)

  // ── Resumo das Ações (DESIGN.md 13.13): aberto ou recolhido fica guardado no aparelho. Divide o canto de cima à esquerda com
  // as Novidades, o cartão de importar e os painéis laterais do dock (Explorar, Situação): abrir um recolhe o outro.
  const [acoesOpen, setAcoesOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  useEffect(() => {
    try { setAcoesOpen(window.localStorage.getItem('prisma:acoes-resumo') === 'aberto') } catch { /* sem armazenamento: começa recolhido */ }
  }, [])
  const changeAcoesOpen = useCallback((open: boolean) => {
    setAcoesOpen(open)
    try { window.localStorage.setItem('prisma:acoes-resumo', open ? 'aberto' : 'recolhido') } catch { /* segue sem lembrar */ }
    if (open) {
      setDockOpen((d) => (d === 'explore' || d === 'situacao' ? null : d))
      setNewsYield(true) // as Novidades abrem no mesmo lugar: fecham
    }
  }, [])
  const [newsOpen, setNewsOpen] = useState(false)
  const [newsYield, setNewsYield] = useState(false)
  // outro painel do mesmo canto está aberto: o resumo sai da frente enquanto isso e volta depois (a escolha da pessoa não muda)
  const acoesShown = acoesOpen && !newsOpen && !importing && dockOpen !== 'explore' && dockOpen !== 'situacao'
  const [exploreSelection, setExploreSelection] = useState<ConsultaSelection | null>(null)
  const [exploreFeature, setExploreFeature] = useState<ConsultaItem | null>(null)
  const exploreOpen = useRef(false)
  exploreOpen.current = dockOpen === 'explore'
  // abrir um registro (pela lista ou por um clique no mapa) abre o painel Explorar; voltar para a lista (null) só troca a visão
  const selectExplore = useCallback((selection: ConsultaSelection | null) => {
    setExploreSelection(selection)
    setExploreFeature(null)
    if (selection) setDockOpen('explore')
  }, [])
  // leva o mapa até o registro, deixando-o fora do painel que abre embaixo (no celular o painel ocupa a largura toda)
  const focusExplore = useCallback((item: ConsultaItem) => {
    setExploreFeature(item)
    const map = mapRef.current
    if (!map || !item.geometry) return
    const [w, s, e, n] = bbox(item.geometry)
    if (![w, s, e, n].every(Number.isFinite)) return
    const height = map.getContainer().clientHeight
    const width = map.getContainer().clientWidth
    // o painel ocupa o lado esquerdo (no celular, a parte de baixo): o registro fica no espaço livre que sobra, não por trás dele
    const panel = exploreOpen.current
    const padding = width < 640
      ? { top: 80, bottom: panel ? Math.round(height * 0.6) : 90, left: 40, right: 40 }
      : { top: 80, bottom: 110, left: panel ? 440 : 40, right: 40 }
    map.fitBounds([[w, s], [e, n]], {
      padding,
      maxZoom: item.geometry.type === 'Point' ? Math.min(16, map.getZoom() + 1.25) : 15,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200,
    })
  }, [])
  const getExploreBounds = useCallback((): ConsultaBounds | null => {
    const b = mapRef.current?.getBounds()
    return b ? [Math.max(-180, b.getWest()), Math.max(-90, b.getSouth()), Math.min(180, b.getEast()), Math.min(90, b.getNorth())] : null
  }, [])
  // Fechar o Explorar solta a seleção (o registro aberto e o destaque no mapa): a pessoa vê que acabou. Espera a saída do painel (200 ms)
  // para o conteúdo não trocar de visão enquanto ele some, e não solta se o painel voltou a abrir nesse meio-tempo.
  useEffect(() => {
    if (dockOpen === 'explore') return
    const t = setTimeout(() => { setExploreSelection(null); setExploreFeature(null) }, 200)
    return () => clearTimeout(t)
  }, [dockOpen])
  // outra região, outro contexto: o registro aberto não vale mais
  useEffect(() => { setExploreSelection(null); setExploreFeature(null) }, [regiaoId])

  // ── Situação: o detalhe aberto (um cartão do resumo ou um clique no mapa). Fechar o painel volta ao resumo, depois da saída (200 ms) ──
  const [situacaoAlvo, setSituacaoAlvo] = useState<Alvo | null>(null)
  // a área clicada no mapa que recorta a Situação (DESIGN.md 13.10, "Recorte por área"); fechar o painel ou trocar de região a solta
  const [situacaoRecorte, setSituacaoRecorte] = useState<Recorte | null>(null)
  useEffect(() => {
    if (dockOpen === 'situacao') return
    const t = setTimeout(() => { setSituacaoAlvo(null); setSituacaoRecorte(null) }, 200)
    return () => clearTimeout(t)
  }, [dockOpen])
  useEffect(() => { setSituacaoRecorte(null) }, [regiaoId])

  // O alerta (ou área) que a Situação está mostrando: o mapa o enquadra no espaço livre ao lado do painel e o desenha (a mesma
  // linguagem do Explorar, 13.5). Sai quando a pessoa volta ao resumo ou fecha o painel.
  const [situacaoDestaque, setSituacaoDestaque] = useState<Geometry | null>(null)
  // o desenho sai ao voltar ao resumo da região; no resumo de uma área, a área segue desenhada
  useEffect(() => { if (!situacaoAlvo && !situacaoRecorte) setSituacaoDestaque(null) }, [situacaoAlvo, situacaoRecorte])
  const mostrarSituacao = useCallback((geometry: Geometry, mover = true) => {
    setSituacaoDestaque(geometry)
    const map = mapRef.current
    if (!mover || !map) return
    const [w, s, e, n] = bbox(geometry)
    if (![w, s, e, n].every(Number.isFinite)) return
    const height = map.getContainer().clientHeight
    const width = map.getContainer().clientWidth
    // o painel Situação é largo (40rem) e fica à esquerda; no celular sobe de baixo e ocupa até 55% da altura
    const padding = width < 640
      ? { top: 80, bottom: Math.round(height * 0.6), left: 40, right: 40 }
      : { top: 80, bottom: 110, left: Math.min(700, Math.round(width * 0.6)), right: 40 }
    map.fitBounds([[w, s], [e, n]], {
      padding,
      maxZoom: geometry.type === 'Point' ? Math.min(16, map.getZoom() + 1.25) : 16,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200,
    })
  }, [])

  // ── Fetch catalog metadata (lightweight, no GeoJSON) ────────────────────
  // `fresh`: o Atualizar ignora o cache do navegador (a API guarda o catálogo por 2 minutos), senão traria a versão de antes da edição
  const fetchCatalog = useCallback(async (fresh = false) => {
    if (_cache.layers.length === 0) setLoadingLayers(true)
    setError(null)
    try {
      const catalogUrl = regiaoId
        ? `/api/map/layers?metadataOnly=true&regiao_id=${regiaoId}`
        : '/api/map/layers?metadataOnly=true'
      const response = await fetch(catalogUrl, fresh ? { cache: 'reload' } : undefined)
      if (response.ok) {
        const data: LayerResponseDTO[] = await response.json()
        const sorted = data.sort((a, b) => (a.ordering || 0) - (b.ordering || 0))
        _cache.layers = sorted
        setLayers(sorted)
      } else {
        setError('Falha ao carregar catálogo de camadas')
      }
    } catch {
      setError('Erro ao conectar com servidor')
    } finally {
      setLoadingLayers(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regiaoId])

  // As áreas do filtro "Onde": as camadas que quem administra marcou como recorte. O recorte salvo só vale se ainda está entre elas
  // (a marca pode ter saído); senão o mapa mostra a região toda, sem pedir ao servidor um recorte que ele recusaria.
  const recortes = useMemo(
    () => layers
      .filter((l) => isRecorte(l.visualConfig as any) && (l.schemaConfig as any)?.sourceType !== 'table')
      .map((l) => ({ slug: l.slug, name: l.name.trim() })),
    [layers],
  )
  const activeRecorte = recorte && recortes.some((r) => r.slug === recorte) ? recorte : null

  // ── Fetch single layer GeoJSON (called lazily on toggle) ─────────────────
  const fetchLayerData = useCallback(async (slug: string) => {
    if (fetchingRef.current.has(slug)) return
    fetchingRef.current.add(slug)
    try {
      const params = new URLSearchParams()
      if (dateFilter.startDate)
        params.append('startDate', dateFilter.startDate.toISOString())
      if (dateFilter.endDate)
        params.append('endDate', dateFilter.endDate.toISOString())
      if (areaFilter.minArea !== undefined)
        params.append('minArea', String(areaFilter.minArea))
      if (areaFilter.maxArea !== undefined)
        params.append('maxArea', String(areaFilter.maxArea))

      if (activeRecorte) params.append('recorte', activeRecorte)

      if (regiaoId) params.append('regiao_id', String(regiaoId))
      const response = await fetch(`/api/map/layers/${slug}?${params.toString()}`)
      if (response.ok) {
        const dto: LayerResponseDTO = await response.json()
        // a pessoa trocou o "Onde" enquanto isto chegava: o dado é da área de antes e não entra (a busca nova já foi pedida)
        if (_cache.recorteKey !== (activeRecorte ?? '')) return
        enqueueLayerData(slug, dto.data)
        setFailedLayers((prev) => prev.filter((s) => s !== slug))
      } else {
        setFailedLayers((prev) => (prev.includes(slug) ? prev : [...prev, slug]))
      }
    } catch (e) {
      console.error(`Failed to load layer data for ${slug}:`, e)
      setFailedLayers((prev) => (prev.includes(slug) ? prev : [...prev, slug]))
    } finally {
      fetchingRef.current.delete(slug)
    }
  }, [
    enqueueLayerData,
    regiaoId,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    dateFilter.startDate?.toISOString(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    dateFilter.endDate?.toISOString(),
    areaFilter.minArea,
    areaFilter.maxArea,
    activeRecorte,
  ])

  // Limpa cache do módulo quando região muda (navegação entre regiões no admin)
  useEffect(() => {
    _cache.layers = []
    _cache.data = {}
    _cache.dateFilterKey = ''
    _cache.areaFilterKey = ''
    _cache.recorteKey = ''
    fitBoundsDone.current = false
    initializedRef.current = false
    setLayers([])
    setLayerData({})
    setVisibleLayers([])
    setLoadingLayers(true)
  }, [regiaoId])

  // Boot: fetch catalog once (após limpeza de cache acima)
  useEffect(() => {
    fetchCatalog()
  }, [fetchCatalog])

  // Fit map to region once both map and region data are ready (fires once)
  useEffect(() => {
    if (fitBoundsDone.current || !mapLoaded || !regionBounds || !mapRef.current) return
    fitBoundsDone.current = true
    // Abre onde a pessoa deixou, se ainda for dentro da região (a câmera já nasceu ali, em initialViewState): sem movimento.
    if (saved.camera && isInsideBounds(saved.camera, regionBounds.bbox)) return
    const [minLng, minLat, maxLng, maxLat] = regionBounds.bbox
    // um movimento só: enquadra a região e inclina até o modo salvo (2D na primeira visita)
    autoMoveRef.current = true
    mapRef.current.fitBounds(
      [[minLng, minLat], [maxLng, maxLat]],
      { padding: 60, duration: 1200, linear: true, ...cameraFor(viewMode) },
    )
  // viewMode só vale na abertura; trocar o modo depois não reenquadra a região
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapLoaded, regionBounds])

  const handleViewModeChange = useCallback((mode: ViewMode) => {
    viewModeRef.current = mode
    setViewMode(mode)
    saveMode(mode)
    if (mode === '3d') setTerrainOn(true)
    mapRef.current?.easeTo({ ...cameraFor(mode), duration: 1000 })
  }, [])

  // O segmento segue a câmera: inclinar com o mouse ou clicar na bússola também troca 2D/3D (e salva).
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handleMoveEnd = useCallback((e: { viewState: { pitch: number; longitude: number; latitude: number; zoom: number } }) => {
    if (autoMoveRef.current) { autoMoveRef.current = false; return } // o enquadramento automático da abertura não é escolha da pessoa
    // O zoom da roda (13.7) move o mapa a cada quadro e cada movimento termina com um moveend: só se grava e se confere o ângulo quando
    // o mapa assentou (150 ms sem se mexer), para não escrever no navegador a cada quadro.
    const { pitch, longitude, latitude, zoom } = e.viewState
    if (settleTimer.current) clearTimeout(settleTimer.current)
    settleTimer.current = setTimeout(() => {
      saveRegionPrefs(regiaoId, { camera: { lng: longitude, lat: latitude, zoom } })
      const next = modeFromPitch(pitch)
      if (next !== viewModeRef.current) { viewModeRef.current = next; setViewMode(next); saveMode(next) }
      setTerrainOn(next === '3d')
    }, 150)
  }, [regiaoId])

  // "Enquadrar a região": o mesmo movimento da abertura, a qualquer hora (a câmera nova fica salva, porque foi escolha da pessoa)
  const handleFitRegion = useCallback(() => {
    if (!regionBounds || !mapRef.current) return
    const [minLng, minLat, maxLng, maxLat] = regionBounds.bbox
    mapRef.current.fitBounds([[minLng, minLat], [maxLng, maxLat]], { padding: 60, duration: 1200, linear: true, ...cameraFor(viewModeRef.current) })
  }, [regionBounds])

  // Initialize all layers as visible once catalog arrives
  useEffect(() => {
    if (!initializedRef.current && layers.length > 0) {
      const prefs = readRegionPrefs(regiaoId)
      setVisibleLayers(restoreVisibleSlugs(layers, prefs.layers))
      initializedRef.current = true
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers])

  // Date filter: invalida apenas camadas date-sensitive (acoes, raw_firms, desmatamento).
  // Camadas estáticas (propriedades, rio, banhado, estradas…) permanecem em cache.
  useEffect(() => {
    const newKey = [
      dateFilter.startDate?.toISOString() ?? '',
      dateFilter.endDate?.toISOString() ?? '',
    ].join('|')
    if (_cache.dateFilterKey === newKey) return
    _cache.dateFilterKey = newKey

    const slugsToClear = layers
      .filter(l => l.visualConfig?.dateFilter === true || DATE_SENSITIVE_SLUGS.has(l.slug))
      .map(l => l.slug)

    slugsToClear.forEach(s => {
      delete _cache.data[s]
      delete pendingBatch.current[s]
      fetchingRef.current.delete(s)
    })
    if (batchTimer.current) { clearTimeout(batchTimer.current); batchTimer.current = null }
    if (slugsToClear.length > 0) {
      setLayerData(prev => {
        const next = { ...prev }
        slugsToClear.forEach(s => delete next[s])
        return next
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFilter.startDate?.toISOString(), dateFilter.endDate?.toISOString()])

  // Area filter: invalida apenas camadas area-sensitive (propriedades).
  useEffect(() => {
    const newKey = [String(areaFilter.minArea ?? ''), String(areaFilter.maxArea ?? '')].join('|')
    if (_cache.areaFilterKey === newKey) return
    _cache.areaFilterKey = newKey

    const slugsToClear = layers.filter(l => AREA_SENSITIVE_SLUGS.has(l.slug)).map(l => l.slug)

    slugsToClear.forEach(s => {
      delete _cache.data[s]
      delete pendingBatch.current[s]
      fetchingRef.current.delete(s)
    })
    if (batchTimer.current) { clearTimeout(batchTimer.current); batchTimer.current = null }
    if (slugsToClear.length > 0) {
      setLayerData(prev => {
        const next = { ...prev }
        slugsToClear.forEach(s => delete next[s])
        return next
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaFilter.minArea, areaFilter.maxArea])

  // Filtro "Onde": trocar a área muda o que TODA camada traz, então todo o cache sai e as ligadas são buscadas de novo (o efeito abaixo).
  // Vem antes do carregamento preguiçoso: na mesma passada, o cache já está limpo quando ele pede.
  useEffect(() => {
    const key = activeRecorte ?? ''
    if (_cache.recorteKey === key) return
    _cache.recorteKey = key
    _cache.data = {}
    pendingBatch.current = {}
    fetchingRef.current.clear()
    if (batchTimer.current) { clearTimeout(batchTimer.current); batchTimer.current = null }
    setLayerData({})
  }, [activeRecorte])

  // O desenho do recorte (contorno e o resto esmaecido): as áreas da camada-recorte, buscadas inteiras (sem recorte nelas)
  const [recorteShape, setRecorteShape] = useState<MapFeatureCollection | null>(null)
  const fitRecorte = useRef(false)
  useEffect(() => {
    if (!activeRecorte) { setRecorteShape(null); return }
    let alive = true
    const params = new URLSearchParams()
    if (regiaoId) params.append('regiao_id', String(regiaoId))
    fetch(`/api/map/layers/${activeRecorte}?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((dto: LayerResponseDTO | null) => { if (alive) setRecorteShape(dto?.data ?? null) })
      .catch(() => { if (alive) setRecorteShape(null) })
    return () => { alive = false }
  }, [activeRecorte, regiaoId])
  // escolheu uma área: o mapa vai até ela (8.4: a pessoa vê para onde foi); ao abrir com uma salva, fica onde ela deixou
  useEffect(() => {
    if (!recorteShape || !fitRecorte.current || !mapRef.current) return
    fitRecorte.current = false
    const [w, s, e, n] = bbox(recorteShape as any)
    if (![w, s, e, n].every(Number.isFinite)) return
    mapRef.current.fitBounds([[w, s], [e, n]], { padding: 60, duration: 1200, linear: true, ...cameraFor(viewModeRef.current) })
  }, [recorteShape])
  const handleRecorteChange = useCallback((slug: string | null) => {
    setRecorte(slug)
    saveRegionPrefs(regiaoId, { recorte: slug })
    fitRecorte.current = slug !== null
    if (slug === null) handleFitRegion()
  }, [regiaoId, handleFitRegion])

  // Lazy load: fetch data for visible parent slugs not yet in cache
  useEffect(() => {
    const parentSlugs = new Set<string>()
    visibleLayers.forEach((sv) => {
      const slug = sv.includes('__') ? sv.split('__')[0] : sv
      parentSlugs.add(slug)
    })
    if (draft) parentSlugs.add(draft.slug)
    parentSlugs.forEach((slug) => {
      if (!layerData[slug] && !fetchingRef.current.has(slug)) {
        fetchLayerData(slug)
      }
    })
  // layerData intentionally in deps: after cache clear, re-fetches visible slugs
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleLayers, layerData, fetchLayerData, draft])

  // ── Fauna data fetch ─────────────────────────────────────────────────────
  useEffect(() => {
    if (
      (faunaHeatmapActive || faunaLocationsActive) &&
      !faunaFetched &&
      !faunaLoading &&
      !faunaFailed
    ) {
      setFaunaLoading(true)
      fetch('/api/map/heatmap/fauna-exotica')
        .then((r) => r.json())
        .then((json) => {
          if (json.success && json.data) {
            setFaunaData(json.data)
            setFaunaFetched(true)
          } else {
            setFaunaFailed(true)
          }
        })
        .catch(() => setFaunaFailed(true))
        .finally(() => setFaunaLoading(false))
    }
  }, [faunaHeatmapActive, faunaLocationsActive, faunaFetched, faunaLoading, faunaFailed])

  // Clear property hover state when info mode is deactivated
  useEffect(() => {
    if (!propertyInfoActive) {
      setHoveredPropertyId(null)
      setHoveredPropertyBasic(null)
    }
  }, [propertyInfoActive])

  // Só uma ferramenta ativa por vez: escolher outra (ou null) desliga a anterior e limpa o que ela deixou
  const selectTool = useCallback((tool: Tool | null) => {
    setActiveTool(tool)
    setMeasurePoints([])
    setMeasureCursorPos(null)
    setMeasureDrawing(isMeasureTool(tool))
    setInspectedCoord(null)
  }, [])

  const handleFinishMeasure = useCallback(() => {
    setMeasureDrawing(false)
    setMeasureCursorPos(null)
  }, [])

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && activeTool) selectTool(null)
      // setas movem, + e − dão zoom, Home enquadra a região (13.7). Com o modal aberto, ou com a tecla sendo de outra coisa em foco, nada.
      if (modalData.isOpen) return
      const action = mapKeyAction(e, e.target instanceof Element ? e.target : null)
      const map = mapRef.current
      if (!action || !map) return
      e.preventDefault()
      if (action.type === 'pan') map.panBy([action.dx, action.dy], { duration: KEY_MOVE_MS })
      else if (action.type === 'zoom') zoomBy(action.delta)
      else handleFitRegion()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeTool, selectTool, modalData.isOpen, handleFitRegion, zoomBy])

  // Só grava depois de a pessoa mexer: abrir no padrão e sair não pode "congelar" o padrão como se fosse escolha dela
  const prefsTouched = useRef(false)
  useEffect(() => {
    if (!prefsTouched.current) return
    saveRegionPrefs(regiaoId, {
      layers: visibleLayers,
      fauna: { heatmap: faunaHeatmapActive, locations: faunaLocationsActive },
    })
  }, [regiaoId, visibleLayers, faunaHeatmapActive, faunaLocationsActive])

  // "Voltar ao padrão do mapa" (DESIGN.md 13.2): esquece o que estava salvo e põe o mapa como na primeira visita
  const handleResetPrefs = useCallback(() => {
    clearRegionPrefs(regiaoId)
    clearBasemap()
    clearMode()
    prefsTouched.current = false
    setVisibleLayers(initialVisibleSlugs(layers))
    setFaunaHeatmapActive(false)
    setFaunaLocationsActive(false)
    setBasemap(DEFAULT_BASEMAP)
    setMineralFailed(false)
    const [s, e] = datesFromIntent({ kind: 'preset', id: 'year' }, new Date())
    setDateFilter(s, e)
    setAreaFilter({})
    setRecorte(null)
    viewModeRef.current = '2d'
    setViewMode('2d')
    handleFitRegion()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regiaoId, layers, handleFitRegion])

  // ── Layer toggle handlers ─────────────────────────────────────────────────
  const handleLayerToggle = useCallback((slug: string, isChecked: boolean) => {
    prefsTouched.current = true
    if (slug === FAUNA_HEATMAP) { setFaunaHeatmapActive(isChecked); return }
    if (slug === FAUNA_LOCATIONS) { setFaunaLocationsActive(isChecked); return }
    setVisibleLayers((prev) =>
      isChecked ? [...prev, slug] : prev.filter((s) => s !== slug)
    )
  }, [])

  const handleGroupToggle = useCallback(
    (slugs: string[], isChecked: boolean) => {
      prefsTouched.current = true
      if (slugs.includes(FAUNA_HEATMAP)) { setFaunaHeatmapActive(isChecked); setFaunaLocationsActive(isChecked); return }
      setVisibleLayers((prev) => {
        if (isChecked)
          return [...prev, ...slugs.filter((s) => !prev.includes(s))]
        return prev.filter((s) => !slugs.includes(s))
      })
    },
    []
  )

  const handleToggleAll = useCallback(
    (isChecked: boolean) => {
      prefsTouched.current = true
      setFaunaHeatmapActive(isChecked)
      setFaunaLocationsActive(isChecked)
      if (isChecked) {
        const all: string[] = []
        layers.forEach((l) => {
          if (l.groups?.length) {
            l.groups.forEach((g) => all.push(`${l.slug}__${g.id}`))
          }
          all.push(l.slug)
        })
        setVisibleLayers(all)
      } else {
        setVisibleLayers([])
      }
    },
    [layers]
  )

  const EMPTY_FC: MapFeatureCollection = useMemo(
    () => ({ type: 'FeatureCollection', features: [] }),
    []
  )

  // ── Edição de camada (DESIGN.md 13.3) ────────────────────────────────────
  const draftedLayers = useMemo(
    () =>
      draft
        ? layers.map((l) => (l.slug === draft.slug ? { ...l, name: draft.edit.name, visualConfig: applyEdit(l.visualConfig as any, draft.edit) as any } : l))
        : layers,
    [layers, draft],
  )

  // ── Ordem das camadas no mapa (DESIGN.md 13.1) ───────────────────────────
  // A organização da pessoa (pastas e ordem) é uma pilha única, de cima para baixo: o que está em cima na lista está em cima no mapa.
  // Os ícones (Ações) são elementos HTML e ficam sempre por cima, então não entram na conta. No padrão, o raster importado fica no
  // fundo: uma mancha de fogo não pode cobrir os alertas.
  const isImportedRaster = useCallback((l: LayerResponseDTO) => {
    const sc = l.schemaConfig as { source?: string; kind?: string } | undefined
    return sc?.source === 'drop-import' && sc.kind === 'raster'
  }, [])
  const layoutCatalogNow = useMemo((): CatalogLayer[] | null => {
    if (draftedLayers.length === 0) return null
    return [
      ...draftedLayers.map((l) => ({
        slug: l.slug,
        category: l.visualConfig?.category as string | undefined,
        under: isImportedRaster(l),
        imported: (l.schemaConfig as { source?: string } | undefined)?.source === 'drop-import',
      })),
      // a Fauna não é uma camada do catálogo, mas mora na lista, na categoria de Monitoramento
      { slug: 'fauna', category: 'Monitoramento' },
    ]
  }, [draftedLayers, isImportedRaster])
  // editar uma camada refaz `draftedLayers` a cada tecla; a organização só precisa saber se as camadas, as categorias ou os rótulos mudaram
  const layoutCatalogKey = JSON.stringify(layoutCatalogNow)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layoutCatalog = useMemo(() => layoutCatalogNow, [layoutCatalogKey])
  const layoutApi = useLayerLayout(regiaoId, layoutCatalog)

  // ── Cor e transparência da PESSOA (13.1) ──────────────────────────────────
  // A pessoa ajusta como vê cada camada (e cada pasta) sem mexer no catálogo. O ajuste entra no `visual_config` pelo mesmo caminho do
  // editor, então o mapa, a legenda, os ícones e a folha de Gerar mapa leem o mesmo valor. Em edição (o rascunho do administrador),
  // a camada fica como o rascunho a mostra: senão a cor pessoal esconderia o que ele está mexendo.
  const geomKey = JSON.stringify(Object.fromEntries(Object.entries(layerData).map(([slug, fc]) => [slug, (fc.features[0]?.geometry as { type?: string } | undefined)?.type ?? null])))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const geomTypes = useMemo(() => JSON.parse(geomKey) as Record<string, string | null>, [geomKey])
  const renderLayers = useMemo(() => {
    const layout = layoutApi.layout
    if (!layout) return draftedLayers
    let changed = false
    const out = draftedLayers.map((l) => {
      if (draft?.slug === l.slug) return l
      const own = layerStyleOf(layout, l.slug)
      const opacity = effectiveOpacity(layout, l.slug)
      if (own.color === undefined && opacity >= 1) return l
      const visualConfig = personalize(l.visualConfig as any, { color: own.color, opacity }, geomTypes[l.slug])
      if (visualConfig === l.visualConfig) return l
      changed = true
      return { ...l, visualConfig: visualConfig as any }
    })
    return changed ? out : draftedLayers
  }, [draftedLayers, layoutApi.layout, geomTypes, draft?.slug])
  const layoutStack = useMemo(() => (layoutApi.layout ? stackFromLayout(layoutApi.layout) : undefined), [layoutApi.layout])
  const { stacked, icons } = useMemo(() => {
    const flat = renderLayers.filter((l) => !isIconLayer(l.visualConfig))
    return { stacked: stackOrder(flat, layoutStack, isImportedRaster), icons: renderLayers.filter((l) => isIconLayer(l.visualConfig)) }
  }, [renderLayers, layoutStack, isImportedRaster])
  const orderedLayers = useMemo(() => [...stacked, ...icons], [stacked, icons])
  const stackSlugs = useMemo(() => stacked.map((l) => l.slug), [stacked])
  useLayerStack(mapRef, mapLoaded, stackSlugs)

  const handleEditLayer = useCallback(
    (slug: string) => {
      const layer = layers.find((l) => l.slug === slug)
      if (!layer) return
      // o tipo da camada pode depender da geometria dos dados (camada sem tipo no catálogo): o editor olha a primeira feição
      const geometryType = (layerData[slug]?.features[0]?.geometry as any)?.type ?? null
      const initial = readEdit(layer as any, { geometryType, defaultVisibleFallback: isDefaultOnSlug(slug) })
      setSaveLayerError(null)
      setDraft({ slug, initial, edit: initial })
    },
    [layers, layerData],
  )

  // O ícone que uma área tem agora: o da regra do catálogo (o que o marcador usa), senão o do serviço, senão o da camada
  const currentGroupIcon = useCallback(
    (slug: string, groupKey: string) => {
      const layer = layers.find((l) => l.slug === slug)
      const group = layer?.groups?.find((g) => String(g.id) === groupKey)
      return ruleIcon(layer?.visualConfig as any, groupKey) ?? group?.icon ?? readEdit(layer as any).style.iconName ?? 'map-pin'
    },
    [layers],
  )

  const handleEditGroup = useCallback(
    (slug: string, groupKey: string) => {
      const layer = layers.find((l) => l.slug === slug)
      if (!layer) return
      const initial = readEdit(layer as any, { defaultVisibleFallback: isDefaultOnSlug(slug) })
      setSaveLayerError(null)
      setDraft({ slug, groupKey, initial, edit: initial })
    },
    [layers],
  )

  // O mesmo applyEdit do servidor: o mapa fica igual ao que foi gravado sem precisar buscar o catálogo de novo
  const patchLayer = useCallback((slug: string, name: string, visualConfig: any) => {
    const patch = (l: LayerResponseDTO) => (l.slug === slug ? { ...l, name, visualConfig } : l)
    _cache.layers = _cache.layers.map(patch)
    setLayers((prev) => prev.map(patch))
  }, [])

  const putLayer = useCallback(async (slug: string, edit: LayerEdit) => {
    const res = await fetch(`/api/admin/layer-catalog/${slug}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(edit) })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.success) throw new Error(json?.error?.message ?? 'Não conseguimos salvar.')
    return json.data as { slug: string; name: string; visualConfig: any }
  }, [])

  const handleSaveLayer = useCallback(async () => {
    if (!draft) return
    setSavingLayer(true)
    setSaveLayerError(null)
    try {
      const saved = await putLayer(draft.slug, draft.edit)
      patchLayer(saved.slug, saved.name, saved.visualConfig)
      const previous = draft.initial
      setDraft(null)
      flash(saved.slug)
      // Aviso no alto, com 10 s para desfazer (o modelo do laboratório). Desfazer também avisa o que aconteceu, no mesmo cartão.
      setNotice({
        id: Date.now(),
        tone: 'success',
        title: draft.groupKey ? `Salvamos o ícone de “${draft.groupKey}”` : `Salvamos “${saved.name}”`,
        body: draft.groupKey ? `Em ${saved.name}. Quem atualizar o mapa já vê a mudança.` : 'Quem atualizar o mapa já vê a mudança.',
        undo: {
          seconds: 10,
          onUndo: async () => {
            try {
              const back = await putLayer(saved.slug, previous)
              patchLayer(back.slug, back.name, back.visualConfig)
              flash(back.slug)
              setNotice({ id: Date.now(), tone: 'success', title: 'Desfeito', body: `“${back.name}” voltou a ser como era.` })
            } catch {
              setNotice({ id: Date.now(), tone: 'error', title: 'Não conseguimos desfazer', body: 'Abra a camada e edite de novo.' })
            }
          },
        },
      })
    } catch (e) {
      // o que a pessoa editou fica na tela (o rascunho não é descartado) e o motivo vem em frase
      setSaveLayerError(e instanceof Error ? e.message : 'Não conseguimos salvar.')
    } finally {
      setSavingLayer(false)
    }
  }, [draft, putLayer, patchLayer, flash])

  // ── Processed layers (ordering-stable: all visible layers, data or empty) ──
  // Iterates `layers` in catalog order — Source/Layer components are registered in
  // the correct MapLibre stack position from the first render, so late-arriving
  // data (e.g. propriedades at 10s) does not push layers to the top of the stack.
  const processedLayers = useMemo(() => {
    return orderedLayers.map((layer) => {
      const data = layerData[layer.slug]
      const vc = layer.visualConfig
      const ruleField = vc?.rules?.[0]?.field
      const groupByColumn = vc?.groupByColumn || ruleField
      let isVisible = false
      let activeValues: string[] = []

      if (groupByColumn) {
        activeValues = visibleLayers
          .filter((s) => s.startsWith(`${layer.slug}__`))
          .map((s) => s.replace(`${layer.slug}__`, ''))
        if (activeValues.length > 0) isVisible = true
      } else {
        isVisible = visibleLayers.includes(layer.slug)
      }

      // em edição, a camada aparece mesmo desligada: a pré-visualização é para ver a mudança (o editor avisa isso)
      if (draft?.slug === layer.slug) isVisible = true
      if (!isVisible) return null

      // Use loaded data or empty collection — either way Source is registered in order
      let displayData: MapFeatureCollection = data ?? EMPTY_FC
      // camada importada com anos: só as feições do período escolhido (o período todo é o padrão)
      const imp = layer.schemaConfig as { source?: string; kind?: string; years?: [number, number]; dateField?: string; yearField?: string } | undefined
      const range = yearRanges[layer.slug]
      if (imp?.source === 'drop-import' && imp.kind !== 'raster' && imp.years && range && data) {
        displayData = {
          ...data,
          features: data.features.filter((f) => {
            const y = featureDate(f.properties as Record<string, unknown>, imp, new Date(NaN)).getUTCFullYear()
            return Number.isNaN(y) || (y >= range[0] && y <= range[1])
          }),
        }
      }
      if (groupByColumn && activeValues.length > 0 && data) {
        displayData = {
          ...data,
          features: data.features.filter((f) =>
            activeValues.includes(f.properties?.[groupByColumn] as string)
          ),
        }
      }

      return { layer, displayData, isIcon: isIconLayer(layer.visualConfig) }
    }).filter((item): item is NonNullable<typeof item> => item !== null)
  }, [orderedLayers, visibleLayers, layerData, EMPTY_FC, draft?.slug, yearRanges])

  // ── Camadas importadas: rasters ligados (a imagem é pintada com o período) e o controle de período ──
  const importedYears = useMemo(() => {
    const items: YearRangeItem[] = []
    const series: SeriesItem[] = []
    const rasters: RasterSpec[] = []
    for (const layer of renderLayers) {
      const sc = layer.schemaConfig as { source?: string; kind?: string; years?: [number, number]; raster?: Omit<RasterSpec, 'key' | 'source' | 'color' | 'opacity' | 'years' | 'seriesYears'> & { years?: number[]; stats?: SeriesStats } } | undefined
      if (sc?.source !== 'drop-import' || !visibleLayers.includes(layer.slug)) continue
      const opacity = layoutApi.layout ? effectiveOpacity(layoutApi.layout, layer.slug) : 1
      // série de classes (uso do solo, fogo por mês): um ano por vez, o último no começo; no fogo, também um mês, se escolhido
      if (sc.kind === 'raster' && sc.raster?.mode === 'classes' && sc.raster.years && sc.raster.stats) {
        const { years: seriesYears, stats, ...raster } = sc.raster
        const year = yearRanges[layer.slug]?.[1] ?? seriesYears[seriesYears.length - 1]
        const month = seriesMonths[layer.slug] ?? null
        series.push({ slug: layer.slug, name: layer.name, years: seriesYears, stats, year, legend: raster.legend, month })
        rasters.push({ ...raster, key: layer.slug, source: `/api/layers/${layer.slug}/raster`, color: readStyle(layer.visualConfig as any).fillColor, opacity, seriesYears, years: [year, year], month })
        continue
      }
      const value = yearRanges[layer.slug] ?? sc.years
      if (sc.years && sc.years[0] < sc.years[1] && value) items.push({ slug: layer.slug, name: layer.name, min: sc.years[0], max: sc.years[1], value })
      if (sc.kind === 'raster' && sc.raster) {
        rasters.push({ ...sc.raster, key: layer.slug, source: `/api/layers/${layer.slug}/raster`, color: readStyle(layer.visualConfig as any).fillColor, opacity, years: value })
      }
    }
    return { items, series, rasters }
  }, [renderLayers, layoutApi.layout, visibleLayers, yearRanges, seriesMonths])
  const rasterSpecs = useMemo(
    () => (importPreview?.kind === 'raster' ? [...importedYears.rasters, importPreview.spec] : importedYears.rasters),
    [importedYears.rasters, importPreview],
  )

  // ── interactiveLayerIds for click/hover ───────────────────────────────────
  const interactiveLayerIds = useMemo(
    () =>
      processedLayers.flatMap(({ layer, isIcon }) =>
        isIcon
          ? [`${layer.slug}-hover-circle`]
          : [`${layer.slug}-fill`, `${layer.slug}-circle`, `${layer.slug}-line`]
      ),
    [processedLayers]
  )

  // ── Shared feature-click handler (usado por layers MapLibre E por icon markers) ──
  const openFeatureModal = useCallback(
    (slug: string, props: Record<string, any>, geometry?: Geometry, featureId?: string | number) => {
      // focos, desmatamento e estações abrem no painel Situação, no detalhe do assunto
      const alvo = alvoDaCamada(slug, props)
      if (alvo) {
        setSituacaoAlvo(alvo)
        setDockOpen('situacao')
        // clicar num alerta leva o mapa até ele: sem isso a pessoa lê sobre um lugar que não está vendo
        if (alvo.tipo === 'desmatamento' && geometry) mostrarSituacao(geometry)
        return
      }
      // ação e propriedade abrem no painel Explorar (o dossiê completo está lá, em "Abrir dossiê"); o resto segue no modal
      if ((slug === 'acoes' || slug === 'propriedades') && props.id) {
        selectExplore({ kind: slug, id: Number(props.id) })
        return
      }
      // uma área (polígono de uma camada da região) recorta a Situação: o fogo e o desmatamento só de dentro dela.
      // Os dados da própria área seguem a um toque, em "Ver os dados da área".
      const layer = layers.find((l) => l.slug === slug)
      const recorte = regiaoId ? recorteDoClique(slug, layer?.name ?? '', props, geometry, featureId) : null
      if (recorte) {
        setSituacaoAlvo(null)
        setSituacaoRecorte(recorte)
        setDockOpen('situacao')
        return
      }
      if (slug === 'acoes') setSelectedAcao(props)
      else setSelectedAcao(null)
      // o título é o nome da camada: sem ele a pessoa não sabe de qual camada são os dados que está lendo
      openModal(layers.find((l) => l.slug === slug)?.name ?? '', <FeatureDetails layerType={slug} properties={props} />)
    },
    [openModal, selectExplore, mostrarSituacao, layers, regiaoId]
  )

  // "Ver os dados da área" no recorte: o modal de sempre, com as propriedades do polígono
  const verDadosDoRecorte = useCallback(() => {
    if (!situacaoRecorte) return
    const { slug, propriedades } = situacaoRecorte
    openModal(layers.find((l) => l.slug === slug)?.name ?? '', <FeatureDetails layerType={slug} properties={propriedades} />)
  }, [situacaoRecorte, openModal, layers])
  const sairDoRecorte = useCallback(() => { setSituacaoRecorte(null); setSituacaoAlvo(null) }, [])

  // ── Hover handler para icon markers (HTML Markers não disparam onMouseMove do Map) ──
  // Um cartão por vez: com a lista de uma pilha à vista, o cartão da ação que está por baixo não abre (DESIGN.md 13.6)
  const [stackHovered, setStackHovered] = useState(false)

  const handleMarkerHover = useCallback(
    (props: Record<string, any> | null, coords: [number, number] | null) => {
      hover.current.set(props, coords)
    },
    []
  )

  // Propriedade escolhida (por mouse ou toque): o cartão mostra o que o mapa já sabe e busca o resto
  const selectProperty = useCallback((props: Record<string, any>) => {
    setHoveredPropertyId(props.id ?? null)
    setHoveredPropertyBasic({
      nome: props.nome,
      cod_imovel: props.cod_imovel,
      municipio: props.municipio,
      num_area: props.num_area,
    })
    hover.current.set(null, null)
  }, [])

  // ── Map event handlers ────────────────────────────────────────────────────
  const handleMapClick = useCallback(
    (e: any) => {
      // Coordinate inspector mode
      if (coordInspectorActive) {
        setInspectedCoord({ lat: e.lngLat.lat, lng: e.lngLat.lng })
        return
      }

      // Propriedade: tocar numa propriedade mostra os dados dela, como passar o mouse
      if (propertyInfoActive && e.features?.[0]?.layer.id.startsWith('propriedades-')) {
        selectProperty(e.features[0].properties ?? {})
        return
      }

      // Measure mode
      if (measureMode && measureDrawing) {
        setMeasurePoints((prev) => [
          ...prev,
          [e.lngLat.lng, e.lngLat.lat],
        ])
        return
      }

      // Feature click → modal (apenas layers Source+Layer, não icon markers)
      if (!e.features?.length) return
      const feature = e.features[0]
      const slug = feature.layer.id.replace(/-(fill|circle|line|hover-circle)$/, '')
      openFeatureModal(slug, feature.properties ?? {}, feature.geometry, feature.id)
    },
    [coordInspectorActive, propertyInfoActive, selectProperty, measureMode, measureDrawing, openFeatureModal]
  )

  const handleMouseMove = useCallback(
    (e: any) => {
      // o mouse está sobre um ícone de ação (elemento HTML): o próprio ícone cuida do cartão. O movimento sobe até o mapa, e sem esta
      // guarda o mapa acharia "nenhuma feição aqui" e apagaria o cartão: só ficava de pé com o mouse bem na ponta do pino (o ponto).
      if ((e.originalEvent?.target as Element | null)?.closest?.('.maplibregl-marker')) return
      if (measureMode && measureDrawing) {
        setMeasureCursorPos([e.lngLat.lng, e.lngLat.lat])
        hover.current.set(null, null)
        setHoveredPropertyId(null)
        setHoveredPropertyBasic(null)
        return
      }

      if (!e.features?.length) {
        hover.current.set(null, null)
        if (propertyInfoActive) {
          setHoveredPropertyId(null)
          setHoveredPropertyBasic(null)
        }
        return
      }

      const feature = e.features[0]
      const slug = feature.layer.id.replace(/-(fill|circle|line|hover-circle)$/, '')

      // Property info mode: intercept propriedades hover before exclusion check
      if (propertyInfoActive && slug === 'propriedades') {
        selectProperty(feature.properties ?? {})
        return
      }

      if (propertyInfoActive) {
        setHoveredPropertyId(null)
        setHoveredPropertyBasic(null)
      }

      if (EXCLUDED_HOVER.some((ex) => slug.includes(ex))) {
        hover.current.set(null, null)
        return
      }

      hover.current.set({ ...feature.properties, _slug: slug }, [e.lngLat.lng, e.lngLat.lat])
    },
    [measureMode, measureDrawing, propertyInfoActive, selectProperty]
  )

  const handleContextMenu = useCallback(() => {
    if (measureMode && measureDrawing) handleFinishMeasure()
  }, [measureMode, measureDrawing, handleFinishMeasure])

  // ── Cursor style ──────────────────────────────────────────────────────────
  const cursor = useMemo(() => {
    if (coordInspectorActive) return 'crosshair'
    if (measureMode && measureDrawing) return 'crosshair'
    if (propertyInfoActive && hoveredPropertyId) return 'pointer'
    return 'grab'
  }, [coordInspectorActive, measureMode, measureDrawing, propertyInfoActive, hoveredPropertyId])

  // Sob o mouse há uma ação ou área: o cursor vira "mão que aponta". Isto é feito direto no mapa (não por estado): trocar o cursor
  // por estado refaria o MapLibreMap inteiro a cada ícone que o mouse toca, e era isso que dava a travadinha ao passar sobre uma ação.
  useEffect(() => {
    const apply = () => {
      const box = mapRef.current?.getMap?.()?.getCanvasContainer?.()
      if (box) box.style.cursor = cursor === 'grab' && hover.current.get().feature ? 'pointer' : cursor
    }
    apply()
    return hover.current.subscribe(apply)
  }, [cursor, mapLoaded])

  // ── Measure calculations ──────────────────────────────────────────────────
  const measureDistance = useMemo(
    () =>
      measurePoints.reduce((acc, pt, i) => {
        if (i === 0) return 0
        return acc + haversine(measurePoints[i - 1], pt)
      }, 0) +
      (measureDrawing && measureCursorPos && measurePoints.length > 0
        ? haversine(measurePoints[measurePoints.length - 1], measureCursorPos)
        : 0),
    [measurePoints, measureCursorPos, measureDrawing]
  )

  const measureArea = useMemo(() => {
    if (measureMode !== 'area') return 0
    const pts = [
      ...measurePoints,
      ...(measureCursorPos && measureDrawing ? [measureCursorPos] : []),
    ]
    return sphericalArea(pts)
  }, [measurePoints, measureCursorPos, measureDrawing, measureMode])

  // ── Measure GeoJSON sources ───────────────────────────────────────────────
  const measureLineGeoJSON = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features:
        measureMode === 'distance' && measurePoints.length > 0
          ? [
              {
                type: 'Feature' as const,
                geometry: {
                  type: 'LineString' as const,
                  coordinates: [
                    ...measurePoints,
                    ...(measureCursorPos && measureDrawing
                      ? [measureCursorPos]
                      : []),
                  ],
                },
                properties: {},
              },
            ]
          : [],
    }),
    [measureMode, measurePoints, measureCursorPos, measureDrawing]
  )

  const measureAreaGeoJSON = useMemo(() => {
    if (measureMode !== 'area' || measurePoints.length < 2) {
      return { type: 'FeatureCollection' as const, features: [] }
    }
    const ring = [
      ...measurePoints,
      ...(measureCursorPos && measureDrawing ? [measureCursorPos] : []),
      measurePoints[0],
    ]
    return {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          geometry: { type: 'Polygon' as const, coordinates: [ring] },
          properties: {},
        },
      ],
    }
  }, [measureMode, measurePoints, measureCursorPos, measureDrawing])

  const measureVerticesGeoJSON = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: measurePoints.map((p) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: p },
        properties: {},
      })),
    }),
    [measurePoints]
  )

  // ── Fauna GeoJSON ─────────────────────────────────────────────────────────
  const faunaGeoJSON = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: faunaData.map(([lat, lng, weight]) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [lng, lat] },
        properties: { weight },
      })),
    }),
    [faunaData]
  )

  // ── Measure control handlers ───────────────────────────────────────────────
  const handleClearMeasure = useCallback(() => {
    setMeasurePoints([])
    setMeasureCursorPos(null)
    setMeasureDrawing(true)
  }, [])

  // ── LayerManager options ───────────────────────────────────────────────────
  const layerManagerOptions = useMemo((): LayerManagerOption[] => {
    return renderLayers.map((layer) => {
      const { legendType, iconName, color: baseColor, fillColor: baseFill, fillOpacity: baseFillOpacity } =
        getLayerLegendInfo(layer.visualConfig)
      const config = layer.visualConfig
      const firstRule = config?.rules?.[0]
      const groupByColumn = config?.groupByColumn || firstRule?.field

      if (groupByColumn) {
        let groups = layer.groups || []
        if (groups.length === 0 && firstRule?.values) {
          groups = Object.entries(firstRule.values).map(([key, value]) => {
            const style = typeof value === 'string' ? {} : (value as any)
            return {
              id: key,
              label: key,
              color: style.color || baseColor,
              icon: style.iconName || iconName,
            }
          })
        }
        if (groups.length > 0) {
          return {
            id: String(layer.id),
            label: layer.name,
            slug: layer.slug,
            color: baseColor,
            icon: iconName,
            legendType,
            fillColor: baseFill,
            fillOpacity: baseFillOpacity,
            category: layer.visualConfig?.category,
            subOptions: groups.map((group) => ({
              id: `${layer.slug}__${group.id}`,
              label: group.label,
              slug: `${layer.slug}__${group.id}`,
              color: group.color || baseColor,
              icon: ruleIcon(config, group.id) ?? group.icon ?? iconName,
              legendType,
              fillColor: baseFill,
              fillOpacity: baseFillOpacity,
              category: layer.visualConfig?.category,
            })),
          }
        }
      }

      return {
        id: String(layer.id),
        label: layer.name,
        slug: layer.slug,
        color: baseColor,
        icon: iconName,
        legendType,
        fillColor: baseFill,
        fillOpacity: baseFillOpacity,
        category: layer.visualConfig?.category,
      }
    })
  }, [renderLayers])

  // A Fauna fecha a lista, junto das camadas de monitoramento (a lista agrupa por categoria)
  // O que a pessoa pode ajustar em cada camada (cor e transparência) e a cor que ela vê agora: o cartão da amostra parte daí
  const personalInfo = useMemo(() => {
    const out: Record<string, NonNullable<LayerManagerOption['personal']>> = {}
    for (const l of draftedLayers) {
      const geom = geomTypes[l.slug]
      const caps = personalCaps(l.visualConfig as any, geom)
      if (!caps.color && !caps.opacity) continue
      const shown = renderLayers.find((r) => r.slug === l.slug) ?? l
      // uso do solo: cada classe tem a cor da legenda; uma cor só para a camada não faria sentido
      const sc = l.schemaConfig as { kind?: string; raster?: { mode?: string } } | undefined
      if (sc?.kind === 'raster' && sc.raster?.mode === 'classes') {
        out[l.slug] = { color: false, opacity: true, mainColor: mainColor(readStyle(shown.visualConfig as any, geom)), colorReason: 'As cores desta camada são as das classes do uso do solo, por isso só a transparência muda.' }
        continue
      }
      out[l.slug] = { ...caps, mainColor: mainColor(readStyle(shown.visualConfig as any, geom)) }
    }
    return out
  }, [draftedLayers, renderLayers, geomTypes])

  const panelOptions = useMemo((): LayerManagerOption[] => {
    return [
      // Os ícones (Ações) o mapa desenha sempre por cima: a lista diz isso e não oferece arrastar (13.1)
      // a camada sendo excluída (o aviso com desfazer ainda conta) já saiu da lista
      ...layerManagerOptions.filter((o) => !hiddenSlugs.includes(o.slug)).map((o) => {
        const layer = renderLayers.find((l) => l.slug === o.slug)
        // Excluir (13.1): a mesma regra do servidor; quem não escreve na região vê o item e o motivo
        const rule = layer ? layerDeletability({ slug: layer.slug, scope: layer.scope, schemaConfig: layer.schemaConfig }) : null
        const deletable = rule && (!rule.ok || canEdit ? rule : { ok: false as const, reason: 'Seu perfil não exclui camadas desta região. Fale com quem administra a região.' })
        return {
          ...o,
          ...(layer && isIconLayer(layer.visualConfig) && { pinnedOnTop: true }),
          ...(personalInfo[o.slug] && { personal: personalInfo[o.slug] }),
          ...(deletable && { deletable }),
        }
      }),
      {
        id: 'fauna',
        slug: 'fauna',
        editable: false,
        orderable: false,
        label: 'Fauna exótica (javali)',
        color: 'var(--color-crit)',
        icon: 'paw-print',
        category: 'Monitoramento',
        subOptions: [
          { id: FAUNA_HEATMAP, slug: FAUNA_HEATMAP, label: 'Mapa de calor', color: 'var(--color-crit)', legendType: 'heatmap' },
          { id: FAUNA_LOCATIONS, slug: FAUNA_LOCATIONS, label: 'Localizações pontuais', color: 'var(--color-crit)', legendType: 'circle' },
        ],
      },
    ]
  }, [layerManagerOptions, renderLayers, personalInfo, hiddenSlugs, canEdit])

  // As Ações que o mapa mostra agora (com os filtros e as áreas desligadas), para o resumo; null enquanto os dados não chegaram
  const acoesLayer = useMemo(() => {
    const item = processedLayers.find((p) => p.layer.slug === 'acoes' && p.isIcon)
    if (!item) return null
    const vc = item.layer.visualConfig as any
    return {
      features: layerData['acoes'] ? (item.displayData.features as { properties?: Record<string, unknown> | null }[]) : null,
      config: { baseStyle: vc?.baseStyle || vc, rules: vc?.rules },
    }
  }, [processedLayers, layerData])

  // A legenda das camadas de pinos (Ações), das regras do catálogo e do que está no mapa agora: a cor e o ícone dizem coisas diferentes
  const ruleLegends = useMemo(() => {
    const out: Record<string, ReturnType<typeof buildRuleLegend>> = {}
    for (const { layer, displayData, isIcon } of processedLayers) {
      if (!isIcon) continue
      const vc = layer.visualConfig
      const sections = buildRuleLegend({ baseStyle: (vc?.baseStyle || vc) as any, rules: vc?.rules as any }, displayData.features)
      if (sections.length > 0) out[layer.slug] = sections
    }
    return out
  }, [processedLayers])

  // Clicar num item da legenda (13.7): leva o mapa até o que ele representa e o destaca com uma piscada suave, duas vezes e só isso.
  // O que pisca: os pinos (por conta própria) ou, nas outras camadas, o destaque desenhado pelo mapa. A piscada começa quando a câmera chega.
  const [legendFlash, setLegendFlash] = useState<{ features: any[]; on: boolean; blink: ReadonlySet<object> | null } | null>(null)
  const flashTimers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => () => { flashTimers.current.forEach(clearTimeout) }, [])
  // Leva o mapa até um conjunto de feições e o destaca com a piscada: o que a legenda e o sino de novidades usam
  const showFeatures = useCallback((features: any[], markers: boolean) => {
    const map = mapRef.current
    if (!map || features.length === 0) return
    const [w, s, e, n] = bbox({ type: 'FeatureCollection', features } as any)
    if (![w, s, e, n].every(Number.isFinite)) return
    const height = map.getContainer().clientHeight
    const width = map.getContainer().clientWidth
    // a legenda (canto de baixo à direita) e o Explorar (à esquerda, se aberto) ocupam as bordas: o alvo fica no espaço livre
    const padding = width < 640
      ? { top: 80, bottom: Math.round(height * 0.6), left: 40, right: 40 }
      : { top: 80, bottom: 110, left: exploreOpen.current ? 440 : 80, right: 400 }
    const onlyPoints = features.every((f) => f.geometry?.type === 'Point')
    flashTimers.current.forEach(clearTimeout)
    flashTimers.current = []
    const start = () => {
      const blink = markers ? new Set<object>(features) : null
      const at = (ms: number, on: boolean) => flashTimers.current.push(setTimeout(() => setLegendFlash((f) => (f ? { ...f, on } : f)), ms))
      setLegendFlash({ features, on: true, blink })
      at(700, false); at(1000, true); at(1700, false)
      flashTimers.current.push(setTimeout(() => setLegendFlash(null), 2100))
    }
    // a piscada espera a câmera chegar (e os pinos nascerem): ~150 ms depois do fim do movimento
    map.once('moveend', () => flashTimers.current.push(setTimeout(start, 150)))
    map.fitBounds([[w, s], [e, n]], { padding, maxZoom: onlyPoints ? 15 : 16, duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200 })
  }, [])

  // Clicar num item da legenda (13.7): leva o mapa até o que ele representa e o destaca com uma piscada suave, duas vezes e só isso.
  const handleLegendShow = useCallback((target: LegendTarget) => {
    let features: any[] = []
    let markers = false
    if (target.kind === 'layer' && target.slug.startsWith('fauna')) {
      features = faunaGeoJSON.features
    } else {
      const item = processedLayers.find((p) => p.layer.slug === target.slug.split('__')[0])
      if (!item) return
      markers = item.isIcon
      if (target.kind === 'rule') {
        const vc = item.layer.visualConfig as any
        features = featuresForLegendEntry({ rules: vc?.rules }, item.displayData.features as any[], target.title, target.key)
      } else features = item.displayData.features as any[]
    }
    showFeatures(features, markers)
  }, [processedLayers, faunaGeoJSON, showFeatures])

  // Trocou de Região pelo menu da conta (13.11): o mapa voa até ela e o aviso diz, em frase, onde a pessoa chegou
  const handleRegionChanged = useCallback((region: { nome: string }) => {
    setNotice({ id: Date.now(), tone: 'success', title: `Agora em “${region.nome}”`, body: 'O mapa, as camadas e os números passam a ser desta região.' })
  }, [])

  // ── Novidades (13.8): o sino e o que o clique num item faz ──────────────────────────────────────────────────
  const news = useNovidades(regiaoId)
  const [pendingNews, setPendingNews] = useState<{ slug: string; ids: Set<string> } | null>(null)
  // clicar num item: liga a camada (nas camadas com áreas, todas as áreas), e, quando os dados chegam, enquadra e destaca só os novos
  const handleNewsShow = useCallback((item: NewsItem) => {
    if (!isLayerOn(item.slug, visibleLayers)) {
      const option = layerManagerOptions.find((o) => o.slug === item.slug)
      if (option?.subOptions?.length) handleGroupToggle(option.subOptions.map((s) => s.slug), true)
      else handleLayerToggle(item.slug, true)
    }
    setPendingNews({ slug: item.slug, ids: new Set(item.ids) })
  }, [visibleLayers, layerManagerOptions, handleGroupToggle, handleLayerToggle])
  useEffect(() => {
    if (!pendingNews) return
    const item = processedLayers.find((p) => p.layer.slug === pendingNews.slug)
    if (!item || !layerData[pendingNews.slug]) return // espera ligar e chegar
    setPendingNews(null)
    const matching = (item.displayData.features as any[]).filter((f) => pendingNews.ids.has(String(f.properties?.id)))
    if (matching.length > 0) showFeatures(matching, item.isIcon)
    else setNotice({ id: Date.now(), tone: 'error', title: 'Não achamos isto no mapa', body: 'Um filtro de período ou de tamanho pode estar escondendo.' })
  }, [pendingNews, processedLayers, layerData, showFeatures])

  const panelActiveLayers = useMemo(
    () => [
      ...visibleLayers,
      ...(faunaHeatmapActive ? [FAUNA_HEATMAP] : []),
      ...(faunaLocationsActive ? [FAUNA_LOCATIONS] : []),
    ],
    [visibleLayers, faunaHeatmapActive, faunaLocationsActive],
  )

  // O interruptor da pasta (13.1): liga ou desliga o que há nela. "Ligada" depende da camada: uma com grupos vale se algum grupo está ligado.
  // Ao ligar de novo, voltam só as que estavam ligadas antes de a pasta ser desligada.
  const { layout: currentLayout, update: updateLayout } = layoutApi
  const handleFolderToggle = useCallback(
    (folderId: string) => {
      if (!currentLayout) return
      const plan = planFolderToggle(currentLayout, folderId, (slug) => isLayerOn(slug, panelActiveLayers))
      const apply = (slug: string, on: boolean) => {
        const option = panelOptions.find((o) => o.slug === slug)
        if (option?.subOptions?.length) handleGroupToggle(option.subOptions.map((s) => s.slug), on)
        else handleLayerToggle(slug, on)
      }
      plan.off.forEach((slug) => apply(slug, false))
      plan.on.forEach((slug) => apply(slug, true))
      if (plan.layout !== currentLayout) updateLayout(() => plan.layout)
    },
    [currentLayout, updateLayout, panelActiveLayers, panelOptions, handleGroupToggle, handleLayerToggle],
  )
  // ── Pastas (13.1): criar, renomear, apagar e mover. Tudo passa por `updateLayout`, que guarda no aparelho e na conta. ──────────────────
  const finePointer = useFinePointer()
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const handleNewFolder = useCallback(
    (slugs?: string[]) => {
      const id = `pasta-${crypto.randomUUID().slice(0, 8)}`
      updateLayout((l) => createFolder(l, id, nextFolderName(l), slugs))
      setRenamingId(id) // a pasta nasce com o nome aberto para escrever
    },
    [updateLayout],
  )
  const handleRenameFolder = useCallback((id: string, name: string) => updateLayout((l) => renameFolder(l, id, name)), [updateLayout])
  // Apagar pasta não perde nenhuma camada (elas sobem para a pilha), mas perde o agrupamento: por isso o aviso com desfazer (12)
  const handleDeleteFolder = useCallback(
    (id: string) => {
      if (!currentLayout) return
      const index = currentLayout.items.findIndex((i) => i.kind === 'folder' && i.id === id)
      const folder = currentLayout.items[index] as LayoutFolder | undefined
      if (!folder || folder.kind !== 'folder') return
      updateLayout((l) => deleteFolder(l, id))
      setNotice({
        id: Date.now(),
        tone: 'success',
        title: `Apagamos a pasta “${folder.name}”`,
        body: folder.layers.length > 0 ? 'As camadas dela continuam no mapa, soltas.' : undefined,
        undo: { seconds: 10, onUndo: () => updateLayout((l) => restoreFolder(l, folder, index)) },
      })
    },
    [currentLayout, updateLayout],
  )
  // Levar a camada para uma pasta (ou para fora delas): no fim da pasta, que abre para a pessoa ver onde ela foi parar (8.4)
  const handleMoveTo = useCallback(
    (slug: string, folderId: string | null) => {
      updateLayout((l) => {
        const moved = moveLayer(l, slug, { folderId, index: folderId === null ? 0 : Number.MAX_SAFE_INTEGER })
        return folderId === null ? moved : setFolderOpen(moved, folderId, true)
      })
      flash(slug)
    },
    [updateLayout, flash],
  )

  // ── Excluir camada (DESIGN.md 13.1) ─────────────────────────────────────────────────────────────────────────────────
  // Depois da pergunta e do arrasto (`DeleteLayerDialog`), a camada sai da lista e do mapa na hora, mas o servidor só apaga quando o
  // aviso acaba sem "Desfazer": o tempo acabou, a pessoa fechou o aviso, outro aviso tomou o lugar, trocou de região ou fechou a página.
  const [deleting, setDeleting] = useState<DeleteLayerTarget | null>(null)
  const pendingDelete = useRef<PendingDelete | null>(null)

  const handleDeleteLayer = useCallback(
    (slug: string) => {
      const option = panelOptions.find((o) => o.slug === slug)
      if (!option?.deletable) return
      if (!option.deletable.ok) {
        setNotice({ id: Date.now(), tone: 'info', title: `“${option.label}” não se exclui`, body: option.deletable.reason })
        return
      }
      setDeleting({ slug, label: option.label })
    },
    [panelOptions],
  )

  const restoreDeleted = useCallback((p: PendingDelete) => {
    setHiddenSlugs((prev) => prev.filter((s) => s !== p.slug))
    setVisibleLayers((prev) => [...prev, ...p.wasOn.filter((s) => !prev.includes(s))])
  }, [])

  const commitDelete = useCallback(
    (p: PendingDelete, keepalive = false) => {
      if (pendingDelete.current === p) pendingDelete.current = null
      fetch(`/api/layers/${encodeURIComponent(p.slug)}`, { method: 'DELETE', keepalive })
        .then(async (res) => {
          if (res.ok) return
          const body = await res.json().catch(() => null)
          throw new Error(body?.error?.message || '')
        })
        .then(() => {
          // saiu de vez: do catálogo da tela, dos dados e da lista escondida (a organização da pessoa esquece a camada sozinha)
          _cache.layers = _cache.layers.filter((l) => l.slug !== p.slug)
          delete _cache.data[p.slug]
          setLayers((prev) => prev.filter((l) => l.slug !== p.slug))
          setLayerData((prev) => {
            if (!(p.slug in prev)) return prev
            const next = { ...prev }
            delete next[p.slug]
            return next
          })
          setHiddenSlugs((prev) => prev.filter((s) => s !== p.slug))
        })
        .catch((err: Error) => {
          restoreDeleted(p)
          setNotice({
            id: Date.now(),
            tone: 'error',
            title: `Não conseguimos excluir “${p.label}”`,
            body: err.message ? `${err.message} A camada voltou para a lista.` : 'A camada voltou para a lista. Tente de novo daqui a pouco.',
          })
        })
    },
    [restoreDeleted],
  )

  const startDelete = useCallback(
    (target: DeleteLayerTarget) => {
      setDeleting(null)
      // uma exclusão por vez: a que ainda contava vai de vez antes de a nova tomar o aviso
      if (pendingDelete.current) commitDelete(pendingDelete.current)
      const wasOn = visibleLayers.filter((s) => ownsKey(target.slug, s))
      const noticeId = Date.now()
      const pending: PendingDelete = { ...target, noticeId, wasOn }
      pendingDelete.current = pending
      setHiddenSlugs((prev) => (prev.includes(target.slug) ? prev : [...prev, target.slug]))
      if (wasOn.length) setVisibleLayers((prev) => prev.filter((s) => !ownsKey(target.slug, s)))
      setNotice({
        id: noticeId,
        tone: 'success',
        title: `Excluímos “${target.label}”`,
        body: 'Já saiu do mapa. Quando o contador acabar, sai para todos e não volta mais.',
        undo: {
          seconds: 10,
          onUndo: () => {
            if (pendingDelete.current !== pending) return
            pendingDelete.current = null
            restoreDeleted(pending)
            flash(pending.slug)
            setNotice({ id: Date.now(), tone: 'success', title: 'Desfeito', body: `“${pending.label}” continua no mapa, como estava.` })
          },
        },
      })
    },
    [commitDelete, restoreDeleted, visibleLayers, flash],
  )

  // o aviso da exclusão acabou (tempo, X ou outro aviso) sem "Desfazer": agora o servidor apaga
  useEffect(() => {
    const p = pendingDelete.current
    if (p && notice?.id !== p.noticeId) commitDelete(p)
  }, [notice, commitDelete])
  // fechar a página ou sair do mapa no meio do contador também conclui (keepalive: o pedido sobrevive à página)
  useEffect(() => {
    const flush = () => { if (pendingDelete.current) commitDelete(pendingDelete.current, true) }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [commitDelete])

  // "Voltar ao padrão do mapa" também desfaz as pastas e a ordem, aqui e na conta
  const resetLayout = layoutApi.reset
  // a janela do painel (lugar e tamanho) também volta ao de origem
  const [windowReset, setWindowReset] = useState(0)
  const handleReset = useCallback(() => {
    handleResetPrefs()
    resetLayout()
    setWindowReset((n) => n + 1)
  }, [handleResetPrefs, resetLayout])

  // Quantas feições cada camada tem no mapa, e quais estão sendo mexidas por um filtro (as duas coisas aparecem na linha)
  const dateOn = !!(dateFilter.startDate || dateFilter.endDate)
  const areaOn = areaFilter.minArea !== undefined || areaFilter.maxArea !== undefined

  const layerCounts = useMemo(() => {
    const c: Record<string, number> = {}
    Object.entries(layerData).forEach(([slug, fc]) => { c[slug] = fc.features.length })
    if (faunaFetched) c.fauna = faunaData.length
    return c
  }, [layerData, faunaFetched, faunaData.length])
  // o que cada camada põe no mapa (áreas, trechos ou pontos), pela geometria dos dados: o "No mapa agora" diz em palavras (13.1)
  const layerKinds = useMemo(() => {
    const k: Record<string, GeometryKind> = {}
    Object.entries(layerData).forEach(([slug, fc]) => { const kind = geometryKind(fc.features as any[]); if (kind) k[slug] = kind })
    k.fauna = 'point'
    return k
  }, [layerData])

  const filterNotes = useMemo(() => {
    const n: Record<string, FilterNote> = {}
    layers.forEach((l) => {
      const note = filterNoteFor(l.slug, dateOn, areaOn)
      if (note) n[l.slug] = note
    })
    return n
  }, [layers, dateOn, areaOn])

  // Onde cada filtro vale, para o painel Filtros dizer (e avisar se nenhuma dessas camadas está ligada)
  const dateAffects = useMemo(() => {
    const hit = layers.filter((l) => l.visualConfig?.dateFilter === true || DATE_SENSITIVE_SLUGS.has(l.slug))
    return { names: hit.map((l) => l.name.trim()), anyOn: hit.some((l) => isLayerOn(l.slug, visibleLayers)) }
  }, [layers, visibleLayers])

  const areaAffects = useMemo(() => {
    const hit = layers.filter((l) => AREA_SENSITIVE_SLUGS.has(l.slug))
    return { names: hit.map((l) => l.name.trim()), anyOn: hit.some((l) => isLayerOn(l.slug, visibleLayers)) }
  }, [layers, visibleLayers])

  // Andamento de cada fonte (DESIGN.md 2.1): só as camadas ligadas mostram carregando ou erro
  const layerStatus = useMemo(() => {
    const st: Record<string, LayerStatus> = {}
    new Set(visibleLayers.map((s) => s.split('__')[0])).forEach((slug) => {
      if (failedLayers.includes(slug)) st[slug] = 'error'
      else if (!layerData[slug]) st[slug] = 'loading'
    })
    if (faunaHeatmapActive || faunaLocationsActive) {
      if (faunaFailed) st.fauna = 'error'
      else if (!faunaFetched) st.fauna = 'loading'
    }
    return st
  }, [visibleLayers, failedLayers, layerData, faunaHeatmapActive, faunaLocationsActive, faunaFailed, faunaFetched])

  const refreshing = loadingLayers || Object.values(layerStatus).includes('loading')

  const handleReload = useCallback(() => {
    _cache.data = {}
    pendingBatch.current = {}
    if (batchTimer.current) { clearTimeout(batchTimer.current); batchTimer.current = null }
    setLayerData({})
    setFailedLayers([])
    fetchingRef.current.clear()
    setFaunaFetched(false)
    setFaunaFailed(false)
    fetchCatalog(true)
  }, [fetchCatalog])

  // Um arquivo foi salvo como camada: o catálogo é lido de novo (sem o cache) e a camada já nasce ligada, para a pessoa vê-la no mapa
  const handleImported = useCallback((slug: string) => {
    prefsTouched.current = true
    setVisibleLayers((prev) => (prev.includes(slug) ? prev : [...prev, slug]))
    handleReload()
  }, [handleReload])

  const handleRetryLayer = useCallback((slug: string) => {
    if (slug === 'fauna') { setFaunaFailed(false); return }
    setFailedLayers((prev) => prev.filter((s) => s !== slug))
    fetchLayerData(slug)
  }, [fetchLayerData])

  // ── Gerar mapa: um retrato do que a pessoa está vendo, entregue à tela do gerador ──────────────
  const [gerarMapa, setGerarMapa] = useState<GerarMapaSession | null>(null)
  const openGerarMapa = useCallback(() => {
    const map = mapRef.current?.getMap()
    if (!map) return
    const center = map.getCenter()
    const container = map.getContainer()
    const drawn = processedLayers.filter(({ displayData }) => displayData.features.length > 0)
    setGerarMapa({
      snapshot: map.getStyle(),
      camera: { lng: center.lng, lat: center.lat, zoom: map.getZoom() },
      viewport: { w: container.clientWidth, h: container.clientHeight },
      basemap: shownBasemap,
      dataSourceIds: [...processedLayers.map(({ layer }) => layer.slug), ...(faunaData.length > 0 ? ['fauna'] : [])],
      iconLayers: drawn.filter(({ isIcon }) => isIcon).map(({ layer, displayData }) => ({ layer, data: displayData })),
      layerNames: drawn.map(({ layer }) => layer.name),
      legend: { options: panelOptions, activeLayers: panelActiveLayers, ruleLegends },
      regiaoId,
    })
  }, [regiaoId, processedLayers, shownBasemap, faunaData.length, panelOptions, panelActiveLayers, ruleLegends])

  // ── Error state ───────────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="w-screen h-screen bg-gray-100 flex items-center justify-center">
        <span className="text-red-500">Erro ao carregar o mapa: {error}</span>
      </div>
    )
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="w-full h-full relative">
      <PrismCursor />
      <Map
        ref={mapRef}
        initialViewState={
          saved.camera
            ? { longitude: saved.camera.lng, latitude: saved.camera.lat, zoom: saved.camera.zoom, ...cameraFor(viewMode) }
            : { longitude: center[1], latitude: center[0], zoom }
        }
        style={{ width: '100%', height: '100%' }}
        mapStyle={mapStyle as any}
        maxZoom={BASEMAP_MAX_ZOOM[shownBasemap]}
        // null desliga o terreno (a prop tipada só aceita undefined, mas a biblioteca trata null como "sem terreno")
        terrain={(terrainOn ? { source: 'dem', exaggeration: TERRAIN_EXAGGERATION } : null) as any}
        onMoveEnd={handleMoveEnd}
        cursor={cursor}
        // inércia ao soltar o arrasto (13.7); o zoom da roda é ajustado em onLoad
        dragPan={DRAG_PAN as any}
        // os atalhos são do Prisma (13.7); o do MapLibre responderia junto e o mapa andaria em dobro
        keyboard={false}
        // a roda e a pinça do trackpad têm zoom próprio (13.7): o do MapLibre fica desligado
        scrollZoom={false}
        // os créditos moram no controle de canto (13.7): o botão do MapLibre abria expandido e ficava por baixo da legenda
        attributionControl={false}
        onLoad={() => setMapLoaded(true)}
        onClick={handleMapClick}
        onMouseMove={handleMouseMove}
        onContextMenu={handleContextMenu}
        interactiveLayerIds={interactiveLayerIds}
      >
        {/* ── Relevo (DEM): serve ao terreno 3D e, nas bases claras, ao sombreado. Primeiro filho: fica sob os dados. ── */}
        <Source id="dem" type="raster-dem" tiles={DEM_TILES} encoding="terrarium" tileSize={256} maxzoom={DEM_MAX_ZOOM}>
          {HILLSHADE_BASEMAPS.has(shownBasemap) && (
            <Layer id="relevo" type="hillshade" paint={hillshadePaint(tokens) as any} />
          )}
        </Source>

        {/* ── Data layers (Source+Layer) ── */}
        {processedLayers.flatMap(({ layer, displayData, isIcon }) => {
          // Icon layers: Source invisível apenas para hover detection via MapLibre
          if (isIcon) return [
            <Source
              key={`src-${layer.slug}`}
              id={layer.slug}
              type="geojson"
              data={displayData as any}
            />,
            <Layer
              key={`${layer.slug}-hover-circle`}
              id={`${layer.slug}-hover-circle`}
              source={layer.slug}
              type="circle"
              paint={{ 'circle-radius': 18, 'circle-opacity': 0, 'circle-stroke-width': 0 }}
            />,
          ]
          const vc = layer.visualConfig
          const mlConfig = (vc as any)?.maplibre
          const style = vc?.baseStyle ?? vc
          const firstFeature = displayData.features[0] as any
          const layerType: MapLibreLayerType =
            (mlConfig?.type as MapLibreLayerType) ??
            resolveLayerType(style, firstFeature)

          const source = (
            <Source
              key={`src-${layer.slug}`}
              id={layer.slug}
              type="geojson"
              data={displayData as any}
            />
          )

          if (layerType === 'fill') {
            const rawFillPaint: Record<string, any> = mlConfig?.paint ?? toFillPaint(style)
            // Extrai fill-outline-color antes de passar ao MapLibre — será substituído
            // por uma line layer separada (fill-outline-color é sempre 1px fixo)
            const { 'fill-outline-color': extractedOutlineColor, ...fillPaint } = rawFillPaint
            const outlineColor: string =
              mlConfig?.outlinePaint?.['line-color'] ??
              extractedOutlineColor ??
              style?.color ??
              '#3b82f6'
            const outlineWidth: number = mlConfig?.outlinePaint?.['line-width'] ?? style?.weight ?? 1
            const outlineOpacity: number = mlConfig?.outlinePaint?.['line-opacity'] ?? style?.opacity ?? 0.8
            return [
              source,
              <FadeLayer
                key={`${layer.slug}-fill`}
                id={`${layer.slug}-fill`}
                source={layer.slug}
                type="fill"
                paint={fillPaint as any}
              />,
              <FadeLayer
                key={`${layer.slug}-outline`}
                id={`${layer.slug}-outline`}
                source={layer.slug}
                type="line"
                paint={{
                  'line-color': outlineColor,
                  'line-width': outlineWidth,
                  'line-opacity': outlineOpacity,
                }}
              />,
            ]
          }

          if (layerType === 'circle') {
            const paint = mlConfig?.paint ?? toCirclePaint(style)
            return [
              source,
              <FadeLayer
                key={`${layer.slug}-circle`}
                id={`${layer.slug}-circle`}
                source={layer.slug}
                type="circle"
                paint={paint as any}
              />,
            ]
          }

          const paint = mlConfig?.paint ?? toLinePaint(style)
          return [
            source,
            <FadeLayer
              key={`${layer.slug}-line`}
              id={`${layer.slug}-line`}
              source={layer.slug}
              type="line"
              paint={paint as any}
            />,
          ]
        })}

        {activeRecorte && recorteShape && <RecorteMask shape={recorteShape as any} basemap={shownBasemap} />}
        {(exploreFeature?.geometry ?? situacaoDestaque) && <ExploreHighlight geometry={(exploreFeature?.geometry ?? situacaoDestaque)!} basemap={shownBasemap} />}
        {legendFlash && !legendFlash.blink && <LegendFlash features={legendFlash.features} on={legendFlash.on} basemap={shownBasemap} />}

        {/* ── Icon layers (HTML Markers com ícones Lucide por feature) ── */}
        {processedLayers
          .filter(({ isIcon, displayData }) => isIcon && displayData.features.length > 0)
          .map(({ layer, displayData }) => (
            <MaplibreIconMarkers
              key={layer.slug}
              layer={layer}
              data={displayData}
              onFeatureClick={openFeatureModal}
              onFeatureHover={handleMarkerHover}
              onStackHover={setStackHovered}
              blink={legendFlash?.blink ?? null}
                          />
          ))}

        {/* ── Rasters importados e a prévia de um raster solto no mapa ── */}
        <RasterLayers specs={rasterSpecs} vectorSlugs={processedLayers.map(({ layer }) => layer.slug)} />

        {/* ── Prévia de um arquivo solto no mapa ── */}
        {previewGeoJSON && (
          <>
            <Source id="preview" type="geojson" data={previewGeoJSON.data} />
            <Layer
              id="preview-fill"
              source="preview"
              type="fill"
              paint={{
                'fill-color': previewGeoJSON.color,
                'fill-opacity': 0.2,
              }}
            />
            <Layer
              id="preview-line"
              source="preview"
              type="line"
              paint={{
                'line-color': previewGeoJSON.color,
                'line-width': 2,
              }}
            />
          </>
        )}

        {/* ── Fauna layers ── */}
        {faunaData.length > 0 && (
          <Source id="fauna" type="geojson" data={faunaGeoJSON as any} />
        )}
        {faunaHeatmapActive && faunaData.length > 0 && (
          <Layer
            id="fauna-heatmap"
            source="fauna"
            type="heatmap"
            paint={{
              'heatmap-weight': ['get', 'weight'],
              'heatmap-intensity': 1,
              'heatmap-color': [
                'interpolate',
                ['linear'],
                ['heatmap-density'],
                0, 'rgba(0,0,255,0)',
                0.4, 'blue',
                0.6, 'cyan',
                0.7, 'lime',
                0.8, 'yellow',
                1, 'red',
              ],
              'heatmap-radius': 40,
              'heatmap-opacity': 0.8,
            }}
          />
        )}
        {faunaLocationsActive && faunaData.length > 0 && (
          <Layer
            id="fauna-locations"
            source="fauna"
            type="circle"
            paint={{
              'circle-color': '#f97316',
              'circle-radius': 6,
              'circle-opacity': 0.7,
              'circle-stroke-color': '#ea580c',
              'circle-stroke-width': 2,
            }}
          />
        )}

        {/* ── Measure layers ── */}
        {measureMode && (
          <>
            <Source
              id="measure-line"
              type="geojson"
              data={measureLineGeoJSON as any}
            />
            <Layer
              id="measure-line-layer"
              source="measure-line"
              type="line"
              paint={{
                'line-color': '#ec4899',
                'line-width': 3,
                'line-opacity': 0.8,
              }}
            />

            <Source
              id="measure-area"
              type="geojson"
              data={measureAreaGeoJSON as any}
            />
            <Layer
              id="measure-area-fill"
              source="measure-area"
              type="fill"
              paint={{ 'fill-color': '#3b82f6', 'fill-opacity': 0.2 }}
            />
            <Layer
              id="measure-area-line"
              source="measure-area"
              type="line"
              paint={{ 'line-color': '#3b82f6', 'line-width': 2 }}
            />

            <Source
              id="measure-vertices"
              type="geojson"
              data={measureVerticesGeoJSON as any}
            />
            <Layer
              id="measure-vertices-layer"
              source="measure-vertices"
              type="circle"
              paint={{
                'circle-color':
                  measureMode === 'area' ? '#3b82f6' : '#ec4899',
                'circle-radius': 5,
                'circle-stroke-color': '#fff',
                'circle-stroke-width': 2,
              }}
            />
          </>
        )}

        {/* ── Coordinate inspector marker ── */}
        {coordInspectorActive && inspectedCoord && (
          <Marker
            longitude={inspectedCoord.lng}
            latitude={inspectedCoord.lat}
            anchor="center"
          >
            <div className="w-3 h-3 rounded-full bg-amber-400 border-2 border-white shadow-md" />
          </Marker>
        )}

        {/* ── Hover: cartão da ação (13.4) e tooltip das outras camadas ── */}
        <MapHoverPopups store={hover.current} layers={layers} hidden={stackHovered} />
      </Map>

      {/* ── Controls overlay ─────────────────────────────────────────────── */}

      {/* Câmera: zoom, bússola e 2D|3D */}
      <NewsBell
        items={news.items}
        unread={news.unread}
        since={news.since}
        options={panelOptions}
        onOpen={() => { news.markSeen(); setNewsOpen(true); setNewsYield(false); if (dockOpen === 'explore') setDockOpen(null) }}
        onClose={() => { setNewsOpen(false); news.dismiss() }}
        onShow={handleNewsShow}
        yield={dockOpen === 'explore' || newsYield}
      />
      {/* Resumo das Ações: ao lado do sino, só com a camada Ações ligada */}
      <AcoesResumo
        show={!!acoesLayer}
        regiaoId={regiaoId ?? undefined}
        refreshKey={layerData['acoes']}
        onMap={acoesLayer?.features ? acoesLayer.features.length : null}
        config={acoesLayer?.config}
        open={acoesShown}
        onOpenChange={changeAcoesOpen}
      />
      <MapLegend mapRef={mapRef} ready={mapLoaded} options={panelOptions} activeLayers={panelActiveLayers} ruleLegends={ruleLegends} counts={layerCounts} onShow={handleLegendShow} />
      <CameraControls mapRef={mapRef} onZoom={zoomBy} ready={mapLoaded} viewMode={viewMode} onViewModeChange={handleViewModeChange} canFitRegion={!!regionBounds} onFitRegion={handleFitRegion} />

      <YearRangeCard
        items={importedYears.items}
        series={importedYears.series}
        onChange={(slug, value) => setYearRanges((prev) => ({ ...prev, [slug]: value }))}
        onMonth={(slug, month) => setSeriesMonths((prev) => ({ ...prev, [slug]: month }))}
      />

      {/* Soltar um arquivo no mapa: mostra a prévia e pede para salvar como camada */}
      <DropImport
        regiaoId={regiaoId ?? null}
        canEdit={canEdit}
        mapRef={mapRef}
        onPreview={setImportPreview}
        onSaved={handleImported}
        onNotice={setNotice}
        onActiveChange={setImporting}
      />

      {/* Dock: o que o mapa mostra (Camadas, Filtros), ferramentas (Medir, Consultar) e Imprimir */}
      <MapDock
        open={dockOpen}
        onOpenChange={setDockOpen}
        above={activeTool && (
          <ToolFeedback
            tool={activeTool}
            onExit={() => selectTool(null)}
            measure={{ points: measurePoints.length, drawing: measureDrawing, distance: measureDistance, area: measureArea, onClear: handleClearMeasure, onFinish: handleFinishMeasure }}
            coordinate={inspectedCoord}
            property={{ id: hoveredPropertyId, basic: hoveredPropertyBasic }}
          />
        )}
      >
        <DockPanelButton
          id="layers"
          accentTitle={isAdmin ? 'Editar camadas' : undefined}
          titleIcon={isAdmin && (picking || draft) ? LucideIcons.Pencil : undefined}
          accent={!!(isAdmin && (picking || draft))}
          icon={LucideIcons.Layers}
          label="Camadas"
          movable
          large
          resetWindow={windowReset}
          motion="rise"
          alert={basemap !== shownBasemap || !!draft}
          action={
            <>
              {/* O "⋯" reúne Editar, Atualizar e Nova pasta; enquanto se edita ele encolhe e some, e entra o "Concluir" (o modo é dito, 19.5).
                  Quem sai encolhe e some, quem entra cresce (8.4): nada pula. */}
              <Reveal show={!(isAdmin && (picking || !!draft))}>
                <LayersMenu
                  canEdit={isAdmin}
                  onEdit={() => setPicking(true)}
                  refreshing={refreshing}
                  onRefresh={handleReload}
                  canCreateFolder={finePointer && !!currentLayout}
                  onNewFolder={() => handleNewFolder()}
                />
              </Reveal>
              {isAdmin && (
                <Reveal show={picking && !draft}>
                  <EditModeButton active={picking} onToggle={() => setPicking((v) => !v)} />
                </Reveal>
              )}
            </>
          }
        >
          <LayersPanel
            basemap={basemap}
            shownBasemap={shownBasemap}
            onBasemapChange={handleBasemapChange}
            onReset={handleReset}
            tree={layoutApi.layout ? { layout: layoutApi.layout, onChange: layoutApi.update, onFolderToggle: handleFolderToggle, actions: { renamingId, onRenamingDone: () => setRenamingId(null), onStartRename: setRenamingId, onNewFolder: handleNewFolder, onRename: handleRenameFolder, onDelete: handleDeleteFolder, onMoveTo: handleMoveTo, onDeleteLayer: handleDeleteLayer }, status: layoutApi.status, onRetrySave: layoutApi.retry } : undefined}
            onPick={isAdmin && picking ? handleEditLayer : undefined}
            onPickGroup={isAdmin && picking ? handleEditGroup : undefined}
            flashSlug={flashSlug}
            editing={
              draft && draft.groupKey ? (
                <GroupIconEditor
                  layerName={layers.find((l) => l.slug === draft.slug)?.name ?? draft.initial.name}
                  groupLabel={draft.groupKey}
                  icon={draft.edit.ruleIcons?.[draft.groupKey] ?? currentGroupIcon(draft.slug, draft.groupKey)}
                  color={draft.edit.style.color}
                  dirty={JSON.stringify(draft.edit) !== JSON.stringify(draft.initial)}
                  onChange={(icon) => setDraft((d) => (d && d.groupKey ? { ...d, edit: { ...d.edit, ruleIcons: { ...d.edit.ruleIcons, [d.groupKey]: icon } } } : d))}
                  onSave={handleSaveLayer}
                  onCancel={() => { setDraft(null); setSaveLayerError(null) }}
                  saving={savingLayer}
                  error={saveLayerError}
                />
              ) : draft && (
                <LayerEditor
                  savedName={layers.find((l) => l.slug === draft.slug)?.name ?? draft.initial.name}
                  edit={draft.edit}
                  initial={draft.initial}
                  onChange={(edit) => setDraft((d) => (d ? { ...d, edit } : d))}
                  onSave={handleSaveLayer}
                  onCancel={() => { setDraft(null); setSaveLayerError(null) }}
                  saving={savingLayer}
                  error={saveLayerError}
                  iconLocked={!!(layers.find((l) => l.slug === draft.slug)?.visualConfig as any)?.rules?.length}
                  hiddenOnMap={!isLayerOn(draft.slug, visibleLayers)}
                  recorteAllowed={(() => { const l = layers.find((x) => x.slug === draft.slug); return !!l && canBeRecorte(l.schemaConfig as any, draft.edit.style.shape) })()}
                />
              )
            }
            options={panelOptions}
            activeLayers={panelActiveLayers}
            onLayerToggle={handleLayerToggle}
            onHideAll={() => handleToggleAll(false)}
            onGroupToggle={handleGroupToggle}
            counts={layerCounts}
            kinds={layerKinds}
            recorteName={recortes.find((r) => r.slug === activeRecorte)?.name ?? null}
            filterNotes={filterNotes}
            status={layerStatus}
            onRetry={handleRetryLayer}
            loading={loadingLayers}
          />
        </DockPanelButton>
        <DockPanelButton id="filters" icon={LucideIcons.SlidersHorizontal} label="Filtros" motion="slide" badge={activeFilterCount(dateFilter.startDate, dateFilter.endDate, areaFilter, activeRecorte)}>
          <FiltersPanel
            startDate={dateFilter.startDate}
            endDate={dateFilter.endDate}
            onDateChange={handleDateChange}
            area={areaFilter}
            onAreaChange={handleAreaChange}
            dateAffects={dateAffects}
            areaAffects={areaAffects}
            recortes={recortes}
            recorte={activeRecorte}
            onRecorteChange={handleRecorteChange}
            canSetUpRecorte={isSuperadmin}
          />
        </DockPanelButton>
        <DockPanelButton id="explore" icon={LucideIcons.Search} label="Explorar" motion="grow" side>
          <ExplorePanel
            key={regiaoId ?? 'padrao'}
            regiaoId={regiaoId}
            regionName={regionBounds?.nome ?? undefined}
            actionVisualConfig={layers.find((l) => l.slug === 'acoes')?.visualConfig}
            selection={exploreSelection}
            onSelect={selectExplore}
            onFocus={focusExplore}
            canEdit={canEdit}
            isSuperadmin={isSuperadmin}
            onNotice={setNotice}
            getBounds={getExploreBounds}
            onDossie={(selection) => {
              setSelectedAcao(selection.kind === 'acoes' ? { id: selection.id } : null)
              openModal('', <FeatureDetails layerType={selection.kind} properties={{ id: selection.id }} />)
            }}
          />
        </DockPanelButton>
        <DockPanelButton id="situacao" icon={LucideIcons.Activity} label="Situação" motion="rise" side wide>
          <SituacaoPanel
            open={dockOpen === 'situacao'}
            alvo={situacaoAlvo}
            onAlvo={setSituacaoAlvo}
            regiaoId={regiaoId}
            onMostrar={mostrarSituacao}
            recorte={situacaoRecorte}
            onSairDoRecorte={sairDoRecorte}
            onVerDadosDaArea={verDadosDoRecorte}
          />
        </DockPanelButton>
        <DockDivider />
        <ToolMenu
          icon={LucideIcons.Ruler}
          label="Medir"
          motion="tilt"
          tools={[{ id: 'measure-distance', icon: LucideIcons.Ruler }, { id: 'measure-area', icon: LucideIcons.SquareDashed }]}
          active={activeTool === 'measure-distance' || activeTool === 'measure-area' ? activeTool : null}
          onSelect={selectTool}
        />
        <ToolMenu
          icon={LucideIcons.Crosshair}
          label="Consultar"
          motion="spin"
          tools={[{ id: 'coords', icon: LucideIcons.Crosshair }, { id: 'property', icon: LucideIcons.Info }]}
          active={activeTool === 'coords' || activeTool === 'property' ? activeTool : null}
          onSelect={selectTool}
        />
        <DockDivider />
        <GerarMapaButton onOpen={openGerarMapa} />
      </MapDock>

      <UserAvatarMenu onRegionChanged={handleRegionChanged} />

      {gerarMapa && <GerarMapa session={gerarMapa} onClose={() => setGerarMapa(null)} />}

      {/* Aviso (salvou, desfazer): no alto e ao centro, com contador (DESIGN.md 12) */}
      <div className="pointer-events-none absolute inset-x-3 top-4 z-[2000] flex justify-center">
        <Notice notice={notice} onClose={() => setNotice(null)} />
      </div>

      {/* Excluir camada: a pergunta e o arrasto, antes do aviso com desfazer (13.1) */}
      <DeleteLayerDialog target={deleting} onCancel={() => setDeleting(null)} onConfirm={startDelete} />

      {/* Modal */}
      <Modal
        isOpen={modalData.isOpen}
        onClose={closeModal}
        showEdit={isAdmin && !!selectedAcao}
        onEdit={() => setIsEditOpen(true)}
      >
        {modalData.content}
      </Modal>

      <EditAcaoModal
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        acao={selectedAcao}
        onSave={async (data, files) => {
          const form = new FormData()
          Object.entries(data).forEach(([k, v]) => form.append(k, String(v)))
          files.forEach((f) => form.append('files', f))
          await fetch(`/api/acoes/${data.id}`, { method: 'PUT', body: form })
          // Invalidate 'acoes' cache so it re-fetches with updated data
          delete _cache.data['acoes']
          setLayerData((prev) => { const next = { ...prev }; delete next['acoes']; return next })
          fetchingRef.current.delete('acoes')
          setIsEditOpen(false)
          closeModal()
        }}
      />
    </div>
  )
}
