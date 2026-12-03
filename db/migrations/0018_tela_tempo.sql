-- =============================================================
-- Migration: 0018_tela_tempo
-- O tempo da tela (TV) passa a ser buscado pelo Supabase, não pela TV nem pela Vercel:
--
--   tela-clima-sync  (Edge Function, a cada 30 min) lê as estações do Weather Underground no ritmo que cabe na cota do mês
--                    e grava a última leitura de cada uma em monitoramento.tela_clima_estacoes;
--   tela-nuvens-sync (Edge Function, a cada 10 min) baixa o satélite GOES da NASA, desenha a imagem das nuvens de cada
--                    região, guarda no Storage (bucket público tela-nuvens) e grava a leitura em monitoramento.tela_nuvens.
--
-- A rota da TV só lê estas tabelas: nenhuma TV, nenhum servidor (produção ou o computador de quem desenvolve) chama o
-- Weather Underground ou a NASA. O gasto da cota fica exato, e a TV não processa imagem.
--
-- Só acrescenta: uma função, quatro tabelas novas, um bucket e dois agendamentos. Não altera nada que já existe.
--
-- Pré-requisitos (fora desta migration), na ordem:
--   supabase functions deploy tela-clima-sync  --no-verify-jwt
--   supabase functions deploy tela-nuvens-sync --no-verify-jwt
--   supabase secrets set WU_API_KEY=...        (a mesma do .env.local; WU_COTA_MES opcional, padrão 1500)
--   (SUPABASE_DB_URL e CRON_SECRET já existem, das funções do FIRMS; SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY o Supabase dá)
--
-- Execução: Supabase SQL Editor
-- =============================================================

-- ── A área da tela ───────────────────────────────────────────────────────────────────────────────────────────────────────
-- O MUNICÍPIO da região, não a região inteira: a camada da região com "município" e o nome do município da região no nome
-- (ex.: "Municipio de Bonito"); sem ela, o contorno da própria região. Em SIRGAS 2000, só a parte de polígono, válida.
-- Uma regra só para a TV (lib/repositories/telaRepository.ts) e para as funções: a máscara das nuvens e o "dentro do
-- município" das estações batem com o contorno desenhado.
CREATE OR REPLACE FUNCTION monitoramento.tela_area(p_regiao integer)
RETURNS geometry
LANGUAGE sql
STABLE
AS $$
  SELECT ST_CollectionExtract(ST_MakeValid(COALESCE(
    (SELECT ST_Multi(ST_Union(ST_Transform(
        CASE WHEN ST_SRID(d.geom) = 0 THEN ST_SetSRID(d.geom, 4326) ELSE d.geom END, 4674)))
      FROM monitoramento.layer_catalog c
      JOIN monitoramento.layer_data d ON d.layer_id = c.id
      JOIN monitoramento.regioes r ON r.id = c.regiao_id
      WHERE c.regiao_id = p_regiao
        AND translate(lower(c.name), 'íáâãéêóôõúç', 'iaaaeeooouc') LIKE '%munic%'
        AND r.metadata->'identity'->>'municipio' IS NOT NULL
        AND translate(lower(c.name), 'íáâãéêóôõúç', 'iaaaeeooouc')
            LIKE '%' || translate(lower(r.metadata->'identity'->>'municipio'), 'íáâãéêóôõúç', 'iaaaeeooouc') || '%'),
    (SELECT ST_Transform(geom, 4674) FROM monitoramento.regioes WHERE id = p_regiao)
  )), 3)
$$;

-- ── Estações de tempo ────────────────────────────────────────────────────────────────────────────────────────────────────

-- a lista das estações do Weather Underground dentro do município, refeita uma vez por semana
CREATE TABLE IF NOT EXISTS monitoramento.tela_clima_listas (
  regiao_id      integer PRIMARY KEY REFERENCES monitoramento.regioes(id) ON DELETE CASCADE,
  atualizada_em  timestamptz NOT NULL
);

-- a última leitura de cada estação
CREATE TABLE IF NOT EXISTS monitoramento.tela_clima_estacoes (
  regiao_id     integer NOT NULL REFERENCES monitoramento.regioes(id) ON DELETE CASCADE,
  estacao       text NOT NULL,
  lon           double precision NOT NULL,
  lat           double precision NOT NULL,
  -- da sede do município (o ponto que o próprio Weather Underground usa para a cidade): a tela lista da mais perto para a mais longe
  distancia_km  real,
  temperatura   real,
  t_max_24h     real,
  t_min_24h     real,
  chuva_24h     real,
  chuva_agora   real,
  vento_de      real,
  vento_kmh     real,
  -- a hora da última leitura da estação
  leitura_em    timestamptz,
  -- quando a função pediu ao Weather Underground (o próximo pedido sai um intervalo depois)
  lido_em       timestamptz,
  -- depois disso a leitura some da tela: estação desligada, ou a função parou
  vale_ate      timestamptz,
  PRIMARY KEY (regiao_id, estacao)
);

-- quantos pedidos ao Weather Underground no mês: a função para antes de passar da cota, aconteça o que acontecer
CREATE TABLE IF NOT EXISTS monitoramento.tela_cota_wu (
  mes      date PRIMARY KEY,
  pedidos  integer NOT NULL DEFAULT 0
);

-- ── Nuvens ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

-- uma linha por imagem pronta (de 20 em 20 minutos, as duas últimas horas)
CREATE TABLE IF NOT EXISTS monitoramento.tela_nuvens (
  regiao_id  integer NOT NULL REFERENCES monitoramento.regioes(id) ON DELETE CASCADE,
  quando     timestamptz NOT NULL,
  -- o endereço público da imagem no Storage
  url        text NOT NULL,
  caminho    text NOT NULL,
  -- os cantos da imagem no mapa: cima-esquerda, cima-direita, baixo-direita, baixo-esquerda ([lon, lat])
  cantos     jsonb NOT NULL,
  -- onde chove, em dados: { dentro, fora, classes } (supabase/functions/_shared/tela-nuvens.ts, LeituraNuvens)
  leitura    jsonb NOT NULL,
  PRIMARY KEY (regiao_id, quando)
);

-- Só o servidor lê e grava (conexão direta do app e das funções); nada pela API pública.
ALTER TABLE monitoramento.tela_clima_listas   ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoramento.tela_clima_estacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoramento.tela_cota_wu        ENABLE ROW LEVEL SECURITY;
ALTER TABLE monitoramento.tela_nuvens         ENABLE ROW LEVEL SECURITY;

-- As imagens das nuvens: público para leitura (são dados abertos da NASA, desenhados), só a função grava. Até 2 MB, só PNG.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('tela-nuvens', 'tela-nuvens', true, 2097152, ARRAY['image/png'])
ON CONFLICT (id) DO NOTHING;

-- ── Agendamento ──────────────────────────────────────────────────────────────────────────────────────────────────────────
-- O endereço das funções e a senha do cron (CRON_SECRET) são copiados do agendamento do FIRMS (migration 0009): nada de
-- senha neste arquivo. As estações às 7 e 37 de cada hora, para não coincidir com as nuvens.
DO $$
DECLARE
  modelo text;
BEGIN
  SELECT command INTO modelo FROM cron.job WHERE jobname = 'firms-sync-daily';
  IF modelo IS NULL OR position('/functions/v1/firms-sync' IN modelo) = 0 THEN
    RAISE EXCEPTION 'Não achei o agendamento firms-sync-daily (migration 0009) para copiar o endereço das funções e a senha do cron.';
  END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('tela-clima-sync', 'tela-nuvens-sync');
  PERFORM cron.schedule('tela-clima-sync', '7,37 * * * *',
    replace(modelo, '/functions/v1/firms-sync', '/functions/v1/tela-clima-sync'));
  PERFORM cron.schedule('tela-nuvens-sync', '*/10 * * * *',
    replace(modelo, '/functions/v1/firms-sync', '/functions/v1/tela-nuvens-sync'));
END $$;

-- Conferir: SELECT jobname, schedule, active FROM cron.job WHERE jobname LIKE 'tela-%';
-- Histórico: SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 20;
-- Gasto do mês: SELECT * FROM monitoramento.tela_cota_wu ORDER BY mes DESC;

-- =============================================================
-- ROLLBACK
-- =============================================================
-- SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('tela-clima-sync', 'tela-nuvens-sync');
-- DROP TABLE monitoramento.tela_nuvens, monitoramento.tela_cota_wu, monitoramento.tela_clima_estacoes, monitoramento.tela_clima_listas;
-- (o bucket tela-nuvens se apaga pelo painel do Storage, depois de esvaziado)
-- DROP FUNCTION monitoramento.tela_area(integer);  -- só depois de voltar o telaRepository.ts para a consulta própria
