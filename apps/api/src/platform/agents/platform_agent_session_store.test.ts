import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  createPlatformAgentSessionStore,
  platformAgentSessionRetrievalContext
} from "./platform_agent_session_store.js";

const TEST_TENANT = {
  organizationId: "org-agent-session-test",
  spaceId: "space-agent-session-test"
} as const;

describe("platform agent session store", () => {
  it("commits runtime session state and audit in one tenant-scoped batch", async () => {
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const memory = createMemoryPlatformPersistence();
    const persistence = {
      ...memory,
      async writeBatch(operations: PlatformPersistenceWriteOperation[]) {
        batches.push(operations);
        await memory.writeBatch(operations);
      }
    } as unknown as PlatformPersistenceService;
    const store = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "session-atomic-test",
      persistence,
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });

    const created = await store.createSession(agentDraft(), {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: agentDraft().projectBinding,
      actor: "agent-user",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0]?.map((operation) => operation.kind), [
      "agent-runtime-session.upsert",
      "event.append"
    ]);
    const loaded = await store.getSession("agent-one", created.session.sessionId, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: agentDraft().projectBinding,
      actor: "agent-user",
      organizationId: "org-one",
      spaceId: "space-one"
    });
    assert.equal(loaded.session.sessionId, created.session.sessionId);
  });

  it("keeps session lifecycle records in the ephemeral store instance", async () => {
    let current = new Date("2026-07-06T12:00:00.000Z");
    const store = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "test",
      now: () => current
    });
    const created = await store.createSession(agentDraft(), {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      organizationId: "org-one",
      spaceId: "space-one",
      ttlSeconds: 120,
      metadata: { country: "PH" }
    });

    assert.equal(created.session.status, "active");
    assert.equal(created.session.createdBy, "agent-user");
    assert.equal(created.session.datasetId, `agent-session:${created.session.sessionId}`);
    assert.equal(created.session.knowledgeResourceType, "runtime-agent-session");
    assert.equal(created.session.vectorCollectionName, "agent_ephemeral_kb");

    current = new Date("2026-07-06T12:01:00.000Z");
    const heartbeat = await store.heartbeatSession("agent-one", created.session.sessionId, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      organizationId: "org-one",
      spaceId: "space-one",
      extendTtlSeconds: 180
    });

    assert.equal(heartbeat.session.lastHeartbeatAt, "2026-07-06T12:01:00.000Z");
    assert.equal(heartbeat.session.expiresAt, "2026-07-06T12:04:00.000Z");
    assert.equal(heartbeat.session.ttlSeconds, 180);

    current = new Date("2026-07-06T12:05:00.000Z");
    const expired = await store.getSession("agent-one", created.session.sessionId, {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      organizationId: "org-one",
      spaceId: "space-one"
    });

    assert.equal(expired.session.status, "expired");
    assert.equal(expired.session.updatedBy, "agent-user");

    const retrieval = platformAgentSessionRetrievalContext(expired.session);
    assert.deepEqual(retrieval, {
      contextId: `agent-session:${expired.session.sessionId}`,
      sourceType: "long_turn_memory",
      title: "Session knowledge",
      projectId: "project-one",
      resourceId: `agent-session:agent-one:${expired.session.sessionId}`,
      resourceType: "runtime-agent-session",
      datasetId: `agent-session:${expired.session.sessionId}`,
      collectionName: "agent_ephemeral_kb",
      vectorNamespace: "agent_ephemeral_kb",
      indexId: "platform_long_turn_memory"
    });

    const legacyRetrieval = platformAgentSessionRetrievalContext({
      ...expired.session,
      datasetId: `agent-session:project-one:agent-one:${expired.session.sessionId}`
    });
    assert.equal(
      legacyRetrieval.datasetId,
      `agent-session:project-one:agent-one:${expired.session.sessionId}`.slice(0, 64)
    );
  });

  it("marks active sessions as closing instead of pretending cleanup has completed", async () => {
    const store = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "test",
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });
    const created = await store.createSession(agentDraft(), {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });

    const closed = await store.closeSession("agent-one", created.session.sessionId, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });

    assert.equal(closed.session.status, "closing");
    assert.equal(closed.session.deletedAt, "2026-07-06T12:00:00.000Z");

    const deleted = await store.completeSessionCleanup("agent-one", created.session.sessionId, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });

    assert.equal(deleted.session.status, "deleted");
    assert.equal(deleted.session.deletedAt, "2026-07-06T12:00:00.000Z");
  });

  it("does not recover temporary sessions from a new store instance", async () => {
    const firstStore = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "test",
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });
    const created = await firstStore.createSession(agentDraft(), {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });
    const secondStore = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "test",
      now: () => new Date("2026-07-06T12:00:30.000Z")
    });

    await assert.rejects(
      () => secondStore.getSession("agent-one", created.session.sessionId, {
        ...TEST_TENANT,
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        projectBinding: {
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent"
        },
        actor: "agent-user"
      }),
      /agent session not found/
    );
  });

  it("records cleanup failures without losing the closing state history", async () => {
    const store = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "test",
      now: () => new Date("2026-07-06T12:00:00.000Z")
    });
    const created = await store.createSession(agentDraft(), {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });
    await store.closeSession("agent-one", created.session.sessionId, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    });

    const failed = await store.failSessionCleanup("agent-one", created.session.sessionId, {
      ...TEST_TENANT,
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user"
    }, new Error("vector delete failed"));

    assert.equal(failed.session.status, "cleanup_failed");
    assert.equal(failed.session.cleanupAttempts, 1);
    assert.equal(failed.session.metadata?.cleanupError, "vector delete failed");
  });

  it("lists expired sessions as cleanup candidates within the ephemeral store instance", async () => {
    let current = new Date("2026-07-06T12:00:00.000Z");
    const store = createPlatformAgentSessionStore({
      area: "agents",
      namespace: "test",
      now: () => current
    });
    const created = await store.createSession(agentDraft(), {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      projectBinding: {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent"
      },
      actor: "agent-user",
      organizationId: "org-one",
      spaceId: "space-one",
      ttlSeconds: 60
    });

    current = new Date("2026-07-06T12:02:00.000Z");
    const candidates = await store.listSessionCleanupCandidates({
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one",
      limit: 10
    });

    assert.equal(candidates.length, 1);
    assert.equal(candidates[0]?.sessionId, created.session.sessionId);
  });
});

function agentDraft(): PlatformAgentDraftRecord {
  return {
    agentId: "agent-one",
    name: "Agent One",
    description: "Session store test agent",
    agentType: "standard",
    status: "published",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    locationPath: "/Agents/Agent One",
    createdAt: "2026-07-06T00:00:00.000Z",
    updatedAt: "2026-07-06T00:00:00.000Z",
    createdBy: "test",
    updatedBy: "test",
    version: 1,
    model: "test-model",
    temperature: 0,
    instructions: "Answer with session knowledge when available.",
    variables: [],
    toolNames: [],
    toolBindings: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    },
    publishedAt: "2026-07-06T00:00:00.000Z",
    publishedBy: "test"
  };
}
