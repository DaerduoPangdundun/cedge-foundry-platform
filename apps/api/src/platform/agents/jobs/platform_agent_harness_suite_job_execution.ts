import type {
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessRunRequest,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobExecutionResponse,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord
} from "#shared/agents";
import type {
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters
} from "../platform_agent_contract.js";
import type { PlatformAgentHarnessExecutionHooks } from "../harness/platform_agent_harness_execution.js";
import {
  ensureHarnessSuiteJobProgress,
  updateHarnessSuiteCaseProgress,
  updateHarnessSuiteProgressStage
} from "./platform_agent_job_progress_model.js";
import {
  finalizeAgentJobAttemptHistory
} from "./platform_agent_job_attempts.js";
import {
  AgentJobCanceledError
} from "./platform_agent_job_execution_errors.js";
import {
  nowIso,
  stringValue
} from "../models/platform_agent_model.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";

interface ExecuteClaimedHarnessSuiteJobDependencies {
  claimed: PlatformAgentJobRecord;
  claimedWithAttempt: PlatformAgentJobRecord;
  resolvedWorkerId: string;
  context?: PlatformAgentOperationContext;
  loadClaimedJob: () => Promise<PlatformAgentJobRecord | null>;
  saveJob: (job: PlatformAgentJobRecord) => Promise<PlatformAgentJobRecord>;
  loadHarnessSuiteRecord: (
    suiteId: string,
    filters?: PlatformAgentProjectResourceFilters
  ) => Promise<PlatformAgentHarnessSuiteRecord | null>;
  executeAgentHarness: (
    agentId: string,
    request: PlatformAgentHarnessRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: PlatformAgentHarnessExecutionHooks
  ) => Promise<PlatformAgentHarnessRunRecord>;
  recordScheduledJobResult: (
    job: PlatformAgentJobRecord,
    completedAt: string,
    harnessRun?: PlatformAgentHarnessRunRecord
  ) => Promise<void>;
  finish: (
    job: PlatformAgentJobRecord,
    status: PlatformAgentJobExecutionResponse["status"],
    harnessRun?: PlatformAgentHarnessRunRecord
  ) => Promise<PlatformAgentJobExecutionResponse>;
  finishCanceledJob: (job: PlatformAgentJobRecord) => Promise<PlatformAgentJobExecutionResponse>;
  failClaimedJob: (message: string, retryable: boolean) => Promise<PlatformAgentJobExecutionResponse>;
}

export async function executeClaimedHarnessSuiteJob({
  claimed,
  claimedWithAttempt,
  resolvedWorkerId,
  context,
  loadClaimedJob,
  saveJob,
  loadHarnessSuiteRecord,
  executeAgentHarness,
  recordScheduledJobResult,
  finish,
  finishCanceledJob,
  failClaimedJob
}: ExecuteClaimedHarnessSuiteJobDependencies): Promise<PlatformAgentJobExecutionResponse> {
  if (!claimedWithAttempt.suiteId) {
    return failClaimedJob("unsupported agent job type", false);
  }
  const suite = await loadHarnessSuiteRecord(claimedWithAttempt.suiteId, {
    ...platformTenantScope(claimedWithAttempt),
    projectId: claimedWithAttempt.projectId,
    resourceId: claimedWithAttempt.resourceId,
    resourceType: claimedWithAttempt.resourceType
  });
  if (!suite || suite.agentId !== claimedWithAttempt.agentId || suite.status === "archived") {
    return failClaimedJob("agent harness suite not found in requested project scope", false);
  }
  const assertClaimedJobNotCanceled = async (): Promise<void> => {
    const current = await loadClaimedJob();
    if (current?.status === "canceled") {
      throw new AgentJobCanceledError(current);
    }
  };
  const saveClaimedJobProgress = async (
    update: (progress: PlatformAgentJobProgress, updatedAt: string) => PlatformAgentJobProgress
  ): Promise<PlatformAgentJobProgress> => {
    const current = await loadClaimedJob();
    if (current?.status === "canceled") {
      throw new AgentJobCanceledError(current);
    }
    const updatedAt = nowIso();
    const base = current ?? claimed;
    const progress = update(
      ensureHarnessSuiteJobProgress(base.progress, suite, updatedAt),
      updatedAt
    );
    await saveJob({
      ...base,
      updatedAt,
      updatedBy: resolvedWorkerId,
      progress
    });
    return progress;
  };
  try {
    await assertClaimedJobNotCanceled();
    await saveClaimedJobProgress((progress, updatedAt) =>
      updateHarnessSuiteProgressStage(progress, "running", "Running harness suite job.", updatedAt)
    );
    const harnessRun = await executeAgentHarness(claimedWithAttempt.agentId, {
      ...platformTenantScope(claimedWithAttempt),
      projectId: claimedWithAttempt.projectId,
      resourceId: claimedWithAttempt.resourceId,
      resourceType: claimedWithAttempt.resourceType,
      projectBinding: claimedWithAttempt.projectBinding,
      actor: claimedWithAttempt.request.actor,
      ...(claimedWithAttempt.request.runtimeBudget ? { runtimeBudget: claimedWithAttempt.request.runtimeBudget } : {}),
      ...(suite.aggregateExpect ? { aggregateExpect: suite.aggregateExpect } : {}),
      cases: suite.cases.map((testCase) => ({
        ...testCase,
        variables: {
          ...(claimedWithAttempt.request.variables ?? {}),
          ...(testCase.variables ?? {})
        }
      }))
    }, context, {
      runtimeProfileId: "headless_job",
      job: async () => await loadClaimedJob() ?? undefined,
      progress: async () => (await loadClaimedJob())?.progress,
      beforeCase: async (testCase) => {
        await saveClaimedJobProgress((progress, updatedAt) =>
          updateHarnessSuiteCaseProgress(
            progress,
            testCase,
            "running",
            `Running harness case ${stringValue(testCase.caseId, "case")}.`,
            updatedAt
          )
        );
      },
      afterCase: async (testCase, result) => {
        await saveClaimedJobProgress((progress, updatedAt) =>
          updateHarnessSuiteCaseProgress(
            progress,
            testCase,
            result.passed ? "completed" : "failed",
            result.passed
              ? `Harness case ${stringValue(testCase.caseId, "case")} passed.`
              : `Harness case ${stringValue(testCase.caseId, "case")} failed.`,
            updatedAt
          )
        );
      }
    });
    const current = await loadClaimedJob();
    if (current?.status === "canceled") {
      return finishCanceledJob(current);
    }
    const completedAt = nowIso();
    const completedBase = current ?? claimedWithAttempt;
    const completed: PlatformAgentJobRecord = finalizeAgentJobAttemptHistory({
      ...completedBase,
      status: "completed",
      updatedAt: completedAt,
      updatedBy: resolvedWorkerId,
      completedAt,
      harnessRunId: harnessRun.harnessRunId,
      workerId: undefined,
      leaseToken: undefined,
      leaseUntil: undefined,
      result: {
        harnessRunId: harnessRun.harnessRunId
      },
      progress: completedBase.progress
        ? updateHarnessSuiteProgressStage(
          completedBase.progress,
          "completed",
          harnessRun.status === "passed"
            ? "Harness suite job completed."
            : "Harness suite job completed with failed assertions.",
          completedAt
        )
        : undefined,
      error: undefined
    }, "completed", completedAt, { result: { harnessRunId: harnessRun.harnessRunId } });
    const saved = await saveJob(completed);
    await recordScheduledJobResult(saved, completedAt, harnessRun);
    return finish(saved, "completed", harnessRun);
  } catch (error) {
    if (error instanceof AgentJobCanceledError) {
      return finishCanceledJob(error.job);
    }
    return failClaimedJob(error instanceof Error ? error.message : String(error), true);
  }
}
