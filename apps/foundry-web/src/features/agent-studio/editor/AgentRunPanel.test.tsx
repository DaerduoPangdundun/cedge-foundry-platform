// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolResultRecord } from "#shared";
import type { PlatformAgentRuntimeSessionResponse, PlatformAgentTestRunResponse } from "#shared/agents";
import { createI18n } from "../../../i18n";
import type { I18nApi } from "../../../i18n/core";
import { I18nProvider } from "../../../i18n/context";
import type { AgentRunTranscriptDraft } from "../model/types";
import { AgentRunPanel } from "./AgentRunPanel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(
    props: HTMLAttributes<HTMLButtonElement> & {
      loading?: boolean;
      minimal?: boolean;
      small?: boolean;
    }
  ) {
    const { loading: _loading, minimal: _minimal, small: _small, ...buttonProps } = props;
    return <button {...buttonProps} />;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Tag({ children }: { children?: ReactNode }) {
    return <span>{children}</span>;
  }
  return { Button, Icon, Tag };
});

vi.mock("react-vega", () => ({ VegaEmbed: () => null }));

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.useRealTimers();
});

function renderAgentRunPanel(
  lastTestRun: PlatformAgentTestRunResponse,
  i18n: I18nApi = createI18n("en-US"),
  onResolveToolResult: (resultId: string) => Promise<ToolResultRecord | null> = async () => null,
  onResolveRuntimeSession?: (runId: string) => Promise<PlatformAgentRuntimeSessionResponse | null>
): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <AgentRunPanel
          agentGovernance={{
            approvalRequiredForWrites: false,
            citationsRequired: false,
            feedbackEnabled: false
          }}
          agentName="Long memory analyst"
          agentToolNames={["agent.search_long_turn_memory"]}
          lastTestRun={lastTestRun}
          loadingToolResultId={null}
          pendingRun={null}
          progressEvents={null}
          selectedToolResult={null}
          selectedToolResultId={null}
          submittingRunFeedback={null}
          toolResultError={null}
          onCloseToolResult={() => undefined}
          onOpenToolResult={() => undefined}
          onResolveToolResult={onResolveToolResult}
          onResolveRuntimeSession={onResolveRuntimeSession}
          onSubmitRunFeedback={() => undefined}
        />
      </I18nProvider>
    );
  });

  return container;
}

function runtimeSessionResponse(runId: string): PlatformAgentRuntimeSessionResponse {
  return {
    ok: true,
    kind: "agent_runtime_session",
    generatedAt: "2026-08-24T01:00:00.000Z",
    agentId: "agent-runtime-panel",
    runId,
    projectId: "project-runtime-panel",
    resourceId: "resource-runtime-panel",
    resourceType: "runtime-agent",
    status: "completed",
    session: {
      schemaVersion: "platform.agent-runtime-session/v1",
      sessionId: "runtime-session-panel",
      events: [
        {
          schemaVersion: "platform.agent-runtime-session/v1",
          seq: 1,
          time: "2026-08-24T01:00:00.000Z",
          type: "session/start",
          payload: {
            agentId: "agent-runtime-panel",
            projectId: "project-runtime-panel",
            resourceId: "resource-runtime-panel",
            resourceType: "runtime-agent",
            draftVersion: 3,
            runtimeProfileId: "test_harness",
            input: "Durable question"
          }
        },
        {
          schemaVersion: "platform.agent-runtime-session/v1",
          seq: 2,
          time: "2026-08-24T01:00:01.000Z",
          type: "session/end",
          payload: { status: "completed", answer: "Durable answer" }
        }
      ]
    },
    transcript: [
      {
        time: "2026-08-24T01:00:01.000Z",
        uid: "user-runtime-panel",
        traceId: runId,
        owning_rid: "resource-runtime-panel",
        content: {
          event_name: "final_response",
          payload: {
            session_rid: "runtime-session-panel",
            response: { content: [{ text: { content: "Durable answer" } }] }
          }
        }
      }
    ]
  };
}

function renderPendingAgentRunPanel(
  pendingRun: AgentRunTranscriptDraft,
  i18n: I18nApi = createI18n("en-US")
): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });

  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <AgentRunPanel
          agentGovernance={{
            approvalRequiredForWrites: false,
            citationsRequired: false,
            feedbackEnabled: false
          }}
          agentName="Customs comparison assistant"
          agentToolNames={pendingRun.toolNames}
          lastTestRun={null}
          loadingToolResultId={null}
          pendingRun={pendingRun}
          progressEvents={pendingRun.progressEvents ?? null}
          selectedToolResult={null}
          selectedToolResultId={null}
          submittingRunFeedback={null}
          toolResultError={null}
          onCloseToolResult={() => undefined}
          onOpenToolResult={() => undefined}
          onResolveToolResult={async () => null}
          onSubmitRunFeedback={() => undefined}
        />
      </I18nProvider>
    );
  });

  return container;
}

describe("AgentRunPanel", () => {
  it("shows one pending runtime step instead of every configured tool", () => {
    const container = renderPendingAgentRunPanel({
      input: "Compare invoice.xlsx with the export declaration.",
      toolNames: ["agent.call_function", "agent.list_project_resources", "agent.read_resource_file"],
      phase: "calling_tools"
    });

    const activity = container.querySelector(".agent-studio-editor__run-activity");
    const details = container.querySelector<HTMLDetailsElement>(".agent-studio-editor__run-details");
    expect(details?.open).toBe(false);
    expect(container.querySelectorAll(".agent-studio-editor__palantir-step.tool.pending")).toHaveLength(1);
    expect(activity?.textContent).toContain("Executing next tool call...");
    expect(activity?.textContent).toContain("Waiting for the platform runtime result.");
    expect(container.textContent).toContain("Executing next tool call...");
    expect(container.textContent).toContain("Waiting for the platform runtime result.");
    expect(container.querySelector(".agent-studio-editor__final-answer.pending")).toBeNull();
    expect(container.textContent).not.toContain("Call AIP Logic function");
    expect(container.textContent).not.toContain("List project resources");
    expect(container.textContent).not.toContain("Read resource file");
  });

  it("updates the running elapsed time while the run is pending", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T00:00:00.000Z"));
    const container = renderPendingAgentRunPanel({
      input: "Say hello.",
      toolNames: [],
      phase: "answering",
      startedAtMs: Date.now()
    });

    expect(container.textContent).toContain("Processing <1s");

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(container.textContent).toContain("Processing 2s");
  });

  it("shows streamed runtime progress for the current model action", () => {
    const container = renderPendingAgentRunPanel({
      input: "Read the declaration PDF.",
      toolNames: ["agent.read_resource_file"],
      phase: "calling_tools",
      activityMessage: "Executing tool agent.read_resource_file.",
      activityDetail: "agent.read_resource_file / running",
      progressEvents: [
        {
          phase: "model_turn",
          status: "completed",
          turn: 1,
          message: "Model turn 1 requested 1 tool call."
        },
        {
          phase: "tool_call",
          status: "running",
          toolName: "agent.read_resource_file",
          toolCallId: "call-1",
          message: "Executing tool agent.read_resource_file."
        }
      ]
    });

    expect(container.textContent).toContain("Executing tool agent.read_resource_file.");
    expect(container.textContent).toContain("agent.read_resource_file / running");
    expect(container.querySelectorAll(".agent-studio-editor__run-live-events li")).toHaveLength(2);
    expect(container.textContent).toContain("Model turn 1 requested 1 tool call.");
  });

  it("keeps streamed runtime progress after the run answer is complete", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentRunPanel
            agentGovernance={{
              approvalRequiredForWrites: false,
              citationsRequired: false,
              feedbackEnabled: false
            }}
            agentName="Customs comparison assistant"
            agentToolNames={["agent.inspect_session_excel"]}
            lastTestRun={modelTimelineRun}
            loadingToolResultId={null}
            pendingRun={null}
            progressEvents={[
              {
                phase: "tool_call",
                status: "completed",
                toolName: "agent.inspect_session_excel",
                message: "Inspected session EXCEL file invoice.xlsx."
              }
            ]}
            selectedToolResult={null}
            selectedToolResultId={null}
            submittingRunFeedback={null}
            toolResultError={null}
            onCloseToolResult={() => undefined}
            onOpenToolResult={() => undefined}
            onResolveToolResult={async () => null}
            onSubmitRunFeedback={() => undefined}
          />
        </I18nProvider>
      );
    });

    expect(container.querySelectorAll(".agent-studio-editor__run-live-events li")).toHaveLength(1);
    const progressBox = container.querySelector(".agent-studio-editor__run-live-events");
    const finalAnswer = container.querySelector(".agent-studio-editor__final-answer");
    expect(
      progressBox && finalAnswer
        ? progressBox.compareDocumentPosition(finalAnswer) & Node.DOCUMENT_POSITION_FOLLOWING
        : 0
    ).toBeTruthy();
    expect(container.textContent).toContain("Inspected session EXCEL file invoice.xlsx.");
    expect(container.textContent).toContain("agent runtime wall-clock budget exceeded");
  });

  it("does not keep pending tool cards after a run failure", () => {
    const container = renderPendingAgentRunPanel({
      input: "Compare invoice.xlsx with the export declaration.",
      toolNames: ["agent.call_function", "agent.list_project_resources", "agent.read_resource_file"],
      phase: "failed",
      error: "internal server error"
    });

    expect(container.querySelectorAll(".agent-studio-editor__palantir-step.tool.pending")).toHaveLength(0);
    expect(container.textContent?.match(/internal server error/g)).toHaveLength(1);
  });

  it("renders failed completed runs as explicit runtime errors", () => {
    const container = renderAgentRunPanel(failedRuntimeRun);
    const answer = container.querySelector(".agent-studio-editor__final-answer.error");

    expect(answer?.textContent).toContain("Agent run failed before producing a final model answer.");
    expect(answer?.textContent).toContain("Missing choices[0].message.content");
    expect(container.textContent).not.toContain("Generating answer");
  });

  it("renders model turns and tool trace events as an execution timeline", () => {
    const container = renderAgentRunPanel(modelTimelineRun);
    const details = container.querySelector(".agent-studio-editor__run-details");
    const answer = container.querySelector(".agent-studio-editor__final-answer");
    const timelineEvents = container.querySelectorAll(".agent-studio-editor__run-timeline-event");
    const firstEvent = timelineEvents[0] as HTMLDetailsElement | undefined;

    expect(container.textContent).toContain("View reasoning");
    expect(container.textContent).toContain("4 runtime event(s)");
    expect(container.textContent).toContain("Failed 2m 0s");
    expect(container.querySelector(".agent-studio-editor__run-status.failed")).not.toBeNull();
    expect(
      details && answer ? details.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING : 0
    ).toBeTruthy();
    expect(timelineEvents).toHaveLength(4);
    expect(firstEvent?.open).toBe(false);
    expect(container.textContent).toContain("Model turn 1 requested 1 tool call(s).");
    expect(container.textContent).toContain("I will inspect the uploaded files first.");
    expect(container.textContent).toContain("agent_read_resource_file");
    expect(container.textContent).toContain('"sample": true');
    expect(container.textContent).toContain("agent runtime wall-clock budget exceeded after 120000ms");
  });

  it("loads and renders the durable Session Event transcript only when reasoning opens", async () => {
    const response = runtimeSessionResponse(modelTimelineRun.runId);
    const resolveRuntimeSession = vi.fn(async () => response);
    const container = renderAgentRunPanel(
      modelTimelineRun,
      createI18n("en-US"),
      async () => null,
      resolveRuntimeSession
    );
    const details = container.querySelector<HTMLDetailsElement>(".agent-studio-editor__run-details");

    expect(resolveRuntimeSession).not.toHaveBeenCalled();
    act(() => details?.querySelector("summary")?.click());
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(resolveRuntimeSession).toHaveBeenCalledTimes(1);
    expect(resolveRuntimeSession).toHaveBeenCalledWith(modelTimelineRun.runId);
    expect(container.querySelector(".agent-runtime-session")).not.toBeNull();
    expect(container.textContent).toContain("runtime-session-panel");
    expect(container.textContent).toContain("test_harness");
    expect(container.textContent).toContain("Durable answer");
  });

  it("closes the reasoning drawer from click-away, its close icon, or the trigger", () => {
    const container = renderAgentRunPanel(modelTimelineRun);
    const details = container.querySelector<HTMLDetailsElement>(".agent-studio-editor__run-details");
    const summary = details?.querySelector("summary");
    const backdrop = details?.querySelector<HTMLButtonElement>(".agent-studio-editor__run-details-backdrop");
    const closeButton = details?.querySelector<HTMLButtonElement>(".agent-studio-editor__run-details-header button");

    expect(details?.open).toBe(false);

    act(() => summary?.click());
    expect(details?.open).toBe(true);
    expect(backdrop?.getAttribute("aria-label")).toBe("Close details panel");
    expect(closeButton?.getAttribute("aria-label")).toBe("Close details panel");

    act(() => backdrop?.click());
    expect(details?.open).toBe(false);

    act(() => summary?.click());
    expect(details?.open).toBe(true);
    act(() => closeButton?.click());
    expect(details?.open).toBe(false);

    act(() => summary?.click());
    expect(details?.open).toBe(true);
    act(() => summary?.click());
    expect(details?.open).toBe(false);
  });

  it("shows completed run status and elapsed duration in the timeline summary", () => {
    const container = renderAgentRunPanel({
      ...longTurnMemoryRun,
      runId: "run-completed-duration",
      status: "completed",
      answer: "Done.",
      trace: [
        {
          id: "trace-completed-start",
          type: "model_turn",
          createdAt: "2026-06-15T00:00:00.000Z",
          title: "Model turn 1 returned an answer.",
          status: "completed"
        },
        {
          id: "trace-completed-answer",
          type: "model_answer",
          createdAt: "2026-06-15T00:00:08.000Z",
          title: "Model returned final answer",
          status: "completed"
        }
      ]
    });

    expect(container.textContent).toContain("Processed 8s");
    expect(container.querySelector(".agent-studio-editor__run-status.completed")).not.toBeNull();
  });

  it("renders markdown answers as structured answer content", () => {
    const container = renderAgentRunPanel(markdownAnswerRun);
    const answer = container.querySelector(".agent-studio-editor__final-answer");
    const table = answer?.querySelector(".agent-studio-editor__answer-table");

    expect(answer?.querySelector("h3")?.textContent).toBe("Comparison Summary");
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll("thead th")).toHaveLength(4);
    expect(table?.textContent).toContain("Gross weight");
    expect(table?.querySelector("strong")?.textContent).toBe("Gross weight");
    expect(table?.querySelector("code")?.textContent).toBe("2457");
    expect(answer?.querySelector("blockquote")?.textContent).toContain("Use package count");
    expect(answer?.querySelector("ul")?.textContent).toContain("Review detail rows");
    expect(answer?.textContent).not.toContain("| Field | Invoice |");
  });

  it("renders Vega chart artifacts directly below the answer", () => {
    const container = renderAgentRunPanel({
      ...longTurnMemoryRun,
      runId: "run-visible-vega-chart",
      answer: [
        "The chart is ready.",
        "```json",
        JSON.stringify({
          $schema: "https://vega.github.io/schema/vega-lite/v5.json",
          data: { values: [{ category: "Implant", amount: 3200 }] },
          mark: "bar",
          encoding: {
            x: { field: "category", type: "nominal" },
            y: { field: "amount", type: "quantitative" }
          }
        }),
        "```"
      ].join("\n"),
      toolCalls: [
        {
          name: "agent.commands",
          permission: "read",
          ok: true,
          resultSummary: "Created Vega chart.",
          resultPreview: {
            artifact: {
              kind: "vega_chart",
              title: "Amount by category",
              xField: "category",
              yField: "amount",
              data: [
                { category: "Implant", amount: 3200 },
                { category: "Intervention", amount: 2850 }
              ]
            }
          }
        }
      ]
    });

    const visibleChart = container.querySelector(
      ".agent-studio-editor__answer-artifacts .agent-studio-editor__vega-chart"
    );
    expect(visibleChart).not.toBeNull();
    expect(visibleChart?.closest("details")).toBeNull();
    expect(container.querySelector(".agent-studio-editor__answer-code")).toBeNull();
    expect(container.textContent).not.toContain("vega-lite/v5.json");
  });

  it("renders governed CAD scene viewers below the answer and expands the drawing", () => {
    const container = renderAgentRunPanel({
      ...longTurnMemoryRun,
      runId: "run-visible-cad-preview",
      answer: "CAD evidence is ready.",
      toolCalls: [
        {
          name: "agent.cad",
          permission: "read",
          ok: true,
          resultSummary: "Inspected governed CAD drawing.",
          resultPreview: {
            artifact: {
              kind: "cad_scene",
              version: "cad-scene.v1",
              encoding: "gzip+base64",
              data: "H4sIAAAAAAAA/6tWKkstKs7Mz1OyUkpOTNEtTk7NS9UzVNKpBQAw5rSiHQAAAA==",
              drawingId: "cad-drawing:test",
              drawingSourceSha256: "a".repeat(64),
              fileName: "floor.dwg",
              relativePath: "drawings/floor.dwg",
              modelEntityCount: 8000,
              reachableEntityCount: 12000,
              layerCount: 182,
              blockCount: 193,
              compressedBytes: 49,
              uncompressedBytes: 55,
              complete: true
            }
          }
        }
      ]
    });

    const preview = container.querySelector(".agent-studio-editor__cad-preview");
    expect(preview).not.toBeNull();
    expect(preview?.querySelector("img")).toBeNull();
    expect(preview?.textContent).toContain("drawings/floor.dwg");
    expect(preview?.textContent).toContain("12,000");
    expect(preview?.textContent).toContain("182");
    expect(preview?.textContent).toContain("complete scene");

    act(() => {
      preview?.querySelector<HTMLButtonElement>("header button")?.click();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("restores governed CAD scene viewers from persisted tool-result references", async () => {
    const resolveToolResult = vi.fn(
      async () =>
        ({
          result: {
            artifact: {
              kind: "cad_scene",
              version: "cad-scene.v1",
              encoding: "gzip+base64",
              data: "H4sIAAAAAAAA/6tWKkstKs7Mz1OyUkpOTNEtTk7NS9UzVNKpBQAw5rSiHQAAAA==",
              drawingId: "cad-drawing:history",
              drawingSourceSha256: "b".repeat(64),
              fileName: "history-floor.dwg",
              relativePath: "drawings/history-floor.dwg",
              modelEntityCount: 9000,
              reachableEntityCount: 13000,
              layerCount: 190,
              blockCount: 200,
              compressedBytes: 49,
              uncompressedBytes: 55,
              complete: true
            }
          }
        }) as ToolResultRecord
    );
    const container = renderAgentRunPanel(
      {
        ...longTurnMemoryRun,
        runId: "run-restored-cad-preview",
        answer: "Persisted CAD evidence is ready.",
        toolCalls: [
          {
            name: "agent.cad",
            permission: "read",
            ok: true,
            resultSummary: "Inspected governed CAD drawing.",
            resultRef: {
              resultId: "cad-result-history",
              path: "tool-results/cad-result-history.json",
              bytes: 512,
              sha256: "c".repeat(64)
            }
          }
        ]
      },
      createI18n("en-US"),
      resolveToolResult
    );

    expect(container.querySelector(".agent-studio-editor__cad-preview")).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(resolveToolResult).toHaveBeenCalledWith("cad-result-history");
    expect(container.querySelector(".agent-studio-editor__cad-preview")?.textContent).toContain(
      "drawings/history-floor.dwg"
    );
  });

  it("starts project resource listing and resource file reads collapsed with raw result access", () => {
    const container = renderAgentRunPanel(resourceEvidenceRun);
    const resourceStep = container.querySelector<HTMLDetailsElement>(
      'details[data-tool-name="agent.list_project_resources"]'
    );
    const fileStep = container.querySelector<HTMLDetailsElement>('details[data-tool-name="agent.read_resource_file"]');
    const queryStep = container.querySelector<HTMLDetailsElement>('details[data-tool-name="agent.query_objects"]');

    expect(resourceStep?.open).toBe(false);
    expect(fileStep?.open).toBe(false);
    expect(queryStep?.open).toBe(false);
    expect(resourceStep?.querySelector("summary")?.textContent).toContain("List project resources");
    expect(resourceStep?.querySelector("summary")?.textContent).toContain("View raw");
    expect(fileStep?.querySelector("summary")?.textContent).toContain("Read resource file");
    expect(fileStep?.querySelector("summary")?.textContent).toContain("View raw");
  });

  it("renders long-turn memory frame evidence as guarded source media links", () => {
    const container = renderAgentRunPanel(longTurnMemoryRun);

    const image = container.querySelector<HTMLImageElement>(".agent-studio-editor__memory-frame-result img");
    const sourceLink = container.querySelector<HTMLAnchorElement>(".agent-studio-editor__memory-frame-source");

    expect(container.textContent).toContain(
      "Retrieved 1 long-turn memory chunk(s) from video-frame-groups using vector search."
    );
    expect(container.textContent).toContain("tourgpt-siglip2");
    expect(container.textContent).toContain("Open source");
    expect(container.textContent).not.toContain("sql:");
    expect(image?.alt).toBe("Long-turn memory tutorial frame group 20:20-20:29");
    expect(image?.getAttribute("src")).toBe(expectedSourceMediaUrl);
    expect(sourceLink?.getAttribute("href")).toBe(expectedSourceMediaUrl);
    expect(sourceLink?.getAttribute("target")).toBe("_blank");
    expect(sourceLink?.getAttribute("rel")).toBe("noreferrer");
  });

  it("renders resume checkpoint context from run trace", () => {
    const container = renderAgentRunPanel(resumedRun);

    expect(container.textContent).toContain("Resume checkpoint");
    expect(container.textContent).toContain("agent-plan:model");
    expect(container.textContent).toContain("2 reused node(s)");
    expect(container.textContent).toContain("Reused read tool checkpoint for agent.query_objects");
  });

  it("renders knowledge source summaries from the instruction trace", () => {
    const container = renderAgentRunPanel(notepadKnowledgeRun);

    expect(container.textContent).toContain("Documentation context used");
    expect(container.textContent).toContain("2 bound documentation source(s) were injected before the answer.");
    expect(container.textContent).toContain("Runtime knowledge sources");
    expect(container.textContent).toContain("Notepad Support Policy");
    expect(container.textContent).toContain("Support Policy");
    expect(container.textContent).toContain("notepad-resource");
    expect(container.textContent).toContain("Dataset Equipment Dataset");
    expect(container.textContent).toContain("Equipment Dataset");
    expect(container.textContent).toContain("dataset-resource");
    expect(container.textContent).not.toContain("Refunds require supervisor approval.");
    expect(container.textContent).not.toContain("Dataset body should stay out of trace metadata.");
  });

  it("renders automatic retrieval diagnostics from instruction trace metadata", () => {
    const container = renderAgentRunPanel(automaticRetrievalRun);

    expect(container.textContent).toContain("Automatic retrieval");
    expect(container.textContent).toContain("2 context(s), 2 chunk(s), 1 issue(s).");
    expect(container.textContent).toContain("International school policy");
    expect(container.textContent).toContain("vector search");
    expect(container.textContent).toContain("2 chunk(s)");
    expect(container.textContent).toContain("limit 4");
    expect(container.textContent).toContain("Embedding: local-memory-embedding");
    expect(container.textContent).toContain("Source: AIP Control");
    expect(container.textContent).toContain("Provider: local");
    expect(container.textContent).toContain("Dataset: international-school");
    expect(container.textContent).toContain("Index: platform_long_turn_memory");
    expect(container.textContent).toContain("Failed: embedding endpoint unavailable");
    expect(container.textContent).not.toContain(
      "Automatic retrieval context retrieved from embedding-backed long-turn memory."
    );
  });

  it("keeps zero-hit automatic retrieval labeled as vector search when embedding ran", () => {
    const container = renderAgentRunPanel(zeroHitVectorRetrievalRun);

    expect(container.textContent).toContain("Automatic retrieval");
    expect(container.textContent).toContain("1 context(s), 0 chunk(s) injected.");
    expect(container.textContent).toContain("Long-term memory vector search");
    expect(container.textContent).toContain("vector search");
    expect(container.textContent).not.toContain("keyword fallback");
    expect(container.textContent).toContain("Embedding: tourgpt-siglip2");
    expect(container.textContent).toContain("Source: AIP Control");
    expect(container.textContent).toContain("Provider: local");
  });

  it("renders platform awareness metadata from the instruction trace", () => {
    const container = renderAgentRunPanel(platformAwarenessRun);

    expect(container.textContent).toContain("Platform awareness loaded");
    expect(container.textContent).toContain("2 account project(s), 5 current-project resource(s).");
    expect(container.textContent).toContain("Project: Manufacturing Ops (project-one)");
    expect(container.textContent).toContain("Index: application, tool");
    expect(container.textContent).not.toContain("Context tool:");
  });

  it("renders Workshop catalog tool results as structured app summaries", () => {
    const container = renderAgentRunPanel(workshopCatalogRun);

    const catalog = container.querySelector(".agent-studio-editor__workshop-catalog");

    expect(catalog).not.toBeNull();
    expect(container.textContent).toContain("List Workshop apps");
    expect(container.textContent).toContain("Published apps");
    expect(container.textContent).toContain("Draft apps");
    expect(container.textContent).toContain("Supplier Risk Workshop");
    expect(container.textContent).toContain("supply-chain-control-route-workshop");
    expect(container.textContent).toContain("Route Part Workshop");
    expect(container.textContent).toContain("project-one-workshop-draft");
    expect(container.textContent).toContain("8");
    expect(container.textContent).toContain("Widgets");
    expect(container.textContent).toContain("4");
    expect(container.textContent).toContain("Variables");
  });

  it("renders Analysis, SQL Studio, and Model Studio catalogs as structured tool results", () => {
    const container = renderAgentRunPanel(platformCatalogRun);

    const catalogs = container.querySelectorAll(".agent-studio-editor__platform-catalog");

    expect(catalogs).toHaveLength(3);
    expect(container.textContent).toContain("List Analysis workspaces");
    expect(container.textContent).toContain("Object metrics");
    expect(container.textContent).toContain("Supplier object metrics");
    expect(container.textContent).toContain("supplier-scenario");
    expect(container.textContent).toContain("List SQL Studio workspaces");
    expect(container.textContent).toContain("Analytics tables");
    expect(container.textContent).toContain("Supplier risk worksheet");
    expect(container.textContent).toContain("supplier_risk_daily");
    expect(container.textContent).toContain("List Model Studio workspaces");
    expect(container.textContent).toContain("Demand forecast model");
    expect(container.textContent).toContain("train-demand-forecast");
  });

  it("renders platform catalog row metadata through Japanese i18n", () => {
    const i18n = createI18n("ja-JP");
    const container = renderAgentRunPanel(platformCatalogRun, i18n);

    expect(container.textContent).toContain(i18n.t("agentStudio.tool.listSqlStudio"));
    expect(container.textContent).toContain(
      i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(1200),
        label: i18n.t("agentStudio.platformCatalog.count.rows")
      })
    );
    expect(container.textContent).toContain(
      i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(8),
        label: i18n.t("agentStudio.platformCatalog.count.columns")
      })
    );
    expect(container.textContent).toContain(
      i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(18),
        label: i18n.t("agentStudio.platformCatalog.count.features")
      })
    );
    expect(container.textContent).toContain(i18n.t("agentStudio.platformCatalog.modelStudioTrainingJobs"));
    expect(container.textContent).not.toContain("List SQL Studio workspaces");
    expect(container.textContent).not.toContain("rows");
    expect(container.textContent).not.toContain("columns");
    expect(container.textContent).not.toContain("features");
    expect(container.textContent).not.toContain("?????????");
  });

  it("renders SQL query preview labels through Japanese i18n", () => {
    const i18n = createI18n("ja-JP");
    const container = renderAgentRunPanel(sqlQueryRun, i18n);

    expect(container.textContent).toContain(i18n.t("agentStudio.queriedObjectsWithSql"));
    expect(container.textContent).toContain(i18n.t("agentStudio.sqlLabel"));
    expect(container.textContent).toContain("select supplier_id, risk_level from supplier_risk_daily");
    expect(container.textContent).toContain("supplier-one");
    expect(container.textContent).toContain("high");
    expect(container.textContent).not.toContain("sql:");
  });

  it("renders generic platform catalogs for remaining awareness tools", () => {
    const container = renderAgentRunPanel(genericPlatformCatalogRun);

    const catalogs = container.querySelectorAll(".agent-studio-editor__platform-catalog");

    expect(catalogs).toHaveLength(3);
    expect(container.textContent).toContain("List Data Connections");
    expect(container.textContent).toContain("Windchill WRS source");
    expect(container.textContent).toContain("windchill-source");
    expect(container.textContent).toContain("List pipelines");
    expect(container.textContent).toContain("Supplier risk pipeline");
    expect(container.textContent).toContain("supplier-risk-graph");
    expect(container.textContent).toContain("List code workspaces");
    expect(container.textContent).toContain("Supply app repository");
    expect(container.textContent).toContain("supply-app-repo");
  });

  it("renders generic platform catalog labels through Japanese i18n", () => {
    const i18n = createI18n("ja-JP");
    const container = renderAgentRunPanel(genericPlatformCatalogRun, i18n);

    expect(container.textContent).toContain(i18n.t("agentStudio.platformCatalog.structuredSummary"));
    expect(container.textContent).toContain(i18n.t("agentStudio.platformCatalog.generic.sourceInstances"));
    expect(container.textContent).toContain(i18n.t("agentStudio.platformCatalog.generic.graphs"));
    expect(container.textContent).toContain(i18n.t("agentStudio.platformCatalog.generic.repositories"));
    expect(container.textContent).toContain(
      i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(2),
        label: i18n.t("agentStudio.platformCatalog.count.sources")
      })
    );
    expect(container.textContent).toContain(
      i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(1),
        label: i18n.t("agentStudio.platformCatalog.count.syncs")
      })
    );
    expect(container.textContent).toContain(
      i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(2),
        label: i18n.t("agentStudio.platformCatalog.count.branches")
      })
    );
    expect(container.textContent).not.toContain("Listed 1 visible Data Connection");
    expect(container.textContent).not.toContain("Source instances");
    expect(container.textContent).not.toContain("Repositories");
  });

  it("renders runtime state and resource management snapshots as structured tool results", () => {
    const container = renderAgentRunPanel(runtimeOperationsRun);

    const catalogs = container.querySelectorAll(".agent-studio-editor__platform-catalog");

    expect(catalogs).toHaveLength(2);
    expect(container.textContent).toContain("List runtime state");
    expect(container.textContent).toContain("Runtime jobs");
    expect(container.textContent).toContain("queued-route-job");
    expect(container.textContent).toContain("Provider usage windows");
    expect(container.textContent).toContain("List resource management");
    expect(container.textContent).toContain("AIP usage");
    expect(container.textContent).toContain("registered-chat-model-mini");
    expect(container.textContent).toContain("Resource queues");
    expect(container.textContent).toContain("runtime-agent:agent-memory-demo");
  });

  it("renders platform search and resource file evidence as structured tool results", () => {
    const container = renderAgentRunPanel(platformEvidenceRun);

    const catalogs = container.querySelectorAll(".agent-studio-editor__platform-catalog");
    const filePreview = container.querySelector(".agent-studio-editor__file-evidence pre");

    expect(catalogs).toHaveLength(2);
    expect(container.textContent).toContain("Search platform context");
    expect(container.textContent).toContain("Platform context results");
    expect(container.textContent).toContain("Supplier runbook");
    expect(container.textContent).toContain("resource-one");
    expect(container.textContent).toContain("Read resource file");
    expect(container.textContent).toContain("route-agent-doc.md");
    expect(container.textContent).toContain("sha256:sha-route-ag");
    expect(filePreview?.textContent).toContain("supplier runbook requires approval before routing changes.");
  });
});

const sourceUri = "movie/howtoaddlongturnmemory_frame_sheets/howtoaddlongturnmemory_group_122_1220-1229s.jpg";
const expectedSourceMediaUrl = `/api/memory/long-turn/source-media?projectId=demo-manufacturing-ops&resourceId=runtime-agent%3Aagent-memory-demo&resourceType=runtime-agent&indexId=platform_long_turn_memory&sourceUri=${encodeURIComponent(sourceUri)}`;

const longTurnMemoryRun = {
  ok: true,
  kind: "agent_test_run",
  generatedAt: "2026-06-15T00:00:00.000Z",
  runId: "run-long-memory",
  agentId: "agent-memory-demo",
  projectId: "demo-manufacturing-ops",
  resourceId: "runtime-agent:agent-memory-demo",
  resourceType: "runtime-agent",
  projectBinding: {
    projectId: "demo-manufacturing-ops",
    resourceId: "runtime-agent:agent-memory-demo",
    resourceType: "runtime-agent"
  },
  status: "completed",
  input: "Which frames show the saved agent test run and publishing flow?",
  answer: "The strongest evidence is in the 20:20-20:29 frame group.",
  toolCalls: [
    {
      name: "agent.search_long_turn_memory",
      permission: "read",
      ok: true,
      resultSummary: "Retrieved 1 long-turn memory chunk(s) from video-frame-groups using vector search.",
      resultPreview: {
        projectId: "demo-manufacturing-ops",
        resourceId: "runtime-agent:agent-memory-demo",
        resourceType: "runtime-agent",
        indexId: "platform_long_turn_memory",
        query: "Which frames show the saved agent test run and publishing flow?",
        rows: [
          {
            title: "Long-turn memory tutorial frame group 20:20-20:29",
            documentId: "video-frame-groups:1220-1229",
            chunkId: "video-frame-groups:1220-1229#chunk-0",
            score: 0.88,
            embeddingModelId: "tourgpt-siglip2",
            sourceUri
          }
        ]
      }
    }
  ],
  trace: [],
  validation: {
    ok: true,
    generatedAt: "2026-06-15T00:00:00.000Z",
    summary: {
      variables: 0,
      objectSetVariables: 0,
      savedObjectSets: 0,
      errors: 0,
      warnings: 0
    },
    issues: []
  },
  audit: {
    actor: "admin",
    persisted: false,
    variables: 0,
    objectSets: 0
  }
} satisfies PlatformAgentTestRunResponse;

const failedRuntimeRun = {
  ...longTurnMemoryRun,
  runId: "run-failed-runtime",
  status: "failed",
  input: "Compare invoice.xlsx with the export declaration.",
  answer: "Agent run failed before producing a final model answer.\n\nError: Missing choices[0].message.content",
  toolCalls: [],
  llm: {
    used: false,
    dryRun: false,
    model: "deepseek-v4-pro",
    provider: "deepseek",
    error: "Missing choices[0].message.content"
  },
  trace: [
    {
      id: "trace-runtime-failed",
      type: "runtime_error",
      createdAt: "2026-06-15T00:00:00.000Z",
      title: "Agent run failed",
      status: "failed",
      error: "Missing choices[0].message.content"
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const modelTimelineRun = {
  ...longTurnMemoryRun,
  runId: "run-model-timeline",
  status: "failed",
  input: "Read invoice.xlsx and then call the comparison logic.",
  answer:
    "Agent run failed before producing a final model answer.\n\nError: agent runtime wall-clock budget exceeded after 120000ms",
  toolCalls: [],
  trace: [
    {
      id: "trace-model-turn",
      type: "model_turn",
      createdAt: "2026-06-15T00:00:00.000Z",
      title: "Model turn 1 requested 1 tool call(s).",
      status: "completed",
      output: {
        content: "I will inspect the uploaded files first.",
        finishReason: "tool_calls",
        toolCalls: [
          {
            id: "tool-call-one",
            name: "agent_read_resource_file",
            arguments: {
              fileName: "invoice.xlsx",
              sample: true
            }
          }
        ]
      },
      metadata: {
        turn: 1,
        providerCalls: 1,
        finishReason: "tool_calls",
        toolCallCount: 1,
        toolNames: ["agent_read_resource_file"]
      }
    },
    {
      id: "trace-model-tool-call",
      type: "model_tool_call",
      createdAt: "2026-06-15T00:00:01.000Z",
      title: "Requested agent.read_resource_file",
      status: "completed",
      toolName: "agent.read_resource_file"
    },
    {
      id: "trace-tool-execution",
      type: "tool_execution",
      createdAt: "2026-06-15T00:00:02.000Z",
      title: "Executing agent.read_resource_file",
      status: "completed",
      toolName: "agent.read_resource_file",
      durationMs: 80
    },
    {
      id: "trace-runtime-error",
      type: "runtime_error",
      createdAt: "2026-06-15T00:02:00.000Z",
      title: "Agent run failed",
      status: "failed",
      error: "agent runtime wall-clock budget exceeded after 120000ms"
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const markdownAnswerRun = {
  ...longTurnMemoryRun,
  runId: "run-markdown-answer",
  input: "Compare a few fields.",
  answer:
    "## Comparison Summary\n\n| Field | Invoice | Declaration | Result |\n|---|---|---|---|\n| **Gross weight** | `2457` | `2457` | Match |\n| Net weight | 1570.535 | 1570.535 | Match |\n\n> Use package count when comparing declaration pieces.\n\n- Review detail rows",
  toolCalls: [],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const automaticRetrievalRun = {
  ...longTurnMemoryRun,
  runId: "run-automatic-retrieval",
  input: "How should admissions answer a bilingual policy question?",
  answer: "Use the retrieved policy guidance.",
  toolCalls: [],
  trace: [
    {
      id: "trace-read-instructions",
      type: "read_instructions",
      createdAt: "2026-07-04T00:00:00.000Z",
      title: "Read instructions",
      status: "completed",
      metadata: {
        automaticRetrievalContextCount: 2,
        automaticRetrievalResultCount: 2,
        automaticRetrievalErrorCount: 1,
        automaticRetrievalContexts: [
          {
            contextId: "international-school-policy",
            title: "International school policy",
            sourceType: "long_turn_memory",
            status: "completed",
            retrieval: "vector",
            resultCount: 2,
            requestedLimit: 4,
            embeddingStatus: "embedded",
            embeddingEndpointSource: "aip_control",
            embeddingModel: "local-memory-embedding",
            embeddingModelId: "local-memory-embedding",
            embeddingProvider: "local",
            scoreThreshold: 0.2,
            maxContextChars: 4000,
            projectId: "official-demo-project",
            datasetId: "international-school",
            indexId: "platform_long_turn_memory"
          },
          {
            contextId: "teacher-handbook",
            title: "Teacher handbook",
            sourceType: "long_turn_memory",
            status: "failed",
            error: "embedding endpoint unavailable",
            projectId: "official-demo-project",
            datasetId: "teacher-handbook",
            indexId: "platform_long_turn_memory"
          }
        ]
      }
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const zeroHitVectorRetrievalRun = {
  ...longTurnMemoryRun,
  runId: "run-zero-hit-vector-retrieval",
  input: "Confirm the configured academic integrity role.",
  answer: "The configured role is active.",
  toolCalls: [],
  trace: [
    {
      id: "trace-read-instructions-zero-hit-vector",
      type: "read_instructions",
      createdAt: "2026-07-04T00:00:00.000Z",
      title: "Read instructions",
      status: "completed",
      metadata: {
        automaticRetrievalContextCount: 1,
        automaticRetrievalResultCount: 0,
        automaticRetrievalErrorCount: 0,
        automaticRetrievalContexts: [
          {
            contextId: "long-turn-memory-vector-search",
            title: "Long-term memory vector search",
            sourceType: "long_turn_memory",
            status: "completed",
            retrieval: "vector",
            resultCount: 0,
            requestedLimit: 5,
            embeddingStatus: "embedded",
            embeddingEndpointSource: "aip_control",
            embeddingModel: "google/siglip2-base-patch16-224",
            embeddingModelId: "tourgpt-siglip2",
            embeddingProvider: "local",
            scoreThreshold: 0,
            maxContextChars: 6000,
            projectId: "official-demo-project",
            indexId: "platform_long_turn_memory"
          }
        ]
      }
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const resourceEvidenceRun = {
  ...longTurnMemoryRun,
  runId: "run-resource-evidence",
  answer: "invoice.xlsx is readable.",
  toolCalls: [
    {
      name: "agent.list_project_resources",
      permission: "read",
      ok: true,
      resultSummary: "Listed 30 visible resource(s) across 1 project(s).",
      resultRef: {
        resultId: "tool-result-list-resources",
        path: "agent-runs/run-resource-evidence/list-project-resources.json",
        bytes: 2048,
        sha256: "0123456789abcdef"
      }
    },
    {
      name: "agent.read_resource_file",
      permission: "read",
      ok: true,
      resultSummary: "Read invoice.xlsx.",
      resultRef: {
        resultId: "tool-result-read-resource-file",
        path: "agent-runs/run-resource-evidence/read-resource-file.json",
        bytes: 4096,
        sha256: "abcdef0123456789"
      },
      resultPreview: {
        file: {
          fileName: "invoice.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        },
        extraction: { format: "xlsx" },
        textPreview: "[Sheet: Invoice]\nDescription\tQTY\tAmount",
        truncated: true
      }
    },
    {
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Queried one object row.",
      resultPreview: {
        query: "select id from invoice_rows",
        columns: ["id"],
        rows: [{ id: "invoice-row-1" }]
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const sqlQueryRun = {
  ...longTurnMemoryRun,
  runId: "run-sql-query",
  answer: "The supplier risk table returned one matching supplier.",
  toolCalls: [
    {
      name: "agent.query_objects",
      permission: "read",
      ok: true,
      resultSummary: "Queried Supplier objects with SQL.",
      resultPreview: {
        query: "select supplier_id, risk_level from supplier_risk_daily",
        columns: ["supplier_id", "risk_level"],
        rows: [
          {
            supplier_id: "supplier-one",
            risk_level: "high"
          }
        ]
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const resumedRun = {
  ...longTurnMemoryRun,
  runId: "run-resumed",
  answer: "The resumed run reused prior checkpoints before answering.",
  trace: [
    {
      id: "trace-resume",
      type: "resume_context",
      createdAt: "2026-06-15T00:00:00.000Z",
      title: "Loaded compacted resume context",
      status: "completed",
      metadata: {
        resumeNodeId: "agent-plan:model",
        reusedNodeIds: ["agent-plan:validate", "agent-plan:schema"]
      }
    },
    {
      id: "trace-tool-reused",
      type: "tool_result",
      createdAt: "2026-06-15T00:00:01.000Z",
      title: "Reused read tool checkpoint for agent.query_objects",
      status: "skipped",
      toolName: "agent.query_objects"
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const notepadKnowledgeRun = {
  ...longTurnMemoryRun,
  runId: "run-notepad-knowledge",
  answer: "Use the documented support policy.",
  toolCalls: [],
  trace: [
    {
      id: "trace-read",
      type: "read_instructions",
      createdAt: "2026-06-15T00:00:00.000Z",
      title: "Read instructions",
      status: "completed",
      metadata: {
        knowledgeSourceCount: 2,
        knowledgeSources: [
          {
            sourceType: "notepad",
            sourceId: "notepad:project-one:notepad-resource",
            title: "Support Policy",
            projectId: "project-one",
            resourceId: "notepad-resource",
            resourceType: "runtime-notepad",
            content: "Refunds require supervisor approval."
          },
          {
            sourceType: "dataset",
            sourceId: "dataset:project-one:dataset-resource",
            title: "Equipment Dataset",
            projectId: "project-one",
            resourceId: "dataset-resource",
            resourceType: "upload-files",
            content: "Dataset body should stay out of trace metadata."
          }
        ]
      }
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const platformAwarenessRun = {
  ...longTurnMemoryRun,
  runId: "run-platform-awareness",
  answer: "I can see the scoped account and project context.",
  toolCalls: [],
  trace: [
    {
      id: "trace-read-awareness",
      type: "read_instructions",
      createdAt: "2026-06-15T00:00:00.000Z",
      title: "Read instructions",
      status: "completed",
      metadata: {
        platformAwareness: {
          accountProjectCount: 2,
          projectId: "project-one",
          projectName: "Manufacturing Ops",
          resourceCount: 5,
          resourcePreviewCount: 3,
          globalIndexResultCount: 4,
          globalIndexKinds: ["application", "tool"]
        }
      }
    }
  ]
} satisfies PlatformAgentTestRunResponse;

const workshopCatalogRun = {
  ...longTurnMemoryRun,
  runId: "run-workshop-catalog",
  answer: "I found the Workshop app catalog.",
  toolCalls: [
    {
      name: "agent.list_workshop",
      permission: "read",
      ok: true,
      resultSummary: "Listed 2 Workshop draft(s), 2 published app(s), and 8 widget(s).",
      resultPreview: {
        ok: true,
        kind: "workshop_catalog",
        scope: "account",
        projectIds: ["project-one", "supply-chain-control"],
        draftCount: 2,
        publishedCount: 2,
        appCount: 4,
        widgetCount: 8,
        objectVariableCount: 4,
        dataSourceCount: 4,
        actionCount: 2,
        savedObjectSetCount: 2,
        validationErrorCount: 0,
        validationWarningCount: 0,
        published: [
          {
            appId: "supply-chain-control-route-workshop",
            draftId: "supply-chain-control-workshop-draft",
            projectId: "supply-chain-control",
            title: "Supplier Risk Workshop",
            version: 7,
            draftVersion: 4,
            widgetCount: 2,
            objectVariableCount: 1,
            sharePolicy: { mode: "project_members" },
            validationErrorCount: 0,
            validationWarningCount: 0
          }
        ],
        drafts: [
          {
            appId: "project-one-route-workshop",
            draftId: "project-one-workshop-draft",
            projectId: "project-one",
            title: "Route Part Workshop",
            version: 3,
            widgetCount: 2,
            objectVariableCount: 1,
            dataSourceCount: 1,
            validationErrorCount: 0,
            validationWarningCount: 0
          }
        ]
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const platformCatalogRun = {
  ...longTurnMemoryRun,
  runId: "run-platform-catalogs",
  answer: "I inspected the Analysis, SQL Studio, and Model Studio workspaces.",
  toolCalls: [
    {
      name: "agent.list_analysis",
      permission: "read",
      ok: true,
      resultSummary: "Listed 1 Analysis workspace, 1 object metric, 1 relationship metric, and 1 scenario metric.",
      resultPreview: {
        ok: true,
        kind: "analysis_catalog",
        scope: "account",
        projectIds: ["supply-chain-control"],
        workspaceCount: 1,
        objectMetricCount: 1,
        relationshipMetricCount: 1,
        scenarioMetricCount: 1,
        savedObjectSetCount: 1,
        totalSamples: 240,
        objects: [
          {
            projectId: "supply-chain-control",
            objectTypeId: "supplier",
            label: "Supplier object metrics",
            propertyCount: 12,
            linkCount: 3,
            sampleCount: 240,
            objectSet: { savedObjectSetId: "supplier-high-risk-set" }
          }
        ],
        relationships: [
          {
            projectId: "supply-chain-control",
            linkTypeId: "supplier_to_part",
            label: "Supplier to part",
            fromObjectTypeId: "supplier",
            toObjectTypeId: "part",
            implemented: true,
            sampleCount: 180
          }
        ],
        scenarios: [
          {
            projectId: "supply-chain-control",
            scenarioId: "supplier-scenario",
            title: "Supplier risk scenario",
            status: "ready",
            riskLevel: "high",
            objectTypeIds: ["supplier", "part"]
          }
        ]
      }
    },
    {
      name: "agent.list_sql_studio",
      permission: "read",
      ok: true,
      resultSummary: "Listed 1 SQL Studio workspace, 1 table, 1 worksheet, and 1 build.",
      resultPreview: {
        ok: true,
        kind: "sql_studio_catalog",
        scope: "account",
        projectIds: ["supply-chain-control"],
        workspaceCount: 1,
        tableCount: 1,
        rawTableCount: 0,
        analyticsTableCount: 1,
        worksheetCount: 1,
        historyCount: 1,
        buildCount: 1,
        lineageNodeCount: 2,
        lineageEdgeCount: 1,
        tables: [
          {
            projectId: "supply-chain-control",
            tableId: "supplier_risk_daily",
            name: "Supplier risk daily",
            folder: "analytics_tables",
            rowCount: 1200,
            columnCount: 8,
            updatedAt: "2026-06-19T08:00:00.000Z"
          }
        ],
        worksheets: [
          {
            projectId: "supply-chain-control",
            worksheetId: "supplier-risk-worksheet",
            name: "Supplier risk worksheet",
            scope: "project",
            location: "/analytics/supplier",
            version: 4,
            sqlPreview: "select * from supplier_risk_daily"
          }
        ],
        builds: [
          {
            projectId: "supply-chain-control",
            buildId: "supplier-risk-build",
            datasetId: "supplier_risk_daily",
            datasetName: "Supplier risk daily",
            status: "succeeded",
            startedAt: "2026-06-19T08:00:00.000Z",
            stageCount: 3
          }
        ]
      }
    },
    {
      name: "agent.list_model_studio",
      permission: "read",
      ok: true,
      resultSummary: "Listed 1 Model Studio workspace, 1 model, 1 version, and 1 training job.",
      resultPreview: {
        ok: true,
        kind: "model_studio_catalog",
        scope: "account",
        projectIds: ["supply-chain-control"],
        workspaceCount: 1,
        modelCount: 1,
        publishedModelCount: 1,
        versionCount: 1,
        trainingJobCount: 1,
        runningJobCount: 0,
        failedJobCount: 0,
        models: [
          {
            projectId: "supply-chain-control",
            modelId: "demand-forecast-model",
            name: "Demand forecast model",
            status: "published",
            taskType: "forecasting",
            latestVersionId: "demand-forecast-v7",
            versionCount: 7,
            consumerCount: 2
          }
        ],
        trainingJobs: [
          {
            projectId: "supply-chain-control",
            jobId: "train-demand-forecast",
            name: "Train demand forecast",
            status: "succeeded",
            framework: "xgboost",
            featureCount: 18,
            targetColumn: "demand",
            outputModelId: "demand-forecast-model"
          }
        ]
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const genericPlatformCatalogRun = {
  ...longTurnMemoryRun,
  runId: "run-generic-platform-catalogs",
  answer: "I inspected the remaining platform catalogs.",
  toolCalls: [
    {
      name: "agent.list_data_connections",
      permission: "read",
      ok: true,
      resultSummary: "Listed 1 visible Data Connection source instance, 1 sync, and 1 webhook.",
      resultPreview: {
        ok: true,
        kind: "data_connection_catalog",
        scope: "account",
        projectIds: ["supply-chain-control"],
        summary: {
          sourceInstances: 1,
          syncs: 1,
          webhooks: 1
        },
        sourceInstances: [
          {
            sourceId: "windchill-source",
            name: "Windchill WRS source",
            projectId: "supply-chain-control",
            status: "connected",
            kind: "windchill_wrs",
            syncCount: 1,
            webhookCount: 1
          }
        ]
      }
    },
    {
      name: "agent.list_pipelines",
      permission: "read",
      ok: true,
      resultSummary: "Listed 1 pipeline graph.",
      resultPreview: {
        ok: true,
        kind: "pipeline_catalog",
        scope: "account",
        projectIds: ["supply-chain-control"],
        graphCount: 1,
        summary: {
          sources: 2,
          syncs: 1,
          outputs: 1
        },
        graphs: [
          {
            graphId: "supplier-risk-graph",
            title: "Supplier risk pipeline",
            projectId: "supply-chain-control",
            status: "ready",
            sourceCount: 2,
            outputCount: 1
          }
        ]
      }
    },
    {
      name: "agent.list_code",
      permission: "read",
      ok: true,
      resultSummary: "Listed 1 code repository.",
      resultPreview: {
        ok: true,
        kind: "code_catalog",
        scope: "account",
        projectIds: ["supply-chain-control"],
        repositoryCount: 1,
        branchCount: 2,
        checkCount: 1,
        buildCount: 1,
        repositories: [
          {
            repoId: "supply-app-repo",
            name: "Supply app repository",
            projectId: "supply-chain-control",
            status: "active",
            branchCount: 2,
            checkCount: 1,
            buildCount: 1
          }
        ]
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const runtimeOperationsRun = {
  ...longTurnMemoryRun,
  runId: "run-runtime-operations",
  answer: "I inspected runtime and resource operations.",
  toolCalls: [
    {
      name: "agent.list_runtime_state",
      permission: "read",
      ok: true,
      resultSummary: "Listed runtime state for agent agent-memory-demo: 1 run, 1 job, 1 harness suite.",
      resultPreview: {
        ok: true,
        agentId: "agent-memory-demo",
        limit: 5,
        runs: {
          total: 1,
          runs: [
            {
              runId: "agent-run-previous",
              input: "Summarize supplier risk.",
              status: "completed",
              createdAt: "2026-06-19T08:00:00.000Z",
              toolCallCount: 4,
              feedbackCount: 1
            }
          ]
        },
        jobs: {
          total: 1,
          statusCounts: { queued: 1, running: 0, failed: 0 },
          jobs: [
            {
              jobId: "queued-route-job",
              status: "queued",
              projectId: "supply-chain-control",
              resourceId: "runtime-agent:agent-memory-demo",
              createdAt: "2026-06-19T08:10:00.000Z",
              progress: { completedSteps: 2 }
            }
          ]
        },
        harness: {
          suiteTotal: 1,
          runTotal: 1,
          suites: [
            {
              suiteId: "supplier-harness-suite",
              name: "Supplier harness suite",
              status: "ready",
              updatedAt: "2026-06-19T08:05:00.000Z",
              caseCount: 3
            }
          ]
        },
        providerUsage: {
          provider: "openai",
          model: "registered-chat-model-mini",
          windows: [
            {
              windowId: "provider-window-minute",
              label: "Last minute",
              requests: 5,
              totalTokens: 1900,
              rateLimitHits: 1
            }
          ]
        }
      }
    },
    {
      name: "agent.list_resource_management",
      permission: "read",
      ok: true,
      resultSummary: "Listed Resource Management snapshot: 5 AIP requests, 1 queue.",
      resultPreview: {
        ok: true,
        scope: "account",
        projectIds: ["project-one", "supply-chain-control"],
        aipUsage: {
          status: "connected",
          totals: {
            requests: 5,
            promptTokens: 1200,
            completionTokens: 700,
            totalTokens: 1900,
            rateLimitHits: 1,
            projectCount: 2
          },
          records: [
            {
              usageId: "route-usage-project-one",
              recordedAt: "2026-06-19T00:00:00.000Z",
              projectId: "project-one",
              resourceId: "runtime-agent:agent-memory-demo",
              modelId: "registered-chat-model-mini",
              requestCount: 5,
              totalTokens: 1900,
              rateLimitHits: 1
            }
          ]
        },
        resourceQueues: {
          totalQueued: 3,
          queues: [
            {
              queueId: "agent-runtime-queue",
              name: "Agent runtime queue",
              projectId: "project-one",
              resourceId: "runtime-agent:agent-memory-demo",
              resourceType: "runtime-agent",
              status: "healthy",
              queued: 2,
              running: 1,
              failed: 0
            }
          ]
        }
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;

const platformEvidenceRun = {
  ...longTurnMemoryRun,
  runId: "run-platform-evidence",
  answer: "I found the supplier runbook and opened the attached file.",
  toolCalls: [
    {
      name: "agent.search_platform_context",
      permission: "read",
      ok: true,
      resultSummary: "Found 1 platform context item(s) for supplier runbook.",
      resultPreview: {
        ok: true,
        query: "supplier runbook",
        limit: 8,
        scope: "current_project",
        projectId: "project-one",
        columns: ["rank", "kind", "title", "context", "score", "id"],
        rows: [
          {
            rank: 1,
            id: "resource-one",
            kind: "resource",
            title: "Supplier runbook",
            context: "project-one / runtime-agent",
            score: 0.93,
            text: "Attached file route-agent-doc.md contains supplier routing guidance."
          }
        ],
        results: [
          {
            id: "resource-one",
            kind: "resource",
            title: "Supplier runbook",
            context: "project-one / runtime-agent",
            score: 0.93,
            text: "Attached file route-agent-doc.md contains supplier routing guidance."
          }
        ]
      }
    },
    {
      name: "agent.read_resource_file",
      permission: "read",
      ok: true,
      resultSummary: "Read route-agent-doc.md (512 byte(s)) from resource resource-one.",
      resultPreview: {
        ok: true,
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: "runtime-agent",
        file: {
          projectId: "project-one",
          resourceId: "resource-one",
          fileId: "route-agent-doc",
          fileName: "route-agent-doc.md",
          mimeType: "text/markdown",
          sizeBytes: 512,
          sha256: "sha-route-agent-doc"
        },
        sizeBytes: 512,
        sha256: "sha-route-agent-doc",
        encoding: "text",
        previewBytes: 256,
        textPreview: "supplier runbook requires approval before routing changes.",
        truncated: true
      }
    }
  ],
  trace: []
} satisfies PlatformAgentTestRunResponse;
