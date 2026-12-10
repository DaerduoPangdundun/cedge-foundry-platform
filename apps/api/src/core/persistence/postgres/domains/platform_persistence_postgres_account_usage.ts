import type pg from "pg";
import type { PlatformAccountUsageMonthReport, PlatformAccountUsageReportEntry, PlatformAccountUsageSummary } from "#shared/identity";
import {
  PLATFORM_ACCOUNT_USAGE_MAX_OBSERVATION_GAP_MS,
  PLATFORM_ACCOUNT_USAGE_MIN_OBSERVATION_INTERVAL_MS,
  type PlatformAccountUsageAccount,
  type PlatformAccountUsageCsv,
  type PlatformAccountUsageMonth,
  type PlatformAccountUsageObservation,
  type PlatformAccountUsageObservationResult,
  type PlatformAccountUsagePersistence,
  type PlatformAccountUsageReportPage
} from "../../../../platform/identity/activity/platform_account_usage.js";
import {
  PLATFORM_ACCOUNT_USAGE_CSV_HEADER, PlatformAccountUsageExportLimitError, platformAccountUsageCsvLine
} from "../../../../platform/identity/activity/platform_account_usage_csv.js";
import type { ResolvedPlatformTenantScope } from "../../../../platform/tenancy/platform_tenant_scope.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { queryPostgresTenant, withPostgresTenantClient, withPostgresTenantReadSnapshot, type PostgresTenantClient } from "../platform_persistence_postgres_tenant.js";

const REPORT_QUERY_TIMEOUT_MS = 10_000;
export const ACCOUNT_USAGE_EXPORT_TIMEOUT_MS = 30_000;
const EXPORT_FETCH_SIZE = 500;
const EXPORT_MAX_BYTES = 16 * 1024 * 1024;

const observedWorkspaceAccountsQuery = `
  select distinct user_id from public.platform_account_usage_observations
   where organization_id = $1 and space_id = $2
     and started_at is not null and started_at < $4::timestamptz
     and observed_at > $3::timestamptz and observed_at < $4::timestamptz + ($5::integer * interval '1 millisecond')`;

// Both the account detail and the workspace report merge observations per account and UTC day.
const dailyActivityQuery = `
  daily_bounds as (
    select day_start, day_start + interval '24 hours' as day_end
      from generate_series($3::timestamptz, $4::timestamptz - interval '24 hours', interval '24 hours') as days(day_start)
  ), daily_union as (
    select log.user_id, days.day_start, unnest(range_agg(tstzrange(greatest(log.started_at, days.day_start),
      least(log.observed_at, days.day_end), '[)'))) as span
      from selected_accounts accounts cross join daily_bounds days
      join public.platform_account_usage_observations log
        on log.organization_id = $1 and log.space_id = $2
       and log.started_at is not null and log.started_at < days.day_end and log.observed_at > days.day_start
       and log.observed_at < days.day_end + ($5::integer * interval '1 millisecond')
     where log.user_id = accounts.user_id
     group by log.user_id, days.day_start
  ), active_days as (
    select user_id, day_start, sum(extract(epoch from upper(span) - lower(span)) * 1000)::bigint as active_ms
      from daily_union group by user_id, day_start
  )`;

const accountTotalsQuery = `
  account_totals as (
    select user_id, count(*)::integer as days, sum(active_ms) as milliseconds
      from active_days group by user_id
  )`;

export class PostgresPlatformAccountUsagePersistence implements PlatformAccountUsagePersistence {
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) {}

  async observeActivity(observation: PlatformAccountUsageObservation): Promise<PlatformAccountUsageObservationResult> {
    await this.ready();
    const { tenant, userId, sessionId, streamId, sequence, source, tokenHash } = observation;
    return withPostgresTenantClient(this.pool, tenant, async (client) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const lockKey = serializedPostgresJsonbValue(
          ["account-usage", tenant.organizationId, tenant.spaceId, userId, sessionId, streamId],
          { valueLabel: "account usage stream lock" }
        ).json;
        await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);
        // Account security mutations lock the account before its sessions. Share that order and hold
        // the locks through the append so disable, revoke, and token rotation can fence the write.
        const authorized = await client.query<{ issued_at: string; expires_at: string; activity_since_ms: string }>(`
          with active_account as materialized (
            select user_id from public.platform_auth_users
            where organization_id = $1 and user_id = $3 and status = 'active'
            for share
          )
          select sessions.issued_at::text, sessions.expires_at::text,
                  (case when sessions.metadata ->> 'usageLedgerSinceMs' ~ '^[0-9]{1,15}$'
                         then (sessions.metadata ->> 'usageLedgerSinceMs')::numeric
                        when sessions.credential_source = 'bearer'
                            and sessions.metadata ->> 'nativeActivitySinceMs' ~ '^[0-9]{1,15}$'
                        then least((sessions.metadata ->> 'nativeActivitySinceMs')::numeric, extract(epoch from sessions.issued_at) * 1000)
                        else extract(epoch from sessions.issued_at) * 1000 end)::text as activity_since_ms
          from active_account
          join public.platform_auth_sessions sessions on sessions.user_id = active_account.user_id
          where sessions.organization_id = $1 and sessions.space_id = $2 and sessions.session_id = $4
            and sessions.revoked_at is null and sessions.credential_source = $5 and sessions.token_hash = $6
          for share of sessions`, [tenant.organizationId, tenant.spaceId, userId, sessionId, source === "web" ? "cookie" : "bearer", tokenHash]);
        const session = authorized.rows[0];
        if (!session) {
          await client.query("commit");
          return "inactive_session";
        }
        // Issuance uses the API clock. PostgreSQL timestamps the ledger and also fences expiration after lock waits.
        const checkedAt = new Date(Date.now()).toISOString();
        const write = await client.query<{ result: PlatformAccountUsageObservationResult }>(`
          with previous_observation as (
            select sequence, observed_at
              from public.platform_account_usage_observations
             where organization_id = $1 and space_id = $2 and user_id = $3 and session_id = $4 and stream_id = $5
             order by sequence desc limit 1
          ), observation_clock as materialized (
            select date_trunc('milliseconds', clock_timestamp()) as at
          ), active_clock as (
            select at from observation_clock
             where $10::timestamptz <= $13::timestamptz and $11::timestamptz > greatest(at, $13::timestamptz)
          ), written as (
            insert into public.platform_account_usage_observations
              (organization_id, space_id, user_id, session_id, stream_id, sequence, source, started_at, observed_at)
            select $1, $2, $3, $4, $5, $6, $7,
                   case when previous.sequence = $6 - 1
                         and previous.observed_at >= active_clock.at - ($8::integer * interval '1 millisecond')
                         and extract(epoch from previous.observed_at) * 1000 >= $12::numeric
                        then previous.observed_at end,
                   active_clock.at
              from active_clock left join previous_observation previous on true
             where (previous.sequence is null and $6 = 1) or (previous.sequence < $6
               and previous.observed_at <= active_clock.at - ($9::integer * interval '1 millisecond'))
            on conflict do nothing returning sequence
          )
          select case when not exists (select from active_clock) then 'inactive_session'
                      when exists (select from written) then 'accepted'
                      when not exists (select from previous_observation) then 'missing_anchor'
                      when exists (select from previous_observation where sequence >= $6) then 'stale_sequence'
                      when exists (select from previous_observation cross join active_clock
                                    where observed_at > at - ($9::integer * interval '1 millisecond'))
                        then 'interval_too_short'
                      else 'ignored' end as result`, [tenant.organizationId, tenant.spaceId, userId, sessionId, streamId, sequence, source,
          PLATFORM_ACCOUNT_USAGE_MAX_OBSERVATION_GAP_MS, PLATFORM_ACCOUNT_USAGE_MIN_OBSERVATION_INTERVAL_MS,
           session.issued_at, session.expires_at, session.activity_since_ms, checkedAt]);
        await client.query("commit");
        return write.rows[0]!.result;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async readActivityMonth(account: PlatformAccountUsageAccount, period: PlatformAccountUsageMonth): Promise<PlatformAccountUsageSummary> {
    await this.ready();
    const { tenant, userId } = account;
    const result = await queryPostgresTenant<{ date: string; active_ms: string }>(this.pool, tenant, `
      with selected_accounts(user_id) as (values ($6::text)), ${dailyActivityQuery}
      select to_char(day_start at time zone 'UTC', 'YYYY-MM-DD') as date, active_ms::text
        from active_days order by day_start`,
    [tenant.organizationId, tenant.spaceId, period.start, period.end, PLATFORM_ACCOUNT_USAGE_MAX_OBSERVATION_GAP_MS, userId]);
    const days = result.rows.map((row) => ({ date: row.date, activeMilliseconds: Number(row.active_ms) }));
    return { ok: true, kind: "platform_account_usage_summary", month: period.month, timeZone: "UTC",
      activeMilliseconds: days.reduce((total, day) => total + day.activeMilliseconds, 0), days };
  }

  async readWorkspaceActivityMonth(
    tenant: ResolvedPlatformTenantScope, period: PlatformAccountUsageMonth, page: PlatformAccountUsageReportPage
  ): Promise<PlatformAccountUsageMonthReport> {
    await this.ready();
    const result = await withPostgresTenantReadSnapshot(this.pool, tenant, REPORT_QUERY_TIMEOUT_MS, (client) =>
      client.query<{ generated_at: Date; accounts: PlatformAccountUsageReportEntry[]; has_more: boolean }>(`
        with candidates as materialized (
          ${observedWorkspaceAccountsQuery}
             and ($6::text is null or user_id > $6)
           order by user_id limit ($7::integer + 1)
        ), selected_accounts as (
          select user_id from candidates order by user_id limit $7
        ), ${dailyActivityQuery}, ${accountTotalsQuery}
        select statement_timestamp() as generated_at,
               coalesce(jsonb_agg(jsonb_build_object('userId', user_id, 'activeDays', days,
                 'activeMilliseconds', milliseconds) order by user_id), '[]'::jsonb) as accounts,
               (select count(*) > $7 from candidates) as has_more
          from account_totals`,
      [tenant.organizationId, tenant.spaceId, period.start, period.end,
        PLATFORM_ACCOUNT_USAGE_MAX_OBSERVATION_GAP_MS, page.afterUserId ?? null, page.limit])
    );
    const row = result.rows[0]!;
    const lastUserId = row.accounts.at(-1)?.userId;
    return {
      ok: true, kind: "platform_account_usage_month_report",
      organizationId: tenant.organizationId, spaceId: tenant.spaceId,
      month: period.month, timeZone: "UTC", generatedAt: row.generated_at.toISOString(),
      accounts: row.accounts,
      ...(row.has_more && lastUserId ? { nextAfterUserId: lastUserId } : {})
    };
  }

  async exportWorkspaceActivityMonth(
    tenant: ResolvedPlatformTenantScope, period: PlatformAccountUsageMonth, signal: AbortSignal
  ): Promise<PlatformAccountUsageCsv> {
    signal.throwIfAborted();
    await this.ready();
    return withPostgresTenantReadSnapshot(this.pool, tenant, ACCOUNT_USAGE_EXPORT_TIMEOUT_MS,
      (client) => exportPostgresAccountUsageCsvFromSnapshot(client, tenant, period, signal));
  }
}

/** Read the normal CSV within a caller-owned, tenant-scoped read snapshot. */
export async function exportPostgresAccountUsageCsvFromSnapshot(
  client: PostgresTenantClient, tenant: ResolvedPlatformTenantScope, period: PlatformAccountUsageMonth, signal: AbortSignal
): Promise<PlatformAccountUsageCsv> {
  signal.throwIfAborted();
  await client.query("select set_config('transaction_timeout', $1, true)", [`${ACCOUNT_USAGE_EXPORT_TIMEOUT_MS}ms`]);
  const time = await client.query<{ generated_at: Date }>("select transaction_timestamp() as generated_at");
  const generatedAt = time.rows[0]!.generated_at.toISOString();
  signal.throwIfAborted();
  await client.query(`
    declare account_usage_export no scroll cursor for
    with selected_accounts as (${observedWorkspaceAccountsQuery}),
    ${dailyActivityQuery}, ${accountTotalsQuery}
    select user_id, days, milliseconds::text from account_totals order by user_id`,
  [tenant.organizationId, tenant.spaceId, period.start, period.end, PLATFORM_ACCOUNT_USAGE_MAX_OBSERVATION_GAP_MS]);

  const header = Buffer.from(PLATFORM_ACCOUNT_USAGE_CSV_HEADER, "utf8");
  const chunks = [header];
  const prefix = [tenant.organizationId, tenant.spaceId, period.month, "UTC", generatedAt];
  let byteLength = header.byteLength;
  let accountCount = 0;
  for (;;) {
    signal.throwIfAborted();
    const batch = await client.query<{ user_id: string; days: number; milliseconds: string }>(
      `fetch forward ${EXPORT_FETCH_SIZE} from account_usage_export`
    );
    signal.throwIfAborted();
    const part = Buffer.from(batch.rows.map((row) =>
      platformAccountUsageCsvLine([...prefix, row.user_id, row.days, Number(row.milliseconds)])
    ).join(""), "utf8");
    byteLength += part.byteLength;
    if (byteLength > EXPORT_MAX_BYTES) throw new PlatformAccountUsageExportLimitError();
    chunks.push(part);
    accountCount += batch.rows.length;
    if (batch.rows.length < EXPORT_FETCH_SIZE) {
      await client.query("close account_usage_export");
      return { body: Buffer.concat(chunks, byteLength), generatedAt, accountCount };
    }
  }
}
