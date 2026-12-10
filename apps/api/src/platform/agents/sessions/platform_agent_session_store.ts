import { randomUUID } from "node:crypto";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRetrievalContextBinding,
  PlatformAgentSessionCleanupRequest,
  PlatformAgentSessionCloseRequest,
  PlatformAgentSessionCreateRequest,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionHeartbeatRequest,
  PlatformAgentSessionRecord,
  PlatformAgentSessionResponse
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import { projectContextMatches } from "../../projects/access/project_context_filtering.js";
import type { PlatformAgentProjectResourceFilters } from "../platform_agent_contract.js";
import {
  PlatformAgentError,
  stringValue
} from "../models/platform_agent_model.js";

const AGENT_SESSION_DEFAULT_TTL_SECONDS = 2 * 60 * 60;
const AGENT_SESSION_MIN_TTL_SECONDS = 60;
const AGENT_SESSION_MAX_TTL_SECONDS = 24 * 60 * 60;
const AGENT_SESSION_INDEX_ID = "platform_long_turn_memory";
const AGENT_SESSION_VECTOR_COLLECTION = "agent_ephemeral_kb";
const AGENT_SESSION_DATASET_PREFIX = "agent-session";

export interface PlatformAgentSessionStore {
  createSession(
    draft: PlatformAgentDraftRecord,
    request: PlatformAgentSessionCreateRequest
  ): Promise<PlatformAgentSessionResponse>;
  getSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionGetRequest
  ): Promise<PlatformAgentSessionResponse>;
  heartbeatSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionHeartbeatRequest
  ): Promise<PlatformAgentSessionResponse>;
  closeSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionCloseRequest
  ): Promise<PlatformAgentSessionResponse>;
  completeSessionCleanup(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionCloseRequest
  ): Promise<PlatformAgentSessionResponse>;
  failSessionCleanup(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionCloseRequest,
    error: unknown
  ): Promise<PlatformAgentSessionResponse>;
  listSessionCleanupCandidates(
    request: PlatformAgentSessionCleanupRequest
  ): Promise<PlatformAgentSessionRecord[]>;
}

export interface PlatformAgentSessionStoreOptions {
  area: string;
  namespace: string;
  persistence?: PlatformPersistenceService;
  now?: () => Date;
}

export function createPlatformAgentSessionStore(options: PlatformAgentSessionStoreOptions): PlatformAgentSessionStore {
  const fallback = new Map<string, PlatformAgentSessionRecord>();

  function nowDate(): Date {
    return options.now?.() ?? new Date();
  }

  function nowIso(date = nowDate()): string {
    return date.toISOString();
  }

  function fallbackKey(tenant: PlatformTenantScope, agentId: string, sessionId: string): string {
    const scoped = platformTenantScope(tenant);
    return `${scoped.organizationId}\0${scoped.spaceId}\0${agentId}\0${sessionId}`;
  }

  function boundedTtlSeconds(value: unknown): number {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric)) return AGENT_SESSION_DEFAULT_TTL_SECONDS;
    return Math.max(AGENT_SESSION_MIN_TTL_SECONDS, Math.min(Math.floor(numeric), AGENT_SESSION_MAX_TTL_SECONDS));
  }

  function expiresAtFrom(now: Date, ttlSeconds: number): string {
    return new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  }

  function sessionDatasetId(_draft: PlatformAgentDraftRecord, sessionId: string): string {
    return `${AGENT_SESSION_DATASET_PREFIX}:${sessionId}`;
  }

  function sessionKnowledgeResourceId(agentId: string, sessionId: string): string {
    return `agent-session:${agentId}:${sessionId}`;
  }

  function metadataValue(value: unknown): Record<string, unknown> | undefined {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return value as Record<string, unknown>;
  }

  async function saveSession(
    session: PlatformAgentSessionRecord,
    eventType: string,
    eventPayload: Record<string, unknown>
  ): Promise<PlatformAgentSessionRecord> {
    if (options.persistence) {
      if (!options.persistence.agents?.upsertAgentRuntimeSession) {
        throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
      }
      const tenant = platformTenantScope(session);
      await options.persistence.writeBatch([{
        ...tenant,
        kind: "agent-runtime-session.upsert",
        namespace: options.namespace,
        session
      }, {
        kind: "event.append",
        event: {
          namespace: options.namespace,
          area: options.area,
          ...tenant,
          eventType,
          recordId: session.sessionId,
          payload: {
          agentId: session.agentId,
          sessionId: session.sessionId,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          status: session.status,
          ...eventPayload
          }
        }
      }]);
    } else {
      fallback.set(fallbackKey(session, session.agentId, session.sessionId), session);
    }
    return session;
  }

  async function loadSession(
    agentId: string,
    sessionId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentSessionRecord | null> {
    const tenant = platformTenantScope(filters);
    if (options.persistence && !options.persistence.agents?.getAgentRuntimeSession) {
      throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
    }
    const session = options.persistence
      ? await options.persistence.agents!.getAgentRuntimeSession!(
          options.namespace,
          agentId,
          sessionId,
          { ...filters, ...tenant }
        )
      : fallback.get(fallbackKey(tenant, agentId, sessionId)) ?? null;
    return session && projectContextMatches(session, filters) ? session : null;
  }

  async function persistedCleanupSessions(
    request: PlatformAgentSessionCleanupRequest,
    limit: number
  ): Promise<PlatformAgentSessionRecord[]> {
    const tenant = platformTenantScope(request);
    if (options.persistence) {
      if (!options.persistence.agents?.listAgentRuntimeSessionCleanupCandidates) {
        throw new PlatformAgentError("PostgreSQL dedicated Agent persistence is required", 503);
      }
      return options.persistence.agents.listAgentRuntimeSessionCleanupCandidates(
        options.namespace,
        nowIso(),
        limit,
        { ...request, ...tenant }
      );
    }
    return Array.from(fallback.values())
      .filter((session) =>
        platformTenantScope(session).organizationId === tenant.organizationId &&
        platformTenantScope(session).spaceId === tenant.spaceId
      )
      .slice(0, limit);
  }

  async function expireIfNeeded(
    session: PlatformAgentSessionRecord,
    actor: string | undefined,
    now: Date
  ): Promise<PlatformAgentSessionRecord> {
    if (session.status !== "active") return session;
    if (Date.parse(session.expiresAt) > now.getTime()) return session;
    const expiredAt = now.toISOString();
    return saveSession({
      ...session,
      status: "expired",
      updatedAt: expiredAt,
      updatedBy: stringValue(actor, "agent-session-ttl")
    }, "agents.agent.session.expired", {
      expiredAt,
      updatedBy: stringValue(actor, "agent-session-ttl")
    });
  }

  function sessionResponse(session: PlatformAgentSessionRecord, generatedAt = nowIso()): PlatformAgentSessionResponse {
    return {
      ok: true,
      kind: "agent_session",
      generatedAt,
      agentId: session.agentId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding,
      session
    };
  }

  function shouldCleanupSession(session: PlatformAgentSessionRecord, request: PlatformAgentSessionCleanupRequest): boolean {
    if (!projectContextMatches(session, request)) return false;
    if (session.status === "deleted") return false;
    if (session.status === "closing" || session.status === "cleanup_failed" || session.status === "expired") {
      return true;
    }
    return session.status === "active" && Date.parse(session.expiresAt) <= nowDate().getTime();
  }

  async function requireSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionGetRequest | PlatformAgentSessionHeartbeatRequest | PlatformAgentSessionCloseRequest
  ): Promise<PlatformAgentSessionRecord> {
    const loaded = await loadSession(agentId, sessionId, request);
    if (!loaded) {
      throw new PlatformAgentError("agent session not found", 404);
    }
    return expireIfNeeded(loaded, request.actor, nowDate());
  }

  return {
    createSession: async (draft, request) => {
      const created = nowDate();
      const createdAt = created.toISOString();
      const ttlSeconds = boundedTtlSeconds(request.ttlSeconds);
      const sessionId = randomUUID();
      const actor = stringValue(request.actor, "unknown");
      const tenant = platformTenantScope(request);
      const session: PlatformAgentSessionRecord = {
        sessionId,
        agentId: draft.agentId,
        status: "active",
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        createdAt,
        updatedAt: createdAt,
        createdBy: actor,
        updatedBy: actor,
        lastHeartbeatAt: createdAt,
        expiresAt: expiresAtFrom(created, ttlSeconds),
        ttlSeconds,
        ...(tenant.organizationId ? { organizationId: tenant.organizationId } : {}),
        ...(tenant.spaceId ? { spaceId: tenant.spaceId } : {}),
        datasetId: sessionDatasetId(draft, sessionId),
        knowledgeResourceId: sessionKnowledgeResourceId(draft.agentId, sessionId),
        knowledgeResourceType: "runtime-agent-session",
        indexId: AGENT_SESSION_INDEX_ID,
        vectorIsolation: "dataset",
        vectorCollectionName: AGENT_SESSION_VECTOR_COLLECTION,
        ...(metadataValue(request.metadata) ? { metadata: metadataValue(request.metadata) } : {})
      };
      const saved = await saveSession(session, "agents.agent.session.created", {
        createdBy: actor
      });
      return sessionResponse(saved, createdAt);
    },
    getSession: async (agentId, sessionId, request) => {
      return sessionResponse(await requireSession(agentId, sessionId, request));
    },
    heartbeatSession: async (agentId, sessionId, request) => {
      const current = await requireSession(agentId, sessionId, request);
      if (current.status !== "active") {
        throw new PlatformAgentError(`agent session is ${current.status}`, 410);
      }
      const heartbeatAtDate = nowDate();
      const heartbeatAt = heartbeatAtDate.toISOString();
      const ttlSeconds = boundedTtlSeconds(request.extendTtlSeconds ?? current.ttlSeconds);
      const updated: PlatformAgentSessionRecord = {
        ...current,
        updatedAt: heartbeatAt,
        updatedBy: stringValue(request.actor, current.updatedBy),
        lastHeartbeatAt: heartbeatAt,
        ttlSeconds,
        expiresAt: expiresAtFrom(heartbeatAtDate, ttlSeconds)
      };
      const saved = await saveSession(updated, "agents.agent.session.heartbeat", {
        updatedBy: updated.updatedBy
      });
      return sessionResponse(saved, heartbeatAt);
    },
    closeSession: async (agentId, sessionId, request) => {
      const current = await requireSession(agentId, sessionId, request);
      if (current.status === "closing" || current.status === "deleted") {
        return sessionResponse(current);
      }
      const closedAt = nowIso();
      const closed: PlatformAgentSessionRecord = {
        ...current,
        status: "closing",
        updatedAt: closedAt,
        updatedBy: stringValue(request.actor, current.updatedBy),
        deletedAt: closedAt
      };
      const saved = await saveSession(closed, "agents.agent.session.closing", {
        updatedBy: closed.updatedBy,
        closedAt
      });
      return sessionResponse(saved, closedAt);
    },
    completeSessionCleanup: async (agentId, sessionId, request) => {
      const current = await requireSession(agentId, sessionId, request);
      if (current.status === "deleted") {
        return sessionResponse(current);
      }
      const deletedAt = nowIso();
      const deleted: PlatformAgentSessionRecord = {
        ...current,
        status: "deleted",
        updatedAt: deletedAt,
        updatedBy: stringValue(request.actor, current.updatedBy),
        deletedAt: current.deletedAt ?? deletedAt,
        cleanupLeaseToken: undefined,
        cleanupLeaseWorkerId: undefined,
        cleanupLeaseUntil: undefined
      };
      const saved = await saveSession(deleted, "agents.agent.session.deleted", {
        updatedBy: deleted.updatedBy,
        deletedAt
      });
      return sessionResponse(saved, deletedAt);
    },
    failSessionCleanup: async (agentId, sessionId, request, error) => {
      const current = await requireSession(agentId, sessionId, request);
      if (current.status === "deleted") {
        return sessionResponse(current);
      }
      const failedAt = nowIso();
      const errorMessage = error instanceof Error ? error.message : String(error);
      const failed: PlatformAgentSessionRecord = {
        ...current,
        status: "cleanup_failed",
        updatedAt: failedAt,
        updatedBy: stringValue(request.actor, current.updatedBy),
        cleanupAttempts: (current.cleanupAttempts ?? 0) + 1,
        metadata: {
          ...(current.metadata ?? {}),
          cleanupError: errorMessage,
          cleanupFailedAt: failedAt
        }
      };
      const saved = await saveSession(failed, "agents.agent.session.cleanup_failed", {
        updatedBy: failed.updatedBy,
        failedAt,
        error: errorMessage,
        cleanupAttempts: failed.cleanupAttempts
      });
      return sessionResponse(saved, failedAt);
    },
    listSessionCleanupCandidates: async (request) => {
      const limit = Math.max(1, Math.min(Math.trunc(request.limit ?? 100), 500));
      const sessions = await persistedCleanupSessions(request, limit);
      return sessions
        .filter((session) => shouldCleanupSession(session, request))
        .sort((left, right) => left.expiresAt.localeCompare(right.expiresAt) || left.sessionId.localeCompare(right.sessionId))
        .slice(0, limit);
    }
  };
}

export function platformAgentSessionRetrievalContext(
  session: PlatformAgentSessionRecord
): PlatformAgentRetrievalContextBinding {
  return {
    contextId: `agent-session:${session.sessionId}`,
    sourceType: "long_turn_memory",
    title: "Session knowledge",
    projectId: session.projectId,
    resourceId: session.knowledgeResourceId,
    resourceType: session.knowledgeResourceType,
    datasetId: platformAgentSessionMemoryDatasetId(session),
    ...(session.vectorCollectionName ? {
      collectionName: session.vectorCollectionName,
      vectorNamespace: session.vectorCollectionName
    } : {}),
    indexId: session.indexId
  };
}

export function platformAgentSessionMemoryDatasetId(
  session: Pick<PlatformAgentSessionRecord, "datasetId" | "sessionId">
): string {
  return memorySafeId(session.datasetId, `${AGENT_SESSION_DATASET_PREFIX}:${session.sessionId}`);
}

function memorySafeId(value: unknown, fallback: string): string {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return normalized || fallback;
}
