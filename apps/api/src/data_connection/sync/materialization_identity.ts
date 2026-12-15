import { createHash } from "node:crypto";
import type { DataConnectionSyncRunRecord } from "#shared/data-connection";

type MirrorScope = Pick<DataConnectionSyncRunRecord, "projectId" | "resourceType" | "resourceId" | "sourceId">;

function stableMirrorToken(value: string): string {
  const trimmed = value.trim();
  return trimmed ? trimmed.replaceAll(/\s+/g, "-") : "blank";
}

export function dataConnectionMirrorIdPrefix(scope: MirrorScope): string {
  return [
    "source-mirror",
    scope.projectId ?? "global",
    scope.resourceType ?? "no-resource-type",
    scope.resourceId ?? "no-resource",
    scope.sourceId
  ].map(stableMirrorToken).join(":") + ":";
}

export function dataConnectionMirrorId(scope: MirrorScope, syncId: string): string {
  return dataConnectionMirrorIdPrefix(scope) + stableMirrorToken(syncId);
}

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
