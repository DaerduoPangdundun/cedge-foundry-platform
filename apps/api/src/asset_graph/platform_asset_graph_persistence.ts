import { randomUUID } from "node:crypto";
import type { PlatformAssetGraphResponse } from "#shared/asset-graph";
import type { PlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

export interface PlatformAssetGraphPersistenceWriteResult {
  snapshotId: string;
  persistedAt: string;
  runtimeId: string;
  nodes: number;
  edges: number;
}

export interface PlatformAssetGraphPersistedSnapshot extends PlatformAssetGraphPersistenceWriteResult {
  graph: PlatformAssetGraphResponse;
}

export interface PlatformAssetGraphSnapshotWriteOperation extends PlatformTenantScope {
  kind: "asset-graph.snapshot.write";
  namespace: string;
  snapshot: PlatformAssetGraphPersistedSnapshot;
}

export interface PlatformAssetGraphPersistence {
  prepareSnapshot?(
    namespace: string,
    graph: PlatformAssetGraphResponse
  ): PlatformAssetGraphPersistedSnapshot | Promise<PlatformAssetGraphPersistedSnapshot>;
  writeSnapshot(namespace: string, graph: PlatformAssetGraphResponse, tenant: PlatformTenantScope): Promise<PlatformAssetGraphPersistenceWriteResult>;
  readLatestSnapshot(namespace: string, tenant: PlatformTenantScope): Promise<PlatformAssetGraphPersistedSnapshot | null>;
}

export function platformAssetGraphPersistedSnapshot(
  graph: PlatformAssetGraphResponse,
  options: Partial<Pick<PlatformAssetGraphPersistedSnapshot, "snapshotId" | "persistedAt">> = {}
): PlatformAssetGraphPersistedSnapshot {
  return {
    snapshotId: options.snapshotId ?? platformAssetGraphSnapshotId(graph),
    persistedAt: options.persistedAt ?? new Date().toISOString(),
    runtimeId: graph.provenance.runtimeId,
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    graph
  };
}

export function platformAssetGraphSnapshotWriteOperation(
  namespace: string,
  snapshot: PlatformAssetGraphPersistedSnapshot,
  tenant: PlatformTenantScope
): PlatformAssetGraphSnapshotWriteOperation {
  return {
    kind: "asset-graph.snapshot.write",
    namespace,
    snapshot,
    ...tenant
  };
}

export function platformAssetGraphSnapshotId(graph: PlatformAssetGraphResponse): string {
  const stamp = graph.generatedAt.replace(/[^0-9A-Za-z]/g, "");
  return `${graph.provenance.runtimeId}-${stamp}-${randomUUID().slice(0, 8)}`;
}
