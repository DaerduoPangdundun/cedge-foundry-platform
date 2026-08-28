// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { Selection } from "../../shared/types";
import { InspectorPane } from "./InspectorPane";
import {
  inspectorAgentStreamIntent,
  inspectorAgentStreamPathWithCursor,
  inspectorAgentStreamRetryPlan
} from "./inspectorAgentStream";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; loading?: boolean; minimal?: boolean }) {
    const { icon: _icon, loading: _loading, minimal: _minimal, ...buttonProps } = props;
    return <button {...buttonProps} />;
  }
  function Divider() {
    return <hr />;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Tag({ children }: HTMLAttributes<HTMLSpanElement> & { children?: ReactNode; icon?: string; minimal?: boolean }) {
    return <span>{children}</span>;
  }
  return { Button, Divider, Icon, Tag };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderInspector(
  selection: NonNullable<Selection>,
  onSelect: (selection: Selection) => void = () => undefined
): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <InspectorPane
          businessCapabilities={[]}
          onClose={() => undefined}
          onSelect={onSelect}
          selectedRows={[{ label: "Identifier", value: selection.id }]}
          selection={selection}
        />
      </I18nProvider>
    );
  });

  return container;
}

describe("InspectorPane agent diagnostics", () => {
  it("builds deterministic progress stream subscription intents", () => {
    expect(inspectorAgentStreamIntent({
      activeSubscriptionPath: null,
      latestEventId: "event-4",
      subscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo#tail"
    })).toEqual({
      kind: "start",
      connectionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-4#tail",
      cursor: "event-4",
      subscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo#tail"
    });
    expect(inspectorAgentStreamIntent({
      activeSubscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo",
      latestEventId: "event-4",
      subscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    })).toEqual({
      kind: "stop",
      subscriptionPath: "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo"
    });
    expect(inspectorAgentStreamPathWithCursor(
      "/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-3",
      "event-4"
    )).toBe("/api/agents/agent-1/jobs/job-1/progress/stream?projectId=demo&afterEventId=event-3");
    expect(inspectorAgentStreamRetryPlan(0)).toEqual({ canRetry: true, delayMs: 750, nextRetryCount: 1 });
    expect(inspectorAgentStreamRetryPlan(3)).toEqual({ canRetry: false, delayMs: 0, nextRetryCount: 3 });
  });

  it("renders provider usage alert evidence from the selected payload", () => {
    const container = renderInspector({
      type: "agentProviderUsageAlert",
      id: "alert-provider-1",
      payload: {
        alertId: "alert-provider-1",
        agentId: "agent-1",
        reason: "tokens_per_minute",
        usageRatio: 1.21,
        used: 121,
        limit: 100,
        provider: "openai",
        model: "gpt-5",
        resetAt: "2026-06-16T00:05:00.000Z"
      }
    });

    expect(container.textContent).toContain("Provider usage alert");
    expect(container.textContent).toContain("tokens_per_minute");
    expect(container.textContent).toContain("121%");
    expect(container.textContent).toContain("openai");
    expect(container.textContent).toContain("gpt-5");
    expect(container.textContent).toContain("Selection anchored to alert-provider-1");
    expect(container.textContent).toContain("Copy evidence ID");
    expect(container.textContent).not.toContain("Related capabilities");
  });

  it("refreshes provider usage alerts from the scoped alerts path", async () => {
    const onSelect = vi.fn();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      kind: "agent_provider_usage_alerts",
      generatedAt: "2026-06-16T00:08:00.000Z",
      agentId: "agent-1",
      total: 1,
      alerts: [
        {
          alertId: "alert-provider-1",
          agentId: "agent-1",
          reason: "tokens_per_minute",
          usageRatio: 1.37,
          used: 137,
          limit: 100,
          provider: "openai",
          model: "gpt-5.1",
          resetAt: "2026-06-16T00:09:00.000Z"
        }
      ]
    }), {
      headers: { "Content-Type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);
    const container = renderInspector({
      type: "agentProviderUsageAlert",
      id: "alert-provider-1",
      payload: {
        alertId: "alert-provider-1",
        agentId: "agent-1",
        reason: "tokens_per_minute",
        usageRatio: 1.21,
        provider: "openai",
        model: "gpt-5",
        diagnosticProviderAlertRefreshPath: "/api/agents/agent-1/provider-usage/alerts?projectId=demo&limit=50"
      }
    }, onSelect);

    const refreshButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Refresh alert"));
    await act(async () => refreshButton?.click());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/provider-usage/alerts?projectId=demo&limit=50",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentProviderUsageAlert",
      id: "alert-provider-1",
      displayId: "alert-provider-1",
      payload: expect.objectContaining({
        alertId: "alert-provider-1",
        usageRatio: 1.37,
        model: "gpt-5.1",
        diagnosticProviderAlertRefreshPath: "/api/agents/agent-1/provider-usage/alerts?projectId=demo&limit=50",
        diagnosticProviderAlertRefreshedAt: "2026-06-16T00:08:00.000Z"
      })
    });
  });

  it("renders terminal dynamic-node evidence actions for owning jobs and artifacts", () => {
    const onSelect = vi.fn();
    const container = renderInspector({
      type: "agentRuntimeDynamicNodeTerminalEvidence",
      id: "queue-terminal-1",
      payload: {
        queueItemId: "queue-terminal-1",
        ownerJobId: "job-runtime-continuation-1",
        nodeId: "node-tool-batch-1",
        kind: "tool_batch",
        status: "failed",
        reason: "tool_timeout",
        storage: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
        diagnosticArtifactBodyPath: "/api/agents/runtime-dynamic-node-queue/artifacts/queue-terminal-1?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
        diagnosticRefreshPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1?projectId=demo",
        updatedAt: "2026-06-16T00:04:00.000Z"
      }
    }, onSelect);

    expect(container.textContent).toContain("Terminal dynamic-node evidence");
    expect(container.textContent).toContain("failed");
    expect(container.textContent).toContain("job-runtime-continuation-1");
    expect(container.textContent).toContain("node-tool-batch-1");
    expect(container.textContent).toContain("artifact://agent-runs/job-runtime-continuation-1/terminal.json");
    expect(container.textContent).toContain("Select owning job");
    expect(container.textContent).toContain("Select artifact");
    expect(container.textContent).toContain("Refresh evidence");

    const ownerJobButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Select owning job"));
    act(() => ownerJobButton?.click());
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      displayId: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        sourceQueueItemId: "queue-terminal-1",
        sourceSelectionType: "agentRuntimeDynamicNodeTerminalEvidence"
      }
    });

    const artifactButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Select artifact"));
    act(() => artifactButton?.click());
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentRuntimeDynamicNodeArtifact",
      id: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
      displayId: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
      payload: {
        artifactUri: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
        artifactBody: expect.objectContaining({
          queueItemId: "queue-terminal-1",
          reason: "tool_timeout",
          status: "failed"
        }),
        artifactBodyKind: "runtime_dynamic_node_terminal_evidence",
        diagnosticArtifactBodyPath: "/api/agents/runtime-dynamic-node-queue/artifacts/queue-terminal-1?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
        diagnosticRefreshPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1?projectId=demo",
        ownerJobId: "job-runtime-continuation-1",
        queueItemId: "queue-terminal-1",
        nodeId: "node-tool-batch-1",
        sourceSelectionType: "agentRuntimeDynamicNodeTerminalEvidence"
      }
    });
  });

  it("copies terminal artifact URIs and refreshes selected artifact bodies", async () => {
    const onSelect = vi.fn();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      kind: "agent_runtime_dynamic_node_artifact_body",
      queueItemId: "queue-terminal-1",
      source: "terminal_evidence",
      artifactBody: {
        queueItemId: "queue-terminal-1",
        ownerJobId: "job-runtime-continuation-1",
        nodeId: "node-tool-batch-1",
        kind: "tool_batch",
        status: "completed",
        reason: "worker_consumable",
        storage: "platform_agent_runtime_dynamic_nodes",
        updatedAt: "2026-06-16T00:09:00.000Z"
      }
    }), {
      headers: { "Content-Type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const container = renderInspector({
      type: "agentRuntimeDynamicNodeArtifact",
      id: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
      payload: {
        artifactUri: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
        artifactBody: {
          queueItemId: "queue-terminal-1",
          reason: "tool_timeout",
          status: "failed"
        },
        artifactBodyKind: "runtime_dynamic_node_terminal_evidence",
        diagnosticArtifactBodyPath: "/api/agents/runtime-dynamic-node-queue/artifacts/queue-terminal-1?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
        ownerJobId: "job-runtime-continuation-1",
        queueItemId: "queue-terminal-1",
        nodeId: "node-tool-batch-1"
      }
    }, onSelect);

    expect(container.textContent).toContain("Terminal artifact");
    expect(container.textContent).toContain("Artifact URI");
    expect(container.textContent).toContain("Artifact body");
    expect(container.textContent).toContain("runtime_dynamic_node_terminal_evidence");
    expect(container.textContent).toContain("tool_timeout");
    expect(container.textContent).toContain("job-runtime-continuation-1");

    const copyButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy artifact URI"));
    act(() => copyButton?.click());

    expect(writeText).toHaveBeenCalledWith("artifact://agent-runs/job-runtime-continuation-1/terminal.json");
    expect(container.textContent).toContain("Copied");
    expect(container.textContent).toContain("Refresh artifact body");

    const refreshButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Refresh artifact body"));
    await act(async () => refreshButton?.click());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/runtime-dynamic-node-queue/artifacts/queue-terminal-1?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentRuntimeDynamicNodeArtifact",
      id: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
      displayId: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
      payload: expect.objectContaining({
        artifactUri: "artifact://agent-runs/job-runtime-continuation-1/terminal.json",
        artifactBody: expect.objectContaining({
          queueItemId: "queue-terminal-1",
          status: "completed",
          reason: "worker_consumable"
        }),
        diagnosticArtifactBodyPath: "/api/agents/runtime-dynamic-node-queue/artifacts/queue-terminal-1?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent",
        diagnosticArtifactBodyRefreshedAt: expect.any(String)
      })
    });
  });

  it("refreshes reference-only artifact bodies from scoped artifact refs", async () => {
    const onSelect = vi.fn();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      kind: "agent_runtime_dynamic_node_artifact_body",
      queueItemId: "queue-ref-1",
      source: "artifact_ref",
      bodyKind: "artifact_ref",
      artifactRef: {
        artifactUri: "artifact://agent-runs/job-runtime-continuation-1/external.json",
        queueItemId: "queue-ref-1",
        projectId: "demo",
        resourceId: "runtime-agent:agent-1",
        resourceType: "runtime-agent"
      }
    }), {
      headers: { "Content-Type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);
    const container = renderInspector({
      type: "agentRuntimeDynamicNodeArtifact",
      id: "artifact://agent-runs/job-runtime-continuation-1/external.json",
      payload: {
        artifactUri: "artifact://agent-runs/job-runtime-continuation-1/external.json",
        artifactBodyKind: "artifact_ref",
        diagnosticArtifactBodyPath: "/api/agents/runtime-dynamic-node-queue/artifacts/queue-ref-1?projectId=demo&resourceId=runtime-agent%3Aagent-1&resourceType=runtime-agent&artifactUri=artifact%3A%2F%2Fagent-runs%2Fjob-runtime-continuation-1%2Fexternal.json",
        queueItemId: "queue-ref-1"
      }
    }, onSelect);

    const refreshButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Refresh artifact body"));
    await act(async () => refreshButton?.click());

    expect(onSelect).toHaveBeenCalledWith({
      type: "agentRuntimeDynamicNodeArtifact",
      id: "artifact://agent-runs/job-runtime-continuation-1/external.json",
      displayId: "artifact://agent-runs/job-runtime-continuation-1/external.json",
      payload: expect.objectContaining({
        artifactBody: expect.objectContaining({
          artifactUri: "artifact://agent-runs/job-runtime-continuation-1/external.json",
          queueItemId: "queue-ref-1"
        }),
        artifactBodyKind: "artifact_ref",
        diagnosticArtifactBodyRefreshedAt: expect.any(String)
      })
    });
  });

  it("refreshes diagnostic evidence from its scoped backend path", async () => {
    const onSelect = vi.fn();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      kind: "agent_job",
      generatedAt: "2026-06-16T00:06:00.000Z",
      job: {
        jobId: "job-runtime-continuation-1",
        agentId: "agent-1",
        jobType: "agent_run",
        status: "running",
        progress: { stage: "dispatching" }
      }
    }), {
      headers: { "Content-Type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);

    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "queued",
        diagnosticRefreshPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1?projectId=demo",
        diagnosticProgressPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        diagnosticProgressStreamPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?once=1&projectId=demo"
      }
    }, onSelect);

    const refreshButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Refresh evidence"));
    await act(async () => refreshButton?.click());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/jobs/job-runtime-continuation-1?projectId=demo",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      displayId: "job-runtime-continuation-1",
      payload: expect.objectContaining({
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        diagnosticRefreshPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1?projectId=demo",
        diagnosticRefreshKind: "agentJob",
        diagnosticRefreshedAt: "2026-06-16T00:06:00.000Z"
      })
    });
  });

  it("opens and copies diagnostic route anchors", () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    window.history.replaceState(null, "", "/foundry/?section=overview");
    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticJobRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1",
        diagnosticProgressRouteAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress"
      }
    });

    const copyJobRoute = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy job anchor"));
    act(() => copyJobRoute?.click());

    expect(writeText).toHaveBeenCalledWith(
      "http://localhost:3000/foundry/?section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1"
    );
    expect(container.textContent).toContain("Copied");

    const openProgressRoute = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Open progress anchor"));
    act(() => openProgressRoute?.click());

    expect(window.location.search).toBe("?section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress");
    expect(window.history.state).toMatchObject({ foundryProjectId: "demo" });
  });

  it("shows and copies routed runner execution handoffs", () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    window.history.replaceState(null, "", "/foundry/?section=overview");
    const executionPacket = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-runtime-continuation-1",
        mode: "progress",
        source: "route",
        title: "Progress job-runtime-continuation-1"
      },
      jobId: "job-runtime-continuation-1",
      eventWindow: { latestEventId: "event-4" },
      intent: {
        actionId: "continue_stream",
        cursor: "event-4",
        focusId: "job-runtime-continuation-1",
        jobId: "job-runtime-continuation-1",
        reasons: ["stream_available", "route_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4&handoff=inspector",
        transport: "sse_subscribe"
      },
      preflight: {
        ok: true,
        reasons: []
      },
      routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress&handoff=inspector"
    };
    const runnerResultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket,
        plan: {
          kind: "sse_subscribe",
          cursor: "event-4",
          targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4&handoff=inspector"
        },
        runnable: true
      },
      outcome: {
        status: "completed",
        planKind: "sse_subscribe",
        eventId: "event-5"
      }
    };
    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressExecutionPacket: executionPacket,
        diagnosticProgressRunnerResultPacket: runnerResultPacket
      }
    });

    expect(container.textContent).toContain("Runner intent");
    expect(container.textContent).toContain("sse_subscribe: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4&handoff=inspector");
    expect(container.textContent).toContain("Runner preflight");
    expect(container.textContent).toContain("ok");
    expect(container.textContent).toContain("Runner plan");
    expect(container.textContent).toContain("sse_subscribe");
    expect(container.textContent).toContain("Runner result");
    expect(container.textContent).toContain("completed: sse_subscribe");
    expect(container.textContent).toContain("eventId=event-5");
    expect(container.textContent).toContain("Runner follow-up");
    expect(container.textContent).toContain("continue_stream: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-5&handoff=inspector");
    expect(container.textContent).toContain("Copy runner execution");
    expect(container.textContent).toContain("Copy runner audit");
    expect(container.textContent).toContain("Copy runner result template");
    expect(container.textContent).toContain("Copy runner result route");
    expect(container.textContent).toContain("Copy runner execution route");

    const copyExecution = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner execution"));
    act(() => copyExecution?.click());

    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-action-execution.v1\""));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("handoff=inspector"));

    const copyAudit = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner audit"));
    act(() => copyAudit?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-action-runner-audit.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"plan\""));

    const copyResult = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner result template"));
    act(() => copyResult?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-action-runner-result.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"outcome\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"completed\""));

    const copyResultRoute = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner result route"));
    act(() => copyResultRoute?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("diagnosticProgressRunnerResult="));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("handoff=inspector"));

    const copyFollowUp = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner follow-up"));
    act(() => copyFollowUp?.click());

    expect(writeText).toHaveBeenLastCalledWith("/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-5&handoff=inspector");

    const copyExecutionRoute = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner execution route"));
    act(() => copyExecutionRoute?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("diagnosticProgressExecution="));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("handoff=inspector"));
  });

  it("restores runner evidence from backend progress handoff packets", () => {
    const executionPacket = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-runtime-continuation-1",
        mode: "progress",
        source: "operator",
        title: "Progress job-runtime-continuation-1"
      },
      eventWindow: { latestEventId: "event-2" },
      intent: {
        actionId: "refresh_snapshot",
        focusId: "job-runtime-continuation-1",
        reasons: ["refresh_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: { ok: true, reasons: [] }
    };
    const resultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket,
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo"
        },
        runnable: true
      },
      outcome: {
        status: "completed",
        planKind: "http_request",
        statusCode: 200
      }
    };
    const followUpPacket = {
      schema: "agent-studio.progress-action-runner-follow-up.v1",
      resultPacket,
      followUp: {
        action: "refresh_snapshot",
        reason: "completed_http_request",
        targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        transport: "http_get"
      }
    };
    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        progress: {
          runnerHandoff: {
            source: "runner",
            updatedAt: "2026-06-16T00:00:00.000Z",
            executionPacket,
            resultPacket,
            followUpPacket
          }
        }
      }
    });

    expect(container.textContent).toContain("Runner intent");
    expect(container.textContent).toContain("http_get: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
    expect(container.textContent).toContain("Runner result");
    expect(container.textContent).toContain("completed: http_request");
    expect(container.textContent).toContain("statusCode=200");
    expect(container.textContent).toContain("Runner follow-up");
    expect(container.textContent).toContain("refresh_snapshot: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
  });

  it("refreshes diagnostic progress snapshots from the scoped progress path", async () => {
    const onSelect = vi.fn();
    const executionPacket = {
      schema: "agent-studio.progress-action-execution.v1",
      focus: {
        id: "job-runtime-continuation-1",
        mode: "progress",
        source: "route",
        title: "Progress job-runtime-continuation-1"
      },
      eventWindow: { latestEventId: "event-2" },
      intent: {
        actionId: "refresh_snapshot",
        focusId: "job-runtime-continuation-1",
        reasons: ["refresh_available"],
        runnable: true,
        targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        transport: "http_get"
      },
      preflight: { ok: true, reasons: [] }
    };
    const runnerResultPacket = {
      schema: "agent-studio.progress-action-runner-result.v1",
      auditPacket: {
        schema: "agent-studio.progress-action-runner-audit.v1",
        executionPacket,
        plan: {
          kind: "http_request",
          method: "GET",
          targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo"
        },
        runnable: true
      },
      outcome: {
        status: "pending",
        planKind: "http_request"
      }
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      kind: "agent_job_progress",
      generatedAt: "2026-06-16T00:07:00.000Z",
      jobId: "job-runtime-continuation-1",
      agentId: "agent-1",
      status: "running",
      cursor: { latestEventId: "event-3", replayGap: false },
      progress: {
        stage: "runtime_continuation",
        totalSteps: 4,
        completedSteps: 2,
        failedSteps: 0
      },
      runtimeContinuation: { resumeNodeId: "agent-plan:model:turn:2" },
      contextCompactionReadiness: { status: "ready" }
    }), {
      headers: { "Content-Type": "application/json" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);

    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "queued",
        diagnosticProgressPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        diagnosticProgressExecutionPacket: executionPacket,
        diagnosticProgressRunnerResultPacket: runnerResultPacket
      }
    }, onSelect);

    const progressButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Refresh progress"));
    await act(async () => progressButton?.click());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      displayId: "job-runtime-continuation-1",
      payload: expect.objectContaining({
        jobId: "job-runtime-continuation-1",
        agentId: "agent-1",
        status: "running",
        progress: expect.objectContaining({ stage: "runtime_continuation" }),
        runtimeContinuation: expect.objectContaining({ resumeNodeId: "agent-plan:model:turn:2" }),
        contextCompactionReadiness: expect.objectContaining({ status: "ready" }),
        diagnosticProgressCursor: expect.objectContaining({ latestEventId: "event-3" }),
        diagnosticProgressPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        diagnosticProgressExecutionPacket: executionPacket,
        diagnosticProgressRunnerResultPacket: runnerResultPacket,
        diagnosticProgressRefreshedAt: "2026-06-16T00:07:00.000Z"
      })
    });
  });

  it("polls progress stream deltas from the scoped stream path", async () => {
    const onSelect = vi.fn();
    const fetchMock = vi.fn(async () => new Response([
      "id: event-4",
      "event: progress",
      "data: {\"jobId\":\"job-runtime-continuation-1\",\"agentId\":\"agent-1\",\"status\":\"running\",\"cursor\":{\"latestEventId\":\"event-4\"},\"progress\":{\"stage\":\"tool_loop\"},\"runtimeContinuation\":{\"resumeNodeId\":\"agent-plan:tool:turn:2\"},\"event\":{\"eventId\":\"event-4\",\"type\":\"tool_call.completed\"}}",
      "",
      ""
    ].join("\n"), {
      headers: { "Content-Type": "text/event-stream" },
      status: 200
    }));
    vi.stubGlobal("fetch", fetchMock);

    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressStreamPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?once=1&projectId=demo"
      }
    }, onSelect);

    const streamButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Poll stream"));
    await act(async () => streamButton?.click());

    const streamFetchCall = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(streamFetchCall[0]).toBe("/api/v1/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?once=1&projectId=demo");
    expect(streamFetchCall[1]).toEqual(expect.objectContaining({
      credentials: "same-origin",
      headers: expect.any(Headers)
    }));
    expect(new Headers(streamFetchCall[1].headers).get("X-Requested-With")).toBe("XMLHttpRequest");
    expect(onSelect).toHaveBeenCalledWith({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      displayId: "job-runtime-continuation-1",
      payload: expect.objectContaining({
        jobId: "job-runtime-continuation-1",
        agentId: "agent-1",
        status: "running",
        progress: expect.objectContaining({ stage: "tool_loop" }),
        runtimeContinuation: expect.objectContaining({ resumeNodeId: "agent-plan:tool:turn:2" }),
        diagnosticProgressCursor: expect.objectContaining({ latestEventId: "event-4" }),
        diagnosticProgressEvent: expect.objectContaining({ eventId: "event-4", type: "tool_call.completed" }),
        diagnosticProgressEventId: "event-4",
        diagnosticProgressStreamEventType: "progress",
        diagnosticProgressStreamPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?once=1&projectId=demo"
      })
    });
  });

  it("subscribes to progress stream events and closes the subscription", () => {
    const onSelect = vi.fn();
    const sources: FakeEventSource[] = [];
    class FakeEventSource {
      listeners = new Map<string, Array<(event: MessageEvent) => void>>();
      closed = false;
      constructor(readonly url: string) {
        sources.push(this);
      }
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }
      close() {
        this.closed = true;
      }
      emit(type: string, data: unknown, lastEventId = "") {
        for (const listener of this.listeners.get(type) ?? []) {
          listener({ data: JSON.stringify(data), lastEventId, type } as MessageEvent);
        }
      }
      error() {
        for (const listener of this.listeners.get("error") ?? []) {
          listener({ data: "", lastEventId: "", type: "error" } as MessageEvent);
        }
      }
    }
    vi.stubGlobal("EventSource", FakeEventSource);
    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressCursor: { latestEventId: "event-4" },
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo"
      }
    }, onSelect);

    const startButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Start stream"));
    act(() => startButton?.click());

    expect(sources).toHaveLength(1);
    expect(sources[0]?.url).toBe("/api/v1/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4");

    act(() => {
      sources[0]?.emit("progress", {
        jobId: "job-runtime-continuation-1",
        agentId: "agent-1",
        status: "running",
        cursor: { latestEventId: "event-5" },
        progress: { stage: "final_answer" },
        event: { eventId: "event-5", type: "final_answer.started" }
      }, "event-5");
    });

    expect(onSelect).toHaveBeenCalledWith({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      displayId: "job-runtime-continuation-1",
      payload: expect.objectContaining({
        jobId: "job-runtime-continuation-1",
        progress: expect.objectContaining({ stage: "final_answer" }),
        diagnosticProgressEventId: "event-5",
        diagnosticProgressStreamEventType: "progress",
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo",
        diagnosticProgressStreamActivePath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4"
      })
    });

    const stopButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Stop stream"));
    act(() => stopButton?.click());

    expect(sources[0]?.closed).toBe(true);
  });

  it("starts route handoff progress stream subscriptions automatically", () => {
    const onSelect = vi.fn();
    const sources: FakeEventSource[] = [];
    class FakeEventSource {
      listeners = new Map<string, Array<(event: MessageEvent) => void>>();
      closed = false;
      constructor(readonly url: string) {
        sources.push(this);
      }
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }
      close() {
        this.closed = true;
      }
      emit(type: string, data: unknown, lastEventId = "") {
        for (const listener of this.listeners.get(type) ?? []) {
          listener({ data: JSON.stringify(data), lastEventId, type } as MessageEvent);
        }
      }
    }
    vi.stubGlobal("EventSource", FakeEventSource);
    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressAutoSubscribe: true,
        diagnosticProgressCursor: { latestEventId: "event-4" },
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4"
      }
    }, onSelect);

    expect(sources).toHaveLength(1);
    expect(sources[0]?.url).toBe("/api/v1/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4");
    expect(container.textContent).toContain("Stop stream");

    act(() => {
      sources[0]?.emit("progress", {
        jobId: "job-runtime-continuation-1",
        agentId: "agent-1",
        status: "running",
        cursor: { latestEventId: "event-5" },
        progress: { stage: "runtime_continuation" }
      }, "event-5");
    });

    expect(onSelect).toHaveBeenCalledWith({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      displayId: "job-runtime-continuation-1",
      payload: expect.objectContaining({
        diagnosticProgressEventId: "event-5",
        diagnosticProgressStreamActivePath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4",
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4",
        progress: expect.objectContaining({ stage: "runtime_continuation" })
      })
    });
  });

  it("closes route-owned progress streams when diagnostic ownership changes", () => {
    const onSelect = vi.fn();
    const sources: FakeEventSource[] = [];
    class FakeEventSource {
      listeners = new Map<string, Array<(event: MessageEvent) => void>>();
      closed = false;
      constructor(readonly url: string) {
        sources.push(this);
      }
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }
      close() {
        this.closed = true;
      }
    }
    vi.stubGlobal("EventSource", FakeEventSource);
    const firstSelection: NonNullable<Selection> = {
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressAutoSubscribe: true,
        diagnosticProgressCursor: { latestEventId: "event-4" },
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-4"
      }
    };
    const container = renderInspector(firstSelection, onSelect);

    expect(sources).toHaveLength(1);
    expect(sources[0]?.closed).toBe(false);
    expect(container.textContent).toContain("Stop stream");

    const root = mountedRoots.at(-1)?.root;
    act(() => {
      root?.render(
        <I18nProvider value={createI18n("en-US")}>
          <InspectorPane
            businessCapabilities={[]}
            onClose={() => undefined}
            onSelect={onSelect}
            selectedRows={[{ label: "Identifier", value: "provider-alert-1" }]}
            selection={{
              type: "agentProviderUsageAlert",
              id: "provider-alert-1",
              payload: {
                alertId: "provider-alert-1",
                reason: "tokens_per_minute",
                status: "critical"
              }
            }}
          />
        </I18nProvider>
      );
    });

    expect(sources[0]?.closed).toBe(true);
    expect(container.textContent).not.toContain("Stop stream");
  });

  it("retries progress stream subscriptions with cursor resume after disconnects", () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    const sources: FakeEventSource[] = [];
    class FakeEventSource {
      listeners = new Map<string, Array<(event: MessageEvent) => void>>();
      closed = false;
      constructor(readonly url: string) {
        sources.push(this);
      }
      addEventListener(type: string, listener: (event: MessageEvent) => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
      }
      close() {
        this.closed = true;
      }
      emit(type: string, data: unknown, lastEventId = "") {
        for (const listener of this.listeners.get(type) ?? []) {
          listener({ data: JSON.stringify(data), lastEventId, type } as MessageEvent);
        }
      }
      error() {
        for (const listener of this.listeners.get("error") ?? []) {
          listener({ data: "", lastEventId: "", type: "error" } as MessageEvent);
        }
      }
    }
    vi.stubGlobal("EventSource", FakeEventSource);
    const container = renderInspector({
      type: "agentJob",
      id: "job-runtime-continuation-1",
      payload: {
        jobId: "job-runtime-continuation-1",
        status: "running",
        diagnosticProgressCursor: { latestEventId: "event-4" },
        diagnosticProgressSubscriptionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo"
      }
    }, onSelect);

    const startButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Start stream"));
    act(() => startButton?.click());
    act(() => {
      sources[0]?.emit("progress", {
        jobId: "job-runtime-continuation-1",
        agentId: "agent-1",
        status: "running",
        cursor: { latestEventId: "event-5" },
        progress: { stage: "tool_loop" }
      }, "event-5");
    });
    act(() => sources[0]?.error());

    expect(sources[0]?.closed).toBe(true);
    expect(container.textContent).toContain("Retrying (1/3)");
    expect(container.textContent).toContain("Stream retrying; retry 1/3");

    act(() => {
      vi.advanceTimersByTime(750);
    });

    expect(sources).toHaveLength(2);
    expect(sources[1]?.url).toBe("/api/v1/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-5");
    vi.useRealTimers();
  });
});
