import assert from "node:assert/strict";
import test from "node:test";

import {
  EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA,
  assertExternalVolumeArchiveCandidate,
  buildExternalDockerVolumeArchiveManifest,
  externalVolumeArchiveRestoreArgs,
  externalVolumeArchiveSourceArgs,
  parseExternalDockerVolumeArchiveArgs
} from "./platform_external_docker_volume_archive_contract.mjs";

function volume(overrides = {}) {
  return {
    name: "martin_postgis_data",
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

test("external volume archive parser keeps apply encrypted and exact", () => {
  const dryRun = parseExternalDockerVolumeArchiveArgs(["--volume", "martin_postgis_data"], {});
  assert.equal(dryRun.apply, false);
  assert.equal(dryRun.volume, "martin_postgis_data");
  assert.throws(() => parseExternalDockerVolumeArchiveArgs(["--volume", "bad*"], {}), /unsupported/);
  assert.throws(() => parseExternalDockerVolumeArchiveArgs([
    "--volume", "martin_postgis_data", "--apply"
  ], {}), /key-file or PLATFORM_BACKUP_ENCRYPTION_KEY/);
  assert.doesNotThrow(() => parseExternalDockerVolumeArchiveArgs([
    "--volume", "martin_postgis_data", "--key-file", ".platform/key", "--apply"
  ], {}));
});

test("external volume archive accepts only retirement-safe external volumes", () => {
  assert.equal(assertExternalVolumeArchiveCandidate(volume()).name, "martin_postgis_data");
  assert.throws(() => assertExternalVolumeArchiveCandidate(volume({ active: true })), /active_container_reference/);
  assert.throws(() => assertExternalVolumeArchiveCandidate(volume({ declaredByCompose: true })), /current_compose_declaration/);
  assert.throws(() => assertExternalVolumeArchiveCandidate(volume({ ownership: "foundry_project" })), /foundry_project_owned/);
});

test("external volume archive streams read-only with no network and restores into an exact volume", () => {
  const source = externalVolumeArchiveSourceArgs("martin_postgis_data", "image@sha256:digest");
  const restore = externalVolumeArchiveRestoreArgs("restore-volume", "image@sha256:digest");
  assert.deepEqual(source.slice(0, 4), ["run", "--rm", "--network", "none"]);
  assert.equal(source.includes("type=volume,src=martin_postgis_data,dst=/source,readonly"), true);
  assert.equal(restore.includes("type=volume,src=restore-volume,dst=/restore"), true);
  assert.equal(restore.includes("none"), true);
});

test("external volume archive manifest proves authenticated extraction and exact stream identity", () => {
  const manifest = buildExternalDockerVolumeArchiveManifest({
    checkedAt: "2026-08-20T14:00:00.000Z",
    source: volume(),
    image: "image@sha256:digest",
    imageDigest: "image@sha256:digest",
    archivePath: "artifacts/archive/volume.tar.gz.enc",
    encryptedBytes: 2048,
    encryptedSha256: "a".repeat(64),
    plaintextBytes: 1024,
    plaintextSha256: "b".repeat(64),
    restoredBytes: 1024,
    restoredSha256: "b".repeat(64),
    restoreDrillVolume: "restore-volume"
  });
  assert.equal(manifest.schema, EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA);
  assert.equal(manifest.source.mountedReadOnly, true);
  assert.equal(manifest.verification.status, "restorable");
  assert.equal(manifest.verification.temporaryRestoreVolumeRemoved, true);
  assert.throws(() => buildExternalDockerVolumeArchiveManifest({
    checkedAt: "2026-08-20T14:00:00.000Z",
    source: volume(),
    image: "image",
    imageDigest: "image",
    archivePath: "archive.enc",
    encryptedBytes: 1,
    encryptedSha256: "a".repeat(64),
    plaintextBytes: 2,
    plaintextSha256: "b".repeat(64),
    restoredBytes: 3,
    restoredSha256: "c".repeat(64),
    restoreDrillVolume: "restore-volume"
  }), /does not match/);
});
