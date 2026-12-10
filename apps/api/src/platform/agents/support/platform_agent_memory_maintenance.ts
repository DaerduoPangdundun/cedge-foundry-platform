import type {PlatformAgentSessionRecord} from "#shared/agents";
import type {MemoryRuntimeAuthorityOptions} from "../../../memory/retrieval/memory_runtime_authority.js";
import {PlatformAgentError} from "../models/platform_agent_model.js";
import {platformAgentSessionMemoryDatasetId} from "../sessions/platform_agent_session_store.js";
import {requireAgentTenantScope} from "../access/platform_agent_tenant_scope.js";

/** Private capabilities are minted only by the native session cleanup closure after loading its candidate. */
export function createAgentMemoryMaintenanceAuthority(options: {
  load(session: PlatformAgentSessionRecord): Promise<PlatformAgentSessionRecord>;
  now?: () => Date;
}) {
  const issued = new WeakMap<object, PlatformAgentSessionRecord>();
  const allowed = (session: PlatformAgentSessionRecord) => ["closing", "expired", "cleanup_failed", "deleted"].includes(session.status)
    || session.status === "active" && Date.parse(session.expiresAt) <= (options.now?.() ?? new Date()).getTime();
  const denied = (): never => {throw new PlatformAgentError("Agent memory maintenance capability is unavailable", 403);};
  const authorize: NonNullable<MemoryRuntimeAuthorityOptions["authorizeIndexMaintenanceDeletion"]> = async (scope, datasetId, capability) => {
    const original = issued.get(capability); if (!original) return denied();
    const session = await options.load(original), tenant = requireAgentTenantScope(session), expected = requireAgentTenantScope(original);
    if (!allowed(session) || tenant.organizationId !== expected.organizationId || tenant.spaceId !== expected.spaceId
      || session.sessionId !== original.sessionId || session.agentId !== original.agentId || session.createdBy !== original.createdBy || session.createdAt !== original.createdAt
      || session.projectId !== original.projectId || session.resourceId !== original.resourceId || session.knowledgeResourceId !== original.knowledgeResourceId
      || session.knowledgeResourceType !== original.knowledgeResourceType || session.datasetId !== original.datasetId || session.indexId !== original.indexId
      || session.vectorCollectionName !== original.vectorCollectionName || !session.vectorCollectionName
      || scope.organizationId !== tenant.organizationId || scope.spaceId !== tenant.spaceId || scope.projectId !== session.projectId
      || scope.resourceId !== session.knowledgeResourceId || scope.resourceType !== session.knowledgeResourceType || scope.indexId !== session.indexId
      || datasetId !== platformAgentSessionMemoryDatasetId(session)) return denied();
    return {vectorNamespace: session.vectorCollectionName};
  };
  return {
    issue(session: PlatformAgentSessionRecord): object {
      if (!allowed(session)) return denied();
      const capability = Object.freeze({}); issued.set(capability, structuredClone(session)); return capability;
    },
    authorize
  };
}
