// PNG RGBA de 8 bits, ler e gravar, com a compressão nativa do runtime (DecompressionStream/CompressionStream "deflate" é o
// zlib que o PNG usa). As bibliotecas em JavaScript puro gastavam mais de meio segundo de CPU por imagem só no zlib, e a Edge
// Function tem 2 s de CPU por execução. Sem dependência: roda no Deno (Supabase) e no Node (teste).

async function inflar(dados: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([dados as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer())
}

async function comprimir(dados: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([dados as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer())
}

const ASSINATURA = [137, 80, 78, 71, 13, 10, 26, 10]

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** lê um PNG RGBA (cor tipo 6) ou RGB (tipo 2), 8 bits, sem entrelaçamento; devolve sempre RGBA */
export async function lerPng(bytes: Uint8Array): Promise<{ largura: number; altura: number; rgba: Uint8Array }> {
  for (let i = 0; i < 8; i++) if (bytes[i] !== ASSINATURA[i]) throw new Error("não é PNG")
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let largura = 0
  let altura = 0
  let canais = 0
  const partes: Uint8Array[] = []
  for (let p = 8; p < bytes.length; ) {
    const n = v.getUint32(p)
    const tipo = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7])
    const corpo = bytes.subarray(p + 8, p + 8 + n)
    if (tipo === "IHDR") {
      largura = v.getUint32(p + 8)
      altura = v.getUint32(p + 12)
      const profundidade = corpo[8]
      const cor = corpo[9]
      if (profundidade !== 8 || (cor !== 6 && cor !== 2) || corpo[12] !== 0) throw new Error(`PNG não suportado (profundidade ${profundidade}, cor ${cor}, entrelaçado ${corpo[12]})`)
      canais = cor === 6 ? 4 : 3
    } else if (tipo === "IDAT") partes.push(corpo)
    else if (tipo === "IEND") break
    p += 12 + n
  }
  const junto = new Uint8Array(partes.reduce((s, x) => s + x.length, 0))
  let o = 0
  for (const x of partes) {
    junto.set(x, o)
    o += x.length
  }
  const cru = await inflar(junto)
  const linha = largura * canais
  const px = new Uint8Array(linha * altura)
  for (let y = 0; y < altura; y++) {
    const filtro = cru[y * (linha + 1)]
    const de = y * (linha + 1) + 1
    const a = y * linha
    for (let x = 0; x < linha; x++) {
      const esq = x >= canais ? px[a + x - canais] : 0
      const cima = y > 0 ? px[a - linha + x] : 0
      const diag = y > 0 && x >= canais ? px[a - linha + x - canais] : 0
      const b = cru[de + x]
      px[a + x] = (filtro === 0 ? b : filtro === 1 ? b + esq : filtro === 2 ? b + cima : filtro === 3 ? b + ((esq + cima) >> 1) : b + paeth(esq, cima, diag)) & 255
    }
  }
  if (canais === 4) return { largura, altura, rgba: px }
  const rgba = new Uint8Array(largura * altura * 4)
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) {
    rgba[j] = px[i]
    rgba[j + 1] = px[i + 1]
    rgba[j + 2] = px[i + 2]
    rgba[j + 3] = 255
  }
  return { largura, altura, rgba }
}

const TABELA_CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pedaco(tipo: string, corpo: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + corpo.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, corpo.length)
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i)
  out.set(corpo, 8)
  v.setUint32(8 + corpo.length, crc(out.subarray(4, 8 + corpo.length)))
  return out
}

/** grava RGBA 8 bits em PNG; cada linha com o filtro "Sub", o que melhor comprime a nuvem (variação suave na horizontal) */
export async function gravarPng(largura: number, altura: number, rgba: ArrayLike<number>): Promise<Uint8Array> {
  const linha = largura * 4
  const cru = new Uint8Array((linha + 1) * altura)
  for (let y = 0; y < altura; y++) {
    const de = y * linha
    const para = y * (linha + 1)
    cru[para] = 1
    for (let x = 0; x < linha; x++) cru[para + 1 + x] = (rgba[de + x] - (x >= 4 ? rgba[de + x - 4] : 0)) & 255
  }
  const ihdr = new Uint8Array(13)
  const v = new DataView(ihdr.buffer)
  v.setUint32(0, largura)
  v.setUint32(4, altura)
  ihdr.set([8, 6, 0, 0, 0], 8)
  const partes = [new Uint8Array(ASSINATURA), pedaco("IHDR", ihdr), pedaco("IDAT", await comprimir(cru)), pedaco("IEND", new Uint8Array(0))]
  const out = new Uint8Array(partes.reduce((s, x) => s + x.length, 0))
  let o = 0
  for (const x of partes) {
    out.set(x, o)
    o += x.length
  }
  return out
}
