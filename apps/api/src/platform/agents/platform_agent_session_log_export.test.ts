import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentRunRecord } from "#shared/agents";
import { appendAgentSessionLogEvents, compatibleAgentSessionLogStream } from "./platform_agent_session_log_export.js";

describe("agent session log export sink", () => {
  it("writes governed events to a compatible running stream with hashed user ids", async () => {
    const appended: unknown[] = [];
    const run = runRecord();
    const stream = streamDefinition();
    const result = await appendAgentSessionLogEvents({
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      run,
      persistence: {
        projectResources: {
          getResource: async () => ({
            ...run.projectBinding,
            name: "Agent",
            kind: "workspace",
            status: "active",
            icon: "chat",
            createdAt: run.createdAt,
            createdBy: run.audit.actor,
            updatedAt: run.generatedAt,
            updatedBy: run.audit.actor,
            tags: [],
            metadata: {
              agentSessionLogging: {
                schemaVersion: 1,
                enabled: true,
                schemaFormat: "palantir_internal",
                redactUserIds: true,
                markingIds: [],
                sourceExecutorProjectIds: [run.projectId],
                destination: {
                  kind: "data_connection_stream",
                  streamId: stream.streamId,
                  projectId: stream.projectId,
                  resourceId: stream.resourceId,
                  name: stream.name
                },
                status: "configured",
                updatedAt: run.generatedAt,
                updatedBy: run.audit.actor
              }
            }
          })
        }
      } as never,
      streamKernel: {
        listProjectStreams: async () => [stream],
        append: async (request: { records: unknown[] }) => {
          appended.push(request);
          return { records: [], checkpoints: [] };
        }
      } as never
    });
    assert.equal(result.appended, 1);
    const record = (appended[0] as { records: Array<{ payload: Record<string, unknown> }> }).records[0];
    assert.match(String(record.payload.uid), /^sha256:/);
    assert.equal(record.payload.event_name, "final_response");
  });

  it("rejects streams without the governed event schema", () => {
    assert.equal(compatibleAgentSessionLogStream({ ...streamDefinition(), schema: [] }), false);
  });
});

function streamDefinition() {
  return {
    streamId: "stream-one",
    projectId: "project-one",
    resourceId: "stream-resource-one",
    sourceId: "source-one",
    syncId: "sync-one",
    sourceBinding: { kind: "redis_stream" as const, streamKey: "key", consumerGroup: "group" },
    name: "Agent logs",
    status: "running" as const,
    partitionCount: 1,
    compression: "none" as const,
    schemaMode: "explicit" as const,
    schemaDigest: "digest",
    schema: [
      { name: "time", type: "timestamp", nullable: false },
      { name: "uid", type: "string", nullable: false },
      { name: "traceId", type: "string", nullable: false },
      { name: "owning_rid", type: "string", nullable: false },
      { name: "session_rid", type: "string", nullable: false },
      { name: "event_name", type: "string", nullable: false },
      { name: "payload", type: "json", nullable: false }
    ],
    hotRetentionSeconds: 3600,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z"
  };
}

function runRecord(): PlatformAgentRunRecord {
  return {
    ok: true,
    kind: "agent_run",
    generatedAt: "2026-08-01T00:00:01.000Z",
    createdAt: "2026-08-01T00:00:00.000Z",
    runId: "run-one",
    conversationId: "ri.aip-agents..session.one",
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: { projectId: "project-one", resourceId: "resource-one", resourceType: "runtime-agent" },
    status: "completed",
    input: "hello",
    answer: "done",
    toolCalls: [],
    trace: [],
    validation: { ok: true, generatedAt: "2026-08-01T00:00:00.000Z", summary: { variables: 0, objectSetVariables: 0, savedObjectSets: 0, errors: 0, warnings: 0 }, issues: [] },
    llm: { used: false, dryRun: true, model: "test" },
    audit: { actor: "user-one", persisted: true, variables: 0, objectSets: 0, toolCalls: 0, resultRefs: [] },
    sessionLogEvents: [{
      time: "2026-08-01T00:00:01.000Z",
      uid: "user-one",
      traceId: "run-one",
      owning_rid: "resource-one",
      content: { event_name: "final_response", payload: { session_rid: "ri.aip-agents..session.one", answer: "done" } }
    }]
  };
}
