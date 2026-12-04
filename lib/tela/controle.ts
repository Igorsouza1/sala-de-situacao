/**
 * O controle da TV: o remoto do Fire TV e o teclado fazem a mesma coisa (pedido: "as setas pra passar ou voltar, e o OK do Fire TV
 * pausar"). → passa, ← volta, OK (ou espaço) pausa e continua. Os botões de mídia do remoto fazem o mesmo que as setas e o OK.
 */
export type Comando = "proximo" | "anterior" | "pausa"

/**
 * Algumas versões do Fire TV mandam só o código numérico da tecla, com `key` vazio ou "Unidentified": 23 é o OK do direcional
 * (DPAD_CENTER do Android), 179 o play/pause, 227 voltar rápido e 228 avançar rápido.
 */
const POR_CODIGO: Record<number, Comando> = { 23: "pausa", 179: "pausa", 227: "anterior", 228: "proximo" }

const POR_NOME: Record<string, Comando> = {
  ArrowRight: "proximo",
  MediaFastForward: "proximo",
  MediaTrackNext: "proximo",
  ArrowLeft: "anterior",
  MediaRewind: "anterior",
  MediaTrackPrevious: "anterior",
  Enter: "pausa",
  " ": "pausa",
  MediaPlayPause: "pausa",
}

/** o comando de uma tecla; null para as que a tela não usa (o "voltar" do remoto continua saindo do navegador) */
export function comandoDaTecla(e: { key: string; keyCode?: number }): Comando | null {
  const nome = POR_NOME[e.key]
  if (nome) return nome
  if (!e.key || e.key === "Unidentified") return (e.keyCode != null && POR_CODIGO[e.keyCode]) || null
  return null
}
