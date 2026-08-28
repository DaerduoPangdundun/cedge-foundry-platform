import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import { retentionWatchFamilies } from "../database/check_foundry_platform_db_retention.mjs";
import {
  dataConnectionStorageLifecycleContract,
  validateDataConnectionStorageLifecycleContract
} from "./data_connection_storage_lifecycle_contract.mjs";

const baselineRoot = join(process.cwd(), "apps", "api", "schema", "baseline");

test("every declared Data Connection table has one verified lifecycle", async () => {
  const schemaSql = await readBaselineSql();
  const declaredTables = matches(schemaSql, /create table(?: if not exists)?\s+(platform_data_connection_[a-z0-9_]+)/gi);
  const droppedTables = matches(schemaSql, /drop table if exists\s+(platform_data_connection_[a-z0-9_]+)/gi);
  const errors = validateDataConnectionStorageLifecycleContract({
    declaredTables,
    droppedTables,
    retentionFamilies: retentionWatchFamilies,
    schemaSql
  });

  assert.equal(dataConnectionStorageLifecycleContract.length, declaredTables.length);
  assert.deepEqual(errors, []);
});

test("a new Data Connection table fails closed until its lifecycle is classified", async () => {
  const schemaSql = await readBaselineSql();
  const declaredTables = [
    ...matches(schemaSql, /create table(?: if not exists)?\s+(platform_data_connection_[a-z0-9_]+)/gi),
    "platform_data_connection_unbounded_history"
  ];
  const errors = validateDataConnectionStorageLifecycleContract({
    declaredTables,
    droppedTables: matches(schemaSql, /drop table if exists\s+(platform_data_connection_[a-z0-9_]+)/gi),
    retentionFamilies: retentionWatchFamilies,
    schemaSql
  });

  assert.deepEqual(errors, ["unclassified Data Connection table: platform_data_connection_unbounded_history"]);
});

async function readBaselineSql() {
  const files = (await readdir(baselineRoot)).filter((file) => file.endsWith(".sql")).sort();
  return (await Promise.all(files.map((file) => readFile(join(baselineRoot, file), "utf8")))).join("\n").toLowerCase();
}

function matches(source, pattern) {
  return [...source.matchAll(pattern)].map((match) => match[1]);
}
