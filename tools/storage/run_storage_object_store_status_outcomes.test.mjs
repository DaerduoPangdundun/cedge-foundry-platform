import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { testInternals as minioGateInternals } from "./run_storage_object_store_minio_gate.mjs";
import { testInternals as realBucketGateInternals } from "./run_storage_object_store_real_bucket_gate.mjs";

import {
  runNodeScript,
  writeSeriesLatest,
  writeSeriesArtifactIndex,
  writeSeriesProgressArtifacts,
  realBucketTarget
} from "./run_storage_object_store_harness.test_support.mjs";

test("object store series status accepts oversized blob streaming evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [realBucketTarget("blob", "s3", "a", {
        bufferedReadSkipped: true,
        payloadBytes: 128 * 1024 * 1024
      })],
      totalBytes: 128 * 1024 * 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-buffered-read-skipped",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status rejects oversized blob evidence without a streaming-only read", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [realBucketTarget("blob", "s3", "a", {
        payloadBytes: 128 * 1024 * 1024
      })],
      totalBytes: 128 * 1024 * 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-buffered-read-skipped",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.ok(result.json.findings.some((finding) => finding.code === "buffered_read_skip_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status enforces minimum index rows without explicit artifact flag", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [realBucketTarget("blob", "s3", "a")],
      totalBytes: 1024
    });
    await writeSeriesArtifactIndex(outputDir);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--min-index-rows", "2",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("series index rows 1 is below 2")
    ));
    assert.equal(result.json.summary.artifactIndex.indexRows, 1);
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status enforces minimum distinct index report paths without explicit artifact flag", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [realBucketTarget("blob", "s3", "a")],
      totalBytes: 1024
    });
    await writeSeriesArtifactIndex(outputDir);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--min-distinct-index-report-paths", "2",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("series index distinct reportPaths 1 is below 2")
    ));
    assert.equal(result.json.summary.artifactIndex.distinctIndexReportPaths, 1);
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status accepts minimum index row and distinct report path evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [realBucketTarget("blob", "s3", "a")],
      totalBytes: 1024
    });
    await writeSeriesArtifactIndex(outputDir, {
      prependHistoricalIndexRows: 1
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--min-index-rows", "2",
      "--min-distinct-index-report-paths", "2",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.artifactIndex.indexRows, 2);
    assert.equal(result.json.summary.artifactIndex.distinctIndexReportPaths, 2);
    assert.equal(result.json.summary.artifactIndex.latestIndexReportPath, join(outputDir, "storage-object-store-series-test-report.json"));
    assert.equal(result.json.summary.artifactIndex.verified, true);
    assert.deepEqual(result.json.findings, []);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects non-object-store run plan", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a"),
        realBucketTarget("project-resource", "s3", "b")
      ],
      totalBytes: 2048
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      runPlan: {
        backend: "local-fs",
        bucketConfigured: false,
        endpointConfigured: false,
        outputDir,
        payloadBytes: "",
        requireConfig: false
      }
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.deepEqual(
      result.json.findings.map((finding) => finding.code),
      [
        "run_plan_not_verified",
        "run_plan_not_verified",
        "run_plan_not_verified"
      ]
    );
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects progress iteration mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a"),
        realBucketTarget("project-resource", "s3", "b")
      ],
      totalBytes: 2048
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      progressMismatch: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings.at(-1)?.code, "progress_iteration_mismatch");
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects progress target mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a"),
        realBucketTarget("project-resource", "s3", "b")
      ],
      totalBytes: 2048
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      targetMismatch: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings.at(-1)?.code, "progress_target_mismatch");
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects skipped artifacts", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 0,
      requestedIterations: 2,
      targets: [{
        completedIterations: 0,
        reason: "PLATFORM_BLOB_BACKEND is local-fs",
        skipped: true,
        target: "blob"
      }],
      totalBytes: 0
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob"], { requestedIterations: 2, skipped: true });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.deepEqual(
      result.json.findings.map((finding) => finding.code),
      [
        "insufficient_completed_iterations",
        "insufficient_total_bytes",
        "target_set_not_verified",
        "target_skipped",
        "insufficient_target_iterations",
        "missing_target"
      ]
    );
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails when iterations reuse object evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 2,
      targets: [{
        completedIterations: 2,
        iterations: [
          {
            blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            iteration: 1,
            sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
          },
          {
            blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            iteration: 2,
            sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
          }
        ],
        skipped: false,
        target: "blob",
        totalBytes: 2048
      }],
      totalBytes: 2048
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-unique-objects",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "unique_object_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails when blob object metadata is not verified", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          objectMetadata: {
            harness: "storage_object_store_harness",
            sha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            sizeBytes: "1024",
            storageArea: "blobs"
          },
          iteration: 1,
          payloadBytes: 1024,
          sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        }],
        skipped: false,
        target: "blob",
        totalBytes: 1024
      }],
      totalBytes: 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-object-metadata",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "object_metadata_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails when project resource object metadata is not verified", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          objectMetadata: {
            fileId: "file-wrong",
            projectId: "project-1",
            resourceId: "resource-1",
            sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            sizeBytes: "1024",
            storageArea: "blobs"
          },
          iteration: 1,
          payloadBytes: 1024,
          project: {
            fileId: "file-1",
            projectId: "project-1",
            resourceId: "resource-1"
          },
          sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        }],
        skipped: false,
        target: "project-resource",
        totalBytes: 1024
      }],
      totalBytes: 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "project-resource",
      "--require-object-metadata",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "object_metadata_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails when backend evidence is not verified", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          backend: "local-fs",
          blobRef: "local://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          bucket: "",
          iteration: 1
        }],
        skipped: false,
        target: "blob",
        totalBytes: 1024
      }],
      totalBytes: 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-backend", "s3,oss",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "backend_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails when iteration integrity is not verified", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          blobRef: "",
          headObjectMs: 0,
          iteration: 1,
          payloadBytes: 1024,
          sha256: "not-a-sha"
        }],
        skipped: false,
        target: "blob",
        totalBytes: 1024
      }],
      totalBytes: 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-iteration-integrity",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "iteration_integrity_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails throughput thresholds", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        averageReadBytesPerSecond: 20,
        averageStreamBytesPerSecond: 30,
        averageWriteBytesPerSecond: 10,
        completedIterations: 1,
        skipped: false,
        target: "blob",
        totalBytes: 1024
      }],
      totalBytes: 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--min-write-bytes-per-second", "100",
      "--min-read-bytes-per-second", "100",
      "--min-stream-bytes-per-second", "100",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.deepEqual(
      result.json.findings.map((finding) => finding.code),
      [
        "insufficient_write_throughput",
        "insufficient_read_throughput",
        "insufficient_stream_throughput"
      ]
    );
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails when cleanup is not verified", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          cleanup: {
            deleted: true,
            remainingBlobs: 1,
            secondDeleteDeleted: false
          },
          iteration: 1
        }],
        skipped: false,
        target: "blob",
        totalBytes: 1024
      }],
      totalBytes: 1024
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "blob",
      "--require-cleanup",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "cleanup_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
