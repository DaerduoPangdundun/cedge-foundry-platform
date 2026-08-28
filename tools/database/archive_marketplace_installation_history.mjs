import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA =
  "foundry-marketplace-installation-history-archive/v1";
export const MARKETPLACE_INSTALLATION_TERMINAL_STATUSES = Object.freeze([
  "failed",
  "uninstalled",
  "superseded"
]);
export const MARKETPLACE_INSTALLATION_PROTECTED_STATUSES = Object.freeze([
  "installing",
  "installed",
  "uninstalling"
]);

export const defaultMarketplaceInstallationHistoryRetentionOptions = Object.freeze({
  retentionDays: 730,
  archiveLimit: 100,
  scanLimit: 1_000,
  batchSize: 100,
  maxBatches: 10,
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 15_000,
  outputDir: "artifacts/db-marketplace-installation-archive"
});

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boundedPositiveInteger(value, fallback, max) {
  return Math.min(max, Math.max(1, Math.floor(numberValue(value, fallback))));
}

function retentionCutoff(now, retentionDays) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Marketplace installation retention has an invalid current time.");
  }
  return new Date(date.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

export function marketplaceInstallationHistoryCutoff(
  now,
  retentionDays = defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays
) {
  return retentionCutoff(
    now,
    boundedPositiveInteger(retentionDays, defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays, 36_500)
  );
}

export function marketplaceInstallationHistoryArchiveRunDirectory(outputDir, now) {
  const date = now instanceof Date ? now : new Date(now);
  const suffix = date.toISOString().replace(/[:.]/g, "-");
  return join(
    outputDir || defaultMarketplaceInstallationHistoryRetentionOptions.outputDir,
    suffix
  );
}

function normalizeTenantScope(scope) {
  if (!scope) return undefined;
  const organizationId = String(scope.organizationId ?? "").trim();
  const spaceId = String(scope.spaceId ?? "").trim();
  const namespace = String(scope.namespace ?? "").trim();
  if (!organizationId || !spaceId || !namespace) {
    throw new Error(
      "Marketplace installation retention tenant scope requires organizationId, spaceId, and namespace together."
    );
  }
  return { organizationId, spaceId, namespace };
}

function appendTenantPredicate(params, alias, tenantScope) {
  if (!tenantScope) return "true";
  const start = params.length + 1;
  params.push(tenantScope.organizationId, tenantScope.spaceId, tenantScope.namespace);
  return `${alias}.organization_id = $${start}
      and ${alias}.space_id = $${start + 1}
      and ${alias}.namespace = $${start + 2}`;
}

export function buildMarketplaceInstallationHistoryQuery(options = {}) {
  const now = options.now instanceof Date
    ? options.now
    : new Date(options.now ?? Date.now());
  const retentionDays = boundedPositiveInteger(
    options.retentionDays,
    defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays,
    36_500
  );
  const cutoffAt = marketplaceInstallationHistoryCutoff(now, retentionDays);
  const scanLimit = boundedPositiveInteger(
    options.scanLimit,
    defaultMarketplaceInstallationHistoryRetentionOptions.scanLimit,
    50_000
  );
  const resultLimit = boundedPositiveInteger(
    options.resultLimit,
    scanLimit + 1,
    50_001
  );
  const tenantScope = normalizeTenantScope(options.tenantScope);
  const params = [
    [...MARKETPLACE_INSTALLATION_TERMINAL_STATUSES],
    cutoffAt.toISOString(),
    [...MARKETPLACE_INSTALLATION_PROTECTED_STATUSES]
  ];
  const tenantPredicate = appendTenantPredicate(params, "target", tenantScope);
  const resultLimitParameter = params.length + 1;
  params.push(resultLimit);
  const evidenceColumn = options.includeEvidence === true
    ? ", to_jsonb(target) as installation_row"
    : "";
  return {
    sql: `select
         target.organization_id,
         target.space_id,
         target.namespace,
         target.installation_id,
         target.product_id,
         target.version,
         target.project_id,
         target.status,
         target.installed_at${evidenceColumn}
       from platform_marketplace_installations target
       where ${tenantPredicate}
         and target.status = any($1::text[])
         and target.installed_at < $2::timestamptz
         and not exists (
           select 1
           from platform_marketplace_installations active_installation
           where active_installation.organization_id = target.organization_id
             and active_installation.space_id = target.space_id
             and active_installation.namespace = target.namespace
             and active_installation.status = any($3::text[])
             and (
               active_installation.payload #>> '{transition,sourceInstallationId}' = target.installation_id
               or active_installation.payload #>> '{supersededByInstallationId}' = target.installation_id
             )
         )
       order by target.installed_at asc, target.installation_id asc
       limit $${resultLimitParameter}`,
    params,
    cutoffAt,
    retentionDays,
    scanLimit,
    tenantScope
  };
}

function candidateSummary(row) {
  return {
    organizationId: String(row.organization_id),
    spaceId: String(row.space_id),
    namespace: String(row.namespace),
    installationId: String(row.installation_id),
    productId: String(row.product_id),
    version: String(row.version),
    projectId: String(row.project_id),
    status: String(row.status),
    installedAt: new Date(row.installed_at).toISOString()
  };
}

export function buildMarketplaceInstallationHistoryPlan(rows, options = {}) {
  const archiveLimit = boundedPositiveInteger(
    options.archiveLimit,
    defaultMarketplaceInstallationHistoryRetentionOptions.archiveLimit,
    5_000
  );
  const scanLimit = Math.max(
    archiveLimit,
    boundedPositiveInteger(
      options.scanLimit,
      defaultMarketplaceInstallationHistoryRetentionOptions.scanLimit,
      50_000
    )
  );
  const inspectedRows = Math.min(rows.length, scanLimit);
  const scanTruncated = rows.length > scanLimit;
  const candidates = rows.slice(0, archiveLimit).map(candidateSummary);
  const archiveTruncated = rows.length > archiveLimit;
  return {
    retentionDays: boundedPositiveInteger(
      options.retentionDays,
      defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays,
      36_500
    ),
    cutoffAt: (options.cutoffAt instanceof Date
      ? options.cutoffAt
      : new Date(options.cutoffAt ?? Date.now())).toISOString(),
    scanLimit,
    archiveLimit,
    inspectedRows,
    eligibleRows: candidates.length,
    scanTruncated,
    archiveTruncated,
    complete: !scanTruncated && !archiveTruncated,
    candidates
  };
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function canonicalSha256(value) {
  return createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");
}

export function marketplaceInstallationHistoryArchiveItemFromRow(row, archivedAt) {
  const summary = candidateSummary(row);
  const image = row.installation_row;
  if (!isObject(image)) {
    throw new Error(`Marketplace installation '${summary.installationId}' has no complete row image.`);
  }
  if (
    image.organization_id !== summary.organizationId
    || image.space_id !== summary.spaceId
    || image.namespace !== summary.namespace
    || image.installation_id !== summary.installationId
    || image.product_id !== summary.productId
    || image.version !== summary.version
    || image.project_id !== summary.projectId
    || image.status !== summary.status
    || new Date(image.installed_at).toISOString() !== summary.installedAt
  ) {
    throw new Error(`Marketplace installation '${summary.installationId}' row image does not match its authority.`);
  }
  if (!isObject(image.payload)) {
    throw new Error(`Marketplace installation '${summary.installationId}' has no JSON payload image.`);
  }
  if (
    image.payload.installationId !== summary.installationId
    || image.payload.productId !== summary.productId
    || image.payload.version !== summary.version
    || image.payload.projectId !== summary.projectId
    || image.payload.status !== summary.status
  ) {
    throw new Error(`Marketplace installation '${summary.installationId}' payload identity does not match its authority.`);
  }
  if (!MARKETPLACE_INSTALLATION_TERMINAL_STATUSES.includes(summary.status)) {
    throw new Error(`Marketplace installation '${summary.installationId}' is not terminal.`);
  }
  return {
    schema: MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA,
    archivedAt: new Date(archivedAt).toISOString(),
    ...summary,
    row: image,
    rowDigest: canonicalSha256(image)
  };
}

function archiveContent(items) {
  const content = items.length
    ? `${items.map((item) => JSON.stringify(item)).join("\n")}\n`
    : "";
  return {
    content,
    bytes: Buffer.byteLength(content, "utf8"),
    sha256: createHash("sha256").update(content, "utf8").digest("hex")
  };
}

async function writeArchiveManifest(archiveRoot, manifest, content) {
  await mkdir(archiveRoot, { recursive: true });
  const manifestPath = join(archiveRoot, "manifest.json");
  const archiveFileName = "marketplace-installations.jsonl";
  let archive;
  if (manifest.exportedRows > 0) {
    const archivePath = join(archiveRoot, archiveFileName);
    await writeFile(archivePath, content.content, { encoding: "utf8", flag: "wx" });
    archive = {
      fileName: archiveFileName,
      bytes: content.bytes,
      sha256: content.sha256,
      exportedRows: manifest.exportedRows
    };
  }
  const output = {
    ...manifest,
    ...(archive ? { archive } : {})
  };
  await writeFile(manifestPath, `${JSON.stringify(output, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  return { manifestPath, archive };
}

async function withReadOnlyTransaction(client, callback) {
  await client.query("begin");
  try {
    await client.query("set transaction isolation level repeatable read, read only");
    const result = await callback();
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // Preserve the original read-only inspection error.
    }
    throw error;
  }
}

export async function archiveMarketplaceInstallationHistory(client, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const retentionDays = boundedPositiveInteger(
    options.retentionDays,
    defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays,
    36_500
  );
  const archiveLimit = boundedPositiveInteger(
    options.archiveLimit,
    defaultMarketplaceInstallationHistoryRetentionOptions.archiveLimit,
    5_000
  );
  const scanLimit = Math.max(
    archiveLimit,
    boundedPositiveInteger(
      options.scanLimit,
      defaultMarketplaceInstallationHistoryRetentionOptions.scanLimit,
      50_000
    )
  );
  const cutoffAt = marketplaceInstallationHistoryCutoff(now, retentionDays);
  const mode = options.mode === "export" ? "export" : "dry-run";
  const archiveRoot = resolve(options.archiveRoot ?? marketplaceInstallationHistoryArchiveRunDirectory(
    options.outputDir ?? defaultMarketplaceInstallationHistoryRetentionOptions.outputDir,
    now
  ));

  return withReadOnlyTransaction(client, async () => {
    const inspectionQuery = buildMarketplaceInstallationHistoryQuery({
      now,
      retentionDays,
      scanLimit,
      resultLimit: scanLimit + 1,
      tenantScope: options.tenantScope
    });
    const inspectionResult = await client.query(inspectionQuery.sql, inspectionQuery.params);
    const plan = buildMarketplaceInstallationHistoryPlan(inspectionResult.rows, {
      retentionDays,
      cutoffAt,
      scanLimit,
      archiveLimit
    });
    const status = plan.complete
      ? plan.eligibleRows > 0 ? "planned" : "noop"
      : "partial";
    if (mode === "dry-run") {
      return {
        mode,
        status,
        dryRun: true,
        checkedAt: now.toISOString(),
        plan,
        exports: []
      };
    }

    let items = [];
    let content = archiveContent(items);
    let exportStatus = status === "planned" ? "partial" : status;
    if (plan.complete && plan.eligibleRows > 0) {
      const evidenceQuery = buildMarketplaceInstallationHistoryQuery({
        now,
        retentionDays,
        scanLimit,
        resultLimit: archiveLimit + 1,
        includeEvidence: true,
        tenantScope: options.tenantScope
      });
      const evidenceResult = await client.query(evidenceQuery.sql, evidenceQuery.params);
      if (evidenceResult.rows.length !== plan.eligibleRows) {
        throw new Error(
          `Marketplace installation archive evidence changed inside the read-only snapshot: expected ${plan.eligibleRows}, found ${evidenceResult.rows.length}.`
        );
      }
      items = evidenceResult.rows.map((row) => marketplaceInstallationHistoryArchiveItemFromRow(
        row,
        now.toISOString()
      ));
      content = archiveContent(items);
      exportStatus = items.length ? "ok" : "noop";
    } else if (!plan.complete) {
      exportStatus = "partial";
    }

    const manifest = {
      schema: MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA,
      mode: "export",
      status: exportStatus,
      dryRun: false,
      checkedAt: now.toISOString(),
      archiveRoot,
      policy: {
        retentionDays,
        cutoffAt: cutoffAt.toISOString(),
        terminalStatuses: [...MARKETPLACE_INSTALLATION_TERMINAL_STATUSES],
        protectedStatuses: [...MARKETPLACE_INSTALLATION_PROTECTED_STATUSES]
      },
      plan,
      exportedRows: items.length,
      exportedBytes: content.bytes
    };
    const written = await writeArchiveManifest(archiveRoot, manifest, content);
    return {
      mode,
      status: exportStatus,
      dryRun: false,
      checkedAt: now.toISOString(),
      plan,
      manifestPath: written.manifestPath,
      ...(written.archive ? { archive: written.archive } : {}),
      exportedRows: items.length,
      exportedBytes: content.bytes
    };
  });
}

function archiveFilePath(manifestPath, manifest) {
  const archive = manifest.archive;
  if (!archive?.file && !archive?.fileName) {
    if (Number(manifest.exportedRows ?? 0) === 0) return undefined;
    throw new Error("Marketplace installation archive has no archive file.");
  }
  const configured = archive.file || join(manifest.archiveRoot || dirname(manifestPath), archive.fileName);
  return isAbsolute(configured) ? configured : resolve(dirname(manifestPath), configured);
}

export function parseMarketplaceInstallationHistoryArchiveItems(content) {
  return content.split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
    let item;
    try {
      item = JSON.parse(line);
    } catch (error) {
      throw new Error(`Marketplace installation archive has invalid JSONL at line ${index + 1}: ${error instanceof Error ? error.message : error}`);
    }
    if (item?.schema !== MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA) {
      throw new Error(`Marketplace installation archive line ${index + 1} has an invalid schema.`);
    }
    if (!item.organizationId || !item.spaceId || !item.namespace || !item.installationId) {
      throw new Error(`Marketplace installation archive line ${index + 1} has incomplete tenant or installation identity.`);
    }
    if (!isObject(item.row)) {
      throw new Error(`Marketplace installation archive line ${index + 1} has no row image.`);
    }
    if (
      item.row.organization_id !== item.organizationId
      || item.row.space_id !== item.spaceId
      || item.row.namespace !== item.namespace
      || item.row.installation_id !== item.installationId
      || !MARKETPLACE_INSTALLATION_TERMINAL_STATUSES.includes(item.status)
      || item.row.status !== item.status
      || !isObject(item.row.payload)
      || item.row.payload.installationId !== item.installationId
      || item.rowDigest !== canonicalSha256(item.row)
    ) {
      throw new Error(`Marketplace installation archive line ${index + 1} row image does not match its authority.`);
    }
    return item;
  });
}

export async function loadMarketplaceInstallationHistoryArchiveAuthority(manifestPath) {
  if (!manifestPath) throw new Error("--archive-manifest is required for Marketplace installation archive apply mode.");
  const resolvedManifestPath = resolve(manifestPath);
  const manifest = JSON.parse(await readFile(resolvedManifestPath, "utf8"));
  if (manifest.schema !== MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA) {
    throw new Error(`Marketplace installation archive manifest must use schema '${MARKETPLACE_INSTALLATION_HISTORY_ARCHIVE_SCHEMA}'.`);
  }
  if (manifest.dryRun !== false || !["ok", "noop"].includes(manifest.status)) {
    throw new Error("Marketplace installation archive manifest is not a complete export.");
  }
  const retentionDays = boundedPositiveInteger(manifest.policy?.retentionDays, 0, 36_500);
  if (retentionDays !== defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays) {
    throw new Error("Marketplace installation archive retention policy does not match the governed 730-day policy.");
  }
  if (JSON.stringify(manifest.policy?.terminalStatuses) !== JSON.stringify([...MARKETPLACE_INSTALLATION_TERMINAL_STATUSES])) {
    throw new Error("Marketplace installation archive terminal-status policy does not match the current governed boundary.");
  }
  const expectedRows = Number(manifest.exportedRows ?? 0);
  const archivePath = archiveFilePath(resolvedManifestPath, manifest);
  if (expectedRows === 0) {
    if (archivePath) throw new Error("An empty Marketplace installation archive must not authorize a data file.");
    return {
      manifestPath: resolvedManifestPath,
      checkedAt: manifest.checkedAt,
      cutoffAt: manifest.policy.cutoffAt,
      items: [],
      sha256: undefined
    };
  }
  if (!archivePath) throw new Error("Marketplace installation archive has no data file.");
  const [content, fileStats] = await Promise.all([
    readFile(archivePath, "utf8"),
    stat(archivePath)
  ]);
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  if (Number(manifest.archive?.bytes) !== fileStats.size || manifest.archive?.sha256 !== sha256) {
    throw new Error("Marketplace installation archive failed file size or SHA-256 verification.");
  }
  const items = parseMarketplaceInstallationHistoryArchiveItems(content);
  if (items.length !== expectedRows || Number(manifest.archive?.exportedRows) !== expectedRows) {
    throw new Error("Marketplace installation archive row count does not match its manifest.");
  }
  const keys = new Set();
  for (const item of items) {
    const key = `${item.organizationId}\u0000${item.spaceId}\u0000${item.namespace}\u0000${item.installationId}`;
    if (keys.has(key)) throw new Error(`Marketplace installation archive contains duplicate installation '${item.installationId}'.`);
    keys.add(key);
  }
  return {
    manifestPath: resolvedManifestPath,
    checkedAt: manifest.checkedAt,
    cutoffAt: manifest.policy.cutoffAt,
    items,
    sha256
  };
}

function requestedItemsJson(items) {
  return JSON.stringify(items.map((item) => ({
    organization_id: item.organizationId,
    space_id: item.spaceId,
    namespace: item.namespace,
    installation_id: item.installationId,
    status: item.status,
    installed_at: item.installedAt
  })));
}

export function marketplaceInstallationHistoryArchivePreflightSql() {
  return `with requested as (
    select *
    from jsonb_to_recordset($1::jsonb) as requested(
      organization_id text,
      space_id text,
      namespace text,
      installation_id text,
      status text,
      installed_at timestamptz
    )
  )
  select target.organization_id, target.space_id, target.namespace,
         target.installation_id, target.status, target.installed_at,
         target.product_id, target.version, target.project_id,
         to_jsonb(target) as installation_row
  from platform_marketplace_installations target
  join requested
    on requested.organization_id = target.organization_id
   and requested.space_id = target.space_id
   and requested.namespace = target.namespace
   and requested.installation_id = target.installation_id
   and requested.status = target.status
   and requested.installed_at = target.installed_at
  where target.status = any($2::text[])
    and target.installed_at < $3::timestamptz
    and not exists (
      select 1
      from platform_marketplace_installations active_installation
      where active_installation.organization_id = target.organization_id
        and active_installation.space_id = target.space_id
        and active_installation.namespace = target.namespace
        and active_installation.status = any($4::text[])
        and (
          active_installation.payload #>> '{transition,sourceInstallationId}' = target.installation_id
          or active_installation.payload #>> '{supersededByInstallationId}' = target.installation_id
        )
    )
  for update of target`;
}

export function marketplaceInstallationHistoryArchiveDeleteSql() {
  return `with requested as (
    select *
    from jsonb_to_recordset($1::jsonb) as requested(
      organization_id text,
      space_id text,
      namespace text,
      installation_id text,
      status text,
      installed_at timestamptz
    )
  )
  delete from platform_marketplace_installations target
  using requested
  where requested.organization_id = target.organization_id
    and requested.space_id = target.space_id
    and requested.namespace = target.namespace
    and requested.installation_id = target.installation_id
    and requested.status = target.status
    and requested.installed_at = target.installed_at
    and target.status = any($2::text[])
    and target.installed_at < $3::timestamptz
    and not exists (
      select 1
      from platform_marketplace_installations active_installation
      where active_installation.organization_id = target.organization_id
        and active_installation.space_id = target.space_id
        and active_installation.namespace = target.namespace
        and active_installation.status = any($4::text[])
        and (
          active_installation.payload #>> '{transition,sourceInstallationId}' = target.installation_id
          or active_installation.payload #>> '{supersededByInstallationId}' = target.installation_id
        )
    )
  returning target.installation_id`;
}

export function marketplaceInstallationHistoryArchiveResidualSql() {
  return `with requested as (
    select *
    from jsonb_to_recordset($1::jsonb) as requested(
      organization_id text,
      space_id text,
      namespace text,
      installation_id text
    )
  )
  select count(*)::int as residual_rows
  from platform_marketplace_installations target
  join requested
    on requested.organization_id = target.organization_id
   and requested.space_id = target.space_id
   and requested.namespace = target.namespace
   and requested.installation_id = target.installation_id`;
}

async function withApplyTransaction(client, options, callback) {
  let started = false;
  try {
    await client.query("begin");
    started = true;
    await client.query("set transaction isolation level serializable");
    await client.query(`set local lock_timeout = '${options.lockTimeoutMs}ms'`);
    await client.query(`set local idle_in_transaction_session_timeout = '${options.idleInTransactionSessionTimeoutMs}ms'`);
    const result = await callback();
    await client.query("commit");
    started = false;
    return result;
  } catch (error) {
    if (started) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original apply error.
      }
    }
    throw error;
  }
}

function assertPreflightMatches(items, rows) {
  const byId = new Map(rows.map((row) => [
    `${row.organization_id}\u0000${row.space_id}\u0000${row.namespace}\u0000${row.installation_id}`,
    row
  ]));
  if (byId.size !== items.length) {
    throw new Error(`Marketplace installation archive preflight expected ${items.length} exact eligible rows, found ${byId.size}.`);
  }
  for (const item of items) {
    const key = `${item.organizationId}\u0000${item.spaceId}\u0000${item.namespace}\u0000${item.installationId}`;
    const row = byId.get(key);
    if (!row || canonicalSha256(row.installation_row) !== canonicalSha256(item.row)) {
      throw new Error(`Marketplace installation archive preflight evidence changed for '${item.installationId}'.`);
    }
  }
}

export async function enforceMarketplaceInstallationHistory(client, options = {}) {
  const authority = await loadMarketplaceInstallationHistoryArchiveAuthority(options.archiveManifestPath);
  if (!authority.items.length) {
    return {
      mode: "apply",
      status: "noop",
      dryRun: false,
      archiveAuthority: {
        manifestPath: authority.manifestPath,
        checkedAt: authority.checkedAt,
        exportedRows: 0
      },
      deletedRows: 0,
      residualRows: 0
    };
  }
  const cutoffAt = new Date(authority.cutoffAt);
  if (Number.isNaN(cutoffAt.getTime())) throw new Error("Marketplace installation archive manifest has an invalid cutoffAt timestamp.");
  const batchSize = boundedPositiveInteger(
    options.batchSize,
    defaultMarketplaceInstallationHistoryRetentionOptions.batchSize,
    1_000
  );
  const maxBatches = boundedPositiveInteger(
    options.maxBatches,
    defaultMarketplaceInstallationHistoryRetentionOptions.maxBatches,
    100
  );
  if (authority.items.length > batchSize * maxBatches) {
    throw new Error(`Marketplace installation archive apply is bounded to ${batchSize * maxBatches} rows.`);
  }
  const commonParams = [
    requestedItemsJson(authority.items),
    [...MARKETPLACE_INSTALLATION_TERMINAL_STATUSES],
    cutoffAt.toISOString(),
    [...MARKETPLACE_INSTALLATION_PROTECTED_STATUSES]
  ];

  return withApplyTransaction(client, {
    lockTimeoutMs: boundedPositiveInteger(options.lockTimeoutMs, defaultMarketplaceInstallationHistoryRetentionOptions.lockTimeoutMs, 120_000),
    idleInTransactionSessionTimeoutMs: boundedPositiveInteger(options.idleInTransactionSessionTimeoutMs, defaultMarketplaceInstallationHistoryRetentionOptions.idleInTransactionSessionTimeoutMs, 120_000)
  }, async () => {
    const preflightResult = await client.query(
      marketplaceInstallationHistoryArchivePreflightSql(),
      commonParams
    );
    assertPreflightMatches(authority.items, preflightResult.rows);

    let deletedRows = 0;
    const batches = [];
    for (let offset = 0, batch = 1; offset < authority.items.length && batch <= maxBatches; offset += batchSize, batch += 1) {
      const items = authority.items.slice(offset, offset + batchSize);
      const result = await client.query(
        marketplaceInstallationHistoryArchiveDeleteSql(),
        [requestedItemsJson(items), ...commonParams.slice(1)]
      );
      const batchDeletedRows = result.rowCount ?? 0;
      if (batchDeletedRows !== items.length) {
        throw new Error(`Marketplace installation archive deleted ${batchDeletedRows} of ${items.length} rows in batch ${batch}.`);
      }
      deletedRows += batchDeletedRows;
      batches.push({ batch, deletedRows: batchDeletedRows });
    }
    if (deletedRows !== authority.items.length) {
      throw new Error(`Marketplace installation archive apply stopped after deleting ${deletedRows} of ${authority.items.length} rows.`);
    }
    const residualResult = await client.query(
      marketplaceInstallationHistoryArchiveResidualSql(),
      [requestedItemsJson(authority.items)]
    );
    const residualRows = Number(residualResult.rows[0]?.residual_rows ?? 0);
    if (residualRows) {
      throw new Error(`Marketplace installation archive apply left ${residualRows} residual rows.`);
    }
    return {
      mode: "apply",
      status: "ok",
      dryRun: false,
      checkedAt: authority.checkedAt,
      archiveAuthority: {
        manifestPath: authority.manifestPath,
        checkedAt: authority.checkedAt,
        exportedRows: authority.items.length,
        sha256: authority.sha256
      },
      deletedRows,
      batches,
      residualRows
    };
  });
}

function stringArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveIntegerArg(args, name, fallback, max) {
  return boundedPositiveInteger(stringArg(args, name), fallback, max);
}

function tenantScopeArgs(args) {
  const organizationId = stringArg(args, "--organization-id");
  const spaceId = stringArg(args, "--space-id");
  const namespace = stringArg(args, "--namespace");
  if (!organizationId && !spaceId && !namespace) return undefined;
  return normalizeTenantScope({ organizationId, spaceId, namespace });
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

function printHelp() {
  console.log([
    "Marketplace installation terminal-history governance",
    "",
    "Usage:",
    "  npm run db:marketplace:installation-retention",
    "  npm run db:marketplace:installation-retention -- --strict",
    "  npm run db:marketplace:installation-retention -- --export --output-dir artifacts/db-marketplace-installation-archive",
    "  npm run db:marketplace:installation-retention -- --yes --archive-manifest path/to/manifest.json",
    "  npm run db:marketplace:installation-retention:test",
    "",
    "Behavior:",
    "  Default mode is read-only dry-run. It never deletes Marketplace or Object Index data.",
    "  --export writes a complete JSONL row-image archive but still does not modify PostgreSQL.",
    "  --yes requires a complete SHA-256-verified export manifest, a serializable transaction, and a fresh protected-reference preflight.",
    "  Only old failed, uninstalled, or superseded rows without installing/installed/uninstalling references can be archived.",
    "  Truncated scans, changed row images, malformed payload identity, and concurrent write conflicts fail closed.",
    "  Marketplace installation history is intentionally separate from Object Index/materialization queues.",
    "",
    "Options:",
    "  --limit N                 Maximum archive rows in one export (default 100).",
    "  --scan-limit N            Maximum old terminal rows inspected plus one truncation sentinel (default 1000).",
    "  --retention-days N        Retention window (governed apply policy is 730 days).",
    "  --organization-id ID --space-id ID --namespace NS   Optional complete tenant scope.",
    "  --batch-size N --max-batches N                       Apply bounds.",
    "  --strict                  Fail if the bounded scan is incomplete.",
    "",
    "Requires FOUNDRY_MIGRATION_DATABASE_URL, FOUNDRY_DATABASE_URL, or DATABASE_URL."
  ].join("\n"));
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
  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);

  const apply = args.includes("--yes");
  const exportMode = args.includes("--export");
  if (apply && exportMode) throw new Error("Choose either --export or --yes; export never modifies PostgreSQL.");
  const tenantScope = tenantScopeArgs(args);
  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const result = apply
      ? await enforceMarketplaceInstallationHistory(client, {
        archiveManifestPath: stringArg(args, "--archive-manifest"),
        batchSize: positiveIntegerArg(args, "--batch-size", defaultMarketplaceInstallationHistoryRetentionOptions.batchSize, 1_000),
        maxBatches: positiveIntegerArg(args, "--max-batches", defaultMarketplaceInstallationHistoryRetentionOptions.maxBatches, 100)
      })
      : await archiveMarketplaceInstallationHistory(client, {
        mode: exportMode ? "export" : "dry-run",
        archiveLimit: positiveIntegerArg(args, "--limit", defaultMarketplaceInstallationHistoryRetentionOptions.archiveLimit, 5_000),
        scanLimit: positiveIntegerArg(args, "--scan-limit", defaultMarketplaceInstallationHistoryRetentionOptions.scanLimit, 50_000),
        retentionDays: positiveIntegerArg(args, "--retention-days", defaultMarketplaceInstallationHistoryRetentionOptions.retentionDays, 36_500),
        outputDir: resolve(stringArg(args, "--output-dir") ?? join(root, defaultMarketplaceInstallationHistoryRetentionOptions.outputDir)),
        tenantScope
      });
    if (args.includes("--strict") && result.status === "partial") {
      throw new Error("Marketplace installation retention strict mode rejected an incomplete bounded scan.");
    }
    console.log(JSON.stringify({ databaseSchema: "current_schema()", databaseSource: databaseTarget.source, ...result }, null, 2));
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
