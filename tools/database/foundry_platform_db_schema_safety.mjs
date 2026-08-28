export function assertSafeSchemaBootstrapState({
  rebuild,
  baselineExists,
  platformRelationCount,
  pendingSchemaCount = 0,
  acknowledgeDataReset = false,
  acknowledgeMaintenanceWindow = false,
  rebuildProtection,
  migrationProtection
}) {
  if (!rebuild && !baselineExists && Number(platformRelationCount) > 0) {
    throw new Error(
      "Refusing to apply the destructive Foundry baseline to a non-empty, untracked database. "
      + "Import or repair platform_schema_baseline metadata first, or use --rebuild only after a verified backup."
    );
  }
  if (rebuild && acknowledgeDataReset !== true) {
    throw new Error("Refusing PostgreSQL schema rebuild without --acknowledge-data-reset.");
  }
  if (rebuild && Number(platformRelationCount) > 0 && rebuildProtection?.verified !== true) {
    throw new Error(
      "Refusing destructive PostgreSQL schema rebuild without a fresh encrypted backup and isolated full-table restore reconciliation."
    );
  }
  if (!rebuild && Number(platformRelationCount) > 0 && Number(pendingSchemaCount) > 0) {
    if (acknowledgeMaintenanceWindow !== true) {
      throw new Error("Refusing a non-empty PostgreSQL schema migration without --acknowledge-maintenance-window.");
    }
    if (migrationProtection?.verified !== true) {
      throw new Error(
        "Refusing a non-empty PostgreSQL schema migration without a fresh encrypted backup and isolated full-table restore reconciliation."
      );
    }
  }
}

export async function readSchemaBootstrapState(client) {
  const result = await client.query(
    `select to_regclass('public.platform_schema_baseline') is not null as baseline_exists,
            count(*) filter (
              where c.relname like 'platform_%'
                and c.relname <> 'platform_schema_baseline'
            )::integer as platform_relation_count
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and c.relkind in ('r', 'p', 'v', 'm', 'S')`
  );
  return {
    baselineExists: result.rows[0]?.baseline_exists === true,
    platformRelationCount: Number(result.rows[0]?.platform_relation_count ?? 0)
  };
}
