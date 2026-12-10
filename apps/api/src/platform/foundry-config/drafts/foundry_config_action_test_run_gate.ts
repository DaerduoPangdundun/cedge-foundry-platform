import { actionTypeDefinitionFromFoundryConfigDraft } from "../../../actions/registry/foundry_config_action_overlays.js";
import { actionTestRunDefinitionDigest } from "../../../actions/test-run/action_test_run_plan.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { getOntologyBranch, ONTOLOGY_MAIN_BRANCH_ID } from "../../../ontology/branching/ontology_branch_model.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import {
  FoundryConfigError,
  type FoundryConfigDraftRecord,
  type FoundryConfigValidationContext,
} from "../contracts/foundry_config_types.js";

export async function assertActionTypeTestRunPublicationEvidence(
  draft: FoundryConfigDraftRecord,
  tenant: PlatformTenantScope,
  context: FoundryConfigValidationContext,
  branchStore?: { persistence?: PlatformPersistenceService; namespace: string }
): Promise<void> {
  if (draft.kind !== "action_type") return;
  const actionType = actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true });
  if (!actionType) {
    throw new FoundryConfigError("action type publication requires a valid saved Action definition", 409);
  }
  const gatedExecutors = new Set([
    "logic_function",
    "data_connection_writeback",
    "interface_data_connection_writeback",
  ]);
  if (actionType.executionMode !== "executor_v0"
    || !actionType.executor?.name
    || !gatedExecutors.has(actionType.executor.name)) return;
  if (!context.actionTestRunEvidence) {
    throw new FoundryConfigError("Action Test Run evidence infrastructure is required for executable Action publication", 503);
  }
  const organizationId = tenant.organizationId?.trim();
  const spaceId = tenant.spaceId?.trim();
  const projectId = draft.projectId?.trim() || actionType.projectId?.trim();
  if (!organizationId || !spaceId || !projectId) {
    throw new FoundryConfigError("Executable Action publication requires explicit project and tenant scope", 409);
  }
  const branchReference = draft.branchId?.trim() || ONTOLOGY_MAIN_BRANCH_ID;
  let branchId: string = ONTOLOGY_MAIN_BRANCH_ID;
  if (branchReference !== ONTOLOGY_MAIN_BRANCH_ID) {
    if (!branchStore?.persistence) throw new FoundryConfigError("Ontology branch persistence is required to verify Action Test Run evidence", 503);
    branchId = (await getOntologyBranch({
      persistence: branchStore.persistence, namespace: branchStore.namespace,
      tenant, projectId, branchId: branchReference
    })).branchId;
  }
  const definitionDigest = actionTestRunDefinitionDigest(actionType);
  const evidence = await context.actionTestRunEvidence({
    actionTypeId: actionType.id,
    organizationId,
    spaceId,
    projectId,
    ...(branchId !== ONTOLOGY_MAIN_BRANCH_ID ? { branchId } : {}),
    limit: 100,
  });
  const matching = evidence.find((record) =>
    record.status === "completed"
    && (record.branchId ?? ONTOLOGY_MAIN_BRANCH_ID) === branchId
    && record.actionTypeVersion === actionType.version
    && record.definitionDigest === definitionDigest
    && record.executorName === actionType.executor?.name
    && record.resultComputed
    && Boolean(record.resultDigest)
    && !record.ontologyEditsApplied
    && !record.postEffectsExecuted
  );
  if (!matching) {
    throw new FoundryConfigError(
      `Executable Action '${actionType.id}' version '${actionType.version}' requires a successful Test Run of the exact saved definition before publication`,
      409,
      { actionTypeId: actionType.id, actionTypeVersion: actionType.version, definitionDigest },
    );
  }
}
