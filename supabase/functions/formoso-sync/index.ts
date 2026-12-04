// Supabase Edge Function: formoso-sync (migration 0022)
// A planilha do Formoso (Balneário Municipal) no banco, todo dia às 7h30 de Bonito (quando a equipe costuma preencher) e de
// novo às 8h, para o dia preenchido com atraso, sem ninguém clicar. Standalone (Deno); as
// contas puras estão em ../_shared/planilha-formoso.ts (testadas no app).
//
// Lê a aba do ano e a do ano anterior (a equipe corrige dias passados) e grava por dia: o dia que já existe é atualizado.
// Recuperação: POST com {"desde": 2022} lê todas as abas desde esse ano.
//
// A tabela é legada, de uma organização só (ADR 0008): o dono das leituras novas é o das leituras que já estão lá.
//
// Env (Supabase secrets):
//   SUPABASE_DB_URL — connection string Postgres
//   CRON_SECRET     — bearer exigido no request (pg_cron envia)

import { serveCron } from "../_shared/edge.ts";
import { PRIMEIRO_ANO_FORMOSO, abaDoAno, leiturasDaAba } from "../_shared/planilha-formoso.ts";

const TEMPO_LIMITE_MS = 30_000;

async function desdePedido(req: Request, ano: number): Promise<number> {
  try {
    const n = Number((await req.json())?.desde);
    if (Number.isInteger(n)) return Math.min(ano, Math.max(PRIMEIRO_ANO_FORMOSO, n));
  } catch {
    // sem corpo: o padrão
  }
  return ano - 1;
}

serveCron("formoso-sync", [], async ({ sql, req }) => {
  const ano = new Date().getFullYear();
  const desde = await desdePedido(req, ano);

  const [dono] = await sql`
    SELECT tenant_id FROM monitoramento.balneario_municipal WHERE tenant_id IS NOT NULL
    GROUP BY 1 ORDER BY count(*) DESC LIMIT 1
  `;
  if (!dono) throw new Error("balneario_municipal sem nenhuma leitura com organização: não sei de quem é a planilha");

  const porAno: Record<number, number | string> = {};
  let novas = 0;
  let atualizadas = 0;
  for (let a = desde; a <= ano; a++) {
    try {
      const res = await fetch(abaDoAno(a), { signal: AbortSignal.timeout(TEMPO_LIMITE_MS) });
      if (!res.ok) throw new Error(`planilha ${res.status} ${res.statusText}`);
      const leituras = leiturasDaAba(await res.text(), a).map((l) => ({ ...l, tenant_id: dono.tenant_id }));
      if (leituras.length === 0) {
        porAno[a] = 0;
        continue;
      }
      // turbidez fica de fora: a planilha não mede, e a que alguém registrou à mão não é apagada
      const gravadas = await sql`
        INSERT INTO monitoramento.balneario_municipal
          ${sql(leituras, "data", "mes", "local", "secchi_vertical", "nivel_agua", "pluviometria", "observacao", "tenant_id")}
        ON CONFLICT (data) DO UPDATE SET
          mes = EXCLUDED.mes, secchi_vertical = EXCLUDED.secchi_vertical, nivel_agua = EXCLUDED.nivel_agua,
          pluviometria = EXCLUDED.pluviometria, observacao = EXCLUDED.observacao
        WHERE monitoramento.balneario_municipal.tenant_id = EXCLUDED.tenant_id
        RETURNING (xmax = 0) AS nova
      `;
      const n = gravadas.filter((g) => g.nova).length;
      novas += n;
      atualizadas += gravadas.length - n;
      porAno[a] = leituras.length;
    } catch (e) {
      // um ano com erro não derruba os outros
      porAno[a] = `erro: ${(e as Error).message}`;
    }
  }

  return { status: "success", desde, porAno, novas, atualizadas };
});
