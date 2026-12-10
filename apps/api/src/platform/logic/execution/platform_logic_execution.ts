import { randomUUID } from "node:crypto";
import type {
  LogicBlockDefinition,
  LogicBlockRunRecord,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest,
  LogicRunProblem
} from "#shared/logic";
import type { PlatformObjectService, PlatformToolService, PlatformVectorStoreService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformObjectSetAccessRequest, PlatformObjectSetPrincipal } from "#shared/objects";
import { previewBlockInput, resolveBlockInputBindingValue, resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import {
  buildLogicLlmMessages,
  tokenUsageForBlock,
  type LogicLlmClient
} from "../models/platform_logic_llm_model.js";
import type { LogicEmbeddingClient, LogicEmbeddingResult } from "../models/platform_logic_embedding_model.js";
import type { LogicSpeechClient } from "../models/platform_logic_speech_model.js";
import { coerceLlmOutput } from "./platform_logic_output_model.js";
import { defaultLogicText } from "../models/platform_logic_text_model.js";
import {
  logicDefinitionProblems,
  logicRunInputProblems
} from "../models/platform_logic_validation_model.js";
import { LogicServiceError, isRecord } from "../models/platform_logic_errors.js";
import { executeDeterministicVariableBlock } from "./platform_logic_deterministic_execution.js";
import { executeObjectQueryBlock } from "./platform_logic_object_query_execution.js";
import { createSemanticSearchOutput } from "./platform_logic_semantic_search_execution.js";
import { createIdentityResolutionOutput } from "./platform_logic_identity_resolution_execution.js";
import { createGovernedMutationProposalOutput } from "../support/platform_logic_governed_mutation_proposal.js";
import {
  createLoopOutput,
  executeArrayToListBlock,
  executeConditionBlock,
  executeCreateArrayBlock,
  lastChildOutput,
  loopElementVariable,
  loopIndexVariable
} from "./platform_logic_control_value_execution.js";
import { createOutputs } from "./platform_logic_run_outputs.js";
import { buildTraceEvents } from "../monitoring/platform_logic_trace.js";
import { durationBetween, isoFromMs, nowIso } from "../models/platform_logic_time.js";
import { logicFunctionExecutionScope } from "../access/platform_logic_execution_scope.js";
import {
  buildNestedLogicInput,
  createActionProposalPreview,
  summarizeLogicBlock
} from "./platform_logic_execution_values.js";
import {
  executeLogicParallelObjectReadWave,
  logicRootExecutionWaves
} from "./platform_logic_execution_scheduler.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { LogicProjectExecutionCredential } from "../functions/platform_logic_function_execution_access.js";
import type { LogicEvalOntologyOverlayRuntime } from "../evaluation/platform_logic_eval_ontology_overlay.js";
import { functionUsesIsolatedExecutor } from "../functions/platform_logic_function_management.js";
const LOGIC_LITERAL_BINDING_PREFIX = "literal:";

export interface LogicExecutionRuntime {
  /** A native owner supplies this only after closing exact immutable dependencies.
   * Ordinary graph and preview execution retain their existing callbacks. */
  executeNativeFunction?: (definition:LogicFunctionDefinition,request:LogicFunctionRunRequest,mode:LogicExecutionMode,runtime:LogicExecutionRuntime,site:{parentRunId:string;parentFunctionId:string;parentVersion:string;blockId:string})=>Promise<LogicFunctionRunRecord>;
  nativeParentRunId?:string;
  functionsById: Map<string, LogicFunctionDefinition>;
  tools?: PlatformToolService;
  objects?: PlatformObjectService;
  llm?: LogicLlmClient;
  embeddings?: LogicEmbeddingClient;
  speech?: LogicSpeechClient;
  vectorStore?: PlatformVectorStoreService;
  depth: number;
  signal?: AbortSignal;
  tenant?: PlatformTenantScope;
  principal?: PlatformObjectSetPrincipal;
  modelPrincipal?: PlatformObjectSetPrincipal;
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  objectAccess?: PlatformObjectSetAccessRequest;
  projectCredential?: LogicProjectExecutionCredential;
  actionProposals?: LogicActionProposalPersistenceRuntime;
  /** Present only while one Evaluation case/iteration owns an isolated overlay. */
  evalOntologyOverlay?: LogicEvalOntologyOverlayRuntime;
  /** Host service owns authorization, artifact execution and durable child history. */
  executeIsolatedFunction?: (
    definition: LogicFunctionDefinition,
    request: LogicFunctionRunRequest,
    mode: LogicExecutionMode,
    runtime: LogicExecutionRuntime
  ) => Promise<LogicFunctionRunRecord>;
}

export interface LogicActionProposalPersistenceInput {
  actionTypeId: string;
  question: string;
  rationale: string;
  parameters: Record<string, unknown>;
  definition: LogicFunctionDefinition;
  request: LogicFunctionRunRequest;
  principal?: PlatformObjectSetPrincipal;
  objectAccess?: PlatformObjectSetAccessRequest;
  tenant?: PlatformTenantScope;
}

export interface LogicActionProposalPersistenceRuntime {
  persist(input: LogicActionProposalPersistenceInput): Promise<Record<string, unknown>>;
}

function tenantBoundLogicRequest(
  request: LogicFunctionRunRequest,
  runtime: Pick<LogicExecutionRuntime, "tenant">
): LogicFunctionRunRequest {
  if (!runtime.tenant) return request;
  return { ...request, organizationId: runtime.tenant.organizationId, spaceId: runtime.tenant.spaceId };
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  throw reason instanceof Error ? reason : new Error("logic execution aborted");
}

export function validateLogicMode(definition: LogicFunctionDefinition, mode: LogicExecutionMode): void {
  if (!definition.execution.allowedModes.includes(mode)) {
    throw new LogicServiceError(`logic function does not allow execution mode: ${mode}`, 409);
  }
}

export async function executeLogicRun(
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  mode: LogicExecutionMode,
  runtime: LogicExecutionRuntime
): Promise<LogicFunctionRunRecord> {
  throwIfAborted(runtime.signal);
  const startMs = Date.now();
  const startedAt = isoFromMs(startMs);
  const runId = randomUUID();
  if(runtime.executeNativeFunction)runtime={...runtime,nativeParentRunId:runId};
  if (!isRecord(request.input)) {
    throw new LogicServiceError("logic run input must be an object", 400);
  }
  const inputProblems = logicRunInputProblems(definition, request.input).map((problem) => ({
    ...problem,
    audience: "user" as const
  }));
  const definitionProblems = logicDefinitionProblems(definition);
  const definitionHasErrors = definitionProblems.some((problem) => problem.severity === "error");
  const audit = {
    toolCalls: 0,
    actionProposals: 0,
    llmBlocks: 0
  };
  const executionContext: Record<string, unknown> = { ...request.input };
  const blocks: LogicBlockRunRecord[] = [];
  const childBlocksByParentId = groupChildBlocksByParentId(definition.blocks);
  const visitedBlockIds = new Set<string>();

  const applyBlockAudit = (block: LogicBlockDefinition, run: LogicBlockRunRecord): void => {
    if (block.kind === "use_llm") audit.llmBlocks += 1;
    if (block.kind === "execute_function" && block.toolName) audit.toolCalls += 1;
    if (block.kind === "apply_action" && run.status === "proposed") audit.actionProposals += 1;
  };

  const exposeBlockOutput = (
    block: LogicBlockDefinition,
    run: LogicBlockRunRecord,
    context: Record<string, unknown>
  ): void => {
    if (block.outputKey && shouldExposeBlockOutput(run)) {
      context[block.outputKey] = run.outputPreview;
    }
  };

  const skipBlockTree = (
    block: LogicBlockDefinition,
    context: Record<string, unknown>,
    visited: Set<string>,
    summary: string
  ): LogicBlockRunRecord[] => {
    if (visited.has(block.id)) return [];
    visited.add(block.id);
    const skipped = [createSkippedBlockRun(block, request, context, summary)];
    for (const childBlock of childBlocksByParentId.get(block.id) ?? []) {
      skipped.push(...skipBlockTree(childBlock, context, visited, summary));
    }
    return skipped;
  };

  const completeLoopRun = async (
    block: LogicBlockDefinition,
    run: LogicBlockRunRecord,
    context: Record<string, unknown>
  ): Promise<LogicBlockRunRecord> => {
    const childBlocks = childBlocksByParentId.get(block.id) ?? [];
    if (!childBlocks.length) return run;
    const preview = isRecord(run.outputPreview) ? run.outputPreview : {};
    const iterations = Array.isArray(preview.iterations) ? preview.iterations : [];
    let childBlockCount = 0;
    const nextIterations = [];
    for (let index = 0; index < iterations.length; index += 1) {
      const iteration = isRecord(iterations[index]) ? iterations[index] : {};
      const elementVariable = loopElementVariable(block);
      const indexVariable = loopIndexVariable(block);
      const element = elementVariable in iteration ? iteration[elementVariable] : iteration.element;
      const loopContext = {
        ...context,
        [elementVariable]: element,
        [indexVariable]: index,
        element,
        currentItem: element,
        index
      };
      const iterationVisited = new Set<string>();
      const childRuns: LogicBlockRunRecord[] = [];
      for (const childBlock of childBlocks) {
        childRuns.push(...await executeBlockTree(childBlock, loopContext, iterationVisited));
      }
      childBlockCount += childRuns.length;
      nextIterations.push({
        ...iteration,
        transformedValue: lastChildOutput(childRuns) ?? iteration.transformedValue,
        childBlocks: childRuns
      });
    }
    return {
      ...run,
      summary: `Loop block evaluated ${iterations.length} item(s) through ${childBlocks.length} child block(s).`,
      outputPreview: {
        ...preview,
        childBlockCount,
        iterations: nextIterations,
        transformedValues: nextIterations.map((iteration) => iteration.transformedValue)
      }
    };
  };

  const executeBlockTree = async (
    block: LogicBlockDefinition,
    context: Record<string, unknown>,
    visited: Set<string>
  ): Promise<LogicBlockRunRecord[]> => {
    throwIfAborted(runtime.signal);
    if (visited.has(block.id)) return [];
    visited.add(block.id);
    const run = await executeBlock(block, definition, request, mode, {
      startedAt: nowIso(),
      inputReady: inputProblems.length === 0
    }, context, runtime);
    const completedRun = block.kind === "loop" && run.status === "completed"
      ? await completeLoopRun(block, run, context)
      : run;
    applyBlockAudit(block, completedRun);
    exposeBlockOutput(block, completedRun, context);
    const executed = [completedRun];

    const childBlocks = childBlocksByParentId.get(block.id) ?? [];
    if (!childBlocks.length || block.kind === "loop") return executed;
    if (completedRun.status === "failed" || completedRun.status === "blocked") {
      for (const childBlock of childBlocks) {
        executed.push(...skipBlockTree(
          childBlock,
          context,
          visited,
          `Skipped because ${defaultLogicText(block.label, block.id)} did not complete.`
        ));
      }
      return executed;
    }

    if (block.kind === "condition") {
      const conditionPassed = conditionRunPassed(completedRun);
      for (const childBlock of childBlocks) {
        if (conditionChildShouldRun(childBlock, conditionPassed)) {
          executed.push(...await executeBlockTree(childBlock, context, visited));
        } else {
          executed.push(...skipBlockTree(
            childBlock,
            context,
            visited,
            conditionPassed
              ? "Skipped because condition evaluated to true."
              : "Skipped because condition evaluated to false."
          ));
        }
      }
      return executed;
    }

    for (const childBlock of childBlocks) {
      executed.push(...await executeBlockTree(childBlock, context, visited));
    }
    return executed;
  };

  if (!definitionHasErrors) {
    for (const wave of logicRootExecutionWaves(definition.blocks)) {
      throwIfAborted(runtime.signal);
      if (wave.parallel && wave.blocks.length > 1) {
        const completed = await executeLogicParallelObjectReadWave(
          wave.blocks,
          (block) => executeBlockTree(block, executionContext, visitedBlockIds)
        );
        for (const runs of completed) blocks.push(...runs);
      } else {
        const block = wave.blocks[0]!;
        blocks.push(...await executeBlockTree(
          block,
          executionContext,
          visitedBlockIds
        ));
      }
    }
  }
  const completedAt = nowIso();
  throwIfAborted(runtime.signal);
  const blockProblems = blocks.flatMap((block) => block.diagnostics ?? []);
  const problems = [
    ...inputProblems,
    ...blockProblems,
    ...definitionProblems
  ];
  const failed = blocks.some((block) => block.status === "failed");
  const blocked = blocks.some((block) => block.status === "blocked");
  const proposalRequired = blocks.some((block) => block.status === "proposed") ||
    definition.execution.reviewPolicy === "proposal_required" ||
    definition.execution.reviewPolicy === "approval_required";
  const status = definitionHasErrors || inputProblems.some((problem) => problem.severity === "error")
    ? "failed"
    : failed
    ? "failed"
    : blocked
    ? "blocked"
    : "completed";
  const outputs = status === "failed" ? {} : createOutputs(definition, request, executionContext, blocks);
  const projectBinding = definition.projectBinding;

  return {
    runId,
    functionId: definition.id,
    functionVersion: definition.version,
    ...(projectBinding ? {
      projectId: projectBinding.projectId,
      resourceId: projectBinding.resourceId
    } : {}),
    status,
    mode,
    executionScope: logicFunctionExecutionScope(definition),
    ...(runtime.projectCredential ? {
      executionPrincipal: {
        kind: "project" as const,
        principalId: runtime.projectCredential.principalId,
        projectId: runtime.projectCredential.projectId
      }
    } : runtime.principal?.id ? {
      executionPrincipal: { kind: "user" as const, principalId: runtime.principal.id }
    } : {}),
    actor: request.actor,
    startedAt,
    completedAt,
    input: request.input,
    outputs,
    blocks,
    trace: buildTraceEvents(definition, blocks, {
      runStatus: status,
      startedAt,
      completedAt
    }),
    telemetry: buildFunctionTelemetry(definition, runId, mode, status, startedAt, completedAt, blocks),
    problems,
    proposalRequired,
    audit
  };
}

function buildFunctionTelemetry(
  definition: LogicFunctionDefinition,
  runId: string,
  mode: LogicExecutionMode,
  status: LogicFunctionRunRecord["status"],
  startedAt: string,
  completedAt: string,
  blocks: LogicBlockRunRecord[]
): NonNullable<LogicFunctionRunRecord["telemetry"]> {
  const durationMs = Math.max(0, Date.parse(completedAt) - Date.parse(startedAt));
  const rootSpanId = `${runId}:root`;
  const attributes: Record<string, string | number | boolean> = {
    "foundry.function.id": definition.id,
    "foundry.function.version": definition.version,
    "foundry.function.runtime": definition.runtime?.kind ?? "aip_logic",
    "foundry.function.mode": mode,
    "foundry.function.run_id": runId
  };
  if (definition.projectBinding?.projectId) {
    attributes["foundry.project.id"] = definition.projectBinding.projectId;
  }
  if (definition.projectBinding?.resourceId) {
    attributes["foundry.resource.id"] = definition.projectBinding.resourceId;
  }
  return {
    logs: [{
      timestamp: completedAt,
      severity: status === "failed" ? "error" : status === "blocked" ? "warning" : "info",
      body: "Function request completed",
      attributes: {
        ...attributes,
        "foundry.function.status": status,
        "foundry.function.duration_ms": durationMs
      }
    }],
    spans: [{
      spanId: rootSpanId,
      name: "foundry.function.execute",
      startedAt,
      completedAt,
      durationMs,
      status: status === "failed" ? "error" : "ok",
      attributes: {
        ...attributes,
        "foundry.function.status": status
      }
    }, ...blocks
      .filter((block) => block.startedAt)
      .map((block) => ({
        spanId: `${runId}:${block.blockId}`,
        parentSpanId: rootSpanId,
        name: `foundry.function.block.${block.kind}`,
        startedAt: block.startedAt!,
        ...(block.completedAt ? { completedAt: block.completedAt } : {}),
        ...(block.durationMs === undefined ? {} : { durationMs: block.durationMs }),
        status: block.status === "failed" ? "error" as const : "ok" as const,
        attributes: {
          ...attributes,
          "foundry.function.block_id": block.blockId,
          "foundry.function.block_kind": block.kind,
          "foundry.function.block_status": block.status
        }
      }))],
    metrics: { executionDurationMs: durationMs }
  };
}

interface BlockExecutionTiming { startedAt: string; inputReady: boolean }

type LogicBlockRunBase = Pick<LogicBlockRunRecord, "blockId" | "kind" | "label" | "startedAt" | "inputPreview" | "outputKey">;

type LogicBlockRunWithoutTiming = Omit<LogicBlockRunRecord, "completedAt" | "durationMs">;

type LogicBlockPlacementFields = {
  parentBlockId?: string;
  parentPath?: "then" | "else" | "body";
};

function blockPlacement(block: LogicBlockDefinition): LogicBlockPlacementFields {
  return block as LogicBlockDefinition & LogicBlockPlacementFields;
}

function groupChildBlocksByParentId(blocks: LogicBlockDefinition[]): Map<string, LogicBlockDefinition[]> {
  const grouped = new Map<string, LogicBlockDefinition[]>();
  for (const block of blocks) {
    const parentBlockId = blockPlacement(block).parentBlockId;
    if (!parentBlockId) continue;
    const childBlocks = grouped.get(parentBlockId) ?? [];
    childBlocks.push(block);
    grouped.set(parentBlockId, childBlocks);
  }
  return grouped;
}

function shouldExposeBlockOutput(run: LogicBlockRunRecord): boolean {
  return run.status !== "failed" && run.status !== "blocked" && run.outputPreview !== undefined;
}

function createSkippedBlockRun(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  summary: string
): LogicBlockRunRecord {
  const startedAt = nowIso();
  const completedAt = nowIso();
  return {
    blockId: block.id,
    kind: block.kind,
    label: defaultLogicText(block.label, block.id),
    status: "skipped",
    summary,
    startedAt,
    completedAt,
    durationMs: durationBetween(startedAt, completedAt),
    inputPreview: previewBlockInput(block, request, executionContext),
    outputKey: block.outputKey,
    outputPreview: null
  };
}

function conditionRunPassed(run: LogicBlockRunRecord): boolean {
  const preview = run.outputPreview;
  if (isRecord(preview) && typeof preview.passed === "boolean") {
    return preview.passed;
  }
  return run.status === "completed";
}

function conditionChildShouldRun(block: LogicBlockDefinition, conditionPassed: boolean): boolean {
  const parentPath = blockPlacement(block).parentPath;
  return conditionPassed ? parentPath !== "else" : parentPath === "else";
}

async function executeBlock(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  mode: LogicExecutionMode,
  timing: BlockExecutionTiming,
  executionContext: Record<string, unknown>,
  runtime: LogicExecutionRuntime
): Promise<LogicBlockRunRecord> {
  throwIfAborted(runtime.signal);
  const base: LogicBlockRunBase = {
    blockId: block.id,
    kind: block.kind,
    label: defaultLogicText(block.label, block.id),
    startedAt: timing.startedAt,
    inputPreview: previewBlockInput(block, request, executionContext),
    outputKey: block.outputKey
  };
  const complete = (record: Omit<LogicBlockRunRecord, "completedAt" | "durationMs">): LogicBlockRunRecord => {
    const completedAt = nowIso();
    return {
      ...record,
      completedAt,
      durationMs: durationBetween(timing.startedAt, completedAt)
    };
  };

  if (!timing.inputReady) {
    return complete({
      ...base,
      status: "failed",
      summary: "Block did not run because required function inputs were missing.",
      outputPreview: null
    });
  }

  const missingInputRefs = missingBlockInputRefs(block, request, executionContext);
  if (missingInputRefs.length) {
    return complete(failedBlock(
      base,
      block,
      "block_input_unavailable",
      "Block did not run because required upstream values were unavailable.",
      {
        missingInputRefs
      }
    ));
  }

  if (block.kind === "apply_action") {
    const actionBinding = definition.actionBindings.find((binding) => binding.actionTypeId === block.actionTypeId);
    if (mode === "read_only") {
      return complete({
        ...base,
        status: "skipped",
        summary: "Action block skipped because this run is read-only.",
        outputPreview: { actionTypeId: block.actionTypeId }
      });
    }
    if (mode === "auto_execute" && actionBinding?.mode !== "execute") {
      const problem = {
        id: `${block.id}.action-policy`,
        severity: "error",
        code: "action_execution_not_allowed",
        message: "Action execution is not allowed by this logic function policy.",
        blockId: block.id,
        details: { actionTypeId: block.actionTypeId, requestedMode: mode }
      } satisfies LogicRunProblem;
      return complete({
        ...base,
        status: "blocked",
        summary: problem.message,
        outputPreview: { actionTypeId: block.actionTypeId, requestedMode: mode },
        diagnostics: [problem]
      });
    }
    if (mode === "proposal" || request.dryRun) {
      const proposalPreview = createActionProposalPreview(block, definition, request, executionContext);
      const persistProposal = (
        block.actionProposalPersistence === "persist"
        || actionBinding?.proposalPersistence === "persist"
      ) && !request.dryRun;
      if (persistProposal) {
        if (!runtime.actionProposals) {
          return complete(failedBlock(
            base,
            block,
            "action_proposal_persistence_unavailable",
            "Governed proposal persistence is required by this Function but is unavailable."
          ));
        }
        const parameters = previewBlockInput(block, request, executionContext);
        if (!isRecord(parameters)) {
          return complete(failedBlock(
            base,
            block,
            "action_proposal_parameters_invalid",
            "Governed Action proposal parameters must resolve to an object."
          ));
        }
        try {
          const rationale = defaultLogicText(block.description ?? block.label, block.id);
          const persisted = await runtime.actionProposals.persist({
            actionTypeId: block.actionTypeId ?? "",
            question: rationale,
            rationale,
            parameters,
            definition,
            request,
            principal: runtime.principal,
            objectAccess: runtime.objectAccess,
            tenant: runtime.tenant
          });
          return complete({
            ...base,
            status: "proposed",
            summary: "Action was submitted to the governed Proposal Service for review.",
            outputPreview: { ...(isRecord(proposalPreview) ? proposalPreview : {}), ...persisted, persisted: true }
          });
        } catch (error) {
          if (runtime.signal?.aborted) throw error;
          return complete(failedBlock(
            base,
            block,
            "action_proposal_persistence_failed",
            errorMessage(error)
          ));
        }
      }
      return complete({
        ...base,
        status: "proposed",
        summary: "Action was converted into a governed proposal preview.",
        outputPreview: proposalPreview
      });
    }
  }

  switch (block.kind) {
    case "query_objects":
      return complete(await executeObjectQueryBlock(
        base,
        block,
        definition,
        request,
        executionContext,
        runtime
      ));
    case "create_variable":
      {
        if (block.identityResolution) {
          try {
            return complete({
              ...base,
              status: "completed",
              summary: "Identity resolution evaluated configured signals against governed project objects.",
              outputPreview: await createIdentityResolutionOutput(block, definition, request, executionContext, runtime)
            });
          } catch (error) {
            if (runtime.signal?.aborted) throw error;
            return complete(failedBlock(base, block, "identity_resolution_execution_failed", errorMessage(error)));
          }
        }
        if (block.governedMutationProposal) {
          try {
            return complete({
              ...base,
              status: "completed",
              summary: "Governed mutation proposal was validated and packaged for human review.",
              outputPreview: createGovernedMutationProposalOutput(block, request, executionContext)
            });
          } catch (error) {
            return complete(failedBlock(base, block, "governed_mutation_proposal_failed", errorMessage(error)));
          }
        }
        const deterministicRun = executeDeterministicVariableBlock(
          base,
          block,
          definition,
          request,
          executionContext
        );
        if (deterministicRun) return complete(deterministicRun);
      }
      if (block.semanticSearch) {
        try {
          return complete({
            ...base,
            status: "completed",
            summary: "Semantic search retrieved matching project objects through the vector store.",
            outputPreview: await createSemanticSearchOutput(block, definition, request, executionContext, runtime)
          });
        } catch (error) {
          if (runtime.signal?.aborted) throw error;
          return complete(failedBlock(base, block, "semantic_search_execution_failed", errorMessage(error)));
        }
      }
      return complete(failedBlock(
        base,
        block,
        "logic_create_variable_computation_missing",
        `Create variable block ${block.id} has no configured system computation.`
      ));
    case "condition":
      return complete(executeConditionBlock(base, block, executionContext));
    case "execute_function":
      return complete(await executeFunctionBlock(base, block, definition, request, mode, executionContext, runtime));
    case "use_llm":
      return complete(await executeLlmBlock(base, block, definition, request, executionContext, runtime));
    case "synthesize_speech":
      return complete(await executeSpeechBlock(base, block, definition, request, executionContext, runtime));
    case "loop":
      return complete({
        ...base,
        status: "completed",
        summary: summarizeLogicBlock(block),
        outputPreview: createLoopOutput(block, request, executionContext)
      });
    case "array_to_list":
      return complete(executeArrayToListBlock(base, block, definition, request, executionContext));
    case "create_array":
      return complete(executeCreateArrayBlock(base, block, definition, request, executionContext));
    case "apply_action":
      return complete({
        ...base,
        status: "blocked",
        summary: "Action execution requires proposal or dry-run mode.",
        outputPreview: { actionTypeId: block.actionTypeId, requestedMode: mode },
        diagnostics: [{
          id: `${block.id}.action-mode`,
          severity: "error",
          code: "action_execution_mode_required",
          message: "Action execution requires proposal or dry-run mode.",
          blockId: block.id,
          details: { actionTypeId: block.actionTypeId, requestedMode: mode }
        }]
      });
  }
}

function missingBlockInputRefs(
  block: LogicBlockDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): string[] {
  return requiredBlockInputRefs(block).filter((valueRef) =>
    resolveStrictLogicValueRef(valueRef, request, executionContext) === undefined
  );
}

function requiredBlockInputRefs(block: LogicBlockDefinition): string[] {
  const refs = [
    ...(block.inputRefs ?? []),
    ...Object.values(block.inputBindings ?? {}),
    block.semanticSearch?.queryRef,
    ...(block.identityResolution?.signals.filter((signal) => signal.required).map((signal) => signal.sourceRef) ?? []),
    block.governedMutationProposal?.identityRef,
    block.governedMutationProposal?.changesRef,
    block.governedMutationProposal?.evidenceIdRef,
    block.governedMutationProposal?.evidenceDigestRef,
    block.governedMutationProposal?.sourceUriRef,
    block.objectQuery?.searchAround?.sourceRef,
    block.loop?.collectionRef,
    block.batchCalculation?.sourceRef,
    block.aggregation?.sourceRef,
    block.table?.sourceRef,
    ...(block.objectSetOperation?.sourceRefs ?? []),
    ...(block.collectionCalculation?.sourceRefs ?? []),
    block.joinCalculation?.leftSourceRef,
    block.joinCalculation?.rightSourceRef
  ];
  return Array.from(new Set(refs
    .map((valueRef) => valueRef?.trim() ?? "")
    .filter((valueRef) => valueRef && !valueRef.startsWith(LOGIC_LITERAL_BINDING_PREFIX))));
}

function resolveStrictLogicValueRef(
  valueRef: string,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): unknown {
  const contextValue = resolveLogicValueRef(executionContext, valueRef);
  if (contextValue !== undefined) return contextValue;
  return resolveLogicValueRef(request.input, valueRef);
}

async function executeFunctionBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  mode: LogicExecutionMode,
  executionContext: Record<string, unknown>,
  runtime: LogicExecutionRuntime
): Promise<LogicBlockRunWithoutTiming> {
  throwIfAborted(runtime.signal);
  if (isEmbeddingFunctionBlock(block)) {
    const input = previewBlockInput(block, request, executionContext);
    const text = embeddingInputText(input);
    if (!runtime.embeddings) {
      return failedBlock(base, block, "logic_embedding_not_configured", "Logic embedding execution backend is not attached.", {
        model: block.model ?? block.functionId
      });
    }
    try {
      throwIfAborted(runtime.signal);
      const result = await runtime.embeddings.embed({
        input: text,
        block,
        definition,
        request: tenantBoundLogicRequest(request, runtime),
        executionContext,
        modelPrincipal: runtime.modelPrincipal,
      modelAccess: runtime.modelAccess,
        signal: runtime.signal
      });
      throwIfAborted(runtime.signal);
      return {
        ...base,
        inputPreview: input,
        status: "completed",
        summary: `Embedding function completed with ${result.model}.`,
        outputPreview: createTextEmbeddingOutput(text, result),
        tokenUsage: result.tokenUsage
      };
    } catch (error) {
      if (runtime.signal?.aborted) throw error;
      const message = errorMessage(error);
      return failedBlock(
        base,
        block,
        message.includes("not configured") ? "logic_embedding_not_configured" : "logic_embedding_execution_failed",
        message,
        { model: block.model ?? block.functionId }
      );
    }
  }

  if (block.toolName) {
    const binding = definition.toolBindings.find((item) => item.toolName === block.toolName);
    if (!binding) {
      return failedBlock(base, block, "tool_binding_missing", `Tool ${block.toolName} is not bound to this Logic function.`, {
        toolName: block.toolName
      });
    }
    if (!runtime.tools) {
      return failedBlock(base, block, "tool_runtime_not_configured", "Logic tool execution backend is not attached.", {
        toolName: block.toolName
      });
    }
    const toolInput = previewBlockInput(block, request, executionContext);
    try {
      throwIfAborted(runtime.signal);
      const response = await runtime.tools.runAndStore(block.toolName, toolInput, {
        scope: definition.projectBinding,
        signal: runtime.signal
      });
      throwIfAborted(runtime.signal);
      if (!response.ok) {
        return failedBlock(base, block, "tool_execution_failed", response.error ?? `Tool ${block.toolName} failed.`, {
          toolName: block.toolName,
          error: response.error
        });
      }
      return {
        ...base,
        inputPreview: toolInput,
        status: "completed",
        summary: response.toolCall?.resultSummary ?? summarizeLogicBlock(block),
        outputPreview: {
          ok: true,
          toolName: block.toolName,
          resultRef: response.resultRef,
          resultPreview: response.resultPreview,
          toolCall: response.toolCall
        }
      };
    } catch (error) {
      if (runtime.signal?.aborted) throw error;
      return failedBlock(base, block, "tool_execution_failed", errorMessage(error), {
        toolName: block.toolName
      });
    }
  }

  if (block.functionId) {
    if (runtime.depth >= 4) {
      return failedBlock(base, block, "nested_logic_depth_exceeded", "Nested Logic execution exceeded the maximum depth.", {
        functionId: block.functionId
      });
    }
    const nestedDefinition = runtime.functionsById.get(block.functionId);
    if (!nestedDefinition) {
      return failedBlock(base, block, "nested_logic_not_found", `Nested Logic function not installed: ${block.functionId}`, {
        functionId: block.functionId
      });
    }
    const nestedMode = nestedDefinition.execution.allowedModes.includes(mode)
      ? mode
      : nestedDefinition.execution.defaultMode;
    const isolated = functionUsesIsolatedExecutor(nestedDefinition);
    if (isolated && !runtime.executeIsolatedFunction && !runtime.executeNativeFunction) {
      return failedBlock(base, block, "nested_isolated_runtime_unavailable", "Nested isolated Function execution requires the governed host runtime.");
    }
    if ((isolated || runtime.executeNativeFunction) && nestedMode !== mode) {
      return failedBlock(base, block, "nested_execution_mode_mismatch", "Nested isolated Function execution cannot change the parent execution mode.");
    }
    const nestedRequest: LogicFunctionRunRequest = tenantBoundLogicRequest({
      functionId: nestedDefinition.id,
      version: nestedDefinition.version,
      input: buildNestedLogicInput(block, request, executionContext),
      mode: nestedMode,
      actor: request.actor,
      credentialActor: request.credentialActor,
      dryRun: request.dryRun
    }, runtime);
    const nestedRuntime = {
      ...runtime,
      depth: runtime.depth + 1
    };
    let executedNestedRun: LogicFunctionRunRecord;
    try {
      executedNestedRun = runtime.executeNativeFunction
        ? await runtime.executeNativeFunction(nestedDefinition,nestedRequest,nestedMode,nestedRuntime,{parentRunId:runtime.nativeParentRunId??"",parentFunctionId:definition.id,parentVersion:definition.version,blockId:block.id})
        : isolated
        ? await runtime.executeIsolatedFunction!(nestedDefinition, nestedRequest, nestedMode, nestedRuntime)
        : await executeLogicRun(nestedDefinition, nestedRequest, nestedMode, nestedRuntime);
    } catch (error) {
      if (runtime.signal?.aborted) throw error;
      return failedBlock(base, block, "nested_function_execution_failed", errorMessage(error), { functionId: nestedDefinition.id });
    }
    const nestedRun = runtime.evalOntologyOverlay
      ? await runtime.evalOntologyOverlay.stageRun(executedNestedRun)
      : executedNestedRun;
    const nestedStatus = nestedRun.status === "completed" ? "completed" : nestedRun.status === "blocked" ? "blocked" : "failed";
    const nestedOutputPreview = nestedDefinition.outputs.length === 1
      ? nestedRun.outputs[nestedDefinition.outputs[0]!.id]
      : nestedRun.outputs;
    return {
      ...base,
      status: nestedStatus,
      summary: `Nested Logic function ${nestedDefinition.id} returned ${nestedRun.status}.`,
      outputPreview: nestedStatus === "completed" ? nestedOutputPreview : undefined,
      ...(isolated || runtime.executeNativeFunction ? {
        nestedFunctionRun: {
          runId: nestedRun.runId,
          functionId: nestedRun.functionId,
          functionVersion: nestedRun.functionVersion,
          status: nestedRun.status,
          persisted: Boolean(runtime.executeNativeFunction) || !request.dryRun && !runtime.evalOntologyOverlay
        }
      } : {}),
      diagnostics: nestedRun.problems.length ? nestedRun.problems.map((problem) => ({
        ...problem,
        id: `${block.id}.${problem.id}`,
        blockId: block.id
      })) : undefined
    };
  }

  return failedBlock(base, block, "function_binding_missing", "Execute function block has no toolName or functionId binding.", {
    blockId: block.id
  });
}

function createTextEmbeddingOutput(text: string, result: LogicEmbeddingResult): Record<string, unknown> {
  return {
    model: result.model,
    modelId: result.modelId,
    provider: result.provider,
    dimensions: result.embedding.length,
    inputPreview: text,
    embeddings: [result.embedding],
    usage: result.tokenUsage
  };
}

function embeddingInputText(input: unknown): string {
  if (Array.isArray(input)) return input.map(embeddingInputText).join("\n");
  if (isRecord(input)) return Object.values(input).map(embeddingInputText).filter(Boolean).join("\n");
  if (input === undefined || input === null) return "";
  return String(input);
}

async function executeLlmBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  runtime: LogicExecutionRuntime
): Promise<LogicBlockRunWithoutTiming> {
  throwIfAborted(runtime.signal);
  if (!runtime.llm) {
    return failedBlock(base, block, "logic_llm_not_configured", "Logic LLM execution backend is not attached.", {
      model: block.model ?? "runtime-default"
    });
  }
  try {
    throwIfAborted(runtime.signal);
    const result = await runtime.llm.complete({
      block,
      definition,
      request: tenantBoundLogicRequest(request, runtime),
      executionContext,
      modelPrincipal: runtime.modelPrincipal,
      modelAccess: runtime.modelAccess,
      signal: runtime.signal
    });
    throwIfAborted(runtime.signal);
    const outputPreview = coerceLlmOutput(result.content, block, definition);
    return {
      ...base,
      inputPreview: createLlmInputPreview(block, definition, request, executionContext),
      status: "completed",
      summary: `LLM block completed with ${result.model}.`,
      outputPreview,
      tokenUsage: result.tokenUsage ?? tokenUsageForBlock(block, request, executionContext, result.model)
    };
  } catch (error) {
    if (runtime.signal?.aborted) throw error;
    const message = errorMessage(error);
    return failedBlock(
      base,
      block,
      message.includes("not configured") ? "logic_llm_not_configured" : "logic_llm_execution_failed",
      message,
      { model: block.model ?? "runtime-default" }
    );
  }
}

async function executeSpeechBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>,
  runtime: LogicExecutionRuntime
): Promise<LogicBlockRunWithoutTiming> {
  throwIfAborted(runtime.signal);
  if (!runtime.speech) {
    return failedBlock(base, block, "logic_speech_not_configured", "Logic speech execution backend is not attached.");
  }
  try {
    const artifact = await runtime.speech.synthesize({
      block,
      definition,
      request: tenantBoundLogicRequest(request, runtime),
      executionContext,
      modelPrincipal: runtime.modelPrincipal,
      modelAccess: runtime.modelAccess,
      signal: runtime.signal
    });
    return {
      ...base,
      inputPreview: previewBlockInput(block, request, executionContext),
      status: "completed",
      summary: `Speech block completed with ${artifact.model}.`,
      outputPreview: artifact
    };
  } catch (error) {
    if (runtime.signal?.aborted) throw error;
    return failedBlock(base, block, "logic_speech_execution_failed", errorMessage(error), {
      model: block.speech?.modelId ?? "runtime-default"
    });
  }
}

function createLlmInputPreview(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  executionContext: Record<string, unknown>
): Record<string, unknown> {
  const messages = buildLogicLlmMessages(block, definition, request, executionContext);
  const systemPrompt = messages.find((message) => message.role === "system")?.content ?? defaultLogicText(block.prompt);
  const taskPrompt = defaultLogicText(definition.description);
  return {
    input: previewBlockInput(block, request, executionContext),
    systemPrompt,
    taskPrompt,
    generatedPrompt: messages.map((message) => `${message.role.toUpperCase()}\n${message.content}`).join("\n\n"),
    promptingStrategy: block.guardrails?.length ? "guarded" : "chain_of_thought",
    toolUse: llmToolUsePreview(block, definition)
  };
}

function llmToolUsePreview(
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition
): Array<Record<string, unknown>> {
  const outputKey = block.outputKey;
  return definition.blocks
    .filter((candidate) =>
      candidate.kind === "apply_action" &&
      (
        candidate.parentBlockId === block.id ||
        (outputKey ? candidate.inputRefs?.includes(outputKey) : false)
      )
    )
    .map((candidate) => {
      const binding = definition.actionBindings.find((item) => item.actionTypeId === candidate.actionTypeId);
      return {
        blockId: candidate.id,
        label: defaultLogicText(candidate.label, candidate.id),
        actionTypeId: candidate.actionTypeId,
        mode: binding?.mode,
        reviewPolicy: binding?.reviewPolicy
      };
    });
}

function failedBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  code: string,
  message: string,
  details?: unknown
): LogicBlockRunWithoutTiming {
  const problem = {
    id: `${block.id}.${code}`,
    severity: "error",
    code,
    message,
    audience: "operator",
    blockId: block.id,
    details
  } satisfies LogicRunProblem;
  return {
    ...base,
    status: "failed",
    summary: message,
    outputPreview: details ?? null,
    diagnostics: [problem]
  };
}

function isEmbeddingFunctionBlock(block: Pick<LogicBlockDefinition, "functionId">): boolean {
  return block.functionId === "runtime-default-embedding";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
