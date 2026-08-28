import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assertRetiredVolumeArchiveCandidate,
  buildDockerVolumeArchiveManifest,
  dockerVolumeArchiveRestoreArgs,
  dockerVolumeArchiveSourceArgs,
  parseDockerVolumeArchiveArgs,
  parsePgControlEvidence
} from "./platform_docker_volume_archive_contract.mjs";

const candidate = {
  name: "foundry_platform_old_map_data",
  bytes: 15_000_000_000,
  referenceCount: 0,
  active: false,
  declaredByCompose: false,
  ownership: "foundry_project",
  recoveryDisposition: "archive_before_retire",
  driver: "local",
  composeProject: "foundry_platform",
  composeVolume: "foundry_platform_map_postgis_data"
};

test("archive CLI defaults to dry-run and requires explicit key authority for apply", () => {
  assert.deepEqual(parseDockerVolumeArchiveArgs(["--volume", candidate.name]), {
    apply: false,
    generateKey: false,
    help: false,
    volume: candidate.name,
    outputDir: undefined,
    keyFile: undefined,
    image: "postgis/postgis:15-3.5-alpine"
  });
  assert.throws(
    () => parseDockerVolumeArchiveArgs(["--volume", candidate.name, "--apply"]),
    /requires --key-file/
  );
  assert.throws(() => parseDockerVolumeArchiveArgs(["--volume", "bad volume"]), /unsupported/);
});

test("archive candidate gate blocks active, declared, foreign, and empty volumes", () => {
  assert.equal(assertRetiredVolumeArchiveCandidate(candidate), candidate);
  assert.throws(() => assertRetiredVolumeArchiveCandidate({ ...candidate, active: true }), /container references/);
  assert.throws(() => assertRetiredVolumeArchiveCandidate({ ...candidate, declaredByCompose: true }), /still declared/);
  assert.throws(() => assertRetiredVolumeArchiveCandidate({ ...candidate, ownership: "external_or_unknown" }), /not owned/);
  assert.throws(() => assertRetiredVolumeArchiveCandidate({ ...candidate, bytes: 0 }), /positive size/);
});

test("pg_controldata parser requires stable PostgreSQL identity evidence", () => {
  assert.deepEqual(parsePgControlEvidence([
    "Database system identifier:           7665008774116286502",
    "Database cluster state:               in production",
    "Database block size:                  8192",
    "Bytes per WAL segment:                16777216"
  ].join("\n")), {
    systemIdentifier: "7665008774116286502",
    clusterState: "in production",
    blockSize: 8192,
    walSegmentBytes: 16777216
  });
  assert.throws(() => parsePgControlEvidence("Database cluster state: shut down"), /system identifier/);
});

test("manifest is restorable only when source and restore identities match", () => {
  const pgControl = { systemIdentifier: "7665008774116286502", clusterState: "shut down" };
  const manifest = buildDockerVolumeArchiveManifest({
    checkedAt: "2026-08-10T00:00:00.000Z",
    source: candidate,
    sourcePgControl: pgControl,
    image: "postgis/postgis:15-3.5-alpine",
    imageDigest: "postgis/postgis@sha256:abc",
    archivePath: "C:/archive/volume.tar.gz.enc",
    encryptedBytes: 100,
    encryptedSha256: "a".repeat(64),
    plaintextBytes: 80,
    plaintextSha256: "b".repeat(64),
    restoredPgControl: pgControl,
    restoreDrillVolume: "foundry-platform-volume-restore-drill-123"
  });
  assert.equal(manifest.verification.status, "restorable");
  assert.equal(manifest.source.mountedReadOnly, true);
  assert.throws(() => buildDockerVolumeArchiveManifest({
    ...manifest,
    source: candidate,
    sourcePgControl: pgControl,
    restoredPgControl: { ...pgControl, systemIdentifier: "999999999999" }
  }), /does not match/);
});

test("streaming Docker commands keep the source read-only and attach restore stdin", () => {
  const source = dockerVolumeArchiveSourceArgs("foundry_platform_old", "postgis:test");
  assert.ok(source.includes("type=volume,src=foundry_platform_old,dst=/source,readonly"));
  assert.equal(source.includes("-i"), false);
  const restore = dockerVolumeArchiveRestoreArgs("foundry-platform-restore", "postgis:test");
  assert.ok(restore.includes("-i"));
  assert.ok(restore.includes("type=volume,src=foundry-platform-restore,dst=/restore"));
});
