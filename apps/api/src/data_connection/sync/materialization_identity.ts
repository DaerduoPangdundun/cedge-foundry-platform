import { createHash } from "node:crypto";
import type { DataConnectionSyncRunRecord } from "#shared/data-connection";

export function dataConnectionMirrorOutputResourceId(
  run: Pick<DataConnectionSyncRunRecord, "projectId" | "sourceId" | "syncId">,
  outputObjectTypeId?: string
): string | undefined {
  if (!run.projectId) return undefined;
  const identity = [
    run.projectId,
    run.sourceId,
    run.syncId,
    ...(outputObjectTypeId ? [outputObjectTypeId] : [])
  ].join(":");
  return [
    "data-connection-mirror",
    stableResourceToken(run.projectId, 28),
    stableResourceToken(run.sourceId, 36),
    stableResourceToken(run.syncId, 48),
    ...(outputObjectTypeId ? [stableResourceToken(outputObjectTypeId, 36)] : []),
    createHash("sha256").update(JSON.stringify(identity)).digest("hex").slice(0, 8)
  ].filter(Boolean).join("-");
}

function stableResourceToken(value: string, maxLength: number): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength) || "dataset";
}
