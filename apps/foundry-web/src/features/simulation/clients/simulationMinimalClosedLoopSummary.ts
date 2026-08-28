import type { SimulationMinimalClosedLoopResult } from "./simulationMinimalClosedLoopClient";

export interface SimulationMinimalClosedLoopSummary {
  committedTickCount?: number;
  eventCount: number;
  lastCommittedTick?: number;
  ledgerAuthority?: "backend_ledger";
  metricCount: number;
  mutatingStepCount: number;
  objectStateCount: number;
  planStepCount: number;
  proposalEvidenceRefCount: number;
  readinessBlockerCount: number;
  readinessWarningCount: number;
  requestIssueCount: number;
  rollupPointCount: number;
  scenarioId: string;
  seriesPointCount?: number;
  spatialMemberCount: number;
  tickAuthority?: "backend_ledger";
  tickIndex: number;
  workerCallbackCommitCount: number;
  workerJobCount: number;
  workerResultCount: number;
  workerReplayAttemptCount: number;
  workerWriteStepCount: number;
}

export function summarizeSimulationMinimalClosedLoop(
  result: SimulationMinimalClosedLoopResult
): SimulationMinimalClosedLoopSummary {
  const ledger = result.tick.run?.ledger ?? result.run.run?.ledger;
  return {
    ...(ledger?.committedTicks !== undefined ? { committedTickCount: ledger.committedTicks } : {}),
    eventCount: result.events.items.length,
    ...(ledger?.lastCommittedTick !== undefined ? { lastCommittedTick: ledger.lastCommittedTick } : {}),
    ...(ledger?.authority ? { ledgerAuthority: ledger.authority } : {}),
    metricCount: result.metrics.items.length,
    mutatingStepCount: result.plan.filter((step) => step.mutatesLedger).length,
    objectStateCount: result.state.items.length,
    planStepCount: result.plan.length,
    proposalEvidenceRefCount: result.proposalEvidence
      ? result.proposalEvidence.evidence.eventIds.length
        + result.proposalEvidence.evidence.metricIds.length
        + result.proposalEvidence.evidence.objectStateRefs.length
      : 0,
    readinessBlockerCount: result.readiness.blockers.length,
    readinessWarningCount: result.readiness.warnings.length,
    requestIssueCount: result.readiness.requestIssues.length,
    rollupPointCount: result.rollup?.points.length ?? 0,
    scenarioId: result.scenario.scenario.scenarioId,
    ...(result.series ? { seriesPointCount: result.series.points.length } : {}),
    spatialMemberCount: result.spatialRegionMembership?.members.length ?? 0,
    ...(result.tick.authority ? { tickAuthority: result.tick.authority } : {}),
    tickIndex: result.tick.tick.tickIndex,
    workerCallbackCommitCount: workerCallbackCommitCount(result),
    workerJobCount: (result.workerJobs?.jobs.length ?? 0) + (result.workerJob?.job ? 1 : 0),
    workerReplayAttemptCount: workerReplayAttempts(result.workerOutputReplay?.outcome),
    workerResultCount: (result.workerJobResults?.results.length ?? 0)
      + (result.workerTickResults?.results.length ?? 0)
      + (result.workerResult?.result ? 1 : 0),
    workerWriteStepCount: result.plan.filter((step) =>
      step.id === "enqueue_worker_job"
      || step.id === "claim_worker_job"
      || step.id === "submit_worker_callback"
    ).length
  };
}

function workerCallbackCommitCount(result: SimulationMinimalClosedLoopResult): number {
  return result.workerCallback?.kind === "committed"
    || result.workerCallback?.kind === "recorded"
    || result.workerCallback?.kind === "replayed"
    ? 1
    : 0;
}

function workerReplayAttempts(outcome: unknown): number {
  if (!outcome || typeof outcome !== "object" || !("attempts" in outcome)) return 0;
  const attempts = (outcome as { attempts?: unknown }).attempts;
  return Array.isArray(attempts) ? attempts.length : 0;
}
