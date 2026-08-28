import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  assertExecutionPayloadMigrationProtection,
  EXECUTION_PAYLOAD_MIGRATION_TABLES,
  executionPayloadDigest,
  executionPayloadInsertSql,
  executionPayloadMigrationBatchJson,
  executionPayloadSelectSql,
  executionPayloadUpdateSql,
  parseExecutionPayloadMigrationArgs
} from "./platform_execution_payload_migration.mjs";

test("execution payload migration is read-only by default and apply is explicitly gated", () => {
  const defaults = parseExecutionPayloadMigrationArgs([]);
  assert.equal(defaults.apply, false);
  assert.equal(defaults.batchRows, 64);
  assert.equal(defaults.batchBytes, 8 * 1024 * 1024);
  assert.throws(() => parseExecutionPayloadMigrationArgs(["--apply"]), /expect-backup-sha256/u);
  assert.throws(() => parseExecutionPayloadMigrationArgs([
    "--apply", "--expect-backup-sha256", "A".repeat(64)
  ]), /acknowledge-maintenance-window/u);
  const apply = parseExecutionPayloadMigrationArgs([
    "--apply", "--expect-backup-sha256", "a".repeat(64), "--acknowledge-maintenance-window",
    "--batch-rows", "20", "--batch-bytes", "1048576"
  ]);
  assert.equal(apply.apply, true);
  assert.equal(apply.expectedBackupSha256, "A".repeat(64));
  assert.equal(apply.batchRows, 20);
});

test("execution payload migration binds apply to the newest protected backup", () => {
  const verification = {
    allMatched: true,
    continuityStatus: "verified",
    continuityMatched: true,
    sha256: "A".repeat(64),
    verifiedAt: "2026-08-10T01:00:00.000Z",
    evidencePath: "backups/postgres/restore-verification.json"
  };
  const inventory = {
    summary: { protectionReady: true },
    backups: [{
      filename: "foundry_platform.dump.enc",
      encrypted: true,
      verified: true,
      sha256: "A".repeat(64),
      createdAt: "2026-08-10T00:00:00.000Z",
      verification
    }]
  };
  assert.equal(assertExecutionPayloadMigrationProtection(inventory, "A".repeat(64)).filename, "foundry_platform.dump.enc");
  assert.throws(
    () => assertExecutionPayloadMigrationProtection({ ...inventory, summary: { protectionReady: false } }, "A".repeat(64)),
    /protectionReady=true/u
  );
  assert.throws(
    () => assertExecutionPayloadMigrationProtection(inventory, "B".repeat(64)),
    /does not match/u
  );
});

test("execution payload batches preserve exact JSON and carry deterministic SHA-256", () => {
  const payloadText = '{"nested":{"value":1},"items":["a","b"]}';
  const batch = executionPayloadMigrationBatchJson([{
    organization_id: "platform",
    space_id: "default",
    namespace: "foundry",
    execution_id: "run-1",
    payload_text: payloadText,
    payload_digest: executionPayloadDigest(payloadText),
    logical_bytes: Buffer.byteLength(payloadText)
  }]);
  const parsed = JSON.parse(batch);
  assert.deepEqual(parsed[0].payload, JSON.parse(payloadText));
  assert.equal(parsed[0].payload_digest, "f9de067c53eb55ea508753e7f1e29f6c83ecf3574484dea068b79f2a26dad4a2");
});

test("execution payload SQL is keyset, row-and-byte bounded, and collision checked", () => {
  for (const config of EXECUTION_PAYLOAD_MIGRATION_TABLES) {
    const selectSql = executionPayloadSelectSql(config);
    const insertSql = executionPayloadInsertSql(config.rowDefinition);
    const updateSql = executionPayloadUpdateSql(config);
    assert.match(selectSql, /octet_length\(target\.body::text\)/u);
    assert.match(selectSql, /sum\(logical_bytes\) over/u);
    assert.match(selectSql, /for update of target/u);
    assert.match(insertSql, /on conflict .* do nothing/us);
    assert.match(updateSql, /payloads\.payload = input\.payload/u);
    assert.match(updateSql, /target\.body = input\.payload/u);
    assert.doesNotMatch(`${insertSql}\n${updateSql}`, /\bdelete\b|\btruncate\b/u);
  }
});

test("execution payload runner keeps apply behind backup, role, and advisory-lock checks", async () => {
  const source = await readFile(new URL("./migrate_foundry_platform_execution_payloads.ts", import.meta.url), "utf8");
  for (const token of [
    "assertExecutionPayloadMigrationProtection",
    'target.source !== "FOUNDRY_MIGRATION_DATABASE_URL"',
    "assertMigrationRole(client)",
    "pg_try_advisory_lock",
    "schemaReady",
    "remaining inline payloads"
  ]) assert.match(source, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "u"));
});
