import assert from "node:assert/strict";
import { mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  PLATFORM_PERSISTENCE_SCALE_EVIDENCE_MAX_BYTES,
  readPlatformPersistenceScaleEvidenceStatus
} from "./platform_persistence_scale_evidence.js";

describe("readPlatformPersistenceScaleEvidenceStatus", () => {
  it("resolves the evidence store from the platform root", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "foundry-platform-root-"));
    const outputDir = join(rootDir, "artifacts", "db-scale-evidence");
    const snapshotOutputDir = join(rootDir, "artifacts", "db-scale-snapshots");
    await mkdir(outputDir, { recursive: true });
    await mkdir(snapshotOutputDir, { recursive: true });
    await writeFile(join(outputDir, "latest.json"), JSON.stringify({
      startedAt: "2026-07-15T00:00:00.000Z",
      completedAt: "2026-07-15T01:00:00.000Z",
      runManifest: { profile: "multi-hour" },
      summary: {
        status: "ok",
        queryPlanOkSnapshots: 36,
        benchmarkOkSnapshots: 36,
        archiveProbeFamilies: 17,
        archiveProbeExportedRows: 85_000,
        archiveProbeResidualRows: 0
      }
    }), "utf8");
    await writeFile(join(snapshotOutputDir, "latest.json"), JSON.stringify({
      checkedAt: "2026-07-15T01:55:00.000Z",
      summary: {
        status: "ok",
        plannedChecks: 10,
        attentionChecks: 0,
        criticalChecks: 0,
        productionReviewStatus: "ok",
        productionReviewCheckedQueries: 81,
        productionReviewAttentionQueries: 0,
        partitionMaintenanceStatus: "noop",
        partitionParentRebuildFamilies: 0,
        partitionDeferredParentRebuildFamilies: 2
      }
    }), "utf8");

    try {
      const status = await readPlatformPersistenceScaleEvidenceStatus({
        rootDir,
        now: "2026-07-15T02:00:00.000Z"
      });

      assert.equal(status.status, "ok");
      assert.equal(status.requiredCompletedFreshnessStatus, "fresh");
      assert.equal(status.requiredCompletedRunProfile, "multi-hour");
      assert.equal(status.latest?.queryPlanOkSnapshots, 36);
      assert.equal(status.latest?.archiveProbeResidualRows, 0);
      assert.equal(status.latestSnapshot?.status, "ok");
      assert.equal(status.latestSnapshot?.productionReviewCheckedQueries, 81);
      assert.equal(status.latestSnapshot?.partitionDeferredParentRebuildFamilies, 2);
      assert.equal(status.outputDir, outputDir);
      assert.equal(status.snapshotOutputDir, snapshotOutputDir);
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });

  it("fails closed on future evidence timestamps", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "foundry-platform-scale-future-"));
    const outputDir = join(rootDir, "artifacts", "db-scale-evidence");
    const snapshotOutputDir = join(rootDir, "artifacts", "db-scale-snapshots");
    await mkdir(outputDir, { recursive: true });
    await mkdir(snapshotOutputDir, { recursive: true });
    await writeFile(join(outputDir, "latest.json"), JSON.stringify({
      completedAt: "2026-07-16T00:00:00.000Z",
      runManifest: { profile: "multi-hour" },
      summary: { status: "ok" }
    }));
    await writeFile(join(snapshotOutputDir, "latest.json"), JSON.stringify({
      checkedAt: "2026-07-16T00:00:00.000Z",
      summary: { status: "ok" }
    }));
    try {
      const status = await readPlatformPersistenceScaleEvidenceStatus({
        rootDir,
        now: "2026-07-15T00:00:00.000Z"
      });
      assert.equal(status.status, "critical");
      assert.equal(status.requiredCompletedFreshnessStatus, "missing");
      assert.equal(status.findings.some((finding) => finding.code === "scale_evidence_completed_run_timestamp_future"), true);
      assert.equal(status.findings.some((finding) => finding.code === "scale_snapshot_checked_at_future"), true);
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });

  it("rejects oversized scale evidence before parsing", async () => {
    const rootDir = await mkdtemp(join(tmpdir(), "foundry-platform-scale-oversized-"));
    const outputDir = join(rootDir, "artifacts", "db-scale-evidence");
    await mkdir(outputDir, { recursive: true });
    const path = join(outputDir, "latest.json");
    await writeFile(path, "{}");
    const handle = await open(path, "r+");
    try {
      await handle.truncate(PLATFORM_PERSISTENCE_SCALE_EVIDENCE_MAX_BYTES + 1);
    } finally {
      await handle.close();
    }
    try {
      const status = await readPlatformPersistenceScaleEvidenceStatus({ rootDir });
      assert.equal(status.status, "critical");
      assert.equal(status.findings.some((finding) => finding.code === "scale_evidence_artifact_unreadable"), true);
    } finally {
      await rm(rootDir, { recursive: true, force: true });
    }
  });
});
