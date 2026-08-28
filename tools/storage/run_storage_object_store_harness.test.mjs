import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { testInternals as minioGateInternals } from "./run_storage_object_store_minio_gate.mjs";
import { testInternals as realBucketGateInternals } from "./run_storage_object_store_real_bucket_gate.mjs";

import {
  runHarness,
  runNodeScript,
  repeatSeriesRun
} from "./run_storage_object_store_harness.test_support.mjs";

test("object store harness skips cleanly without object-store configuration", async () => {
  const result = await runHarness("tools/storage/run_storage_object_store_harness.ts", {
    PLATFORM_BLOB_BACKEND: "local-fs"
  });

  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.json, {
    ok: true,
    kind: "storage_object_store_harness",
    skipped: true,
    backend: "local-fs",
    reason: "PLATFORM_BLOB_BACKEND is local-fs",
    payloadBytes: 1048576
  });
});

test("project resource object store harness skips cleanly without object-store configuration", async () => {
  const result = await runHarness("tools/storage/run_storage_project_resource_object_store_harness.ts", {
    PLATFORM_BLOB_BACKEND: "local-fs"
  });

  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.json, {
    ok: true,
    kind: "storage_project_resource_object_store_harness",
    skipped: true,
    backend: "local-fs",
    reason: "PLATFORM_BLOB_BACKEND is local-fs",
    payloadBytes: 1048576
  });
});

test("object store harness require-config fails when storage is local-fs", async () => {
  const result = await runHarness("tools/storage/run_storage_object_store_harness.ts", {
    PLATFORM_BLOB_BACKEND: "local-fs"
  }, ["--require-config"]);

  assert.equal(result.exitCode, 1);
  assert.equal(result.json.ok, false);
  assert.equal(result.json.skipped, true);
  assert.equal(result.json.reason, "PLATFORM_BLOB_BACKEND is local-fs");
});

test("project resource object store harness require-config fails when storage is local-fs", async () => {
  const result = await runHarness("tools/storage/run_storage_project_resource_object_store_harness.ts", {
    PLATFORM_BLOB_BACKEND: "local-fs"
  }, ["--require-config"]);

  assert.equal(result.exitCode, 1);
  assert.equal(result.json.ok, false);
  assert.equal(result.json.skipped, true);
  assert.equal(result.json.reason, "PLATFORM_BLOB_BACKEND is local-fs");
});

test("object store harness rejects oversized payload configuration as JSON", async () => {
  const result = await runHarness("tools/storage/run_storage_object_store_harness.ts", {
    PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES: "999999999"
  });

  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.json, {
    ok: false,
    kind: "storage_object_store_harness",
    error: "PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES must be <= 67108864"
  });
});

test("project resource object store harness rejects oversized payload configuration as JSON", async () => {
  const result = await runHarness("tools/storage/run_storage_project_resource_object_store_harness.ts", {
    PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES: "999999999"
  });

  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.json, {
    ok: false,
    kind: "storage_project_resource_object_store_harness",
    error: "PLATFORM_STORAGE_OBJECT_STORE_HARNESS_BYTES must be <= 67108864"
  });
});

test("object store series harness skips cleanly without object-store configuration", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-"));
  try {
    const result = await runHarness("tools/storage/run_storage_object_store_series_harness.ts", {
      PLATFORM_BLOB_BACKEND: "local-fs",
      PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS: "2"
    }, ["--output-dir", outputDir]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.kind, "storage_object_store_series_harness");
    assert.equal(result.json.requestedIterations, 2);
    assert.equal(result.json.completedIterations, 0);
    assert.equal(result.json.targets[0]?.target, "blob");
    assert.equal(result.json.targets[0]?.skipped, true);
    assert.equal(result.json.targets[0]?.reason, "PLATFORM_BLOB_BACKEND is local-fs");
    assert.equal(result.json.artifacts.outputDir, outputDir);
    await stat(result.json.artifacts.reportPath);
    await stat(result.json.artifacts.latestPath);
    await stat(result.json.artifacts.indexPath);
    await stat(result.json.artifacts.startPath);
    await stat(result.json.artifacts.progressPath);
    const start = JSON.parse(await readFile(result.json.artifacts.startPath, "utf8"));
    assert.equal(start.kind, "storage_object_store_series_start");
    assert.equal(start.requestedIterations, 2);
    assert.deepEqual(start.targets, ["blob"]);
    assert.deepEqual(start.runPlan, {
      backend: "local-fs",
      bucketConfigured: false,
      endpointConfigured: false,
      outputDir,
      payloadBytes: "",
      requireConfig: false
    });
    const progress = (await readFile(result.json.artifacts.progressPath, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(progress.map((row) => row.event), [
      "series_started",
      "target_started",
      "iteration_started",
      "iteration_skipped",
      "target_finished",
      "series_finished"
    ]);
    assert.deepEqual(progress.map((row) => row.sequence), [1, 2, 3, 4, 5, 6]);
    const latest = JSON.parse(await readFile(result.json.artifacts.latestPath, "utf8"));
    assert.equal(latest.completedIterations, 0);
    assert.equal(latest.targets[0]?.skipped, true);
    const index = JSON.parse((await readFile(result.json.artifacts.indexPath, "utf8")).trim());
    assert.equal(index.completedIterations, 0);
    assert.equal(index.targets[0]?.skipped, true);
    assert.equal(index.reportPath, result.json.artifacts.reportPath);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series harness resets progress artifact while appending index across repeated outputDir runs", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-repeat-"));
  try {
    for (let index = 0; index < 2; index += 1) {
      const result = await runHarness("tools/storage/run_storage_object_store_series_harness.ts", {
        PLATFORM_BLOB_BACKEND: "local-fs",
        PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS: "2"
      }, ["--output-dir", outputDir]);

      assert.equal(result.exitCode, 0);
      assert.equal(result.json.ok, true);
    }

    const progress = (await readFile(join(outputDir, "series-progress.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(progress.map((row) => row.event), [
      "series_started",
      "target_started",
      "iteration_started",
      "iteration_skipped",
      "target_finished",
      "series_finished"
    ]);
    assert.deepEqual(progress.map((row) => row.sequence), [1, 2, 3, 4, 5, 6]);

    const indexRows = (await readFile(join(outputDir, "series-index.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(indexRows.length, 2);
    assert.equal(indexRows.at(-1)?.reportPath, JSON.parse(await readFile(join(outputDir, "series-latest.json"), "utf8")).artifacts.reportPath);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series harness require-config fails when storage is local-fs", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-failed-"));
  try {
    const result = await runHarness("tools/storage/run_storage_object_store_series_harness.ts", {
      PLATFORM_BLOB_BACKEND: "local-fs"
    }, ["--require-config", "--output-dir", outputDir]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.match(result.json.error, /blob harness failed on iteration 1/);
    assert.match(result.json.error, /PLATFORM_BLOB_BACKEND is local-fs/);
    assert.equal(result.json.artifacts.outputDir, outputDir);
    await stat(result.json.artifacts.reportPath);
    await stat(result.json.artifacts.latestPath);
    await stat(result.json.artifacts.indexPath);
    const latest = JSON.parse(await readFile(result.json.artifacts.latestPath, "utf8"));
    assert.equal(latest.ok, false);
    assert.match(latest.error, /blob harness failed on iteration 1/);
    const report = JSON.parse(await readFile(result.json.artifacts.reportPath, "utf8"));
    assert.equal(report.ok, false);
    const index = JSON.parse((await readFile(result.json.artifacts.indexPath, "utf8")).trim());
    assert.equal(index.ok, false);
    assert.equal(index.reportPath, result.json.artifacts.reportPath);
    const start = JSON.parse(await readFile(join(outputDir, "series-start.json"), "utf8"));
    assert.equal(start.kind, "storage_object_store_series_start");
    const progress = (await readFile(join(outputDir, "series-progress.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const failedIteration = progress.find((row) => row.event === "iteration_failed");
    assert.equal(failedIteration?.exitCode, 1);
    assert.equal(failedIteration?.output?.reason, "PLATFORM_BLOB_BACKEND is local-fs");
    assert.equal(progress.at(-1)?.event, "series_failed");
    assert.match(progress.at(-1)?.error, /blob harness failed on iteration 1/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate fails preflight when storage is local-fs", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir
    ], {
      PLATFORM_BLOB_BACKEND: "local-fs"
    });

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.kind, "storage_object_store_real_bucket_gate");
    assert.equal(result.json.phase, "preflight");
    assert.equal(result.json.preflight.backend, "local-fs");
    assert.equal(result.json.preflight.findings[0]?.code, "backend_not_object_store");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate fails preflight when bucket is missing", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir
    ], {
      PLATFORM_BLOB_BACKEND: "s3",
      PLATFORM_BLOB_S3_BUCKET: ""
    });

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.phase, "preflight");
    assert.equal(result.json.preflight.backend, "s3");
    assert.equal(result.json.preflight.findings[0]?.code, "bucket_missing");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate preflight-only succeeds with object-store config", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir,
      "--preflight-only"
    ], {
      PLATFORM_BLOB_BACKEND: "s3",
      PLATFORM_BLOB_S3_ACCESS_KEY_ID: "test-access-key",
      PLATFORM_BLOB_S3_BUCKET: "foundry-storage-harness",
      PLATFORM_BLOB_S3_ENDPOINT: "http://127.0.0.1:9000",
      PLATFORM_BLOB_S3_FORCE_PATH_STYLE: "true",
      PLATFORM_BLOB_S3_PREFIX: "preflight-only",
      PLATFORM_BLOB_S3_REGION: "us-west-2",
      PLATFORM_BLOB_S3_SECRET_ACCESS_KEY: "test-secret-key"
    });

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.phase, "preflight");
    assert.equal(result.json.preflight.backend, "s3");
    assert.equal(result.json.preflight.bucketConfigured, true);
    assert.equal(result.json.preflight.endpointConfigured, true);
    assert.equal(result.json.preflight.forcePathStyle, true);
    assert.equal(result.json.preflight.prefix, "preflight-only");
    assert.equal(result.json.preflight.region, "us-west-2");
    assert.equal(result.json.preflight.accessKeyConfigured, true);
    assert.equal(result.json.preflight.secretAccessKeyConfigured, true);
    assert.equal(result.json.preflight.credentialsMode, "explicit");
    assert.equal(JSON.stringify(result.json).includes("test-secret-key"), false);
    assert.deepEqual(result.json.preflight.findings, []);
    assert.deepEqual(result.json.preflight.warnings, []);
    assert.equal(result.json.artifacts.outputDir, outputDir);
    await stat(result.json.artifacts.reportPath);
    await stat(result.json.artifacts.latestPath);
    await stat(result.json.artifacts.indexPath);
    const latest = JSON.parse(await readFile(result.json.artifacts.latestPath, "utf8"));
    assert.equal(latest.phase, "preflight");
    assert.equal(latest.preflight.backend, "s3");
    const index = JSON.parse((await readFile(result.json.artifacts.indexPath, "utf8")).trim());
    assert.equal(index.reportPath, result.json.artifacts.reportPath);
    assert.equal(index.credentialsMode, "explicit");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate preflight-only warns when endpoint lacks path-style", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir,
      "--preflight-only"
    ], {
      PLATFORM_BLOB_BACKEND: "s3",
      PLATFORM_BLOB_S3_BUCKET: "foundry-storage-harness",
      PLATFORM_BLOB_S3_ENDPOINT: "http://127.0.0.1:9000"
    });

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.preflight.endpointConfigured, true);
    assert.equal(result.json.preflight.forcePathStyle, false);
    assert.equal(result.json.preflight.warnings[0]?.code, "endpoint_without_path_style");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate preflight-only can fail on warnings", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir,
      "--preflight-only",
      "--fail-on-warnings"
    ], {
      PLATFORM_BLOB_BACKEND: "s3",
      PLATFORM_BLOB_S3_BUCKET: "foundry-storage-harness",
      PLATFORM_BLOB_S3_ENDPOINT: "http://127.0.0.1:9000"
    });

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.phase, "preflight");
    assert.equal(result.json.warningFailure, true);
    assert.equal(result.json.preflight.warnings[0]?.code, "endpoint_without_path_style");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate requires confirmation before real object writes", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir
    ], {
      PLATFORM_BLOB_BACKEND: "s3",
      PLATFORM_BLOB_S3_BUCKET: "foundry-storage-harness"
    });

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.phase, "confirmation");
    assert.equal(result.json.finding.code, "confirmation_required");
    assert.equal(result.json.preflight.ok, true);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate fails preflight when explicit credentials are incomplete", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-real-bucket-gate-"));
  try {
    const result = await runNodeScript("tools/storage/run_storage_object_store_real_bucket_gate.mjs", [
      "--output-dir", outputDir,
      "--preflight-only"
    ], {
      PLATFORM_BLOB_BACKEND: "s3",
      PLATFORM_BLOB_S3_ACCESS_KEY_ID: "test-access-key",
      PLATFORM_BLOB_S3_BUCKET: "foundry-storage-harness",
      PLATFORM_BLOB_S3_SECRET_ACCESS_KEY: ""
    });

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.phase, "preflight");
    assert.equal(result.json.preflight.backend, "s3");
    assert.equal(result.json.preflight.accessKeyConfigured, true);
    assert.equal(result.json.preflight.secretAccessKeyConfigured, false);
    assert.equal(result.json.preflight.credentialsMode, "incomplete");
    assert.equal(result.json.preflight.findings[0]?.code, "credentials_incomplete");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store real bucket gate repeat-count defaults to one status index row", () => {
  const options = realBucketGateInternals.parseArgs([]);
  const statusArgs = realBucketGateInternals.forwardedStatusArgs(options);

  assert.equal(options.repeatCount, 1);
  assert.deepEqual(statusArgs.slice(0, 4), [
    "--min-index-rows",
    "1",
    "--min-distinct-index-report-paths",
    "1"
  ]);
});

test("object store real bucket gate repeat-count requires repeated distinct artifact evidence", () => {
  const options = realBucketGateInternals.parseArgs([
    "--repeat-count", "3",
    "--iterations", "2",
    "--payload-bytes", "4096"
  ]);
  const statusArgs = realBucketGateInternals.forwardedStatusArgs(options);

  assert.equal(options.repeatCount, 3);
  assert.ok(statusArgs.includes("--require-completed-iterations-exact"));
  assert.ok(statusArgs.includes("--require-total-bytes-exact"));
  assert.deepEqual(statusArgs.slice(statusArgs.indexOf("--min-index-rows"), statusArgs.indexOf("--min-index-rows") + 4), [
    "--min-index-rows",
    "3",
    "--min-distinct-index-report-paths",
    "3"
  ]);
});

test("object store real bucket gate supports oversized blob-only streaming evidence", () => {
  const options = realBucketGateInternals.parseArgs([
    "--target", "blob",
    "--iterations", "2",
    "--payload-bytes", String(128 * 1024 * 1024)
  ]);
  const statusArgs = realBucketGateInternals.forwardedStatusArgs(options);

  assert.equal(options.target, "blob");
  assert.ok(statusArgs.includes("--require-buffered-read-skipped"));
  assert.deepEqual(statusArgs.slice(
    statusArgs.indexOf("--require-completed-iterations-exact"),
    statusArgs.indexOf("--require-completed-iterations-exact") + 2
  ), ["--require-completed-iterations-exact", "2"]);
  assert.deepEqual(statusArgs.slice(
    statusArgs.indexOf("--require-total-bytes-exact"),
    statusArgs.indexOf("--require-total-bytes-exact") + 2
  ), ["--require-total-bytes-exact", String(256 * 1024 * 1024)]);
});

test("object store real bucket gate summarizes repeat artifact evidence", () => {
  const evidence = realBucketGateInternals.buildRepeatArtifactEvidence([
    { artifacts: { reportPath: "report-a.json" } },
    { artifacts: { reportPath: "report-b.json" } }
  ], {
    summary: {
      artifactIndex: {
        reportPath: "report-b.json",
        latestIndexReportPath: "report-b.json",
        indexRows: 2,
        distinctIndexReportPaths: 2
      }
    }
  }, 2);

  assert.deepEqual(evidence, {
    repeatCount: 2,
    reportPaths: ["report-a.json", "report-b.json"],
    distinctReportPaths: 2,
    latestSeriesReportPath: "report-b.json",
    statusReportPath: "report-b.json",
    latestSeriesReportMatched: true,
    statusIndexRows: 2,
    statusDistinctIndexReportPaths: 2,
    statusLatestIndexReportPath: "report-b.json"
  });
});

test("object store real bucket gate exposes repeat artifact mismatch", () => {
  const evidence = realBucketGateInternals.buildRepeatArtifactEvidence([
    { artifacts: { reportPath: "report-a.json" } },
    { artifacts: { reportPath: "report-b.json" } }
  ], {
    summary: {
      artifactIndex: {
        reportPath: "report-a.json",
        latestIndexReportPath: "report-a.json",
        indexRows: 2,
        distinctIndexReportPaths: 2
      }
    }
  }, 2);

  assert.equal(evidence.latestSeriesReportMatched, false);
  assert.equal(evidence.statusReportPath, "report-a.json");
  assert.equal(evidence.statusLatestIndexReportPath, "report-a.json");
});

test("object store real bucket gate summarizes repeat performance evidence", () => {
  const options = realBucketGateInternals.parseArgs([
    "--repeat-count", "2",
    "--iterations", "2",
    "--payload-bytes", "1024",
    "--require-min-duration-ms", "100",
    "--min-write-bytes-per-second", "10",
    "--min-read-bytes-per-second", "10",
    "--min-stream-bytes-per-second", "10"
  ]);
  const evidence = realBucketGateInternals.buildRepeatPerformanceEvidence([
    repeatSeriesRun(1, { durationMs: 120, write: 30, read: 40, stream: 50 }),
    repeatSeriesRun(2, { durationMs: 140, write: 20, read: 30, stream: 40 })
  ], options);

  assert.equal(evidence.ok, true);
  assert.equal(evidence.repeatCount, 2);
  assert.equal(evidence.runCount, 2);
  assert.equal(evidence.totalBytes, 8192);
  assert.equal(evidence.totalDurationMs, 260);
  assert.equal(evidence.minDurationMs, 120);
  assert.equal(evidence.maxDurationMs, 140);
  assert.deepEqual(evidence.targets.map((target) => ({
    target: target.target,
    runCount: target.runCount,
    completedIterations: target.completedIterations,
    totalBytes: target.totalBytes,
    minWriteBytesPerSecond: target.minWriteBytesPerSecond
  })), [
    {
      target: "blob",
      runCount: 2,
      completedIterations: 4,
      totalBytes: 4096,
      minWriteBytesPerSecond: 20
    },
    {
      target: "project-resource",
      runCount: 2,
      completedIterations: 4,
      totalBytes: 4096,
      minWriteBytesPerSecond: 20
    }
  ]);
  assert.deepEqual(evidence.findings, []);
});

test("object store real bucket gate rejects weak repeat performance evidence", () => {
  const options = realBucketGateInternals.parseArgs([
    "--repeat-count", "2",
    "--iterations", "2",
    "--payload-bytes", "1024",
    "--require-min-duration-ms", "100",
    "--min-write-bytes-per-second", "10"
  ]);
  const evidence = realBucketGateInternals.buildRepeatPerformanceEvidence([
    repeatSeriesRun(1, { durationMs: 90, totalBytes: 4096, write: 9, read: 40, stream: 50 }),
    repeatSeriesRun(2, { durationMs: 140, totalBytes: 2048, write: 20, read: 30, stream: 40 })
  ], options);

  assert.equal(evidence.ok, false);
  assert.deepEqual(evidence.findings.map((finding) => finding.code), [
    "repeat_duration_not_verified",
    "repeat_throughput_not_verified",
    "repeat_throughput_not_verified",
    "repeat_total_bytes_not_verified"
  ]);
});

test("object store MinIO gate requires confirmation before starting Docker", async () => {
  const result = await runNodeScript("tools/storage/run_storage_object_store_minio_gate.mjs", [
    "--payload-bytes", "131072"
  ]);

  assert.equal(result.exitCode, 1);
  assert.equal(result.json.ok, false);
  assert.equal(result.json.kind, "storage_object_store_minio_gate");
  assert.equal(result.json.phase, "confirmation");
  assert.equal(result.json.finding.code, "confirmation_required");
});

test("object store MinIO gate forwards repeat-count to real bucket gate", () => {
  const options = minioGateInternals.parseArgs([
    "--repeat-count", "4",
    "--iterations", "2",
    "--payload-bytes", "131072",
    "--require-min-duration-ms", "1000"
  ]);
  const args = minioGateInternals.realBucketGateArgs(options, "artifact-output");

  assert.equal(options.repeatCount, 4);
  assert.deepEqual(args.slice(args.indexOf("--repeat-count"), args.indexOf("--repeat-count") + 2), [
    "--repeat-count",
    "4"
  ]);
  assert.deepEqual(args.slice(args.indexOf("--require-min-duration-ms"), args.indexOf("--require-min-duration-ms") + 2), [
    "--require-min-duration-ms",
    "1000"
  ]);
});

test("object store MinIO gate summarizes nested real bucket evidence", () => {
  const evidence = minioGateInternals.summarizeRealBucketGateEvidence({
    repeatCount: 2,
    repeatArtifacts: {
      distinctReportPaths: 2,
      latestSeriesReportMatched: true
    },
    repeatPerformance: {
      ok: true,
      runCount: 2,
      totalBytes: 8192
    },
    status: {
      summary: {
        artifactIndex: {
          verified: true,
          distinctIndexReportPaths: 2,
          indexRows: 2
        },
        completedIterations: 4,
        durationMs: 250,
        progressArtifacts: {
          verified: true
        },
        totalBytes: 8192
      }
    }
  }, {
    keyCount: 0,
    contents: []
  });

  assert.equal(evidence.repeatCount, 2);
  assert.deepEqual(evidence.repeatArtifacts, {
    distinctReportPaths: 2,
    latestSeriesReportMatched: true
  });
  assert.deepEqual(evidence.repeatPerformance, {
    ok: true,
    runCount: 2,
    totalBytes: 8192
  });
  assert.deepEqual(evidence.bucketCleanup, {
    verified: true,
    keyCount: 0,
    contents: []
  });
  assert.deepEqual(evidence.status, {
    artifactIndexDistinctReportPaths: 2,
    artifactIndexRows: 2,
    artifactIndexVerified: true,
    completedIterations: 4,
    durationMs: 250,
    progressArtifactsVerified: true,
    totalBytes: 8192
  });
});

test("object store MinIO gate summarizes failed real bucket child status evidence", () => {
  const evidence = minioGateInternals.summarizeRealBucketGateEvidence({
    repeatCount: 2,
    repeatArtifacts: {
      distinctReportPaths: 1,
      latestSeriesReportMatched: false
    },
    repeatPerformance: {
      ok: false,
      findings: [{ code: "repeat_duration_not_verified" }]
    },
    child: {
      summary: {
        artifactIndex: {
          verified: false,
          distinctIndexReportPaths: 1,
          indexRows: 2
        },
        completedIterations: 4,
        durationMs: 90,
        progressArtifacts: {
          verified: true
        },
        totalBytes: 8192
      }
    }
  });

  assert.equal(evidence.repeatCount, 2);
  assert.equal(evidence.repeatArtifacts.latestSeriesReportMatched, false);
  assert.deepEqual(evidence.repeatPerformance, {
    ok: false,
    findings: [{ code: "repeat_duration_not_verified" }]
  });
  assert.equal(evidence.status.artifactIndexVerified, false);
  assert.equal(evidence.status.artifactIndexDistinctReportPaths, 1);
});

test("object store series harness rejects oversized iteration configuration as JSON", async () => {
  const result = await runHarness("tools/storage/run_storage_object_store_series_harness.ts", {
    PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS: "1001"
  });

  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.json, {
    ok: false,
    kind: "storage_object_store_series_harness",
    error: "PLATFORM_STORAGE_OBJECT_STORE_SERIES_ITERATIONS must be <= 1000"
  });
});
