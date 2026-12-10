import type {
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceAccessPolicy,
  DataConnectionSourceInstance,
  DataConnectionStatus,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import { buildDataConnectionSourceInstances } from "../sync/lineage.js";
import type { DataConnectionProjectScope } from "./project_scope.js";
import {
  dataConnectionProjectScope,
  dataConnectionProjectScopeMatches,
  dataConnectionProjectScopeTargetsApplicationResource
} from "./project_scope.js";
import {
  dataConnectionSourceProjectBindings
} from "./project_bindings.js";
import { projectAccessIsElevated } from "../../platform/projects/access/platform_project_access_elevation.js";

function hasProjectScope(scope: DataConnectionProjectScope = {}): boolean {
  return Boolean(scope.projectId);
}

function statusSummary(items: Array<{ status: DataConnectionStatus }>): Pick<DataConnectionRegistryResponse["summary"], "ready" | "partial" | "blocked" | "planned"> {
  return {
    ready: items.filter((item) => item.status === "ready").length,
    partial: items.filter((item) => item.status === "partial").length,
    blocked: items.filter((item) => item.status === "blocked").length,
    planned: items.filter((item) => item.status === "planned").length
  };
}

function sourceMatchesProjectResource(
  source: DataConnectionSource,
  scope: DataConnectionProjectScope = {}
): boolean {
  if (!scope.projectId) return true;
  const bindings = dataConnectionSourceProjectBindings(source);
  if (!bindings.length) {
    return !scope.resourceId || dataConnectionProjectScopeTargetsApplicationResource(scope);
  }
  const sameProject = bindings.filter((binding) => binding.projectId === scope.projectId);
  if (!sameProject.length) return false;
  if (!scope.resourceId || dataConnectionProjectScopeTargetsApplicationResource(scope)) return true;
  return sameProject.some((binding) => binding.resourceId === scope.resourceId);
}

export function dataConnectionSourceAccessAllowed(
  security: DataConnectionSourceAccessPolicy | undefined,
  scope: DataConnectionProjectScope = {}
): boolean {
  const requiredCapability = scope.sourceAccessMode === "manage"
    ? "data-connection.manage"
    : scope.sourceAccessMode === "operate"
      ? "data-connection.operate"
      : "data-connection.read";
  const elevated = projectAccessIsElevated(scope, requiredCapability, {
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {})
  });
  if (!security || elevated) return true;
  const required = scope.sourceAccessMode === "manage"
    ? security.manage ?? security.operate ?? security.read
    : scope.sourceAccessMode === "operate"
      ? security.operate ?? security.read
      : security.read;
  if (!required) return true;
  const actor = scope.actor?.trim();
  if (actor && required.actors.includes(actor)) return true;
  const actorGroups = new Set(scope.actorGroups ?? []);
  return required.groups.some((group) => actorGroups.has(group));
}

function projectBindingMatchesScope(
  binding: NonNullable<DataConnectionSource["projectBindings"]>[number],
  scope: DataConnectionProjectScope = {}
): boolean {
  if (!scope.projectId) return true;
  if (binding.projectId !== scope.projectId) return false;
  if (!scope.resourceId || dataConnectionProjectScopeTargetsApplicationResource(scope)) return true;
  return binding.resourceId === scope.resourceId;
}

function sourceWithScopedProjectBindings(
  source: DataConnectionSource,
  scope: DataConnectionProjectScope = {}
): DataConnectionSource {
  const projectBindings = dataConnectionSourceProjectBindings(source)
    .filter((binding) => projectBindingMatchesScope(binding, scope));
  if (projectBindings.length) return { ...source, projectBindings };
  const { projectBindings: _projectBindings, ...rest } = source;
  return rest;
}

function sourceInstanceWithScopedProjectBindings(
  instance: DataConnectionSourceInstance,
  scope: DataConnectionProjectScope = {}
): DataConnectionSourceInstance {
  const projectBindings = (instance.projectBindings ?? [])
    .filter((binding) => projectBindingMatchesScope(binding, scope));
  if (projectBindings.length) return { ...instance, projectBindings };
  const { projectBindings: _projectBindings, ...rest } = instance;
  return rest;
}

function recordsMatchProjectResource<T extends { projectId?: string; resourceId?: string; resourceType?: string; security?: DataConnectionSourceAccessPolicy }>(
  records: T[],
  scope: DataConnectionProjectScope = {}
): T[] {
  if (!hasProjectScope(scope)) return records;
  return records.filter((record) =>
    dataConnectionProjectScopeMatches(record, scope)
    && dataConnectionSourceAccessAllowed(record.security, scope)
  );
}

export function dataConnectionScopeDiagnostics(scope: DataConnectionProjectScope = {}): string[] {
  if (!scope.projectId) return [];
  return [
    `Data Connection request scoped to project ${scope.projectId}${scope.resourceId ? ` / resource ${scope.resourceId}` : ""}${scope.resourceType ? ` (${scope.resourceType})` : ""}.`
  ];
}

export function dataConnectionSourceVisibleInScope(
  registry: DataConnectionRegistryResponse,
  sourceId: string | undefined,
  scope: DataConnectionProjectScope = {}
): boolean {
  if (!sourceId) return false;
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  return source ? sourceMatchesProjectResource(source, scope) : false;
}

export function scopeDataConnectionRegistry(
  registry: DataConnectionRegistryResponse,
  scope: DataConnectionProjectScope = {}
): DataConnectionRegistryResponse {
  if (!hasProjectScope(scope)) return registry;
  const sources = registry.sources
    .filter((source) => sourceMatchesProjectResource(source, scope) && dataConnectionSourceAccessAllowed(source.security, scope))
    .map((source) => sourceWithScopedProjectBindings(source, scope));
  const sourceIds = new Set(sources.map((source) => source.id));
  const visibleSyncIds = new Set(sources.flatMap((source) => source.syncIds));
  const syncs = registry.syncs.filter((sync) => sourceIds.has(sync.sourceId) || visibleSyncIds.has(sync.id));
  const agents = registry.agents.filter((agent) => sourceIds.has(agent.sourceId));
  const webhooks = registry.webhooks.filter((webhook) => sourceIds.has(webhook.sourceId));
  const sourceInstances = registry.sourceInstances
    .filter((instance) => sourceIds.has(instance.sourceId))
    .map((instance) => sourceInstanceWithScopedProjectBindings(instance, scope));
  const instanceProjection = sourceInstances.length ? sourceInstances : buildDataConnectionSourceInstances({
    ...registry,
    sources
  });
  const status = statusSummary([
    ...sources,
    ...syncs,
    ...agents,
    ...webhooks
  ]);
  return {
    ...registry,
    sources,
    sourceInstances: instanceProjection,
    syncs,
    agents,
    webhooks,
    summary: {
      sources: sources.length,
      syncs: syncs.length,
      agents: agents.length,
      webhooks: webhooks.length,
      ...status
    }
  };
}

export function scopeDataConnectionSyncRuns(
  runs: DataConnectionSyncRunRecord[],
  scope: DataConnectionProjectScope = {}
): DataConnectionSyncRunRecord[] {
  return recordsMatchProjectResource(runs, scope);
}

export function scopeDataConnectionSyncSchedules(
  schedules: DataConnectionSyncScheduleRecord[],
  scope: DataConnectionProjectScope = {}
): DataConnectionSyncScheduleRecord[] {
  return recordsMatchProjectResource(schedules, scope);
}

export function scopeDataConnectionOperations(
  operations: DataConnectionOperationRecord[],
  scope: DataConnectionProjectScope = {}
): DataConnectionOperationRecord[] {
  return recordsMatchProjectResource(operations, scope);
}

export function scopeDataConnectionSyncSnapshots(
  snapshots: DataConnectionSyncSnapshot[],
  scope: DataConnectionProjectScope = {}
): DataConnectionSyncSnapshot[] {
  return recordsMatchProjectResource(snapshots, scope);
}

export function dataConnectionScopeFromRecord(
  value: DataConnectionProjectScope = {}
): DataConnectionProjectScope {
  return dataConnectionProjectScope(value);
}
