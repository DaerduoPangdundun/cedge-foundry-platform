import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord, PlatformAgentRunRecord } from "#shared/agents";
import { createPlatformAgentRuntimeSession } from "./platform_agent_runtime_session.js";
import { createPlatformAgentRuntimeSessionReadOperations } from "./platform_agent_runtime_session_read.js";

const tenantScope = {
  organizationId: "org-session-read",
  spaceId: "space-session-read",
  projectId: "project-session-read",
  resourceId: "resource-session-read",
  resourceType: "runtime-agent" as const
};

function draft(): PlatformAgentDraftRecord {
  return {
    agentId: "agent-session-read",
    projectId: tenantScope.projectId,
    resourceId: tenantScope.resourceId,
    resourceType: tenantScope.resourceType,
    projectBinding: {
      projectId: tenantScope.projectId,
      resourceId: tenantScope.resourceId,
      resourceType: tenantScope.resourceType
    },
    version: 99
  } as PlatformAgentDraftRecord;
}

function run(): PlatformAgentRunRecord {
  return {
    runId: "run-session-read",
    conversationId: "conversation-session-read",
    agentId: "agent-session-read",
    projectId: tenantScope.projectId,
    resourceId: tenantScope.resourceId,
    resourceType: tenantScope.resourceType,
    projectBinding: {
      projectId: tenantScope.projectId,
      resourceId: tenantScope.resourceId,
      resourceType: tenantScope.resourceType
    },
    status: "completed",
    runMode: "published",
    input: "Inspect the governed order.",
    answer: "The order is governed.",
    audit: { actor: "session-reader" },
    llm: {}
  } as PlatformAgentRunRecord;
}

function snapshot() {
  const session = createPlatformAgentRuntimeSession({
    agentId: "agent-session-read",
    projectId: tenantScope.projectId,
    resourceId: tenantScope.resourceId,
    resourceType: tenantScope.resourceType,
    draftVersion: 7,
    runtimeProfileId: "headless_job",
    input: "Inspect the governed order.",
    resume: {
      kind: "job_checkpoint",
      runtimeProfileId: "headless_job",
      sourceId: "job-session-read",
      resumedAt: "2026-08-24T01:00:00.000Z",
      checkpoint: {
        version: 1,
        updatedAt: "2026-08-24T00:59:59.000Z",
        sourceEventCount: 12,
        retainedEventCount: 7,
        completedNodeIds: ["agent-plan:validate"]
      }
    }
  }, { sessionId: "runtime-session-read" });
  session.finish("completed", undefined, "The order is governed.");
  return session.snapshot();
}

describe("platform Agent runtime session read operations", () => {
  it("replays a tenant-scoped durable session and derives its transcript from Session Events", async () => {
    const requestedTenants: unknown[] = [];
    const durableSession = snapshot();
    const operations = createPlatformAgentRuntimeSessionReadOperations({
      requireDraft: async () => draft(),
      loadRunRecord: async (_runId, tenant) => {
        requestedTenants.push(tenant);
        return run();
      },
      loadRuntimeSession: async (_runId, tenant) => {
        requestedTenants.push(tenant);
        return durableSession;
      }
    });

    const response = await operations.getRuntimeSession?.(
      "agent-session-read",
      "run-session-read",
      tenantScope
    );

    assert.equal(response?.kind, "agent_runtime_session");
    assert.equal(response?.session.sessionId, "runtime-session-read");
    assert.deepEqual(requestedTenants, [
      { organizationId: tenantScope.organizationId, spaceId: tenantScope.spaceId },
      { organizationId: tenantScope.organizationId, spaceId: tenantScope.spaceId }
    ]);
    const metadata = response?.transcript.find((event) => event.content.event_name === "session_metadata");
    assert.equal(metadata?.content.payload.agent_version, "7");
    assert.equal(metadata?.content.payload.runtime_profile_id, "headless_job");
    assert.equal(metadata?.content.payload.runtime_resume_source_id, "job-session-read");
    assert.deepEqual(metadata?.content.payload.runtime_resume_completed_node_ids, ["agent-plan:validate"]);
    const answer = response?.transcript.find((event) => event.content.event_name === "final_response");
    assert.equal(
      ((answer?.content.payload.response as { content?: Array<{ text?: { content?: string } }> })
        ?.content?.[0]?.text?.content),
      "The order is governed."
    );
  });

  it("fails closed before replay when the run does not belong to the requested Agent", async () => {
    let sessionReads = 0;
    const operations = createPlatformAgentRuntimeSessionReadOperations({
      requireDraft: async () => draft(),
      loadRunRecord: async () => ({ ...run(), agentId: "agent-other" }),
      loadRuntimeSession: async () => {
        sessionReads += 1;
        return snapshot();
      }
    });

    await assert.rejects(
      () => operations.getRuntimeSession!("agent-session-read", "run-session-read", tenantScope),
      /agent runtime session not found/
    );
    assert.equal(sessionReads, 0);
  });
});
