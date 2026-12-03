// As nuvens na tela: a imagem e a leitura (onde chove) vêm prontas do Supabase (Edge Function tela-nuvens-sync, que baixa o
// satélite GOES da NASA e desenha; o cálculo está em supabase/functions/_shared/tela-nuvens.ts). Aqui só o que a TV diz com elas:
// a frase da cena da chuva e se a nuvem de fora vem chegando. Puro, para o teste.
import type { ClasseChuva, LeituraNuvens, Rumo } from "@/supabase/functions/_shared/tela-nuvens"

export type { ClasseChuva, LeituraNuvens, Rumo }

/** de quantos em quantos minutos são as imagens (o mesmo ESPACO_MIN da função; o teste confere) */
export const ESPACO_NUVENS_MIN = 20

/** quanto a nuvem de chuva precisa andar em uma hora para a tela dizer que vem vindo (ou que vai embora) */
const ANDOU_KM = 10

const RUMOS: Rumo[] = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"]

/** os rumos vizinhos (norte e nordeste) contam como o mesmo lado */
const mesmoLado = (a: Rumo, b: Rumo) => {
  const d = Math.abs(RUMOS.indexOf(a) - RUMOS.indexOf(b))
  return Math.min(d, 8 - d) <= 1
}

/**
 * A nuvem de chuva de fora está chegando ou indo embora? `leituras` vem da mais velha para a mais nova, uma a cada `passoMin`
 * minutos. Só vale a MESMA nuvem: anda-se para trás (até uma hora) enquanto ela continua do mesmo lado (com a imagem anterior, a
 * mais perto pode ser outra, do outro lado, e a conta diria "vindo" sem nada vir); precisa de pelo menos meia hora assim, e de ter
 * andado ANDOU_KM.
 */
export function tendencia(leituras: (LeituraNuvens | null | undefined)[], passoMin: number = ESPACO_NUVENS_MIN): "chegando" | "indo" | null {
  const agora = leituras[leituras.length - 1]?.fora
  if (!agora) return null
  const maxPassos = Math.floor(60 / passoMin)
  const minPassos = Math.ceil(30 / passoMin)
  let antes = agora
  let passos = 0
  for (let i = leituras.length - 2; i >= 0 && passos < maxPassos; i--) {
    const f = leituras[i]?.fora
    if (!f || !mesmoLado(f.rumo, agora.rumo)) break
    antes = f
    passos++
  }
  if (passos < minPassos) return null
  const andou = agora.distanciaKm - antes.distanciaKm
  if (andou <= -ANDOU_KM) return "chegando"
  if (andou >= ANDOU_KM) return "indo"
  return null
}

const PARA_O: Record<Rumo, string> = {
  norte: "ao norte",
  nordeste: "a nordeste",
  leste: "a leste",
  sudeste: "a sudeste",
  sul: "ao sul",
  sudoeste: "a sudoeste",
  oeste: "a oeste",
  noroeste: "a noroeste",
}

export type TomNuvens = "ok" | "atencao" | "crit"

/** o que o satélite diz, numa frase: chove no município (e onde)? senão, há nuvem de chuva por perto, e ela vem vindo? */
export function fraseDoSatelite(l: LeituraNuvens, vindo: "chegando" | "indo" | null = null): { tom: TomNuvens; frase: string } {
  if (l.dentro) {
    const onde = l.dentro.onde === "todo" ? "em boa parte do município" : l.dentro.onde === "meio" ? "no meio do município" : `no ${l.dentro.onde} do município`
    if (l.dentro.classe === "tempestade") return { tom: "crit", frase: `Nuvem de tempestade ${onde}` }
    if (l.dentro.classe === "forte") return { tom: "atencao", frase: `Chuva forte provável ${onde}` }
    return { tom: "ok", frase: `Chuva provável ${onde}` }
  }
  if (l.fora) {
    const lado = `${PARA_O[l.fora.rumo]} do município`
    const grave = l.fora.classe === "forte" || l.fora.classe === "tempestade"
    const oQue = l.fora.classe === "tempestade" ? "Nuvem de tempestade" : l.fora.classe === "forte" ? "Nuvem de chuva forte" : "Nuvem de chuva"
    const movimento = vindo === "chegando" ? ", vindo para cá" : vindo === "indo" ? ", indo embora" : ""
    return { tom: vindo === "chegando" && grave ? "atencao" : "ok", frase: `${oQue} ${lado}${movimento}` }
  }
  return { tom: "ok", frase: "Sem nuvem de chuva por perto" }
}
