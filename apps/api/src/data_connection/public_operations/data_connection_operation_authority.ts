import type {DataConnectionService} from "../service_contract.js";
import type {DataConnectionProjectScope} from "../scope/project_scope.js";
import type {PlatformOperationContext} from "../../platform/operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../platform/operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../platform/operations/platform_operation_project_authority.js";
import {resolveDataConnectionSourceResourceAuthority} from "../scope/source_resource_authority.js";
export type DataConnectionOperationServices = PlatformOperationAuthorityServices & {dataConnection(): DataConnectionService | undefined};
export const connectionUnavailable = (message = "The data source or its current authority is unavailable.", status = 403): never => {
  throw new PlatformOperationError("data_connection_unavailable", message, status);
};
/** Current source and physical resource authority. No runtime/admin elevation is propagated. */
export async function resolveDataConnectionOperationAuthority(services: DataConnectionOperationServices, context: PlatformOperationContext, write = false) {
  const current = await resolvePlatformOperationProjectAuthority(services, context, {mode: write ? "write" : "read", requireActiveResource: true,
    allowedPrincipalSources: write ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"]});
  const service = services.dataConnection(); if (!service) return connectionUnavailable("Data Connection is unavailable.", 503);
  const scope: DataConnectionProjectScope = {projectId: current.project!.projectId, organizationId: current.organizationId, spaceId: current.spaceId,
    actor: current.actor, actorGroups: current.principal.groups, sourceAccessMode: write ? "operate" : "read",
    ...(current.resource ? {resourceId: current.resource.resourceId, resourceType: current.resource.resourceType} : {})};
  const registry = await service.registry(scope), visible = [];
  for (const source of registry.sources) {
    const proof = await resolveDataConnectionSourceResourceAuthority({source, scope, projects: services.projects()!, projectAccess: current.projectAccess});
    if (proof) visible.push(proof);
  }
  const sources = new Map(visible.map(item => [item.source.id, item]));
  const syncs = registry.syncs.filter(sync => sources.has(sync.sourceId));
  return {...current, service, scope, sources, syncs, fingerprint: hash({authority: current.fingerprint, sources: visible.map(item => ({id: item.source.id, revision: item.revision})).sort((a,b) => a.id.localeCompare(b.id)),
    syncs: syncs.map(sync => ({id: sync.id, sourceId: sync.sourceId, configuration: sync.configuration, transactionType: sync.transactionType, objectRefs: sync.objectRefs}))})};
}
export type DataConnectionOperationAuthority = Awaited<ReturnType<typeof resolveDataConnectionOperationAuthority>>;
export function requireDataConnectionOperationSource(authority: DataConnectionOperationAuthority, sourceId: unknown) {
  const source = authority.sources.get(String(sourceId ?? "")); if (!source) return connectionUnavailable(); return source;
}
