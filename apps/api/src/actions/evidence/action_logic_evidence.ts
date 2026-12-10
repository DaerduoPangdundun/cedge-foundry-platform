import { createHash } from "node:crypto";
import type { ActionLogicEvidenceReceipt, ActionLogicEvidenceReference, ActionTypeDefinition, WriteProposalRecord } from "#shared/actions";
import { parseActionLogicEvidencePolicy } from "#shared/actions";
import type { PlatformLogicService, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { HttpRouteError } from "../../http/route_helpers.js";
import { logicHistoryRecordVisibleToActor } from "../../platform/logic/access/platform_logic_execution_scope.js";

export type ActionLogicEvidenceScope = NonNullable<Parameters<PlatformWriteProposalService["get"]>[1]>;
export type ActionLogicEvidenceVerifier = (input: {
  reference: ActionLogicEvidenceReference;
  actionType: ActionTypeDefinition;
  parameters: Record<string, unknown>;
  scope: ActionLogicEvidenceScope;
}) => Promise<ActionLogicEvidenceReceipt>;

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (record(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
const digest = (value: unknown) => `sha256:${createHash("sha256").update(canonical(value)).digest("hex")}`;
function at(value: unknown, path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (!record(current) || !Object.hasOwn(current, key)) return undefined;
    current = current[key];
  }
  return current;
}
function invalid(message: string, status = 409): never {
  throw new HttpRouteError(`Action Logic evidence: ${message}`, status);
}
function reference(value: ActionLogicEvidenceReference): void {
  if (!record(value) || Object.keys(value).some(key => !["runId", "inputVersion", "resultVersion"].includes(key))
    || typeof value.runId !== "string" || !/^[A-Za-z0-9_.:-]{1,200}$/u.test(value.runId)
    || !/^sha256:[a-f0-9]{64}$/u.test(value.inputVersion) || !/^sha256:[a-f0-9]{64}$/u.test(value.resultVersion)) {
    invalid("a run reference with exact input/result versions is required", 400);
  }
}

export function createActionLogicEvidenceVerifier(options: {
  logic: Pick<PlatformLogicService, "getRun">;
  projects?: Pick<PlatformProjectService, "getResource">;
  now?: () => Date;
}): ActionLogicEvidenceVerifier {
  return async input => {
    reference(input.reference);
    const { scope, actionType } = input;
    if (!scope.projectId || !scope.organizationId || !scope.spaceId || !scope.actor) invalid("verified project, tenant and actor are required", 403);
    const projectId = actionType.projectBinding?.projectId ?? actionType.projectId;
    if (projectId !== scope.projectId) invalid("the Action is outside the verified project", 403);
    if (!actionType.logicEvidence) invalid("the Action has no published Logic evidence policy", 400);
    const policy = parseActionLogicEvidencePolicy(actionType.logicEvidence, actionType.parameters.map(parameter => parameter.id));
    // Resource access is rechecked for the current reviewer/executor, not inherited
    // from the person who originally ran the Function.
    if (!options.projects?.getResource) invalid("project resource authorization is unavailable", 503);
    const resource = (await options.projects.getResource(scope.projectId, policy.resourceId, scope)).resource;
    if (!resource || resource.resourceType !== "runtime-logic" || resource.resourceId !== policy.resourceId
      || resource.projectId !== scope.projectId) invalid("the required Function resource is unavailable", 403);
    const run = await options.logic.getRun(input.reference.runId, {
      projectId: scope.projectId, resourceId: policy.resourceId, resourceType: "runtime-logic",
      organizationId: scope.organizationId, spaceId: scope.spaceId, actorId: scope.actor
    });
    if (!run || run.runId !== input.reference.runId || run.projectId !== scope.projectId || run.resourceId !== policy.resourceId) invalid("the run is unavailable in the verified scope", 403);
    if (run.functionId !== policy.functionId || run.functionVersion !== policy.functionVersion) invalid("the run does not match the pinned Function version");
    if (!logicHistoryRecordVisibleToActor(run, {actorId: scope.actor})
      || run.actor !== scope.actor && run.executionPrincipal?.projectId !== scope.projectId) invalid("the run is private to another actor", 403);
    if (run.status !== "completed" || run.mode !== "read_only" || run.proposalRequired || run.audit?.ontologyOverlay
      || run.audit?.llmBlocks !== 0 || run.audit?.actionProposals !== 0) invalid("a completed deterministic read-only run is required");
    const completed = Date.parse(run.completedAt ?? ""), started = Date.parse(run.startedAt), now = (options.now?.() ?? new Date()).getTime();
    if (!Number.isFinite(completed) || !Number.isFinite(started) || completed < started || completed > now + 5000
      || now - completed > policy.maxAgeSeconds * 1000) invalid("the run is expired or has invalid timestamps; calculate a new plan");
    const output = run.outputs[policy.outputId];
    if (!record(output) || output.inputVersion !== input.reference.inputVersion || output.resultVersion !== input.reference.resultVersion) {
      invalid("the retained input/result versions differ from the requested plan");
    }
    for (const binding of policy.inputBindings) {
      const value = at(run.input, binding.path);
      if (value === undefined || !Object.hasOwn(input.parameters, binding.parameterId)
        || canonical(value) !== canonical(input.parameters[binding.parameterId])) invalid(`parameter '${binding.parameterId}' differs from the retained calculation`);
    }
    for (const assertion of policy.assertions) {
      if (at(output, assertion.path) !== assertion.equals) invalid(`calculation condition '${assertion.path.join(".")}' is not satisfied`);
    }
    return {
      runId: run.runId, inputVersion: input.reference.inputVersion, resultVersion: input.reference.resultVersion,
      functionId: run.functionId, functionVersion: policy.functionVersion, resourceId: policy.resourceId,
      outputId: policy.outputId, projectId: scope.projectId, organizationId: scope.organizationId, spaceId: scope.spaceId,
      policyDigest: digest(policy), inputDigest: digest(run.input), outputDigest: digest(output),
      completedAt: run.completedAt!, historyVisibility: run.executionScope === "project_scoped" && run.executionPrincipal?.kind === "project"
        && run.executionPrincipal.projectId === scope.projectId ? "project" : "author", verifiedAt: new Date(now).toISOString()
    };
  };
}

export async function verifyNewProposalLogicEvidence(input: {
  request: { logicEvidence?: ActionLogicEvidenceReference; parameters?: Record<string, unknown> };
  actionType?: ActionTypeDefinition;
  scope: ActionLogicEvidenceScope;
  verifier?: ActionLogicEvidenceVerifier;
}): Promise<ActionLogicEvidenceReceipt | undefined> {
  const required = input.actionType?.logicEvidence;
  if (!required && !input.request.logicEvidence) return undefined;
  if (!required || !input.actionType) invalid("this Action does not accept Logic run evidence", 400);
  if (!input.request.logicEvidence) invalid("the published Action requires a retained calculation", 400);
  if (!input.verifier) invalid("verification service is unavailable", 503);
  return input.verifier({ reference: input.request.logicEvidence, actionType: input.actionType,
    parameters: input.request.parameters ?? {}, scope: input.scope });
}

export async function revalidateProposalLogicEvidence(proposal: WriteProposalRecord, options: {
  actionTypes?: (scope?: Pick<WriteProposalRecord, "projectId" | "organizationId" | "spaceId">) => ActionTypeDefinition[] | Promise<ActionTypeDefinition[]>;
  logicEvidenceVerifier?: ActionLogicEvidenceVerifier;
}, scope: ActionLogicEvidenceScope): Promise<void> {
  const actions = await options.actionTypes?.(proposal) ?? [];
  const action = actions.find(candidate => candidate.id === proposal.actionTypeId);
  if (!proposal.logicEvidence && !action?.logicEvidence) return;
  if (!proposal.logicEvidence || !action?.logicEvidence || action.version !== proposal.actionTypeVersion) invalid("the approved Action/evidence binding is no longer current");
  const prior = proposal.logicEvidence;
  const checked = await verifyNewProposalLogicEvidence({ request: {
    logicEvidence: { runId: prior.runId, inputVersion: prior.inputVersion, resultVersion: prior.resultVersion },
    parameters: proposal.parameters
  }, actionType: action, scope, verifier: options.logicEvidenceVerifier });
  if (!checked) invalid("the retained evidence could not be revalidated");
  for (const key of ["policyDigest", "inputDigest", "outputDigest", "projectId", "organizationId", "spaceId", "functionId", "functionVersion", "resourceId", "outputId", "completedAt", "historyVisibility"] as const) {
    if (checked[key] !== prior[key]) invalid("retained evidence changed after submission; create a new proposal");
  }
}
