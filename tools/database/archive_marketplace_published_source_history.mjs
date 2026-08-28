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

export const MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA =
  "foundry-marketplace-published-source-archive/v1";
export const MARKETPLACE_PUBLICATION_SOURCE_KIND = "platform.foundry-config.published-draft";
export const MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS = Object.freeze([
  "marketplaceProduct",
  "marketplaceStore",
  "marketplaceRemoteStorePolicy",
  "marketplaceProductVersionPolicy",
  "marketplaceProductLifecyclePolicy",
  "marketplaceAutoUpgradePolicy"
]);
export const MARKETPLACE_PUBLICATION_SOURCE_INSTALL_STATUSES = Object.freeze([
  "installing",
  "installed",
  "uninstalling",
  "failed",
  "superseded"
]);

export const defaultMarketplacePublicationSourceRetentionOptions = Object.freeze({
  retentionDays: 730,
  archiveLimit: 100,
  scanLimit: 1_000,
  batchSize: 100,
  maxBatches: 10,
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 15_000,
  outputDir: "artifacts/db-marketplace-publication-archive"
});

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boundedPositiveInteger(value, fallback, max) {
  return Math.min(
    max,
    Math.max(1, Math.floor(numberValue(value, fallback)))
  );
}

function retentionCutoff(now, retentionDays) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) throw new Error("Marketplace publication retention has an invalid current time.");
  return new Date(date.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

export function marketplacePublicationSourceCutoff(now, retentionDays = defaultMarketplacePublicationSourceRetentionOptions.retentionDays) {
  return retentionCutoff(now, boundedPositiveInteger(retentionDays, 730, 36_500));
}

export function marketplacePublicationSourceArchiveRunDirectory(outputDir, now) {
  const date = now instanceof Date ? now : new Date(now);
  const suffix = date.toISOString().replace(/[:.]/g, "-");
  return join(outputDir || defaultMarketplacePublicationSourceRetentionOptions.outputDir, suffix);
}

function normalizeTenantScope(scope) {
  if (!scope) return undefined;
  const organizationId = String(scope.organizationId ?? "").trim();
  const spaceId = String(scope.spaceId ?? "").trim();
  const namespace = String(scope.namespace ?? "").trim();
  if (!organizationId || !spaceId || !namespace) {
    throw new Error("Marketplace publication retention tenant scope requires organizationId, spaceId, and namespace together.");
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

function marketplaceSourceKindSql(alias) {
  return `case
    when ${alias}.body -> 'payload' ? 'marketplaceProduct' then 'product'
    when ${alias}.body -> 'payload' ? 'marketplaceStore' then 'store'
    when ${alias}.body -> 'payload' ? 'marketplaceRemoteStorePolicy' then 'remote_store_policy'
    when ${alias}.body -> 'payload' ? 'marketplaceProductVersionPolicy' then 'version_policy'
    when ${alias}.body -> 'payload' ? 'marketplaceProductLifecyclePolicy' then 'lifecycle_policy'
    when ${alias}.body -> 'payload' ? 'marketplaceAutoUpgradePolicy' then 'auto_upgrade_policy'
    else 'unknown'
  end`;
}

function marketplaceSourceIdentityInvalidSql(alias) {
  return `(
    ${alias}.body -> 'payload' ? 'marketplaceProduct'
    and (
      nullif(${alias}.body #>> '{payload,marketplaceProduct,productId}', '') is null
      or nullif(${alias}.body #>> '{payload,marketplaceProduct,version}', '') is null
    )
  )`;
}

function marketplaceSourceUnknownRelationSql(alias) {
  return `exists (
    select 1
    from platform_resource_relations relation
    left join platform_resources relation_target
      on relation_target.organization_id = relation.organization_id
     and relation_target.space_id = relation.space_id
     and relation_target.namespace = relation.namespace
     and relation_target.resource_id = relation.target_resource_id
    where relation.organization_id = ${alias}.organization_id
      and relation.space_id = ${alias}.space_id
      and relation.namespace = ${alias}.namespace
      and (
        relation.source_resource_id = ${alias}.resource_id
        or relation.target_resource_id = ${alias}.resource_id
      )
      and not (
        relation.relation_kind = 'platform.foundry-config.published-from'
        and relation.source_resource_id = ${alias}.resource_id
        and relation.target_resource_id like 'foundry-config/draft/%'
        and relation_target.kind_id = 'platform.foundry-config.draft'
      )
  )`;
}

function marketplaceSourceSafetySql(alias, installStatusesParameter) {
  const sourceRecordId = `${alias}.metadata ->> 'recordId'`;
  const productId = `${alias}.body #>> '{payload,marketplaceProduct,productId}'`;
  const productVersion = `${alias}.body #>> '{payload,marketplaceProduct,version}'`;
  return `
    exists (
      select 1
      from platform_marketplace_catalog_projection_state projection_state
      where projection_state.organization_id = ${alias}.organization_id
        and projection_state.space_id = ${alias}.space_id
        and projection_state.namespace = ${alias}.namespace
        and projection_state.ready = true
    )
    and not exists (
      select 1
      from platform_marketplace_catalog_projection current_projection
      where current_projection.organization_id = ${alias}.organization_id
        and current_projection.space_id = ${alias}.space_id
        and current_projection.namespace = ${alias}.namespace
        and current_projection.source_record_id = ${sourceRecordId}
    )
    and not exists (
      select 1
      from platform_marketplace_installations installation
      where installation.organization_id = ${alias}.organization_id
        and installation.space_id = ${alias}.space_id
        and installation.namespace = ${alias}.namespace
        and installation.status = any($${installStatusesParameter}::text[])
        and ${alias}.body -> 'payload' ? 'marketplaceProduct'
        and installation.product_id = ${productId}
        and installation.version = ${productVersion}
    )
    and not ${marketplaceSourceUnknownRelationSql(alias)}
    and not ${marketplaceSourceIdentityInvalidSql(alias)}`;
}

export function buildMarketplacePublicationSourceQuery(options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const retentionDays = boundedPositiveInteger(
    options.retentionDays,
    defaultMarketplacePublicationSourceRetentionOptions.retentionDays,
    36_500
  );
  const cutoffAt = marketplacePublicationSourceCutoff(now, retentionDays);
  const scanLimit = boundedPositiveInteger(
    options.scanLimit,
    defaultMarketplacePublicationSourceRetentionOptions.scanLimit,
    50_000
  );
  const resultLimit = boundedPositiveInteger(
    options.resultLimit,
    scanLimit + 1,
    50_001
  );
  const includeEvidence = options.includeEvidence === true;
  const tenantScope = normalizeTenantScope(options.tenantScope);
  const params = [
    MARKETPLACE_PUBLICATION_SOURCE_KIND,
    cutoffAt.toISOString(),
    MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS,
    MARKETPLACE_PUBLICATION_SOURCE_INSTALL_STATUSES
  ];
  const sourceTenantPredicate = appendTenantPredicate(params, "target", tenantScope);
  const scanLimitParameter = params.length + 1;
  params.push(scanLimit + 1);
  const resultLimitParameter = params.length + 1;
  params.push(resultLimit);

  const sourceImage = includeEvidence ? ", to_jsonb(target) as resource_row" : "";
  const evidenceColumns = includeEvidence
    ? `,
       resource_row,
       coalesce((
         select jsonb_agg(to_jsonb(resource_version) order by resource_version.revision)
         from platform_resource_versions resource_version
         where resource_version.organization_id = classified.organization_id
           and resource_version.space_id = classified.space_id
           and resource_version.namespace = classified.namespace
           and resource_version.resource_id = classified.resource_id
       ), '[]'::jsonb) as versions,
       coalesce((
         select jsonb_agg(to_jsonb(resource_relation) order by resource_relation.relation_id)
         from platform_resource_relations resource_relation
         where resource_relation.organization_id = classified.organization_id
           and resource_relation.space_id = classified.space_id
           and resource_relation.namespace = classified.namespace
           and (
             resource_relation.source_resource_id = classified.resource_id
             or resource_relation.target_resource_id = classified.resource_id
           )
       ), '[]'::jsonb) as relations`
    : "";
  const eligibleFilter = includeEvidence ? "where classified.eligible" : "";

  const sql = `with scoped_sources as (
    select target.*${sourceImage}
    from platform_resources target
    where target.kind_id = $1
      and target.status = 'active'
      and target.updated_at < $2::timestamptz
      and target.body -> 'payload' ?| $3::text[]
      and nullif(target.metadata ->> 'recordId', '') is not null
      and target.resource_id = 'foundry-config/published/' || (target.metadata ->> 'recordId')
      and ${sourceTenantPredicate}
    order by target.updated_at asc, target.resource_id asc
    limit $${scanLimitParameter}
  ), inspected as (
    select
      source.organization_id,
      source.space_id,
      source.namespace,
      source.resource_id,
      source.metadata ->> 'recordId' as source_record_id,
      source.metadata ->> 'publishedAt' as source_published_at,
      source.updated_at,
      ${marketplaceSourceKindSql("source")} as marketplace_source_kind,
      source.body #>> '{payload,marketplaceProduct,productId}' as product_id,
      source.body #>> '{payload,marketplaceProduct,version}' as product_version,
      exists (
        select 1
        from platform_marketplace_catalog_projection_state projection_state
        where projection_state.organization_id = source.organization_id
          and projection_state.space_id = source.space_id
          and projection_state.namespace = source.namespace
          and projection_state.ready = true
      ) as projection_ready,
      exists (
        select 1
        from platform_marketplace_catalog_projection current_projection
        where current_projection.organization_id = source.organization_id
          and current_projection.space_id = source.space_id
          and current_projection.namespace = source.namespace
          and current_projection.source_record_id = source.metadata ->> 'recordId'
      ) as projection_reference,
      exists (
        select 1
        from platform_marketplace_installations installation
        where installation.organization_id = source.organization_id
          and installation.space_id = source.space_id
          and installation.namespace = source.namespace
          and installation.status = any($4::text[])
          and source.body -> 'payload' ? 'marketplaceProduct'
          and installation.product_id = source.body #>> '{payload,marketplaceProduct,productId}'
          and installation.version = source.body #>> '{payload,marketplaceProduct,version}'
      ) as installation_reference,
      ${marketplaceSourceUnknownRelationSql("source")} as unknown_relation,
      ${marketplaceSourceIdentityInvalidSql("source")} as product_identity_invalid${includeEvidence ? ",\n      source.resource_row" : ""}
    from scoped_sources source
  ), classified as (
    select
      inspected.*,
      case
        when not projection_ready then 'projection_not_ready'
        when projection_reference then 'current_projection_reference'
        when installation_reference then 'installation_reference'
        when unknown_relation then 'unknown_relation'
        when product_identity_invalid then 'malformed_marketplace_product'
        else null
      end as protection_reason,
      (
        projection_ready
        and not projection_reference
        and not installation_reference
        and not unknown_relation
        and not product_identity_invalid
      ) as eligible
    from inspected
  )
  select
    classified.organization_id,
    classified.space_id,
    classified.namespace,
    classified.resource_id,
    classified.source_record_id,
    classified.source_published_at,
    classified.updated_at,
    classified.marketplace_source_kind,
    classified.product_id,
    classified.product_version,
    classified.projection_ready,
    classified.projection_reference,
    classified.installation_reference,
    classified.unknown_relation,
    classified.product_identity_invalid,
    classified.protection_reason,
    classified.eligible${evidenceColumns}
  from classified
  ${eligibleFilter}
  order by classified.updated_at asc, classified.resource_id asc
  limit $${resultLimitParameter}`;

  return {
    sql,
    params,
    cutoffAt,
    retentionDays,
    scanLimit,
    resultLimit,
    includeEvidence,
    tenantScope
  };
}

function archiveRecordsetSql() {
  return `
    jsonb_to_recordset($1::jsonb) as item(
      organization_id text,
      space_id text,
      namespace text,
      resource_id text,
      source_record_id text,
      resource_json jsonb,
      versions_json jsonb,
      relations_json jsonb
    )`;
}

function marketplaceSourceArchiveSafetySql(alias, itemAlias, installStatusesParameter) {
  const sourceRecordId = `${alias}.metadata ->> 'recordId'`;
  const productId = `${alias}.body #>> '{payload,marketplaceProduct,productId}'`;
  const productVersion = `${alias}.body #>> '{payload,marketplaceProduct,version}'`;
  return `
      exists (
        select 1
        from platform_marketplace_catalog_projection_state projection_state
        where projection_state.organization_id = ${alias}.organization_id
          and projection_state.space_id = ${alias}.space_id
          and projection_state.namespace = ${alias}.namespace
          and projection_state.ready = true
      )
      and not exists (
        select 1
        from platform_marketplace_catalog_projection current_projection
        where current_projection.organization_id = ${alias}.organization_id
          and current_projection.space_id = ${alias}.space_id
          and current_projection.namespace = ${alias}.namespace
          and current_projection.source_record_id = ${sourceRecordId}
      )
      and not exists (
        select 1
        from platform_marketplace_installations installation
        where installation.organization_id = ${alias}.organization_id
          and installation.space_id = ${alias}.space_id
          and installation.namespace = ${alias}.namespace
          and installation.status = any($${installStatusesParameter}::text[])
          and ${alias}.body -> 'payload' ? 'marketplaceProduct'
          and installation.product_id = ${productId}
          and installation.version = ${productVersion}
      )
      and not ${marketplaceSourceUnknownRelationSql(alias)}
      and not ${marketplaceSourceIdentityInvalidSql(alias)}
      and ${alias}.metadata ->> 'recordId' = ${itemAlias}.source_record_id`;
}

export function marketplacePublicationSourceArchivePreflightSql() {
  return `with archived_items as (
    select * from ${archiveRecordsetSql()}
  )
  , locked_sources as (
    select
      item.resource_id,
      (
        select count(*)::int
        from platform_resource_versions resource_version
        where resource_version.organization_id = item.organization_id
          and resource_version.space_id = item.space_id
          and resource_version.namespace = item.namespace
          and resource_version.resource_id = item.resource_id
      ) as version_rows,
      jsonb_array_length(item.versions_json)::int as archived_version_rows,
      (
        select count(*)::int
        from platform_resource_versions resource_version
        join lateral jsonb_array_elements(item.versions_json) archived_version
          on archived_version.value = to_jsonb(resource_version)
        where resource_version.organization_id = item.organization_id
          and resource_version.space_id = item.space_id
          and resource_version.namespace = item.namespace
          and resource_version.resource_id = item.resource_id
      ) as version_matches,
      (
        select count(*)::int
        from platform_resource_relations resource_relation
        where resource_relation.organization_id = item.organization_id
          and resource_relation.space_id = item.space_id
          and resource_relation.namespace = item.namespace
          and (
            resource_relation.source_resource_id = item.resource_id
            or resource_relation.target_resource_id = item.resource_id
          )
      ) as relation_rows,
      jsonb_array_length(item.relations_json)::int as archived_relation_rows,
      (
        select count(*)::int
        from platform_resource_relations resource_relation
        join lateral jsonb_array_elements(item.relations_json) archived_relation
          on archived_relation.value = to_jsonb(resource_relation)
        where resource_relation.organization_id = item.organization_id
          and resource_relation.space_id = item.space_id
          and resource_relation.namespace = item.namespace
          and (
            resource_relation.source_resource_id = item.resource_id
            or resource_relation.target_resource_id = item.resource_id
          )
      ) as relation_matches
    from archived_items item
    join platform_resources target
      on target.organization_id = item.organization_id
     and target.space_id = item.space_id
     and target.namespace = item.namespace
     and target.resource_id = item.resource_id
    where target.kind_id = $2
      and target.status = 'active'
      and target.updated_at < $3::timestamptz
      and target.resource_id = 'foundry-config/published/' || (target.metadata ->> 'recordId')
      and target.body -> 'payload' ?| $4::text[]
      and to_jsonb(target) = item.resource_json
      and ${marketplaceSourceArchiveSafetySql("target", "item", 5)}
    for update of target
  )
  select * from locked_sources`;
}

export function marketplacePublicationSourceArchiveDeleteSql() {
  return `with archived_items as (
    select * from ${archiveRecordsetSql()}
  )
  , stale_sources as (
    select target.tableoid, target.ctid
    from archived_items item
    join platform_resources target
      on target.organization_id = item.organization_id
     and target.space_id = item.space_id
     and target.namespace = item.namespace
     and target.resource_id = item.resource_id
    where target.kind_id = $2
      and target.status = 'active'
      and target.updated_at < $3::timestamptz
      and target.resource_id = 'foundry-config/published/' || (target.metadata ->> 'recordId')
      and target.body -> 'payload' ?| $4::text[]
      and to_jsonb(target) = item.resource_json
      and ${marketplaceSourceArchiveSafetySql("target", "item", 5)}
    order by target.updated_at asc, target.resource_id asc
    limit $6
  )
  delete from platform_resources target
  using stale_sources
  where target.tableoid = stale_sources.tableoid
    and target.ctid = stale_sources.ctid
  returning target.resource_id`;
}

export function marketplacePublicationSourceArchiveResidualSql() {
  return `with archived_items as (
    select * from ${archiveRecordsetSql()}
  )
  select
    count(*) filter (where exists (
      select 1 from platform_resources resource
      where resource.organization_id = item.organization_id
        and resource.space_id = item.space_id
        and resource.namespace = item.namespace
        and resource.resource_id = item.resource_id
    ))::int as source_rows,
    coalesce(sum((
      select count(*)
      from platform_resource_versions resource_version
      where resource_version.organization_id = item.organization_id
        and resource_version.space_id = item.space_id
        and resource_version.namespace = item.namespace
        and resource_version.resource_id = item.resource_id
    )), 0)::int as version_rows,
    coalesce(sum((
      select count(*)
      from platform_resource_relations resource_relation
      where resource_relation.organization_id = item.organization_id
        and resource_relation.space_id = item.space_id
        and resource_relation.namespace = item.namespace
        and (
          resource_relation.source_resource_id = item.resource_id
          or resource_relation.target_resource_id = item.resource_id
        )
    )), 0)::int as relation_rows
  from ${archiveRecordsetSql()}`;
}

function archiveItemFromRow(row, cutoffAt, archivedAt) {
  if (!row.resource_row || typeof row.resource_row !== "object" || Array.isArray(row.resource_row)) {
    throw new Error(`Marketplace publication archive row '${row.resource_id}' has no resource image.`);
  }
  const versions = Array.isArray(row.versions) ? row.versions : [];
  const relations = Array.isArray(row.relations) ? row.relations : [];
  return {
    schema: MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA,
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    resourceId: row.resource_id,
    sourceRecordId: row.source_record_id,
    sourceKind: row.marketplace_source_kind,
    cutoffAt: cutoffAt.toISOString(),
    archivedAt,
    resource: row.resource_row,
    versions,
    relations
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

function protectionCounts(rows) {
  const counts = {};
  for (const row of rows) {
    if (row.eligible) continue;
    const reason = row.protection_reason || "unknown";
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  return counts;
}

function buildPlan(rows, options) {
  const eligibleRows = rows.filter((row) => row.eligible === true);
  const scanTruncated = rows.length > options.scanLimit;
  const archiveTruncated = eligibleRows.length > options.archiveLimit;
  return {
    retentionDays: options.retentionDays,
    cutoffAt: options.cutoffAt.toISOString(),
    scanLimit: options.scanLimit,
    archiveLimit: options.archiveLimit,
    inspectedRows: rows.length,
    eligibleRows: eligibleRows.length,
    scanTruncated,
    archiveTruncated,
    complete: !scanTruncated && !archiveTruncated,
    protectedByReason: protectionCounts(rows),
    eligibleResourceIds: eligibleRows.slice(0, options.archiveLimit).map((row) => row.resource_id)
  };
}

async function withReadOnlyTransaction(client, callback) {
  let started = false;
  try {
    await client.query("begin transaction read only");
    started = true;
    const result = await callback();
    await client.query("commit");
    started = false;
    return result;
  } catch (error) {
    if (started) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original error.
      }
    }
    throw error;
  }
}

async function writeArchiveManifest(archiveRoot, manifest, content, fileName) {
  await mkdir(archiveRoot, { recursive: true });
  let archiveFile;
  if (content.content) {
    archiveFile = join(archiveRoot, fileName);
    await writeFile(archiveFile, content.content, "utf8");
  }
  const manifestPath = join(archiveRoot, "manifest.json");
  const archive = {
    fileName,
    file: archiveFile,
    exportedRows: manifest.exportedRows,
    bytes: content.bytes,
    sha256: content.sha256,
    complete: manifest.status === "ok" || manifest.status === "noop"
  };
  const output = {
    ...manifest,
    archive: manifest.exportedRows ? archive : undefined,
    manifestPath
  };
  await writeFile(manifestPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  return output;
}

export async function archiveMarketplacePublicationSources(client, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const retentionDays = boundedPositiveInteger(
    options.retentionDays,
    defaultMarketplacePublicationSourceRetentionOptions.retentionDays,
    36_500
  );
  const archiveLimit = boundedPositiveInteger(
    options.archiveLimit,
    defaultMarketplacePublicationSourceRetentionOptions.archiveLimit,
    5_000
  );
  const scanLimit = Math.max(
    archiveLimit,
    boundedPositiveInteger(options.scanLimit, defaultMarketplacePublicationSourceRetentionOptions.scanLimit, 50_000)
  );
  const cutoffAt = marketplacePublicationSourceCutoff(now, retentionDays);
  const mode = options.mode === "export" ? "export" : "dry-run";
  const archiveRoot = resolve(options.archiveRoot ?? marketplacePublicationSourceArchiveRunDirectory(
    options.outputDir ?? defaultMarketplacePublicationSourceRetentionOptions.outputDir,
    now
  ));
  const fileName = "marketplace-published-sources.jsonl";

  return withReadOnlyTransaction(client, async () => {
    const inspectionQuery = buildMarketplacePublicationSourceQuery({
      now,
      retentionDays,
      scanLimit,
      resultLimit: scanLimit + 1,
      tenantScope: options.tenantScope
    });
    const inspectionResult = await client.query(inspectionQuery.sql, inspectionQuery.params);
    const rows = inspectionResult.rows;
    const plan = buildPlan(rows, { retentionDays, cutoffAt, scanLimit, archiveLimit });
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
      const evidenceQuery = buildMarketplacePublicationSourceQuery({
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
          `Marketplace publication archive evidence changed inside the read-only snapshot: expected ${plan.eligibleRows}, found ${evidenceResult.rows.length}.`
        );
      }
      items = evidenceResult.rows.map((row) => archiveItemFromRow(row, cutoffAt, now.toISOString()));
      content = archiveContent(items);
      exportStatus = items.length ? "ok" : "noop";
    } else if (!plan.complete) {
      exportStatus = "partial";
    } else {
      exportStatus = "noop";
    }

    const manifest = {
      schema: MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA,
      mode: "export",
      status: exportStatus,
      dryRun: false,
      checkedAt: now.toISOString(),
      archiveRoot,
      policy: {
        retentionDays,
        cutoffAt: cutoffAt.toISOString(),
        resourceKind: MARKETPLACE_PUBLICATION_SOURCE_KIND,
        payloadKeys: [...MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS],
        protectedInstallationStatuses: [...MARKETPLACE_PUBLICATION_SOURCE_INSTALL_STATUSES]
      },
      plan,
      exportedRows: items.length,
      exportedBytes: content.bytes
    };
    const written = await writeArchiveManifest(archiveRoot, manifest, content, fileName);
    return {
      mode,
      status: exportStatus,
      dryRun: false,
      checkedAt: now.toISOString(),
      plan,
      manifestPath: written.manifestPath,
      archive: written.archive,
      exportedRows: items.length,
      exportedBytes: content.bytes
    };
  });
}

function archiveFilePath(manifestPath, manifest) {
  const archive = manifest.archive;
  if (!archive?.file && !archive?.fileName) {
    if (Number(manifest.exportedRows ?? 0) === 0) return undefined;
    throw new Error("Marketplace publication archive has no archive file.");
  }
  const configured = archive.file || join(manifest.archiveRoot || dirname(manifestPath), archive.fileName);
  return isAbsolute(configured) ? configured : resolve(dirname(manifestPath), configured);
}

function parseArchiveItems(content) {
  return content.split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
    let item;
    try {
      item = JSON.parse(line);
    } catch (error) {
      throw new Error(`Marketplace publication archive has invalid JSONL at line ${index + 1}: ${error instanceof Error ? error.message : error}`);
    }
    if (item?.schema !== MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA) {
      throw new Error(`Marketplace publication archive line ${index + 1} has an invalid schema.`);
    }
    if (!item.organizationId || !item.spaceId || !item.namespace || !item.resourceId || !item.sourceRecordId) {
      throw new Error(`Marketplace publication archive line ${index + 1} has incomplete tenant or source identity.`);
    }
    if (!item.resource || typeof item.resource !== "object" || Array.isArray(item.resource)) {
      throw new Error(`Marketplace publication archive line ${index + 1} has no resource image.`);
    }
    if (!Array.isArray(item.versions) || !Array.isArray(item.relations)) {
      throw new Error(`Marketplace publication archive line ${index + 1} has incomplete child-record evidence.`);
    }
    if (
      item.resource.organization_id !== item.organizationId
      || item.resource.space_id !== item.spaceId
      || item.resource.namespace !== item.namespace
      || item.resource.resource_id !== item.resourceId
      || item.resource.kind_id !== MARKETPLACE_PUBLICATION_SOURCE_KIND
    ) {
      throw new Error(`Marketplace publication archive line ${index + 1} resource image does not match its authority.`);
    }
    return item;
  });
}

export async function loadMarketplacePublicationSourceArchiveAuthority(manifestPath) {
  if (!manifestPath) throw new Error("--archive-manifest is required for Marketplace publication archive apply mode.");
  const resolvedManifestPath = resolve(manifestPath);
  const raw = await readFile(resolvedManifestPath, "utf8");
  const manifest = JSON.parse(raw);
  if (manifest.schema !== MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA) {
    throw new Error(`Marketplace publication archive manifest must use schema '${MARKETPLACE_PUBLICATION_SOURCE_ARCHIVE_SCHEMA}'.`);
  }
  if (manifest.dryRun !== false || !["ok", "noop"].includes(manifest.status)) {
    throw new Error("Marketplace publication archive manifest is not a complete export.");
  }
  if (manifest.policy?.resourceKind !== MARKETPLACE_PUBLICATION_SOURCE_KIND) {
    throw new Error("Marketplace publication archive manifest has an unexpected resource kind.");
  }
  const retentionDays = boundedPositiveInteger(manifest.policy?.retentionDays, 0, 36_500);
  if (retentionDays !== defaultMarketplacePublicationSourceRetentionOptions.retentionDays) {
    throw new Error("Marketplace publication archive retention policy does not match the governed 730-day policy.");
  }
  if (JSON.stringify(manifest.policy?.payloadKeys) !== JSON.stringify([...MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS])) {
    throw new Error("Marketplace publication archive payload-key policy does not match the current governed boundary.");
  }
  const expectedRows = Number(manifest.exportedRows ?? 0);
  const archivePath = archiveFilePath(resolvedManifestPath, manifest);
  if (expectedRows === 0) {
    if (archivePath) throw new Error("An empty Marketplace publication archive must not authorize a data file.");
    return {
      manifestPath: resolvedManifestPath,
      checkedAt: manifest.checkedAt,
      cutoffAt: manifest.policy.cutoffAt,
      items: [],
      sha256: undefined
    };
  }
  if (!archivePath) throw new Error("Marketplace publication archive has no data file.");
  const [content, fileStats] = await Promise.all([readFile(archivePath, "utf8"), stat(archivePath)]);
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  if (Number(manifest.archive?.bytes) !== fileStats.size || manifest.archive?.sha256 !== sha256) {
    throw new Error("Marketplace publication archive failed file size or SHA-256 verification.");
  }
  const items = parseArchiveItems(content);
  if (items.length !== expectedRows || Number(manifest.archive?.exportedRows) !== expectedRows) {
    throw new Error("Marketplace publication archive row count does not match its manifest.");
  }
  const keys = new Set();
  for (const item of items) {
    const key = `${item.organizationId}\u0000${item.spaceId}\u0000${item.namespace}\u0000${item.resourceId}`;
    if (keys.has(key)) throw new Error(`Marketplace publication archive contains duplicate resource '${item.resourceId}'.`);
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

async function withApplyTransaction(client, options, callback) {
  let started = false;
  try {
    await client.query("begin");
    started = true;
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

export async function enforceMarketplacePublicationSources(client, options = {}) {
  const authority = await loadMarketplacePublicationSourceArchiveAuthority(options.archiveManifestPath);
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
      preflight: [],
      deletedRows: 0,
      residual: { sourceRows: 0, versionRows: 0, relationRows: 0 }
    };
  }
  const cutoffAt = new Date(authority.cutoffAt);
  if (Number.isNaN(cutoffAt.getTime())) throw new Error("Marketplace publication archive manifest has an invalid cutoffAt timestamp.");
  const batchSize = boundedPositiveInteger(
    options.batchSize,
    defaultMarketplacePublicationSourceRetentionOptions.batchSize,
    1_000
  );
  const maxBatches = boundedPositiveInteger(
    options.maxBatches,
    defaultMarketplacePublicationSourceRetentionOptions.maxBatches,
    100
  );
  const lockTimeoutMs = boundedPositiveInteger(
    options.lockTimeoutMs,
    defaultMarketplacePublicationSourceRetentionOptions.lockTimeoutMs,
    120_000
  );
  const idleInTransactionSessionTimeoutMs = boundedPositiveInteger(
    options.idleInTransactionSessionTimeoutMs,
    defaultMarketplacePublicationSourceRetentionOptions.idleInTransactionSessionTimeoutMs,
    120_000
  );
  const itemsJson = JSON.stringify(authority.items);
  const commonParams = [
    itemsJson,
    MARKETPLACE_PUBLICATION_SOURCE_KIND,
    cutoffAt.toISOString(),
    MARKETPLACE_PUBLICATION_SOURCE_PAYLOAD_KEYS,
    MARKETPLACE_PUBLICATION_SOURCE_INSTALL_STATUSES
  ];

  return withApplyTransaction(client, {
    lockTimeoutMs,
    idleInTransactionSessionTimeoutMs
  }, async () => {
    const preflightResult = await client.query(
      marketplacePublicationSourceArchivePreflightSql(),
      commonParams
    );
    const preflightById = new Map(preflightResult.rows.map((row) => [row.resource_id, row]));
    if (preflightById.size !== authority.items.length) {
      throw new Error(
        `Marketplace publication archive preflight expected ${authority.items.length} exact eligible resources, found ${preflightById.size}.`
      );
    }
    const preflight = authority.items.map((item) => {
      const row = preflightById.get(item.resourceId);
      if (!row) throw new Error(`Marketplace publication archive preflight could not lock '${item.resourceId}'.`);
      const versionRows = Number(row.version_rows);
      const archivedVersionRows = Number(row.archived_version_rows);
      const versionMatches = Number(row.version_matches);
      const relationRows = Number(row.relation_rows);
      const archivedRelationRows = Number(row.archived_relation_rows);
      const relationMatches = Number(row.relation_matches);
      if (
        versionRows !== archivedVersionRows
        || versionMatches !== archivedVersionRows
        || relationRows !== archivedRelationRows
        || relationMatches !== archivedRelationRows
      ) {
        throw new Error(
          `Marketplace publication archive child evidence changed for '${item.resourceId}': `
          + `versions ${versionRows}/${archivedVersionRows}/${versionMatches}, `
          + `relations ${relationRows}/${archivedRelationRows}/${relationMatches}.`
        );
      }
      return {
        resourceId: item.resourceId,
        versionRows,
        relationRows
      };
    });

    let deletedRows = 0;
    const batches = [];
    for (let batch = 1; batch <= maxBatches && deletedRows < authority.items.length; batch += 1) {
      const result = await client.query(
        marketplacePublicationSourceArchiveDeleteSql(),
        [...commonParams, batchSize]
      );
      const batchDeletedRows = result.rowCount ?? 0;
      deletedRows += batchDeletedRows;
      batches.push({ batch, deletedRows: batchDeletedRows });
      if (batchDeletedRows === 0) break;
    }
    if (deletedRows !== authority.items.length) {
      throw new Error(
        `Marketplace publication archive apply stopped after deleting ${deletedRows} of ${authority.items.length} resources.`
      );
    }
    const residualResult = await client.query(
      marketplacePublicationSourceArchiveResidualSql(),
      [itemsJson]
    );
    const residual = {
      sourceRows: Number(residualResult.rows[0]?.source_rows ?? 0),
      versionRows: Number(residualResult.rows[0]?.version_rows ?? 0),
      relationRows: Number(residualResult.rows[0]?.relation_rows ?? 0)
    };
    if (residual.sourceRows || residual.versionRows || residual.relationRows) {
      throw new Error(`Marketplace publication archive apply left residual rows: ${JSON.stringify(residual)}.`);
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
        sha256: authority.sha256,
        preflight
      },
      deletedRows,
      batches,
      residual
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
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    return;
  }
}

function printHelp() {
  console.log([
    "Marketplace published source history governance",
    "",
    "Usage:",
    "  npm run db:marketplace:publication-retention",
    "  npm run db:marketplace:publication-retention -- --strict",
    "  npm run db:marketplace:publication-retention -- --export --output-dir artifacts/db-marketplace-publication-archive",
    "  npm run db:marketplace:publication-retention -- --yes --archive-manifest path/to/manifest.json",
    "  npm run db:marketplace:publication-retention:test",
    "",
    "Behavior:",
    "  Default mode is read-only dry-run. It never deletes Marketplace or Object Index data.",
    "  --export writes a complete parent/version/relation evidence archive but still does not modify PostgreSQL.",
    "  --yes requires a complete SHA-256-verified export manifest and rechecks every protected reference under row locks before deleting.",
    "  The candidate scan is bounded. Incomplete or truncated scans cannot authorize deletion.",
    "  Sources remain protected until the Marketplace projection is ready, the current catalog no longer references them,",
    "  no installing/installed/uninstalling/failed/superseded installation uses the product version, and no unknown resource relation exists.",
    "  Marketplace publication source history is intentionally separate from Object Index/materialization queues.",
    "",
    "Options:",
    "  --limit N                 Maximum archive rows in one export (default 100).",
    "  --scan-limit N            Maximum old Marketplace source rows inspected plus one truncation sentinel (default 1000).",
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
      ? await enforceMarketplacePublicationSources(client, {
        archiveManifestPath: stringArg(args, "--archive-manifest"),
        batchSize: positiveIntegerArg(args, "--batch-size", defaultMarketplacePublicationSourceRetentionOptions.batchSize, 1_000),
        maxBatches: positiveIntegerArg(args, "--max-batches", defaultMarketplacePublicationSourceRetentionOptions.maxBatches, 100)
      })
      : await archiveMarketplacePublicationSources(client, {
        mode: exportMode ? "export" : "dry-run",
        archiveLimit: positiveIntegerArg(args, "--limit", defaultMarketplacePublicationSourceRetentionOptions.archiveLimit, 5_000),
        scanLimit: positiveIntegerArg(args, "--scan-limit", defaultMarketplacePublicationSourceRetentionOptions.scanLimit, 50_000),
        retentionDays: positiveIntegerArg(args, "--retention-days", defaultMarketplacePublicationSourceRetentionOptions.retentionDays, 36_500),
        outputDir: resolve(stringArg(args, "--output-dir") ?? join(root, defaultMarketplacePublicationSourceRetentionOptions.outputDir)),
        tenantScope
      });
    if (args.includes("--strict") && result.status === "partial") {
      throw new Error("Marketplace publication retention strict mode rejected an incomplete bounded scan.");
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
