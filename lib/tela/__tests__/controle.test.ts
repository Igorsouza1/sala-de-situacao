import { comandoDaTecla } from "@/lib/tela/controle"

describe("o controle da TV", () => {
  it("setas passam e voltam; OK e espaço pausam", () => {
    expect(comandoDaTecla({ key: "ArrowRight" })).toBe("proximo")
    expect(comandoDaTecla({ key: "ArrowLeft" })).toBe("anterior")
    expect(comandoDaTecla({ key: "Enter", keyCode: 13 })).toBe("pausa")
    expect(comandoDaTecla({ key: " " })).toBe("pausa")
  })

  it("os botões de mídia do remoto fazem o mesmo", () => {
    expect(comandoDaTecla({ key: "MediaPlayPause" })).toBe("pausa")
    expect(comandoDaTecla({ key: "MediaFastForward" })).toBe("proximo")
    expect(comandoDaTecla({ key: "MediaRewind" })).toBe("anterior")
  })

  it("o Fire TV que manda só o código: OK do direcional, play/pause, voltar e avançar", () => {
    expect(comandoDaTecla({ key: "Unidentified", keyCode: 23 })).toBe("pausa")
    expect(comandoDaTecla({ key: "", keyCode: 179 })).toBe("pausa")
    expect(comandoDaTecla({ key: "Unidentified", keyCode: 227 })).toBe("anterior")
    expect(comandoDaTecla({ key: "Unidentified", keyCode: 228 })).toBe("proximo")
  })

  it("as outras teclas não fazem nada (uma letra com o mesmo código também não)", () => {
    expect(comandoDaTecla({ key: "ArrowUp" })).toBeNull()
    expect(comandoDaTecla({ key: "Escape", keyCode: 27 })).toBeNull()
    expect(comandoDaTecla({ key: "w", keyCode: 23 })).toBeNull()
    expect(comandoDaTecla({ key: "Unidentified", keyCode: 4 })).toBeNull()
  })
})
