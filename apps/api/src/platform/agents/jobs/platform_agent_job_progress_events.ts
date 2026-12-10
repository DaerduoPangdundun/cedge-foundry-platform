import { randomUUID } from "node:crypto";
import type {
  PlatformAgentHarnessCase,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobProgress
} from "#shared/agents";
import { stringValue } from "../models/platform_agent_model.js";

export function appendProgressEvent(
  progress: PlatformAgentJobProgress,
  event: Omit<NonNullable<PlatformAgentJobProgress["events"]>[number], "eventId">
): PlatformAgentJobProgress {
  const events = [
    ...(progress.events ?? []),
    {
      eventId: randomUUID(),
      ...event
    }
  ].slice(-100);
  return {
    ...progress,
    events
  };
}

export function progressWithCounts(progress: PlatformAgentJobProgress): PlatformAgentJobProgress {
  return {
    ...progress,
    totalSteps: progress.steps.length,
    completedSteps: progress.steps.filter((step) => step.status === "completed").length,
    failedSteps: progress.steps.filter((step) => step.status === "failed").length
  };
}

function harnessCaseStepId(testCase: PlatformAgentHarnessCase): string {
  return `harness-case:${stringValue(testCase.caseId, "case")}`;
}

export function initialHarnessSuiteJobProgress(
  suite: PlatformAgentHarnessSuiteRecord,
  updatedAt: string
): PlatformAgentJobProgress {
  return progressWithCounts(appendProgressEvent({
    stage: "queued",
    message: "Queued harness suite job.",
    updatedAt,
    totalSteps: suite.cases.length,
    completedSteps: 0,
    failedSteps: 0,
    steps: suite.cases.map((testCase, index) => ({
      stepId: harnessCaseStepId(testCase),
      kind: "harness_case",
      status: "pending",
      label: testCase.title ?? stringValue(testCase.caseId, `Case ${index + 1}`),
      caseId: testCase.caseId,
      index,
      total: suite.cases.length
    }))
  }, {
    createdAt: updatedAt,
    stage: "queued",
    message: "Queued harness suite job."
  }));
}

export function ensureHarnessSuiteJobProgress(
  progress: PlatformAgentJobProgress | undefined,
  suite: PlatformAgentHarnessSuiteRecord,
  updatedAt: string
): PlatformAgentJobProgress {
  return progress ?? initialHarnessSuiteJobProgress(suite, updatedAt);
}

export function updateHarnessSuiteProgressStage(
  progress: PlatformAgentJobProgress,
  stage: PlatformAgentJobProgress["stage"],
  message: string,
  updatedAt: string
): PlatformAgentJobProgress {
  return progressWithCounts(appendProgressEvent({
    ...progress,
    stage,
    message,
    updatedAt
  }, {
    createdAt: updatedAt,
    stage,
    message
  }));
}

export function updateHarnessSuiteCaseProgress(
  progress: PlatformAgentJobProgress,
  testCase: PlatformAgentHarnessCase,
  status: PlatformAgentJobProgress["steps"][number]["status"],
  message: string,
  updatedAt: string
): PlatformAgentJobProgress {
  const stepId = harnessCaseStepId(testCase);
  const currentStep = progress.steps.find((step) => step.stepId === stepId);
  const steps = progress.steps.map((step) => {
    if (step.stepId !== stepId) {
      return step;
    }
    return {
      ...step,
      status,
      message,
      ...(status === "running" && !step.startedAt ? { startedAt: updatedAt } : {}),
      ...(status === "completed" || status === "failed" || status === "canceled" ? { completedAt: updatedAt } : {})
    };
  });
  return progressWithCounts(appendProgressEvent({
    ...progress,
    stage: status === "running" ? "case_running" : "case_completed",
    message,
    updatedAt,
    currentStepId: status === "running" ? stepId : undefined,
    steps
  }, {
    createdAt: updatedAt,
    stage: status === "running" ? "case_running" : "case_completed",
    message,
    stepId,
    stepStatus: status,
    metadata: {
      caseId: testCase.caseId,
      index: currentStep?.index,
      total: currentStep?.total,
      status
    }
  }));
}

export function canceledHarnessSuiteProgress(
  progress: PlatformAgentJobProgress | undefined,
  canceledAt: string,
  reason: string
): PlatformAgentJobProgress | undefined {
  if (!progress) return undefined;
  return progressWithCounts(appendProgressEvent({
    ...progress,
    stage: "canceled",
    message: reason,
    updatedAt: canceledAt,
    currentStepId: undefined,
    steps: progress.steps.map((step) => step.status === "pending" || step.status === "running"
      ? {
        ...step,
        status: "canceled",
        completedAt: canceledAt,
        message: reason
      }
      : step)
  }, {
    createdAt: canceledAt,
    stage: "canceled",
    message: reason
  }));
}
