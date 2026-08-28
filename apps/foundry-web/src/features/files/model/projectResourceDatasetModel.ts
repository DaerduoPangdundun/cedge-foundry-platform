import type { PlatformProjectResourceRecord } from "../../../shared/types";

const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_KIND = "data_connection.mirror_output_dataset";
const DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE = "dataset";

/**
 * Resolves a governed Data Connection mirror resource to the dataset-preview
 * route identity without coupling the Files registry facade to metadata rules.
 */
export function projectResourceDatasetPreviewRouteTarget(
  resource: PlatformProjectResourceRecord
): string | null {
  const metadata = dataConnectionMirrorDatasetMetadata(resource);
  if (!metadata?.sourceId) return null;
  const target = metadata.targetObjectTypeId ?? metadata.targetDatasetId ?? metadata.mirrorId;
  if (!target) return null;
  return sqlIdentifier(`${metadata.sourceId.replace(/^source-/u, "")}-${target}`);
}

function dataConnectionMirrorDatasetMetadata(
  resource: PlatformProjectResourceRecord
): { mirrorId?: string; sourceId?: string; targetDatasetId?: string; targetObjectTypeId?: string } | null {
  if (resource.resourceType !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_TYPE) return null;
  const metadata = resource.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const dataConnection = metadata.dataConnection;
  if (!dataConnection || typeof dataConnection !== "object" || Array.isArray(dataConnection)) return null;
  const record = dataConnection as Record<string, unknown>;
  if (metadataString(record, "kind") !== DATA_CONNECTION_MIRROR_OUTPUT_RESOURCE_KIND) return null;
  return {
    mirrorId: metadataString(record, "mirrorId") ?? undefined,
    sourceId: metadataString(record, "sourceId") ?? undefined,
    targetDatasetId: metadataString(record, "targetDatasetId") ?? undefined,
    targetObjectTypeId: metadataString(record, "targetObjectTypeId") ?? undefined
  };
}

function metadataString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function sqlIdentifier(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/-/g, "_");
}
