// A cor do clima, a mesma no mapa (o círculo da estação) e no painel (a amostra ao lado de cada temperatura): do leve ao cheio,
// sempre o mesmo vermelho (calor) ou o mesmo azul (chuva). A intensidade vem de lib/tela/boletim.ts (pura e testada).

/** quanto do vermelho (ou do azul) entra no círculo: o leve ainda é uma cor, nunca o branco */
export const MISTURA_LEVE = 18
/** a partir daqui a cor está cheia o bastante para o número branco ler melhor que o grafite */
const MISTURA_TEXTO_CLARO = 88

/** sem leitura, branco (o número vira traço) */
export function corDoClima(intensidade: number | null, cor: string): { fundo: string; textoClaro: boolean } {
  if (intensidade == null) return { fundo: "var(--color-card)", textoClaro: false }
  const p = Math.round(MISTURA_LEVE + (100 - MISTURA_LEVE) * intensidade)
  return { fundo: `color-mix(in srgb, ${cor} ${p}%, var(--color-card))`, textoClaro: p >= MISTURA_TEXTO_CLARO }
}
