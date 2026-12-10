import type { DataConnectionSyncArtifact } from "#shared/data-connection";
import { digest } from "./mirror_projection_digest.js";

export function mirrorArtifactRowIdentity(input: {
  artifact: DataConnectionSyncArtifact;
  mirrorId: string;
  runId: string;
  row: string[];
  rowIndex: number;
  explicitRowKey?: string;
  explicitPayload?: Record<string, unknown>;
}) {
  const { artifact, mirrorId, runId, row, rowIndex, explicitRowKey, explicitPayload } = input;
  const sourcePrimaryKey = explicitRowKey?.trim() || sourcePrimaryKeyForArtifactRow(artifact, row, rowIndex);
  const payload = explicitPayload ?? payloadForArtifactRow(artifact, row);
  const contentDigest = digest(payload);
  const rowId = `mirrored-row:${digest(`${mirrorId}:${sourcePrimaryKey}`).slice(0, 32)}`;
  const eventId = `mirrored-row-event:${digest(`${runId}:${rowId}:${contentDigest}`).slice(0, 32)}`;
  return { sourcePrimaryKey, payload, contentDigest, rowId, eventId };
}

function sourcePrimaryKeyForArtifactRow(artifact: DataConnectionSyncArtifact, row: string[], rowIndex: number): string {
  const keyIndex = artifact.fields?.findIndex((field) => /^(id|object id|key|number|code)$/i.test(field.name.trim())) ?? -1;
  const keyValue = keyIndex >= 0 ? row[keyIndex]?.trim() : undefined;
  return `${artifact.artifactId}:${keyValue || rowIndex + 1}`;
}

function payloadForArtifactRow(artifact: DataConnectionSyncArtifact, row: string[]): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const used = new Map<string, number>();
  const columnCount = Math.max(row.length, artifact.fields?.length ?? 0);
  for (let index = 0; index < columnCount; index += 1) {
    const baseName = artifact.fields?.[index]?.name?.trim() || `column_${index + 1}`;
    const count = used.get(baseName) ?? 0;
    used.set(baseName, count + 1);
    const name = count ? `${baseName}_${count + 1}` : baseName;
    const value = row[index] ?? "";
    payload[name] = artifact.fields?.[index]?.type.trim().toLowerCase() === "long"
      && value !== ""
      && Number.isFinite(Number(value))
      ? Number(value)
      : value;
  }
  return payload;
}
