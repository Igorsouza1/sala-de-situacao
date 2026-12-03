// O MapLibre e o worker das nuvens não leem var() nem color-mix(): a cor do token é pintada num pixel e lida de volta.

/** a cor CSS (token, color-mix) em [r, g, b] */
export function rgbDaCor(css: string): [number, number, number] {
  const tela = document.createElement("canvas")
  tela.width = tela.height = 1
  const ctx = tela.getContext("2d")
  if (!ctx) return [0, 0, 0]
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}

/** o valor de um token do tema (ex.: "--color-water") em [r, g, b] */
export function rgbDoToken(nome: string): [number, number, number] {
  return rgbDaCor(getComputedStyle(document.documentElement).getPropertyValue(nome).trim())
}
