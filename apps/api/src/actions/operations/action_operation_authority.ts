import {actionRuntimeAuthorityProof} from "../registry/action_runtime_authority.js";
import { actionOperationDigest } from "../registry/action_definition_pin.js";
import type { ActionTypeDefinition, WriteProposalRecord, WriteProposalRequest } from "#shared/actions";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { PlatformOperationError, type PlatformOperationContext } from "../../platform/operations/platform_operation_registry.js";
import { actionTypeForScopeWithOverlays, actionRegistryForScopeWithOverlays } from "../registry/service.js";
import { projectPrincipalOntologyResourceCapabilities } from "../../platform/projects/model/platform_project_model.js";
import { resolvePlatformOperationProjectAuthority } from "../../platform/operations/platform_operation_project_authority.js";
import { actionOntologyResourceTargets } from "../execution/action_ontology_resource_targets.js";
import { prepareGovernedWriteProposalRequest } from "../proposals/write_proposal_request_service.js";
import { proposalRequestDigest, proposalRequestLookupIdentity } from "../proposals/write_proposal_idempotency.js";
import {bindActionEvidenceAccess} from "../authority/action_evidence_context.js";
import {copyPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";

export interface ActionOperationServices {
  actions(): PlatformRuntimeServices["actions"];
  projects(): PlatformRuntimeServices["projects"];
  auth(): Pick<PlatformAuthService,"resolveObjectSecurityPrincipal"> | undefined;
  objects?(): PlatformRuntimeServices["objects"];
  ontology?(): PlatformRuntimeServices["ontology"];
  foundryConfig?(): PlatformRuntimeServices["foundryConfig"];
  proposals(): PlatformRuntimeServices["writeProposals"];
  dryRuns(): PlatformRuntimeServices["writeDryRuns"];
  executions(): PlatformRuntimeServices["writeExecutions"];
  persistence?(): PlatformRuntimeServices["persistence"];
}
export type ActionOperationInput = Readonly<Record<string, unknown>>;
export const actionOperationUnavailable = () => new PlatformOperationError("action_unavailable", "Action or its current authority is unavailable.", 404);
export { actionOperationDigest };
export function publicAction(action: ActionTypeDefinition) {
  return { actionTypeId: action.id, actionTypeVersion: action.version, definitionSha256: actionOperationDigest(action), title: action.title,
    description: action.description, operation: action.operation, approvalRequired: action.approvalRequired };
}
export async function resolveActionOperationScope(services: ActionOperationServices, context: PlatformOperationContext) {
  const projects = services.projects(), actions = services.actions();
  if (!projects || !actions || !context.access.projectId) throw actionOperationUnavailable();
  const common = await resolvePlatformOperationProjectAuthority(services, context, {mode: context.access.mode === "use" ? "write" : "read", requireActiveResource: true,
    allowedPrincipalSources: context.access.mode === "use" ? ["verified_session", "api_key", "function_runtime"] : ["verified_session", "api_key", "function_runtime", "mcp_oauth"]});
  const {principal, project} = common;
  if (!project) throw actionOperationUnavailable();
  const access = {...common.access, resourceId: undefined, resourceType: undefined, scope: "project" as const};
  copyPlatformModelAccessContext(common.access,access);
  const scope = bindActionEvidenceAccess({...common.projectAccess, projectId: context.access.projectId},access);
  return { scope, access, principal, project, projects, actions };
}
export async function resolveActionOperationAuthority(services: ActionOperationServices, context: PlatformOperationContext, input: ActionOperationInput) {
  const base = await resolveActionOperationScope(services, context);
  const action = await actionTypeForScopeWithOverlays({ actions: base.actions, foundryConfig: services.foundryConfig?.() }, input.actionTypeId as string, base.scope, base.access);
  if (!action || action.version !== input.actionTypeVersion || actionOperationDigest(action) !== input.definitionSha256) throw actionOperationUnavailable();
  const binding = action.projectBinding;
  const actionProject = action.projectId ?? binding?.projectId, resourceId = action.resourceId ?? binding?.resourceId, resourceType = action.resourceType ?? binding?.resourceType;
  if (actionProject && actionProject !== base.scope.projectId) throw actionOperationUnavailable();
  if (resourceId) {
    if (context.access.resourceId && context.access.resourceId !== resourceId) throw actionOperationUnavailable();
    const resource = (await base.projects.getResource!(base.scope.projectId, resourceId, base.scope)).resource;
    if (!resource || resource.status !== "active" || resourceType && resource.resourceType !== resourceType) throw actionOperationUnavailable();
  }
  const resources = actionOntologyResourceTargets(action);
  if (!base.projects.hydrateOntologyResourceAccess) throw actionOperationUnavailable();
  const hydrated = await base.projects.hydrateOntologyResourceAccess(base.project, resources, base.scope);
  for (const target of resources) if (!projectPrincipalOntologyResourceCapabilities(hydrated, { actor: context.actor, groups: base.principal.groups }, target).has("view")) throw actionOperationUnavailable();
  const allowed = action.authorization?.allowedGroups ?? [];
  if (allowed.length && !base.principal.permissions?.includes("platform.admin") && !allowed.some(group => base.principal.groups?.includes(group))) throw actionOperationUnavailable();
  return { ...base, action, fingerprint: actionOperationDigest({ actor: context.actor, tenant: [context.organizationId, context.spaceId], projectId: base.scope.projectId,
    resourceId: context.access.resourceId, resourceType: context.access.resourceType, action: publicAction(action), plugin: actionRuntimeAuthorityProof(action), principal: base.principal }) };
}
export async function listActionOperationCatalog(services: ActionOperationServices, context: PlatformOperationContext) {
  const base = await resolveActionOperationScope(services, context);
  const registry = await actionRegistryForScopeWithOverlays({ actions: base.actions, foundryConfig: services.foundryConfig?.() }, base.scope, base.access);
  const items = [];
  const authorities: string[] = [];
  for (const action of registry.registry.actionTypes.slice(0, 1000)) {
    try { const current = await resolveActionOperationAuthority(services, context, publicAction(action)); authorities.push(current.fingerprint); items.push(publicAction(action)); }
    catch (error) { if (!(error instanceof PlatformOperationError) && (error as {status?:number}).status !== 403 && (error as {status?:number}).status !== 404) throw error; }
  }
  return {items, authorityFingerprint: actionOperationDigest(authorities)};
}
export function actionOperationRequestKey(context: PlatformOperationContext, input: ActionOperationInput) {
  return actionOperationDigest({ provider: "platform.action.proposal.v1", tenant: [context.organizationId, context.spaceId], projectId: context.access.projectId,
    resourceId: context.access.resourceId, resourceType: context.access.resourceType, actionTypeId: input.actionTypeId,
    actionTypeVersion: input.actionTypeVersion, definitionSha256: input.definitionSha256, key: input.idempotencyKey });
}
export async function prepareActionOperationRequest(services: ActionOperationServices, context: PlatformOperationContext, input: ActionOperationInput) {
  const authority = await resolveActionOperationAuthority(services, context, input);
  const request: WriteProposalRequest = { ...authority.scope, requestedBy: context.actor, actionTypeId: authority.action.id,
    ...(context.access.resourceId ? { resourceId: context.access.resourceId, resourceType: context.access.resourceType } : {}),
    expectedActionTypeVersion: authority.action.version, question: input.question as string,
    ...(input.parameters ? { parameters: input.parameters as WriteProposalRequest["parameters"] } : {}),
    ...(input.target ? { target: input.target as string } : {}), ...(input.savedObjectSetId ? { savedObjectSetId: input.savedObjectSetId as string } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: actionOperationRequestKey(context, input) } : {}) };
  const prepared = await prepareGovernedWriteProposalRequest(request, { actions: authority.actions, actionType: authority.action,
    objects: services.objects?.(), ontology: services.ontology?.(), access: authority.access, principal: authority.principal });
  if (!prepared.ok) throw new PlatformOperationError("action_validation_failed", "Action input or governed source validation failed.", prepared.status);
  const final = { ...prepared.request, idempotencyRequestDigest: proposalRequestDigest(request) };
  return { ...authority, request: final };
}
export async function authorizeActionOperationProposal(services: ActionOperationServices, context: PlatformOperationContext, input: ActionOperationInput) {
  const authority = await resolveActionOperationAuthority(services, context, input);
  const proposal = await services.proposals()?.get(input.proposalId as string, authority.scope);
  if (!proposal || proposal.organizationId !== context.organizationId || proposal.spaceId !== context.spaceId || proposal.projectId !== authority.scope.projectId
    || proposal.actionTypeId !== authority.action.id || proposal.actionTypeVersion !== authority.action.version) throw actionOperationUnavailable();
  const expected = proposalRequestLookupIdentity({ ...authority.scope, actor: proposal.requestedBy, actionTypeId: authority.action.id,
    idempotencyKey: actionOperationRequestKey(context, input) });
  if (proposal.proposalId !== expected.proposalId || proposal.idempotency?.keyDigest !== expected.keyDigest
    || proposal.resourceId !== context.access.resourceId || proposal.resourceType !== context.access.resourceType) throw actionOperationUnavailable();
  // Native proposal preparation repeats current object/SavedSet access checks, never trusting the stored validation witness.
  const prepared = await prepareGovernedWriteProposalRequest({ ...proposal, question: proposal.question,
    ...(proposal.executionTarget?.kind === "saved_object_set" ? {savedObjectSetId: proposal.executionTarget.savedObjectSetId} : {}),
    requestedBy: context.actor, expectedActionTypeVersion: authority.action.version } as WriteProposalRequest,
    { actions: authority.actions, actionType: authority.action, objects: services.objects?.(), ontology: services.ontology?.(), access: authority.access, principal: authority.principal });
  if (!prepared.ok) throw actionOperationUnavailable();
  if (proposal.executionTarget?.kind === "saved_object_set"
    && actionOperationDigest(prepared.request.executionTarget) !== actionOperationDigest(proposal.executionTarget)) throw actionOperationUnavailable();
  return { ...authority, proposal };
}
export function publicActionProposal(proposal: WriteProposalRecord) {
  return { proposalId: proposal.proposalId, actionTypeId: proposal.actionTypeId!, actionTypeVersion: proposal.actionTypeVersion!, status: proposal.status,
    createdAt: proposal.createdAt, ...(proposal.approvedAt ? { approvedAt: proposal.approvedAt } : {}) };
}
