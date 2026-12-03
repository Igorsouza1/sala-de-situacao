// Supabase Edge Function: tela-nuvens-sync (migration 0018)
// As nuvens do satélite GOES-East (NASA GIBS, de graça e sem chave) sobre o município de cada região: a função baixa os
// ladrilhos, desenha a imagem das nuvens com a chuva provável, guarda no Storage (bucket público tela-nuvens) e grava a leitura
// (onde chove) em monitoramento.tela_nuvens. A TV só mostra a imagem pronta: não baixa da NASA nem processa nada.
// Standalone (Deno) — não importa nada do app Next.js; o desenho e a leitura estão em ../_shared/tela-nuvens.ts (testados no app).
//
// Roda a cada 10 minutos (pg_cron). As imagens são de 20 em 20 minutos, as duas últimas horas (6 por região); cada volta faz as
// que faltam, da mais nova para a mais velha, enquanto couber no limite de CPU da função (2 s por execução: cada imagem gasta
// ~0,3 s). Uma imagem pronta nunca é refeita (o horário dela já passou e não muda). O que passou das duas horas sai do banco e
// do Storage.
//
// Env (Supabase secrets):
//   SUPABASE_DB_URL           — connection string Postgres
//   SUPABASE_URL              — dado pelo Supabase
//   SUPABASE_SERVICE_ROLE_KEY — dado pelo Supabase (para gravar no Storage)
//   CRON_SECRET               — bearer exigido no request (pg_cron envia)

import { serveCron, type Sql } from "../_shared/edge.ts";
import { lerPng, gravarPng } from "../_shared/png.ts";
import {
  ampliacao,
  areaDasNuvens,
  campoTemperatura,
  CORES_DO_PRODUTO,
  desenharNuvens,
  horariosDaJanela,
  lerNuvens,
  mascaraDoMunicipio,
  montarCampo,
  urlLadrilho,
  type Bbox,
  type Geometria,
} from "../_shared/tela-nuvens.ts";

const BUCKET = "tela-nuvens";
/** quanto de CPU a volta se permite gastar antes de deixar o resto para a próxima (o limite do Supabase é 2 s) */
const ORCAMENTO_MS = 1100;
/** o que passou disso sai: as duas horas da janela e uma folga para a TV que ainda está mostrando */
const GUARDA = "2 hours 40 minutes";
const TEMPO_LIMITE_MS = 15_000;

interface Regiao {
  id: number;
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
  lon: number;
  lat: number;
  contorno: Geometria | null;
}

serveCron("tela-nuvens-sync", ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"], async ({ sql, env }) => {
  const storage = `${env.SUPABASE_URL}/storage/v1/object`;
  const auth = { Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` };

  // a mesma área, o mesmo centro e o mesmo contorno que a TV desenha (lib/repositories/telaRepository.ts, lerAreaTela)
  const regioes = await sql<Regiao[]>`
    SELECT r.id, ST_XMin(a.g) AS xmin, ST_YMin(a.g) AS ymin, ST_XMax(a.g) AS xmax, ST_YMax(a.g) AS ymax,
      ST_X(ST_PointOnSurface(a.g)) AS lon, ST_Y(ST_PointOnSurface(a.g)) AS lat,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(a.g, 0.0003), 5)::json AS contorno
    FROM monitoramento.regioes r
    CROSS JOIN LATERAL (SELECT monitoramento.tela_area(r.id) AS g) a
    WHERE a.g IS NOT NULL AND NOT ST_IsEmpty(a.g)
    ORDER BY r.id
  `;

  const janela = horariosDaJanela(new Date());
  let gasto = 0;
  let feitas = 0;
  let semImagem = 0;
  let restam = 0;

  for (const reg of regioes) {
    // pronta é a que tem a leitura em dados (a gravada como texto, por um defeito da primeira versão, é refeita)
    const prontas = await sql<{ quando: Date }[]>`
      SELECT quando FROM monitoramento.tela_nuvens
      WHERE regiao_id = ${reg.id} AND quando >= ${janela[janela.length - 1].toISOString()} AND jsonb_typeof(leitura) = 'object'
    `;
    const tem = new Set(prontas.map((p) => new Date(p.quando).getTime()));
    const faltam = janela.filter((q) => !tem.has(q.getTime()));
    if (faltam.length === 0) continue;

    let t = performance.now();
    const bbox: Bbox = [Number(reg.xmin), Number(reg.ymin), Number(reg.xmax), Number(reg.ymax)];
    const centro: [number, number] = [Number(reg.lon), Number(reg.lat)];
    const area = areaDasNuvens(bbox);
    const f = ampliacao(area);
    const mascara = mascaraDoMunicipio(area, reg.contorno);
    gasto += performance.now() - t;

    for (const quando of faltam) {
      if (gasto > ORCAMENTO_MS) {
        restam++;
        continue;
      }
      // o primeiro ladrilho diz se o horário já foi publicado (404 é "ainda não"): não baixa os outros à toa
      const baixados: Uint8Array[] = [];
      let publicado = true;
      for (const [x, y] of area.ladrilhos) {
        const r = await fetch(urlLadrilho(quando, x, y), { signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
        if (r.status === 404 || r.status === 400) {
          await r.body?.cancel();
          publicado = false;
          break;
        }
        if (!r.ok) throw new Error(`GIBS respondeu ${r.status}`);
        baixados.push(new Uint8Array(await r.arrayBuffer()));
      }
      if (!publicado) {
        semImagem++;
        continue;
      }

      t = performance.now();
      const lidos = await Promise.all(baixados.map((b) => lerPng(b)));
      const porLadrilho = new Map(area.ladrilhos.map(([x, y], i) => [`${x}/${y}`, campoTemperatura(lidos[i].rgba)]));
      const campo = montarCampo(area, (x, y) => porLadrilho.get(`${x}/${y}`));
      if (!campo) {
        semImagem++;
        continue;
      }
      const png = await gravarPng(area.largura * f, area.altura * f, desenharNuvens(campo, area, f, CORES_DO_PRODUTO));
      const leitura = lerNuvens(campo, area, mascara, centro);
      gasto += performance.now() - t;

      // o horário vai no nome: a imagem nunca muda, e o navegador e a CDN guardam para sempre
      const caminho = `${reg.id}/${quando.toISOString().slice(0, 16).replace(":", "-")}.png`;
      const up = await fetch(`${storage}/${BUCKET}/${caminho}`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "image/png", "x-upsert": "true", "cache-control": "max-age=31536000, immutable" },
        body: png,
      });
      if (!up.ok) throw new Error(`Storage respondeu ${up.status}: ${await up.text()}`);
      await sql`
        INSERT INTO monitoramento.tela_nuvens (regiao_id, quando, url, caminho, cantos, leitura)
        VALUES (${reg.id}, ${quando.toISOString()}, ${`${storage}/public/${BUCKET}/${caminho}`}, ${caminho},
          ${sql.json(area.cantos)}, ${sql.json(leitura)})
        ON CONFLICT (regiao_id, quando) DO UPDATE SET url = EXCLUDED.url, caminho = EXCLUDED.caminho,
          cantos = EXCLUDED.cantos, leitura = EXCLUDED.leitura
      `;
      feitas++;
    }
  }

  const apagadas = await podar(sql, storage, auth);
  return { status: "ok", feitas, semImagem, restam, apagadas, cpuMs: Math.round(gasto) };
});

/** tira do banco e do Storage as imagens que passaram da janela */
async function podar(sql: Sql, storage: string, auth: Record<string, string>): Promise<number> {
  const velhas = await sql<{ caminho: string }[]>`
    DELETE FROM monitoramento.tela_nuvens WHERE quando < now() - ${GUARDA}::interval RETURNING caminho
  `;
  if (velhas.length === 0) return 0;
  const r = await fetch(`${storage}/${BUCKET}`, {
    method: "DELETE",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: velhas.map((v) => v.caminho) }),
  });
  // o arquivo que ficar para trás não aparece em lugar nenhum (o banco já não aponta para ele); só ocupa espaço
  if (!r.ok) console.error("tela-nuvens-sync: falha ao apagar do Storage", r.status, await r.text());
  return velhas.length;
}
