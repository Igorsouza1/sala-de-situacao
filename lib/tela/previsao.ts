// A chuva das últimas 24 horas e a previsão dos próximos dias, para a tela. Fonte: Open-Meteo (gratuito, sem chave). A chuva
// passada é a do modelo do tempo, não de pluviômetro: a tela diz isso na fonte. Quando a telemetria da ANA chegar ao banco, ela
// passa a responder a chuva medida e esta fica só com a previsão.
import type { DiaPrevisao, HoraPrevisao, PrevisaoTela } from "./boletim"

const URL_BASE = "https://api.open-meteo.com/v1/forecast"
const FUSO = "America/Campo_Grande"
/** a previsão muda pouco em minutos (o modelo roda de hora em hora): o servidor busca no máximo a cada 30 */
const VALIDADE_S = 30 * 60

interface RespostaOpenMeteo {
  utc_offset_seconds: number
  hourly?: { time: string[]; precipitation: (number | null)[]; precipitation_probability?: (number | null)[] }
  daily?: {
    time: string[]
    precipitation_sum: (number | null)[]
    precipitation_probability_max?: (number | null)[]
    temperature_2m_max?: (number | null)[]
    temperature_2m_min?: (number | null)[]
  }
}

/**
 * Puro, para o teste: soma a chuva das horas que terminaram nas últimas 24 horas, monta as próximas horas e os dias.
 *
 * O dia de HOJE é só o que falta dele, até a meia-noite (correção: a tela dizia "choveu 1 mm" e, logo embaixo, "Hoje 15 mm": o
 * modelo soma o dia inteiro, inclusive as horas que já passaram, e às 22h a pessoa lia uma previsão de chuva que não veio). O que
 * já caiu hoje é respondido pela medida das estações; a previsão fala só do que ainda pode vir.
 */
export function lerResposta(r: RespostaOpenMeteo, agora: Date): PrevisaoTela {
  const offset = (r.utc_offset_seconds ?? 0) * 1000
  let chuva24h: number | null = null
  const horas: HoraPrevisao[] = []
  if (r.hourly?.time?.length) {
    const fim = agora.getTime()
    const inicio = fim - 24 * 3600_000
    let soma = 0
    let contadas = 0
    r.hourly.time.forEach((t, i) => {
      // a hora vem no fuso local, sem o sufixo; a chuva de "14:00" é a que caiu entre 13h e 14h
      const instante = Date.parse(`${t}:00Z`) - offset
      const v = r.hourly!.precipitation[i]
      if (instante > inicio && instante <= fim && v != null) {
        soma += v
        contadas++
      }
      // a hora que ainda não terminou é a de agora ou uma que vem; guarda quando ela COMEÇA, na hora local
      if (instante > fim && horas.length < 24) {
        horas.push({
          inicio: new Date(instante - 3600_000 + offset).toISOString().slice(0, 16),
          chuvaMm: v ?? 0,
          probabilidade: r.hourly!.precipitation_probability?.[i] ?? null,
        })
      }
    })
    chuva24h = contadas > 0 ? Math.round(soma * 10) / 10 : null
  }
  const resto = restoDeHoje(r, agora)
  const d = r.daily
  const dias: DiaPrevisao[] = d?.time?.map((data, i) => ({
    data,
    chuvaMm: resto && data === resto.data ? resto.chuvaMm : d.precipitation_sum[i] ?? 0,
    probabilidade: resto && data === resto.data ? resto.probabilidade ?? d.precipitation_probability_max?.[i] ?? null : d.precipitation_probability_max?.[i] ?? null,
    tMax: d.temperature_2m_max?.[i] ?? null,
    tMin: d.temperature_2m_min?.[i] ?? null,
  })) ?? []
  return { chuva24h, dias, horas }
}

/**
 * A chuva prevista para o resto de hoje: as horas que ainda não terminaram, até a meia-noite local (a hora que está correndo
 * entra inteira). Sem a previsão por hora, null: o dia fica com o total do modelo.
 */
function restoDeHoje(r: RespostaOpenMeteo, agora: Date): { data: string; chuvaMm: number; probabilidade: number | null } | null {
  if (!r.hourly?.time?.length) return null
  const offset = (r.utc_offset_seconds ?? 0) * 1000
  const fim = agora.getTime()
  const data = new Date(fim + offset).toISOString().slice(0, 10)
  const meiaNoite = Date.parse(`${data}T00:00:00Z`) - offset + 24 * 3600_000
  let soma = 0
  let contadas = 0
  let chance: number | null = null
  r.hourly.time.forEach((t, i) => {
    // como acima: "14:00" é a chuva que cai entre 13h e 14h, e termina às 14h
    const instante = Date.parse(`${t}:00Z`) - offset
    if (instante <= fim || instante > meiaNoite) return
    soma += r.hourly!.precipitation[i] ?? 0
    contadas++
    const p = r.hourly!.precipitation_probability?.[i]
    if (p != null) chance = Math.max(chance ?? 0, p)
  })
  if (contadas === 0) return null
  return { data, chuvaMm: Math.round(soma * 10) / 10, probabilidade: chance }
}

// a resposta crua fica no cache de dados do Next (o mesmo para todas as instâncias do servidor); a soma das últimas 24 horas e as
// próximas horas são refeitas a cada pedido, porque andam com o relógio
export async function buscarPrevisao(lon: number, lat: number, agora: Date = new Date()): Promise<PrevisaoTela> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: "precipitation,precipitation_probability",
    daily: "precipitation_sum,precipitation_probability_max,temperature_2m_max,temperature_2m_min",
    past_days: "1",
    forecast_days: "5",
    timezone: FUSO,
  })
  const res = await fetch(`${URL_BASE}?${params}`, { next: { revalidate: VALIDADE_S }, signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Open-Meteo respondeu ${res.status}`)
  const bruto = (await res.json()) as RespostaOpenMeteo
  return lerResposta(bruto, agora)
}
