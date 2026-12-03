// As estações de tempo do município, pelo Weather Underground (estações pessoais, PWS): a chuva MEDIDA nas 24 horas, a temperatura
// e o vento da última leitura. Nada é salvo no banco.
//
// A COTA manda (correção: "só temos 1500 por mês e ainda vou colocar mais estações"). Cada estação custa UM pedido por leitura (o
// histórico por hora traz tudo: a chuva de cada hora, a temperatura, o vento), e o intervalo entre leituras sai da cota dividida
// pelo número de estações (intervaloDeLeitura): mais estações, leituras mais espaçadas, o mesmo gasto no mês. A lista de estações
// perto da cidade custa dois pedidos e é refeita uma vez por semana. As respostas ficam no cache de dados do Next (o mesmo para
// todas as TVs e todas as instâncias do servidor), não na memória de uma instância, que some a cada partida a frio.
// O "está chovendo agora?" não depende daqui: quem responde é o satélite (lib/tela/nuvens.ts); a estação confirma quando a
// leitura dela é recente. A chave fica só no servidor (WU_API_KEY); WU_COTA_MES muda a cota (padrão 1500).
// As partes puras (a conta das 24 horas, o intervalo) são exportadas para o teste; as contas de lugar ficam em ./geo. A estação não
// tem nome na tela (DESIGN.md C41): o lugar dela é o círculo no mapa.
import type { Geometry } from "geojson"
import type { EstacaoClima } from "./boletim"
import { distanciaKm, pontoDentro } from "./geo"

const API = "https://api.weather.com"
const TEMPO_LIMITE_MS = 8000
/** a lista das estações perto da cidade muda pouco: uma vez por semana */
const LISTA_VALE_S = 7 * 24 * 3600
/** a cota de pedidos por mês da chave do Weather Underground */
export const COTA_MES_PADRAO = 1500
/** quanto da cota a tela se permite: o resto fica para a lista semanal, para testes e para imprevistos */
const USO_DA_COTA = 0.8
/** a estação cuja última leitura é mais velha que o intervalo mais isso está desligada: não aparece */
const FOLGA_DESLIGADA_MS = 3 * 3600_000

// ── Partes puras ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface HoraWU {
  obsTimeUtc: string
  /** de onde o vento vem, em média na hora (0 = norte) */
  winddirAvg?: number | null
  metric: {
    precipTotal: number | null
    tempHigh: number | null
    tempLow: number | null
    tempAvg?: number | null
    windspeedAvg?: number | null
    /** a maior intensidade da chuva na hora, mm/h */
    precipRate?: number | null
  }
}

/**
 * De quanto em quanto tempo cada estação é lida para caber na cota do mês: estações × leituras no mês ≤ 80% da cota. De meia em
 * meia hora, nunca menos de uma hora. Com 1500 por mês: 3 estações, de 2 em 2 horas; 6 estações, de 4 em 4.
 */
export function intervaloDeLeitura(estacoes: number, cotaMes: number = COTA_MES_PADRAO): number {
  const leiturasNoMes = (cotaMes * USO_DA_COTA) / Math.max(1, estacoes)
  const horas = Math.max(1, (30 * 24) / leiturasNoMes)
  return (Math.ceil(horas * 2) / 2) * 3600_000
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

// ── Busca ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** o pedido ao Weather Underground, guardado no cache de dados do Next por `valeS` segundos (vencido, o próximo pedido da TV
 * recebe o guardado e o Next busca o novo por trás: um pedido por intervalo, quantas TVs e instâncias houver) */
async function pegar<T>(caminho: string, chave: string, valeS: number): Promise<T | null> {
  const r = await fetch(`${API}${caminho}${caminho.includes("?") ? "&" : "?"}format=json&apiKey=${chave}`, {
    signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    next: { revalidate: valeS },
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
interface Horas {
  observations: HoraWU[]
}

/** a cota do mês, da variável WU_COTA_MES (padrão 1500) */
function cotaDoMes(): number {
  const v = Number(process.env.WU_COTA_MES)
  return Number.isFinite(v) && v > 0 ? v : COTA_MES_PADRAO
}

/**
 * As estações de tempo dentro do município, com a chuva das 24 horas e a temperatura e o vento da última hora. Sem chave, devolve
 * lista vazia (a tela usa a estimativa do modelo do tempo). Estação desligada ou fora do município fica de fora.
 */
export async function buscarClima(centro: [number, number], contorno: Geometry | null): Promise<EstacaoClima[]> {
  const chave = process.env.WU_API_KEY
  if (!chave) return []

  const geo = `${centro[1].toFixed(4)},${centro[0].toFixed(4)}`
  // a sede: o ponto da cidade que o próprio Weather Underground usa para o lugar
  const lugar = await pegar<Ponto>(`/v3/location/point?geocode=${geo}&language=pt-BR`, chave, LISTA_VALE_S).catch(() => null)
  const sede: [number, number] | null = lugar ? [lugar.location.longitude, lugar.location.latitude] : null
  const perto = await pegar<Perto>(`/v3/location/near?geocode=${sede ? `${sede[1]},${sede[0]}` : geo}&product=pws`, chave, LISTA_VALE_S)
  const candidatas = (perto?.location.stationId ?? [])
    .map((id, i) => ({ id, ponto: [perto!.location.longitude[i], perto!.location.latitude[i]] as [number, number] }))
    .filter((c) => pontoDentro(c.ponto, contorno))

  // toda estação do município conta na cota, a desligada também (o pedido é feito para saber que ela está desligada)
  const intervalo = intervaloDeLeitura(candidatas.length, cotaDoMes())
  const agora = Date.now()
  const lidas = await Promise.all(
    candidatas.map(async (c): Promise<EstacaoClima | null> => {
      const horas = await pegar<Horas>(`/v2/pws/observations/hourly/7day?stationId=${c.id}&units=m&numericPrecision=decimal`, chave, intervalo / 1000)
        .catch((error) => {
          console.error(`Weather Underground: falha ao ler a estação ${c.id}:`, error)
          return null
        })
      const h = [...(horas?.observations ?? [])].sort((a, b) => a.obsTimeUtc.localeCompare(b.obsTimeUtc))
      const ultima = h[h.length - 1]
      if (!ultima) return null
      const leitura = new Date(ultima.obsTimeUtc)
      if (agora - leitura.getTime() > intervalo + FOLGA_DESLIGADA_MS) return null
      // as 24 horas são as que terminam na última leitura: entre uma leitura e outra a janela não anda sozinha e não "perde" a
      // chuva que ainda não foi lida
      const { tMax, tMin } = extremosDas24h(h, leitura)
      return {
        id: c.id,
        ponto: c.ponto,
        temperatura: ultima.metric?.tempAvg ?? null,
        tMax24h: tMax,
        tMin24h: tMin,
        chuva24h: chuvaDas24h(h, leitura),
        chuvaAgora: ultima.metric?.precipRate ?? null,
        ventoDe: ultima.winddirAvg ?? null,
        ventoKmh: ultima.metric?.windspeedAvg ?? null,
        leituraEm: ultima.obsTimeUtc,
      }
    }),
  )
  // a da cidade primeiro, depois da mais perto para a mais longe
  return lidas
    .filter((e): e is EstacaoClima => e != null)
    .sort((a, b) => (sede ? distanciaKm(sede, a.ponto) - distanciaKm(sede, b.ponto) : 0))
}
