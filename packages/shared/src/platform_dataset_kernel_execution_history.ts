import type {
  PlatformAgentRunRecord,
  PlatformAgentRunResponse
} from "./agents.js";
import type {
  LogicEvalRunRecord,
  LogicFunctionRunRecord
} from "./logic.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import {
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
  platformDatasetKernelFixedCollectionDigest,
  type PlatformDatasetKernelFixedCollectionDigestAccumulator,
  type PlatformDatasetKernelFixedCollectionDigestState
} from "./platform_dataset_kernel_fixed_digest.js";

export interface PlatformExecutionHistoryDatasetKernelReadDiagnostic {
  kind: "execution_history_dataset_kernel_read_diagnostic";
  datasetId: string;
  planId: string;
  status: string;
  recommendedAction: string;
  failedProofStep?: string;
  activeViewTransactionId?: string;
  ledgerTransactionId?: string;
}

export function platformDatasetKernelReadModelFromLogicRuns(options: {
  generatedAt: string;
  runs: LogicFunctionRunRecord[];
  projectId?: string;
  resourceId?: string;
  activeView?: PlatformDatasetKernelActiveView;
}): PlatformDatasetKernelActiveViewReadModel {
  const activeView = options.activeView ?? activeViewFromExecutionHistory({
    generatedAt: options.generatedAt,
    provider: "logic-run-history",
    projectId: options.projectId ?? firstDefined(options.runs, (run) => run.projectId),
    resourceId: options.resourceId ?? firstDefined(options.runs, (run) => run.resourceId),
    rowCount: options.runs.length,
    contentDigest: logicRunsContentDigest(options.runs),
    viewKind: "runs"
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("logic_run_history", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: lineageFromLogicRuns(options.runs, activeView.dataset)
  });
}

export function platformDatasetKernelReadModelFromLogicEvalRuns(options: {
  generatedAt: string;
  evalRuns: LogicEvalRunRecord[];
  projectId?: string;
  resourceId?: string;
  activeView?: PlatformDatasetKernelActiveView;
}): PlatformDatasetKernelActiveViewReadModel {
  const activeView = options.activeView ?? activeViewFromExecutionHistory({
    generatedAt: options.generatedAt,
    provider: "logic-run-history",
    projectId: options.projectId ?? firstDefined(options.evalRuns, (run) => run.projectId),
    resourceId: options.resourceId ?? firstDefined(options.evalRuns, (run) => run.resourceId),
    rowCount: options.evalRuns.length,
    contentDigest: logicEvalRunsContentDigest(options.evalRuns),
    viewKind: "eval-runs"
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("logic_run_history", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: lineageFromLogicEvalRuns(options.evalRuns, activeView.dataset)
  });
}

export function platformDatasetKernelReadModelFromLogicRunAndEvalHistory(options: {
  generatedAt: string;
  runs?: LogicFunctionRunRecord[];
  evalRuns?: LogicEvalRunRecord[];
  projectId?: string;
  resourceId?: string;
  activeView?: PlatformDatasetKernelActiveView;
}): PlatformDatasetKernelActiveViewReadModel {
  const runs = options.runs ?? [];
  const evalRuns = options.evalRuns ?? [];
  const activeView = options.activeView ?? activeViewFromExecutionHistory({
    generatedAt: options.generatedAt,
    provider: "logic-run-history",
    projectId: options.projectId
      ?? firstDefined(runs, (run) => run.projectId)
      ?? firstDefined(evalRuns, (run) => run.projectId),
    resourceId: options.resourceId
      ?? firstDefined(runs, (run) => run.resourceId)
      ?? firstDefined(evalRuns, (run) => run.resourceId),
    rowCount: runs.length + evalRuns.length,
    contentDigest: [
      logicRunsContentDigest(runs),
      logicEvalRunsContentDigest(evalRuns)
    ].join("|"),
    viewKind: "run-and-eval-history"
  });
  const runLineage = lineageFromLogicRuns(runs, activeView.dataset);
  const evalRunLineage = lineageFromLogicEvalRuns(evalRuns, activeView.dataset);
  return platformDatasetKernelActiveViewReadModelFromProvider("logic_run_history", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: mergeLineage(activeView.dataset, runLineage, evalRunLineage)
  });
}

export function platformDatasetKernelWriteProjectionFromLogicRun(
  run: LogicFunctionRunRecord,
  options: { generatedAt: string; rowCount?: number; contentDigest?: string }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromLogicRunHistory(run);
  const transactionId = `logic-run:${run.runId}`;
  const committedAt = run.completedAt ?? run.startedAt;
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromLogicRun(run);
  const rowEvent = logicRunRowEvent(run, dataset, transactionId, committedAt, schemaGovernance);
  const activeView = logicHistoryActiveView({
    dataset,
    generatedAt: options.generatedAt,
    transactionId,
    transactionCommittedAt: committedAt,
    rowCount: options.rowCount ?? 1,
    contentDigest: options.contentDigest ?? logicRunsContentDigest([run]),
    schemaDigest: schemaGovernance.schemaDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("logic_run_history", {
    transactionId,
    dataset,
    operation: "append",
    status: "committed",
    committedAt,
    createdAt: run.startedAt,
    actor: "system:logic_run_history",
    source: logicRunSourceRef(run),
    metrics: {
      rowCount: 1
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "logic_run_history",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents: [rowEvent],
    activeView,
    schemaGovernance,
    lineage: lineageFromLogicRuns([run], dataset)
  }));
}

export function platformDatasetKernelWriteProjectionFromLogicEvalRun(
  evalRun: LogicEvalRunRecord,
  options: { generatedAt: string; rowCount?: number; contentDigest?: string }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromLogicRunHistory(evalRun);
  const transactionId = `logic-eval-run:${evalRun.evalRunId}`;
  const committedAt = evalRun.completedAt ?? evalRun.startedAt;
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromLogicEvalRun(evalRun);
  const rowEvent = logicEvalRunRowEvent(evalRun, dataset, transactionId, committedAt, schemaGovernance);
  const activeView = logicHistoryActiveView({
    dataset,
    generatedAt: options.generatedAt,
    transactionId,
    transactionCommittedAt: committedAt,
    rowCount: options.rowCount ?? 1,
    contentDigest: options.contentDigest ?? logicEvalRunsContentDigest([evalRun]),
    schemaDigest: schemaGovernance.schemaDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("logic_run_history", {
    transactionId,
    dataset,
    operation: "append",
    status: "committed",
    committedAt,
    createdAt: evalRun.startedAt,
    actor: "system:logic_run_history",
    source: logicEvalRunSourceRef(evalRun),
    metrics: {
      rowCount: 1
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "logic_run_history",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents: [rowEvent],
    activeView,
    schemaGovernance,
    lineage: lineageFromLogicEvalRuns([evalRun], dataset)
  }));
}

export function platformDatasetKernelDatasetRefFromLogicRunHistory(options: {
  projectId?: string;
  resourceId?: string;
}): PlatformDatasetKernelDatasetRef {
  return datasetRefFromExecutionHistory({
    provider: "logic-run-history",
    projectId: options.projectId,
    resourceId: options.resourceId
  });
}

export function platformDatasetKernelLogicRunHistoryContentDigest(options: {
  runs?: LogicFunctionRunRecord[];
  evalRuns?: LogicEvalRunRecord[];
}): string {
  return [
    logicRunsContentDigest(options.runs ?? []),
    logicEvalRunsContentDigest(options.evalRuns ?? [])
  ].join("|");
}

export function platformDatasetKernelLogicRunHistoryContentDigestFromEntries(options: {
  runEntries: Iterable<string>;
  evalRunEntries: Iterable<string>;
}): string {
  const accumulator = createPlatformDatasetKernelLogicRunHistoryDigestAccumulator();
  for (const entry of options.runEntries) accumulator.addRunEntry(entry);
  for (const entry of options.evalRunEntries) accumulator.addEvalRunEntry(entry);
  return accumulator.contentDigest();
}

export interface PlatformDatasetKernelLogicRunHistoryDigestAccumulator {
  readonly runCount: number;
  readonly evalRunCount: number;
  addRunEntry(entry: string): void;
  addEvalRunEntry(entry: string): void;
  removeRunEntry(entry: string): void;
  removeEvalRunEntry(entry: string): void;
  contentDigest(): string;
}

export function createPlatformDatasetKernelLogicRunHistoryDigestAccumulator(
  initial?: {
    runs: PlatformDatasetKernelFixedCollectionDigestState;
    evalRuns: PlatformDatasetKernelFixedCollectionDigestState;
  }
): PlatformDatasetKernelLogicRunHistoryDigestAccumulator {
  const runs = createPlatformDatasetKernelFixedCollectionDigestAccumulator("logic-runs", initial?.runs);
  const evalRuns = createPlatformDatasetKernelFixedCollectionDigestAccumulator("logic-eval-runs", initial?.evalRuns);
  return {
    get runCount(): number {
      return runs.count;
    },
    get evalRunCount(): number {
      return evalRuns.count;
    },
    addRunEntry(entry: string): void {
      runs.add(entry);
    },
    addEvalRunEntry(entry: string): void {
      evalRuns.add(entry);
    },
    removeRunEntry(entry: string): void {
      runs.remove(entry);
    },
    removeEvalRunEntry(entry: string): void {
      evalRuns.remove(entry);
    },
    contentDigest(): string {
      return [
        logicHistoryCollectionState("logic-runs", runs),
        logicHistoryCollectionState("logic-eval-runs", evalRuns)
      ].join("|");
    }
  };
}

export function createPlatformDatasetKernelLogicRunHistoryDigestAccumulatorFromContentDigest(
  contentDigest: string
): PlatformDatasetKernelLogicRunHistoryDigestAccumulator | null {
  const [runs, evalRuns, extra] = contentDigest.split("|");
  if (!runs || !evalRuns || extra !== undefined) return null;
  const runState = parseLogicHistoryCollectionState("logic-runs", runs);
  const evalRunState = parseLogicHistoryCollectionState("logic-eval-runs", evalRuns);
  if (!runState || !evalRunState) return null;
  return createPlatformDatasetKernelLogicRunHistoryDigestAccumulator({
    runs: runState,
    evalRuns: evalRunState
  });
}

function logicHistoryCollectionState(
  prefix: string,
  accumulator: PlatformDatasetKernelFixedCollectionDigestAccumulator
): string {
  const state = accumulator.state();
  if (state.count === 0) return `${prefix}:empty`;
  return [
    prefix === "logic-runs" ? "lr" : "le",
    "m1",
    state.count.toString(16),
    state.xor,
    state.sum,
    state.sumSquares
  ].join(":");
}

function parseLogicHistoryCollectionState(
  prefix: string,
  encoded: string
): PlatformDatasetKernelFixedCollectionDigestState | null {
  if (encoded === `${prefix}:empty`) {
    return { count: 0, xor: "0".repeat(32), sum: "0".repeat(32), sumSquares: "0".repeat(32) };
  }
  const [actualPrefix, algorithm, countHex, xor, sum, sumSquares, extra] = encoded.split(":");
  const prefixCode = prefix === "logic-runs" ? "lr" : "le";
  if (actualPrefix !== prefixCode || algorithm !== "m1" || extra !== undefined) return null;
  if (!countHex || !/^[0-9a-f]+$/.test(countHex) || !xor || !sum || !sumSquares) return null;
  const count = Number.parseInt(countHex, 16);
  if (!Number.isSafeInteger(count) || count < 0) return null;
  try {
    createPlatformDatasetKernelFixedCollectionDigestAccumulator(prefix, { count, xor, sum, sumSquares });
  } catch {
    return null;
  }
  return { count, xor, sum, sumSquares };
}

export function platformDatasetKernelLogicRunContentDigestEntry(
  run: LogicFunctionRunRecord
): string {
  return [
    run.runId,
    run.functionId,
    run.status,
    run.startedAt,
    run.completedAt ?? "",
    run.blocks.length,
    run.trace.length,
    run.problems.length
  ].join(":");
}

export function platformDatasetKernelLogicEvalRunContentDigestEntry(
  run: LogicEvalRunRecord
): string {
  return [
    run.evalRunId,
    run.suiteId,
    run.functionId,
    run.status,
    run.startedAt,
    run.completedAt ?? "",
    run.summary.total,
    run.summary.passed,
    run.summary.failed,
    run.summary.blocked
  ].join(":");
}

export function platformDatasetKernelSchemaGovernanceFromLogicRun(
  run: LogicFunctionRunRecord
): PlatformDatasetKernelSchemaGovernance {
  return schemaGovernanceFromExecutionHistory({
    dataset: platformDatasetKernelDatasetRefFromLogicRunHistory(run),
    schemaKind: "function-run",
    schemaVersion: "logic-run-history.function-run.v1",
    fieldFingerprint: EXECUTION_HISTORY_SCHEMA_FIELDS["function-run"].join(","),
    evidence: [
      `logic-run-schema:${run.runId}`,
      `logic-function:${run.functionId}`
    ]
  });
}

export function platformDatasetKernelSchemaGovernanceFromLogicEvalRun(
  evalRun: LogicEvalRunRecord
): PlatformDatasetKernelSchemaGovernance {
  return schemaGovernanceFromExecutionHistory({
    dataset: platformDatasetKernelDatasetRefFromLogicRunHistory(evalRun),
    schemaKind: "eval-run",
    schemaVersion: "logic-run-history.eval-run.v1",
    fieldFingerprint: EXECUTION_HISTORY_SCHEMA_FIELDS["eval-run"].join(","),
    evidence: [
      `logic-eval-run-schema:${evalRun.evalRunId}`,
      `logic-eval-suite:${evalRun.suiteId}`,
      `logic-function:${evalRun.functionId}`
    ]
  });
}

export function platformDatasetKernelReadModelFromAgentRuns(options: {
  generatedAt: string;
  runs: Array<PlatformAgentRunRecord | PlatformAgentRunResponse>;
  agentId?: string;
  projectId?: string;
  resourceId?: string;
  activeView?: PlatformDatasetKernelActiveView;
}): PlatformDatasetKernelActiveViewReadModel {
  const agentId = options.agentId ?? firstDefined(options.runs, (run) => run.agentId);
  const activeView = options.activeView ?? activeViewFromExecutionHistory({
    generatedAt: options.generatedAt,
    provider: "agent-run-history",
    keyPrefix: agentId,
    projectId: options.projectId ?? firstDefined(options.runs, (run) => run.projectId),
    resourceId: options.resourceId ?? firstDefined(options.runs, (run) => run.resourceId),
    rowCount: options.runs.length,
    contentDigest: agentRunsContentDigest(options.runs),
    viewKind: "runs"
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("agent_run_history", {
    generatedAt: options.generatedAt,
    dataset: activeView.dataset,
    activeView,
    lineage: lineageFromAgentRuns(options.runs, activeView.dataset)
  });
}

export function platformDatasetKernelWriteProjectionFromAgentRun(
  run: PlatformAgentRunRecord | PlatformAgentRunResponse,
  options: {
    generatedAt: string;
    rowCount?: number;
    contentDigest?: string;
    transactionId?: string;
    operation?: "append" | "update";
  }
): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset = platformDatasetKernelDatasetRefFromAgentRunHistory(run);
  const transactionId = options.transactionId ?? `agent-run:${run.runId}`;
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromAgentRun(run);
  const rowEvent = agentRunRowEvent(run, dataset, transactionId, schemaGovernance);
  const activeView = agentHistoryActiveView({
    dataset,
    generatedAt: options.generatedAt,
    transactionId,
    transactionCommittedAt: run.generatedAt,
    rowCount: options.rowCount ?? 1,
    contentDigest: options.contentDigest ?? agentRunsContentDigest([run]),
    schemaDigest: schemaGovernance.schemaDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("agent_run_history", {
    transactionId,
    dataset,
    operation: options.operation ?? "append",
    status: "committed",
    committedAt: run.generatedAt,
    createdAt: run.generatedAt,
    actor: "system:agent_run_history",
    source: agentRunSourceRef(run),
    metrics: {
      rowCount: 1
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "agent_run_history",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents: [rowEvent],
    activeView,
    schemaGovernance,
    lineage: lineageFromAgentRuns([run], dataset)
  }));
}

export function platformDatasetKernelDatasetRefFromAgentRunHistory(options: {
  agentId?: string;
  projectId?: string;
  resourceId?: string;
}): PlatformDatasetKernelDatasetRef {
  return datasetRefFromExecutionHistory({
    provider: "agent-run-history",
    keyPrefix: options.agentId,
    projectId: options.projectId,
    resourceId: options.resourceId
  });
}

export function platformDatasetKernelAgentRunHistoryContentDigest(
  runs: Array<PlatformAgentRunRecord | PlatformAgentRunResponse>
): string {
  return agentRunsContentDigest(runs);
}

export function platformDatasetKernelSchemaGovernanceFromAgentRun(
  run: PlatformAgentRunRecord | PlatformAgentRunResponse
): PlatformDatasetKernelSchemaGovernance {
  return schemaGovernanceFromExecutionHistory({
    dataset: platformDatasetKernelDatasetRefFromAgentRunHistory(run),
    schemaKind: "agent-run",
    schemaVersion: "agent-run-history.agent-run.v1",
    fieldFingerprint: EXECUTION_HISTORY_SCHEMA_FIELDS["agent-run"].join(","),
    evidence: [
      `agent-run-schema:${run.runId}`,
      `agent:${run.agentId}`,
      `agent-resource:${run.resourceType}:${run.resourceId}`
    ]
  });
}

type ExecutionHistorySchemaKind = "function-run" | "eval-run" | "agent-run";

const EXECUTION_HISTORY_SCHEMA_FIELDS: Record<ExecutionHistorySchemaKind, string[]> = {
  "function-run": [
    "recordType",
    "runId",
    "functionId",
    "status",
    "mode",
    "startedAt",
    "completedAt",
    "blockCount",
    "traceCount",
    "problemCount",
    "proposalRequired"
  ],
  "eval-run": [
    "recordType",
    "evalRunId",
    "suiteId",
    "functionId",
    "status",
    "mode",
    "dryRun",
    "startedAt",
    "completedAt",
    "total",
    "passed",
    "failed",
    "blocked"
  ],
  "agent-run": [
    "recordType",
    "runId",
    "agentId",
    "projectId",
    "resourceId",
    "resourceType",
    "status",
    "generatedAt",
    "toolCallCount",
    "traceEventCount",
    "validationOk",
    "llmUsed",
    "llmModel",
    "feedbackRating",
    "feedbackCreatedAt"
  ]
};

function schemaGovernanceFromExecutionHistory(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  schemaKind: ExecutionHistorySchemaKind;
  schemaVersion: string;
  fieldFingerprint: string;
  evidence: string[];
}): PlatformDatasetKernelSchemaGovernance {
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: [
      "execution-history",
      options.dataset.datasetId,
      options.schemaKind,
      options.fieldFingerprint
    ].join(":"),
    schemaVersion: options.schemaVersion,
    fieldFingerprint: options.fieldFingerprint,
    reviewState: "execution_history_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `execution-history-schema:${options.schemaKind}`,
      ...options.evidence
    ]
  });
}

function activeViewFromExecutionHistory(options: {
  generatedAt: string;
  provider: "logic-run-history" | "agent-run-history";
  keyPrefix?: string;
  projectId?: string;
  resourceId?: string;
  rowCount: number;
  contentDigest: string;
  viewKind: string;
}): PlatformDatasetKernelActiveView {
  const dataset = datasetRefFromExecutionHistory(options);
  return platformDatasetKernelActiveView({
    dataset,
    viewId: `${options.provider}:${options.viewKind}:${dataset.datasetId}`,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    generatedAt: options.generatedAt
  });
}

function logicHistoryActiveView(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  generatedAt: string;
  transactionId: string;
  transactionCommittedAt: string;
  rowCount: number;
  contentDigest: string;
  schemaDigest?: string;
}): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset: options.dataset,
    viewId: `logic-run-history:active-view:${options.dataset.datasetId}`,
    transactionId: options.transactionId,
    transactionCommittedAt: options.transactionCommittedAt,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    ...(options.schemaDigest ? { schemaDigest: options.schemaDigest } : {}),
    generatedAt: options.generatedAt
  });
}

function agentHistoryActiveView(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  generatedAt: string;
  transactionId: string;
  transactionCommittedAt: string;
  rowCount: number;
  contentDigest: string;
  schemaDigest?: string;
}): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset: options.dataset,
    viewId: `agent-run-history:active-view:${options.dataset.datasetId}`,
    transactionId: options.transactionId,
    transactionCommittedAt: options.transactionCommittedAt,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    ...(options.schemaDigest ? { schemaDigest: options.schemaDigest } : {}),
    generatedAt: options.generatedAt
  });
}

function datasetRefFromExecutionHistory(options: {
  provider: "logic-run-history" | "agent-run-history";
  keyPrefix?: string;
  projectId?: string;
  resourceId?: string;
}): PlatformDatasetKernelDatasetRef {
  const scope = [
    options.keyPrefix,
    options.projectId,
    options.resourceId
  ].filter((value): value is string => Boolean(value)).join(":") || "global";
  return {
    datasetId: `${options.provider}:${scope}`,
    ...(options.projectId ? { projectId: options.projectId } : {}),
    ...(options.resourceId ? { resourceId: options.resourceId } : {}),
    resourceType: options.provider
  };
}

function lineageFromLogicRuns(
  runs: LogicFunctionRunRecord[],
  dataset: PlatformDatasetKernelDatasetRef
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: runs.length ? [runs.length === 1 ? logicRunSourceRef(runs[0]!) : {
      provider: "logic_run_history" as const,
      sourceId: dataset.datasetId,
      sourceSystem: "logic.function.run"
    }] : [],
    evidence: runs.length ? [logicRunsContentDigest(runs)] : []
  });
}

function logicRunRowEvent(
  run: LogicFunctionRunRecord,
  dataset: PlatformDatasetKernelDatasetRef,
  transactionId: string,
  committedAt: string,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("logic_run_history", {
    eventId: `logic-run-history:${run.runId}`,
    rowId: `function-run:${run.runId}`,
    dataset,
    operation: "upsert",
    transactionId,
    sourcePrimaryKey: run.runId,
    contentDigest: logicRunsContentDigest([run]),
    payload: {
      recordType: "function-run",
      runId: run.runId,
      functionId: run.functionId,
      status: run.status,
      mode: run.mode,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      blockCount: run.blocks.length,
      traceCount: run.trace.length,
      problemCount: run.problems.length,
      proposalRequired: run.proposalRequired
    },
    committedAt,
    diagnostics: run.problems.map((problem) => problem.message),
    source: logicRunSourceRef(run),
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: lineageFromLogicRuns([run], dataset)
  });
}

function lineageFromLogicEvalRuns(
  evalRuns: LogicEvalRunRecord[],
  dataset: PlatformDatasetKernelDatasetRef
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: evalRuns.length ? [evalRuns.length === 1 ? logicEvalRunSourceRef(evalRuns[0]!) : {
      provider: "logic_run_history" as const,
      sourceId: dataset.datasetId,
      sourceSystem: "logic.eval.run"
    }] : [],
    evidence: evalRuns.length ? [logicEvalRunsContentDigest(evalRuns)] : []
  });
}

function logicEvalRunRowEvent(
  evalRun: LogicEvalRunRecord,
  dataset: PlatformDatasetKernelDatasetRef,
  transactionId: string,
  committedAt: string,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("logic_run_history", {
    eventId: `logic-run-history:${evalRun.evalRunId}`,
    rowId: `eval-run:${evalRun.evalRunId}`,
    dataset,
    operation: "upsert",
    transactionId,
    sourcePrimaryKey: evalRun.evalRunId,
    contentDigest: logicEvalRunsContentDigest([evalRun]),
    payload: {
      recordType: "eval-run",
      evalRunId: evalRun.evalRunId,
      suiteId: evalRun.suiteId,
      functionId: evalRun.functionId,
      status: evalRun.status,
      mode: evalRun.mode,
      dryRun: evalRun.dryRun,
      startedAt: evalRun.startedAt,
      completedAt: evalRun.completedAt,
      total: evalRun.summary.total,
      passed: evalRun.summary.passed,
      failed: evalRun.summary.failed,
      blocked: evalRun.summary.blocked
    },
    committedAt,
    diagnostics: evalRun.problems.map((problem) => problem.message),
    source: logicEvalRunSourceRef(evalRun),
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: lineageFromLogicEvalRuns([evalRun], dataset)
  });
}

function logicRunSourceRef(run: LogicFunctionRunRecord): PlatformDatasetKernelSourceRef {
  return {
    provider: "logic_run_history",
    sourceId: run.functionId,
    sourceSystem: "logic.function.run",
    runId: run.runId
  };
}

function logicEvalRunSourceRef(evalRun: LogicEvalRunRecord): PlatformDatasetKernelSourceRef {
  return {
    provider: "logic_run_history",
    sourceId: evalRun.suiteId,
    sourceSystem: "logic.eval.run",
    runId: evalRun.evalRunId
  };
}

function lineageFromAgentRuns(
  runs: Array<PlatformAgentRunRecord | PlatformAgentRunResponse>,
  dataset: PlatformDatasetKernelDatasetRef
): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: runs.length ? [runs.length === 1 ? agentRunSourceRef(runs[0]!) : {
      provider: "agent_run_history" as const,
      sourceId: dataset.datasetId,
      sourceSystem: "agent.run"
    }] : [],
    evidence: runs.length ? [agentRunsContentDigest(runs)] : []
  });
}

function agentRunRowEvent(
  run: PlatformAgentRunRecord | PlatformAgentRunResponse,
  dataset: PlatformDatasetKernelDatasetRef,
  transactionId: string,
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("agent_run_history", {
    eventId: `agent-run-history:${run.runId}`,
    rowId: `agent-run:${run.runId}`,
    dataset,
    operation: "upsert",
    transactionId,
    sourcePrimaryKey: run.runId,
    contentDigest: agentRunsContentDigest([run]),
    payload: {
      recordType: "agent-run",
      runId: run.runId,
      agentId: run.agentId,
      projectId: run.projectId,
      resourceId: run.resourceId,
      resourceType: run.resourceType,
      status: run.status,
      generatedAt: run.generatedAt,
      toolCallCount: run.toolCalls.length,
      traceEventCount: run.trace.length,
      validationOk: run.validation.ok,
      llmUsed: run.llm.used,
      llmModel: run.llm.model,
      ...(run.feedback ? {
        feedbackRating: run.feedback.rating,
        feedbackCreatedAt: run.feedback.createdAt
      } : {})
    },
    committedAt: run.generatedAt,
    diagnostics: run.validation.issues.map((issue) => issue.message),
    source: agentRunSourceRef(run),
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: lineageFromAgentRuns([run], dataset)
  });
}

function agentRunSourceRef(run: PlatformAgentRunRecord | PlatformAgentRunResponse): PlatformDatasetKernelSourceRef {
  return {
    provider: "agent_run_history",
    sourceId: run.agentId,
    sourceSystem: "agent.run",
    runId: run.runId
  };
}

function mergeLineage(
  dataset: PlatformDatasetKernelDatasetRef,
  ...lineages: PlatformDatasetKernelLineageContract[]
): PlatformDatasetKernelLineageContract {
  const upstream: PlatformDatasetKernelSourceRef[] = [];
  const evidence: string[] = [];
  for (const lineage of lineages) {
    const source = lineage.upstream[0];
    if (source) upstream.push(source);
    const digest = lineage.evidence[0];
    if (digest) evidence.push(digest);
  }
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream,
    evidence
  });
}

function logicRunsContentDigest(runs: LogicFunctionRunRecord[]): string {
  const accumulator = createPlatformDatasetKernelLogicRunHistoryDigestAccumulator();
  for (const entry of logicRunDigestEntries(runs)) accumulator.addRunEntry(entry);
  return accumulator.contentDigest().split("|", 1)[0]!;
}

function* logicRunDigestEntries(runs: LogicFunctionRunRecord[]): Generator<string> {
  for (const run of runs) yield platformDatasetKernelLogicRunContentDigestEntry(run);
}

function logicEvalRunsContentDigest(evalRuns: LogicEvalRunRecord[]): string {
  const accumulator = createPlatformDatasetKernelLogicRunHistoryDigestAccumulator();
  for (const entry of logicEvalRunDigestEntries(evalRuns)) accumulator.addEvalRunEntry(entry);
  return accumulator.contentDigest().split("|")[1]!;
}

function* logicEvalRunDigestEntries(evalRuns: LogicEvalRunRecord[]): Generator<string> {
  for (const run of evalRuns) yield platformDatasetKernelLogicEvalRunContentDigestEntry(run);
}

function agentRunsContentDigest(runs: Array<PlatformAgentRunRecord | PlatformAgentRunResponse>): string {
  if (!runs.length) return "agent-runs:empty";
  return platformDatasetKernelFixedCollectionDigest("agent-runs", agentRunDigestEntries(runs));
}

function* agentRunDigestEntries(
  runs: Array<PlatformAgentRunRecord | PlatformAgentRunResponse>
): Generator<unknown> {
  for (const run of runs) {
    yield [
      run.runId,
      run.agentId,
      run.status,
      run.generatedAt,
      run.toolCalls.length,
      run.trace.length,
      run.validation.ok ? "valid" : "invalid",
      run.feedback?.rating ?? "",
      run.feedback?.createdAt ?? ""
    ];
  }
}

function firstDefined<T>(values: Iterable<T>, select: (value: T) => string | undefined): string | undefined {
  for (const value of values) {
    const selected = select(value);
    if (selected) return selected;
  }
  return undefined;
}
