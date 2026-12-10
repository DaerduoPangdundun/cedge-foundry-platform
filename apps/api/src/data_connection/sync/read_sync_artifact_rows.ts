import type { DataConnectionRegistryResponse, DataConnectionSyncSnapshot } from "#shared/data-connection";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { DataConnectionConnectorArtifactStore } from "../connectors/connector_artifact_store.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import { resolveDataConnectionSourceResourceAuthority } from "../scope/source_resource_authority.js";
import { scopeDataConnectionSyncSnapshots } from "../scope/scope.js";
import type { DataConnectionSyncRunStore } from "../storage/sync_run_store.js";
import { platformOperationAuthorityDigest as hash } from "../../platform/operations/platform_operation_project_authority.js";

const fail = (message: string, status = 409): never => { throw Object.assign(new Error(message), { status }); };
/** Server-owned descriptor lookup. Consumers must drain to EOF before publishing any result. */
export async function* readDataConnectionSyncArtifactRows(options: {
  store: DataConnectionSyncRunStore;
  artifacts: DataConnectionConnectorArtifactStore;
  registry(scope: DataConnectionProjectScope): Promise<DataConnectionRegistryResponse>;
  projects?: Pick<PlatformProjectService, "getResource">;
}, snapshotId: string, artifactId: string, input: DataConnectionProjectScope) {
  const scope = { ...input, actorGroups: [...(input.actorGroups ?? [])], sourceAccessMode: "read" as const };
  if (!scope.organizationId || !scope.spaceId || !scope.projectId || !scope.actor || scope.elevation || scope.unrestricted || !options.projects)
    return fail("Artifact reads require current non-elevated project Source authority.", 403);
  const load = async (): Promise<DataConnectionSyncSnapshot> => {
    const page = await options.store.listSnapshotsPage({ ...scope, snapshotId, limit: 2 });
    const matches = scopeDataConnectionSyncSnapshots(page.snapshots, scope).filter(snapshot => snapshot.snapshotId === snapshotId);
    if (matches.length !== 1 || matches[0]!.status !== "completed") return fail("The completed scoped snapshot is unavailable.", 404);
    return matches[0]!;
  };
  const snapshot = await load(), descriptor = hash(snapshot);
  const authorize = async () => {
    const source = (await options.registry(scope)).sources.find(source => source.id === snapshot.sourceId);
    if (!source) return fail("The original snapshot Source is unavailable.", 403);
    const proof = await resolveDataConnectionSourceResourceAuthority({ source, scope, projects: options.projects!, projectAccess: { ...scope,
      actor: scope.actor, actorGroups: scope.actorGroups, organizationId: scope.organizationId, spaceId: scope.spaceId
    } });
    if (!proof) return fail("The physical snapshot Source is unavailable.", 403);
    return proof.revision;
  };
  const original = await authorize();
  const matches = snapshot.artifacts?.filter(artifact => artifact.artifactId === artifactId) ?? [];
  if (matches.length !== 1) return fail("The snapshot artifact is unavailable.", 404);
  const artifact = matches[0]!;
  if (artifact.truncated || artifact.kind !== "snapshot_table" && artifact.kind !== "sample_table") return fail("The artifact is not a complete tabular source.", 422);
  const reference = artifact.rowDataReference;
  if (reference) {
    if (reference.sizeBytes > 64 * 1024 * 1024 || reference.rowCount > 100_000 || artifact.rowCount !== reference.rowCount)
      return fail("The artifact exceeds its native read budget or row contract.", 413);
    yield* options.artifacts.readRows(reference);
  } else {
    if (!artifact.rows || artifact.rows.length > 100_000 || Buffer.byteLength(JSON.stringify(artifact.rows)) > 64 * 1024 * 1024
      || artifact.rowCount !== undefined && artifact.rowCount !== artifact.rows.length) return fail("The inline artifact is incomplete or exceeds its native read budget.", 413);
    for (const row of artifact.rows) yield { row: [...row] };
  }
  if (await authorize() !== original) return fail("The original snapshot Source or installation epoch changed.", 403);
  if (hash(await load()) !== descriptor) return fail("The original snapshot descriptor changed during its artifact read.");
  if (await authorize() !== original) return fail("The original snapshot Source or installation epoch changed after descriptor I/O.", 403);
}
