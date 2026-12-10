import { createHash } from "node:crypto";
import type {
  ActionCreatedObjectReference,
  ActionEffectDefinition,
  ActionFunctionOntologyEdit,
  ActionFunctionOntologyEditPlan,
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteProposalRecord
} from "#shared/actions";
import type { LogicFunctionRunCaller, LogicFunctionRunRecord } from "#shared/logic";
import type {
  PlatformLogicService,
  PlatformWriteExecutionOptions
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformGovernedWriteExecutor,
  PlatformGovernedWriteExecutorReadiness
} from "../proposals/write_proposal_service.js";
import { ACTION_FUNCTION_BATCH_CALL_MAX } from "./action_function_batch_service.js";
import { assertActionDefinitionPin } from "../registry/action_definition_pin.js";

export const LOGIC_FUNCTION_ACTION_EXECUTOR_NAME = "logic_function";
export const LOGIC_FUNCTION_ONTOLOGY_EDIT_MAX = ACTION_FUNCTION_BATCH_CALL_MAX;
const PREVIEW_KIND = "action_logic_function_ontology_edit_plan";

export interface LogicFunctionOntologyEditExecutionContext {
  actionTypeId: string;
  actionTypeVersion: string;
  functionId: string;
  requestedFunctionVersion: string;
  requestedFunctionVersionRange?: string;
  resolvedFunctionVersion: string;
  functionRunId: string;
  editPlan: ActionFunctionOntologyEditPlan;
  editPlanDigest: string;
  idempotencyKey: string;
  actor?: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  organizationId: string;
  spaceId: string;
  branchContext?: WriteProposalRecord["branchContext"];
  batchExecution?: {
    listInputId: string;
    itemCount: number;
    itemIds: string[];
  };
}

export interface LogicFunctionOntologyEditPlanValidation {
  ok: boolean;
  blockers: string[];
  warnings: string[];
}

export interface LogicFunctionOntologyEditPlanApplication
  extends LogicFunctionOntologyEditPlanValidation {
  mutationSubmitted: boolean;
  retryable: boolean;
  responsePreview?: unknown;
  createdObjects?: ActionCreatedObjectReference[];
}

export interface LogicFunctionOntologyEditPlanApplier {
  name: string;
  supportsBranchWrites?: true;
  validate(
    context: LogicFunctionOntologyEditExecutionContext
  ): Promise<LogicFunctionOntologyEditPlanValidation>;
  apply(
    context: LogicFunctionOntologyEditExecutionContext,
    options?: PlatformWriteExecutionOptions
  ): Promise<LogicFunctionOntologyEditPlanApplication>;
}

export function createLogicFunctionActionExecutor(options: {
  logic: Pick<PlatformLogicService, "runFunction">;
  actionTypes: (proposal: WriteProposalRecord) => ActionTypeDefinition[] | Promise<ActionTypeDefinition[]>;
  applier?: LogicFunctionOntologyEditPlanApplier;
}): PlatformGovernedWriteExecutor {
  return {
    name: LOGIC_FUNCTION_ACTION_EXECUTOR_NAME,
    readiness: async (proposal) => proposalReadiness(proposal, await options.actionTypes(proposal), options.applier),
    dryRun: (proposal, executionOptions) => buildDryRun(proposal, options, executionOptions),
    execute: (outbox, executionOptions) => executePlan(outbox, options.applier, executionOptions)
  };
}

function proposalReadiness(
  proposal: WriteProposalRecord,
  actionTypes: ActionTypeDefinition[],
  applier: LogicFunctionOntologyEditPlanApplier | undefined
): PlatformGovernedWriteExecutorReadiness {
  const resolved = resolveFunctionAction(proposal, actionTypes);
  const blockers = [...resolved.blockers];
  if (!proposal.projectId || !proposal.organizationId || !proposal.spaceId) {
    blockers.push("Function-backed Action execution requires explicit projectId, organizationId, and spaceId.");
  }
  if (!proposal.requestedBy) blockers.push("Function-backed Action execution requires a verified actor.");
  if (!applier) blockers.push("No governed Ontology edit-plan applier is attached.");
  if (proposal.branchContext && applier?.supportsBranchWrites !== true) {
    blockers.push("Function-backed branch execution requires a branch-isolated Ontology edit-plan applier.");
  }
  return {
    blockers,
    checks: blockers.length ? [] : [
      "Verified one immutable Function rule and published input mapping.",
      "Verified explicit tenant and project scope.",
      `Verified governed Ontology edit-plan applier '${applier!.name}'.`
    ]
  };
}

async function buildDryRun(
  proposal: WriteProposalRecord,
  options: Parameters<typeof createLogicFunctionActionExecutor>[0],
  executionOptions?: PlatformWriteExecutionOptions
): Promise<WriteExecutorDryRunResult> {
  const checkedAt = new Date().toISOString();
  const actionTypes = executionOptions?.actionTypeOverride
    ? [executionOptions.actionTypeOverride]
    : await options.actionTypes(proposal);
  const readiness = proposalReadiness(proposal, actionTypes, options.applier);
  const resolved = resolveFunctionAction(proposal, actionTypes);
  assertActionDefinitionPin(proposal, resolved.actionType);
  if (readiness.blockers?.length || !resolved.actionType || !resolved.effect?.function || !options.applier) {
    return blockedDryRun(proposal, checkedAt, readiness.blockers ?? []);
  }

  const mappedInput = functionInput(proposal, resolved.effect);
  if (mappedInput.blockers.length) {
    return blockedDryRun(proposal, checkedAt, mappedInput.blockers);
  }
  let run: LogicFunctionRunRecord;
  try {
    const response = await options.logic.runFunction({
      functionId: resolved.effect.function.functionId,
      ...(resolved.effect.function.autoUpgrade ? {
        versionRange: resolved.effect.function.versionRange ?? `^${resolved.effect.function.version}`
      } : { version: resolved.effect.function.version }),
      input: mappedInput.input,
      actor: executionOptions?.currentPrincipal?.id ?? proposal.requestedBy,
      organizationId: proposal.organizationId,
      spaceId: proposal.spaceId,
      ...(proposal.branchContext ? { branchName: proposal.branchContext.branchName } : {}),
      dryRun: true
    }, {
      caller: logicCallerForAction(resolved.actionType, proposal.projectId),
      principal: executionOptions?.currentPrincipal,
      objectAccess: executionOptions?.currentPrincipal ? {
        mode: "use",
        principal: executionOptions.currentPrincipal,
        projectId: proposal.projectId,
        resourceId: proposal.resourceId,
        resourceType: proposal.resourceType,
        organizationId: proposal.organizationId,
        spaceId: proposal.spaceId,
        scope: "project"
      } : undefined,
      executionAuthority: {
        kind: "action_type",
        actionTypeId: resolved.actionType.id
      }
    });
    run = response.run;
  } catch (error) {
    return blockedDryRun(proposal, checkedAt, [
      safeFunctionFailure(error)
    ], undefined, [], true);
  }
  const runBlockers = functionRunBlockers(run, resolved.effect);
  const parsed = parseOntologyEditPlan(run.outputs.ontologyEditPlan);
  runBlockers.push(...parsed.blockers);
  if (parsed.plan) {
    runBlockers.push(...editPlanProvenanceBlockers(parsed.plan, resolved.actionType, resolved.effect));
  }
  if (!parsed.plan || runBlockers.length) {
    return blockedDryRun(proposal, checkedAt, runBlockers, {
      functionRunId: run.runId,
      functionVersion: run.functionVersion,
      problems: run.problems
    }, [], true);
  }

  const editPlanDigest = digest(parsed.plan);
  const context = executionContext(
    proposal,
    resolved.actionType,
    resolved.effect,
    run,
    parsed.plan,
    editPlanDigest,
    `action-proposal:${proposal.proposalId}`
  );
  const validation = await options.applier.validate(context);
  if (!validation.ok || validation.blockers.length) {
    return blockedDryRun(proposal, checkedAt, validation.blockers, {
      functionRunId: run.runId,
      functionVersion: run.functionVersion,
      editPlanDigest
    }, validation.warnings, true);
  }

  return {
    ok: true,
    checkedAt,
    executorName: LOGIC_FUNCTION_ACTION_EXECUTOR_NAME,
    operation: proposal.operation,
    method: "FUNCTION",
    endpoint: `${resolved.effect.function.functionId}@${run.functionVersion ?? resolved.effect.function.version}`,
    payloadPreview: {
      kind: PREVIEW_KIND,
      ...context
    },
    blockers: [],
    warnings: validation.warnings,
    realWriteEnabled: false,
    mutationSubmitted: false,
    externalCallSubmitted: true
  };
}

function logicCallerForAction(
  action: ActionTypeDefinition,
  proposalProjectId: string | undefined
): LogicFunctionRunCaller {
  return {
    resourceId: action.resourceId?.trim() || action.id,
    resourceType: action.resourceType?.trim() || action.projectBinding?.resourceType?.trim() || "action-type",
    ...(action.projectId?.trim() || action.projectBinding?.projectId?.trim() || proposalProjectId?.trim()
      ? { projectId: action.projectId?.trim() || action.projectBinding?.projectId?.trim() || proposalProjectId?.trim() }
      : {})
  };
}

async function executePlan(
  outbox: WriteExecutionOutboxRecord,
  applier: LogicFunctionOntologyEditPlanApplier | undefined,
  options?: PlatformWriteExecutionOptions
): Promise<WriteExecutorExecutionResult> {
  const executedAt = new Date().toISOString();
  const preview = parsePreview(outbox.executorDryRun?.payloadPreview);
  const blockers = executionPreviewBlockers(outbox, preview);
  if (!applier) blockers.push("No governed Ontology edit-plan applier is attached.");
  if (!preview || blockers.length || !applier) {
    return executionResult(outbox, executedAt, false, false, false, blockers, []);
  }
  if (options?.signal?.aborted) {
    return executionResult(
      outbox,
      executedAt,
      false,
      false,
      true,
      ["Function-backed Action execution was cancelled before Ontology mutation submission."],
      []
    );
  }
  try {
    const application = await applier.apply({
      ...preview,
      idempotencyKey: `action-outbox:${outbox.outboxId}`
    }, options);
    const createdObjectBlockers = createdObjectReferenceBlockers(
      preview.editPlan,
      application.createdObjects
    );
    const applicationOk = application.ok && createdObjectBlockers.length === 0;
    return {
      ...executionResult(
        outbox,
        executedAt,
        applicationOk,
        application.mutationSubmitted,
        application.retryable || (application.mutationSubmitted && createdObjectBlockers.length > 0),
        [...application.blockers, ...createdObjectBlockers],
        application.warnings
      ),
      ...(application.responsePreview === undefined ? {} : {
        responsePreview: {
          functionRunId: preview.functionRunId,
          resolvedFunctionVersion: preview.resolvedFunctionVersion,
          editPlanDigest: preview.editPlanDigest,
          application: application.responsePreview
        }
      }),
      ...(applicationOk && application.createdObjects?.length ? {
        createdObjects: structuredClone(application.createdObjects)
      } : {})
    };
  } catch (error) {
    return executionResult(
      outbox,
      executedAt,
      false,
      true,
      true,
      [error instanceof Error ? error.message : String(error)],
      ["Retry must reuse the Action outbox idempotency identity."]
    );
  }
}

function createdObjectReferenceBlockers(
  plan: ActionFunctionOntologyEditPlan,
  references: ActionCreatedObjectReference[] | undefined
): string[] {
  const createEdits = plan.edits.filter((edit) => edit.kind === "create_object");
  if (!createEdits.length) {
    return references?.length
      ? ["Governed edit-plan applier returned created-object identities for a plan with no create edits."]
      : [];
  }
  const byEditId = new Map((references ?? []).map((reference) => [reference.editId, reference]));
  const blockers: string[] = [];
  if (byEditId.size !== (references?.length ?? 0)) {
    blockers.push("Governed edit-plan applier returned duplicate created-object edit identities.");
  }
  for (const edit of createEdits) {
    const reference = byEditId.get(edit.id);
    if (!reference?.objectId.trim()) {
      blockers.push(`Create edit '${edit.id}' has no authoritative created object ID.`);
    } else if (reference.objectTypeId !== edit.objectTypeId) {
      blockers.push(`Create edit '${edit.id}' returned an authoritative ID for the wrong object type.`);
    }
  }
  for (const reference of references ?? []) {
    if (!createEdits.some((edit) => edit.id === reference.editId)) {
      blockers.push(`Created-object identity '${reference.editId}' does not match an immutable create edit.`);
    }
  }
  return blockers;
}

function resolveFunctionAction(
  proposal: WriteProposalRecord,
  actionTypes: ActionTypeDefinition[]
): {
  actionType?: ActionTypeDefinition;
  effect?: ActionEffectDefinition;
  blockers: string[];
} {
  const actionType = actionTypes.find((candidate) =>
    candidate.id === (proposal.actionTypeId ?? proposal.operation)
  );
  const blockers: string[] = [];
  if (!actionType) return { blockers: ["Function-backed Action definition is unavailable."] };
  if (
    proposal.executorBinding?.name !== LOGIC_FUNCTION_ACTION_EXECUTOR_NAME
    || proposal.executorBinding.supported !== true
    || actionType.executionMode !== "executor_v0"
    || actionType.executor?.name !== LOGIC_FUNCTION_ACTION_EXECUTOR_NAME
    || actionType.executor.supported !== true
  ) {
    blockers.push("Action is not bound to the supported logic_function executor_v0 contract.");
  }
  const functionEffects = actionType.effects.filter((effect) => effect.kind === "function" && effect.function);
  const otherOntologyEffects = actionType.effects.filter((effect) =>
    !["function", "notify", "webhook", "audit"].includes(effect.kind)
  );
  if (functionEffects.length !== 1 || otherOntologyEffects.length) {
    blockers.push("Function-backed Actions require exactly one Function rule and no mixed Ontology rules.");
  }
  const effect = functionEffects[0];
  if (proposal.functionBatch && !effect?.function?.batchExecution) {
    blockers.push("Function batch input requires a Function rule configured for batched execution.");
  }
  if (effect?.function?.batchExecution && proposal.functionBatch) {
    if (!proposal.functionBatch.items.length) {
      blockers.push("Batched Function-backed Action execution requires at least one Action call.");
    }
    if (proposal.functionBatch.items.length > ACTION_FUNCTION_BATCH_CALL_MAX) {
      blockers.push(
        `Batched Function-backed Action execution exceeds the ${ACTION_FUNCTION_BATCH_CALL_MAX.toLocaleString("en-US")} Action call limit.`
      );
    }
    const itemIds = proposal.functionBatch.items.map((item) => item.itemId.trim());
    if (itemIds.some((itemId) => !itemId)) {
      blockers.push("Every batched Function Action call requires a stable itemId.");
    }
    if (new Set(itemIds).size !== itemIds.length) {
      blockers.push("Batched Function Action call itemIds must be unique.");
    }
  }
  return { actionType, effect, blockers };
}

function functionInput(
  proposal: WriteProposalRecord,
  effect: ActionEffectDefinition
): { input: Record<string, unknown>; blockers: string[] } {
  const configured = effect.function!;
  const batch = configured.batchExecution;
  if (!batch) {
    return {
      input: Object.fromEntries(configured.inputMappings.flatMap((mapping) => {
        const value = proposal.parameters?.[mapping.parameterId];
        return value === undefined
          ? []
          : [[mapping.functionInputId, structuredClone(value)]];
      })),
      blockers: []
    };
  }
  const calls = proposal.functionBatch?.items
    ?? [{ itemId: "single", parameters: proposal.parameters ?? {} }];
  const items = calls.map((call) => Object.fromEntries(
    batch.itemMappings.flatMap((mapping) => {
      const value = call.parameters[mapping.parameterId];
      return value === undefined ? [] : [[mapping.fieldId, structuredClone(value)]];
    })
  ));
  return {
    input: { [batch.listInputId]: items },
    blockers: calls.length
      ? []
      : ["Batched Function-backed Action execution requires at least one Action call."]
  };
}

function functionRunBlockers(run: LogicFunctionRunRecord, effect: ActionEffectDefinition): string[] {
  const blockers: string[] = [];
  if (run.status !== "completed") {
    blockers.push(`Published Function run '${run.runId}' ended with status '${run.status}'.`);
    blockers.push(...run.problems
      .filter((problem) => problem.audience === "user" && problem.severity === "error")
      .map((problem) => problem.message));
  }
  const configured = effect.function!;
  const resolvedVersion = run.functionVersion ?? "";
  if (!resolvedVersion) {
    blockers.push("Published Function run did not report its resolved immutable version.");
  } else if (
    configured.autoUpgrade
      ? !compatibleVersion(configured.version, resolvedVersion)
      : configured.version !== resolvedVersion
  ) {
    blockers.push(
      `Resolved Function version '${resolvedVersion}' does not satisfy configured version '${configured.version}'.`
    );
  }
  return blockers;
}

function parseOntologyEditPlan(value: unknown): {
  plan?: ActionFunctionOntologyEditPlan;
  blockers: string[];
} {
  if (!isRecord(value) || value.version !== "1" || !Array.isArray(value.edits)) {
    return { blockers: ["Function output must contain ontologyEditPlan version '1' with an edits array."] };
  }
  if (!value.edits.length) {
    return { blockers: ["Function ontologyEditPlan must contain at least one edit."] };
  }
  if (value.edits.length > LOGIC_FUNCTION_ONTOLOGY_EDIT_MAX) {
    return {
      blockers: [
        `Function ontologyEditPlan exceeds the ${LOGIC_FUNCTION_ONTOLOGY_EDIT_MAX.toLocaleString("en-US")} edit limit.`
      ]
    };
  }
  const blockers: string[] = [];
  const edits = value.edits.flatMap((candidate, index): ActionFunctionOntologyEdit[] => {
    if (!isRecord(candidate) || !stringValue(candidate.id) || !stringValue(candidate.kind)) {
      blockers.push(`Function ontology edit ${index} requires id and kind.`);
      return [];
    }
    const kind = candidate.kind;
    if (kind === "create_object" || kind === "update_object") {
      if (!stringValue(candidate.objectTypeId) || !stringValue(candidate.objectId) || !isRecord(candidate.properties)) {
        blockers.push(`Function ontology edit '${candidate.id}' requires objectTypeId, objectId, and properties.`);
        return [];
      }
    } else if (kind === "delete_object") {
      if (!stringValue(candidate.objectTypeId) || !stringValue(candidate.objectId)) {
        blockers.push(`Function ontology edit '${candidate.id}' requires objectTypeId and objectId.`);
        return [];
      }
    } else if (kind === "create_link" || kind === "delete_link") {
      if (
        !stringValue(candidate.linkTypeId)
        || !objectReference(candidate.source)
        || !objectReference(candidate.target)
      ) {
        blockers.push(`Function ontology link edit '${candidate.id}' requires linkTypeId and source/target object references.`);
        return [];
      }
    } else {
      blockers.push(`Function ontology edit '${candidate.id}' has unsupported kind '${kind}'.`);
      return [];
    }
    return [structuredClone(candidate) as ActionFunctionOntologyEdit];
  });
  if (new Set(edits.map((edit) => edit.id)).size !== edits.length) {
    blockers.push("Function ontologyEditPlan edit IDs must be unique.");
  }
  return blockers.length ? { blockers } : { plan: { version: "1", edits }, blockers: [] };
}

function editPlanProvenanceBlockers(
  plan: ActionFunctionOntologyEditPlan,
  actionType: ActionTypeDefinition,
  effect: ActionEffectDefinition
): string[] {
  const allowed = new Set(effect.function!.provenanceObjectTypeIds);
  const actionObjects = new Set(actionType.objectTypes);
  return plan.edits.flatMap((edit) => {
    const objectTypeIds = "objectTypeId" in edit
      ? [edit.objectTypeId]
      : [edit.source.objectTypeId, edit.target.objectTypeId];
    return objectTypeIds.flatMap((objectTypeId) => {
      const blockers: string[] = [];
      if (!allowed.has(objectTypeId)) {
        blockers.push(`Function edit '${edit.id}' targets '${objectTypeId}' outside declared Function provenance.`);
      }
      if (!actionObjects.has(objectTypeId)) {
        blockers.push(`Function edit '${edit.id}' targets '${objectTypeId}' outside the Action affected object types.`);
      }
      return blockers;
    });
  });
}

function executionContext(
  proposal: WriteProposalRecord,
  actionType: ActionTypeDefinition,
  effect: ActionEffectDefinition,
  run: LogicFunctionRunRecord,
  editPlan: ActionFunctionOntologyEditPlan,
  editPlanDigest: string,
  idempotencyKey: string
): LogicFunctionOntologyEditExecutionContext {
  return {
    actionTypeId: actionType.id,
    actionTypeVersion: actionType.version,
    functionId: effect.function!.functionId,
    requestedFunctionVersion: effect.function!.version,
    ...(effect.function!.autoUpgrade ? {
      requestedFunctionVersionRange: effect.function!.versionRange ?? `^${effect.function!.version}`
    } : {}),
    resolvedFunctionVersion: run.functionVersion!,
    functionRunId: run.runId,
    editPlan,
    editPlanDigest,
    idempotencyKey,
    actor: proposal.requestedBy,
    projectId: proposal.projectId!,
    resourceId: proposal.resourceId,
    resourceType: proposal.resourceType,
    organizationId: proposal.organizationId!,
    spaceId: proposal.spaceId!,
    ...(proposal.branchContext ? { branchContext: structuredClone(proposal.branchContext) } : {}),
    ...(effect.function!.batchExecution ? {
      batchExecution: {
        listInputId: effect.function!.batchExecution.listInputId,
        itemCount: proposal.functionBatch?.items.length ?? 1,
        itemIds: proposal.functionBatch?.items.map((item) => item.itemId) ?? ["single"]
      }
    } : {})
  };
}

function parsePreview(value: unknown): LogicFunctionOntologyEditExecutionContext | null {
  if (!isRecord(value) || value.kind !== PREVIEW_KIND) return null;
  const parsed = parseOntologyEditPlan(value.editPlan);
  if (
    !parsed.plan
    || !stringValue(value.actionTypeId)
    || !stringValue(value.actionTypeVersion)
    || !stringValue(value.functionId)
    || !stringValue(value.requestedFunctionVersion)
    || !stringValue(value.resolvedFunctionVersion)
    || !stringValue(value.functionRunId)
    || !stringValue(value.editPlanDigest)
    || !stringValue(value.projectId)
    || !stringValue(value.organizationId)
    || !stringValue(value.spaceId)
  ) {
    return null;
  }
  const context = structuredClone(value) as unknown as LogicFunctionOntologyEditExecutionContext;
  return digest(parsed.plan) === context.editPlanDigest ? context : null;
}

function executionPreviewBlockers(
  outbox: WriteExecutionOutboxRecord,
  preview: LogicFunctionOntologyEditExecutionContext | null
): string[] {
  if (!preview) return ["Action outbox has no valid immutable Function ontology edit-plan preview."];
  const blockers: string[] = [];
  if (outbox.executorBinding?.name !== LOGIC_FUNCTION_ACTION_EXECUTOR_NAME) {
    blockers.push("Action outbox is not bound to the logic_function executor.");
  }
  if (
    preview.actionTypeId !== outbox.actionTypeId
    || preview.actionTypeVersion !== outbox.actionTypeVersion
  ) {
    blockers.push("Action outbox Function preview does not match its immutable Action version.");
  }
  for (const key of ["projectId", "resourceId", "resourceType", "organizationId", "spaceId"] as const) {
    if ((preview[key] ?? "") !== (outbox[key] ?? "")) {
      blockers.push(`Action outbox scope '${key}' changed after Function dry-run.`);
    }
  }
  return blockers;
}

function blockedDryRun(
  proposal: WriteProposalRecord,
  checkedAt: string,
  blockers: string[],
  payloadPreview?: unknown,
  warnings: string[] = [],
  externalCallSubmitted = false
): WriteExecutorDryRunResult {
  return {
    ok: false,
    checkedAt,
    executorName: LOGIC_FUNCTION_ACTION_EXECUTOR_NAME,
    operation: proposal.operation,
    ...(payloadPreview === undefined ? {} : { payloadPreview }),
    blockers,
    warnings,
    realWriteEnabled: false,
    mutationSubmitted: false,
    externalCallSubmitted
  };
}

function executionResult(
  outbox: WriteExecutionOutboxRecord,
  executedAt: string,
  ok: boolean,
  mutationSubmitted: boolean,
  retryable: boolean,
  blockers: string[],
  warnings: string[]
): WriteExecutorExecutionResult {
  return {
    ok,
    executed: ok,
    executedAt,
    executorName: LOGIC_FUNCTION_ACTION_EXECUTOR_NAME,
    operation: outbox.operation,
    mutationSubmitted,
    retryable,
    blockers,
    warnings
  };
}

function compatibleVersion(minimum: string, resolved: string): boolean {
  const minimumParts = semanticVersion(minimum);
  const resolvedParts = semanticVersion(resolved);
  if (!minimumParts || !resolvedParts || minimumParts[0] === 0) return false;
  return resolvedParts[0] === minimumParts[0]
    && compareVersion(resolvedParts, minimumParts) >= 0;
}

function semanticVersion(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function compareVersion(left: [number, number, number], right: [number, number, number]): number {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index]! - right[index]!;
  }
  return 0;
}

function objectReference(value: unknown): boolean {
  return isRecord(value) && Boolean(stringValue(value.objectTypeId) && stringValue(value.objectId));
}

function digest(value: unknown): string {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function safeFunctionFailure(error: unknown): string {
  if (isRecord(error) && stringValue(error.publicMessage)) {
    return `Published Function failed: ${stringValue(error.publicMessage)}`;
  }
  return "Published Function execution failed before producing a governed Ontology edit plan.";
}
