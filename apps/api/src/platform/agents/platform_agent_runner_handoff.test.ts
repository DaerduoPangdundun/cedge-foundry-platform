import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformAgentStudioService } from "./platform_agents.js";
import { AGENT_RESOURCE_TYPE } from "./platform_agent_model.js";
import {
  executePlatformAgentProgressHttpRunnerHandoff,
  executePlatformAgentProgressSseRunnerHandoff
} from "./platform_agent_runner_handoff.js";

const PROJECT_ID = "demo-manufacturing-ops";
const RESOURCE_ID = "runtime-agent-runner-handoff-resource";

describe("platform agent progress runner handoff", () => {
  it("records audit evidence before executing an audited HTTP progress request", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-http-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      actor: "runner-test",
      name: "Runner handoff HTTP"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "runner-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "runner-test",
      input: "Execute runner handoff."
    });
    const targetPath = `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress?projectId=${PROJECT_ID}`;
    const auditPacket = httpAuditPacket(created.draft.agentId, enqueued.job.jobId, targetPath);
    let observedAuditBeforeGet = false;

    const result = await executePlatformAgentProgressHttpRunnerHandoff({
      actor: "runner-worker",
      agentId: created.draft.agentId,
      auditPacket,
      filters: scope(),
      httpGet: async (path) => {
        assert.equal(path, targetPath);
        const audited = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
        assert.deepEqual(audited?.progress?.runnerHandoff?.auditPacket, auditPacket);
        assert.equal(audited?.progress?.runnerHandoff?.resultPacket, undefined);
        observedAuditBeforeGet = true;
        return {
          ok: true,
          status: 200,
          body: {
            kind: "agent_job_progress",
            cursor: {
              lastEventId: "event-10"
            }
          }
        };
      },
      jobId: enqueued.job.jobId,
      service
    });

    assert.equal(result.status, "recorded");
    assert.equal(observedAuditBeforeGet, true);
    if (result.status === "recorded") {
      assert.deepEqual(result.resultPacket.outcome, {
        status: "completed",
        planKind: "http_request",
        eventId: "event-10",
        statusCode: 200
      });
      assert.deepEqual(result.followUpPacket.followUp, {
        action: "refresh_snapshot",
        reason: "completed_http_request",
        targetPath,
        transport: "http_get"
      });
    }
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    assert.equal(saved?.progress?.runnerHandoff?.source, "runner");
    assert.deepEqual(saved?.progress?.runnerHandoff?.resultPacket, result.status === "recorded" ? result.resultPacket : undefined);
    assert.equal(saved?.progress?.events?.at(-1)?.message, "Recorded runner handoff evidence.");
  });

  it("records failed evidence for unsupported audited plans without executing them", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-sse-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      actor: "runner-test",
      name: "Runner handoff SSE"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "runner-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "runner-test",
      input: "Reject unsupported runner plan."
    });
    const auditPacket = sseAuditPacket(created.draft.agentId, enqueued.job.jobId);
    let executed = false;

    const result = await executePlatformAgentProgressHttpRunnerHandoff({
      actor: "runner-worker",
      agentId: created.draft.agentId,
      auditPacket,
      filters: scope(),
      httpGet: async () => {
        executed = true;
        return { ok: true, status: 200 };
      },
      jobId: enqueued.job.jobId,
      service
    });

    assert.equal(result.status, "recorded");
    assert.equal(executed, false);
    if (result.status === "recorded") {
      assert.deepEqual(result.resultPacket.outcome, {
        status: "failed",
        planKind: "sse_subscribe",
        error: "unsupported_runner_plan"
      });
      assert.equal(result.followUpPacket.followUp.action, "retry_execution");
      assert.equal(result.followUpPacket.followUp.transport, "sse_subscribe");
    }
  });

  it("records audit evidence before executing an audited SSE progress subscription", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-sse-execute-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      actor: "runner-test",
      name: "Runner handoff SSE execute"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "runner-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "runner-test",
      input: "Execute SSE runner handoff."
    });
    const auditPacket = sseAuditPacket(created.draft.agentId, enqueued.job.jobId);
    const targetPath = `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress/stream?projectId=${PROJECT_ID}&afterEventId=event-9`;
    let observedAuditBeforeSubscribe = false;

    const result = await executePlatformAgentProgressSseRunnerHandoff({
      actor: "runner-worker",
      agentId: created.draft.agentId,
      auditPacket,
      filters: scope(),
      jobId: enqueued.job.jobId,
      service,
      sseSubscribe: async (path) => {
        assert.equal(path, targetPath);
        const audited = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
        assert.deepEqual(audited?.progress?.runnerHandoff?.auditPacket, auditPacket);
        assert.equal(audited?.progress?.runnerHandoff?.resultPacket, undefined);
        observedAuditBeforeSubscribe = true;
        return {
          ok: true,
          status: 200,
          eventId: "event-12"
        };
      }
    });

    assert.equal(result.status, "recorded");
    assert.equal(observedAuditBeforeSubscribe, true);
    if (result.status === "recorded") {
      assert.deepEqual(result.resultPacket.outcome, {
        status: "completed",
        planKind: "sse_subscribe",
        eventId: "event-12",
        statusCode: 200
      });
      assert.deepEqual(result.followUpPacket.followUp, {
        action: "continue_stream",
        cursor: "event-12",
        reason: "completed_stream",
        targetPath: `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress/stream?projectId=${PROJECT_ID}&afterEventId=event-12`,
        transport: "sse_subscribe"
      });
    }
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    assert.equal(saved?.progress?.runnerHandoff?.source, "runner");
    assert.deepEqual(saved?.progress?.runnerHandoff?.resultPacket, result.status === "recorded" ? result.resultPacket : undefined);
  });

  it("does not record or execute audit packets for another job target", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-invalid-target-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      actor: "runner-test",
      name: "Runner handoff invalid target"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "runner-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "runner-test",
      input: "Reject invalid target."
    });

    const result = await executePlatformAgentProgressHttpRunnerHandoff({
      actor: "runner-worker",
      agentId: created.draft.agentId,
      auditPacket: httpAuditPacket(
        created.draft.agentId,
        enqueued.job.jobId,
        `/api/agents/${created.draft.agentId}/jobs/other-job/progress?projectId=${PROJECT_ID}`
      ),
      filters: scope(),
      httpGet: async () => {
        throw new Error("must not execute invalid target");
      },
      jobId: enqueued.job.jobId,
      service
    });

    assert.deepEqual(result, {
      status: "invalid_audit",
      reasons: ["invalid_http_target"]
    });
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    assert.equal(saved?.progress?.runnerHandoff, undefined);
  });

  it("does not record or execute audit packets with tampered runner plans", async () => {
    const service = createPlatformAgentStudioService(
      { namespace: "agent-runner-handoff-plan-mismatch-test" },
      undefined,
      {
        runtimeId: "foundry-platform",
        defaultModel: "registered-chat-model",
        toolNames: []
      }
    );
    const created = await service.create({
      ...scope(),
      actor: "runner-test",
      name: "Runner handoff plan mismatch"
    });
    await service.publish(created.draft.agentId, {
      ...scope(),
      actor: "runner-test"
    });
    const enqueued = await service.enqueueRunJob(created.draft.agentId, {
      ...scope(),
      actor: "runner-test",
      input: "Reject tampered runner plan."
    });
    const targetPath = `/api/agents/${created.draft.agentId}/jobs/${enqueued.job.jobId}/progress?projectId=${PROJECT_ID}`;
    const auditPacket = httpAuditPacket(created.draft.agentId, enqueued.job.jobId, targetPath);

    const result = await executePlatformAgentProgressHttpRunnerHandoff({
      actor: "runner-worker",
      agentId: created.draft.agentId,
      auditPacket: {
        ...auditPacket,
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: `${targetPath}&tampered=true`
        }
      },
      filters: scope(),
      httpGet: async () => {
        throw new Error("must not execute tampered plan");
      },
      jobId: enqueued.job.jobId,
      service
    });

    assert.deepEqual(result, {
      status: "invalid_audit",
      reasons: ["plan_mismatch"]
    });
    const saved = await service.getJob(created.draft.agentId, enqueued.job.jobId, scope());
    assert.equal(saved?.progress?.runnerHandoff, undefined);
  });
});

function httpAuditPacket(agentId: string, jobId: string, targetPath: string): Record<string, unknown> {
  const executionPacket = {
    schema: "agent-studio.progress-action-execution.v1",
    focus: {
      id: jobId,
      mode: "progress",
      source: "operator",
      title: `Progress ${jobId}`
    },
    jobId,
    eventWindow: {},
    intent: {
      actionId: "refresh_snapshot",
      focusId: jobId,
      jobId,
      reasons: ["refresh_available"],
      runnable: true,
      targetPath,
      transport: "http_get"
    },
    preflight: {
      ok: true,
      reasons: []
    }
  };
  return {
    schema: "agent-studio.progress-action-runner-audit.v1",
    executionPacket,
    plan: {
      kind: "http_request",
      method: "GET",
      targetPath
    },
    runnable: true
  };
}

function sseAuditPacket(agentId: string, jobId: string): Record<string, unknown> {
  const targetPath = `/api/agents/${agentId}/jobs/${jobId}/progress/stream?projectId=${PROJECT_ID}&afterEventId=event-9`;
  const executionPacket = {
    schema: "agent-studio.progress-action-execution.v1",
    focus: {
      id: jobId,
      mode: "progress",
      source: "operator",
      title: `Progress ${jobId}`
    },
    jobId,
    eventWindow: {},
    intent: {
      actionId: "continue_stream",
      cursor: "event-9",
      focusId: jobId,
      jobId,
      reasons: ["stream_available"],
      runnable: true,
      targetPath,
      transport: "sse_subscribe"
    },
    preflight: {
      ok: true,
      reasons: []
    }
  };
  return {
    schema: "agent-studio.progress-action-runner-audit.v1",
    executionPacket,
    plan: {
      kind: "sse_subscribe",
      cursor: "event-9",
      targetPath
    },
    runnable: true
  };
}

function scope() {
  const projectBinding = {
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: AGENT_RESOURCE_TYPE
  };
  return {
    organizationId: "org-agent-runner-handoff-test",
    spaceId: "space-agent-runner-handoff-test",
    ...projectBinding,
    projectBinding
  };
}
