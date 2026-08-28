import {
  loadSimulationMinimalClosedLoopReadiness,
  runSimulationMinimalClosedLoop,
  type SimulationMinimalClosedLoopRequest,
  type SimulationMinimalClosedLoopReadinessResult,
  type SimulationMinimalClosedLoopResult
} from "./simulationMinimalClosedLoopClient";
import type { ScopedSimulationUrl } from "./simulationClientUrl";
import {
  decideSimulationMinimalClosedLoopNextAction,
  type SimulationMinimalClosedLoopDecision
} from "./simulationMinimalClosedLoopDecision";
import {
  buildSimulationMinimalClosedLoopRequestFromDraft,
  type SimulationMinimalClosedLoopDraft
} from "./simulationMinimalClosedLoopDraft";
import {
  buildSimulationMinimalClosedLoopReadinessReport,
  buildSimulationMinimalClosedLoopResultReport,
  type SimulationMinimalClosedLoopReport
} from "./simulationMinimalClosedLoopReport";
import {
  summarizeSimulationMinimalClosedLoop,
  type SimulationMinimalClosedLoopSummary
} from "./simulationMinimalClosedLoopSummary";

export interface SimulationMinimalClosedLoopWorkflowResult {
  decision: SimulationMinimalClosedLoopDecision;
  report: SimulationMinimalClosedLoopReport;
  result: SimulationMinimalClosedLoopResult;
  summary: SimulationMinimalClosedLoopSummary;
}

export interface SimulationMinimalClosedLoopReadinessWorkflowResult {
  decision: SimulationMinimalClosedLoopDecision;
  readinessResult: SimulationMinimalClosedLoopReadinessResult;
  report: SimulationMinimalClosedLoopReport;
}

export async function loadSimulationMinimalClosedLoopReadinessWorkflow(
  request: SimulationMinimalClosedLoopRequest
): Promise<SimulationMinimalClosedLoopReadinessWorkflowResult> {
  const readinessResult = await loadSimulationMinimalClosedLoopReadiness(request);
  const report = buildSimulationMinimalClosedLoopReadinessReport(readinessResult);
  return {
    decision: decideSimulationMinimalClosedLoopNextAction(report),
    readinessResult,
    report
  };
}

export function loadSimulationMinimalClosedLoopReadinessWorkflowFromDraft(
  draft: SimulationMinimalClosedLoopDraft
): Promise<SimulationMinimalClosedLoopReadinessWorkflowResult> {
  return loadSimulationMinimalClosedLoopReadinessWorkflow(
    buildSimulationMinimalClosedLoopRequestFromDraft(draft)
  );
}

export async function runAndSummarizeSimulationMinimalClosedLoop(
  scopedSimulationUrl: ScopedSimulationUrl,
  request: SimulationMinimalClosedLoopRequest
): Promise<SimulationMinimalClosedLoopWorkflowResult> {
  const result = await runSimulationMinimalClosedLoop(scopedSimulationUrl, request);
  const summary = summarizeSimulationMinimalClosedLoop(result);
  const report = buildSimulationMinimalClosedLoopResultReport(result);
  return {
    decision: decideSimulationMinimalClosedLoopNextAction(report),
    report,
    result,
    summary
  };
}

export function runAndSummarizeSimulationMinimalClosedLoopFromDraft(
  scopedSimulationUrl: ScopedSimulationUrl,
  draft: SimulationMinimalClosedLoopDraft
): Promise<SimulationMinimalClosedLoopWorkflowResult> {
  return runAndSummarizeSimulationMinimalClosedLoop(
    scopedSimulationUrl,
    buildSimulationMinimalClosedLoopRequestFromDraft(draft)
  );
}
