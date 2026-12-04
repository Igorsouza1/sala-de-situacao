-- =============================================================
-- Migration: 0023_tela_acoes
-- As ações para o secretário na tela (TV): o que a equipe identificou em campo, por que importa e o próximo passo sugerido, com
-- a foto do lugar. Pedido: "uma tabela de ações para a /tela, ações que foram realizadas e identificadas, sugerindo ao
-- secretário próximos passos; as fotos são muito importantes, assim como as fazendas onde as coisas foram identificadas".
--
-- É a leitura da equipe sobre o registro de campo, não o registro: monitoramento.acoes continua como está (o mapa principal usa
-- ela) e a linha daqui aponta para a ação de campo quando ela existe (acao_id). A fazenda não é guardada: a rota da TV acha o
-- imóvel do CAR que contém o ponto (monitoramento.propriedades), e o CAR atualizado vale sem refazer nada.
--
-- As fotos ficam no bucket público "acoes", em tela/<regiao>/<codigo>.jpg (scripts/importar-acoes-tela.mjs sobe e grava).
-- Quando o próximo passo é feito, preencher concluida_em: a ação sai da TV e o histórico fica.
--
-- Só acrescenta: uma tabela. Não altera nada que já existe.
-- Execução: Supabase SQL Editor (ou psql)
-- =============================================================

CREATE TABLE IF NOT EXISTS monitoramento.tela_acoes (
  id               serial PRIMARY KEY,
  regiao_id        integer NOT NULL REFERENCES monitoramento.regioes (id),
  -- o código do ponto no levantamento de campo ("BJ 08"): a mesma ação importada de novo atualiza a linha
  codigo           text NOT NULL,
  -- "imediata": ação imediata (fiscalização, embargo, notificação); "acompanhar": verificar ou acompanhar
  prioridade       text NOT NULL CHECK (prioridade IN ('imediata', 'acompanhar')),
  -- o nome do ponto em campo ("gado na área de reserva")
  titulo           text NOT NULL,
  -- a trilha ou campanha de campo em que o ponto foi visto
  trilha           text,
  o_que_se_ve      text NOT NULL,
  por_que_importa  text,
  -- o encaminhamento: o próximo passo sugerido ao secretário
  proximo_passo    text NOT NULL,
  -- o que a equipe já fez no lugar (lixo recolhido, barreira de pedra) e se está resolvendo
  mitigacao        text,
  mitigacao_estado text CHECK (mitigacao_estado IN ('funcionando', 'incompleta')),
  foto_url         text,
  observado_em     timestamptz,
  altitude_m       real,
  geom             geometry(Point, 4674) NOT NULL,
  -- a ação de campo do mesmo lugar, quando já foi registrada no mapa principal
  acao_id          integer REFERENCES monitoramento.acoes (id) ON DELETE SET NULL,
  concluida_em     timestamptz,
  criada_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (regiao_id, codigo)
);

CREATE INDEX IF NOT EXISTS tela_acoes_abertas ON monitoramento.tela_acoes (regiao_id) WHERE concluida_em IS NULL;
CREATE INDEX IF NOT EXISTS tela_acoes_geom ON monitoramento.tela_acoes USING gist (geom);

-- só o servidor (a rota da TV e o script de importação) lê e grava: nenhuma política para o público
ALTER TABLE monitoramento.tela_acoes ENABLE ROW LEVEL SECURITY;

-- Conferir: SELECT prioridade, count(*) FROM monitoramento.tela_acoes WHERE concluida_em IS NULL GROUP BY 1;
-- Tirar uma ação da TV quando o próximo passo foi feito:
--   UPDATE monitoramento.tela_acoes SET concluida_em = now() WHERE regiao_id = 1 AND codigo = 'BJ 08';

-- =============================================================
-- ROLLBACK
-- =============================================================
-- DROP TABLE monitoramento.tela_acoes;
