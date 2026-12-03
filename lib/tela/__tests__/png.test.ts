import { gravarPng, lerPng } from "@/supabase/functions/_shared/png"

// O PNG da função das nuvens é feito à mão (a compressão nativa do runtime; as bibliotecas em JavaScript gastavam CPU demais).
// A ida e volta tem de devolver os mesmos pontos, e o arquivo tem de ser PNG de verdade.
describe("PNG das nuvens", () => {
  it("grava e lê de volta os mesmos pontos, com transparência", async () => {
    const largura = 37
    const altura = 23
    const rgba = new Uint8Array(largura * altura * 4)
    for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37 + (i >> 5) * 11) & 255
    const png = await gravarPng(largura, altura, rgba)
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const volta = await lerPng(png)
    expect(volta.largura).toBe(largura)
    expect(volta.altura).toBe(altura)
    expect(Buffer.from(volta.rgba).equals(Buffer.from(rgba))).toBe(true)
  })

  it("recusa o que não é PNG", async () => {
    await expect(lerPng(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).rejects.toThrow("não é PNG")
  })
})
