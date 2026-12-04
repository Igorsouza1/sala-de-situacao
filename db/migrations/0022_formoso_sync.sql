-- =============================================================
-- Migration: 0022_formoso_sync
-- A planilha do Formoso (Balneário Municipal) entra no banco sozinha, todo dia: a equipe costuma preencher às 7h30, então a
-- função formoso-sync (Edge Function) roda às 7h30 de Bonito (11h30 UTC) e de novo às 8h (12h UTC), para o dia preenchido
-- com atraso. Ela lê a aba do ano e a do ano anterior e grava por dia: rodar de novo só atualiza, nunca duplica.
--
-- Sai o botão "Sincronizar planilha" e a rota do Next que ele chamava (ela dependia de uma variável da Vercel que não existia
-- mais: o Formoso parou em junho).
--
-- No fim, uma chamada única traz o que falta desde 2022 (a primeira aba no formato de hoje).
--
-- Só acrescenta: dois agendamentos e uma chamada. Não altera nada que já existe. Pode ser aplicada de novo: refaz os dois
-- agendamentos e chama o retroativo outra vez, sem duplicar nada.
--
-- Pré-requisito (fora desta migration):
--   supabase functions deploy formoso-sync --no-verify-jwt
--   (SUPABASE_DB_URL e CRON_SECRET já existem, das funções do FIRMS)
--
-- Execução: Supabase SQL Editor
-- =============================================================

-- O endereço das funções e a senha do cron (CRON_SECRET) são copiados do agendamento do FIRMS (migration 0009), como na 0021
DO $$
DECLARE
  modelo text;
BEGIN
  SELECT command INTO modelo FROM cron.job WHERE jobname = 'firms-sync-daily';
  IF modelo IS NULL THEN
    RAISE EXCEPTION 'Não achei o agendamento firms-sync-daily (migration 0009) para copiar o endereço das funções e a senha do cron.';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('formoso-sync', 'formoso-sync-8h');
  PERFORM cron.schedule('formoso-sync', '30 11 * * *',
    replace(modelo, '/functions/v1/firms-sync', '/functions/v1/formoso-sync'));
  PERFORM cron.schedule('formoso-sync-8h', '0 12 * * *',
    replace(modelo, '/functions/v1/firms-sync', '/functions/v1/formoso-sync'));
END $$;

-- O retroativo: todas as abas desde 2022, uma vez (a função segue sozinha depois)
SELECT net.http_post(
  url := replace((SELECT substring(command FROM 'https://[^'']+') FROM cron.job WHERE jobname = 'firms-sync-daily'), 'firms-sync', 'formoso-sync'),
  headers := jsonb_build_object('Content-Type', 'application/json',
    'Authorization', (SELECT substring(command FROM 'Bearer [^'']+') FROM cron.job WHERE jobname = 'firms-sync-daily')),
  body := '{"desde": 2022}'::jsonb, timeout_milliseconds := 120000);

-- Conferir (uns 30 segundos depois):
--   SELECT extract(year FROM data) AS ano, count(*), max(data) FROM monitoramento.balneario_municipal GROUP BY 1 ORDER BY 1;
--   SELECT status_code, left(content, 300) FROM net._http_response ORDER BY created DESC LIMIT 1;
-- Histórico do agendamento: SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 20;

-- =============================================================
-- ROLLBACK
-- =============================================================
-- SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('formoso-sync', 'formoso-sync-8h');
