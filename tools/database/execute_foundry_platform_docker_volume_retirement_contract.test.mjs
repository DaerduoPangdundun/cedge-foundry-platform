import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";

import {
  assertExactVolumeConfirmations,
  buildDockerVolumeRetirementEvidence,
  parseDockerVolumeRetirementExecutionArgs,
  verifyExactDockerVolumeRetirementEvidence,
  verifyDockerVolumeRetirementEvidence,
  verifyDockerVolumeRetirementPlanAgainstAudit,
  verifyDockerVolumeRetirementPlanIntegrity,
  verifyDockerVolumeRetirementTarget
} from "./execute_foundry_platform_docker_volume_retirement_contract.mjs";
import { buildDockerVolumeRetirementPlan } from "./platform_docker_volume_retirement_contract.mjs";

const INVENTORY_SHA = "1".repeat(64);

function candidate(name = "external_data") {
  return {
    name,
    bytes: 8192,
    createdAt: "2026-08-10T07:00:00.000Z",
    driver: "local",
    scope: "local",
    composeProject: "external",
    composeVolume: name,
    ownership: "external_compose_project",
    dataRisk: "medium",
    active: false,
    referenceCount: 0,
    declaredByCompose: false,
    currentFoundryPostgresData: false
  };
}

function flatnodeCandidate(name = "nominatim-flatnode") {
  return {
    ...candidate(name),
    composeProject: "nominatim",
    composeVolume: "flatnode",
    dataRisk: "unknown"
  };
}

function protectedVolumes() {
  return [
    { name: "foundry_platform_foundry_platform_postgres_data", active: true, declaredByCompose: true, ownership: "foundry_project", currentFoundryPostgresData: true },
    { name: "foundry_platform_map_postgis_data_v2", active: true, declaredByCompose: true, ownership: "foundry_project" },
    { name: "foundry_platform_nominatim_data_v1", active: true, declaredByCompose: true, ownership: "foundry_project" }
  ];
}

function audit(candidates = [candidate()]) {
  const volumes = [...candidates, ...protectedVolumes()];
  return {
    kind: "foundry_docker_volume_ownership_audit",
    checkedAt: "2026-08-10T08:00:00.000Z",
    summary: {
      inventorySha256: INVENTORY_SHA,
      sizeInventorySha256: "2".repeat(64),
      volumeCount: volumes.length,
      currentPostgresVolumeCount: 1
    },
    volumes
  };
}

function plan(candidates = [candidate()]) {
  return buildDockerVolumeRetirementPlan(audit(candidates), candidates.map((item) => item.name), {
    generatedAt: "2026-08-10T08:00:00.000Z"
  });
}

function archiveEvidence(sourcePlan, volumeName = "external_data", overrides = {}) {
  return buildDockerVolumeRetirementEvidence(sourcePlan, volumeName, {
    mode: "verified_archive",
    archiveArtifact: `artifacts/volume-archives/${volumeName}.tar.enc`,
    archiveSha256: "7".repeat(64),
    archiveSizeBytes: 4096,
    restoreVerifiedAt: "2026-08-10T08:30:00.000Z",
    restoredStreamSha256: "8".repeat(64),
    restoreManifestArtifact: `artifacts/volume-archives/${volumeName}-manifest.json`,
    restoreManifestSha256: "9".repeat(64),
    ...overrides
  }, {
    approvedBy: "storage-owner",
    approvedAt: "2026-08-10T08:40:00.000Z",
    reason: "Verified encrypted archive and restore drill are complete."
  }, { issuedAt: "2026-08-10T08:45:00.000Z" });
}

function rebuildEvidence(sourcePlan, volumeName = "nominatim-flatnode", overrides = {}) {
  const sourceSha256 = "a".repeat(64);
  return buildDockerVolumeRetirementEvidence(sourcePlan, volumeName, {
    mode: "verified_rebuild_contract",
    rebuildRoot: resolve(tmpdir(), "external-nominatim-owner"),
    sourceArtifact: "artifacts/nominatim/source.osm.pbf",
    sourceArtifactBytes: 8192,
    sourceArtifactSha256: sourceSha256,
    expectedSourceSha256: sourceSha256,
    runbookArtifact: "artifacts/nominatim/rebuild.md",
    runbookArtifactBytes: 1024,
    runbookSha256: "b".repeat(64),
    composeArtifact: "docker/nominatim/docker-compose.multi-region.yml",
    composeArtifactBytes: 2048,
    composeArtifactSha256: "d".repeat(64),
    composeService: "nominatim-shanghai",
    composeBinding: {
      serviceName: "nominatim-shanghai",
      composeProject: "nominatim",
      composeVolume: "flatnode",
      sourceMount: "../martin/data/shanghai.osm.pbf",
      pbfTarget: "/nominatim/data/shanghai.osm.pbf",
      serviceImage: "mediagis/nominatim:5.1",
      rebuildImageRepository: "mediagis/nominatim"
    },
    rebuildImageDigest: `mediagis/nominatim@sha256:${"c".repeat(64)}`,
    owner: "map-platform-owner",
    lastVerifiedAt: "2026-08-10T08:30:00.000Z",
    ...overrides
  }, {
    approvedBy: "storage-owner",
    approvedAt: "2026-08-10T08:40:00.000Z",
    reason: "Verified exact rebuild inputs and approved retirement."
  }, { issuedAt: "2026-08-10T08:45:00.000Z" });
}

test("retirement execution parser keeps apply behind every explicit authority", () => {
  assert.deepEqual(parseDockerVolumeRetirementExecutionArgs(["--plan", "plan.json"]), {
    apply: false,
    confirmedVolumes: [],
    evidencePaths: [],
    planPath: "plan.json"
  });
  assert.throws(() => parseDockerVolumeRetirementExecutionArgs(["--plan", "plan.json", "--apply"]), /expect-plan-sha256/);
  assert.throws(() => parseDockerVolumeRetirementExecutionArgs([
    "--plan", "plan.json", "--apply", "--expect-plan-sha256", INVENTORY_SHA
  ]), /one --evidence/);
  assert.throws(() => parseDockerVolumeRetirementExecutionArgs([
    "--plan", "plan.json", "--acknowledge-no-recovery"
  ]), /has been retired/);
  const parsed = parseDockerVolumeRetirementExecutionArgs([
    "--plan", "plan.json", "--apply", "--expect-plan-sha256", INVENTORY_SHA,
    "--evidence", "evidence.json", "--confirm-volume", "external_data"
  ]);
  assert.equal(parsed.apply, true);
  assert.deepEqual(parsed.confirmedVolumes, ["external_data"]);
  assert.deepEqual(parsed.evidencePaths, ["evidence.json"]);
});

test("retirement execution verifies plan integrity and freshness", () => {
  const source = plan();
  assert.equal(verifyDockerVolumeRetirementPlanIntegrity(source, {
    expectedPlanSha256: source.planSha256,
    now: new Date("2026-08-10T09:00:00.999Z")
  }), source);
  assert.throws(() => verifyDockerVolumeRetirementPlanIntegrity({ ...source, status: "ready" }, {
    now: "2026-08-10T09:00:00.000Z"
  }), /does not match its SHA-256/);
  assert.throws(() => verifyDockerVolumeRetirementPlanIntegrity(source, {
    expectedPlanSha256: "3".repeat(64),
    now: "2026-08-10T09:00:00.000Z"
  }), /does not match --expect/);
  assert.throws(() => verifyDockerVolumeRetirementPlanIntegrity(source, {
    now: "2026-08-12T09:00:00.000Z"
  }), /older than 24 hours/);
  assert.throws(() => verifyDockerVolumeRetirementPlanIntegrity(source, {
    now: "2026-08-10T07:54:59.000Z"
  }), /timestamp is invalid/);
});

test("retirement execution binds the complete initial audit and each live target", () => {
  const sourceCandidate = candidate();
  const sourcePlan = plan([sourceCandidate]);
  assert.equal(verifyDockerVolumeRetirementPlanAgainstAudit(sourcePlan, audit([sourceCandidate])).length, 1);
  assert.equal(verifyDockerVolumeRetirementTarget(sourcePlan.selection.candidates[0], audit([sourceCandidate])).name, sourceCandidate.name);
  assert.throws(() => verifyDockerVolumeRetirementPlanAgainstAudit(sourcePlan, {
    ...audit([sourceCandidate]),
    summary: { ...audit([sourceCandidate]).summary, inventorySha256: "4".repeat(64) }
  }), /inventory differs/);
  assert.throws(() => verifyDockerVolumeRetirementTarget(sourcePlan.selection.candidates[0], audit([{
    ...sourceCandidate,
    active: true,
    referenceCount: 1
  }])), /active_container_reference/);
  const missingMap = audit([sourceCandidate]);
  missingMap.volumes = missingMap.volumes.filter((item) => item.name !== "foundry_platform_map_postgis_data_v2");
  assert.throws(() => verifyDockerVolumeRetirementPlanAgainstAudit(sourcePlan, missingMap), /not live or declared/);
});

test("retirement execution requires an exact per-volume confirmation set", () => {
  const sourcePlan = plan([candidate("external_a"), candidate("external_b")]);
  assert.doesNotThrow(() => assertExactVolumeConfirmations(sourcePlan, ["external_b", "external_a"]));
  assert.throws(() => assertExactVolumeConfirmations(sourcePlan, ["external_a"]), /exactly match/);
  assert.throws(() => assertExactVolumeConfirmations(sourcePlan, ["external_a", "unexpected"]), /exactly match/);
});

test("retirement execution requires exact, fresh, plan-bound recovery evidence", () => {
  const sourcePlan = plan();
  const evidence = archiveEvidence(sourcePlan);
  const summary = verifyDockerVolumeRetirementEvidence(sourcePlan, evidence, {
    now: "2026-08-10T09:00:00.000Z"
  });
  assert.equal(summary.volumeName, "external_data");
  assert.equal(summary.recoveryMode, "verified_archive");
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, {
    ...evidence,
    schema: "foundry-platform-docker-volume-retirement-evidence/v2"
  }, { now: "2026-08-10T09:00:00.000Z" }), /schema is unsupported/);
  assert.deepEqual(verifyExactDockerVolumeRetirementEvidence(sourcePlan, [evidence], {
    now: "2026-08-10T09:00:00.000Z"
  }), [summary]);
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, {
    ...evidence,
    evidenceSha256: "9".repeat(64)
  }, { now: "2026-08-10T09:00:00.000Z" }), /does not match its SHA-256/);
  const twoPlan = plan([candidate("external_a"), candidate("external_b")]);
  assert.throws(() => verifyExactDockerVolumeRetirementEvidence(twoPlan, [
    archiveEvidence(twoPlan, "external_a")
  ], { now: "2026-08-10T09:00:00.000Z" }), /exactly one item/);
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, archiveEvidence(sourcePlan, "external_data", {
    mode: "verified_rebuild_contract"
  }), { now: "2026-08-10T09:00:00.000Z" }), /content does not match|not allowed/);
});

test("retirement evidence v4 rejects the retired repository-local and text-only rebuild contracts", () => {
  const sourcePlan = plan([flatnodeCandidate()]);
  const valid = rebuildEvidence(sourcePlan);
  const summary = verifyDockerVolumeRetirementEvidence(sourcePlan, valid, {
    now: "2026-08-10T09:00:00.000Z"
  });
  assert.equal(summary.recoveryMode, "verified_rebuild_contract");

  const weak = buildDockerVolumeRetirementEvidence(sourcePlan, "nominatim-flatnode", {
    mode: "verified_rebuild_contract",
    sourceContract: "https://example.invalid/source.osm.pbf",
    runbook: "Rebuild it later.",
    owner: "map-platform-owner",
    lastVerifiedAt: "2026-08-10T08:30:00.000Z",
    expectedSourceSha256: "a".repeat(64)
  }, {
    approvedBy: "storage-owner",
    approvedAt: "2026-08-10T08:40:00.000Z",
    reason: "Legacy fixture must be rejected."
  }, { issuedAt: "2026-08-10T08:45:00.000Z" });
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, weak, {
    now: "2026-08-10T09:00:00.000Z"
  }), /external rebuild root/);
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, rebuildEvidence(sourcePlan, "nominatim-flatnode", {
    rebuildRoot: "artifacts/nominatim"
  }), { now: "2026-08-10T09:00:00.000Z" }), /must be absolute/);
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, rebuildEvidence(sourcePlan, "nominatim-flatnode", {
    expectedSourceSha256: "d".repeat(64)
  }), { now: "2026-08-10T09:00:00.000Z" }), /must equal/);
  assert.throws(() => verifyDockerVolumeRetirementEvidence(sourcePlan, rebuildEvidence(sourcePlan, "nominatim-flatnode", {
    rebuildImageDigest: "mediagis/nominatim:latest"
  }), { now: "2026-08-10T09:00:00.000Z" }), /immutable SHA-256 digest/);
});
