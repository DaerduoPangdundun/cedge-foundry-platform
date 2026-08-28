// @vitest-environment happy-dom

import { act, useState } from "react";
import type { HTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformAgentTestRunResponse } from "#shared/agents";
import { ProductContextActionsProvider } from "../../../components/layout/ProductContextActions";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { AgentStudioEditor } from "./AgentStudioEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { appendAudioAnalysisMock, archiveAudioMock } = vi.hoisted(() => ({
  appendAudioAnalysisMock: vi.fn(),
  archiveAudioMock: vi.fn()
}));

vi.mock("../services/agentAudioArchive", () => ({
  appendAgentAudioAnalysis: appendAudioAnalysisMock,
  archiveAgentAudioAttachment: archiveAudioMock
}));

vi.mock("@blueprintjs/core", async () => {
  function Alert({ children, isOpen }: { children?: ReactNode; isOpen?: boolean }) {
    return isOpen ? <div role="alertdialog">{children}</div> : null;
  }
  function Button(
    props: HTMLAttributes<HTMLButtonElement> & {
      active?: boolean;
      disabled?: boolean;
      fill?: boolean;
      icon?: ReactNode;
      intent?: string;
      loading?: boolean;
      minimal?: boolean;
      rightIcon?: string;
      small?: boolean;
      text?: ReactNode;
    }
  ) {
    const {
      active: _active,
      icon: _icon,
      intent: _intent,
      loading: _loading,
      minimal: _minimal,
      rightIcon: _rightIcon,
      small: _small,
      text,
      children,
      fill: _fill,
      ...buttonProps
    } = props;
    return <button {...buttonProps}>{text ?? children}</button>;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function InputGroup(props: InputHTMLAttributes<HTMLInputElement>) {
    return <input {...props} />;
  }
  function Switch(props: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
    const { label, ...inputProps } = props;
    return (
      <label>
        <input type="checkbox" {...inputProps} />
        {label}
      </label>
    );
  }
  function Tag({ children }: { children: ReactNode }) {
    return <span>{children}</span>;
  }
  function TextArea(
    props: TextareaHTMLAttributes<HTMLTextAreaElement> & {
      autoResize?: boolean;
      fill?: boolean;
    }
  ) {
    const { autoResize: _autoResize, fill: _fill, ...textareaProps } = props;
    return <textarea {...textareaProps} />;
  }
  const Intent = {
    DANGER: "danger",
    NONE: "none",
    PRIMARY: "primary",
    SUCCESS: "success",
    WARNING: "warning"
  };
  return { Alert, Button, Icon, InputGroup, Intent, Switch, Tag, TextArea };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("AgentStudioEditor", () => {
  it("edits temporary debug application state from the preview toolbar", () => {
    const onDebugVariableChange = vi.fn();
    const onResetDebugVariable = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            agentVariables={[
              {
                variableId: "variable-region",
                kind: "string",
                name: "region",
                defaultValue: "Global",
                llmVisible: true
              }
            ]}
            debugVariableSources={{ "variable-region": "agent" }}
            debugVariableValues={{ "variable-region": "Singapore" }}
            onDebugVariableChange={onDebugVariableChange}
            onResetDebugVariable={onResetDebugVariable}
          />
        </I18nProvider>
      );
    });

    const toggle = container.querySelector<HTMLButtonElement>('button[aria-label="Debug application state"]');
    expect(toggle).toBeTruthy();
    act(() => toggle?.click());

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Debug value for region"]');
    expect(input?.value).toBe("Singapore");
    expect(container.textContent).toContain("Updated by chatbot");
    act(() => {
      if (!input) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "Jurong");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onDebugVariableChange).toHaveBeenCalledWith("variable-region", "Jurong");

    const reset = container.querySelector<HTMLButtonElement>('button[aria-label="Reset debug value for region"]');
    act(() => reset?.click());
    expect(onResetDebugVariable).toHaveBeenCalledWith("variable-region");
  });

  it("uses configured conversation starters in the runtime composer", () => {
    const onPreviewInputChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            agentPublishSettings={{
              function: { enabled: false },
              conversation: {
                inputPlaceholder: "Ask about vessel readiness",
                suggestedPrompts: ["List current blockers"]
              }
            }}
            onPreviewInputChange={onPreviewInputChange}
          />
        </I18nProvider>
      );
    });

    expect(container.querySelector<HTMLTextAreaElement>(".agent-studio-editor__command-input")?.placeholder).toBe(
      "Ask about vessel readiness"
    );
    const starter = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === "List current blockers"
    );
    expect(starter).toBeTruthy();
    act(() => starter?.click());
    expect(onPreviewInputChange).toHaveBeenCalledWith("List current blockers");
  });

  it("renders the OpenAI-style growing composer and submits Enter while preserving Shift+Enter", () => {
    const onRunAgentTest = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} previewInput="Inspect this image" onRunAgentTest={onRunAgentTest} />
        </I18nProvider>
      );
    });

    const textarea = container.querySelector<HTMLTextAreaElement>(".agent-studio-editor__command-input");
    expect(textarea).toBeTruthy();
    const sendButton = container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-send");
    expect(sendButton).toBeTruthy();
    expect(container.querySelector(".agent-studio-editor__command-voice-mode")).toBeNull();

    act(() =>
      textarea?.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          key: "Enter",
          shiftKey: true
        })
      )
    );
    expect(onRunAgentTest).not.toHaveBeenCalled();
    act(() => textarea?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" })));
    expect(onRunAgentTest).toHaveBeenCalledTimes(1);
  });

  it("selects an audio attachment, renders its card, and submits it without typed text", async () => {
    archiveAudioMock.mockResolvedValue("audio-resource-one");
    const onRunAgentTest = vi.fn().mockResolvedValue({ kind: "agent_test_run" });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} onRunAgentTest={onRunAgentTest} />
        </I18nProvider>
      );
    });

    const fileInput = container.querySelector<HTMLInputElement>(".agent-studio-editor__audio-file-input");
    const file = new File([new Uint8Array([1, 2, 3])], "parent-call.wav", {
      type: "audio/wav"
    });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file]
    });
    await act(async () => {
      fileInput?.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector(".agent-studio-editor__attachment-card")?.textContent).toContain("parent-call.wav");
    expect(container.querySelector(".agent-studio-editor__attachment-card")?.textContent).toContain("WAV");
    const sendButton = container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-send");
    expect(sendButton).toBeTruthy();

    await act(async () => sendButton?.click());
    expect(archiveAudioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        contentBase64: "AQID",
        fileName: "parent-call.wav",
        mimeType: "audio/wav",
        sizeBytes: 3
      })
    );
    expect(onRunAgentTest).toHaveBeenCalledWith(
      expect.objectContaining({
        contentParts: [
          {
            type: "input_audio",
            input_audio: { data: "AQID", format: "wav" }
          }
        ],
        input: expect.stringContaining("Transcribe this parent recording"),
        transcriptInput: expect.stringContaining("parent-call.wav")
      })
    );
    expect(appendAudioAnalysisMock).toHaveBeenCalledWith(
      expect.objectContaining({
        evidenceResourceId: "audio-resource-one",
        fileName: "parent-call.wav",
        run: { kind: "agent_test_run" }
      })
    );
    expect(container.querySelector(".agent-studio-editor__attachment-card")).toBeNull();
  });

  it("archives an MP4 recording and sends it through the governed video input path", async () => {
    archiveAudioMock.mockResolvedValue("video-resource-one");
    const onRunAgentTest = vi.fn().mockResolvedValue({ kind: "agent_test_run" });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("zh-CN")}>
          <AgentStudioEditor {...editorProps()} onRunAgentTest={onRunAgentTest} />
        </I18nProvider>
      );
    });

    const fileInput = container.querySelector<HTMLInputElement>(".agent-studio-editor__audio-file-input");
    const file = new File([new Uint8Array([1, 2, 3])], "parent-meeting.mp4", {
      type: "video/mp4"
    });
    Object.defineProperty(fileInput, "files", {
      configurable: true,
      value: [file]
    });
    await act(async () => {
      fileInput?.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector(".agent-studio-editor__attachment-card")?.textContent).toContain(
      "parent-meeting.mp4"
    );
    expect(container.querySelector(".agent-studio-editor__attachment-card")?.textContent).toContain("MP4");
    const sendButton = container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-send");
    await act(async () => sendButton?.click());

    expect(archiveAudioMock).toHaveBeenCalledWith(
      expect.objectContaining({
        contentBase64: "AQID",
        fileName: "parent-meeting.mp4",
        mimeType: "video/mp4",
        sizeBytes: 3
      })
    );
    expect(onRunAgentTest).toHaveBeenCalledWith(
      expect.objectContaining({
        contentParts: [
          {
            type: "video_url",
            video_url: { url: "data:video/mp4;base64,AQID" }
          }
        ],
        transcriptInput: expect.stringContaining("parent-meeting.mp4")
      })
    );
    expect(appendAudioAnalysisMock).toHaveBeenCalledWith(
      expect.objectContaining({
        evidenceResourceId: "video-resource-one",
        fileName: "parent-meeting.mp4"
      })
    );
  });

  it("switches the primary composer action from voice mode to send when text is entered", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} />
        </I18nProvider>
      );
    });

    const voiceModeButton = container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-voice-mode");
    expect(voiceModeButton?.getAttribute("aria-label")).toBe("Enter voice mode");
    expect(container.querySelector(".agent-studio-editor__command-send")).toBeNull();

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} previewInput="Hello" />
        </I18nProvider>
      );
    });

    expect(container.querySelector(".agent-studio-editor__command-voice-mode")).toBeNull();
    expect(
      container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-send")?.getAttribute("aria-label")
    ).toBe("Send question");
  });

  it("enters voice mode, renders readiness states, and exposes the exit control", () => {
    const onEnterVoiceMode = vi.fn();
    const onExitVoiceMode = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} onEnterVoiceMode={onEnterVoiceMode} />
        </I18nProvider>
      );
    });
    act(() => container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-voice-mode")?.click());
    expect(onEnterVoiceMode).toHaveBeenCalledTimes(1);

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} voiceModeState="checking" onExitVoiceMode={onExitVoiceMode} />
        </I18nProvider>
      );
    });
    expect(container.querySelector(".agent-studio-editor__voice-checking-dot")).toBeTruthy();
    const exitButton = container.querySelector<HTMLButtonElement>(".agent-studio-editor__command-exit-voice");
    expect(exitButton?.getAttribute("aria-label")).toBe("Exit voice mode");
    act(() => exitButton?.click());
    expect(onExitVoiceMode).toHaveBeenCalledTimes(1);

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} voiceModeState="ready" />
        </I18nProvider>
      );
    });
    expect(container.querySelector(".agent-studio-editor__voice-orb")).toBeTruthy();
    expect(container.querySelector("[role='status']")?.textContent).toContain("Listening");
    expect(container.querySelector(".agent-studio-editor__voice-status")).toBeTruthy();

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} voiceModeState="ready" voiceCapturePhase="speaking" />
        </I18nProvider>
      );
    });
    expect(container.querySelector("[role='status']")?.textContent).toContain("Speech detected");

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor {...editorProps()} voiceModeState="ready" voiceCapturePhase="playing" />
        </I18nProvider>
      );
    });
    expect(container.querySelector("[role='status']")?.textContent).toContain("Playing response");
  });

  it("does not duplicate pending run failures in the editor notice", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            agentNotice="internal server error"
            pendingRun={{
              input: "Compare two customs files.",
              toolNames: ["agent.call_function"],
              phase: "failed",
              error: "internal server error"
            }}
          />
        </I18nProvider>
      );
    });

    expect(container.querySelector(".agent-studio-editor__notice")).toBeNull();
    expect(container.textContent?.match(/internal server error/g)).toHaveLength(1);
  });

  it("lets users dismiss editor notices without leaving the editor", () => {
    const onDismissAgentNotice = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            agentNotice="Agent draft saved to the platform registry."
            onDismissAgentNotice={onDismissAgentNotice}
          />
        </I18nProvider>
      );
    });

    const closeButton = container.querySelector<HTMLButtonElement>("[aria-label='Close notification']");
    expect(closeButton).toBeTruthy();

    act(() => closeButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onDismissAgentNotice).toHaveBeenCalledTimes(1);
  });

  it("keeps earlier questions visible when the local run transcript has multiple turns", () => {
    const firstRun = {
      ...acmeDocumentationRun,
      runId: "run-first-question",
      input: "First question: list the available files.",
      answer: "First answer: invoice.xlsx and declaration.pdf are available."
    } satisfies PlatformAgentTestRunResponse;
    const secondRun = {
      ...acmeDocumentationRun,
      runId: "run-second-question",
      input: "Second question: read the PDF.",
      answer: "Second answer: PDF parsing is readable."
    } satisfies PlatformAgentTestRunResponse;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            lastTestRun={secondRun}
            runTranscriptTurns={[
              {
                id: firstRun.runId,
                input: firstRun.input,
                toolNames: [],
                run: firstRun
              },
              {
                id: secondRun.runId,
                input: secondRun.input,
                toolNames: [],
                run: secondRun
              }
            ]}
          />
        </I18nProvider>
      );
    });

    expect(container.querySelectorAll(".agent-studio-editor__conversation")).toHaveLength(2);
    expect(container.textContent).toContain("First question: list the available files.");
    expect(container.textContent).toContain("First answer: invoice.xlsx and declaration.pdf are available.");
    expect(container.textContent).toContain("Second question: read the PDF.");
    expect(container.textContent).toContain("Second answer: PDF parsing is readable.");
  });

  it("shows ChatGPT-style conversations with create, select, and awaited delete actions", async () => {
    const onCreateConversation = vi.fn();
    let finishDelete: ((value: boolean) => void) | undefined;
    const onDeleteConversation = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishDelete = resolve;
        })
    );
    const onEditorPanelChange = vi.fn();
    const onSelectConversation = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            activeConversationId="conversation-one"
            conversations={[
              {
                conversationId: "conversation-one",
                title: "Explain por",
                turnCount: 2,
                createdAt: "2026-07-26T00:00:00.000Z",
                updatedAt: "2026-07-26T00:01:00.000Z"
              },
              {
                conversationId: "conversation-two",
                title: "List risks",
                turnCount: 1,
                createdAt: "2026-07-26T00:02:00.000Z",
                updatedAt: "2026-07-26T00:02:00.000Z"
              }
            ]}
            editorPanel="conversations"
            onCreateConversation={onCreateConversation}
            onDeleteConversation={onDeleteConversation}
            onEditorPanelChange={onEditorPanelChange}
            onSelectConversation={onSelectConversation}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Conversations");
    expect(container.textContent).toContain("Explain por");
    expect(container.textContent).toContain("List risks");
    const railButtons = container.querySelectorAll(".agent-studio-editor__rail > button");
    expect(railButtons).toHaveLength(7);
    expect(Array.from(railButtons).map((button) => button.getAttribute("aria-label"))).toEqual([
      "Overview",
      "Configuration",
      "Conversations",
      "Evaluation",
      "Monitoring",
      "Usage",
      "Session logs"
    ]);

    const refreshConversation = container.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]');
    act(() => refreshConversation?.click());
    expect(onCreateConversation).toHaveBeenCalledTimes(1);

    const newConversation = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "New conversation"
    );
    act(() => newConversation?.click());
    expect(onCreateConversation).toHaveBeenCalledTimes(2);

    const secondConversation = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".agent-studio-conversations__select")
    ).find((button) => button.textContent?.includes("List risks"));
    act(() => secondConversation?.click());
    expect(onSelectConversation).toHaveBeenCalledWith("conversation-two");

    const deleteConversation = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete conversation: Explain por"]'
    );
    await act(async () => {
      deleteConversation?.click();
      await Promise.resolve();
    });
    expect(onDeleteConversation).toHaveBeenCalledWith("conversation-one");
    expect(onDeleteConversation).toHaveBeenCalledTimes(1);
    expect(deleteConversation?.disabled).toBe(true);
    act(() => deleteConversation?.click());
    expect(onDeleteConversation).toHaveBeenCalledTimes(1);
    await act(async () => {
      finishDelete?.(true);
      await Promise.resolve();
    });
    expect(deleteConversation?.disabled).toBe(false);
    expect(container.querySelectorAll(".agent-studio-conversations__meta")).toHaveLength(2);
    expect(
      container.querySelector(".agent-studio-editor__shell")?.classList.contains("conversation-panel-active")
    ).toBe(true);
  });

  it("offers a documentation test prompt when documentation sources are bound", () => {
    const onPreviewInputChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            agentPublishSettings={{
              function: { enabled: false },
              knowledgeSources: [
                {
                  sourceType: "dataset",
                  sourceId: "dataset:project-a:equipment",
                  title: "Equipment Dataset Guidance",
                  description: "pressure and maintenance thresholds"
                }
              ]
            }}
            onPreviewInputChange={onPreviewInputChange}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Test this chatbot with the bound documentation.");
    const button = Array.from(container.querySelectorAll("button")).find(
      (candidate) => candidate.textContent === "Use documentation prompt"
    );
    expect(button).toBeTruthy();

    act(() => button?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onPreviewInputChange).toHaveBeenCalledWith(
      "Using Equipment Dataset Guidance, answer a user question that follows pressure and maintenance thresholds. Mention the relevant documented constraints, thresholds, or procedures if they apply."
    );
  });

  it("replays the Acme documentation source through editor binding, prompt, and run evidence", () => {
    const onPreviewInputChange = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditor
            {...editorProps()}
            editorPanel="configuration"
            agentPublishSettings={{
              function: { enabled: false },
              knowledgeSources: [acmeKnowledgeSource]
            }}
            lastTestRun={acmeDocumentationRun}
            onPreviewInputChange={onPreviewInputChange}
          />
        </I18nProvider>
      );
    });

    expect(container.textContent).toContain("Project file access");
    expect(container.textContent).toContain("Acme Co. Support Guidelines");
    expect(container.textContent).toContain("Bound source");
    expect(container.textContent).toContain(
      "1 fixed reference source(s) will also be injected into this chatbot at runtime."
    );
    expect(container.textContent).toContain("Documentation context used");
    expect(container.textContent).toContain("1 bound documentation source(s) were injected before the answer.");
    expect(container.textContent).toContain("Runtime knowledge sources");
    expect(container.textContent).toContain(
      "Use the documented support policy: supervisor approval is required before promising refunds over $250."
    );
    expect(container.textContent).not.toContain(
      "Refund Rules: refund requests over $250 require supervisor approval before promising a refund."
    );

    const promptButton = Array.from(container.querySelectorAll("button")).find(
      (candidate) => candidate.textContent === "Use documentation prompt"
    );
    expect(promptButton).toBeTruthy();

    act(() => promptButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onPreviewInputChange).toHaveBeenCalledWith(
      "Using Acme Co. Support Guidelines, draft a customer support response that follows support policy. Mention the relevant refund, tone, and escalation guidance if it applies."
    );
  });

  it("replays publishing the validated Acme agent with documentation source visibility", () => {
    const onPublishActiveAgent = vi.fn();
    const onSaveActiveAgent = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ root, container });

    act(() => {
      root.render(
        <I18nProvider value={createI18n("en-US")}>
          <AgentStudioEditorTestHost>
            <AgentStudioEditor
              {...editorProps()}
              agentPublishSettings={{
                function: { enabled: false },
                knowledgeSources: [acmeKnowledgeSource]
              }}
              onPublishActiveAgent={onPublishActiveAgent}
              onSaveActiveAgent={onSaveActiveAgent}
            />
          </AgentStudioEditorTestHost>
        </I18nProvider>
      );
    });

    const publishSettingsButton = container.querySelector<HTMLButtonElement>("button[aria-label='Publish settings']");
    expect(publishSettingsButton).toBeTruthy();

    act(() => publishSettingsButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.textContent).toContain("Publish settings");
    expect(container.textContent).toContain("Documentation sources");
    expect(container.textContent).toContain("1 documentation source(s) will stay bound after publishing.");
    expect(container.textContent).toContain("Notepad Acme Co. Support Guidelines");
    expect(container.textContent).not.toContain(
      "Refund Rules: refund requests over $250 require supervisor approval before promising a refund."
    );

    const saveSettingsButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Save settings"
    );
    expect(saveSettingsButton).toBeTruthy();
    act(() => saveSettingsButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSaveActiveAgent).toHaveBeenCalledTimes(1);

    act(() => publishSettingsButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const publishAgentButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Publish chatbot"
    );
    expect(publishAgentButton).toBeTruthy();
    act(() => publishAgentButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onPublishActiveAgent).toHaveBeenCalledTimes(1);
  });
});

function AgentStudioEditorTestHost({ children }: { children: ReactNode }) {
  const [actions, setActions] = useState<ReactNode | null>(null);
  const [crumb, setCrumb] = useState<ReactNode | null>(null);
  const [menu, setMenu] = useState<ReactNode | null>(null);

  return (
    <ProductContextActionsProvider setActions={setActions} setCrumb={setCrumb} setMenu={setMenu}>
      <div className="test-product-context-crumb">{crumb}</div>
      <div className="test-product-context-menu">{menu}</div>
      <div className="test-product-context-actions">{actions}</div>
      {children}
    </ProductContextActionsProvider>
  );
}

const acmeDocumentationSource = {
  id: "notepad:project-a:acme-support-guidelines",
  sourceType: "notepad" as const,
  datasetId: "notepad:project-a:acme-support-guidelines",
  title: "Acme Co. Support Guidelines",
  subtitle: "Notepad documentation",
  projectId: "project-a",
  resourceId: "acme-support-guidelines",
  resourceType: "runtime-notepad",
  description: "support policy",
  body: [
    "Tone and Voice: respond with calm, concise, empathetic language.",
    "Refund Rules: refund requests over $250 require supervisor approval before promising a refund.",
    "Escalation Rules: account lockout issues with failed identity verification must be escalated to Trust and Safety."
  ].join("\n")
};

const acmeKnowledgeSource = {
  sourceType: "notepad" as const,
  sourceId: "notepad:project-a:acme-support-guidelines",
  title: "Acme Co. Support Guidelines",
  projectId: "project-a",
  resourceId: "acme-support-guidelines",
  resourceType: "runtime-notepad",
  description: "support policy",
  content: acmeDocumentationSource.body
};

const acmeDocumentationRun = {
  ok: true,
  kind: "agent_test_run",
  generatedAt: "2026-06-17T00:00:00.000Z",
  runId: "run-acme-documentation",
  agentId: "agent-acme-support",
  projectId: "project-a",
  resourceId: "runtime-agent:agent-acme-support",
  resourceType: "runtime-agent",
  projectBinding: {
    projectId: "project-a",
    resourceId: "runtime-agent:agent-acme-support",
    resourceType: "runtime-agent"
  },
  status: "completed",
  input: "How should I answer a customer asking for a $300 refund?",
  answer: "Use the documented support policy: supervisor approval is required before promising refunds over $250.",
  toolCalls: [],
  trace: [
    {
      id: "trace-read-instructions",
      type: "read_instructions",
      createdAt: "2026-06-17T00:00:00.000Z",
      title: "Read instructions",
      status: "completed",
      metadata: {
        knowledgeSourceCount: 1,
        knowledgeSources: [
          {
            sourceType: "notepad",
            sourceId: "notepad:project-a:acme-support-guidelines",
            title: "Acme Co. Support Guidelines",
            projectId: "project-a",
            resourceId: "acme-support-guidelines",
            resourceType: "runtime-notepad"
          }
        ]
      }
    }
  ],
  validation: {
    ok: true,
    generatedAt: "2026-06-17T00:00:00.000Z",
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

function editorProps(): Parameters<typeof AgentStudioEditor>[0] {
  return {
    activeAgent: null,
    activeAgentModel: "registered-chat-model",
    activeApplicationVariable: null,
    activeApplicationVariableId: null,
    activeToolboxId: null,
    actorDisplayNames: new Map(),
    autosaveError: null,
    autosaveState: "idle",
    agentDescription: "Answers support questions.",
    activeConversationId: "conversation-one",
    conversations: [
      {
        conversationId: "conversation-one",
        title: "",
        turnCount: 0,
        createdAt: "2026-07-26T00:00:00.000Z",
        updatedAt: "2026-07-26T00:00:00.000Z"
      }
    ],
    agentGovernance: {
      approvalRequiredForWrites: false,
      citationsRequired: false,
      feedbackEnabled: false
    },
    agentName: "Customer Support Agent",
    agentNotice: null,
    agentModelOptions: ["registered-chat-model"],
    agentSpeechModel: "",
    agentSpeechModelOptions: ["cosyvoice-tts"],
    agentPublishSettings: { function: { enabled: false } },
    agentToolNames: [],
    agentVariables: [],
    debugVariableSources: {},
    debugVariableValues: {},
    actionTypeOptions: [],
    applicationVariableMenuOpen: false,
    applyActionToolConfig: {
      actionTypeId: "",
      description: "",
      objectTypeId: ""
    },
    callFunctionToolConfig: {
      description: "",
      functionId: "",
      functionProjectId: "",
      functionResourceId: "",
      functionResourceType: ""
    },
    commandsToolConfig: { activeCommandId: "", commands: [] },
    currentProjectId: "official-demo-project",
    diagnosticFocus: null,
    editorPanel: "overview",
    instructions: "Use the support policy.",
    lastTestRun: null,
    pendingRun: null,
    runTranscriptTurns: [],
    loadingActionTypes: false,
    loadingLogicFunctions: false,
    loadingOperatorDiagnostics: false,
    loadingRunHistory: false,
    loadingToolboxId: null,
    logicFunctionOptions: [],
    loadingToolResultId: null,
    objectTypeOptions: [],
    objectTypePickerOpen: false,
    operatorDiagnostics: null,
    operatorDiagnosticsError: null,
    previewInput: "",
    publishSuccess: null,
    queryObjectsToolConfig: {
      allowedObjectTypeIds: [],
      description: "",
      maxRows: 100,
      objectProjectId: "",
      objectResourceId: "",
      objectResourceType: "",
      objectTypeIds: [],
      selectionMode: "fixed"
    },
    queryConnectionRecordsToolConfig: {
      description: "",
      sourceId: "",
      sourceName: "",
      targetDatasetId: "",
      datasetResourceId: "",
      datasetResourceType: "dataset",
      maxRows: 12,
      freshnessSeconds: 300,
      previewFields: ["subject", "from", "receivedAt"],
      timestampFields: ["receivedAt"]
    },
    savingAgent: false,
    savingObjectSet: false,
    runHistory: [],
    runHistoryError: null,
    selectedAgentTitle: "AIP Assist",
    selectedToolResult: null,
    selectedToolResultId: null,
    submittingRunFeedback: null,
    temperature: 0,
    testingAgent: false,
    toolResultError: null,
    toolPickerOpen: false,
    toolboxes: [],
    toolboxTools: {},
    voiceModeState: "idle",
    voiceCapturePhase: "idle",
    updateApplicationVariableToolConfig: { description: "", variableId: "" },
    onBackHome: vi.fn(),
    onBindObjectType: vi.fn(),
    onCloseApplicationVariable: vi.fn(),
    onClosePublishSuccess: vi.fn(),
    onCloseToolResult: vi.fn(),
    onDismissAgentNotice: vi.fn(),
    onCreateActionTypeFromPublishedFunction: vi.fn(),
    onCreateConversation: vi.fn(),
    onDeleteActiveVariable: vi.fn(),
    onDebugVariableChange: vi.fn(),
    onResetDebugVariable: vi.fn(),
    onResetDebugVariables: vi.fn(),
    onDeleteConversation: vi.fn(),
    onEditorPanelChange: vi.fn(),
    onAgentDescriptionChange: vi.fn(),
    onAgentGovernanceChange: vi.fn(),
    onAgentModelChange: vi.fn(),
    onAgentSpeechModelChange: vi.fn(),
    onAgentNameChange: vi.fn(),
    onAgentPublishSettingsChange: vi.fn(),
    onInstructionsChange: vi.fn(),
    onObjectTypePickerToggle: vi.fn(),
    onOpenApplicationVariable: vi.fn(),
    onOpenPublishedFunctionInOntology: vi.fn(),
    onPreviewInputChange: vi.fn(),
    onApplyActionToolConfigChange: vi.fn(),
    onCallFunctionToolConfigChange: vi.fn(),
    onCommandsToolConfigChange: vi.fn(),
    onQueryObjectsToolConfigChange: vi.fn(),
    onQueryConnectionRecordsToolConfigChange: vi.fn(),
    onRefreshActionTypes: vi.fn(),
    onRefreshLogicFunctions: vi.fn(),
    onRefreshOperatorDiagnostics: vi.fn(),
    onPublishActiveAgent: vi.fn(),
    onRefreshObjectTypes: vi.fn(),
    onRunAgentTest: vi.fn(),
    onSaveActiveAgent: vi.fn(),
    onFlushActiveAgentDraft: vi.fn(),
    onSelectApplicationVariable: vi.fn(),
    onSelectConversation: vi.fn(),
    onSelectRunHistory: vi.fn(),
    onSubmitRunFeedback: vi.fn(),
    onResolveToolResult: vi.fn(async () => null),
    onResolveRuntimeSession: vi.fn(async () => null),
    onOpenToolResult: vi.fn(),
    onTemperatureChange: vi.fn(),
    onToggleAgentTool: vi.fn(),
    onToggleApplicationVariableMenu: vi.fn(),
    onToggleToolPicker: vi.fn(),
    onUpdateApplicationVariableToolConfigChange: vi.fn(),
    onUpdateActiveVariable: vi.fn(),
    onEnterVoiceMode: vi.fn(),
    onExitVoiceMode: vi.fn()
  };
}
