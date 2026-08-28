import assert from "node:assert/strict";
import test from "node:test";

import { summarizeBackupDurationTrend } from "./check_foundry_platform_postgres_backup_scheduler_trend.mjs";

function run(index, restoreMs, cycleMs = restoreMs + 5000) {
  return {
    status: "ok",
    outcome: "completed",
    completedAt: new Date(Date.UTC(2026, 7, 1, index)).toISOString(),
    durationMs: cycleMs,
    steps: [{ id: "isolated-restore-verification", durationMs: restoreMs }]
  };
}

test("backup duration trend reports bounded statistics and improving windows", () => {
  const report = summarizeBackupDurationTrend([
    run(0, 80_000), run(1, 82_000), run(2, 78_000),
    run(3, 28_000), run(4, 29_000), run(5, 30_000)
  ]);
  assert.equal(report.status, "ok");
  assert.equal(report.restore.samples, 6);
  assert.equal(report.restore.latestMs, 30_000);
  assert.equal(report.restore.medianMs, 54_000);
  assert.equal(report.restore.p95Ms, 82_000);
  assert.equal(report.restore.status, "improving");
  assert.equal(report.restore.budgetStatus, "ok");
  assert.equal(report.cycle.status, "improving");
});

test("backup duration trend warns before and fails at the restore RTO budget", () => {
  const attention = summarizeBackupDurationTrend([run(0, 11 * 60_000)]);
  assert.equal(attention.status, "attention");
  assert.equal(attention.restore.budgetStatus, "attention");
  assert.ok(attention.findings.some((item) => item.code === "backup_scheduler_restore_duration_budget_pressure"));

  const critical = summarizeBackupDurationTrend([run(0, 15 * 60_000)]);
  assert.equal(critical.status, "critical");
  assert.equal(critical.restore.budgetStatus, "critical");
  assert.ok(critical.findings.some((item) => item.code === "backup_scheduler_restore_duration_budget_exceeded"));
});

test("backup duration trend detects schedule headroom and material worsening", () => {
  const schedule = summarizeBackupDurationTrend([run(0, 10_000, 7 * 60 * 60_000)]);
  assert.equal(schedule.cycle.budgetStatus, "attention");
  assert.ok(schedule.findings.some((item) => item.code === "backup_scheduler_cycle_schedule_budget_pressure"));

  const worsening = summarizeBackupDurationTrend([
    run(0, 20_000), run(1, 21_000), run(2, 22_000),
    run(3, 70_000), run(4, 72_000), run(5, 74_000)
  ]);
  assert.equal(worsening.restore.status, "worsening");
  assert.ok(worsening.findings.some((item) => item.code === "backup_scheduler_restore_duration_worsening"));
});

test("backup duration trend rejects missing latest duration evidence", () => {
  const report = summarizeBackupDurationTrend([
    run(0, 25_000),
    {
      status: "ok",
      outcome: "completed",
      completedAt: "2026-08-01T01:00:00.000Z",
      steps: [{ id: "isolated-restore-verification" }]
    }
  ]);
  assert.equal(report.status, "critical");
  assert.equal(report.restore.latestMs, 25_000);
  assert.ok(report.findings.some((item) => item.code === "backup_scheduler_restore_duration_missing"));
  assert.ok(report.findings.some((item) => item.code === "backup_scheduler_cycle_duration_missing"));
});

test("backup duration trend ignores failed and malformed historical records", () => {
  const report = summarizeBackupDurationTrend([
    { status: "critical", outcome: "failed", completedAt: "invalid", durationMs: 1 },
    { status: "critical", outcome: "malformed" },
    run(1, 25_000)
  ]);
  assert.equal(report.completedRuns, 1);
  assert.equal(report.restore.samples, 1);
  assert.equal(report.restore.status, "insufficient");
  assert.equal(report.status, "ok");
});
