import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { checkPostgresPersistenceDocs } from "./persistence_checks.mjs";

test("checkPostgresPersistenceDocs enforces local README topics", async () => {
  const root = await mkdtemp(join(tmpdir(), "postgres-persistence-docs-"));
  try {
    const readmeDir = join(root, "apps", "api", "src", "core", "persistence", "postgres");
    await mkdir(readmeDir, { recursive: true });
    await writeFile(join(readmeDir, "README.md"), [
      "# PostgreSQL Persistence Layout",
      "platform_persistence_postgres.ts",
      "domains/",
      "tests/",
      "jsonb_to_recordset",
      "transaction-local guards",
      "npm run db:persistence:check",
      "npm --prefix apps/api run typecheck",
      "npm run db:index:status",
      "npm run db:index:repair-plan",
      "npm run db:readiness:status",
      "npm run db:readiness:repair-plan",
      "npm run db:storage:status",
      "npm run db:capacity:status",
      "npm run db:conflict-keys:status",
      "npm run db:retention:status",
      "npm run db:retention:policy",
      "npm run db:retention:archive",
      "npm run db:retention:archive:probe",
      "npm run db:retention:enforce",
      "npm run db:partition:plan",
      "npm run db:partition:maintain",
      "npm run db:maintenance:run",
      "npm run db:materializations:status",
      "npm run db:projections:status",
      "npm run db:locks:status",
      "npm run db:query-plans:status",
      "npm run db:query-plans:coverage",
      "npm run db:query-plans:production-review",
      "--require-production-sized-queries",
      "npm run db:query-plans:production-review:probe",
      "npm run db:query-plans:production-seed",
      "--cleanup-after",
      "--cleanup",
      "npm run db:query-plans:evidence",
      "npm run db:query-plans:evidence:series",
      "npm run db:query-plans:probe",
      "npm run db:benchmark:soak",
      "npm run db:benchmark:soak:series",
      "npm run db:scale:gate",
      "npm run db:scale:snapshot",
      "npm run db:scale:evidence",
      "npm run db:scale:evidence:smoke",
      "npm run db:scale:evidence:multi-hour",
      "npm run db:scale:evidence:status",
      "--resume-started-at",
      "--mark-interrupted",
      "run_interrupted",
      "--require-completed-within-ms",
      "--require-completed-profile",
      "--require-completed-min-query-plan-production-seed-rows",
      "--require-completed-max-query-plan-production-seed-cleanup-residual-rows",
      "--require-completed-min-production-review-sized-queries",
      "--scale-evidence-profile",
      "--scale-evidence-within-ms",
      "platform_record_summary",
      "platform_key_value_summary",
      "platform_event_summary",
      "platform_asset_graph_summary",
      "platform_project_resource_summary",
      "platform_logic_draft_summary",
      "platform_workflow_lineage_runtime_summary",
      "platform_project_resource_file_summary",
      "npm run db:schema:status",
      "npm run db:schema:repair-plan"
    ].join("\n"));

    const errors = [];
    await checkPostgresPersistenceDocs(root, errors);
    assert.deepEqual(errors, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("checkPostgresPersistenceDocs reports missing README topics", async () => {
  const root = await mkdtemp(join(tmpdir(), "postgres-persistence-docs-"));
  try {
    const readmeDir = join(root, "apps", "api", "src", "core", "persistence", "postgres");
    await mkdir(readmeDir, { recursive: true });
    await writeFile(join(readmeDir, "README.md"), "# PostgreSQL Persistence Layout\n");

    const errors = [];
    await checkPostgresPersistenceDocs(root, errors);
    assert.match(errors.join("\n"), /README must document layout, bulk-write rules, and verification commands/);
    assert.match(errors.join("\n"), /jsonb_to_recordset/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
