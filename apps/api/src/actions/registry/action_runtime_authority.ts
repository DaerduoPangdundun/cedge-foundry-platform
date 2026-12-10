import {actionAuthorizationUsesPrincipalConstraints, actionAuthorizationUsesSecurityConstraints} from "#shared/actions";
import type {ActionTypeDefinition, ActionTypeRegistryResponse, WriteProposalRecord} from "#shared/actions";
import type {PlatformActionRegistryScope, PlatformActionService, PlatformObjectSetAccessRequest} from "../../core/runtime/platform_runtime_services.js";
import {authorizeActionEvidenceOrigin,type ActionEvidenceOriginAdmission,type ActionEvidenceOriginAuthority} from "../authority/action_evidence_origin.js";
import { actionDefinitionSha256, assertActionDefinitionPin } from "./action_definition_pin.js";

export interface ActionRuntimeAuthorityScope {projectId?: string; organizationId?: string; spaceId?: string; actor?: string}
export interface ActionRuntimeAuthorityProof {provider: string; revision: string}
export interface InternalWriteProposalRecord extends WriteProposalRecord {
  /** Server-only digest of the admitted Action definition. */
  actionDefinitionSha256?: string;
  pluginRuntimeAuthority?: ActionRuntimeAuthorityProof;
  nativeSourceAdmission?: import("../authority/action_native_source_authority.js").ActionNativeSourceAdmission;
  evidenceOriginAdmission?: ActionEvidenceOriginAdmission;
}
export const proposalPluginRuntimeAuthority = (proposal: object) => (proposal as InternalWriteProposalRecord).pluginRuntimeAuthority;
/** Actual composition owns this port. Action JSON cannot declare an owner or installation grant. */
export interface ActionRuntimeAuthority {
  owns(actionTypeId: string): boolean;
  resolve(action: Readonly<ActionTypeDefinition>, scope: Readonly<ActionRuntimeAuthorityScope>): Promise<ActionRuntimeAuthorityProof | undefined>;
}
const services = new WeakMap<PlatformActionService, {authority: ActionRuntimeAuthority; registry(): ActionTypeRegistryResponse}>();
const witnesses = new WeakMap<ActionTypeDefinition, ActionRuntimeAuthorityProof>();
export const actionRuntimeAuthorityProof = (action: ActionTypeDefinition) => witnesses.get(action);
export function cloneRuntimeAuthorizedAction(action: ActionTypeDefinition): ActionTypeDefinition {
  const clone = structuredClone(action), proof = witnesses.get(action);
  if (proof) witnesses.set(clone, {...proof});
  return clone;
}
export const actionRuntimeUnavailable = () => Object.assign(new Error("The Action plugin is no longer authorized in this project."), {status: 404});
export const runtimeAuthorityOwnsAction = (authority: ActionRuntimeAuthority, action: Pick<ActionTypeDefinition, "id" | "operation">) => authority.owns(action.id);
const identity = (proof: ActionRuntimeAuthorityProof | undefined) => proof ? JSON.stringify([proof.provider, proof.revision]) : null;
export function bindActionRuntimeAuthority(service: PlatformActionService, authority: ActionRuntimeAuthority, registry: () => ActionTypeRegistryResponse): void {
  services.set(service, {authority, registry});
}
export function actionAuthorityRawRegistry(service: PlatformActionService, fallback: () => ActionTypeRegistryResponse) {
  return services.get(service)?.registry() ?? fallback();
}
export function actionAuthorityResolver(service: PlatformActionService) {return services.get(service)?.authority;}
export function runtimeUnownedActionRegistry(registry: ActionTypeRegistryResponse, authority?: ActionRuntimeAuthority) {
  if (!authority) return registry;
  return replaceActions(registry, registry.actionTypes.filter(action => !runtimeAuthorityOwnsAction(authority, action)));
}
function replaceActions(registry: ActionTypeRegistryResponse, actions: ActionTypeDefinition[]) {
  return {...registry, actionTypes: actions, summary: {...registry.summary, actionTypes: actions.length,
    executorV0Supported: actions.filter(action => action.executionMode === "executor_v0" && action.executor?.supported).length,
    blocked: actions.filter(action => action.executionMode === "blocked").length,
    approvalRequired: actions.filter(action => action.approvalRequired).length,
    roleProtected: actions.filter(action => actionAuthorizationUsesPrincipalConstraints(action.authorization)).length,
    markingProtected: actions.filter(action => actionAuthorizationUsesSecurityConstraints(action.authorization)).length}};

}
export async function scopeActionRuntimeAuthority(registry: ActionTypeRegistryResponse, authority: ActionRuntimeAuthority | undefined,
  scope: ActionRuntimeAuthorityScope): Promise<ActionTypeRegistryResponse> {
  if (!authority) return registry;
  const visible: ActionTypeDefinition[] = [];
  for (const action of registry.actionTypes) {
    try {
      const proof = await authority.resolve(action, scope);
      if (runtimeAuthorityOwnsAction(authority, action) && (!proof?.provider || !proof.revision)) throw actionRuntimeUnavailable();
      const clone = {...action}; if (proof) witnesses.set(clone, {...proof}); visible.push(clone);
    } catch (error) {if (![403, 404].includes((error as {status?: number}).status ?? 0)) throw error;}
  }
  return replaceActions(registry, visible);
}
export function actionRuntimeScope(scope: PlatformActionRegistryScope | undefined, access?: PlatformObjectSetAccessRequest): ActionRuntimeAuthorityScope {
  const tenant = scope as ActionRuntimeAuthorityScope | undefined;
  return {...tenant, organizationId: access?.organizationId ?? tenant?.organizationId, spaceId: access?.spaceId ?? tenant?.spaceId,
    actor: access?.principal?.id ?? tenant?.actor};
}
export async function reauthorizeActionRuntime(action: ActionTypeDefinition, authority: ActionRuntimeAuthority | undefined,
  scope: ActionRuntimeAuthorityScope, admitted = witnesses.get(action)) {
  if (!authority) return;
  const current = await authority.resolve(action, scope);
  if (identity(current) !== identity(admitted)) throw actionRuntimeUnavailable();
}

type ActionDefinitionScope = Pick<WriteProposalRecord,
  "projectId" | "organizationId" | "spaceId" | "resourceId" | "resourceType" | "requestedBy">;

export interface ProposalActionDefinitionLookup {
  actionTypes?: (scope?: ActionDefinitionScope) => ActionTypeDefinition[] | Promise<ActionTypeDefinition[]>;
  currentActionType?: (id: ActionTypeDefinition["id"], scope: ActionDefinitionScope) => Promise<ActionTypeDefinition | null>;
}

export async function currentProposalActionDefinition(
  proposal: ActionDefinitionScope & Pick<WriteProposalRecord, "actionTypeId" | "operation">,
  options: ProposalActionDefinitionLookup
) {
  const id = proposal.actionTypeId ?? proposal.operation;
  if (options.currentActionType) return options.currentActionType(id, proposal);
  return (await options.actionTypes?.(proposal) ?? []).find(item => item.id === id) ?? null;
}

/** Recheck persisted Action authority at the current proposal boundary. */
export async function authorizeProposalActionRuntime(
  proposal: ActionDefinitionScope & Pick<InternalWriteProposalRecord, "actionTypeId" | "actionTypeVersion" | "actionDefinitionSha256" | "operation">,
  options: ProposalActionDefinitionLookup & {
    actionRuntimeAuthority?: ActionRuntimeAuthority;
    nativeSourceAuthority?: import("../authority/action_native_source_authority.js").ActionNativeSourceAuthority;
    evidenceOriginAuthority?: ActionEvidenceOriginAuthority;
  },
  evidenceMode: "read" | "act" | "receipt" = "act"
) {
  await authorizeActionEvidenceOrigin(proposal, options.evidenceOriginAuthority, evidenceMode);
  const authority = options.actionRuntimeAuthority;
  const id = proposal.actionTypeId ?? proposal.operation;
  const pluginOwned = authority?.owns(id) === true;
  const verifyDefinitionPin = evidenceMode === "act" && actionDefinitionSha256(proposal) !== undefined;
  if (!verifyDefinitionPin && !pluginOwned && !options.nativeSourceAuthority) return;
  if (verifyDefinitionPin && !options.currentActionType && !options.actionTypes) {
    throw Object.assign(new Error("Current Action definition resolver is unavailable."), { status: 503 });
  }
  const action = verifyDefinitionPin
    ? await currentProposalActionDefinition(proposal, options) ?? undefined
    : (await options.actionTypes?.(proposal) ?? []).find(item => item.id === id && item.version === proposal.actionTypeVersion);
  if (verifyDefinitionPin) {
    if (pluginOwned && (!action || !proposalPluginRuntimeAuthority(proposal))) throw actionRuntimeUnavailable();
    assertActionDefinitionPin(proposal, action);
  }
  if (options.nativeSourceAuthority && !("outboxId" in proposal)) {
    const record = proposal as InternalWriteProposalRecord;
    if (options.nativeSourceAuthority.requires(record,action)) {
      if (!record.nativeSourceAdmission) throw Object.assign(new Error("Original native Action requester admission is required"),{status:403});
      await options.nativeSourceAuthority.resolve(record,record.nativeSourceAdmission,action);
    }
  }
  if (!pluginOwned) return;
  if (!action || !proposalPluginRuntimeAuthority(proposal)) throw actionRuntimeUnavailable();
  await reauthorizeActionRuntime(action, authority, {...proposal, actor: proposal.requestedBy}, proposalPluginRuntimeAuthority(proposal));
}

/** One read-result batch may reuse its scoped definition snapshot, never an
 * authorization decision. Keep this closure local to one traversal: subsequent
 * reads, mutations and execution boundaries must obtain fresh definitions. */
export function createProposalActionRuntimeBatch(options: Parameters<typeof authorizeProposalActionRuntime>[1],evidenceMode:"read"|"act"|"receipt"="act") {
  const read = options.actionTypes;
  if (!read) return (proposal: Parameters<typeof authorizeProposalActionRuntime>[0]) => authorizeProposalActionRuntime(proposal, options,evidenceMode);
  const definitions = new Map<string, Promise<ActionTypeDefinition[]>>();
  const batchOptions: typeof options = {
    ...options,
    actionTypes: (scope) => {
      const scoped = scope as (typeof scope & {
        requestedBy?: string; actor?: string; resourceId?: string; resourceType?: string; branchId?: string; scope?: string
      });
      const reuseDefinition = evidenceMode !== "act" || !scope || actionDefinitionSha256(scope) === undefined;
      // publishedWriteActions derives the actor from requestedBy and forwards
      // resource/branch ownership. Project identity alone is not a safe key.
      const key = JSON.stringify([
        scoped?.organizationId, scoped?.spaceId, scoped?.projectId,
        scoped?.requestedBy, scoped?.actor, scoped?.resourceId,
        scoped?.resourceType, scoped?.branchId, scoped?.scope
      ]);
      let pending = reuseDefinition ? definitions.get(key) : undefined;
      if (!pending) {
        pending = Promise.resolve().then(() => read(scope));
        if (reuseDefinition) definitions.set(key, pending);
      }
      // A provider may inspect/normalize its action argument. Preserve private
      // admission witnesses while keeping one record from editing another's snapshot.
      return pending.then(actions => actions.map(cloneRuntimeAuthorizedAction));
    }
  };
  // authorizeProposalActionRuntime still invokes current plugin/source
  // authority separately for every record, including the final record.
  return (proposal: Parameters<typeof authorizeProposalActionRuntime>[0]) => authorizeProposalActionRuntime(proposal, batchOptions, evidenceMode);
}
