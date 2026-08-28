import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeArchiver,
  normalizePostgresDurability,
  normalizeWalEfficiency,
  normalizeReplicationSlot,
  normalizeWalDirectory,
  parsePostgresSize,
  readPostgresWalStorage,
  summarizeReplicationSlots
} from "./check_foundry_platform_db_storage_wal.mjs";

test("PostgreSQL sizes parse binary units and preserve unlimited settings", () => {
  assert.equal(parsePostgresSize("1GB"), 1024 ** 3);
  assert.equal(parsePostgresSize("64 MB"), 64 * 1024 ** 2);
  assert.equal(parsePostgresSize("-1"), undefined);
});

test("replication slots report retained WAL and invalidation independently", () => {
  const warning = normalizeReplicationSlot({ slot_name: "lagging", active: false, retained_bytes: 2 * 1024 ** 3 });
  const critical = normalizeReplicationSlot({ slot_name: "lost", active: false, retained_bytes: 0, wal_status: "lost" });
  const summary = summarizeReplicationSlots([warning, critical]);
  assert.equal(warning.status, "attention");
  assert.equal(critical.status, "critical");
  assert.equal(summary.status, "critical");
  assert.equal(summary.retainedBytes, 2 * 1024 ** 3);
});

test("WAL directory threshold scales above normal max_wal_size recycling", () => {
  const normal = normalizeWalDirectory({ files: 61, bytes: 1024 ** 3 }, { max_wal_size: "1GB" });
  const large = normalizeWalDirectory({ files: 400, bytes: 5 * 1024 ** 3 }, { max_wal_size: "1GB" });
  assert.equal(normal.status, "ok");
  assert.equal(normal.warningBytes, 4 * 1024 ** 3);
  assert.equal(large.status, "attention");
});

test("archiver only fails when the latest enabled archive attempt remains unresolved", () => {
  assert.equal(normalizeArchiver({ failed_count: 10, last_failed_time: "2026-08-01", last_archived_time: null }, "off").status, "ok");
  assert.equal(normalizeArchiver({ last_failed_time: "2026-08-02", last_archived_time: "2026-08-01" }, "on").status, "critical");
  assert.equal(normalizeArchiver({ last_failed_time: "2026-08-01", last_archived_time: "2026-08-02" }, "on").status, "ok");
});

test("durability settings fail closed for crash safety and distinguish PITR capability", () => {
  const healthy = normalizePostgresDurability({
    fsync: "on",
    fullPageWrites: "on",
    synchronousCommit: "on",
    dataChecksums: "on",
    walLevel: "replica",
    walCompression: "off",
    archiveMode: "off"
  });
  assert.equal(healthy.status, "ok");
  assert.equal(healthy.pitrCapable, false);

  const unsafe = normalizePostgresDurability({
    fsync: "off",
    fullPageWrites: "off",
    synchronousCommit: "off",
    dataChecksums: "off",
    walLevel: "minimal",
    archiveMode: "on",
    archiveCommand: ""
  });
  assert.equal(unsafe.status, "critical");
  assert.ok(unsafe.reasons.includes("critical_fsync_disabled"));
  assert.ok(unsafe.reasons.includes("critical_full_page_writes_disabled"));
  assert.ok(unsafe.reasons.includes("critical_synchronous_commit_disabled"));
  assert.ok(unsafe.reasons.includes("critical_wal_archive_target_missing"));

  const pitr = normalizePostgresDurability({
    fsync: "on",
    fullPageWrites: "on",
    synchronousCommit: "remote_apply",
    dataChecksums: "on",
    walLevel: "replica",
    archiveMode: "always",
    archiveLibrary: "custom_archive_library"
  });
  assert.equal(pitr.status, "ok");
  assert.equal(pitr.pitrCapable, true);
});

test("WAL compression is reported as storage efficiency without weakening durability", () => {
  const disabled = normalizeWalEfficiency({ fullPageWrites: "on", walCompression: "off" });
  assert.equal(disabled.status, "attention");
  assert.deepEqual(disabled.reasons, ["wal_compression_disabled"]);

  const enabled = normalizeWalEfficiency({ fullPageWrites: "on", walCompression: "lz4" });
  assert.equal(enabled.status, "ok");
  assert.deepEqual(enabled.reasons, []);
});

test("WAL storage loading is bounded and degrades when directory listing is unavailable", async () => {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes("server_version_num")) return { rows: [{ server_version_num: 180004, server_version: "18.4", archive_mode: "off", fsync: "on", full_page_writes: "on", synchronous_commit: "on", data_checksums: "on", wal_level: "replica", wal_compression: "lz4", max_wal_size: "1GB" }] };
      if (sql.includes("pg_replication_slots")) return { rows: [] };
      if (sql.includes("pg_stat_archiver")) return { rows: [{ archived_count: 0, failed_count: 0 }] };
      if (sql.includes("pg_ls_waldir")) throw new Error("permission denied");
      if (sql.includes("pg_tablespace")) return { rows: [{ tablespace: "pg_default", bytes: 1000 }] };
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };
  const report = await readPostgresWalStorage(client, { slotLimit: 1000, tablespaceLimit: 1000 });
  assert.equal(report.status, "ok");
  assert.equal(report.summary.serverVersion, "18.4");
  assert.equal(report.summary.walDirectoryStatus, "unavailable");
  assert.equal(report.summary.clusterTablespaceBytes, 1000);
  assert.ok(queries.some(({ sql, params }) => sql.includes("pg_replication_slots") && params[0] === 100));
  assert.ok(queries.some(({ sql, params }) => sql.includes("pg_tablespace") && params[0] === 100));

  const required = await readPostgresWalStorage(client, { requireWalDirectory: true });
  assert.equal(required.status, "attention");
});

test("WAL storage fails closed for unavailable slot evidence and unbounded active slot policy", async () => {
  function clientWith(slotResult) {
    return {
      async query(sql) {
        if (sql.includes("server_version_num")) return { rows: [{ server_version: "18.4", archive_mode: "off", fsync: "on", full_page_writes: "on", synchronous_commit: "on", data_checksums: "on", wal_level: "replica", wal_compression: "off", max_wal_size: "1GB", max_slot_wal_keep_size: "-1" }] };
        if (sql.includes("pg_replication_slots")) {
          if (slotResult instanceof Error) throw slotResult;
          return { rows: slotResult };
        }
        if (sql.includes("pg_stat_archiver")) return { rows: [{}] };
        if (sql.includes("pg_ls_waldir")) return { rows: [{ files: 1, bytes: 16 * 1024 * 1024 }] };
        if (sql.includes("pg_tablespace")) return { rows: [] };
        throw new Error(`unexpected SQL: ${sql}`);
      }
    };
  }

  const unavailable = await readPostgresWalStorage(clientWith(new Error("permission denied")));
  assert.equal(unavailable.status, "attention");
  assert.ok(unavailable.summary.configurationReasons.includes("replication_slots_unavailable"));

  const unbounded = await readPostgresWalStorage(clientWith([{ slot_name: "cdc", active: true, retained_bytes: 0 }]));
  assert.equal(unbounded.status, "attention");
  assert.equal(unbounded.summary.maxSlotWalRetentionUnlimited, true);
  assert.ok(unbounded.summary.configurationReasons.includes("replication_slot_wal_retention_unbounded"));
});
