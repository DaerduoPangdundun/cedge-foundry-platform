import assert from "node:assert/strict";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import {
  decryptPlatformBackup,
  decryptPlatformBackupToWritable,
  encryptPlatformBackup,
  encryptPlatformBackupStream
} from "./platform_backup_crypto.mjs";

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

test("encrypted platform backups round-trip and do not expose plaintext", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-crypto-"));
  roots.push(root);
  const source = join(root, "source.dump");
  const encrypted = join(root, "source.dump.enc");
  const restored = join(root, "restored.dump");
  const payload = Buffer.concat([Buffer.from("sensitive-platform-data\n"), Buffer.alloc(128 * 1024, 37)]);
  const environment = { PLATFORM_BACKUP_ENCRYPTION_KEY: "test-only-backup-key-that-is-at-least-32-bytes" };
  await writeFile(source, payload);

  await encryptPlatformBackup(source, encrypted, environment);
  const encryptedBytes = await readFile(encrypted);
  assert.equal(encryptedBytes.includes(Buffer.from("sensitive-platform-data")), false);
  await decryptPlatformBackup(encrypted, restored, environment);
  assert.deepEqual(await readFile(restored), payload);
});

test("encrypted platform backups reject tampering and the wrong key", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-crypto-"));
  roots.push(root);
  const source = join(root, "source.dump");
  const encrypted = join(root, "source.dump.enc");
  const tampered = join(root, "tampered.dump.enc");
  const environment = { PLATFORM_BACKUP_ENCRYPTION_KEY: "test-only-backup-key-that-is-at-least-32-bytes" };
  await writeFile(source, Buffer.alloc(64 * 1024, 91));
  await encryptPlatformBackup(source, encrypted, environment);

  const bytes = await readFile(encrypted);
  bytes[Math.floor(bytes.length / 2)] ^= 0xff;
  await writeFile(tampered, bytes);
  await assert.rejects(() => decryptPlatformBackup(tampered, join(root, "tampered.dump"), environment), /authentication or decryption failed/);
  await assert.rejects(() => decryptPlatformBackup(encrypted, join(root, "wrong.dump"), {
    PLATFORM_BACKUP_ENCRYPTION_KEY: "different-test-backup-key-at-least-32-bytes"
  }), /authentication or decryption failed/);
});

test("backup encryption rejects weak keys and existing outputs", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-crypto-"));
  roots.push(root);
  const source = join(root, "source.dump");
  const encrypted = join(root, "source.dump.enc");
  await writeFile(source, "payload");
  await assert.rejects(() => encryptPlatformBackup(source, encrypted, { PLATFORM_BACKUP_ENCRYPTION_KEY: "short" }), /at least 32 bytes/);
  await writeFile(encrypted, "existing");
  await assert.rejects(() => encryptPlatformBackup(source, encrypted, {
    PLATFORM_BACKUP_ENCRYPTION_KEY: "test-only-backup-key-that-is-at-least-32-bytes"
  }), /refusing to overwrite/);
});

test("streaming backup encryption and decryption avoid plaintext staging files", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-backup-crypto-stream-"));
  roots.push(root);
  const encrypted = join(root, "source.tar.gz.enc");
  const restored = join(root, "restored.tar.gz");
  const payload = Buffer.concat([Buffer.from("streamed-volume-archive\n"), Buffer.alloc(256 * 1024, 63)]);
  const environment = { PLATFORM_BACKUP_ENCRYPTION_KEY: "test-only-backup-key-that-is-at-least-32-bytes" };
  await encryptPlatformBackupStream(Readable.from(payload), encrypted, "source.tar.gz", environment);
  assert.equal((await readFile(encrypted)).includes(Buffer.from("streamed-volume-archive")), false);
  await decryptPlatformBackupToWritable(encrypted, createWriteStream(restored, { flags: "wx" }), environment);
  assert.deepEqual(await readFile(restored), payload);
});
