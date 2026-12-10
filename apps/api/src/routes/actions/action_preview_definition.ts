import type { ActionTypeId } from "#shared/actions";
import { actionRuntimeScope } from "../../actions/registry/action_runtime_authority.js";
import { actionTypeDefinitionFromFoundryConfigDraft } from "../../actions/registry/foundry_config_action_overlays.js";
import { actionTypeForScopeWithOverlays, foundryConfigForActionScope } from "../../actions/registry/service.js";
import type {
  PlatformActionRegistryScope,
  PlatformObjectSetAccessRequest
} from "../../core/runtime/platform_runtime_services.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { getOntologyBranch, ONTOLOGY_MAIN_BRANCH_ID } from "../../ontology/branching/ontology_branch_model.js";
import { ontologyControlPlaneNamespace } from "../ontology/ontology_route_context.js";
import type { ActionRegistryRouteContext } from "./action_registry_routes.js";

export async function actionPreviewDefinitionForScope(
  context: Pick<ActionRegistryRouteContext, "actions" | "foundryConfig" | "namespace" | "persistence">,
  actionTypeId: ActionTypeId,
  scope: PlatformActionRegistryScope,
  access: PlatformObjectSetAccessRequest,
  requestedDraftId: string | null
) {
  const { branchId: branchReference, ...actionScope } = scope;
  const { organizationId, spaceId } = access;
  async function resolveBranch(reference: string | undefined) {
    if (!reference || reference === ONTOLOGY_MAIN_BRANCH_ID) return undefined;
    if (!scope.projectId) throw new HttpRouteError("A project is required to preview an Action on a branch.", 400);
    if (!context.persistence) throw new HttpRouteError("Ontology branch persistence is unavailable.", 503);
    return (await getOntologyBranch({
      persistence: context.persistence, namespace: ontologyControlPlaneNamespace(context),
      tenant: { organizationId, spaceId }, projectId: scope.projectId, branchId: reference
    })).branchId;
  }
  const branchId = await resolveBranch(branchReference);
  const draftId = requestedDraftId?.trim();
  if (!draftId) {
    const actionType = await actionTypeForScopeWithOverlays(context, actionTypeId, actionScope, access);
    return actionType ? { actionType, branchId } : undefined;
  }

  const foundryConfig = foundryConfigForActionScope(context.foundryConfig, actionRuntimeScope(actionScope, access));
  if (!foundryConfig) return undefined;
  const draft = await foundryConfig.getDraft(draftId, { ...actionScope, organizationId, spaceId });
  const actionType = actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true });
  if (!actionType || actionType.id !== actionTypeId) return undefined;
  if (scope.projectId && actionType.projectId !== scope.projectId) return undefined;
  if (scope.resourceId && actionType.resourceId !== scope.resourceId) return undefined;
  if (scope.resourceType && actionType.resourceType !== scope.resourceType) return undefined;

  const draftBranchId = draft.branchId && draft.branchId === branchId ? branchId : await resolveBranch(draft.branchId ?? undefined);
  if (branchReference && branchId !== draftBranchId) return undefined;
  return { actionType, branchId: draftBranchId };
}
