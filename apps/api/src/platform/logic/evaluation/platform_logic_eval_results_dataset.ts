import type {
  LogicEvalResultDatasetWriteReceipt,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRecord
} from "#shared/logic";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import { platformTenantScope, type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { LogicProjectExecutionCredential } from "../functions/platform_logic_function_execution_access.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { logicFunctionExecutionScope } from "../access/platform_logic_execution_scope.js";

const SERVICE_ID = "logic-eval-results-dataset" as const;
const SERVICE_REASON = "append project-scoped Logic Evaluation results" as const;

export async function appendLogicEvalResultsDataset(input: {
  suite: LogicEvalSuiteDefinition;
  definition: LogicFunctionDefinition;
  evalRun: LogicEvalRunRecord;
  functionRuns: LogicFunctionRunRecord[];
  experimentRuns?: Array<{ evalRun: LogicEvalRunRecord; functionRuns: LogicFunctionRunRecord[] }>;
  projects: PlatformProjectService | undefined;
  projectCredential: LogicProjectExecutionCredential | undefined;
  tenant: PlatformTenantScope;
  now?: Date;
}): Promise<LogicEvalResultDatasetWriteReceipt | undefined> {
  const binding = input.suite.resultDataset;
  if (!binding) return undefined;
  if (!input.projects?.getResource || !input.projects.appendResourceFiles) {
    throw new LogicServiceError("Logic Evaluation result Dataset service is unavailable", 503);
  }
  if (logicFunctionExecutionScope(input.definition) !== "project_scoped"
    || input.evalRun.executionScope !== "project_scoped"
    || input.evalRun.executionPrincipal?.kind !== "project") {
    throw new LogicServiceError("Logic Evaluation result Datasets require verified project-scoped execution", 409);
  }
  const credential = input.projectCredential;
  if (!credential
    || credential.kind !== "project_scope"
    || credential.projectId !== binding.projectId
    || credential.projectId !== input.definition.projectBinding?.projectId
    || credential.principalId !== input.evalRun.executionPrincipal.principalId) {
    throw new LogicServiceError("Logic Evaluation result Dataset requires a matching project runtime credential", 403);
  }
  const expiresAt = Date.parse(credential.expiresAt);
  const now = input.now ?? new Date();
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
    throw new LogicServiceError("Logic Evaluation project runtime credential has expired", 401);
  }
  if (!credential.importedResourceIds.includes(binding.resourceId)) {
    throw new LogicServiceError("Logic Evaluation result Dataset is not imported by the project runtime", 403);
  }
  const access = projectServiceAccessElevation(SERVICE_ID, SERVICE_REASON, {
    projectId: binding.projectId,
    resourceId: binding.resourceId,
    resourceType: "dataset"
  });
  const tenant = platformTenantScope(input.tenant);
  const governedAccess = { ...access, ...tenant };
  const resource = (await input.projects.getResource(binding.projectId, binding.resourceId, governedAccess)).resource;
  if (resource.projectId !== binding.projectId || resource.resourceType !== "dataset" || resource.status !== "active") {
    throw new LogicServiceError("Logic Evaluation result Dataset must remain an active same-project Dataset", 409);
  }

  const resultRuns = input.experimentRuns?.length
    ? input.experimentRuns
    : [{ evalRun: input.evalRun, functionRuns: input.functionRuns }];
  if (resultRuns.some(({ evalRun }) => (
    evalRun.projectId !== input.evalRun.projectId
    || evalRun.resourceId !== input.evalRun.resourceId
    || evalRun.executionScope !== input.evalRun.executionScope
    || evalRun.executionPrincipal?.principalId !== input.evalRun.executionPrincipal?.principalId
    || evalRun.experiment?.experimentId !== input.evalRun.experiment?.experimentId
  ))) {
    throw new LogicServiceError("Logic Evaluation experiment Dataset runs must share one governed execution scope", 409);
  }
  const rows = resultRuns.flatMap(({ evalRun, functionRuns }) => logicEvalResultRows(evalRun, functionRuns));
  const fileName = input.evalRun.experiment
    ? `logic-eval-experiment-${safeFilePart(input.evalRun.experiment.experimentId)}.jsonl`
    : `logic-eval-result-${safeFilePart(input.evalRun.evalRunId)}.jsonl`;
  let content: string;
  try {
    content = `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`;
  } catch {
    throw new LogicServiceError("Logic Evaluation results are not JSON serializable", 500);
  }
  const written = await input.projects.appendResourceFiles(binding.projectId, binding.resourceId, {
    ...governedAccess,
    files: [{
      fileName,
      mimeType: "application/x-ndjson; charset=utf-8",
      contentBase64: Buffer.from(content, "utf8").toString("base64")
    }]
  });
  const transactionId = written.activeView.transactionId?.trim();
  if (!transactionId) {
    throw new LogicServiceError("Logic Evaluation result Dataset write returned no committed transaction", 503);
  }
  return {
    ...binding,
    fileName,
    rowCount: rows.length,
    transactionId
  };
}

function logicEvalResultRows(
  evalRun: LogicEvalRunRecord,
  functionRuns: LogicFunctionRunRecord[]
): Record<string, unknown>[] {
  const runsById = new Map(functionRuns.map((run) => [run.runId, run]));
  const base = {
    schemaVersion: "1",
    evalRunId: evalRun.evalRunId,
    suiteId: evalRun.suiteId,
    functionId: evalRun.functionId,
    projectId: evalRun.projectId,
    evalStatus: evalRun.status,
    executionScope: evalRun.executionScope,
    executionPrincipal: evalRun.executionPrincipal,
    initiatingActor: evalRun.actor,
    mode: evalRun.mode,
    dryRun: evalRun.dryRun,
    experiment: evalRun.experiment,
    startedAt: evalRun.startedAt,
    completedAt: evalRun.completedAt,
    caseSources: evalRun.caseSources ?? (evalRun.caseSource ? [{
      sourceId: "legacy-object-set",
      ...evalRun.caseSource
    }] : undefined),
    evalProblems: evalRun.problems
  };
  if (!evalRun.cases.length) return [{ rowKind: "eval_run", ...base }];
  return evalRun.cases.map((evalCase) => {
    const run = runsById.get(evalCase.functionRunId);
    return {
      rowKind: "case_iteration",
      ...base,
      caseId: evalCase.caseId,
      caseRunId: evalCase.caseRunId,
      iteration: evalCase.iteration ?? 1,
      caseTitle: evalCase.title,
      expected: evalCase.expected,
      caseStatus: evalCase.status,
      functionRunId: evalCase.functionRunId,
      input: run?.input,
      output: run?.outputs,
      evaluatorValues: evalCase.metricValues,
      evaluatorResults: evalCase.metrics,
      durationMs: evalCase.durationMs,
      caseProblems: evalCase.problems,
      functionRunStatus: run?.status,
      functionRunProblems: run?.problems,
      functionRunAudit: run?.audit
    };
  });
}

function safeFilePart(value: string): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  if (!normalized) throw new LogicServiceError("Logic Evaluation run id is invalid for Dataset materialization", 500);
  return normalized.slice(0, 160);
}
