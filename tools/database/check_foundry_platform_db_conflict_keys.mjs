import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const { Pool } = pg;

export const conflictKeyContracts = [
  {
    id: "transaction-idempotency",
    table: "platform_transaction_idempotency",
    purpose: "generic transaction idempotency claims for the partitioned transaction ledger",
    conflictKeyColumns: ["organization_id", "space_id", "namespace", "area", "stream", "transaction_id"],
    requiredColumns: [
      "organization_id",
      "space_id",
      "namespace",
      "area",
      "stream",
      "transaction_id",
      "transaction_seq",
      "ledger_created_at",
      "requested_created_at",
      "claimed_at"
    ],
    supportingIndexes: [
      {
        indexName: "platform_transaction_idempotency_ledger_idx",
        columns: ["transaction_seq", "ledger_created_at"]
      }
    ]
  },
  {
    id: "project-resource-file-transaction-refs",
    table: "platform_project_resource_file_transaction_refs",
    purpose: "project resource file transaction idempotency claims before partitioned file history writes",
    conflictKeyColumns: ["organization_id", "space_id", "namespace", "project_id", "resource_id", "transaction_id"],
    requiredColumns: [
      "organization_id",
      "space_id",
      "namespace",
      "project_id",
      "resource_id",
      "transaction_id",
      "transaction_committed_at",
      "created_at"
    ],
    supportingIndexes: [
      {
        indexName: "platform_prf_tx_refs_committed_idx",
        columns: [
          "organization_id",
          "space_id",
          "namespace",
          "project_id",
          "resource_id",
          "transaction_committed_at",
          "transaction_id"
        ]
      }
    ]
  },
  {
    id: "execution-attempt-refs",
    table: "platform_execution_attempt_refs",
    purpose: "shared execution attempt routing and duplicate-submit claims before partitioned attempt writes",
    conflictKeyColumns: ["organization_id", "space_id", "namespace", "execution_id", "attempt"],
    requiredColumns: [
      "organization_id",
      "space_id",
      "namespace",
      "execution_id",
      "attempt",
      "attempt_started_at",
      "claimed_at"
    ],
    supportingIndexes: [
      {
        indexName: "platform_execution_attempt_refs_started_idx",
        columns: ["organization_id", "space_id", "namespace", "attempt_started_at", "execution_id", "attempt"]
      }
    ]
  },
  {
    id: "execution-idempotency",
    table: "platform_execution_idempotency",
    purpose: "shared execution request idempotency across all registered execution kinds",
    conflictKeyColumns: ["organization_id", "space_id", "namespace", "kind_id", "idempotency_key"],
    requiredColumns: [
      "organization_id",
      "space_id",
      "namespace",
      "kind_id",
      "idempotency_key",
      "execution_id",
      "request_hash",
      "created_at"
    ],
    supportingIndexes: [
      {
        indexName: "platform_execution_idempotency_execution_idx",
        columns: ["organization_id", "space_id", "namespace", "execution_id", "created_at"]
      }
    ]
  }
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL conflict-key status check",
    "",
    "Usage:",
    "  npm run db:conflict-keys:status",
    "  npm run db:conflict-keys:status -- --strict",
    "  npm run db:conflict-keys:status:help",
    "  npm run db:conflict-keys:status:test",
    "",
    "Behavior:",
    "  Runs read-only catalog diagnostics for narrow idempotency and ref tables.",
    "  Verifies table presence, required claim columns, primary/unique conflict keys, supporting timestamp indexes, and FORCE RLS.",
    "  Treats missing tables, missing columns, missing unique conflict keys, and missing FORCE RLS as critical.",
    "  Treats missing, drifted, invalid, or not-ready supporting indexes as attention because they are performance risks.",
    "  Does not modify schema, repair indexes, rewrite data, or run application writes.",
    "  Without --strict, attention and critical findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, conflict-key status is ok.",
    "  1  With --strict, one or more conflict-key diagnostics need attention.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function normalizeIndexKeyExpression(expression) {
  return String(expression ?? "")
    .trim()
    .replace(/^"(.+)"$/, "$1")
    .replace(/\s+(asc|desc)\b/ig, "")
    .replace(/\s+nulls\s+(first|last)\b/ig, "")
    .replace(/\s+\S+_ops\b/ig, "")
    .replace(/^\((.*)\)$/, "$1")
    .replace(/^"(.+)"$/, "$1")
    .trim()
    .toLowerCase();
}

function normalizeStringArray(values) {
  return (values ?? []).map((value) => String(value).toLowerCase());
}

function sameColumns(actual, expected) {
  const normalizedActual = normalizeStringArray(actual);
  const normalizedExpected = normalizeStringArray(expected);
  if (normalizedActual.length !== normalizedExpected.length) return false;
  return normalizedExpected.every((column, index) => normalizedActual[index] === column);
}

function statusRank(status) {
  if (status === "critical") return 2;
  if (status === "attention") return 1;
  return 0;
}

export function normalizeConflictKeyContract(contract, catalog) {
  const table = catalog.tablesByName.get(contract.table);
  const tablePresent = Boolean(table?.present);
  const columns = catalog.columnsByTable.get(contract.table) ?? new Set();
  const indexes = catalog.indexesByTable.get(contract.table) ?? [];
  const missingColumns = contract.requiredColumns.filter((column) => !columns.has(column));
  const conflictIndex = indexes.find((index) =>
    (index.primary || index.unique) && sameColumns(index.columns, contract.conflictKeyColumns)
  );
  const supportingIndexes = contract.supportingIndexes.map((expected) => {
    const index = indexes.find((candidate) => candidate.indexName === expected.indexName);
    const present = Boolean(index);
    const columnsMatch = present ? sameColumns(index.columns, expected.columns) : false;
    const valid = present ? index.valid !== false : false;
    const ready = present ? index.ready !== false : false;
    const reasons = [];
    if (!present) reasons.push("supporting_index_missing");
    else {
      if (!columnsMatch) reasons.push("supporting_index_columns_drift");
      if (!valid || !ready) reasons.push("supporting_index_invalid");
    }
    return {
      indexName: expected.indexName,
      expectedColumns: expected.columns,
      columns: index?.columns ?? [],
      present,
      valid,
      ready,
      columnsMatch,
      status: reasons.length ? "attention" : "ok",
      reasons
    };
  });

  const reasons = [];
  if (!tablePresent) reasons.push("missing_table");
  if (missingColumns.length) reasons.push("missing_columns");
  if (!conflictIndex) reasons.push("missing_conflict_key");
  else if (conflictIndex.valid === false || conflictIndex.ready === false) reasons.push("conflict_key_invalid");
  if (tablePresent && table?.rlsEnabled !== true) reasons.push("rls_not_enabled");
  if (tablePresent && table?.rlsForced !== true) reasons.push("rls_not_forced");
  for (const index of supportingIndexes) {
    reasons.push(...index.reasons);
  }

  const hasCritical = reasons.some((reason) => [
    "missing_table",
    "missing_columns",
    "missing_conflict_key",
    "conflict_key_invalid",
    "rls_not_enabled",
    "rls_not_forced"
  ].includes(reason));
  const status = hasCritical ? "critical" : reasons.length ? "attention" : "ok";

  return {
    id: contract.id,
    table: contract.table,
    purpose: contract.purpose,
    status,
    reasons,
    tablePresent,
    rlsEnabled: table?.rlsEnabled ?? false,
    rlsForced: table?.rlsForced ?? false,
    requiredColumns: contract.requiredColumns,
    missingColumns,
    conflictKeyColumns: contract.conflictKeyColumns,
    conflictKeyPresent: Boolean(conflictIndex),
    conflictKeyIndexName: conflictIndex?.indexName ?? null,
    conflictKeyValid: conflictIndex ? conflictIndex.valid !== false && conflictIndex.ready !== false : false,
    supportingIndexes
  };
}

export function normalizeConflictKeyContracts(catalog, contracts = conflictKeyContracts) {
  return contracts.map((contract) => normalizeConflictKeyContract(contract, catalog));
}

export function summarizeConflictKeyStatus(contracts) {
  const criticalContracts = contracts.filter((contract) => contract.status === "critical");
  const attentionContracts = contracts.filter((contract) => contract.status === "attention");
  const missingTables = contracts.filter((contract) => !contract.tablePresent);
  const missingColumns = contracts.flatMap((contract) =>
    contract.missingColumns.map((column) => ({ table: contract.table, column }))
  );
  const missingConflictKeys = contracts.filter((contract) => !contract.conflictKeyPresent);
  const invalidIndexes = contracts.flatMap((contract) => [
    ...(contract.conflictKeyPresent && !contract.conflictKeyValid
      ? [{ table: contract.table, indexName: contract.conflictKeyIndexName, kind: "conflict_key" }]
      : []),
    ...contract.supportingIndexes
      .filter((index) => index.present && (index.valid === false || index.ready === false))
      .map((index) => ({ table: contract.table, indexName: index.indexName, kind: "supporting" }))
  ]);

  return {
    status: criticalContracts.length ? "critical" : attentionContracts.length ? "attention" : "ok",
    contracts: contracts.length,
    okContracts: contracts.filter((contract) => contract.status === "ok").length,
    attentionContracts: attentionContracts.length,
    criticalContracts: criticalContracts.length,
    missingTables: missingTables.length,
    missingColumns: missingColumns.length,
    missingConflictKeys: missingConflictKeys.length,
    invalidIndexes: invalidIndexes.length
  };
}

async function loadConflictKeyTableRows(client, tableNames) {
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     )
     select watched.table_name,
            cls.oid is not null as present,
            coalesce(cls.relrowsecurity, false) as rls_enabled,
            coalesce(cls.relforcerowsecurity, false) as rls_forced
     from watched
     left join pg_namespace namespace
       on namespace.nspname = current_schema()
     left join pg_class cls
       on cls.relname = watched.table_name
      and cls.relnamespace = namespace.oid
      and cls.relkind in ('r', 'p')
     order by watched.table_name asc`,
    [tableNames]
  );
  return result.rows;
}

async function loadConflictKeyColumnRows(client, tableNames) {
  const result = await client.query(
    `select cls.relname as table_name,
            attr.attname as column_name
     from pg_class cls
     join pg_namespace namespace
       on namespace.oid = cls.relnamespace
     join pg_attribute attr
       on attr.attrelid = cls.oid
      and attr.attnum > 0
      and not attr.attisdropped
     where namespace.nspname = current_schema()
       and cls.relname = any($1::text[])
       and cls.relkind in ('r', 'p')
     order by cls.relname asc, attr.attnum asc`,
    [tableNames]
  );
  return result.rows;
}

async function loadConflictKeyIndexRows(client, tableNames) {
  const result = await client.query(
    `select table_class.relname as table_name,
            index_class.relname as index_name,
            index_info.indisprimary as is_primary,
            index_info.indisunique as is_unique,
            index_info.indisvalid as is_valid,
            index_info.indisready as is_ready,
            array_agg(pg_get_indexdef(index_info.indexrelid, key_position.position, true) order by key_position.position)
              filter (where key_position.position is not null) as key_columns
     from pg_class table_class
     join pg_namespace namespace
       on namespace.oid = table_class.relnamespace
     join pg_index index_info
       on index_info.indrelid = table_class.oid
     join pg_class index_class
       on index_class.oid = index_info.indexrelid
     left join lateral generate_series(1, index_info.indnkeyatts) as key_position(position)
       on true
     where namespace.nspname = current_schema()
       and table_class.relname = any($1::text[])
       and table_class.relkind in ('r', 'p')
     group by table_class.relname,
              index_class.relname,
              index_info.indexrelid,
              index_info.indisprimary,
              index_info.indisunique,
              index_info.indisvalid,
              index_info.indisready
     order by table_class.relname asc, index_class.relname asc`,
    [tableNames]
  );
  return result.rows;
}

export function normalizeConflictKeyCatalog(tableRows, columnRows, indexRows) {
  const tablesByName = new Map(tableRows.map((row) => [
    row.table_name,
    {
      present: row.present === true,
      rlsEnabled: row.rls_enabled === true,
      rlsForced: row.rls_forced === true
    }
  ]));
  const columnsByTable = new Map();
  for (const row of columnRows) {
    const existing = columnsByTable.get(row.table_name) ?? new Set();
    existing.add(row.column_name);
    columnsByTable.set(row.table_name, existing);
  }
  const indexesByTable = new Map();
  for (const row of indexRows) {
    const existing = indexesByTable.get(row.table_name) ?? [];
    existing.push({
      table: row.table_name,
      indexName: row.index_name,
      primary: row.is_primary === true,
      unique: row.is_unique === true,
      valid: row.is_valid === true,
      ready: row.is_ready === true,
      columns: (row.key_columns ?? []).map((column) => normalizeIndexKeyExpression(column))
    });
    indexesByTable.set(row.table_name, existing);
  }
  return { tablesByName, columnsByTable, indexesByTable };
}

export function validateConflictKeyContracts(contracts = conflictKeyContracts) {
  const errors = [];
  const ids = new Set();
  const tables = new Set();
  for (const contract of contracts) {
    if (ids.has(contract.id)) errors.push(`${contract.id}: duplicate contract id`);
    ids.add(contract.id);
    if (tables.has(contract.table)) errors.push(`${contract.table}: duplicate conflict-key table`);
    tables.add(contract.table);
    if (!contract.conflictKeyColumns?.length) errors.push(`${contract.id}: missing conflictKeyColumns`);
    if (!contract.requiredColumns?.length) errors.push(`${contract.id}: missing requiredColumns`);
    for (const column of contract.conflictKeyColumns ?? []) {
      if (!contract.requiredColumns?.includes(column)) {
        errors.push(`${contract.id}: conflict key column ${column} is not listed in requiredColumns`);
      }
    }
    const firstTenantColumns = (contract.conflictKeyColumns ?? []).slice(0, 3).join(",");
    if (firstTenantColumns !== "organization_id,space_id,namespace") {
      errors.push(`${contract.id}: conflict key must start with organization_id, space_id, namespace`);
    }
    if (!contract.supportingIndexes?.length) {
      errors.push(`${contract.id}: missing supportingIndexes`);
    }
  }
  return errors;
}

export async function readPostgresConflictKeyStatus(client, options = {}) {
  const contracts = options.contracts ?? conflictKeyContracts;
  const tableNames = [...new Set(contracts.map((contract) => contract.table))];
  const tableRows = await loadConflictKeyTableRows(client, tableNames);
  const columnRows = await loadConflictKeyColumnRows(client, tableNames);
  const indexRows = await loadConflictKeyIndexRows(client, tableNames);
  const catalog = normalizeConflictKeyCatalog(tableRows, columnRows, indexRows);
  const normalizedContracts = normalizeConflictKeyContracts(catalog, contracts);
  const summary = summarizeConflictKeyStatus(normalizedContracts);
  return {
    status: summary.status,
    summary,
    contracts: normalizedContracts
  };
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const strict = args.includes("--strict");

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const definitionErrors = validateConflictKeyContracts();
  if (definitionErrors.length) {
    throw new Error(`Invalid conflict-key contracts: ${definitionErrors.join("; ")}`);
  }

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const diagnostics = await readPostgresConflictKeyStatus(client);
    const schemaResult = await client.query("select current_schema() as schema");
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: schemaResult.rows[0]?.schema ?? null,
      strict,
      ...diagnostics
    }, null, 2));
    if (strict && diagnostics.status !== "ok") {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
      }
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
