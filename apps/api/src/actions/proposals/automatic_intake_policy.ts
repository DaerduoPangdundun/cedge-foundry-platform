import { createHash } from "node:crypto";
import type { ActionTypeDefinition, WriteProposalRecord } from "#shared/actions";
import {actionEvidenceOrigin} from "../authority/action_evidence_origin.js";

/** A published policy authorizes a bounded intake write and an optional fixed
 * internal inbox notice, never a booking or a human decision. */
export interface AutomaticIntakePolicy {
  kind: "validated_intake";
  policyId: string;
  organizationId: string;
  spaceId: string;
  projectId: string;
  actionTypeId: string;
  actionTypeVersion: string;
  actionDigest: string;
  submitterPrincipalId: string;
  objectTypeId: string;
}

export function publishedAutomaticIntakePolicy(action: ActionTypeDefinition, scope: Pick<WriteProposalRecord, "projectId" | "organizationId" | "spaceId">): AutomaticIntakePolicy | null {
  const binding = action.automaticIntakePolicy;
  if (!binding?.policyId?.trim() || !binding.submitterPrincipalId?.trim() || !scope.organizationId || !scope.spaceId
    || !scope.projectId || action.projectId !== scope.projectId || !action.ontology.primaryObjectType) return null;
  return { kind: "validated_intake", policyId: binding.policyId, submitterPrincipalId: binding.submitterPrincipalId,
    organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId,
    actionTypeId: action.id, actionTypeVersion: action.version, actionDigest: automaticIntakeActionDigest(action), objectTypeId: action.ontology.primaryObjectType };
}

export function automaticIntakeActionDigest(action: ActionTypeDefinition): string {
  function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right, "en"))
      .map(([key, item]) => [key, canonical(item)]));
  }
  return `sha256:${createHash("sha256").update(JSON.stringify(canonical(action))).digest("hex")}`;
}

export function automaticIntakePolicyBlockers(
  policy: AutomaticIntakePolicy,
  proposal: WriteProposalRecord,
  action: ActionTypeDefinition | undefined,
): string[] {
  const blockers: string[] = [];
  if(actionEvidenceOrigin(proposal)?.reference.responseId)blockers.push("Agent situation responses require independent human review");
  if (policy.kind !== "validated_intake" || !policy.policyId?.trim()) blockers.push("An explicit intake policy is required");
  for (const key of ["organizationId", "spaceId", "projectId"] as const) {
    if (!policy[key]?.trim() || proposal[key] !== policy[key]) blockers.push(`Intake policy ${key} mismatch`);
  }
  if (!policy.submitterPrincipalId?.trim() || proposal.requestedBy !== policy.submitterPrincipalId) blockers.push("Intake submitter does not match the policy");
  if (!proposal.idempotency?.keyDigest || !proposal.idempotency.requestDigest) blockers.push("Intake requires persisted request idempotency evidence");
  if (proposal.status !== "draft") blockers.push("Only a draft intake proposal can receive an automatic decision");
  if (proposal.branchContext || proposal.inlineEditBatch || proposal.functionBatch || proposal.simulationEvidence) blockers.push("Intake policy does not authorize branches, batches or simulations");
  if (proposal.logicEvidence) blockers.push("Intake policy does not authorize Logic evidence");
  if (!action) return [...blockers, "Published Action is unavailable"];
  if (action.projectId !== policy.projectId || action.id !== policy.actionTypeId || proposal.actionTypeId !== action.id
    || action.version !== policy.actionTypeVersion || proposal.actionTypeVersion !== action.version) blockers.push("Published Action binding or version changed");
  if (!/^sha256:[a-f0-9]{64}$/.test(policy.actionDigest) || automaticIntakeActionDigest(action) !== policy.actionDigest) blockers.push("Published Action does not match the reviewed policy digest");
  if (action.riskLevel !== "low" || proposal.riskLevel !== "low") blockers.push("Automatic intake requires a low-risk Action");
  if (action.executionMode !== "executor_v0" || action.executor?.supported !== true
    || action.executor.name !== "project_dataset_object_create") blockers.push("Automatic intake requires the native Dataset create executor");
  const createEffects = action.effects.filter(effect => effect.kind === "create");
  const notificationEffects = action.effects.filter(effect => effect.kind === "notify");
  const unsupportedEffects = action.effects.filter(effect => effect.kind !== "create" && effect.kind !== "notify");
  if (createEffects.length !== 1 || createEffects[0]?.target !== policy.objectTypeId || !policy.objectTypeId?.trim()
    || action.ontology.primaryObjectType !== policy.objectTypeId) blockers.push("Automatic intake permits exactly one configured object creation");
  if (unsupportedEffects.length || notificationEffects.length > 1
    || action.effects.length !== createEffects.length + notificationEffects.length) {
    blockers.push("Automatic intake permits at most one internal notification alongside the object creation");
  }
  const notification = notificationEffects[0]?.notification;
  if (notificationEffects.length === 1 && (
    notificationEffects[0]?.target !== "foundry-notifications"
    || !notification
    || notification.reminder
    || notification.contentFunctionId
    || notification.recipients.length !== 1
    || notification.recipients[0]?.source !== "static"
    || Boolean(notification.recipients[0]?.userIds?.length)
    || !notification.recipients[0]?.groupIds?.length
    || notification.recipients[0].groupIds.some(group => !group.trim())
    || !notification.subject?.trim()
    || !notification.body?.trim()
  )) {
    blockers.push("Automatic intake notifications must be fixed, non-reminder notices to an operations group");
  }
  if (action.branching || action.modelBinding || action.preflight) blockers.push("Automatic intake does not authorize branching or model-dependent execution");
  return blockers;
}

export async function automaticIntakeExecutionBlockers(proposal: WriteProposalRecord, options: {
  resolveAutomaticIntakePolicy?: (policyId: string, scope: Pick<WriteProposalRecord, "projectId" | "organizationId" | "spaceId">) => Promise<AutomaticIntakePolicy | null>;
  actionTypes?: (scope?: Pick<WriteProposalRecord, "projectId" | "organizationId" | "spaceId">) => ActionTypeDefinition[] | Promise<ActionTypeDefinition[]>;
}): Promise<string[]> {
  const evidence = proposal.approvalPolicy;
  if (!evidence) return [];
  const policy = await options.resolveAutomaticIntakePolicy?.(evidence.policyId, proposal);
  if (!policy || policy.policyId !== evidence.policyId || policy.actionDigest !== evidence.actionDigest
    || policy.submitterPrincipalId !== evidence.submitterPrincipalId) return ["Automatic intake policy was revoked or changed after approval"];
  const action = (await options.actionTypes?.(proposal) ?? []).find(candidate => candidate.id === proposal.actionTypeId);
  return automaticIntakePolicyBlockers(policy, { ...proposal, status: "draft" }, action);
}
