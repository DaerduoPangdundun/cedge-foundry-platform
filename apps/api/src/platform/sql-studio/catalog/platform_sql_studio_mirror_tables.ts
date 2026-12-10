import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointRecord
} from "#shared/data-connection";
import type { SqlStudioColumn, SqlStudioTable, SqlStudioValue } from "#shared/sql-studio";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../projects/platform_project_contract.js";
import { propagatedProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  DataConnectionMirroredDatasetRowCursor,
  DataConnectionMirroredDatasetRowFilters,
  DataConnectionMirroredDatasetRowPage,
  DataConnectionMirroredDatasetRowPageReader,
  DataConnectionMirrorDatasetPersistence
} from "../../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import {
  optionalStringValue,
  sqlIdentifier,
  SqlStudioServiceError,
  type SqlStudioProjectContext,
  type SqlStudioRequestContext,
  type SqlStudioServiceOptions
} from "../support/platform_sql_studio_internal.js";

const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_KIND = "data_connection.mirror_output_dataset";
const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE = "dataset";
const DATA_CONNECTION_MIRROR_RESOURCE_PAGE_LIMIT = 200;
const DATA_CONNECTION_MIRROR_PAGE_LIMIT = 1000;
const DATA_CONNECTION_MIRROR_WORKSPACE_PREVIEW_LIMIT = 25;
const DATA_CONNECTION_MIRROR_WORKSPACE_PREVIEW_CONCURRENCY = 2;
const DATA_CONNECTION_MIRROR_CHECKPOINT_PAGE_LIMIT = 1000;
type MirrorRowSummary = Pick<NonNullable<DataConnectionMirroredDatasetRowPage["summary"]>, "active" | "totalMode">;

export async function dataConnectionMirrorTables(
  project: SqlStudioProjectContext,
  options: SqlStudioServiceOptions,
  namespace: string,
  filters: SqlStudioRequestContext | undefined,
  workspacePreviewOnly = false
): Promise<SqlStudioTable[]> {
  const mirrorDataset = options.dataConnectionMirrorDataset ?? options.persistence.dataConnectionMirrorDataset;
  if (!mirrorDataset) return [];
  if (filters?.resourceType && filters.resourceType !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE) return [];
  const tenant = platformTenantScope(filters);
  const checkpoints = await dataConnectionMirrorCheckpoints(project, options.persistence, namespace, filters);
  if (filters?.resourceId && options.projects?.getResource) {
    const response = await options.projects.getResource(project.id, filters.resourceId, {
      ...(filters.actor ? { actor: filters.actor } : {}),
      ...(filters.actorGroups ? { actorGroups: filters.actorGroups } : {}),
      organizationId: filters.organizationId,
      spaceId: filters.spaceId,
      ...propagatedProjectAccessElevation(filters)
    });
    const resource = response.resource;
    if (!resource
      || resource.projectId !== project.id
      || resource.resourceType !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE
      || resource.status !== "active") return [];
    return dataConnectionMirrorTablesFromResources(
      project,
      mirrorDataset,
      checkpoints,
      namespace,
      [resource],
      workspacePreviewOnly,
      tenant
    );
  }
  const searchResources = options.projects?.searchResources;
  if (!searchResources) {
    throw new SqlStudioServiceError("Project Resource search is required for Data Connection SQL tables", 503);
  }
  return dataConnectionMirrorTablesFromProjectResources(
    project,
    mirrorDataset,
    checkpoints,
    namespace,
    searchResources,
    filters,
    workspacePreviewOnly,
    tenant
  );
}

async function dataConnectionMirrorTablesFromProjectResources(
  project: SqlStudioProjectContext,
  mirrorDataset: DataConnectionMirrorDatasetPersistence,
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[],
  namespace: string,
  searchResources: NonNullable<PlatformProjectService["searchResources"]>,
  filters: SqlStudioRequestContext | undefined,
  workspacePreviewOnly: boolean,
  tenant: PlatformTenantScope
): Promise<SqlStudioTable[]> {
  const resources = (await listAllMirrorOutputResources(searchResources, {
    projectId: project.id,
    resourceType: DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE,
    status: "active",
    actor: filters?.actor,
    actorGroups: filters?.actorGroups,
    organizationId: filters?.organizationId,
    spaceId: filters?.spaceId,
    ...propagatedProjectAccessElevation(filters ?? {})
  })).filter((resource) =>
    !filters?.resourceId || resource.resourceId === filters.resourceId
  );
  return dataConnectionMirrorTablesFromResources(
    project,
    mirrorDataset,
    checkpoints,
    namespace,
    resources,
    workspacePreviewOnly,
    tenant
  );
}

async function dataConnectionMirrorTablesFromResources(
  project: SqlStudioProjectContext,
  mirrorDataset: DataConnectionMirrorDatasetPersistence,
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[],
  namespace: string,
  resources: PlatformProjectResourceRecord[],
  workspacePreviewOnly: boolean,
  tenant: PlatformTenantScope
): Promise<SqlStudioTable[]> {
  const loadResource = async (resource: PlatformProjectResourceRecord): Promise<SqlStudioTable[]> => {
    const metadata = dataConnectionMirrorDatasetResourceMetadata(resource);
    if (!metadata) return [];
    const rowFilters: DataConnectionMirroredDatasetRowFilters = {
      ...tenant,
      projectId: project.id,
      resourceId: resource.resourceId,
      resourceType: resource.resourceType,
      ...(metadata.sourceId ? { sourceId: metadata.sourceId } : {}),
      ...(metadata.targetDatasetId ? { targetDatasetId: metadata.targetDatasetId } : {}),
      ...(metadata.targetObjectTypeId ? { targetObjectTypeId: metadata.targetObjectTypeId } : {})
    };
    const page = workspacePreviewOnly && (metadata.targetDatasetId || metadata.targetObjectTypeId)
      ? await listActiveMirrorRowPreview(mirrorDataset, namespace, rowFilters)
      : await listAllActiveMirrorRows(mirrorDataset, namespace, rowFilters);
    const scopedRowCount = metadata.targetDatasetId || metadata.targetObjectTypeId
      ? page.summary
      : undefined;
    return dataConnectionMirrorTablesFromRows(
      project,
      page.rows,
      scopedRowCount,
      checkpoints,
      metadata.sourceName ?? resource.name
    );
  };
  const resourceTables: SqlStudioTable[][] = [];
  if (workspacePreviewOnly) {
    resourceTables.push(...await mapWithConcurrency(
      resources,
      DATA_CONNECTION_MIRROR_WORKSPACE_PREVIEW_CONCURRENCY,
      loadResource
    ));
  } else {
    for (const resource of resources) resourceTables.push(await loadResource(resource));
  }
  const tables = new Map<string, SqlStudioTable>();
  for (const candidates of resourceTables) {
    for (const table of candidates) {
      const current = tables.get(table.id);
      if (!current || dataConnectionMirrorTableIsNewer(table, current)) tables.set(table.id, table);
    }
  }
  return Array.from(tables.values()).sort((left, right) => left.id.localeCompare(right.id));
}

async function listActiveMirrorRowPreview(
  mirrorDataset: DataConnectionMirrorDatasetPersistence,
  namespace: string,
  filters: DataConnectionMirroredDatasetRowFilters
): Promise<{ rows: DataConnectionMirroredDatasetRowRecord[]; summary?: MirrorRowSummary }> {
  const page = await mirrorDataset.listRowsPage(namespace, {
    activeOnly: true,
    limit: DATA_CONNECTION_MIRROR_WORKSPACE_PREVIEW_LIMIT,
    filters
  });
  const activeCount = page.summary?.active;
  if (activeCount === undefined && page.nextCursor) {
    return listAllActiveMirrorRows(mirrorDataset, namespace, filters);
  }
  if (activeCount !== undefined && activeCount < page.rows.length) {
    throw new SqlStudioServiceError(
      `Data Connection mirror returned ${page.rows.length} preview rows while persistence reports ${activeCount}.`,
      409
    );
  }
  return {
    rows: page.rows,
    ...(page.summary ? { summary: page.summary } : {})
  };
}

export function sqlStudioWorkspacePreviewTables(tables: SqlStudioTable[]): SqlStudioTable[] {
  return tables.map((table) => ({
    ...table,
    rows: table.rows.slice(0, DATA_CONNECTION_MIRROR_WORKSPACE_PREVIEW_LIMIT)
  }));
}

async function listAllMirrorOutputResources(
  searchResources: NonNullable<PlatformProjectService["searchResources"]>,
  options: Omit<NonNullable<Parameters<NonNullable<PlatformProjectService["searchResources"]>>[0]>, "cursor" | "limit">
): Promise<PlatformProjectResourceRecord[]> {
  const resources: PlatformProjectResourceRecord[] = [];
  const resourceKeys = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await searchResources({
      ...options,
      limit: DATA_CONNECTION_MIRROR_RESOURCE_PAGE_LIMIT,
      ...(cursor ? { cursor } : {})
    });
    for (const resource of page.items) {
      const key = `${resource.projectId}:${resource.resourceId}`;
      if (resourceKeys.has(key)) {
        throw new SqlStudioServiceError(`Project Resource pagination repeated mirror output ${key}.`, 409);
      }
      resourceKeys.add(key);
      resources.push(resource);
    }
    const nextCursor = page.page.nextCursor?.trim();
    if (!nextCursor) {
      cursor = undefined;
      continue;
    }
    if (cursors.has(nextCursor)) {
      throw new SqlStudioServiceError("Project Resource pagination cursor did not advance for Data Connection mirror outputs.", 409);
    }
    cursors.add(nextCursor);
    cursor = nextCursor;
  } while (cursor);
  return resources;
}

async function listAllActiveMirrorRows(
  mirrorDataset: DataConnectionMirrorDatasetPersistence,
  namespace: string,
  filters: DataConnectionMirroredDatasetRowFilters
): Promise<{ rows: DataConnectionMirroredDatasetRowRecord[]; summary?: MirrorRowSummary }> {
  const read = (readPage: DataConnectionMirroredDatasetRowPageReader) => scanActiveMirrorRows(readPage, filters);
  return mirrorDataset.withRowsSnapshot
    ? mirrorDataset.withRowsSnapshot(namespace, filters, read)
    : read(options => mirrorDataset.listRowsPage(namespace, options));
}

async function scanActiveMirrorRows(
  readPage: DataConnectionMirroredDatasetRowPageReader,
  filters: DataConnectionMirroredDatasetRowFilters
): Promise<{ rows: DataConnectionMirroredDatasetRowRecord[]; summary?: MirrorRowSummary }> {
  const rows: DataConnectionMirroredDatasetRowRecord[] = [];
  const rowIds = new Set<string>();
  const cursorKeys = new Set<string>();
  let cursor: DataConnectionMirroredDatasetRowCursor | undefined;
  let activeCount: number | undefined;
  do {
    const page = await readPage({
      activeOnly: true,
      limit: DATA_CONNECTION_MIRROR_PAGE_LIMIT,
      filters,
      ...(cursor ? { cursor } : {})
    });
    if (page.summary?.totalMode !== "lower_bound" && typeof page.summary?.active === "number") {
      if (activeCount !== undefined && activeCount !== page.summary.active) {
        throw new SqlStudioServiceError("Data Connection mirror active-row count changed while SQL Studio was reading it.", 409);
      }
      activeCount = page.summary.active;
    }
    for (const row of page.rows) {
      if (rowIds.has(row.rowId)) {
        throw new SqlStudioServiceError(`Data Connection mirror pagination repeated row ${row.rowId}.`, 409);
      }
      rowIds.add(row.rowId);
      rows.push(row);
    }
    const nextCursor = page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
      continue;
    }
      const cursorKey = JSON.stringify([nextCursor.updatedAt, nextCursor.rowId, nextCursor.mirrorId]);
    if (cursorKeys.has(cursorKey)) {
      throw new SqlStudioServiceError("Data Connection mirror pagination cursor did not advance.", 409);
    }
    cursorKeys.add(cursorKey);
    cursor = nextCursor;
  } while (cursor);
  if (activeCount !== undefined && activeCount !== rows.length) {
    throw new SqlStudioServiceError(
      `Data Connection mirror returned ${rows.length} active rows while persistence reports ${activeCount}.`,
      409
    );
  }
  return {
    rows,
    ...(activeCount !== undefined ? { summary: { active: activeCount } } : {})
  };
}

function dataConnectionMirrorTableIsNewer(candidate: SqlStudioTable, current: SqlStudioTable): boolean {
  return candidate.updatedAt.localeCompare(current.updatedAt) > 0
    || (candidate.updatedAt === current.updatedAt && (candidate.lastRunId ?? "").localeCompare(current.lastRunId ?? "") >= 0);
}

async function dataConnectionMirrorCheckpoints(
  project: SqlStudioProjectContext,
  persistence: PlatformPersistenceService,
  namespace: string,
  filters: SqlStudioRequestContext | undefined
): Promise<DataConnectionSourceMirrorCheckpointRecord[]> {
  const audit = persistence.dataConnectionAudit;
  if (!audit) {
    throw new SqlStudioServiceError("Data Connection checkpoint persistence is required for SQL tables", 503);
  }
  const checkpoints: DataConnectionSourceMirrorCheckpointRecord[] = [];
  const checkpointIds = new Set<string>();
  const cursorKeys = new Set<string>();
  let cursor: DataConnectionSourceMirrorCheckpointCursor | undefined;
  do {
    const page = await audit.listSourceMirrorCheckpointsPage(namespace, {
      ...platformTenantScope(filters),
      limit: DATA_CONNECTION_MIRROR_CHECKPOINT_PAGE_LIMIT,
      projectId: project.id,
      ...(filters?.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters?.resourceType ? { resourceType: filters.resourceType } : {}),
      ...(cursor ? { cursor } : {})
    });
    for (const checkpoint of page.checkpoints) {
      if (checkpointIds.has(checkpoint.checkpointId)) {
        throw new SqlStudioServiceError(`Data Connection checkpoint pagination repeated ${checkpoint.checkpointId}.`, 409);
      }
      checkpointIds.add(checkpoint.checkpointId);
      checkpoints.push(checkpoint);
    }
    const nextCursor = page.nextCursor;
    if (!nextCursor) {
      cursor = undefined;
      continue;
    }
    const cursorKey = `${nextCursor.dueAt}:${nextCursor.checkpointId}`;
    if (cursorKeys.has(cursorKey)) {
      throw new SqlStudioServiceError("Data Connection checkpoint pagination cursor did not advance.", 409);
    }
    cursorKeys.add(cursorKey);
    cursor = nextCursor;
  } while (cursor);
  return checkpoints;
}

function dataConnectionMirrorDatasetResourceMetadata(
  resource: PlatformProjectResourceRecord
): { sourceId?: string; sourceName?: string; targetDatasetId?: string; targetObjectTypeId?: string } | null {
  if (resource.resourceType !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE) return null;
  const metadata = resource.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const dataConnection = metadata.dataConnection;
  if (!dataConnection || typeof dataConnection !== "object" || Array.isArray(dataConnection)) return null;
  const record = dataConnection as Record<string, unknown>;
  if (optionalStringValue(record.kind) !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_KIND) return null;
  return {
    sourceId: optionalStringValue(record.sourceId),
    sourceName: optionalStringValue(record.sourceName),
    targetDatasetId: optionalStringValue(record.targetDatasetId),
    targetObjectTypeId: optionalStringValue(record.targetObjectTypeId)
  };
}

function dataConnectionMirrorTablesFromRows(
  project: SqlStudioProjectContext,
  rows: DataConnectionMirroredDatasetRowRecord[],
  summary?: MirrorRowSummary,
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[] = [],
  displayName?: string
): SqlStudioTable[] {
  const groups = new Map<string, DataConnectionMirroredDatasetRowRecord[]>();
  for (const row of rows) {
    const key = row.targetObjectTypeId ?? row.targetDatasetId ?? row.mirrorId;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const incomplete = Boolean(summary && (summary.totalMode === "lower_bound" || summary.active > rows.length));
  return Array.from(groups.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, groupRows]) => dataConnectionMirrorTableFromRows(project, groupRows,
      groups.size === 1 ? summary : incomplete ? { active: groupRows.length, totalMode: "lower_bound" } : undefined,
      checkpoints, displayName));
}

function dataConnectionMirrorTableFromRows(
  project: SqlStudioProjectContext,
  rows: DataConnectionMirroredDatasetRowRecord[],
  summary: MirrorRowSummary | undefined,
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[] = [],
  displayName?: string
): SqlStudioTable {
  const first = rows[0]!;
  const rowCount = summary?.active ?? rows.length;
  const lowerBound = summary?.totalMode === "lower_bound";
  const latest = latestMirrorRow(rows);
  const latestCheckpoint = latestMirrorCheckpointForRows(rows, checkpoints);
  const checkpointCursor = latestCheckpoint?.checkpoint ?? latestCheckpoint?.replayFromCheckpoint;
  const id = dataConnectionMirrorTableId(first);
  const columns = dataConnectionMirrorTableColumns(rows);
  const createdAt = earliestTimestamp(rows.map((row) => row.firstSeenAt));
  const updatedAt = latestTimestamp(rows.map((row) => row.updatedAt));
  if (!createdAt || !updatedAt) {
    throw new Error(`SQL Studio mirror table ${id} is missing authoritative row timestamps`);
  }
  return {
    id,
    name: dataConnectionMirrorDisplayName(displayName) ?? dataConnectionMirrorTableName(first),
    path: `${project.path}/raw_data/${id}`,
    folder: "raw_data",
    rid: `ri.foundry.main.dataset.${id}`,
    columns,
    rows: rows.map((row) => dataConnectionMirrorSqlRow(row, columns)),
    createdAt,
    updatedAt,
    rowCount,
    ...(lowerBound ? { rowCountMode: "lower_bound" } : {}),
    sizeLabel: `${lowerBound ? "≥" : ""}${rowCount} mirrored rows`,
    inputs: Array.from(new Set(rows.flatMap((row) => [
      row.sourceId,
      row.targetDatasetId,
      row.targetObjectTypeId
    ].filter((value): value is string => Boolean(value))))),
    sourceId: first.sourceId,
    ...(first.resourceId ? { resourceId: first.resourceId } : {}),
    syncId: dataConnectionMirrorSyncId(latest.mirrorId, first.sourceId),
    ...(first.targetDatasetId ? { targetDatasetId: first.targetDatasetId } : {}),
    ...(first.targetObjectTypeId ? { targetObjectTypeId: first.targetObjectTypeId } : {}),
    mirrorId: latest.mirrorId,
    ...(latest.lastRunId ? { lastRunId: latest.lastRunId } : {}),
    lastRunAt: latest.updatedAt,
    ...(latestCheckpoint?.checkpointId ? { checkpointId: latestCheckpoint.checkpointId } : {}),
    ...(checkpointCursor ? { checkpointCursor } : {}),
    ...(latestCheckpoint?.status ? { checkpointStatus: latestCheckpoint.status } : {}),
    ...(latestCheckpoint?.updatedAt ? { checkpointUpdatedAt: latestCheckpoint.updatedAt } : {}),
    updatedVia: "Data Connection mirror"
  };
}

function latestMirrorRow(rows: DataConnectionMirroredDatasetRowRecord[]): DataConnectionMirroredDatasetRowRecord {
  return [...rows].sort((left, right) =>
    right.updatedAt.localeCompare(left.updatedAt) ||
    right.rowId.localeCompare(left.rowId)
  )[0] ?? rows[0]!;
}

function latestMirrorCheckpointForRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[]
): DataConnectionSourceMirrorCheckpointRecord | undefined {
  if (!rows.length || !checkpoints.length) return undefined;
  const projects = new Set(rows.map((row) => row.projectId).filter((value): value is string => Boolean(value)));
  const resources = new Set(rows.map((row) => row.resourceId).filter((value): value is string => Boolean(value)));
  const resourceTypes = new Set(rows.map((row) => row.resourceType).filter((value): value is string => Boolean(value)));
  const sources = new Set(rows.map((row) => row.sourceId).filter((value): value is string => Boolean(value)));
  const sourceInstances = new Set(rows.map((row) => row.sourceInstanceId).filter((value): value is string => Boolean(value)));
  const mirrors = new Set(rows.map((row) => row.mirrorId).filter((value): value is string => Boolean(value)));
  const targetDatasets = new Set(rows.map((row) => row.targetDatasetId).filter((value): value is string => Boolean(value)));
  const targetObjectTypes = new Set(rows.map((row) => row.targetObjectTypeId).filter((value): value is string => Boolean(value)));
  const scoped = checkpoints.filter((checkpoint) => {
    if (projects.size && checkpoint.projectId && !projects.has(checkpoint.projectId)) return false;
    if (resources.size && checkpoint.resourceId && !resources.has(checkpoint.resourceId)) return false;
    if (resourceTypes.size && checkpoint.resourceType && !resourceTypes.has(checkpoint.resourceType)) return false;
    if (sources.size && !sources.has(checkpoint.sourceId)) return false;
    if (sourceInstances.size && checkpoint.sourceInstanceId && !sourceInstances.has(checkpoint.sourceInstanceId)) return false;
    return true;
  });
  const mirrorKeys = new Set(Array.from(mirrors, dataConnectionMirrorCorrelationKey).filter(Boolean));
  const tiers = [
    scoped.filter((checkpoint) => mirrors.has(checkpoint.mirrorId)),
    scoped.filter((checkpoint) => mirrorKeys.has(dataConnectionMirrorCorrelationKey(checkpoint.mirrorId))),
    scoped.filter((checkpoint) => Boolean(checkpoint.targetObjectTypeId && targetObjectTypes.has(checkpoint.targetObjectTypeId))),
    scoped.filter((checkpoint) => Boolean(checkpoint.targetDatasetId && targetDatasets.has(checkpoint.targetDatasetId)))
  ];
  const matching = tiers.find((tier) => tier.length) ?? [];
  return [...matching].sort((left, right) =>
    (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")
    || (right.lastSuccessfulRunAt ?? "").localeCompare(left.lastSuccessfulRunAt ?? "")
    || right.checkpointId.localeCompare(left.checkpointId)
  )[0];
}

function dataConnectionMirrorCorrelationKey(mirrorId: string): string {
  return mirrorId.split(":").slice(-2).join(":");
}

function dataConnectionMirrorSyncId(mirrorId: string, sourceId: string): string {
  const sourceBoundary = `:${sourceId}:`;
  const sourceBoundaryIndex = mirrorId.lastIndexOf(sourceBoundary);
  const syncId = sourceBoundaryIndex >= 0
    ? mirrorId.slice(sourceBoundaryIndex + sourceBoundary.length).trim()
    : "";
  if (!syncId) {
    throw new SqlStudioServiceError(`Data Connection mirror identity is invalid: ${mirrorId}`, 500);
  }
  return syncId;
}

function dataConnectionMirrorTableId(row: DataConnectionMirroredDatasetRowRecord): string {
  const source = row.sourceId.replace(/^source-/u, "");
  const target = row.targetObjectTypeId ?? row.targetDatasetId ?? row.mirrorId;
  return sqlIdentifier(`${source}-${target}`);
}

function dataConnectionMirrorDisplayName(value?: string): string | undefined {
  const normalized = value
    ?.replace(/\s+-\s+rest:records\s*$/iu, "")
    .replace(/\s+mirror\s*$/iu, "")
    .trim();
  return normalized || undefined;
}

function dataConnectionMirrorTableName(row: DataConnectionMirroredDatasetRowRecord): string {
  const source = row.provenance.sourceSystem.replace(/^PTC\s+/iu, "") || row.sourceId;
  const target = row.targetObjectTypeId
    ? row.targetObjectTypeId.split(/[/:]/u).filter(Boolean).slice(-1)[0]
    : row.targetDatasetId?.split(/[/:]/u).filter(Boolean).slice(-1)[0];
  return `${source} ${humanizeIdentifier(target ?? "mirrored rows")}`;
}

function dataConnectionMirrorTableColumns(rows: DataConnectionMirroredDatasetRowRecord[]): SqlStudioColumn[] {
  const columns = new Map<string, SqlStudioColumn>();
  for (const row of rows) {
    for (const [label, value] of Object.entries(row.payload)) {
      const id = columnId(label, columns);
      if (!columns.has(id)) {
        columns.set(id, {
          id,
          label,
          type: sqlStudioColumnType(value)
        });
      }
    }
  }
  for (const column of [
    { id: "_source_primary_key", label: "_source_primary_key", type: "string" as const },
    { id: "_updated_at", label: "_updated_at", type: "timestamp" as const },
    { id: "_last_run_id", label: "_last_run_id", type: "string" as const },
    { id: "_mirror_id", label: "_mirror_id", type: "string" as const }
  ]) {
    if (!columns.has(column.id)) columns.set(column.id, column);
  }
  return Array.from(columns.values());
}

function dataConnectionMirrorSqlRow(
  row: DataConnectionMirroredDatasetRowRecord,
  columns: SqlStudioColumn[]
): Record<string, SqlStudioValue> {
  const values: Record<string, SqlStudioValue> = {};
  const payloadByColumn = new Map<string, unknown>();
  for (const [label, value] of Object.entries(row.payload)) {
    payloadByColumn.set(sqlIdentifier(label), value);
  }
  for (const column of columns) {
    if (column.id === "_source_primary_key") {
      values[column.id] = row.sourcePrimaryKey;
    } else if (column.id === "_updated_at") {
      values[column.id] = row.updatedAt;
    } else if (column.id === "_last_run_id") {
      values[column.id] = row.lastRunId;
    } else if (column.id === "_mirror_id") {
      values[column.id] = row.mirrorId;
    } else {
      values[column.id] = sqlStudioCellValue(payloadByColumn.get(column.id));
    }
  }
  return values;
}

function sqlStudioCellValue(value: unknown): SqlStudioValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(sqlStudioCellValue);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      sqlStudioCellValue(item)
    ]));
  }
  return String(value);
}

function sqlStudioColumnType(value: unknown): SqlStudioColumn["type"] {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isInteger(value) ? "long" : "double";
  if (typeof value === "string" && looksLikeTimestamp(value)) return "timestamp";
  if (Array.isArray(value)) return "array";
  if (value && typeof value === "object") return "map";
  return "string";
}

function looksLikeTimestamp(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}[T\s]/u.test(value);
}

function columnId(label: string, columns: Map<string, SqlStudioColumn>): string {
  const base = sqlIdentifier(label) || "column";
  let id = base;
  let suffix = 2;
  while (columns.has(id) && columns.get(id)?.label !== label) {
    id = `${base}_${suffix}`;
    suffix += 1;
  }
  return id;
}

function humanizeIdentifier(value: string): string {
  return value
    .replace(/[_-]+/gu, " ")
    .replace(/\b\w/gu, (match) => match.toUpperCase());
}

function latestTimestamp(values: string[]): string | undefined {
  return values.filter(Boolean).sort((left, right) => right.localeCompare(left))[0];
}

function earliestTimestamp(values: string[]): string | undefined {
  return values.filter(Boolean).sort((left, right) => left.localeCompare(right))[0];
}
