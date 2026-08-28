import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

const { Pool } = pg;

// FORCE RLS prevents table-owner search functions from bypassing the policy
// barrier to reach trigram indexes. These tables remain ENABLE-RLS protected
// for direct low-privilege access; fixed SECURITY DEFINER candidate functions
// provide the separately verified indexed path. Every other tenant table must
// also FORCE RLS.
export const ENABLE_ONLY_RLS_TABLES = new Set([
  "platform_global_search_documents",
  "platform_indexed_objects",
  "platform_project_resource_search_projection"
]);

export const REQUIRED_TENANT_SEARCH_FUNCTIONS = [
  "platform_count_indexed_object_types_by_source_prefix",
  "platform_search_global_document_candidates_like",
  "platform_search_indexed_object_keys_all",
  "platform_search_indexed_object_keys_fuzzy",
  "platform_search_indexed_object_keys_like",
  "platform_search_indexed_object_keys_regex",
  "platform_search_project_resource_candidates_like"
];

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
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    return;
  }
}

function booleanValue(value) {
  return value === true
    || value === 1
    || ["1", "on", "t", "true", "yes"].includes(String(value).trim().toLowerCase());
}

export function summarizeDatabaseSecurity({
  role,
  tenantTables,
  tenantSearchFunctions,
  observability,
  expectedRuntimeRole,
  requireObservability
}) {
  const unsafeRole = !role
    || booleanValue(role.rolsuper)
    || booleanValue(role.rolcreatedb)
    || booleanValue(role.rolcreaterole)
    || booleanValue(role.rolreplication)
    || booleanValue(role.rolbypassrls)
    || Number(role.owned_platform_relations ?? 0) > 0
    || (expectedRuntimeRole && role.rolname !== expectedRuntimeRole);
  const rlsGaps = tenantTables.filter((table) => {
    const forceRequired = !ENABLE_ONLY_RLS_TABLES.has(table.relname);
    return !booleanValue(table.relrowsecurity)
      || (forceRequired && !booleanValue(table.relforcerowsecurity))
      || Number(table.policy_count ?? 0) < 1;
  });
  const observabilityReady = booleanValue(observability?.extension_installed)
    && String(observability?.shared_preload_libraries ?? "").split(",").map((item) => item.trim()).includes("pg_stat_statements")
    && booleanValue(observability?.track_io_timing)
    && booleanValue(observability?.track_wal_io_timing);
  const searchFunctionsByName = new Map(
    (tenantSearchFunctions ?? []).map((entry) => [String(entry.proname), entry])
  );
  const tenantSearchFunctionGaps = REQUIRED_TENANT_SEARCH_FUNCTIONS.filter((name) => {
    const entry = searchFunctionsByName.get(name);
    const config = new Set(Array.isArray(entry?.proconfig) ? entry.proconfig.map(String) : []);
    return !entry
      || !booleanValue(entry.prosecdef)
      || !booleanValue(entry.owner_matches_object_table)
      || !booleanValue(entry.runtime_execute)
      || booleanValue(entry.public_execute)
      || !config.has("row_security=off")
      || !config.has("search_path=pg_catalog, public");
  });
  const issues = [];
  if (unsafeRole) issues.push("runtime-role-not-least-privilege");
  if (rlsGaps.length) issues.push("tenant-rls-gap");
  if (tenantSearchFunctionGaps.length) issues.push("tenant-search-function-gap");
  if (requireObservability && !observabilityReady) issues.push("database-observability-unavailable");
  return {
    ok: issues.length === 0,
    status: issues.length ? "attention" : "ok",
    issues,
    role: {
      name: role?.rolname ?? null,
      expected: expectedRuntimeRole ?? null,
      superuser: booleanValue(role?.rolsuper),
      bypassRls: booleanValue(role?.rolbypassrls),
      createDatabase: booleanValue(role?.rolcreatedb),
      createRole: booleanValue(role?.rolcreaterole),
      ownedPlatformRelations: Number(role?.owned_platform_relations ?? 0)
    },
    tenantRls: {
      checked: tenantTables.length,
      gaps: rlsGaps.map((table) => table.relname)
    },
    tenantSearchFunctions: {
      required: REQUIRED_TENANT_SEARCH_FUNCTIONS.length,
      ready: REQUIRED_TENANT_SEARCH_FUNCTIONS.length - tenantSearchFunctionGaps.length,
      gaps: tenantSearchFunctionGaps
    },
    observability: {
      required: requireObservability,
      ready: observabilityReady,
      pgStatStatementsInstalled: booleanValue(observability?.extension_installed),
      sharedPreloadLibraries: String(observability?.shared_preload_libraries ?? ""),
      trackIoTiming: booleanValue(observability?.track_io_timing),
      trackWalIoTiming: booleanValue(observability?.track_wal_io_timing),
      evidenceError: observability?.evidence_error ?? null
    }
  };
}

async function readRuntimeSecurityEvidence(client) {
  const [roleResult, tenantResult, tenantSearchFunctionResult] = await Promise.all([
    client.query(
      `select roles.rolname,
              roles.rolsuper,
              roles.rolcreatedb,
              roles.rolcreaterole,
              roles.rolreplication,
              roles.rolbypassrls,
              (select count(*)::integer
                 from pg_class c
                 join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public'
                  and c.relname like 'platform_%'
                  and c.relowner = roles.oid) as owned_platform_relations
         from pg_roles roles
        where roles.rolname = current_user`
    ),
    client.query(
      `select c.relname,
              c.relrowsecurity,
              c.relforcerowsecurity,
              count(distinct p.oid)::integer as policy_count
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute organization_column
           on organization_column.attrelid = c.oid
          and organization_column.attname = 'organization_id'
          and organization_column.attnum > 0
          and not organization_column.attisdropped
         join pg_attribute space_column
           on space_column.attrelid = c.oid
          and space_column.attname = 'space_id'
          and space_column.attnum > 0
          and not space_column.attisdropped
         left join pg_policy p on p.polrelid = c.oid
        where n.nspname = 'public'
          and c.relname like 'platform_%'
          and c.relkind in ('r', 'p')
          and not exists (
            select 1
            from pg_inherits inheritance
            where inheritance.inhrelid = c.oid
          )
        group by c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity
        order by c.relname`
    ),
    client.query(
      `select p.proname,
              p.prosecdef,
              p.proconfig,
              p.proowner = indexed_objects.relowner as owner_matches_object_table,
              has_function_privilege(current_user, p.oid, 'execute') as runtime_execute,
              has_function_privilege('public', p.oid, 'execute') as public_execute
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         cross join pg_class indexed_objects
        where n.nspname = 'public'
          and indexed_objects.oid = 'public.platform_indexed_objects'::regclass
          and p.proname = any($1::text[])
        order by p.proname`,
      [REQUIRED_TENANT_SEARCH_FUNCTIONS]
    )
  ]);
  return {
    role: roleResult.rows[0],
    tenantTables: tenantResult.rows,
    tenantSearchFunctions: tenantSearchFunctionResult.rows
  };
}

async function readObservabilityEvidence(client) {
  const result = await client.query(
    `select exists(select 1 from pg_extension where extname = 'pg_stat_statements') as extension_installed,
            current_setting('shared_preload_libraries', true) as shared_preload_libraries,
            current_setting('track_io_timing', true) as track_io_timing,
            current_setting('track_wal_io_timing', true) as track_wal_io_timing`
  );
  return result.rows[0];
}

function printHelp() {
  console.log([
    "Foundry PostgreSQL security posture check",
    "",
    "Usage:",
    "  npm run db:security:status",
    "  npm run db:security:status:strict",
    "  npm run db:security:status -- --require-observability --strict",
    "",
    "Checks the runtime role attributes/ownership, tenant-table RLS+FORCE+policy coverage, tenant-safe indexed search functions, and bundled observability posture.",
    "The command is read-only and never prints database credentials."
  ].join("\n"));
}

export async function runDatabaseSecurityCheck(args = process.argv.slice(2)) {
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return 0;
  }
  const unknown = args.filter((arg) => !["--strict", "--require-observability"].includes(arg));
  if (unknown.length) throw new Error(`Unknown database security option: ${unknown.join(", ")}`);
  const root = resolve(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  const expectedRuntimeRole = process.env.PLATFORM_POSTGRES_APP_USER || new URL(connectionString).username || undefined;
  const pool = new Pool({ connectionString, max: 1, application_name: "foundry-db-security-check" });
  const observabilityConnectionString = process.env.FOUNDRY_MIGRATION_DATABASE_URL || connectionString;
  const observabilityPool = observabilityConnectionString === connectionString
    ? pool
    : new Pool({
      connectionString: observabilityConnectionString,
      max: 1,
      application_name: "foundry-db-observability-check"
    });
  try {
    const [runtimeEvidence, observability] = await Promise.all([
      readRuntimeSecurityEvidence(pool),
      readObservabilityEvidence(observabilityPool).catch((error) => ({
        extension_installed: false,
        shared_preload_libraries: "",
        track_io_timing: false,
        track_wal_io_timing: false,
        evidence_error: error instanceof Error ? error.message : String(error)
      }))
    ]);
    const summary = summarizeDatabaseSecurity({
      ...runtimeEvidence,
      observability,
      expectedRuntimeRole,
      requireObservability: args.includes("--require-observability")
    });
    console.log(JSON.stringify({ kind: "foundry_postgres_security_status", generatedAt: new Date().toISOString(), ...summary }, null, 2));
    return args.includes("--strict") && !summary.ok ? 1 : 0;
  } finally {
    await pool.end();
    if (observabilityPool !== pool) await observabilityPool.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await runDatabaseSecurityCheck();
}
