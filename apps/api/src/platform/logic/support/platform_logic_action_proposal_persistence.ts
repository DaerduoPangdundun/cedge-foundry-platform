import type { WriteProposalRequest } from "#shared/actions";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformOntologyService,
  PlatformProjectService,
  PlatformWriteProposalService
} from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { prepareGovernedWriteProposalRequest } from "../../../actions/proposals/write_proposal_request_service.js";
import { actionTypeForScopeWithOverlays } from "../../../actions/registry/service.js";
import { assertGovernedActionExecutionAccess } from "../../../actions/execution/governed_action_execution_access.js";
import { platformActionResourceAccessBlockers } from "../../../actions/execution/platform_action_resource_authorizer.js";
import type {
  LogicActionProposalPersistenceInput,
  LogicActionProposalPersistenceRuntime
} from "../execution/platform_logic_execution.js";

export interface LogicActionProposalPersistenceDependencies {
  actions: PlatformActionService;
  objects: PlatformObjectService;
  ontology: PlatformOntologyService;
  persistence?: PlatformPersistenceService;
  projects?: PlatformProjectService;
  foundryConfig: () => PlatformFoundryConfigService | undefined;
  writeProposals: () => PlatformWriteProposalService | undefined;
}

export function createLogicActionProposalPersistenceRuntime(
  dependencies: LogicActionProposalPersistenceDependencies
): LogicActionProposalPersistenceRuntime {
  return {
    persist: async (input) => persistLogicActionProposal(input, dependencies)
  };
}

async function persistLogicActionProposal(
  input: LogicActionProposalPersistenceInput,
  dependencies: LogicActionProposalPersistenceDependencies
): Promise<Record<string, unknown>> {
  const principalId = input.principal?.id?.trim();
  if (!principalId || input.principal?.source !== "verified_session") {
    throw new Error("Governed Action proposal submission requires a verified session principal.");
  }
  const projectId = input.definition.projectBinding?.projectId?.trim();
  if (!projectId) {
    throw new Error("Governed Action proposal submission requires an explicit Function project binding.");
  }
  const organizationId = input.tenant?.organizationId?.trim();
  const spaceId = input.tenant?.spaceId?.trim();
  if (!organizationId || !spaceId) {
    throw new Error("Governed Action proposal submission requires explicit tenant scope.");
  }
  if (!input.objectAccess || input.objectAccess.projectId !== projectId) {
    throw new Error("Governed Action proposal submission requires verified project-scoped object access.");
  }

  const scope = {
    organizationId,
    spaceId,
    projectId,
    ...(input.definition.projectBinding?.resourceId
      ? { resourceId: input.definition.projectBinding.resourceId }
      : {})
  };
  const foundryConfig = dependencies.foundryConfig();
  const actionType = foundryConfig
    ? await actionTypeForScopeWithOverlays(
        { actions: dependencies.actions, foundryConfig },
        input.actionTypeId,
        scope,
        input.objectAccess
      )
    : dependencies.actions.getForScope(input.actionTypeId, scope, input.objectAccess);
  if (!actionType) {
    throw new Error(`Action type is not installed in the Function project scope: ${input.actionTypeId}`);
  }
  if (!dependencies.projects) {
    throw new Error("Governed Action proposal submission requires project-resource authorization.");
  }
  const resourceBlockers = await platformActionResourceAccessBlockers({
    actionType,
    principal: input.principal,
    projects: dependencies.projects,
    scope
  });
  if (resourceBlockers.length) throw new Error(resourceBlockers.join(" "));
  await assertGovernedActionExecutionAccess({
    projectId,
    actionTypeId: input.actionTypeId,
    principal: input.principal,
    persistence: dependencies.persistence,
    tenant: input.tenant
  });

  const request: WriteProposalRequest = {
    question: input.question,
    actionTypeId: actionType.id,
    projectId,
    resourceId: input.definition.projectBinding?.resourceId,
    resourceType: input.definition.projectBinding?.resourceType,
    organizationId,
    spaceId,
    requestedBy: principalId,
    parameters: input.parameters,
    rationale: input.rationale,
    persist: true
  };
  const prepared = await prepareGovernedWriteProposalRequest(request, {
    actions: dependencies.actions,
    objects: dependencies.objects,
    principal: input.principal,
    access: input.objectAccess,
    actionType,
    ontology: dependencies.ontology
  });
  if (!prepared.ok) throw new Error(prepared.body.error);
  const proposalService = dependencies.writeProposals();
  if (!proposalService) throw new Error("Governed Proposal Service is not attached.");
  const created = await proposalService.create(prepared.request, actionType);
  return {
    proposalId: created.proposal.proposalId,
    proposalStatus: created.proposal.status,
    actionTypeId: created.proposal.actionTypeId,
    actionTypeVersion: created.proposal.actionTypeVersion,
    requestedBy: created.proposal.requestedBy,
    auditWritten: created.audit.written,
    externalWriteSubmitted: false,
    approvalRequired: true
  };
}
