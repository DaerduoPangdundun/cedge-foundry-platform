import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  inspectImmutableDockerImageDigest,
  runDockerVolumeRetirementExecution,
  verifyDockerVolumeRetirementRecoveryArtifacts
} from "./execute_foundry_platform_docker_volume_retirement.mjs";
import { buildDockerVolumeRetirementEvidence } from "./execute_foundry_platform_docker_volume_retirement_contract.mjs";
import { EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA } from "./platform_external_docker_volume_archive_contract.mjs";
import { buildDockerVolumeRetirementPlan } from "./platform_docker_volume_retirement_contract.mjs";

const INVENTORY_SHA = "5".repeat(64);

function candidate(name) {
  return {
    name,
    bytes: 4096,
    createdAt: "2026-08-10T07:00:00.000Z",
    driver: "local",
    scope: "local",
    ownership: "external_or_unknown",
    dataRisk: "unknown",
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

function audit(candidates) {
  const volumes = [...candidates, ...protectedVolumes()];
  return {
    kind: "foundry_docker_volume_ownership_audit",
    checkedAt: "2026-08-10T08:00:00.000Z",
    summary: {
      inventorySha256: INVENTORY_SHA,
      sizeInventorySha256: "6".repeat(64),
      volumeCount: volumes.length,
      currentPostgresVolumeCount: 1
    },
    volumes
  };
}

async function fixture(root) {
  const candidates = [candidate("external_a"), candidate("external_b")];
  const sourceAudit = audit(candidates);
  const plan = buildDockerVolumeRetirementPlan(sourceAudit, candidates.map((item) => item.name), {
    generatedAt: "2026-08-10T08:00:00.000Z"
  });
  const planPath = join(root, "plan.json");
  await writeFile(planPath, JSON.stringify(plan), "utf8");
  const evidencePaths = [];
  for (const candidate of candidates) {
    const archiveDir = join(root, "artifacts", "archives", candidate.name);
    await mkdir(archiveDir, { recursive: true });
    const archivePath = join(archiveDir, "volume.tar.gz.enc");
    const archiveBytes = Buffer.from(`encrypted-fixture-${candidate.name}`, "utf8");
    await writeFile(archivePath, archiveBytes);
    const archiveSha256 = createHash("sha256").update(archiveBytes).digest("hex");
    const restoredStreamSha256 = "8".repeat(64);
    const manifest = {
      schema: EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA,
      checkedAt: "2026-08-10T08:30:00.000Z",
      source: {
        volume: candidate.name,
        bytes: candidate.bytes,
        createdAt: candidate.createdAt,
        active: false,
        declaredByCompose: false,
        mountedReadOnly: true
      },
      archive: {
        fileName: "volume.tar.gz.enc",
        encryptedBytes: archiveBytes.length,
        encryptedSha256: archiveSha256,
        plaintextBytes: 1234,
        plaintextSha256: restoredStreamSha256
      },
      runtime: {
        imageDigest: `postgis/postgis@sha256:${"a".repeat(64)}`
      },
      verification: {
        status: "restorable",
        archiveAuthentication: "passed",
        extraction: "passed",
        temporaryRestoreVolumeRemoved: true
      }
    };
    const manifestPath = join(archiveDir, "manifest.json");
    const manifestBytes = Buffer.from(`${JSON.stringify(manifest)}\n`, "utf8");
    await writeFile(manifestPath, manifestBytes);
    const manifestSha256 = createHash("sha256").update(manifestBytes).digest("hex");
    const evidence = buildDockerVolumeRetirementEvidence(plan, candidate.name, {
      mode: "verified_archive",
      archiveArtifact: `artifacts/archives/${candidate.name}/volume.tar.gz.enc`,
      archiveSha256,
      archiveSizeBytes: archiveBytes.length,
      restoreVerifiedAt: "2026-08-10T08:30:00.000Z",
      restoredStreamSha256,
      restoreManifestArtifact: `artifacts/archives/${candidate.name}/manifest.json`,
      restoreManifestSha256: manifestSha256
    }, {
      approvedBy: "test-storage-owner",
      approvedAt: "2026-08-10T08:40:00.000Z",
      reason: "Fixture archive was restored and verified."
    }, { issuedAt: "2026-08-10T08:45:00.000Z" });
    const evidenceName = `${candidate.name}-evidence.json`;
    await writeFile(join(root, evidenceName), JSON.stringify(evidence), "utf8");
    evidencePaths.push(evidenceName);
  }
  return { candidates, plan, planPath, evidencePaths };
}

test("retirement execution dry-run validates without invoking Docker removal", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-retire-dry-"));
  try {
    const { candidates, plan } = await fixture(root);
    let removals = 0;
    const result = await runDockerVolumeRetirementExecution({ planPath: "plan.json", apply: false }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z"),
      runAudit: async () => audit(candidates),
      runCommand: async () => { removals += 1; }
    });
    assert.equal(result.status, "recovery_evidence_required");
    assert.equal(result.planSha256, plan.planSha256);
    assert.equal(result.destructiveActionTaken, false);
    assert.equal(removals, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("retirement execution applies exact unforced removals and writes a completed receipt", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-retire-apply-"));
  try {
    const { candidates, plan, evidencePaths } = await fixture(root);
    const audits = [
      audit(candidates),
      audit(candidates),
      audit(candidates),
      audit([candidates[1]]),
      audit([candidates[1]]),
      audit([candidates[1]]),
      audit([])
    ];
    const commands = [];
    const result = await runDockerVolumeRetirementExecution({
      planPath: "plan.json",
      apply: true,
      evidencePaths,
      expectedPlanSha256: plan.planSha256,
      confirmedVolumes: candidates.map((item) => item.name),
      outputDir: "artifacts/executions"
    }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z"),
      runAudit: async () => audits.shift(),
      hashVolumeArchiveStream: async () => ({ bytes: 1234, sha256: "8".repeat(64) }),
      runCommand: async (command, args) => {
        commands.push([command, ...args]);
        return { exitCode: 0, stdout: args.at(-1), stderr: "", timedOut: false, overflow: false };
      }
    });
    assert.equal(result.status, "completed");
    assert.equal(result.removedCount, 2);
    assert.equal(result.removedBytes, 8192);
    assert.deepEqual(commands, [
      ["docker", "volume", "rm", "external_a"],
      ["docker", "volume", "rm", "external_b"]
    ]);
    const files = await readdir(join(root, "artifacts/executions"));
    assert.equal(files.length, 1);
    const receipt = JSON.parse(await readFile(result.journalPath, "utf8"));
    assert.equal(receipt.status, "completed");
    assert.equal(receipt.journalSha256, result.journalSha256);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("external-owner rebuild artifacts are rehashed and bound to an inspectable immutable image", async () => {
  const sandbox = await mkdtemp(join(tmpdir(), "foundry-volume-rebuild-artifacts-"));
  try {
    const root = join(sandbox, "foundry");
    const rebuildRoot = join(sandbox, "tourgpt");
    await mkdir(root, { recursive: true });
    const sourceCandidate = flatnodeCandidate();
    const sourcePlan = buildDockerVolumeRetirementPlan(audit([sourceCandidate]), [sourceCandidate.name], {
      generatedAt: "2026-08-10T08:00:00.000Z"
    });
    const sourceDir = join(rebuildRoot, "docker", "martin", "data");
    const composeDir = join(rebuildRoot, "docker", "nominatim");
    await mkdir(sourceDir, { recursive: true });
    await mkdir(composeDir, { recursive: true });
    const sourcePath = join(sourceDir, "source.osm.pbf");
    const runbookPath = join(sourceDir, "runbook.md");
    const sourceBytes = Buffer.from("OSM source fixture");
    const runbookBytes = Buffer.from("# deterministic rebuild fixture\n");
    await writeFile(sourcePath, sourceBytes);
    await writeFile(runbookPath, runbookBytes);
    const composePath = join(composeDir, "compose.yml");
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
    await writeFile(composePath, composeBytes);
    const rebuildImageDigest = `mediagis/nominatim@sha256:${"c".repeat(64)}`;
    const evidence = buildDockerVolumeRetirementEvidence(sourcePlan, sourceCandidate.name, {
      mode: "verified_rebuild_contract",
      rebuildRoot,
      sourceArtifact: "docker/martin/data/source.osm.pbf",
      sourceArtifactBytes: sourceBytes.length,
      sourceArtifactSha256: createHash("sha256").update(sourceBytes).digest("hex"),
      expectedSourceSha256: createHash("sha256").update(sourceBytes).digest("hex"),
      runbookArtifact: "docker/martin/data/runbook.md",
      runbookArtifactBytes: runbookBytes.length,
      runbookSha256: createHash("sha256").update(runbookBytes).digest("hex"),
      composeArtifact: "docker/nominatim/compose.yml",
      composeArtifactBytes: composeBytes.length,
      composeArtifactSha256: createHash("sha256").update(composeBytes).digest("hex"),
      composeService: "nominatim-test",
      composeBinding: {
        serviceName: "nominatim-test",
        composeProject: "nominatim",
        composeVolume: "flatnode",
        sourceMount: "../martin/data/source.osm.pbf",
        pbfTarget: "/nominatim/data/source.osm.pbf",
        serviceImage: "mediagis/nominatim:5.1",
        rebuildImageRepository: "mediagis/nominatim"
      },
      rebuildImageDigest,
      owner: "map-platform-owner",
      lastVerifiedAt: "2026-08-10T08:30:00.000Z"
    }, {
      approvedBy: "storage-owner",
      approvedAt: "2026-08-10T08:40:00.000Z",
      reason: "Exact rebuild inputs verified."
    }, { issuedAt: "2026-08-10T08:45:00.000Z" });
    const inspected = [];
    const dependencies = {
      inspectRebuildImageDigest: async (digest) => { inspected.push(digest); }
    };
    const summary = await verifyDockerVolumeRetirementRecoveryArtifacts(
      root,
      sourcePlan,
      [{ path: sourcePath, evidence }],
      dependencies
    );
    assert.equal(summary[0].artifactVerification, "source_runbook_and_image_verified");
    assert.equal(summary[0].rebuildRoot, await realpath(rebuildRoot));
    assert.deepEqual(inspected, [rebuildImageDigest]);

    await writeFile(sourcePath, "changed OSM source");
    await assert.rejects(() => verifyDockerVolumeRetirementRecoveryArtifacts(
      root, sourcePlan, [{ path: sourcePath, evidence }], dependencies
    ), /source artifact differs/);
    await writeFile(sourcePath, sourceBytes);
    await writeFile(runbookPath, "changed runbook");
    await assert.rejects(() => verifyDockerVolumeRetirementRecoveryArtifacts(
      root, sourcePlan, [{ path: sourcePath, evidence }], dependencies
    ), /runbook artifact differs/);
    await writeFile(runbookPath, runbookBytes);
    await writeFile(composePath, `${composeBytes.toString("utf8")}# changed\n`);
    await assert.rejects(() => verifyDockerVolumeRetirementRecoveryArtifacts(
      root, sourcePlan, [{ path: sourcePath, evidence }], dependencies
    ), /Compose artifact differs/);
  } finally {
    await rm(sandbox, { recursive: true, force: true });
  }
});

test("immutable rebuild image inspection requires the exact local RepoDigest", async () => {
  const digest = `mediagis/nominatim@sha256:${"d".repeat(64)}`;
  const runCommand = async () => ({
    exitCode: 0,
    stdout: JSON.stringify([digest]),
    stderr: "",
    timedOut: false,
    overflow: false
  });
  assert.equal(await inspectImmutableDockerImageDigest(digest, runCommand), digest);
  await assert.rejects(() => inspectImmutableDockerImageDigest("mediagis/nominatim:latest", runCommand), /immutable image digest/);
  await assert.rejects(() => inspectImmutableDockerImageDigest(digest, async () => ({
    exitCode: 0,
    stdout: JSON.stringify([`mediagis/nominatim@sha256:${"e".repeat(64)}`]),
    stderr: "",
    timedOut: false,
    overflow: false
  })), /do not contain/);
});

test("retirement execution refuses a live source changed after its verified archive", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-retire-content-drift-"));
  try {
    const { candidates, plan, evidencePaths } = await fixture(root);
    let removals = 0;
    await assert.rejects(() => runDockerVolumeRetirementExecution({
      planPath: "plan.json",
      apply: true,
      evidencePaths,
      expectedPlanSha256: plan.planSha256,
      confirmedVolumes: candidates.map((item) => item.name)
    }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z"),
      runAudit: async () => audit(candidates),
      hashVolumeArchiveStream: async () => ({ bytes: 1234, sha256: "f".repeat(64) }),
      runCommand: async () => {
        removals += 1;
        return { exitCode: 0, stdout: "", stderr: "", timedOut: false, overflow: false };
      }
    }), /content differs from its verified archive/);
    assert.equal(removals, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("retirement execution rejects archive bytes changed after recovery evidence was issued", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-volume-retire-tamper-"));
  try {
    const { candidates, evidencePaths } = await fixture(root);
    await writeFile(
      join(root, "artifacts", "archives", candidates[0].name, "volume.tar.gz.enc"),
      "tampered-archive",
      "utf8"
    );
    await assert.rejects(() => runDockerVolumeRetirementExecution({
      planPath: "plan.json",
      apply: false,
      evidencePaths
    }, {
      root,
      now: () => new Date("2026-08-10T09:00:00.000Z"),
      runAudit: async () => audit(candidates)
    }), /encrypted archive file differs from verified manifest/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
