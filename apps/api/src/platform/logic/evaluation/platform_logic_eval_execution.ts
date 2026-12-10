import { randomUUID } from "node:crypto";
import type {
  LogicEvalCaseDefinition,
  LogicEvalCustomEvaluatorBinding,
  LogicEvalEvaluatorObjective,
  LogicEvalCaseRunRecord,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicEvalSuiteRunRequest,
  LogicExecutionMode,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicRunProblem
} from "#shared/logic";
import {
  evaluateLogicEvalMetric,
  logicEvalCaseProblems,
  summarizeLogicEvalCases
} from "./platform_logic_eval_run_model.js";
import { executeLogicRun, type LogicExecutionRuntime, validateLogicMode } from "../execution/platform_logic_execution.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { logicFunctionExecutionScope } from "../access/platform_logic_execution_scope.js";
import { defaultLogicText } from "../models/platform_logic_text_model.js";
import { durationBetween, nowIso } from "../models/platform_logic_time.js";
import { logicRunWithOntologyInputAudit } from "../support/platform_logic_ontology_input_audit.js";
import { createLogicEvalOntologyOverlay } from "./platform_logic_eval_ontology_overlay.js";
import { resolveLogicValueRef } from "../models/platform_logic_block_input_model.js";
import { logicRequestWithResolvedOntologyInputs } from "../models/platform_logic_ontology_inputs.js";
import { evaluateLogicBuiltInEvaluators } from "./platform_logic_eval_builtin_evaluators.js";

export async function simulateLogicEvalRun(
  suite: LogicEvalSuiteDefinition,
  definition: LogicFunctionDefinition,
  request: LogicEvalSuiteRunRequest,
  mode: LogicExecutionMode,
  runtime: LogicExecutionRuntime,
  executeFunction?: (
    request: Parameters<typeof executeLogicRun>[1],
    mode: LogicExecutionMode,
    runtime: LogicExecutionRuntime
  ) => Promise<LogicFunctionRunRecord>,
  prepareCaseRequest?: (
    request: Parameters<typeof executeLogicRun>[1],
    evalCase: LogicEvalCaseDefinition
  ) => Promise<Parameters<typeof executeLogicRun>[1]>,
  caseSources?: LogicEvalRunRecord["caseSources"],
  executeEvaluatorFunction?: (
    definition: LogicFunctionDefinition,
    request: Parameters<typeof executeLogicRun>[1],
    mode: LogicExecutionMode,
    runtime: LogicExecutionRuntime
  ) => Promise<LogicFunctionRunRecord>
): Promise<{ evalRun: LogicEvalRunRecord; functionRuns: LogicFunctionRunRecord[] }> {
  const availableCaseDefinitions = suite.caseDefinitions !== undefined
    ? suite.caseDefinitions.slice(0, 50)
    : generatedEvalCaseDefinitions(suite, definition);
  const caseDefinitions = selectedCaseDefinitions(availableCaseDefinitions, request.caseIds);
  const iterations = logicEvalRequestedIterations(request.iterations);
  const functionRuns: LogicFunctionRunRecord[] = [];
  const cases: LogicEvalCaseRunRecord[] = [];
  const workItems = caseDefinitions.flatMap((evalCase, index) => Array.from(
    { length: iterations },
    (_, iterationIndex) => ({ evalCase, index, iteration: iterationIndex + 1 })
  ));
  for (const { evalCase, index, iteration } of workItems) {
    const caseMode = evalCase.mode ?? mode;
    validateLogicMode(definition, caseMode);
    const unresolvedRunRequest = {
      functionId: definition.id,
      input: evalCase.input,
      mode: caseMode,
      actor: request.actor,
      credentialActor: request.credentialActor,
      dryRun: request.dryRun ?? true
    };
    const runRequest = prepareCaseRequest
      ? await prepareCaseRequest(unresolvedRunRequest, evalCase)
      : unresolvedRunRequest;
    const overlay = runtime.objects && definition.projectBinding?.projectId
      ? createLogicEvalOntologyOverlay({
          base: runtime.objects,
          functionsById: runtime.functionsById,
          access: runtime.objectAccess ?? {
            projectId: definition.projectBinding.projectId,
            scope: "project",
            principal: runtime.principal
          },
          projectId: definition.projectBinding.projectId
        })
      : undefined;
    const caseRuntime: LogicExecutionRuntime = overlay
      ? { ...runtime, objects: overlay.objects, evalOntologyOverlay: overlay }
      : runtime;
    const executedRun = executeFunction
      ? await executeFunction(runRequest, caseMode, caseRuntime)
      : await executeLogicRun(definition, runRequest, caseMode, caseRuntime);
    const overlaidRun = overlay ? await overlay.stageRun(executedRun) : executedRun;
    const run = logicRunWithOntologyInputAudit(overlaidRun, definition);
    functionRuns.push(run);
    const customEvaluation = await evaluateCustomEvaluatorFunctions(
      suite.customEvaluators ?? [],
      suite.metrics,
      definition,
      run,
      runRequest,
      evalCase,
      caseRuntime,
      executeEvaluatorFunction
    );
    const builtInEvaluation = evaluateLogicBuiltInEvaluators(
      suite.builtInEvaluators ?? [],
      suite.metrics,
      run,
      runRequest.input,
      evalCase
    );
    const customMetricIds = new Set(Object.keys(customEvaluation.values));
    const builtInMetricIds = new Set(Object.keys(builtInEvaluation.values));
    const metricValues: Record<string, boolean | number | null> = Object.fromEntries(suite.metrics.map((metric) => [
      metric,
      builtInMetricIds.has(metric)
        ? builtInEvaluation.values[metric] ?? null
        : customMetricIds.has(metric)
        ? customEvaluation.values[metric] ?? null
        : evaluateLogicEvalMetric(metric, suite, definition, run, evalCase)
    ]));
    const metricResults = Object.fromEntries(Object.entries(metricValues).map(([metric, actual]) => [
      metric,
      metricObjectivePassed(actual, suite.evaluatorObjectives?.[metric])
    ]));
    const evalProblems = [
      ...builtInEvaluation.problems,
      ...customEvaluation.problems,
      ...logicEvalCaseProblems(suite, definition, run, evalCase, metricResults)
    ];
    const passed = evalProblems.length === 0;
    const status = passed ? "passed" : run.status === "blocked" ? "blocked" : "failed";
    cases.push({
      caseId: evalCase.id || `${suite.id}.case-${index + 1}`,
      caseRunId: `${evalCase.id || `${suite.id}.case-${index + 1}`}:iteration-${iteration}`,
      iteration,
      title: defaultLogicText(evalCase.title, `${defaultLogicText(suite.title, suite.id)} case ${index + 1}`),
      ...(evalCase.expected ? { expected: structuredClone(evalCase.expected) } : {}),
      status,
      functionRunId: run.runId,
      metrics: metricResults,
      metricValues,
      durationMs: durationBetween(run.startedAt, run.completedAt ?? run.startedAt),
      problems: [...run.problems, ...evalProblems]
    });
  }

  const startedAt = functionRuns[0]?.startedAt ?? nowIso();
  const completedAt = functionRuns[functionRuns.length - 1]?.completedAt ?? startedAt;
  const summary = summarizeLogicEvalCases(cases, suite.metrics);
  const emptySuiteProblems = caseDefinitions.length ? [] : [{
    id: "eval.no-materialized-cases",
    severity: "error" as const,
    code: "logic_eval_no_materialized_cases",
    message: "Evaluation Suite did not materialize any authorized test cases."
  }];
  const status = emptySuiteProblems.length
    ? "blocked"
    : summary.blocked
    ? "blocked"
    : summary.failed
    ? "failing"
    : "passing";
  return {
    evalRun: {
      evalRunId: randomUUID(),
      suiteId: suite.id,
      functionId: definition.id,
      ...(definition.projectBinding ? {
        projectId: definition.projectBinding.projectId,
        resourceId: definition.projectBinding.resourceId
      } : {}),
      status,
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
      mode,
      dryRun: request.dryRun ?? true,
      ...(caseSources?.length ? { caseSources } : {}),
      cases,
      summary,
      problems: [...emptySuiteProblems, ...cases.flatMap((item) => item.problems)]
    },
    functionRuns
  };
}

async function evaluateCustomEvaluatorFunctions(
  bindings: LogicEvalCustomEvaluatorBinding[],
  selectedMetrics: string[],
  testedDefinition: LogicFunctionDefinition,
  testedRun: LogicFunctionRunRecord,
  testedRequest: Parameters<typeof executeLogicRun>[1],
  evalCase: LogicEvalCaseDefinition,
  runtime: LogicExecutionRuntime,
  executeEvaluatorFunction?: (
    definition: LogicFunctionDefinition,
    request: Parameters<typeof executeLogicRun>[1],
    mode: LogicExecutionMode,
    runtime: LogicExecutionRuntime
  ) => Promise<LogicFunctionRunRecord>
): Promise<{ values: Record<string, boolean | number | null>; problems: LogicRunProblem[] }> {
  const values: Record<string, boolean | number | null> = {};
  const problems: LogicRunProblem[] = [];
  for (const binding of bindings) {
    const selectedOutputs = Object.entries(binding.outputMappings).filter(([metric]) => selectedMetrics.includes(metric));
    if (!selectedOutputs.length) continue;
    const evaluator = runtime.functionsById.get(binding.functionId);
    const bindingProblem = evaluatorBindingProblem(binding, evaluator, testedDefinition);
    if (!evaluator || bindingProblem) {
      for (const [metric] of selectedOutputs) values[metric] = null;
      problems.push(customEvaluatorProblem(binding, bindingProblem ?? "Evaluator Function is unavailable."));
      continue;
    }
    const input = Object.fromEntries(Object.entries(binding.inputMappings).map(([inputId, mapping]) => [
      inputId,
      mapping.kind === "static"
        ? structuredClone(mapping.value)
        : resolveLogicValueRef(mapping.kind === "tested_input"
          ? testedRequest.input
          : mapping.kind === "tested_output"
            ? testedRun.outputs
            : evalCase.expected ?? {}, mapping.path)
    ]));
    const unresolvedRequest = {
      functionId: evaluator.id,
      input,
      mode: "read_only" as const,
      actor: testedRequest.actor,
      credentialActor: testedRequest.credentialActor,
      dryRun: true
    };
    try {
      const evaluatorRequest = await logicRequestWithResolvedOntologyInputs(
        evaluator,
        unresolvedRequest,
        runtime.objects,
        {
          tenant: runtime.tenant,
          principal: runtime.principal,
          objectAccess: runtime.objectAccess,
          projectCredential: runtime.projectCredential
        }
      );
      const evaluatorRuntime = { ...runtime, depth: 0, evalOntologyOverlay: undefined };
      const evaluatorRun = executeEvaluatorFunction
        ? await executeEvaluatorFunction(evaluator, evaluatorRequest, "read_only", evaluatorRuntime)
        : await executeLogicRun(evaluator, evaluatorRequest, "read_only", evaluatorRuntime);
      if (
        evaluatorRun.status !== "completed"
        || evaluatorRun.outputs.ontologyEditPlan !== undefined
        || evaluatorRun.audit.actionProposals > 0
      ) {
        for (const [metric] of selectedOutputs) values[metric] = null;
        problems.push(customEvaluatorProblem(
          binding,
          "Evaluator Function did not complete as a read-only Function.",
          { status: evaluatorRun.status, problems: evaluatorRun.problems }
        ));
        continue;
      }
      for (const [metric, mapping] of selectedOutputs) {
        const output = evaluatorRun.outputs[mapping.outputId];
        const value = mapping.path
          ? resolveLogicValueRef(recordOrEmpty(output), mapping.path)
          : output;
        if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) {
          values[metric] = value;
        } else {
          values[metric] = null;
          problems.push(customEvaluatorProblem(
            binding,
            `Evaluator metric ${metric} did not resolve to a Boolean or finite number.`,
            { metric, outputId: mapping.outputId, path: mapping.path }
          ));
        }
      }
    } catch (error) {
      for (const [metric] of selectedOutputs) values[metric] = null;
      problems.push(customEvaluatorProblem(
        binding,
        error instanceof Error ? error.message : String(error)
      ));
    }
  }
  return { values, problems };
}

function evaluatorBindingProblem(
  binding: LogicEvalCustomEvaluatorBinding,
  evaluator: LogicFunctionDefinition | undefined,
  testedDefinition: LogicFunctionDefinition
): string | null {
  if (!evaluator) return `Evaluator Function ${binding.functionId} is unavailable.`;
  if (evaluator.id === testedDefinition.id) return "The tested Function cannot evaluate itself.";
  if (
    !testedDefinition.projectBinding?.projectId
    || evaluator.projectBinding?.projectId !== testedDefinition.projectBinding.projectId
  ) return "Evaluator Function is outside the tested Function project.";
  if (logicFunctionExecutionScope(evaluator) !== logicFunctionExecutionScope(testedDefinition)) {
    return "Evaluator Function does not use the tested Function execution scope.";
  }
  if (!evaluator.execution.allowedModes.includes("read_only") || evaluator.actionBindings.length) {
    return "Evaluator Function must be read-only and have no Action bindings.";
  }
  return null;
}

function customEvaluatorProblem(
  binding: LogicEvalCustomEvaluatorBinding,
  message: string,
  details?: unknown
): LogicRunProblem {
  return {
    id: `${binding.id}.custom-evaluator-failed`,
    severity: "error",
    code: "logic_eval_custom_evaluator_failed",
    message,
    audience: "operator",
    details: { bindingId: binding.id, functionId: binding.functionId, ...(recordOrEmpty(details)) }
  };
}

function metricObjectivePassed(
  actual: boolean | number | null,
  objective: LogicEvalEvaluatorObjective | undefined
): boolean {
  if (!objective) return actual === true;
  if (objective.kind === "boolean") return typeof actual === "boolean" && actual === objective.expected;
  if (typeof actual !== "number" || !Number.isFinite(actual)) return false;
  if (objective.operator === "equal") return Math.abs(actual - objective.target) <= (objective.tolerance ?? 0);
  if (objective.operator === "greater_than") return actual > objective.target;
  if (objective.operator === "greater_than_or_equal") return actual >= objective.target;
  if (objective.operator === "less_than") return actual < objective.target;
  return actual <= objective.target;
}

function recordOrEmpty(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function selectedCaseDefinitions(
  available: LogicEvalCaseDefinition[],
  requestedCaseIds: string[] | undefined
): LogicEvalCaseDefinition[] {
  if (requestedCaseIds === undefined) return available;
  if (!Array.isArray(requestedCaseIds) || !requestedCaseIds.length) {
    throw new LogicServiceError("logic eval caseIds must be a non-empty array", 400);
  }
  const ids = [...new Set(requestedCaseIds.map((value) => typeof value === "string" ? value.trim() : ""))];
  if (ids.some((id) => !id)) throw new LogicServiceError("logic eval caseIds must contain non-empty strings", 400);
  const availableById = new Map(available.map((evalCase) => [evalCase.id, evalCase]));
  const missing = ids.filter((id) => !availableById.has(id));
  if (missing.length) throw new LogicServiceError(`logic eval cases not found: ${missing.join(", ")}`, 404);
  return ids.map((id) => availableById.get(id)!);
}

export function logicEvalRequestedIterations(value: number | undefined): number {
  const iterations = value ?? 1;
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 10) {
    throw new LogicServiceError("logic eval iterations must be an integer from 1 to 10", 400);
  }
  return iterations;
}

export function generatedEvalCaseDefinitions(
  suite: LogicEvalSuiteDefinition,
  definition: LogicFunctionDefinition
): LogicEvalCaseDefinition[] {
  const caseCount = Math.max(1, Math.min(Math.floor(suite.cases || 1), 50));
  return Array.from({ length: caseCount }, (_, index) => ({
    id: `${suite.id}.case-${index + 1}`,
    title: `${defaultLogicText(suite.title, suite.id)} case ${index + 1}`,
    input: {},
    expectedStatus: "completed",
    requiredOutputKeys: definition.outputs.map((output) => output.id)
  }));
}
