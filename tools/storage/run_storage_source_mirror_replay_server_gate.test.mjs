import assert from "node:assert/strict";
import test from "node:test";

import {
  buildRepeatArtifactEvidence,
  buildRepeatReplayEvidence
} from "./run_storage_source_mirror_replay_server_gate.mjs";

const firstReportPath = "C:\\tmp\\storage-source-mirror-replay-server-first.json";
const secondReportPath = "C:\\tmp\\storage-source-mirror-replay-server-second.json";

test("source mirror replay server gate verifies repeated distinct artifact append evidence", () => {
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(
    harnessRuns([firstReportPath, secondReportPath]),
    statusFor(secondReportPath, {
      indexRows: 2,
      distinctIndexReportPaths: 2
    }),
    2
  );

  assert.equal(appendVerified, true);
  assert.equal(repeatArtifacts.distinctReportPaths, 2);
  assert.equal(repeatArtifacts.latestHarnessReportMatched, true);
  assert.equal(repeatArtifacts.statusIndexRows, 2);
  assert.equal(repeatArtifacts.statusDistinctIndexReportPaths, 2);
  assert.equal(repeatArtifacts.statusLatestIndexReportPath, secondReportPath);
});

test("source mirror replay server gate rejects insufficient status distinct report paths", () => {
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(
    harnessRuns([firstReportPath, secondReportPath]),
    statusFor(secondReportPath, {
      indexRows: 2,
      distinctIndexReportPaths: 1
    }),
    2
  );

  assert.equal(appendVerified, false);
  assert.equal(repeatArtifacts.statusIndexRows, 2);
  assert.equal(repeatArtifacts.statusDistinctIndexReportPaths, 1);
});

test("source mirror replay server gate rejects status report that is not latest harness report", () => {
  const { repeatArtifacts, appendVerified } = buildRepeatArtifactEvidence(
    harnessRuns([firstReportPath, secondReportPath]),
    statusFor(firstReportPath, {
      indexRows: 2,
      distinctIndexReportPaths: 2
    }),
    2
  );

  assert.equal(appendVerified, false);
  assert.equal(repeatArtifacts.latestHarnessReportPath, secondReportPath);
  assert.equal(repeatArtifacts.latestStatusReportPath, firstReportPath);
  assert.equal(repeatArtifacts.latestHarnessReportMatched, false);
});

test("source mirror replay server gate summarizes repeated replay evidence", () => {
  const evidence = buildRepeatReplayEvidence([
    replayRun({ schedulerTicks: 4 }),
    replayRun({ durationMs: 4200, schedulerTicks: 5 })
  ], gateOptions());

  assert.equal(evidence.ok, true);
  assert.equal(evidence.repeatCount, 2);
  assert.equal(evidence.runCount, 2);
  assert.equal(evidence.totalDurationMs, 8200);
  assert.equal(evidence.minDurationMs, 4000);
  assert.equal(evidence.maxDurationMs, 4200);
  assert.equal(evidence.totalSchedulerTicks, 9);
  assert.equal(evidence.totalConnectorCalls, 2);
  assert.deepEqual(evidence.findings, []);
});

test("source mirror replay server gate rejects weak repeated replay evidence", () => {
  const evidence = buildRepeatReplayEvidence([
    replayRun({
      route: "/api/status",
      projectionStarted: false,
      checkpointReady: 0,
      replayRequired: 1,
      governedDatasetKernelReadStatus: "missing",
      mirroredRowsActive: 0,
      connectorCalls: 2,
      connectorDryRun: true,
      objectRefs: [],
      durationMs: 3000,
      timestampDeltaMs: 3000,
      requiredTicks: 3,
      finalIdleCalls: 2,
      schedulerTicks: 3,
      schedulerFailures: 1,
      startedAfterStop: true
    }),
    replayRun()
  ], gateOptions());

  assert.equal(evidence.ok, false);
  assert.deepEqual(evidence.findings.map((finding) => finding.code), [
    "repeat_server_route_not_verified",
    "repeat_lifecycle_not_verified",
    "repeat_live_window_not_verified",
    "repeat_first_replay_not_verified",
    "repeat_connector_not_verified",
    "repeat_idle_dedup_not_verified",
    "repeat_scheduler_not_verified"
  ]);
});

function harnessRuns(reportPaths) {
  return reportPaths.map((reportPath) => ({
    artifacts: { reportPath }
  }));
}

function replayRun(overrides = {}) {
  const startedAt = "2026-06-27T20:42:00.000Z";
  const timestampDeltaMs = overrides.timestampDeltaMs ?? overrides.durationMs ?? 4000;
  return {
    server: {
      route: overrides.route ?? "/api/runtime/projections/scheduler",
      authenticatedAdminSchedulerStatus: overrides.authenticatedAdminSchedulerStatus ?? true
    },
    lifecycle: {
      projectionStarted: overrides.projectionStarted ?? true,
      materializationWorkerStarted: overrides.materializationWorkerStarted ?? false,
      agentJobStarted: overrides.agentJobStarted ?? false,
      simulationPendingRecoveryStarted: overrides.simulationPendingRecoveryStarted ?? false
    },
    liveWindow: {
      startedAt,
      finishedAt: new Date(Date.parse(startedAt) + timestampDeltaMs).toISOString(),
      durationMs: overrides.durationMs ?? 4000,
      requiredTicks: overrides.requiredTicks ?? 4,
      minLiveDurationMs: overrides.minLiveDurationMs ?? 4000
    },
    firstReplayTick: {
      calls: overrides.firstReplayCalls ?? 1,
      checkpointReady: overrides.checkpointReady ?? 1,
      replayRequired: overrides.replayRequired ?? 0,
      governedDatasetKernelReadStatus: overrides.governedDatasetKernelReadStatus ?? "ready",
      mirroredRowsActive: overrides.mirroredRowsActive ?? 1
    },
    finalIdleTick: {
      calls: overrides.finalIdleCalls ?? 1
    },
    connector: {
      calls: overrides.connectorCalls ?? 1,
      dryRun: overrides.connectorDryRun ?? false,
      objectRefs: overrides.objectRefs ?? ["entityset:ProdMgmt/Parts"]
    },
    scheduler: {
      ticks: overrides.schedulerTicks ?? 4,
      failures: overrides.schedulerFailures ?? 0,
      startedAfterStop: overrides.startedAfterStop ?? false
    }
  };
}

function gateOptions() {
  return {
    repeatCount: 2,
    minLiveDurationMs: 4000,
    requiredConnectorCalls: 1,
    requiredObjectRef: "entityset:ProdMgmt/Parts",
    requiredTicks: 4
  };
}

function statusFor(reportPath, artifactOverrides = {}) {
  return {
    summary: {
      artifacts: {
        reportPath,
        latestIndexReportPath: reportPath,
        ...artifactOverrides
      }
    }
  };
}
