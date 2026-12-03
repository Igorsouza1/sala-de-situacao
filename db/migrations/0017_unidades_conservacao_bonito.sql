-- =============================================================
-- Migration: 0017_unidades_conservacao_bonito
-- As unidades de conservação de Bonito (MS) como camada da região de Bonito no mapa
-- principal: traço fino e preenchimento quase transparente, para servir de fundo sem
-- disputar atenção com focos, alertas e ações. Abre ligada.
--
-- São 7 áreas: Parque Nacional da Serra da Bodoquena, Monumento Natural da Gruta do
-- Lago Azul, Monumento Natural do Rio Formoso e as RPPNs Fazenda São Geraldo, Estância
-- Mimosa, Fazenda São Pedro da Barra e Rancho Tucano. Ficam de fora as RPPNs Fazenda
-- Singapura e Fazenda América, que no cadastro são só um círculo em volta de um ponto,
-- e a RPPN Cabeceira do Prata, que fica em Jardim e só encosta na divisa.
--
-- Fonte: CNUC/MMA (limites.unidades_conservacao_cnuc do banco local do IHP), geometria
-- inteira de cada unidade (o Parque passa de Bonito), simplificada a 0,0002° (~20 m) e
-- gravada com 4 casas decimais (~11 m). A geometria vai em TWKB (hex) para o arquivo
-- ficar pequeno.
--
-- Entra como as camadas importadas: uma linha em layer_catalog (da região de Bonito,
-- dona = organização da região) e as feições em layer_data. Por ser camada da região,
-- clicar numa unidade mostra o fogo e o desmatamento só dela na Situação.
--
-- Só acrescenta: uma linha nova no catálogo e 7 feições novas. Não apaga nem altera
-- nada que já exista. Se a camada já existir (rodou antes), para com uma mensagem e
-- não grava nada. Tudo roda numa transação: se algo falhar, nada fica gravado.
--
-- Execução: Supabase SQL Editor
-- =============================================================

DO $$
DECLARE
  v_regioes INT;
  v_regiao  INT;
  v_tenant  UUID;
  v_layer   INT;
BEGIN
  -- a região de Bonito: a que diz "Bonito" como município (metadata.identity.municipio)
  SELECT count(*), min(id) INTO v_regioes, v_regiao
  FROM monitoramento.regioes
  WHERE translate(lower(metadata->'identity'->>'municipio'), 'íáâãéêóôõúç', 'iaaaeeooouc') = 'bonito';

  IF v_regioes <> 1 THEN
    RAISE EXCEPTION 'Esperava 1 região com município Bonito, achei %. Ajuste a busca da região antes de rodar.', v_regioes;
  END IF;

  IF EXISTS (SELECT 1 FROM monitoramento.layer_catalog WHERE slug = 'unidades-conservacao-bonito') THEN
    RAISE EXCEPTION 'A camada unidades-conservacao-bonito já existe. Nada foi gravado.';
  END IF;

  SELECT organization_id INTO v_tenant FROM monitoramento.regioes WHERE id = v_regiao;

  INSERT INTO monitoramento.layer_catalog (name, slug, regiao_id, tenant_id, scope, ordering, schema_config, visual_config)
  VALUES (
    'Unidades de conservação',
    'unidades-conservacao-bonito',
    v_regiao,
    v_tenant,
    'tenant',
    1, -- embaixo das outras camadas: é fundo
    jsonb_build_object(
      'source', 'cnuc',
      'fields', jsonb_build_array(
        jsonb_build_object('key', 'nome',   'type', 'text', 'label', 'Área'),
        jsonb_build_object('key', 'tipo',   'type', 'text', 'label', 'Tipo'),
        jsonb_build_object('key', 'gestao', 'type', 'text', 'label', 'Gestão')
      )
    ),
    jsonb_build_object(
      'category', 'Base Territorial',
      'defaultVisibility', true,
      'baseStyle', jsonb_build_object(
        'color', '#3f7d5a',
        'fillColor', '#3f7d5a',
        'fillOpacity', 0.08,
        'weight', 1,
        'opacity', 0.6
      ),
      'popupFields', jsonb_build_array(
        jsonb_build_object('key', 'nome', 'label', 'Área'),
        jsonb_build_object('key', 'tipo', 'label', 'Tipo')
      )
    )
  )
  RETURNING id INTO v_layer;

  INSERT INTO monitoramento.layer_data (layer_id, geom, properties, data_registro, tenant_id)
  SELECT
    v_layer,
    ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromTWKB(decode(v.twkb, 'hex')), 4674)), 3)),
    jsonb_build_object('nome', v.nome, 'tipo', v.tipo, 'gestao', v.gestao, 'criada_em', v.criada_em, 'cd_cnuc', v.cd_cnuc, 'fonte', 'CNUC/MMA'),
    NULL,
    v_tenant
  FROM (VALUES
    ('0000.00.0143', 'Parque Nacional da Serra da Bodoquena', 'Parque nacional', 'Federal (ICMBio)', 2000,
     '86000201ec01e59a45a3d719f401c001263c421f0c2d0b7104990158a701021316250a490c1f023b08070e450a0d160106050d23162b01210c332a49242736553ab1010e0d2a0f142b2621011509171c1f261520010a0f16072c00141e180a0530060e120a24093e3f3c0e1401101900290e111e0d22272a0a1005042916130d15060b120408091201321d1e041819380d241d011b0c17050b0211171f07130a8701161905171839041f141d0a4b4fad01477f33ab022a37679b012a6d5fa3011797033fd503f703870365cd03ab01a901e303d30bd901e5045a8f025e2540072c1318238e016f4077496f0aa7013343ab02b50172653487010b5f089101ab0181015b79c901265f6b5351792b1449ed0157cb013c0dac017f46179601a801a2013bb60104c0012e76739601fd0193017d840173411f122b2a131e0f282b020b061526312c4d286e709002ce01186e58158c014e172e25a2011320130c063017340626528e0121cc011c4a522a151c00160d140028071e0c2c053e3f3a213001601e543a5c53c6025b6c324e1bc4016d5e142a46349701a20228a80134a00139c40130ea01111c01a001528c025c4a6200be017192010a481501715c8301a4023810b40158e003a70288051bea03bf01c20251387f72870109310e4f00a202d001e4017bae042f15810124517c1eac0276203200344d035f3c511f5988013cfe01b5029a02048402419a014af8014c440894011010014607202438041600240f30043210282c20222d4e27c601414a0b415929031d67542d01a701c90f96453b773b313a93022c0a1ca3014995024c5314c3010e353181010bad0196011f689301786b19af030a1bdf028b0237970263170a63a00100da0165a80129643f36af01a80104c6023d224720ad01069f02e603cc012c2d01530f270b7d195317850101271b1d00110e1f032b2b3f0b2d193f2b3b1f3d031712790145124f024722850116393a4d144f03430f1d2113bd01e901c201713299010e773011033d588d0254454abf0117078501447f3955614a5b104f094d1a9f016837012f2a2928a1011107890162772f2467c101c902b102d80143b401394ee7016d2b703da4022f0339ca015dfe031b26151247082d0e086a7c84024514ab01d601238602a5012a673202549a0188017884016c2e1dd8012eb4017ab4010c72970112b30121398401870166068e015db80134da0119582d02198601375089010f711e85012d136a538601105892017a52503b9c015184013fae0142ea0199015c672c1d56309c010c4692015e69b8018d01b4023d1555500f64214440602254b2010b50f4032580014854580f168e019c01004a314ac4017018ae01b20158313e67107f4c5b118901'),
    ('0000.50.1515', 'Monumento Natural da Gruta do Lago Azul', 'Monumento natural', 'Estadual (Imasul)', 2001,
     '8600020217ef8945e1e719052309132935170f310b1b020d1c1d0209080c0e2d1415140b180018101834241e08660220031e0f1819031b06191914010424af013c0d33a601290125a402c20a05290d1b081b023746591049090f4835080901150a1303070f0023112308539a01081e05040a0c160f242a2d202b35151833520d3e023c081c100a3003020807060418080416011c2f'),
    ('0000.50.1571', 'Monumento Natural do Rio Formoso', 'Monumento natural', 'Estadual (Imasul)', 2003,
     '83000114b3ea4499e4192704090c390611224a1404253c070511080b04060c03030510080a071f11270b020a160c030c'),
    ('0000.50.2772', 'RPPN Fazenda São Geraldo', 'Reserva particular (RPPN)', 'Estadual (Imasul)', 2014,
     '830001d702ed8a45a5f719130015092f01022b09231d07250a090a0c4623040f101308110b3b021d104315830107130f110211123d0a13112f5f0b0f0e0d0b1f232d001e080203040608070a0c0e07080c0008080110141c0b0a0c08090401140a050a160e0803041a0809181202030c1402020e0c030c1006010b0b020714060a0104151014001106030810060f03090e051c1e2e02160b020b0a060010180a070c130905080810100308082401020b0806120b00081a0e161c0e0f011d1406060928010c120c09161822010105120607170a000006120503090c0003070c02080b181009040e06060308060a0902120600080f040e000f0c0108181201060c0802030806020b0e142a060718020814120a1a280c040405100802071a0a2c020318160408020011121142101c2112090a060c0f180d0511160f04190c041615050d1a111a05041310031013220f1611163b181507090e11041b0e07090b000b0a01080d030d040d0a070606000d1c05160f000d0603140612250806040508060807100a000d060114041c100a070b1f1001c802c1019f01e1024508061a1c02181603180e0e0222070e0212090a0206180a2f10052220402008100c00061a2006121120070904110d17010f2b151f0e0b00021a3c40492e001121370d231b0f150802200a160122181e140c0b080208130211090d231719132b4f111f0009140224331413000f160612220801081401061c120c0e0d0315080d1e0c221e1c0f1a120c1609101d003b1b0f0a021e12064d36293a3320000c2f0c0024130c230c0c30131421171700071224181b1213021715110806182301090a1709001c0504020a0a0102143c1c0a0c072e2b22291287011315040f03131f11051129121b5009201d1404020c12062e1516020605001b101f18071619180910211a15001b090d31322b17112a151c150d0b04052821126b0e1708070d3503090c1502'),
    ('0000.50.3172', 'RPPN Estância Mimosa', 'Reserva particular (RPPN)', 'Estadual (Imasul)', 2013,
     '83000125a5ff44a5cb19c4013d4cf90230d1020b0107240b062305170a1d0b040d0f1109000904191e0d08190001180e030e0a073802281128117828090630301630060606113c1903014c090e00560d1a8d0113138c01'),
    ('0000.50.2752', 'RPPN Fazenda São Pedro da Barra', 'Reserva particular (RPPN)', 'Estadual (Imasul)', 2003,
     '8300011e97d344d5de19280a081126230107170b030f2c190e116a0d13451b1501070e0d000d25130f1d5336082a141a0801021a1316001e07120f0c2505092419282212'),
    ('0000.50.2356', 'RPPN Rancho Tucano', 'Reserva particular (RPPN)', 'Estadual (Imasul)', 2011,
     '8600040110d9e944efe019000e06020a071000161e0c0f1125051d2319090618120a1a010e0f000b08010b130303090c11050b0d0a07100c060d0c0c161009050f010f153e050f11071b2215080523220512170f210f0921100e58101a2c0f1415010710052023070100012d200e14080b')
  ) AS v(cd_cnuc, nome, tipo, gestao, criada_em, twkb);

  RAISE NOTICE 'Camada % na região %: % unidades de conservação gravadas.', v_layer, v_regiao,
    (SELECT count(*) FROM monitoramento.layer_data WHERE layer_id = v_layer);
END $$;
