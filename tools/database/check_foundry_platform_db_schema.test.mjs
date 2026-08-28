import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildSchemaBaselineRepairPlan,
  compareSchemaBaseline,
  loadSchemaBaselineManifest,
  loadSchemaBaselineModuleFilenames,
  resolveRepoRoot
} from "./check_foundry_platform_db_schema.mjs";

const localBaseline = {
  filename: "00_reset_and_schema_status.sql",
  version: "00_reset_and_schema_status",
  checksum: "file-checksum"
};

test("resolveRepoRoot finds the repository root from root and apps/api", () => {
  const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

  assert.equal(resolveRepoRoot(root), root);
  assert.equal(resolveRepoRoot(join(root, "apps", "api")), root);
});

test("compareSchemaBaseline reports ok when applied checksums match", () => {
  const result = compareSchemaBaseline([localBaseline], [{
    version: localBaseline.version,
    filename: localBaseline.filename,
    checksum: localBaseline.checksum,
    status: "applied"
  }]);

  assert.equal(result.status, "ok");
  assert.deepEqual(result.summary, {
    matched: 1,
    mismatched: 0,
    missingInDatabase: 0,
    extraInDatabase: 0,
    retiredInDatabase: 0,
    retiredMismatched: 0
  });
  assert.equal(result.matched.length, 1);
});

test("loadSchemaBaselineModuleFilenames enforces manifest order and exact directory contents", async () => {
  const dir = await mkdtemp(join(tmpdir(), "schema-baseline-"));
  try {
    await writeFile(join(dir, "10_core_runtime.sql"), "select 2;", "utf8");
    await writeFile(join(dir, "00_reset_and_schema_status.sql"), "select 1;", "utf8");
    await writeFile(
      join(dir, "manifest.json"),
      JSON.stringify({
        kind: "postgres_schema_baseline_manifest",
        version: 1,
        modules: ["00_reset_and_schema_status.sql", "10_core_runtime.sql"],
        moduleChecksums: {
          "00_reset_and_schema_status.sql": checksum("select 1;"),
          "10_core_runtime.sql": checksum("select 2;")
        },
        retiredModules: [{
          version: "05_retired",
          filename: "05_retired.sql",
          checksum: "a".repeat(64),
          retiredAt: "2026-07-15",
          reason: "Historical module retained for provenance."
        }]
      }),
      "utf8"
    );

    assert.deepEqual(await loadSchemaBaselineModuleFilenames(dir), [
      "00_reset_and_schema_status.sql",
      "10_core_runtime.sql"
    ]);
    assert.equal((await loadSchemaBaselineManifest(dir)).retiredModules[0]?.version, "05_retired");

    await writeFile(join(dir, "10_core_runtime.sql"), "select 200;", "utf8");
    await assert.rejects(
      () => loadSchemaBaselineModuleFilenames(dir),
      /immutable module checksum mismatch: 10_core_runtime\.sql/
    );
    await writeFile(join(dir, "10_core_runtime.sql"), "select 2;", "utf8");

    await writeFile(join(dir, "20_extra.sql"), "select 3;", "utf8");
    await assert.rejects(
      () => loadSchemaBaselineModuleFilenames(dir),
      /PostgreSQL schema baseline module mismatch/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("loadSchemaBaselineManifest rejects unsafe retirement metadata", async () => {
  const dir = await mkdtemp(join(tmpdir(), "schema-baseline-"));
  try {
    await writeFile(join(dir, "00_reset_and_schema_status.sql"), "select 1;", "utf8");
    await writeFile(
      join(dir, "manifest.json"),
      JSON.stringify({
        kind: "postgres_schema_baseline_manifest",
        version: 1,
        modules: ["00_reset_and_schema_status.sql"],
        moduleChecksums: {
          "00_reset_and_schema_status.sql": checksum("select 1;")
        },
        retiredModules: [{
          version: "00_reset_and_schema_status",
          filename: "00_reset_and_schema_status.sql",
          checksum: "bad",
          retiredAt: "today",
          reason: "Invalid active overlap."
        }]
      }),
      "utf8"
    );

    await assert.rejects(
      () => loadSchemaBaselineManifest(dir),
      /Invalid retired PostgreSQL schema baseline module/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function checksum(source) {
  return createHash("sha256").update(source).digest("hex");
}

test("compareSchemaBaseline reports missing schema baseline table without database rows", () => {
  const result = compareSchemaBaseline([localBaseline], null);

  assert.equal(result.status, "missing_table");
  assert.deepEqual(result.summary, {
    matched: 0,
    mismatched: 0,
    missingInDatabase: 1,
    extraInDatabase: 0,
    retiredInDatabase: 0,
    retiredMismatched: 0
  });
  assert.deepEqual(result.missingInDatabase, [localBaseline]);
});

test("compareSchemaBaseline reports checksum and status drift", () => {
  const result = compareSchemaBaseline([localBaseline], [{
    version: localBaseline.version,
    filename: localBaseline.filename,
    checksum: "database-checksum",
    status: "failed",
    error: "boom"
  }]);

  assert.equal(result.status, "drift");
  assert.deepEqual(result.summary, {
    matched: 0,
    mismatched: 1,
    missingInDatabase: 0,
    extraInDatabase: 0,
    retiredInDatabase: 0,
    retiredMismatched: 0
  });
  assert.deepEqual(result.mismatched[0], {
    version: localBaseline.version,
    filename: localBaseline.filename,
    databaseFilename: localBaseline.filename,
    databaseStatus: "failed",
    databaseChecksum: "database-checksum",
    fileChecksum: localBaseline.checksum,
    error: "boom"
  });
});

test("compareSchemaBaseline reports missing and extra baseline rows", () => {
  const result = compareSchemaBaseline([localBaseline], [{
    version: "9999_removed",
    filename: "9999_removed.sql",
    checksum: "old",
    status: "applied"
  }]);

  assert.equal(result.status, "drift");
  assert.deepEqual(result.summary, {
    matched: 0,
    mismatched: 0,
    missingInDatabase: 1,
    extraInDatabase: 1,
    retiredInDatabase: 0,
    retiredMismatched: 0
  });
  assert.deepEqual(result.missingInDatabase, [localBaseline]);
  assert.equal(result.extraInDatabase[0].version, "9999_removed");
});

test("compareSchemaBaseline accepts checksum-pinned retired database rows without applying them", () => {
  const retirement = {
    version: "55_retired",
    filename: "55_retired.sql",
    checksum: "b".repeat(64),
    retiredAt: "2026-07-15",
    reason: "Historical module."
  };
  const matched = compareSchemaBaseline([localBaseline], [{
    version: localBaseline.version,
    filename: localBaseline.filename,
    checksum: localBaseline.checksum,
    status: "applied"
  }, {
    version: retirement.version,
    filename: retirement.filename,
    checksum: retirement.checksum,
    status: "applied"
  }], [retirement]);

  assert.equal(matched.status, "ok");
  assert.equal(matched.summary.retiredInDatabase, 1);
  assert.equal(matched.extraInDatabase.length, 0);
  assert.equal(matched.retiredInDatabase[0]?.version, retirement.version);

  const drifted = compareSchemaBaseline([localBaseline], [{
    version: localBaseline.version,
    filename: localBaseline.filename,
    checksum: localBaseline.checksum,
    status: "applied"
  }, {
    version: retirement.version,
    filename: retirement.filename,
    checksum: "c".repeat(64),
    status: "applied"
  }], [retirement]);
  assert.equal(drifted.status, "drift");
  assert.equal(drifted.summary.retiredMismatched, 1);
  assert.equal(buildSchemaBaselineRepairPlan(drifted).steps[0]?.action, "review_retired_schema_baseline_drift");
});

test("buildSchemaBaselineRepairPlan reports review-only checksum repair options", () => {
  const comparison = compareSchemaBaseline([localBaseline], [{
    version: localBaseline.version,
    filename: localBaseline.filename,
    checksum: "database-checksum",
    status: "applied"
  }]);

  const plan = buildSchemaBaselineRepairPlan(comparison);

  assert.equal(plan.status, "review_required");
  assert.equal(plan.readOnly, true);
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].action, "review_schema_baseline_drift");
  assert.equal(plan.steps[0].reason, "checksum drift");
  assert.match(plan.steps[0].statusCorrectionSql, /update platform_schema_baseline/);
  assert.match(plan.steps[0].statusCorrectionSql, /checksum = 'file-checksum'/);
  assert.match(plan.steps[0].safety, /review artifact only/);
});

test("buildSchemaBaselineRepairPlan covers missing table, missing rows, and extra rows", () => {
  const missingTablePlan = buildSchemaBaselineRepairPlan(compareSchemaBaseline([localBaseline], null));

  assert.equal(missingTablePlan.status, "review_required");
  assert.equal(missingTablePlan.steps[0].action, "initialize_schema_baseline_table");
  assert.equal(missingTablePlan.steps[1].action, "apply_missing_schema_baseline");

  const missingAndExtraPlan = buildSchemaBaselineRepairPlan(compareSchemaBaseline([localBaseline], [{
    version: "9999_removed",
    filename: "9999_removed.sql",
    checksum: "old",
    status: "applied"
  }]));

  assert.deepEqual(
    missingAndExtraPlan.steps.map((step) => step.action),
    ["apply_missing_schema_baseline", "review_extra_schema_baseline_row"]
  );
});
