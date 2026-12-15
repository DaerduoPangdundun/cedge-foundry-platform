import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import pg from "pg";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

export const eventSummaryScopeColumns = ["organization_id", "space_id", "namespace", "area", "event_type"];
const columns = eventSummaryScopeColumns.join(", ");
const scopeInput = `select distinct ${columns} from jsonb_to_recordset($1::jsonb)
  as chosen(${eventSummaryScopeColumns.map(column => `${column} text`).join(", ")})`;

export async function lockEventSummaryScopes(client, scopes) {
  if (!scopes.length) return;
  const values = [JSON.stringify(scopes)];
  // Use the same keys as the appender. Creating missing keys also serializes the initial counter write.
  await client.query(`insert into platform_event_summary (${columns})
    select ${columns} from (${scopeInput}) scope order by ${columns}
    on conflict (${columns}) do nothing`, values);
  await client.query(`select 1 from platform_event_summary summary join (${scopeInput}) scope using (${columns})
    order by ${eventSummaryScopeColumns.map(column => `summary.${column}`).join(", ")}
    for update of summary`, values);
}

export async function refreshLockedEventSummaryScopes(client, scopes) {
  if (!scopes.length) return;
  await client.query(`with chosen as materialized (${scopeInput}), counts as (
    select chosen.*, measured.events, measured.latest_created_at
    from chosen cross join lateral (
      select count(*)::integer as events, max(event.created_at) as latest_created_at
      from platform_events event
      where (${eventSummaryScopeColumns.map(column => `event.${column}`).join(", ")}) =
            (${eventSummaryScopeColumns.map(column => `chosen.${column}`).join(", ")})
    ) measured
  )
  update platform_event_summary summary set events = counts.events, latest_created_at = counts.latest_created_at,
    refreshed_at = clock_timestamp()
  from counts where ${eventSummaryScopeColumns.map(column => `summary.${column} = counts.${column}`).join(" and ")}
    and (summary.events, summary.latest_created_at) is distinct from (counts.events, counts.latest_created_at)`,
  [JSON.stringify(scopes)]);
}

export async function readEventSummaryDrift(client) {
  const { rows } = await client.query(`with measured as (
    select ${columns}, count(*) as events, max(created_at) as latest_created_at
    from platform_events group by ${columns}
  )
  select ${columns}, coalesce(summary.events, 0) as stored_events, coalesce(measured.events, 0) as actual_events
  from platform_event_summary summary full join measured using (${columns})
  where summary.area is null or coalesce(summary.events, 0) <> coalesce(measured.events, 0)
    or summary.latest_created_at is distinct from measured.latest_created_at
  order by ${columns}`);
  return rows;
}

export async function reconcileEventSummary(client, { dryRun = true, batchSize = 25 } = {}) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) throw new Error("--batch-size must be 1 to 100.");
  let scopes;
  await client.query("begin read only");
  try {
    await client.query("set local statement_timeout='15s'; set local lock_timeout='500ms'");
    scopes = await readEventSummaryDrift(client);
    await client.query("commit");
  } catch (cause) {
    await client.query("rollback").catch(() => {});
    throw cause;
  }
  let refreshedKeys = 0;
  if (!dryRun) {
    for (let offset = 0; offset < scopes.length; offset += batchSize) {
      const batch = scopes.slice(offset, offset + batchSize);
      try {
        await client.query("begin isolation level read committed");
        await client.query("set local statement_timeout='15s'; set local lock_timeout='500ms'");
        await lockEventSummaryScopes(client, batch);
        await refreshLockedEventSummaryScopes(client, batch);
        await client.query("commit");
        refreshedKeys += batch.length;
      } catch (cause) {
        await client.query("rollback").catch(() => {});
        throw new Error(`Event summary refresh stopped after ${refreshedKeys} scoped counters. Retry the reconciliation.`, { cause });
      }
    }
  }
  return {
    mode: dryRun ? "dry-run" : "apply", discrepantKeys: scopes.length, refreshedKeys,
    storedEventsOnDiscrepantKeys: scopes.reduce((total, row) => total + Number(row.stored_events), 0),
    actualEventsOnDiscrepantKeys: scopes.reduce((total, row) => total + Number(row.actual_events), 0)
  };
}

async function main(args) {
  const { values } = parseArgs({ args, options: {
    yes: { type: "boolean" }, help: { type: "boolean", short: "h" }, "batch-size": { type: "string", default: "25" }
  } });
  if (values.help) {
    console.log("Usage: node tools/database/reconcile_foundry_platform_event_summary.mjs [--batch-size 25] [--yes]\nRead-only comparison by default. --yes refreshes the derived counters in bounded transactions.");
    return;
  }
  const target = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!target) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const client = new pg.Client({ connectionString: target.connectionString, connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    console.log(JSON.stringify(await reconcileEventSummary(client, {
      dryRun: values.yes !== true, batchSize: /^\d+$/u.test(values["batch-size"]) ? Number(values["batch-size"]) : NaN
    }), null, 2));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
