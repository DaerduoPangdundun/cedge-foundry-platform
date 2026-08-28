import { afterEach, describe, expect, it, vi } from "vitest";
import {
  agentJobDetailPath,
  agentJobProgressPath,
  agentJobProgressStreamPath,
  agentJobRunnerHandoffPath,
  agentJobRouteAnchor,
  agentProviderUsageAlertsPath,
  agentRuntimeDynamicNodeArtifactBodyPath,
  agentRuntimeDynamicNodeQueuePath,
  getAgentJob,
  getAgentLiteAccess,
  getAgentJobProgress,
  getAgentProviderUsageSnapshot,
  listAgentJobs,
  listAgentProviderUsageAlerts,
  listAgentRuntimeDynamicNodeQueue,
  patchAgentDraft,
  publishAgentDraft,
  putAgentDraft,
  runAgentDraft,
  runAgentDraftStream,
  recordAgentJobRunnerHandoff
} from "./agentStudioPersistence";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import { RUNTIME_AGENT_RESOURCE_TYPE, type RuntimeAgentResourceBinding } from "../model/resourceBinding";

const binding: RuntimeAgentResourceBinding = {
  projectId: "demo-manufacturing-ops",
  resourceId: "runtime-agent:agent-1",
  resourceType: RUNTIME_AGENT_RESOURCE_TYPE
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubJsonFetch(body: unknown = { ok: true }): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function editorState(overrides: Partial<PersistedAgentEditorState> = {}): PersistedAgentEditorState {
  return {
    name: "CAD Agent",
    description: "Understands CAD drawings",
    model: "Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4",
    speechModel: "",
    temperature: 0.7,
    executionMode: "evidence_first",
    outputContract: null,
    instructions: "Use CAD evidence.",
    toolNames: ["agent.cad"],
    toolBindings: [],
    objectSetIds: [],
    variables: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    },
    publishSettings: {
      function: { enabled: false }
    },
    ...overrides
  };
}

describe("Agent Studio draft persistence", () => {
  it("persists a switched chat model with the explicit unselected speech model during autosave", async () => {
    const fetchMock = stubJsonFetch({ ok: true, draft: { agentId: "agent-1" } });

    await patchAgentDraft({
      agentId: "agent-1",
      binding,
      currentProject: null,
      state: editorState()
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as Record<string, unknown>;
    expect(body.model).toBe("Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4");
    expect(body.speechModel).toBe("");
  });

  it("preserves unselected and selected speech model values during manual save", async () => {
    const fetchMock = stubJsonFetch({ ok: true, draft: { agentId: "agent-1" } });

    await putAgentDraft({
      agentId: "agent-1",
      binding,
      currentProject: null,
      state: editorState()
    });
    await putAgentDraft({
      agentId: "agent-1",
      binding,
      currentProject: null,
      state: editorState({ speechModel: "cosyvoice-tts" })
    });

    const firstBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(firstBody.speechModel).toBe("");
    expect(secondBody.speechModel).toBe("cosyvoice-tts");
  });
});

describe("Agent Studio runtime diagnostics client", () => {
  it("sends conversation history as part of the single agent run contract", async () => {
    const fetchMock = stubJsonFetch({ ok: true });

    await runAgentDraft({
      agentId: "agent-1",
      binding,
      conversationId: "conversation-1",
      conversationHistory: [{ input: "List SGMAR parts", answer: "10 parts matched." }],
      input: "Show all of them",
      published: true
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as Record<string, unknown>;
    expect(body.conversationId).toBe("conversation-1");
    expect(body.conversationHistory).toEqual([
      { input: "List SGMAR parts", answer: "10 parts matched." }
    ]);
  });

  it("sends temporary debug application state without persisting it in the draft", async () => {
    const fetchMock = stubJsonFetch({ ok: true });

    await runAgentDraft({
      agentId: "agent-1",
      binding,
      input: "Summarize the selected port",
      published: false,
      variables: {
        "variable-region": "Singapore",
        "variable-port-calls": "ri.object-set.main.port-calls"
      }
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as Record<string, unknown>;
    expect(body.variables).toEqual({
      "variable-region": "Singapore",
      "variable-port-calls": "ri.object-set.main.port-calls"
    });
  });

  it("serializes official parameterInputs for Agent application state", async () => {
    const fetchMock = stubJsonFetch({ ok: true });

    await runAgentDraft({
      agentId: "agent-1",
      binding,
      input: "Summarize the selected region",
      published: true,
      parameterInputs: {
        "variable-region": { type: "string", value: "Singapore" }
      }
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as Record<string, unknown>;
    expect(body.parameterInputs).toEqual({
      "variable-region": { type: "string", value: "Singapore" }
    });
    expect(body.variables).toBeUndefined();
  });

  it("serializes temporary debug application state on the streamed preview path", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(
      'event: result\ndata: {"ok":true}\n\n',
      { headers: { "Content-Type": "text/event-stream" }, status: 200 }
    ));
    vi.stubGlobal("fetch", fetchMock);

    await runAgentDraftStream({
      agentId: "agent-1",
      binding,
      input: "Summarize the selected region",
      onProgress: vi.fn(),
      published: false,
      variables: { "variable-region": "Singapore" }
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as Record<string, unknown>;
    expect(body.variables).toEqual({ "variable-region": "Singapore" });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/test-run/stream?");
  });

  it("marks voice runs structurally and omits synthetic input text", async () => {
    const fetchMock = stubJsonFetch({ ok: true });

    await runAgentDraft({
      agentId: "agent-1",
      binding,
      interactionMode: "voice",
      contentParts: [{
        type: "input_audio",
        input_audio: { data: "dGVzdA==", format: "webm" }
      }],
      published: false
    });

    const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body)) as Record<string, unknown>;
    expect(body.interactionMode).toBe("voice");
    expect(body.contentParts).toEqual([{
      type: "input_audio",
      input_audio: { data: "dGVzdA==", format: "webm" }
    }]);
    expect(body).not.toHaveProperty("input");
  });

  it("publishes scoped agents with bound Notepad knowledge sources", async () => {
    const fetchMock = stubJsonFetch({ ok: true, kind: "agent_draft", generatedAt: "now", draft: { agentId: "agent-1" } });

    await publishAgentDraft({
      agentId: "agent-1",
      binding,
      publishSettings: {
        function: { enabled: false },
        knowledgeSources: [{
          sourceType: "notepad",
          sourceId: "notepad:demo-manufacturing-ops:notepad-1",
          title: "Acme Co. Support Guidelines",
          projectId: "demo-manufacturing-ops",
          resourceId: "notepad-1",
          resourceType: "runtime-notepad",
          content: "# Support Policy"
        }]
      }
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/publish?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({
        body: JSON.stringify({
          projectId: "demo-manufacturing-ops",
          resourceId: "runtime-agent:agent-1",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "demo-manufacturing-ops",
            resourceId: "runtime-agent:agent-1",
            resourceType: "runtime-agent"
          },
          publishSettings: {
            function: { enabled: false },
            knowledgeSources: [{
              sourceType: "notepad",
              sourceId: "notepad:demo-manufacturing-ops:notepad-1",
              title: "Acme Co. Support Guidelines",
              projectId: "demo-manufacturing-ops",
              resourceId: "notepad-1",
              resourceType: "runtime-notepad",
              content: "# Support Policy"
            }]
          }
        }),
        headers: expect.any(Headers),
        method: "POST"
      })
    );
  });

  it("loads the anonymous Agent Lite capability link through the authenticated scope", async () => {
    const fetchMock = stubJsonFetch({
      ok: true,
      kind: "agent_lite_access",
      generatedAt: "now",
      agentId: "agent-1",
      projectId: binding.projectId,
      resourceId: binding.resourceId,
      resourceType: binding.resourceType,
      accessToken: "falt_v1_token",
      liteUrl: "/foundry/?accessToken=falt_v1_token"
    });

    const response = await getAgentLiteAccess({ agentId: "agent-1", binding });

    expect(response.accessToken).toBe("falt_v1_token");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/lite-access?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("requests scoped agent job diagnostics", async () => {
    const fetchMock = stubJsonFetch({ ok: true, kind: "agent_jobs", generatedAt: "now", agentId: "agent-1", total: 0, jobs: [] });

    await listAgentJobs({ agentId: "agent-1", binding, limit: 7 });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/jobs?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&limit=7",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("requests scoped agent job detail refreshes", async () => {
    const fetchMock = stubJsonFetch({ ok: true, kind: "agent_job", generatedAt: "now", job: { jobId: "job-1" } });

    expect(agentJobDetailPath({ agentId: "agent-1", binding, jobId: "job-1" })).toBe(
      "/api/agents/agent-1/jobs/job-1?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent"
    );
    await getAgentJob({ agentId: "agent-1", binding, jobId: "job-1" });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/jobs/job-1?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("requests scoped agent job progress snapshots", async () => {
    const fetchMock = stubJsonFetch({ ok: true, kind: "agent_job_progress", generatedAt: "now", agentId: "agent-1", jobId: "job-1", status: "running" });

    expect(agentJobProgressPath({ agentId: "agent-1", binding, jobId: "job-1" })).toBe(
      "/api/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent"
    );
    await getAgentJobProgress({ agentId: "agent-1", binding, jobId: "job-1" });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("records scoped agent runner handoff evidence", async () => {
    const fetchMock = stubJsonFetch({ ok: true, kind: "agent_job", generatedAt: "now", job: { jobId: "job-1" } });

    expect(agentJobRunnerHandoffPath({ agentId: "agent-1", binding, jobId: "job-1" })).toBe(
      "/api/agents/agent-1/jobs/job-1/runner-handoff?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent"
    );
    await recordAgentJobRunnerHandoff({
      agentId: "agent-1",
      binding,
      jobId: "job-1",
      runnerHandoff: {
        source: "runner",
        executionPacket: {
          schema: "agent-studio.progress-action-execution.v1",
          intent: {
            transport: "http_get",
            targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops"
          }
        }
      }
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/jobs/job-1/runner-handoff?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({
        body: JSON.stringify({
          projectId: "demo-manufacturing-ops",
          resourceId: "runtime-agent:agent-1",
          resourceType: "runtime-agent",
          projectBinding: {
            projectId: "demo-manufacturing-ops",
            resourceId: "runtime-agent:agent-1",
            resourceType: "runtime-agent"
          },
          runnerHandoff: {
            source: "runner",
            executionPacket: {
              schema: "agent-studio.progress-action-execution.v1",
              intent: {
                transport: "http_get",
                targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops"
              }
            }
          }
        }),
        headers: expect.any(Headers),
        method: "POST"
      })
    );
  });

  it("builds scoped agent job progress stream paths", () => {
    expect(agentJobProgressStreamPath({
      afterEventId: "event-1",
      agentId: "agent-1",
      binding,
      jobId: "job-1",
      once: true
    })).toBe(
      "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&once=1&afterEventId=event-1"
    );
  });

  it("builds scoped Agent Studio job route anchors", () => {
    expect(agentJobRouteAnchor({ agentId: "agent-1", binding, jobId: "job-1" })).toBe(
      "?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1"
    );
    expect(agentJobRouteAnchor({ agentId: "agent-1", binding, jobId: "job-1", progress: true })).toBe(
      "?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    );
  });

  it("requests provider usage pressure and alert summaries", async () => {
    const fetchMock = stubJsonFetch({ ok: true });

    await getAgentProviderUsageSnapshot({ agentId: "agent-1", binding });
    await listAgentProviderUsageAlerts({ agentId: "agent-1", binding, limit: 3 });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/agents/agent-1/provider-usage?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/agents/agent-1/provider-usage/alerts?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&limit=3",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("builds scoped provider usage alert refresh paths", () => {
    expect(agentProviderUsageAlertsPath({ agentId: "agent-1", binding, limit: 50 })).toBe(
      "/api/agents/agent-1/provider-usage/alerts?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&limit=50"
    );
  });

  it("requests scoped dynamic-node queue diagnostics", async () => {
    const fetchMock = stubJsonFetch({ ok: true });

    await listAgentRuntimeDynamicNodeQueue({ binding, limit: 11 });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/runtime-dynamic-node-queue?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&limit=11",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
  });

  it("builds scoped dynamic-node queue diagnostic paths", () => {
    expect(agentRuntimeDynamicNodeQueuePath({ binding, limit: 200 })).toBe(
      "/api/agents/runtime-dynamic-node-queue?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&limit=200"
    );
    expect(agentRuntimeDynamicNodeArtifactBodyPath({ binding, queueItemId: "queue:item/1" })).toBe(
      "/api/agents/runtime-dynamic-node-queue/artifacts/queue%3Aitem%2F1?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent"
    );
    expect(agentRuntimeDynamicNodeArtifactBodyPath({
      artifactUri: "artifact://agent-runs/job-1/external.json",
      binding,
      queueItemId: "queue:item/1"
    })).toBe(
      "/api/agents/runtime-dynamic-node-queue/artifacts/queue%3Aitem%2F1?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&artifactUri=artifact%3A%2F%2Fagent-runs%2Fjob-1%2Fexternal.json"
    );
  });
});
