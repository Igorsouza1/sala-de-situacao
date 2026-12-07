import { db } from "@/db";
import { MapFeatureCollection } from "@/types/map-dto";
import { sql, eq, desc, and, or, isNull } from "drizzle-orm";
import { layerCatalogInMonitoramento } from "@/db/schema";

/**
 * Validates that a table slug contains only safe characters.
 * Allows alphanumeric characters and underscores.
 */
function isValidTableSlug(slug: string): boolean {
    return /^[a-zA-Z0-9_]+$/.test(slug);
}

/**
 * Fetches a GeoJSON FeatureCollection directly from the database for a given table.
 * 
 * @param tableSlug The name of the table (must match regex ^[a-zA-Z0-9_]+$)
 * @param schema The database schema, defaults to 'monitoramento'
 * @returns A GeoJSON FeatureCollection
 */
export async function getGenericLayerData(layerId: number, schema: string = 'monitoramento', options?: { limit?: number; startDate?: Date; endDate?: Date; tenantId?: string | null; recorte?: { layerId: number; tenantId?: string | null } }): Promise<MapFeatureCollection> {

    // Query otimizada usando as funções JSON do PostGIS
    // Se houver limite, usamos subquery para filtrar ANTES de agregar
    const limitClause = options?.limit ? sql`ORDER BY data_registro DESC LIMIT ${options.limit}` : sql``;

    // Filtros adicionais (data + tenant). ADR 0010: sem fallback de tenant —
    // quando a rota não resolve tenant, nenhum filtro implícito é aplicado aqui
    // porque o isolamento primário é feito no catálogo (getAllLayers).
    const extraFilters = [];
    if (options?.tenantId) {
        extraFilters.push(sql` AND tenant_id = ${options.tenantId}::uuid`);
    }
    if (options?.startDate) {
        extraFilters.push(sql` AND data_registro >= ${options.startDate.toISOString()}::timestamp`);
    }
    if (options?.endDate) {
        extraFilters.push(sql` AND data_registro <= ${options.endDate.toISOString()}::timestamp`);
    }
    // Recorte (lib/recorte.ts): só o que encosta nas áreas da camada-recorte, já autorizada por quem chama
    // (o dono das áreas do recorte é a organização de quem pede, não a da camada filtrada: uma camada global filtrada por um recorte da org)
    const recorte = options?.recorte;
    if (recorte) {
        extraFilters.push(sql` AND EXISTS (SELECT 1 FROM ${sql.identifier(schema)}."layer_data" rc
            WHERE rc.layer_id = ${recorte.layerId}
              AND (rc.tenant_id IS NULL ${recorte.tenantId ? sql`OR rc.tenant_id = ${recorte.tenantId}::uuid` : sql``})
              AND ST_Intersects(ld.geom, rc.geom))`);
    }
    const dateClause = extraFilters.length ? sql.join(extraFilters, sql``) : sql``;

    const query = sql`
        WITH filtered_data AS (
            SELECT
                id,
                geom,
                properties
            FROM ${sql.identifier(schema)}."layer_data" ld
            WHERE layer_id = ${layerId}
            ${dateClause}
            ${limitClause}
        )
        SELECT json_build_object(
            'type', 'FeatureCollection',
            'features', COALESCE(
                json_agg(
                    json_build_object(
                        'type', 'Feature',
                        'id', fd.id,
                        'geometry', ST_AsGeoJSON(fd.geom)::json,
                        'properties', fd.properties
                    )
                ), 
                '[]'::json
            )
        ) AS geojson
        FROM filtered_data AS fd;
    `;

    try {
        const result = await db.execute<{ geojson: MapFeatureCollection }>(query);
        return result.rows[0]?.geojson || { type: "FeatureCollection", features: [] };
    } catch (error) {
        console.error(`Erro ao buscar layer_data para layer_id ${layerId}:`, error);
        // Retorna vazio em vez de quebrar, pois pode ser que a camada apenas não tenha dados ainda
        return { type: "FeatureCollection", features: [] };
    }
}

/**
 * Fetches the configuration for a specific layer from the catalog.
 */
export async function getLayerCatalog(slug: string, tenantId?: string) {
    const result = await db
        .select()
        .from(layerCatalogInMonitoramento)
        .where(and(eq(layerCatalogInMonitoramento.slug, slug), tenantId ? or(eq(layerCatalogInMonitoramento.tenantId, tenantId), isNull(layerCatalogInMonitoramento.tenantId), eq(layerCatalogInMonitoramento.scope, "global")) : undefined))
        .limit(1);

    return result[0];
}

export async function findAllLayersCatalog(tenantId?: string) {
    return await db
        .select()
        .from(layerCatalogInMonitoramento)
        .where(tenantId ? or(eq(layerCatalogInMonitoramento.tenantId, tenantId), isNull(layerCatalogInMonitoramento.tenantId), eq(layerCatalogInMonitoramento.scope, "global")) : undefined)
        .orderBy(desc(layerCatalogInMonitoramento.ordering), layerCatalogInMonitoramento.id); // empate pelo id: a ordem não fica ao acaso do banco
}

export async function insertLayerData(layerId: number, geojson: any, properties: any, tenantId: string | null) {
    // Ensure 4674 SRID
    const geomSQL = sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geojson)}), 4674)`;

    return await db.execute(sql`
        INSERT INTO "monitoramento"."layer_data" (layer_id, geom, properties, data_registro, tenant_id)
        VALUES (${layerId}, ${geomSQL}, ${properties}, NOW(), ${tenantId}::uuid)
        RETURNING id
    `);
}


/** A entrada do catálogo pelo slug, sem filtro de organização: quem chama decide se a pessoa pode ver ou editar. */
export async function findLayerEntryBySlug(slug: string) {
    const result = await db
        .select()
        .from(layerCatalogInMonitoramento)
        .where(eq(layerCatalogInMonitoramento.slug, slug))
        .limit(1);
    return result[0];
}

/** Grava o nome e o visual_config de uma camada (a aparência). Nada mais do catálogo muda. */
export async function updateLayerEntry(id: number, patch: { name: string; visualConfig: Record<string, unknown> }) {
    const result = await db
        .update(layerCatalogInMonitoramento)
        .set({ name: patch.name, visualConfig: patch.visualConfig })
        .where(eq(layerCatalogInMonitoramento.id, id))
        .returning({ id: layerCatalogInMonitoramento.id });
    return result[0];
}
