import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { runDockerVolumeRetirementPlan } from "./plan_foundry_platform_docker_volume_retirement.mjs";

const SHA = "d".repeat(64);

function audit() {
  return {
    kind: "foundry_docker_volume_ownership_audit",
    checkedAt: "2026-08-10T08:04:22.812Z",
    summary: { inventorySha256: SHA, sizeInventorySha256: "e".repeat(64), volumeCount: 1 },
    volumes: [{
      name: "external_cache_volume",
      bytes: 8192,
      createdAt: "2026-05-03T16:47:51.000Z",
      driver: "local",
      scope: "local",
      ownership: "external_or_unknown",
      dataRisk: "unknown",
      active: false,
      referenceCount: 0,
      declaredByCompose: false,
      currentFoundryPostgresData: false
    }]
  };
}

test("retirement planner writes a hash-pinned review artifact and never authorizes deletion", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-plan-"));
  try {
    const result = await runDockerVolumeRetirementPlan({
      volumes: ["external_cache_volume"],
      outputDir: "artifacts/plans",
      expectedInventorySha256: SHA,
      writeArtifacts: true
    }, {
      root,
      runAudit: async () => audit(),
      now: () => new Date("2026-08-10T09:00:00.000Z")
    });
    assert.equal(result.execution.deletionSupportedByThisTool, true);
    assert.equal(result.execution.requiresRecoveryEvidence, true);
    assert.equal(result.selection.candidates[0].deletionAuthorized, false);
    const artifact = JSON.parse(await readFile(result.artifacts.reportPath, "utf8"));
    assert.equal(artifact.planSha256, result.planSha256);
    assert.equal(artifact.audit.inventorySha256, SHA);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
