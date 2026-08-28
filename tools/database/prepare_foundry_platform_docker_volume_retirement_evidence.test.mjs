import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA } from "./platform_external_docker_volume_archive_contract.mjs";
import { buildDockerVolumeRetirementPlan } from "./platform_docker_volume_retirement_contract.mjs";
import {
  parseDockerVolumeRetirementEvidenceArgs,
  prepareDockerVolumeRetirementEvidence
} from "./prepare_foundry_platform_docker_volume_retirement_evidence.mjs";

const INVENTORY_SHA = "1".repeat(64);

function candidate() {
  return {
    name: "external_data",
    bytes: 8192,
    createdAt: "2026-08-10T07:00:00.000Z",
    driver: "local",
    scope: "local",
    composeProject: "external",
    composeVolume: "external_data",
    ownership: "external_compose_project",
    dataRisk: "medium",
    active: false,
    referenceCount: 0,
    declaredByCompose: false,
    currentFoundryPostgresData: false
  };
}

function plan(source = candidate()) {
  return buildDockerVolumeRetirementPlan({
    kind: "foundry_docker_volume_ownership_audit",
    checkedAt: "2026-08-10T08:00:00.000Z",
    summary: {
      inventorySha256: INVENTORY_SHA,
      sizeInventorySha256: "2".repeat(64),
      volumeCount: 1
    },
    volumes: [source]
  }, [source.name], { generatedAt: "2026-08-10T08:00:00.000Z" });
}

async function fixture(root) {
  const sourcePlan = plan();
  await writeFile(join(root, "plan.json"), JSON.stringify(sourcePlan));
  const archiveDir = join(root, "artifacts", "archive");
  await mkdir(archiveDir, { recursive: true });
  const archiveBytes = Buffer.from("encrypted archive fixture");
  const archiveSha256 = createHash("sha256").update(archiveBytes).digest("hex");
  await writeFile(join(archiveDir, "volume.tar.gz.enc"), archiveBytes);
  const streamSha256 = "8".repeat(64);
  const manifest = {
    schema: EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA,
    checkedAt: "2026-08-10T08:30:00.000Z",
    source: {
      volume: "external_data",
      bytes: 8192,
      createdAt: "2026-08-10T07:00:00.000Z",
      active: false,
      declaredByCompose: false,
      mountedReadOnly: true
    },
    archive: {
      fileName: "volume.tar.gz.enc",
      encryptedBytes: archiveBytes.length,
      encryptedSha256: archiveSha256,
      plaintextBytes: 1234,
      plaintextSha256: streamSha256
    },
    runtime: {
      imageDigest: `postgis/postgis@sha256:${"a".repeat(64)}`
    },
    verification: {
      status: "restorable",
      archiveAuthentication: "passed",
      extraction: "passed",
      restoredStreamSha256: streamSha256,
      temporaryRestoreVolumeRemoved: true
    }
  };
  await writeFile(join(archiveDir, "manifest.json"), `${JSON.stringify(manifest)}\n`);
  return sourcePlan;
}

test("retirement evidence parser requires exact plan binding and explicit approval", () => {
  assert.throws(() => parseDockerVolumeRetirementEvidenceArgs(["--plan", "plan.json"]), /required/);
  const parsed = parseDockerVolumeRetirementEvidenceArgs([
    "--plan", "plan.json",
    "--expect-plan-sha256", "A".repeat(64),
    "--volume", "external_data",
    "--archive-manifest", "artifacts/archive/manifest.json",
    "--approved-by", "storage-owner",
    "--reason", "Archive restored and owner approved retirement.",
    "--no-write"
  ]);
  assert.equal(parsed.expectedPlanSha256, "a".repeat(64));
  assert.equal(parsed.writeArtifact, false);
  assert.throws(() => parseDockerVolumeRetirementEvidenceArgs([
    "--plan", "plan.json", "--expect-plan-sha256", "a".repeat(64),
    "--volume", "nominatim-flatnode", "--archive-manifest", "archive.json",
    "--rebuild-source", "source.osm.pbf", "--approved-by", "owner", "--reason", "unsafe"
  ]), /exactly one recovery mode/);
  assert.throws(() => parseDockerVolumeRetirementEvidenceArgs([
    "--plan", "plan.json", "--expect-plan-sha256", "a".repeat(64),
    "--volume", "nominatim-flatnode", "--rebuild-source", "source.osm.pbf",
    "--approved-by", "owner", "--reason", "incomplete"
  ]), /requires --rebuild-root/);
});

test("retirement evidence is derived from actual archive bytes and exact restore manifest", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-evidence-"));
  try {
    const sourcePlan = await fixture(root);
    const result = await prepareDockerVolumeRetirementEvidence({
      planPath: "plan.json",
      expectedPlanSha256: sourcePlan.planSha256,
      volume: "external_data",
      archiveManifestPath: "artifacts/archive/manifest.json",
      approvedBy: "storage-owner",
      reason: "Archive restored and owner approved retirement.",
      outputDir: "artifacts/evidence",
      writeArtifact: true
    }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z")
    });
    assert.equal(result.status, "written");
    assert.equal(result.evidence.schema, "foundry-platform-docker-volume-retirement-evidence/v4");
    assert.equal(result.evidence.approval.planSha256, sourcePlan.planSha256);
    assert.match(result.evidence.approval.volumeFingerprintSha256, /^[a-f0-9]{64}$/u);
    assert.equal(JSON.parse(await readFile(result.outputPath, "utf8")).evidenceSha256, result.evidenceSha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Nominatim rebuild evidence pins a disjoint owner root and hashes its real source and runbook", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "foundry-volume-rebuild-evidence-"));
  try {
    const root = join(sandbox, "foundry");
    const rebuildRoot = join(sandbox, "tourgpt");
    await mkdir(root, { recursive: true });
    const source = {
      ...candidate(),
      name: "nominatim-flatnode",
      composeProject: "nominatim",
      composeVolume: "flatnode",
      dataRisk: "unknown"
    };
    const sourcePlan = plan(source);
    await writeFile(join(root, "plan.json"), JSON.stringify(sourcePlan));
    const rebuildDir = join(rebuildRoot, "docker", "martin", "data");
    const composeDir = join(rebuildRoot, "docker", "nominatim");
    await mkdir(rebuildDir, { recursive: true });
    await mkdir(composeDir, { recursive: true });
    const sourceBytes = Buffer.from("bounded OSM PBF fixture");
    const runbookBytes = Buffer.from("# Rebuild\nUse the exact source and immutable image.\n");
    await writeFile(join(rebuildDir, "source.osm.pbf"), sourceBytes);
    await writeFile(join(rebuildDir, "wrong-region.osm.pbf"), "wrong region fixture");
    await writeFile(join(rebuildDir, "runbook.md"), runbookBytes);
    const composeBytes = Buffer.from([
      "services:",
      "  nominatim-test:",
      "    image: mediagis/nominatim:5.1",
      "    environment:",
      "      PBF_PATH: /nominatim/data/source.osm.pbf",
      "    volumes:",
      "      - flatnode:/nominatim/flatnode",
      "      - ../martin/data/source.osm.pbf:/nominatim/data/source.osm.pbf:ro",
      ""
    ].join("\n"));
    await writeFile(join(composeDir, "compose.yml"), composeBytes);
    const rebuildImageDigest = `mediagis/nominatim@sha256:${"c".repeat(64)}`;
    const inspected = [];
    const result = await prepareDockerVolumeRetirementEvidence({
      planPath: "plan.json",
      expectedPlanSha256: sourcePlan.planSha256,
      volume: source.name,
      rebuildRoot,
      rebuildSourcePath: "docker/martin/data/source.osm.pbf",
      rebuildRunbookPath: "docker/martin/data/runbook.md",
      rebuildComposePath: "docker/nominatim/compose.yml",
      rebuildService: "nominatim-test",
      rebuildImageDigest,
      rebuildOwner: "map-platform-owner",
      approvedBy: "storage-owner",
      reason: "Exact rebuild bundle verified and retirement approved.",
      writeArtifact: false
    }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z"),
      inspectRebuildImageDigest: async (digest) => { inspected.push(digest); }
    });
    assert.equal(result.status, "validated");
    assert.deepEqual(inspected, [rebuildImageDigest]);
    assert.equal(result.evidence.recovery.rebuildRoot, await realpath(rebuildRoot));
    assert.equal(result.evidence.recovery.sourceArtifact, "docker/martin/data/source.osm.pbf");
    assert.equal(result.evidence.recovery.runbookArtifact, "docker/martin/data/runbook.md");
    assert.equal(result.evidence.recovery.composeArtifact, "docker/nominatim/compose.yml");
    assert.equal(result.evidence.recovery.composeService, "nominatim-test");
    assert.equal(result.evidence.recovery.composeBinding.composeVolume, "flatnode");
    assert.equal(result.evidence.recovery.sourceArtifactBytes, sourceBytes.length);
    assert.equal(result.evidence.recovery.runbookArtifactBytes, runbookBytes.length);
    assert.equal(
      result.evidence.recovery.sourceArtifactSha256,
      createHash("sha256").update(sourceBytes).digest("hex")
    );
    assert.equal(
      result.evidence.recovery.runbookSha256,
      createHash("sha256").update(runbookBytes).digest("hex")
    );
    assert.equal(result.evidence.recovery.expectedSourceSha256, result.evidence.recovery.sourceArtifactSha256);

    await assert.rejects(() => prepareDockerVolumeRetirementEvidence({
      planPath: "plan.json",
      expectedPlanSha256: sourcePlan.planSha256,
      volume: source.name,
      rebuildRoot,
      rebuildSourcePath: "docker/martin/data/wrong-region.osm.pbf",
      rebuildRunbookPath: "docker/martin/data/runbook.md",
      rebuildComposePath: "docker/nominatim/compose.yml",
      rebuildService: "nominatim-test",
      rebuildImageDigest,
      rebuildOwner: "map-platform-owner",
      approvedBy: "storage-owner",
      reason: "Wrong regional source must be rejected.",
      writeArtifact: false
    }, { root, now: () => new Date("2026-08-10T09:00:00.000Z") }), /does not match the PBF mounted/);

    await assert.rejects(() => prepareDockerVolumeRetirementEvidence({
      planPath: "plan.json",
      expectedPlanSha256: sourcePlan.planSha256,
      volume: source.name,
      rebuildRoot: root,
      rebuildSourcePath: "artifacts/rebuild/source.osm.pbf",
      rebuildRunbookPath: "artifacts/rebuild/runbook.md",
      rebuildComposePath: "artifacts/rebuild/compose.yml",
      rebuildService: "nominatim-test",
      rebuildImageDigest,
      rebuildOwner: "map-platform-owner",
      approvedBy: "storage-owner",
      reason: "Repository-local rebuild assets are retired.",
      writeArtifact: false
    }, { root, now: () => new Date("2026-08-10T09:00:00.000Z") }), /external to and disjoint/);

    await assert.rejects(() => prepareDockerVolumeRetirementEvidence({
      planPath: "plan.json",
      expectedPlanSha256: sourcePlan.planSha256,
      volume: source.name,
      rebuildRoot,
      rebuildSourcePath: "../outside/source.osm.pbf",
      rebuildRunbookPath: "docker/martin/data/runbook.md",
      rebuildComposePath: "docker/nominatim/compose.yml",
      rebuildService: "nominatim-test",
      rebuildImageDigest,
      rebuildOwner: "map-platform-owner",
      approvedBy: "storage-owner",
      reason: "Traversal must be rejected.",
      writeArtifact: false
    }, { root, now: () => new Date("2026-08-10T09:00:00.000Z") }), /below the rebuild root/);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("retirement evidence refuses archive tampering even when the manifest is unchanged", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-evidence-tamper-"));
  try {
    const sourcePlan = await fixture(root);
    await writeFile(join(root, "artifacts", "archive", "volume.tar.gz.enc"), "tampered");
    await assert.rejects(() => prepareDockerVolumeRetirementEvidence({
      planPath: "plan.json",
      expectedPlanSha256: sourcePlan.planSha256,
      volume: "external_data",
      archiveManifestPath: "artifacts/archive/manifest.json",
      approvedBy: "storage-owner",
      reason: "Archive restored and owner approved retirement.",
      writeArtifact: false
    }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z")
    }), /not exact or verified|encrypted archive file differs/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
