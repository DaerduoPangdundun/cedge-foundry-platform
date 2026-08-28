// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import { AgentLiteSessionPage } from "./AgentLiteSessionPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({ "aria-label": ariaLabel, children, className, disabled, loading, onClick, text, type }: {
      "aria-label"?: string;
      children?: React.ReactNode;
      className?: string;
      disabled?: boolean;
      loading?: boolean;
      onClick?: () => void;
      text?: React.ReactNode;
      type?: "button" | "submit" | "reset";
    }) => React.createElement("button", {
      "aria-label": ariaLabel,
      className,
      disabled: disabled || loading,
      onClick,
      type: type ?? "button"
    }, text ?? children),
    Callout: ({ children }: { children?: React.ReactNode }) =>
      React.createElement("div", { role: "status" }, children),
    Checkbox: ({ checked, disabled, indeterminate, onChange }: {
      checked?: boolean;
      disabled?: boolean;
      indeterminate?: boolean;
      onChange?: React.ChangeEventHandler<HTMLInputElement>;
    }) => React.createElement("input", {
      "aria-checked": indeterminate ? "mixed" : checked ? "true" : "false",
      checked,
      disabled,
      onChange,
      type: "checkbox"
    }),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    Intent: {
      DANGER: "danger",
      PRIMARY: "primary",
      SUCCESS: "success",
      WARNING: "warning"
    },
    InputGroup: ({ disabled, onChange, placeholder, value }: {
      disabled?: boolean;
      onChange?: React.ChangeEventHandler<HTMLInputElement>;
      placeholder?: string;
      value?: string;
    }) => React.createElement("input", {
      disabled,
      onChange,
      placeholder,
      value
    }),
    ProgressBar: ({ value }: { value?: number }) => React.createElement("progress", { value }),
    Spinner: () => React.createElement("span", { "data-spinner": "true" }),
    Tag: ({ children }: { children?: React.ReactNode }) => React.createElement("span", null, children),
    TextArea: ({ "aria-label": ariaLabel, className, disabled, onChange, onKeyDown, placeholder, rows, value }: {
      "aria-label"?: string;
      className?: string;
      disabled?: boolean;
      onChange?: React.ChangeEventHandler<HTMLTextAreaElement>;
      onKeyDown?: React.KeyboardEventHandler<HTMLTextAreaElement>;
      placeholder?: string;
      rows?: number;
      value?: string;
    }) => React.createElement("textarea", {
      "aria-label": ariaLabel,
      className,
      disabled,
      onChange,
      onKeyDown,
      placeholder,
      rows,
      value
    })
  };
});

vi.mock("./AgentLiteI18nBoundary", () => ({
  AgentLiteI18nBoundary: ({ children }: { children: ReactNode }) => children
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];
const originalLocation = window.location.href;

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  window.history.pushState({}, "", originalLocation);
  vi.unstubAllGlobals();
});

describe("AgentLiteSessionPage", () => {
  it("keeps anonymous visitors on a product-facing surface without internal scope metadata", async () => {
    const fetchMock = publicAgentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderPublicAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Broker Agent"));

    expect(container.textContent).toContain("Compare customs declarations safely.");
    expect(container.textContent).not.toContain("project-one");
    expect(container.textContent).not.toContain("resource-one");
    expect(container.textContent).not.toContain("customs-model-1");
    expect(container.textContent).not.toContain("Session ready");
    expect(container.querySelector(".agent-studio-editor__command")).toBeTruthy();
    expect(container.querySelector(".agent-studio-editor__command-input")).toBeTruthy();
    expect(container.querySelector(".agent-studio-editor__command-add")).toBeTruthy();
    expect(container.querySelector(".agent-studio-editor__command-send")).toBeTruthy();
    expect(fetchPaths(fetchMock)).toEqual([
      "/api/v1/public/agent-lite/agent-one/app?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&organizationId=org-one&spaceId=space-one",
      "/api/v1/public/agent-lite/agent-one/sessions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&organizationId=org-one&spaceId=space-one"
    ]);

    const textarea = container.querySelector("textarea");
    if (!textarea) throw new Error("Expected Agent Lite composer textarea");
    await act(async () => {
      setNativeTextAreaValue(textarea, "What should I upload?");
    });
    await act(async () => {
      buttonWithLabel(container, "Send question").click();
    });
    await waitFor(() => expect(container.textContent).toContain("Upload the declaration and invoice."));
    expect(container.textContent).not.toContain("Using an approved capability");
  });

  it("creates a scoped session and deletes it when the user ends the conversation", async () => {
    const fetchMock = agentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Broker Agent"));

    expect(container.textContent).toContain("v7");
    expect(container.textContent).toContain("customs-model-1");
    expect(container.textContent).toContain("Conversation knowledge");
    expect(fetchPaths(fetchMock)).toEqual([
      "/api/v1/agents/apps/agent-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
      "/api/v1/agents/agent-one/sessions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
    ]);
    expect(container.textContent).toContain("Temporary files are deleted when this session ends.");

    const endButton = buttonWithText(container, "End session");
    await act(async () => {
      endButton.click();
    });
    await waitFor(() => expect(container.textContent).toContain("Session ended"));
    expect(buttonWithText(container, "Upload files and build").disabled).toBe(true);
    expect(container.querySelector("textarea")?.disabled).toBe(true);
    expect(container.querySelector("textarea")?.getAttribute("placeholder")).toBe("Session ended");

    const deleteCall = fetchMock.mock.calls.find(([path, init]) =>
      requestPath(path).includes("/sessions/session-one") && init?.method === "DELETE"
    );
    expect(deleteCall).toBeTruthy();
  });

  it("shows ChatGPT-style conversations above a collapsed knowledge panel and manages real sessions", async () => {
    const fetchMock = agentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Start a conversation"));

    const conversations = container.querySelector(".agent-lite-conversations");
    const knowledge = container.querySelector<HTMLDetailsElement>(".agent-lite-knowledge");
    if (!conversations || !knowledge) throw new Error("Expected conversations and knowledge panels");
    expect(knowledge.open).toBe(false);
    expect(conversations.compareDocumentPosition(knowledge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const textarea = container.querySelector("textarea");
    if (!textarea) throw new Error("Expected Agent Lite composer textarea");
    await act(async () => {
      setNativeTextAreaValue(textarea, "这是一个超过十个字的问题");
      buttonWithLabel(container, "Send question").click();
    });
    await waitFor(() => expect(container.textContent).toContain("这是一个超过十个字的"));

    await act(async () => {
      buttonWithText(container, "New conversation").click();
    });
    await waitFor(() => expect(
      fetchMock.mock.calls.filter(([path, init]) =>
        requestPath(path).includes("/sessions?") && init?.method === "POST"
      )
    ).toHaveLength(2));
    expect(container.textContent).toContain("New conversation");

    await act(async () => {
      buttonWithLabel(container, "Delete conversation 这是一个超过十个字的").click();
    });
    await waitFor(() => expect(container.textContent).not.toContain("这是一个超过十个字的"));
    expect(fetchMock.mock.calls.some(([path, init]) =>
      requestPath(path).includes("/sessions/session-one") && init?.method === "DELETE"
    )).toBe(true);
  });

  it("runs questions through the session run route", async () => {
    const fetchMock = agentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Start a conversation"));

    const textarea = container.querySelector("textarea");
    if (!textarea) throw new Error("Expected Agent Lite composer textarea");
    await act(async () => {
      setNativeTextAreaValue(textarea, "Which customs documents are required?");
    });

    const askButton = buttonWithLabel(container, "Send question");
    await act(async () => {
      askButton.click();
    });
    await waitFor(() => expect(container.textContent).toContain("Use the uploaded invoice and declaration checklist."));

    const runCall = fetchMock.mock.calls.find(([path, init]) =>
      requestPath(path).endsWith(
      "/api/v1/agents/agent-one/sessions/session-one/runs/stream?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      ) && init?.method === "POST"
    );
    expect(runCall).toBeTruthy();
    expect(JSON.parse(String(runCall?.[1]?.body))).toEqual({
      input: "Which customs documents are required?"
    });
  });

  it("renders assistant markdown tables with the shared Agent run answer renderer", async () => {
    const fetchMock = agentLiteFetchMock({
      runAnswer: [
        "| Field | Value |",
        "| --- | --- |",
        "| Type | MT-1000 |",
        "| QTY | 1 |"
      ].join("\n")
    });
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Start a conversation"));

    const textarea = container.querySelector("textarea");
    if (!textarea) throw new Error("Expected Agent Lite composer textarea");
    await act(async () => {
      setNativeTextAreaValue(textarea, "Show a table.");
    });

    await act(async () => {
      buttonWithLabel(container, "Send question").click();
    });
    await waitFor(() => expect(container.querySelector(".agent-lite-answer table")).toBeTruthy());

    const headers = Array.from(container.querySelectorAll(".agent-lite-answer th")).map((cell) => cell.textContent);
    const cells = Array.from(container.querySelectorAll(".agent-lite-answer td")).map((cell) => cell.textContent);
    expect(headers).toEqual(["Field", "Value"]);
    expect(cells).toContain("MT-1000");
    expect(cells).toContain("QTY");
  });

  it("shows the Studio run timeline and Lite runtime scope for completed answers", async () => {
    const fetchMock = agentLiteFetchMock({
      runTrace: [
        {
          id: "trace-read",
          type: "read_instructions",
          createdAt: "2026-07-07T00:00:01.000Z",
          title: "Read instructions",
          status: "completed",
          metadata: {
            disabledRuntimeToolNames: ["agent.read_resource_file"],
            residentToolBindings: ["agent.inspect_excel", "agent.inspect_pdf"],
            sessionToolBindings: [
              "agent.list_session_files",
              "agent.read_session_file",
              "agent.search_session_knowledge",
              "agent.inspect_session_excel",
              "agent.inspect_session_pdf"
            ],
            runtimeToolBindings: 7,
            automaticRetrievalContextCount: 1,
            automaticRetrievalResultCount: 3,
            automaticRetrievalErrorCount: 0,
            automaticRetrievalContexts: [{
              contextId: "session-retrieval",
              title: "Session knowledge",
              status: "completed",
              retrieval: "vector",
              resultCount: 3,
              requestedLimit: 8,
              projectId: "project-one",
              datasetId: "agent-session:session-one",
              indexId: "platform_long_turn_memory",
              embeddingModelId: "tourgpt-siglip2"
            }]
          }
        },
        {
          id: "trace-model",
          type: "model_turn",
          createdAt: "2026-07-07T00:00:02.000Z",
          title: "Model turn 1 returned an answer.",
          status: "completed",
          output: {
            content: "I used the session knowledge snippets.",
            reasoningContent: "Grounded the answer in the retrieved session evidence.",
            finishReason: "stop"
          },
          metadata: {
            turn: 1,
            finishReason: "stop",
            toolCallCount: 0
          }
        }
      ],
      runToolCalls: []
    });
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Start a conversation"));

    const textarea = container.querySelector("textarea");
    if (!textarea) throw new Error("Expected Agent Lite composer textarea");
    await act(async () => {
      setNativeTextAreaValue(textarea, "Show process.");
    });

    await act(async () => {
      buttonWithLabel(container, "Send question").click();
    });
    await waitFor(() => expect(container.textContent).toContain("View reasoning"));

    expect(container.textContent).toContain("Automatic retrieval");
    expect(container.textContent).toContain("agent-session:session-one");
    expect(container.textContent).toContain("Lite runtime scope");
    expect(container.textContent).toContain("agent.list_session_files");
    expect(container.textContent).toContain("agent.inspect_session_excel");
    expect(container.textContent).toContain("agent.inspect_excel");
    expect(container.textContent).toContain("Disabled: agent.read_resource_file");
    expect(container.textContent).toContain("Grounded the answer in the retrieved session evidence.");
  });

  it("disables upload and chat controls when the session is not active", async () => {
    const fetchMock = agentLiteFetchMock({ createSessionStatus: "expired" });
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Broker Agent"));

    expect(container.textContent).toContain("expired");
    expect(buttonWithText(container, "Upload files and build").disabled).toBe(true);
    expect(buttonWithLabel(container, "Send question").disabled).toBe(true);
    expect(container.querySelector("textarea")?.disabled).toBe(true);
    expect(container.querySelector("textarea")?.getAttribute("placeholder")).toBe("Session expired");
  });

  it("shows whether bootstrap failed while creating the session", async () => {
    const fetchMock = agentLiteFetchMock({ failCreateSession: true });
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain(
      "Could not start Agent Lite session: agent endpoint not found"
    ));

    expect(fetchPaths(fetchMock)).toEqual([
      "/api/v1/agents/apps/agent-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent",
      "/api/v1/agents/agent-one/sessions?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
    ]);
    expect(buttonWithText(container, "Upload files and build").disabled).toBe(true);
    expect(buttonWithLabel(container, "Send question").disabled).toBe(true);
  });

  it("uploads session files and polls ingest status to indexed", async () => {
    const fetchMock = agentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Broker Agent"));

    const fileInput = container.querySelector<HTMLInputElement>("input[type='file']");
    if (!fileInput) throw new Error("Expected Agent Lite file input");
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [new File(["invoice"], "invoice.txt", { type: "text/plain" })]
    });

    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await waitFor(() => expect(container.textContent).toContain("invoice.txt"));
    await waitFor(() => expect(container.textContent).toContain("1 indexed"));

    const uploadCall = fetchMock.mock.calls.find(([path, init]) =>
      requestPath(path).endsWith(
      "/api/v1/agents/agent-one/sessions/session-one/files?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      ) && init?.method === "POST"
    );
    expect(uploadCall).toBeTruthy();
    expect(JSON.parse(String(uploadCall?.[1]?.body))).toEqual({
      files: [{
        fileName: "invoice.txt",
        mimeType: "text/plain",
        contentBase64: "aW52b2ljZQ=="
      }]
    });
    expect(fetchPaths(fetchMock)).toContain(
      "/api/v1/agents/agent-one/sessions/session-one/ingest-jobs/ingest-one?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
    );
  });

  it("opens the shared file picker from the left upload action and composer add button", async () => {
    const fetchMock = agentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Broker Agent"));

    const fileInput = container.querySelector<HTMLInputElement>("input[type='file']");
    if (!fileInput) throw new Error("Expected Agent Lite file input");
    const clickSpy = vi.spyOn(fileInput, "click").mockImplementation(() => undefined);

    await act(async () => {
      buttonWithText(container, "Upload files and build").click();
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      buttonWithLabel(container, "Add question context").click();
    });
    expect(clickSpy).toHaveBeenCalledTimes(2);
  });

  it("uploads dropped session files through the same session endpoint", async () => {
    const fetchMock = agentLiteFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    const container = renderAgentLite();
    await waitFor(() => expect(container.textContent).toContain("Broker Agent"));

    const dropzone = container.querySelector<HTMLDivElement>(".agent-lite-upload");
    if (!dropzone) throw new Error("Expected Agent Lite upload dropzone");
    expect(dropzone.getAttribute("aria-label")).toBe("Conversation knowledge upload dropzone");

    await act(async () => {
      const event = new Event("drop", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "dataTransfer", {
        configurable: true,
        value: {
          files: [new File(["packing"], "packing-list.txt", { type: "text/plain" })]
        }
      });
      dropzone.dispatchEvent(event);
    });

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([path, init]) =>
        requestPath(path).endsWith(
      "/api/v1/agents/agent-one/sessions/session-one/files?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
        ) && init?.method === "POST"
      )).toBe(true);
    });

    const uploadCall = fetchMock.mock.calls.find(([path, init]) =>
      requestPath(path).endsWith(
      "/api/v1/agents/agent-one/sessions/session-one/files?projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
      ) && init?.method === "POST"
    );
    expect(JSON.parse(String(uploadCall?.[1]?.body))).toEqual({
      files: [{
        fileName: "packing-list.txt",
        mimeType: "text/plain",
        contentBase64: "cGFja2luZw=="
      }]
    });
  });
});

function renderAgentLite(): HTMLDivElement {
  window.history.pushState({}, "", "/foundry/?agentLite=1&agentId=agent-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <AgentLiteSessionPage />
      </I18nProvider>
    );
  });
  return container;
}

function renderPublicAgentLite(): HTMLDivElement {
  window.history.pushState(
    {},
    "",
    "/foundry/?agentLite=1&agentId=agent-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&organizationId=org-one&spaceId=space-one#accessToken=falt_v1_public-link"
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <AgentLiteSessionPage />
      </I18nProvider>
    );
  });
  return container;
}

function publicAgentLiteFetchMock() {
  return vi.fn(async (path: RequestInfo | URL, init?: RequestInit) => {
    const url = requestPath(path);
    if (url.startsWith("/api/v1/public/agent-lite/agent-one/app")) {
      return jsonResponse({
        ok: true,
        kind: "agent_lite_app",
        generatedAt: "2026-07-07T00:00:00.000Z",
        app: {
          agentId: "agent-one",
          title: "Broker Agent",
          description: "Compare customs declarations safely.",
          publishedAt: "2026-07-07T00:00:00.000Z"
        }
      });
    }
    if (url.startsWith("/api/v1/public/agent-lite/agent-one/sessions/session-one/runs/stream")) {
      const progress = {
        phase: "tool_call",
        status: "completed",
        message: "Using an approved capability"
      };
      const result = {
        ok: true,
        kind: "agent_lite_run",
        generatedAt: "2026-07-07T00:00:02.000Z",
        runId: "run-one",
        status: "completed",
        answer: "Upload the declaration and invoice."
      };
      return new Response([
        `event: progress\ndata: ${JSON.stringify(progress)}`,
        `event: result\ndata: ${JSON.stringify(result)}`
      ].join("\n\n") + "\n\n", {
        status: 200,
        headers: { "Content-Type": "text/event-stream" }
      });
    }
    if (url.startsWith("/api/v1/public/agent-lite/agent-one/sessions") && init?.method === "POST") {
      return jsonResponse({
        ok: true,
        kind: "agent_lite_session",
        generatedAt: "2026-07-07T00:00:01.000Z",
        agentId: "agent-one",
        session: {
          sessionId: "session-one",
          status: "active",
          createdAt: "2026-07-07T00:00:01.000Z",
          updatedAt: "2026-07-07T00:00:01.000Z",
          lastHeartbeatAt: "2026-07-07T00:00:01.000Z",
          expiresAt: "2026-07-07T02:00:01.000Z",
          ttlSeconds: 7200
        }
      }, 201);
    }
    return jsonResponse({ error: `Unhandled ${init?.method ?? "GET"} ${url}` }, 404);
  });
}

type SessionStatus = "active" | "closing" | "expired" | "deleted" | "cleanup_failed";

function agentLiteFetchMock(options: {
  createSessionStatus?: SessionStatus;
  failCreateSession?: boolean;
  runAnswer?: string;
  runToolCalls?: unknown[];
  runTrace?: unknown[];
} = {}) {
  let createdSessions = 0;
  return vi.fn(async (path: RequestInfo | URL, init?: RequestInit) => {
    const url = requestPath(path);
    if (url.startsWith("/api/v1/agents/apps/agent-one")) {
      return jsonResponse({
        ok: true,
        kind: "agent_published_app",
        generatedAt: "2026-07-07T00:00:00.000Z",
        app: {
          appId: "agent-one",
          agentId: "agent-one",
          name: "broker-agent",
          title: "Broker Agent",
          description: "",
          status: "published",
          projectId: "project-one",
          resourceId: "resource-one",
          resourceType: "runtime-agent",
          model: "customs-model-1",
          version: 7
        }
      });
    }
    if (/\/api\/v1\/agents\/agent-one\/sessions\/session-[^/]+\/runs\/stream/.test(url)) {
      return streamResponse({
        ok: true,
        kind: "agent_run",
        generatedAt: "2026-07-07T00:00:02.000Z",
        runId: "run-one",
        agentId: "agent-one",
        status: "completed",
        answer: options.runAnswer ?? "Use the uploaded invoice and declaration checklist.",
        toolCalls: options.runToolCalls ?? [],
        trace: options.runTrace ?? []
      });
    }
    if (url.startsWith("/api/v1/agents/agent-one/sessions/session-one/ingest-jobs/ingest-one")) {
      return jsonResponse({
        ok: true,
        kind: "agent_session_ingest_job",
        generatedAt: "2026-07-07T00:00:02.000Z",
        agentId: "agent-one",
        sessionId: "session-one",
        session: sessionRecord("active"),
        job: ingestJob("completed")
      });
    }
    if (/\/api\/v1\/agents\/agent-one\/sessions\/session-[^/?]+/.test(url) && init?.method === "DELETE") {
      const deletedSessionId = url.match(/\/sessions\/(session-[^/?]+)/)?.[1] ?? "session-one";
      return jsonResponse({
        ok: true,
        kind: "agent_session",
        generatedAt: "2026-07-07T00:00:03.000Z",
        agentId: "agent-one",
        session: sessionRecord("deleted", deletedSessionId)
      });
    }
    if (url.startsWith("/api/v1/agents/agent-one/sessions/session-one/files") && init?.method === "POST") {
      return jsonResponse({
        ok: true,
        kind: "agent_session_files",
        generatedAt: "2026-07-07T00:00:01.000Z",
        agentId: "agent-one",
        sessionId: "session-one",
        session: sessionRecord("active"),
        files: [sessionFile()],
        total: 1,
        queued: 1,
        skipped: 0,
        job: ingestJob("running")
      });
    }
    if (url.startsWith("/api/v1/agents/agent-one/sessions") && init?.method === "POST") {
      if (options.failCreateSession) {
        return jsonResponse({ error: "agent endpoint not found" }, 404);
      }
      createdSessions += 1;
      const sessionId = createdSessions === 1 ? "session-one" : `session-${createdSessions === 2 ? "two" : createdSessions}`;
      return jsonResponse({
        ok: true,
        kind: "agent_session",
        generatedAt: "2026-07-07T00:00:01.000Z",
        agentId: "agent-one",
        session: sessionRecord(options.createSessionStatus ?? "active", sessionId)
      });
    }
    return jsonResponse({ error: `Unhandled ${init?.method ?? "GET"} ${url}` }, 404);
  });
}

function sessionFile() {
  return {
    sessionId: "session-one",
    agentId: "agent-one",
    fileId: "file-one",
    fileName: "invoice.txt",
    mimeType: "text/plain",
    sizeBytes: 7,
    sha256: "hash-one",
    status: "queued",
    createdAt: "2026-07-07T00:00:01.000Z",
    updatedAt: "2026-07-07T00:00:01.000Z",
    createdBy: "user-one",
    updatedBy: "user-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    datasetId: "agent-session:project-one:agent-one:session-one",
    documentId: "doc-one",
    ingestJobId: "ingest-one"
  };
}

function ingestJob(status: "running" | "completed") {
  return {
    jobId: "ingest-one",
    datasetId: "agent-session:project-one:agent-one:session-one",
    status,
    requestedDocuments: 1,
    completedDocuments: status === "completed" ? 1 : 0,
    chunks: status === "completed" ? 2 : 0,
    embedded: status === "completed" ? 2 : 0,
    createdAt: "2026-07-07T00:00:01.000Z",
    updatedAt: status === "completed" ? "2026-07-07T00:00:02.000Z" : "2026-07-07T00:00:01.000Z"
  };
}

function sessionRecord(status: SessionStatus, sessionId = "session-one") {
  return {
    sessionId,
    agentId: "agent-one",
    status,
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-07-07T00:00:00.000Z",
    updatedAt: "2026-07-07T00:00:00.000Z",
    createdBy: "user-one",
    updatedBy: "user-one",
    lastHeartbeatAt: "2026-07-07T00:00:00.000Z",
    expiresAt: "2026-07-07T02:00:00.000Z",
    ttlSeconds: 7200,
    datasetId: `agent-session:project-one:agent-one:${sessionId}`,
    knowledgeResourceId: `agent-session:agent-one:${sessionId}`,
    knowledgeResourceType: "runtime-agent-session",
    indexId: "platform_long_turn_memory",
    vectorIsolation: "dataset"
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function streamResponse(result: unknown): Response {
  return new Response(`event: result\ndata: ${JSON.stringify(result)}\n\n`, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" }
  });
}

function requestPath(path: RequestInfo | URL): string {
  if (typeof path === "string") return path;
  if (path instanceof URL) return path.toString();
  return path.url;
}

function fetchPaths(fetchMock: ReturnType<typeof agentLiteFetchMock>): string[] {
  return fetchMock.mock.calls.map(([path]) => requestPath(path));
}

function buttonWithText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.trim() === text
  );
  if (!button) throw new Error(`Expected button with text ${text}`);
  return button;
}

function buttonWithLabel(container: HTMLElement, label: string): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!button) throw new Error(`Expected button with label ${label}`);
  return button;
}

function setNativeTextAreaValue(input: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function waitFor(assertion: () => void): Promise<void> {
  let lastError: unknown;
  for (let index = 0; index < 40; index += 1) {
    try {
      assertion();
      return;
    } catch (error) {
      lastError = error;
      await act(async () => {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      });
    }
  }
  throw lastError;
}
