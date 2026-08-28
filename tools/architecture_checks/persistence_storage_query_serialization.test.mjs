import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();

async function functionSource(file, functionName, nextMarker) {
  const source = await readFile(join(root, file), "utf8");
  const start = source.indexOf(`export async function ${functionName}`);
  assert.notEqual(start, -1, `${file}: ${functionName}`);
  const end = nextMarker ? source.indexOf(nextMarker, start + 1) : source.length;
  assert.notEqual(end, -1, `${file}: ${nextMarker}`);
  return source.slice(start, end);
}

test("storage diagnostics serialize queries on each PostgreSQL client", async () => {
  const contracts = [
    ["tools/database/check_foundry_platform_db_storage.mjs", "readPostgresStorageStatus", "if (isStorageStatusMainModule"],
    ["tools/database/check_foundry_platform_db_storage_project_files.mjs", "loadProjectResourceFileCompactionRows", undefined],
    ["tools/database/check_foundry_platform_db_storage_footprint.mjs", "readPostgresStorageFootprint", undefined],
    ["tools/database/check_foundry_platform_db_storage_wal.mjs", "readPostgresWalStorage", undefined],
    ["tools/database/check_foundry_platform_db_storage_host.mjs", "readPostgresHostStorage", undefined]
  ];
  for (const [file, functionName, nextMarker] of contracts) {
    const source = await functionSource(file, functionName, nextMarker);
    assert.doesNotMatch(source, /Promise\.all\s*\(/u, `${file}: ${functionName} must not overlap queries on one pg client`);
  }
});
