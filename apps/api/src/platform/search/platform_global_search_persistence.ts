import type { SearchResult } from "#shared/evidence";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";

export interface PlatformGlobalSearchDocument {
  documentId: string;
  id: string;
  kind: string;
  title: string;
  context: string;
  text: string;
  raw: unknown;
  scoreBase: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export interface PlatformGlobalSearchSnapshot {
  snapshotId: string;
  generatedAt: string;
  documentCount: number;
  diagnostics?: string[];
}

export interface PlatformGlobalSearchSnapshotWrite extends PlatformGlobalSearchSnapshot {
  documents: PlatformGlobalSearchDocument[];
}

export interface PlatformGlobalSearchQueryOptions extends PlatformTenantScope {
  kind?: string;
  limit?: number;
  projectId?: string;
  projectIds?: readonly string[];
  query?: string;
  resourceType?: string;
}

export interface PlatformGlobalSearchQueryResult {
  latestSnapshotId?: string;
  generatedAt?: string;
  documents: PlatformGlobalSearchDocument[];
}

export interface PlatformGlobalSearchSnapshotCompactionOptions extends PlatformTenantScope {
  retainSnapshots?: number;
  limit?: number;
}

export interface PlatformGlobalSearchSnapshotCompactionResult {
  latestSnapshotId?: string;
  retainedSnapshots: number;
  staleSnapshotIds: string[];
  snapshotRowsDeleted: number;
  documentRowsDeleted: number;
}

export interface PlatformGlobalSearchPersistenceWriteOptions {
  actor?: string;
  documentBatchSize?: number;
  tenant: PlatformTenantScope;
}

export interface PlatformGlobalSearchPersistence {
  getLatestSnapshot(
    namespace: string,
    tenant?: PlatformTenantScope
  ): Promise<PlatformGlobalSearchSnapshot | null>;
  queryLatestDocuments(
    namespace: string,
    options?: PlatformGlobalSearchQueryOptions
  ): Promise<PlatformGlobalSearchQueryResult>;
  replaceSnapshot(
    namespace: string,
    snapshot: PlatformGlobalSearchSnapshotWrite,
    options: PlatformGlobalSearchPersistenceWriteOptions
  ): Promise<void>;
  compactSnapshots(
    namespace: string,
    options?: PlatformGlobalSearchSnapshotCompactionOptions
  ): Promise<PlatformGlobalSearchSnapshotCompactionResult>;
}

export function globalSearchDocumentId(result: SearchResult): string {
  return `${result.kind}:${result.id}`;
}
