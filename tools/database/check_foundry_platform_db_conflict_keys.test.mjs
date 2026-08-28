import assert from "node:assert/strict";
import test from "node:test";

import {
  conflictKeyContracts,
  normalizeConflictKeyCatalog,
  normalizeConflictKeyContracts,
  readPostgresConflictKeyStatus,
  summarizeConflictKeyStatus,
  validateConflictKeyContracts
} from "./check_foundry_platform_db_conflict_keys.mjs";

function buildCatalogRows(contracts = conflictKeyContracts) {
  const tableRows = contracts.map((contract) => ({
    table_name: contract.table,
    present: true,
    rls_enabled: true,
    rls_forced: true
  }));
  const columnRows = contracts.flatMap((contract) =>
    contract.requiredColumns.map((column) => ({
      table_name: contract.table,
      column_name: column
    }))
  );
  const indexRows = contracts.flatMap((contract) => [
    {
      table_name: contract.table,
      index_name: `${contract.table}_pkey`,
      is_primary: true,
      is_unique: true,
      is_valid: true,
      is_ready: true,
      key_columns: contract.conflictKeyColumns
    },
    ...contract.supportingIndexes.map((index) => ({
      table_name: contract.table,
      index_name: index.indexName,
      is_primary: false,
      is_unique: false,
      is_valid: true,
      is_ready: true,
      key_columns: index.columns.map((column, indexPosition) =>
        indexPosition >= index.columns.length - 2 ? `${column} DESC` : column
      )
    }))
  ]);
  return { tableRows, columnRows, indexRows };
}

test("conflictKeyContracts covers high-growth idempotency and ref tables", () => {
  const names = new Set(conflictKeyContracts.map((contract) => contract.table));
  for (const name of [
    "platform_transaction_idempotency",
    "platform_project_resource_file_transaction_refs",
    "platform_execution_attempt_refs",
    "platform_execution_idempotency"
  ]) {
    assert.equal(names.has(name), true, `${name} should have a conflict-key contract`);
  }
});

test("validateConflictKeyContracts verifies ids, tenant-scoped keys, and supporting indexes", () => {
  assert.deepEqual(validateConflictKeyContracts(conflictKeyContracts), []);
  assert.deepEqual(validateConflictKeyContracts([{
    id: "broken",
    table: "platform_broken_refs",
    purpose: "broken",
    conflictKeyColumns: ["organization_id", "namespace", "run_id"],
    requiredColumns: ["organization_id", "namespace"],
    supportingIndexes: []
  }]), [
    "broken: conflict key column run_id is not listed in requiredColumns",
    "broken: conflict key must start with organization_id, space_id, namespace",
    "broken: missing supportingIndexes"
  ]);
});

test("normalizeConflictKeyContracts reports ok for complete catalog contracts", () => {
  const { tableRows, columnRows, indexRows } = buildCatalogRows();
  const catalog = normalizeConflictKeyCatalog(tableRows, columnRows, indexRows);
  const contracts = normalizeConflictKeyContracts(catalog);
  const summary = summarizeConflictKeyStatus(contracts);

  assert.equal(summary.status, "ok");
  assert.equal(summary.contracts, conflictKeyContracts.length);
  assert.equal(summary.okContracts, conflictKeyContracts.length);
  assert.equal(summary.attentionContracts, 0);
  assert.equal(summary.criticalContracts, 0);
  assert.equal(contracts.every((contract) => contract.conflictKeyPresent), true);
});

test("normalizeConflictKeyContracts marks missing tables, columns, and conflict keys as critical", () => {
  const [contract] = conflictKeyContracts;
  const { tableRows, columnRows } = buildCatalogRows([contract]);
  const catalog = normalizeConflictKeyCatalog(
    tableRows.map((row) => ({ ...row, present: false })),
    columnRows.filter((row) => row.column_name !== "transaction_id"),
    []
  );
  const [result] = normalizeConflictKeyContracts(catalog, [contract]);

  assert.equal(result.status, "critical");
  assert.deepEqual(result.missingColumns, ["transaction_id"]);
  assert.equal(result.conflictKeyPresent, false);
  assert.deepEqual(result.reasons, [
    "missing_table",
    "missing_columns",
    "missing_conflict_key",
    "supporting_index_missing"
  ]);

  const summary = summarizeConflictKeyStatus([result]);
  assert.equal(summary.status, "critical");
  assert.equal(summary.missingTables, 1);
  assert.equal(summary.missingColumns, 1);
  assert.equal(summary.missingConflictKeys, 1);
});

test("normalizeConflictKeyContracts marks missing FORCE RLS as critical", () => {
  const [contract] = conflictKeyContracts;
  const { tableRows, columnRows, indexRows } = buildCatalogRows([contract]);
  const catalog = normalizeConflictKeyCatalog(
    tableRows.map((row) => ({ ...row, rls_enabled: true, rls_forced: false })),
    columnRows,
    indexRows
  );
  const [result] = normalizeConflictKeyContracts(catalog, [contract]);

  assert.equal(result.status, "critical");
  assert.deepEqual(result.reasons, ["rls_not_forced"]);
});

test("normalizeConflictKeyContracts marks supporting index drift as attention", () => {
  const [contract] = conflictKeyContracts;
  const { tableRows, columnRows, indexRows } = buildCatalogRows([contract]);
  const catalog = normalizeConflictKeyCatalog(
    tableRows,
    columnRows,
    indexRows.map((row) => row.index_name === contract.supportingIndexes[0].indexName
      ? { ...row, is_valid: false, key_columns: ["ledger_created_at"] }
      : row)
  );
  const [result] = normalizeConflictKeyContracts(catalog, [contract]);

  assert.equal(result.status, "attention");
  assert.deepEqual(result.reasons, ["supporting_index_columns_drift", "supporting_index_invalid"]);
  assert.equal(result.supportingIndexes[0].columnsMatch, false);
  assert.equal(result.supportingIndexes[0].valid, false);

  const summary = summarizeConflictKeyStatus([result]);
  assert.equal(summary.status, "attention");
  assert.equal(summary.invalidIndexes, 1);
});

test("readPostgresConflictKeyStatus reads catalog once per metadata family", async () => {
  const { tableRows, columnRows, indexRows } = buildCatalogRows();
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("relrowsecurity")) return { rows: tableRows };
      if (sql.includes("pg_attribute")) return { rows: columnRows };
      if (sql.includes("indisprimary")) return { rows: indexRows };
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };

  const result = await readPostgresConflictKeyStatus(client);

  assert.equal(result.status, "ok");
  assert.equal(calls.length, 3);
  assert.equal(calls.every((call) => call.params[0].includes("platform_transaction_idempotency")), true);
});
