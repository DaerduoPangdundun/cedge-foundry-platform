import type {PlatformAgentDraftRecord, PlatformAgentSessionRecord, PlatformAgentSessionCloseRequest, PlatformAgentSessionCleanupRequest, PlatformAgentSessionCleanupResponse, PlatformAgentSessionResponse} from "#shared/agents";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import type {PlatformAgentProjectResourceFilters} from "../platform_agent_contract.js";
import {nowIso, PlatformAgentError} from "../models/platform_agent_model.js";
import {requireAgentTenantScope, requireVerifiedAgentActor} from "../access/platform_agent_service_scope.js";
import {platformAgentSessionMemoryDatasetId} from "./platform_agent_session_store.js";

interface SessionCleanupPorts {
  namespace: string;
  persistence?: PlatformPersistenceService;
  listSessionCleanupCandidates(request: PlatformAgentSessionCleanupRequest): Promise<PlatformAgentSessionRecord[]>;
  closeSession(agentId: string, sessionId: string, request: PlatformAgentSessionCloseRequest): Promise<PlatformAgentSessionResponse>;
  cleanupAgentSession(agentId: string, sessionId: string, request: PlatformAgentSessionCloseRequest, session: PlatformAgentSessionRecord): Promise<PlatformAgentSessionResponse>;
}
/** Native session retirement owns cleanup reporting, lifecycle deletion and the existing tenant advisory lock. */
export function createPlatformAgentSessionCleanup({namespace, persistence, listSessionCleanupCandidates, closeSession, cleanupAgentSession}: SessionCleanupPorts) {
  function cleanupRequestForSession(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionCleanupRequest
  ): PlatformAgentSessionCloseRequest {
    const tenant = requireAgentTenantScope(session);
    return {
      actor: requireVerifiedAgentActor(request.actor, "session cleanup"),
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding
    };
  }

  async function cleanupSessionsBatch(
    request: PlatformAgentSessionCleanupRequest
  ): Promise<PlatformAgentSessionCleanupResponse> {
    const candidates = await listSessionCleanupCandidates(request);
    const sessions: PlatformAgentSessionCleanupResponse["sessions"] = [];
    for (const session of candidates) {
      const previousStatus = session.status;
      const closeRequest = cleanupRequestForSession(session, request);
      try {
        const closing = await closeSession(session.agentId, session.sessionId, closeRequest);
        const cleaned =
          closing.session.status === "deleted"
            ? closing
            : await cleanupAgentSession(session.agentId, session.sessionId, closeRequest, closing.session);
        sessions.push({
          agentId: session.agentId,
          sessionId: session.sessionId,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          datasetId: platformAgentSessionMemoryDatasetId(session),
          previousStatus,
          status: cleaned.session.status
        });
      } catch (error) {
        sessions.push({
          agentId: session.agentId,
          sessionId: session.sessionId,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          datasetId: platformAgentSessionMemoryDatasetId(session),
          previousStatus,
          status: "cleanup_failed",
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
    return {
      ok: true,
      kind: "agent_session_cleanup",
      generatedAt: nowIso(),
      total: sessions.length,
      cleaned: sessions.filter((session) => session.status === "deleted").length,
      failed: sessions.filter((session) => session.status === "cleanup_failed").length,
      sessions
    };
  }

  async function cleanupSessionsWithLease(
    request: PlatformAgentSessionCleanupRequest
  ): Promise<PlatformAgentSessionCleanupResponse> {
    const tenant = requireAgentTenantScope(request);
    const lockKey = `${namespace}:agents:session-cleanup:${tenant.organizationId}:${tenant.spaceId}`;
    return persistence?.withAdvisoryLock
      ? persistence.withAdvisoryLock(lockKey, () => cleanupSessionsBatch(request))
      : cleanupSessionsBatch(request);
  }

  async function cleanupAgentSessionsForDeletion(
    draft: PlatformAgentDraftRecord,
    request: PlatformAgentProjectResourceFilters
  ): Promise<number> {
    const repository = persistence?.agents;
    if (!repository?.listAgentRuntimeSessions) {
      throw new PlatformAgentError("Agent lifecycle deletion requires persisted session inventory", 503);
    }
    const tenant = requireAgentTenantScope(request);
    const actor = requireVerifiedAgentActor(request.actor, "delete");
    let deleted = 0;
    for (;;) {
      const sessions = await repository.listAgentRuntimeSessions(namespace, 500, {
        ...tenant,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        excludeDeleted: true
      });
      const owned = sessions.filter((session) => session.agentId === draft.agentId && session.status !== "deleted");
      if (!owned.length) return deleted;
      for (const session of owned) {
        const closeRequest: PlatformAgentSessionCloseRequest = {
          ...tenant,
          actor,
          projectId: draft.projectId,
          resourceId: draft.resourceId,
          resourceType: draft.resourceType,
          projectBinding: draft.projectBinding
        };
        const closing = await closeSession(draft.agentId, session.sessionId, closeRequest);
        if (closing.session.status !== "deleted") {
          await cleanupAgentSession(draft.agentId, session.sessionId, closeRequest, closing.session);
        }
        deleted += 1;
      }
    }
  }

  return {cleanupSessionsWithLease, cleanupAgentSessionsForDeletion};
}
