import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const { Pool } = pg;

const MARKETPLACE_INSTALLATIONS_TABLE = "platform_marketplace_installations";
const REAL_MARKETPLACE_INSTALLATIONS_TABLE = "public.platform_marketplace_installations";
const PROBE_INSTALLATION_PREFIX = "marketplace-scale-probe-";
const PROBE_PROJECT_ID = "marketplace-scale-project-0";
const PROBE_PRODUCT_ID = "marketplace-scale-product-0";
const PROBE_PRODUCT_NAME = "Marketplace Scale Probe";
const PROBE_PROJECT_NAME = "Marketplace Scale Probe Project";

export const marketplaceInstallationScaleProbeTenant = {
  organizationId: "marketplace-scale-probe",
  spaceId: "marketplace-scale-probe",
  namespace: "marketplace-installation-scale-probe"
};

export const defaultMarketplaceInstallationScaleProbeOptions = {
  rows: 100_000,
  activeRows: 1_000,
  pageLimit: 500,
  archiveLimit: 5_000,
  productionMinRows: 100_000
};

const ACTIVE_STATUSES = ["installing", "installed"];
const TERMINAL_STATUSES = ["failed", "uninstalled", "superseded"];

const ACTIVE_PAGE_SQL = `select payload, installed_at, installation_id
from ${MARKETPLACE_INSTALLATIONS_TABLE}
where organization_id = $1 and space_id = $2 and namespace = $3
  and project_id = $4 and product_id = $5
  and status = any($6::text[])
  and (installed_at < $7::timestamptz
    or (installed_at = $7::timestamptz and installation_id < $8))
order by installed_at desc, installation_id desc
limit $9`;

const EXACT_ID_SQL = `select payload, installed_at, installation_id
from ${MARKETPLACE_INSTALLATIONS_TABLE}
where organization_id = $1 and space_id = $2 and namespace = $3
  and installation_id = $4
order by organization_id, space_id, namespace, installation_id
limit $5`;

const TERMINAL_ARCHIVE_SQL = `select target.installation_id, target.installed_at
from ${MARKETPLACE_INSTALLATIONS_TABLE} target
where target.organization_id = $1 and target.space_id = $2 and target.namespace = $3
  and target.status = any($4::text[])
  and target.installed_at < $5::timestamptz
  and not exists (
    select 1
    from ${MARKETPLACE_INSTALLATIONS_TABLE} active_installation
    where active_installation.organization_id = target.organization_id
      and active_installation.space_id = target.space_id
      and active_installation.namespace = target.namespace
      and active_installation.status in ('installing', 'installed', 'uninstalling')
      and (
        active_installation.payload #>> '{transition,sourceInstallationId}' = target.installation_id
        or active_installation.payload #>> '{supersededByInstallationId}' = target.installation_id
      )
  )
order by target.installed_at asc, target.installation_id asc
limit $6`;

const INSERT_SQL = `insert into ${MARKETPLACE_INSTALLATIONS_TABLE}
  (organization_id, space_id, namespace, installation_id, product_id, product_name,
   version, project_id, project_name, status, installed_at, installed_by, payload)
select $1::text, $2::text, $3::text,
       $4::text || lpad(value::text, 8, '0'),
       case when value <= $5::int then $6::text else 'marketplace-scale-product-' || (value % 32)::text end,
       case when value <= $5::int then $7::text else 'Marketplace Scale Product ' || (value % 32)::text end,
       '1.0.0',
       case when value <= $5::int then $8::text else 'marketplace-scale-project-' || (value % 64)::text end,
       case when value <= $5::int then $9::text else 'Marketplace Scale Project ' || (value % 64)::text end,
       case
         when value <= $5::int then 'installed'
         when value % 3 = 0 then 'superseded'
         when value % 3 = 1 then 'failed'
         else 'uninstalled'
       end,
       now() - (value || ' seconds')::interval,
       'marketplace-installation-scale-probe',
       jsonb_build_object(
         'probe', true,
         'ordinal', value,
         'transition', jsonb_build_object()
       )
from generate_series(1, $10::int) as value`;

function printHelp() {
  console.log([
    "Marketplace installation ledger scale probe",
    "",
    "Usage:",
    "  npm run db:marketplace:scale:probe",
    "  npm run db:marketplace:scale:probe -- --yes --strict",
    "  npm run db:marketplace:scale:probe -- --yes --strict --rows 100000 --active-rows 1000",
    "  npm run db:marketplace:scale:probe -- --cleanup-only --yes",
    "  npm run db:marketplace:scale:probe:test",
    "",
    "Behavior:",
    "  Dry-run is the default and never touches PostgreSQL.",
    "  --yes creates a temporary copy of the Marketplace installation ledger,",
    "  runs the active-page, exact-id, and terminal-archive EXPLAIN ANALYZE checks, then rolls back.",
    "  The probe tenant and namespace are unique to this probe; the real table is only checked for residual rows.",
    "  --cleanup-only removes only rows with the probe installation prefix, then verifies the namespace is empty.",
    "  The probe never drops schema, uses VACUUM FULL, or persists fixture rows.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL when --yes is supplied."
  ].join("\n"));
}

function positiveIntegerArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

export function parseMarketplaceInstallationScaleProbeArgs(args) {
  return {
    execute: args.includes("--yes"),
    cleanupOnly: args.includes("--cleanup-only"),
    strict: args.includes("--strict"),
    allowSeqscan: args.includes("--allow-seqscan"),
    rows: positiveIntegerArg(
      args,
      "--rows",
      defaultMarketplaceInstallationScaleProbeOptions.rows,
      1_000_000
    ),
    activeRows: positiveIntegerArg(
      args,
      "--active-rows",
      defaultMarketplaceInstallationScaleProbeOptions.activeRows,
      100_000
    ),
    pageLimit: positiveIntegerArg(
      args,
      "--page-limit",
      defaultMarketplaceInstallationScaleProbeOptions.pageLimit,
      10_000
    ),
    archiveLimit: positiveIntegerArg(
      args,
      "--archive-limit",
      defaultMarketplaceInstallationScaleProbeOptions.archiveLimit,
      100_000
    ),
    productionMinRows: positiveIntegerArg(
      args,
      "--production-min-rows",
      defaultMarketplaceInstallationScaleProbeOptions.productionMinRows,
      1_000_000
    )
  };
}

export function buildMarketplaceInstallationScaleProbePlan(options = {}) {
  const rows = Math.max(
    1,
    Math.min(
      1_000_000,
      Math.floor(Number(options.rows) || defaultMarketplaceInstallationScaleProbeOptions.rows)
    )
  );
  const activeRows = Math.max(
    1,
    Math.min(
      rows,
      Math.floor(Number(options.activeRows) || defaultMarketplaceInstallationScaleProbeOptions.activeRows)
    )
  );
  return {
    execute: Boolean(options.execute),
    cleanupOnly: Boolean(options.cleanupOnly),
    strict: Boolean(options.strict),
    allowSeqscan: Boolean(options.allowSeqscan),
    tenant: marketplaceInstallationScaleProbeTenant,
    table: `pg_temp.${MARKETPLACE_INSTALLATIONS_TABLE} (LIKE ${REAL_MARKETPLACE_INSTALLATIONS_TABLE})`,
    rows,
    activeRows,
    terminalRows: rows - activeRows,
    pageLimit: Math.max(
      1,
      Math.floor(Number(options.pageLimit) || defaultMarketplaceInstallationScaleProbeOptions.pageLimit)
    ),
    archiveLimit: Math.max(
      1,
      Math.floor(Number(options.archiveLimit) || defaultMarketplaceInstallationScaleProbeOptions.archiveLimit)
    ),
    productionMinRows: Math.max(
      1,
      Math.floor(Number(options.productionMinRows) || defaultMarketplaceInstallationScaleProbeOptions.productionMinRows)
    ),
    expectedIndexes: {
      activePage: "marketplace_scale_probe_project_product_idx",
      exactId: "marketplace_scale_probe_pkey",
      terminalArchive: "marketplace_scale_probe_status_installed_idx"
    },
    canonicalIndexes: {
      activePage: "platform_marketplace_installations_project_product_idx",
      exactId: "platform_marketplace_installations_pkey",
      terminalArchive: "platform_marketplace_installations_status_installed_idx"
    }
  };
}

function probeParams() {
  return [
    marketplaceInstallationScaleProbeTenant.organizationId,
    marketplaceInstallationScaleProbeTenant.spaceId,
    marketplaceInstallationScaleProbeTenant.namespace
  ];
}

async function setProbeTenantContext(client) {
  await client.query(
    "select set_config('foundry.organization_id', $1, false), set_config('foundry.space_id', $2, false)",
    [
      marketplaceInstallationScaleProbeTenant.organizationId,
      marketplaceInstallationScaleProbeTenant.spaceId
    ]
  );
}

async function readProbeRows(client, { realTable = false, prefixOnly = false } = {}) {
  const table = realTable ? REAL_MARKETPLACE_INSTALLATIONS_TABLE : MARKETPLACE_INSTALLATIONS_TABLE;
  const predicate = prefixOnly ? " and installation_id like $4" : "";
  const params = [...probeParams(), ...(prefixOnly ? [`${PROBE_INSTALLATION_PREFIX}%`] : [])];
  const result = await client.query(
    `select count(*)::int as count
     from ${table}
     where organization_id = $1 and space_id = $2 and namespace = $3${predicate}`,
    params
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function prepareProbeTable(client) {
  await client.query(
    `create temp table ${MARKETPLACE_INSTALLATIONS_TABLE}
     (like ${REAL_MARKETPLACE_INSTALLATIONS_TABLE} including defaults including storage)`
  );
  await client.query(`create unique index marketplace_scale_probe_pkey
    on ${MARKETPLACE_INSTALLATIONS_TABLE} (organization_id, space_id, namespace, installation_id)`);
  await client.query(`create index marketplace_scale_probe_installed_idx
    on ${MARKETPLACE_INSTALLATIONS_TABLE} (organization_id, space_id, namespace, installed_at desc, installation_id desc)`);
  await client.query(`create index marketplace_scale_probe_project_product_idx
    on ${MARKETPLACE_INSTALLATIONS_TABLE} (organization_id, space_id, namespace, project_id, product_id, installed_at desc, installation_id desc)`);
  await client.query(`create index marketplace_scale_probe_status_installed_idx
    on ${MARKETPLACE_INSTALLATIONS_TABLE} (organization_id, space_id, namespace, status, installed_at desc, installation_id desc)`);
  await client.query(`truncate table ${MARKETPLACE_INSTALLATIONS_TABLE}`);
}

async function cleanupProbeRows(client) {
  await setProbeTenantContext(client);
  await client.query(`truncate table ${MARKETPLACE_INSTALLATIONS_TABLE}`);
  const residual = await readProbeRows(client, { realTable: true });
  return {
    deletedRows: 0,
    residualRows: residual
  };
}

async function cleanupRealProbeRows(client) {
  await setProbeTenantContext(client);
  const deleted = await client.query(
    `delete from ${REAL_MARKETPLACE_INSTALLATIONS_TABLE}
     where organization_id = $1 and space_id = $2 and namespace = $3
       and installation_id like $4`,
    [...probeParams(), `${PROBE_INSTALLATION_PREFIX}%`]
  );
  const residual = await readProbeRows(client, { realTable: true });
  return {
    deletedRows: deleted.rowCount ?? 0,
    residualRows: residual
  };
}

function collectPlanNodes(plan) {
  return [
    plan,
    ...(Array.isArray(plan?.Plans)
      ? plan.Plans.flatMap((child) => collectPlanNodes(child))
      : [])
  ];
}

function summarizeExplainPlan(id, label, purpose, expectedIndex, plan, options) {
  const nodes = collectPlanNodes(plan);
  const indexNames = [...new Set(nodes.map((node) => node["Index Name"]).filter(Boolean))].sort();
  const nodeTypes = [...new Set(nodes.map((node) => node["Node Type"]).filter(Boolean))].sort();
  const sequentialScans = nodes
    .filter((node) => ["Seq Scan", "Parallel Seq Scan"].includes(node["Node Type"]))
    .filter((node) => node["Relation Name"] === MARKETPLACE_INSTALLATIONS_TABLE)
    .map((node) => ({
      relation: node["Relation Name"],
      nodeType: node["Node Type"]
    }));
  const reasons = [];
  if (!indexNames.includes(expectedIndex)) reasons.push("expected_index_not_used");
  if (!options.allowSeqscan && sequentialScans.length) reasons.push("watched_relation_seq_scan");
  return {
    id,
    label,
    purpose,
    status: reasons.length ? "attention" : "ok",
    reasons,
    expectedIndex,
    usedIndexes: indexNames,
    nodeTypes,
    sequentialScans,
    planNodes: nodes.map((node) => ({
      nodeType: node["Node Type"],
      relation: node["Relation Name"],
      indexName: node["Index Name"],
      indexCond: node["Index Cond"],
      filter: node.Filter,
      joinFilter: node["Join Filter"],
      actualRows: node["Actual Rows"],
      actualLoops: node["Actual Loops"],
      planRows: node["Plan Rows"]
    })),
    planRows: plan?.["Plan Rows"],
    actualRows: plan?.["Actual Rows"],
    executionTimeMs: plan?.["Actual Total Time"]
  };
}

export function summarizeMarketplaceInstallationScaleProbe(checks, residualRows) {
  const attention = checks.filter((check) => check.status !== "ok");
  const residual = Number(residualRows ?? 0);
  return {
    status: attention.length || residual > 0 ? "attention" : "ok",
    checkedQueries: checks.length,
    okQueries: checks.length - attention.length,
    attentionQueries: attention.length,
    residualRows: residual
  };
}

async function explainAnalyze(client, sql, params) {
  const result = await client.query(
    `explain (analyze, buffers, format json) ${sql}`,
    params
  );
  const payload = result.rows[0]?.["QUERY PLAN"];
  const plan = Array.isArray(payload) ? payload[0]?.Plan : undefined;
  if (!plan) throw new Error("Marketplace scale probe EXPLAIN JSON did not include a plan");
  return plan;
}

async function tryDisableProbeStatementStatistics(client) {
  try {
    await client.query("set pg_stat_statements.track = 'none'");
    return true;
  } catch (error) {
    if (error instanceof Error && /permission denied to set parameter/i.test(error.message)) {
      return false;
    }
    throw error;
  }
}

async function runMarketplaceInstallationScaleProbe(client, options) {
  const plan = buildMarketplaceInstallationScaleProbePlan(options);
  if (!options.execute) {
    return {
      mode: options.cleanupOnly ? "cleanup" : "probe",
      status: "planned",
      checkedAt: new Date().toISOString(),
      plan,
      checks: [],
      residualRows: 0
    };
  }

  await prepareProbeTable(client);
  const cleanupBeforeProbe = await cleanupProbeRows(client);
  if (options.cleanupOnly) {
    const cleanup = await cleanupRealProbeRows(client);
    return {
      mode: "cleanup",
      status: "ok",
      checkedAt: new Date().toISOString(),
      plan,
      cleanupBeforeProbe: cleanup,
      checks: [],
      residualRows: cleanup.residualRows,
      summary: {
        status: "ok",
        deletedRows: cleanup.deletedRows,
        residualRows: cleanup.residualRows
      }
    };
  }
  if (cleanupBeforeProbe.residualRows !== 0) {
    throw new Error(
      `Marketplace scale probe namespace is not empty after prefix cleanup: ${cleanupBeforeProbe.residualRows} row(s)`
    );
  }

  let transactionStarted = false;
  let insertedRows = 0;
  let checks = [];
  let residualRows = 0;
  let probeStatementStatisticsDisabled = false;
  try {
    probeStatementStatisticsDisabled = await tryDisableProbeStatementStatistics(client);
    await client.query("begin");
    transactionStarted = true;
    await setProbeTenantContext(client);
    await client.query("set local lock_timeout = '5000ms'");
    await client.query("set local statement_timeout = '120000ms'");
    const inserted = await client.query(INSERT_SQL, [
      ...probeParams(),
      PROBE_INSTALLATION_PREFIX,
      plan.activeRows,
      PROBE_PRODUCT_ID,
      PROBE_PRODUCT_NAME,
      PROBE_PROJECT_ID,
      PROBE_PROJECT_NAME,
      plan.rows
    ]);
    insertedRows = inserted.rowCount ?? 0;
    await client.query(`analyze ${MARKETPLACE_INSTALLATIONS_TABLE}`);

    const activePlan = await explainAnalyze(client, ACTIVE_PAGE_SQL, [
      ...probeParams(),
      PROBE_PROJECT_ID,
      PROBE_PRODUCT_ID,
      ACTIVE_STATUSES,
      "9999-12-31T00:00:00.000Z",
      "zzzzzzzz",
      plan.pageLimit
    ]);
    const exactPlan = await explainAnalyze(client, EXACT_ID_SQL, [
      ...probeParams(),
      `${PROBE_INSTALLATION_PREFIX}00000001`,
      1
    ]);
    const archivePlan = await explainAnalyze(client, TERMINAL_ARCHIVE_SQL, [
      ...probeParams(),
      TERMINAL_STATUSES,
      "9999-12-31T00:00:00.000Z",
      plan.archiveLimit
    ]);
    checks = [
      summarizeExplainPlan(
        "marketplace-active-page",
        "Marketplace active installation page",
        "Page active installations by tenant, project, product, status, and keyset cursor",
        plan.expectedIndexes.activePage,
        activePlan,
        options
      ),
      summarizeExplainPlan(
        "marketplace-exact-installation-id",
        "Marketplace exact installation lookup",
        "Resolve one installation ID through the tenant-scoped primary key at history scale",
        plan.expectedIndexes.exactId,
        exactPlan,
        options
      ),
      summarizeExplainPlan(
        "marketplace-terminal-archive-page",
        "Marketplace terminal archive page",
        "Bound terminal-history archive candidates by status, age, dependency protection, and limit",
        plan.expectedIndexes.terminalArchive,
        archivePlan,
        options
      )
    ];
    await client.query("rollback");
    transactionStarted = false;
    await setProbeTenantContext(client);
    residualRows = await readProbeRows(client, { realTable: true });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original probe error.
      }
    }
    try {
      await setProbeTenantContext(client);
      residualRows = await readProbeRows(client, { realTable: true });
    } catch {
      residualRows = -1;
    }
    return {
      mode: "probe",
      status: "attention",
      checkedAt: new Date().toISOString(),
      plan,
      cleanupBeforeProbe,
      insertedRows,
      checks,
      residualRows,
      probeStatementStatisticsDisabled,
      error: error instanceof Error ? error.message : String(error),
      summary: summarizeMarketplaceInstallationScaleProbe(checks, residualRows)
    };
  }

  return {
    mode: "probe",
    status: summarizeMarketplaceInstallationScaleProbe(checks, residualRows).status,
    checkedAt: new Date().toISOString(),
    plan,
    cleanupBeforeProbe,
    insertedRows,
    checks,
    residualRows,
    probeStatementStatisticsDisabled,
    summary: summarizeMarketplaceInstallationScaleProbe(checks, residualRows)
  };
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
      let value = trimmed.slice(index + 1).trim();
      if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // Environment variables are sufficient when no dotenv file exists.
  }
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
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  await loadDotEnv(join(root, "apps", "api", ".env"));
  const options = parseMarketplaceInstallationScaleProbeArgs(args);
  if (!options.execute) {
    console.log(JSON.stringify(runMarketplaceInstallationScaleProbePlan(options), null, 2));
    return;
  }
  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required when --yes is supplied");
  }
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const client = await pool.connect();
    try {
      const result = await runMarketplaceInstallationScaleProbe(client, options);
      console.log(JSON.stringify(result, null, 2));
      if (options.strict && result.status !== "ok") process.exitCode = 1;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

function runMarketplaceInstallationScaleProbePlan(options) {
  const plan = buildMarketplaceInstallationScaleProbePlan(options);
  return {
    mode: plan.cleanupOnly ? "cleanup" : "probe",
    status: "planned",
    checkedAt: new Date().toISOString(),
    plan,
    checks: [],
    residualRows: 0
  };
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
