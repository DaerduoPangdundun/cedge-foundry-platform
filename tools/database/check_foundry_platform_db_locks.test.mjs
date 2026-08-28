import assert from "node:assert/strict";
import test from "node:test";

import {
  lockWatchTables,
  normalizeAdvisoryLockRow,
  normalizeLockRow,
  normalizePostgresSetting,
  normalizeTransactionRow,
  postgresSettingMs,
  summarizeLockStatus,
  writeBatchLockGuards
} from "./check_foundry_platform_db_locks.mjs";

test("lockWatchTables covers high-growth storage families", () => {
  const names = new Set(lockWatchTables.map((table) => table.table));
  for (const table of [
    "platform_events",
    "platform_transactions",
    "platform_project_resource_files",
    "platform_project_resource_file_transactions",
    "platform_project_resource_file_manifests",
    "platform_indexed_objects",
    "platform_object_links",
    "platform_agent_runtime_dynamic_nodes",
    "platform_workflow_lineage_relationships"
  ]) {
    assert.ok(names.has(table), `expected watched lock table ${table}`);
  }
});

test("postgres setting normalization converts common time units", () => {
  assert.equal(postgresSettingMs({ setting: "5000", unit: "ms" }), 5000);
  assert.equal(postgresSettingMs({ setting: "5", unit: "s" }), 5000);
  assert.equal(postgresSettingMs({ setting: "2", unit: "min" }), 120000);
  assert.equal(postgresSettingMs({ setting: "1", unit: "h" }), 3600000);
  assert.equal(postgresSettingMs({ setting: "64", unit: "" }), undefined);

  assert.deepEqual(normalizePostgresSetting({
    name: "lock_timeout",
    setting: "5000",
    unit: "ms",
    source: "session",
    boot_val: "0",
    reset_val: "0"
  }), {
    name: "lock_timeout",
    setting: "5000",
    unit: "ms",
    source: "session",
    bootValue: "0",
    resetValue: "0",
    valueMs: 5000
  });
});

test("normalizes relation and advisory locks", () => {
  assert.deepEqual(normalizeLockRow({
    table_name: "platform_events",
    locktype: "relation",
    mode: "RowExclusiveLock",
    granted: "f",
    pid: "123",
    blocking_pids: [99],
    application_name: "writer",
    state: "active",
    wait_event_type: "Lock",
    wait_event: "relation",
    xact_age_ms: "1200",
    query_age_ms: "800",
    query_preview: "insert into platform_events ..."
  }), {
    table: "platform_events",
    lockType: "relation",
    mode: "RowExclusiveLock",
    granted: false,
    pid: 123,
    blockingPids: [99],
    applicationName: "writer",
    state: "active",
    waitEventType: "Lock",
    waitEvent: "relation",
    xactAgeMs: 1200,
    queryAgeMs: 800,
    queryPreview: "insert into platform_events ..."
  });

  assert.deepEqual(normalizeAdvisoryLockRow({
    locktype: "advisory",
    mode: "ExclusiveLock",
    granted: true,
    pid: 42,
    classid: "7",
    objid: "9",
    objsubid: "1",
    virtualtransaction: "3/4",
    blocking_pids: [],
    application_name: "scheduler",
    state: "idle",
    wait_event_type: null,
    wait_event: null
  }), {
    lockType: "advisory",
    mode: "ExclusiveLock",
    granted: true,
    pid: 42,
    applicationName: "scheduler",
    state: "idle",
    waitEventType: null,
    waitEvent: null,
    blockingPids: [],
    classId: 7,
    objectId: 9,
    objSubId: 1,
    virtualTransaction: "3/4"
  });
});

test("summarizeLockStatus reports ok when there are no waiting locks or long transactions", () => {
  assert.deepEqual(summarizeLockStatus([], [], []), {
    status: "ok",
    reasons: [],
    thresholds: {
      warnWaitingLocks: 1,
      criticalWaitingLocks: 5,
      warnLongTransactionMs: 30000,
      criticalLongTransactionMs: 300000,
      warnIdleInTransactionMs: 15000,
      criticalIdleInTransactionMs: 120000
    },
    watchedTables: lockWatchTables.length,
    watchedRelationLocks: 0,
    waitingRelationLocks: 0,
    advisoryLocks: 0,
    waitingAdvisoryLocks: 0,
    waitingLocks: 0,
    activeTransactions: 0,
    longTransactions: 0,
    criticalLongTransactions: 0,
    idleInTransaction: 0,
    criticalIdleInTransaction: 0
  });
  assert.equal(writeBatchLockGuards.lockTimeoutMs, 5000);
  assert.equal(writeBatchLockGuards.idleInTransactionSessionTimeoutMs, 15000);
});

test("summarizeLockStatus flags waiting locks", () => {
  const summary = summarizeLockStatus(
    [
      { granted: false },
      { granted: true }
    ],
    [],
    [{ granted: false }],
    {
      warnWaitingLocks: 1,
      criticalWaitingLocks: 4,
      warnLongTransactionMs: 30000,
      criticalLongTransactionMs: 300000,
      warnIdleInTransactionMs: 15000,
      criticalIdleInTransactionMs: 120000
    }
  );

  assert.equal(summary.status, "attention");
  assert.deepEqual(summary.reasons, ["waiting_locks"]);
  assert.equal(summary.waitingLocks, 2);
});

test("summarizeLockStatus flags critical long and idle transactions", () => {
  const transaction = normalizeTransactionRow({
    pid: "10",
    application_name: "writer",
    state: "idle in transaction",
    wait_event_type: "Client",
    wait_event: "ClientRead",
    xact_start: "2026-06-19T00:00:00.000Z",
    query_start: "2026-06-19T00:00:01.000Z",
    state_change: "2026-06-19T00:00:02.000Z",
    xact_age_ms: "500000",
    query_age_ms: "499000",
    state_age_ms: "498000",
    query_preview: "update platform_indexed_objects ..."
  });
  const summary = summarizeLockStatus([], [transaction], []);

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.reasons, ["critical_long_transactions", "critical_idle_in_transaction"]);
  assert.equal(summary.criticalLongTransactions, 1);
  assert.equal(summary.criticalIdleInTransaction, 1);
});
