import assert from "node:assert/strict";
import test from "node:test";

import {
  buildRepeatArtifactEvidence,
  buildRepeatRuntimeEvidence
} from "./run_storage_materialization_scheduler_server_gate.mjs";

const firstReportPath = "C:\\tmp\\storage-materialization-scheduler-server-first.json";
const secondReportPath = "C:\\tmp\\storage-materialization-scheduler-server-second.json";

test("materialization scheduler server gate verifies repeated distinct artifact append evidence", () => {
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

test("materialization scheduler server gate rejects insufficient status distinct report paths", () => {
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

test("materialization scheduler server gate rejects status report that is not latest harness report", () => {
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

test("materialization scheduler server gate summarizes repeated runtime evidence", () => {
  const evidence = buildRepeatRuntimeEvidence([
    runtimeRun(1, { durationMs: 3200, ticks: 4 }),
    runtimeRun(2, { durationMs: 3600, ticks: 5 })
  ], gateOptions());

  assert.equal(evidence.ok, true);
  assert.equal(evidence.repeatCount, 2);
  assert.equal(evidence.runCount, 2);
  assert.equal(evidence.totalDurationMs, 6800);
  assert.equal(evidence.minDurationMs, 3200);
  assert.equal(evidence.maxDurationMs, 3600);
  assert.equal(evidence.totalTicks, 9);
  assert.equal(evidence.totalCompletedTicks, 4);
  assert.equal(evidence.totalRuntimeRequeueCount, 2);
  assert.deepEqual(evidence.findings, []);
});

test("materialization scheduler server gate rejects weak repeated runtime evidence", () => {
  const evidence = buildRepeatRuntimeEvidence([
    runtimeRun(1, {
      durationMs: 2000,
      ticks: 3,
      runtimeRequeueCount: 0,
      runtimeRequeuedCompletedTicks: [],
      completedTicks: 1,
      failedTicks: 1,
      skippedTicks: 1
    }),
    runtimeRun(2, { durationMs: 3600, ticks: 4 })
  ], gateOptions());

  assert.equal(evidence.ok, false);
  assert.deepEqual(evidence.findings.map((finding) => finding.code), [
    "repeat_live_duration_not_verified",
    "repeat_ticks_not_verified",
    "repeat_runtime_requeue_not_verified",
    "repeat_runtime_requeue_evidence_not_verified",
    "repeat_completed_ticks_not_verified",
    "repeat_failed_ticks_not_verified",
    "repeat_skipped_ticks_not_verified"
  ]);
});

function harnessRuns(reportPaths) {
  return reportPaths.map((reportPath) => ({
    artifacts: { reportPath }
  }));
}

function runtimeRun(index, overrides = {}) {
  return {
    liveWindow: {
      startedAt: `2026-06-27T16:19:2${index}.000Z`,
      finishedAt: `2026-06-27T16:19:2${index + 3}.400Z`,
      durationMs: overrides.durationMs ?? 3400,
      requiredTicks: 4,
      runtimeRequeueCount: overrides.runtimeRequeueCount ?? 1
    },
    runtimeRequeuedCompletedTicks: overrides.runtimeRequeuedCompletedTicks ?? [{ tick: 2 }],
    scheduler: {
      ticks: overrides.ticks ?? 4,
      completedTicks: overrides.completedTicks ?? 2,
      emptyTicks: overrides.emptyTicks ?? 1,
      failedTicks: overrides.failedTicks ?? 0,
      skippedTicks: overrides.skippedTicks ?? 0
    }
  };
}

function gateOptions() {
  return {
    minLiveDurationMs: 3000,
    repeatCount: 2,
    requiredTicks: 4,
    runtimeRequeueCount: 1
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
