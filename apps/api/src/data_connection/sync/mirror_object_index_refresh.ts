import { createHash } from "node:crypto";
import type { DataConnectionSourceMirrorRunRecord } from "#shared/data-connection";
import type { PlatformPersistenceService, PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import { ontologyDefinitionVisibleInProject } from "../../ontology/registry/registry_route_model.js";
import type {
  PlatformOntologyDefinitionPublishedCursor,
  PlatformOntologyPublishedSourceMappingBinding
} from "../../ontology/storage/platform_ontology_definition_persistence.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { objectIndexProjectionRefreshOperation } from "../../platform/objects/index/platform_object_index_lifecycle.js";

const SOURCE_MAPPING_PAGE_SIZE = 500;
export type MirrorRefreshRequester = string | ((projectId: string) => Promise<string>);

function sourceMappingKey(sourceId: unknown, entityId: unknown, dataSourceId: unknown): string {
  return JSON.stringify([sourceId, entityId, dataSourceId]);
}

/** Queue semantic consumers in the same commit as the new mirror generation.
 * Unpromoted physical sources do not request a semantic index refresh. */
export async function mirrorObjectIndexRefreshOperations(
  persistence: PlatformPersistenceService,
  namespace: string,
  tenant: PlatformTenantScope,
  mirrors: DataConnectionSourceMirrorRunRecord[],
  executionActor?: MirrorRefreshRequester
): Promise<PlatformPersistenceWriteOperation[]> {
  const { ontologyDefinitions, objectIndex } = persistence;
  if (!ontologyDefinitions || !objectIndex) return [];

  const bindings: PlatformOntologyPublishedSourceMappingBinding[] = [];
  const runsBySource = new Map<string, Array<{ binding: PlatformOntologyPublishedSourceMappingBinding; runId: string }>>();
  for (const mirror of mirrors) {
    if (mirror.status !== "completed" || !mirror.projectId || !mirror.targetObjectTypeId || !mirror.targetDatasetId) continue;
    const binding = {
      projectId: mirror.projectId,
      sourceId: mirror.sourceId,
      ...(mirror.sourceInstanceId ? { sourceInstanceId: mirror.sourceInstanceId } : {}),
      entityId: mirror.targetObjectTypeId,
      dataSourceId: mirror.targetDatasetId
    };
    const key = sourceMappingKey(binding.sourceId, binding.entityId, binding.dataSourceId);
    const runs = runsBySource.get(key) ?? [];
    runs.push({ binding, runId: mirror.runId });
    runsBySource.set(key, runs);
    bindings.push(binding);
  }
  if (!bindings.length) return [];

  const projects = new Map<string, { runIds: Set<string>; approvalIds: Set<string> }>();
  const seenCursors = new Set<string>();
  let after: PlatformOntologyDefinitionPublishedCursor | undefined;
  for (;;) {
    const page = await ontologyDefinitions.listPublished(namespace, SOURCE_MAPPING_PAGE_SIZE, tenant, after, bindings);
    for (const definition of page) {
      if (definition.definitionType !== "source_mapping") continue;
      const { sourceId, entityId, dataSourceId, sourceInstanceId, status, promotion } = definition.payload;
      if (status !== "active" || (promotion as { state?: string } | undefined)?.state !== "active") continue;
      const runs = runsBySource.get(sourceMappingKey(sourceId, entityId, dataSourceId)) ?? [];
      for (const { binding, runId } of runs) {
        const { projectId } = binding;
        if (sourceInstanceId && sourceInstanceId !== binding.sourceInstanceId) continue;
        if (!ontologyDefinitionVisibleInProject(definition, [binding.dataSourceId], { projectId })) continue;
        const project = projects.get(projectId) ?? { runIds: new Set<string>(), approvalIds: new Set<string>() };
        project.runIds.add(runId);
        project.approvalIds.add(`foundry-config-publication:${definition.draftId}:${definition.publishedVersion}`);
        projects.set(projectId, project);
      }
    }
    if (page.length < SOURCE_MAPPING_PAGE_SIZE) break;
    const { publishedAt, draftId, publishedVersion, definitionType, definitionId, projectId, resourceId, resourceType } = page.at(-1)!;
    after = { publishedAt, draftId, publishedVersion, definitionType, definitionId, projectId, resourceId, resourceType };
    const cursorKey = JSON.stringify(after);
    if (seenCursors.has(cursorKey)) throw new Error("Mirror source mapping pagination cursor did not advance");
    seenCursors.add(cursorKey);
  }

  if (!projects.size) return [];
  if (!executionActor) throw new Error("Promoted mirror refresh requires its authorized sync actor");
  const snapshot = await objectIndex.getLatestSnapshot(namespace, tenant);
  if (!snapshot) throw new Error("Promoted mirror refresh requires an active Object Index snapshot");
  const operations: PlatformPersistenceWriteOperation[] = [];
  for (const [projectId, project] of projects) {
    const actor = typeof executionActor === "function" ? await executionActor(projectId) : executionActor;
    if (!actor?.trim()) throw new Error("Promoted mirror refresh requires its authorized sync actor");
    const runIds = [...project.runIds].sort();
    operations.push(objectIndexProjectionRefreshOperation({
      namespace,
      tenant,
      projectId,
      refreshId: `mirror-${createHash("sha256").update(JSON.stringify({ projectId, runIds })).digest("hex")}`,
      expectedSnapshotId: snapshot.snapshotId,
      approvalId: [...project.approvalIds].sort().join(","),
      requestedAt: new Date().toISOString(),
      createdBy: actor,
      reason: "published-source-mirror-generation-activated",
      diagnostics: runIds.map(id => `sourceRunId=${id}`)
    }));
  }
  return operations;
}
