import type {DataConnectionSource, DataConnectionSync, DataConnectionSyncRunRecord, DataConnectionSyncSnapshot, DataConnectionSyncScheduleRecord, DataConnectionSourceSchemaResponse} from "#shared/data-connection";
import type {ConnectionAction} from "./data_connection_operation_contract.js";
import {connectionUnavailable, requireDataConnectionOperationSource, type DataConnectionOperationAuthority} from "./data_connection_operation_authority.js";
export const publicConnectionSource = (source: DataConnectionSource) => ({sourceId: source.id, name: source.name, kind: source.kind, status: source.status,
  configured: source.health.configured, syncIds: source.syncIds});
export const publicConnectionSync = (sync: DataConnectionSync) => ({syncId: sync.id, sourceId: sync.sourceId, name: sync.name, mode: sync.mode, status: sync.status, transactionType: sync.transactionType});
export const publicConnectionRun = (run: DataConnectionSyncRunRecord | DataConnectionSyncSnapshot) => ({runId: run.runId, sourceId: run.sourceId, syncId: run.syncId,
  status: run.status, mode: run.mode, dryRun: run.dryRun, ...(run.rows === undefined ? {} : {rows: run.rows}), startedAt: run.startedAt, finishedAt: run.finishedAt,
  ...("snapshotId" in run && run.snapshotId ? {snapshotId: run.snapshotId} : {})});
export const publicConnectionSchedule = (schedule: DataConnectionSyncScheduleRecord) => ({scheduleId: schedule.scheduleId, sourceId: schedule.sourceId, syncId: schedule.syncId,
  status: schedule.status, intervalMs: schedule.intervalMs, nextRunAt: schedule.nextRunAt, updatedAt: schedule.updatedAt, dryRun: schedule.dryRun});
const fields = (response: Pick<DataConnectionSourceSchemaResponse, "fields">) => response.fields.map(field => ({name: field.name, type: field.type, ...(field.nullable === undefined ? {} : {nullable: field.nullable})}));
export async function readDataConnectionOperation(authority: DataConnectionOperationAuthority, action: ConnectionAction, input: Readonly<Record<string, unknown>>,
  position: string | undefined, next: (value: string) => string): Promise<Record<string, unknown>> {
  const {service, scope} = authority, limit = input.limit as number | undefined ?? 25;
  if (action === "sources") {
    const rows = [...authority.sources.values()].map(item => publicConnectionSource(item.source)).sort((a,b) => a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0)
      .filter(item => !position || item.sourceId > position), items = rows.slice(0, limit);
    return {items, page: {limit, nextCursor: rows.length > items.length ? next(items.at(-1)!.sourceId) : null}};
  }
  const source = requireDataConnectionOperationSource(authority, input.sourceId).source;
  if (action === "source") return publicConnectionSource(source);
  if (action === "syncs") return {items: authority.syncs.filter(sync => sync.sourceId === source.id).map(publicConnectionSync)};
  if (action === "schema" || action === "preview") {
    if (action === "schema") {
      const response = await service.sourceSchema(source.id, scope); if (!response?.ok) return connectionUnavailable();
      return {sourceId: source.id, fields: fields(response), rowCount: response.rowCount, actionable: response.provenance.actionable,
        ...(response.provenance.snapshotId ? {snapshotId: response.provenance.snapshotId} : {})};
    }
    const response = await service.sourcePreview(source.id, {limit, offset: input.offset as number | undefined, fieldNames: input.fieldNames as string[] | undefined,
      filters: input.filters as Record<string,string|string[]> | undefined, expectedSnapshotId: input.expectedSnapshotId as string | undefined}, scope);
    if (!response?.ok) return connectionUnavailable();
    if (response.rows.length > limit) return connectionUnavailable("Connector preview exceeded the requested row budget.", 503);
    return {sourceId: source.id, fields: fields(response), rows: response.rows, rowCount: response.rowCount, masked: response.masked, actionable: response.provenance.actionable,
      ...(response.page ? {page: response.page} : {}), ...(response.provenance.snapshotId ? {snapshotId: response.provenance.snapshotId} : {})};
  }
  if (action === "plan") {
    const sync = authority.syncs.find(sync => sync.id === input.syncId && sync.sourceId === source.id); if (!sync || !service.planSyncs) return connectionUnavailable();
    const response = await service.planSyncs({...scope, syncIds: [sync.id], requestedBy: authority.actor});
    return {sourceId: source.id, plans: response.plans.filter(plan => plan.syncId === sync.id).map(plan => ({syncId: plan.syncId, sourceId: source.id, mode: plan.mode, transactionType: plan.transactionType}))};
  }
  // Native continuation, including skipped invisible-source rows, is kept inside a signed credential-bound cursor.
  let cursor = position ? JSON.parse(position) : undefined;
  for (let pages = 0; pages < 100; pages++) {
    if (action === "runs" || action === "status") {
      const response = await service.listRuns(action === "status" ? 100 : limit, {...scope, sourceId: source.id, cursor});
      if (action === "status") {
        const record = response.items.find(item => item.runId === input.runId && item.sourceId === source.id);
        if (record) return publicConnectionRun(record); if (!response.page.nextCursor) return connectionUnavailable("Sync run is unavailable.", 404);
        cursor = response.page.nextCursor; continue;
      }
      const items = response.items.filter(item => item.sourceId === source.id).map(publicConnectionRun);
      if (items.length || !response.page.nextCursor) return {items, page: {limit, nextCursor: response.page.nextCursor ? next(JSON.stringify(response.page.nextCursor)) : null}};
      cursor = response.page.nextCursor;
    } else if (action === "snapshots") {
      if (!service.listSyncSnapshots) return connectionUnavailable("Snapshots are unavailable.", 503);
      const response = await service.listSyncSnapshots(limit, {...scope, cursor});
      const items = response.items.filter(item => item.sourceId === source.id).map(publicConnectionRun);
      if (items.length || !response.page.nextCursor) return {items, page: {limit, nextCursor: response.page.nextCursor ? next(JSON.stringify(response.page.nextCursor)) : null}};
      cursor = response.page.nextCursor;
    } else if (action === "schedules") {
      if (!service.listSyncSchedules) return connectionUnavailable("Schedules are unavailable.", 503);
      const response = await service.listSyncSchedules(limit, {...scope, cursor});
      const items = response.items.filter(item => item.sourceId === source.id).map(publicConnectionSchedule);
      if (items.length || !response.page.nextCursor) return {items, page: {limit, nextCursor: response.page.nextCursor ? next(JSON.stringify(response.page.nextCursor)) : null}};
      cursor = response.page.nextCursor;
    } else return connectionUnavailable("Unsupported Data Connection read.", 422);
  }
  return connectionUnavailable("Native continuation exceeded the bounded read budget.", 503);
}
