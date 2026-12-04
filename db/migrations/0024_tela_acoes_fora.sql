-- =============================================================
-- Migration: 0024_tela_acoes_fora
-- As ações de fora do município saem da TV (pedido: "parece que entrou coisas de Jardim, não precisamos mostrar"). Quem diz se o
-- ponto é de fora é a equipe de campo (a coluna "municipio" do levantamento): nos rios que são a divisa, o ponto fica a poucos
-- metros da linha do município e só quem estava lá sabe de que margem era. A rota da TV soma o contorno do município: fica fora o
-- que a equipe marcou como fora OU o que cai fora do contorno.
--
-- Só acrescenta uma coluna. Depois de aplicar, importar de novo o levantamento (scripts/importar-acoes-tela.mjs) para preenchê-la.
-- Execução: Supabase SQL Editor (ou psql)
-- =============================================================

ALTER TABLE monitoramento.tela_acoes ADD COLUMN IF NOT EXISTS fora_do_municipio boolean NOT NULL DEFAULT false;

-- Conferir: SELECT codigo, fora_do_municipio FROM monitoramento.tela_acoes ORDER BY fora_do_municipio, codigo;

-- =============================================================
-- ROLLBACK
-- =============================================================
-- ALTER TABLE monitoramento.tela_acoes DROP COLUMN fora_do_municipio;
