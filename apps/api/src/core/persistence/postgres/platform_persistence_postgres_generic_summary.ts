import pg from "pg";
import type { ResolvedPlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";
import { serializedPostgresJsonbBatches } from "./platform_persistence_postgres_jsonb_batches.js";

type RecordSummaryScope = ResolvedPlatformTenantScope & {
  namespace: string;
  area: string;
  recordType: string;
};

export type EventSummaryIncrement = ResolvedPlatformTenantScope & {
  namespace: string;
  area: string;
  eventType: string;
  events: number;
  latestCreatedAt: string;
};

export function postgresInsertedRow(row: pg.QueryResultRow | undefined): boolean {
  return row?.inserted === true || row?.inserted === "true";
}

export async function maintainPostgresRecordSummary(
  client: pg.PoolClient,
  scope: RecordSummaryScope,
  inserted: boolean,
  latestUpdatedAt: string
): Promise<void> {
  if (!inserted) {
    await client.query(
      `update platform_record_summary
       set latest_updated_at = greatest(latest_updated_at, $6::timestamptz),
           refreshed_at = now()
       where organization_id = $1
         and space_id = $2
         and namespace = $3
         and area = $4
         and record_type = $5`,
      [
        scope.organizationId,
        scope.spaceId,
        scope.namespace,
        scope.area,
        scope.recordType,
        latestUpdatedAt
      ]
    );
    return;
  }

  await client.query(
    `insert into platform_record_summary
       (organization_id, space_id, namespace, area, record_type, records, latest_updated_at, refreshed_at)
     values ($1, $2, $3, $4, $5, 1, $6::timestamptz, now())
     on conflict (organization_id, space_id, namespace, area, record_type)
     do update set records = platform_record_summary.records + 1,
                   latest_updated_at = greatest(platform_record_summary.latest_updated_at, excluded.latest_updated_at),
                   refreshed_at = excluded.refreshed_at`,
    [
      scope.organizationId,
      scope.spaceId,
      scope.namespace,
      scope.area,
      scope.recordType,
      latestUpdatedAt
    ]
  );
}

export async function incrementPostgresEventSummary(
  client: pg.PoolClient,
  increments: Iterable<EventSummaryIncrement>
): Promise<void> {
  for (const batch of serializedPostgresJsonbBatches(increments, (increment) => ({
    organization_id: increment.organizationId,
    space_id: increment.spaceId,
    namespace: increment.namespace,
    area: increment.area,
    event_type: increment.eventType,
    events: increment.events,
    latest_created_at: increment.latestCreatedAt
  }), {
    rowLabel: (row) => `${row.namespace}/${row.area}/${row.event_type}`
  })) {
    await client.query(
      `insert into platform_event_summary
       (organization_id, space_id, namespace, area, event_type, events, latest_created_at, refreshed_at)
     select rows.organization_id,
            rows.space_id,
            rows.namespace,
            rows.area,
            rows.event_type,
            sum(rows.events)::int as events,
            max(rows.latest_created_at)::timestamptz as latest_created_at,
            now() as refreshed_at
     from jsonb_to_recordset($1::jsonb) as rows(
       organization_id text,
       space_id text,
       namespace text,
       area text,
       event_type text,
       events int,
       latest_created_at timestamptz
     )
     group by rows.organization_id, rows.space_id, rows.namespace, rows.area, rows.event_type
     order by rows.organization_id, rows.space_id, rows.namespace, rows.area, rows.event_type
     on conflict (organization_id, space_id, namespace, area, event_type)
     do update set events = platform_event_summary.events + excluded.events,
                   latest_created_at = greatest(platform_event_summary.latest_created_at, excluded.latest_created_at),
                   refreshed_at = excluded.refreshed_at`,
      [batch.json]
    );
  }
}
