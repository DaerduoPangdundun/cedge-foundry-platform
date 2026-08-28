import type {
  DataConnectionRegistryResponse,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import {
  dataConnectionSourceVisibleInScope
} from "../scope/scope.js";
import {
  resolveDataConnectionSourcePreview,
  resolveDataConnectionSourceSchema,
  type DataConnectionSourcePreviewSnapshotLoader,
  type DataConnectionSourceSchemaSnapshotLoader
} from "./source_snapshot_resolution.js";

export interface LoadVisibleDataConnectionSourceSchemaInput {
  registry: DataConnectionRegistryResponse;
  sourceId: string;
  scope?: DataConnectionProjectScope;
  loadSnapshot?: DataConnectionSourceSchemaSnapshotLoader;
}

export interface LoadVisibleDataConnectionSourcePreviewInput {
  registry: DataConnectionRegistryResponse;
  sourceId: string;
  request?: DataConnectionSourcePreviewRequest;
  scope?: DataConnectionProjectScope;
  loadSnapshot?: DataConnectionSourcePreviewSnapshotLoader;
}

export async function loadVisibleDataConnectionSourceSchema({
  registry,
  sourceId,
  scope = {},
  loadSnapshot
}: LoadVisibleDataConnectionSourceSchemaInput): Promise<DataConnectionSourceSchemaResponse | null> {
  if (!dataConnectionSourceVisibleInScope(registry, sourceId, scope)) return null;
  const snapshot = await resolveDataConnectionSourceSchema(registry, sourceId, loadSnapshot);
  return snapshot ? sourceSecurityAppliedSnapshot(registry, sourceId, snapshot) : null;
}

export async function loadVisibleDataConnectionSourcePreview({
  registry,
  sourceId,
  request = {},
  scope = {},
  loadSnapshot
}: LoadVisibleDataConnectionSourcePreviewInput): Promise<DataConnectionSourcePreviewResponse | null> {
  if (!dataConnectionSourceVisibleInScope(registry, sourceId, scope)) return null;
  const snapshot = await resolveDataConnectionSourcePreview(registry, sourceId, request, loadSnapshot);
  return snapshot ? sourceSecurityAppliedSnapshot(registry, sourceId, snapshot) : null;
}

function sourceSecurityAppliedSnapshot<T extends DataConnectionSourceSchemaResponse | DataConnectionSourcePreviewResponse>(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  snapshot: T
): T {
  const sourceSecurity = registry.sources.find((source) => source.id === sourceId)?.security;
  if (!sourceSecurity?.policyId && !sourceSecurity?.markings.length) return snapshot;
  const snapshotSecurity = snapshot.provenance.security;
  if (sourceSecurity.policyId && snapshotSecurity?.policyId && sourceSecurity.policyId !== snapshotSecurity.policyId) {
    throw new Error(`Data Connection source ${sourceId} snapshot security policy conflicts with its governed Source policy.`);
  }
  return {
    ...snapshot,
    provenance: {
      ...snapshot.provenance,
      security: {
        ...(sourceSecurity.policyId || snapshotSecurity?.policyId
          ? { policyId: sourceSecurity.policyId ?? snapshotSecurity?.policyId }
          : {}),
        markings: [...new Set([
          ...sourceSecurity.markings,
          ...(snapshotSecurity?.markings ?? [])
        ])]
      }
    }
  };
}
