import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  readStorageStatusDiagnosticSource,
  storageStatusDiagnosticFiles
} from "./persistence_schema_tool_core_checks.mjs";
import {
  dbMaintenanceSourceFiles,
  dbMaintenanceTestFiles,
  readDbMaintenanceModuleFamily
} from "./persistence_schema_tool_operations_checks.mjs";

test("storage architecture diagnostics follow the split module family", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-storage-architecture-"));
  try {
    for (const [index, file] of storageStatusDiagnosticFiles.entries()) {
      const path = join(root, file);
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, `export const diagnostic${index} = "token-${index}";\n`);
    }

    const source = await readStorageStatusDiagnosticSource(root);
    for (let index = 0; index < storageStatusDiagnosticFiles.length; index += 1) {
      assert.match(source, new RegExp(`token-${index}`));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("database maintenance architecture checks follow split source and test families", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-maintenance-architecture-"));
  try {
    const files = [...dbMaintenanceSourceFiles, ...dbMaintenanceTestFiles];
    for (const [index, file] of files.entries()) {
      const path = join(root, file);
      await mkdir(join(path, ".."), { recursive: true });
      await writeFile(path, `export const maintenanceToken${index} = "token-${index}";\n`);
    }

    const source = await readDbMaintenanceModuleFamily(root, dbMaintenanceSourceFiles);
    const tests = await readDbMaintenanceModuleFamily(root, dbMaintenanceTestFiles);
    for (let index = 0; index < dbMaintenanceSourceFiles.length; index += 1) {
      assert.match(source, new RegExp(`token-${index}`));
    }
    for (let index = 0; index < dbMaintenanceTestFiles.length; index += 1) {
      assert.match(tests, new RegExp(`token-${index + dbMaintenanceSourceFiles.length}`));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
