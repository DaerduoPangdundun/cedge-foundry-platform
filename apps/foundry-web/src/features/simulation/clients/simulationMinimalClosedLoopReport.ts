import {
  previewSimulationMinimalClosedLoop,
  type SimulationMinimalClosedLoopPreview
} from "./simulationMinimalClosedLoopPreview";
import {
  summarizeSimulationMinimalClosedLoop,
  type SimulationMinimalClosedLoopSummary
} from "./simulationMinimalClosedLoopSummary";
import type {
  SimulationMinimalClosedLoopReadiness,
  SimulationMinimalClosedLoopReadinessResult,
  SimulationMinimalClosedLoopRequest,
  SimulationMinimalClosedLoopResult,
  SimulationMinimalClosedLoopSurface
} from "./simulationMinimalClosedLoopClient";

export type SimulationMinimalClosedLoopReportStage = "preview" | "readiness" | "result";
export type SimulationMinimalClosedLoopReportStatus = "ready" | "blocked" | "completed";

export interface SimulationMinimalClosedLoopSurfaceReport {
  required: boolean;
  surface: SimulationMinimalClosedLoopSurface;
}

export interface SimulationMinimalClosedLoopReport {
  canMutate: boolean;
  hasAsyncEvidenceReads: boolean;
  hasDerivedEvidenceReads: boolean;
  preview: SimulationMinimalClosedLoopPreview;
  readiness?: SimulationMinimalClosedLoopReadiness;
  status: SimulationMinimalClosedLoopReportStatus;
  stage: SimulationMinimalClosedLoopReportStage;
  summary?: SimulationMinimalClosedLoopSummary;
  surfaces: SimulationMinimalClosedLoopSurfaceReport[];
}

export function buildSimulationMinimalClosedLoopPreviewReport(
  request: SimulationMinimalClosedLoopRequest
): SimulationMinimalClosedLoopReport {
  const preview = previewSimulationMinimalClosedLoop(request);
  return reportFromParts({
    preview,
    stage: "preview"
  });
}

export function buildSimulationMinimalClosedLoopReadinessReport(
  readinessResult: SimulationMinimalClosedLoopReadinessResult
): SimulationMinimalClosedLoopReport {
  const preview = previewFromReadiness(readinessResult);
  return reportFromParts({
    preview,
    readiness: readinessResult.readiness,
    stage: "readiness"
  });
}

export function buildSimulationMinimalClosedLoopResultReport(
  result: SimulationMinimalClosedLoopResult
): SimulationMinimalClosedLoopReport {
  const preview = previewFromResult(result);
  return reportFromParts({
    preview,
    readiness: result.readiness,
    stage: "result",
    summary: summarizeSimulationMinimalClosedLoop(result)
  });
}

function reportFromParts(input: {
  preview: SimulationMinimalClosedLoopPreview;
  readiness?: SimulationMinimalClosedLoopReadiness;
  stage: SimulationMinimalClosedLoopReportStage;
  summary?: SimulationMinimalClosedLoopSummary;
}): SimulationMinimalClosedLoopReport {
  const readiness = input.readiness;
  return {
    canMutate: (readiness?.canRun ?? !input.preview.hasRequestIssues) && input.preview.mutatingStepCount > 0,
    hasAsyncEvidenceReads: input.preview.requiredSurfaces.some((surface) =>
      surface === "workers" || surface === "replay_evidence"
    ),
    hasDerivedEvidenceReads: input.preview.includesDerivedEvidenceReads,
    preview: input.preview,
    readiness,
    status: input.stage === "result" ? "completed" : readinessStatus(input.preview, readiness),
    stage: input.stage,
    summary: input.summary,
    surfaces: allSurfaces().map((surface) => ({
      required: input.preview.requiredSurfaces.includes(surface),
      surface
    }))
  };
}

function readinessStatus(
  preview: SimulationMinimalClosedLoopPreview,
  readiness: SimulationMinimalClosedLoopReadiness | undefined
): SimulationMinimalClosedLoopReportStatus {
  if (readiness) return readiness.canRun ? "ready" : "blocked";
  return preview.hasRequestIssues ? "blocked" : "ready";
}

function previewFromReadiness(
  readinessResult: SimulationMinimalClosedLoopReadinessResult
): SimulationMinimalClosedLoopPreview {
  const mutatingStepCount = readinessResult.plan.filter((step) => step.mutatesLedger).length;
  return {
    hasRequestIssues: readinessResult.readiness.requestIssues.length > 0,
    includesDerivedEvidenceReads: readinessResult.readiness.requiredSurfaces.some((surface) =>
      surface === "rollups"
      || surface === "spatial"
      || surface === "proposal_evidence"
      || surface === "workers"
      || surface === "replay_evidence"
    ),
    mutatingStepCount,
    plan: readinessResult.plan,
    readOnlyStepCount: readinessResult.plan.length - mutatingStepCount,
    requestIssues: readinessResult.readiness.requestIssues,
    requiredSurfaces: readinessResult.readiness.requiredSurfaces,
    stepCount: readinessResult.plan.length
  };
}

function previewFromResult(result: SimulationMinimalClosedLoopResult): SimulationMinimalClosedLoopPreview {
  return previewFromReadiness({
    capabilities: result.capabilities,
    plan: result.plan,
    readiness: result.readiness
  });
}

function allSurfaces(): SimulationMinimalClosedLoopSurface[] {
  return [
    "runtime",
    "store",
    "rollups",
    "spatial",
    "proposal_evidence",
    "workers",
    "replay_evidence"
  ];
}
