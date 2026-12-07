import { db } from "@/db";
import { organizationsInMonitoramento, acoesInMonitoramento, fotosAcoesInMonitoramento } from "@/db/schema";
import { asc, desc, eq, sql, inArray } from "drizzle-orm";

export async function listOrganizationsInDb() {
  return db
    .select({
      id: organizationsInMonitoramento.id,
      name: organizationsInMonitoramento.name,
      slug: organizationsInMonitoramento.slug,
      maxRegions: organizationsInMonitoramento.maxRegions,
      createdAt: organizationsInMonitoramento.createdAt,
    })
    .from(organizationsInMonitoramento)
    .orderBy(asc(organizationsInMonitoramento.createdAt));
}

export async function createOrganizationInDb(input: { name: string; maxRegions: number; slug?: string | null }) {
  const [created] = await db
    .insert(organizationsInMonitoramento)
    .values({ name: input.name, maxRegions: input.maxRegions, slug: input.slug ?? null })
    .returning({
      id: organizationsInMonitoramento.id,
      name: organizationsInMonitoramento.name,
      slug: organizationsInMonitoramento.slug,
      maxRegions: organizationsInMonitoramento.maxRegions,
      createdAt: organizationsInMonitoramento.createdAt,
    });

  return created;
}

export async function updateOrganizationInDb(id: string, input: { name: string; maxRegions: number; slug?: string | null }) {
  const [updated] = await db
    .update(organizationsInMonitoramento)
    .set({ name: input.name, maxRegions: input.maxRegions, slug: input.slug ?? null })
    .where(eq(organizationsInMonitoramento.id, id))
    .returning({
      id: organizationsInMonitoramento.id,
      name: organizationsInMonitoramento.name,
      slug: organizationsInMonitoramento.slug,
      maxRegions: organizationsInMonitoramento.maxRegions,
      createdAt: organizationsInMonitoramento.createdAt,
    });

  return updated;
}

export async function deleteOrganizationInDb(id: string) {
  const [deleted] = await db
    .delete(organizationsInMonitoramento)
    .where(eq(organizationsInMonitoramento.id, id))
    .returning({ id: organizationsInMonitoramento.id });

  return deleted;
}

export type RegionListItem = {
  id: number;
  nome: string;
  descricao: string | null;
  organizationId: string | null;
  organizationName: string | null;
  sizeKm2: number;
  createdAt: string;
  geojson?: string;
};

export async function listRegionsInDb() {
  const result = await db.execute(sql<RegionListItem>`
    SELECT
      r.id,
      r.nome,
      r.descricao,
      r.organization_id::text AS "organizationId",
      o.name AS "organizationName",
      ROUND(COALESCE(ST_Area(r.geom::geography) / 1000000.0, 0)::numeric, 2)::float8 AS "sizeKm2",
      r.created_at AS "createdAt"
    FROM monitoramento.regioes r
    LEFT JOIN monitoramento.tenants o
      ON o.id = r.organization_id
    ORDER BY r.created_at DESC
  `);

  return result.rows as RegionListItem[];
}

export async function getRegionByIdInDb(id: number) {
  const result = await db.execute(sql<RegionListItem>`
    SELECT
      r.id,
      r.nome,
      r.descricao,
      r.organization_id::text AS "organizationId",
      o.name AS "organizationName",
      ROUND(COALESCE(ST_Area(r.geom::geography) / 1000000.0, 0)::numeric, 2)::float8 AS "sizeKm2",
      r.created_at AS "createdAt",
      ST_AsGeoJSON(r.geom) as "geojson"
    FROM monitoramento.regioes r
    LEFT JOIN monitoramento.tenants o
      ON o.id = r.organization_id
    WHERE r.id = ${id}
  `);

  return (result.rows[0] as RegionListItem) ?? null;
}

export async function getPropertiesByRegionInDb(regionId: number) {
  const result = await db.execute(sql`
    SELECT
      id,
      cod_imovel as "codImovel",
      nome,
      municipio,
      properties,
      ST_AsGeoJSON(geom) as "geojson"
    FROM monitoramento.propriedades
    WHERE regiao_id = ${regionId}
    ORDER BY id DESC
  `);
  return result.rows as any[];
}

export async function getBaseLayersByRegionInDb(regionId: number) {
  const result = await db.execute(sql`
    SELECT
      c.id,
      c.name,
      c.slug,
      c.visual_config as "visualConfig",
      c.regiao_id as "regiaoId",
      (
        SELECT json_build_object(
          'type', 'FeatureCollection',
          'features', COALESCE(json_agg(
            json_build_object(
              'type', 'Feature',
              'geometry', ST_AsGeoJSON(d.geom)::json,
              'properties', d.properties
            )
          ), '[]'::json)
        )::text
        FROM monitoramento.layer_data d
        WHERE d.layer_id = c.id
      ) as geojson
    FROM monitoramento.layer_catalog c
    WHERE c.regiao_id = ${regionId}
      AND c.visual_config->>'category' IN ('Base Territorial', 'Rios')
    ORDER BY c.ordering DESC, c.id DESC
  `);

  return result.rows as any[];
}

export async function createRegionInDb(input: {
  nome: string;
  descricao?: string | null;
  organizationId: string;
  geojson: string;
}) {
  const result = await db.execute(sql<RegionListItem>`
    INSERT INTO monitoramento.regioes (nome, descricao, geom, organization_id, metadata)
    VALUES (
      ${input.nome},
      ${input.descricao ?? null},
      ST_Multi(ST_SimplifyPreserveTopology(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(${input.geojson}), 4674)), 0.0001)),
      ${input.organizationId}::uuid,
      -- metadata mantido em dupla escrita até a limpeza final (outros consumidores ainda leem)
      jsonb_build_object('organizationId', ${input.organizationId}::text)
    )
    RETURNING
      id,
      nome,
      descricao,
      organization_id::text AS "organizationId",
      null::text AS "organizationName",
      ROUND(COALESCE(ST_Area(geom::geography) / 1000000.0, 0)::numeric, 2)::float8 AS "sizeKm2",
      created_at AS "createdAt"
  `);

  return (result.rows[0] as RegionListItem) ?? null;
}

export async function updateRegionInDb(
  id: number,
  input: { nome: string; descricao?: string | null; organizationId: string; geojson: string }
) {
  const result = await db.execute(sql<RegionListItem>`
    UPDATE monitoramento.regioes
    SET
      nome = ${input.nome},
      descricao = ${input.descricao ?? null},
      geom = ST_Multi(ST_SimplifyPreserveTopology(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(${input.geojson}), 4674)), 0.0001)),
      organization_id = ${input.organizationId}::uuid,
      metadata = jsonb_build_object('organizationId', ${input.organizationId}::text),
      updated_at = now()
    WHERE id = ${id}
    RETURNING
      id,
      nome,
      descricao,
      organization_id::text AS "organizationId",
      null::text AS "organizationName",
      ROUND(COALESCE(ST_Area(geom::geography) / 1000000.0, 0)::numeric, 2)::float8 AS "sizeKm2",
      created_at AS "createdAt"
  `);

  return (result.rows[0] as RegionListItem) ?? null;
}

export async function updateRegionInfoInDb(
  id: number,
  input: { nome: string; descricao?: string | null; organizationId: string }
) {
  const result = await db.execute(sql<RegionListItem>`
    UPDATE monitoramento.regioes
    SET
      nome = ${input.nome},
      descricao = ${input.descricao ?? null},
      organization_id = ${input.organizationId}::uuid,
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('organizationId', ${input.organizationId}::text),
      updated_at = now()
    WHERE id = ${id}
    RETURNING
      id,
      nome,
      descricao,
      organization_id::text AS "organizationId",
      null::text AS "organizationName",
      ROUND(COALESCE(ST_Area(geom::geography) / 1000000.0, 0)::numeric, 2)::float8 AS "sizeKm2",
      created_at AS "createdAt"
  `);

  return (result.rows[0] as RegionListItem) ?? null;
}

export async function updateRegionMetadataInDb(
  id: number,
  input: { nome: string; organizationId: string }
) {
  const result = await db.execute(sql<RegionListItem>`
    UPDATE monitoramento.regioes
    SET
      nome = ${input.nome},
      organization_id = ${input.organizationId}::uuid,
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('organizationId', ${input.organizationId}::text),
      updated_at = now()
    WHERE id = ${id}
    RETURNING
      id,
      nome,
      organization_id::text AS "organizationId",
      null::text AS "organizationName",
      ROUND(COALESCE(ST_Area(geom::geography) / 1000000.0, 0)::numeric, 2)::float8 AS "sizeKm2",
      created_at AS "createdAt"
  `);

  return (result.rows[0] as RegionListItem) ?? null;
}

export async function getFocosByRegionInDb(regionId: number) {
  const result = await db.execute(sql`
    SELECT
      id,
      latitude,
      longitude,
      acq_date AS "acqDate",
      acq_time AS "acqTime",
      satellite,
      confidence,
      frp,
      daynight
    FROM monitoramento.raw_firms
    WHERE regiao_id = ${regionId}
    ORDER BY acq_date DESC, acq_time DESC
    LIMIT 500
  `);
  return result.rows as any[];
}

export async function getDesmatamentoByRegionInDb(regionId: number) {
  const result = await db.execute(sql`
    SELECT
      id,
      alertid,
      alertcode,
      alertha,
      source,
      detectat,
      detectyear,
      state,
      stateha,
      ST_AsGeoJSON(geom) as "geojson"
    FROM monitoramento.desmatamento
    WHERE regiao_id = ${regionId}
    ORDER BY id DESC
    LIMIT 500
  `);
  return result.rows as any[];
}

export async function deleteRegionInDb(id: number) {
  const result = await db.execute(sql<{ id: number }>`
    DELETE FROM monitoramento.regioes
    WHERE id = ${id}
    RETURNING id
  `);

  return (result.rows[0] as { id: number }) ?? null;
}

export interface AcaoDto {
  id: number;
  name: string | null;
  descricao: string | null;
  time: string | null;
  acao: string | null;
  categoria: string | null;
  tipo: string | null;
  status: string | null;
  eixoTematico: string | null;
  tipoTecnico: string | null;
  carater: string | null;
  latitude: string | null;
  longitude: string | null;
  elevation: string | null;
  ultimaFotoUrl: string | null;
  totalFotos: number;
}

export async function getAcoesByRegionInDb(regionId: number): Promise<AcaoDto[]> {
  const result = await db.execute(sql<any>`
    SELECT
      a.id,
      a.name,
      a.descricao,
      a.time,
      a.acao,
      a.categoria,
      a.tipo,
      a.status,
      a.eixo_tematico AS "eixoTematico",
      a.tipo_tecnico AS "tipoTecnico",
      a.carater,
      a.latitude,
      a.longitude,
      a.elevation,
      f.ultima_foto_url AS "ultimaFotoUrl",
      f.total_fotos AS "totalFotos"
    FROM monitoramento.acoes a
    LEFT JOIN LATERAL (
      SELECT
        MAX(fa.url) AS ultima_foto_url,
        COUNT(fa.id) AS total_fotos
      FROM monitoramento.fotos_acoes fa
      WHERE fa.acao_id = a.id
    ) f ON true
    WHERE a.regiao_id = ${regionId}
    ORDER BY a.time DESC NULLS LAST, a.id DESC
  `);

  return result.rows as unknown as AcaoDto[];
}
