// Importa um levantamento de campo para as ações da tela (monitoramento.tela_acoes, migration 0023): o CSV das ações
// prioritárias e as fotos. Sobe cada foto para o bucket "acoes" (tela/<regiao>/<arquivo>) e grava a linha; o mesmo código
// importado de novo atualiza a linha e a foto, sem mexer em concluida_em (a ação feita continua fora da TV).
//
//   node scripts/importar-acoes-tela.mjs <pasta com acoes_prioritarias.csv e fotos/> [regiao_id=1] [--tirar "PR 04,MI 10"]
//
// --tirar: os pontos do levantamento que não são ação para o secretário (pedido: "o ponto de informação não servia de nada";
// "podemos só tirar as barreiras, nesse momento não cabe"). Não são importados e, se já estavam na tabela, saem dela. A ação de
// campo (monitoramento.acoes) e a foto no Storage ficam.
//
// Lê DATABASE_URL_PROD (ou DATABASE_URL), NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do .env.local.
// O CSV é o da planilha de campo: separado por ";", com as colunas prioridade, id, ponto, trilha, data_hora_MS (dd/mm/aaaa, hh:mm,
// hora de Mato Grosso do Sul), municipio ("Fora de ..." marca o ponto de fora do município, migration 0024), latitude, longitude
// (vírgula decimal), altitude_m, o_que_se_ve, por_que_importa, encaminhamento,
// observacao_mitigacao ("Mitigação funcionando: ..." ou "Mitigação incompleta: ...") e foto (caminho relativo à pasta).

import fs from "node:fs"
import path from "node:path"
import pg from "pg"

const argumentos = process.argv.slice(2)
const iTirar = argumentos.indexOf("--tirar")
const tirar = new Set(
  iTirar >= 0 ? (argumentos.splice(iTirar, 2)[1] ?? "").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean) : [],
)
const [pasta, regiaoArg] = argumentos
if (!pasta) {
  console.error('uso: node scripts/importar-acoes-tela.mjs <pasta> [regiao_id] [--tirar "PR 04,MI 10"]')
  process.exit(1)
}
const regiaoId = Number(regiaoArg ?? 1)

const env = { ...process.env }
for (const linha of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = linha.match(/^(\w+)=(.*)$/)
  if (m && env[m[1]] == null) env[m[1]] = m[2].replace(/^"|"$/g, "")
}
const banco = env.DATABASE_URL_PROD ?? env.DATABASE_URL
const supabase = env.NEXT_PUBLIC_SUPABASE_URL
const chave = env.SUPABASE_SERVICE_ROLE_KEY
if (!banco || !supabase || !chave) {
  console.error("faltam DATABASE_URL_PROD (ou DATABASE_URL), NEXT_PUBLIC_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY no .env.local")
  process.exit(1)
}

/** CSV separado por ";", com campos entre aspas (e "" dentro deles) */
function lerCsv(texto) {
  const linhas = []
  let campo = ""
  let linha = []
  let aspas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"'
        i++
      } else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === ";") {
      linha.push(campo)
      campo = ""
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++
      linha.push(campo)
      if (linha.some((x) => x.trim())) linhas.push(linha)
      linha = []
      campo = ""
    } else campo += c
  }
  if (campo || linha.length) {
    linha.push(campo)
    if (linha.some((x) => x.trim())) linhas.push(linha)
  }
  const [cabeca, ...resto] = linhas
  return resto.map((l) => Object.fromEntries(cabeca.map((k, i) => [k.trim(), (l[i] ?? "").trim()])))
}

const numero = (v) => (v ? Number(v.replace(",", ".")) : null)
const vazio = (v) => (v && v.trim() ? v.trim() : null)

/** "04/08/2026, 14:43" na hora de MS (UTC-4, sem horário de verão) */
function quando(v) {
  const m = v?.match(/(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})/)
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-04:00` : null
}

function mitigacao(v) {
  const m = v?.match(/^Mitiga[cç][aã]o\s+(funcionando|incompleta)\s*:\s*(.*)$/i)
  if (m) return { estado: m[1].toLowerCase(), texto: vazio(m[2]) }
  return { estado: null, texto: vazio(v) }
}

async function subirFoto(arquivo, codigo) {
  const nome = `tela/${regiaoId}/${path.basename(arquivo)}`
  const corpo = fs.readFileSync(arquivo)
  const r = await fetch(`${supabase}/storage/v1/object/acoes/${encodeURI(nome)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${chave}`, "Content-Type": "image/jpeg", "x-upsert": "true", "Cache-Control": "max-age=86400" },
    body: corpo,
  })
  if (!r.ok) throw new Error(`foto de ${codigo}: o Storage respondeu ${r.status} ${await r.text()}`)
  // a versão no endereço: a foto trocada com o mesmo nome não fica presa no cache da TV
  return `${supabase}/storage/v1/object/public/acoes/${encodeURI(nome)}?v=${Math.round(fs.statSync(arquivo).mtimeMs)}`
}

const csv = fs.readdirSync(pasta).find((f) => f.toLowerCase().endsWith(".csv"))
if (!csv) {
  console.error(`nenhum .csv em ${pasta}`)
  process.exit(1)
}
const acoes = lerCsv(fs.readFileSync(path.join(pasta, csv), "utf8").replace(/^﻿/, ""))

const db = new pg.Client({ connectionString: banco, ssl: { rejectUnauthorized: false } })
await db.connect()
let gravadas = 0
try {
  if (tirar.size) {
    const { rowCount } = await db.query(
      "DELETE FROM monitoramento.tela_acoes WHERE regiao_id = $1 AND upper(codigo) = ANY($2::text[])",
      [regiaoId, [...tirar]],
    )
    console.log(`tirados da tela: ${[...tirar].join(", ")} (${rowCount} estavam na tabela)`)
  }
  for (const a of acoes) {
    const codigo = a.id
    if (tirar.has(String(codigo).trim().toUpperCase())) continue
    const lat = numero(a.latitude)
    const lon = numero(a.longitude)
    if (!codigo || lat == null || lon == null) {
      console.warn("linha sem código ou sem ponto, ficou de fora:", a)
      continue
    }
    const foto = a.foto ? path.join(pasta, a.foto) : null
    const fotoUrl = foto && fs.existsSync(foto) ? await subirFoto(foto, codigo) : null
    if (foto && !fotoUrl) console.warn(`${codigo}: foto ${a.foto} não encontrada`)
    const m = mitigacao(a.observacao_mitigacao)
    // a ação de campo do mesmo lugar (a 10 m), quando já está no mapa principal
    const { rows } = await db.query(
      `SELECT id FROM monitoramento.acoes
       WHERE regiao_id = $1 AND geom IS NOT NULL
         AND ST_DWithin(ST_Force2D(geom)::geography, ST_SetSRID(ST_MakePoint($2, $3), 4674)::geography, 10)
       ORDER BY ST_Force2D(geom) <-> ST_SetSRID(ST_MakePoint($2, $3), 4674) LIMIT 1`,
      [regiaoId, lon, lat],
    )
    await db.query(
      `INSERT INTO monitoramento.tela_acoes (regiao_id, codigo, prioridade, titulo, trilha, o_que_se_ve, por_que_importa, proximo_passo,
         mitigacao, mitigacao_estado, foto_url, observado_em, altitude_m, geom, acao_id, fora_do_municipio)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, ST_SetSRID(ST_MakePoint($14, $15), 4674), $16, $17)
       ON CONFLICT (regiao_id, codigo) DO UPDATE SET
         prioridade = EXCLUDED.prioridade, titulo = EXCLUDED.titulo, trilha = EXCLUDED.trilha, o_que_se_ve = EXCLUDED.o_que_se_ve,
         por_que_importa = EXCLUDED.por_que_importa, proximo_passo = EXCLUDED.proximo_passo, mitigacao = EXCLUDED.mitigacao,
         mitigacao_estado = EXCLUDED.mitigacao_estado, foto_url = COALESCE(EXCLUDED.foto_url, monitoramento.tela_acoes.foto_url),
         observado_em = EXCLUDED.observado_em, altitude_m = EXCLUDED.altitude_m, geom = EXCLUDED.geom, acao_id = EXCLUDED.acao_id,
         fora_do_municipio = EXCLUDED.fora_do_municipio`,
      [
        regiaoId, codigo, /imediata/i.test(a.prioridade) ? "imediata" : "acompanhar", a.ponto || codigo, vazio(a.trilha),
        a.o_que_se_ve, vazio(a.por_que_importa), a.encaminhamento, m.texto, m.estado, fotoUrl, quando(a.data_hora_MS),
        numero(a.altitude_m), lon, lat, rows[0]?.id ?? null, /^\s*fora\b/i.test(a.municipio ?? ""),
      ],
    )
    gravadas++
    const fora = /^\s*fora\b/i.test(a.municipio ?? "") ? ", fora do município (não vai para a TV)" : ""
    console.log(`${codigo}: gravada${fotoUrl ? ", com foto" : ""}${rows[0] ? `, ligada à ação de campo ${rows[0].id}` : ""}${fora}`)
  }
} finally {
  await db.end()
}
console.log(`${gravadas} de ${acoes.length} ações gravadas na região ${regiaoId}${tirar.size ? ` (${tirar.size} tiradas de propósito)` : ""}`)
