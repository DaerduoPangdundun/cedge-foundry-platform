import assert from "node:assert/strict";
import { describe, it } from "node:test";

const RUN_POSTGRES_SMOKE = process.env.FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE === "1";
const PROJECT_ID = "agent-postgres-recovery-smoke-project";
const RESOURCE_ID = "agent-postgres-recovery-smoke-resource";

describe("Agent harness PostgreSQL recovery smoke", () => {
  it("restores a reference-only compaction packet from PostgreSQL in a fresh worker service", {
    skip: RUN_POSTGRES_SMOKE
      ? false
      : "Set FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL smoke."
  }, async () => {
    const [{ createPlatformAgentStudioService }, { platformDatabaseUrl, PostgresPlatformPersistenceService }] = await Promise.all([
      import("../../../../platform/agents/platform_agents.js"),
      import("../platform_persistence_postgres.js")
    ]);
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL recovery smoke.");

    const namespace = `agent-postgres-recovery-smoke-${Date.now()}`;
    const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    try {
      const createdAt = "2026-08-09T00:00:00.000Z";
      await persistence.writeBatch([{
        kind: "project.upsert",
        namespace,
        organizationId: "platform",
        spaceId: "platform-default",
        project: {
          projectId: PROJECT_ID,
          name: "Agent PostgreSQL recovery smoke",
          portfolio: "Platform tests",
          role: "owner",
          status: "active",
          icon: "folder-open",
          createdAt,
          createdBy: "postgres-smoke",
          updatedAt: createdAt,
          updatedBy: "postgres-smoke",
          tags: [],
          members: []
        }
      }]);
      let modelCalls = 0;
      let resumedMessage = "";
      const serviceOptions = {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: [],
        contextCompactionInlineMaxBytes: 1,
        contextCompactionPolicy: {
          maxEvents: 3,
          maxEvidenceRefs: 3
        },
        chatFactory: () => ({
          async completeWithTools(messages: Array<{ content: string }>, options?: { signal?: AbortSignal }) {
            modelCalls += 1;
            if (modelCalls === 1) {
              await new Promise<void>((_resolve, reject) => {
                options?.signal?.addEventListener("abort", () => {
                  reject(options.signal?.reason instanceof Error
                    ? options.signal.reason
                    : new Error("aborted"));
                }, { once: true });
              });
            }
            resumedMessage = messages.map((message) => message.content).join("\n");
            return {
              content: "PostgreSQL-backed retry completed from compacted context.",
              finishReason: "stop" as const,
              toolCalls: []
            };
          }
        })
      };
      const service = createPlatformAgentStudioService({ namespace }, persistence, serviceOptions);
      const created = await service.create({
        ...scope(),
        name: "PostgreSQL recovery smoke agent",
        actor: "postgres-smoke"
      });
      await service.publish(created.draft.agentId, {
        ...scope(),
        actor: "postgres-smoke"
      });
      const enqueued = await service.enqueueRunJob(created.draft.agentId, {
        ...scope(),
        actor: "postgres-smoke",
        input: "Run PostgreSQL-backed recovery smoke.",
        maxAttempts: 2
      });

      const first = await service.executeNextJob("postgres-smoke-worker-a", 2_000, scope());
      const requeued = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
      const storedCompaction = await persistence.agents?.loadAgentContextCompaction?.(
        namespace,
        enqueued.job.jobId
      );
      const restartedService = createPlatformAgentStudioService({ namespace }, persistence, serviceOptions);
      const second = await restartedService.executeNextJob("postgres-smoke-worker-b", 30_000, scope());
      const completed = await restartedService.getJob(created.draft.agentId, enqueued.job.jobId, scope());
      const resumeTrace = second.agentRun?.trace.find((event: { type: string }) => event.type === "resume_context");

      assert.equal(first.status, "requeued");
      assert.equal(requeued?.progress?.contextCompaction?.status, "compacted");
      assert.equal(requeued?.progress?.contextCompaction?.summary, undefined);
      assert.equal(requeued?.progress?.contextCompaction?.storeRef?.kind, "persistence_value");
      assert.equal(storedCompaction?.status, "compacted");
      assert.equal(storedCompaction?.summary?.resumeNodeId, "agent-plan:model:turn:1");
      assert.equal(second.status, "completed");
      assert.equal(completed?.status, "completed");
      assert.equal(completed?.progress?.contextCompaction?.status, "consumed");
      assert.equal(completed?.progress?.contextCompaction?.consumedByAttempt, 2);
      assert.equal(resumeTrace?.status, "completed");
      assert.equal(resumeTrace?.metadata?.resumeNodeId, "agent-plan:model:turn:1");
      assert.match(resumedMessage, /durable orchestration state/);
    } finally {
      await closePostgresPersistence(persistence);
    }
  });
});

function scope() {
  const projectBinding = {
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: "runtime-agent" as const
  };
  return {
    organizationId: "platform",
    spaceId: "platform-default",
    ...projectBinding,
    projectBinding
  };
}

async function closePostgresPersistence(persistence: unknown): Promise<void> {
  const pool = (persistence as unknown as { pool?: { end: () => Promise<void> } }).pool;
  await pool?.end();
}
