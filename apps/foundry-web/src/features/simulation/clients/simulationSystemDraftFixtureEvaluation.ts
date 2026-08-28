import type { ScopedSimulationUrl } from "./simulationClientUrl";
import type {
  SimulationMinimalClosedLoopSurface
} from "./simulationMinimalClosedLoopClient";
import {
  buildSimulationMinimalClosedLoopDraftFromSystemDraft,
  simulationSystemDraftIssues
} from "./simulationSystemDraftAdapter";
import type { SimulationMinimalClosedLoopReport } from "./simulationMinimalClosedLoopReport";
import { buildSimulationMinimalClosedLoopPreviewReportFromDraft } from "./simulationMinimalClosedLoopDraft";
import type { SimulationMinimalClosedLoopSummary } from "./simulationMinimalClosedLoopSummary";
import {
  runSimulationSystemDraftFixtureClosedLoop,
  type SimulationSystemDraftFixtureClosedLoopRun
} from "./simulationSystemDraftFixtureHarness";
import {
  simulationSystemDraftFixture,
  simulationSystemDraftFixtureKeys,
  type SimulationSystemDraftFixture,
  type SimulationSystemDraftFixtureKey
} from "./simulationSystemDraftFixtures";

export interface SimulationSystemDraftFixturePreviewEvaluation {
  adapterIssueCount: number;
  adapterIssues: string[];
  description: string;
  hasAsyncEvidenceReads: boolean;
  hasDerivedEvidenceReads: boolean;
  key: SimulationSystemDraftFixtureKey;
  mutatingStepCount: number;
  profile: string;
  readOnlyStepCount: number;
  requestIssueCount: number;
  requiredSurfaces: SimulationMinimalClosedLoopSurface[];
  scenarioId?: string;
  sourceSystemId: string;
  status: SimulationMinimalClosedLoopReport["status"];
  stepCount: number;
  workerWriteStepCount: number;
}

export interface SimulationSystemDraftFixtureClosedLoopEvaluation
  extends SimulationSystemDraftFixturePreviewEvaluation {
  closedLoopStopReason: SimulationSystemDraftFixtureClosedLoopRun["settled"]["run"]["stopReason"];
  finalDecisionAction: SimulationSystemDraftFixtureClosedLoopRun["settled"]["run"]["finalState"]["decision"]["action"];
  summary?: SimulationMinimalClosedLoopSummary;
  timeline: Array<"blocked" | "inspect_result" | "readiness" | "run">;
}

export interface SimulationSystemDraftFixtureEvaluationSet<TItem> {
  items: TItem[];
  totals: SimulationSystemDraftFixtureEvaluationTotals;
}

export interface SimulationSystemDraftFixtureEvaluationTotals {
  asyncFixtureCount: number;
  derivedEvidenceFixtureCount: number;
  fixtureCount: number;
  maxStepCount: number;
  mutatingStepCount: number;
  readOnlyStepCount: number;
  requestIssueCount: number;
  requiredSurfaces: SimulationMinimalClosedLoopSurface[];
  workerWriteFixtureCount: number;
  workerWriteStepCount: number;
}

export function evaluateSimulationSystemDraftFixturePreview(
  key: SimulationSystemDraftFixtureKey
): SimulationSystemDraftFixturePreviewEvaluation {
  return previewEvaluationFromFixture(simulationSystemDraftFixture(key));
}

export function evaluateSimulationSystemDraftFixturePreviews(
  keys: SimulationSystemDraftFixtureKey[] = simulationSystemDraftFixtureKeys()
): SimulationSystemDraftFixtureEvaluationSet<SimulationSystemDraftFixturePreviewEvaluation> {
  return evaluationSet(keys.map(evaluateSimulationSystemDraftFixturePreview));
}

export async function evaluateSimulationSystemDraftFixtureClosedLoop(
  key: SimulationSystemDraftFixtureKey,
  options: {
    maxSteps?: number;
    scopedSimulationUrl?: ScopedSimulationUrl;
  } = {}
): Promise<SimulationSystemDraftFixtureClosedLoopEvaluation> {
  const run = await runSimulationSystemDraftFixtureClosedLoop(key, options);
  return {
    ...previewEvaluationFromFixture(run.fixture),
    closedLoopStopReason: run.settled.run.stopReason,
    finalDecisionAction: run.settled.run.finalState.decision.action,
    summary: run.summary,
    timeline: run.settled.viewModel.timeline.map((item) => item.executionKind)
  };
}

export async function evaluateSimulationSystemDraftFixtureClosedLoops(
  keys: SimulationSystemDraftFixtureKey[] = simulationSystemDraftFixtureKeys(),
  options: {
    maxSteps?: number;
    scopedSimulationUrl?: ScopedSimulationUrl;
  } = {}
): Promise<SimulationSystemDraftFixtureEvaluationSet<SimulationSystemDraftFixtureClosedLoopEvaluation>> {
  const items: SimulationSystemDraftFixtureClosedLoopEvaluation[] = [];
  for (const key of keys) {
    items.push(await evaluateSimulationSystemDraftFixtureClosedLoop(key, options));
  }
  return evaluationSet(items);
}

function previewEvaluationFromFixture(
  fixture: SimulationSystemDraftFixture
): SimulationSystemDraftFixturePreviewEvaluation {
  const draft = buildSimulationMinimalClosedLoopDraftFromSystemDraft(fixture.draft);
  const report = buildSimulationMinimalClosedLoopPreviewReportFromDraft(draft);
  const adapterIssues = simulationSystemDraftIssues(fixture.draft);
  return {
    adapterIssueCount: adapterIssues.length,
    adapterIssues,
    description: fixture.description,
    hasAsyncEvidenceReads: report.hasAsyncEvidenceReads,
    hasDerivedEvidenceReads: report.hasDerivedEvidenceReads,
    key: fixture.key,
    mutatingStepCount: report.preview.mutatingStepCount,
    profile: fixture.profile,
    readOnlyStepCount: report.preview.readOnlyStepCount,
    requestIssueCount: report.preview.requestIssues.length,
    requiredSurfaces: report.preview.requiredSurfaces,
    scenarioId: draft.scenario.scenarioId,
    sourceSystemId: fixture.draft.source.systemId,
    status: report.status,
    stepCount: report.preview.stepCount,
    workerWriteStepCount: workerWriteStepCount(report)
  };
}

function evaluationSet<TItem extends SimulationSystemDraftFixturePreviewEvaluation>(
  items: TItem[]
): SimulationSystemDraftFixtureEvaluationSet<TItem> {
  return {
    items,
    totals: {
      asyncFixtureCount: items.filter((item) => item.hasAsyncEvidenceReads).length,
      derivedEvidenceFixtureCount: items.filter((item) => item.hasDerivedEvidenceReads).length,
      fixtureCount: items.length,
      maxStepCount: Math.max(0, ...items.map((item) => item.stepCount)),
      mutatingStepCount: sum(items, "mutatingStepCount"),
      readOnlyStepCount: sum(items, "readOnlyStepCount"),
      requestIssueCount: sum(items, "requestIssueCount"),
      requiredSurfaces: uniqueSurfaces(items.flatMap((item) => item.requiredSurfaces)),
      workerWriteFixtureCount: items.filter((item) => item.workerWriteStepCount > 0).length,
      workerWriteStepCount: sum(items, "workerWriteStepCount")
    }
  };
}

function sum<TItem extends SimulationSystemDraftFixturePreviewEvaluation>(
  items: TItem[],
  key: "mutatingStepCount" | "readOnlyStepCount" | "requestIssueCount" | "workerWriteStepCount"
): number {
  return items.reduce((total, item) => total + item[key], 0);
}

function workerWriteStepCount(report: SimulationMinimalClosedLoopReport): number {
  return report.preview.plan.filter((step) =>
    step.id === "enqueue_worker_job"
    || step.id === "claim_worker_job"
    || step.id === "submit_worker_callback"
  ).length;
}

function uniqueSurfaces(
  surfaces: SimulationMinimalClosedLoopSurface[]
): SimulationMinimalClosedLoopSurface[] {
  const ordered: SimulationMinimalClosedLoopSurface[] = [
    "runtime",
    "store",
    "rollups",
    "spatial",
    "proposal_evidence",
    "workers",
    "replay_evidence"
  ];
  return ordered.filter((surface) => surfaces.includes(surface));
}
