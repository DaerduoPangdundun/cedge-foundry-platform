import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  lockAndVerifyCurrentRebuildState,
  verifySchemaRebuildProtection
} from "./foundry_platform_db_schema_rebuild_protection.mjs";

const NOW = Date.parse("2026-08-10T08:00:00.000Z");
const SOURCE_SYSTEM_ID = "7612345678901234567";
const RESTORED_SYSTEM_ID = "7698765432109876543";

async function fixture(overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), "foundry-schema-rebuild-proof-"));
  const directory = join(root, "backups", "postgres");
  await mkdir(directory, { recursive: true });
  const backupPath = join(directory, "foundry_platform-20260810-075000.dump.enc");
  const backup = Buffer.from("encrypted-backup-fixture");
  await writeFile(backupPath, backup);
  const sha256 = createHash("sha256").update(backup).digest("hex");
  const manifestPath = join(directory, "backup-manifest-20260810-075000.json");
  await writeFile(manifestPath, `\uFEFF${JSON.stringify({
    kind: "platform_postgres_backup_manifest",
    createdAt: "2026-08-10T07:50:00.000Z",
    filename: "foundry_platform-20260810-075000.dump.enc",
    sha256,
    encrypted: true,
    encryptionFormat: "foundry-platform-backup-v1",
    cipher: "aes-256-gcm",
    protectionGrade: true,
    sourceSnapshot: {
      protocol: "pg-export-snapshot-v1",
      capturedAt: "2026-08-10T07:50:00.000Z",
      fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
      applicationTables: 2,
      tableFingerprints: [
        { name: "public.a", fingerprint: "3|30|31|32|33" },
        { name: "public.b", fingerprint: "0|0|0|0|0" }
      ]
    },
    sourceDatabaseSystemIdentifier: SOURCE_SYSTEM_ID,
    target: "platform",
    ...overrides.manifest
  })}`);
  const evidencePath = join(directory, "restore-verification-20260810075500.json");
  await writeFile(evidencePath, `\uFEFF${JSON.stringify({
    kind: "foundry_postgres_restore_verification",
    verifiedAt: "2026-08-10T07:55:00.000Z",
    backup: backupPath,
    sha256,
    encrypted: true,
    encryptionFormat: "foundry-platform-backup-v1",
    sourceDatabaseSystemIdentifier: SOURCE_SYSTEM_ID,
    restoredDatabaseSystemIdentifier: RESTORED_SYSTEM_ID,
    target: "platform",
    networkMode: "none",
    publishedPorts: 0,
    storage: "ephemeral-volume",
    applicationTables: 2,
    reconciliationScope: "all-base-tables",
    reconciliationReference: "backup-source-snapshot",
    fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
    reconciliation: [
      { name: "public.a", source: 3, restored: 3, sourceFingerprint: "3|30|31|32|33", restoredFingerprint: "3|30|31|32|33", matched: true },
      { name: "public.b", source: 0, restored: 0, sourceFingerprint: "0|0|0|0|0", restoredFingerprint: "0|0|0|0|0", matched: true }
    ],
    ...overrides.evidence
  })}`);
  return { root, directory, backupPath, evidencePath };
}

test("schema rebuild protection accepts a fresh encrypted backup with isolated full reconciliation", async (t) => {
  const item = await fixture();
  t.after(() => rm(item.root, { recursive: true, force: true }));
  const result = await verifySchemaRebuildProtection({ root: item.root, evidencePath: item.evidencePath, now: NOW });
  assert.equal(result.verified, true);
  assert.equal(result.applicationTables, 2);
  assert.equal(result.sourceDatabaseSystemIdentifier, SOURCE_SYSTEM_ID);
});

test("schema rebuild protection rejects stale or partial evidence", async (t) => {
  const stale = await fixture({ evidence: { verifiedAt: "2026-08-09T00:00:00.000Z" } });
  t.after(() => rm(stale.root, { recursive: true, force: true }));
  await assert.rejects(
    verifySchemaRebuildProtection({ root: stale.root, evidencePath: stale.evidencePath, now: NOW }),
    /freshness window/
  );

  const partial = await fixture({ evidence: { reconciliationScope: "critical-platform-tables" } });
  t.after(() => rm(partial.root, { recursive: true, force: true }));
  await assert.rejects(
    verifySchemaRebuildProtection({ root: partial.root, evidencePath: partial.evidencePath, now: NOW }),
    /all-base-tables/
  );
});

test("schema rebuild protection rejects altered backup bytes and mismatched source identity", async (t) => {
  const altered = await fixture();
  t.after(() => rm(altered.root, { recursive: true, force: true }));
  await writeFile(altered.backupPath, "altered");
  await assert.rejects(
    verifySchemaRebuildProtection({ root: altered.root, evidencePath: altered.evidencePath, now: NOW }),
    /digest does not match/
  );

  const identity = await fixture({ manifest: { sourceDatabaseSystemIdentifier: "7511111111111111111" } });
  t.after(() => rm(identity.root, { recursive: true, force: true }));
  await assert.rejects(
    verifySchemaRebuildProtection({ root: identity.root, evidencePath: identity.evidencePath, now: NOW }),
    /No matching encrypted PostgreSQL backup manifest/
  );
});

test("schema rebuild protection rejects backups without a proven exported source snapshot", async (t) => {
  const ordinary = await fixture({ manifest: { protectionGrade: false } });
  t.after(() => rm(ordinary.root, { recursive: true, force: true }));
  await assert.rejects(
    verifySchemaRebuildProtection({ root: ordinary.root, evidencePath: ordinary.evidencePath, now: NOW }),
    /No matching encrypted PostgreSQL backup manifest/u
  );

  const invalidSnapshot = await fixture({ manifest: { sourceSnapshot: {
    protocol: "pg-export-snapshot-v1",
    capturedAt: "2026-08-10T07:50:00.000Z",
    fingerprintAlgorithm: "row-jsonb-md5-sum-xor-v1",
    applicationTables: 2,
    tableFingerprints: [{ name: "public.a", fingerprint: "3|30|31|32|33" }]
  } } });
  t.after(() => rm(invalidSnapshot.root, { recursive: true, force: true }));
  await assert.rejects(
    verifySchemaRebuildProtection({ root: invalidSnapshot.root, evidencePath: invalidSnapshot.evidencePath, now: NOW }),
    /No matching encrypted PostgreSQL backup manifest/u
  );
});

test("schema rebuild protection rejects evidence or backup paths outside the protected directory", async (t) => {
  const item = await fixture();
  t.after(() => rm(item.root, { recursive: true, force: true }));
  const outside = join(item.root, "outside.json");
  await writeFile(outside, "{}");
  await assert.rejects(
    verifySchemaRebuildProtection({ root: item.root, evidencePath: outside, now: NOW }),
    /must stay inside/
  );

  const outsideBackup = join(item.root, "outside.dump.enc");
  await writeFile(outsideBackup, "encrypted-backup-fixture");
  const rawEvidence = await readFile(item.evidencePath, "utf8");
  const evidence = JSON.parse(rawEvidence.startsWith("\uFEFF") ? rawEvidence.slice(1) : rawEvidence);
  evidence.backup = outsideBackup;
  await writeFile(item.evidencePath, JSON.stringify(evidence));
  await assert.rejects(
    verifySchemaRebuildProtection({ root: item.root, evidencePath: item.evidencePath, now: NOW }),
    /must stay inside/
  );
});

function rebuildClient({ systemId = SOURCE_SYSTEM_ID, fingerprints = ["3|30|31|32|33", "0|0|0|0|0"], names = ["public.a", "public.b"] } = {}) {
  const calls = [];
  return {
    calls,
    query: async (sql) => {
      calls.push(sql);
      if (sql.includes("from information_schema.tables")) {
        return { rows: names.map((name) => {
          const [table_schema, table_name] = name.split(".");
          return { table_schema, table_name };
        }) };
      }
      if (sql.includes("pg_control_system")) return { rows: [{ system_identifier: systemId }] };
      if (sql.includes('from "public"."a"')) {
        const [row_count, sum_hi, sum_lo, xor_hi, xor_lo] = fingerprints[0].split("|");
        return { rows: [{ row_count, sum_hi, sum_lo, xor_hi, xor_lo }] };
      }
      if (sql.includes('from "public"."b"')) {
        const [row_count, sum_hi, sum_lo, xor_hi, xor_lo] = fingerprints[1].split("|");
        return { rows: [{ row_count, sum_hi, sum_lo, xor_hi, xor_lo }] };
      }
      return { rows: [] };
    }
  };
}

const runtimeProtection = {
  verified: true,
  sourceDatabaseSystemIdentifier: SOURCE_SYSTEM_ID,
  reconciliation: [
    { name: "public.a", source: 3, restored: 3, sourceFingerprint: "3|30|31|32|33", restoredFingerprint: "3|30|31|32|33", matched: true },
    { name: "public.b", source: 0, restored: 0, sourceFingerprint: "0|0|0|0|0", restoredFingerprint: "0|0|0|0|0", matched: true }
  ]
};

test("schema rebuild write fence locks all tables before rechecking source identity and content fingerprints", async () => {
  const client = rebuildClient();
  const result = await lockAndVerifyCurrentRebuildState(client, runtimeProtection);
  assert.equal(result.lockedTables, 2);
  const lockIndex = client.calls.findIndex((sql) => sql.startsWith("lock table"));
  const countIndex = client.calls.findIndex((sql) => sql.includes('from "public"."a"'));
  assert.ok(lockIndex >= 0 && lockIndex < countIndex);
  assert.match(client.calls[lockIndex], /in access exclusive mode/u);
});

test("schema rebuild write fence rejects post-verification inventory, identity, or content changes", async () => {
  await assert.rejects(
    lockAndVerifyCurrentRebuildState(rebuildClient({ names: ["public.a", "public.c"] }), runtimeProtection),
    /table inventory changed/
  );
  await assert.rejects(
    lockAndVerifyCurrentRebuildState(rebuildClient({ systemId: "7511111111111111111" }), runtimeProtection),
    /system identifier changed/
  );
  await assert.rejects(
    lockAndVerifyCurrentRebuildState(rebuildClient({ fingerprints: ["3|30|31|32|34", "0|0|0|0|0"] }), runtimeProtection),
    /table content changed/
  );
});
