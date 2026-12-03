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

/** Puro, para o teste: soma a chuva das horas que terminaram nas últimas 24 horas, monta as próximas horas e os dias. */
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
  const d = r.daily
  const dias: DiaPrevisao[] = d?.time?.map((data, i) => ({
    data,
    chuvaMm: d.precipitation_sum[i] ?? 0,
    probabilidade: d.precipitation_probability_max?.[i] ?? null,
    tMax: d.temperature_2m_max?.[i] ?? null,
    tMin: d.temperature_2m_min?.[i] ?? null,
  })) ?? []
  return { chuva24h, dias, horas }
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
