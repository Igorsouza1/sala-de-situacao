import { LayerResponseDTO, LayerSchemaConfig, LayerVisualConfig, MapFeatureCollection } from "@/types/map-dto";
import { getLayerCatalog, getGenericLayerData } from "../repositories/layerRepository";
import { layerCatalogInMonitoramento } from "@/db/schema";
import { db } from "@/db";
import { desc, eq, isNull, or, sql } from "drizzle-orm";
import { resolveTableLayer, type ResolverSchemaConfig } from "./layer-resolver";
import { isRecorte } from "../recorte";

// --- HELPER: BUSCAR GRUPOS DISTINTOS ---
async function getLayerGroups(slug: string, column: string, tenantId?: string | null, regiaoId?: number): Promise<{ id: string, label: string, icon?: string }[]> {
    try {
        if (slug === 'acoes') {
            // Caso especial para tabela acoes (Type A)
            // Assumes column is 'categoria' or 'status' or 'tipo'
            // We need to match the column name to the schema column
            const result = await db.execute(sql`
                SELECT DISTINCT ${sql.identifier(column)} as value
                FROM "monitoramento"."acoes"
                WHERE ${sql.identifier(column)} IS NOT NULL
                ${tenantId ? sql`AND tenant_id = ${tenantId}::uuid` : sql``}
                ${regiaoId == null ? sql`` : sql`AND regiao_id = ${regiaoId}`}
                ORDER BY 1
            `);
            const rows = result.rows || result;
            // @ts-ignore
            return rows.map((r: any) => {
                const label = r.value;
                let icon = 'activity'; // Default
                const v = String(label).toLowerCase();

                // Heuristic for Icons (moved from frontend)
                if (v.includes('fiscaliz')) icon = 'shield';
                else if (v.includes('recupera')) icon = 'sprout';
                else if (v.includes('monitora')) icon = 'eye';
                else if (v.includes('infra')) icon = 'hammer';
                else if (v.includes('incend') || v.includes('fogo')) icon = 'flame';
                else if (v.includes('agua') || v.includes('rio')) icon = 'waves';

                return {
                    id: r.value,
                    label: r.value,
                    icon: icon
                };
            });
        } else {
            // Caso genérico para layer_data (Type B)
            // column is inside properties JSONB
            const result = await db.execute(sql`
                SELECT DISTINCT properties->>${column} as value
                FROM "monitoramento"."layer_data"
                WHERE layer_id = (SELECT id FROM "monitoramento"."layer_catalog" WHERE slug = ${slug})
                ${tenantId ? sql`AND tenant_id = ${tenantId}::uuid` : sql``}
                AND properties->>${column} IS NOT NULL
                ORDER BY 1
            `);
            const rows = result.rows || result;
            // @ts-ignore
            return rows.map((r: any) => ({
                id: r.value,
                label: r.value
            }));
        }
    } catch (e) {
        console.error(`Error fetching groups for ${slug} on column ${column}:`, e);
        return [];
    }
}

const EMPTY_COLLECTION: MapFeatureCollection = { type: 'FeatureCollection', features: [] };

/**
 * THE MAESTRO: Combines Catalog Configuration + Database GeoJSON
 * Orchestrates the assembly of the final LayerResponseDTO.
 *
 * @param metadataOnly - When true, skips GeoJSON data fetching (for lazy loading boot)
 */
export async function getLayer(slug: string, tenantId?: string | null, startDate?: Date, endDate?: Date, minArea?: number, maxArea?: number, regiaoId?: number, metadataOnly = false, recorteLayerId?: number): Promise<LayerResponseDTO | null> {
    try {
        // 1. Busca Metadados no Catálogo
        const catalogEntry = await getLayerCatalog(slug);

        if (!catalogEntry) {
            console.warn(`Layer não encontrada no catálogo: ${slug}`);
            return null; // Retorna null e o getAllLayers filtra depois
        }

        if (tenantId && catalogEntry.scope !== 'global' && catalogEntry.tenantId != null && catalogEntry.tenantId !== tenantId) return null;
        // Global generic layers contain shared reference data. Their catalog
        // ownership has already been checked before data/groups are resolved.
        const dataTenantId = catalogEntry.scope === 'global' ? null : tenantId;
        let data: MapFeatureCollection;

        if (metadataOnly) {
            // Lazy loading: retorna catálogo sem dados GeoJSON
            data = EMPTY_COLLECTION;
        } else {
        // 2. O Roteador de Decisão (The Router)
        const sc = catalogEntry.schemaConfig as any;

        // CAMINHO R: Camada com sourceType=table → usa resolver com tri-scope (Fase 4)
        if (sc?.sourceType === 'table' && sc?.tableName && tenantId) {
            data = await resolveTableLayer(
                sc as ResolverSchemaConfig,
                ((catalogEntry as any).scope ?? 'tenant') as 'tenant' | 'region' | 'global',
                { tenantId, regiaoId, startDate, endDate, minArea, maxArea, recorteLayerId },
            );
        }

        // CAMINHO B: É uma camada Padrão do Usuário? (Generic Data)
        else {
            // console.log(`🎻 Maestro: Buscando dados genéricos para ${slug} (ID: ${catalogEntry.id})`);
            // Busca SOMENTE na tabela layer_data, usando o ID numérico

            const visualConfig = catalogEntry.visualConfig as LayerVisualConfig;
            const isLatest = visualConfig?.mapDisplay === 'latest';

            // LÓGICA DE FILTRAGEM INTELIGENTE
            // 1. Se for 'latest', SEMPRE busca o dado mais recente de todos os tempos (ignora filtro global)
            // 2. Se NÃO for latest, só aplica o filtro de data se a camada estiver configurada para isso (dateFilter: true)
            //    Isso evita que camadas estáticas (como Bacias, Leito) sumam.

            const shouldFilterDate = !isLatest && visualConfig?.dateFilter;

            data = await getGenericLayerData(catalogEntry.id, 'monitoramento', {
                limit: isLatest ? 1 : undefined,
                startDate: shouldFilterDate ? startDate : undefined,
                endDate: shouldFilterDate ? endDate : undefined,
                tenantId: dataTenantId,
                // a camada que mostra só o registro mais recente não se recorta: o recorte poderia escondê-la inteira
                recorte: recorteLayerId != null && !isLatest ? { layerId: recorteLayerId, tenantId } : undefined,
            });
        }
        } // end if (!metadataOnly)

        // 3. Montagem do DTO (Mantém igual)
        const visualConfig = catalogEntry.visualConfig as LayerVisualConfig;
        const schemaConfig = catalogEntry.schemaConfig as LayerSchemaConfig;
        const dateFilter = visualConfig?.dateFilter ?? (visualConfig?.mapDisplay === 'date_filter');

        // Group By vem do catálogo (visual_config.groupByColumn)
        const groupByColumn = visualConfig?.groupByColumn;

        let groups: { id: string, label: string }[] | undefined;
        if (groupByColumn) {
            groups = await getLayerGroups(slug, groupByColumn, slug === 'acoes' ? tenantId : dataTenantId, slug === 'acoes' ? regiaoId : undefined);
        }

        // Create the final layer object
        const finalLayer: LayerResponseDTO = {
            id: catalogEntry.id,
            slug: catalogEntry.slug,
            name: catalogEntry.name,
            ordering: catalogEntry.ordering || catalogEntry.id,
            scope: (catalogEntry.scope as any) ?? 'tenant',
            visualConfig: {
                ...visualConfig,
                dateFilter: dateFilter,
                groupByColumn: groupByColumn
            },
            schemaConfig: schemaConfig,
            data: data,
            groups: groups
        };

        // Defaults visuais vivem em layer_catalog.visual_config (por camada, no banco).
        // Aqui só o mínimo estrutural para o frontend não quebrar.
        if (!finalLayer.visualConfig) {
            finalLayer.visualConfig = { category: 'Monitoramento' };
        }
        if (!finalLayer.visualConfig.mapMarker) {
            finalLayer.visualConfig.mapMarker = { type: 'point' };
        }

        return finalLayer;

    } catch (error) {
        console.error(`Maestro Error assembling layer ${slug}:`, error);
        return null;
    }
}

/**
 * Fetches ALL layers defined in the catalog.
 * Robust against individual layer failures.
 *
 * @param metadataOnly - When true, skips GeoJSON data fetching (for lazy loading boot)
 */
export async function getAllLayers(tenantId?: string | null, startDate?: Date, endDate?: Date, minArea?: number, maxArea?: number, regiaoId?: number, metadataOnly = false, recorteLayerId?: number): Promise<LayerResponseDTO[]> {
    // Filter catalog: tenant-owned layers + global layers, including legacy global rows with tenant_id.
    // When no tenantId is provided (superadmin without explicit region), return all.
    const catalogWhere = tenantId
        ? or(
            eq(layerCatalogInMonitoramento.tenantId, tenantId),
            isNull(layerCatalogInMonitoramento.tenantId),
            eq(layerCatalogInMonitoramento.scope, 'global'),
          )
        : undefined;

    const catalogEntries = await db
        .select()
        .from(layerCatalogInMonitoramento)
        .where(catalogWhere)
        .orderBy(desc(layerCatalogInMonitoramento.ordering), layerCatalogInMonitoramento.id); // empate pelo id: a ordem não fica ao acaso do banco

    if (!catalogEntries.length) return [];

    const layerPromises = catalogEntries.map(entry => getLayer(entry.slug, tenantId, startDate, endDate, minArea, maxArea, regiaoId, metadataOnly, recorteLayerId));
    const results = await Promise.allSettled(layerPromises);

    const validLayers: LayerResponseDTO[] = [];

    results.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value) {
            validLayers.push(result.value);
        } else if (result.status === 'rejected') {
            console.error(`Failed to load layer ${catalogEntries[index].slug}:`, result.reason);
        }
    });

    return validLayers.sort((a, b) => (a.ordering || 0) - (b.ordering || 0));
}

/**
 * O recorte pedido (filtro "Onde", lib/recorte.ts), se a pessoa pode usá-lo: a camada existe para a organização dela, está marcada como
 * recorte e guarda as áreas em `layer_data`. Qualquer outra coisa é null, e a rota recusa o pedido em vez de mostrar a região toda calada.
 */
export async function resolveRecorte(slug: string, tenantId?: string | null): Promise<{ id: number; name: string } | null> {
    const entry = await getLayerCatalog(slug, tenantId ?? undefined);
    if (!entry) return null;
    if (tenantId && entry.scope !== 'global' && entry.tenantId != null && entry.tenantId !== tenantId) return null;
    if (!isRecorte(entry.visualConfig as any) || (entry.schemaConfig as any)?.sourceType === 'table') return null;
    return { id: entry.id, name: entry.name };
}
