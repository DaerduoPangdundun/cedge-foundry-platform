import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  applyBaseDatabaseSquash,
  buildBaseDatabaseSquashPlan
} from "./squash_foundry_platform_db_schema_baseline.mjs";

const checksum = (value) => createHash("sha256").update(value).digest("hex");

test("base-database consolidation preserves exact module order and retires provenance", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-schema-squash-"));
  try {
    const schemaDir = join(root, "apps", "api", "schema", "baseline");
    await mkdir(schemaDir, { recursive: true });
    const modules = [
      "00_reset.sql", "10_core.sql", "20_data.sql", "30_apps.sql",
      "40_objects.sql", "58_dataset.sql", "70_execution.sql", "80_storage.sql",
      "89_indexes.sql", "90_seed.sql", "98_guard.sql", "99_rls.sql", "zz_final.sql"
    ];
    const contents = Object.fromEntries(modules.map((name, index) => [name, `select ${index};\n`]));
    for (const name of modules) await writeFile(join(schemaDir, name), contents[name]);
    await writeFile(join(schemaDir, "manifest.json"), JSON.stringify({
      kind: "postgres_schema_baseline_manifest",
      version: 1,
      modules,
      moduleChecksums: Object.fromEntries(modules.map((name) => [name, checksum(contents[name])])),
      retiredModules: [{
        version: "09_old",
        filename: "09_old.sql",
        checksum: "a".repeat(64),
        retiredAt: "2026-08-01",
        reason: "Previously retired reviewed module."
      }]
    }, null, 2));

    const plan = await buildBaseDatabaseSquashPlan(schemaDir);
    assert.equal(plan.sourceModules.length, modules.length);
    assert.equal(plan.outputs.length, 7);
    assert.deepEqual(plan.outputs.flatMap((output) => output.sourceModules), modules);
    const result = await applyBaseDatabaseSquash(plan);
    assert.equal(result.activeModulesAfter, 7);
    const diskSql = (await readdir(schemaDir)).filter((name) => name.endsWith(".sql")).sort();
    assert.deepEqual(diskSql, plan.outputs.map((output) => output.filename));
    const manifest = JSON.parse(await readFile(join(schemaDir, "manifest.json"), "utf8"));
    assert.equal(manifest.retiredModules.length, modules.length + 1);
    for (const name of modules) {
      const retirement = manifest.retiredModules.find((entry) => entry.filename === name);
      assert.equal(retirement?.checksum, checksum(contents[name]));
    }
    const consolidated = await Promise.all(diskSql.map((name) => readFile(join(schemaDir, name), "utf8")));
    let previous = -1;
    for (let index = 0; index < modules.length; index += 1) {
      const position = consolidated.join("\n").indexOf(`select ${index};`);
      assert.ok(position > previous);
      previous = position;
    }
    const repeated = await buildBaseDatabaseSquashPlan(schemaDir);
    assert.equal(repeated.alreadyConsolidated, true);
    const noOp = await applyBaseDatabaseSquash(repeated);
    assert.equal(noOp.alreadyConsolidated, true);
    assert.equal(noOp.activeModulesAfter, 7);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("base-database consolidation refuses active checksum drift", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-schema-squash-drift-"));
  try {
    const schemaDir = join(root, "apps", "api", "schema", "baseline");
    await mkdir(schemaDir, { recursive: true });
    const modules = ["00_reset.sql", "10_core.sql", "30_apps.sql", "58_dataset.sql", "80_storage.sql", "90_seed.sql", "99_rls.sql"];
    for (const name of modules) await writeFile(join(schemaDir, name), "select 1;\n");
    await writeFile(join(schemaDir, "manifest.json"), JSON.stringify({
      kind: "postgres_schema_baseline_manifest",
      version: 1,
      modules,
      moduleChecksums: Object.fromEntries(modules.map((name) => [name, "0".repeat(64)])),
      retiredModules: []
    }));
    await assert.rejects(buildBaseDatabaseSquashPlan(schemaDir), /checksum mismatch/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
