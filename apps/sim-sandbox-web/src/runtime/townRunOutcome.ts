import type { TownManualActionId } from "./townManualAction";
import type { TownSchedulerIntent } from "./townSchedulerIntent";
import type { TownRunTimelineSummary, TownTimelineAuditQueueSummary } from "./townRunTimeline";
import type { TownDecisionSignal, TownSimulationSnapshot } from "./townSimulationTypes";

export type TownRunOutcomePhase = "audit" | "bootstrap" | "compare" | "continue" | "hold" | "manual" | "trace";
export type TownRunOutcomeStepIntent = "bootstrap" | "compare" | "complete_trace" | "drain_audit" | "hold" | "manual_action" | "scheduler";

export interface TownRunOutcome {
  readonly detail: string;
  readonly label: string;
  readonly nextAction: string;
  readonly phase: TownRunOutcomePhase;
  readonly signal: TownDecisionSignal;
  readonly tone: "good" | "info" | "warn";
}

export interface TownRunOutcomeStep {
  readonly detail: string;
  readonly intent: TownRunOutcomeStepIntent;
  readonly isExecutable: boolean;
  readonly label: string;
  readonly manualActionId?: TownManualActionId;
  readonly tone: "disabled" | "ready" | "review";
}

export interface TownRunOutcomeInput {
  readonly auditQueue: Pick<TownTimelineAuditQueueSummary, "detail" | "openItems">;
  readonly schedulerIntent: Pick<TownSchedulerIntent, "detail" | "kind" | "label" | "manualActionId" | "tone">;
  readonly snapshot: Pick<TownSimulationSnapshot, "recommendations" | "tick">;
  readonly timeline: Pick<TownRunTimelineSummary, "improvedRuns" | "netStressDelta" | "runs" | "status" | "summary">;
}

export function summarizeTownRunOutcome(input: TownRunOutcomeInput): TownRunOutcome {
  if (input.timeline.runs === 0) {
    return outcome({
      detail: `${input.snapshot.recommendations.length} candidate action${input.snapshot.recommendations.length === 1 ? "" : "s"} ready at tick ${input.snapshot.tick}.`,
      label: "Outcome bootstrap",
      nextAction: "Run the first preview-backed branch.",
      phase: "bootstrap",
      tone: "info"
    });
  }
  if (input.auditQueue.openItems > 0) {
    return outcome({
      detail: input.auditQueue.detail,
      label: "Outcome audit",
      nextAction: "Drain audit evidence before automated execution resumes.",
      phase: "audit",
      tone: "warn"
    });
  }
  if (input.schedulerIntent.kind === "complete_trace") {
    return outcome({
      detail: input.schedulerIntent.detail,
      label: "Outcome trace",
      nextAction: input.schedulerIntent.label,
      phase: "trace",
      tone: input.schedulerIntent.tone === "blocked" ? "warn" : "info"
    });
  }
  if (input.schedulerIntent.kind === "manual_action") {
    return outcome({
      detail: input.schedulerIntent.detail,
      label: "Outcome intervention",
      nextAction: input.schedulerIntent.label,
      phase: "manual",
      tone: input.schedulerIntent.tone === "blocked" ? "warn" : "info"
    });
  }
  if (input.schedulerIntent.tone === "blocked" || input.schedulerIntent.kind === "review" || input.schedulerIntent.kind === "wait") {
    return outcome({
      detail: input.schedulerIntent.detail,
      label: "Outcome hold",
      nextAction: input.schedulerIntent.label,
      phase: "hold",
      tone: input.schedulerIntent.tone === "blocked" ? "warn" : "info"
    });
  }
  if (input.timeline.runs >= 2 && input.timeline.improvedRuns >= 2 && input.timeline.netStressDelta < 0) {
    return outcome({
      detail: input.timeline.summary,
      label: "Outcome compare",
      nextAction: "Compare the strongest branches before scaling the run.",
      phase: "compare",
      tone: "good"
    });
  }
  return outcome({
    detail: `${input.timeline.summary} Scheduler proposes ${input.schedulerIntent.kind}: ${input.schedulerIntent.label}.`,
    label: "Outcome continue",
    nextAction: input.schedulerIntent.label,
    phase: "continue",
    tone: input.timeline.status === "worsening" ? "warn" : "info"
  });
}

export function townRunOutcomeStep(
  outcome: Pick<TownRunOutcome, "detail" | "nextAction" | "phase" | "tone">,
  schedulerIntent: Pick<TownSchedulerIntent, "isExecutable" | "kind" | "label" | "manualActionId">
): TownRunOutcomeStep {
  if (outcome.phase === "bootstrap") {
    return {
      detail: outcome.detail,
      intent: "bootstrap",
      isExecutable: true,
      label: "Start run",
      tone: "ready"
    };
  }
  if (outcome.phase === "audit") {
    return {
      detail: outcome.detail,
      intent: "drain_audit",
      isExecutable: true,
      label: "Drain audit",
      tone: "review"
    };
  }
  if (outcome.phase === "compare") {
    return {
      detail: outcome.detail,
      intent: "compare",
      isExecutable: true,
      label: "Compare branches",
      tone: "ready"
    };
  }
  if (outcome.phase === "trace") {
    return {
      detail: outcome.detail,
      intent: "complete_trace",
      isExecutable: schedulerIntent.isExecutable,
      label: outcome.nextAction,
      tone: schedulerIntent.isExecutable ? "review" : "disabled"
    };
  }
  if (outcome.phase === "manual") {
    return {
      detail: outcome.detail,
      intent: "manual_action",
      isExecutable: schedulerIntent.isExecutable,
      label: outcome.nextAction,
      manualActionId: schedulerIntent.manualActionId,
      tone: schedulerIntent.isExecutable ? "ready" : "disabled"
    };
  }
  if (outcome.phase === "hold") {
    return {
      detail: outcome.detail,
      intent: "hold",
      isExecutable: schedulerIntent.isExecutable,
      label: outcome.nextAction,
      tone: schedulerIntent.isExecutable ? "review" : "disabled"
    };
  }
  return {
    detail: outcome.detail,
    intent: "scheduler",
    isExecutable: schedulerIntent.isExecutable,
    label: schedulerIntent.kind === "execute" ? schedulerIntent.label : outcome.nextAction,
    tone: schedulerIntent.isExecutable ? "ready" : "disabled"
  };
}

function outcome(input: Omit<TownRunOutcome, "signal">): TownRunOutcome {
  return {
    ...input,
    signal: {
      label: "Run outcome",
      tone: input.tone === "info" ? "neutral" : input.tone,
      value: input.phase
    }
  };
}
