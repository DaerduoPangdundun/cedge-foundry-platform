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

test("object store series status real-bucket profile rejects non-initial series started progress", async () => {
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
      prependProgressBeforeSeriesStarted: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_lifecycle_not_verified" &&
      finding.message.includes("first row must be series_started")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects non-final target finished progress", async () => {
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
      appendTargetProgressAfterTargetFinished: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_lifecycle_not_verified" &&
      finding.message.includes("target blob progress last row must be target_finished")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects invalid progress recordedAt", async () => {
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
      invalidRecordedAt: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_recorded_at_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects non-monotonic progress recordedAt", async () => {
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
      nonMonotonicRecordedAt: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_recorded_at_not_verified" &&
      finding.message.includes("earlier than the previous progress row")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects duplicate series started progress", async () => {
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
      duplicateSeriesStarted: true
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
      finding.message.includes("duplicate series_started")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects unsupported progress event", async () => {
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
      unsupportedProgressEvent: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_event_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects unsupported progress kind", async () => {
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
      unsupportedProgressKind: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_kind_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects missing iteration started progress", async () => {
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
      omitIterationStartedForTarget: "blob"
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_iteration_lifecycle_not_verified" &&
      finding.message.includes("missing iteration_started")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects iteration started after completed progress", async () => {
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
      putIterationStartedAfterCompletedForTarget: "blob"
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "progress_iteration_lifecycle_not_verified" &&
      finding.message.includes("starts after its completed row")
    ));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects target started order mismatch", async () => {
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
      reverseTargetProgressOrder: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_target_order_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects extra report target", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "storage-object-store-series-status-"));
  try {
    await writeSeriesLatest(outputDir, {
      completedIterations: 3,
      finishedAt: new Date().toISOString(),
      requestedIterations: 1,
      targets: [
        realBucketTarget("blob", "s3", "a"),
        realBucketTarget("project-resource", "s3", "b"),
        realBucketTarget("extra-target", "s3", "c")
      ],
      totalBytes: 3072
    });
    await writeSeriesArtifactIndex(outputDir);
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource", "extra-target"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "target_set_not_verified"));
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects extra progress target", async () => {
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
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource", "extra-target"], {
      startTargets: ["blob", "project-resource"]
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_target_order_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects stray progress target row", async () => {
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
      appendStrayTargetProgressRow: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_target_set_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects start target order mismatch", async () => {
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
      startTargets: ["project-resource", "blob"]
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_start_targets_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects series started targets mismatch", async () => {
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
      seriesStartedTargets: ["blob"]
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_series_targets_not_verified"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects target started requested iterations mismatch", async () => {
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
      targetStartedRequestedIterationsMismatch: true
    });
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) => finding.code === "progress_target_started_mismatch"));
    assert.equal(result.json.summary.progressArtifacts.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects missing artifact index", async () => {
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
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.equal(result.json.findings.at(-1)?.code, "artifact_index_not_verified");
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects latest artifact path drift", async () => {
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
    await writeSeriesArtifactIndex(outputDir, {
      latestArtifacts: {
        outputDir: join(outputDir, "wrong-output")
      }
    });
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("latest report artifacts.outputDir")
    ));
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects timestamped artifact path drift", async () => {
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
    await writeSeriesArtifactIndex(outputDir, {
      timestampedArtifacts: {
        latestPath: join(outputDir, "wrong-latest.json")
      }
    });
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("timestamped report artifacts.latestPath")
    ));
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects timestamped report target mismatch", async () => {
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
    await writeSeriesArtifactIndex(outputDir, {
      timestampedReportTargets: [
        realBucketTarget("blob", "s3", "a"),
        realBucketTarget("project-resource", "s3", "b", { payloadBytes: 2048 })
      ]
    });
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("timestamped report targets")
    ));
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects artifact index target mismatch", async () => {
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
    await writeSeriesArtifactIndex(outputDir, {
      indexTargets: [
        { completedIterations: 1, skipped: false, target: "blob", totalBytes: 1024 },
        { completedIterations: 1, skipped: false, target: "project-resource", totalBytes: 2048 }
      ]
    });
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("series index targets")
    ));
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects stale latest index row", async () => {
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
    await writeSeriesArtifactIndex(outputDir, {
      appendStaleIndexRow: true
    });
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("latest row")
    ));
    assert.equal(result.json.summary.artifactIndex.latestIndexReportPath, join(outputDir, "stale-report.json"));
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test("object store series status real-bucket profile rejects latest index row summary drift", async () => {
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
    await writeSeriesArtifactIndex(outputDir, {
      appendLatestIndexRowSummaryDrift: true
    });
    await writeSeriesProgressArtifacts(outputDir, ["blob", "project-resource"]);
    const result = await runNodeScript("tools/storage/check_storage_object_store_series_status.mjs", [
      "--output-dir", outputDir,
      "--profile", "real-bucket",
      "--strict"
    ]);

    assert.equal(result.exitCode, 1);
    assert.equal(result.json.ok, false);
    assert.ok(result.json.findings.some((finding) =>
      finding.code === "artifact_index_not_verified" &&
      finding.message.includes("series index latest row totalBytes")
    ));
    assert.equal(result.json.summary.artifactIndex.latestIndexReportPath, join(outputDir, "storage-object-store-series-test-report.json"));
    assert.equal(result.json.summary.artifactIndex.verified, false);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
