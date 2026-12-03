// Supabase Edge Function: tela-clima-sync (migrations 0018 e 0019)
// As estações de tempo do município de cada região, pelo Weather Underground, gravadas para a tela (TV) só ler.
// Standalone (Deno) — não importa nada do app Next.js; as contas puras estão em ../_shared/tela-clima.ts (testadas no app).
//
// Roda a cada 30 minutos (pg_cron), mas quase sempre não pede nada: cada estação é lida uma vez por intervalo, e o intervalo
// sai da cota do mês dividida pelo número de estações (intervaloDeLeitura). Com 1500 por mês e 4 estações, de 2h30 em 2h30.
// A lista das estações dentro do município é refeita uma vez por semana (2 pedidos por região).
// Todo pedido passa pelo contador do mês (monitoramento.tela_cota_wu): ao chegar na cota, a função para de pedir até o mês
// virar, aconteça o que acontecer (erro, execução repetida, região nova).
//
// Env (Supabase secrets):
//   SUPABASE_DB_URL — connection string Postgres
//   WU_API_KEY      — a chave do Weather Underground
//   WU_COTA_MES     — opcional: a cota de pedidos por mês (padrão 1500)
//   CRON_SECRET     — bearer exigido no request (pg_cron envia)

import { serveCron, type Sql } from "../_shared/edge.ts";
import {
  COTA_MES_PADRAO,
  FOLGA_DESLIGADA_MS,
  intervaloDeLeitura,
  leituraDaEstacao,
  type HoraWU,
} from "../_shared/tela-clima.ts";
import { distanciaKm } from "../_shared/tela-nuvens.ts";

const API = "https://api.weather.com";
const TEMPO_LIMITE_MS = 8000;
const LISTA_VALE_DIAS = 7;
/** o cron chega uns segundos antes ou depois: lê a estação que vence nos próximos 10 minutos */
const TOLERANCIA_MS = 10 * 60_000;

class CotaEsgotada extends Error {}

interface Perto {
  location: { stationId: string[]; latitude: number[]; longitude: number[] };
}
interface Ponto {
  location: { latitude: number; longitude: number };
}

serveCron("tela-clima-sync", ["WU_API_KEY"], async ({ sql, env }) => {
  const cotaEnv = Number(Deno.env.get("WU_COTA_MES"));
  const cota = Number.isFinite(cotaEnv) && cotaEnv > 0 ? cotaEnv : COTA_MES_PADRAO;
  let pedidos = 0;

  /** um pedido ao Weather Underground, contado antes de sair; null quando a estação não mandou leitura (204) */
  async function pedir<T>(caminho: string): Promise<T | null> {
    const [{ total }] = await sql`
      INSERT INTO monitoramento.tela_cota_wu (mes, pedidos)
      VALUES (date_trunc('month', now())::date, 1)
      ON CONFLICT (mes) DO UPDATE SET pedidos = monitoramento.tela_cota_wu.pedidos + 1
      RETURNING pedidos AS total
    `;
    if (Number(total) > cota) throw new CotaEsgotada(`cota do mês atingida (${cota})`);
    pedidos++;
    const r = await fetch(`${API}${caminho}${caminho.includes("?") ? "&" : "?"}format=json&apiKey=${env.WU_API_KEY}`, {
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    if (r.status === 204) return null;
    if (!r.ok) throw new Error(`Weather Underground respondeu ${r.status} (${caminho.split("?")[0]})`);
    return (await r.json()) as T;
  }

  try {
    const listas = await refazerListas(sql, pedir);
    const lidas = await lerEstacoes(sql, pedir, cota);
    return { status: "ok", listas, lidas, pedidos };
  } catch (err) {
    if (err instanceof CotaEsgotada) return { status: "cota", message: err.message, pedidos };
    throw err;
  }
});

type Pedir = <T>(caminho: string) => Promise<T | null>;

/** a lista das estações dentro do município, para cada região cuja lista tem mais de uma semana (ou que nunca teve) */
async function refazerListas(sql: Sql, pedir: Pedir): Promise<number> {
  const vencidas = await sql<{ id: number; lon: number; lat: number }[]>`
    SELECT r.id, ST_X(ST_PointOnSurface(a.g)) AS lon, ST_Y(ST_PointOnSurface(a.g)) AS lat
    FROM monitoramento.regioes r
    CROSS JOIN LATERAL (SELECT monitoramento.tela_area(r.id) AS g) a
    LEFT JOIN monitoramento.tela_clima_listas l ON l.regiao_id = r.id
    WHERE a.g IS NOT NULL AND NOT ST_IsEmpty(a.g)
      AND (l.atualizada_em IS NULL OR l.atualizada_em < now() - make_interval(days => ${LISTA_VALE_DIAS}))
    ORDER BY r.id
  `;
  for (const reg of vencidas) {
    const centro: [number, number] = [Number(reg.lon), Number(reg.lat)];
    const geo = `${centro[1].toFixed(4)},${centro[0].toFixed(4)}`;
    // a sede: o ponto da cidade que o próprio Weather Underground usa para o lugar
    const lugar = await pedir<Ponto>(`/v3/location/point?geocode=${geo}&language=pt-BR`).catch((e) => {
      if (e instanceof CotaEsgotada) throw e;
      return null;
    });
    const sede: [number, number] = lugar ? [lugar.location.longitude, lugar.location.latitude] : centro;
    const perto = await pedir<Perto>(`/v3/location/near?geocode=${sede[1]},${sede[0]}&product=pws`);
    const candidatas = (perto?.location.stationId ?? []).map((id, i) => {
      const ponto: [number, number] = [perto!.location.longitude[i], perto!.location.latitude[i]];
      return { id, lon: ponto[0], lat: ponto[1], distancia_km: Math.round(distanciaKm(sede, ponto) * 10) / 10 };
    });
    await sql.begin(async (tx) => {
      // só as que caem dentro do município (o PostGIS decide, com o mesmo contorno da tela). O json vai por tx.json: a
      // biblioteca já converte o que vai para jsonb, e um JSON.stringify antes virava texto dentro de texto
      const dentro = await tx<{ id: string }[]>`
        SELECT e.id FROM jsonb_to_recordset(${tx.json(candidatas)}::jsonb) AS e(id text, lon float8, lat float8)
        WHERE ST_Contains(monitoramento.tela_area(${reg.id}), ST_SetSRID(ST_MakePoint(e.lon, e.lat), 4674))
      `;
      const ids = new Set(dentro.map((d) => d.id));
      const ficam = candidatas.filter((c) => ids.has(c.id));
      await tx`
        DELETE FROM monitoramento.tela_clima_estacoes
        WHERE regiao_id = ${reg.id} AND NOT (estacao = ANY(${ficam.map((c) => c.id)}::text[]))
      `;
      for (const c of ficam) {
        await tx`
          INSERT INTO monitoramento.tela_clima_estacoes (regiao_id, estacao, lon, lat, distancia_km)
          VALUES (${reg.id}, ${c.id}, ${c.lon}, ${c.lat}, ${c.distancia_km})
          ON CONFLICT (regiao_id, estacao) DO UPDATE SET lon = EXCLUDED.lon, lat = EXCLUDED.lat, distancia_km = EXCLUDED.distancia_km
        `;
      }
      await tx`
        INSERT INTO monitoramento.tela_clima_listas (regiao_id, atualizada_em) VALUES (${reg.id}, now())
        ON CONFLICT (regiao_id) DO UPDATE SET atualizada_em = now()
      `;
    });
  }
  return vencidas.length;
}

/** lê as estações cujo intervalo venceu; a desligada também custa o pedido (é assim que se sabe que está desligada) */
async function lerEstacoes(sql: Sql, pedir: Pedir, cota: number): Promise<number> {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM monitoramento.tela_clima_estacoes`;
  const intervalo = intervaloDeLeitura(Number(n), cota);
  const vencidas = await sql<{ regiao_id: number; estacao: string }[]>`
    SELECT regiao_id, estacao FROM monitoramento.tela_clima_estacoes
    WHERE lido_em IS NULL OR lido_em <= now() - make_interval(secs => ${(intervalo - TOLERANCIA_MS) / 1000})
    ORDER BY lido_em NULLS FIRST
  `;
  let lidas = 0;
  for (const e of vencidas) {
    let horas: { observations: HoraWU[] } | null = null;
    try {
      horas = await pedir<{ observations: HoraWU[] }>(
        `/v2/pws/observations/hourly/7day?stationId=${encodeURIComponent(e.estacao)}&units=m&numericPrecision=decimal`,
      );
    } catch (err) {
      if (err instanceof CotaEsgotada) throw err;
      // a estação fica para a próxima volta; as outras seguem
      console.error(`tela-clima-sync: falha ao ler ${e.estacao}`, err);
      continue;
    }
    const l = leituraDaEstacao(horas?.observations ?? []);
    if (!l) {
      await sql`UPDATE monitoramento.tela_clima_estacoes SET lido_em = now() WHERE regiao_id = ${e.regiao_id} AND estacao = ${e.estacao}`;
      continue;
    }
    // vale até um intervalo (a próxima leitura) mais a folga: a estação desligada some da tela, e também se a função parar
    const valeAte = new Date(new Date(l.leituraEm).getTime() + intervalo + FOLGA_DESLIGADA_MS);
    await sql`
      UPDATE monitoramento.tela_clima_estacoes SET
        temperatura = ${l.temperatura}, t_max_24h = ${l.tMax24h}, t_min_24h = ${l.tMin24h}, chuva_24h = ${l.chuva24h},
        chuva_agora = ${l.chuvaAgora}, chuva_horas = ${JSON.stringify(l.chuvaHoras)}::jsonb, vento_de = ${l.ventoDe}, vento_kmh = ${l.ventoKmh},
        leitura_em = ${l.leituraEm}, lido_em = now(), vale_ate = ${valeAte.toISOString()}
      WHERE regiao_id = ${e.regiao_id} AND estacao = ${e.estacao}
    `;
    lidas++;
  }
  return lidas;
}
