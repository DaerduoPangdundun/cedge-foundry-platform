import { createHash } from "node:crypto";
import type {
  OntologyHealthScope,
  OntologyRegistryResponse
} from "#shared/ontology";
import { HttpRouteError } from "../../http/route_helpers.js";
import { withOntologyRegistryKernel } from "../../ontology/registry/registry_route_model.js";
import { applyOntologyDraftOverlays } from "../../ontology/storage/platform_ontology_overlays.js";
import { getOntologyBranch, ONTOLOGY_MAIN_BRANCH_ID } from "../../ontology/branching/ontology_branch_model.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { OntologyRouteContext, OntologyRouteKernelOptions, OntologyRouteRequestContext } from "./ontology_route_context.js";
import { ontologyControlPlaneNamespace } from "./ontology_route_context.js";
import { ontologyScopeFromUrl } from "./ontology_route_scope.js";

export async function resolveOntologyDraftBranchId(
  context: Pick<OntologyRouteContext, "persistence" | "namespace">,
  scope: { projectId: string; branchId?: string },
  tenant: ResolvedPlatformTenantScope,
  currentVersion?: string
): Promise<string | undefined> {
  if (!scope.branchId || scope.branchId === "main") return scope.branchId;
  if (!context.persistence) throw new HttpRouteError("ontology branch persistence is unavailable", 503);
  return (await getOntologyBranch({
    persistence: context.persistence,
    namespace: ontologyControlPlaneNamespace(context),
    tenant,
    projectId: scope.projectId,
    branchId: scope.branchId,
    currentVersion
  })).branchId;
}

export async function ontologyHealthRequestScope(requestContext: OntologyRouteRequestContext): Promise<{
  scope?: OntologyHealthScope;
  scopedRequest: OntologyRouteRequestContext;
}> {
  const { context, tenant, url } = requestContext;
  const { projectId, branchId: branchReference } = ontologyScopeFromUrl(url);
  if (!projectId) return { scopedRequest: requestContext };
  const branchId = await resolveOntologyDraftBranchId(context, { projectId, branchId: branchReference }, tenant)
    ?? ONTOLOGY_MAIN_BRANCH_ID;
  if (!branchReference || branchReference === branchId) {
    return { scope: { projectId, branchId }, scopedRequest: requestContext };
  }
  const canonicalUrl = new URL(url);
  canonicalUrl.searchParams.set("branchId", branchId);
  return { scope: { projectId, branchId, branchReference }, scopedRequest: { ...requestContext, url: canonicalUrl } };
}

/**
 * Projects branch working states onto the registry read for a feature branch.
 *
 * This is deliberately separate from HTTP routing: every object/link read and
 * link-change analysis must use the same branch projection, while branch
 * lifecycle endpoints should not know how registry overlays are applied.
 */
export async function ontologyRegistryForBranch(
  registry: OntologyRegistryResponse,
  context: Pick<OntologyRouteContext, "persistence" | "foundryConfig" | "namespace">,
  url: URL,
  tenant: ResolvedPlatformTenantScope,
  kernelOptions: OntologyRouteKernelOptions = {}
): Promise<OntologyRegistryResponse> {
  const scope = ontologyScopeFromUrl(url);
  if (!scope.projectId || !scope.branchId || scope.branchId === "main") return registry;
  if (!context.foundryConfig) {
    throw new HttpRouteError("ontology branch working state service is unavailable", 503);
  }
  const branchId = await resolveOntologyDraftBranchId(context, { projectId: scope.projectId, branchId: scope.branchId }, tenant, registry.version);
  const drafts = await context.foundryConfig.forTenant(tenant).listPendingOntologyDrafts({
    projectId: scope.projectId,
    branchId
  });
  const overlays = [...drafts].sort((left, right) =>
    left.updatedAt.localeCompare(right.updatedAt) || left.draftId.localeCompare(right.draftId)
  );
  if (!overlays.length) return registry;

  const applied = applyOntologyDraftOverlays(
    registry,
    overlays,
    `ontology-branch://${branchId}`,
    {
      ok: true,
      generatedAt: new Date().toISOString(),
      overlays: overlays.length,
      errors: [],
      warnings: []
    },
    { ...tenant, projectId: scope.projectId, scope: "project" }
  );
  const draftRevision = createHash("sha256").update(JSON.stringify(overlays.map(draft => [
    draft.draftId, draft.revision ?? 1, draft.updatedAt, draft.status
  ]))).digest("hex");
  return withOntologyRegistryKernel({
    ...applied,
    version: `${applied.version}+branch:${branchId}:${draftRevision}`
  }, kernelOptions);
}
