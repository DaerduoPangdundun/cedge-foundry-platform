import { createHash, randomUUID } from "node:crypto";
import type {
  ActionTypeDefinition,
  WriteProposalRequest
} from "#shared/actions";
import type {
  ActionTestRunEvidenceRecord,
  ActionTestRunExecutionResponse,
  ActionTestRunPlanResponse,
  ActionTestRunResultPreview
} from "#shared/action-test-runs";
import type { PlatformObjectSetPrincipal } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformGovernedWriteExecutor } from "../proposals/write_proposal_service.js";
import { createProposalRecord } from "../proposals/write_proposal_builder.js";
import { LOGIC_FUNCTION_ACTION_EXECUTOR_NAME } from "../execution/logic_function_action_executor.js";
import type {
  ActionTestRunEvidenceQuery,
  PlatformActionTestRunEvidenceRepository
} from "./action_test_run_evidence_repository.js";
import {
  applyWritebackResponses,
  type PlatformActionTestRunWritebackExecutor
} from "./action_test_run_writeback.js";

export interface PlatformActionTestRunService {
  execute(input: {
    actionType: ActionTypeDefinition;
    request: WriteProposalRequest;
    principal: PlatformObjectSetPrincipal;
    plan: ActionTestRunPlanResponse;
    signal?: AbortSignal;
  }): Promise<ActionTestRunExecutionResponse>;
  listEvidence(query: ActionTestRunEvidenceQuery): Promise<ActionTestRunEvidenceRecord[]>;
}

export function createActionTestRunService(
  executor: PlatformGovernedWriteExecutor,
  evidence?: PlatformActionTestRunEvidenceRepository,
  writebacks?: PlatformActionTestRunWritebackExecutor
): PlatformActionTestRunService {
  return {
    execute: (input) => executeActionTestRun(executor, evidence, writebacks, input),
    listEvidence: async (query) => {
      if (!evidence) throw new Error("Action Test Run evidence repository is unavailable.");
      return evidence.list(query);
    }
  };
}

async function executeActionTestRun(
  executor: PlatformGovernedWriteExecutor,
  evidence: PlatformActionTestRunEvidenceRepository | undefined,
  writebacks: PlatformActionTestRunWritebackExecutor | undefined,
  input: Parameters<PlatformActionTestRunService["execute"]>[0]
): Promise<ActionTestRunExecutionResponse> {
  const startedAt = new Date().toISOString();
  const testRunId = `action-test-run-${randomUUID()}`;
  const base = responseBase(input, testRunId, startedAt);
  const capabilityBlockers = executionCapabilityBlockers(input, evidence, writebacks);
  if (capabilityBlockers.length) {
    return blocked(base, capabilityBlockers);
  }

  let proposal = createProposalRecord({
    ...input.request,
    question: `Ephemeral Test Run for ${input.actionType.title}`,
    actionTypeId: input.actionType.id,
    operation: "unknown",
    requestedBy: input.principal.id,
    organizationId: input.request.organizationId!,
    spaceId: input.request.spaceId!,
    persist: false
  }, [input.actionType]);
  proposal.proposalId = testRunId;
  const writebackResults: ActionTestRunResultPreview["writebackCalls"] = [];
  let externalCallsExecuted = false;
  for (const effect of input.actionType.effects.filter((candidate) =>
    candidate.kind === "webhook" && candidate.webhook?.mode === "writeback"
  )) {
    const execution = await writebacks!.execute({
      effect,
      proposal,
      principal: input.principal,
      signal: input.signal
    });
    externalCallsExecuted ||= execution.externalCallSubmitted;
    if (!execution.ok || !execution.result) {
      return persistEvidence(blocked(
        base,
        execution.blockers.length ? execution.blockers : ["Writeback webhook did not compute a result."],
        execution.warnings,
        "action_test_run_writeback",
        externalCallsExecuted
      ), input, evidence!);
    }
    writebackResults.push(execution.result);
  }
  try {
    proposal = applyWritebackResponses(proposal, writebackResults);
  } catch (error) {
    return persistEvidence(blocked(
      base,
      [safeMessage(error)],
      [],
      "action_test_run_writeback",
      externalCallsExecuted
    ), input, evidence!);
  }
  let dryRun: Awaited<ReturnType<PlatformGovernedWriteExecutor["dryRun"]>>;
  try {
    dryRun = await executor.dryRun(proposal, {
      signal: input.signal,
      currentPrincipal: input.principal,
      actionTypeOverride: input.actionType
    });
  } catch (error) {
    return persistEvidence(failed(
      base,
      [safeMessage(error)],
      [],
      undefined,
      externalCallsExecuted,
      false
    ), input, evidence!);
  }

  externalCallsExecuted ||= dryRun.externalCallSubmitted === true;
  if (dryRun.mutationSubmitted) {
    return persistEvidence(failed(
      base,
      ["Test Run executor violated the no-mutation contract."],
      dryRun.warnings,
      dryRun.executorName,
      externalCallsExecuted,
      true
    ), input, evidence!);
  }
  const result = resultPreview(dryRun.executorName, dryRun.payloadPreview, writebackResults);
  if (!dryRun.ok) {
    return persistEvidence(blocked(
      base,
      dryRun.blockers.length ? dryRun.blockers : ["Test Run executor did not compute a result."],
      dryRun.warnings,
      dryRun.executorName,
      externalCallsExecuted
    ), input, evidence!);
  }
  if (!result) {
    return persistEvidence(failed(
      base,
      ["Test Run executor returned no valid immutable proposed-change result."],
      dryRun.warnings,
      dryRun.executorName,
      externalCallsExecuted,
      false
    ), input, evidence!);
  }
  return persistEvidence({
    ...base,
    completedAt: new Date().toISOString(),
    status: "completed",
    resultComputed: true,
    externalCallsExecuted,
    result,
    blockers: [],
    warnings: [
      ...dryRun.warnings,
      "The Action result and required writeback responses were computed, but no Ontology edits were applied."
    ],
    audit: {
      persisted: false,
      executorName: dryRun.executorName,
      externalCallConfirmationMatched: true,
      mutationSubmitted: false
    }
  }, input, evidence!);
}

function executionCapabilityBlockers(
  input: Parameters<PlatformActionTestRunService["execute"]>[0],
  evidence: PlatformActionTestRunEvidenceRepository | undefined,
  writebacks: PlatformActionTestRunWritebackExecutor | undefined
): string[] {
  const blockers: string[] = [];
  if (!evidence) blockers.push("Action Test Run requires a durable evidence repository before computing a result.");
  if (input.plan.status !== "ready") blockers.push("Test Run execution requires a ready eligibility plan.");
  if (!input.principal.id) blockers.push("Test Run execution requires a verified current principal.");
  if (!input.request.projectId || !input.request.organizationId || !input.request.spaceId) {
    blockers.push("Test Run execution requires explicit project and tenant scope.");
  }
  const executorName = input.actionType.executor?.name;
  const supportedExecutors = new Set([
    LOGIC_FUNCTION_ACTION_EXECUTOR_NAME,
    "data_connection_writeback",
    "interface_data_connection_writeback"
  ]);
  if (input.actionType.executionMode !== "executor_v0"
    || !executorName
    || !supportedExecutors.has(executorName)
    || input.actionType.executor?.supported !== true) {
    blockers.push("Real Test Run execution requires a supported executor_v0 Function or Data Connection binding.");
  }
  const functionEffect = input.actionType.effects.find((effect) => effect.kind === "function" && effect.function);
  const writebackEffects = new Map(input.actionType.effects.flatMap((effect) =>
    effect.kind === "webhook" && effect.webhook?.mode === "writeback"
      ? [[effect.id, {
          webhookId: effect.webhook.webhookId,
          inputFunctionId: effect.webhook.inputFunctionId
        }] as const]
      : []
  ));
  if (writebackEffects.size && !writebacks) {
    blockers.push("Action Test Run writeback executor is unavailable.");
  }
  const functionExecutorSelected = executorName === LOGIC_FUNCTION_ACTION_EXECUTOR_NAME;
  const unsupportedCalls = input.plan.externalCalls.filter((call) =>
    call.kind === "function"
      && functionExecutorSelected
      && call.sourceId === functionEffect?.function?.functionId
      ? false
      : call.kind === "writeback_webhook"
        ? writebackEffects.get(call.effectId)?.webhookId !== call.sourceId
        : call.kind === "webhook_input_function"
          ? writebackEffects.get(call.effectId)?.inputFunctionId !== call.sourceId
          : true
  );
  const expectedCallCount = (functionExecutorSelected ? 1 : 0)
    + writebackEffects.size
    + Array.from(writebackEffects.values()).filter((binding) => binding.inputFunctionId).length;
  if (input.plan.externalCalls.length !== expectedCallCount || unsupportedCalls.length) {
    blockers.push("Every result-producing external call must be owned by the selected Test Run executor.");
  }
  return blockers;
}

async function persistEvidence(
  response: ActionTestRunExecutionResponse,
  input: Parameters<PlatformActionTestRunService["execute"]>[0],
  evidence: PlatformActionTestRunEvidenceRepository
): Promise<ActionTestRunExecutionResponse> {
  try {
    await evidence.append(evidenceFromResponse(response, input));
    return { ...response, audit: { ...response.audit, persisted: true } };
  } catch (error) {
    return {
      ...response,
      status: "failed",
      blockers: [...response.blockers, `Test Run evidence could not be persisted: ${safeMessage(error)}`],
      warnings: [...response.warnings, "The computed result is not eligible as publication evidence."],
      audit: { ...response.audit, persisted: false }
    };
  }
}

function evidenceFromResponse(
  response: ActionTestRunExecutionResponse,
  input: Parameters<PlatformActionTestRunService["execute"]>[0]
): ActionTestRunEvidenceRecord {
  return {
    testRunId: response.testRunId,
    actionTypeId: response.actionTypeId,
    actionTypeVersion: response.actionTypeVersion,
    definitionDigest: response.definitionDigest,
    externalCallDigest: response.externalCallDigest,
    currentPrincipalId: response.currentPrincipalId,
    projectId: input.request.projectId!,
    ...(input.request.resourceId ? { resourceId: input.request.resourceId } : {}),
    ...(input.request.resourceType ? { resourceType: input.request.resourceType } : {}),
    organizationId: input.request.organizationId!,
    spaceId: input.request.spaceId!,
    status: response.status,
    startedAt: response.startedAt,
    completedAt: response.completedAt,
    resultComputed: response.resultComputed,
    ontologyEditsApplied: false,
    externalCallsExecuted: response.externalCallsExecuted,
    postEffectsExecuted: false,
    ...(response.audit.executorName ? { executorName: response.audit.executorName } : {}),
    ...(response.result ? {
      resultDigest: response.result.resultDigest,
      plannedChangeCount: response.result.resultKind === "function_ontology_edit_plan"
        ? response.result.ontologyEditPlan.edits.length
        : response.result.proposedChanges.changeCount,
      ...(response.result.resultKind === "function_ontology_edit_plan" ? {
        functionRunId: response.result.functionRunId,
        resolvedFunctionVersion: response.result.resolvedFunctionVersion,
        editPlanDigest: response.result.editPlanDigest,
        plannedEditCount: response.result.ontologyEditPlan.edits.length
      } : {}),
      writebackCallCount: response.result.writebackCalls.length,
      writebackResponseDigests: response.result.writebackCalls.map((call) => call.responseDigest)
    } : {}),
    blockers: [...response.blockers],
    warnings: [...response.warnings]
  };
}

function responseBase(
  input: Parameters<PlatformActionTestRunService["execute"]>[0],
  testRunId: string,
  startedAt: string
): Omit<ActionTestRunExecutionResponse, "completedAt" | "status" | "resultComputed" | "externalCallsExecuted" | "blockers" | "warnings" | "audit" | "result"> {
  return {
    kind: "action_test_run_execution",
    testRunId,
    startedAt,
    actionTypeId: input.actionType.id,
    actionTypeVersion: input.actionType.version,
    definitionDigest: input.plan.definitionDigest,
    externalCallDigest: input.plan.externalCallDigest,
    currentPrincipalId: input.principal.id ?? "",
    ontologyEditsApplied: false,
    postEffectsExecuted: false,
    skippedPostEffects: structuredClone(input.plan.skippedPostEffects)
  };
}

function blocked(
  base: ReturnType<typeof responseBase>,
  blockers: string[],
  warnings: string[] = [],
  executorName?: string,
  externalCallsExecuted = false
): ActionTestRunExecutionResponse {
  return terminal(base, "blocked", blockers, warnings, executorName, externalCallsExecuted, false);
}

function failed(
  base: ReturnType<typeof responseBase>,
  blockers: string[],
  warnings: string[],
  executorName: string | undefined,
  externalCallsExecuted: boolean,
  mutationSubmitted: boolean
): ActionTestRunExecutionResponse {
  return terminal(base, "failed", blockers, warnings, executorName, externalCallsExecuted, mutationSubmitted);
}

function terminal(
  base: ReturnType<typeof responseBase>,
  status: "blocked" | "failed",
  blockers: string[],
  warnings: string[],
  executorName: string | undefined,
  externalCallsExecuted: boolean,
  mutationSubmitted: boolean
): ActionTestRunExecutionResponse {
  return {
    ...base,
    completedAt: new Date().toISOString(),
    status,
    resultComputed: false,
    externalCallsExecuted,
    blockers,
    warnings,
    audit: {
      persisted: false,
      ...(executorName ? { executorName } : {}),
      externalCallConfirmationMatched: true,
      mutationSubmitted
    }
  };
}

function resultPreview(
  executorName: string,
  value: unknown,
  writebackCalls: ActionTestRunResultPreview["writebackCalls"]
): ActionTestRunResultPreview | null {
  if (!isRecord(value)) return null;
  if (value.kind === "action_logic_function_ontology_edit_plan") {
    if (!text(value.functionRunId)
      || !text(value.resolvedFunctionVersion)
      || !text(value.editPlanDigest)
      || !isRecord(value.editPlan)
      || value.editPlan.version !== "1"
      || !Array.isArray(value.editPlan.edits)) {
      return null;
    }
    return {
      resultKind: "function_ontology_edit_plan",
      executorName,
      resultDigest: text(value.editPlanDigest)!,
      functionRunId: text(value.functionRunId)!,
      resolvedFunctionVersion: text(value.resolvedFunctionVersion)!,
      editPlanDigest: text(value.editPlanDigest)!,
      ontologyEditPlan: structuredClone(value.editPlan) as unknown as Extract<
        ActionTestRunResultPreview,
        { resultKind: "function_ontology_edit_plan" }
      >["ontologyEditPlan"],
      writebackCalls: structuredClone(writebackCalls)
    };
  }
  const kind = value.kind === "action_data_connection_writeback"
    ? "data_connection_writeback"
    : value.kind === "action_interface_data_connection_writeback"
      ? "interface_data_connection_writeback"
      : undefined;
  if (!kind) return null;
  const changeCount = governedWriteChangeCount(value, kind);
  if (changeCount === null) return null;
  const payload = structuredClone(value);
  return {
    resultKind: "governed_write_plan",
    executorName,
    resultDigest: digest(payload),
    proposedChanges: { kind, changeCount, payload },
    writebackCalls: structuredClone(writebackCalls)
  };
}

function governedWriteChangeCount(
  value: Record<string, unknown>,
  kind: "data_connection_writeback" | "interface_data_connection_writeback"
): number | null {
  if (kind === "data_connection_writeback") {
    if (!isRecord(value.source) || !isRecord(value.request) || !Array.isArray(value.request.records)) return null;
    return value.request.records.length || null;
  }
  if (!isRecord(value.resolution)) return null;
  if (isRecord(value.request) && Array.isArray(value.request.records) && value.request.records.length) {
    return value.request.records.length;
  }
  if (Array.isArray(value.linkWrites) && value.linkWrites.length) return value.linkWrites.length;
  return null;
}

function digest(value: unknown): string {
  return `sha256:${createHash("sha256").update(stableJson(value)).digest("hex")}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function safeMessage(error: unknown): string {
  if (isRecord(error) && text(error.publicMessage)) return text(error.publicMessage)!;
  return error instanceof Error ? error.message : "Test Run executor failed.";
}
