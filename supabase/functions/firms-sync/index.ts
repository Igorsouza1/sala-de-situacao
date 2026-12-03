// Supabase Edge Function: firms-sync (ADR 0009)
// Ingestão diária de focos de calor da NASA FIRMS.
// Standalone (Deno) — não importa nada do app Next.js.
//
// Pipeline:
//   1. Fetch CSV de ONTEM e HOJE (VIIRS_NOAA20_NRT), só na caixa das regiões. O cron roda às 06h UTC: pedir só "hoje"
//      pegava apenas a passagem da madrugada, e a da tarde (~17h-18h UTC, onde aparece a maior parte do fogo) nunca era
//      buscada. Com ontem junto, a da tarde entra na rodada seguinte; a chave natural deduplica a sobreposição.
//      Recuperação: POST com {"dias": N} (até 31) busca os últimos N dias, em janelas de 5 (o limite da API).
//   2. Pré-filtro barato por bbox das regiões (em JS, só pra reduzir volume)
//   3. Staging em temp table na mesma transação
//   4. Upsert em raw_firms via ST_Intersects com regioes.geom (PostGIS decide
//      o match — ponto em N regiões sobrepostas gera N links, sem loop manual)
//   5. Links em firms_regioes (novos E já-existentes, via RETURNING id). Foco de antes de ontem entra já como avisado
//      (alerta_enviado = true): a recuperação não manda e-mail de foco velho pelo firms-notify
//   6. Enriquecimento CAR (cod_imovel via ST_Intersects com propriedades)
//
// Env (Supabase secrets):
//   SUPABASE_DB_URL      — connection string Postgres (pooler, porta 6543)
//   NASA_FIRMS_MAP_KEY   — chave da API FIRMS
//   CRON_SECRET          — bearer token exigido no request (pg_cron envia)

import { serveCron, fetchRegionsBbox, inBbox } from "../_shared/edge.ts";

const FIRMS_BASE_URL = "https://firms.modaps.eosdis.nasa.gov/api/area/csv";

interface FirmsRow {
  latitude: number;
  longitude: number;
  bright_ti4: number | null;
  scan: number | null;
  track: number | null;
  acq_date: string;
  acq_time: string;
  satellite: string | null;
  instrument: string | null;
  confidence: string | null;
  version: string | null;
  bright_ti5: number | null;
  frp: number | null;
  daynight: string | null;
}

function num(v: string | undefined): number | null {
  if (v == null || v === "") return null;
  const n = parseFloat(v);
  return Number.isNaN(n) ? null : n;
}

// CSV do FIRMS não tem campos com aspas/vírgulas embutidas — split simples basta.
function parseCsv(text: string): FirmsRow[] {
  const lines = text.trim().split("\n");
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  const idx = (name: string) => headers.indexOf(name);

  const iLat = idx("latitude"), iLon = idx("longitude"), iDate = idx("acq_date"), iTime = idx("acq_time");
  const rows: FirmsRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const c = lines[i].split(",");
    const latitude = num(c[iLat]);
    const longitude = num(c[iLon]);
    const acq_date = c[iDate]?.trim();
    const acq_time = c[iTime]?.trim();
    if (latitude == null || longitude == null || !acq_date || !acq_time) continue;
    rows.push({
      latitude,
      longitude,
      bright_ti4: num(c[idx("bright_ti4")]),
      scan: num(c[idx("scan")]),
      track: num(c[idx("track")]),
      acq_date,
      acq_time,
      satellite: c[idx("satellite")]?.trim() || null,
      instrument: c[idx("instrument")]?.trim() || null,
      confidence: c[idx("confidence")]?.trim() || null,
      version: c[idx("version")]?.trim() || null,
      bright_ti5: num(c[idx("bright_ti5")]),
      frp: num(c[idx("frp")]),
      daynight: c[idx("daynight")]?.trim() || null,
    });
  }
  return rows;
}

/** quantos dias a rodada busca: 2 (ontem e hoje) no cron; até 31 quando alguém pede a recuperação */
const DIAS_PADRAO = 2;
const DIAS_MAX = 31;
/** a API de área do FIRMS aceita no máximo 5 dias por pedido */
const DIAS_POR_PEDIDO = 5;

async function diasPedidos(req: Request): Promise<number> {
  try {
    const corpo = await req.json();
    const n = Number(corpo?.dias);
    return Number.isInteger(n) && n >= 1 ? Math.min(n, DIAS_MAX) : DIAS_PADRAO;
  } catch {
    return DIAS_PADRAO;
  }
}

serveCron("firms-sync", ["NASA_FIRMS_MAP_KEY"], async ({ sql, env, req }) => {
    // 1. Fetch dos últimos N dias (de N-1 dias atrás até hoje), só na caixa das regiões, em janelas de até 5 dias
    const bbox = await fetchRegionsBbox(sql);
    if (bbox == null) return { status: "success", fetched: 0, candidates: 0, inserted: 0, linked: 0 };
    const dias = await diasPedidos(req);
    const area = [bbox.min_lon, bbox.min_lat, bbox.max_lon, bbox.max_lat].map((v) => Number(v).toFixed(4)).join(",");
    const dia = (atras: number) => new Date(Date.now() - atras * 86_400_000).toISOString().split("T")[0];
    const allRows: FirmsRow[] = [];
    for (let inicio = dias - 1; inicio >= 0; inicio -= DIAS_POR_PEDIDO) {
      const n = Math.min(DIAS_POR_PEDIDO, inicio + 1);
      const url = `${FIRMS_BASE_URL}/${env.NASA_FIRMS_MAP_KEY}/VIIRS_NOAA20_NRT/${area}/${n}/${dia(inicio)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`FIRMS fetch failed: ${res.status} ${res.statusText}`);
      allRows.push(...parseCsv(await res.text()));
    }

    // 2. Pré-filtro por bbox agregado das regiões (a API já recorta pela caixa; fica como garantia barata
    //    antes de tocar o banco; o match preciso é do PostGIS no passo 4)
    const candidates = allRows.filter((r) => inBbox(bbox, r.latitude, r.longitude));

    let inserted = 0;
    let linked = 0;

    if (candidates.length > 0) {
      await sql.begin(async (tx) => {
        // 3. Staging
        await tx`
          CREATE TEMP TABLE firms_staging (
            latitude double precision, longitude double precision,
            bright_ti4 double precision, scan double precision, track double precision,
            acq_date date, acq_time text, satellite text, instrument text,
            confidence text, version text, bright_ti5 double precision,
            frp double precision, daynight text
          ) ON COMMIT DROP
        `;
        const CHUNK = 1000;
        for (let i = 0; i < candidates.length; i += CHUNK) {
          await tx`INSERT INTO firms_staging ${tx(candidates.slice(i, i + CHUNK))}`;
        }

        // 4 + 5. Upsert dos focos que caem em pelo menos uma região + links.
        //  - DISTINCT ON: o CSV pode repetir a chave natural; ON CONFLICT não
        //    tolera a mesma linha duas vezes no mesmo comando.
        //  - DO UPDATE no-op: garante RETURNING id também para focos que já
        //    existiam (DO NOTHING não devolve a linha em conflito).
        //  - Colunas antigas regiao_id/alerta_enviado/tenant_id NÃO são
        //    escritas aqui: a fonte de verdade do vínculo é firms_regioes.
        const links = await tx`
          WITH matched AS (
            SELECT DISTINCT ON (s.latitude, s.longitude, s.acq_date, s.acq_time)
              s.*, ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4674) AS geom
            FROM firms_staging s
            WHERE EXISTS (
              SELECT 1 FROM monitoramento.regioes r
              WHERE ST_Intersects(ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4674), r.geom)
            )
          ),
          upserted AS (
            INSERT INTO monitoramento.raw_firms
              (latitude, longitude, bright_ti4, scan, track, acq_date, acq_time,
               satellite, instrument, confidence, version, bright_ti5, frp, daynight, type, geom)
            SELECT latitude, longitude, bright_ti4, scan, track, acq_date, acq_time,
                   satellite, instrument, confidence, version, bright_ti5, frp, daynight, '0', geom
            FROM matched
            ON CONFLICT (latitude, longitude, acq_date, acq_time)
              DO UPDATE SET acq_date = EXCLUDED.acq_date
            RETURNING id, geom, acq_date, (xmax = 0) AS is_new
          ),
          linked AS (
            -- foco de antes de ontem (recuperação) entra já avisado: o firms-notify não manda e-mail de foco velho
            INSERT INTO monitoramento.firms_regioes (firm_id, regiao_id, alerta_enviado)
            SELECT u.id, r.id, u.acq_date < CURRENT_DATE - 1
            FROM upserted u
            JOIN monitoramento.regioes r ON ST_Intersects(u.geom, r.geom)
            ON CONFLICT (firm_id, regiao_id) DO NOTHING
            RETURNING firm_id
          )
          SELECT
            (SELECT count(*) FROM upserted WHERE is_new)::int AS inserted,
            (SELECT count(*) FROM linked)::int AS linked
        `;
        inserted = links[0]?.inserted ?? 0;
        linked = links[0]?.linked ?? 0;
      });

      // 6. Enriquecimento CAR (mesma lógica da implementação antiga)
      await sql`
        UPDATE monitoramento.raw_firms AS rf
        SET cod_imovel = p.cod_imovel
        FROM monitoramento.propriedades AS p
        WHERE rf.cod_imovel IS NULL
          AND ST_Intersects(rf.geom, ST_Transform(p.geom, 4674))
      `;
    }

    return { status: "success", dias, fetched: allRows.length, candidates: candidates.length, inserted, linked };
});
