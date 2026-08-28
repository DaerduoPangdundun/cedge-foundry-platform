import assert from "node:assert/strict";
import test from "node:test";

import {
  DOCKER_VOLUME_RETIREMENT_PLAN_SCHEMA,
  PROTECTED_FOUNDRY_VOLUME_NAMES,
  assertExternalRetirementCandidate,
  buildDockerVolumeRetirementPlan,
  classifyExternalRetirementCandidate,
  parseDockerVolumeRetirementPlanArgs
} from "./platform_docker_volume_retirement_contract.mjs";

const INVENTORY_SHA = "a".repeat(64);
const SIZE_SHA = "b".repeat(64);

function volume(overrides = {}) {
  return {
    name: "external_postgis_data",
    bytes: 4096,
    createdAt: "2026-05-03T16:47:51.000Z",
    driver: "local",
    scope: "local",
    composeProject: "martin",
    composeVolume: "postgis_data",
    ownership: "external_compose_project",
    dataRisk: "high",
    active: false,
    referenceCount: 0,
    declaredByCompose: false,
    currentFoundryPostgresData: false,
    ...overrides
  };
}

function audit(volumes = [volume()]) {
  return {
    kind: "foundry_docker_volume_ownership_audit",
    checkedAt: "2026-08-10T08:04:22.812Z",
    summary: {
      inventorySha256: INVENTORY_SHA,
      sizeInventorySha256: SIZE_SHA,
      volumeCount: volumes.length
    },
    volumes
  };
}

test("retirement planner parser requires unique exact volume names", () => {
  const parsed = parseDockerVolumeRetirementPlanArgs([
    "--volume", "nominatim_flatnode",
    "--volume", "martin_postgis_data",
    "--expect-inventory-sha256", INVENTORY_SHA.toUpperCase(),
    "--no-write"
  ]);
  assert.deepEqual(parsed.volumes, ["nominatim_flatnode", "martin_postgis_data"]);
  assert.equal(parsed.expectedInventorySha256, INVENTORY_SHA);
  assert.equal(parsed.writeArtifacts, false);
  assert.throws(() => parseDockerVolumeRetirementPlanArgs([]), /at least one exact/);
  assert.throws(() => parseDockerVolumeRetirementPlanArgs(["--volume", "bad*"]), /unsupported/);
  assert.throws(() => parseDockerVolumeRetirementPlanArgs(["--volume", "one", "--volume", "one"]), /duplicate/);
  assert.throws(() => parseDockerVolumeRetirementPlanArgs(["--project", "nominatim"]), /unknown argument/);
  assert.throws(() => parseDockerVolumeRetirementPlanArgs(["--volume", "one", "--apply"]), /unknown argument/);
});

test("retirement candidate assertion blocks every current Foundry safety boundary", () => {
  for (const name of PROTECTED_FOUNDRY_VOLUME_NAMES) {
    assert.throws(() => assertExternalRetirementCandidate(volume({ name })), /protected_foundry_volume_name/);
  }
  assert.throws(() => assertExternalRetirementCandidate(volume({ active: true })), /active_container_reference/);
  assert.throws(() => assertExternalRetirementCandidate(volume({ referenceCount: 1 })), /active_container_reference/);
  assert.throws(() => assertExternalRetirementCandidate(volume({ declaredByCompose: true })), /current_compose_declaration/);
  assert.throws(() => assertExternalRetirementCandidate(volume({ currentFoundryPostgresData: true })), /current_foundry_postgres_data/);
  assert.throws(() => assertExternalRetirementCandidate(volume({ ownership: "foundry_project" })), /foundry_project_owned/);
  assert.throws(() => assertExternalRetirementCandidate(volume({ ownership: "known_test_resource" })), /known_test_resource/);
  assert.throws(() => assertExternalRetirementCandidate(volume({ bytes: 0 })), /positive size evidence/);
  assert.equal(assertExternalRetirementCandidate(volume()).name, "external_postgis_data");
});

test("retirement classification requires verified recovery evidence for every volume class", () => {
  const flatnode = classifyExternalRetirementCandidate(volume({
    name: "nominatim_nominatim_greece_flatnode",
    composeProject: "nominatim",
    composeVolume: "nominatim_greece_flatnode",
    dataRisk: "medium"
  }));
  assert.equal(flatnode.disposition, "verified_recovery_evidence_required");
  assert.deepEqual(flatnode.requiredEvidenceModes, ["verified_archive", "verified_rebuild_contract"]);
  const database = classifyExternalRetirementCandidate(volume());
  assert.equal(database.disposition, "verified_recovery_evidence_required");
  assert.deepEqual(database.requiredEvidenceModes, ["verified_archive"]);
  const unknown = classifyExternalRetirementCandidate(volume({
    name: "opaque_volume",
    composeProject: undefined,
    composeVolume: undefined,
    dataRisk: "unknown",
    ownership: "external_or_unknown"
  }));
  assert.equal(unknown.disposition, "verified_recovery_evidence_required");
  assert.deepEqual(unknown.requiredEvidenceModes, ["verified_archive"]);
});

test("retirement plan pins the live inventory and exact candidate fingerprint", () => {
  const source = volume();
  const plan = buildDockerVolumeRetirementPlan(audit([source]), [source.name], {
    expectedInventorySha256: INVENTORY_SHA,
    generatedAt: "2026-08-10T09:00:00.000Z"
  });
  assert.equal(plan.schema, DOCKER_VOLUME_RETIREMENT_PLAN_SCHEMA);
  assert.equal(plan.status, "recovery_evidence_required");
  assert.equal(plan.audit.inventorySha256, INVENTORY_SHA);
  assert.equal(plan.selection.volumeCount, 1);
  assert.equal(plan.selection.plannedBytes, 4096);
  assert.match(plan.selection.selectionSha256, /^[a-f0-9]{64}$/u);
  assert.match(plan.planSha256, /^[a-f0-9]{64}$/u);
  assert.equal(plan.execution.deletionSupportedByThisTool, true);
  assert.equal(plan.execution.requiresRecoveryEvidence, true);
  assert.equal(plan.execution.permitsNoRecoveryAcknowledgement, false);
  assert.equal(plan.execution.requiresExactSelectionSha256Match, true);
  assert.equal(plan.selection.candidates[0].deletionAuthorized, false);
  assert.throws(() => buildDockerVolumeRetirementPlan(audit([source]), [source.name], {
    expectedInventorySha256: "c".repeat(64)
  }), /inventory changed/);
  assert.throws(() => buildDockerVolumeRetirementPlan(audit([source]), ["missing"]), /not found/);
});
