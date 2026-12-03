// O nível dos rios da tela, pela telemetria pública da ANA (DadosHidrometeorologicos, sem chave): as contas, puras e sem
// dependência. Rodam na Edge Function tela-rios-sync (Deno) e no teste do app (Jest).

/** as estações da ANA que a tela acompanha: o Rio Miranda na estrada MT-738, em Bonito */
export const ESTACOES_RIO = ["66900000"] as const

export const ANA_TELEMETRIA = "https://telemetriaws1.ana.gov.br/ServiceANA.asmx/DadosHidrometeorologicos"

export interface LeituraRio {
  estacao: string
  /** ISO em UTC */
  leitura_em: string
  nivel_cm: number | null
  vazao_m3s: number | null
  chuva_mm: number | null
}

/** dd/MM/aaaa, o formato que a ANA pede */
export function dataDaAna(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
}

const numeroOuNulo = (t: string | undefined): number | null => {
  if (t == null) return null
  const v = Number(t.trim().replace(",", "."))
  return t.trim() !== "" && Number.isFinite(v) ? v : null
}

const campo = (bloco: string, nome: string): string | undefined => {
  const m = bloco.match(new RegExp(`<${nome}>([^<]*)</${nome}>`))
  return m?.[1]
}

/**
 * As leituras do XML da ANA. A hora vem no horário de Brasília (UTC−3, sem horário de verão desde 2019) e sem fuso: vira UTC.
 * Leitura sem nível, sem vazão e sem chuva (o sensor mandou vazio) não entra.
 */
export function leiturasDaAna(xml: string): LeituraRio[] {
  const out: LeituraRio[] = []
  for (const m of xml.matchAll(/<DadosHidrometereologicos\b[^>]*>([\s\S]*?)<\/DadosHidrometereologicos>/g)) {
    const bloco = m[1]
    const estacao = campo(bloco, "CodEstacao")?.trim()
    const hora = campo(bloco, "DataHora")?.trim()
    if (!estacao || !hora) continue
    const iso = hora.replace(" ", "T")
    const quando = new Date(`${iso}-03:00`)
    if (Number.isNaN(quando.getTime())) continue
    const l: LeituraRio = {
      estacao,
      leitura_em: quando.toISOString(),
      nivel_cm: numeroOuNulo(campo(bloco, "Nivel")),
      vazao_m3s: numeroOuNulo(campo(bloco, "Vazao")),
      chuva_mm: numeroOuNulo(campo(bloco, "Chuva")),
    }
    if (l.nivel_cm == null && l.vazao_m3s == null && l.chuva_mm == null) continue
    out.push(l)
  }
  return out
}
