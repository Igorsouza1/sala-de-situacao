-- =============================================================
-- Migration: 0019_tela_chuva_por_hora
-- A chuva de cada hora das últimas 24 horas, em cada estação de tempo da tela (TV): a cena da chuva mostra hora a hora quando
-- choveu, não só o total. A função tela-clima-sync já baixa o histórico por hora em cada leitura (o mesmo pedido de sempre):
-- guardar as horas não gasta cota do Weather Underground.
--
-- Só acrescenta uma coluna. A rota da TV lê a coluna de um jeito que funciona com ou sem ela (lib/repositories/telaRepository.ts):
-- a ordem entre aplicar esta migration e publicar a função não importa.
--
-- Depois de aplicar: supabase functions deploy tela-clima-sync --no-verify-jwt
-- Execução: Supabase SQL Editor
-- =============================================================

-- [{ "fim": "2026-12-03T20:19:57Z", "mm": 0.4 }, ...], da hora mais velha para a mais nova
ALTER TABLE monitoramento.tela_clima_estacoes ADD COLUMN IF NOT EXISTS chuva_horas jsonb;
