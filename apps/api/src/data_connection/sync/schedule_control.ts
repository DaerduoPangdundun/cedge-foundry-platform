import type {DataConnectionSyncScheduleCursor} from "#shared/data-connection";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {DataConnectionService, DataConnectionExecutionOptions} from "../service_contract.js";
import type {DataConnectionProjectScope} from "../scope/project_scope.js";
import {executeDataConnectionNativeCommand} from "../storage/native_command_receipt.js";

/** Controls an existing native schedule without rebuilding its contract or exposing credential configuration. */
export function controlDataConnectionSyncSchedule(service: Pick<DataConnectionService, "listSyncSchedules" | "upsertSyncSchedule">,
  storage: {persistence?: PlatformPersistenceService; namespace?: string}, scheduleId: string,
  request: {status: "active" | "paused"; idempotencyKey: string}, scope: DataConnectionProjectScope, options: DataConnectionExecutionOptions = {}) {
  return executeDataConnectionNativeCommand({...storage, action: "schedule_control", scope, idempotencyKey: request.idempotencyKey,
    request: {scheduleId, ...request}, authorityRevision: options.authorityRevision, authorize: options.authorize}, async () => {
    if (!service.listSyncSchedules || !service.upsertSyncSchedule) throw Object.assign(new Error("Native schedule control is unavailable."), {status: 503});
    let cursor: DataConnectionSyncScheduleCursor | undefined;
    for (let page = 0; page < 100; page++) {
      const response = await service.listSyncSchedules(100, {...scope, cursor});
      const current = response.items.find(item => item.scheduleId === scheduleId);
      if (current) {
        await options.authorize?.();
        return service.upsertSyncSchedule({scheduleId, syncId: current.syncId, intervalMs: current.intervalMs, status: request.status, requestedBy: scope.actor}, scope, options);
      }
      if (!response.page.nextCursor) break;
      cursor = response.page.nextCursor;
    }
    throw Object.assign(new Error("Scoped sync schedule is unavailable."), {status: 404});
  });
}
