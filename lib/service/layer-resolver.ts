import { db } from '@/db';
import { sql } from 'drizzle-orm';
import type { MapFeatureCollection, LayerScope } from '@/types/map-dto';

export interface ResolverSchemaConfig {
  sourceType?: string;
  tableName?: string;
  geometryColumn?: string;
  dateColumn?: string;
}

export interface ResolveOptions {
  tenantId: string;
  regiaoId?: number;
  startDate?: Date;
  endDate?: Date;
  minArea?: number;
  maxArea?: number;
  /** filtro "Onde" (lib/recorte.ts): só o que encosta nas áreas desta camada do catálogo, já autorizada por quem chama */
  recorteLayerId?: number;
}

// tableName vem sempre do banco (catalog), nunca do request
const ALLOWED_TABLES = new Set([
  'acoes', 'estradas', 'desmatamento', 'raw_firms', 'propriedades',
]);

// Colunas de propriedades por tabela — exclui geom binário para não dobrar egress
const TABLE_DISPLAY_COLUMNS: Record<string, string> = {
  acoes: "id, tenant_id, acao, name, descricao, mes, atuacao, status, categoria, tipo, eixo_tematico, tipo_tecnico, carater, time, TO_CHAR(time, 'DD/MM/YYYY HH24:MI') AS time_formatado",
  estradas: 'id, tenant_id, nome, tipo, codigo',
  desmatamento: 'id, tenant_id, alertid, alertcode, alertha, source, detectat, detectyear, state, stateha',
  // raw_firms é Dado de Base (ADR 0008): sem tenant_id — o vínculo é via firms_regioes/região
  raw_firms: 'id, acq_date, acq_time, frp, satellite, cod_imovel',
  propriedades: 'id, tenant_id, cod_tema, nom_tema, cod_imovel, mod_fiscal, num_area, ind_status, ind_tipo, des_condic, municipio',
};

/**
 * Resolve dados GeoJSON para uma camada com sourceType='table'.
 * Aplica filtro de scope (tenant/region/global), data e área.
 * Substitui gradualmente os STATIC_STRATEGIES do layerService.
 */
export async function resolveTableLayer(
  config: ResolverSchemaConfig,
  scope: LayerScope,
  options: ResolveOptions,
): Promise<MapFeatureCollection> {
  const { tableName, geometryColumn = 'geom', dateColumn } = config;

  if (!tableName || !ALLOWED_TABLES.has(tableName)) {
    throw new Error(`Table not in resolver whitelist: ${tableName}`);
  }

  const whereParts: ReturnType<typeof sql>[] = [];

  // Catalog scope cannot widen access to operational or shared physical facts.
  const regionFilter = options.regiaoId == null ? sql`` : sql`AND r.id = ${options.regiaoId}`;
  const ownership = sql`r.organization_id = ${options.tenantId}::uuid ${regionFilter}`;
  if (tableName === 'raw_firms' || tableName === 'desmatamento') {
    const junction = tableName === 'raw_firms' ? 'firms_regioes' : 'desmatamento_regioes';
    const foreignKey = tableName === 'raw_firms' ? 'firm_id' : 'desmatamento_id';
    whereParts.push(sql`EXISTS (
      SELECT 1 FROM monitoramento.${sql.identifier(junction)} j
      JOIN monitoramento.regioes r ON r.id = j.regiao_id
      WHERE j.${sql.identifier(foreignKey)} = t.id AND ${ownership}
    )`);
  } else if (tableName === 'propriedades') {
    whereParts.push(sql`EXISTS (SELECT 1 FROM monitoramento.regioes r
      WHERE ${ownership} AND ST_Intersects(t.${sql.identifier(geometryColumn)}, r.geom))`);
  } else if (tableName === 'acoes' || tableName === 'estradas' || scope !== 'global') {
    whereParts.push(sql`t.tenant_id = ${options.tenantId}::uuid`);
    whereParts.push(sql`EXISTS (SELECT 1 FROM monitoramento.regioes r
      WHERE r.id = t.regiao_id AND ${ownership})`);
  }

  if (dateColumn) {
    // Cast tanto coluna quanto parâmetro para ::date para suportar TEXT (detectat) e DATE (acq_date)
    if (options.startDate) {
      const d = options.startDate.toISOString().split('T')[0];
      whereParts.push(sql`${sql.identifier(dateColumn)}::date >= ${d}::date`);
    }
    if (options.endDate) {
      const d = options.endDate.toISOString().split('T')[0];
      whereParts.push(sql`${sql.identifier(dateColumn)}::date <= ${d}::date`);
    }
  }

  // Filtro de área: só para tabela propriedades (coluna num_area)
  if (tableName === 'propriedades') {
    if (options.minArea !== undefined) whereParts.push(sql`num_area >= ${options.minArea}`);
    if (options.maxArea !== undefined) whereParts.push(sql`num_area <= ${options.maxArea}`);
  }

  // Recorte: a feição entra inteira se encostar em alguma área do recorte (uma propriedade na divisa não é cortada ao meio)
  if (options.recorteLayerId != null) {
    whereParts.push(sql`EXISTS (SELECT 1 FROM monitoramento.layer_data rc
      WHERE rc.layer_id = ${options.recorteLayerId}
        AND (rc.tenant_id IS NULL OR rc.tenant_id = ${options.tenantId}::uuid)
        AND ST_Intersects(t.${sql.identifier(geometryColumn)}, rc.geom))`);
  }

  const whereClause = whereParts.length
    ? sql.join(whereParts, sql` AND `)
    : sql`TRUE`;

  const displayCols = sql.raw(TABLE_DISPLAY_COLUMNS[tableName] ?? 'id, tenant_id');

  // Points (ST_Dimension=0) não precisam de simplificação; polígonos e linhas sim.
  // ST_SimplifyPreserveTopology mantém topologia válida; 0.0001° ≈ 11m de tolerância.
  const result = await db.execute(sql`
    SELECT ${displayCols},
      ST_AsGeoJSON(
        CASE WHEN ST_Dimension(t.${sql.identifier(geometryColumn)}) = 0
          THEN t.${sql.identifier(geometryColumn)}
          ELSE ST_SimplifyPreserveTopology(t.${sql.identifier(geometryColumn)}, 0.0001)
        END, 5
      ) AS geojson
    FROM monitoramento.${sql.identifier(tableName)} t
    WHERE ${whereClause}
  `);

  return rowsToFeatureCollection(result.rows as any[], geometryColumn);
}

function rowsToFeatureCollection(rows: any[], geometryColumn: string): MapFeatureCollection {
  const features = rows
    .map(row => {
      const { geojson, [geometryColumn]: _rawGeom, ...props } = row;
      if (!geojson) return null;
      let geometry: any;
      try {
        geometry = typeof geojson === 'string' ? JSON.parse(geojson) : geojson;
      } catch {
        return null;
      }
      if (!geometry?.type) return null;
      return { type: 'Feature' as const, id: row.id, geometry, properties: props };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null);

  return { type: 'FeatureCollection', features };
}
