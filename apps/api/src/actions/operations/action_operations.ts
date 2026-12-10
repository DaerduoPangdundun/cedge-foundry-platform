import {actionRuntimeAuthorityProof} from "../registry/action_runtime_authority.js";
import type { WriteExecutionOutboxRecord, WriteProposalRecord, WriteProposalRequest } from "#shared/actions";
import type { PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot } from "#shared/platform-operations";
import type { PlatformOperationContribution, PlatformOperationContext } from "../../platform/operations/platform_operation_registry.js";
import { PlatformOperationError } from "../../platform/operations/platform_operation_registry.js";
import { governedProposalApprovalReadiness } from "../proposals/write_proposal_approval_readiness.js";
import { actionExecutionOutboxId } from "../proposals/write_proposal_execution.js";
import { actionOperationDigest, actionOperationUnavailable, authorizeActionOperationProposal, listActionOperationCatalog, prepareActionOperationRequest,
  publicAction, publicActionProposal, resolveActionOperationAuthority, resolveActionOperationScope, type ActionOperationInput, type ActionOperationServices } from "./action_operation_authority.js";
import { actionTypeForScopeWithOverlays } from "../registry/service.js";
export type { ActionOperationServices } from "./action_operation_authority.js";
export { actionOperationDigest } from "./action_operation_authority.js";

export const ACTION_OPERATION_OWNER = { kind: "platform" as const, id: "action", version: "1.0.0" };
export const ACTION_OPERATIONS = { catalog: "platform.action.catalog.v1", inspect: "platform.action.inspect.v1", validate: "platform.action.validate.v1",
  propose: "platform.action.proposal.create.v1", proposal: "platform.action.proposal.status.v1", preview: "platform.action.proposal.preview.v1",
  confirm: "platform.action.proposal.confirm.v1", execute: "platform.action.proposal.execute.v1", execution: "platform.action.execution.status.v1" } as const;
type Operation = keyof typeof ACTION_OPERATIONS;
const text = { type: "string", minLength: 1, maxLength: 512 }, sha = { type: "string", pattern: "^[a-f0-9]{64}$" };
const key = { type: "string", pattern: "^[A-Za-z0-9_-]{16,160}$" };
const pins = { actionTypeId: text, actionTypeVersion: text, definitionSha256: sha };
const proposalSchema = { type: "object", additionalProperties: false, required: ["proposalId", "actionTypeId", "actionTypeVersion", "status", "createdAt"],
  properties: { proposalId: text, actionTypeId: text, actionTypeVersion: text, status: { enum: ["draft", "approved", "rejected", "withdrawn", "executed", "failed", "reverted"] }, createdAt: text, approvedAt: text } };
const actionSchema = { type: "object", additionalProperties: false, required: [...Object.keys(pins), "title", "description", "operation", "approvalRequired"],
  properties: { ...pins, title: text, description: { type: "string", maxLength: 32768 }, operation: text, approvalRequired: { type: "boolean" } } };
const executionSchema = { type: "object", additionalProperties: false, required: ["outboxId", "proposalId", "status", "attempt", "createdAt", "updatedAt"],
  properties: { outboxId: text, proposalId: text, status: { enum: ["blocked", "waiting_enablement", "waiting_executor", "ready_for_retry", "executed", "failed", "reverted"] },
    attempt: { type: "integer", minimum: 0 }, createdAt: text, updatedAt: text } };
const governanceSchema = { type: "object", additionalProperties: false, required: ["provider", "action", "receiptId", "status", "occurredAt"],
  properties: { provider: text, action: { enum: ["propose", "preview", "confirm", "execute"] }, receiptId: text, status: text, occurredAt: text } };
const validationSchema = { type: "object", additionalProperties: false, required: ["valid"], properties: { valid: { type: "boolean" } } };
const previewSchema = { type: "object", additionalProperties: false, required: ["proposalId", "ok", "createdAt"], properties: { proposalId: text, ok: {type: "boolean"}, createdAt: text } };
function inputSchema(op: Operation): Record<string, unknown> {
  if (op === "catalog") return { type: "object", additionalProperties: false, properties: {} };
  const submit = op === "validate" || op === "propose";
  const properties = { ...pins, ...(submit ? { question: {type: "string", minLength: 1, maxLength: 8192}, parameters: { type: "object", maxProperties: 100, additionalProperties: true }, target: text, savedObjectSetId: text } : {}),
    ...(!["inspect", "validate"].includes(op) ? { idempotencyKey: key } : {}), ...(!["inspect", "validate", "propose"].includes(op) ? { proposalId: text } : {}),
    ...(op === "confirm" ? { attestation: {const: "decide_as_current_principal"}, comment: {type: "string", maxLength: 4096} } : {}),
    ...(op === "execute" ? { attestation: {const: "execute_as_current_principal"}, confirmRealWrite: {const: true} } : {}) };
  return { type: "object", additionalProperties: false, properties, required: [...Object.keys(pins), ...(submit ? ["question"] : []),
    ...(!["inspect", "validate"].includes(op) ? ["idempotencyKey"] : []), ...(!["inspect", "validate", "propose"].includes(op) ? ["proposalId"] : []),
    ...(op === "confirm" ? ["attestation"] : op === "execute" ? ["attestation", "confirmRealWrite"] : [])] };
}
function outputSchema(op: Operation): Record<string, unknown> {
  if (op === "catalog") return { type: "object", additionalProperties: false, required: ["items", "authorityFingerprint"], properties: {authorityFingerprint: sha, items: {type: "array", maxItems: 1000, items: actionSchema} } };
  const result = op === "inspect" ? {} : op === "validate" ? { validation: validationSchema } : op === "preview" ? { preview: previewSchema }
    : op === "execute" || op === "execution" ? { proposal: proposalSchema, execution: executionSchema } : { proposal: proposalSchema };
  const properties = { action: actionSchema, authorityFingerprint: sha, requestFingerprint: sha, ...result,
    ...(["propose", "preview", "confirm", "execute"].includes(op) ? {governance: governanceSchema} : {}) };
  return { type: "object", additionalProperties: false, required: Object.keys(properties), properties };
}
function publicExecution(outbox: WriteExecutionOutboxRecord) {
  return { outboxId: outbox.outboxId, proposalId: outbox.proposalId, status: outbox.status, attempt: outbox.attempt, createdAt: outbox.createdAt, updatedAt: outbox.updatedAt };
}
async function guarded<T>(task: () => Promise<T>): Promise<T> {
  try { return await task(); } catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    const status = (error as {status?: number})?.status;
    throw new PlatformOperationError("action_unavailable", "Action request or current domain authority is unavailable.", status && status >= 400 && status < 600 ? status : 503);
  }
}
export function actionOperationContributions(services: ActionOperationServices) {
  async function sdkAuthority(op: Operation, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (context.access.resourceId || context.access.resourceType) throw actionOperationUnavailable();
    const base = await resolveActionOperationScope(services, context);
    if (op === "catalog") {
      if (target.kind !== "project") throw actionOperationUnavailable();
      const values = {projectId: base.scope.projectId};
      const snapshot = {provider: "platform.action.project.v1", revision: actionOperationDigest(values), values};
      if (requested && actionOperationDigest(requested) !== actionOperationDigest(snapshot)) throw actionOperationUnavailable();
      return snapshot;
    }
    if (target.kind !== "ontology_resource" || target.resourceKind !== "action_type") throw actionOperationUnavailable();
    const action = await actionTypeForScopeWithOverlays({actions: base.actions, foundryConfig: services.foundryConfig?.()}, target.resourceId, base.scope, base.access);
    if (!action) throw actionOperationUnavailable();
    const {actionTypeId, actionTypeVersion, definitionSha256} = publicAction(action);
    await resolveActionOperationAuthority(services, context, {actionTypeId, actionTypeVersion, definitionSha256});
    const snapshot = {provider: "platform.action.definition.v1", revision: actionRuntimeAuthorityProof(action) ? actionOperationDigest({definitionSha256, plugin: actionRuntimeAuthorityProof(action)}) : definitionSha256, values: {actionTypeId, actionTypeVersion, definitionSha256}};
    if (requested && actionOperationDigest(requested) !== actionOperationDigest(snapshot)) throw actionOperationUnavailable();
    return snapshot;
  }
  type Prepared = Awaited<ReturnType<typeof resolveActionOperationAuthority>> & {proposal?: WriteProposalRecord; request?: WriteProposalRequest};
  async function prepare(op: Operation, input: ActionOperationInput, context: PlatformOperationContext): Promise<Prepared> {
    const authority: Prepared = ["validate", "propose"].includes(op) ? await prepareActionOperationRequest(services, context, input)
      : op === "inspect" ? await resolveActionOperationAuthority(services, context, input) : await authorizeActionOperationProposal(services, context, input);
    if (authority.proposal) {
      const proposal = authority.proposal;
      const administrator = authority.principal.source === "verified_session" && authority.principal.permissions?.includes("platform.admin");
      if (op === "confirm") {
        const review = { ...proposal, approvalRoles: proposal.approvalRoles ?? authority.action.authorization?.approvalRoles ?? [],
          approvalGroups: proposal.approvalGroups ?? authority.action.authorization?.approvalGroups ?? [] };
        const readiness = governedProposalApprovalReadiness(review, authority.principal);
        // Idempotent confirmation is still bound to the original verified confirmer and current authority.
        const checks = readiness.checks.filter(check => check.id !== "proposal_state");
        if (checks.some(check => check.status !== "ready") || proposal.status !== "draft" && !(proposal.status === "approved" && proposal.approvedBy === context.actor)) throw actionOperationUnavailable();
      } else if (proposal.requestedBy !== context.actor && !administrator) throw actionOperationUnavailable();
    }
    return authority;
  }
  async function outbox(authority: Prepared) {
    if (!authority.proposal) throw actionOperationUnavailable();
    const record = await services.executions()?.getOutbox?.(actionExecutionOutboxId(authority.proposal), authority.scope);
    if (!record || record.proposalId !== authority.proposal.proposalId || record.projectId !== authority.scope.projectId
      || record.organizationId !== authority.scope.organizationId || record.spaceId !== authority.scope.spaceId
      || record.actionTypeId !== authority.action.id || record.actionTypeVersion !== authority.action.version) throw actionOperationUnavailable();
    return record;
  }
  const operations: PlatformOperationContribution[] = (Object.keys(ACTION_OPERATIONS) as Operation[]).map(op => {
    const mutation = ["propose", "preview", "confirm", "execute"].includes(op);
    const sdk = op === "catalog" || op === "inspect" || op === "validate";
    const provider = op === "preview" ? "platform.action.preview.v1" : op === "execute" ? "platform.action.execution.v1" : "platform.action.proposal.v1";
    const governanceAction = op === "propose" ? "propose" : op === "preview" ? "preview" : op === "confirm" ? "confirm" : "execute";
    return { definition: { operationId: ACTION_OPERATIONS[op].replace(/\.v1$/, ""), apiName: ACTION_OPERATIONS[op], version: "1.0.0", owner: ACTION_OPERATION_OWNER,
      title: titles[op], description: descriptions[op], effect: op === "propose" ? "proposal" : op === "confirm" ? "confirm" : mutation ? "execute" : "read", execution: "sync",
      scope: "project", projectAccess: mutation ? "write" : "read", resultAccess: "custom", requiredPermissions: [],
      allowedPrincipalSources: mutation ? ["verified_session"] : ["verified_session", "api_key", "function_runtime", "mcp_oauth"], surfaces: mutation ? ["http", "mcp"] : ["http", "mcp", "agent", "workflow", "application"],
      ...(sdk ? {sdk: {target: op === "catalog" ? "project" as const : "ontology_resource" as const,
        authority: {provider: op === "catalog" ? "platform.action.project.v1" : "platform.action.definition.v1"},
        requestPins: op === "catalog" ? {} as Record<string,string> : {actionTypeId: "actionTypeId", actionTypeVersion: "actionTypeVersion", definitionSha256: "definitionSha256"}}} : {}),
      ...(mutation ? {governance: {provider, action: governanceAction}} : {}), inputSchema: inputSchema(op), outputSchema: outputSchema(op) },
      isReady: () => {
        if (!services.actions() || !services.projects() || !services.auth()) return false;
        if (sdk) return true;
        if (!services.proposals()) return false;
        if (op === "preview") return Boolean(services.dryRuns());
        if (op === "execute" || op === "execution") return Boolean(services.executions());
        return true;
      },
      ...(sdk ? {authorizeTarget: async (target: Readonly<PlatformOperationTarget>, context: PlatformOperationContext) => {await sdkAuthority(op, target, undefined, context);},
        resolveSdkGrant: (target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) => sdkAuthority(op, target, requested, context)} : {}),
      authorize: (input, context) => guarded(async () => { if (op === "catalog") await listActionOperationCatalog(services, context); else await prepare(op, input, context); }),
      execute: (input, context) => guarded(async () => {
        if (op === "catalog") return await listActionOperationCatalog(services, context);
        const authority = await prepare(op, input, context);
        const base = {action: publicAction(authority.action), authorityFingerprint: authority.fingerprint,
          requestFingerprint: actionOperationDigest({op, input, actor: context.actor, tenant: [context.organizationId, context.spaceId], scope: context.access.projectId})};
        if (op === "inspect") return base;
        if (op === "validate") return {...base, validation: {valid: true}};
        if (op === "propose") {
          if (!authority.request) throw actionOperationUnavailable();
          const created = await services.proposals()!.create(authority.request, authority.action, authority.access);
          return {...base, proposal: publicActionProposal(created.proposal), governance: {provider, action: "propose", receiptId: created.proposal.proposalId, status: "proposed", occurredAt: created.proposal.createdAt}};
        }
        if (!authority.proposal) throw actionOperationUnavailable();
        if (op === "preview") {
          const preview = await services.dryRuns()!.dryRun(authority.proposal.proposalId, authority.scope);
          return {...base, preview: {proposalId: preview.proposalId, ok: preview.ok, createdAt: preview.createdAt},
            governance: {provider, action: "preview", receiptId: preview.proposalId, status: "previewed", occurredAt: preview.createdAt}};
        }
        if (op === "confirm") {
          const confirmed = await services.proposals()!.approve(authority.proposal.proposalId, {attestation: "decide_as_current_principal", ...(input.comment ? {comment: input.comment as string} : {})}, authority.scope);
          return {...base, proposal: publicActionProposal(confirmed.proposal), governance: {provider, action: "confirm", receiptId: confirmed.proposal.proposalId, status: "approved", occurredAt: confirmed.proposal.approvedAt!}};
        }
        if (op === "execute") await services.executions()!.execute(authority.proposal.proposalId, {attestation: "execute_as_current_principal", confirmRealWrite: true}, authority.scope, {currentPrincipal: authority.principal});
        if (op === "execute" || op === "execution") {
          const record = await outbox(authority);
          return {...base, proposal: publicActionProposal(authority.proposal), execution: publicExecution(record),
            ...(op === "execute" ? {governance: {provider, action: "execute", receiptId: record.outboxId, status: record.status, occurredAt: record.createdAt}} : {})};
        }
        return {...base, proposal: publicActionProposal(authority.proposal)};
      }),
      authorizeResult: (input, data, context) => guarded(async () => {
        const saved = data as Record<string, unknown>;
        if (op === "catalog") { if (actionOperationDigest(saved) !== actionOperationDigest(await listActionOperationCatalog(services, context))) throw actionOperationUnavailable(); return; }
        // Propose result checks use the native receipt under the same fixed Action/source scope.
        const authority = await prepare(op === "propose" ? "validate" : op, input, context);
        if (saved.authorityFingerprint !== authority.fingerprint || actionOperationDigest(saved.action) !== actionOperationDigest(publicAction(authority.action))
          || saved.requestFingerprint !== actionOperationDigest({op, input, actor: context.actor, tenant: [context.organizationId, context.spaceId], scope: context.access.projectId})) throw actionOperationUnavailable();
        if (saved.proposal) {
          const proposalId = (saved.proposal as {proposalId:string}).proposalId;
          await authorizeActionOperationProposal(services, context, {...input, proposalId});
        }
      }) };
  });
  return {owner: ACTION_OPERATION_OWNER, operations};
}
const titles: Record<Operation, string> = {catalog: "Find available business Actions", inspect: "Inspect a fixed business Action", validate: "Validate business Action input",
  propose: "Prepare a business change", proposal: "Read a business change status", preview: "Check a prepared change", confirm: "Confirm a prepared business change", execute: "Submit a confirmed change for execution", execution: "Read native execution status"};
const descriptions: Record<Operation, string> = {catalog: "Discover safe Action identities under current project and resource permissions.", inspect: "Read a current fixed Action identity without private executor configuration.",
  validate: "Run native parameter, submission and current object/source validation without a write.", propose: "Create an idempotent native governed proposal under a fixed Action definition.",
  proposal: "Read bounded native proposal metadata after current actor, project, Action and source checks.", preview: "Run native non-mutating proposal readiness and persist only its safe receipt.",
  confirm: "Record an explicit current-principal confirmation using existing native review authority; administrators may self-confirm where the domain permits.",
  execute: "Record an explicit real-write confirmation and durably admit the native execution outbox. The domain worker owns mutation and retry.",
  execution: "Read native outbox status without exposing private payloads, executor endpoints or diagnostics."};
