import type { TownRunOutcome, TownRunOutcomeStep } from "./townRunOutcome";
import type { TownRunTimelineSummary } from "./townRunTimeline";
import type { TownBranchHistoryEntry, TownDecisionSignal } from "./townSimulationTypes";

export type TownRunRoadmapStageState = "active" | "done" | "pending" | "watch";

export interface TownRunRoadmapStage {
  readonly detail: string;
  readonly id: string;
  readonly label: string;
  readonly metric: string;
  readonly state: TownRunRoadmapStageState;
}

export interface TownRunRoadmap {
  readonly detail: string;
  readonly label: string;
  readonly stages: readonly TownRunRoadmapStage[];
  readonly stageSummary: string;
  readonly tone: "good" | "info" | "warn";
}

export interface TownRunRoadmapInput {
  readonly history: readonly TownBranchHistoryEntry[];
  readonly outcome: Pick<TownRunOutcome, "detail" | "phase" | "tone">;
  readonly outcomeStep: Pick<TownRunOutcomeStep, "intent" | "isExecutable" | "label">;
  readonly timeline: Pick<TownRunTimelineSummary, "commandCoverageLabel" | "improvedRuns" | "runs" | "status" | "summary" | "untracedAutopilotRuns" | "unreviewedRepairedCommandTraces">;
}

export function buildTownRunRoadmap(input: TownRunRoadmapInput): TownRunRoadmap {
  const auditOpenItems = input.timeline.untracedAutopilotRuns + input.timeline.unreviewedRepairedCommandTraces;
  const stages: TownRunRoadmapStage[] = [
    {
      detail: input.timeline.runs > 0 ? input.timeline.summary : "No executed branch has been recorded yet.",
      id: "bootstrap",
      label: "Bootstrap",
      metric: `${input.timeline.runs} run${input.timeline.runs === 1 ? "" : "s"}`,
      state: input.timeline.runs > 0 ? "done" : "active"
    },
    {
      detail: input.timeline.commandCoverageLabel,
      id: "evidence",
      label: "Execution evidence",
      metric: input.timeline.commandCoverageLabel,
      state: evidenceState(input.timeline)
    },
    {
      detail: auditOpenItems > 0
        ? `${input.timeline.untracedAutopilotRuns} evidence repair / ${input.timeline.unreviewedRepairedCommandTraces} provenance review`
        : "Evidence repair and provenance review queues are clear.",
      id: "audit",
      label: "Audit queue",
      metric: `${auditOpenItems} open`,
      state: auditOpenItems > 0 ? "active" : input.timeline.runs > 0 ? "done" : "pending"
    },
    {
      detail: input.outcome.detail,
      id: "next",
      label: "Next step",
      metric: input.outcomeStep.label,
      state: nextStepState(input)
    }
  ];

  return {
    detail: roadmapDetail(input, auditOpenItems),
    label: roadmapLabel(input),
    stages,
    stageSummary: summarizeTownRunRoadmapStages(stages),
    tone: roadmapTone(input, auditOpenItems)
  };
}

export function summarizeTownRunRoadmapStages(stages: readonly Pick<TownRunRoadmapStage, "state">[]): string {
  const done = stages.filter((stage) => stage.state === "done").length;
  const active = stages.filter((stage) => stage.state === "active").length;
  const watch = stages.filter((stage) => stage.state === "watch").length;
  const pending = stages.filter((stage) => stage.state === "pending").length;
  return `${done} done / ${active} active / ${watch} watch / ${pending} pending`;
}

export function townRunRoadmapSignal(roadmap: Pick<TownRunRoadmap, "stageSummary" | "tone">): TownDecisionSignal {
  return {
    label: "Roadmap",
    tone: roadmap.tone === "info" ? "neutral" : roadmap.tone,
    value: roadmap.stageSummary
  };
}

function evidenceState(timeline: TownRunRoadmapInput["timeline"]): TownRunRoadmapStageState {
  if (timeline.runs === 0) return "pending";
  if (timeline.untracedAutopilotRuns > 0) return "watch";
  return "done";
}

function nextStepState(input: TownRunRoadmapInput): TownRunRoadmapStageState {
  if (!input.outcomeStep.isExecutable) return "watch";
  if (input.outcome.phase === "compare") return "active";
  if (input.outcome.phase === "audit" || input.outcome.phase === "trace") return "watch";
  return input.timeline.runs > 0 ? "active" : "pending";
}

function roadmapDetail(input: TownRunRoadmapInput, auditOpenItems: number): string {
  if (input.timeline.runs === 0) return "Start the first branch before timeline replay can mature.";
  if (auditOpenItems > 0) return "Drain evidence gaps before scaling the automated run.";
  if (input.outcome.phase === "trace") return "Complete derivable trace signals before scaling the automated run.";
  if (input.outcome.phase === "manual") return `Run manual intervention before scaling automation: ${input.outcomeStep.label}.`;
  if (input.outcome.phase === "compare") return "Branch evidence is mature enough to compare before scaling.";
  return `Timeline is ${input.timeline.status}; next ${input.outcomeStep.intent}: ${input.outcomeStep.label}.`;
}

function roadmapLabel(input: TownRunRoadmapInput): string {
  if (input.timeline.runs === 0) return "Roadmap bootstrap";
  if (input.outcome.phase === "audit") return "Roadmap audit";
  if (input.outcome.phase === "compare") return "Roadmap compare";
  if (input.outcome.phase === "hold") return "Roadmap hold";
  if (input.outcome.phase === "manual") return "Roadmap intervention";
  if (input.outcome.phase === "trace") return "Roadmap trace";
  return "Roadmap continue";
}

function roadmapTone(input: TownRunRoadmapInput, auditOpenItems: number): TownRunRoadmap["tone"] {
  if (auditOpenItems > 0 || input.outcome.tone === "warn") return "warn";
  if (input.outcome.phase === "compare") return "good";
  return "info";
}
