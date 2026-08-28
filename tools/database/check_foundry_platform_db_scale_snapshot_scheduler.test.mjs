import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  checkSnapshotSchedulerHealth,
  parseSnapshotSchedulerHealthArgs
} from "./check_foundry_platform_db_scale_snapshot_scheduler.mjs";

async function writeFixture(root, overrides = {}) {
  const stateDir = join(root, "artifacts", "scheduler");
  const runsDir = join(stateDir, "runs");
  const reportPath = overrides.reportPath ?? join(root, "artifacts", "snapshots", "report.json");
  await mkdir(runsDir, { recursive: true });
  if (!overrides.skipReport) {
    await mkdir(join(root, "artifacts", "snapshots"), { recursive: true });
    await writeFile(reportPath, JSON.stringify({ summary: { status: overrides.status ?? "ok" } }), "utf8");
  }
  const latest = {
    startedAt: overrides.startedAt ?? "2026-08-10T00:00:00.000Z",
    completedAt: overrides.completedAt ?? "2026-08-10T00:00:10.000Z",
    outcome: overrides.outcome ?? "completed",
    status: overrides.status ?? "ok",
    reportPath
  };
  await writeFile(join(stateDir, "latest-status.json"), JSON.stringify(latest), "utf8");
  await writeFile(join(runsDir, "2026-08-10T00-00-00-000Z-completed.json"), JSON.stringify(latest), "utf8");
  return { stateDir, reportPath };
}

function healthyTask(root, overrides = {}) {
  return {
    available: true,
    installed: true,
    enabled: true,
    state: "Ready",
    lastTaskResult: 0,
    nextRunTime: "2026-08-10T00:15:00.000Z",
    repetitionInterval: "PT15M",
    multipleInstances: "IgnoreNew",
    restartCount: 3,
    restartInterval: "PT5M",
    workingDirectory: root,
    arguments: `"${join(root, "tools", "database", "run_foundry_platform_db_scale_snapshot_scheduled.mjs")}" --strict`,
    ...overrides
  };
}

test("snapshot scheduler health arguments stay bounded", () => {
  const options = parseSnapshotSchedulerHealthArgs([
    "--warning-age-minutes", "0",
    "--critical-age-minutes", "999999",
    "--recent-run-limit", "1000",
    "--max-status-bytes", "1",
    "--no-task",
    "--strict"
  ]);
  assert.equal(options.warningAgeMs, 60_000);
  assert.equal(options.criticalAgeMs, 20_160 * 60_000);
  assert.equal(options.clockSkewToleranceMs, 5 * 60_000);
  assert.equal(options.recentRunLimit, 100);
  assert.equal(options.maxStatusBytes, 1024);
  assert.equal(options.requireTask, false);
  assert.equal(options.strict, true);
});

test("snapshot scheduler health rejects future completion evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-future-"));
  try {
    await writeFixture(root);
    const report = await checkSnapshotSchedulerHealth({
      stateDir: "artifacts/scheduler",
      requireTask: false
    }, {
      root,
      now: () => new Date("2026-08-09T20:00:10.000Z")
    });
    assert.equal(report.status, "critical");
    assert.equal(report.summary.latestFutureSkewMs, 4 * 60 * 60 * 1000);
    assert.equal(report.summary.clockSkewCompliant, false);
    assert.ok(report.summary.findings.some((item) => item.code === "snapshot_scheduler_clock_skew_detected"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health rejects a future lock timestamp", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-future-lock-"));
  try {
    const { stateDir } = await writeFixture(root, { completedAt: "2026-08-10T00:00:00.000Z" });
    await writeFile(join(stateDir, "snapshot.lock.json"), JSON.stringify({
      pid: 2_147_483_647,
      startedAt: "2026-08-10T04:00:00.000Z"
    }), "utf8");
    const report = await checkSnapshotSchedulerHealth({
      stateDir: "artifacts/scheduler",
      requireTask: false
    }, { root, now: () => new Date("2026-08-10T00:00:00.000Z") });
    assert.equal(report.status, "critical");
    assert.equal(report.summary.lockFutureSkewMs, 4 * 60 * 60 * 1000);
    assert.equal(report.summary.lockClockSkewCompliant, false);
    assert.equal(report.summary.clockSkewCompliant, false);
    assert.ok(report.summary.findings.some((item) => item.code === "snapshot_scheduler_lock_clock_skew_detected"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health accepts fresh evidence and a hardened task", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-ok-"));
  try {
    await writeFixture(root);
    const report = await checkSnapshotSchedulerHealth({
      stateDir: "artifacts/scheduler",
      requireTask: true
    }, {
      root,
      now: () => new Date("2026-08-10T00:10:00.000Z"),
      readTaskStatus: async () => healthyTask(root)
    });
    assert.equal(report.status, "ok");
    assert.equal(report.summary.latestPresent, true);
    assert.equal(report.summary.recentRuns, 1);
    assert.equal(report.summary.taskInstalled, true);
    assert.deepEqual(report.summary.findings, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health preserves attention severity for a completed strict snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-attention-"));
  try {
    await writeFixture(root, { status: "attention", outcome: "attention" });
    const report = await checkSnapshotSchedulerHealth({ stateDir: "artifacts/scheduler", requireTask: true }, {
      root,
      now: () => new Date("2026-08-10T00:10:00.000Z"),
      readTaskStatus: async () => healthyTask(root, { lastTaskResult: 1 })
    });
    assert.equal(report.status, "attention");
    assert.deepEqual(report.summary.findings.map((item) => item.code), [
      "snapshot_scheduler_latest_attention",
      "snapshot_scheduler_task_attention_exit"
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health flags stale failed evidence, missing reports, and stale locks", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-stale-"));
  try {
    const { stateDir } = await writeFixture(root, {
      completedAt: "2026-08-09T20:00:00.000Z",
      status: "critical",
      outcome: "failed",
      skipReport: true
    });
    await writeFile(join(stateDir, "snapshot.lock.json"), JSON.stringify({
      pid: 999999,
      startedAt: "2026-08-09T20:00:00.000Z"
    }), "utf8");
    const report = await checkSnapshotSchedulerHealth({
      stateDir: "artifacts/scheduler",
      requireTask: false
    }, { root, now: () => new Date("2026-08-10T00:10:00.000Z") });
    const codes = report.summary.findings.map((item) => item.code);
    assert.equal(report.status, "critical");
    assert.ok(codes.includes("snapshot_scheduler_evidence_critical_stale"));
    assert.ok(codes.includes("snapshot_scheduler_latest_not_ok"));
    assert.ok(codes.includes("snapshot_scheduler_report_missing"));
    assert.ok(codes.includes("snapshot_scheduler_lock_stale"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health fails closed on absent or drifted task configuration", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-task-"));
  try {
    await writeFixture(root);
    const absent = await checkSnapshotSchedulerHealth({ stateDir: "artifacts/scheduler", requireTask: true }, {
      root,
      now: () => new Date("2026-08-10T00:10:00.000Z"),
      readTaskStatus: async () => ({ available: true, installed: false })
    });
    assert.equal(absent.summary.findings[0].code, "snapshot_scheduler_task_missing");

    const drifted = await checkSnapshotSchedulerHealth({ stateDir: "artifacts/scheduler", requireTask: true }, {
      root,
      now: () => new Date("2026-08-10T00:10:00.000Z"),
      readTaskStatus: async () => healthyTask(root, {
        enabled: false,
        state: "Disabled",
        lastTaskResult: 1,
        repetitionInterval: "PT1H",
        multipleInstances: "Parallel",
        restartCount: 0,
        restartInterval: null,
        workingDirectory: join(root, "wrong"),
        arguments: "wrong.mjs"
      })
    });
    const codes = drifted.summary.findings.map((item) => item.code);
    assert.ok(codes.includes("snapshot_scheduler_task_disabled"));
    assert.ok(codes.includes("snapshot_scheduler_task_last_run_failed"));
    assert.ok(codes.includes("snapshot_scheduler_task_interval_drift"));
    assert.ok(codes.includes("snapshot_scheduler_task_overlap_policy_drift"));
    assert.ok(codes.includes("snapshot_scheduler_task_retry_policy_missing"));
    assert.ok(codes.includes("snapshot_scheduler_task_working_directory_drift"));
    assert.ok(codes.includes("snapshot_scheduler_task_action_drift"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health rejects report and state paths outside the repository", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-boundary-"));
  try {
    await writeFixture(root, { reportPath: join(tmpdir(), "outside-report.json"), skipReport: true });
    const report = await checkSnapshotSchedulerHealth({ stateDir: "artifacts/scheduler", requireTask: false }, {
      root,
      now: () => new Date("2026-08-10T00:10:00.000Z")
    });
    assert.ok(report.summary.findings.some((item) => item.code === "snapshot_scheduler_report_path_escape"));
    await assert.rejects(
      checkSnapshotSchedulerHealth({ stateDir: "..", requireTask: false }, { root }),
      /below the repository root/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("snapshot scheduler health bounds malformed and overlapping recent run evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-scheduler-health-runs-"));
  try {
    const { stateDir } = await writeFixture(root);
    const runsDir = join(stateDir, "runs");
    for (let index = 1; index <= 3; index += 1) {
      await writeFile(join(runsDir, `2026-08-10T00-0${index}-00-000Z-skipped.json`), JSON.stringify({
        outcome: "skipped_overlap",
        status: "ok"
      }), "utf8");
    }
    await writeFile(join(runsDir, "2026-08-10T00-04-00-000Z-invalid.json"), "not-json", "utf8");
    const report = await checkSnapshotSchedulerHealth({
      stateDir: "artifacts/scheduler",
      requireTask: false,
      recentRunLimit: 4
    }, { root, now: () => new Date("2026-08-10T00:10:00.000Z") });
    const codes = report.summary.findings.map((item) => item.code);
    assert.equal(report.summary.recentRuns, 4);
    assert.ok(codes.includes("snapshot_scheduler_recent_run_invalid"));
    assert.ok(codes.includes("snapshot_scheduler_overlap_pressure"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
