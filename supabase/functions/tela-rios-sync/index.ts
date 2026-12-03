// Supabase Edge Function: tela-rios-sync (migration 0021)
// O nível e a vazão do Rio Miranda (estação 66900000 da ANA, em Bonito), pela telemetria pública da ANA, gravados para a tela
// (TV) só ler. Standalone (Deno); as contas puras estão em ../_shared/tela-rios.ts (testadas no app).
//
// Roda a cada 30 minutos (pg_cron) e pede os últimos 2 dias: a estação manda de 15 em 15 minutos, mas às vezes fica dias sem
// mandar e depois manda tudo junto; a chave (estação, hora) deduplica. Recuperação: POST com {"dias": N} (até 45).
// Guarda 45 dias.
//
// Env (Supabase secrets):
//   SUPABASE_DB_URL — connection string Postgres
//   CRON_SECRET     — bearer exigido no request (pg_cron envia)

import { serveCron } from "../_shared/edge.ts";
import { ANA_TELEMETRIA, ESTACOES_RIO, dataDaAna, leiturasDaAna, type LeituraRio } from "../_shared/tela-rios.ts";

const DIAS_PADRAO = 2;
const DIAS_MAX = 45;
const TEMPO_LIMITE_MS = 60_000;

async function diasPedidos(req: Request): Promise<number> {
  try {
    const n = Number((await req.json())?.dias);
    return Number.isInteger(n) && n >= 1 ? Math.min(n, DIAS_MAX) : DIAS_PADRAO;
  } catch {
    return DIAS_PADRAO;
  }
}

serveCron("tela-rios-sync", [], async ({ sql, req }) => {
  const dias = await diasPedidos(req);
  const agora = new Date();
  // a ANA conta o dia pelo horário de Brasília: a folga de um dia de cada lado não deixa leitura de fora
  const inicio = dataDaAna(new Date(agora.getTime() - dias * 86_400_000));
  const fim = dataDaAna(new Date(agora.getTime() + 86_400_000));

  const porEstacao: Record<string, number | string> = {};
  let gravadas = 0;
  for (const estacao of ESTACOES_RIO) {
    let leituras: LeituraRio[];
    try {
      const res = await fetch(`${ANA_TELEMETRIA}?codEstacao=${estacao}&DataInicio=${inicio}&DataFim=${fim}`, {
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      if (!res.ok) throw new Error(`ANA ${res.status} ${res.statusText}`);
      leituras = leiturasDaAna(await res.text());
    } catch (e) {
      // uma estação com erro não derruba as outras
      porEstacao[estacao] = `erro: ${(e as Error).message}`;
      continue;
    }
    const CHUNK = 1000;
    for (let i = 0; i < leituras.length; i += CHUNK) {
      await sql`
        INSERT INTO monitoramento.tela_rio_leituras ${sql(leituras.slice(i, i + CHUNK))}
        ON CONFLICT (estacao, leitura_em) DO UPDATE
          SET nivel_cm = EXCLUDED.nivel_cm, vazao_m3s = EXCLUDED.vazao_m3s, chuva_mm = EXCLUDED.chuva_mm
      `;
    }
    porEstacao[estacao] = leituras.length;
    gravadas += leituras.length;
  }

  await sql`DELETE FROM monitoramento.tela_rio_leituras WHERE leitura_em < now() - make_interval(days => ${DIAS_MAX})`;

  return { status: "success", dias, gravadas, porEstacao };
});
