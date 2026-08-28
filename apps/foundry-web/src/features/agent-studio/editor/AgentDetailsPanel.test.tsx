// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentStudioOperatorDiagnostics } from "../model/agentRuntimeDiagnostics";
import type {
  AgentStudioDiagnosticFocus,
  AgentStudioDiagnosticProgressActionRunnerAuditPacket
} from "../../../shared/agent-studio-diagnostic-focus";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentDetailsPanel } from "./AgentDetailsPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & { icon?: string; loading?: boolean; minimal?: boolean; small?: boolean }) {
    const { icon: _icon, loading: _loading, minimal: _minimal, small: _small, ...buttonProps } = props;
    return <button {...buttonProps} />;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Tag({ children }: { children: ReactNode }) {
    return <span>{children}</span>;
  }
  return {
    Button,
    Icon,
    Intent: {
      DANGER: "danger",
      NONE: "none",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    Tag
  };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function renderPanel({
  diagnostics,
  diagnosticFocus = null,
  agentToolNames = ["agent.query_objects"],
  onExecuteProgressRunner,
  onRefreshDiagnostics = () => undefined
}: {
  diagnostics: AgentStudioOperatorDiagnostics | null;
  diagnosticFocus?: AgentStudioDiagnosticFocus | null;
  agentToolNames?: string[];
  onExecuteProgressRunner?: (auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket) => Promise<void>;
  onRefreshDiagnostics?: () => void;
}): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <AgentDetailsPanel
          activeAgentModel="gpt-5"
          agentName="Recovery analyst"
          agentToolNames={agentToolNames}
          commandsCount={0}
          diagnostics={diagnostics}
          diagnosticsError={null}
          diagnosticFocus={diagnosticFocus}
          loadingDiagnostics={false}
          selectedVariable={null}
          onClose={() => undefined}
          onExecuteProgressRunner={onExecuteProgressRunner}
          onRefreshDiagnostics={onRefreshDiagnostics}
        />
      </I18nProvider>
    );
  });

  return container;
}

describe("AgentDetailsPanel", () => {
  it("renders a compact operator diagnostics summary for runtime recovery state", () => {
    const container = renderPanel({ diagnostics: operatorDiagnostics });

    expect(container.textContent).toContain("Runtime diagnostics");
    expect(container.textContent).toContain("Operator status");
    expect(container.textContent).toContain("critical");
    expect(container.textContent).toContain("3 runtime check(s) need attention.");
    expect(container.textContent).not.toContain("Jobs");
    expect(container.textContent).not.toContain("Provider usage");
    expect(container.textContent).not.toContain("Dynamic node queue");
    expect(container.textContent).not.toContain("queue-terminal-1");
  });

  it("shows every configured tool in the details summary", () => {
    const container = renderPanel({
      diagnostics: null,
      agentToolNames: [
        "agent.call_function",
        "agent.search_platform_context",
        "agent.list_logic_functions",
        "agent.list_project_resources",
        "agent.read_resource_file"
      ]
    });

    expect(container.textContent).toContain("5");
    expect(container.textContent).toContain("Call AIP Logic function");
    expect(container.textContent).toContain("Search platform context");
    expect(container.textContent).toContain("List Logic functions");
    expect(container.textContent).toContain("List project resources");
    expect(container.textContent).toContain("Read resource file");
  });

  it("calls the diagnostics refresh action from the panel", () => {
    const onRefreshDiagnostics = vi.fn();
    const container = renderPanel({ diagnostics: operatorDiagnostics, onRefreshDiagnostics });
    const refreshButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.getAttribute("aria-label") === "Refresh");

    act(() => refreshButton?.click());

    expect(onRefreshDiagnostics).toHaveBeenCalledTimes(1);
  });

  it("renders the focused diagnostic restored from a route anchor", async () => {
    const writeText = vi.fn();
    const onExecuteProgressRunner = vi.fn(async (_auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket) => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const container = renderPanel({
      diagnostics: operatorDiagnostics,
      onExecuteProgressRunner,
      diagnosticFocus: {
        id: "job-runtime-continuation-1",
        mode: "progress",
        source: "route",
        status: "running",
        title: "Progress job-runtime-continuation-1",
        meta: "agent-1 / runtime-agent:agent-1",
        resumeSafety: {
          status: "warning",
          reasons: ["replay_gap", "snapshot_required"]
        },
        recommendedAction: "refresh_snapshot",
        recommendedActionPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
        recoveryCommand: {
          action: "refresh_snapshot",
          reasons: ["replay_gap", "snapshot_required"],
          routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress",
          safetyStatus: "warning",
          targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
          transport: "http_get"
        },
        recoveryPacket: {
          schema: "agent-studio.diagnostic-recovery.v1",
          focus: {
            id: "job-runtime-continuation-1",
            meta: "agent-1 / runtime-agent:agent-1",
            mode: "progress",
            source: "route",
            status: "running",
            title: "Progress job-runtime-continuation-1"
          },
          command: {
            action: "refresh_snapshot",
            reasons: ["replay_gap", "snapshot_required"],
            routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress",
            safetyStatus: "warning",
            targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
            transport: "http_get"
          }
        },
        progressView: {
          controls: {
            continueCursorPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12",
            refreshPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
            routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress",
            streamPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo"
          },
          actions: [
            {
              id: "refresh_snapshot",
              targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
              transport: "http_get"
            },
            {
              cursor: "event-12",
              id: "continue_stream",
              targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12",
              transport: "sse_subscribe"
            },
            {
              id: "open_route",
              targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress",
              transport: "route"
            }
          ],
          eventWindow: {
            count: "12",
            latestEventId: "event-12",
            replayGap: true,
            snapshotRequired: true
          },
          events: [],
          jobId: "job-runtime-continuation-1",
          stage: "runtime_continuation",
          status: "running"
        },
        progressActionsPacket: {
          schema: "agent-studio.progress-actions.v1",
          focus: {
            id: "job-runtime-continuation-1",
            mode: "progress",
            source: "route",
            title: "Progress job-runtime-continuation-1"
          },
          jobId: "job-runtime-continuation-1",
          eventWindow: {
            count: "12",
            latestEventId: "event-12",
            replayGap: true,
            snapshotRequired: true
          },
          actions: [
            {
              id: "refresh_snapshot",
              targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo",
              transport: "http_get"
            },
            {
              cursor: "event-12",
              id: "continue_stream",
              targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12",
              transport: "sse_subscribe"
            },
            {
              id: "open_route",
              targetPath: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress",
              transport: "route"
            }
          ]
        },
        progressExecutionPacket: {
          schema: "agent-studio.progress-action-execution.v1",
          focus: {
            id: "job-runtime-continuation-1",
            mode: "progress",
            source: "route",
            title: "Progress job-runtime-continuation-1"
          },
          jobId: "job-runtime-continuation-1",
          eventWindow: {
            count: "12",
            latestEventId: "event-12",
            replayGap: true,
            snapshotRequired: true
          },
          intent: {
            actionId: "refresh_snapshot",
            focusId: "job-runtime-continuation-1",
            jobId: "job-runtime-continuation-1",
            reasons: ["snapshot_required", "replay_gap", "refresh_available", "stream_available", "route_available"],
            runnable: true,
            targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo&handoff=route-source",
            transport: "http_get"
          },
          preflight: {
            ok: true,
            reasons: []
          },
          routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress&handoff=route-source"
        },
        progressRunnerResultPacket: {
          schema: "agent-studio.progress-action-runner-result.v1",
          auditPacket: {
            schema: "agent-studio.progress-action-runner-audit.v1",
            executionPacket: {
              schema: "agent-studio.progress-action-execution.v1",
              focus: {
                id: "job-runtime-continuation-1",
                mode: "progress",
                source: "route",
                title: "Progress job-runtime-continuation-1"
              },
              jobId: "job-runtime-continuation-1",
              eventWindow: {
                count: "12",
                latestEventId: "event-12",
                replayGap: true,
                snapshotRequired: true
              },
              intent: {
                actionId: "refresh_snapshot",
                focusId: "job-runtime-continuation-1",
                jobId: "job-runtime-continuation-1",
                reasons: ["snapshot_required", "replay_gap", "refresh_available", "stream_available", "route_available"],
                runnable: true,
                targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo&handoff=route-source",
                transport: "http_get"
              },
              preflight: {
                ok: true,
                reasons: []
              },
              routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress&handoff=route-source"
            },
            plan: {
              kind: "http_request",
              method: "GET",
              targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo&handoff=route-source"
            },
            runnable: true
          },
          outcome: {
            status: "completed",
            planKind: "http_request",
            statusCode: 200
          }
        },
        streamHandoffPacket: {
          schema: "agent-studio.progress-stream-handoff.v1",
          focus: {
            id: "job-runtime-continuation-1",
            mode: "progress",
            source: "route",
            title: "Progress job-runtime-continuation-1"
          },
          jobId: "job-runtime-continuation-1",
          streamPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo",
          continueCursorPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12",
          routeAnchor: "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress",
          cursor: "event-12",
          eventWindow: {
            count: "12",
            latestEventId: "event-12",
            replayGap: true,
            snapshotRequired: true
          }
        },
        timeline: [
          { label: "Stage", value: "runtime_continuation" },
          { label: "Latest event", value: "event-12" },
          { label: "Replay gap", value: "true" },
          { label: "History capped", value: "true" },
          { label: "Resume node", value: "agent-plan:model:turn:2" },
          { label: "Dynamic queue", value: "2" }
        ],
        events: [
          {
            id: "event-11",
            stage: "tool_loop",
            message: "Tool batch completed",
            createdAt: "2026-06-16T00:10:00.000Z"
          },
          {
            id: "event-12",
            stage: "runtime_continuation",
            message: "Resume node selected",
            createdAt: "2026-06-16T00:11:00.000Z"
          }
        ]
      }
    });

    expect(container.textContent).toContain("Focused diagnostic");
    expect(container.textContent).toContain("Progress job-runtime-continuation-1");
    expect(container.textContent).toContain("Source: route");
    expect(container.textContent).toContain("running");
    expect(container.textContent).toContain("Resume safety");
    expect(container.textContent).toContain("replay_gap");
    expect(container.textContent).toContain("snapshot_required");
    expect(container.textContent).toContain("Recommended action");
    expect(container.textContent).toContain("Refresh full snapshot");
    expect(container.textContent).toContain("HTTP GET / warning");
    expect(container.textContent).toContain("/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
    expect(container.textContent).toContain("?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress");
    expect(container.textContent).toContain("Copy recovery packet");
    expect(container.textContent).toContain("agent-1 / runtime-agent:agent-1");
    expect(container.textContent).toContain("Progress history");
    expect(container.textContent).toContain("Refresh snapshot");
    expect(container.textContent).toContain("http_get: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
    expect(container.textContent).toContain("Continue stream");
    expect(container.textContent).toContain("Open route");
    expect(container.textContent).toContain("Recommended progress action");
    expect(container.textContent).toContain("refresh_snapshot: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
    expect(container.textContent).toContain("snapshot_required");
    expect(container.textContent).toContain("refresh_available");
    expect(container.textContent).toContain("Runner intent");
    expect(container.textContent).toContain("http_get: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
    expect(container.textContent).toContain("Runner preflight");
    expect(container.textContent).toContain("ok");
    expect(container.textContent).toContain("Runner plan");
    expect(container.textContent).toContain("http_request");
    expect(container.textContent).toContain("Run HTTP runner");
    expect(container.textContent).toContain("Runner result");
    expect(container.textContent).toContain("completed: http_request");
    expect(container.textContent).toContain("statusCode=200");
    expect(container.textContent).toContain("Runner follow-up");
    expect(container.textContent).toContain("refresh_snapshot: /api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");
    expect(container.textContent).toContain("Copy progress actions");
    expect(container.textContent).toContain("Copy runner execution");
    expect(container.textContent).toContain("Copy runner audit");
    expect(container.textContent).toContain("Copy runner result template");
    expect(container.textContent).toContain("Copy runner result route");
    expect(container.textContent).toContain("Copy runner execution route");
    expect(container.textContent).toContain("Events");
    expect(container.textContent).toContain("12");
    expect(container.textContent).toContain("/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12");
    expect(container.textContent).toContain("diagnosticStreamHandoff=");
    expect(container.textContent).toContain("Copy stream handoff route");
    expect(container.textContent).toContain("Copy stream handoff");
    expect(container.textContent).toContain("runtime_continuation");
    expect(container.textContent).toContain("event-12");
    expect(container.textContent).toContain("Replay gap");
    expect(container.textContent).toContain("History capped");
    expect(container.textContent).toContain("agent-plan:model:turn:2");
    expect(container.textContent).toContain("Tool batch completed");
    expect(container.textContent).toContain("Resume node selected");

    const copyButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy target path"));
    act(() => copyButton?.click());

    expect(writeText).toHaveBeenCalledWith("/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo");

    const copyPacketButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy recovery packet"));
    act(() => copyPacketButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.diagnostic-recovery.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"transport\": \"http_get\""));

    const copyProgressActionsButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy progress actions"));
    act(() => copyProgressActionsButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-actions.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"continue_stream\""));

    const copyRunnerExecutionButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner execution"));
    act(() => copyRunnerExecutionButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-action-execution.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"preflight\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("handoff=route-source"));

    const copyRunnerAuditButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner audit"));
    act(() => copyRunnerAuditButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-action-runner-audit.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"plan\""));

    const runHttpRunnerButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Run HTTP runner"));
    await act(async () => runHttpRunnerButton?.click());

    expect(onExecuteProgressRunner).toHaveBeenCalledTimes(1);
    expect(onExecuteProgressRunner.mock.calls[0]?.[0]).toMatchObject({
      schema: "agent-studio.progress-action-runner-audit.v1",
      plan: {
        kind: "http_request",
        method: "GET",
        targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo&handoff=route-source"
      },
      runnable: true
    });

    const copyRunnerResultButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner result template"));
    act(() => copyRunnerResultButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-action-runner-result.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"outcome\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"completed\""));

    const copyRunnerResultRouteButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner result route"));
    act(() => copyRunnerResultRouteButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("diagnosticProgressRunnerResult="));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("jobId=job-runtime-continuation-1"));

    const copyRunnerFollowUpButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner follow-up"));
    act(() => copyRunnerFollowUpButton?.click());

    expect(writeText).toHaveBeenLastCalledWith("/api/agents/agent-1/jobs/job-runtime-continuation-1/progress?projectId=demo&handoff=route-source");

    const copyRunnerExecutionRouteButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy runner execution route"));
    act(() => copyRunnerExecutionRouteButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("diagnosticProgressExecution="));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("jobId=job-runtime-continuation-1"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("handoff=route-source"));

    const copyStreamHandoffRouteButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy stream handoff route"));
    act(() => copyStreamHandoffRouteButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("diagnosticStreamHandoff="));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("jobId=job-runtime-continuation-1"));

    const copyStreamHandoffButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Copy stream handoff") && !button.textContent?.includes("route"));
    act(() => copyStreamHandoffButton?.click());

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"schema\": \"agent-studio.progress-stream-handoff.v1\""));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("\"continueCursorPath\""));
  });

  it("exposes an operator-controlled SSE runner action for audited stream plans", async () => {
    const onExecuteProgressRunner = vi.fn(async (_auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket) => undefined);
    const container = renderPanel({
      diagnostics: operatorDiagnostics,
      onExecuteProgressRunner,
      diagnosticFocus: {
        id: "job-runtime-continuation-1",
        mode: "progress",
        source: "route",
        title: "Progress job-runtime-continuation-1",
        progressView: {
          actions: [{
            cursor: "event-12",
            id: "continue_stream",
            targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12",
            transport: "sse_subscribe"
          }],
          controls: {
            continueCursorPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12"
          },
          eventWindow: {
            count: "12",
            latestEventId: "event-12"
          },
          events: [],
          jobId: "job-runtime-continuation-1",
          status: "running"
        },
        progressActionsPacket: {
          schema: "agent-studio.progress-actions.v1",
          focus: {
            id: "job-runtime-continuation-1",
            mode: "progress",
            source: "route",
            title: "Progress job-runtime-continuation-1"
          },
          jobId: "job-runtime-continuation-1",
          eventWindow: {
            count: "12",
            latestEventId: "event-12"
          },
          actions: [{
            cursor: "event-12",
            id: "continue_stream",
            targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12",
            transport: "sse_subscribe"
          }]
        }
      }
    });

    expect(container.textContent).toContain("Run SSE runner");
    const runSseRunnerButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Run SSE runner"));
    await act(async () => runSseRunnerButton?.click());

    expect(onExecuteProgressRunner).toHaveBeenCalledTimes(1);
    expect(onExecuteProgressRunner.mock.calls[0]?.[0]).toMatchObject({
      schema: "agent-studio.progress-action-runner-audit.v1",
      plan: {
        kind: "sse_subscribe",
        targetPath: "/api/agents/agent-1/jobs/job-runtime-continuation-1/progress/stream?projectId=demo&afterEventId=event-12"
      },
      runnable: true
    });
  });

  it("exposes an operator-controlled route runner action for audited route plans", async () => {
    const onExecuteProgressRunner = vi.fn(async (_auditPacket: AgentStudioDiagnosticProgressActionRunnerAuditPacket) => undefined);
    const routeAnchor = "?projectId=demo&section=agentStudio&agentId=agent-1&jobId=job-runtime-continuation-1&diagnosticView=progress";
    const container = renderPanel({
      diagnostics: operatorDiagnostics,
      onExecuteProgressRunner,
      diagnosticFocus: {
        id: "job-runtime-continuation-1",
        mode: "progress",
        source: "route",
        title: "Progress job-runtime-continuation-1",
        progressView: {
          actions: [{
            id: "open_route",
            targetPath: routeAnchor,
            transport: "route"
          }],
          controls: {
            routeAnchor
          },
          eventWindow: {
            count: "0"
          },
          events: [],
          jobId: "job-runtime-continuation-1",
          status: "running"
        },
        progressActionsPacket: {
          schema: "agent-studio.progress-actions.v1",
          focus: {
            id: "job-runtime-continuation-1",
            mode: "progress",
            source: "route",
            title: "Progress job-runtime-continuation-1"
          },
          jobId: "job-runtime-continuation-1",
          eventWindow: {
            count: "0"
          },
          actions: [{
            id: "open_route",
            targetPath: routeAnchor,
            transport: "route"
          }]
        }
      }
    });

    expect(container.textContent).toContain("Run route runner");
    const runRouteRunnerButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Run route runner"));
    await act(async () => runRouteRunnerButton?.click());

    expect(onExecuteProgressRunner).toHaveBeenCalledTimes(1);
    expect(onExecuteProgressRunner.mock.calls[0]?.[0]).toMatchObject({
      schema: "agent-studio.progress-action-runner-audit.v1",
      plan: {
        kind: "route_navigation",
        routeAnchor: expect.stringContaining(routeAnchor)
      },
      runnable: true
    });
    expect(onExecuteProgressRunner.mock.calls[0]?.[0].plan).toMatchObject({
      routeAnchor: expect.stringContaining("diagnosticProgressExecution=")
    });
  });

});

const operatorDiagnostics = {
  status: "critical",
  cards: [
    {
      id: "jobs",
      title: "Jobs",
      status: "warning",
      headline: "1 running, 2 queued",
      reasons: ["payload_missing_dynamic_work"],
      metrics: [
        { label: "total", value: "4" },
        { label: "compaction", value: "1/2" }
      ],
      details: [
        {
          id: "job-runtime-continuation-1",
          selectionType: "agentJob",
          title: "job-runt...tion-1",
          status: "running",
          meta: "agent_run / running / worker worker-a",
          payload: { jobId: "job-runtime-continuation-1" }
        }
      ]
    },
    {
      id: "provider-usage",
      title: "Provider usage",
      status: "critical",
      headline: "tokens_per_minute at 121%",
      reasons: ["tokens_per_minute"],
      metrics: [
        { label: "max usage", value: "121%" }
      ],
      details: [
        {
          id: "alert-provider-1",
          selectionType: "agentProviderUsageAlert",
          title: "alert-provider-1",
          status: "critical",
          meta: "tokens_per_minute / 121% / openai:gpt-5",
          payload: { alertId: "alert-provider-1" }
        }
      ]
    },
    {
      id: "runtime-dynamic-node-queue",
      title: "Dynamic node queue",
      status: "critical",
      headline: "2 executable, 1 running",
      reasons: ["failed_terminal_evidence"],
      metrics: [
        { label: "terminal evidence", value: "3" }
      ],
      details: [
        {
          id: "queue-terminal-1",
          selectionType: "agentRuntimeDynamicNodeTerminalEvidence",
          title: "queue-terminal-1",
          status: "failed",
          meta: "tool_batch / worker_consumable / node node-tool-batch-1",
          payload: { queueItemId: "queue-terminal-1" }
        }
      ]
    }
  ]
} satisfies AgentStudioOperatorDiagnostics;
