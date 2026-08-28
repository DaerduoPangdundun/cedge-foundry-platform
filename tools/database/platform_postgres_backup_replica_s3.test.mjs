import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import test from "node:test";

import {
  loadBackupReplicaEnvironment,
  readBackupReplicaS3Config,
  readLatestVerifiedBackupSet,
  replicateVerifiedBackupSet,
  uploadImmutableBackupReplicaFile,
  writeBackupReplicaEvidence
} from "./platform_postgres_backup_replica_s3.mjs";

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex").toUpperCase();
}

test("backup replica environment loading is bounded, dedicated, and preserves explicit values", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-replica-env-"));
  try {
    await writeFile(join(root, ".env"), [
      "UNRELATED_SECRET=must-not-load",
      "PLATFORM_POSTGRES_BACKUP_REPLICA_BACKEND=s3",
      "PLATFORM_POSTGRES_BACKUP_REPLICA_REGION=from-file",
      "PLATFORM_POSTGRES_BACKUP_REPLICA_BUCKET='off-host'"
    ].join("\n"), "utf8");
    const environment = { PLATFORM_POSTGRES_BACKUP_REPLICA_REGION: "explicit" };
    await loadBackupReplicaEnvironment(root, environment);
    assert.equal(environment.PLATFORM_POSTGRES_BACKUP_REPLICA_BACKEND, "s3");
    assert.equal(environment.PLATFORM_POSTGRES_BACKUP_REPLICA_BUCKET, "off-host");
    assert.equal(environment.PLATFORM_POSTGRES_BACKUP_REPLICA_REGION, "explicit");
    assert.equal(environment.UNRELATED_SECRET, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function bodyBuffer(body) {
  if (Buffer.isBuffer(body)) return body;
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

class FakeS3Client {
  constructor() {
    this.objects = new Map();
    this.uploads = new Map();
    this.maximumPartBytes = 0;
  }

  async send(command) {
    const name = command.constructor.name;
    const input = command.input;
    if (name === "HeadObjectCommand") {
      const object = this.objects.get(input.Key);
      if (!object) throw Object.assign(new Error("missing"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
      return { ContentLength: object.body.length, Metadata: object.metadata, ETag: object.etag };
    }
    if (name === "GetObjectCommand") {
      const object = this.objects.get(input.Key);
      if (!object) throw Object.assign(new Error("missing"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
      return { Body: Readable.from([object.body]) };
    }
    if (name === "PutObjectCommand") {
      if (input.IfNoneMatch === "*" && this.objects.has(input.Key)) {
        throw Object.assign(new Error("exists"), { name: "PreconditionFailed", $metadata: { httpStatusCode: 412 } });
      }
      const body = await bodyBuffer(input.Body);
      assert.equal(input.ChecksumSHA256, createHash("sha256").update(body).digest("base64"));
      this.objects.set(input.Key, { body, metadata: input.Metadata, etag: '"single"' });
      return { ETag: '"single"' };
    }
    if (name === "CreateMultipartUploadCommand") {
      const uploadId = `upload-${this.uploads.size + 1}`;
      this.uploads.set(uploadId, { key: input.Key, metadata: input.Metadata, parts: new Map() });
      return { UploadId: uploadId };
    }
    if (name === "UploadPartCommand") {
      const upload = this.uploads.get(input.UploadId);
      const body = Buffer.from(input.Body);
      this.maximumPartBytes = Math.max(this.maximumPartBytes, body.length);
      assert.equal(input.ChecksumSHA256, createHash("sha256").update(body).digest("base64"));
      upload.parts.set(input.PartNumber, body);
      return { ETag: `"part-${input.PartNumber}"`, ChecksumSHA256: input.ChecksumSHA256 };
    }
    if (name === "CompleteMultipartUploadCommand") {
      const upload = this.uploads.get(input.UploadId);
      if (input.IfNoneMatch === "*" && this.objects.has(input.Key)) {
        throw Object.assign(new Error("exists"), { name: "PreconditionFailed", $metadata: { httpStatusCode: 412 } });
      }
      const body = Buffer.concat([...upload.parts.entries()].sort(([a], [b]) => a - b).map(([, part]) => part));
      this.objects.set(input.Key, { body, metadata: upload.metadata, etag: `"multipart-${upload.parts.size}"` });
      this.uploads.delete(input.UploadId);
      return { ETag: `"multipart-${upload.parts.size}"` };
    }
    if (name === "AbortMultipartUploadCommand") {
      this.uploads.delete(input.UploadId);
      return {};
    }
    throw new Error(`unexpected command ${name}`);
  }
}

function configuredEnvironment(overrides = {}) {
  return {
    PLATFORM_POSTGRES_BACKUP_REPLICA_BACKEND: "s3",
    PLATFORM_POSTGRES_BACKUP_REPLICA_BUCKET: "off-host-backups",
    PLATFORM_POSTGRES_BACKUP_REPLICA_REGION: "ap-east-1",
    PLATFORM_POSTGRES_BACKUP_REPLICA_ACCESS_KEY_ID: "dedicated-access-key",
    PLATFORM_POSTGRES_BACKUP_REPLICA_SECRET_ACCESS_KEY: "dedicated-secret-key",
    PLATFORM_POSTGRES_BACKUP_REPLICA_SOURCE_ID: "foundry-dev-01",
    ...overrides
  };
}

test("backup replica configuration is dedicated, explicit, and rejects local insecure endpoints", () => {
  assert.deepEqual(readBackupReplicaS3Config({}), { configured: false, backend: undefined });
  const config = readBackupReplicaS3Config(configuredEnvironment());
  assert.equal(config.configured, true);
  assert.equal(config.bucket, "off-host-backups");
  assert.equal(config.serverSideEncryption, "AES256");
  assert.equal(config.objectPrefix, "foundry/postgres-backups");
  assert.equal(config.connectionTimeoutMs, 10_000);
  assert.equal(config.requestTimeoutMs, 2 * 60 * 60_000);
  assert.equal(config.socketTimeoutMs, 60_000);
  assert.equal(config.maxAttempts, 3);
  assert.equal(config.maxSockets, 8);
  assert.throws(() => readBackupReplicaS3Config(configuredEnvironment({
    PLATFORM_POSTGRES_BACKUP_REPLICA_REQUEST_TIMEOUT_MS: "unbounded"
  })), /must be a positive integer/u);
  assert.throws(() => readBackupReplicaS3Config(configuredEnvironment({
    PLATFORM_POSTGRES_BACKUP_REPLICA_MAX_ATTEMPTS: "6"
  })), /must be between 1 and 5/u);
  assert.throws(() => readBackupReplicaS3Config(configuredEnvironment({
    PLATFORM_POSTGRES_BACKUP_REPLICA_ENDPOINT: "http://127.0.0.1:9000"
  })), /HTTPS/);
  assert.throws(() => readBackupReplicaS3Config(configuredEnvironment({
    PLATFORM_POSTGRES_BACKUP_REPLICA_ENDPOINT: "https://127.0.0.1:9000"
  })), /must not resolve to this host/);
});

test("latest backup set requires encryption, manifest hash, and successful restore evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-replica-set-"));
  try {
    const directory = join(root, "backups", "postgres");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(directory, { recursive: true });
    await writeFile(join(root, "config", "platform-postgres-backup-policy.json"), JSON.stringify({
      kind: "platform_postgres_backup_policy",
      directory: "backups/postgres"
    }), "utf8");
    const backup = Buffer.from("encrypted-backup-fixture");
    const backupName = "foundry_platform-20260810-000000.dump.enc";
    const backupSha = sha256(backup);
    await writeFile(join(directory, backupName), backup);
    await writeFile(join(directory, "backup-manifest-20260810-000000.json"), JSON.stringify({
      kind: "platform_postgres_backup_manifest",
      filename: backupName,
      sha256: backupSha,
      encrypted: true,
      target: "platform",
      protectionGrade: true,
      sourceSnapshot: {
        protocol: "pg-export-snapshot-v1",
        fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1"
      }
    }), "utf8");
    await writeFile(join(directory, "restore-verification-20260810000000.json"), JSON.stringify({
      backup: join(directory, backupName),
      sha256: backupSha,
      encrypted: true,
      kind: "foundry_postgres_restore_verification",
      target: "platform",
      verifiedAt: "2026-08-10T00:00:10.000Z",
      applicationTables: 1,
      durationSeconds: 20,
      networkMode: "none",
      publishedPorts: 0,
      storage: "ephemeral-volume",
      reconciliationScope: "all-base-tables",
      reconciliationReference: "backup-source-snapshot",
      fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
      reconciliation: [{ name: "fixture", matched: true }]
    }), "utf8");
    const set = await readLatestVerifiedBackupSet(root);
    assert.equal(set.backup.sha256, backupSha);
    assert.equal(set.verification.applicationTables, 1);

    await writeFile(join(directory, "restore-verification-20260810000000.json"), JSON.stringify({
      backup: join(directory, backupName), sha256: backupSha, encrypted: true, reconciliation: [{ matched: false }]
    }), "utf8");
    await assert.rejects(readLatestVerifiedBackupSet(root), /no matching successful isolated restore verification/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("immutable uploads verify full remote SHA-256 and safely reuse identical objects", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-replica-upload-"));
  try {
    const path = join(root, "backup.dump.enc");
    const body = Buffer.from("bounded encrypted backup");
    await writeFile(path, body);
    const client = new FakeS3Client();
    const config = readBackupReplicaS3Config(configuredEnvironment());
    const file = { path, bytes: body.length, sha256: sha256(body) };
    const first = await uploadImmutableBackupReplicaFile(client, config, "set/backup.dump.enc", file);
    const second = await uploadImmutableBackupReplicaFile(client, config, "set/backup.dump.enc", file);
    assert.equal(first.reused, false);
    assert.equal(second.reused, true);
    client.objects.get("set/backup.dump.enc").body[0] ^= 0xff;
    await assert.rejects(uploadImmutableBackupReplicaFile(client, config, "set/backup.dump.enc", file), /verification failed/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("large replica files use bounded consecutive multipart uploads", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-replica-multipart-"));
  try {
    const path = join(root, "large.dump.enc");
    const body = Buffer.alloc(11 * 1024 * 1024, 0x5a);
    await writeFile(path, body);
    const client = new FakeS3Client();
    const config = readBackupReplicaS3Config(configuredEnvironment());
    const result = await uploadImmutableBackupReplicaFile(client, config, "set/large.dump.enc", {
      path,
      bytes: body.length,
      sha256: sha256(body)
    }, { multipartThresholdBytes: 5 * 1024 * 1024, partBytes: 5 * 1024 * 1024 });
    assert.equal(result.multipart, true);
    assert.equal(result.parts, 3);
    assert.equal(client.maximumPartBytes, 5 * 1024 * 1024);
    assert.equal(client.objects.get("set/large.dump.enc").body.length, body.length);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("replica completion marker is uploaded last and local evidence is atomic", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-replica-complete-"));
  try {
    const directory = join(root, "backups", "postgres");
    await mkdir(directory, { recursive: true });
    const backup = Buffer.from("backup");
    const manifest = Buffer.from("manifest");
    const verification = Buffer.from("verification");
    const paths = {
      backup: join(directory, "foundry_platform-test.dump.enc"),
      manifest: join(directory, "manifest.json"),
      verification: join(directory, "verification.json")
    };
    await writeFile(paths.backup, backup);
    await writeFile(paths.manifest, manifest);
    await writeFile(paths.verification, verification);
    const backupSet = {
      directory,
      backup: { path: paths.backup, filename: "foundry_platform-test.dump.enc", bytes: backup.length, sha256: sha256(backup) },
      manifest: { path: paths.manifest, filename: "manifest.json" },
      verification: { path: paths.verification, filename: "verification.json", verifiedAt: "2026-08-10T00:00:00.000Z", applicationTables: 360, reconciliationChecks: 7 }
    };
    const client = new FakeS3Client();
    const config = readBackupReplicaS3Config(configuredEnvironment());
    const report = await replicateVerifiedBackupSet(root, config, {}, {
      client,
      readBackupSet: async () => backupSet,
      now: () => "2026-08-10T00:01:00.000Z"
    });
    assert.equal(report.status, "ok");
    assert.deepEqual(report.uploaded.map((item) => item.id), ["backup", "manifest", "restore-verification", "receipt"]);
    assert.ok(client.objects.has(report.receipt.key));
    const evidencePath = await writeBackupReplicaEvidence(report);
    const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
    assert.equal(evidence.receipt.backupSha256, sha256(backup));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
