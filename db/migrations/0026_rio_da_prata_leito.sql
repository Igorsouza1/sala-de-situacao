-- =============================================================
-- Migration: 0026_rio_da_prata_leito
-- O traçado da camada "Rio da Prata" (seção Rios, migration 0025) passa a ser o da camada "Leito do Rio da Prata" que já está no
-- sistema: o leito mapeado pelo IHP (~91 km). O do OpenStreetMap tem 81 km e para antes.
--
-- Copia o leito na hora, simplificado como os outros rios (~11 m, o mesmo da 0025), e troca só o traçado e os km da camada
-- "Rio da Prata". Nome, cor, espessura e o resto da aparência ficam como estão. A camada "Leito do Rio da Prata" não é tocada.
-- Pode rodar mais de uma vez: cada vez deixa o Rio da Prata igual ao leito de agora.
--
-- Para com uma mensagem e não grava nada se: a região de Bonito não for única, a camada rio-da-prata (0025) não existir, ou a
-- camada "Leito do Rio da Prata" não existir ou estiver vazia. Tudo roda numa transação.
--
-- Execução: Supabase SQL Editor
-- =============================================================

DO $$
DECLARE
  v_regioes INT;
  v_regiao  INT;
  v_prata   INT;
  v_tenant  UUID;
  v_leito   GEOMETRY;
  v_antes   NUMERIC;
  v_depois  NUMERIC;
BEGIN
  -- a região de Bonito: a que diz "Bonito" como município (metadata.identity.municipio), como na 0020 e na 0025
  SELECT count(*), min(id) INTO v_regioes, v_regiao
  FROM monitoramento.regioes
  WHERE translate(lower(metadata->'identity'->>'municipio'), 'íáâãéêóôõúç', 'iaaaeeooouc') = 'bonito';

  IF v_regioes <> 1 THEN
    RAISE EXCEPTION 'Esperava 1 região com município Bonito, achei %. Nada foi gravado.', v_regioes;
  END IF;

  SELECT id, tenant_id INTO v_prata, v_tenant
  FROM monitoramento.layer_catalog
  WHERE slug = 'rio-da-prata' AND regiao_id = v_regiao AND schema_config->>'source' = 'rios-principais';

  IF v_prata IS NULL THEN
    RAISE EXCEPTION 'Não achei a camada Rio da Prata da seção Rios (rio-da-prata, migration 0025). Nada foi gravado.';
  END IF;

  -- o leito que já está no sistema, simplificado como os outros rios
  SELECT ST_Multi(ST_CollectionExtract(ST_SimplifyPreserveTopology(ST_LineMerge(ST_Union(ST_Force2D(ST_Transform(
           CASE WHEN ST_SRID(d.geom) = 0 THEN ST_SetSRID(d.geom, 4326) ELSE d.geom END, 4674)))), 0.0001), 2))
  INTO v_leito
  FROM monitoramento.layer_catalog c
  JOIN monitoramento.layer_data d ON d.layer_id = c.id
  WHERE c.regiao_id = v_regiao AND lower(trim(c.name)) = 'leito do rio da prata' AND d.geom IS NOT NULL;

  IF v_leito IS NULL OR ST_IsEmpty(v_leito) THEN
    RAISE EXCEPTION 'Não achei o traçado da camada "Leito do Rio da Prata" na região de Bonito. Nada foi gravado.';
  END IF;

  SELECT round((sum(ST_Length(geom::geography)) / 1000)::numeric, 1) INTO v_antes
  FROM monitoramento.layer_data WHERE layer_id = v_prata;

  DELETE FROM monitoramento.layer_data WHERE layer_id = v_prata;

  v_depois := round((ST_Length(v_leito::geography) / 1000)::numeric, 1);
  INSERT INTO monitoramento.layer_data (layer_id, geom, properties, data_registro, tenant_id)
  VALUES (
    v_prata,
    v_leito,
    jsonb_build_object('nome', 'Rio da Prata', 'ordem', 4, 'km', v_depois, 'fonte', 'IHP (leito mapeado)'),
    NULL,
    v_tenant
  );

  RAISE NOTICE 'Rio da Prata: era % km, agora % km (copiado da camada Leito do Rio da Prata).', coalesce(v_antes::text, 'vazio'), v_depois;
END $$;
