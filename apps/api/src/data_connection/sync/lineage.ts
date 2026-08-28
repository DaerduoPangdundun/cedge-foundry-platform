import { createHash } from "node:crypto";
import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceAccessPolicy,
  DataConnectionSourceInstance,
  DataConnectionSourceInstancesResponse,
  DataConnectionSync,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot,
  DataConnectionSyncSnapshotsResponse
} from "#shared/data-connection";
import { dataConnectionRunsRoot } from "../storage/paths.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { dataConnectionSourceProjectBindings } from "../scope/project_bindings.js";

export function dataConnectionSourceInstanceId(sourceId: string): string {
  return `source-instance:${sourceId}`;
}

export function dataConnectionSyncSnapshotId(runId: string): string {
  return `sync-snapshot:${runId}`;
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function sourceHealthConfigured(source: DataConnectionSource): boolean {
  return Boolean(source.health.configured);
}

export function buildDataConnectionSourceInstance(
  source: DataConnectionSource,
  registry: Pick<DataConnectionRegistryResponse, "version" | "configuration" | "generatedAt">
): DataConnectionSourceInstance {
  const projectBindings = dataConnectionSourceProjectBindings(source);
  return {
    instanceId: dataConnectionSourceInstanceId(source.id),
    sourceId: source.id,
    sourceName: source.name,
    kind: source.kind,
    status: source.status,
    runtime: source.runtime,
    system: source.system,
    owner: source.owner,
    authMode: source.authMode,
    ...(source.endpoint ? { endpoint: source.endpoint } : {}),
    ...(source.iconUrl ? { iconUrl: source.iconUrl } : {}),
    ontologyDataSources: [...source.ontologyDataSources],
    capabilityIds: [...source.capabilities],
    syncIds: [...source.syncIds],
    agentIds: [...source.agentIds],
    webhookIds: [...source.webhookIds],
    ...(projectBindings.length ? { projectBindings } : {}),
    ...sourceSecurityField(source.security),
    health: {
      ...source.health,
      diagnostics: [...source.health.diagnostics]
    },
    createdAt: registry.generatedAt,
    updatedAt: source.health.lastCheckedAt ?? registry.generatedAt,
    ...(source.credentialRef ? { credentialRef: { ...source.credentialRef } } : {}),
    ...(source.credentialRotation ? { credentialRotation: { ...source.credentialRotation } } : {}),
    credentialBoundary: {
      mode: source.authMode,
      configured: sourceHealthConfigured(source),
      ...(source.authMode !== "none" ? { reference: source.credentialRef?.ref ?? `${source.system}:${source.id}` } : {}),
      ...(source.credentialRef?.status ? { status: source.credentialRef.status } : {})
    },
    provenance: {
      provider: "registry_projection",
      registryVersion: registry.version,
      configurationMode: registry.configuration.mode
    }
  };
}

export function buildDataConnectionSourceInstances(
  registry: DataConnectionRegistryResponse
): DataConnectionSourceInstance[] {
  return registry.sources.map((source) => buildDataConnectionSourceInstance(source, registry));
}

function syncForRun(
  registry: DataConnectionRegistryResponse,
  run: DataConnectionSyncRunRecord
): DataConnectionSync | undefined {
  return registry.syncs.find((sync) => sync.id === run.syncId);
}

function sourceForRun(
  registry: DataConnectionRegistryResponse,
  run: DataConnectionSyncRunRecord
): DataConnectionSource | undefined {
  return registry.sources.find((source) => source.id === run.sourceId);
}

export function buildDataConnectionSyncSnapshot(
  registry: DataConnectionRegistryResponse,
  run: DataConnectionSyncRunRecord
): DataConnectionSyncSnapshot {
  const source = sourceForRun(registry, run);
  const sync = syncForRun(registry, run);
  const sourceInstanceId = run.sourceInstanceId
    ?? dataConnectionSourceInstanceId(run.sourceId);
  const ontologyDataSources = source?.ontologyDataSources ?? [];
  const security = run.security ?? source?.security;
  const blockers = [...run.blockers];
  const artifacts = run.artifacts?.map((artifact) => ({
    ...artifact,
    ...(artifact.fields ? { fields: artifact.fields.map((field) => ({ ...field })) } : {}),
    // Connector artifacts are immutable after a run is prepared. Reuse the
    // tabular payload here instead of duplicating every cell while the run and
    // its persisted snapshot coexist in memory. A million-row snapshot would
    // otherwise acquire a second full object graph before projection starts.
    ...(artifact.rows ? { rows: artifact.rows } : {}),
    ...sourceSecurityField(artifact.security ?? security),
    ...(artifact.metadata ? { metadata: { ...artifact.metadata } } : {})
  }));
  const sourceCursor = run.sourceCursor ?? run.checkpointAfter ?? run.finishedAt;
  return {
    snapshotId: run.snapshotId ?? dataConnectionSyncSnapshotId(run.runId),
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    ...(run.branchName ? { branchName: run.branchName } : {}),
    runId: run.runId,
    syncId: run.syncId,
    syncName: run.syncName,
    sourceId: run.sourceId,
    sourceInstanceId,
    status: run.status,
    mode: run.mode,
    ...(run.transactionType ? { transactionType: run.transactionType } : {}),
    ...(run.executionScope ? { executionScope: run.executionScope } : {}),
    ...(run.objectRefs?.length ? { objectRefs: [...run.objectRefs] } : {}),
    target: run.target,
    ...(run.materializationTarget ? { materializationTarget: { ...run.materializationTarget } } : {}),
    ...(run.materializationTargets?.length ? {
      materializationTargets: run.materializationTargets.map((target) => ({ ...target }))
    } : {}),
    ...(run.materialization ? {
      materialization: {
        ...run.materialization,
        target: { ...run.materialization.target },
        targets: run.materialization.targets.map((target) => ({ ...target })),
        diagnostics: [...run.materialization.diagnostics]
      }
    } : {}),
    dryRun: run.dryRun,
    ...(typeof run.rows === "number" ? { rows: run.rows } : {}),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    ontologyDataSources,
    toolNames: [...run.toolNames],
    blockers,
    ...sourceSecurityField(security),
    ...(artifacts?.length ? { artifacts } : {}),
    schemaDigest: digest({
      sourceId: run.sourceId,
      ontologyDataSources,
      target: run.target,
      tools: run.toolNames,
      artifacts: artifacts?.map((artifact) => ({
        kind: artifact.kind,
        name: artifact.name,
        entityRef: artifact.entityRef,
        fields: artifact.fields?.map((field) => field.name),
        markings: artifact.security?.markings
      })) ?? []
    }),
    contentDigest: digest({
      runId: run.runId,
      status: run.status,
      rows: run.rows,
      sourceId: run.sourceId,
      syncId: run.syncId,
      transactionType: run.transactionType,
      executionScope: run.executionScope,
      objectRefs: run.objectRefs,
      target: run.target,
      materializationTarget: run.materializationTarget,
      materializationTargets: run.materializationTargets,
      finishedAt: run.finishedAt,
      sourceCursor,
      checkpointBefore: run.checkpointBefore,
      checkpointAfter: run.checkpointAfter,
      materialization: run.materialization,
      security,
      artifacts: artifacts?.map((artifact) => ({
        artifactId: artifact.artifactId,
        rowCount: artifact.rowCount,
        rows: artifact.rows
      })) ?? []
    }),
    sourceCursor,
    providerVersion: `${registry.version}:${sync?.id ?? run.syncId}`,
    diagnostics: blockers.length ? blockers : sync?.blockers ?? [],
    provenance: {
      provider: "sync_run",
      registryVersion: registry.version,
      sourceInstanceId
    }
  };
}

function sourceSecurityField(
  security: DataConnectionSourceAccessPolicy | undefined
): { security?: DataConnectionSourceAccessPolicy } {
  if (!security) return {};
  return {
    security: {
      ...(security.policyId ? { policyId: security.policyId } : {}),
      markings: [...security.markings],
      ...(security.read ? { read: { actors: [...security.read.actors], groups: [...security.read.groups] } } : {}),
      ...(security.operate ? { operate: { actors: [...security.operate.actors], groups: [...security.operate.groups] } } : {}),
      ...(security.manage ? { manage: { actors: [...security.manage.actors], groups: [...security.manage.groups] } } : {})
    }
  };
}

export function sourceInstancesResponse(
  registry: DataConnectionRegistryResponse
): DataConnectionSourceInstancesResponse {
  const sourceInstances = buildDataConnectionSourceInstances(registry);
  return {
    ok: true,
    kind: "data_connection_source_instances",
    generatedAt: new Date().toISOString(),
    total: sourceInstances.length,
    sourceInstances
  };
}

export function syncSnapshotsResponse(
  appRoot: string,
  snapshots: DataConnectionSyncSnapshot[],
  storage: PlatformStorageOptions = {}
): DataConnectionSyncSnapshotsResponse {
  return {
    ok: true,
    kind: "data_connection_sync_snapshots",
    generatedAt: new Date().toISOString(),
    root: dataConnectionRunsRoot(appRoot, storage),
    total: snapshots.length,
    totalMode: "exact",
    items: snapshots,
    page: { limit: Math.max(1, snapshots.length), nextCursor: null }
};
}
