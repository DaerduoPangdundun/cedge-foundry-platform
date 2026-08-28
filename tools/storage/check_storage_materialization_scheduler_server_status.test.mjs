import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);

test("materialization scheduler server status accepts complete artifacts", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir);
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index",
      "--min-live-duration-ms", "4000",
      "--required-ticks", "5",
      "--min-runtime-requeue-count", "2",
      "--require-runtime-requeue-count-exact", "2",
      "--require-completed-ticks-exact", "3",
      "--require-ticks-exact", "5",
      "--require-empty-ticks-exact", "2"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.liveWindow.durationMs, 5051);
    assert.equal(result.json.summary.liveWindow.timestampDeltaMs, 5051);
    assert.equal(result.json.summary.scheduler.completedTicks, 3);
    assert.equal(result.json.summary.runtimeRequeuedCompletedTicks, 2);
    assert.equal(result.json.summary.artifacts.verified, true);
    assert.equal(result.json.summary.artifacts.outputDir, outputDir);
    assert.equal(result.json.summary.artifacts.latestPath, join(outputDir, "server-latest.json"));
    assert.equal(result.json.summary.artifacts.indexPath, join(outputDir, "server-index.jsonl"));
    assert.equal(result.json.summary.artifacts.reportPath, join(
      outputDir,
      "storage-materialization-scheduler-server-2026-06-27T16-19-22-328Z.json"
    ));
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.latestIndexReportPath, result.json.summary.artifacts.reportPath);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects insufficient live duration", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir);
    const result = await runStatus(outputDir, [
      "--strict",
      "--min-live-duration-ms", "6000"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "insufficient_live_duration"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects insufficient requeue evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, { runtimeRequeueCount: 1, runtimeRequeuedCompletedTicks: 1 });
    const result = await runStatus(outputDir, [
      "--strict",
      "--min-runtime-requeue-count", "2"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "insufficient_runtime_requeues"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects wrong scheduler lifecycle", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      lifecycleOverrides: { projectionStarted: true }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "scheduler_lifecycle_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects server route evidence drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      serverOverrides: { route: "/api/status" }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "server_summary_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects dirty summary after start", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      summaryAfterStartWorkerOverrides: { ticks: 1 }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "summary_after_start_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact index mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      indexOverrides: { completedTicks: 2 }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("server index row")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects missing latest reportPath in index without losing artifact summary", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  const wrongReportPath = join(outputDir, "storage-materialization-scheduler-server-wrong.json");
  try {
    await writeSchedulerArtifacts(outputDir, {
      indexOverrides: { reportPath: wrongReportPath }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.latestIndexReportPath, wrongReportPath);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("does not reference")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact index latest row drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      appendIndexRows: [
        { reportPath: join(outputDir, "storage-materialization-scheduler-server-later.json") }
      ]
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("latest row")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects insufficient artifact index rows", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir);
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "2"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("server index rows 1 is below 2")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status treats index row minimum as artifact verification", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir);
    const result = await runStatus(outputDir, [
      "--strict",
      "--min-index-rows", "1"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.artifacts.verified, true);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects insufficient distinct artifact index report paths", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      appendIndexRows: [
        { reportPath: join(outputDir, "storage-materialization-scheduler-server-2026-06-27T16-19-22-328Z.json") }
      ]
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index",
      "--min-index-rows", "2",
      "--min-distinct-index-report-paths", "2"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.indexRows, 2);
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("distinct reportPaths 1 is below 2")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status treats distinct index minimum as artifact verification", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir);
    const result = await runStatus(outputDir, [
      "--strict",
      "--min-distinct-index-report-paths", "2"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.summary.artifacts.indexRows, 1);
    assert.equal(result.json.summary.artifacts.distinctIndexReportPaths, 1);
    assert.equal(result.json.summary.artifacts.verified, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("distinct reportPaths 1 is below 2")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact output directory drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      artifactOverrides: { outputDir: join(tmpdir(), "storage-materialization-server-status-other") }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("artifacts.outputDir")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact latest path drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      artifactOverrides: { latestPath: join(outputDir, "server-copy.json") }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("artifacts.latestPath")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact report path outside output directory", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      artifactOverrides: {
        reportPath: join(tmpdir(), "storage-materialization-scheduler-server-2026-06-27T16-19-22-328Z.json")
      }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("artifacts.reportPath is outside")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact index skipped tick mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      indexOverrides: { skippedTicks: 1 }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("server index row")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects artifact index timestamp mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      indexOverrides: { finishedAt: "2026-06-27T16:19:28.379Z" }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("server index row")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects timestamped report timestamp mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      timestampedReportOverrides: {
        liveWindow: {
          finishedAt: "2026-06-27T16:19:28.379Z"
        }
      }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("timestamped report summary")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects timestamped report artifact drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      timestampedReportOverrides: {
        artifacts: {
          latestPath: join(outputDir, "server-copy.json")
        }
      }
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-artifact-index"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("timestamped report artifacts")
    ));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects stale reports when freshness is required", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      finishedAt: new Date(Date.now() - 120_000).toISOString()
    });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-finished-within-ms", "1000"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "stale_report"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects mismatched live window timestamps", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, { finishedAt: "2026-06-27T16:19:24.379Z" });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "live_window_duration_mismatch"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects non-exact completed ticks", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, { schedulerOverrides: { completedTicks: 4 } });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-completed-ticks-exact", "3"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "completed_ticks_not_exact"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects skipped scheduler ticks", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      schedulerOverrides: { skippedTicks: 1 },
      finalIdleWorkerOverrides: { skippedTicks: 1 }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "scheduler_skipped_ticks"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects non-exact runtime requeue count", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, { runtimeRequeueCount: 3, runtimeRequeuedCompletedTicks: 3 });
    const result = await runStatus(outputDir, [
      "--strict",
      "--require-runtime-requeue-count-exact", "2"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "runtime_requeue_count_not_exact"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects broken runtime requeue tick evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      runtimeRequeuedCompletedTickOverrides: [
        { jobStatus: "pending" }
      ]
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "runtime_requeue_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects missing cleanup diagnostics", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      completedTickOverrides: { diagnostics: ["deletedBlobs=0"] }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "completed_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects cleanup diagnostics identity drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      runtimeRequeuedCompletedTickOverrides: [
        { diagnostics: cleanupDiagnostics("runtime-requeued-copy") }
      ]
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "runtime_requeue_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects completed tick job identity drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      completedTickOverrides: {
        jobId: jobId("runtime-requeued-1"),
        diagnostics: cleanupDiagnostics("runtime-requeued-1")
      }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "completed_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects runtime requeue job sequence drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      runtimeRequeuedCompletedTickOverrides: [
        {
          jobId: jobId("runtime-requeued-2"),
          diagnostics: cleanupDiagnostics("runtime-requeued-2")
        }
      ]
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "runtime_requeue_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("materialization scheduler server status rejects final idle tick drift", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-materialization-server-status-"));
  try {
    await writeSchedulerArtifacts(outputDir, {
      finalIdleWorkerOverrides: { completedTicks: 2 }
    });
    const result = await runStatus(outputDir, [
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "final_idle_tick_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

async function writeSchedulerArtifacts(outputDir, options = {}) {
  const latestPath = join(outputDir, "server-latest.json");
  const reportPath = join(outputDir, "storage-materialization-scheduler-server-2026-06-27T16-19-22-328Z.json");
  const indexPath = join(outputDir, "server-index.jsonl");
  const runtimeRequeueCount = options.runtimeRequeueCount ?? 2;
  const runtimeRequeuedCompletedTicks = Array.from(
    { length: options.runtimeRequeuedCompletedTicks ?? runtimeRequeueCount },
    (_, index) => ({
      jobId: jobId(`runtime-requeued-${index + 1}`),
      jobStatus: "succeeded",
      materializationWorker: {
        ticks: index + 3,
        skippedTicks: 0,
        completedTicks: index + 2,
        emptyTicks: 1,
        failedTicks: 0,
        lastWorkerStatus: "completed"
      },
      diagnostics: cleanupDiagnostics(`runtime-requeued-${index + 1}`),
      ...(options.runtimeRequeuedCompletedTickOverrides?.[index] ?? {})
    })
  );
  const completedTick = {
    materializationWorker: {
      ticks: 1,
      skippedTicks: 0,
      completedTicks: 1,
      emptyTicks: 0,
      failedTicks: 0,
      lastWorkerStatus: "completed",
      ...(options.completedWorkerOverrides ?? {})
    },
    jobId: jobId("initial"),
    jobStatus: "succeeded",
    diagnostics: cleanupDiagnostics("initial"),
    ...(options.completedTickOverrides ?? {})
  };
  const emptyTick = {
    materializationWorker: {
      ticks: 2,
      skippedTicks: 0,
      completedTicks: 1,
      emptyTicks: 1,
      failedTicks: 0,
      lastWorkerStatus: "empty",
      ...(options.emptyWorkerOverrides ?? {})
    },
    ...(options.emptyTickOverrides ?? {})
  };
  const finalIdleTick = {
    materializationWorker: {
      ticks: 5,
      skippedTicks: 0,
      completedTicks: 3,
      emptyTicks: 2,
      failedTicks: 0,
      lastWorkerStatus: "empty",
      ...(options.finalIdleWorkerOverrides ?? {})
    },
    ...(options.finalIdleTickOverrides ?? {})
  };
  const report = {
    ok: true,
    kind: "storage_materialization_scheduler_server_harness",
    server: {
      route: "/api/summary",
      baseUrl: "http://127.0.0.1:12345",
      fastifyApp: true,
      routeRegistry: true,
      authenticatedSummary: true,
      ...(options.serverOverrides ?? {})
    },
    runtime: {
      namespace: "foundry-platform",
      persistenceBackend: "memory",
      schedulerFromCoreServices: true
    },
    lifecycle: {
      projectionStarted: false,
      materializationWorkerStarted: true,
      agentJobStarted: false,
      simulationPendingRecoveryStarted: false,
      ...(options.lifecycleOverrides ?? {})
    },
    summaryAfterStart: {
      materializationWorker: {
        started: true,
        intervalMs: 1000,
        ticks: 0,
        skippedTicks: 0,
        completedTicks: 0,
        emptyTicks: 0,
        failedTicks: 0,
        ...(options.summaryAfterStartWorkerOverrides ?? {})
      },
      ...(options.summaryAfterStartOverrides ?? {})
    },
    liveWindow: {
      startedAt: "2026-06-27T16:19:22.328Z",
      finishedAt: options.finishedAt ?? "2026-06-27T16:19:27.379Z",
      durationMs: 5051,
      minDurationMs: 4000,
      intervalMs: 1000,
      requiredTicks: 5,
      runtimeRequeueCount
    },
    completedTick,
    emptyTick,
    runtimeRequeuedCompletedTick: runtimeRequeuedCompletedTicks[0],
    runtimeRequeuedCompletedTicks,
    finalIdleTick,
    scheduler: {
      ticks: 5,
      skippedTicks: 0,
      completedTicks: 3,
      emptyTicks: 2,
      failedTicks: 0,
      lastWorkerStatus: "empty",
      startedAfterStop: false,
      ...(options.schedulerOverrides ?? {})
    },
    artifacts: {
      outputDir,
      reportPath,
      latestPath,
      indexPath,
      ...(options.artifactOverrides ?? {})
    }
  };
  const indexRow = {
    ok: true,
    kind: report.kind,
    startedAt: report.liveWindow.startedAt,
    finishedAt: report.liveWindow.finishedAt,
    durationMs: report.liveWindow.durationMs,
    minDurationMs: report.liveWindow.minDurationMs,
    requiredTicks: report.liveWindow.requiredTicks,
    runtimeRequeueCount: report.liveWindow.runtimeRequeueCount,
    ticks: report.scheduler.ticks,
    skippedTicks: report.scheduler.skippedTicks,
    completedTicks: report.scheduler.completedTicks,
    emptyTicks: report.scheduler.emptyTicks,
    failedTicks: report.scheduler.failedTicks,
    reportPath,
    ...(options.indexOverrides ?? {})
  };
  const timestampedReport = {
    ...report,
    ...(options.timestampedReportOverrides ?? {}),
    artifacts: {
      ...report.artifacts,
      ...(options.timestampedReportOverrides?.artifacts ?? {})
    },
    liveWindow: {
      ...report.liveWindow,
      ...(options.timestampedReportOverrides?.liveWindow ?? {})
    },
    scheduler: {
      ...report.scheduler,
      ...(options.timestampedReportOverrides?.scheduler ?? {})
    }
  };
  await writeFile(reportPath, `${JSON.stringify(timestampedReport, null, 2)}\n`, "utf8");
  await writeFile(latestPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const indexRows = [
    indexRow,
    ...(options.appendIndexRows ?? [])
  ];
  await writeFile(indexPath, `${indexRows.map((row) => JSON.stringify(row)).join("\n")}\n`, "utf8");
  await readFile(latestPath, "utf8");
}

async function runStatus(outputDir, args = []) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [
      "tools/storage/check_storage_materialization_scheduler_server_status.mjs",
      "--output-dir", outputDir,
      ...args
    ], {
      cwd: process.cwd(),
      maxBuffer: 1024 * 1024
    });
    return { exitCode: 0, json: parseJson(stdout), stderr, stdout };
  } catch (error) {
    return {
      exitCode: error.code ?? 1,
      json: parseJson(error.stdout ?? ""),
      stderr: error.stderr ?? "",
      stdout: error.stdout ?? ""
    };
  }
}

function parseJson(output) {
  const start = output.indexOf("{");
  assert.notEqual(start, -1, output);
  return JSON.parse(output.slice(start));
}

function jobId(suffix) {
  return `storage-materialization-server-project-resource-blob-cleanup-${suffix}`;
}

function cleanupDiagnostics(suffix) {
  return [
    `projectId=project-materialization-server-harness-${suffix}`,
    `resourceId=resource-materialization-server-harness-${suffix}`,
    "scannedBlobs=0",
    "activeManifestBlobRefs=0",
    "orphanCandidates=0",
    "deletedBlobs=0",
    "remainingBlobs=0"
  ];
}
