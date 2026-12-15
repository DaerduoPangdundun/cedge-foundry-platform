import type { DataConnectionSyncScheduleRecord } from "#shared/data-connection";
import { mapDataConnectionRegistryProjectLookups } from "../connectors/registry_materialization_service.js";
import { requireDataConnectionTenantScope, type DataConnectionSyncScheduleListScope } from "../scope/project_scope.js";
import { sourceRuntimeReauthorization, type ResolveDataConnectionSourceRuntimeAuthority } from "../scope/source_runtime_authority.js";
import type { DataConnectionService } from "../service_contract.js";
import { createDataConnectionSyncScheduleStore, type DataConnectionSyncScheduleStoreOptions } from "../storage/sync_schedule_store.js";
import { listDataConnectionSyncSchedules } from "./schedules.js";

interface BackgroundScheduleReaderOptions extends DataConnectionSyncScheduleStoreOptions {
  registry: DataConnectionService["registry"];
  resolveSourceRuntimeAuthority?: ResolveDataConnectionSourceRuntimeAuthority;
}

/** Scheduler-only discovery. A tenant catalog omits project-owned sources. */
export function createDataConnectionBackgroundScheduleReader(
  options: BackgroundScheduleReaderOptions
): NonNullable<DataConnectionService["listSyncSchedules"]> {
  const syncScheduleStore = createDataConnectionSyncScheduleStore(options);
  return async (limit?: number, filters: DataConnectionSyncScheduleListScope = {}) => {
    const { cursor, ...scope } = {
      ...filters, ...requireDataConnectionTenantScope(filters), sourceAccessMode: "operate" as const
    };
    const page = await listDataConnectionSyncSchedules(syncScheduleStore, limit, { ...scope, cursor });
    const groups = new Map<string, DataConnectionSyncScheduleRecord[]>();
    for (const item of page.items) {
      const projectId = item.projectId ?? "";
      const group = groups.get(projectId) ?? [];
      group.push(item);
      groups.set(projectId, group);
    }
    const allowed = new Set<DataConnectionSyncScheduleRecord>();
    await mapDataConnectionRegistryProjectLookups([...groups.keys()], async (projectId) => {
      const projectScope = projectId ? { ...scope, projectId } : scope;
      const items = groups.get(projectId)!;
      const requested = new Set(items.map((item) => item.sourceId));
      const current = await options.registry(projectScope);
      const sources = current.sources.filter((source) => requested.has(source.id));
      await sourceRuntimeReauthorization(sources, projectScope, options.resolveSourceRuntimeAuthority)();
      const visible = new Set(sources.map((source) => source.id));
      for (const item of items) if (visible.has(item.sourceId)) allowed.add(item);
    });
    // Filtering must not change storage order or lose the cursor after an empty page.
    return { ...page, items: page.items.filter((item) => allowed.has(item)) };
  };
}
