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

test("object store series status accepts allowed skipped latest artifact", async () => {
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
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--allow-skipped",
      "--require-target", "blob",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.targets[0]?.skipped, true);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status fails strict thresholds", async () => {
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
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--require-target", "both",
      "--min-completed-iterations", "1",
      "--min-completed-iterations-per-target", "1",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.deepEqual(
      result.json.findings.map((finding) => finding.code),
      [
        "insufficient_completed_iterations",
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

test("object store series status enforces freshness threshold", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: "2020-01-01T00:00:00.000Z",
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          cleanup: {
            deleted: true,
            remainingBlobs: 0,
            secondDeleteDeleted: false
          },
          headObjectMs: 12,
          objectMetadata: {
            harness: "storage_object_store_harness",
            sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            sizeBytes: "1024",
            storageArea: "blobs"
          },
          payloadBytes: 1024,
          sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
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
      "--require-finished-within-ms", "1",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "stale_evidence");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status accepts fresh latest artifact", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        averageReadBytesPerSecond: 2048,
        averageStreamBytesPerSecond: 2048,
        averageWriteBytesPerSecond: 2048,
        completedIterations: 1,
        iterations: [{
          backend: "s3",
          blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          bucket: "foundry-storage-harness",
          cleanup: {
            deleted: true,
            remainingBlobs: 0,
            secondDeleteDeleted: false
          },
          headObjectMs: 12,
          objectMetadata: {
            harness: "storage_object_store_harness",
            sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            sizeBytes: "1024",
            storageArea: "blobs"
          },
          payloadBytes: 1024,
          sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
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
      "--min-completed-iterations", "1",
      "--min-total-bytes", "1024",
      "--min-write-bytes-per-second", "1024",
      "--min-read-bytes-per-second", "1024",
      "--min-stream-bytes-per-second", "1024",
      "--require-backend", "s3",
      "--require-cleanup",
      "--require-iteration-integrity",
      "--require-object-metadata",
      "--require-unique-objects",
      "--require-finished-within-ms", "60000",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.deepEqual(result.json.findings, []);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status accepts minimum duration evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      durationMs: 2500,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          iteration: 1,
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
      "--require-min-duration-ms", "2000",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.durationMs, 2500);
    assert.deepEqual(result.json.findings, []);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status rejects insufficient duration evidence", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 1,
      durationMs: 1000,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [{
        completedIterations: 1,
        iterations: [{
          blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          iteration: 1,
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
      "--require-min-duration-ms", "2000",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "insufficient_duration");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status accepts unique objects across iterations", async () => {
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
            blobRef: "s3://platform-blobs/foundry-platform/object-store-harness/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            iteration: 2,
            sha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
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

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.deepEqual(result.json.findings, []);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile accepts complete artifact", async () => {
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
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.deepEqual(result.json.findings, []);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile accepts required payload bytes", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a", { payloadBytes: 131072 }),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 131072 })
      ],
      totalBytes: 262144
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      payloadBytes: 131072,
      runPlan: {
        backend: "s3",
        bucketConfigured: true,
        endpointConfigured: false,
        outputDir,
        payloadBytes: "131072",
        requireConfig: true
      }
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--require-completed-iterations-exact", "2",
      "--require-target-completed-iterations-exact", "1",
      "--require-payload-bytes", "131072",
      "--require-target-total-bytes-exact", "131072",
      "--require-total-bytes-exact", "262144",
      "--strict"
    ]);

    assert.equal(result.exitCode, 0);
    assert.equal(result.json.ok, true);
    assert.equal(result.json.summary.progressArtifacts.runPlan.payloadBytes, "131072");
    assert.deepEqual(result.json.findings, []);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects target completed iteration mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a", { payloadBytes: 131072 }),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 131072 })
      ],
      totalBytes: 262144
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      payloadBytes: 131072,
      runPlan: {
        backend: "s3",
        bucketConfigured: true,
        endpointConfigured: false,
        outputDir,
        payloadBytes: "131072",
        requireConfig: true
      }
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--require-completed-iterations-exact", "2",
      "--require-target-completed-iterations-exact", "2",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "target_completed_iterations_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects completed iteration mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a", { payloadBytes: 131072 }),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 131072 })
      ],
      totalBytes: 262144
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      payloadBytes: 131072,
      runPlan: {
        backend: "s3",
        bucketConfigured: true,
        endpointConfigured: false,
        outputDir,
        payloadBytes: "131072",
        requireConfig: true
      }
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--require-completed-iterations-exact", "4",
      "--require-target-completed-iterations-exact", "1",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "completed_iterations_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects target total byte mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a", { payloadBytes: 131072 }),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 131072 })
      ],
      totalBytes: 262144
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      payloadBytes: 131072,
      runPlan: {
        backend: "s3",
        bucketConfigured: true,
        endpointConfigured: false,
        outputDir,
        payloadBytes: "131072",
        requireConfig: true
      }
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--require-payload-bytes", "131072",
      "--require-target-total-bytes-exact", "262144",
      "--require-total-bytes-exact", "262144",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "target_total_bytes_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects exact total byte mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a", { payloadBytes: 131072 }),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 131072 })
      ],
      totalBytes: 262144
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"], {
      payloadBytes: 131072,
      runPlan: {
        backend: "s3",
        bucketConfigured: true,
        endpointConfigured: false,
        outputDir,
        payloadBytes: "131072",
        requireConfig: true
      }
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--require-payload-bytes", "131072",
      "--require-total-bytes-exact", "524288",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings[0]?.code, "total_bytes_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects payload byte mismatch", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 2,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a", { payloadBytes: 1024 }),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 1024 })
      ],
      totalBytes: 2048
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--require-payload-bytes", "131072",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "payload_bytes_not_verified"));
    assert.ok(result.json.findings.some((finding) => finding.code === "run_plan_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects missing progress artifacts", async () => {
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
        "missing_progress_artifacts",
        "missing_progress_artifacts"
      ]
    );
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects missing series finished progress", async () => {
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
      omitSeriesFinished: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_artifacts_mismatch" &&
      finding.message.includes("series_finished")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects failed series progress", async () => {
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
      includeSeriesFailed: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_artifacts_failed_iterations"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects duplicate series finished progress", async () => {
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
      duplicateSeriesFinished: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_artifacts_mismatch" &&
      finding.message.includes("duplicate series_finished")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects non-final series finished progress", async () => {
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
      appendProgressAfterSeriesFinished: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_artifacts_mismatch" &&
      finding.message.includes("series_finished is not the final row")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects series finished summary mismatch", async () => {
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
      seriesFinishedTotalBytesMismatch: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_series_mismatch"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects progress sequence mismatch", async () => {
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
      breakProgressSequence: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_sequence_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
