-- =============================================================
-- Migration: 0021_tela_rios
-- O nível do Rio Miranda na tela (TV): a função tela-rios-sync (Edge Function, a cada 30 min) lê a telemetria pública da
-- ANA (estação 66900000, Rio Miranda na estrada MT-738, em Bonito; nível e vazão de 15 em 15 minutos) e grava as leituras em
-- monitoramento.tela_rio_leituras. A rota da TV só lê esta tabela: nenhuma TV nem servidor chama a ANA.
--
-- Guarda 45 dias (a função apaga o mais velho). O "normal para o mês" não vem daqui: é a régua dos dias de 1969 a 2026 da
-- mesma estação (lib/tela/rios.ts).
--
-- Só acrescenta: uma tabela e um agendamento. Não altera nada que já existe.
--
-- Pré-requisito (fora desta migration):
--   supabase functions deploy tela-rios-sync --no-verify-jwt
--   (SUPABASE_DB_URL e CRON_SECRET já existem, das funções do FIRMS)
-- Depois de aplicar, para trazer os últimos 15 dias de uma vez (senão a tela começa só com as leituras de agora):
--   SELECT net.http_post(
--     url := replace((SELECT substring(command FROM 'https://[^'']+') FROM cron.job WHERE jobname = 'firms-sync-daily'), 'firms-sync', 'tela-rios-sync'),
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'Authorization', (SELECT substring(command FROM 'Bearer [^'']+') FROM cron.job WHERE jobname = 'firms-sync-daily')),
--     body := '{"dias": 15}'::jsonb, timeout_milliseconds := 120000);
--
-- Execução: Supabase SQL Editor
-- =============================================================

CREATE TABLE IF NOT EXISTS monitoramento.tela_rio_leituras (
  -- o código da estação na ANA
  estacao     text NOT NULL,
  leitura_em  timestamptz NOT NULL,
  nivel_cm    real,
  vazao_m3s   real,
  chuva_mm    real,
  PRIMARY KEY (estacao, leitura_em)
);

-- só o servidor (a rota da TV e a função) lê e grava: nenhuma política para o público
ALTER TABLE monitoramento.tela_rio_leituras ENABLE ROW LEVEL SECURITY;

-- O endereço das funções e a senha do cron (CRON_SECRET) são copiados do agendamento do FIRMS (migration 0009), como na 0018
DO $$
DECLARE
  modelo text;
BEGIN
  SELECT command INTO modelo FROM cron.job WHERE jobname = 'firms-sync-daily';
  IF modelo IS NULL THEN
    RAISE EXCEPTION 'Não achei o agendamento firms-sync-daily (migration 0009) para copiar o endereço das funções e a senha do cron.';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'tela-rios-sync';
  PERFORM cron.schedule('tela-rios-sync', '12,42 * * * *',
    replace(modelo, '/functions/v1/firms-sync', '/functions/v1/tela-rios-sync'));
END $$;

-- Conferir: SELECT estacao, count(*), max(leitura_em) FROM monitoramento.tela_rio_leituras GROUP BY 1;
-- Histórico do agendamento: SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 20;

-- =============================================================
-- ROLLBACK
-- =============================================================
-- SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'tela-rios-sync';
-- DROP TABLE monitoramento.tela_rio_leituras;
