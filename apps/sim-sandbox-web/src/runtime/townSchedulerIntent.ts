import type { TownAutopilotExecutionCommand, TownAutopilotExecutionReadiness } from "./townAutopilotDecision";
import type { TownManualActionId } from "./townManualAction";
import type { TownRunAutomationGate, TownRunNextActionAvailability, TownRunReadinessCheckId, TownRunStatus, TownRunStatusActionIntent } from "./townRunStatus";
import type { TownDecisionSignal } from "./townSimulationTypes";

export type TownSchedulerIntentKind =
  | "advance"
  | "bootstrap"
  | "compare"
  | "complete_trace"
  | "execute"
  | "manual_action"
  | "review"
  | "standby"
  | "wait";

export interface TownSchedulerIntent {
  readonly actionId?: string;
  readonly checkId?: TownRunReadinessCheckId;
  readonly detail: string;
  readonly isExecutable: boolean;
  readonly kind: TownSchedulerIntentKind;
  readonly label: string;
  readonly manualActionId?: TownManualActionId;
  readonly source: "autopilot" | "primary_action" | "run_status" | "standby";
  readonly tone: "blocked" | "ready" | "standby" | "waiting";
}

export interface TownSchedulerIntentInput {
  readonly automationGate: Pick<TownRunAutomationGate, "detail" | "isOpen" | "label" | "tone">;
  readonly autopilotCommand: Pick<TownAutopilotExecutionCommand, "actionId" | "detail" | "isExecutable" | "label">;
  readonly autopilotReadiness: Pick<TownAutopilotExecutionReadiness, "detail" | "isExecutable" | "label" | "tone">;
  readonly primaryAction?: Pick<TownRunNextActionAvailability, "checkId" | "detail" | "intent" | "isEnabled" | "label" | "manualActionId">;
  readonly status: Pick<TownRunStatus, "actionIntent" | "detail" | "isActionable" | "title" | "tone">;
}

export function townSchedulerIntent(input: TownSchedulerIntentInput): TownSchedulerIntent {
  if (input.primaryAction) {
    return intentFromPrimaryAction(input.primaryAction);
  }
  if (input.automationGate.isOpen && input.autopilotCommand.isExecutable) {
    return {
      actionId: input.autopilotCommand.actionId,
      detail: input.autopilotCommand.detail,
      isExecutable: true,
      kind: "execute",
      label: input.autopilotCommand.label,
      source: "autopilot",
      tone: "ready"
    };
  }
  if (input.automationGate.isOpen && !input.autopilotReadiness.isExecutable) {
    return {
      detail: input.autopilotReadiness.detail,
      isExecutable: false,
      kind: input.autopilotReadiness.tone === "blocked" ? "review" : "wait",
      label: input.autopilotReadiness.label,
      source: "autopilot",
      tone: input.autopilotReadiness.tone === "blocked" ? "blocked" : "waiting"
    };
  }
  if (input.status.isActionable) {
    return {
      detail: input.status.detail,
      isExecutable: true,
      kind: input.status.actionIntent,
      label: input.status.title,
      source: "run_status",
      tone: input.status.tone === "ready" ? "ready" : input.status.tone === "blocked" || input.status.tone === "warn" ? "blocked" : "standby"
    };
  }
  return {
    detail: input.automationGate.detail,
    isExecutable: false,
    kind: "standby",
    label: input.automationGate.label,
    source: "standby",
    tone: input.automationGate.tone === "ready" ? "ready" : input.automationGate.tone === "blocked" ? "blocked" : "standby"
  };
}

export function townSchedulerIntentSignal(intent: Pick<TownSchedulerIntent, "kind" | "label" | "source" | "tone">): TownDecisionSignal {
  return {
    label: "Scheduler",
    tone: intent.tone === "ready" ? "good" : intent.tone === "blocked" ? "warn" : "neutral",
    value: `${intent.kind}:${intent.source}:${intent.label}`
  };
}

function intentFromPrimaryAction(action: Pick<TownRunNextActionAvailability, "checkId" | "detail" | "intent" | "isEnabled" | "label" | "manualActionId">): TownSchedulerIntent {
  return {
    checkId: action.checkId,
    detail: action.detail,
    isExecutable: action.isEnabled,
    kind: action.intent as TownRunStatusActionIntent,
    label: action.label,
    manualActionId: action.manualActionId,
    source: "primary_action",
    tone: action.isEnabled
      ? action.intent === "wait" ? "waiting" : "ready"
      : "blocked"
  };
}
