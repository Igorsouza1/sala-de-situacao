import { db } from '@/db'
import { sql } from 'drizzle-orm'
import type { Geometry } from 'geojson'
import type { AcaoTela, AlertaTela, Bbox, ClasseUnidade, EstacaoClima, EstacaoTela, FocoTela, ImovelTela, NuvensTela, UnidadeTela } from '@/lib/tela/boletim'
import { DIAS_GRAFICO, type FaixaNormal, type FormosoTela, type LinhaDeRio, type TelemetriaRio } from '@/lib/tela/rios'

// O que a tela (TV) precisa, numa leitura só. A tela mostra o MUNICÍPIO, não a região inteira: a região "Bonito e Rio da Prata"
// soma a bacia do Rio da Prata, e a TV fica na sala do secretário de Bonito. A área é a camada da região com "município" e o nome
// do município da região (metadata.identity.municipio) no nome, como "Municipio de Bonito"; região sem essa camada usa o contorno
// dela mesma. Focos e alertas são os ligados à região que caem dentro da área; o alerta conta só o pedaço de dentro.

/**
 * a área da tela, em SIRGAS 2000 (o sistema dos focos e dos alertas), só a parte de polígono, válida. A regra mora no banco
 * (monitoramento.tela_area, migration 0018) porque as funções do tempo (tela-clima-sync, tela-nuvens-sync) usam a mesma: a máscara
 * das nuvens e o "dentro do município" das estações batem com o contorno desenhado.
 */
const areaLimpa = (regiaoId: number) => sql`monitoramento.tela_area(${regiaoId})`

export interface AreaTela {
  id: number
  /** o nome que a tela mostra: o município ("Bonito"), ou o nome da região quando ela não tem município */
  nome: string
  uf: string | null
  brasaoUrl: string | null
  organizationId: string
  centro: [number, number]
  bbox: Bbox
  contorno: Geometry | null
}

export async function lerAreaTela(regiaoId: number): Promise<AreaTela | null> {
  const r = await db.execute<{
    id: number; nome: string; municipio: string | null; uf: string | null; brasao: string | null; organization_id: string
    lon: number; lat: number; xmin: number; ymin: number; xmax: number; ymax: number; contorno: Geometry | null
  }>(sql`
    WITH a AS (SELECT ${areaLimpa(regiaoId)} AS g)
    SELECT r.id, r.nome, r.organization_id,
      r.metadata->'identity'->>'municipio' AS municipio,
      r.metadata->'identity'->>'uf' AS uf,
      r.metadata->'identity'->>'brasaoUrl' AS brasao,
      ST_X(ST_PointOnSurface(a.g)) AS lon, ST_Y(ST_PointOnSurface(a.g)) AS lat,
      ST_XMin(a.g) AS xmin, ST_YMin(a.g) AS ymin, ST_XMax(a.g) AS xmax, ST_YMax(a.g) AS ymax,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(a.g, 0.0003), 5)::json AS contorno
    FROM monitoramento.regioes r CROSS JOIN a
    WHERE r.id = ${regiaoId} AND a.g IS NOT NULL AND NOT ST_IsEmpty(a.g)
  `)
  const row = r.rows[0]
  if (!row) return null
  return {
    id: row.id,
    nome: row.municipio?.trim() || row.nome,
    uf: row.uf,
    brasaoUrl: row.brasao,
    organizationId: row.organization_id,
    centro: [Number(row.lon), Number(row.lat)],
    bbox: [Number(row.xmin), Number(row.ymin), Number(row.xmax), Number(row.ymax)],
    contorno: row.contorno,
  }
}

/**
 * Os limites dos municípios vizinhos (monitoramento.municipios, migration 0016), só como linhas, para o traço leve do entorno.
 * Vão só os pedaços que a TV pode mostrar: perto da área (uma janela de 60% do tamanho dela para cada lado) e fora da faixa de
 * 300 m em volta dela, porque ali quem fala é o contorno do município (as duas malhas não batem ponto a ponto, e o tracejado
 * ficaria tremendo ao lado do fio branco). Simplificado a ~100 m, com 4 casas: ~68 KB para os 7 vizinhos de Bonito.
 */
export async function lerVizinhosTela(regiaoId: number): Promise<Geometry | null> {
  const r = await db.execute<{ linhas: Geometry | null }>(sql`
    WITH a AS (SELECT ${areaLimpa(regiaoId)} AS g),
    j AS (
      SELECT a.g,
        ST_Expand(ST_Envelope(a.g), 0.6 * GREATEST(ST_XMax(a.g) - ST_XMin(a.g), ST_YMax(a.g) - ST_YMin(a.g))) AS janela,
        ST_Buffer(ST_SimplifyPreserveTopology(a.g, 0.0003), 0.003) AS perto
      FROM a WHERE a.g IS NOT NULL AND NOT ST_IsEmpty(a.g)
    ),
    proprio AS (
      SELECT translate(lower(metadata->'identity'->>'municipio'), 'íáâãéêóôõúç', 'iaaaeeooouc') AS nome
      FROM monitoramento.regioes WHERE id = ${regiaoId}
    ),
    bordas AS (
      SELECT m.cd_mun, ST_Intersection(ST_SimplifyPreserveTopology(ST_Boundary(m.geom), 0.001), j.janela) AS g
      FROM monitoramento.municipios m CROSS JOIN j LEFT JOIN proprio p ON true
      WHERE m.geom && j.janela
        AND (p.nome IS NULL OR translate(lower(m.nome), 'íáâãéêóôõúç', 'iaaaeeooouc') <> p.nome)
    ),
    -- a divisa entre dois vizinhos vem nos dois: fica só uma vez (desenhada duas, os traços se desencontram e a linha parece cheia)
    unicas AS (
      SELECT COALESCE(ST_Difference(b.g, (SELECT ST_Buffer(ST_Union(o.g), 0.002) FROM bordas o WHERE o.cd_mun < b.cd_mun)), b.g) AS g
      FROM bordas b
    ),
    linhas AS (SELECT ST_Difference(u.g, j.perto) AS g FROM unicas u CROSS JOIN j)
    -- os pedaços emendados: o tracejado corre sem recomeçar a cada pedaço
    SELECT ST_AsGeoJSON(ST_LineMerge(ST_CollectionExtract(ST_Collect(g), 2)), 4)::json AS linhas
    FROM linhas WHERE NOT ST_IsEmpty(g)
  `)
  const linhas = r.rows[0]?.linhas
  return linhas && "coordinates" in linhas && linhas.coordinates.length > 0 ? linhas : null
}

/**
 * As unidades de conservação da região (a camada do catálogo com schema_config.source = 'cnuc', migration 0017), cada uma com a
 * classe que dá a cor no mapa. Já vêm simplificadas a ~20 m no banco (~19 KB para as 7 de Bonito); sem a camada, lista vazia.
 */
export async function lerUnidadesTela(regiaoId: number): Promise<UnidadeTela[]> {
  const r = await db.execute<{ classe: ClasseUnidade; geometria: Geometry }>(sql`
    SELECT
      CASE
        WHEN d.properties->>'tipo' ILIKE 'parque%' THEN 'parque'
        WHEN d.properties->>'tipo' ILIKE 'monumento%' THEN 'monumento'
        ELSE 'reserva'
      END AS classe,
      ST_AsGeoJSON(ST_CollectionExtract(d.geom, 3), 4)::json AS geometria
    FROM monitoramento.layer_catalog c
    JOIN monitoramento.layer_data d ON d.layer_id = c.id
    WHERE c.regiao_id = ${regiaoId} AND c.schema_config->>'source' = 'cnuc'
  `)
  return r.rows.filter((u) => u.geometria).map((u) => ({ classe: u.classe, geometria: u.geometria }))
}

export async function lerFocosTela(regiaoId: number): Promise<FocoTela[]> {
  const r = await db.execute<{ lat: number; lon: number; data: string; hora: string | null; cod_imovel: string | null }>(sql`
    WITH a AS (SELECT ${areaLimpa(regiaoId)} AS g)
    SELECT f.latitude AS lat, f.longitude AS lon, f.acq_date::text AS data, f.acq_time AS hora, f.cod_imovel
    FROM monitoramento.raw_firms f CROSS JOIN a
    WHERE f.acq_date >= CURRENT_DATE - 31
      AND EXISTS (SELECT 1 FROM monitoramento.firms_regioes fr WHERE fr.firm_id = f.id AND fr.regiao_id = ${regiaoId})
      AND ST_Intersects(f.geom, a.g)
    ORDER BY f.acq_date DESC
  `)
  return r.rows
    .filter((f) => f.lat != null && f.lon != null && f.data)
    .map((f) => ({ lat: Number(f.lat), lon: Number(f.lon), data: f.data, hora: f.hora, codImovel: f.cod_imovel }))
}

/**
 * Os imóveis rurais do CAR com foco ou com alerta de desmatamento nos últimos 30 dias (a mesma janela e os mesmos filtros de
 * lerFocosTela e lerAlertasTela), cada um com o desenho, a caixa e o histórico dos três últimos anos.
 * - O foco entra no imóvel pelo código que o firms-sync gravou nele (um imóvel só por foco, como no resto do Prisma); o histórico
 *   dos focos conta pelo desenho, com o índice espacial dos focos.
 * - O alerta não tem código de imóvel: entra pelo desenho, com os hectares de dentro do município que caem dentro do imóvel. O
 *   histórico do desmatamento soma, por ano, os hectares dos alertas da região dentro do imóvel.
 * O histórico conta só a parte do imóvel dentro do município; os alertas do mês já vêm recortados por ele (como em lerAlertasTela).
 * Mais o dia do foco e do alerta mais antigos da região, para o histórico não mostrar como zero um ano de que não temos dado.
 */
export async function lerImoveisTela(
  regiaoId: number,
  /** alertas que entram como se fossem do mês, fora da janela (só o exemplo do ambiente de teste: app/api/tela/boletim) */
  alertasExtras: number[] = [],
): Promise<{ imoveis: ImovelTela[]; focosDesde: string | null; desmatamentoDesde: string | null }> {
  const extras = alertasExtras.length ? sql`d.id IN (${sql.join(alertasExtras.map((id) => sql`${id}`), sql`, `)})` : sql`false`
  const [r, desde] = await Promise.all([
    db.execute<{
      cod: string; nome: string | null; num_area: number | null; xmin: number; ymin: number; xmax: number; ymax: number
      lon: number; lat: number; geometria: Geometry | null
      focos_anos: { ano: number; focos: number }[] | null
      alertas: { id: string; ha: number }[] | null
      desmate_anos: { ano: number; ha: number }[] | null
    }>(sql`
      WITH a AS (SELECT ${areaLimpa(regiaoId)} AS g),
      com_foco AS (
        SELECT DISTINCT f.cod_imovel
        FROM monitoramento.raw_firms f CROSS JOIN a
        WHERE f.acq_date >= CURRENT_DATE - 31 AND f.cod_imovel IS NOT NULL
          AND EXISTS (SELECT 1 FROM monitoramento.firms_regioes fr WHERE fr.firm_id = f.id AND fr.regiao_id = ${regiaoId})
          AND ST_Intersects(f.geom, a.g)
      ),
      -- os alertas do mês, só o pedaço dentro do município (como lerAlertasTela)
      alertas AS (
        SELECT d.id, ST_CollectionExtract(ST_Intersection(ST_MakeValid(ST_Transform(d.geom, 4674)), a.g), 3) AS g
        FROM monitoramento.desmatamento d CROSS JOIN a
        WHERE (d.detectat >= to_char(CURRENT_DATE - 31, 'YYYY-MM-DD') OR ${extras})
          AND d.geom IS NOT NULL
          AND EXISTS (SELECT 1 FROM monitoramento.desmatamento_regioes dr WHERE dr.desmatamento_id = d.id AND dr.regiao_id = ${regiaoId})
          AND ST_Intersects(ST_Transform(d.geom, 4674), a.g)
      ),
      com_alerta AS (
        SELECT DISTINCT p.cod_imovel
        FROM alertas al JOIN monitoramento.propriedades p ON ST_Intersects(p.geom, al.g)
        WHERE p.cod_imovel IS NOT NULL AND NOT ST_IsEmpty(al.g)
      ),
      p AS (
        -- o mesmo código pode vir em mais de uma linha (importações repetidas): fica a de maior área
        SELECT DISTINCT ON (p.cod_imovel) p.cod_imovel, NULLIF(trim(p.nome), '') AS nome, p.num_area,
          ST_CollectionExtract(ST_MakeValid(ST_Transform(p.geom, 4674)), 3) AS g
        FROM monitoramento.propriedades p
        JOIN (SELECT cod_imovel FROM com_foco UNION SELECT cod_imovel FROM com_alerta) c ON c.cod_imovel = p.cod_imovel
        WHERE p.geom IS NOT NULL AND NOT ST_IsEmpty(p.geom)
        ORDER BY p.cod_imovel, p.num_area DESC NULLS LAST
      ),
      -- a parte do imóvel dentro do município: o histórico conta só ela (o imóvel que atravessa a divisa não traz o desmatamento
      -- nem os focos do vizinho; pedido: "somente os desmatamentos de Bonito, nenhum além deles")
      pd AS (
        SELECT p.*, ST_CollectionExtract(ST_Intersection(p.g, a.g), 3) AS dentro
        FROM p CROSS JOIN a
      )
      SELECT p.cod_imovel AS cod, p.nome, p.num_area,
        ST_XMin(p.g) AS xmin, ST_YMin(p.g) AS ymin, ST_XMax(p.g) AS xmax, ST_YMax(p.g) AS ymax,
        ST_X(ST_PointOnSurface(p.g)) AS lon, ST_Y(ST_PointOnSurface(p.g)) AS lat,
        ST_AsGeoJSON(ST_SimplifyPreserveTopology(p.g, 0.00005), 6)::json AS geometria,
        (
          SELECT json_agg(json_build_object('ano', x.ano, 'focos', x.n) ORDER BY x.ano)
          FROM (
            SELECT extract(year FROM r.acq_date)::int AS ano, count(*)::int AS n
            FROM monitoramento.raw_firms r
            WHERE r.acq_date >= make_date(extract(year FROM CURRENT_DATE)::int - 2, 1, 1)
              AND ST_Intersects(r.geom, p.dentro)
              AND EXISTS (SELECT 1 FROM monitoramento.firms_regioes fr WHERE fr.firm_id = r.id AND fr.regiao_id = ${regiaoId})
            GROUP BY 1
          ) x
        ) AS focos_anos,
        (
          SELECT json_agg(json_build_object('id', x.id::text, 'ha', x.ha))
          FROM (
            SELECT al.id, ST_Area(ST_Intersection(al.g, p.g)::geography) / 10000 AS ha
            FROM alertas al
            WHERE NOT ST_IsEmpty(al.g) AND ST_Intersects(al.g, p.g)
          ) x
        ) AS alertas,
        (
          SELECT json_agg(json_build_object('ano', x.ano, 'ha', x.ha) ORDER BY x.ano)
          FROM (
            SELECT left(d.detectat, 4)::int AS ano,
              sum(ST_Area(ST_Intersection(ST_MakeValid(ST_Transform(d.geom, 4674)), p.dentro)::geography)) / 10000 AS ha
            FROM monitoramento.desmatamento d
            WHERE d.detectat >= (extract(year FROM CURRENT_DATE)::int - 2)::text
              AND d.geom IS NOT NULL
              AND EXISTS (SELECT 1 FROM monitoramento.desmatamento_regioes dr WHERE dr.desmatamento_id = d.id AND dr.regiao_id = ${regiaoId})
              AND ST_Intersects(ST_Transform(d.geom, 4674), p.dentro)
            GROUP BY 1
          ) x
        ) AS desmate_anos
      FROM pd p
    `),
    db.execute<{ focos: string | null; desmatamento: string | null }>(sql`
      SELECT
        (SELECT min(f.acq_date)::text FROM monitoramento.firms_regioes fr JOIN monitoramento.raw_firms f ON f.id = fr.firm_id
          WHERE fr.regiao_id = ${regiaoId}) AS focos,
        (SELECT left(min(d.detectat), 10) FROM monitoramento.desmatamento_regioes dr JOIN monitoramento.desmatamento d ON d.id = dr.desmatamento_id
          WHERE dr.regiao_id = ${regiaoId}) AS desmatamento
    `),
  ])
  return {
    focosDesde: desde.rows[0]?.focos ?? null,
    desmatamentoDesde: desde.rows[0]?.desmatamento ?? null,
    imoveis: r.rows.map((i) => ({
      cod: i.cod,
      nome: i.nome,
      areaHa: i.num_area == null ? null : Number(i.num_area),
      bbox: [Number(i.xmin), Number(i.ymin), Number(i.xmax), Number(i.ymax)] as Bbox,
      centro: [Number(i.lon), Number(i.lat)] as [number, number],
      geometria: i.geometria,
      focosPorAno: (i.focos_anos ?? []).map((a) => ({ ano: Number(a.ano), focos: Number(a.focos) })),
      alertas: (i.alertas ?? []).map((a) => ({ id: String(a.id), ha: Number(a.ha) })),
      desmatePorAno: (i.desmate_anos ?? []).map((a) => ({ ano: Number(a.ano), ha: Number(a.ha) })),
    })),
  }
}

export async function lerAlertasTela(regiaoId: number): Promise<AlertaTela[]> {
  const r = await db.execute<{ id: number; ha: number | null; data: string; lon: number; lat: number; geometria: Geometry | null }>(sql`
    WITH a AS (SELECT ${areaLimpa(regiaoId)} AS g),
    dentro AS (
      SELECT d.id, left(d.detectat, 10) AS data,
        ST_CollectionExtract(ST_Intersection(ST_MakeValid(ST_Transform(d.geom, 4674)), a.g), 3) AS g
      FROM monitoramento.desmatamento d CROSS JOIN a
      WHERE d.detectat >= to_char(CURRENT_DATE - 366, 'YYYY-MM-DD')
        AND d.geom IS NOT NULL
        AND EXISTS (SELECT 1 FROM monitoramento.desmatamento_regioes dr WHERE dr.desmatamento_id = d.id AND dr.regiao_id = ${regiaoId})
        AND ST_Intersects(ST_Transform(d.geom, 4674), a.g)
    )
    SELECT id, data, ST_Area(g::geography) / 10000 AS ha,
      ST_X(ST_PointOnSurface(g)) AS lon, ST_Y(ST_PointOnSurface(g)) AS lat,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(g, 0.00005), 6)::json AS geometria
    FROM dentro
    WHERE NOT ST_IsEmpty(g)
    ORDER BY data DESC
  `)
  return r.rows.map((a) => ({
    id: String(a.id),
    ha: Number(a.ha ?? 0),
    data: a.data,
    centro: [Number(a.lon), Number(a.lat)] as [number, number],
    geometria: a.geometria,
  }))
}

/**
 * A última coleta de cada estação da organização. A estação que tem ponto no mapa (camada com o mesmo nome) e cai fora da área
 * não entra: a TV de Bonito não fala de rio de outro município.
 */
/** o Balneário Municipal de Bonito, no Rio Formoso, onde a coleta é feita (o catálogo não tem o ponto; banco do IHP, balnearios_passeios) */
const PONTO_FORMOSO: [number, number] = [-56.44781, -21.17427]

/** as estações de telemetria da ANA na tela: onde ficam e como se chamam (a tabela só guarda o código e as leituras) */
const TELEMETRIA_RIOS: { estacao: string; nome: string; onde: string; ponto: [number, number] }[] = [
  { estacao: '66900000', nome: 'Rio Miranda', onde: 'Estrada MT-738', ponto: [-56.0911, -20.7619] },
]

/**
 * O nível dos rios pela telemetria da ANA (tela-rios-sync, migration 0021), hora a hora no último mês, da mais velha para a mais
 * nova: o nível e a vazão da última leitura da hora, a chuva somada na hora (a ANA manda a de cada 15 minutos). Estação sem
 * leitura nenhuma fica de fora; sem a tabela, a consulta falha e a rota segue sem rios.
 */
export async function lerRiosTela(): Promise<TelemetriaRio[]> {
  const r = await db.execute<{ estacao: string; quando: string; cm: number | null; vazao: number | null; chuva: number | null }>(sql`
    SELECT estacao, max(leitura_em) AS quando,
      (array_agg(nivel_cm ORDER BY leitura_em DESC) FILTER (WHERE nivel_cm IS NOT NULL))[1] AS cm,
      (array_agg(vazao_m3s ORDER BY leitura_em DESC) FILTER (WHERE vazao_m3s IS NOT NULL))[1] AS vazao,
      sum(chuva_mm) AS chuva
    FROM monitoramento.tela_rio_leituras
    WHERE leitura_em >= now() - make_interval(days => ${DIAS_GRAFICO + 1})
      AND estacao IN (${sql.join(TELEMETRIA_RIOS.map((t) => sql`${t.estacao}`), sql`, `)})
    GROUP BY estacao, date_trunc('hour', leitura_em)
  `)
  const n = (v: number | null) => (v == null ? null : Number(v))
  return TELEMETRIA_RIOS.map((t) => ({
    ...t,
    leituras: r.rows
      .filter((l) => l.estacao === t.estacao && l.cm != null)
      .map((l) => ({ quando: new Date(l.quando).toISOString(), cm: Number(l.cm), vazao: n(l.vazao), chuva: n(l.chuva) }))
      .sort((a, b) => a.quando.localeCompare(b.quando)),
  })).filter((t) => t.leituras.length > 0)
}

/**
 * O Formoso dia a dia, da planilha do Balneário Municipal (formoso-sync, migration 0022): o último mês (transparência, régua,
 * chuva e o que a equipe anotou) e o normal de cada mês. O normal vem de 2024 para cá: antes a régua era anotada em centímetros.
 * Medida fora do que faz sentido (transparência de 15 m, régua em cm) fica de fora, como erro de digitação.
 */
export async function lerFormosoTela(organizationId: string): Promise<FormosoTela> {
  const [dias, normal] = await Promise.all([
    db.execute<{ data: string; t: number | null; n: number | null; c: number | null; obs: string | null }>(sql`
      SELECT data::text AS data, secchi_vertical::float8 AS t, nivel_agua::float8 AS n, pluviometria::float8 AS c, observacao AS obs
      FROM monitoramento.balneario_municipal
      WHERE tenant_id = ${organizationId}::uuid
        AND data >= (now() AT TIME ZONE 'America/Campo_Grande')::date - ${DIAS_GRAFICO + 1}::int
      ORDER BY data
    `),
    db.execute<{ mes: number; t: number[] | null; n: number[] | null }>(sql`
      SELECT extract(month FROM data)::int AS mes,
        percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY secchi_vertical::float8)
          FILTER (WHERE secchi_vertical > 0 AND secchi_vertical <= 10) AS t,
        percentile_cont(ARRAY[0.1, 0.5, 0.9]) WITHIN GROUP (ORDER BY nivel_agua::float8)
          FILTER (WHERE nivel_agua > 0 AND nivel_agua < 5) AS n
      FROM monitoramento.balneario_municipal
      WHERE tenant_id = ${organizationId}::uuid AND data >= '2024-01-01'
      GROUP BY 1
    `),
  ])
  const ok = (v: number | null, max: number) => (v != null && Number.isFinite(Number(v)) && Number(v) > 0 && Number(v) <= max ? Number(v) : null)
  const faixa = (p: number[] | null): FaixaNormal | null => (p && p.length === 3 && p.every((v) => v != null) ? { p10: Number(p[0]), p50: Number(p[1]), p90: Number(p[2]) } : null)
  const porMes = new Map(normal.rows.map((m) => [Number(m.mes) - 1, { transparencia: faixa(m.t), nivel: faixa(m.n) }]))
  return {
    dias: dias.rows.map((d) => ({
      data: d.data,
      transparencia: ok(d.t, 10),
      nivel: ok(d.n, 5),
      chuva: d.c == null || !Number.isFinite(Number(d.c)) || Number(d.c) < 0 ? null : Number(d.c),
      observacao: d.obs?.trim() || null,
    })),
    normal: Array.from({ length: 12 }, (_, i) => porMes.get(i) ?? { transparencia: null, nivel: null }),
  }
}

/**
 * os rios principais (os que se chamam "Rio", sem os córregos), simplificados para a TV: ficam sempre à vista e o da vez acende na
 * cena dos rios. Vêm das camadas de cada rio (migration 0025, uma por rio, marcadas `source = rios-principais`) ou, antes dela
 * rodar, da camada única dos rios (0020). Sem nenhuma, vazia
 */
export async function lerLinhasDosRios(regiaoId: number): Promise<LinhaDeRio[]> {
  const r = await db.execute<{ nome: string; geometria: Geometry }>(sql`
    SELECT d.properties->>'nome' AS nome, ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(d.geom, 4674), 0.0003), 4)::json AS geometria
    FROM monitoramento.layer_catalog c
    JOIN monitoramento.layer_data d ON d.layer_id = c.id
    WHERE c.regiao_id = ${regiaoId} AND (c.slug = 'rios-bonito' OR c.schema_config->>'source' = 'rios-principais')
      AND d.properties->>'nome' LIKE 'Rio %'
  `)
  return r.rows.filter((l) => l.geometria).map((l) => ({ nome: l.nome, geometria: l.geometria }))
}

export async function lerEstacoesTela(regiaoId: number, organizationId: string): Promise<EstacaoTela[]> {
  const r = await db.execute<{ chave: EstacaoTela['chave']; data: string | null; turbidez: string | null; secchi: string | null; visibilidade: string | null; fora: boolean; lon: number | null; lat: number | null }>(sql`
    WITH a AS (SELECT ${areaLimpa(regiaoId)} AS g),
    pontos AS (
      SELECT c.slug, ST_Transform(CASE WHEN ST_SRID(d.geom) = 0 THEN ST_SetSRID(d.geom, 4326) ELSE d.geom END, 4674) AS g
      FROM monitoramento.layer_catalog c
      JOIN monitoramento.layer_data d ON d.layer_id = c.id
      WHERE c.regiao_id = ${regiaoId} AND c.slug IN ('deque-de-pedras', 'ponte-do-cure') AND d.geom IS NOT NULL
    ),
    fora AS (
      -- onde a estação fica (o ponto do catálogo, para o mapa) e se ela cai fora do município
      SELECT p.slug, bool_and(NOT ST_Intersects(p.g, a.g)) AS fora,
        ST_X(ST_PointOnSurface(ST_Collect(p.g))) AS lon, ST_Y(ST_PointOnSurface(ST_Collect(p.g))) AS lat
      FROM pontos p CROSS JOIN a
      GROUP BY p.slug
    )
    SELECT 'formoso' AS chave, data::text, turbidez::text, secchi_vertical::text AS secchi, NULL AS visibilidade, false AS fora,
      ${PONTO_FORMOSO[0]}::float8 AS lon, ${PONTO_FORMOSO[1]}::float8 AS lat FROM (
      SELECT data, turbidez, secchi_vertical FROM monitoramento.balneario_municipal
      -- a planilha do Formoso mede a transparência (Secchi), não a turbidez
      WHERE tenant_id = ${organizationId}::uuid AND (turbidez IS NOT NULL OR secchi_vertical IS NOT NULL) ORDER BY data DESC NULLS LAST LIMIT 1) b
    UNION ALL
    SELECT 'prata', data::text, turbidez::text, secchi_vertical::text, NULL, COALESCE((SELECT fora FROM fora WHERE slug = 'deque-de-pedras'), false),
      (SELECT lon FROM fora WHERE slug = 'deque-de-pedras'), (SELECT lat FROM fora WHERE slug = 'deque-de-pedras') FROM (
      SELECT data, turbidez, secchi_vertical FROM monitoramento.deque_de_pedras
      WHERE tenant_id = ${organizationId}::uuid AND (turbidez IS NOT NULL OR secchi_vertical IS NOT NULL) ORDER BY data DESC NULLS LAST LIMIT 1) d
    UNION ALL
    SELECT 'cure', data::text, NULL, NULL, visibilidade, COALESCE((SELECT fora FROM fora WHERE slug = 'ponte-do-cure'), false),
      (SELECT lon FROM fora WHERE slug = 'ponte-do-cure'), (SELECT lat FROM fora WHERE slug = 'ponte-do-cure') FROM (
      SELECT data, visibilidade FROM monitoramento.ponte_do_cure
      WHERE tenant_id = ${organizationId}::uuid ORDER BY data DESC NULLS LAST LIMIT 1) p
  `)
  const NOMES: Record<EstacaoTela['chave'], string> = { formoso: 'Rio Formoso', prata: 'Rio da Prata', cure: 'Ponte do Cure' }
  return r.rows
    .filter((e) => !e.fora)
    .map((e) => ({
      chave: e.chave,
      nome: NOMES[e.chave],
      data: e.data,
      turbidez: e.turbidez == null ? null : Number(e.turbidez),
      secchi: e.secchi == null ? null : Number(e.secchi),
      visibilidade: e.visibilidade,
      ponto: e.lon == null || e.lat == null ? null : [Number(e.lon), Number(e.lat)] as [number, number],
    }))
}

/** A região da tela quando o endereço não diz qual: a de Bonito, se a pessoa a vê (é onde a primeira TV fica); senão, a primeira. */
export async function regiaoPadraoDaTela(tenantId: string, isSuperadmin: boolean): Promise<number | null> {
  const r = await db.execute<{ id: number }>(sql`
    SELECT id FROM monitoramento.regioes
    WHERE ${isSuperadmin ? sql`true` : sql`organization_id = ${tenantId}::uuid`}
    ORDER BY (nome ILIKE '%bonito%') DESC, id
    LIMIT 1
  `)
  return r.rows[0]?.id ?? null
}

/**
 * As estações de tempo dentro do município, como a função tela-clima-sync deixou (migration 0018): da mais perto da sede para a
 * mais longe, só as de leitura válida (a estação desligada, ou a leitura velha porque a função parou, some sozinha).
 */
export async function lerClimaTela(regiaoId: number): Promise<EstacaoClima[]> {
  const r = await db.execute<{
    estacao: string; lon: number; lat: number; temperatura: number | null; t_max_24h: number | null; t_min_24h: number | null
    chuva_24h: number | null; chuva_agora: number | null; vento_de: number | null; vento_kmh: number | null; leitura_em: string | Date
    chuva_horas: { fim: string; mm: number }[] | null
  }>(sql`
    -- a chuva por hora pela linha inteira em JSON: a coluna é da migration 0019, e sem ela a TV continua (só sem as horas)
    SELECT estacao, lon, lat, temperatura, t_max_24h, t_min_24h, chuva_24h, chuva_agora, vento_de, vento_kmh, leitura_em,
           to_jsonb(e) -> 'chuva_horas' AS chuva_horas
    FROM monitoramento.tela_clima_estacoes e
    WHERE regiao_id = ${regiaoId} AND vale_ate > now() AND leitura_em IS NOT NULL
    ORDER BY distancia_km NULLS LAST, estacao
  `)
  const n = (v: number | null) => (v == null ? null : Number(v))
  return r.rows.map((e) => ({
    id: e.estacao,
    ponto: [Number(e.lon), Number(e.lat)],
    temperatura: n(e.temperatura),
    tMax24h: n(e.t_max_24h),
    tMin24h: n(e.t_min_24h),
    chuva24h: n(e.chuva_24h),
    chuvaAgora: n(e.chuva_agora),
    chuvaHoras: Array.isArray(e.chuva_horas) ? e.chuva_horas.map((h) => ({ fim: String(h.fim), mm: Number(h.mm) })) : null,
    ventoDe: n(e.vento_de),
    ventoKmh: n(e.vento_kmh),
    leituraEm: new Date(e.leitura_em).toISOString(),
  }))
}

/** as imagens das nuvens que a função tela-nuvens-sync deixou prontas: as 6 mais novas, da mais velha para a mais nova */
export async function lerNuvensTela(regiaoId: number): Promise<NuvensTela | null> {
  const r = await db.execute<{ quando: string | Date; url: string; cantos: NuvensTela['cantos']; leitura: NuvensTela['quadros'][number]['leitura'] }>(sql`
    SELECT quando, url, cantos, leitura FROM monitoramento.tela_nuvens
    WHERE regiao_id = ${regiaoId} AND jsonb_typeof(cantos) = 'array' AND jsonb_typeof(leitura) = 'object'
    ORDER BY quando DESC
    LIMIT 6
  `)
  if (r.rows.length === 0) return null
  const quadros = r.rows.map((q) => ({ quando: new Date(q.quando).toISOString(), url: q.url, leitura: q.leitura })).reverse()
  // os cantos da imagem mais nova (mudam só se a área da região mudar)
  return { cantos: r.rows[0].cantos, quadros }
}

/**
 * as ações em aberto para o secretário (monitoramento.tela_acoes, migration 0023), com a fazenda onde cada uma foi vista: o menor
 * imóvel do CAR que contém o ponto (o mesmo código pode vir em mais de uma linha, de importações repetidas; o menor também é o mais
 * específico quando um imóvel grande engloba outro). "Fora do município" é pelo mesmo contorno que a tela desenha
 */
export async function lerAcoesTela(regiaoId: number): Promise<AcaoTela[]> {
  const r = await db.execute<{
    id: number; codigo: string; prioridade: AcaoTela['prioridade']; titulo: string; o_que_se_ve: string; por_que_importa: string | null
    proximo_passo: string; mitigacao: string | null; mitigacao_estado: AcaoTela['mitigacaoEstado']; foto_url: string | null
    observado_em: string | Date | null; lon: number; lat: number; fora: boolean
    cod: string | null; nome: string | null; num_area: number | null; xmin: number | null; ymin: number | null; xmax: number | null
    ymax: number | null; geometria: Geometry | null
  }>(sql`
    SELECT a.id, a.codigo, a.prioridade, a.titulo, a.o_que_se_ve, a.por_que_importa, a.proximo_passo, a.mitigacao, a.mitigacao_estado,
      a.foto_url, a.observado_em, ST_X(a.geom) AS lon, ST_Y(a.geom) AS lat,
      -- fora do município: a equipe marcou (migration 0024, lida pela linha em JSON: sem ela vale só o contorno) ou o contorno diz
      coalesce((to_jsonb(a) ->> 'fora_do_municipio')::boolean, false)
        OR NOT coalesce(ST_Intersects(a.geom, ${areaLimpa(regiaoId)}), true) AS fora,
      f.cod, f.nome, f.num_area, ST_XMin(f.g) AS xmin, ST_YMin(f.g) AS ymin, ST_XMax(f.g) AS xmax, ST_YMax(f.g) AS ymax,
      ST_AsGeoJSON(ST_SimplifyPreserveTopology(f.g, 0.00005), 6)::json AS geometria
    FROM monitoramento.tela_acoes a
    LEFT JOIN LATERAL (
      SELECT p.cod_imovel AS cod, NULLIF(trim(p.nome), '') AS nome, p.num_area,
        ST_CollectionExtract(ST_MakeValid(ST_Transform(p.geom, 4674)), 3) AS g
      FROM monitoramento.propriedades p
      WHERE p.geom IS NOT NULL AND p.cod_imovel IS NOT NULL AND ST_Intersects(p.geom, ST_Transform(a.geom, ST_SRID(p.geom)))
      ORDER BY p.num_area ASC NULLS LAST
      LIMIT 1
    ) f ON true
    WHERE a.regiao_id = ${regiaoId} AND a.concluida_em IS NULL
    ORDER BY a.observado_em DESC NULLS LAST, a.codigo
  `)
  const n = (v: number | null) => (v == null ? null : Number(v))
  return r.rows.map((a) => ({
    id: Number(a.id),
    codigo: a.codigo,
    prioridade: a.prioridade,
    titulo: a.titulo,
    oQueSeVe: a.o_que_se_ve,
    porQueImporta: a.por_que_importa,
    proximoPasso: a.proximo_passo,
    mitigacao: a.mitigacao,
    mitigacaoEstado: a.mitigacao_estado,
    fotoUrl: a.foto_url,
    observadoEm: a.observado_em == null ? null : new Date(a.observado_em).toISOString(),
    ponto: [Number(a.lon), Number(a.lat)] as [number, number],
    foraDoMunicipio: Boolean(a.fora),
    fazenda: a.cod
      ? {
          cod: a.cod,
          nome: a.nome,
          areaHa: n(a.num_area),
          bbox: [Number(a.xmin), Number(a.ymin), Number(a.xmax), Number(a.ymax)] as Bbox,
          geometria: a.geometria,
        }
      : null,
  }))
}
