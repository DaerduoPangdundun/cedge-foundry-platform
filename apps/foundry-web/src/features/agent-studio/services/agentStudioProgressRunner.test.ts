import { afterEach, describe, expect, it, vi } from "vitest";
import {
  agentDiagnosticProgressActionExecutionPacket,
  agentDiagnosticProgressActionRunnerAuditPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import { RUNTIME_AGENT_RESOURCE_TYPE, type RuntimeAgentResourceBinding } from "../model/resourceBinding";
import { executeAgentProgressRunnerHandoff } from "./agentStudioProgressRunner";

const binding: RuntimeAgentResourceBinding = {
  projectId: "demo-manufacturing-ops",
  resourceId: "runtime-agent:agent-1",
  resourceType: RUNTIME_AGENT_RESOURCE_TYPE
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Agent Studio progress runner", () => {
  it("records audit evidence before executing an audited HTTP progress request", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        kind: "agent_job_progress",
        cursor: { lastEventId: "event-10" }
      }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    const auditPacket = httpAuditPacket();

    const result = await executeAgentProgressRunnerHandoff({
      agentId: "agent-1",
      auditPacket,
      binding,
      jobId: "job-1"
    });

    expect(result.status).toBe("recorded");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/v1/agents/agent-1/jobs/job-1/runner-handoff?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({ method: "POST" })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/v1/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops",
      expect.objectContaining({ method: "GET" })
    );
    const auditBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(auditBody.runnerHandoff.auditPacket).toEqual(auditPacket);
    expect(auditBody.runnerHandoff.resultPacket).toBeUndefined();
    const resultBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body));
    expect(resultBody.runnerHandoff.resultPacket.outcome).toEqual({
      status: "completed",
      planKind: "http_request",
      eventId: "event-10",
      statusCode: 200
    });
    expect(resultBody.runnerHandoff.followUpPacket.followUp).toMatchObject({
      action: "refresh_snapshot",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops",
      transport: "http_get"
    });
  });

  it("records completed results for audited SSE progress subscriptions", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    const auditPacket = sseAuditPacket();
    let openedSource: FakeEventSource | undefined;
    const resultPromise = executeAgentProgressRunnerHandoff({
      agentId: "agent-1",
      auditPacket,
      binding,
      eventSourceFactory: (targetPath) => {
        openedSource = new FakeEventSource(targetPath);
        return openedSource as unknown as EventSource;
      },
      jobId: "job-1"
    });

    await vi.waitFor(() => {
      expect(openedSource?.targetPath).toBe("/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo-manufacturing-ops&afterEventId=event-9");
    });
    openedSource!.emitMessage({
      cursor: { lastEventId: "event-10" }
    }, "event-10");
    const result = await resultPromise;

    expect(result.status).toBe("recorded");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(openedSource?.closed).toBe(true);
    const auditBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(auditBody.runnerHandoff.auditPacket).toEqual(auditPacket);
    const resultBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(resultBody.runnerHandoff.resultPacket.outcome).toEqual({
      status: "completed",
      planKind: "sse_subscribe",
      eventId: "event-10"
    });
    expect(resultBody.runnerHandoff.followUpPacket.followUp).toMatchObject({
      action: "continue_stream",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo-manufacturing-ops&afterEventId=event-10",
      transport: "sse_subscribe"
    });
  });

  it("records SSE subscription failures without leaving the stream open", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    const auditPacket = sseAuditPacket();
    let openedSource: FakeEventSource | undefined;
    const resultPromise = executeAgentProgressRunnerHandoff({
      agentId: "agent-1",
      auditPacket,
      binding,
      eventSourceFactory: (targetPath) => {
        openedSource = new FakeEventSource(targetPath);
        return openedSource as unknown as EventSource;
      },
      jobId: "job-1"
    });
    await vi.waitFor(() => expect(openedSource).toBeDefined());
    openedSource!.emitError();
    const result = await resultPromise;

    expect(result.status).toBe("recorded");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(openedSource?.closed).toBe(true);
    const resultBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(resultBody.runnerHandoff.resultPacket.outcome).toEqual({
      status: "failed",
      planKind: "sse_subscribe",
      error: "sse_error"
    });
    expect(resultBody.runnerHandoff.followUpPacket.followUp).toMatchObject({
      action: "retry_execution",
      transport: "sse_subscribe"
    });
  });

  it("records completed results for audited route navigation", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    const routeNavigator = vi.fn();
    const auditPacket = routeAuditPacket();

    const result = await executeAgentProgressRunnerHandoff({
      agentId: "agent-1",
      auditPacket,
      binding,
      jobId: "job-1",
      routeNavigator
    });

    expect(result.status).toBe("recorded");
    expect(routeNavigator).toHaveBeenCalledWith(expect.stringContaining("?projectId=demo-manufacturing-ops&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"));
    expect(routeNavigator).toHaveBeenCalledWith(expect.stringContaining("diagnosticProgressExecution="));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const resultBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(resultBody.runnerHandoff.resultPacket.outcome).toMatchObject({
      status: "completed",
      planKind: "route_navigation",
      routeAnchor: expect.stringContaining("?projectId=demo-manufacturing-ops&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress")
    });
    expect(resultBody.runnerHandoff.resultPacket.outcome.routeAnchor).toContain("diagnosticProgressExecution=");
    expect(resultBody.runnerHandoff.followUpPacket.followUp).toMatchObject({
      action: "open_route",
      routeAnchor: expect.stringContaining("?projectId=demo-manufacturing-ops&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"),
      transport: "route"
    });
  });

  it("records failed results when audited route navigation fails", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, kind: "agent_job", job: { jobId: "job-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    const auditPacket = routeAuditPacket();

    const result = await executeAgentProgressRunnerHandoff({
      agentId: "agent-1",
      auditPacket,
      binding,
      jobId: "job-1",
      routeNavigator: () => {
        throw new Error("route rejected");
      }
    });

    expect(result.status).toBe("recorded");
    const resultBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(resultBody.runnerHandoff.resultPacket.outcome).toEqual({
      status: "failed",
      planKind: "route_navigation",
      error: "route rejected"
    });
    expect(resultBody.runnerHandoff.followUpPacket.followUp).toMatchObject({
      action: "retry_execution",
      transport: "route"
    });
  });

  it("does not record or execute invalid audit packets", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await executeAgentProgressRunnerHandoff({
      agentId: "agent-1",
      auditPacket: { schema: "agent-studio.progress-action-runner-audit.v0" },
      binding,
      jobId: "job-1"
    });

    expect(result).toEqual({
      status: "invalid_audit",
      reasons: ["invalid_schema", "invalid_execution_packet", "invalid_plan"]
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function httpAuditPacket() {
  const executionPacket = agentDiagnosticProgressActionExecutionPacket({
    schema: "agent-studio.progress-actions.v1",
    focus: {
      id: "job-1",
      mode: "progress",
      source: "operator",
      title: "Progress job-1"
    },
    jobId: "job-1",
    eventWindow: {},
    actions: [{
      id: "refresh_snapshot",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo-manufacturing-ops",
      transport: "http_get"
    }]
  });
  expect(executionPacket).toBeDefined();
  return agentDiagnosticProgressActionRunnerAuditPacket(executionPacket!);
}

function sseAuditPacket() {
  const executionPacket = agentDiagnosticProgressActionExecutionPacket({
    schema: "agent-studio.progress-actions.v1",
    focus: {
      id: "job-1",
      mode: "progress",
      source: "operator",
      title: "Progress job-1"
    },
    jobId: "job-1",
    eventWindow: {},
    actions: [{
      cursor: "event-9",
      id: "continue_stream",
      targetPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo-manufacturing-ops&afterEventId=event-9",
      transport: "sse_subscribe"
    }]
  });
  expect(executionPacket).toBeDefined();
  return agentDiagnosticProgressActionRunnerAuditPacket(executionPacket!);
}

function routeAuditPacket() {
  const executionPacket = agentDiagnosticProgressActionExecutionPacket({
    schema: "agent-studio.progress-actions.v1",
    focus: {
      id: "job-1",
      mode: "progress",
      source: "operator",
      title: "Progress job-1"
    },
    jobId: "job-1",
    eventWindow: {},
    actions: [{
      id: "open_route",
      targetPath: "?projectId=demo-manufacturing-ops&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      transport: "route"
    }]
  });
  expect(executionPacket).toBeDefined();
  return agentDiagnosticProgressActionRunnerAuditPacket(executionPacket!);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status
  });
}

class FakeEventSource {
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  closed = false;

  constructor(readonly targetPath: string) {}

  close() {
    this.closed = true;
  }

  emitError() {
    this.onerror?.({} as Event);
  }

  emitMessage(body: unknown, lastEventId = "") {
    this.onmessage?.({
      data: JSON.stringify(body),
      lastEventId
    } as MessageEvent<string>);
  }
}
