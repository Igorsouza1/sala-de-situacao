// As estações de tempo do município, pelo Weather Underground (estações pessoais, PWS): temperatura agora e chuva MEDIDA nas
// últimas 24 horas. Nada é salvo: a resposta fica em memória por uma hora (a TV busca de 10 em 10 minutos, o Weather Underground é
// chamado no máximo uma vez por hora por município). A chave fica só no servidor (WU_API_KEY).
// As partes puras (a conta das 24 horas, o nome da estação, o ponto dentro do município) são exportadas para o teste.
import type { Geometry, Position } from "geojson"
import type { EstacaoClima } from "./boletim"

const API = "https://api.weather.com"
const TEMPO_LIMITE_MS = 8000
const VALIDADE_MS = 60 * 60_000
/** leitura mais velha que isso é estação desligada: não aparece */
const LEITURA_MAX_MS = 3 * 3600_000
/** a estação a menos disso da sede é "a da cidade" */
const RAIO_CIDADE_KM = 3

// ── Partes puras ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface HoraWU {
  obsTimeUtc: string
  metric: { precipTotal: number | null; tempHigh: number | null; tempLow: number | null }
}

/**
 * Chuva medida nas últimas 24 horas. O Weather Underground dá o acumulado do dia (zera à meia-noite local) no fim de cada hora; a
 * chuva de cada hora é a diferença para a hora anterior (no começo do dia, o próprio acumulado). Soma as horas que terminaram
 * dentro da janela (agora − 24 h, agora].
 */
export function chuvaDas24h(horas: HoraWU[], agora: Date): number | null {
  const desde = agora.getTime() - 24 * 3600_000
  const ordenadas = [...horas].filter((h) => h.metric?.precipTotal != null).sort((a, b) => a.obsTimeUtc.localeCompare(b.obsTimeUtc))
  if (ordenadas.length === 0) return null
  let soma = 0
  let algumaNaJanela = false
  for (let i = 0; i < ordenadas.length; i++) {
    const t = new Date(ordenadas[i].obsTimeUtc).getTime()
    const total = ordenadas[i].metric.precipTotal as number
    const anterior = i > 0 ? (ordenadas[i - 1].metric.precipTotal as number) : 0
    // o acumulado caiu: virou o dia e zerou, então a hora vale o acumulado novo
    const daHora = total >= anterior ? total - anterior : total
    if (t > desde && t <= agora.getTime()) {
      soma += daHora
      algumaNaJanela = true
    }
  }
  return algumaNaJanela ? Math.round(soma * 10) / 10 : null
}

/** máxima e mínima das horas dentro das últimas 24 horas */
export function extremosDas24h(horas: HoraWU[], agora: Date): { tMax: number | null; tMin: number | null } {
  const desde = agora.getTime() - 24 * 3600_000
  const janela = horas.filter((h) => {
    const t = new Date(h.obsTimeUtc).getTime()
    return t > desde && t <= agora.getTime()
  })
  const altas = janela.map((h) => h.metric.tempHigh).filter((v): v is number => v != null)
  const baixas = janela.map((h) => h.metric.tempLow).filter((v): v is number => v != null)
  return { tMax: altas.length ? Math.max(...altas) : null, tMin: baixas.length ? Math.min(...baixas) : null }
}

const RAD = Math.PI / 180
export function distanciaKm(a: [number, number], b: [number, number]): number {
  const dLat = (b[1] - a[1]) * RAD
  const dLon = (b[0] - a[0]) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

const RUMOS = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"] as const

/** o nome que a pessoa entende: "Na cidade" ou "17 km ao norte da cidade" (o código da estação não diz nada a ninguém) */
export function nomeDaEstacao(ponto: [number, number], sede: [number, number] | null): { nome: string; curto: string } {
  if (!sede) return { nome: "Estação do tempo", curto: "Estação" }
  const km = distanciaKm(sede, ponto)
  if (km < RAIO_CIDADE_KM) return { nome: "Na cidade", curto: "Cidade" }
  const y = Math.sin((ponto[0] - sede[0]) * RAD) * Math.cos(ponto[1] * RAD)
  const x = Math.cos(sede[1] * RAD) * Math.sin(ponto[1] * RAD) - Math.sin(sede[1] * RAD) * Math.cos(ponto[1] * RAD) * Math.cos((ponto[0] - sede[0]) * RAD)
  const graus = (Math.atan2(y, x) / RAD + 360) % 360
  const rumo = RUMOS[Math.round(graus / 45) % 8]
  const artigo = rumo === "norte" || rumo === "sul" ? "ao" : "a"
  const n = Math.round(km)
  // o curto não leva o rumo: "16 km N" era lido como direção do vento (o vento tem a sua própria seta)
  return { nome: `${n} km ${artigo} ${rumo} da cidade`, curto: `A ${n} km` }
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

// ── Busca ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

async function pegar<T>(caminho: string, chave: string): Promise<T | null> {
  const r = await fetch(`${API}${caminho}${caminho.includes("?") ? "&" : "?"}format=json&apiKey=${chave}`, {
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    cache: "no-store",
  })
  // 204: a estação existe mas não mandou leitura (desligada)
  if (r.status === 204) return null
  if (!r.ok) throw new Error(`Weather Underground respondeu ${r.status}`)
  return (await r.json()) as T
}

interface Perto {
  location: { stationId: string[]; latitude: number[]; longitude: number[]; qcStatus?: number[] }
}
interface Ponto {
  location: { latitude: number; longitude: number }
}
interface Atual {
  /** winddir: de onde o vento vem, em graus (0 = norte) */
  observations: { obsTimeUtc: string; lat: number; lon: number; winddir: number | null; metric: { temp: number | null; windSpeed: number | null } }[]
}
interface Horas {
  observations: HoraWU[]
}

const memoria = new Map<string, { em: number; estacoes: EstacaoClima[] }>()

/**
 * As estações de tempo dentro do município, com a temperatura agora e a chuva das últimas 24 horas. Sem chave, devolve lista
 * vazia (a tela usa a estimativa do modelo do tempo). Estação desligada ou fora do município fica de fora.
 */
export async function buscarClima(centro: [number, number], contorno: Geometry | null, chaveMemoria: string): Promise<EstacaoClima[]> {
  const chave = process.env.WU_API_KEY
  if (!chave) return []
  const guardado = memoria.get(chaveMemoria)
  if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.estacoes

  const geo = `${centro[1].toFixed(4)},${centro[0].toFixed(4)}`
  // a sede: o ponto da cidade que o próprio Weather Underground usa para o lugar
  const lugar = await pegar<Ponto>(`/v3/location/point?geocode=${geo}&language=pt-BR`, chave).catch(() => null)
  const sede: [number, number] | null = lugar ? [lugar.location.longitude, lugar.location.latitude] : null
  const perto = await pegar<Perto>(`/v3/location/near?geocode=${sede ? `${sede[1]},${sede[0]}` : geo}&product=pws`, chave)
  const candidatas = (perto?.location.stationId ?? [])
    .map((id, i) => ({ id, ponto: [perto!.location.longitude[i], perto!.location.latitude[i]] as [number, number] }))
    .filter((c) => pontoDentro(c.ponto, contorno))

  const agora = new Date()
  const lidas = await Promise.all(
    candidatas.map(async (c): Promise<EstacaoClima | null> => {
      const [atual, horas] = await Promise.all([
        pegar<Atual>(`/v2/pws/observations/current?stationId=${c.id}&units=m&numericPrecision=decimal`, chave).catch(() => null),
        pegar<Horas>(`/v2/pws/observations/hourly/7day?stationId=${c.id}&units=m&numericPrecision=decimal`, chave).catch(() => null),
      ])
      const obs = atual?.observations?.[0]
      if (!obs || agora.getTime() - new Date(obs.obsTimeUtc).getTime() > LEITURA_MAX_MS) return null
      const h = horas?.observations ?? []
      const { tMax, tMin } = extremosDas24h(h, agora)
      return {
        id: c.id,
        ...nomeDaEstacao(c.ponto, sede),
        ponto: c.ponto,
        temperatura: obs.metric?.temp ?? null,
        tMax24h: tMax,
        tMin24h: tMin,
        chuva24h: chuvaDas24h(h, agora),
        ventoDe: obs.winddir ?? null,
        ventoKmh: obs.metric?.windSpeed ?? null,
        leituraEm: obs.obsTimeUtc,
      }
    }),
  )
  // a da cidade primeiro, depois da mais perto para a mais longe
  const estacoes = lidas
    .filter((e): e is EstacaoClima => e != null)
    .sort((a, b) => (sede ? distanciaKm(sede, a.ponto) - distanciaKm(sede, b.ponto) : 0))
  memoria.set(chaveMemoria, { em: Date.now(), estacoes })
  return estacoes
}
