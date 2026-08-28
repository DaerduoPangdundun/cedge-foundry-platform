import type { ScopedSimulationUrl } from "./simulationClientUrl";
import type { SimulationMinimalClosedLoopDraft } from "./simulationMinimalClosedLoopDraft";
import type { SimulationMinimalClosedLoopWorkerWrite } from "./simulationMinimalClosedLoopClient";
import type { SimulationMinimalClosedLoopSettledRun } from "./simulationMinimalClosedLoopRunner";
import { runSimulationMinimalClosedLoopDraftUntilSettled } from "./simulationMinimalClosedLoopRunner";
import type { SimulationMinimalClosedLoopSummary } from "./simulationMinimalClosedLoopSummary";
import {
  buildSimulationMinimalClosedLoopDraftFromSystemDraft
} from "./simulationSystemDraftAdapter";
import {
  simulationSystemDraftFixture,
  type SimulationSystemDraftFixture,
  type SimulationSystemDraftFixtureKey
} from "./simulationSystemDraftFixtures";

export interface SimulationSystemDraftFixtureClosedLoopRun {
  draft: SimulationMinimalClosedLoopDraft;
  fixture: SimulationSystemDraftFixture;
  settled: SimulationMinimalClosedLoopSettledRun;
  summary?: SimulationMinimalClosedLoopSummary;
}

export async function runSimulationSystemDraftFixtureClosedLoop(
  key: SimulationSystemDraftFixtureKey,
  options: {
    maxSteps?: number;
    scopedSimulationUrl?: ScopedSimulationUrl;
  } = {}
): Promise<SimulationSystemDraftFixtureClosedLoopRun> {
  const fixture = simulationSystemDraftFixture(key);
  const draft = buildSimulationMinimalClosedLoopDraftFromSystemDraft(fixture.draft);
  const settled = await runSimulationMinimalClosedLoopDraftUntilSettled(draft, options);
  return {
    draft,
    fixture,
    settled,
    summary: settled.run.finalState.workflow?.summary
  };
}

export function buildSimulationSystemDraftFixtureClosedLoopResponseBodies(
  key: SimulationSystemDraftFixtureKey
): unknown[] {
  const fixture = simulationSystemDraftFixture(key);
  const draft = buildSimulationMinimalClosedLoopDraftFromSystemDraft(fixture.draft);
  const scenarioId = draft.scenario.scenarioId ?? fixture.draft.source.draftId;
  const runId = draft.run?.runId ?? `run-${scenarioId}`;
  const tickIndex = draft.tick?.tickIndex ?? 1;
  return [
    capabilities(),
    capabilities(),
    scenarioResponse(scenarioId, draft.scenario.name),
    runResponse(runId, scenarioId),
    tickResponse(runId, tickIndex, draft),
    ...workerWriteResponses(runId, scenarioId, tickIndex, draft),
    eventsResponse(runId, draft),
    metricsResponse(runId, draft),
    stateResponse(runId, draft),
    ...derivedEvidenceResponses(runId, scenarioId, tickIndex, draft)
  ];
}

function derivedEvidenceResponses(
  runId: string,
  scenarioId: string,
  tickIndex: number,
  draft: SimulationMinimalClosedLoopDraft
): unknown[] {
  const responses: unknown[] = [];
  if (draft.evidence?.rollup) responses.push(rollupResponse(runId, draft));
  if (draft.evidence?.spatial) responses.push(spatialResponse(runId, tickIndex, draft));
  if (draft.evidence?.proposalEvidence) responses.push(proposalEvidenceResponse(runId, scenarioId, tickIndex, draft));
  if (draft.workerQuery?.jobs) responses.push(workerJobsResponse(runId, scenarioId, tickIndex));
  if (draft.workerQuery?.job) responses.push(workerJobResponse(runId, scenarioId, tickIndex, draft.workerQuery.job.jobId));
  if (draft.workerQuery?.jobResults) {
    responses.push(workerResultsResponse(runId, tickIndex, draft.workerQuery.jobResults.jobId));
  }
  if (draft.workerQuery?.tickResults) responses.push(workerResultsResponse(runId, tickIndex, "job-fixture"));
  if (draft.workerQuery?.result) responses.push(workerResultResponse(runId, tickIndex, draft.workerQuery.result.resultId));
  if (draft.workerQuery?.outputReplay) {
    responses.push(workerOutputReplayResponse(runId, draft.workerQuery.outputReplay.resultId));
  }
  return responses;
}

function workerWriteResponses(
  runId: string,
  scenarioId: string,
  tickIndex: number,
  draft: SimulationMinimalClosedLoopDraft
): unknown[] {
  const workerWrite = draft.workerWrite;
  if (!workerWrite) return [];
  const jobId = workerWriteJobId(workerWrite);
  const responses: unknown[] = [];
  if (workerWrite.enqueue) {
    responses.push({
      created: true,
      job: workerJob(runId, scenarioId, workerWrite.enqueue.tickIndex ?? tickIndex, jobId, "queued"),
      kind: "simulation_worker_job_enqueue"
    });
  }
  if (workerWrite.claim) {
    const claimTickIndex = normalizeFixtureTickIndex(workerWrite.claim.request?.tickIndex, tickIndex);
    responses.push({
      claimed: true,
      job: workerJob(runId, scenarioId, claimTickIndex, jobId, "leased"),
      kind: "simulation_worker_claim",
      leaseExpiresAt: "2026-06-26T00:01:00.000Z",
      leaseOwner: workerWrite.claim.headers?.leaseOwner ?? workerWrite.claim.request?.workerId ?? "fixture-worker",
      leaseToken: workerWrite.callback?.headers?.leaseToken ?? "fixture-lease-token"
    });
  }
  if (workerWrite.callback) {
    responses.push({
      decision: { kind: "ready_to_commit" },
      job: workerJob(runId, scenarioId, workerWrite.callback.tickIndex ?? tickIndex, jobId, "succeeded"),
      kind: "committed",
      result: workerResult(runId, workerWrite.callback.tickIndex ?? tickIndex, jobId, "result-fixture", "committed")
    });
  }
  return responses;
}

function normalizeFixtureTickIndex(value: number | string | undefined, fallback: number): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function capabilities() {
  return {
    adapters: {
      metricStore: "memory",
      persistence: "memory",
      proposalBridge: "none",
      ruleEngine: "none",
      snapshotMaterializer: "none",
      spatial: "none"
    },
    capabilityId: "core.simulation",
    generatedAt: "2026-06-26T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "none"
    },
    kind: "simulation_capabilities",
    limits: {
      defaultListLimit: 50,
      maxEventsPerRun: 1000,
      maxEventsPerTick: 100,
      maxListLimit: 1000,
      maxMetricsPerRun: 1000,
      maxMetricsPerTick: 100,
      maxObjectStatesPerRun: 1000,
      maxRunnerDiagnosticMessageLength: 1000,
      maxRunnerDiagnosticsPerTick: 20,
      maxRunsPerScenario: 20,
      maxStatePatchesPerTick: 100
    },
    ok: true,
    readiness: {
      migrations: readinessSignal("not_configured"),
      runtime: readinessSignal("ready"),
      schema: readinessSignal("not_configured"),
      store: readinessSignal("ready")
    },
    surfaces: {
      proposals: readinessSignal("ready"),
      replayEvidence: readinessSignal("ready"),
      rollups: readinessSignal("ready"),
      spatial: readinessSignal("ready"),
      workers: readinessSignal("ready")
    },
    warnings: []
  };
}

function scenarioResponse(scenarioId: string, name: string) {
  return {
    kind: "simulation_scenario",
    scenario: {
      name,
      scenarioId
    }
  };
}

function runResponse(runId: string, scenarioId: string) {
  return {
    kind: "simulation_run",
    run: {
      currentTick: 0,
      runId,
      scenarioId
    }
  };
}

function tickResponse(runId: string, tickIndex: number, draft: SimulationMinimalClosedLoopDraft) {
  return {
    authority: "backend_ledger",
    committed: true,
    events: draft.events ?? [],
    intents: [],
    kind: "simulation_tick",
    metrics: draft.metrics ?? [],
    run: {
      currentTick: tickIndex,
      runId
    },
    states: draft.statePatches ?? [],
    tick: {
      runId,
      tickIndex
    }
  };
}

function eventsResponse(runId: string, draft: SimulationMinimalClosedLoopDraft) {
  return {
    items: draft.events ?? [],
    kind: "simulation_events",
    page: { limit: 100, nextCursor: null },
    runId
  };
}

function metricsResponse(runId: string, draft: SimulationMinimalClosedLoopDraft) {
  return {
    items: draft.metrics ?? [],
    kind: "simulation_metrics",
    page: { limit: 100, nextCursor: null },
    runId
  };
}

function stateResponse(runId: string, draft: SimulationMinimalClosedLoopDraft) {
  return {
    items: draft.statePatches ?? [],
    kind: "simulation_state",
    page: { limit: 100, nextCursor: null },
    runId,
  };
}

function rollupResponse(runId: string, draft: SimulationMinimalClosedLoopDraft) {
  const query = draft.evidence?.rollup;
  return {
    aggregation: query?.aggregation ?? "sum",
    bucketSizeTicks: query?.bucketSizeTicks ?? 1,
    kind: "simulation_metric_rollup",
    metricKey: query?.metricKey ?? "fixture.metric",
    points: [{
      bucketEndTick: 1,
      bucketStartTick: 1,
      count: draft.metrics?.length ?? 0,
      scopeId: query?.scopeId,
      scopeType: query?.scopeType,
      value: draft.metrics?.[0]?.metricValue ?? 0
    }],
    runId,
    sourceLimit: 50,
    sourceMetricCount: draft.metrics?.length ?? 0,
    sourceTruncated: false
  };
}

function spatialResponse(runId: string, tickIndex: number, draft: SimulationMinimalClosedLoopDraft) {
  const spatial = draft.evidence?.spatial;
  const members = (draft.statePatches ?? []).map((patch) => ({
    objectId: patch.objectId,
    objectTypeId: patch.objectTypeId,
    regionId: spatial?.regionId ?? "region-fixture",
    tickIndex
  }));
  return {
    kind: "simulation_spatial_region_membership",
    limit: spatial?.query?.limit ?? 50,
    members,
    regionId: spatial?.regionId ?? "region-fixture",
    runId,
    sourceStateCount: members.length,
    sourceTruncated: false
  };
}

function proposalEvidenceResponse(
  runId: string,
  scenarioId: string,
  tickIndex: number,
  draft: SimulationMinimalClosedLoopDraft
) {
  return {
    evidence: {
      eventIds: (draft.events ?? []).map((event, index) => event.eventId ?? `event-${index + 1}`),
      generatedAt: "2026-06-26T00:00:00.000Z",
      metricIds: (draft.metrics ?? []).map((metric, index) => metric.metricId ?? `metric-${index + 1}`),
      objectStateRefs: (draft.statePatches ?? []).map((patch) => ({
        objectId: patch.objectId,
        objectTypeId: patch.objectTypeId,
        tickIndex
      })),
      runId,
      scenarioId
    },
    kind: "simulation_proposal_evidence",
    limit: draft.evidence?.proposalEvidence?.limit ?? 50,
    runId
  };
}

function workerJobsResponse(runId: string, scenarioId: string, tickIndex: number) {
  return {
    jobs: [workerJob(runId, scenarioId, tickIndex, "job-fixture", "succeeded")],
    kind: "simulation_worker_jobs",
    limit: 50,
    runId
  };
}

function workerJobResponse(runId: string, scenarioId: string, tickIndex: number, jobId: string) {
  return {
    job: workerJob(runId, scenarioId, tickIndex, jobId, "succeeded"),
    kind: "simulation_worker_job"
  };
}

function workerResultsResponse(runId: string, tickIndex: number, jobId: string) {
  return {
    jobId,
    kind: "simulation_worker_results",
    limit: 50,
    results: [workerResult(runId, tickIndex, jobId, "result-fixture", "committed")],
    runId,
    tickIndex
  };
}

function workerResultResponse(runId: string, tickIndex: number, resultId: string) {
  return {
    kind: "simulation_worker_result",
    result: workerResult(runId, tickIndex, "job-fixture", resultId, "committed")
  };
}

function workerOutputReplayResponse(runId: string, resultId: string) {
  return {
    kind: "simulation_worker_output_replay",
    outcome: {
      attempts: [{ status: "committed" }]
    },
    resultId,
    runId
  };
}

function workerJob(
  runId: string,
  scenarioId: string,
  tickIndex: number,
  jobId: string,
  status: string
) {
  return {
    attempt: 1,
    createdAt: "2026-06-26T00:00:00.000Z",
    jobId,
    maxAttempts: 1,
    runId,
    scenarioId,
    status,
    tickIndex,
    updatedAt: "2026-06-26T00:00:00.000Z"
  };
}

function workerResult(
  runId: string,
  tickIndex: number,
  jobId: string,
  resultId: string,
  status: string
) {
  return {
    createdAt: "2026-06-26T00:00:00.000Z",
    decisionKind: "fixture",
    jobId,
    outputHash: "fixture-output",
    resultId,
    runId,
    status,
    tickIndex,
    workerVersion: "fixture"
  };
}

function workerWriteJobId(workerWrite: SimulationMinimalClosedLoopWorkerWrite): string {
  return workerWrite.callback?.jobId
    ?? workerWrite.enqueue?.jobId
    ?? "job-fixture";
}

function readinessSignal(status: "ready" | "not_configured") {
  return {
    details: `${status} details`,
    mode: status === "ready" ? "ready_mode" : "none",
    status
  };
}
