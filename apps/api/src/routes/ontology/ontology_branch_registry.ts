import type {
  OntologyRegistryResponse
} from "#shared/ontology";
import { HttpRouteError } from "../../http/route_helpers.js";
import { withOntologyRegistryKernel } from "../../ontology/registry/registry_route_model.js";
import { applyOntologyDraftOverlays } from "../../ontology/storage/platform_ontology_overlays.js";
import { getOntologyBranch } from "../../ontology/branching/ontology_branch_model.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { OntologyRouteContext, OntologyRouteKernelOptions } from "./ontology_route_context.js";
import { ontologyControlPlaneNamespace } from "./ontology_route_context.js";
import { ontologyScopeFromUrl } from "./ontology_route_scope.js";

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
  if (!context.persistence || !context.foundryConfig) {
    throw new HttpRouteError("ontology branch working state service is unavailable", 503);
  }
  const branch = await getOntologyBranch({
    persistence: context.persistence,
    namespace: ontologyControlPlaneNamespace(context),
    tenant,
    projectId: scope.projectId,
    branchId: scope.branchId,
    currentVersion: registry.version
  });
  const drafts = await context.foundryConfig.forTenant(tenant).listDrafts({
    limit: 500,
    projectId: scope.projectId,
    branchId: branch.branchId
  });
  const overlays = drafts
    .filter((draft) =>
      (draft.kind === "ontology_object_type" || draft.kind === "ontology")
      && draft.status !== "rejected"
    )
    .sort((left, right) =>
      left.updatedAt.localeCompare(right.updatedAt) || left.draftId.localeCompare(right.draftId)
    );
  if (!overlays.length) return registry;

  const applied = applyOntologyDraftOverlays(
    registry,
    overlays,
    `ontology-branch://${branch.branchId}`,
    {
      ok: true,
      generatedAt: new Date().toISOString(),
      overlays: overlays.length,
      errors: [],
      warnings: []
    }
  );
  return withOntologyRegistryKernel({
    ...applied,
    version: `${applied.version}+branch:${branch.branchId}`
  }, kernelOptions);
}
