import type { PlatformProjectResourceRecord } from "../../../shared/types";
import type { useI18n } from "../../../i18n/context";
import type { PipelineDatasetOutputContractEvidence } from "#shared/pipeline";

export type DatasetPreviewDetail = {
  copyable?: boolean;
  label: string;
  value: string;
};

export function dataConnectionSyncDetails(
  resource: PlatformProjectResourceRecord,
  i18n: ReturnType<typeof useI18n>
): DatasetPreviewDetail[] {
  const sourceId = metadataString(resource.metadata, "dataConnectionSourceId");
  const targetObjectTypeId = metadataString(resource.metadata, "dataConnectionTargetObjectTypeId");
  const targetDatasetId = metadataString(resource.metadata, "dataConnectionTargetDatasetId");
  const mirrorId = metadataString(resource.metadata, "dataConnectionMirrorId");
  const lastRunId = metadataString(resource.metadata, "dataConnectionLastRunId");
  const checkpointCursor = metadataString(resource.metadata, "dataConnectionCheckpointCursor");
  const updatedViaDisplay = metadataString(resource.metadata, "updatedViaDisplay");
  const mirroredRows = metadataNumber(resource.metadata, "dataConnectionMirrorRows");
  const rows = mirroredRows == null
    ? null
    : i18n.t("datasetPreview.mirroredRowsValue", { count: i18n.number(mirroredRows) } as never);

  return [
    sourceId ? { copyable: true, label: i18n.t("datasetPreview.dataConnectionSource"), value: sourceId } : null,
    targetObjectTypeId || targetDatasetId
      ? {
        copyable: true,
        label: i18n.t("datasetPreview.dataConnectionTarget"),
        value: targetObjectTypeId ?? targetDatasetId!
      }
      : null,
    lastRunId ? { copyable: true, label: i18n.t("datasetPreview.syncRunId"), value: lastRunId } : null,
    checkpointCursor ? { copyable: true, label: i18n.t("datasetPreview.checkpointCursor"), value: checkpointCursor } : null,
    mirrorId ? { copyable: true, label: i18n.t("datasetPreview.mirrorId"), value: mirrorId } : null,
    updatedViaDisplay ? { label: i18n.t("datasetPreview.updatedVia"), value: updatedViaDisplay } : null,
    rows ? { label: i18n.t("datasetPreview.mirroredRows"), value: rows } : null
  ].filter((detail): detail is DatasetPreviewDetail => detail !== null);
}

export function metadataString(metadata: Record<string, unknown> | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function metadataNumber(metadata: Record<string, unknown> | undefined, key: string): number | null {
  const value = metadata?.[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

export function metadataBoolean(metadata: Record<string, unknown> | undefined, key: string): boolean {
  return metadata?.[key] === true;
}

export function datasetDisplayRid(
  resource: Pick<PlatformProjectResourceRecord, "metadata" | "resourceId">
): string {
  return metadataString(resource.metadata, "datasetRid") ?? resource.resourceId;
}

type PublishedDatasetCheck = Pick<PipelineDatasetOutputContractEvidence["expectations"][number],
  "id" | "kind" | "checkedRowCount"> & { columnLabels: string[]; threshold?: number };

function objectRecord(input: unknown): Record<string, unknown> | undefined {
  return input !== null && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : undefined;
}

export function publishedDatasetPipelineChecks(resource: PlatformProjectResourceRecord) {
  if (resource.metadata?.source !== "pipeline-output") return null;
  const build = objectRecord(resource.metadata.pipelineOutput);
  const executionId = metadataString(build, "executionId");
  const pipelineResourceId = metadataString(build, "pipelineResourceId");
  const materializedAt = metadataString(build, "materializedAt");
  const contract = objectRecord(build?.outputContract);
  if (!executionId || !pipelineResourceId || !materializedAt || !Number.isFinite(Date.parse(materializedAt))
    || !Array.isArray(contract?.expectations)) return null;

  const columns = Array.isArray(build?.columns) ? build.columns : [];
  const labels = new Map(columns.flatMap((column) => {
    const entry = objectRecord(column);
    const key = metadataString(entry, "key");
    return key ? [[key, metadataString(entry, "label") ?? key] as const] : [];
  }));
  const definitions = Array.isArray(contract.expectationDefinitions) ? contract.expectationDefinitions : [];
  const thresholds = new Map(definitions.flatMap((definition) => {
    const entry = objectRecord(definition);
    const id = metadataString(entry, "id");
    const threshold = metadataNumber(entry, "threshold");
    return id && threshold !== null ? [[id, threshold] as const] : [];
  }));
  const checks = contract.expectations.flatMap((expectation): PublishedDatasetCheck[] => {
    const entry = objectRecord(expectation);
    const id = metadataString(entry, "id");
    const kind = entry?.kind;
    if (!id || entry?.status !== "passed" || (
      kind !== "rowCountMinimum" && kind !== "rowCountMaximum" && kind !== "primaryKey"
      && kind !== "columnNonNull" && kind !== "columnUnique"
    )) return [];
    const checkedRowCount = metadataNumber(entry, "checkedRowCount");
    const keys = Array.isArray(entry.columnKeys) ? entry.columnKeys : [];
    return [{
      id,
      kind,
      checkedRowCount: checkedRowCount !== null && Number.isSafeInteger(checkedRowCount) && checkedRowCount >= 0
        ? checkedRowCount : undefined,
      columnLabels: keys.flatMap((key) => typeof key === "string" ? [labels.get(key) ?? key] : []),
      threshold: thresholds.get(id)
    }];
  });
  return { executionId, pipelineResourceId, materializedAt, checks };
}
