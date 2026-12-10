import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import type {PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import {workflowOperationAuthority, workflowOperationHash, workflowOperationPublication, workflowPublicPublication, type WorkflowOperationServices} from "./workflow_operation_authority.js";
import type {WorkflowCatalogCursor} from "../workflow_catalog_persistence.js";

export const WORKFLOW_READ_GRANT_PROVIDER = "platform.workflow.published-read.v1";
export async function workflowReadPublicationSet(services: WorkflowOperationServices, context: PlatformOperationContext) {
  const authority = await workflowOperationAuthority(services, context, false, false), catalog = services.catalog();
  if (!catalog) throw new PlatformOperationError("workflow_unavailable", "Workflow catalog is unavailable.", 503);
  const publications: ReturnType<typeof workflowPublicPublication>[] = [], seen = new Set<string>();
  let cursor: WorkflowCatalogCursor | undefined;
  for (let page = 0; page < 20; page++) {
    const result = await catalog.list(authority.scope, 100, cursor);
    for (const row of result.items) {
      if (!row.publishedVersion || row.publishedVersion < 1) continue;
      const candidate=await catalog.getVersion(authority.scope,row.workflowId,row.publishedVersion);
      if(candidate?.definition.nodes.some(node=>node.kind==="operation"))continue;
      const publication = await workflowOperationPublication(services, authority, row.workflowId, row.publishedVersion);
      publications.push(workflowPublicPublication(publication));
    }
    if (!result.nextCursor) {
      publications.sort((a, b) => a.workflowId.localeCompare(b.workflowId) || a.version - b.version);
      if (new Set(publications.map(item => item.workflowId)).size !== publications.length)
        throw new PlatformOperationError("workflow_catalog_changed", "Workflow publication directory is inconsistent.", 409);
      const publicationSetSha256 = workflowOperationHash(publications.map(({workflowId, version, digest}) => ({workflowId, version, digest})));
      return {authority, publications, publicationSetSha256};
    }
    const marker = workflowOperationHash(result.nextCursor);
    if (seen.has(marker)) throw new PlatformOperationError("workflow_catalog_changed", "Workflow publication directory repeated a cursor.", 409);
    seen.add(marker); cursor = result.nextCursor;
  }
  throw new PlatformOperationError("workflow_catalog_too_large", "Workflow publication grant exceeds the supported directory limit.", 413);
}
export type WorkflowReadPublicationSet = Awaited<ReturnType<typeof workflowReadPublicationSet>>;
export function assertWorkflowReadPublication(set: WorkflowReadPublicationSet | undefined, workflowId: string, version: number, digest?: string): void {
  if (set && !set.publications.some(item => item.workflowId === workflowId && item.version === version && (digest === undefined || item.digest === digest)))
    throw new PlatformOperationError("workflow_publication_not_granted", "Workflow publication is outside this exact read grant.", 403);
}
export async function workflowReadSdkGrant(services: WorkflowOperationServices, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined,
  context: PlatformOperationContext): Promise<PlatformOperationSdkAuthoritySnapshot> {
  if (target.kind !== "project") throw new PlatformOperationError("workflow_target_forbidden", "Workflow reads require their real project target.", 403);
  const current = await workflowReadPublicationSet(services, context);
  const values = {actorId: context.actor, projectId: context.access.projectId!, publicationSetSha256: current.publicationSetSha256};
  const snapshot = {provider: WORKFLOW_READ_GRANT_PROVIDER, revision: workflowOperationHash(values), values};
  if (requested && workflowOperationHash(requested) !== workflowOperationHash(snapshot))
    throw new PlatformOperationError("workflow_publication_changed", "Workflow publication grant changed; issue a new exact grant.", 409);
  return snapshot;
}
