import type { PlatformProjectResourceRecord } from "../../../shared/types";
import type { useI18n } from "../../../i18n/context";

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
