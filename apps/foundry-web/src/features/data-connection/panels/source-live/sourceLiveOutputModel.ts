import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import type { FileExplorerRecord } from "../../../../shared/types";
import type { Source, Sync } from "../../domain/dataConnectionModel";
import { logicalActiveMirroredRows } from "../../domain/logicalMirrorRows";
import type { sourceLiveSyncCheckpointSummary } from "./sourceLiveSyncCheckpointModel";

type SourceLiveSyncSqlOutput = {
  activeRows?: number;
  datasetId?: string;
  objectTypeId?: string;
  tableIds: string[];
};

export function sourceMirrorRowsSourceId(source: Source, syncs: Sync[] = []): string {
  const syncSourceId = syncs
    .map((sync) => (sync.sourceId || sync.connectorSourceId || "").trim())
    .find(Boolean);
  if (syncSourceId) return syncSourceId;
  return source.objectRefs
    ?.map((objectRef) => objectRef.trim())
    .find((objectRef) => /^source-[^:\s]+$/i.test(objectRef))
    ?? source.id;
}

function sqlIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "worksheet";
}

function mirroredSqlTableId(sourceId: string, target: string): string {
  const source = sourceId.replace(/^source-/u, "");
  return sqlIdentifier(`${source}-${target}`);
}

export function syncSqlOutput(
  sync: Sync,
  summary: ReturnType<typeof sourceLiveSyncCheckpointSummary>,
  mirroredRows: DataConnectionMirroredDatasetRowRecord[],
  mirroredRowsLoaded: boolean
): SourceLiveSyncSqlOutput | null {
  if (!summary || sync.status === "blocked") return null;
  const sourceId = summary.latest?.sourceId ?? sync.sourceId;
  const mirrorTargets = mirroredRowsLoaded
    ? materializedTargetsForMirrors(mirroredRows, sourceId, summary.mirrorIds, summary.resources)
    : [];
  const declaredTargetSet = new Set(sync.objectRefs ?? []);
  const checkpointTargetSet = new Set(summary.targetObjectTypeIds);
  const declaredMirrorTargets = declaredTargetSet.size
    ? mirrorTargets.filter((target) => declaredTargetSet.has(target) || checkpointTargetSet.has(target))
    : mirrorTargets.filter((target) => checkpointTargetSet.has(target));
  const materializedTargets = declaredMirrorTargets;
  if (!materializedTargets.length) return null;
  const targets = materializedTargets;
  const tableIds = targets.map((target) => mirroredSqlTableId(sourceId, target));
  if (!tableIds.length) return null;
  const output: SourceLiveSyncSqlOutput = { tableIds };
  if (mirroredRowsLoaded) {
    // The checkpoint is persisted per target object type, while a connector
    // run can publish several targets in one generation. Using the latest
    // checkpoint's rowsMirrored would therefore report only whichever target
    // sorted last (for example, 1 Users row instead of all 306 Principal
    // rows). The loaded current-row projection is the source of truth for the
    // aggregate output count across all targets, including SNAPSHOT runs.
    output.activeRows = activeMirroredRowsForTargets(
      mirroredRows,
      sourceId,
      targets,
      summary.mirrorIds,
      summary.resources
    );
  }
  if (summary.targetDatasets[0]) output.datasetId = summary.targetDatasets[0];
  if (targets[0] && targets[0] !== summary.targetDatasets[0]) output.objectTypeId = targets[0];
  return output;
}

function materializedTargetsForMirrors(
  rows: DataConnectionMirroredDatasetRowRecord[],
  sourceId: string,
  mirrorIds: string[],
  resources: Array<{ resourceId: string; resourceType: string }>
): string[] {
  const mirrorIdSet = new Set(mirrorIds);
  const resourceSet = new Set(resources.map(({ resourceId, resourceType }) => `${resourceType}:${resourceId}`));
  if (!resourceSet.size) return [];
  return Array.from(new Set(rows
    .filter((row) => row.sourceId === sourceId
      && mirrorIdSet.has(row.mirrorId)
      && Boolean(row.resourceId && row.resourceType && resourceSet.has(`${row.resourceType}:${row.resourceId}`)))
    .map((row) => row.targetObjectTypeId ?? row.targetDatasetId)
    .filter((target): target is string => Boolean(target?.trim()))));
}

export function tableIdSummary(tableIds: string[]): string {
  if (tableIds.length <= 2) return tableIds.join(", ");
  return `${tableIds.slice(0, 2).join(", ")} +${tableIds.length - 2}`;
}

function activeMirroredRowsForTargets(
  rows: DataConnectionMirroredDatasetRowRecord[],
  sourceId: string,
  targets: string[],
  mirrorIds: string[],
  resources: Array<{ resourceId: string; resourceType: string }>
): number {
  const targetSet = new Set(targets);
  const mirrorIdSet = new Set(mirrorIds);
  const resourceSet = new Set(resources.map(({ resourceId, resourceType }) => `${resourceType}:${resourceId}`));
  return logicalActiveMirroredRows(rows.filter((row) => {
    if (row.sourceId !== sourceId) return false;
    if (!mirrorIdSet.has(row.mirrorId)) return false;
    if (!row.resourceId || !row.resourceType || !resourceSet.has(`${row.resourceType}:${row.resourceId}`)) return false;
    const target = row.targetObjectTypeId && targetSet.has(row.targetObjectTypeId)
      ? row.targetObjectTypeId
      : row.targetDatasetId && targetSet.has(row.targetDatasetId)
        ? row.targetDatasetId
        : null;
    return Boolean(target);
  })).length;
}

export function syncSqlOutputRowsText(
  i18n: I18nApi,
  output: SourceLiveSyncSqlOutput,
  state: { failed: boolean; loading: boolean }
): string {
  if (output.activeRows !== undefined) {
    return i18n.t("dataConnection.mirroredRowsCount", { count: i18n.number(output.activeRows) });
  }
  if (state.loading) return i18n.t("dataConnection.loadingMirroredRows");
  if (state.failed) return i18n.t("dataConnection.mirroredRowsUnavailable");
  return i18n.t("common.notReported");
}

export function sourceLiveOutputProjectLabel(
  i18n: I18nApi,
  projectContext: FileExplorerRecord | null,
  projectId: string | null
) {
  return projectContext?.name?.trim()
    || projectId?.trim()
    || i18n.t("common.notAvailable");
}

export function sourceLiveOutputProjectTitle(
  projectContext: FileExplorerRecord | null,
  projectId: string | null
) {
  const name = projectContext?.name?.trim();
  const location = [name].filter(Boolean).join("/");
  if (location && projectId) return `/${location} (${projectId})`;
  if (location) return `/${location}`;
  return projectId?.trim() || undefined;
}

export function sourceLiveOutputDatasetLabel(
  sync: Pick<Sync, "name">,
  source: Pick<Source, "name">,
  datasetId: string | undefined
): string | undefined {
  const readableName = [sync.name, source.name]
    .map((value) => value.trim()
      .replace(/\s+(?:json\s+)?(?:table\s+)?snapshots?$/iu, "")
      .replace(/\s+dataset$/iu, "")
      .trim())
    .find(Boolean);
  return readableName || datasetId;
}

export function sourceLiveTargetDatasetLabel(
  sync: Pick<Sync, "name">,
  source: Pick<Source, "name">,
  datasetIds: string[]
): string | undefined {
  if (datasetIds.length === 1) {
    return sourceLiveOutputDatasetLabel(sync, source, datasetIds[0]);
  }
  return datasetIds.join(", ") || undefined;
}
