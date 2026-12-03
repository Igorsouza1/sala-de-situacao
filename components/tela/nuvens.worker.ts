// O worker das nuvens: baixa os ladrilhos do satélite de um horário, desenha a imagem das nuvens e lê onde está a chuva. Fica fora
// da linha principal para o mapa da TV não engasgar enquanto a imagem é feita (cada uma leva perto de 100 ms; a TV pode ser
// fraca). A lógica é toda de lib/tela/nuvens.ts (pura e testada); aqui só entra e sai.
import type { Geometry } from "geojson"
import {
  ampliacao,
  campoTemperatura,
  desenharNuvens,
  lerNuvens,
  mascaraDoMunicipio,
  montarCampo,
  urlLadrilho,
  type AreaNuvens,
  type CoresNuvens,
  type LeituraNuvens,
} from "@/lib/tela/nuvens"

export type PedidoNuvens =
  | { tipo: "preparar"; area: AreaNuvens; contorno: Geometry | null; centro: [number, number]; cores: CoresNuvens }
  | { tipo: "quadro"; id: number; quando: string }

export type RespostaNuvens =
  | { tipo: "quadro"; id: number; imagem: Blob; leitura: LeituraNuvens }
  /** a imagem desse horário ainda não foi publicada (ou nunca será) */
  | { tipo: "sem-imagem"; id: number }
  /** sem conexão, ou a NASA fora do ar: tenta de novo mais tarde */
  | { tipo: "falha"; id: number }

const escopo = self as unknown as {
  onmessage: ((e: MessageEvent<PedidoNuvens>) => void) | null
  postMessage: (m: RespostaNuvens) => void
}

let preparo: { area: AreaNuvens; mascara: Uint8Array; centro: [number, number]; cores: CoresNuvens; f: number } | null = null

// Os ladrilhos ficam no cache do navegador (Cache Storage): a imagem de um horário que já passou nunca muda, e a TV recarrega a
// página de 6 em 6 horas; sem isto, cada recarga baixaria as duas horas de novo. A NASA manda "no-store", então o cache comum do
// navegador não guarda: é este. O que passa de 3 horas sai.
const CACHE = "prisma-nuvens"
const GUARDA_MS = 3 * 3600_000

async function abrirCache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(CACHE)
  } catch {
    return null
  }
}

async function baixar(url: string): Promise<Response> {
  const cache = await abrirCache()
  const guardado = await cache?.match(url)
  if (guardado) return guardado
  const r = await fetch(url)
  if (r.ok && cache) await cache.put(url, r.clone()).catch(() => undefined)
  return r
}

/** tira do cache os ladrilhos de mais de 3 horas (o horário está no endereço) */
async function podarCache(): Promise<void> {
  const cache = await abrirCache()
  if (!cache) return
  const limite = Date.now() - GUARDA_MS
  for (const pedido of await cache.keys()) {
    const t = Date.parse(pedido.url.match(/\/default\/([^/]+)\//)?.[1] ?? "")
    if (!Number.isFinite(t) || t < limite) await cache.delete(pedido)
  }
}

/** o ladrilho em temperatura; null quando a imagem desse horário não existe */
async function ladrilho(quando: Date, x: number, y: number): Promise<Float32Array | null> {
  const r = await baixar(urlLadrilho(quando, x, y))
  // a GIBS responde 404 (às vezes 400) para o horário que ainda não chegou
  if (r.status === 404 || r.status === 400) return null
  if (!r.ok) throw new Error(`GIBS respondeu ${r.status}`)
  // as cores têm de chegar intactas: são elas que dizem a temperatura
  const bitmap = await createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" })
  const tela = new OffscreenCanvas(256, 256)
  const ctx = tela.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("sem contexto 2d no worker")
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return campoTemperatura(ctx.getImageData(0, 0, 256, 256).data)
}

async function quadro(id: number, quando: Date): Promise<RespostaNuvens> {
  if (!preparo) return { tipo: "falha", id }
  const { area, mascara, centro, cores, f } = preparo
  try {
    const lidos = await Promise.all(area.ladrilhos.map(([x, y]) => ladrilho(quando, x, y)))
    if (lidos.some((l) => l == null)) return { tipo: "sem-imagem", id }
    const porLadrilho = new Map(area.ladrilhos.map(([x, y], i) => [`${x}/${y}`, lidos[i]]))
    const campo = montarCampo(area, (x, y) => porLadrilho.get(`${x}/${y}`))
    if (!campo) return { tipo: "sem-imagem", id }
    const w = area.largura * f
    const h = area.altura * f
    const tela = new OffscreenCanvas(w, h)
    const ctx = tela.getContext("2d")
    if (!ctx) throw new Error("sem contexto 2d no worker")
    ctx.putImageData(new ImageData(desenharNuvens(campo, area, f, cores) as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
    // webp com transparência: perto de um décimo do png, e a nuvem não perde nada que se veja
    const imagem = await tela.convertToBlob({ type: "image/webp", quality: 0.9 })
    return { tipo: "quadro", id, imagem, leitura: lerNuvens(campo, area, mascara, centro) }
  } catch (error) {
    console.error("Nuvens: falha ao montar a imagem de", quando.toISOString(), error)
    return { tipo: "falha", id }
  }
}

escopo.onmessage = (e) => {
  const p = e.data
  if (p.tipo === "preparar") {
    // o que vale para todas as imagens é calculado uma vez: quais pontos são do município, de quanto ampliar
    preparo = { area: p.area, mascara: mascaraDoMunicipio(p.area, p.contorno), centro: p.centro, cores: p.cores, f: ampliacao(p.area) }
    void podarCache()
    return
  }
  quadro(p.id, new Date(p.quando)).then((r) => escopo.postMessage(r))
}
