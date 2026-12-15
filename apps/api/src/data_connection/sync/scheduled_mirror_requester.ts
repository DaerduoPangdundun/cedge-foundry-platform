import type { DataConnectionSyncScheduleRecord } from "#shared/data-connection";
import type { PlatformPrincipal } from "#shared/identity";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { projectPrincipalRole } from "../../platform/projects/model/platform_project_model.js";
import type { DataConnectionService } from "../service_contract.js";
import type { DataConnectionTenantScope, DataConnectionProjectScope } from "../scope/project_scope.js";
import { requireDataConnectionTenantScope } from "../scope/project_scope.js";
import { dataConnectionSourceAccessAllowed } from "../scope/scope.js";
import type { DataConnectionSyncScheduleStore } from "../storage/sync_schedule_store.js";

export type SchedulePrincipalResolver = (
  actor: string, tenant: DataConnectionTenantScope
) => Promise<PlatformPrincipal | null | undefined>;

export class ScheduledMirrorGrantChanged extends Error {
  constructor(readonly current: DataConnectionSyncScheduleRecord | undefined) {
    super("The sync schedule changed before its promoted mirror could be published");
  }
}

/** A scheduler label identifies the connector dispatch, not a project index reader.
 * Resolve the saved grant only for a promoted mirror, immediately before publication. */
export function scheduledMirrorRequester(
  schedule: DataConnectionSyncScheduleRecord,
  scope: DataConnectionProjectScope,
  store: Pick<DataConnectionSyncScheduleStore, "get">,
  projects: Pick<PlatformProjectService, "getProject"> | undefined,
  registry: DataConnectionService["registry"],
  resolve: SchedulePrincipalResolver
) {
  return async (projectId: string): Promise<string> => {
    const tenant = requireDataConnectionTenantScope(scope);
    const actor = schedule.requestedBy?.trim();
    const denied = () => new Error("Promoted mirror refresh requires an active authorized schedule requester");
    if (!actor || !projects || !projectId || projectId !== scope.projectId || projectId !== schedule.projectId) throw denied();
    const assertCurrent = async () => {
      const current = await store.get(schedule.scheduleId, { ...tenant, projectId });
      if (!current || current.status !== "active" || current.scheduleId !== schedule.scheduleId
        || current.projectId !== projectId || current.requestedBy !== actor || current.updatedAt !== schedule.updatedAt
        || current.sourceId !== schedule.sourceId || current.syncId !== schedule.syncId
        || current.resourceId !== schedule.resourceId || current.resourceType !== schedule.resourceType) {
        throw new ScheduledMirrorGrantChanged(current);
      }
    };
    await assertCurrent();
    const principal = await resolve(actor, tenant);
    if (principal?.id !== actor) throw denied();
    const access = { ...tenant, projectId, actor, actorGroups: principal.groups, sourceAccessMode: "operate" as const };
    const { project } = await projects.getProject(projectId, access);
    if (!project || project.projectId !== projectId || project.status !== "active") throw denied();
    const role = projectPrincipalRole(project, { actor, groups: principal.groups });
    if (role !== "owner" && role !== "member") throw denied();
    const sourceScope = { ...access, resourceId: schedule.resourceId, resourceType: schedule.resourceType };
    const scoped = await registry(sourceScope);
    const source = scoped.sources.find(item => item.id === schedule.sourceId);
    if (!source || !dataConnectionSourceAccessAllowed(source.security, sourceScope)
      || !scoped.syncs.some(item => item.id === schedule.syncId && item.sourceId === schedule.sourceId)) throw denied();
    await assertCurrent();
    return actor;
  };
}
