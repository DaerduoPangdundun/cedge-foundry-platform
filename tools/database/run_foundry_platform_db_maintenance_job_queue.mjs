export const DEFAULT_PLATFORM_ORGANIZATION_ID = "platform";
export const DEFAULT_PLATFORM_SPACE_ID = "platform-default";
export const DEFAULT_PLATFORM_NAMESPACE = "foundry";
export const DEFAULT_DB_MAINTENANCE_CREATED_BY = "db-maintenance";

export function nonEmptyText(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function numberOrZero(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function groupRowsByTenant(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.organization_id}\u0000${row.space_id}`;
    const group = groups.get(key) ?? {
      organizationId: row.organization_id,
      spaceId: row.space_id,
      rows: []
    };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export async function enqueueMaterializationJobRows(client, rows, options) {
  let transactionStarted = false;
  const queuedJobs = [];
  try {
    await client.query("begin");
    transactionStarted = true;
    for (const group of groupRowsByTenant(rows)) {
      await client.query(
        "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
        [group.organizationId, group.spaceId]
      );
      const result = await client.query(options.insertSql, [JSON.stringify(group.rows)]);
      for (const row of result.rows ?? []) {
        queuedJobs.push(options.mapQueuedRow(row, group));
      }
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original queueing error.
      }
    }
    throw error;
  }
  return queuedJobs;
}
