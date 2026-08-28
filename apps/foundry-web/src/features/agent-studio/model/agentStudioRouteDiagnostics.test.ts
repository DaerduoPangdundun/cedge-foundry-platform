import { describe, expect, it } from "vitest";
import {
  agentDiagnosticProgressActionExecutionRouteAnchor,
  type AgentStudioDiagnosticProgressActionExecutionPacket,
  agentDiagnosticProgressActionRunnerFollowUpPacket,
  agentDiagnosticProgressActionRunnerFollowUpRouteAnchor,
  type AgentStudioDiagnosticProgressActionRunnerFollowUpPacket,
  agentDiagnosticProgressActionRunnerResultRouteAnchor,
  type AgentStudioDiagnosticProgressActionRunnerResultPacket,
  agentDiagnosticStreamHandoffRouteAnchor,
  type AgentStudioDiagnosticStreamHandoffPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import { agentStudioRouteDiagnosticTargetFromUrl } from "./agentStudioRouteDiagnostics";

describe("agentStudioRouteDiagnosticTargetFromUrl", () => {
  it("parses scoped Agent Studio progress anchors", () => {
    expect(agentStudioRouteDiagnosticTargetFromUrl(
      "http://localhost:3000/foundry/?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      "demo"
    )).toEqual({
      agentId: "agent-1",
      binding: {
        projectId: "demo",
        resourceId: "runtime-agent:agent-1",
        resourceType: "runtime-agent"
      },
      diagnosticView: "progress",
      jobId: "job-1"
    });
  });

  it("parses job anchors by default", () => {
    expect(agentStudioRouteDiagnosticTargetFromUrl(
      "http://localhost:3000/foundry/?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1",
      "demo"
    )?.diagnosticView).toBe("job");
  });

  it("parses validated stream handoff packets as progress anchors", () => {
    const packet = {
      schema: "agent-studio.progress-stream-handoff.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      streamPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&afterEventId=event-5",
      routeAnchor: "?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress",
      cursor: "event-5",
      eventWindow: {
        count: "5",
        latestEventId: "event-5"
      }
    } satisfies AgentStudioDiagnosticStreamHandoffPacket;
    const params = new URLSearchParams({
      projectId: "demo",
      resourceId: "runtime-agent:agent-1",
      resourceType: "runtime-agent",
      section: "agentStudio",
      agentId: "agent-1",
      jobId: "job-1",
      diagnosticStreamHandoff: JSON.stringify(packet)
    });

    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toMatchObject({
      agentId: "agent-1",
      binding: {
        projectId: "demo",
        resourceId: "runtime-agent:agent-1",
        resourceType: "runtime-agent"
      },
      diagnosticView: "progress",
      jobId: "job-1",
      streamHandoffPacket: {
        cursor: "event-5",
        continueCursorPath: packet.continueCursorPath,
        focus: {
          id: "job-1",
          mode: "progress",
          source: "operator"
        },
        streamPath: packet.streamPath
      }
    });

    const routeAnchor = agentDiagnosticStreamHandoffRouteAnchor(packet);
    expect(routeAnchor).toBeDefined();
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/${routeAnchor}`, "demo")).toMatchObject({
      diagnosticView: "progress",
      jobId: "job-1",
      streamHandoffPacket: {
        continueCursorPath: packet.continueCursorPath,
        cursor: "event-5"
      }
    });
  });

  it("parses validated progress execution packets as progress anchors", () => {
    const packet = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      jobId: "job-1",
      eventWindow: {
        latestEventId: "event-5",
        snapshotRequired: true
      },
      intent: {
        actionId: "refresh_snapshot",
        focusId: "job-1",
        jobId: "job-1",
        reasons: ["snapshot_required", "refresh_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: {
        ok: true,
        reasons: []
      },
      routeAnchor: "?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    } satisfies AgentStudioDiagnosticProgressActionExecutionPacket;
    const routeAnchor = agentDiagnosticProgressActionExecutionRouteAnchor(packet);

    expect(routeAnchor).toBeDefined();
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/${routeAnchor}`, "demo")).toMatchObject({
      agentId: "agent-1",
      binding: {
        projectId: "demo",
        resourceId: "runtime-agent:agent-1",
        resourceType: "runtime-agent"
      },
      diagnosticView: "progress",
      jobId: "job-1",
      progressExecutionPacket: {
        intent: {
          actionId: "refresh_snapshot",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
        },
        preflight: {
          ok: true,
          reasons: []
        }
      }
    });
  });

  it("parses validated progress runner result packets as progress anchors", () => {
    const executionPacket = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: { latestEventId: "event-5" },
      intent: {
        actionId: "refresh_snapshot",
        focusId: "job-1",
        reasons: ["refresh_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: { ok: true, reasons: [] },
      routeAnchor: "?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    } satisfies AgentStudioDiagnosticProgressActionExecutionPacket;
    const resultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket,
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
        },
        runnable: true
      },
      outcome: {
        status: "completed",
        planKind: "http_request",
        statusCode: 200
      }
    } satisfies AgentStudioDiagnosticProgressActionRunnerResultPacket;
    const routeAnchor = agentDiagnosticProgressActionRunnerResultRouteAnchor(resultPacket);

    expect(routeAnchor).toBeDefined();
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/${routeAnchor}`, "demo")).toMatchObject({
      diagnosticView: "progress",
      jobId: "job-1",
      progressExecutionPacket: {
        intent: {
          actionId: "refresh_snapshot"
        }
      },
      progressRunnerResultPacket: {
        outcome: {
          status: "completed",
          planKind: "http_request",
          statusCode: 200
        }
      }
    });
  });

  it("parses validated progress runner follow-up packets as progress anchors", () => {
    const executionPacket = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-1"
      },
      eventWindow: { latestEventId: "event-5" },
      intent: {
        actionId: "refresh_snapshot",
        focusId: "job-1",
        reasons: ["refresh_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: { ok: true, reasons: [] },
      routeAnchor: "?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1&diagnosticView=progress"
    } satisfies AgentStudioDiagnosticProgressActionExecutionPacket;
    const resultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket,
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=demo"
        },
        runnable: true
      },
      outcome: {
        status: "completed",
        planKind: "http_request",
        statusCode: 200
      }
    } satisfies AgentStudioDiagnosticProgressActionRunnerResultPacket;
    const followUpPacket = agentDiagnosticProgressActionRunnerFollowUpPacket(resultPacket);
    const routeAnchor = agentDiagnosticProgressActionRunnerFollowUpRouteAnchor(followUpPacket);

    expect(routeAnchor).toBeDefined();
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/${routeAnchor}`, "demo")).toMatchObject({
      diagnosticView: "progress",
      jobId: "job-1",
      progressExecutionPacket: {
        intent: {
          actionId: "refresh_snapshot"
        }
      },
      progressRunnerFollowUpPacket: {
        schema: "agent-studio.progress-action-runner-follow-up.v1",
        followUp: {
          action: "refresh_snapshot",
          transport: "http_get"
        }
      },
      progressRunnerResultPacket: {
        outcome: {
          status: "completed",
          planKind: "http_request"
        }
      }
    });
  });

  it("rejects invalid or mismatched stream handoff packets", () => {
    const basePacket = {
      schema: "agent-studio.progress-stream-handoff.v1",
      focus: {
        id: "job-2",
        mode: "progress",
        source: "operator",
        title: "Progress job-2"
      },
      streamPath: "/api/agents/agent-1/jobs/job-2/progress/stream?projectId=demo",
      continueCursorPath: "/api/agents/agent-1/jobs/job-2/progress/stream?projectId=demo&afterEventId=event-5",
      cursor: "event-5",
      eventWindow: { latestEventId: "event-5" }
    };
    const params = new URLSearchParams({
      projectId: "demo",
      resourceId: "runtime-agent:agent-1",
      resourceType: "runtime-agent",
      section: "agentStudio",
      agentId: "agent-1",
      jobId: "job-1",
      diagnosticStreamHandoff: JSON.stringify(basePacket)
    });
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();

    params.set("diagnosticStreamHandoff", JSON.stringify({
      ...basePacket,
      focus: { ...basePacket.focus, id: "job-1" },
      continueCursorPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-4"
    }));
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();
  });

  it("rejects invalid or mismatched progress execution packets", () => {
    const basePacket = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-2",
        mode: "progress",
        source: "operator",
        title: "Progress job-2"
      },
      eventWindow: { latestEventId: "event-5" },
      intent: {
        actionId: "refresh_snapshot",
        focusId: "job-2",
        reasons: ["refresh_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-2/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: { ok: true, reasons: [] }
    };
    const params = new URLSearchParams({
      projectId: "demo",
      resourceId: "runtime-agent:agent-1",
      resourceType: "runtime-agent",
      section: "agentStudio",
      agentId: "agent-1",
      jobId: "job-1",
      diagnosticProgressExecution: JSON.stringify(basePacket)
    });
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();

    params.set("diagnosticProgressExecution", JSON.stringify({
      ...basePacket,
      focus: { ...basePacket.focus, id: "job-1" },
      intent: { ...basePacket.intent, actionId: "continue_stream" }
    }));
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();
  });

  it("rejects invalid or mismatched progress runner result packets", () => {
    const basePacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket: {
          schema: "agent-studio.progress-action-execution.v1",
          focus: {
            id: "job-2",
            mode: "progress",
            source: "operator",
            title: "Progress job-2"
          },
          eventWindow: {},
          intent: {
            actionId: "refresh_snapshot",
            focusId: "job-2",
            reasons: ["refresh_available"],
            runnable: true,
            targetPath: "/api/agents/agent-1/jobs/job-2/progress?projectId=demo",
            transport: "http_get"
          },
          preflight: { ok: true, reasons: [] }
        },
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: "/api/agents/agent-1/jobs/job-2/progress?projectId=demo"
        },
        runnable: true
      },
      outcome: { status: "pending", planKind: "http_request" }
    };
    const params = new URLSearchParams({
      projectId: "demo",
      resourceId: "runtime-agent:agent-1",
      resourceType: "runtime-agent",
      section: "agentStudio",
      agentId: "agent-1",
      jobId: "job-1",
      diagnosticProgressRunnerResult: JSON.stringify(basePacket)
    });
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();

    params.set("diagnosticProgressRunnerResult", JSON.stringify({
      ...basePacket,
      auditPacket: {
        ...basePacket.auditPacket,
        executionPacket: {
          ...basePacket.auditPacket.executionPacket,
          focus: { ...basePacket.auditPacket.executionPacket.focus, id: "job-1" }
        }
      },
      outcome: { status: "completed", planKind: "blocked" }
    }));
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();
  });

  it("rejects invalid or mismatched progress runner follow-up packets", () => {
    const resultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket: {
          schema: "agent-studio.progress-action-execution.v1",
          focus: {
            id: "job-2",
            mode: "progress",
            source: "operator",
            title: "Progress job-2"
          },
          eventWindow: {},
          intent: {
            actionId: "refresh_snapshot",
            focusId: "job-2",
            reasons: ["refresh_available"],
            runnable: true,
            targetPath: "/api/agents/agent-1/jobs/job-2/progress?projectId=demo",
            transport: "http_get"
          },
          preflight: { ok: true, reasons: [] }
        },
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: "/api/agents/agent-1/jobs/job-2/progress?projectId=demo"
        },
        runnable: true
      },
      outcome: { status: "pending", planKind: "http_request" }
    } satisfies AgentStudioDiagnosticProgressActionRunnerResultPacket;
    const params = new URLSearchParams({
      projectId: "demo",
      resourceId: "runtime-agent:agent-1",
      resourceType: "runtime-agent",
      section: "agentStudio",
      agentId: "agent-1",
      jobId: "job-1",
      diagnosticProgressRunnerFollowUp: JSON.stringify(agentDiagnosticProgressActionRunnerFollowUpPacket(resultPacket))
    });
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();

    const followUpPacket = agentDiagnosticProgressActionRunnerFollowUpPacket({
      ...resultPacket,
      auditPacket: {
        ...resultPacket.auditPacket,
        executionPacket: {
          ...resultPacket.auditPacket.executionPacket,
          focus: { ...resultPacket.auditPacket.executionPacket.focus, id: "job-1" }
        }
      }
    });
    params.set("diagnosticProgressRunnerFollowUp", JSON.stringify({
      ...followUpPacket,
      followUp: {
        ...followUpPacket.followUp,
        targetPath: "/api/agents/agent-1/jobs/job-1/progress?projectId=other"
      }
    }));
    expect(agentStudioRouteDiagnosticTargetFromUrl(`http://localhost:3000/foundry/?${params}`, "demo")).toBeNull();
  });

  it("rejects anchors outside the current project or runtime-agent scope", () => {
    expect(agentStudioRouteDiagnosticTargetFromUrl(
      "http://localhost:3000/foundry/?projectId=other&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&section=agentStudio&agentId=agent-1&jobId=job-1",
      "demo"
    )).toBeNull();
    expect(agentStudioRouteDiagnosticTargetFromUrl(
      "http://localhost:3000/foundry/?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-1",
      "demo"
    )).toBeNull();
  });
});
