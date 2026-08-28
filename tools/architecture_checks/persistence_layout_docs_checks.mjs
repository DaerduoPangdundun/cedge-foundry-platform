import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { postgresDomainPersistenceFiles, sourceWithoutComments } from './persistence_checks_shared.mjs';

export function checkPostgresPersistenceDirectoryLayout(files, errors) {
  const rootPostgresFiles = files.filter((file) =>
    /^apps\/api\/src\/core\/persistence\/platform_persistence_postgres.*\.ts$/.test(file)
  );
  for (const file of rootPostgresFiles) {
    errors.push(`${file}: PostgreSQL persistence files must live under apps/api/src/core/persistence/postgres/`);
  }
  const rootPostgresTestFiles = files.filter((file) =>
    /^apps\/api\/src\/core\/persistence\/postgres\/platform_persistence_postgres.*\.test\.ts$/.test(file)
  );
  for (const file of rootPostgresTestFiles) {
    errors.push(`${file}: PostgreSQL persistence tests must live under apps/api/src/core/persistence/postgres/tests/`);
  }
  if (!files.includes("apps/api/src/core/persistence/postgres/platform_persistence_postgres.ts")) {
    errors.push("apps/api/src/core/persistence/postgres/platform_persistence_postgres.ts: PostgreSQL persistence service entrypoint must stay in the postgres subdirectory");
  }
  for (const name of postgresDomainPersistenceFiles) {
    const rootPath = `apps/api/src/core/persistence/postgres/${name}`;
    const domainPath = `apps/api/src/core/persistence/postgres/domains/${name}`;
    if (files.includes(rootPath)) {
      errors.push(`${rootPath}: PostgreSQL domain persistence helpers must live under apps/api/src/core/persistence/postgres/domains/`);
    }
    if (!files.includes(domainPath)) {
      errors.push(`${domainPath}: expected PostgreSQL domain persistence helper is missing from the domains subdirectory`);
    }
  }
}

export async function checkPostgresPersistenceDocs(root, errors) {
  const readmeFile = "apps/api/src/core/persistence/postgres/README.md";
  const readmeSource = await readFile(join(root, readmeFile), "utf8");
  for (const token of [
    "PostgreSQL Persistence Layout",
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
    "platform_event_summary",
    "platform_asset_graph_summary",
    "platform_project_resource_summary",
    "platform_logic_draft_summary",
    "platform_workflow_lineage_runtime_summary",
    "platform_project_resource_file_summary",
    "npm run db:schema:status",
    "npm run db:schema:repair-plan"
  ]) {
    if (!readmeSource.includes(token)) {
      errors.push(`${readmeFile}: PostgreSQL persistence README must document layout, bulk-write rules, and verification commands (${token})`);
    }
  }
}
