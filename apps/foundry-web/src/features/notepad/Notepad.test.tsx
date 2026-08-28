// @vitest-environment happy-dom

import { act, forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { createHash } from "node:crypto";
import type { HTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductContextActionsProvider } from "../../components/layout/ProductContextActions";
import { createI18n } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { FileExplorerRecord } from "../../shared/types";
import type { NotepadDocumentMark, NotepadDocumentNode } from "#shared/notepad";
import { demoDocumentContent } from "./runtime/notepadDocument";
import { Notepad } from "./Notepad";

vi.mock("./runtime/useNotepadYjsSession", () => ({
  useNotepadYjsSession: () => ({
    mode: "local",
    binding: undefined,
    descriptor: undefined,
    snapshot: undefined,
    error: undefined
  })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 40_000 });

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];
const apiFetch = vi.fn();
const apiGet = vi.fn();
const apiPost = vi.fn();
const systemClipboard = {
  text: "",
  html: "",
  read: vi.fn(async () => [{
    types: systemClipboard.html ? ["text/plain", "text/html"] : ["text/plain"],
    presentationStyle: "unspecified" as const,
    getType: async (type: string) => ({
      text: async () => type === "text/html" ? systemClipboard.html : systemClipboard.text
    }) as Blob
  }] as ClipboardItem[]),
  readText: vi.fn(async () => systemClipboard.text),
  writeText: vi.fn(async (value: string) => {
    systemClipboard.text = value;
    systemClipboard.html = "";
  })
};

Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: systemClipboard
});

vi.mock("../../shared/api", () => ({
  ApiError: class ApiError extends Error {
    constructor(message: string, readonly status: number, readonly body: unknown) {
      super(message);
    }
  },
  apiFetch: (...args: unknown[]) => apiFetch(...args),
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiPatch: vi.fn(),
  apiPost: (...args: unknown[]) => apiPost(...args)
}));

vi.mock("@blueprintjs/core", () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    alignText?: string;
    fill?: boolean;
    icon?: string;
    intent?: string;
    loading?: boolean;
    minimal?: boolean;
    small?: boolean;
    text?: string;
  }) {
    const {
      active,
      alignText: _alignText,
      fill: _fill,
      icon: _icon,
      intent: _intent,
      loading: _loading,
      minimal: _minimal,
      small: _small,
      text,
      children,
      ...buttonProps
    } = props;
    return <button {...buttonProps} data-active={active ? "true" : undefined}>{text ?? children}</button>;
  }
  function ButtonGroup({ children }: { children: ReactNode }) {
    return <div>{children}</div>;
  }
  function Callout({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={className}>{children}</div>;
  }
  function Checkbox(props: InputHTMLAttributes<HTMLInputElement> & { indeterminate?: boolean; label?: string }) {
    const { indeterminate = false, label, ...inputProps } = props;
    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
      if (inputRef.current) inputRef.current.indeterminate = indeterminate;
    }, [indeterminate]);
    return <label><input ref={inputRef} type="checkbox" {...inputProps} />{label}</label>;
  }
  function Dialog({ children, isOpen, title }: { children: ReactNode; isOpen?: boolean; title?: string }) {
    return isOpen ? <div role="dialog"><h2>{title}</h2>{children}</div> : null;
  }
  function DialogBody({ children }: { children: ReactNode }) {
    return <div>{children}</div>;
  }
  function DialogFooter({ actions }: { actions: ReactNode }) {
    return <footer>{actions}</footer>;
  }
  function FormGroup({ children, helperText, label }: { children: ReactNode; helperText?: string; label?: string }) {
    return <label>{label}<span>{helperText}</span>{children}</label>;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function InputGroup(props: InputHTMLAttributes<HTMLInputElement> & {
    fill?: boolean;
    inputRef?: Ref<HTMLInputElement>;
    intent?: string;
    large?: boolean;
    leftIcon?: string;
  }) {
    const { fill: _fill, inputRef, intent: _intent, large: _large, leftIcon: _leftIcon, ...inputProps } = props;
    return <input ref={inputRef} {...inputProps} />;
  }
  const HTMLSelect = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { minimal?: boolean }>(function HTMLSelect(props, ref) {
    const { minimal: _minimal, ...selectProps } = props as SelectHTMLAttributes<HTMLSelectElement> & {
      fill?: boolean;
      minimal?: boolean;
    };
    delete (selectProps as SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }).fill;
    return <select ref={ref} {...selectProps} />;
  });
  function Tag({ children }: { children: ReactNode }) {
    return <span>{children}</span>;
  }
  function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement> & { fill?: boolean; growVertically?: boolean }) {
    const { fill: _fill, growVertically: _growVertically, ...textAreaProps } = props;
    return <textarea {...textAreaProps} />;
  }
  function Switch(props: InputHTMLAttributes<HTMLInputElement>) {
    const { type: _type, ...inputProps } = props;
    return <input type="checkbox" role="switch" {...inputProps} />;
  }
  return { Button, ButtonGroup, Callout, Checkbox, Dialog, DialogBody, DialogFooter, FormGroup, HTMLSelect, Icon, InputGroup, Switch, Tag, TextArea };
});

const project: FileExplorerRecord = {
  id: "project-a",
  kind: "project",
  name: "AIP Agents",
  portfolio: "Demo",
  role: "owner",
  icon: "folder-open"
};

beforeEach(() => {
  localStorage.clear();
  systemClipboard.text = "";
  systemClipboard.html = "";
  window.history.replaceState(null, "", "/foundry/?section=notepad&projectId=project-a");
});

afterEach(async () => {
  vi.useRealTimers();
  for (const { root, container } of mountedRoots.splice(0)) {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  }
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("Notepad shell", () => {
  it("keeps AI co-write off behind a persistent master switch and shows a green enabled indicator", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    expect(container.querySelector(".notepad-statusbar .notepad-ai-companion")).toBeTruthy();
    expect(container.querySelector(".notepad-ai-status-button.is-enabled")).toBeNull();
    act(() => buttonByExactText(container, "AI co-write: Off").click());

    expect(container.querySelector('[aria-label="AI co-writing panel"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Writing instruction"]')).toBeNull();
    const masterSwitch = container.querySelector('[aria-label="AI co-write master switch"]') as HTMLInputElement;
    expect(masterSwitch.checked).toBe(false);
    act(() => masterSwitch.click());

    expect(buttonByExactText(container, "AI co-write: On")).toBeTruthy();
    expect(container.querySelector(".notepad-ai-status-button.is-enabled .notepad-ai-status-dot")).toBeTruthy();
    expect(container.querySelector('[aria-label="Writing instruction"]')).toBeTruthy();
    expect(localStorage.getItem("foundry.notepad.ai.enabled.v1")).toBe("true");

    act(() => buttonByExactText(container, "AI co-write: On").click());
    expect(container.querySelector('[aria-label="AI co-writing panel"]')).toBeNull();
    expect(container.querySelector(".notepad-ai-status-button.is-enabled .notepad-ai-status-dot")).toBeTruthy();
  });

  it("runs the manual continue action through the same inline preview as automatic continuation", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "quick-continue-target" },
        content: [{ type: "text", text: "Continue this support response" }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch
      .mockRejectedValueOnce(new Error("Platform writing model returned a cursor continuation without terminal punctuation"))
      .mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-quick-continue",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:00.000Z",
        summary: "Continue inline with one context-matched sentence.",
        baseRevision: request.revision,
        operations: [{
          operationId: "manual-continue-inline",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: " We will confirm the final outcome before the stated deadline.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
      });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    expect(buttonByExactText(container, "Polish").disabled).toBe(true);
    expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent === "Rewrite")).toBe(false);
    expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent === "Summarize")).toBe(false);
    expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent === "Translate")).toBe(false);
    expect(buttonByExactText(container, "Continue").disabled).toBe(false);
    act(() => buttonByExactText(container, "Continue").click());
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(2);
    const [path, init] = apiFetch.mock.calls[1] as [string, RequestInit];
    const request = JSON.parse(String(init.body)) as Record<string, unknown>;
    const firstRequest = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(path).toBe("/api/projects/project-a/resources/doc-1/notepad-ai/proposals/stream");
    expect(apiFetch.mock.calls[0]?.[0]).toBe(path);
    expect(request.requestId).not.toBe(firstRequest.requestId);
    expect({
      ...request,
      requestId: firstRequest.requestId,
      instruction: firstRequest.instruction
    }).toEqual(firstRequest);
    expect(request).toMatchObject({
      intent: "draft",
      allowedOperations: ["replaceText"],
      allowPlatformTools: false,
      maxProposalOperations: 1
    });
    expect(request.instruction).toContain(
      "Continue from the cursor with one concise sentence that matches the surrounding tone and facts."
    );
    expect(request.instruction).toContain("Try once more. Return one different, natural sentence");
    expect(request.instruction).toContain("current paragraph's dominant language, tone, and context");
    expect(request.instruction).toContain("do not repeat the source");
    expect(String(request.instruction)).not.toContain("replaceText");
    expect(request.targetNodes).toHaveLength(1);
    expect((container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement).value)
      .toBe("Continue from the cursor with one concise sentence that matches the surrounding tone and facts.");
    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent)
      .toBe(" We will confirm the final outcome before the stated deadline.");
    expect(container.textContent).not.toContain("Continue inline with one context-matched sentence.");

    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();
    expect(apiFetch).toHaveBeenCalledTimes(2);

    act(() => editor.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true
    })));
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(container.querySelector('[data-node-id="quick-continue-target"]')?.textContent)
      .toBe("Continue this support response");
  });

  it("continues after an inline citation using the authoritative plain text cursor offset", async () => {
    const resource = notepadResource();
    const prefix = "Policy ";
    const suffix = "remains active";
    const original = `${prefix}${suffix}`;
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "continue-after-citation-target" },
      content: [{ type: "text", text: prefix }, {
        type: "citation",
        attrs: {
          nodeId: "continue-after-citation-inline",
          sourceId: "source-policy",
          citationStyle: "authorYear",
          locator: null,
          resolvedText: "(Tan, 2026)",
          sourceStatus: "resolved"
        }
      }, { type: "text", text: suffix }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as {
        requestId: string;
        projectId: string;
        documentId: string;
        revision: Record<string, unknown>;
        cursorInsertion: { nodeId: string; textOffset: number };
      };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-continue-after-citation",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-15T00:00:00.000Z",
        summary: "Continued after the cited policy statement.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-after-citation",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: request.cursorInsertion.nodeId,
          fromOffset: request.cursorInsertion.textOffset,
          toOffset: request.cursorInsertion.textOffset,
          text: " under the same review rules.",
          expectedTextSha256: createHash("sha256").update("").digest("hex")
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = container.querySelector('[data-node-id="continue-after-citation-target"]') as HTMLElement;
    const citation = paragraph.querySelector("[data-notepad-citation]") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    expect(buttonByExactText(container, "Continue").disabled).toBe(false);
    act(() => buttonByExactText(container, "Continue").click());
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(request.cursorInsertion).toEqual({
      nodeId: "continue-after-citation-target",
      textOffset: original.length
    });
    expect(request.targetNodes).toEqual([{
      nodeId: "continue-after-citation-target",
      text: original,
      truncated: false
    }]);
    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent)
      .toBe(" under the same review rules.");
    expect(paragraph.querySelector("[data-notepad-citation]")).toBe(citation);
    expect(paragraph.textContent).toContain(suffix);
  });

  it("polishes one exact paragraph selection through review and governed application", async () => {
    const resource = notepadResource();
    const original = "We will reply fast under SLA by 18:00 for ¥3,500.";
    const polished = "We will provide a prompt response under SLA by 18:00 regarding ¥3,500.";
    const regenerated = "We will respond promptly under SLA by 18:00 regarding ¥3,500.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-selection-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: [{ applicationId: (apiPost.mock.calls[1]?.[1] as { applicationId?: string })?.applicationId }]
    }));
    apiPost.mockImplementation(async (_path: string, request: Record<string, unknown>) => ({
      ...request,
      actorId: "reviewer-a",
      recordedAt: "2026-07-14T00:00:02.000Z"
    }));
    let generationIndex = 0;
    let regenerationAbortObserved = false;
    apiFetch.mockImplementation(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const attempt = generationIndex;
      generationIndex += 1;
      if (attempt === 1) {
        return await new Promise<Response>((_resolve, reject) => {
          const signal = init.signal;
          const rejectAsCanceled = () => {
            regenerationAbortObserved = true;
            reject(new DOMException("Aborted", "AbortError"));
          };
          if (signal?.aborted) rejectAsCanceled();
          else signal?.addEventListener("abort", rejectAsCanceled, { once: true });
        });
      }
      const suggestion = attempt === 0 ? polished : regenerated;
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: `proposal-polish-selection-${generationIndex}`,
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Polished the exact selection without changing protected facts.",
        baseRevision: request.revision,
        operations: [{
          operationId: "polish-selection",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: "polish-selection-target",
          fromOffset: 0,
          toOffset: original.length,
          text: suggestion,
          expectedTextSha256: createHash("sha256").update(original).digest("hex")
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = container.querySelector('[data-node-id="polish-selection-target"]') as HTMLElement;
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
    const firstTextNode = textNodes[0];
    const lastTextNode = textNodes.at(-1);
    if (!firstTextNode || !lastTextNode) throw new Error("Polish target text was not rendered");
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(firstTextNode, 0);
      range.setEnd(lastTextNode, lastTextNode.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    expect(buttonByExactText(container, "Continue").disabled).toBe(true);
    expect(buttonByExactText(container, "Polish").disabled).toBe(false);
    expect(container.querySelector('option[value="rewrite"]')?.textContent).toBe("Polish");
    act(() => buttonByExactText(container, "Polish").click());
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(request).toMatchObject({
      intent: "rewrite",
      selectionReplacements: [{
        nodeId: "polish-selection-target",
        fromOffset: 0,
        toOffset: original.length
      }],
      allowedOperations: ["replaceText"],
      allowPlatformTools: false,
      maxProposalOperations: 1
    });
    expect(request.targetNodes).toEqual([{
      nodeId: "polish-selection-target",
      text: original,
      truncated: false
    }]);
    expect(request.instruction).toContain("Preserve its meaning, facts, numbers, proper nouns");
    expect(container.querySelector('[data-review-side="original"]')?.textContent).toContain(original);
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(paragraph.textContent).toBe(original);
    expect(container.textContent).toContain("Ctrl/⌘ + Enter to apply · Ctrl/⌘ + Shift + Enter to regenerate");
    expect(buttonByExactText(container, "Regenerate").getAttribute("aria-keyshortcuts"))
      .toBe("Control+Shift+Enter Meta+Shift+Enter");
    expect(buttonByExactText(container, "Apply selected changes").getAttribute("aria-keyshortcuts"))
      .toBe("Control+Enter Meta+Enter");
    const ordinaryEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true
    });
    act(() => document.dispatchEvent(ordinaryEnter));
    await flushPromises();
    expect(ordinaryEnter.defaultPrevented).toBe(false);
    expect(apiPost).not.toHaveBeenCalled();
    expect(paragraph.textContent).toBe(original);

    const rewriteOption = container.querySelector('option[value="rewrite"]') as HTMLOptionElement;
    const intentSelect = rewriteOption.closest("select") as HTMLSelectElement;
    const instructionInput = container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement;
    act(() => {
      setSelectValue(intentSelect, "translate");
      setTextAreaValue(instructionInput, "Translate the current selection instead.");
    });

    act(() => buttonByExactText(container, "Regenerate").click());
    await waitForMockCalls(apiFetch, 2);

    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(buttonByExactText(container, "Apply selected changes").disabled).toBe(true);
    act(() => buttonByExactText(container, "Cancel generation").click());
    await flushPromises();

    expect(regenerationAbortObserved).toBe(true);
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(paragraph.textContent).toBe(original);

    const regenerateShortcut = new KeyboardEvent("keydown", {
      key: "Enter",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    act(() => document.dispatchEvent(regenerateShortcut));
    await flushPromises();

    expect(regenerateShortcut.defaultPrevented).toBe(true);
    expect(apiFetch).toHaveBeenCalledTimes(3);
    const regeneratedRequest = JSON.parse(String((apiFetch.mock.calls[2]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(regeneratedRequest.intent).toBe(request.intent);
    expect(regeneratedRequest.instruction).toBe(request.instruction);
    expect(regeneratedRequest.selectionReplacements).toEqual(request.selectionReplacements);
    expect(regeneratedRequest.previousSuggestionTexts).toEqual([polished]);
    expect(regeneratedRequest.revision).toEqual(request.revision);
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(regenerated);
    expect(paragraph.textContent).toBe(original);

    const applyShortcut = new KeyboardEvent("keydown", {
      key: "Enter",
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    act(() => document.dispatchEvent(applyShortcut));
    await waitForMockCalls(apiPost, 2);
    await waitForMockCalls(apiGet, 4);
    await flushPromises();

    expect(applyShortcut.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(regenerated);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Applied 1 reviewed change(s) and recorded the platform audit.");

    const undo = container.querySelector('[aria-label="Undo"]') as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    const undoShortcut = dispatchEditorShortcut(editor, "z");
    await flushPromises();

    expect(undoShortcut.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(original);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiGet).toHaveBeenCalledTimes(4);
    expect(container.textContent).toContain("Applied 1 reviewed change(s) and recorded the platform audit.");

    const redoShortcut = dispatchEditorShortcut(editor, "y");
    await flushPromises();

    expect(redoShortcut.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(regenerated);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiGet).toHaveBeenCalledTimes(4);
  });

  it("polishes only the selected phrase while preserving surrounding authored text", async () => {
    const resource = notepadResource();
    const before = "港口团队确认：";
    const selected = "reply fast under SLA by 18:00";
    const after = "，随后保留原始说明。";
    const polished = "respond promptly under SLA by 18:00";
    const original = `${before}${selected}${after}`;
    const expected = `${before}${polished}${after}`;
    const fromOffset = before.length;
    const toOffset = fromOffset + selected.length;
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-partial-selection-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: [{ applicationId: (apiPost.mock.calls[1]?.[1] as { applicationId?: string })?.applicationId }]
    }));
    apiPost.mockImplementation(async (_path: string, request: Record<string, unknown>) => ({
      ...request,
      actorId: "reviewer-a",
      recordedAt: "2026-07-14T00:00:02.000Z"
    }));
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-polish-partial-selection",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Polished only the exact selected phrase.",
        baseRevision: request.revision,
        operations: [{
          operationId: "polish-partial-selection",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: "polish-partial-selection-target",
          fromOffset,
          toOffset,
          text: polished,
          expectedTextSha256: createHash("sha256").update(selected).digest("hex")
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = container.querySelector('[data-node-id="polish-partial-selection-target"]') as HTMLElement;
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
    const domPointAtOffset = (offset: number): { node: Text; offset: number } => {
      let consumed = 0;
      for (const node of textNodes) {
        const length = node.textContent?.length ?? 0;
        if (offset <= consumed + length) return { node, offset: offset - consumed };
        consumed += length;
      }
      throw new Error(`Partial polish offset ${offset} could not be mapped to rendered text`);
    };
    const start = domPointAtOffset(fromOffset);
    const end = domPointAtOffset(toOffset);
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    act(() => buttonByExactText(container, "Polish").click());
    await flushPromises();

    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(request.selectionReplacements).toEqual([{
      nodeId: "polish-partial-selection-target",
      fromOffset,
      toOffset
    }]);
    expect(request.targetNodes).toEqual([{
      nodeId: "polish-partial-selection-target",
      text: original,
      truncated: false
    }]);
    expect(container.querySelector('[data-review-side="original"]')?.textContent).toContain(selected);
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(paragraph.textContent).toBe(original);

    act(() => buttonByExactText(container, "Apply selected changes").click());
    await waitForMockCalls(apiPost, 2);
    await waitForMockCalls(apiGet, 3);
    await flushPromises();

    expect(paragraph.textContent).toBe(expected);
    expect(paragraph.getAttribute("data-node-id")).toBe("polish-partial-selection-target");
    expect(paragraph.textContent?.startsWith(before)).toBe(true);
    expect(paragraph.textContent?.endsWith(after)).toBe(true);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiGet).toHaveBeenCalledTimes(3);

    const undoShortcut = dispatchEditorShortcut(editor, "z");
    await flushPromises();
    expect(undoShortcut.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(original);

    const redoShortcut = dispatchEditorShortcut(editor, "y");
    await flushPromises();
    expect(redoShortcut.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(expected);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiGet).toHaveBeenCalledTimes(3);
  });

  it("keeps inline document structures out of Polish and maps plain text offsets after them", async () => {
    const resource = notepadResource();
    const prefix = "Policy ";
    const selected = "remains active.";
    const original = `${prefix}${selected}`;
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-structured-selection-target" },
      content: [{ type: "text", text: prefix }, {
        type: "citation",
        attrs: {
          nodeId: "polish-structured-citation",
          sourceId: "source-policy",
          citationStyle: "authorYear",
          locator: null,
          resolvedText: "(Tan, 2026)",
          sourceStatus: "resolved"
        }
      }, { type: "text", text: selected }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as {
        requestId: string;
        projectId: string;
        documentId: string;
        revision: Record<string, unknown>;
      };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-polish-after-structured-inline",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Polished plain text after the citation.",
        baseRevision: request.revision,
        operations: [{
          operationId: "polish-after-structured-inline",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: "polish-structured-selection-target",
          fromOffset: prefix.length,
          toOffset: original.length,
          fromAffinity: "after",
          toAffinity: "before",
          text: "continues to apply.",
          expectedTextSha256: createHash("sha256").update(selected).digest("hex")
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = container.querySelector('[data-node-id="polish-structured-selection-target"]') as HTMLElement;
    const citation = paragraph.querySelector("[data-notepad-citation]") as HTMLElement;
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
    const prefixNode = textNodes.find((node) => node.textContent === "Policy");
    const selectedStartNode = textNodes.find((node) => node.textContent === "remains");
    const selectedEndNode = textNodes.find((node) => node.textContent === "active.");
    if (!prefixNode || !selectedStartNode || !selectedEndNode || !citation) {
      throw new Error("Structured polish target was not rendered");
    }

    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(prefixNode, 0);
      range.setEnd(selectedEndNode, selectedEndNode.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    expect(buttonByExactText(container, "Polish").disabled).toBe(true);
    expect(container.textContent).toContain(
      "The selection contains a citation, note, or other structure. Select plain text only to use Polish."
    );
    expect(apiFetch).not.toHaveBeenCalled();

    act(() => {
      const range = document.createRange();
      range.setStart(selectedStartNode, 0);
      range.setEnd(selectedEndNode, selectedEndNode.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();

    expect(buttonByExactText(container, "Polish").disabled).toBe(false);
    act(() => buttonByExactText(container, "Polish").click());
    await flushPromises();

    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(request.selectionReplacements).toEqual([{
      nodeId: "polish-structured-selection-target",
      fromOffset: prefix.length,
      toOffset: original.length,
      fromAffinity: "after"
    }]);
    expect(request.targetNodes).toEqual([{
      nodeId: "polish-structured-selection-target",
      text: original,
      truncated: false
    }]);
    expect(citation.isConnected).toBe(true);
    expect(paragraph.querySelector("[data-notepad-citation]")).toBe(citation);
    expect(paragraph.textContent).toContain(selected);
  });

  it("polishes a multi-paragraph selection as ordered exact replacements", async () => {
    const resource = notepadResource();
    const originals = [
      "Customer support answers very fast under SLA.",
      "The owner gets the result by 18:00."
    ];
    const polished = [
      "Customer support responds promptly under SLA.",
      "The owner receives the result by 18:00."
    ];
    const content = structuredClone(demoDocumentContent);
    content.document.content = originals.map((text, index) => ({
      type: "paragraph",
      attrs: { nodeId: `polish-multi-${index + 1}` },
      content: [{ type: "text", text }]
    }));
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as {
        requestId: string;
        projectId: string;
        documentId: string;
        revision: Record<string, unknown>;
        selectionReplacements: Array<{ nodeId: string; fromOffset: number; toOffset: number }>;
        targetNodes: Array<{ nodeId: string; text: string }>;
      };
      const nodes = new Map(request.targetNodes.map((node) => [node.nodeId, node.text]));
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-polish-multi",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Polished two selected paragraphs.",
        baseRevision: request.revision,
        operations: request.selectionReplacements.map((target, index) => {
          const source = nodes.get(target.nodeId) ?? "";
          const selected = source.slice(target.fromOffset, target.toOffset);
          return {
            operationId: `polish-multi-operation-${index + 1}`,
            type: "replaceText",
            yjsField: "default",
            targetNodeId: target.nodeId,
            fromOffset: target.fromOffset,
            toOffset: target.toOffset,
            text: polished[index],
            expectedTextSha256: createHash("sha256").update(selected).digest("hex")
          };
        }),
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const firstParagraph = container.querySelector('[data-node-id="polish-multi-1"]') as HTMLElement;
    const secondParagraph = container.querySelector('[data-node-id="polish-multi-2"]') as HTMLElement;
    const firstWalker = document.createTreeWalker(firstParagraph, NodeFilter.SHOW_TEXT);
    const secondWalker = document.createTreeWalker(secondParagraph, NodeFilter.SHOW_TEXT);
    const firstText = firstWalker.nextNode();
    const secondTextNodes: Text[] = [];
    while (secondWalker.nextNode()) secondTextNodes.push(secondWalker.currentNode as Text);
    const secondText = secondTextNodes.at(-1);
    if (!firstText || !secondText) throw new Error("Multi-paragraph polish text was not rendered");
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(firstText, 0);
      range.setEnd(secondText, secondText.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    expect(buttonByExactText(container, "Polish").disabled).toBe(false);
    act(() => buttonByExactText(container, "Polish").click());
    await flushPromises();

    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as {
      selectionReplacements: Array<{ nodeId: string; fromOffset: number; toOffset: number }>;
      maxProposalOperations: number;
    };
    expect(request.selectionReplacements).toEqual([
      { nodeId: "polish-multi-1", fromOffset: 0, toOffset: originals[0].length },
      { nodeId: "polish-multi-2", fromOffset: 0, toOffset: originals[1].length }
    ]);
    expect(request.maxProposalOperations).toBe(2);
    expect(container.querySelectorAll(".notepad-ai-review-card")).toHaveLength(2);
    expect(container.querySelectorAll('[data-review-side="suggestion"]')[0]?.textContent).toContain(polished[0]);
    expect(container.querySelectorAll('[data-review-side="suggestion"]')[1]?.textContent).toContain(polished[1]);

    act(() => buttonByExactText(container, "Discard proposal").click());
    expect(container.querySelectorAll(".notepad-ai-review-card")).toHaveLength(0);
    expect(firstParagraph.textContent).toBe(originals[0]);
    expect(secondParagraph.textContent).toBe(originals[1]);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("keeps an in-flight polish readable but unappliable after the user edits its selected text", async () => {
    const resource = notepadResource();
    const original = "The SLA response will reach the owner by 18:00.";
    const authoredUpdate = "The author changed this SLA response while AI was still generating.";
    const polished = "The SLA response will be delivered to the owner by 18:00.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-concurrent-edit-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let request: Record<string, unknown> | null = null;
    let resolveGeneration!: (response: Response) => void;
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      request = JSON.parse(String(init.body)) as Record<string, unknown>;
      return await new Promise<Response>((resolve) => {
        resolveGeneration = resolve;
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = container.querySelector('[data-node-id="polish-concurrent-edit-target"]') as HTMLElement;
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
    const firstText = textNodes[0];
    const lastText = textNodes.at(-1);
    if (!firstText || !lastText) throw new Error("Concurrent polish target text was not rendered");
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(firstText, 0);
      range.setEnd(lastText, lastText.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    act(() => buttonByExactText(container, "Polish").click());
    await waitForMockCalls(apiFetch, 1);
    expect(buttonByExactText(container, "Cancel generation")).toBeTruthy();

    const paste = dispatchEditorClipboard(editor, "paste", authoredUpdate);
    await flushPromises();
    expect(paste.defaultPrevented).toBe(true);
    expect(container.querySelector('[data-node-id="polish-concurrent-edit-target"]')?.textContent).toBe(authoredUpdate);

    if (!request) throw new Error("Concurrent polish request was not captured");
    await act(async () => {
      resolveGeneration(proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-polish-concurrent-edit",
        requestId: request!.requestId,
        projectId: request!.projectId,
        documentId: request!.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Polished the captured text before the author changed it.",
        baseRevision: request!.revision,
        operations: [{
          operationId: "polish-concurrent-edit",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: "polish-concurrent-edit-target",
          fromOffset: 0,
          toOffset: original.length,
          text: polished,
          expectedTextSha256: createHash("sha256").update(original).digest("hex")
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      }));
      await Promise.resolve();
    });
    await flushPromises();

    expect(container.querySelector('[data-review-side="original"]')?.textContent).toContain(original);
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(container.querySelector(".notepad-ai-stale-proposal")?.textContent)
      .toContain("The document changed after this suggestion was generated. Select the text and run Polish again.");
    expect(buttonByExactText(container, "Apply selected changes").disabled).toBe(true);
    expect(buttonByExactText(container, "Regenerate").disabled).toBe(true);
    expect(container.querySelector('[data-node-id="polish-concurrent-edit-target"]')?.textContent).toBe(authoredUpdate);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("cancels an in-flight polish without creating a proposal or changing text", async () => {
    const resource = notepadResource();
    const original = "The SLA response will reach the owner by 18:00.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-cancel-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let requestSignal: AbortSignal | undefined;
    apiFetch
      .mockImplementationOnce(async (_path: string, init: RequestInit) => {
        requestSignal = init.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          requestSignal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true }
          );
        });
      })
      .mockRejectedValueOnce(new Error("NOTEPAD_AI_POLISH_SEMANTIC_DRIFT:permission"))
      .mockRejectedValueOnce(new Error("NOTEPAD_AI_POLISH_SEMANTIC_DRIFT:permission"));

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = container.querySelector('[data-node-id="polish-cancel-target"]') as HTMLElement;
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
    const firstText = textNodes[0];
    const lastText = textNodes.at(-1);
    if (!firstText || !lastText) throw new Error("Polish cancellation target was not rendered");
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(firstText, 0);
      range.setEnd(lastText, lastText.textContent?.length ?? 0);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "Polish").click());
    await flushPromises();

    expect(buttonByExactText(container, "Cancel generation")).toBeTruthy();
    expect(requestSignal?.aborted).toBe(false);
    act(() => buttonByExactText(container, "Cancel generation").click());
    await flushPromises();

    expect(requestSignal?.aborted).toBe(true);
    expect(buttonByExactText(container, "Generate proposal")).toBeTruthy();
    expect(container.textContent).toContain("Generation canceled. The document was not changed.");
    expect(container.querySelector(".notepad-ai-proposal-preview")).toBeNull();
    expect(paragraph.textContent).toBe(original);
    expect(apiPost).not.toHaveBeenCalled();

    act(() => buttonByExactText(container, "Polish").click());
    await flushPromises();
    expect(apiFetch).toHaveBeenCalledTimes(3);
    const firstAttempt = JSON.parse(String((apiFetch.mock.calls[1]?.[1] as RequestInit).body)) as Record<string, unknown>;
    const retryAttempt = JSON.parse(String((apiFetch.mock.calls[2]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(retryAttempt.requestId).not.toBe(firstAttempt.requestId);
    expect(retryAttempt.revision).toEqual(firstAttempt.revision);
    expect(retryAttempt.selection).toEqual(firstAttempt.selection);
    expect(retryAttempt.selectionReplacements).toEqual(firstAttempt.selectionReplacements);
    expect(retryAttempt.previousSuggestionTexts).toBeUndefined();
    expect(retryAttempt.instruction).toContain("Retry once");
    expect(container.textContent).toContain(
      "AI could not produce a safe, meaningful polish after one retry. The document was not changed."
    );
    expect(container.textContent).not.toContain("NOTEPAD_AI_POLISH_SEMANTIC_DRIFT");
    expect(container.querySelector(".notepad-ai-proposal-preview")).toBeNull();
    expect(paragraph.textContent).toBe(original);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("retries an unchanged polish once against the same selection and keeps the recovered proposal review-only", async () => {
    const resource = notepadResource();
    const original = "The operations team, it will quickly review the berth plan.";
    const polished = "The operations team will promptly review the berth plan.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-retry-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch
      .mockRejectedValueOnce(new Error("Platform writing model returned the selected text without polishing it"))
      .mockImplementationOnce(async (_path: string, init: RequestInit) => {
        const request = JSON.parse(String(init.body)) as Record<string, unknown>;
        return proposalStream({
          kind: "foundry.notepad.ai.proposal",
          protocolVersion: 1,
          proposalId: "proposal-polish-retry",
          requestId: request.requestId,
          projectId: request.projectId,
          documentId: request.documentId,
          createdAt: "2026-07-15T00:00:01.000Z",
          summary: "Recovered a meaningful polish after one unchanged candidate.",
          baseRevision: request.revision,
          operations: [{
            operationId: "polish-retry-operation",
            type: "replaceText",
            yjsField: "default",
            targetNodeId: "polish-retry-target",
            fromOffset: 0,
            toOffset: original.length,
            text: polished,
            expectedTextSha256: createHash("sha256").update(original).digest("hex")
          }],
          evidence: [],
          warnings: [],
          requiresReview: true
        });
      });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const paragraph = selectEntireNotepadNode(container, "polish-retry-target");
    await flushPromises();
    enableAiCoWrite(container);

    act(() => buttonByExactText(container, "Polish").click());
    await waitForMockCalls(apiFetch, 2);
    await flushPromises();

    const firstAttempt = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    const retryAttempt = JSON.parse(String((apiFetch.mock.calls[1]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(retryAttempt.requestId).not.toBe(firstAttempt.requestId);
    expect(retryAttempt.revision).toEqual(firstAttempt.revision);
    expect(retryAttempt.selection).toEqual(firstAttempt.selection);
    expect(retryAttempt.selectionReplacements).toEqual(firstAttempt.selectionReplacements);
    expect(retryAttempt.previousSuggestionTexts).toEqual([original]);
    expect(retryAttempt.instruction).toContain("Do not return the source unchanged");
    expect(retryAttempt.instruction).toContain("changing the syntax, clause order, word order, connective, or punctuation");
    expect(retryAttempt.instruction).toContain("subject, scope, action, object, and strength");
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(container.textContent).not.toContain("Platform writing model returned the selected text");
    expect(paragraph.textContent).toBe(original);
    expect(apiPost).not.toHaveBeenCalled();

    act(() => buttonByExactText(container, "Discard proposal").click());
    apiFetch
      .mockRejectedValueOnce(new Error("Platform writing model returned the selected text without polishing it"))
      .mockRejectedValueOnce(new Error("Platform writing model returned the selected text without polishing it"));
    act(() => buttonByExactText(container, "Polish").click());
    await waitForMockCalls(apiFetch, 4);
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(4);
    expect(container.textContent).toContain(
      "AI could not produce a safe, meaningful polish after one retry. The document was not changed."
    );
    expect(container.textContent).not.toContain("Platform writing model returned the selected text");
    expect(container.querySelector(".notepad-ai-proposal-preview")).toBeNull();
    expect(paragraph.textContent).toBe(original);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("retries a deterministic polish candidate-quality rejection once without exposing the rejected output", async () => {
    const resource = notepadResource();
    const original = "The operations team will review the berth plan by 18:00.";
    const polished = "By 18:00, the operations team will review the berth plan.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-quality-retry-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch
      .mockRejectedValueOnce(new Error(
        "Platform writing model changed or removed protected selection token: 18:00"
      ))
      .mockImplementationOnce(async (_path: string, init: RequestInit) => {
        const request = JSON.parse(String(init.body)) as Record<string, unknown>;
        return proposalStream({
          kind: "foundry.notepad.ai.proposal",
          protocolVersion: 1,
          proposalId: "proposal-polish-quality-retry",
          requestId: request.requestId,
          projectId: request.projectId,
          documentId: request.documentId,
          createdAt: "2026-07-15T00:00:02.000Z",
          summary: "Recovered a protected-token polish after one candidate rejection.",
          baseRevision: request.revision,
          operations: [{
            operationId: "polish-quality-retry-operation",
            type: "replaceText",
            yjsField: "default",
            targetNodeId: "polish-quality-retry-target",
            fromOffset: 0,
            toOffset: original.length,
            text: polished,
            expectedTextSha256: createHash("sha256").update(original).digest("hex")
          }],
          evidence: [],
          warnings: [],
          requiresReview: true
        });
      });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const paragraph = selectEntireNotepadNode(container, "polish-quality-retry-target");
    await flushPromises();
    enableAiCoWrite(container);

    act(() => buttonByExactText(container, "Polish").click());
    await waitForMockCalls(apiFetch, 2);
    await flushPromises();

    const firstAttempt = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, unknown>;
    const retryAttempt = JSON.parse(String((apiFetch.mock.calls[1]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(retryAttempt.requestId).not.toBe(firstAttempt.requestId);
    expect(retryAttempt.revision).toEqual(firstAttempt.revision);
    expect(retryAttempt.selectionReplacements).toEqual(firstAttempt.selectionReplacements);
    expect(retryAttempt.previousSuggestionTexts).toBeUndefined();
    expect(retryAttempt.instruction).toContain("Return only the replacement text");
    expect(retryAttempt.instruction).toContain("comparable length");
    expect(retryAttempt.instruction).toContain("number, date, time, amount");
    expect(container.querySelector('[data-review-side="suggestion"]')?.textContent).toContain(polished);
    expect(container.textContent).not.toContain("protected selection token");
    expect(paragraph.textContent).toBe(original);
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("does not retry a rejected polish after the selected document revision changes", async () => {
    const resource = notepadResource();
    const original = "The operations team should review the berth plan.";
    const authoredUpdate = "The author replaced the selected paragraph while polish was running.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "polish-retry-stale-target" },
      content: [{ type: "text", text: original }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let rejectGeneration!: (cause: Error) => void;
    apiFetch.mockImplementationOnce(async () => await new Promise<Response>((_resolve, reject) => {
      rejectGeneration = reject;
    }));

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    selectEntireNotepadNode(container, "polish-retry-stale-target");
    await flushPromises();
    enableAiCoWrite(container);

    act(() => buttonByExactText(container, "Polish").click());
    await waitForMockCalls(apiFetch, 1);
    const paste = dispatchEditorClipboard(editor, "paste", authoredUpdate);
    await flushPromises();
    expect(paste.defaultPrevented).toBe(true);

    await act(async () => {
      rejectGeneration(new Error("NOTEPAD_AI_POLISH_SEMANTIC_DRIFT:recommendation-obligation"));
      await Promise.resolve();
    });
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-node-id="polish-retry-stale-target"]')?.textContent).toBe(authoredUpdate);
    expect(container.querySelector(".notepad-ai-proposal-preview")).toBeNull();
    expect(container.textContent).toContain(
      "The polish changed a negation, prohibition, obligation, or permission in the selected text, so it was blocked."
    );
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("does not offer automatic continuation inside a heading", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "heading",
      attrs: { nodeId: "heading-no-inline-continuation", level: 1 },
      content: [{ type: "text", text: "Customer escalation policy" }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const heading = container.querySelector('[data-node-id="heading-no-inline-continuation"]') as HTMLElement;
    const headingText = heading.firstChild;
    if (!headingText || headingText.nodeType !== Node.TEXT_NODE) throw new Error("Heading text node was not rendered");
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(headingText, headingText.textContent?.length ?? 0);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);

    expect(buttonByExactText(container, "Continue").disabled).toBe(true);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    expect(apiFetch).not.toHaveBeenCalled();
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(container.querySelector('[data-node-id="heading-no-inline-continuation"]')?.textContent)
      .toBe("Customer escalation policy");
  });

  it("continues the deepest stable paragraph inside a list item", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const authoredText = "Track the escalation owner and next checkpoint.";
    content.document.content = [{
      type: "bulletList",
      attrs: { nodeId: "ai-list-target", bulletStyle: "disc" },
      content: [{
        type: "listItem",
        attrs: { nodeId: "ai-list-item-target" },
        content: [{
          type: "paragraph",
          attrs: { nodeId: "ai-list-paragraph-target" },
          content: [{ type: "text", text: authoredText }]
        }]
      }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-list-inline",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Continue one list item.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-list-inline",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: " Record each update in the decision log.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const listParagraph = container.querySelector('[data-node-id="ai-list-paragraph-target"]') as HTMLElement;
    let listTextNode: Node = listParagraph;
    while (listTextNode.lastChild) listTextNode = listTextNode.lastChild;
    if (listTextNode.nodeType !== Node.TEXT_NODE) throw new Error("List paragraph text node was not rendered");
    act(() => {
      editor.focus();
      const range = document.createRange();
      range.setStart(listTextNode, listTextNode.textContent?.length ?? 0);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    expect(buttonByExactText(container, "Continue").disabled).toBe(false);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(1);
    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as {
      cursorInsertion: { nodeId: string; textOffset: number };
      targetNodes: Array<{ nodeId: string; text: string }>;
    };
    expect(request.cursorInsertion).toEqual({
      nodeId: "ai-list-paragraph-target",
      textOffset: authoredText.length
    });
    expect(request.targetNodes).toEqual([{
      nodeId: "ai-list-paragraph-target",
      text: authoredText,
      truncated: false
    }]);
    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent)
      .toBe(" Record each update in the decision log.");

    act(() => editor.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true
    })));
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(container.querySelector('[data-node-id="ai-list-paragraph-target"]')?.textContent).toBe(authoredText);
  });

  it("regenerates a dismissed inline continuation with the previous candidate", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const authoredText = "The response is ready for the next governed action.";
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "inline-regenerate-target" },
      content: [{ type: "text", text: authoredText }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const suggestions = [
      " The reviewer will notify the customer before 18:00.",
      " The customer will receive the reviewed outcome before 18:00."
    ];
    let generation = 0;
    apiFetch.mockImplementation(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      const text = suggestions[generation++]!;
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: `proposal-inline-regenerate-${String(generation)}`,
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Regenerate one inline continuation.",
        baseRevision: request.revision,
        operations: [{
          operationId: `continue-inline-regenerate-${String(generation)}`,
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text,
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent).toBe(suggestions[0]);
    act(() => editor.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true
    })));
    act(() => buttonByExactText(container, "Continue").click());
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(2);
    const retryRequest = JSON.parse(String((apiFetch.mock.calls[1]?.[1] as RequestInit).body)) as {
      previousSuggestionTexts?: string[];
    };
    expect(retryRequest.previousSuggestionTexts).toEqual([suggestions[0]]);
    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent).toBe(suggestions[1]);
    const authoredProjection = container.querySelector('[data-node-id="inline-regenerate-target"]')?.cloneNode(true) as HTMLElement;
    authoredProjection.querySelector(".notepad-ai-inline-suggestion")?.remove();
    expect(authoredProjection.textContent).toBe(authoredText);
  });

  it("dismisses an automatic empty-paragraph continuation without inserting text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      { type: "paragraph", attrs: { nodeId: "empty-dismiss-target" } }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-empty-dismiss",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "Start a new paragraph.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-empty-dismiss",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: "The confirmed outcome will be recorded in the decision log.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent)
      .toBe("The confirmed outcome will be recorded in the decision log.");
    const escape = new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(escape));

    expect(escape.defaultPrevented).toBe(true);
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(container.querySelector('[data-node-id="empty-dismiss-target"]')?.textContent).toBe("");
  });

  it("cancels an in-flight continuation when the author changes the cursor text", async () => {
    const resource = notepadResource();
    const authored = "Continue this response";
    const appended = " with a newer authored ending";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "continuation-concurrent-edit-target" },
        content: [{ type: "text", text: authored }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let requestSignal: AbortSignal | undefined;
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      requestSignal = init.signal ?? undefined;
      return await new Promise<Response>((_resolve, reject) => {
        const rejectAsCanceled = () => reject(new DOMException("Aborted", "AbortError"));
        if (requestSignal?.aborted) rejectAsCanceled();
        else requestSignal?.addEventListener("abort", rejectAsCanceled, { once: true });
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(requestSignal?.aborted).toBe(false);
    const paste = dispatchEditorClipboard(editor, "paste", appended);
    await flushPromises();

    expect(paste.defaultPrevented).toBe(true);
    expect(requestSignal?.aborted).toBe(true);
    expect(container.querySelector('[data-node-id="continuation-concurrent-edit-target"]')?.textContent)
      .toBe(`${authored}${appended}`);
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("shows automatic continuation progress and lets Escape cancel the in-flight request", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "automatic-continue-target" },
        content: [{ type: "text", text: "Continue this response automatically" }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let requestSignal: AbortSignal | undefined;
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      requestSignal = init.signal ?? undefined;
      return await new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "AI co-write: On").click());

    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(buttonByExactText(container, "AI co-write: Continuing…")).toBeTruthy();
    expect(container.querySelector(".notepad-ai-status-button.is-generating .notepad-ai-status-dot")).toBeTruthy();

    const escape = new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(escape));
    await flushPromises();
    expect(escape.defaultPrevented).toBe(true);
    expect(requestSignal?.aborted).toBe(true);
    expect(buttonByExactText(container, "AI co-write: On")).toBeTruthy();
    expect(editor.textContent).toContain("Continue this response automatically");
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
  });

  it("waits for Chinese IME composition to finish before requesting continuation", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "ime-continue-target" },
        content: [{ type: "text", text: "客户问题已经核实" }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let requestSignal: AbortSignal | undefined;
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      requestSignal = init.signal ?? undefined;
      return await new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    vi.useFakeTimers();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "AI co-write: On").click());
    act(() => editor.dispatchEvent(new Event("compositionstart", { bubbles: true, cancelable: true })));

    await act(async () => vi.advanceTimersByTimeAsync(1_450));
    expect(apiFetch).not.toHaveBeenCalled();

    act(() => editor.dispatchEvent(new Event("compositionend", { bubbles: true, cancelable: true })));
    await flushPromises();
    await act(async () => vi.advanceTimersByTimeAsync(1_450));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(requestSignal?.aborted).toBe(false);

    act(() => editor.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape", code: "Escape", bubbles: true, cancelable: true
    })));
    await flushPromises();
    expect(requestSignal?.aborted).toBe(true);
    vi.useRealTimers();
  });

  it("surfaces manual continuation failures without changing the document", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "failed-continue-target" },
        content: [{ type: "text", text: "Keep this authored response unchanged" }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiFetch
      .mockRejectedValueOnce(new Error("Platform writing model is temporarily unavailable"))
      .mockRejectedValueOnce(new Error("NOTEPAD_AI_UNGROUNDED_CONTINUATION:language-mismatch"))
      .mockRejectedValueOnce(new Error("NOTEPAD_AI_UNGROUNDED_CONTINUATION:language-mismatch"));
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const authoredText = editor.textContent;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "Continue").click());
    await flushPromises();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(buttonByExactText(container, "AI co-write: Continuation failed")).toBeTruthy();
    expect(container.querySelector(".notepad-ai-status-button.has-failed")).toBeTruthy();
    expect(editor.textContent).toBe(authoredText);
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(container.textContent).toContain("Platform writing model is temporarily unavailable");
    expect(buttonByExactText(container, "Continue")).toBeTruthy();

    act(() => buttonByExactText(container, "Continue").click());
    await flushPromises();
    expect(apiFetch).toHaveBeenCalledTimes(3);
    expect(editor.textContent).toBe(authoredText);
    expect(container.querySelector(".notepad-ai-inline-suggestion")).toBeNull();
    expect(container.textContent).toContain(
      "AI could not produce a safe continuation after one retry. Nothing was inserted. Select Continue to try again."
    );
    expect(container.textContent).not.toContain("NOTEPAD_AI_UNGROUNDED_CONTINUATION");
    const firstGroundingRequest = JSON.parse(String((apiFetch.mock.calls[1]?.[1] as RequestInit).body)) as Record<string, unknown>;
    const secondGroundingRequest = JSON.parse(String((apiFetch.mock.calls[2]?.[1] as RequestInit).body)) as Record<string, unknown>;
    expect(secondGroundingRequest.requestId).not.toBe(firstGroundingRequest.requestId);
    expect({
      ...secondGroundingRequest,
      requestId: firstGroundingRequest.requestId,
      instruction: firstGroundingRequest.instruction
    }).toEqual(firstGroundingRequest);
    expect(secondGroundingRequest.instruction).toContain("Try once more. Return one different, natural sentence");
  });

  it("starts an empty paragraph and accepts one inline continuation only after its audit preparation is readable", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "audited-continue-target" }
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiGet.mockRejectedValueOnce(new TypeError("Lost audit readback response"));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[1]?.[1] as { applicationId?: string })?.applicationId }],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[1]?.[1] as { applicationId?: string })?.applicationId }],
      applications: [{ applicationId: (apiPost.mock.calls[2]?.[1] as { applicationId?: string })?.applicationId }]
    }));
    const auditWriteResponse = async (_path: string, request: Record<string, unknown>) => ({
      ...request,
      actorId: "reviewer-a",
      recordedAt: "2026-07-14T00:00:02.000Z"
    });
    apiPost.mockRejectedValueOnce(new TypeError("Lost audit response"));
    apiPost.mockImplementationOnce(auditWriteResponse);
    apiPost.mockImplementationOnce(auditWriteResponse);
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-inline-audited",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "One inline continuation.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-inline-audited",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: "We will provide the confirmed outcome by 18:00.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "AI co-write: On").click());
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    const request = JSON.parse(String((apiFetch.mock.calls[0]?.[1] as RequestInit).body)) as {
      cursorInsertion: { nodeId: string; textOffset: number };
      nearbyText: string;
      targetNodes: Array<{ nodeId: string; text: string }>;
    };
    expect(request.cursorInsertion).toEqual({ nodeId: "audited-continue-target", textOffset: 0 });
    expect(request.nearbyText.trim().length).toBeGreaterThan(2);
    expect(request.targetNodes).toEqual([{
      nodeId: "audited-continue-target",
      text: "",
      truncated: false
    }]);
    const ghostSuggestion = container.querySelector(".notepad-ai-inline-suggestion") as HTMLElement;
    expect(ghostSuggestion.textContent).toBe("We will provide the confirmed outcome by 18:00.");
    expect(ghostSuggestion.dataset.notepadAiInlineKeyboardHint).toBe("Tab to accept · Esc to dismiss");
    expect(ghostSuggestion.getAttribute("aria-label")).toContain("Tab to accept · Esc to dismiss");
    const firstTab = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true });
    act(() => editor.dispatchEvent(firstTab));
    const secondTab = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true });
    act(() => editor.dispatchEvent(secondTab));
    await waitForMockCalls(apiPost, 3);
    await waitForMockCalls(apiGet, 5);
    await flushPromises();

    expect(firstTab.defaultPrevented).toBe(true);
    expect(editor.textContent?.match(/We will provide the confirmed outcome by 18:00\./gu)).toHaveLength(1);
    expect(apiPost).toHaveBeenCalledTimes(3);
    expect(apiPost.mock.calls[0]?.[0]).toBe(
      "/api/projects/project-a/resources/doc-1/notepad-ai/proposals/proposal-inline-audited/application-preparations"
    );
    expect(apiPost.mock.calls[1]?.[0]).toBe(
      "/api/projects/project-a/resources/doc-1/notepad-ai/proposals/proposal-inline-audited/application-preparations"
    );
    expect(apiPost.mock.calls[2]?.[0]).toBe(
      "/api/projects/project-a/resources/doc-1/notepad-ai/proposals/proposal-inline-audited/applications"
    );
    expect(apiGet).toHaveBeenCalledTimes(5);

    const undo = container.querySelector('[aria-label="Undo"]') as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    const undoShortcut = dispatchEditorShortcut(editor, "z");
    await flushPromises();

    expect(undoShortcut.defaultPrevented).toBe(true);
    expect(container.querySelector('[data-node-id="audited-continue-target"]')?.textContent).toBe("");
    expect(apiPost).toHaveBeenCalledTimes(3);
    expect(apiGet).toHaveBeenCalledTimes(5);

    const redoShortcut = dispatchEditorShortcut(editor, "y");
    await flushPromises();

    expect(redoShortcut.defaultPrevented).toBe(true);
    expect(container.querySelector('[data-node-id="audited-continue-target"]')?.textContent)
      .toBe("We will provide the confirmed outcome by 18:00.");
    expect(apiPost).toHaveBeenCalledTimes(3);
    expect(apiGet).toHaveBeenCalledTimes(5);
  });

  it("rejects an accepted continuation when the author edits before preparation readback completes", async () => {
    const resource = notepadResource();
    const authored = "The team has reviewed the request.";
    const appended = " The author added a newer conclusion.";
    const aiContinuation = " AI would add an outdated conclusion.";
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "continuation-accept-race-target" },
        content: [{ type: "text", text: authored }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let resolvePreparationRead!: (value: Record<string, unknown>) => void;
    apiGet.mockImplementationOnce(async () => new Promise((resolve) => {
      resolvePreparationRead = resolve;
    }));
    apiPost.mockImplementationOnce(async (_path: string, request: Record<string, unknown>) => ({
      ...request,
      actorId: "reviewer-a",
      recordedAt: "2026-07-14T00:00:02.000Z"
    }));
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-continuation-accept-race",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "One continuation captured before the author kept typing.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continuation-accept-race",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: aiContinuation,
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    expect(container.querySelector(".notepad-ai-inline-suggestion")?.textContent).toBe(aiContinuation);
    const tab = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true });
    act(() => editor.dispatchEvent(tab));
    await waitForMockCalls(apiPost, 1);
    expect(tab.defaultPrevented).toBe(true);

    const paste = dispatchEditorClipboard(editor, "paste", appended);
    await flushPromises();
    expect(paste.defaultPrevented).toBe(true);
    expect(container.querySelector('[data-node-id="continuation-accept-race-target"]')?.textContent)
      .toBe(`${authored}${appended}`);

    const applicationId = (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId;
    await act(async () => resolvePreparationRead({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId }],
      applications: []
    }));
    await flushPromises();

    expect(container.querySelector('[data-node-id="continuation-accept-race-target"]')?.textContent)
      .toBe(`${authored}${appended}`);
    expect(container.textContent).toContain("The proposal no longer applies to the current document.");
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("hard-stops an inline continuation when AI is disabled before document commit", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "disabled-before-commit-target" },
        content: [{ type: "text", text: "The authored response must remain unchanged." }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    let applicationSignal: AbortSignal | undefined;
    apiPost.mockImplementationOnce(async (
      _path: string,
      _request: Record<string, unknown>,
      options?: { signal?: AbortSignal }
    ) => new Promise((_resolve, reject) => {
      applicationSignal = options?.signal;
      const rejectAsAborted = () => reject(new DOMException("Aborted", "AbortError"));
      if (applicationSignal?.aborted) rejectAsAborted();
      else applicationSignal?.addEventListener("abort", rejectAsAborted, { once: true });
    }));
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-inline-disabled-before-commit",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "One inline continuation.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-inline-disabled-before-commit",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: " This text must never be committed.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    const tab = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true });
    act(() => editor.dispatchEvent(tab));
    await waitForMockCalls(apiPost, 1);
    expect(applicationSignal?.aborted).toBe(false);
    const masterSwitch = container.querySelector('[aria-label="AI co-write master switch"]') as HTMLInputElement;
    act(() => masterSwitch.click());
    await flushPromises();

    expect(applicationSignal?.aborted).toBe(true);
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-node-id="disabled-before-commit-target"]')?.textContent)
      .toBe("The authored response must remain unchanged.");
    expect(editor.textContent).not.toContain("This text must never be committed.");
    expect(buttonByExactText(container, "AI co-write: Off")).toBeTruthy();
  });

  it("finishes the final audit when AI is disabled after an inline continuation commits", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "disabled-after-commit-target" },
        content: [{ type: "text", text: "The team has completed its review." }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: [{ applicationId: (apiPost.mock.calls[1]?.[1] as { applicationId?: string })?.applicationId }]
    }));
    apiPost.mockImplementationOnce(async (_path: string, request: Record<string, unknown>) => ({
      ...request,
      actorId: "reviewer-a",
      recordedAt: "2026-07-14T00:00:02.000Z"
    }));
    let resolveFinalAudit!: (value: Record<string, unknown>) => void;
    apiPost.mockImplementationOnce(async (_path: string, request: Record<string, unknown>) => new Promise((resolve) => {
      resolveFinalAudit = resolve;
      void request;
    }));
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-inline-disabled-after-commit",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "One inline continuation.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-inline-disabled-after-commit",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: " We will send the final answer today.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    act(() => editor.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Tab", code: "Tab", bubbles: true, cancelable: true
    })));
    await waitForMockCalls(apiPost, 2);
    expect(editor.textContent?.match(/We will send the final answer today\./gu)).toHaveLength(1);
    expect(apiPost.mock.calls[1]).toHaveLength(2);
    const masterSwitch = container.querySelector('[aria-label="AI co-write master switch"]') as HTMLInputElement;
    act(() => masterSwitch.click());
    const finalRequest = apiPost.mock.calls[1]?.[1] as Record<string, unknown>;
    await act(async () => resolveFinalAudit({
      ...finalRequest,
      actorId: "reviewer-a",
      recordedAt: "2026-07-14T00:00:03.000Z"
    }));
    await waitForMockCalls(apiGet, 3);
    await flushPromises();

    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiGet).toHaveBeenCalledTimes(3);
    expect(editor.textContent?.match(/We will send the final answer today\./gu)).toHaveLength(1);
    expect(buttonByExactText(container, "AI co-write: Off")).toBeTruthy();
  });

  it("does not change the document when inline continuation audit preparation fails", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      ...(content.document.content ?? []),
      {
        type: "paragraph",
        attrs: { nodeId: "failed-audit-continue-target" },
        content: [{ type: "text", text: "Keep this authored sentence unchanged." }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    apiPost.mockRejectedValueOnce(new Error("Application preparation service unavailable"));
    apiPost.mockRejectedValueOnce(new Error("Application preparation service unavailable"));
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      const cursorInsertion = request.cursorInsertion as { nodeId: string; textOffset: number };
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-inline-preparation-failure",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-14T00:00:01.000Z",
        summary: "One inline continuation.",
        baseRevision: request.revision,
        operations: [{
          operationId: "continue-inline-preparation-failure",
          type: "replaceText",
          yjsField: "default",
          targetNodeId: cursorInsertion.nodeId,
          fromOffset: cursorInsertion.textOffset,
          toOffset: cursorInsertion.textOffset,
          text: " This must not be inserted.",
          expectedTextSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        }],
        evidence: [],
        warnings: [],
        requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => {
      editor.focus();
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
      }));
    });
    await flushPromises();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "AI co-write: On").click());
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 1_450));
    });
    await flushPromises();

    const tab = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true });
    act(() => editor.dispatchEvent(tab));
    await waitForMockCalls(apiPost, 2);

    expect(tab.defaultPrevented).toBe(true);
    expect(apiPost).toHaveBeenCalledTimes(2);
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-node-id="failed-audit-continue-target"]')?.textContent)
      .toBe("Keep this authored sentence unchanged.");
    expect(editor.textContent).not.toContain("This must not be inserted.");
    act(() => buttonByExactText(container, "AI co-write: On").click());
    expect(container.textContent).toContain("Application preparation service unavailable");
  });

  it("opens the bounded AI co-writing surface and returns a review-only proposal", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      return proposalStream({
      kind: "foundry.notepad.ai.proposal",
      protocolVersion: 1,
      proposalId: "proposal-1",
      requestId: request.requestId,
      projectId: request.projectId,
      documentId: request.documentId,
      createdAt: "2026-07-13T00:00:00.000Z",
      summary: "建议在当前中英混排政策后补充一段可审阅的服务承诺。",
      baseRevision: {
        ...(request.revision as Record<string, unknown>),
        yjsStateVector: "stale-proposal-state"
      },
      operations: [],
      evidence: [],
      warnings: [],
      requiresReview: true
      });
    });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    enableAiCoWrite(container);
    expect(container.querySelector('[aria-label="AI co-writing panel"]')).toBeTruthy();
    const instruction = container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement;
    act(() => setTextAreaValue(instruction, "续写一段 bilingual service commitment，保持正式且简洁。"));
    act(() => buttonByExactText(container, "Generate proposal").click());
    await flushPromises();

    expect(apiFetch).toHaveBeenCalledTimes(1);
    const [path, init] = apiFetch.mock.calls[0] as [string, RequestInit];
    const request = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(path).toBe("/api/projects/project-a/resources/doc-1/notepad-ai/proposals/stream");
    expect(request).not.toHaveProperty("providerApiKey");
    expect(request).toMatchObject({
      projectId: "project-a",
      documentId: "doc-1",
      runMode: "quick",
      intent: "draft",
      allowPlatformTools: false
    });
    expect(container.textContent).toContain("建议在当前中英混排政策后补充一段可审阅的服务承诺。");
    expect(container.textContent).toContain("Platform model is generating");
    expect(buttonByExactText(container, "Apply selected changes").disabled).toBe(true);
    expect(buttonByExactText(container, "Regenerate").disabled).toBe(true);
    expect(buttonByExactText(container, "Regenerate").title)
      .toContain("The document changed after this suggestion was generated");
    expect(container.querySelector(".notepad-ai-stale-proposal")?.textContent)
      .toContain("The document changed after this suggestion was generated. Select the text and run Polish again.");
    expect(container.textContent).not.toContain("The collaborative document advanced after the proposal context was captured.");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("sends only explicitly selected sibling documents to platform knowledge retrieval", async () => {
    const refund = {
      ...notepadResource(),
      resourceId: "doc-refund",
      name: "测试资料｜企业退款政策",
      metadata: { ...notepadResource().metadata, documentationTitle: "测试资料｜企业退款政策" }
    };
    const logistics = {
      ...notepadResource(),
      resourceId: "doc-logistics",
      name: "测试资料｜物流政策",
      metadata: { ...notepadResource().metadata, documentationTitle: "测试资料｜物流政策" }
    };
    apiGet.mockResolvedValueOnce({
      kind: "platform_project_resources",
      items: [notepadResource(), refund, logistics], page: { limit: 100, nextCursor: null }
    });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      return proposalStream({
      kind: "foundry.notepad.ai.proposal",
      protocolVersion: 1,
      proposalId: "proposal-references",
      requestId: request.requestId,
      projectId: request.projectId,
      documentId: request.documentId,
      createdAt: "2026-07-13T00:00:00.000Z",
      summary: "Grounded proposal",
      baseRevision: request.revision,
      operations: [], evidence: [], warnings: [], requiresReview: true
      });
    });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);
    const knowledgeSwitch = container.querySelector('input[aria-label="Platform knowledge retrieval"]') as HTMLInputElement;
    expect(knowledgeSwitch.checked).toBe(false);
    act(() => knowledgeSwitch.click());
    expect(knowledgeSwitch.checked).toBe(true);
    expect(container.textContent).toContain("2 selected");
    act(() => buttonByExactText(container, "Reference scope").click());

    const refundCheckbox = checkboxByLabel(container, "测试资料｜企业退款政策");
    const logisticsCheckbox = checkboxByLabel(container, "测试资料｜物流政策");
    expect(refundCheckbox.checked).toBe(true);
    expect(logisticsCheckbox.checked).toBe(true);
    act(() => refundCheckbox.click());
    act(() => setTextAreaValue(
      container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement,
      "Use the selected logistics policy to explain high-value address changes."
    ));
    act(() => buttonByExactText(container, "Generate proposal").click());
    await flushPromises();

    const [, streamInit] = apiFetch.mock.calls[0] as [string, RequestInit];
    const request = JSON.parse(String(streamInit.body)) as Record<string, unknown>;
    expect(request.allowPlatformTools).toBe(true);
    expect(request.referencedResources).toEqual([{
      projectId: "project-a",
      resourceId: "doc-logistics",
      resourceType: "runtime-notepad",
      title: "测试资料｜物流政策"
    }]);
  });

  it("uploads a text reference into the current project knowledge scope", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiPost.mockResolvedValueOnce({
      kind: "platform_project_resource",
      resource: {
        ...notepadResource(),
        resourceId: "upload-reference-1",
        name: "shipping-brief.md",
        resourceType: "upload-files",
        metadata: {
          source: "notepad-ai-reference-upload",
          notepadAiReference: true,
          plainText: "[shipping-brief.md]\nPort closure begins at 18:00."
        }
      }
    });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);

    const input = container.querySelector('input[type="file"][aria-label="Upload external references"]') as HTMLInputElement;
    const file = new File(["Port closure begins at 18:00."], "shipping-brief.md", { type: "text/markdown" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await flushPromises();
    });
    await waitForMockCalls(apiPost, 1);

    expect(apiPost).toHaveBeenCalledTimes(1);
    const [path, body] = apiPost.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe("/api/projects/project-a/resources/doc-1/notepad-ai/references");
    expect(body).toMatchObject({ files: [{ fileName: "shipping-brief.md", mimeType: "text/markdown" }] });
    expect((container.querySelector('input[aria-label="Platform knowledge retrieval"]') as HTMLInputElement).checked).toBe(true);
    expect(checkboxByLabel(container, "shipping-brief.md").checked).toBe(true);
    expect(container.textContent).toContain("Added 1 external references");
  });

  it("discards an AI reference upload that finishes after the author switches documents", async () => {
    const first = notepadResource();
    const second = structuredClone(first);
    second.resourceId = "doc-2";
    second.name = "Second governed document";
    second.metadata.documentationTitle = "Second governed document";
    apiGet.mockResolvedValueOnce({
      kind: "platform_project_resources",
      items: [first, second], page: { limit: 100, nextCursor: null }
    });
    let resolveUpload: ((value: unknown) => void) | undefined;
    apiPost.mockImplementationOnce(() => new Promise((resolve) => {
      resolveUpload = resolve;
    }));
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);

    const input = container.querySelector('input[type="file"][aria-label="Upload external references"]') as HTMLInputElement;
    const file = new File(["Old document context"], "late-reference.md", { type: "text/markdown" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
    await waitForMockCalls(apiPost, 1);

    const back = container.querySelector('[aria-label="Back to Notepad home"]') as HTMLButtonElement;
    act(() => back.click());
    await flushPromises();
    act(() => rowByText(container, "Second governed document").click());
    await flushPromises();

    act(() => resolveUpload?.({
      kind: "platform_project_resource",
      resource: {
        ...notepadResource(),
        resourceId: "late-reference",
        name: "late-reference.md",
        resourceType: "upload-files",
        metadata: {
          source: "notepad-ai-reference-upload",
          notepadAiReference: true,
          plainText: "[late-reference.md]\nOld document context"
        }
      }
    }));
    await flushPromises();

    expect(container.textContent).toContain("Second governed document");
    expect(container.textContent).not.toContain("late-reference.md");
    expect(container.textContent).not.toContain("Added 1 external references");
  });

  it("queues deep research with insertion-only document authority", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiPost.mockImplementationOnce(async (_path: string, request: Record<string, unknown>) => ({
      kind: "foundry.notepad.ai.job",
      protocolVersion: 1,
      jobId: "job-research-1",
      projectId: "project-a",
      documentId: "doc-1",
      status: "queued",
      attempt: 0,
      request,
      requestedBy: "platform-admin",
      requestedAt: "2026-07-13T00:00:00.000Z",
      updatedAt: "2026-07-13T00:00:00.000Z"
    }));
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);

    const intent = container.querySelector('[aria-label="Writing intent"]') as HTMLSelectElement;
    act(() => setSelectValue(intent, "research"));
    act(() => setTextAreaValue(
      container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement,
      "结合企业政策与 logistics policy 新增一段带有 evidence 的研究结论。"
    ));
    act(() => buttonByExactText(container, "Generate proposal").click());
    await flushPromises();

    expect(apiPost).toHaveBeenCalledTimes(1);
    const [path, request] = apiPost.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe("/api/projects/project-a/resources/doc-1/notepad-ai/jobs");
    expect(request).toMatchObject({
      projectId: "project-a",
      documentId: "doc-1",
      runMode: "job",
      intent: "research",
      allowedOperations: ["insertBlocks"]
    });
    expect(container.textContent).toContain("Background research job");
    expect(container.textContent).toContain("Queued");
  });

  it("keeps writing suggestions one-off and removes the writing-session surface", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      return proposalStream({
        kind: "foundry.notepad.ai.proposal",
        protocolVersion: 1,
        proposalId: "proposal-quick-1",
        requestId: request.requestId,
        projectId: request.projectId,
        documentId: request.documentId,
        createdAt: "2026-07-13T00:01:00.000Z",
        summary: "Added a bilingual logistics-policy paragraph for review.",
        baseRevision: request.revision,
        operations: [], evidence: [], warnings: [], requiresReview: true
      });
    });

    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Writing sessions")).toBe(false);
    act(() => setTextAreaValue(
      container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement,
      "Continue with the logistics policy."
    ));
    act(() => buttonByExactText(container, "Generate proposal").click());
    await flushPromises();

    const [, streamInit] = apiFetch.mock.calls[0] as [string, RequestInit];
    const request = JSON.parse(String(streamInit.body)) as Record<string, unknown>;
    expect(request.runMode).toBe("quick");
    expect(request.sessionId).toBeUndefined();
    expect(container.textContent).toContain("Pending review");
  });

  it("reads the resource-authorized Notepad AI audit summary on demand", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiGet.mockResolvedValueOnce({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [{ proposal: { proposalId: "proposal-a" } }],
      applicationPreparations: [],
      applications: [{ applicationId: "application-a" }]
    });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);
    act(() => buttonByExactText(container, "Audit records").click());
    await flushPromises();

    expect(apiGet).toHaveBeenNthCalledWith(
      2,
      "/api/projects/project-a/resources/doc-1/notepad-ai/audit"
    );
    expect(container.textContent).toContain("1 proposals · 1 applications");
  });

  it("applies an explicitly reviewed AI insertion through the neutral document bridge", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: []
    }));
    apiGet.mockImplementationOnce(async () => ({
      ok: true,
      kind: "foundry.notepad.ai.audit-list",
      projectId: "project-a",
      documentId: "doc-1",
      proposals: [],
      applicationPreparations: [{ applicationId: (apiPost.mock.calls[0]?.[1] as { applicationId?: string })?.applicationId }],
      applications: [{ applicationId: (apiPost.mock.calls[1]?.[1] as { applicationId?: string })?.applicationId }]
    }));
    apiFetch.mockImplementationOnce(async (_path: string, init: RequestInit) => {
      const request = JSON.parse(String(init.body)) as Record<string, unknown>;
      return proposalStream({
      kind: "foundry.notepad.ai.proposal",
      protocolVersion: 1,
      proposalId: "proposal-reviewed",
      requestId: request.requestId,
      projectId: request.projectId,
      documentId: request.documentId,
      createdAt: "2026-07-13T00:00:00.000Z",
      summary: "新增一段中英混排服务承诺。",
      baseRevision: request.revision,
      operations: [{
        operationId: "insert-reviewed",
        type: "insertBlocks",
        yjsField: "default",
        anchorNodeId: "paragraph-overview",
        placement: "after",
        blocks: [{
          type: "paragraph",
          attrs: { nodeId: "ai-service-commitment" },
          content: [{ type: "text", text: "我们承诺在 agreed SLA 内提供清晰、可追踪的响应。" }]
        }]
      }],
      evidence: [],
      warnings: [],
      requiresReview: true
      });
    });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    enableAiCoWrite(container);
    act(() => setTextAreaValue(
      container.querySelector('[aria-label="Writing instruction"]') as HTMLTextAreaElement,
      "增加一段中英混排服务承诺，并保持正式简洁。"
    ));
    act(() => buttonByExactText(container, "Generate proposal").click());
    await flushPromises();

    const apply = buttonByExactText(container, "Apply selected changes");
    expect(apply.disabled).toBe(false);
    expect(container.textContent).toContain("New content");
    expect(container.textContent).toContain("Original");
    expect(container.textContent).toContain("AI suggestion");
    expect(container.textContent).toContain("Insert at the captured position");
    act(() => apply.click());
    await flushPromises();

    expect(container.textContent).toContain("我们承诺在 agreed SLA 内提供清晰、可追踪的响应。");
    expect(container.textContent).toContain("Applied 1 reviewed change(s) and recorded the platform audit.");
    expect(apiPost).toHaveBeenCalledTimes(2);
    const [preparationPath, preparationRequest] = apiPost.mock.calls[0] as [string, Record<string, unknown>];
    expect(preparationPath).toBe(
      "/api/projects/project-a/resources/doc-1/notepad-ai/proposals/proposal-reviewed/application-preparations"
    );
    expect(preparationRequest).toMatchObject({
      kind: "foundry.notepad.ai.application-preparation",
      proposalId: "proposal-reviewed",
      projectId: "project-a",
      documentId: "doc-1",
      acceptedOperationIds: ["insert-reviewed"]
    });
    const [auditPath, auditRequest] = apiPost.mock.calls[1] as [string, Record<string, unknown>];
    expect(auditPath).toBe(
      "/api/projects/project-a/resources/doc-1/notepad-ai/proposals/proposal-reviewed/applications"
    );
    expect(auditRequest).toMatchObject({
      kind: "foundry.notepad.ai.application-audit",
      proposalId: "proposal-reviewed",
      projectId: "project-a",
      documentId: "doc-1",
      acceptedOperationIds: ["insert-reviewed"]
    });
    expect(apiGet.mock.calls[1]?.[0]).toBe(
      "/api/projects/project-a/resources/doc-1/notepad-ai/audit"
    );
    const preparationReadOptions = apiGet.mock.calls[1]?.[1] as { signal?: AbortSignal };
    expect(preparationReadOptions.signal).toBeInstanceOf(AbortSignal);
    expect(preparationReadOptions.signal?.aborted).toBe(false);
    expect(apiGet).toHaveBeenNthCalledWith(
      3,
      "/api/projects/project-a/resources/doc-1/notepad-ai/audit"
    );
  });

  it("does not synthesize a local document inside a project with no Notepad resources", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();

    await flushPromises();

    expect(container.textContent).not.toContain("Company Support Policy");
    expect(container.textContent).toContain("No documents in this view");
  });

  it("loads project-scoped current-contract documents", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();

    await flushPromises();

    expect(container.textContent).toContain("Company Support Policy");
    expect(apiGet).toHaveBeenCalledWith(
      "/api/projects/project-a/resources?limit=100&resourceType=runtime-notepad",
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it("uploads a project picture and applies Word-style picture layout controls", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    apiPost.mockResolvedValueOnce({
    kind: "platform_project_resource_files",
    items: [{ fileId: "picture-1", fileName: "harbor.png", mimeType: "image/png" }],
    page: { limit: 500, nextCursor: null }
});
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Insert").click());
    expect(buttonByExactText(container, "Pictures").disabled).toBe(false);
    const input = container.querySelector('[aria-label="Choose picture file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([137, 80, 78, 71])], "harbor.png", { type: "image/png" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
    await waitForMockCalls(apiPost, 1);
    await waitForSelector(container, ".notepad-image");

    expect(apiPost.mock.calls[0]?.[0]).toBe("/api/projects/project-a/resources/doc-1/files");
    expect(apiPost.mock.calls[0]?.[1]).toMatchObject({
      files: [{ fileName: "harbor.png", mimeType: "image/png", sizeBytes: 4 }]
    });
    const picture = container.querySelector(".notepad-image") as HTMLElement;
    expect(picture).toBeTruthy();
    expect(picture.getAttribute("data-notepad-image-wrap")).toBe("inline");
    expect(picture.querySelector("img")?.getAttribute("src"))
      .toBe("/api/projects/project-a/resources/doc-1/files/picture-1");
    expect(picture.querySelector("img")?.getAttribute("alt")).toBe("harbor");

    const wrap = container.querySelector('[aria-label="Wrap Text"]') as HTMLSelectElement;
    const width = container.querySelector('[aria-label="Picture width"]') as HTMLSelectElement;
    expect(wrap.disabled).toBe(false);
    expect(width.disabled).toBe(false);
    act(() => setSelectValue(wrap, "square"));
    act(() => buttonByExactText(container, "Align Right").click());
    act(() => setSelectValue(width, "120"));
    const updatedPicture = container.querySelector(".notepad-image") as HTMLElement;
    expect(updatedPicture.getAttribute("data-notepad-image-wrap")).toBe("square");
    expect(updatedPicture.getAttribute("data-notepad-image-alignment")).toBe("right");
    expect(updatedPicture.getAttribute("data-notepad-image-width-mm")).toBe("120");
    expect(updatedPicture.style.float).toBe("right");

    act(() => buttonByExactText(container, "Delete Picture").click());
    expect(container.querySelector(".notepad-image")).toBeNull();
  });

  it("discards a picture upload that finishes after the author switches documents", async () => {
    const first = notepadResource();
    const second = structuredClone(first);
    second.resourceId = "doc-2";
    second.name = "Second governed document";
    second.metadata.documentationTitle = "Second governed document";
    apiGet.mockResolvedValueOnce({
      kind: "platform_project_resources",
      items: [first, second], page: { limit: 100, nextCursor: null }
    });
    let resolveUpload: ((value: unknown) => void) | undefined;
    apiPost.mockImplementationOnce(() => new Promise((resolve) => {
      resolveUpload = resolve;
    }));
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Insert").click());
    const input = container.querySelector('[aria-label="Choose picture file"]') as HTMLInputElement;
    const file = new File([new Uint8Array([137, 80, 78, 71])], "late.png", { type: "image/png" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
    await waitForMockCalls(apiPost, 1);

    const back = container.querySelector('[aria-label="Back to Notepad home"]') as HTMLButtonElement;
    act(() => back.click());
    await flushPromises();
    act(() => rowByText(container, "Second governed document").click());
    await flushPromises();

    act(() => resolveUpload?.({
    kind: "platform_project_resource_files",
    items: [{ fileId: "late-picture", fileName: "late.png", mimeType: "image/png" }],
    page: { limit: 500, nextCursor: null }
}));
    await flushPromises();

    expect(container.textContent).toContain("Second governed document");
    expect(container.querySelector(".notepad-image")).toBeNull();
    expect(container.textContent).not.toContain("late.png");
  });

  it("keeps the Layout ribbon in Word page-setup and paragraph keyboard order", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());

    const toolbar = container.querySelector(".notepad-toolbar--layout") as HTMLElement;
    const coreClasses = [
      "notepad-ribbon-group--layout-margins",
      "notepad-ribbon-group--layout-orientation",
      "notepad-ribbon-group--layout-paper",
      "notepad-ribbon-group--layout-columns",
      "notepad-ribbon-group--layout-breaks",
      "notepad-ribbon-group--layout-paragraph",
      "notepad-ribbon-group--arrange"
    ];
    expect(Array.from(toolbar.children)
      .map((element) => coreClasses.find((className) => element.classList.contains(className)))
      .filter(Boolean)).toEqual(coreClasses);
    expect((container.querySelector('[aria-label="Margins"]') as HTMLSelectElement).value).toBe("normal");
    expect(buttonByExactText(container, "Portrait").getAttribute("data-active")).toBe("true");
    expect((container.querySelector('[aria-label="Paper"]') as HTMLSelectElement).value).toBe("A4");
  });

  it("applies Word-style margins, orientation and paper atomically through Page Setup", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());

    const margins = container.querySelector('[aria-label="Margins"]') as HTMLSelectElement;
    expect(margins.value).toBe("normal");
    act(() => setSelectValue(margins, "custom"));
    await flushPromises();
    const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("Page setup");
    expect(buttonByExactText(dialog, "Margins").getAttribute("aria-selected")).toBe("true");

    act(() => buttonByExactText(dialog, "Layout").click());
    expect(checkboxByLabel(dialog, "Different first page").checked).toBe(false);
    expect(checkboxByLabel(dialog, "Different odd and even pages").checked).toBe(false);
    const headerDistance = dialog.querySelector('[aria-label="Header from edge (mm)"]') as HTMLInputElement;
    const footerDistance = dialog.querySelector('[aria-label="Footer from edge (mm)"]') as HTMLInputElement;
    act(() => {
      setInputValue(headerDistance, "50.1");
      buttonByExactText(dialog, "Apply").click();
    });
    expect(dialog.textContent).toContain("distances from 0 to 50 mm");
    expect(buttonByExactText(dialog, "Layout").getAttribute("aria-selected")).toBe("true");
    expect((container.querySelector(".notepad-page") as HTMLElement)
      .style.getPropertyValue("--notepad-header-distance")).toBe("12.7mm");
    act(() => {
      setInputValue(headerDistance, "8.5");
      setInputValue(footerDistance, "16.2");
      checkboxByLabel(dialog, "Different first page").click();
      checkboxByLabel(dialog, "Different odd and even pages").click();
    });
    act(() => buttonByExactText(dialog, "Paper").click());
    expect(buttonByExactText(dialog, "Paper").getAttribute("aria-selected")).toBe("true");
    const dialogPaper = dialog.querySelector('[aria-label="Paper"]') as HTMLSelectElement;
    act(() => setSelectValue(dialogPaper, "Custom"));
    act(() => {
      setInputValue(dialog.querySelector('[aria-label="Custom paper width (mm)"]') as HTMLInputElement, "99");
      buttonByExactText(dialog, "Apply").click();
    });
    expect(dialog.textContent).toContain("100 to 1,000 mm");
    expect(buttonByExactText(dialog, "Paper").getAttribute("aria-selected")).toBe("true");
    expect((container.querySelector('[aria-label="Paper"]') as HTMLSelectElement).value).toBe("A4");
    act(() => {
      setInputValue(dialog.querySelector('[aria-label="Custom paper width (mm)"]') as HTMLInputElement, "216");
      setInputValue(dialog.querySelector('[aria-label="Custom paper height (mm)"]') as HTMLInputElement, "330");
      buttonByExactText(dialog, "Margins").click();
    });
    act(() => buttonByExactText(dialog, "Landscape").click());

    const input = (label: string) => container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    act(() => {
      setInputValue(input("Top"), "150");
      setInputValue(input("Bottom"), "150");
      buttonByExactText(container, "Apply").click();
    });
    expect(container.textContent).toContain("do not leave enough printable page area");
    expect((container.querySelector(".notepad-page") as HTMLElement)
      .style.getPropertyValue("--notepad-margin-top")).toBe("20mm");
    expect((container.querySelector('[aria-label="Paper"]') as HTMLSelectElement).value).toBe("A4");
    expect(buttonByExactText(container, "Portrait").getAttribute("data-active")).toBe("true");

    act(() => {
      setInputValue(input("Top"), "15");
      setInputValue(input("Bottom"), "18");
      setInputValue(input("Left / Inside"), "22");
      setInputValue(input("Right / Outside"), "17");
      setInputValue(input("Gutter"), "8.5");
      checkboxByLabel(container, "Mirror margins").click();
      buttonByExactText(container, "Apply").click();
    });
    await flushPromises();

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.style.getPropertyValue("--notepad-margin-top")).toBe("15mm");
    expect(page.style.getPropertyValue("--notepad-margin-bottom")).toBe("18mm");
    expect(page.style.getPropertyValue("--notepad-margin-left")).toBe("30.5mm");
    expect(page.style.getPropertyValue("--notepad-margin-right")).toBe("17mm");
    expect((container.querySelector('[aria-label="Margins"]') as HTMLSelectElement).value).toBe("custom");
    expect((container.querySelector('[aria-label="Paper"]') as HTMLSelectElement).value).toBe("Custom");
    expect(buttonByExactText(container, "Landscape").getAttribute("data-active")).toBe("true");
    expect(page.getAttribute("data-page-size")).toBe("Custom");
    expect(page.getAttribute("data-page-orientation")).toBe("landscape");
    expect(page.style.getPropertyValue("--notepad-header-distance")).toBe("8.5mm");
    expect(page.style.getPropertyValue("--notepad-footer-distance")).toBe("16.2mm");

    act(() => (container.querySelector('[aria-label="Page setup"]') as HTMLButtonElement).click());
    const reopenedDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    act(() => buttonByExactText(reopenedDialog, "Layout").click());
    expect(checkboxByLabel(reopenedDialog, "Different first page").checked).toBe(true);
    expect(checkboxByLabel(reopenedDialog, "Different odd and even pages").checked).toBe(true);
    expect((reopenedDialog.querySelector('[aria-label="Header from edge (mm)"]') as HTMLInputElement).value).toBe("8.5");
    expect((reopenedDialog.querySelector('[aria-label="Footer from edge (mm)"]') as HTMLInputElement).value).toBe("16.2");
    act(() => buttonByExactText(reopenedDialog, "Cancel").click());
  });

  it("inserts exactly one Word-style blank page at a mid-paragraph cursor", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "blank-page-source", paragraphStyle: "normal" },
      content: [{ type: "text", text: "abcdef" }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    setEditorCaretInNode(container, "blank-page-source", 3);
    act(() => buttonByExactText(container, "Insert").click());
    const blankPage = buttonByExactText(container, "Blank Page");
    expect(blankPage.disabled).toBe(false);
    act(() => blankPage.click());
    await flushPromises();

    const blocks = Array.from(container.querySelectorAll(".notepad-pagination-editor-layer .notepad-prosemirror > *"));
    expect(blocks.map((block) => block.tagName)).toEqual(["P", "DIV", "P", "DIV", "P"]);
    expect(blocks[0]?.textContent).toBe("abc");
    expect(blocks[2]?.textContent).toBe("");
    expect(blocks[4]?.textContent).toBe("def");
    expect(container.querySelectorAll('[data-notepad-page-break="true"]')).toHaveLength(2);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toBe("abcdef");
    expect(container.querySelectorAll(".notepad-page")).toHaveLength(3);
  });

  it("opens the Tiptap/ProseMirror editor without the legacy block editor surface", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => {
      rowByText(container, "Company Support Policy").click();
    });
    await flushPromises();

    expect(container.querySelector(".notepad-editor")).toBeTruthy();
    expect(container.querySelector(".notepad-page")).toBeTruthy();
    expect(container.querySelector(".notepad-prosemirror")).toBeTruthy();
    expect(container.querySelector(".notepad-page-region.is-header")).toBeTruthy();
    expect(container.querySelector(".notepad-page-region.is-footer")).toBeTruthy();
    expect(container.querySelector('[aria-label="Document header"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Document footer"]')).toBeTruthy();
    expect(container.querySelector(".notepad-page-region.is-header")?.getAttribute("data-placeholder"))
      .toBe("Add header");
    expect(container.querySelector(".notepad-page-region.is-footer")?.getAttribute("data-placeholder"))
      .toBe("Add footer");
    const activePageRegions = container.querySelector(".notepad-active-page-regions") as HTMLElement;
    expect(activePageRegions.style.backgroundColor).toBe("transparent");
    expect(activePageRegions.style.outlineStyle).toBe("none");
    expect(container.querySelector("[data-testid^='notepad-block-editor-']")).toBeNull();
    expect(container.querySelector(".notepad-title-row")).toBeNull();
    expect(container.textContent).not.toMatch(/Notepad (?:schema )?v\d+/u);
    expect(container.textContent).toContain("ProseMirror · Yjs");
    expect(container.textContent).toContain("ProseMirror");
    expect(container.querySelector(".notepad-prosemirror")?.textContent?.length).toBeGreaterThanOrEqual(300);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("客户支持政策");
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("least-privilege principle");

    const ribbonTabs = container.querySelectorAll("[role='tab']");
    expect(container.querySelector(".notepad-word-titlebar")).toBeNull();
    expect(container.querySelector(".notepad-ribbon-tab-actions")).toBeTruthy();
    expect(container.textContent).not.toContain("Company Support Policy - Notepad");
    expect(Array.from(ribbonTabs).map((tab) => tab.textContent)).toEqual([
      "File", "Home", "Insert", "Design", "Layout", "References", "Mailings", "Review", "View", "Help"
    ]);
    expect(buttonByExactText(container, "File").disabled).toBe(false);
    for (const label of ["Mailings", "Help"]) {
      expect(buttonByExactText(container, label).disabled).toBe(true);
    }
    expect(buttonByExactText(container, "Design").disabled).toBe(false);
    expect(buttonByExactText(container, "Review").disabled).toBe(false);
    expect(buttonByExactText(container, "Paste").disabled).toBe(false);
    expect(buttonByExactText(container, "Cut").disabled).toBe(true);
    expect(buttonByExactText(container, "Copy").disabled).toBe(true);
    expect(buttonByExactText(container, "Format Painter").disabled).toBe(false);
    act(() => (container.querySelector('[aria-label="Advanced Font"]') as HTMLButtonElement).click());
    await flushPromises();
    let fontDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(fontDialog.querySelector("h2")?.textContent).toBe("Font");
    expect(buttonByExactText(fontDialog, "Font").getAttribute("aria-selected")).toBe("true");
    act(() => buttonByExactText(fontDialog, "Advanced").click());
    expect(fontDialog.querySelector('[aria-label="Character spacing"]')).toBeTruthy();
    expect(fontDialog.querySelector('[aria-label="Horizontal scale"]')).toBeTruthy();
    act(() => buttonByExactText(fontDialog, "Cancel").click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector(".notepad-ruler")).toBeNull();
    act(() => buttonByExactText(container, "Home").click());
    expect(container.querySelector('[aria-label="Font family"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Font size"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Font color"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Text highlight color"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Character case"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Change Case"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Superscript"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Subscript"]')).toBeTruthy();
    expect(buttonByExactText(container, "Title")).toBeTruthy();
    const moreStyles = container.querySelector('[aria-label="More Styles"]') as HTMLSelectElement;
    expect(moreStyles).toBeTruthy();
    expect(Array.from(moreStyles.options).map((option) => option.textContent)).toEqual([
      "More Styles", "Heading 2", "Heading 3", "Quote", "Caption"
    ]);

    act(() => buttonByExactText(container, "Review").click());
    expect(buttonByExactText(container, "New comment").disabled).toBe(true);
    expect(buttonByExactText(container, "Review comments")).toBeTruthy();
    expect(buttonByExactText(container, "Track changes")).toBeTruthy();
    expect(buttonByExactText(container, "Accept").disabled).toBe(true);
    expect(buttonByExactText(container, "Reject").disabled).toBe(true);
    expect(buttonByExactText(container, "Go to change").disabled).toBe(true);
    act(() => buttonByExactText(container, "Home").click());

    act(() => buttonByExactText(container, "Layout").click());
    expect(buttonByExactText(container, "Position").disabled).toBe(true);
    expect((container.querySelector('[aria-label="Wrap Text"]') as HTMLSelectElement).disabled).toBe(true);
    expect(Array.from(container.querySelectorAll("button"))
      .some((button) => button.textContent === "Advanced Layout")).toBe(false);
    expect(Array.from(container.querySelectorAll("button"))
      .some((button) => button.textContent === "Keep with next")).toBe(false);
    expect(Array.from(container.querySelectorAll("button"))
      .some((button) => button.textContent === "Page break before")).toBe(false);
    act(() => buttonByExactText(container, "Home").click());
    act(() => buttonByExactText(container, "Title").click());
    expect(container.querySelector('.notepad-prosemirror p[data-notepad-paragraph-style="title"]')).toBeTruthy();
    act(() => buttonByExactText(container, "Heading 1").click());
    expect(container.querySelector('.notepad-prosemirror h1[data-notepad-paragraph-style="heading1"]')).toBeTruthy();

    const bulletButton = container.querySelector('[aria-label="Bulleted list"]') as HTMLButtonElement;
    const orderedButton = container.querySelector('[aria-label="Numbered list"]') as HTMLButtonElement;
    const bulletStyle = container.querySelector('[aria-label="Bullet style"]') as HTMLSelectElement;
    const numberingStyle = container.querySelector('[aria-label="Numbering style"]') as HTMLSelectElement;
    expect(bulletStyle.disabled).toBe(false);
    expect(numberingStyle.disabled).toBe(false);
    expect(bulletStyle.value).toBe("");
    expect(numberingStyle.value).toBe("");
    act(() => {
      bulletStyle.value = "square";
      bulletStyle.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector('ul[data-notepad-bullet-style="square"]')).toBeTruthy();
    act(() => bulletButton.click());
    act(() => {
      numberingStyle.value = "upperAlpha";
      numberingStyle.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector('ol[data-notepad-numbering-style="upperAlpha"]')).toBeTruthy();
    act(() => orderedButton.click());
    act(() => buttonByExactText(container, "Heading 1").click());

    act(() => buttonByExactText(container, "Insert").click());
    expect(buttonByExactText(container, "Cover Page").disabled).toBe(true);
    expect(buttonByExactText(container, "Blank Page").disabled).toBe(false);
    expect(buttonByExactText(container, "Pictures").disabled).toBe(false);
    expect(buttonByExactText(container, "Shapes").disabled).toBe(true);
    expect(buttonByExactText(container, "Header").disabled).toBe(false);
    expect(buttonByExactText(container, "Footer").disabled).toBe(false);
    expect(buttonByExactText(container, "Page Number").disabled).toBe(false);
    expect(buttonByExactText(container, "Equation").disabled).toBe(true);
    expect(buttonByExactText(container, "Table Tools").disabled).toBe(true);
    expect(buttonByExactText(container, "Delete table").disabled).toBe(true);
    const tableStyle = container.querySelector('[aria-label="Table style"]') as HTMLSelectElement;
    const tableCellFill = container.querySelector('[aria-label="Cell fill"]') as HTMLSelectElement;
    expect(tableStyle.disabled).toBe(true);
    expect(tableCellFill.disabled).toBe(true);
    expect(buttonByExactText(container, "Page break")).toBeTruthy();
    expect(buttonByExactText(container, "Delete page break").disabled).toBe(true);

    act(() => buttonByExactText(container, "Layout").click());
    expect(container.textContent).toContain("Letter");
    expect(container.textContent).toContain("Portrait");
    const breaks = container.querySelector('[aria-label="Breaks"]') as HTMLSelectElement;
    expect(Array.from(breaks.options).map((option) => option.textContent)).toEqual([
      "Breaks", "Page break", "Column break", "Next-page section", "Continuous section", "Odd-page section", "Even-page section"
    ]);
    expect(buttonByExactText(container, "Delete column break").disabled).toBe(true);
    expect(buttonByExactText(container, "Delete section break").disabled).toBe(true);
    expect(buttonByExactText(container, "Different first page")).toBeTruthy();
    expect(buttonByExactText(container, "Different odd and even pages")).toBeTruthy();
    expect(buttonByExactText(container, "Link header to previous").disabled).toBe(true);
    expect(buttonByExactText(container, "Link footer to previous").disabled).toBe(true);
    const pageBorderColor = container.querySelector('[aria-label="Page border color"]') as HTMLSelectElement;
    expect(pageBorderColor.disabled).toBe(true);
    const selectPageDecoration = async (label: string, value: string) => {
      const element = container.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement;
      act(() => {
        element.value = value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await flushPromises();
    };
    await selectPageDecoration("Page background", "#fffdf3");
    await selectPageDecoration("Page border style", "double");
    await selectPageDecoration("Page border color", "#1f5f99");
    await selectPageDecoration("Page border width", "1.5");
    await selectPageDecoration("Page border inset", "10");
    const decoratedPage = container.querySelector(".notepad-page") as HTMLElement;
    expect(decoratedPage.getAttribute("data-page-background")).toBe("#fffdf3");
    expect(decoratedPage.getAttribute("data-page-border-style")).toBe("double");
    expect(decoratedPage.style.backgroundColor).toBe("#fffdf3");
    expect(decoratedPage.style.outline).toContain("double");
    expect(decoratedPage.style.outlineOffset).toBe("-10mm");
    expect(container.querySelector('[aria-label="Line spacing"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Space before"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="First-line or hanging indent"]')).toBeTruthy();
    const lineSpacing = container.querySelector('[aria-label="Line spacing"]') as HTMLInputElement;
    act(() => {
      lineSpacing.focus();
      setInputValue(lineSpacing, "1.5");
      lineSpacing.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    });
    await flushPromises();
    expect(container.querySelector(".notepad-prosemirror h1")
      ?.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect((container.querySelector(".notepad-prosemirror h1") as HTMLElement).style.lineHeight).toBe("1.5");
    act(() => (container.querySelector('[aria-label="Clear paragraph formatting"]') as HTMLButtonElement).click());
    expect(container.querySelector(".notepad-prosemirror h1")
      ?.getAttribute("data-notepad-line-spacing")).toBeNull();
    expect(container.querySelector(".notepad-page")?.getAttribute("data-page-orientation")).toBe("portrait");

    const editorSurfaceBeforeViewChange = container.querySelector('[aria-label="Notepad editor"]');
    act(() => buttonByExactText(container, "View").click());
    act(() => buttonByExactText(container, "Horizontal ruler").click());
    expect(container.querySelector(".notepad-ruler")).toBeTruthy();
    act(() => buttonByExactText(container, "Web layout").click());
    expect(container.querySelector('[aria-label="Notepad editor"]')).toBe(editorSurfaceBeforeViewChange);
    expect(container.querySelector(".notepad-ruler")).toBeNull();
    expect(container.querySelector(".notepad-editor-workspace")?.classList.contains("is-web-view")).toBe(true);
    act(() => buttonByExactText(container, "120%").click());
    expect((container.querySelector(".notepad-editor-document-area") as HTMLElement).style.getPropertyValue("--notepad-zoom")).toBe("1.2");
    act(() => buttonByExactText(container, "Print layout").click());
    expect(container.querySelector('[aria-label="Notepad editor"]')).toBe(editorSurfaceBeforeViewChange);
    expect(container.querySelector(".notepad-ruler")).toBeTruthy();
    expect(container.querySelector(".notepad-editor-workspace")?.classList.contains("is-page-view")).toBe(true);
  });

  it("applies a reusable first-line bilingual body style without rewriting 300 characters", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "平台治理正文需要同时容纳中文政策条款、English operating guidance、数字 2026 与责任人 owner，并保持首行缩进、两端对齐和稳定行距。The named body style must preserve authored characters while providing a reusable Word-like presentation contract. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "bilingual-first-line-body" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "First-line body").click());
    const paragraph = container.querySelector('.notepad-prosemirror p[data-notepad-paragraph-style="bodyFirstLine"]') as HTMLElement;
    expect(paragraph).toBeTruthy();
    expect(paragraph.textContent).toBe(bilingual);
  });

  it("accepts governed half-point font sizes without losing the selected bilingual text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "核心排版需要可直接输入字号，Core typography must accept common half-point sizes while preserving Chinese and English source text, review anchors, and collaboration positions. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "editable-font-size" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    let fontSizeInput = container.querySelector('[aria-label="Font size"]') as HTMLInputElement;
    expect(fontSizeInput.type).toBe("number");
    expect(fontSizeInput.min).toBe("6");
    expect(fontSizeInput.max).toBe("96");
    expect(fontSizeInput.step).toBe("0.5");
    act(() => fontSizeInput.focus());
    act(() => {
      setInputValue(fontSizeInput, "13.5");
      fontSizeInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    });
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="editable-font-size"]') as HTMLElement;
    expect(paragraph.textContent).toBe(bilingual);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="13.5"]')?.textContent).toBe(bilingual);

    fontSizeInput = container.querySelector('[aria-label="Font size"]') as HTMLInputElement;
    act(() => fontSizeInput.focus());
    act(() => setInputValue(fontSizeInput, "13.3"));
    await flushPromises();
    act(() => fontSizeInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" })));
    await flushPromises();
    expect((container.querySelector('[aria-label="Font size"]') as HTMLInputElement).value).toBe("13.5");
    expect(paragraph.querySelector('[data-notepad-font-size-pt="13.5"]')?.textContent).toBe(bilingual);
  });

  it("applies common Word font-size presets without flattening mixed inline semantics", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "常用字号组合框需要保留粗体中文、English terminology 和数字 2026。".repeat(6);
    const second = "Preset font sizing must also retain the governed link target and authored punctuation. ".repeat(5);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-font-size-presets" },
      content: [
        { type: "text", text: first, marks: [{ type: "bold" }] },
        { type: "text", text: second, marks: [{ type: "link", attrs: { href: "https://example.com/font-size-presets" } }] }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const presets = container.querySelector('[aria-label="Font size presets"]') as HTMLSelectElement;
    expect(Array.from(presets.options).map((option) => option.value)).toEqual([
      "", "6", "7", "8", "9", "10", "10.5", "11", "12", "14", "16", "18", "20", "22", "24", "26", "28", "36", "48", "72", "96"
    ]);
    act(() => presets.focus());
    act(() => setSelectValue(presets, "18"));
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="word-font-size-presets"]') as HTMLElement;
    expect(paragraph.querySelectorAll('[data-notepad-font-size-pt="18"]')).toHaveLength(2);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/font-size-presets"]')?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);
    expect((container.querySelector('[aria-label="Font size"]') as HTMLInputElement).value).toBe("18");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelectorAll("[data-notepad-font-size-pt]")).toHaveLength(0);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/font-size-presets"]')?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);
  });

  it("projects mixed Word character formatting and applies only the chosen mark before Undo", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "混合选区第一段使用微软雅黑、十点五磅、蓝色、黄色高亮与单下划线。".repeat(5);
    const second = "The second run uses Arial, fourteen points, red, pink highlight, and double underline. ".repeat(4);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "mixed-word-font-controls" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "strike", attrs: { strikeStyle: "double", strikeColor: "#1f5f99" } },
            {
              type: "textStyle",
              attrs: {
                fontFamily: "microsoftYaHei", fontSizePt: 10.5, color: "#1f5f99", language: "zh-CN",
                letterSpacingPt: -0.5, horizontalScalePercent: 90, baselinePosition: "superscript",
                characterCase: "uppercase", emphasisStyle: "dot", emphasisPosition: "over",
                fontKerning: "auto", fontLigatures: "common", numericSpacing: "proportional",
                numericFigure: "lining", numericFraction: "diagonal", slashedZero: true
              }
            },
            { type: "highlight", attrs: { color: "#fff2a8" } },
            { type: "underline", attrs: { underlineStyle: "single", underlineColor: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "link", attrs: { href: "https://example.com/mixed-word-font-controls" } },
            {
              type: "textStyle",
              attrs: {
                fontFamily: "arial", fontSizePt: 14, color: "#c23030", language: "en-US",
                letterSpacingPt: 1, horizontalScalePercent: 120, baselinePosition: "subscript",
                characterCase: "smallCaps", emphasisStyle: "sesame", emphasisPosition: "under",
                fontKerning: "none", fontLigatures: "none", numericSpacing: "tabular",
                numericFigure: "oldstyle", numericFraction: "stacked"
              }
            },
            { type: "highlight", attrs: { color: "#ffd9e2" } },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } }
          ]
        }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const fontFamily = container.querySelector('[aria-label="Font family"]') as HTMLSelectElement;
    const fontSize = container.querySelector('[aria-label="Font size"]') as HTMLInputElement;
    const fontColor = container.querySelector('[aria-label="Font color"]') as HTMLSelectElement;
    const highlightColor = container.querySelector('[aria-label="Text highlight color"]') as HTMLSelectElement;
    const underlineStyle = container.querySelector('[aria-label="Underline style"]') as HTMLSelectElement;
    expect(fontFamily.value).toBe("");
    expect(fontSize.value).toBe("");
    expect(fontColor.value).toBe("");
    expect(highlightColor.value).toBe("");
    expect(underlineStyle.value).toBe("");
    expect(fontFamily.selectedOptions[0]?.textContent).toBe("");
    expect(fontSize.placeholder).toBe("");
    expect(fontColor.selectedOptions[0]?.textContent).toBe("");
    expect(highlightColor.selectedOptions[0]?.textContent).toBe("");
    expect(underlineStyle.selectedOptions[0]?.textContent).toBe("");
    for (const label of [
      "Text language", "Character spacing", "Horizontal scale", "Character case", "Emphasis mark",
      "Emphasis position", "Font kerning", "Common ligatures", "Number spacing", "Number figure style",
      "Fraction style", "Zero style", "Strikethrough style", "Strikethrough color"
    ]) {
      const control = container.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement;
      expect(control.value).toBe("");
      expect(control.selectedOptions[0]?.textContent).toBe("");
    }

    const bold = container.querySelector('[aria-label="Bold"]') as HTMLButtonElement;
    const italic = container.querySelector('[aria-label="Italic"]') as HTMLButtonElement;
    const underline = container.querySelector('[aria-label="Underline"]') as HTMLButtonElement;
    const strike = container.querySelector('[aria-label="Strikethrough"]') as HTMLButtonElement;
    expect([bold, italic, strike].map((button) => button.getAttribute("data-active"))).toEqual([null, null, null]);
    expect(underline.getAttribute("data-active")).toBe("true");

    const paragraph = container.querySelector('[data-node-id="mixed-word-font-controls"]') as HTMLElement;
    act(() => bold.click());
    await flushPromises();
    expect(Array.from(paragraph.querySelectorAll("strong")).map((element) => element.textContent).join(""))
      .toBe(originalText);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(paragraph.querySelector('[data-notepad-strike-style="double"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);
    expect(bold.getAttribute("data-active")).toBe("true");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(bold.getAttribute("data-active")).toBeNull();

    act(() => underline.click());
    await flushPromises();
    expect(paragraph.querySelectorAll("[data-notepad-underline-style]")).toHaveLength(0);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(paragraph.querySelector('[data-notepad-strike-style="double"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);
    expect(underline.getAttribute("data-active")).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector('[data-notepad-underline-style="single"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-underline-style="double"]')?.textContent).toBe(second);
    expect(underline.getAttribute("data-active")).toBe("true");

    act(() => (container.querySelector('[aria-label="Advanced Font"]') as HTMLButtonElement).click());
    const fontDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect((fontDialog.querySelector('[aria-label="Font family"]') as HTMLSelectElement)
      .selectedOptions[0]?.textContent).toBe("");
    expect((fontDialog.querySelector('[aria-label="Font color"]') as HTMLSelectElement)
      .selectedOptions[0]?.textContent).toBe("");
    for (const label of [
      "Text language", "Underline style", "Underline color", "Strikethrough style", "Strikethrough color",
      "Position", "Character case", "Emphasis mark", "Emphasis position"
    ]) {
      expect((fontDialog.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement)
        .selectedOptions[0]?.textContent).toBe("");
    }
    const fontEffectCheckboxes = Array.from(fontDialog.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
    expect(fontEffectCheckboxes[0]?.indeterminate).toBe(true);
    expect(fontEffectCheckboxes[1]?.indeterminate).toBe(true);
    act(() => buttonByExactText(fontDialog, "Advanced").click());
    for (const label of [
      "Character spacing", "Horizontal scale", "Font kerning", "Common ligatures", "Number spacing",
      "Number figure style", "Fraction style"
    ]) {
      expect((fontDialog.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement)
        .selectedOptions[0]?.textContent).toBe("");
    }
    expect((fontDialog.querySelector('input[type="checkbox"]') as HTMLInputElement).indeterminate).toBe(true);
    act(() => setSelectValue(
      fontDialog.querySelector('[aria-label="Character spacing"]') as HTMLSelectElement,
      "2"
    ));
    act(() => buttonByExactText(fontDialog, "OK").click());
    await flushPromises();
    expect(paragraph.querySelectorAll('[data-notepad-letter-spacing-pt="2"]')).toHaveLength(2);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(paragraph.querySelector('[data-notepad-language="zh-CN"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-language="en-US"]')?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector('[data-notepad-letter-spacing-pt="-0.5"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-letter-spacing-pt="1"]')?.textContent).toBe(second);

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const keyboardBold = dispatchEditorShortcut(editor, "b");
    await flushPromises();
    expect(keyboardBold.defaultPrevented).toBe(true);
    expect(Array.from(paragraph.querySelectorAll("strong")).map((element) => element.textContent).join(""))
      .toBe(originalText);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(paragraph.querySelector('[data-notepad-strike-style="double"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);

    const keyboardBoldRemove = dispatchEditorShortcut(editor, "b");
    await flushPromises();
    expect(keyboardBoldRemove.defaultPrevented).toBe(true);
    expect(paragraph.querySelector("strong")).toBeNull();
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(paragraph.querySelector('[data-notepad-strike-style="double"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);

    const presets = container.querySelector('[aria-label="Font size presets"]') as HTMLSelectElement;
    act(() => presets.focus());
    act(() => setSelectValue(presets, "18"));
    await flushPromises();
    expect((container.querySelector('[aria-label="Font size"]') as HTMLInputElement).value).toBe("18");
    expect((container.querySelector('[aria-label="Font family"]') as HTMLSelectElement).value).toBe("");
    expect((container.querySelector('[aria-label="Font color"]') as HTMLSelectElement).value).toBe("");

    expect(paragraph.querySelectorAll('[data-notepad-font-size-pt="18"]')).toHaveLength(2);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect((container.querySelector('[aria-label="Font size"]') as HTMLInputElement).value).toBe("");
    expect(paragraph.querySelector('[data-notepad-font-size-pt="10.5"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="14"]')?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);

    act(() => setSelectValue(fontColor, "#287a45"));
    await flushPromises();
    expect(paragraph.querySelectorAll('[data-notepad-text-color="#287a45"]')).toHaveLength(2);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="10.5"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="14"]')?.textContent).toBe(second);
    expect(fontColor.value).toBe("#287a45");
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector('[data-notepad-text-color="#1f5f99"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-text-color="#c23030"]')?.textContent).toBe(second);
    expect(fontColor.value).toBe("");
    expect(fontColor.selectedOptions[0]?.textContent).toBe("");

    act(() => setSelectValue(fontFamily, "timesNewRoman"));
    await flushPromises();
    expect(paragraph.querySelectorAll('[data-notepad-font-family="timesNewRoman"]')).toHaveLength(2);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="10.5"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="14"]')?.textContent).toBe(second);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/mixed-word-font-controls"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector('[data-notepad-font-family="microsoftYaHei"]')?.textContent).toBe(first);
    expect(paragraph.querySelector('[data-notepad-font-family="arial"]')?.textContent).toBe(second);
    expect(fontFamily.value).toBe("");
    expect(fontFamily.selectedOptions[0]?.textContent).toBe("");
    expect(paragraph.textContent).toBe(originalText);
  });

  it("opens Word font controls from the keyboard and formats the retained selection", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "Core keyboard typography keeps a long Chinese-English selection intact while font family and font size are changed through the standard Word focus shortcuts. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-font-control-shortcuts" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const sizeShortcut = dispatchEditorShortcut(editor, "p", true);
    const fontSizeInput = container.querySelector('[aria-label="Font size"]') as HTMLInputElement;
    expect(sizeShortcut.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(fontSizeInput);
    act(() => {
      setInputValue(fontSizeInput, "13.5");
      fontSizeInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    });
    await flushPromises();

    act(() => buttonByExactText(container, "Select all").click());
    const familyShortcut = dispatchEditorShortcut(editor, "f", true);
    const fontFamilySelect = container.querySelector('[aria-label="Font family"]') as HTMLSelectElement;
    expect(familyShortcut.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(fontFamilySelect);
    act(() => setSelectValue(fontFamilySelect, "arial"));
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="word-font-control-shortcuts"]') as HTMLElement;
    const formatted = paragraph.querySelector('[data-notepad-font-family="arial"][data-notepad-font-size-pt="13.5"]');
    expect(paragraph.textContent).toBe(bilingual);
    expect(formatted?.textContent).toBe(bilingual);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector('[data-notepad-font-family="arial"]')).toBeNull();
    expect(paragraph.querySelector('[data-notepad-font-size-pt="13.5"]')?.textContent).toBe(bilingual);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector('[data-notepad-text-style="true"]')).toBeNull();
    expect(paragraph.textContent).toBe(bilingual);
  });

  it("repeats the last governed formatting action through Word F4", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const firstText = "First repeat-format target";
    const secondText = "Second repeat-format target";
    const firstRemainder = " Core formatting repetition keeps Chinese-English source text, stable identities, and direct marks intact. ".repeat(2);
    const secondRemainder = " The repeated action must apply to the current selection rather than replaying the original ProseMirror positions. ".repeat(2);
    expect((firstText + firstRemainder + secondText + secondRemainder).length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "repeat-format-shortcut-first" },
        content: [{ type: "text", text: `${firstText}${firstRemainder}`, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "repeat-format-shortcut-second" },
        content: [{ type: "text", text: `${secondText}${secondRemainder}`, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, firstText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => setSelectValue(container.querySelector('[aria-label="Font color"]') as HTMLSelectElement, "#287a45"));
    await flushPromises();

    act(() => setInputValue(findInput, secondText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const repeat = new KeyboardEvent("keydown", {
      key: "F4", code: "F4", bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(repeat));
    await flushPromises();

    const first = container.querySelector('[data-node-id="repeat-format-shortcut-first"]') as HTMLElement;
    const second = container.querySelector('[data-node-id="repeat-format-shortcut-second"]') as HTMLElement;
    expect(repeat.defaultPrevented).toBe(true);
    expect(first.querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(firstText);
    expect(second.querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(secondText);
    expect(first.querySelector("strong")?.textContent).toBe(`${firstText}${firstRemainder}`);
    expect(second.querySelector("em")?.textContent).toBe(`${secondText}${secondRemainder}`);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(first.querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(firstText);
    expect(second.querySelector('[data-notepad-text-color="#287a45"]')).toBeNull();
  });

  it("reuses the last font and highlight colors through real Word split commands", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const firstText = "第一段用于选择最近颜色，必须保留粗体、中文正文、English terms 和数字 2026。".repeat(6);
    const secondText = "第二段用于重复应用最近颜色，并验证自动字体颜色、无突出显示颜色和链接语义。".repeat(6);
    expect(firstText.length + secondText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "word-color-split-first" },
        content: [{ type: "text", text: firstText, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "word-color-split-second" },
        content: [{
          type: "text",
          text: secondText,
          marks: [
            { type: "link", attrs: { href: "https://example.com/word-color-split" } },
            { type: "textStyle", attrs: { color: "#c23030" } },
            { type: "highlight", attrs: { color: "#fff2a8" } }
          ]
        }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    const nextResult = container.querySelector('[aria-label="Next result"]') as HTMLButtonElement;
    const fontColor = container.querySelector('[aria-label="Font color"]') as HTMLSelectElement;
    const highlightColor = container.querySelector('[aria-label="Text highlight color"]') as HTMLSelectElement;
    const selectText = async (text: string) => {
      act(() => setInputValue(findInput, text));
      await flushPromises();
      act(() => nextResult.click());
    };
    const first = () => container.querySelector('[data-node-id="word-color-split-first"]') as HTMLElement;
    const second = () => container.querySelector('[data-node-id="word-color-split-second"]') as HTMLElement;

    await selectText(firstText);
    act(() => setSelectValue(fontColor, "#287a45"));
    act(() => setSelectValue(highlightColor, "#cce8ff"));
    await flushPromises();
    expect(first().querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(firstText);
    expect(first().querySelector('mark[data-color="#cce8ff"]')?.textContent).toBe(firstText);
    expect(first().querySelector("strong")?.textContent).toBe(firstText);

    await selectText(secondText);
    act(() => (container.querySelector('[aria-label="Apply Font Color"]') as HTMLButtonElement).click());
    act(() => (container.querySelector('[aria-label="Apply Text Highlight"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(second().querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(secondText);
    expect(second().querySelector('mark[data-color="#cce8ff"]')?.textContent).toBe(secondText);
    expect(second().querySelector('a[href="https://example.com/word-color-split"]')?.textContent).toBe(secondText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(second().querySelector('mark[data-color="#fff2a8"]')?.textContent).toBe(secondText);
    expect(second().querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(secondText);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(second().querySelector('[data-notepad-text-color="#c23030"]')?.textContent).toBe(secondText);
    expect(first().querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(firstText);

    await selectText(secondText);
    act(() => setSelectValue(highlightColor, ""));
    await flushPromises();
    expect(second().querySelector("mark")).toBeNull();
    await selectText(firstText);
    act(() => (container.querySelector('[aria-label="Apply Text Highlight"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(first().querySelector("mark")).toBeNull();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(first().querySelector('mark[data-color="#cce8ff"]')?.textContent).toBe(firstText);

    await selectText(secondText);
    act(() => setSelectValue(fontColor, ""));
    await flushPromises();
    expect(second().querySelector("[data-notepad-text-color]")).toBeNull();
    await selectText(firstText);
    act(() => (container.querySelector('[aria-label="Apply Font Color"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(first().querySelector("[data-notepad-text-color]")).toBeNull();
    expect(first().textContent).toBe(firstText);
    expect(second().textContent).toBe(secondText);
    expect(second().querySelector('a[href="https://example.com/word-color-split"]')?.textContent).toBe(secondText);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(first().querySelector('[data-notepad-text-color="#287a45"]')?.textContent).toBe(firstText);
  });

  it("uses a real Word underline split command and remembers the last line style", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const firstText = "第一段选择波浪下划线，并保留粗体、中文正文、English terms 和数字 2026。".repeat(5);
    const secondText = "第二段已有红色双下划线，主按钮应只切换下划线而不破坏链接语义。".repeat(5);
    const thirdText = "第三段没有下划线，主按钮应重复最近选择的波浪样式，并保持斜体内容。".repeat(5);
    expect(firstText.length + secondText.length + thirdText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "word-underline-split-first" },
        content: [{ type: "text", text: firstText, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "word-underline-split-second" },
        content: [{
          type: "text",
          text: secondText,
          marks: [
            { type: "link", attrs: { href: "https://example.com/word-underline-split" } },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "word-underline-split-third" },
        content: [{ type: "text", text: thirdText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    const nextResult = container.querySelector('[aria-label="Next result"]') as HTMLButtonElement;
    const underlineStyle = container.querySelector('[aria-label="Underline style"]') as HTMLSelectElement;
    const underline = container.querySelector('[aria-label="Underline"]') as HTMLButtonElement;
    const selectText = async (text: string) => {
      act(() => setInputValue(findInput, text));
      await flushPromises();
      act(() => nextResult.click());
    };
    const first = () => container.querySelector('[data-node-id="word-underline-split-first"]') as HTMLElement;
    const second = () => container.querySelector('[data-node-id="word-underline-split-second"]') as HTMLElement;
    const third = () => container.querySelector('[data-node-id="word-underline-split-third"]') as HTMLElement;

    await selectText(firstText);
    act(() => setSelectValue(underlineStyle, "wavy"));
    await flushPromises();
    expect(first().querySelector('[data-notepad-underline-style="wavy"]')?.textContent).toBe(firstText);
    expect(first().querySelector("strong")?.textContent).toBe(firstText);

    act(() => setSelectValue(underlineStyle, ""));
    await flushPromises();
    expect(first().querySelector("[data-notepad-underline-style]")).toBeNull();
    act(() => underline.click());
    await flushPromises();
    expect(first().querySelector('[data-notepad-underline-style="wavy"]')?.textContent).toBe(firstText);

    await selectText(secondText);
    act(() => underline.click());
    await flushPromises();
    expect(second().querySelector("[data-notepad-underline-style]")).toBeNull();
    expect(second().querySelector('a[href="https://example.com/word-underline-split"]')?.textContent).toBe(secondText);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(second().querySelector('[data-notepad-underline-style="double"]')?.getAttribute("data-notepad-underline-color")).toBe("#c23030");

    await selectText(thirdText);
    act(() => underline.click());
    await flushPromises();
    expect(third().querySelector('[data-notepad-underline-style="wavy"]')?.textContent).toBe(thirdText);
    expect(third().querySelector("em")?.textContent).toBe(thirdText);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(third().querySelector("[data-notepad-underline-style]")).toBeNull();
    expect(first().querySelector('[data-notepad-underline-style="wavy"]')?.textContent).toBe(firstText);
    expect(second().querySelector('[data-notepad-underline-style="double"]')?.textContent).toBe(secondText);
  });

  it("grows and shrinks mixed Word font sizes without flattening bilingual runs", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "中文 10.5 磅与 English terminology、数字 2026 和加粗语义必须保留。".repeat(4);
    const second = "十四磅 mixed typography 需要继续保留字体、斜体和原始标点。".repeat(4);
    const third = "默认正文也必须按 Word 字号阶梯独立增大，不能跟随首个文本段被刷平。".repeat(4);
    const originalText = first + second + third;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "mixed-word-font-size" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            {
              type: "textStyle",
              attrs: {
                fontSizePt: 10.5,
                color: "#1f5f99",
                baselinePosition: "subscript",
                characterCase: "uppercase"
              }
            }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "textStyle", attrs: { fontSizePt: 14, fontFamily: "microsoftYaHei" } }
          ]
        },
        { type: "text", text: third }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const fontSizes = () => Array.from(container.querySelectorAll('[data-notepad-font-size-pt]'))
      .map((element) => Number(element.getAttribute("data-notepad-font-size-pt")));
    act(() => buttonByExactText(container, "A↑").click());
    await flushPromises();
    expect(fontSizes()).toEqual([11, 16, 12]);
    const paragraph = container.querySelector('[data-node-id="mixed-word-font-size"]') as HTMLElement;
    expect(paragraph.textContent).toBe(originalText);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(fontSizes()).toEqual([10.5, 14]);

    act(() => buttonByExactText(container, "Select all").click());
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const growShortcut = dispatchEditorShortcut(editor, ">", true);
    await flushPromises();
    expect(growShortcut.defaultPrevented).toBe(true);
    expect(fontSizes()).toEqual([11, 16, 12]);
    const shrinkShortcut = dispatchEditorShortcut(editor, "<", true);
    await flushPromises();
    expect(shrinkShortcut.defaultPrevented).toBe(true);
    expect(fontSizes()).toEqual([10.5, 14, 11]);
    expect(container.querySelector('[data-node-id="mixed-word-font-size"]')?.textContent).toBe(originalText);

    const onePointGrowShortcut = dispatchEditorShortcut(editor, "]");
    await flushPromises();
    expect(onePointGrowShortcut.defaultPrevented).toBe(true);
    expect(fontSizes()).toEqual([11.5, 15, 12]);
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector("em")?.textContent).toBe(second);
    const onePointShrinkShortcut = dispatchEditorShortcut(editor, "[");
    await flushPromises();
    expect(onePointShrinkShortcut.defaultPrevented).toBe(true);
    expect(fontSizes()).toEqual([10.5, 14, 11]);
    expect(container.querySelector('[data-node-id="mixed-word-font-size"]')?.textContent).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(fontSizes()).toEqual([10.5, 14]);
    expect(container.querySelector('[data-node-id="mixed-word-font-size"]')?.textContent).toBe(originalText);
  });

  it("changes one character-format property without flattening mixed bilingual runs", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "中文 10.5 磅蓝色加粗正文与 English terms。".repeat(5);
    const second = "十四磅 Microsoft YaHei 红色斜体正文必须保留独立字号。".repeat(5);
    const third = "默认字体链接 Link semantics 2026 也不能丢失。".repeat(5);
    const originalText = first + second + third;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "mixed-character-property" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 10.5, color: "#1f5f99", letterSpacingPt: 0.5 } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#c23030" } }
          ]
        },
        {
          type: "text",
          text: third,
          marks: [{ type: "link", attrs: { href: "https://example.com/mixed-format" } }]
        }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const paragraph = () => container.querySelector('[data-node-id="mixed-character-property"]') as HTMLElement;
    const textStyleRuns = () => Array.from(paragraph().querySelectorAll('[data-notepad-text-style="true"]'));
    const fontSizes = () => textStyleRuns().map((element) => element.getAttribute("data-notepad-font-size-pt"));
    const colors = () => textStyleRuns().map((element) => element.getAttribute("data-notepad-text-color"));
    const families = () => textStyleRuns().map((element) => element.getAttribute("data-notepad-font-family"));

    act(() => setSelectValue(container.querySelector('[aria-label="Font color"]') as HTMLSelectElement, "#287a45"));
    await flushPromises();
    expect(fontSizes()).toEqual(["10.5", "14", null]);
    expect(colors()).toEqual(["#287a45", "#287a45", "#287a45"]);
    expect(families()).toEqual([null, "microsoftYaHei", null]);
    expect(paragraph().querySelector("strong")?.textContent).toBe(first);
    expect(paragraph().querySelector("em")?.textContent).toBe(second);
    expect(paragraph().querySelector('a[href="https://example.com/mixed-format"]')?.textContent).toBe(third);

    act(() => setSelectValue(container.querySelector('[aria-label="Font family"]') as HTMLSelectElement, "arial"));
    await flushPromises();
    expect(fontSizes()).toEqual(["10.5", "14", null]);
    expect(colors()).toEqual(["#287a45", "#287a45", "#287a45"]);
    expect(families()).toEqual(["arial", "arial", "arial"]);
    expect(paragraph().textContent).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(families()).toEqual([null, "microsoftYaHei", null]);
    expect(colors()).toEqual(["#287a45", "#287a45", "#287a45"]);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(fontSizes()).toEqual(["10.5", "14"]);
    expect(colors()).toEqual(["#1f5f99", "#c23030"]);
    expect(families()).toEqual([null, "microsoftYaHei"]);
    expect(paragraph().textContent).toBe(originalText);
  });

  it("applies Word baseline and visual-case shortcuts without rewriting bilingual text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "核心公式 H2O 与治理编号 2026 必须保留原始字符、颜色和加粗语义。".repeat(8);
    const second = "Linked English terminology and 中文审阅文本 must keep italic and link semantics. ".repeat(8);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-baseline-case-shortcuts" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 10.5, color: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "link", attrs: { href: "https://example.com/word-font-shortcuts" } }
          ]
        }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = () => container.querySelector('[data-node-id="word-baseline-case-shortcuts"]') as HTMLElement;
    const shortcut = (key: string, shiftKey = false) => {
      const event = dispatchEditorShortcut(editor, key, shiftKey);
      expect(event.defaultPrevented).toBe(true);
    };

    shortcut("=");
    await flushPromises();
    expect(paragraph().querySelectorAll('[data-notepad-baseline-position="subscript"]')).toHaveLength(2);
    expect(paragraph().querySelector('[data-notepad-font-size-pt="10.5"]')).toBeTruthy();
    expect(paragraph().querySelector('[data-notepad-text-color="#1f5f99"]')).toBeTruthy();
    shortcut("=");
    await flushPromises();
    expect(paragraph().querySelectorAll("[data-notepad-baseline-position]")).toHaveLength(0);

    shortcut("=", true);
    await flushPromises();
    expect(paragraph().querySelectorAll('[data-notepad-baseline-position="superscript"]')).toHaveLength(2);
    shortcut("=", true);
    await flushPromises();
    expect(paragraph().querySelectorAll("[data-notepad-baseline-position]")).toHaveLength(0);

    shortcut("a", true);
    await flushPromises();
    expect(paragraph().querySelectorAll('[data-notepad-character-case="uppercase"]')).toHaveLength(2);
    expect(paragraph().textContent).toBe(originalText);
    shortcut("a", true);
    await flushPromises();
    expect(paragraph().querySelectorAll("[data-notepad-character-case]")).toHaveLength(0);
    shortcut("k", true);
    await flushPromises();
    expect(paragraph().querySelectorAll('[data-notepad-character-case="smallCaps"]')).toHaveLength(2);
    expect(paragraph().querySelectorAll('[data-notepad-character-case="uppercase"]')).toHaveLength(0);
    shortcut("k", true);
    await flushPromises();
    expect(paragraph().querySelectorAll("[data-notepad-character-case]")).toHaveLength(0);

    expect(paragraph().querySelector("strong")?.textContent).toBe(first);
    expect(paragraph().querySelector("em")?.textContent).toBe(second);
    expect(paragraph().querySelector('a[href="https://example.com/word-font-shortcuts"]')?.textContent).toBe(second);
    expect(paragraph().textContent).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph().querySelectorAll('[data-notepad-character-case="smallCaps"]')).toHaveLength(2);
    expect(paragraph().textContent).toBe(originalText);
  });

  it("opens the Word font dialog with Ctrl+D and preserves the formatted selection", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "字体对话框必须保留中文正文、加粗、字号与颜色。".repeat(12);
    const second = "The Word font dialog must preserve linked English text and authored characters. ".repeat(8);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-font-dialog" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontSizePt: 10.5, color: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [{ type: "link", attrs: { href: "https://example.com/word-font-dialog" } }]
        }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const shortcut = dispatchEditorShortcut(editor, "d");
    await flushPromises();
    expect(shortcut.defaultPrevented).toBe(true);

    let dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.querySelector("h2")?.textContent).toBe("Font");
    expect(buttonByExactText(dialog, "Font").getAttribute("aria-selected")).toBe("true");

    act(() => buttonByExactText(dialog, "Advanced").click());
    act(() => setSelectValue(
      dialog.querySelector('[aria-label="Character spacing"]') as HTMLSelectElement,
      "2"
    ));
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="word-font-dialog"]') as HTMLElement;
    expect(paragraph.textContent).toBe(originalText);
    expect(paragraph.querySelectorAll('[data-notepad-letter-spacing-pt]')).toHaveLength(0);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="10.5"]')).toBeTruthy();
    expect(paragraph.querySelector('[data-notepad-text-color="#1f5f99"]')).toBeTruthy();
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/word-font-dialog"]')?.textContent).toBe(second);

    act(() => buttonByExactText(dialog, "Cancel").click());
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(paragraph.querySelectorAll('[data-notepad-letter-spacing-pt]')).toHaveLength(0);

    act(() => (container.querySelector('[aria-label="Advanced Font"]') as HTMLButtonElement).click());
    await flushPromises();
    dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    act(() => buttonByExactText(dialog, "Advanced").click());
    act(() => setSelectValue(
      dialog.querySelector('[aria-label="Character spacing"]') as HTMLSelectElement,
      "2"
    ));
    act(() => buttonByExactText(dialog, "Font").click());
    act(() => setInputValue(
      dialog.querySelector('[aria-label="Font size"]') as HTMLInputElement,
      "14"
    ));
    act(() => buttonByExactText(dialog, "OK").click());
    await flushPromises();

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(paragraph.querySelectorAll('[data-notepad-letter-spacing-pt="2"]')).toHaveLength(2);
    expect(paragraph.querySelectorAll('[data-notepad-font-size-pt="14"]')).toHaveLength(2);
    expect(paragraph.querySelector('[data-notepad-text-color="#1f5f99"]')).toBeTruthy();
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/word-font-dialog"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelectorAll("[data-notepad-letter-spacing-pt]")).toHaveLength(0);
    expect(paragraph.querySelectorAll('[data-notepad-font-size-pt="14"]')).toHaveLength(0);
    expect(paragraph.querySelector('[data-notepad-font-size-pt="10.5"]')).toBeTruthy();
    expect(paragraph.querySelector('[data-notepad-text-color="#1f5f99"]')).toBeTruthy();
    expect(paragraph.querySelector("strong")?.textContent).toBe(first);
    expect(paragraph.querySelector('a[href="https://example.com/word-font-dialog"]')?.textContent).toBe(second);
    expect(paragraph.textContent).toBe(originalText);
  });

  it("changes real text case through the Word Aa menu and Shift+F3 without flattening marks", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "mIXED case 中文 governance text. ".repeat(8);
    const second = "aNOTHER linked TERM 与审计结论。".repeat(8);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-change-case" },
      content: [
        { type: "text", text: first, marks: [{ type: "bold" }] },
        { type: "text", text: second, marks: [{ type: "link", attrs: { href: "https://example.com/change-case" } }] }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const paragraph = () => container.querySelector('[data-node-id="word-change-case"]') as HTMLElement;
    const changeCase = container.querySelector('[aria-label="Change Case"]') as HTMLSelectElement;
    act(() => {
      changeCase.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      setSelectValue(changeCase, "capitalizeEachWord");
    });
    await flushPromises();
    expect(paragraph().querySelector("strong")?.textContent).toBe("Mixed Case 中文 Governance Text. ".repeat(8));
    expect(paragraph().querySelector('a[href="https://example.com/change-case"]')?.textContent)
      .toBe("Another Linked Term 与审计结论。".repeat(8));

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph().textContent).toBe(originalText);

    act(() => buttonByExactText(container, "Select all").click());
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const changeCaseShortcut = () => {
      const event = new KeyboardEvent("keydown", {
        key: "F3",
        code: "F3",
        shiftKey: true,
        bubbles: true,
        cancelable: true
      });
      act(() => editor.dispatchEvent(event));
      return event;
    };
    const lower = changeCaseShortcut();
    await flushPromises();
    expect(lower.defaultPrevented).toBe(true);
    expect(paragraph().textContent).toBe(originalText.toLocaleLowerCase());
    const upper = changeCaseShortcut();
    await flushPromises();
    expect(upper.defaultPrevented).toBe(true);
    expect(paragraph().textContent).toBe(originalText.toLocaleUpperCase());
    expect(paragraph().querySelector("strong")).toBeTruthy();
    expect(paragraph().querySelector('a[href="https://example.com/change-case"]')).toBeTruthy();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph().textContent).toBe(originalText);
  });

  it("applies Word underline shortcuts without flattening mixed line colors", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "中文蓝色单下划线与加粗正文。".repeat(8);
    const second = "English red double underline and italic text. ".repeat(8);
    const third = "未加线的链接正文 Link semantics 2026。".repeat(8);
    const originalText = first + second + third;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-underline-shortcuts" },
      content: [
        {
          type: "text",
          text: first,
          marks: [
            { type: "bold" },
            { type: "underline", attrs: { underlineStyle: "single", underlineColor: "#1f5f99" } }
          ]
        },
        {
          type: "text",
          text: second,
          marks: [
            { type: "italic" },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } }
          ]
        },
        {
          type: "text",
          text: third,
          marks: [{ type: "link", attrs: { href: "https://example.com/underline" } }]
        }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const paragraph = () => container.querySelector('[data-node-id="word-underline-shortcuts"]') as HTMLElement;
    const underlineRuns = () => Array.from(paragraph().querySelectorAll('[data-notepad-underline-style]'));
    const styles = () => underlineRuns().map((element) => element.getAttribute("data-notepad-underline-style"));
    const colors = () => underlineRuns().map((element) => element.getAttribute("data-notepad-underline-color"));
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;

    const single = dispatchEditorShortcut(editor, "u");
    await flushPromises();
    expect(single.defaultPrevented).toBe(true);
    expect(styles()).toEqual(["single", "single", "single"]);
    expect(colors()).toEqual(["#1f5f99", "#c23030", null]);

    const double = dispatchEditorShortcut(editor, "d", true);
    await flushPromises();
    expect(double.defaultPrevented).toBe(true);
    expect(styles()).toEqual(["double", "double", "double"]);
    expect(colors()).toEqual(["#1f5f99", "#c23030", null]);
    const removeDouble = dispatchEditorShortcut(editor, "d", true);
    await flushPromises();
    expect(removeDouble.defaultPrevented).toBe(true);
    expect(underlineRuns()).toHaveLength(0);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(styles()).toEqual(["double", "double", "double"]);
    act(() => (container.querySelector('[aria-label="Advanced Font"]') as HTMLButtonElement).click());
    const fontDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    act(() => setSelectValue(fontDialog.querySelector('[aria-label="Underline color"]') as HTMLSelectElement, "#287a45"));
    act(() => buttonByExactText(fontDialog, "OK").click());
    await flushPromises();
    expect(styles()).toEqual(["double", "double", "double"]);
    expect(colors()).toEqual(["#287a45", "#287a45", "#287a45"]);
    expect(paragraph().querySelector("strong")?.textContent).toBe(first);
    expect(paragraph().querySelector("em")?.textContent).toBe(second);
    expect(paragraph().querySelector('a[href="https://example.com/underline"]')?.textContent).toBe(third);
    expect(paragraph().textContent).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(colors()).toEqual(["#1f5f99", "#c23030", null]);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(styles()).toEqual(["single", "single", "single"]);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(styles()).toEqual(["single", "double"]);
    expect(colors()).toEqual(["#1f5f99", "#c23030"]);
    expect(paragraph().textContent).toBe(originalText);
  });

  it("accepts Word Layout paragraph spacing and indent values without rewriting bilingual text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "段落排版需要精确控制行距、段前段后和缩进，Paragraph layout must preserve every authored character while applying governed numeric spacing and indent values. ".repeat(5);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "editable-paragraph-metrics-a" },
        content: [{ type: "text", text: bilingual }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "editable-paragraph-metrics-b" },
        content: [{ type: "text", text: bilingual }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    const layoutTab = buttonByExactText(container, "Layout");
    act(() => {
      layoutTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      layoutTab.click();
    });

    const commitMetric = async (label: string, value: string) => {
      const input = container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
      expect(input.type).toBe("number");
      act(() => {
        input.focus();
        setInputValue(input, value);
        input.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
      });
      await flushPromises();
    };
    await commitMetric("Space before", "7.5");
    await commitMetric("Space after", "11.5");
    await commitMetric("Left indent", "12.3");
    await commitMetric("Right indent", "4.7");

    const paragraphs = ["a", "b"].map((suffix) => (
      container.querySelector(`[data-node-id="editable-paragraph-metrics-${suffix}"]`) as HTMLElement
    ));
    for (const paragraph of paragraphs) {
      expect(paragraph.textContent).toBe(bilingual);
      expect(paragraph.getAttribute("data-notepad-space-before-pt")).toBe("7.5");
      expect(paragraph.getAttribute("data-notepad-space-after-pt")).toBe("11.5");
      expect(paragraph.getAttribute("data-notepad-left-indent-mm")).toBe("12.3");
      expect(paragraph.getAttribute("data-notepad-right-indent-mm")).toBe("4.7");
      expect(paragraph.style.marginTop).toBe("7.5pt");
      expect(paragraph.style.marginBottom).toBe("11.5pt");
    }

    await commitMetric("Space before", "7.55");
    expect((container.querySelector('[aria-label="Space before"]') as HTMLInputElement).value).toBe("7.5");
    for (const paragraph of paragraphs) {
      expect(paragraph.getAttribute("data-notepad-space-before-pt")).toBe("7.5");
      expect(paragraph.textContent).toBe(bilingual);
    }
  });

  it("shows mixed paragraph formatting as blank and changes only the chosen Word Layout property", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "第一段保留正文首行样式、原始段后距和一点五倍行距。".repeat(8);
    const second = "Second paragraph keeps its Normal style, spacing, and exact line height. ".repeat(6);
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "mixed-paragraph-layout-first",
          paragraphStyle: "bodyFirstLine",
          textAlign: "center",
          leftIndentMm: 12.5,
          spaceAfterPt: 8,
          lineSpacing: 1.5,
          compactSpacing: true,
          keepWithNext: true
        },
        content: [{ type: "text", text: first, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "mixed-paragraph-layout-second",
          paragraphStyle: "normal",
          textAlign: "right",
          leftIndentMm: 25,
          spaceAfterPt: 18,
          lineSpacingMode: "exact",
          exactLineSpacingPt: 18,
          compactSpacing: false,
          keepWithNext: false
        },
        content: [{ type: "text", text: second, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const activeQuickStyles = () => container.querySelectorAll(
      ".notepad-style-gallery-grid .notepad-style-card.bp6-active, .notepad-style-gallery-grid .notepad-style-card.bp5-active"
    );
    expect(activeQuickStyles()).toHaveLength(0);

    const layoutTab = buttonByExactText(container, "Layout");
    act(() => {
      layoutTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      layoutTab.click();
    });
    const leftIndent = container.querySelector('[aria-label="Left indent"]') as HTMLInputElement;
    const spaceAfter = container.querySelector('[aria-label="Space after"]') as HTMLInputElement;
    const lineSpacingMode = container.querySelector('[aria-label="Line spacing mode"]') as HTMLSelectElement;
    const lineSpacing = container.querySelector('[aria-label="Line spacing"]') as HTMLInputElement;
    const exactLineSpacing = container.querySelector('[aria-label="Exact line spacing"]') as HTMLInputElement;
    expect(leftIndent.value).toBe("");
    expect(leftIndent.placeholder).toBe("");
    expect(spaceAfter.value).toBe("");
    expect(spaceAfter.placeholder).toBe("");
    expect(lineSpacingMode.value).toBe("");
    expect(lineSpacing.placeholder).toBe("");
    expect(exactLineSpacing.placeholder).toBe("");
    expect(container.querySelector('[role="slider"][aria-label="Ruler left indent"]')).toBeNull();
    expect(container.querySelector('[role="slider"][aria-label="Ruler hanging indent"]')).toBeNull();
    expect(container.querySelector('[role="slider"][aria-label="Ruler first-line indent"]')).toBeNull();
    expect(container.querySelector('[role="slider"][aria-label="Ruler right indent"]')).toBeNull();

    act(() => {
      leftIndent.focus();
      setInputValue(leftIndent, "37.5");
      leftIndent.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" }));
    });
    await flushPromises();
    const firstParagraph = container.querySelector('[data-node-id="mixed-paragraph-layout-first"]') as HTMLElement;
    const secondParagraph = container.querySelector('[data-node-id="mixed-paragraph-layout-second"]') as HTMLElement;
    expect(firstParagraph.getAttribute("data-notepad-left-indent-mm")).toBe("37.5");
    expect(secondParagraph.getAttribute("data-notepad-left-indent-mm")).toBe("37.5");
    expect(firstParagraph.getAttribute("data-notepad-paragraph-style")).toBe("bodyFirstLine");
    expect(secondParagraph.getAttribute("data-notepad-paragraph-style")).toBe("normal");
    expect(firstParagraph.getAttribute("data-notepad-space-after-pt")).toBe("8");
    expect(secondParagraph.getAttribute("data-notepad-space-after-pt")).toBe("18");
    expect(firstParagraph.querySelector("strong")?.textContent).toBe(first);
    expect(secondParagraph.querySelector("em")?.textContent).toBe(second);
    expect(container.querySelector('[role="slider"][aria-label="Ruler left indent"]')).toBeNull();
    expect(container.querySelector('[role="slider"][aria-label="Ruler hanging indent"]')).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect((container.querySelector('[aria-label="Left indent"]') as HTMLInputElement).value).toBe("");
    expect((container.querySelector('[aria-label="Left indent"]') as HTMLInputElement).placeholder).toBe("");
    expect(container.querySelector('[role="slider"][aria-label="Ruler left indent"]')).toBeNull();
    const restoredFirst = container.querySelector('[data-node-id="mixed-paragraph-layout-first"]') as HTMLElement;
    const restoredSecond = container.querySelector('[data-node-id="mixed-paragraph-layout-second"]') as HTMLElement;
    expect(restoredFirst.getAttribute("data-notepad-left-indent-mm")).toBe("12.5");
    expect(restoredSecond.getAttribute("data-notepad-left-indent-mm")).toBe("25");
    expect(restoredFirst.textContent).toBe(first);
    expect(restoredSecond.textContent).toBe(second);

    const homeTab = buttonByExactText(container, "Home");
    act(() => homeTab.click());
    const alignmentButtons = ["Align left", "Align center", "Align right", "Justify"].map((label) => (
      container.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement
    ));
    expect(alignmentButtons.map((button) => button.getAttribute("data-active"))).toEqual([null, null, null, null]);
    act(() => alignmentButtons[0]?.click());
    await flushPromises();
    const alignedFirst = container.querySelector('[data-node-id="mixed-paragraph-layout-first"]') as HTMLElement;
    const alignedSecond = container.querySelector('[data-node-id="mixed-paragraph-layout-second"]') as HTMLElement;
    expect(alignedFirst.style.textAlign).toBe("left");
    expect(alignedSecond.style.textAlign).toBe("left");
    expect(alignedFirst.getAttribute("data-notepad-space-after-pt")).toBe("8");
    expect(alignedSecond.getAttribute("data-notepad-space-after-pt")).toBe("18");
    expect(alignmentButtons[0]?.getAttribute("data-active")).toBe("true");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(alignmentButtons.map((button) => button.getAttribute("data-active"))).toEqual([null, null, null, null]);
    const mixedFirst = container.querySelector('[data-node-id="mixed-paragraph-layout-first"]') as HTMLElement;
    const mixedSecond = container.querySelector('[data-node-id="mixed-paragraph-layout-second"]') as HTMLElement;
    expect(mixedFirst.style.textAlign).toBe("center");
    expect(mixedSecond.style.textAlign).toBe("right");

    act(() => (container.querySelector('[aria-label="Paragraph settings"]') as HTMLButtonElement).click());
    expect((container.querySelector('[aria-label="Alignment"]') as HTMLSelectElement).value).toBe("");
    expect((container.querySelector('[aria-label="Left indent"]') as HTMLInputElement).value).toBe("");
    expect((container.querySelector('[aria-label="Space after"]') as HTMLInputElement).value).toBe("");
    expect((container.querySelector('[aria-label="Line spacing"]') as HTMLSelectElement).value).toBe("");
    expect(checkboxByLabel(container, "Don't add space between paragraphs of the same style").indeterminate).toBe(true);
    act(() => buttonByExactText(container, "Line and Page Breaks").click());
    expect(checkboxByLabel(container, "Keep with next").indeterminate).toBe(true);

    act(() => buttonByExactText(container, "OK").click());
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(mixedFirst.getAttribute("data-notepad-space-after-pt")).toBe("8");
    expect(mixedSecond.getAttribute("data-notepad-space-after-pt")).toBe("18");
    expect(mixedFirst.style.textAlign).toBe("center");
    expect(mixedSecond.style.textAlign).toBe("right");

    act(() => (container.querySelector('[aria-label="Paragraph settings"]') as HTMLButtonElement).click());
    const dialogSpaceAfter = container.querySelector('[aria-label="Space after"]') as HTMLInputElement;
    act(() => setInputValue(dialogSpaceAfter, "24"));
    act(() => buttonByExactText(container, "OK").click());
    await flushPromises();
    const patchedFirst = container.querySelector('[data-node-id="mixed-paragraph-layout-first"]') as HTMLElement;
    const patchedSecond = container.querySelector('[data-node-id="mixed-paragraph-layout-second"]') as HTMLElement;
    expect(patchedFirst.getAttribute("data-notepad-space-after-pt")).toBe("24");
    expect(patchedSecond.getAttribute("data-notepad-space-after-pt")).toBe("24");
    expect(patchedFirst.getAttribute("data-notepad-left-indent-mm")).toBe("12.5");
    expect(patchedSecond.getAttribute("data-notepad-left-indent-mm")).toBe("25");
    expect(patchedFirst.getAttribute("data-notepad-paragraph-style")).toBe("bodyFirstLine");
    expect(patchedSecond.getAttribute("data-notepad-paragraph-style")).toBe("normal");
    expect(patchedFirst.style.textAlign).toBe("center");
    expect(patchedSecond.style.textAlign).toBe("right");
    expect(patchedFirst.getAttribute("data-notepad-compact-spacing")).toBe("true");
    expect(patchedSecond.getAttribute("data-notepad-compact-spacing")).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector('[data-node-id="mixed-paragraph-layout-first"]')?.getAttribute("data-notepad-space-after-pt")).toBe("8");
    expect(container.querySelector('[data-node-id="mixed-paragraph-layout-second"]')?.getAttribute("data-notepad-space-after-pt")).toBe("18");
  });

  it("keeps mixed multiple line spacing blank and makes quick spacing actions explicit", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "混合倍数行距不能伪装成统一默认值，段前段后操作必须由用户明确选择。".repeat(8);
    const second = "Mixed paragraph spacing must stay blank until one explicit Word command unifies the selection. ".repeat(6);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "mixed-quick-spacing-first",
          lineSpacing: 1.5,
          spaceBeforePt: 0,
          spaceAfterPt: 0
        },
        content: [{ type: "text", text: first, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "mixed-quick-spacing-second",
          lineSpacing: 2,
          spaceBeforePt: 12,
          spaceAfterPt: 18
        },
        content: [{
          type: "text",
          text: second,
          marks: [{ type: "link", attrs: { href: "https://example.com/mixed-spacing" } }]
        }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    await flushPromises();

    const quickSpacing = () => container.querySelector(
      '[aria-label="Line and Paragraph Spacing"]'
    ) as HTMLSelectElement;
    const paragraphs = () => ["first", "second"].map((suffix) => container.querySelector(
      `[data-node-id="mixed-quick-spacing-${suffix}"]`
    ) as HTMLElement);
    const values = (attributeName: string) => paragraphs().map((paragraph) => paragraph.getAttribute(attributeName));
    const optionValues = () => Array.from(quickSpacing().options).map((option) => option.value);

    expect(quickSpacing().value).toBe("");
    expect(optionValues()).toContain("addSpaceBefore");
    expect(optionValues()).toContain("addSpaceAfter");
    expect(optionValues()).not.toContain("removeSpaceBefore");
    expect(optionValues()).not.toContain("removeSpaceAfter");

    act(() => setSelectValue(quickSpacing(), "2.5"));
    await flushPromises();
    expect(values("data-notepad-line-spacing")).toEqual(["2.5", "2.5"]);
    expect(values("data-notepad-space-before-pt")).toEqual(["0", "12"]);
    expect(values("data-notepad-space-after-pt")).toEqual(["0", "18"]);
    expect(quickSpacing().value).toBe("2.5");
    expect(paragraphs().map((paragraph) => paragraph.textContent).join("")).toBe(originalText);
    expect(paragraphs()[0]?.querySelector("strong")?.textContent).toBe(first);
    expect(container.querySelector('a[href="https://example.com/mixed-spacing"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(values("data-notepad-line-spacing")).toEqual(["1.5", "2"]);
    expect(quickSpacing().value).toBe("");

    act(() => setSelectValue(quickSpacing(), "addSpaceAfter"));
    await flushPromises();
    expect(values("data-notepad-space-after-pt")).toEqual(["8", "8"]);
    expect(values("data-notepad-line-spacing")).toEqual(["1.5", "2"]);
    expect(optionValues()).toContain("removeSpaceAfter");
    expect(paragraphs().map((paragraph) => paragraph.textContent).join("")).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(values("data-notepad-space-after-pt")).toEqual(["0", "18"]);
    expect(optionValues()).toContain("addSpaceAfter");
    expect(quickSpacing().value).toBe("");
  });

  it("applies Word paragraph settings to a multi-paragraph selection in one undoable transaction", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const firstText = "段落对话框需要保持第一段中文与 English source text，所有缩进和行距必须一次提交。".repeat(4);
    const secondText = "The second paragraph verifies hanging indent, spacing, alignment, and reversible collaboration state. 第二段不得被改写。".repeat(4);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-dialog-a" },
        content: [{ type: "text", text: firstText }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-dialog-b" },
        content: [{ type: "text", text: secondText }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    act(() => (container.querySelector('[aria-label="Paragraph settings"]') as HTMLButtonElement).click());
    expect((buttonByExactText(container, "Indents and Spacing").getAttribute("aria-selected"))).toBe("true");

    const setMetric = (label: string, value: string) => {
      const input = container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
      act(() => setInputValue(input, value));
    };
    act(() => setSelectValue(
      container.querySelector('[aria-label="Alignment"]') as HTMLSelectElement,
      "justify"
    ));
    setMetric("Left indent", "12.3");
    setMetric("Right indent", "4.7");
    act(() => setSelectValue(
      container.querySelector('[aria-label="Special"]') as HTMLSelectElement,
      "hanging"
    ));
    setMetric("By", "5.5");
    setMetric("Space before", "7.55");
    setMetric("Space after", "11.5");
    setMetric("At", "1.35");
    expect(checkboxByLabel(container, "Don't add space between paragraphs of the same style").checked).toBe(false);
    act(() => checkboxByLabel(container, "Don't add space between paragraphs of the same style").click());
    act(() => buttonByExactText(container, "Line and Page Breaks").click());
    expect((buttonByExactText(container, "Line and Page Breaks").getAttribute("aria-selected"))).toBe("true");
    expect(container.querySelector('[aria-label="Left indent"]')).toBeNull();
    expect(checkboxByLabel(container, "Widow/orphan control").checked).toBe(true);
    expect(checkboxByLabel(container, "Keep with next").checked).toBe(false);
    expect(checkboxByLabel(container, "Keep lines together").checked).toBe(false);
    expect(checkboxByLabel(container, "Page break before").checked).toBe(false);
    act(() => {
      checkboxByLabel(container, "Widow/orphan control").click();
      checkboxByLabel(container, "Keep with next").click();
      checkboxByLabel(container, "Keep lines together").click();
      checkboxByLabel(container, "Page break before").click();
    });

    act(() => buttonByExactText(container, "OK").click());
    expect(container.textContent).toContain("Enter values within the displayed ranges and increments.");
    expect(container.querySelector('[role="dialog"]')).toBeTruthy();

    act(() => buttonByExactText(container, "Indents and Spacing").click());
    expect((container.querySelector('[aria-label="Left indent"]') as HTMLInputElement).value).toBe("12.3");
    expect(checkboxByLabel(container, "Don't add space between paragraphs of the same style").checked).toBe(true);
    setMetric("Space before", "7.5");
    act(() => buttonByExactText(container, "OK").click());
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    const paragraphs = ["a", "b"].map((suffix) => (
      container.querySelector(`[data-node-id="paragraph-dialog-${suffix}"]`) as HTMLElement
    ));
    expect(paragraphs[0]?.textContent).toBe(firstText);
    expect(paragraphs[1]?.textContent).toBe(secondText);
    for (const paragraph of paragraphs) {
      expect(paragraph.style.textAlign).toBe("justify");
      expect(paragraph.getAttribute("data-notepad-left-indent-mm")).toBe("12.3");
      expect(paragraph.getAttribute("data-notepad-right-indent-mm")).toBe("4.7");
      expect(paragraph.getAttribute("data-notepad-first-line-indent-mm")).toBe("-5.5");
      expect(paragraph.getAttribute("data-notepad-space-before-pt")).toBe("7.5");
      expect(paragraph.getAttribute("data-notepad-space-after-pt")).toBe("11.5");
      expect(paragraph.getAttribute("data-notepad-line-spacing")).toBe("1.35");
      expect(paragraph.getAttribute("data-notepad-compact-spacing")).toBe("true");
      expect(paragraph.getAttribute("data-notepad-widow-orphan-control")).toBe("false");
      expect(paragraph.getAttribute("data-notepad-keep-with-next")).toBe("true");
      expect(paragraph.getAttribute("data-notepad-keep-lines-together")).toBe("true");
      expect(paragraph.getAttribute("data-notepad-page-break-before")).toBe("true");
    }

    const undo = container.querySelector('[aria-label="Undo"]') as HTMLButtonElement;
    expect(undo.disabled).toBe(false);
    act(() => undo.click());
    await flushPromises();
    const restoredParagraphs = ["a", "b"].map((suffix) => (
      container.querySelector(`[data-node-id="paragraph-dialog-${suffix}"]`) as HTMLElement
    ));
    for (const paragraph of restoredParagraphs) {
      expect(paragraph.getAttribute("data-notepad-left-indent-mm")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-right-indent-mm")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-first-line-indent-mm")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-space-before-pt")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-space-after-pt")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-line-spacing")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-compact-spacing")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-widow-orphan-control")).toBe("true");
      expect(paragraph.getAttribute("data-notepad-keep-with-next")).toBe("false");
      expect(paragraph.getAttribute("data-notepad-keep-lines-together")).toBe("false");
      expect(paragraph.getAttribute("data-notepad-page-break-before")).toBe("false");
      expect(paragraph.style.textAlign).toBe("");
    }
    expect(restoredParagraphs[0]?.textContent).toBe(firstText);
    expect(restoredParagraphs[1]?.textContent).toBe(secondText);
  });

  it("manages Word tab stops for multiple paragraphs in one undoable transaction", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const firstText = "Quarterly revenue\t125.50";
    const secondText = "Operating margin\t18.25";
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "tab-stop-dialog-a" },
        content: [{ type: "text", text: firstText }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "tab-stop-dialog-b" },
        content: [{ type: "text", text: secondText }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    act(() => (container.querySelector('[aria-label="Paragraph settings"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Tabs...").click());

    const tabDialog = [...container.querySelectorAll<HTMLElement>('[role="dialog"]')]
      .find((dialog) => dialog.querySelector("h2")?.textContent === "Tabs") as HTMLElement;
    expect(tabDialog).toBeTruthy();
    const position = tabDialog.querySelector('[aria-label="Tab stop position"]') as HTMLInputElement;
    const interval = tabDialog.querySelector('[aria-label="Default tab stops"]') as HTMLInputElement;
    const setStop = (value: string, alignment: string, leader: string) => {
      act(() => {
        setInputValue(position, value);
        (tabDialog.querySelector(`input[name="notepad-tab-stop-alignment"][value="${alignment}"]`) as HTMLInputElement).click();
        (tabDialog.querySelector(`input[name="notepad-tab-stop-leader"][value="${leader}"]`) as HTMLInputElement).click();
        buttonByExactText(tabDialog, "Set").click();
      });
    };
    setStop("25", "center", "dots");
    setStop("60", "decimal", "line");
    expect(buttonByExactText(tabDialog, "25 mm").getAttribute("aria-selected")).toBe("false");
    expect(buttonByExactText(tabDialog, "60 mm").getAttribute("aria-selected")).toBe("true");

    act(() => buttonByExactText(tabDialog, "25 mm").click());
    act(() => buttonByExactText(tabDialog, "Clear").click());
    expect(tabDialog.textContent).not.toContain("25 mm");
    act(() => buttonByExactText(tabDialog, "Clear All").click());
    expect(tabDialog.textContent).toContain("No custom tab stops");

    setStop("25", "center", "dots");
    setStop("60", "decimal", "line");
    act(() => setInputValue(interval, "4"));
    act(() => buttonByExactText(tabDialog, "OK").click());
    expect(tabDialog.textContent).toContain("Enter a default interval from 5 to 40 mm in 0.5 mm increments.");
    expect([...container.querySelectorAll<HTMLElement>('[role="dialog"]')]
      .some((dialog) => dialog.querySelector("h2")?.textContent === "Tabs")).toBe(true);

    act(() => setInputValue(interval, "12.5"));
    act(() => buttonByExactText(tabDialog, "OK").click());
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    const expectedStops = JSON.stringify([
      { positionMm: 25, alignment: "center", leader: "dots" },
      { positionMm: 60, alignment: "decimal", leader: "line" }
    ]);
    const paragraphs = ["a", "b"].map((suffix) => (
      container.querySelector(`[data-node-id="tab-stop-dialog-${suffix}"]`) as HTMLElement
    ));
    for (const paragraph of paragraphs) {
      expect(paragraph.getAttribute("data-notepad-tab-interval-mm")).toBe("12.5");
      expect(paragraph.getAttribute("data-notepad-tab-stops")).toBe(expectedStops);
    }
    expect(paragraphs[0]?.textContent).toBe(firstText);
    expect(paragraphs[1]?.textContent).toBe(secondText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    for (const suffix of ["a", "b"]) {
      const paragraph = container.querySelector(`[data-node-id="tab-stop-dialog-${suffix}"]`) as HTMLElement;
      expect(paragraph.getAttribute("data-notepad-tab-interval-mm")).toBeNull();
      expect(paragraph.getAttribute("data-notepad-tab-stops")).toBeNull();
    }
  });

  it("applies Word paragraph keyboard shortcuts without rewriting long bilingual text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "Word 段落快捷键必须保留中文正文、English terminology、数字 2026 和原始标点，并且所有对齐、行距、缩进与列表操作都进入同一撤销历史。".repeat(5);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-paragraph-shortcuts", paragraphStyle: "normal" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const editor = container.querySelector(".ProseMirror") as HTMLElement;
    const shortcut = (key: string, shiftKey = false) => {
      const event = dispatchEditorShortcut(editor, key, shiftKey);
      expect(event.defaultPrevented).toBe(true);
    };
    let paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    shortcut("e");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.style.textAlign).toBe("center");
    shortcut("r");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.style.textAlign).toBe("right");
    shortcut("j");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.style.textAlign).toBe("justify");
    shortcut("l");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.style.textAlign).toBe("left");

    shortcut("1");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-line-spacing")).toBe("1");
    shortcut("2");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-line-spacing")).toBe("2");
    shortcut("5");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-line-spacing")).toBe("1.5");

    shortcut("m");
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-left-indent-mm")).toBe("12.5");
    shortcut("m", true);
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-left-indent-mm")).toBeNull();

    shortcut("l", true);
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.closest("ul")).toBeTruthy();
    expect(paragraph.textContent).toBe(bilingual);

    const undo = container.querySelector('[aria-label="Undo"]') as HTMLButtonElement;
    for (let attempt = 0; attempt < 12 && !undo.disabled; attempt += 1) {
      act(() => undo.click());
      await flushPromises();
    }
    paragraph = container.querySelector('[data-node-id="word-paragraph-shortcuts"]') as HTMLElement;
    expect(paragraph.closest("ul, ol")).toBeNull();
    expect(paragraph.style.textAlign).toBe("");
    expect(paragraph.getAttribute("data-notepad-line-spacing")).toBeNull();
    expect(paragraph.getAttribute("data-notepad-left-indent-mm")).toBeNull();
    expect(paragraph.textContent).toBe(bilingual);
  });

  it("clears all direct paragraph formatting through the Word Ctrl+Q contract", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bodyText = "中文正文与 English policy terms、数字 2026、链接和命名正文样式必须保留。".repeat(6);
    const headingText = "治理标题 Governance heading";
    const originalText = bodyText + headingText;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "ctrl-q-body",
          paragraphStyle: "bodyFirstLine",
          textAlign: "center",
          lineSpacing: 2,
          spaceBeforePt: 12,
          spaceAfterPt: 18,
          leftIndentMm: 25,
          firstLineIndentMm: -10,
          dropCapMode: "dropped",
          dropCapLines: 3,
          lineBreakMode: "keepWords",
          paragraphBackgroundColor: "#fff3cd",
          paragraphBorderStyle: "solid",
          paragraphBorderColor: "#1f5f99",
          paragraphBorderWidthPt: 1.5,
          paragraphPaddingPt: 8,
          keepLinesTogether: true,
          keepWithNext: true,
          widowOrphanControl: false,
          pageBreakBefore: true
        },
        content: [{
          type: "text",
          text: bodyText,
          marks: [
            { type: "bold" },
            { type: "link", attrs: { href: "https://example.com/paragraph-policy" } }
          ]
        }]
      },
      {
        type: "heading",
        attrs: {
          nodeId: "ctrl-q-heading",
          level: 2,
          paragraphStyle: "heading2",
          textAlign: "right",
          spaceAfterPt: 24,
          keepLinesTogether: false,
          keepWithNext: false,
          widowOrphanControl: false,
          pageBreakBefore: true
        },
        content: [{ type: "text", text: headingText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    const layoutTab = buttonByExactText(container, "Layout");
    act(() => {
      layoutTab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      layoutTab.click();
    });
    const clearParagraph = container.querySelector('[aria-label="Clear paragraph formatting"]') as HTMLButtonElement;
    expect(clearParagraph.disabled).toBe(false);

    const assertCleared = () => {
      const body = container.querySelector('[data-node-id="ctrl-q-body"]') as HTMLElement;
      const heading = container.querySelector('[data-node-id="ctrl-q-heading"]') as HTMLElement;
      expect(body.textContent).toBe(bodyText);
      expect(heading.textContent).toBe(headingText);
      expect(body.getAttribute("data-notepad-paragraph-style")).toBe("bodyFirstLine");
      expect(heading.getAttribute("data-notepad-paragraph-style")).toBe("heading2");
      expect(body.style.textAlign).toBe("");
      expect(heading.style.textAlign).toBe("");
      expect(body.getAttribute("data-notepad-line-spacing")).toBeNull();
      expect(body.getAttribute("data-notepad-drop-cap")).toBeNull();
      expect(body.getAttribute("data-notepad-line-break")).toBeNull();
      expect(body.getAttribute("data-notepad-paragraph-background")).toBeNull();
      expect(body.getAttribute("data-notepad-page-break-before")).toBe("false");
      expect(heading.getAttribute("data-notepad-keep-with-next")).toBe("true");
      expect(body.querySelector("strong")?.textContent).toBe(bodyText);
      expect(body.querySelector('a[href="https://example.com/paragraph-policy"]')).toBeTruthy();
      expect(heading.querySelector("em")?.textContent).toBe(headingText);
      expect((container.querySelector(".notepad-prosemirror") as HTMLElement).textContent).toBe(originalText);
    };

    act(() => clearParagraph.click());
    await flushPromises();
    assertCleared();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect((container.querySelector('[data-node-id="ctrl-q-body"]') as HTMLElement).style.textAlign).toBe("center");
    expect(container.querySelector('[data-node-id="ctrl-q-body"]')?.getAttribute("data-notepad-paragraph-background")).toBe("#fff3cd");

    const shortcut = dispatchEditorShortcut(container.querySelector(".notepad-prosemirror") as HTMLElement, "q");
    await flushPromises();
    expect(shortcut.defaultPrevented).toBe(true);
    assertCleared();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect((container.querySelector('[data-node-id="ctrl-q-body"]') as HTMLElement).style.textAlign).toBe("center");
    expect((container.querySelector(".notepad-prosemirror") as HTMLElement).textContent).toBe(originalText);
  });

  it("preserves relative paragraph indentation from the Word Home ribbon", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const texts = [
      "第一段从零缩进开始，增加缩进后应为 12.5mm。",
      "Second bilingual paragraph starts at 12.5mm and must move to 25mm.",
      "第三段接近上限，从 95mm 增加时只能收敛到受治理的 100mm。"
    ];
    content.document.content = texts.map((text, index) => ({
      type: "paragraph",
      attrs: {
        nodeId: `relative-ribbon-indent-${String(index + 1)}`,
        leftIndentMm: index === 0 ? null : index === 1 ? 12.5 : 95
      },
      content: [{ type: "text", text }]
    }));
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const indents = () => texts.map((_text, index) => {
      const raw = container.querySelector(`[data-node-id="relative-ribbon-indent-${String(index + 1)}"]`)
        ?.getAttribute("data-notepad-left-indent-mm");
      return raw === null || raw === undefined ? null : Number(raw);
    });
    act(() => (container.querySelector('[aria-label="Increase Indent"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(indents()).toEqual([12.5, 25, 100]);
    act(() => (container.querySelector('[aria-label="Decrease Indent"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(indents()).toEqual([null, 12.5, 87.5]);
    expect(texts.map((_text, index) => container.querySelector(
      `[data-node-id="relative-ribbon-indent-${String(index + 1)}"]`
    )?.textContent)).toEqual(texts);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(indents()).toEqual([null, 12.5, 95]);
  });

  it("applies Word hanging-indent and paragraph-spacing shortcuts without flattening mixed paragraphs", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const texts = [
      "第一段保持首行位置，Ctrl+T 只把后续行移动到下一个 Word 制表位。".repeat(5),
      "Second bilingual paragraph preserves its own hanging indent, named style, and spacing。".repeat(5),
      "第三段继续验证混合段落属性、撤销边界和原始文本都不会被快捷键改写。".repeat(5)
    ];
    expect(texts.join("").length).toBeGreaterThanOrEqual(300);
    content.document.content = texts.map((text, index) => ({
      type: "paragraph",
      attrs: {
        nodeId: `word-hanging-shortcut-${String(index + 1)}`,
        leftIndentMm: [null, 12.5, 25][index],
        firstLineIndentMm: [null, -12.5, -25][index],
        spaceBeforePt: [null, 12, 6][index],
        paragraphStyle: index === 1 ? "quote" : "normal"
      },
      content: [{ type: "text", text, marks: index === 0 ? [{ type: "bold" }] : [] }]
    }));
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const paragraphAttributes = () => texts.map((_text, index) => {
      const paragraph = container.querySelector(`[data-node-id="word-hanging-shortcut-${String(index + 1)}"]`) as HTMLElement;
      const metric = (name: string) => {
        const raw = paragraph.getAttribute(name);
        return raw === null ? null : Number(raw);
      };
      return {
        left: metric("data-notepad-left-indent-mm"),
        first: metric("data-notepad-first-line-indent-mm"),
        before: metric("data-notepad-space-before-pt")
      };
    });
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const increase = dispatchEditorShortcut(editor, "t");
    await flushPromises();
    expect(increase.defaultPrevented).toBe(true);
    expect(paragraphAttributes().map(({ left, first }) => ({ left, first }))).toEqual([
      { left: 12.5, first: -12.5 },
      { left: 25, first: -25 },
      { left: 37.5, first: -37.5 }
    ]);

    const decrease = dispatchEditorShortcut(editor, "t", true);
    await flushPromises();
    expect(decrease.defaultPrevented).toBe(true);
    expect(paragraphAttributes().map(({ left, first }) => ({ left, first }))).toEqual([
      { left: null, first: null },
      { left: 12.5, first: -12.5 },
      { left: 25, first: -25 }
    ]);

    const spacing = dispatchEditorShortcut(editor, "0");
    await flushPromises();
    expect(spacing.defaultPrevented).toBe(true);
    expect(paragraphAttributes().map(({ before }) => before)).toEqual([12, 0, 12]);
    dispatchEditorShortcut(editor, "0");
    await flushPromises();
    expect(paragraphAttributes().map(({ before }) => before)).toEqual([0, 12, 0]);

    for (let index = 0; index < 4; index += 1) {
      act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
      await flushPromises();
    }
    expect(paragraphAttributes()).toEqual([
      { left: null, first: null, before: null },
      { left: 12.5, first: -12.5, before: 12 },
      { left: 25, first: -25, before: 6 }
    ]);
    expect(texts.map((_text, index) => container.querySelector(
      `[data-node-id="word-hanging-shortcut-${String(index + 1)}"]`
    )?.textContent)).toEqual(texts);
    expect(container.querySelector('[data-node-id="word-hanging-shortcut-2"]')?.getAttribute("data-notepad-paragraph-style")).toBe("quote");
    expect(container.querySelector('[data-node-id="word-hanging-shortcut-1"] strong')).toBeTruthy();
  });

  it("exposes overflow named styles through the Word More Styles selector as one undoable transaction", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "更多样式必须让标题二级在常用宽度下真正可见，同时保留中文正文、English policy terms、数字 2026 和链接。".repeat(6);
    const second = "第二段用于验证跨段落命名样式是一笔事务，撤销后恢复原始段落结构、粗体和稳定节点标识。".repeat(6);
    expect(first.length + second.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "more-styles-first", paragraphStyle: "normal" },
        content: [{
          type: "text",
          text: first,
          marks: [{ type: "link", attrs: { href: "https://example.com/more-styles" } }]
        }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "more-styles-second", paragraphStyle: "bodyText" },
        content: [{ type: "text", text: second, marks: [{ type: "bold" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const quickCards = container.querySelectorAll(".notepad-style-gallery-grid .notepad-style-card");
    const moreStyles = container.querySelector('[aria-label="More Styles"]') as HTMLSelectElement;
    expect(quickCards).toHaveLength(6);
    expect(Array.from(moreStyles.options).map((option) => option.value)).toEqual([
      "", "heading2", "heading3", "quote", "caption"
    ]);
    act(() => {
      moreStyles.value = "heading2";
      moreStyles.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();

    const firstHeading = container.querySelector('[data-node-id="more-styles-first"]') as HTMLElement;
    const secondHeading = container.querySelector('[data-node-id="more-styles-second"]') as HTMLElement;
    expect(firstHeading.tagName).toBe("H2");
    expect(secondHeading.tagName).toBe("H2");
    expect(firstHeading.getAttribute("data-notepad-paragraph-style")).toBe("heading2");
    expect(secondHeading.getAttribute("data-notepad-paragraph-style")).toBe("heading2");
    expect(firstHeading.querySelector('a[href="https://example.com/more-styles"]')?.textContent).toBe(first);
    expect(secondHeading.querySelector("strong")?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    const restoredFirst = container.querySelector('[data-node-id="more-styles-first"]') as HTMLElement;
    const restoredSecond = container.querySelector('[data-node-id="more-styles-second"]') as HTMLElement;
    expect(restoredFirst.tagName).toBe("P");
    expect(restoredSecond.tagName).toBe("P");
    expect(restoredFirst.getAttribute("data-notepad-paragraph-style")).toBe("normal");
    expect(restoredSecond.getAttribute("data-notepad-paragraph-style")).toBe("bodyText");
    expect(restoredFirst.querySelector('a[href="https://example.com/more-styles"]')?.textContent).toBe(first);
    expect(restoredSecond.querySelector("strong")?.textContent).toBe(second);
    expect((container.querySelector(".notepad-prosemirror") as HTMLElement).textContent).toBe(first + second);
  });

  it("applies Word Normal and Heading 1/2/3 shortcuts through governed named styles", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const texts = [
      "标题快捷键必须生成真实 heading 节点，并参与目录和分页治理。".repeat(5),
      "Existing heading content must preserve bilingual text and direct italic formatting。".repeat(5),
      "恢复 Normal 后仍保留链接、颜色、段落度量和稳定节点标识。".repeat(5)
    ];
    expect(texts.join("").length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "word-style-shortcut-body", paragraphStyle: "quote", leftIndentMm: 12.5, spaceAfterPt: 8 },
        content: [{ type: "text", text: texts[0], marks: [{ type: "bold" }] }]
      },
      {
        type: "heading",
        attrs: { nodeId: "word-style-shortcut-heading", level: 2, paragraphStyle: "heading2", lineSpacing: 1.5 },
        content: [{ type: "text", text: texts[1], marks: [{ type: "italic" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "word-style-shortcut-link", paragraphStyle: "bodyText", firstLineIndentMm: 7.5 },
        content: [{
          type: "text",
          text: texts[2],
          marks: [
            { type: "link", attrs: { href: "https://example.com/policy", target: "_blank", rel: "noopener noreferrer nofollow", class: null } },
            { type: "textStyle", attrs: { color: "#1f5f99", fontSizePt: 14 } }
          ]
        }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;

    for (const level of [1, 2, 3]) {
      const shortcut = dispatchEditorShortcut(editor, String(level), false, true);
      await flushPromises();
      expect(shortcut.defaultPrevented).toBe(true);
      const headings = Array.from(container.querySelectorAll(`.notepad-prosemirror h${String(level)}[data-notepad-paragraph-style="heading${String(level)}"]`));
      const authoredHeadings = headings.filter((heading) => heading.getAttribute("data-node-id")?.startsWith("word-style-shortcut-"));
      expect(authoredHeadings.map((heading) => heading.getAttribute("data-node-id"))).toEqual([
        "word-style-shortcut-body", "word-style-shortcut-heading", "word-style-shortcut-link"
      ]);
      expect(headings.filter((heading) => !authoredHeadings.includes(heading)).every((heading) => !heading.textContent)).toBe(true);
    }

    const normal = dispatchEditorShortcut(editor, "n", true);
    await flushPromises();
    expect(normal.defaultPrevented).toBe(true);
    expect(Array.from(container.querySelectorAll('.notepad-prosemirror p[data-notepad-paragraph-style="normal"]'))
      .filter((paragraph) => paragraph.getAttribute("data-node-id")?.startsWith("word-style-shortcut-"))).toHaveLength(3);
    expect(container.querySelector('[data-node-id="word-style-shortcut-body"]')?.getAttribute("data-notepad-left-indent-mm")).toBe("12.5");
    expect(container.querySelector('[data-node-id="word-style-shortcut-body"]')?.getAttribute("data-notepad-space-after-pt")).toBe("8");
    expect(container.querySelector('[data-node-id="word-style-shortcut-heading"]')?.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(container.querySelector('[data-node-id="word-style-shortcut-link"]')?.getAttribute("data-notepad-first-line-indent-mm")).toBe("7.5");
    expect(container.querySelector('[data-node-id="word-style-shortcut-body"] strong')).toBeTruthy();
    expect(container.querySelector('[data-node-id="word-style-shortcut-heading"] em')).toBeTruthy();
    expect(container.querySelector('[data-node-id="word-style-shortcut-link"] a[href="https://example.com/policy"]')).toBeTruthy();
    expect(texts.map((_text, index) => container.querySelector(
      `[data-node-id="${["word-style-shortcut-body", "word-style-shortcut-heading", "word-style-shortcut-link"][index]}"]`
    )?.textContent)).toEqual(texts);

    for (let index = 0; index < 4; index += 1) {
      act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
      await flushPromises();
    }
    expect(container.querySelector('p[data-node-id="word-style-shortcut-body"][data-notepad-paragraph-style="quote"]')).toBeTruthy();
    expect(container.querySelector('h2[data-node-id="word-style-shortcut-heading"][data-notepad-paragraph-style="heading2"]')).toBeTruthy();
    expect(container.querySelector('p[data-node-id="word-style-shortcut-link"][data-notepad-paragraph-style="bodyText"]')).toBeTruthy();
  });

  it("paints governed direct formatting onto a 300-character bilingual selection once", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "源格式 Source formatting";
    const targetText = "平台文本编排需要保留中文政策内容、English operating guidance、数字 2026 和稳定的审阅位置；格式刷只迁移字体、段落间距与分页规则，不得改写业务文本。".repeat(4);
    expect(targetText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "format-source",
          paragraphStyle: "normal",
          textAlign: "center",
          lineSpacing: 1.5,
          spaceAfterPt: 12,
          keepWithNext: true
        },
        content: [{
          type: "text",
          text: sourceText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#1f5f99" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "format-target",
          paragraphStyle: "normal",
          textAlign: "left",
          lineSpacing: 2,
          spaceAfterPt: 0,
          keepWithNext: false
        },
        content: [{ type: "text", text: targetText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Format Painter").click());
    expect(container.querySelector(".notepad-editor.is-format-painter-active")).toBeTruthy();

    act(() => setInputValue(findInput, targetText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Format Painter").click());
    await flushPromises();

    const target = container.querySelector('[data-node-id="format-target"]') as HTMLElement;
    expect(target.textContent).toBe(targetText);
    expect(target.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(target.getAttribute("data-notepad-space-after-pt")).toBe("12");
    expect(target.getAttribute("data-notepad-keep-with-next")).toBe("true");
    expect(target.style.textAlign).toBe("center");
    expect(target.querySelector("strong")).toBeTruthy();
    expect(target.querySelector("em")).toBeNull();
    expect(target.querySelector('[data-notepad-font-family="microsoftYaHei"]')).toBeTruthy();
    expect(container.querySelector(".notepad-editor.is-format-painter-active")).toBeNull();
  });

  it("locks the Word Format Painter on double click, paints multiple targets, and exits with Escape", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "格式源 Source formatting 2026";
    const firstTargetText = "第一段目标保留链接与中英文业务正文，locked format painter must remain active after this target. ".repeat(4);
    const secondTargetText = "第二段目标保留稳定节点和全部字符，每个目标必须拥有独立撤销步骤。".repeat(6);
    expect(sourceText.length + firstTargetText.length + secondTargetText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "locked-format-source",
          paragraphStyle: "normal",
          textAlign: "center",
          lineSpacing: 1.5,
          spaceAfterPt: 12,
          keepWithNext: true
        },
        content: [{
          type: "text",
          text: sourceText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#1f5f99" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "locked-format-target-one",
          paragraphStyle: "normal",
          textAlign: "left",
          lineSpacing: 2,
          spaceAfterPt: 0,
          keepWithNext: false
        },
        content: [{
          type: "text",
          text: firstTargetText,
          marks: [
            { type: "italic" },
            { type: "link", attrs: { href: "https://example.com/locked-format-painter" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "locked-format-target-two",
          paragraphStyle: "bodyText",
          textAlign: "right",
          lineSpacing: 3,
          spaceAfterPt: 4,
          keepWithNext: false
        },
        content: [{ type: "text", text: secondTargetText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    const nextResult = container.querySelector('[aria-label="Next result"]') as HTMLButtonElement;
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => nextResult.click());
    act(() => buttonByExactText(container, "Format Painter").dispatchEvent(new MouseEvent("dblclick", {
      bubbles: true,
      cancelable: true
    })));
    expect(container.querySelector(".notepad-editor.is-format-painter-locked")).toBeTruthy();

    act(() => setInputValue(findInput, firstTargetText));
    await flushPromises();
    act(() => nextResult.click());
    act(() => editor.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })));
    await flushPromises();
    const firstTarget = container.querySelector('[data-node-id="locked-format-target-one"]') as HTMLElement;
    expect(firstTarget.textContent).toBe(firstTargetText);
    expect(firstTarget.style.textAlign).toBe("center");
    expect(firstTarget.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(firstTarget.getAttribute("data-notepad-space-after-pt")).toBe("12");
    expect(firstTarget.getAttribute("data-notepad-keep-with-next")).toBe("true");
    expect(firstTarget.querySelector("strong")?.textContent).toBe(firstTargetText);
    expect(firstTarget.querySelector('a[href="https://example.com/locked-format-painter"]')?.textContent).toBe(firstTargetText);
    expect(firstTarget.querySelector("em")).toBeNull();
    expect(container.querySelector(".notepad-editor.is-format-painter-locked")).toBeTruthy();

    act(() => setInputValue(findInput, secondTargetText));
    await flushPromises();
    act(() => nextResult.click());
    act(() => editor.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })));
    await flushPromises();
    const secondTarget = container.querySelector('[data-node-id="locked-format-target-two"]') as HTMLElement;
    expect(secondTarget.textContent).toBe(secondTargetText);
    expect(secondTarget.style.textAlign).toBe("center");
    expect(secondTarget.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(secondTarget.querySelector("strong")?.textContent).toBe(secondTargetText);
    expect(secondTarget.querySelector("em")).toBeNull();
    expect(container.querySelector(".notepad-editor.is-format-painter-locked")).toBeTruthy();

    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true
    });
    act(() => editor.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(true);
    expect(container.querySelector(".notepad-editor.is-format-painter-active")).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    const restoredSecondTarget = container.querySelector('[data-node-id="locked-format-target-two"]') as HTMLElement;
    const stillPaintedFirstTarget = container.querySelector('[data-node-id="locked-format-target-one"]') as HTMLElement;
    expect(restoredSecondTarget.style.textAlign).toBe("right");
    expect(restoredSecondTarget.getAttribute("data-notepad-line-spacing")).toBe("3");
    expect(restoredSecondTarget.querySelector("em")?.textContent).toBe(secondTargetText);
    expect(stillPaintedFirstTarget.style.textAlign).toBe("center");
    expect(stillPaintedFirstTarget.querySelector("strong")?.textContent).toBe(firstTargetText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    const restoredFirstTarget = container.querySelector('[data-node-id="locked-format-target-one"]') as HTMLElement;
    expect(restoredFirstTarget.style.textAlign).toBe("left");
    expect(restoredFirstTarget.getAttribute("data-notepad-line-spacing")).toBe("2");
    expect(restoredFirstTarget.querySelector("em")?.textContent).toBe(firstTargetText);
    expect(restoredFirstTarget.querySelector('a[href="https://example.com/locked-format-painter"]')?.textContent).toBe(firstTargetText);
  });

  it("copies and repeatedly pastes governed formatting with Word keyboard shortcuts", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "格式源 Source formatting";
    const firstTargetText = "第一段目标文本 First formatting target";
    const secondTargetText = "第二段目标文本 Second formatting target";
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "keyboard-format-source",
          paragraphStyle: "normal",
          textAlign: "center",
          lineSpacing: 1.5,
          spaceAfterPt: 12,
          keepWithNext: true
        },
        content: [{
          type: "text",
          text: sourceText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#1f5f99" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "keyboard-format-target-one",
          paragraphStyle: "normal",
          textAlign: "left",
          lineSpacing: 2,
          spaceAfterPt: 0,
          keepWithNext: false
        },
        content: [{
          type: "text",
          text: firstTargetText,
          marks: [
            { type: "italic" },
            { type: "link", attrs: { href: "https://example.com/retained", target: "_blank", rel: "noopener noreferrer nofollow", class: null } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: {
          nodeId: "keyboard-format-target-two",
          paragraphStyle: "normal",
          textAlign: "right",
          lineSpacing: 3,
          spaceAfterPt: 4,
          keepWithNext: false
        },
        content: [{ type: "text", text: secondTargetText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const copyFormat = dispatchEditorShortcut(editor, "c", true);
    expect(copyFormat.defaultPrevented).toBe(true);
    expect(container.querySelector(".notepad-editor.is-format-painter-active")).toBeNull();

    act(() => setInputValue(findInput, firstTargetText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const firstPaste = dispatchEditorShortcut(editor, "v", true);
    await flushPromises();
    expect(firstPaste.defaultPrevented).toBe(true);

    const firstTarget = container.querySelector('[data-node-id="keyboard-format-target-one"]') as HTMLElement;
    expect(firstTarget.textContent).toBe(firstTargetText);
    expect(firstTarget.style.textAlign).toBe("center");
    expect(firstTarget.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(firstTarget.getAttribute("data-notepad-space-after-pt")).toBe("12");
    expect(firstTarget.getAttribute("data-notepad-keep-with-next")).toBe("true");
    expect(firstTarget.querySelector("strong")).toBeTruthy();
    expect(firstTarget.querySelector("em")).toBeNull();
    expect(firstTarget.querySelector('a[href="https://example.com/retained"]')).toBeTruthy();

    act(() => setInputValue(findInput, secondTargetText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const secondPaste = dispatchEditorShortcut(editor, "v", true);
    await flushPromises();
    expect(secondPaste.defaultPrevented).toBe(true);

    const secondTarget = container.querySelector('[data-node-id="keyboard-format-target-two"]') as HTMLElement;
    expect(secondTarget.textContent).toBe(secondTargetText);
    expect(secondTarget.style.textAlign).toBe("center");
    expect(secondTarget.getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(secondTarget.querySelector("strong")).toBeTruthy();
    expect(secondTarget.querySelector("em")).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    const restoredSecondTarget = container.querySelector('[data-node-id="keyboard-format-target-two"]') as HTMLElement;
    const retainedFirstTarget = container.querySelector('[data-node-id="keyboard-format-target-one"]') as HTMLElement;
    expect(restoredSecondTarget.style.textAlign).toBe("right");
    expect(restoredSecondTarget.getAttribute("data-notepad-line-spacing")).toBe("3");
    expect(restoredSecondTarget.querySelector("strong")).toBeNull();
    expect(restoredSecondTarget.querySelector("em")).toBeTruthy();
    expect(retainedFirstTarget.querySelector("strong")).toBeTruthy();
  });

  it("copies, cuts and pastes governed bilingual rich text through the Home ribbon", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "治理要求 Governance requirement";
    const replaceText = "平台业务文本";
    const removableText = "需要同时容纳中文条款";
    const targetText = "平台业务文本需要同时容纳中文条款、English operating guidance、数字 2026 与审阅上下文，并在剪切、复制和粘贴后保持字符、段落和排版稳定。The governed clipboard keeps rich presentation inside Notepad while preventing comments and tracked changes from spreading with copied content. ".repeat(3);
    expect(targetText.length).toBeGreaterThanOrEqual(300);
    content.document.attrs = {
      citationSources: [],
      trackedChanges: [],
      commentThreads: [{
        threadId: "clipboard-comment",
        authorId: "reviewer-1",
        authorName: "张伟 Zhang Wei",
        body: "仅用于验证复制边界 Clipboard boundary.",
        createdAt: "2026-07-12T05:00:00.000Z",
        status: "open",
        resolvedAt: null,
        replies: []
      }]
    };
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "clipboard-source", paragraphStyle: "normal" },
        content: [{
          type: "text",
          text: sourceText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", color: "#1f5f99" } },
            { type: "commentAnchor", attrs: { threadId: "clipboard-comment" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "clipboard-target", paragraphStyle: "normal" },
        content: [{ type: "text", text: targetText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    expect(buttonByExactText(container, "Copy").disabled).toBe(false);
    expect(buttonByExactText(container, "Cut").disabled).toBe(false);
    act(() => buttonByExactText(container, "Copy").click());
    await flushPromises();
    expect(buttonByExactText(container, "Paste").disabled).toBe(false);

    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Paste").click());
    await flushPromises();
    let target = container.querySelector('[data-node-id="clipboard-target"]') as HTMLElement;
    const expectedAfterCopy = `${sourceText}${targetText.slice(replaceText.length)}`;
    expect(target.textContent).toBe(expectedAfterCopy);
    expect(target.querySelector("strong")?.textContent).toBe(sourceText);
    expect(target.querySelector('[data-notepad-comment-anchor]')).toBeNull();

    act(() => setInputValue(findInput, removableText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Cut").click());
    await flushPromises();
    target = container.querySelector('[data-node-id="clipboard-target"]') as HTMLElement;
    expect((target.textContent?.split(removableText).length ?? 1) - 1).toBe(2);
    act(() => buttonByExactText(container, "Paste").click());
    await flushPromises();
    target = container.querySelector('[data-node-id="clipboard-target"]') as HTMLElement;
    expect(target.textContent).toBe(expectedAfterCopy);
    expect((target.textContent?.split(removableText).length ?? 1) - 1).toBe(3);
  });

  it("pastes formatted or unformatted text through the Word Paste Special shortcut", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "Governed bilingual source formatting";
    const replaceText = "Replace this target";
    const remainder = " Core clipboard editing keeps Chinese-English text, stable paragraph identities, destination formatting, and undo history intact. ".repeat(4);
    expect(remainder.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "paste-special-source", paragraphStyle: "normal" },
        content: [{ type: "text", text: sourceText, marks: [{ type: "bold" }, { type: "textStyle", attrs: { color: "#1f5f99" } }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "paste-special-target", paragraphStyle: "normal" },
        content: [{ type: "text", text: `${replaceText}${remainder}`, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Copy").click());
    await flushPromises();
    expect(systemClipboard.text).toBe(sourceText);

    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const plainShortcut = dispatchEditorShortcut(editor, "v", false, true);
    expect(plainShortcut.defaultPrevented).toBe(true);
    let dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.querySelector("h2")?.textContent).toBe("Paste Special");
    act(() => setSelectValue(dialog.querySelector('[aria-label="Paste as"]') as HTMLSelectElement, "plain"));
    act(() => buttonByExactText(dialog, "Paste").click());
    await flushPromises();

    let target = container.querySelector('[data-node-id="paste-special-target"]') as HTMLElement;
    expect(target.textContent).toBe(`${sourceText}${remainder}`);
    expect(target.querySelector("strong")).toBeNull();
    expect(target.querySelector('[data-notepad-text-color]')).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    target = container.querySelector('[data-node-id="paste-special-target"]') as HTMLElement;
    expect(target.textContent).toBe(`${replaceText}${remainder}`);

    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const formattedShortcut = dispatchEditorShortcut(editor, "v", false, true);
    expect(formattedShortcut.defaultPrevented).toBe(true);
    dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect((dialog.querySelector('[aria-label="Paste as"]') as HTMLSelectElement).value).toBe("formatted");
    act(() => buttonByExactText(dialog, "Paste").click());
    await flushPromises();

    target = container.querySelector('[data-node-id="paste-special-target"]') as HTMLElement;
    expect(target.textContent).toBe(`${sourceText}${remainder}`);
    expect(target.querySelector("strong")?.textContent).toBe(sourceText);
    expect(target.querySelector('[data-notepad-text-color="#1f5f99"]')?.textContent).toBe(sourceText);
    expect(target.querySelector('[data-notepad-comment-anchor]')).toBeNull();
  });

  it("prefers a changed external clipboard over a stale internal rich snapshot", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "内部加粗文本 Internal rich clipboard";
    const replaceText = "替换此处 Replace here";
    const untouchedText = "保留此处 Keep this authored text";
    const externalText = [
      "外部剪贴板第一段 External clipboard paragraph one，包含中文、English、数字 2026 和常用标点。".repeat(3),
      "外部剪贴板第二段 Paragraph two remains plain and follows the current system clipboard authority。".repeat(3)
    ].join("\n");
    expect(externalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "external-clipboard-source", paragraphStyle: "normal" },
        content: [{ type: "text", text: sourceText, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "external-clipboard-target", paragraphStyle: "normal" },
        content: [{ type: "text", text: `${replaceText} ${untouchedText}`, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Copy").click());
    await flushPromises();
    expect(systemClipboard.text).toBe(sourceText);

    systemClipboard.text = externalText;
    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => buttonByExactText(container, "Paste").click());
    await flushPromises();

    const editor = container.querySelector(".ProseMirror") as HTMLElement;
    expect(editor.textContent).toContain(externalText.replace("\n", ""));
    expect(editor.textContent).toContain(untouchedText);
    expect(editor.textContent?.split(sourceText)).toHaveLength(2);
    expect(editor.querySelector("strong")?.textContent).toBe(sourceText);

    act(() => setInputValue(findInput, untouchedText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    systemClipboard.read.mockRejectedValueOnce(new DOMException("Clipboard read denied", "NotAllowedError"));
    systemClipboard.readText.mockRejectedValueOnce(new DOMException("Clipboard read denied", "NotAllowedError"));
    act(() => buttonByExactText(container, "Paste").click());
    await flushPromises();
    expect(editor.textContent).toContain(untouchedText);
  });

  it("pastes governed external rich text by default and keeps Paste Special plain", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const replaceText = "Replace this external clipboard target";
    const remainder = " Core Word-style editing must preserve authored Chinese-English content, stable identities, safe links and one-step undo while external presentation is admitted through a bounded contract. ".repeat(3);
    expect(remainder.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "external-rich-web-target", paragraphStyle: "normal" },
      content: [{ type: "text", text: `${replaceText}${remainder}`, marks: [{ type: "italic" }] }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const plainText = "External bold and italic paragraph.\nSecond governed line and unsafe link.";
    systemClipboard.text = plainText;
    systemClipboard.html = [
      '<p><strong>External bold</strong> and <em>italic</em> ',
      '<span style="font-family: Arial; font-size: 14pt; color: #c23030">paragraph</span>.</p>',
      '<p><a href="https://example.com/policy" target="_blank">Second governed line</a> and ',
      '<a href="javascript:alert(1)">unsafe link</a>.<img src="invalid" onerror="alert(1)">',
      '<script>alert("clipboard")</script></p>'
    ].join("");
    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const editor = container.querySelector(".ProseMirror") as HTMLElement;
    const originalText = editor.textContent;
    act(() => buttonByExactText(container, "Paste").click());
    await flushPromises();

    expect(editor.textContent).toContain("External bold and italic paragraph.");
    expect(editor.textContent).toContain("Second governed line and unsafe link.");
    expect(Array.from(editor.querySelectorAll("strong")).some((node) => node.textContent === "External bold")).toBe(true);
    expect(Array.from(editor.querySelectorAll("em")).some((node) => node.textContent === "italic")).toBe(true);
    const styled = Array.from(editor.querySelectorAll('[data-notepad-text-style="true"]'))
      .find((node) => node.textContent === "paragraph") as HTMLElement | undefined;
    expect(styled?.getAttribute("data-notepad-font-family")).toBe("arial");
    expect(styled?.getAttribute("data-notepad-font-size-pt")).toBe("14");
    expect(styled?.hasAttribute("data-notepad-text-color")).toBe(true);
    expect(editor.querySelector('a[href="https://example.com/policy"]')?.textContent).toBe("Second governed line");
    expect(editor.querySelector('a[href^="javascript"], img, script')).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(editor.textContent).toBe(originalText);

    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const pasteSpecial = dispatchEditorShortcut(editor, "v", false, true);
    expect(pasteSpecial.defaultPrevented).toBe(true);
    const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    act(() => setSelectValue(dialog.querySelector('[aria-label="Paste as"]') as HTMLSelectElement, "plain"));
    act(() => buttonByExactText(dialog, "Paste").click());
    await flushPromises();

    expect(editor.textContent).toContain("External bold and italic paragraph.");
    expect(Array.from(editor.querySelectorAll("strong")).some((node) => node.textContent === "External bold")).toBe(false);
    expect(Array.from(editor.querySelectorAll('[data-notepad-text-style="true"]'))
      .some((node) => node.textContent === "paragraph")).toBe(false);
    expect(editor.querySelector('a[href="https://example.com/policy"]')).toBeNull();
  });

  it("routes Ctrl+C, Ctrl+X and Ctrl+V through the governed clipboard boundary", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const sourceText = "键盘复制 Keyboard rich copy";
    const replaceText = "键盘粘贴目标 Keyboard paste target";
    const remainderText = "保留正文 authored remainder。".repeat(18);
    const targetText = `${replaceText}${remainderText}`;
    const externalText = [
      "外部纯文本第一段 External plain paragraph one 2026。".repeat(4),
      "外部纯文本第二段 External plain paragraph two remains governed。".repeat(4)
    ].join("\n");
    expect(targetText.length).toBeGreaterThanOrEqual(300);
    expect(externalText.length).toBeGreaterThanOrEqual(300);
    content.document.attrs = {
      citationSources: [],
      trackedChanges: [],
      commentThreads: [{
        threadId: "keyboard-clipboard-comment",
        authorId: "reviewer-1",
        authorName: "张伟 Zhang Wei",
        body: "键盘剪贴板边界 Keyboard clipboard boundary.",
        createdAt: "2026-07-14T01:00:00.000Z",
        status: "open",
        resolvedAt: null,
        replies: []
      }]
    };
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "keyboard-clipboard-source", paragraphStyle: "normal" },
        content: [{
          type: "text",
          text: sourceText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { color: "#1f5f99" } },
            { type: "commentAnchor", attrs: { threadId: "keyboard-clipboard-comment" } }
          ]
        }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "keyboard-clipboard-target", paragraphStyle: "normal" },
        content: [{ type: "text", text: targetText, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    const editor = container.querySelector(".ProseMirror") as HTMLElement;
    const originalText = editor.textContent;
    act(() => setInputValue(findInput, sourceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    let clipboard = dispatchEditorClipboard(editor, "copy");
    await flushPromises();
    expect(clipboard.defaultPrevented).toBe(true);
    expect(clipboard.data.get("text/plain")).toBe(sourceText);
    expect(clipboard.data.has("text/html")).toBe(false);

    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    clipboard = dispatchEditorClipboard(
      editor,
      "paste",
      sourceText
    );
    await flushPromises();
    let target = container.querySelector('[data-node-id="keyboard-clipboard-target"]') as HTMLElement;
    expect(clipboard.defaultPrevented).toBe(true);
    expect(target.textContent).toBe(`${sourceText}${remainderText}`);
    expect(target.querySelector("strong")?.textContent).toBe(sourceText);
    expect(target.querySelector("img, [data-notepad-comment-anchor]")).toBeNull();

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    target = container.querySelector('[data-node-id="keyboard-clipboard-target"]') as HTMLElement;
    expect(target.textContent).toBe(targetText);

    act(() => setInputValue(findInput, replaceText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    clipboard = dispatchEditorClipboard(
      editor,
      "paste",
      externalText,
      '<img src="invalid" onerror="alert(1)"><h1>External HTML must not enter</h1>'
    );
    await flushPromises();
    expect(clipboard.defaultPrevented).toBe(true);
    expect(editor.textContent).toContain(externalText.replace("\n", ""));
    expect(editor.querySelector("img")).toBeNull();
    expect(editor.querySelectorAll("strong")).toHaveLength(1);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(editor.textContent).toBe(originalText);

    const cutText = "保留正文 authored remainder。";
    act(() => setInputValue(findInput, cutText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    clipboard = dispatchEditorClipboard(editor, "cut");
    await flushPromises();
    target = container.querySelector('[data-node-id="keyboard-clipboard-target"]') as HTMLElement;
    expect(clipboard.defaultPrevented).toBe(true);
    expect(clipboard.data.get("text/plain")).toBe(cutText);
    expect((target.textContent?.split(cutText).length ?? 1) - 1).toBe(17);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(editor.textContent).toBe(originalText);
  });

  it("clears every direct text format, preserves semantics and selects the whole bilingual document", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const segments = [
      "中文加粗 Bold governance text 2026；",
      "斜体链接 Italic linked guidance；",
      "下划线审阅 Underlined review context；",
      "删除线 Strike presentation；",
      "高亮文本 Highlighted bilingual content；",
      "代码与字体 Code and governed typography。"
    ].map((segment) => segment.repeat(3));
    const originalText = segments.join("");
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.attrs = {
      citationSources: [],
      trackedChanges: [],
      commentThreads: [{
        threadId: "clear-format-comment",
        authorId: "reviewer-1",
        authorName: "张伟 Zhang Wei",
        body: "语义标记必须保留。Keep the semantic anchor.",
        createdAt: "2026-07-12T06:00:00.000Z",
        status: "open",
        resolvedAt: null,
        replies: []
      }]
    };
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "clear-all-direct-formatting", paragraphStyle: "normal" },
      content: [
        { type: "text", text: segments[0], marks: [{ type: "bold" }, { type: "commentAnchor", attrs: { threadId: "clear-format-comment" } }] },
        { type: "text", text: segments[1], marks: [{ type: "italic" }, { type: "link", attrs: { href: "https://example.com/policy" } }] },
        { type: "text", text: segments[2], marks: [{ type: "underline", attrs: { underlineStyle: "double", underlineColor: "#1f5f99" } }] },
        { type: "text", text: segments[3], marks: [{ type: "strike", attrs: { strikeStyle: "double", strikeColor: "#c23030" } }] },
        { type: "text", text: segments[4], marks: [{ type: "highlight", attrs: { color: "#fff2a8" } }] },
        { type: "text", text: segments[5], marks: [{ type: "code" }, { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#287a45" } }] }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Select all").click());
    const clearFormatting = container.querySelector('[aria-label="Clear all formatting"]') as HTMLButtonElement;
    expect(clearFormatting.disabled).toBe(false);
    act(() => clearFormatting.click());
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="clear-all-direct-formatting"]') as HTMLElement;
    expect(paragraph.textContent).toBe(originalText);
    expect(paragraph.querySelector("strong, em, code, mark")).toBeNull();
    expect(paragraph.querySelector("[data-notepad-underline-style], [data-notepad-strike-style], [data-notepad-font-family]")).toBeNull();
    expect(paragraph.querySelector('[data-notepad-comment-anchor="clear-format-comment"]')).toBeTruthy();
    expect(paragraph.querySelector('a[href="https://example.com/policy"]')).toBeTruthy();
    expect(clearFormatting.disabled).toBe(true);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.querySelector("strong, em, code, mark")).toBeTruthy();
    act(() => buttonByExactText(container, "Select all").click());
    const clearShortcut = dispatchEditorShortcut(container.querySelector(".notepad-prosemirror") as HTMLElement, " ");
    await flushPromises();
    expect(clearShortcut.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(originalText);
    expect(paragraph.querySelector("strong, em, code, mark")).toBeNull();
    expect(paragraph.querySelector('[data-notepad-comment-anchor="clear-format-comment"]')).toBeTruthy();
    expect(paragraph.querySelector('a[href="https://example.com/policy"]')).toBeTruthy();

    expect(buttonByExactText(container, "Copy").disabled).toBe(false);
    expect(buttonByExactText(container, "Cut").disabled).toBe(false);
  });

  it("clears direct character and paragraph formatting together through one Word ribbon transaction", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bodyText = "清除所有格式应同时处理直接字符与段落排版，并保留命名正文样式、批注语义和原始文字。".repeat(6);
    const headingText = "Governed heading formatting must retain its link, semantic heading identity, and authored English text. ".repeat(4);
    const originalText = bodyText + headingText;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.attrs = {
      citationSources: [],
      trackedChanges: [],
      commentThreads: [{
        threadId: "clear-all-formatting-comment",
        authorId: "reviewer-2",
        authorName: "李明 Li Ming",
        body: "保留语义批注。Keep the semantic comment.",
        createdAt: "2026-07-12T07:00:00.000Z",
        status: "open",
        resolvedAt: null,
        replies: []
      }]
    };
    content.document.content = [
      {
        type: "paragraph",
        attrs: {
          nodeId: "clear-all-formatting-body",
          paragraphStyle: "bodyFirstLine",
          textAlign: "center",
          lineSpacing: 2,
          spaceBeforePt: 12,
          spaceAfterPt: 18,
          leftIndentMm: 25,
          paragraphBackgroundColor: "#fff3cd",
          paragraphBorderStyle: "solid",
          paragraphBorderColor: "#1f5f99",
          paragraphBorderWidthPt: 1.5,
          paragraphPaddingPt: 8,
          keepLinesTogether: true,
          keepWithNext: true,
          widowOrphanControl: false,
          pageBreakBefore: true
        },
        content: [{
          type: "text",
          text: bodyText,
          marks: [
            { type: "bold" },
            { type: "textStyle", attrs: { fontFamily: "microsoftYaHei", fontSizePt: 14, color: "#287a45" } },
            { type: "commentAnchor", attrs: { threadId: "clear-all-formatting-comment" } }
          ]
        }]
      },
      {
        type: "heading",
        attrs: {
          nodeId: "clear-all-formatting-heading",
          level: 2,
          paragraphStyle: "heading2",
          textAlign: "right",
          spaceAfterPt: 24,
          keepLinesTogether: false,
          keepWithNext: false,
          widowOrphanControl: false,
          pageBreakBefore: true
        },
        content: [{
          type: "text",
          text: headingText,
          marks: [
            { type: "italic" },
            { type: "underline", attrs: { underlineStyle: "double", underlineColor: "#c23030" } },
            { type: "link", attrs: { href: "https://example.com/clear-all-formatting" } }
          ]
        }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const clearFormatting = container.querySelector('[aria-label="Clear all formatting"]') as HTMLButtonElement;
    expect(clearFormatting.disabled).toBe(false);
    act(() => clearFormatting.click());
    await flushPromises();

    const body = container.querySelector('[data-node-id="clear-all-formatting-body"]') as HTMLElement;
    const heading = container.querySelector('[data-node-id="clear-all-formatting-heading"]') as HTMLElement;
    expect(body.getAttribute("data-notepad-paragraph-style")).toBe("bodyFirstLine");
    expect(heading.tagName).toBe("H2");
    expect(heading.getAttribute("data-notepad-paragraph-style")).toBe("heading2");
    expect(body.style.textAlign).toBe("");
    expect(heading.style.textAlign).toBe("");
    expect(body.getAttribute("data-notepad-line-spacing")).toBeNull();
    expect(body.getAttribute("data-notepad-left-indent-mm")).toBeNull();
    expect(body.getAttribute("data-notepad-paragraph-background")).toBeNull();
    expect(body.getAttribute("data-notepad-paragraph-border-style")).toBeNull();
    expect(body.getAttribute("data-notepad-page-break-before")).toBe("false");
    expect(heading.getAttribute("data-notepad-keep-with-next")).toBe("true");
    expect(body.querySelector("strong, [data-notepad-font-family]")).toBeNull();
    expect(heading.querySelector("em, [data-notepad-underline-style]")).toBeNull();
    expect(body.querySelector('[data-notepad-comment-anchor="clear-all-formatting-comment"]')?.textContent).toBe(bodyText);
    expect(heading.querySelector('a[href="https://example.com/clear-all-formatting"]')?.textContent).toBe(headingText);
    expect((container.querySelector(".notepad-prosemirror") as HTMLElement).textContent).toBe(originalText);
    expect(clearFormatting.disabled).toBe(true);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect((container.querySelector('[data-node-id="clear-all-formatting-body"]') as HTMLElement).style.textAlign).toBe("center");
    expect(container.querySelector('[data-node-id="clear-all-formatting-body"]')?.getAttribute("data-notepad-line-spacing")).toBe("2");
    expect(container.querySelector('[data-node-id="clear-all-formatting-body"]')?.getAttribute("data-notepad-paragraph-background")).toBe("#fff3cd");
    expect(container.querySelector('[data-node-id="clear-all-formatting-body"] strong')?.textContent).toBe(bodyText);
    expect(container.querySelector('[data-node-id="clear-all-formatting-heading"] em')?.textContent).toBe(headingText);
    expect(container.querySelector('[data-node-id="clear-all-formatting-heading"] [data-notepad-underline-style="double"]')?.getAttribute("data-notepad-underline-color")).toBe("#c23030");
    expect((container.querySelector(".notepad-prosemirror") as HTMLElement).textContent).toBe(originalText);
  });

  it("sorts selected bilingual paragraphs through the Word-style dialog while preserving node identity", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const longMixedText = "客户支持团队 Customer Support Team 负责统一受理产品咨询、退款申请与账户安全事件，并在每个 case 中记录 customer impact、复现步骤、期望结果和实际结果。This operating policy keeps every response clear, traceable and auditable across regions. 当请求涉及个人信息或商业机密时，只收集解决问题所必需的数据，并遵循 least-privilege principle。服务窗口为工作日 09:00–18:00 China Standard Time；紧急安全事件支持 24/7 escalation。审核人员应核对订单状态、产品使用情况与合同约定；材料不完整时一次性说明缺失信息，避免反复补交。我们建议回复先 acknowledge customer frustration，再说明 next steps、owner 与预计完成时间，确保中文和 English terminology 在真实排版中都能被验证。";
    expect(longMixedText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "sort-zhejiang", paragraphStyle: "normal" },
        content: [{ type: "text", text: `浙江方案 Zhejiang plan。${longMixedText}`, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "sort-alpha", paragraphStyle: "normal" },
        content: [{ type: "text", text: "Alpha 基础方案，保留 paragraph identity。" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "sort-beta", paragraphStyle: "normal" },
        content: [{ type: "text", text: "Beta 进阶方案，验证 bilingual content 排序。" }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const sortButton = container.querySelector('[aria-label="Sort"]') as HTMLButtonElement;
    expect(sortButton.disabled).toBe(true);
    act(() => buttonByExactText(container, "Select all").click());
    expect(sortButton.disabled).toBe(false);
    act(() => sortButton.click());

    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Sort Text");
    act(() => buttonByExactText(container, "Descending (Z to A)").click());
    act(() => buttonByExactText(container, "OK").click());
    await flushPromises();

    const paragraphs = Array.from(container.querySelectorAll('.notepad-prosemirror > p[data-node-id^="sort-"]'));
    expect(paragraphs.map((paragraph) => paragraph.getAttribute("data-node-id"))).toEqual([
      "sort-beta",
      "sort-alpha",
      "sort-zhejiang"
    ]);
    expect(paragraphs[2]?.querySelector("strong")?.textContent).toContain("浙江方案 Zhejiang plan");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("inserts and formats a governed table through the ribbon", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Insert").click());
    act(() => buttonByExactText(container, "Table").click());
    expect(buttonByExactText(container, "Table Tools").disabled).toBe(false);
    act(() => buttonByExactText(container, "Table Tools").click());
    expect(container.querySelector(".notepad-toolbar--insert.has-insert-table-tools")).toBeTruthy();

    const tableStyle = container.querySelector('[aria-label="Table style"]') as HTMLSelectElement;
    const tableLayout = container.querySelector('[aria-label="Table layout"]') as HTMLSelectElement;
    const tableWidth = container.querySelector('[aria-label="Table width"]') as HTMLSelectElement;
    const tableAlignment = container.querySelector('[aria-label="Table alignment"]') as HTMLSelectElement;
    const tableLeftIndent = container.querySelector('[aria-label="Table left indent"]') as HTMLSelectElement;
    const tableCellSpacing = container.querySelector('[aria-label="Space between cells"]') as HTMLSelectElement;
    const cellFill = container.querySelector('[aria-label="Cell fill"]') as HTMLSelectElement;
    const cellTextDirection = container.querySelector('[aria-label="Cell text direction"]') as HTMLSelectElement;
    const cellHorizontalAlign = container.querySelector('[aria-label="Cell horizontal alignment"]') as HTMLSelectElement;
    const cellBorderStyle = container.querySelector('[aria-label="Cell border style"]') as HTMLSelectElement;
    const cellBorderColor = container.querySelector('[aria-label="Cell border color"]') as HTMLSelectElement;
    const cellBorderWidth = container.querySelector('[aria-label="Cell border width"]') as HTMLSelectElement;
    const cellBorderSides = container.querySelector('[aria-label="Cell border sides"]') as HTMLSelectElement;
    expect(tableStyle.disabled).toBe(false);
    expect(tableLayout.disabled).toBe(false);
    expect(tableWidth.disabled).toBe(false);
    expect(tableAlignment.disabled).toBe(false);
    expect(tableLeftIndent.disabled).toBe(false);
    expect(tableCellSpacing.disabled).toBe(false);
    expect(cellFill.disabled).toBe(false);
    expect(cellTextDirection.disabled).toBe(false);
    expect(cellHorizontalAlign.disabled).toBe(false);
    expect(cellBorderStyle.disabled).toBe(false);
    expect(cellBorderColor.disabled).toBe(true);
    expect(cellBorderWidth.disabled).toBe(true);
    expect(cellBorderSides.disabled).toBe(true);
    expect(buttonByExactText(container, "Merge cells").disabled).toBe(true);
    expect(buttonByExactText(container, "Split cell").disabled).toBe(true);
    act(() => buttonByExactText(container, "Repeat header rows").click());
    act(() => buttonByExactText(container, "Keep row together").click());
    act(() => buttonByExactText(container, "Wrap cell text").click());
    expect(container.querySelector("table")?.getAttribute("data-notepad-repeat-header-rows")).toBe("false");
    expect(container.querySelector("table")?.getAttribute("data-notepad-allow-row-break")).toBe("false");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-wrap-text")).toBe("false");

    const initialRows = container.querySelectorAll("table tr").length;
    const initialColumns = container.querySelectorAll("table tr:first-child > th, table tr:first-child > td").length;
    act(() => buttonByExactText(container, "Row below").click());
    expect(container.querySelectorAll("table tr").length).toBe(initialRows + 1);
    act(() => buttonByExactText(container, "Column right").click());
    expect(container.querySelectorAll("table tr:first-child > th, table tr:first-child > td").length)
      .toBe(initialColumns + 1);

    act(() => {
      tableStyle.value = "headerAccent";
      tableStyle.dispatchEvent(new Event("change", { bubbles: true }));
      tableLayout.value = "auto";
      tableLayout.dispatchEvent(new Event("change", { bubbles: true }));
      tableWidth.value = "90";
      tableWidth.dispatchEvent(new Event("change", { bubbles: true }));
      tableLeftIndent.value = "15";
      tableLeftIndent.dispatchEvent(new Event("change", { bubbles: true }));
      tableAlignment.value = "center";
      tableAlignment.dispatchEvent(new Event("change", { bubbles: true }));
      tableCellSpacing.value = "4";
      tableCellSpacing.dispatchEvent(new Event("change", { bubbles: true }));
      cellFill.value = "#d9ecff";
      cellFill.dispatchEvent(new Event("change", { bubbles: true }));
      cellTextDirection.value = "verticalLr";
      cellTextDirection.dispatchEvent(new Event("change", { bubbles: true }));
      cellHorizontalAlign.value = "center";
      cellHorizontalAlign.dispatchEvent(new Event("change", { bubbles: true }));
      cellBorderStyle.value = "double";
      cellBorderStyle.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();

    act(() => {
      cellBorderColor.value = "#b83232";
      cellBorderColor.dispatchEvent(new Event("change", { bubbles: true }));
      cellBorderWidth.value = "2";
      cellBorderWidth.dispatchEvent(new Event("change", { bubbles: true }));
      cellBorderSides.value = "bottom";
      cellBorderSides.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();

    const table = container.querySelector("table");
    expect(table?.getAttribute("data-notepad-table-style")).toBe("headerAccent");
    expect(table?.getAttribute("data-notepad-table-layout")).toBe("auto");
    expect(table?.getAttribute("data-notepad-table-width-pct")).toBe("90");
    expect(table?.getAttribute("data-notepad-table-alignment")).toBe("center");
    expect(table?.getAttribute("data-notepad-table-left-indent-mm")).toBe("15");
    expect(table?.getAttribute("data-notepad-table-cell-spacing-pt")).toBe("4");
    expect(table?.getAttribute("data-notepad-repeat-header-rows")).toBe("false");
    expect(table?.getAttribute("data-notepad-allow-row-break")).toBe("false");
    expect((table as HTMLElement).style.width).toBe("90%");
    expect((table as HTMLElement).style.marginLeft).toBe("auto");
    expect((table as HTMLElement).style.marginRight).toBe("auto");
    expect((table as HTMLElement).style.borderCollapse).toBe("separate");
    expect((table as HTMLElement).style.borderSpacing).toBe("4pt");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-background-color")).toBe("#d9ecff");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-text-direction")).toBe("verticalLr");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-horizontal-align")).toBe("center");
    expect((container.querySelector("th") as HTMLElement).style.textAlign).toBe("center");
    expect((container.querySelector("th") as HTMLElement).style.writingMode).toBe("vertical-lr");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-border-style")).toBe("double");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-border-color")).toBe("#b83232");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-border-width-pt")).toBe("2");
    expect(container.querySelector("th")?.getAttribute("data-notepad-cell-border-sides")).toBe("bottom");
    expect((container.querySelector("th") as HTMLElement).style.borderBottomStyle).toBe("double");
    expect((container.querySelector("th") as HTMLElement).style.borderTopStyle).toBe("none");
  });

  it("finds, replaces and navigates mixed-language long-form content", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const findShortcut = dispatchEditorShortcut(editor, "f");
    await flushPromises();
    expect(findShortcut.defaultPrevented).toBe(true);

    expect(container.querySelector('[aria-label="Navigation pane"]')).toBeTruthy();
    expect(buttonByExactText(container, "Company Support Policy")).toBeTruthy();
    expect(buttonByExactText(container, "服务范围 Service scope")).toBeTruthy();

    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    expect(document.activeElement).toBe(findInput);
    act(() => {
      setInputValue(findInput, "least-privilege principle");
    });
    await flushPromises();
    expect(container.textContent).toContain("1 results");
    expect((container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).disabled).toBe(false);

    const replaceShortcut = dispatchEditorShortcut(editor, "h");
    await flushPromises();
    expect(replaceShortcut.defaultPrevented).toBe(true);
    const replaceInput = container.querySelector('[aria-label="Replacement text"]') as HTMLInputElement;
    expect(document.activeElement).toBe(replaceInput);
    act(() => {
      setInputValue(replaceInput, "最小权限原则 least privilege");
    });
    const navigationPane = container.querySelector('[aria-label="Navigation pane"]') as HTMLElement;
    act(() => buttonByExactText(navigationPane, "Replace").click());
    await flushPromises();

    const documentText = container.querySelector(".notepad-prosemirror")?.textContent ?? "";
    expect(documentText).toContain("最小权限原则 least privilege");
    expect(documentText).not.toContain("least-privilege principle");
    expect(container.textContent).toContain("0 results");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    const restoredText = container.querySelector(".notepad-prosemirror")?.textContent ?? "";
    expect(restoredText).toContain("least-privilege principle");
    expect(restoredText).not.toContain("least privilege");
    expect(container.textContent).toContain("1 results");
  });

  it("replaces successive Word search results with Enter and returns to the document with Escape", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const target = "approval checkpoint";
    const replacement = "审批节点 review gate";
    const source = (
      `核心编辑必须让 ${target} 在中英长文中连续替换，并在每次修改后自动定位下一处；`
      + "the editor must preserve surrounding punctuation, paragraph identity, undo history, and collaboration positions. "
    ).repeat(3);
    expect(source.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "successive-find-replace" },
      content: [{ type: "text", text: source }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => dispatchEditorShortcut(editor, "h"));
    await flushPromises();
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    const replaceInput = container.querySelector('[aria-label="Replacement text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, target));
    await flushPromises();
    expect(container.textContent).toContain("3 results");

    act(() => setInputValue(replaceInput, target));
    const noOpReplace = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => replaceInput.dispatchEvent(noOpReplace));
    await flushPromises();
    expect(noOpReplace.defaultPrevented).toBe(true);
    expect((container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).disabled).toBe(true);
    expect(container.textContent).toContain("3 results");
    act(() => setInputValue(replaceInput, replacement));

    const findNext = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => findInput.dispatchEvent(findNext));
    await flushPromises();
    expect(findNext.defaultPrevented).toBe(true);
    const findPrevious = new KeyboardEvent("keydown", {
      key: "Enter", shiftKey: true, bubbles: true, cancelable: true
    });
    act(() => findInput.dispatchEvent(findPrevious));
    await flushPromises();
    expect(findPrevious.defaultPrevented).toBe(true);

    const replaceAndNext = async () => {
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      act(() => replaceInput.dispatchEvent(event));
      await flushPromises();
      expect(event.defaultPrevented).toBe(true);
    };
    await replaceAndNext();
    expect(container.textContent).toContain("2 results");
    let documentText = container.querySelector('[data-node-id="successive-find-replace"]')?.textContent ?? "";
    expect(documentText.split(replacement)).toHaveLength(2);
    await replaceAndNext();
    expect(container.textContent).toContain("1 results");
    documentText = container.querySelector('[data-node-id="successive-find-replace"]')?.textContent ?? "";
    expect(documentText.split(replacement)).toHaveLength(3);

    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => replaceInput.dispatchEvent(escape));
    await flushPromises();
    expect(escape.defaultPrevented).toBe(true);
    expect(container.querySelector('[aria-label="Navigation pane"]')).toBeNull();
    expect(document.activeElement).toBe(editor);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    documentText = container.querySelector('[data-node-id="successive-find-replace"]')?.textContent ?? "";
    expect(documentText.split(target)).toHaveLength(4);
    expect(documentText).not.toContain(replacement);
  });

  it("inserts, validates, edits and removes a governed hyperlink in 300-character mixed text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const linkText = "治理证据 Governance evidence";
    const bilingual = `${linkText} 应当连接到受审计的企业政策页面，同时保留中文、English terminology、数字 2026 和协作位置。The governed link editor must reject unsafe protocols, preserve source text, and support explicit new-window semantics. `.repeat(3);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "governed-hyperlink-report" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, linkText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    const linkShortcut = dispatchEditorShortcut(container.querySelector(".notepad-prosemirror") as HTMLElement, "k");
    await flushPromises();
    expect(linkShortcut.defaultPrevented).toBe(true);

    const urlInput = container.querySelector('[aria-label="Link URL"]') as HTMLInputElement;
    const titleInput = container.querySelector('[aria-label="ScreenTip"]') as HTMLInputElement;
    act(() => setInputValue(urlInput, "javascript:alert(1)"));
    act(() => buttonByExactText(container, "Apply link").click());
    expect(container.textContent).toContain("Enter an HTTP, HTTPS, mail, telephone, anchor or document-relative link.");

    act(() => setInputValue(urlInput, "https://example.com/governance/policy?year=2026"));
    act(() => setInputValue(titleInput, "治理证据 Governance evidence"));
    act(() => checkboxByLabel(container, "Open in a new window").click());
    act(() => buttonByExactText(container, "Apply link").click());
    await flushPromises();

    let anchor = container.querySelector('a[href="https://example.com/governance/policy?year=2026"]') as HTMLAnchorElement;
    expect(anchor.textContent).toBe(linkText);
    expect(anchor.target).toBe("_blank");
    expect(anchor.rel).toBe("noopener noreferrer");
    expect(anchor.title).toBe("治理证据 Governance evidence");
    expect(container.querySelector('[data-node-id="governed-hyperlink-report"]')?.textContent).toBe(bilingual);

    act(() => buttonByExactText(container, "Home").click());
    act(() => setInputValue(findInput, ""));
    act(() => setInputValue(findInput, linkText));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    await flushPromises();
    act(() => buttonByExactText(container, "Insert").click());
    act(() => buttonByExactText(container, "Link").click());
    expect((container.querySelector('[aria-label="Link URL"]') as HTMLInputElement).value)
      .toBe("https://example.com/governance/policy?year=2026");
    act(() => buttonByExactText(container, "Remove link").click());
    await flushPromises();

    anchor = container.querySelector('a[href="https://example.com/governance/policy?year=2026"]') as HTMLAnchorElement;
    expect(anchor).toBeNull();
    expect(container.querySelector('[data-node-id="governed-hyperlink-report"]')?.textContent).toBe(bilingual);
  });

  it("inserts and undoes a semantic page break with the Word Ctrl+Enter shortcut", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const texts = [
      "分页符前的中英正文 Before the page break remains unchanged。".repeat(6),
      "分页符后的正文 After the page break keeps its stable paragraph identity。".repeat(6)
    ];
    expect(texts.join("").length).toBeGreaterThanOrEqual(300);
    content.document.content = texts.map((text, index) => ({
      type: "paragraph",
      attrs: { nodeId: `word-page-break-${String(index + 1)}`, paragraphStyle: "normal" },
      content: [{ type: "text", text, marks: index === 0 ? [{ type: "bold" }] : [] }]
    }));
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const shortcut = dispatchEditorShortcut(editor, "Enter");
    await flushPromises();
    expect(shortcut.defaultPrevented).toBe(true);
    const pageBreaks = Array.from(container.querySelectorAll('.notepad-prosemirror [data-notepad-page-break="true"]'));
    expect(pageBreaks).toHaveLength(1);
    expect(pageBreaks[0]?.getAttribute("data-node-id")).toMatch(/^[0-9a-f-]{36}$/u);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toBe(texts.join(""));
    expect(container.querySelector('[data-node-id="word-page-break-1"] strong')).toBeTruthy();
    expect(container.querySelector('[data-node-id="word-page-break-2"]')?.textContent).toBe(texts[1]);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector('.notepad-prosemirror [data-notepad-page-break="true"]')).toBeNull();
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toBe(texts.join(""));
  });

  it("deletes and restores an adjacent semantic page break with the Word Delete key", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "分页符后的中英正文 After the page break keeps stable text, marks, and paragraph identity。".repeat(8);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "word-delete-before", paragraphStyle: "normal" } },
      { type: "pageBreak", attrs: { nodeId: "word-delete-page-break" } },
      {
        type: "paragraph",
        attrs: { nodeId: "word-delete-after", paragraphStyle: "normal" },
        content: [{ type: "text", text: bilingual, marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const deletion = new KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true, cancelable: true });
    act(() => editor.dispatchEvent(deletion));
    await flushPromises();
    expect(deletion.defaultPrevented).toBe(true);
    expect(container.querySelector('[data-node-id="word-delete-page-break"]')).toBeNull();
    expect(container.querySelector('[data-node-id="word-delete-after"] em')?.textContent).toBe(bilingual);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector('[data-node-id="word-delete-page-break"]')
      ?.getAttribute("data-notepad-page-break")).toBe("true");
    expect(container.querySelector('[data-node-id="word-delete-after"] em')?.textContent).toBe(bilingual);
  });

  it("opens authoritative bilingual word-count statistics from the status bar", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const statisticsButton = container.querySelector(".notepad-statusbar-statistics") as HTMLButtonElement;
    expect(statisticsButton).toBeTruthy();
    expect(statisticsButton.textContent).toMatch(/^\d+ words$/u);
    act(() => statisticsButton.click());

    const dialog = Array.from(container.querySelectorAll('[role="dialog"]'))
      .find((candidate) => candidate.textContent?.includes("Word Count"));
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain("CJK characters");
    expect(dialog?.textContent).toContain("Latin words");
    expect(dialog?.textContent).toContain("Characters (with spaces)");
    expect(dialog?.textContent).toContain("Estimated reading time");
    const values = Array.from(dialog?.querySelectorAll(".notepad-statistics-grid dd") ?? [])
      .map((node) => node.textContent ?? "");
    expect(values).toHaveLength(9);
    expect(Number(values[0])).toBeGreaterThan(0);
  });

  it("inserts and refreshes a semantic bilingual table of contents", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "References").click());
    expect(buttonByExactText(container, "Update contents").disabled).toBe(true);
    act(() => buttonByExactText(container, "Table of contents").click());
    await flushPromises();

    const toc = container.querySelector(".notepad-table-of-contents");
    expect(toc).toBeTruthy();
    expect(toc?.getAttribute("data-node-id")).toBeTruthy();
    expect(toc?.textContent).toContain("Contents");
    expect(toc?.textContent).toContain("服务范围 Service scope");
    expect(toc?.querySelectorAll("li")).toHaveLength(5);
    expect(toc?.querySelectorAll(".notepad-toc-page-number")).toHaveLength(5);
    expect(buttonByExactText(container, "Update contents").disabled).toBe(false);
    act(() => buttonByExactText(container, "Update contents").click());
    expect(container.querySelector(".notepad-table-of-contents")?.textContent)
      .toContain("升级规则 Escalation rules");
  });

  it("routes implemented References commands to the governed authoring panels", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "References").click());

    const insertFootnote = buttonByExactText(container, "Insert Footnote");
    const insertEndnote = buttonByExactText(container, "Insert Endnote");
    const insertCitation = buttonByExactText(container, "Insert Citation");
    const manageSources = buttonByExactText(container, "Manage Sources");
    const bibliography = buttonByExactText(container, "Bibliography");
    const insertCaption = buttonByExactText(container, "Insert Caption");
    const crossReference = buttonByExactText(container, "Cross-reference");
    expect(insertFootnote.disabled).toBe(false);
    expect(insertEndnote.disabled).toBe(false);
    expect(insertCitation.disabled).toBe(false);
    expect(manageSources.disabled).toBe(false);
    expect(insertCaption.disabled).toBe(false);
    expect(crossReference.disabled).toBe(false);
    expect(bibliography.disabled).toBe(true);
    expect(buttonByExactText(container, "Mark Entry").disabled).toBe(true);
    expect(buttonByExactText(container, "Insert Index").disabled).toBe(true);

    act(() => insertFootnote.click());
    await flushPromises();
    expect(container.querySelector(".notepad-navigation-pane")).toBeTruthy();
    expect(container.querySelector(".notepad-note-panel.is-ribbon-target")).toBeTruthy();
    expect((container.querySelector('[aria-label="Note type"]') as HTMLSelectElement).value).toBe("footnote");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Note text");

    act(() => insertEndnote.click());
    await flushPromises();
    expect((container.querySelector('[aria-label="Note type"]') as HTMLSelectElement).value).toBe("endnote");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Note text");

    act(() => insertCitation.click());
    await flushPromises();
    expect(container.querySelector(".notepad-citation-panel.is-ribbon-target")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Source title");
    act(() => manageSources.click());
    expect(container.querySelector(".notepad-citation-panel.is-ribbon-target")).toBeTruthy();

    act(() => insertCaption.click());
    await flushPromises();
    expect(container.querySelector(".notepad-caption-panel.is-ribbon-target")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Caption text");

    act(() => crossReference.click());
    await flushPromises();
    expect(container.querySelector(".notepad-reference-panel.is-ribbon-target")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Reference target");
  });

  it("routes Insert header, footer and page-number commands to the governed page regions", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Insert").click());

    const header = buttonByExactText(container, "Header");
    const footer = buttonByExactText(container, "Footer");
    const pageNumber = buttonByExactText(container, "Page Number");
    expect(header.disabled).toBe(false);
    expect(footer.disabled).toBe(false);
    expect(pageNumber.disabled).toBe(false);

    act(() => header.click());
    await flushPromises();
    expect(container.querySelector(".notepad-page-region.is-header.is-ribbon-target")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Document header");

    act(() => footer.click());
    await flushPromises();
    expect(container.querySelector(".notepad-page-region.is-footer.is-ribbon-target")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Document footer");

    act(() => pageNumber.click());
    await flushPromises();
    const activeFooter = container.querySelector(".notepad-page-region.is-footer.is-ribbon-target") as HTMLElement;
    expect(activeFooter).toBeTruthy();
    expect(activeFooter.querySelector('[data-notepad-page-field-action="pageNumber"]')).toBe(document.activeElement);

    act(() => buttonByExactText(container, "Home").click());
    expect(container.querySelector(".notepad-page-region.is-ribbon-target")).toBeNull();
  });

  it("edits governed page background, border and watermark from the Design ribbon", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const authoredText = container.querySelector(".notepad-prosemirror")?.textContent;
    act(() => buttonByExactText(container, "Design").click());

    const selectDesignValue = async (label: string, value: string) => {
      const element = container.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement;
      expect(element).toBeTruthy();
      act(() => {
        element.value = value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await flushPromises();
    };

    await selectDesignValue("Page background", "#f3f8ff");
    await selectDesignValue("Page border style", "double");
    await selectDesignValue("Page border color", "#d9822b");
    await selectDesignValue("Page border width", "2");
    await selectDesignValue("Page border inset", "15");

    const decoratedPage = container.querySelector(".notepad-page") as HTMLElement;
    expect(decoratedPage.getAttribute("data-page-background")).toBe("#f3f8ff");
    expect(decoratedPage.getAttribute("data-page-border-style")).toBe("double");
    expect(decoratedPage.style.backgroundColor).toBe("#f3f8ff");
    expect(decoratedPage.style.outline).toContain("double");
    expect(decoratedPage.style.outline).toContain("#d9822b");
    expect(decoratedPage.style.outlineOffset).toBe("-15mm");

    const watermarkInput = container.querySelector('[aria-label="Watermark text"]') as HTMLInputElement;
    act(() => setInputValue(watermarkInput, "CONFIDENTIAL 机密"));
    await flushPromises();
    expect((container.querySelector('[aria-label="Watermark text"]') as HTMLInputElement).value).toBe("CONFIDENTIAL 机密");
    await selectDesignValue("Watermark layout", "horizontal");
    await selectDesignValue("Watermark color", "#b83232");

    const watermarks = Array.from(container.querySelectorAll(".notepad-watermark")) as HTMLElement[];
    expect(watermarks.length).toBeGreaterThan(0);
    expect(watermarks.every((watermark) => watermark.textContent === "CONFIDENTIAL 机密")).toBe(true);
    expect(watermarks.every((watermark) => watermark.getAttribute("data-watermark-layout") === "horizontal")).toBe(true);
    expect(watermarks.every((watermark) => watermark.style.color === "#b83232")).toBe(true);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toBe(authoredText);

    act(() => buttonByExactText(container, "Remove watermark").click());
    await flushPromises();
    expect(container.querySelector(".notepad-watermark")).toBeNull();
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toBe(authoredText);
  });

  it("inserts a named bookmark and a resolved bilingual cross reference", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Find").click());
    const bookmarkInput = container.querySelector('[aria-label="Bookmark name"]') as HTMLInputElement;
    act(() => setInputValue(bookmarkInput, "关键结论_KeyDecision"));
    act(() => buttonByExactText(container, "Insert bookmark").click());
    await flushPromises();
    expect(container.querySelector('[data-notepad-bookmark="关键结论_KeyDecision"]')).toBeTruthy();

    const targetSelect = container.querySelector('[aria-label="Reference target"]') as HTMLSelectElement;
    const serviceTarget = Array.from(targetSelect.options)
      .find((option) => option.textContent === "服务范围 Service scope");
    expect(serviceTarget).toBeTruthy();
    act(() => {
      targetSelect.value = serviceTarget!.value;
      targetSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => buttonByExactText(container, "Insert reference").click());
    await flushPromises();

    const reference = container.querySelector(`[data-notepad-cross-reference="${serviceTarget!.value}"]`);
    expect(reference?.getAttribute("data-notepad-reference-status")).toBe("resolved");
    expect(reference?.textContent).toContain("服务范围 Service scope");
    expect(reference?.textContent).toContain("Page 1");
    expect(container.textContent).toContain("0 missing targets");
  });

  it("inserts independently numbered bilingual footnotes and endnotes", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Find").click());
    const noteText = container.querySelector('[aria-label="Note text"]') as HTMLTextAreaElement;
    act(() => setTextAreaValue(noteText, "依据董事会纪要。Source: Board minutes 2026."));
    act(() => buttonByExactText(container, "Insert note").click());
    await flushPromises();

    const footnote = container.querySelector('[data-notepad-note-kind="footnote"]');
    expect(footnote?.textContent).toBe("1");
    expect(container.querySelector(".notepad-page-footnotes")?.textContent)
      .toContain("依据董事会纪要。Source: Board minutes 2026.");

    const noteKind = container.querySelector('[aria-label="Note type"]') as HTMLSelectElement;
    act(() => {
      noteKind.value = "endnote";
      noteKind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => setTextAreaValue(noteText, "补充背景 Additional context: Governance Review."));
    act(() => buttonByExactText(container, "Insert note").click());
    await flushPromises();

    expect(container.querySelector('[data-notepad-note-kind="endnote"]')?.textContent).toBe("1");
    expect(container.querySelector(".notepad-note-collection.is-endnote")?.textContent)
      .toContain("补充背景 Additional context: Governance Review.");
  });

  it("inserts independently numbered bilingual figure and table captions", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Find").click());
    const captionText = container.querySelector('[aria-label="Caption text"]') as HTMLInputElement;
    act(() => setInputValue(captionText, "系统总体架构 System architecture"));
    act(() => buttonByExactText(container, "Insert caption").click());
    act(() => setInputValue(captionText, "审批流程 Approval workflow"));
    act(() => buttonByExactText(container, "Insert caption").click());

    const captionKind = container.querySelector('[aria-label="Caption type"]') as HTMLSelectElement;
    act(() => {
      captionKind.value = "table";
      captionKind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => setInputValue(captionText, "服务等级指标 Service-level metrics"));
    act(() => buttonByExactText(container, "Insert caption").click());
    await flushPromises();

    const figures = container.querySelectorAll('[data-notepad-caption="figure"]');
    const tables = container.querySelectorAll('[data-notepad-caption="table"]');
    expect(figures).toHaveLength(2);
    expect(figures[0]?.textContent).toContain("图 1 / Figure 1：系统总体架构 System architecture");
    expect(figures[1]?.textContent).toContain("图 2 / Figure 2：审批流程 Approval workflow");
    expect(tables).toHaveLength(1);
    expect(tables[0]?.textContent).toContain("表 1 / Table 1：服务等级指标 Service-level metrics");

    const targetSelect = container.querySelector('[aria-label="Reference target"]') as HTMLSelectElement;
    expect(Array.from(targetSelect.options).some((option) => (
      option.textContent === "图 2 / Figure 2：审批流程 Approval workflow"
    ))).toBe(true);

    expect(buttonByExactText(container, "Update indexes").disabled).toBe(true);
    act(() => {
      captionKind.value = "figure";
      captionKind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => buttonByExactText(container, "Insert caption index").click());
    act(() => {
      captionKind.value = "table";
      captionKind.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => buttonByExactText(container, "Insert caption index").click());
    await flushPromises();

    const figureIndex = container.querySelector('[data-notepad-caption-index="figure"]');
    const tableIndex = container.querySelector('[data-notepad-caption-index="table"]');
    expect(figureIndex?.querySelectorAll("li")).toHaveLength(2);
    expect(figureIndex?.textContent).toContain("List of Figures");
    expect(figureIndex?.textContent).toContain("图 2 / Figure 2：审批流程 Approval workflow");
    expect(tableIndex?.querySelectorAll("li")).toHaveLength(1);
    expect(tableIndex?.textContent).toContain("表 1 / Table 1：服务等级指标 Service-level metrics");
    expect(buttonByExactText(container, "Update indexes").disabled).toBe(false);
    act(() => buttonByExactText(container, "Update indexes").click());
  });

  it("adds a normalized source and inserts a bilingual citation and bibliography", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Find").click());

    act(() => setInputValue(container.querySelector('[aria-label="Source title"]') as HTMLInputElement, "平台治理年度评审 Platform Governance Review"));
    act(() => setInputValue(container.querySelector('[aria-label="Authors"]') as HTMLInputElement, "张伟 Zhang Wei; Alice Chen"));
    act(() => setInputValue(container.querySelector('[aria-label="Year"]') as HTMLInputElement, "2026"));
    act(() => buttonByExactText(container, "Add source").click());
    await flushPromises();

    const source = container.querySelector('[aria-label="Citation source"]') as HTMLSelectElement;
    expect(source.options).toHaveLength(1);
    expect(source.options[0]?.textContent).toBe("平台治理年度评审 Platform Governance Review");
    act(() => setInputValue(container.querySelector('[aria-label="Page or locator"]') as HTMLInputElement, "p. 18"));
    act(() => buttonByExactText(container, "Insert citation").click());
    act(() => buttonByExactText(container, "Insert bibliography").click());
    await flushPromises();

    expect(container.querySelector("[data-notepad-citation]")?.textContent)
      .toBe("(张伟 Zhang Wei & Alice Chen, 2026, p. 18)");
    const bibliography = container.querySelector(".notepad-bibliography");
    expect(bibliography?.textContent).toContain("References");
    expect(bibliography?.textContent).toContain("平台治理年度评审 Platform Governance Review");
    expect(container.textContent).toContain("0 missing sources");
  });

  it("reviews, replies to and resolves an anchored bilingual comment", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.attrs = {
      citationSources: [],
      commentThreads: [{
        threadId: "review-policy-1",
        authorId: "reviewer-1",
        authorName: "张伟 Zhang Wei",
        body: "请确认服务恢复目标。Please confirm the recovery objective.",
        createdAt: "2026-07-12T03:00:00.000Z",
        status: "open",
        resolvedAt: null,
        replies: []
      }]
    };
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "review-paragraph" },
      content: [{
        type: "text",
        text: "服务恢复目标 Recovery objective",
        marks: [{ type: "commentAnchor", attrs: { threadId: "review-policy-1" } }]
      }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Review").click());
    act(() => buttonByExactText(container, "Review comments").click());

    expect(container.querySelector("[data-notepad-comment-anchor]")?.textContent).toContain("Recovery objective");
    expect(container.textContent).toContain("请确认服务恢复目标。Please confirm the recovery objective.");
    const reply = container.querySelector('[aria-label="Reply to 张伟 Zhang Wei"]') as HTMLTextAreaElement;
    act(() => setTextAreaValue(reply, "已核对：RTO 为四小时。Confirmed: the RTO is four hours."));
    act(() => buttonByExactText(container, "Reply").click());
    await flushPromises();
    expect(container.textContent).toContain("已核对：RTO 为四小时。Confirmed: the RTO is four hours.");
    act(() => buttonByExactText(container, "Resolve").click());
    await flushPromises();
    expect(container.textContent).toContain("0 open");
    expect(buttonByExactText(container, "Reopen")).toBeTruthy();
  });

  it("locates, accepts and rejects bilingual tracked replacements from the Review ribbon", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.attrs = {
      citationSources: [],
      commentThreads: [],
      trackedChanges: [
        {
          changeId: "change-rto",
          kind: "replacement",
          authorId: "reviewer-1",
          authorName: "张伟 Zhang Wei",
          createdAt: "2026-07-12T04:00:00.000Z",
          status: "pending",
          decidedAt: null,
          originalText: "二十四小时 24 hours",
          replacementText: "四小时 4 hours"
        },
        {
          changeId: "change-owner",
          kind: "replacement",
          authorId: "reviewer-2",
          authorName: "Alice Chen",
          createdAt: "2026-07-12T04:01:00.000Z",
          status: "pending",
          decidedAt: null,
          originalText: "平台团队 Platform Team",
          replacementText: "治理委员会 Governance Board"
        }
      ]
    };
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "tracked-review-paragraph" },
      content: [
        { type: "text", text: "恢复目标：" },
        { type: "text", text: "二十四小时 24 hours", marks: [{ type: "trackedDeletion", attrs: { changeId: "change-rto" } }] },
        { type: "text", text: "四小时 4 hours", marks: [{ type: "trackedInsertion", attrs: { changeId: "change-rto" } }] },
        { type: "text", text: "；责任方：" },
        { type: "text", text: "平台团队 Platform Team", marks: [{ type: "trackedDeletion", attrs: { changeId: "change-owner" } }] },
        { type: "text", text: "治理委员会 Governance Board", marks: [{ type: "trackedInsertion", attrs: { changeId: "change-owner" } }] }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Review").click());
    expect(container.textContent).toContain("2 pending changes");
    expect(buttonByExactText(container, "Accept").disabled).toBe(true);
    expect(buttonByExactText(container, "Reject").disabled).toBe(true);
    expect(buttonByExactText(container, "Go to change").disabled).toBe(false);
    act(() => buttonByExactText(container, "Go to change").click());
    expect(buttonByExactText(container, "Accept").disabled).toBe(false);
    expect(buttonByExactText(container, "Reject").disabled).toBe(false);
    act(() => buttonByExactText(container, "Accept").click());
    await flushPromises();
    expect(container.textContent).toContain("1 pending change");
    act(() => buttonByExactText(container, "Go to change").click());
    act(() => buttonByExactText(container, "Reject").click());
    await flushPromises();
    const editorText = container.querySelector(".notepad-prosemirror")?.textContent ?? "";
    expect(editorText).toContain("四小时 4 hours");
    expect(editorText).not.toContain("二十四小时 24 hours");
    expect(editorText).toContain("平台团队 Platform Team");
    expect(editorText).not.toContain("治理委员会 Governance Board");
    expect(container.textContent).toContain("0 pending changes");
  });

  it("applies bullet and numbering styles directly from the Word split selectors in one undo step", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "项目符号样式必须直接建立列表，同时保留中文正文、English policy terms、数字 2026 和全部字符。".repeat(4);
    const second = "Numbering styles must wrap the selected paragraphs without flattening links or creating a second formatting transaction. ".repeat(3);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "split-list-first" },
        content: [{ type: "text", text: first, marks: [{ type: "bold" }] }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "split-list-second" },
        content: [{ type: "text", text: second, marks: [{ type: "link", attrs: { href: "https://example.com/list-style" } }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());

    const bulletStyle = container.querySelector('[aria-label="Bullet style"]') as HTMLSelectElement;
    expect(bulletStyle.disabled).toBe(false);
    expect(bulletStyle.value).toBe("");
    act(() => setSelectValue(bulletStyle, "square"));
    await flushPromises();
    let list = container.querySelector('ul[data-notepad-bullet-style="square"]') as HTMLElement;
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(list.textContent).toBe(originalText);
    expect(list.querySelector("strong")?.textContent).toBe(first);
    expect(list.querySelector('a[href="https://example.com/list-style"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector("ul, ol")).toBeNull();
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(originalText);

    const numberingStyle = container.querySelector('[aria-label="Numbering style"]') as HTMLSelectElement;
    expect(numberingStyle.disabled).toBe(false);
    expect(numberingStyle.value).toBe("");
    act(() => setSelectValue(numberingStyle, "upperRoman"));
    await flushPromises();
    list = container.querySelector('ol[data-notepad-numbering-style="upperRoman"]') as HTMLElement;
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(list.textContent).toBe(originalText);
    expect(list.querySelector("strong")?.textContent).toBe(first);
    expect(list.querySelector('a[href="https://example.com/list-style"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Numbered list"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector("ul, ol")).toBeNull();
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    list = container.querySelector('ol[data-notepad-numbering-style="upperRoman"]') as HTMLElement;
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(list.textContent).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector("ul, ol")).toBeNull();
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(originalText);
  });

  it("keeps mixed bullet styles blank and unifies only the selected list style before Undo", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "第一组项目符号保留中文正文、加粗语义和原始标点。".repeat(8);
    const second = "The second governed bullet list keeps its link and authored English text. ".repeat(6);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    const bulletList = (
      listId: string,
      itemId: string,
      paragraphId: string,
      bulletStyle: "disc" | "square",
      text: string,
      marks: NotepadDocumentMark[]
    ): NotepadDocumentNode => ({
      type: "bulletList",
      attrs: { nodeId: listId, bulletStyle },
      content: [{
        type: "listItem",
        attrs: { nodeId: itemId },
        content: [{
          type: "paragraph",
          attrs: { nodeId: paragraphId },
          content: [{ type: "text", text, marks }]
        }]
      }]
    });
    content.document.content = [
      bulletList("mixed-bullet-first", "mixed-bullet-first-item", "mixed-bullet-first-paragraph", "disc", first, [{ type: "bold" }]),
      bulletList("mixed-bullet-second", "mixed-bullet-second-item", "mixed-bullet-second-paragraph", "square", second, [{
        type: "link",
        attrs: { href: "https://example.com/mixed-bullet-style" }
      }])
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    await flushPromises();

    const bulletButton = container.querySelector('[aria-label="Bulleted list"]') as HTMLButtonElement;
    const bulletStyle = container.querySelector('[aria-label="Bullet style"]') as HTMLSelectElement;
    expect(bulletButton.getAttribute("data-active")).toBe("true");
    expect(bulletStyle.value).toBe("");

    act(() => setSelectValue(bulletStyle, "circle"));
    await flushPromises();
    const lists = () => Array.from(container.querySelectorAll(".notepad-prosemirror > ul"));
    expect(lists().map((list) => list.getAttribute("data-notepad-bullet-style"))).toEqual(["circle", "circle"]);
    expect(lists().map((list) => list.textContent).join("")).toBe(originalText);
    expect(container.querySelector('[data-node-id="mixed-bullet-first-paragraph"] strong')?.textContent).toBe(first);
    expect(container.querySelector('a[href="https://example.com/mixed-bullet-style"]')?.textContent).toBe(second);
    expect(bulletStyle.value).toBe("circle");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(lists().map((list) => list.getAttribute("data-notepad-bullet-style"))).toEqual(["disc", "square"]);
    expect(bulletButton.getAttribute("data-active")).toBe("true");
    expect(bulletStyle.value).toBe("");
    expect(lists().map((list) => list.textContent).join("")).toBe(originalText);

    act(() => bulletButton.click());
    await flushPromises();
    expect(lists()).toHaveLength(0);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(lists().map((list) => list.getAttribute("data-notepad-bullet-style"))).toEqual(["disc", "square"]);
    const shortcut = dispatchEditorShortcut(
      container.querySelector(".notepad-prosemirror") as HTMLElement,
      "l",
      true
    );
    await flushPromises();
    expect(shortcut.defaultPrevented).toBe(true);
    expect(lists()).toHaveLength(0);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(lists()).toHaveLength(2);
    act(() => (container.querySelector('[aria-label="Increase Indent"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(lists().map((list) => list.getAttribute("data-notepad-left-indent-mm"))).toEqual(["12.5", "12.5"]);
    expect(lists().map((list) => list.textContent).join("")).toBe(originalText);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(lists().map((list) => list.getAttribute("data-notepad-left-indent-mm"))).toEqual([null, null]);
    const indentShortcut = dispatchEditorShortcut(
      container.querySelector(".notepad-prosemirror") as HTMLElement,
      "m"
    );
    await flushPromises();
    expect(indentShortcut.defaultPrevented).toBe(true);
    expect(lists().map((list) => list.getAttribute("data-notepad-left-indent-mm"))).toEqual(["12.5", "12.5"]);
    const outdentShortcut = dispatchEditorShortcut(
      container.querySelector(".notepad-prosemirror") as HTMLElement,
      "m",
      true
    );
    await flushPromises();
    expect(outdentShortcut.defaultPrevented).toBe(true);
    expect(lists().map((list) => list.getAttribute("data-notepad-left-indent-mm"))).toEqual([null, null]);
    expect(lists().map((list) => list.textContent).join("")).toBe(originalText);
  });

  it("projects mixed numbering as blank and applies multilevel numbering to every selected list", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const first = "第一组受控编号必须保留加粗语义、完整中文标点和原始长文本。".repeat(8);
    const second = "The second governed list keeps its link, authored English, and complete long text. ".repeat(6);
    const originalText = first + second;
    expect(originalText.length).toBeGreaterThanOrEqual(300);
    const orderedList = (
      listId: string,
      itemId: string,
      paragraphId: string,
      numberingStyle: "upperRoman" | "lowerAlpha",
      multilevel: boolean,
      text: string,
      marks: NotepadDocumentMark[]
    ): NotepadDocumentNode => ({
      type: "orderedList",
      attrs: {
        nodeId: listId,
        start: 1,
        type: numberingStyle === "upperRoman" ? "I" : "a",
        numberingStyle,
        multilevel
      },
      content: [{
        type: "listItem",
        attrs: { nodeId: itemId },
        content: [{
          type: "paragraph",
          attrs: { nodeId: paragraphId },
          content: [{ type: "text", text, marks }]
        }]
      }]
    });
    content.document.content = [
      orderedList(
        "mixed-number-first",
        "mixed-number-first-item",
        "mixed-number-first-paragraph",
        "upperRoman",
        true,
        first,
        [{ type: "bold" }]
      ),
      orderedList(
        "mixed-number-second",
        "mixed-number-second-item",
        "mixed-number-second-paragraph",
        "lowerAlpha",
        false,
        second,
        [{ type: "link", attrs: { href: "https://example.com/mixed-numbering" } }]
      )
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    await flushPromises();

    const numberedButton = container.querySelector('[aria-label="Numbered list"]') as HTMLButtonElement;
    const multilevelButton = () => container.querySelector('[aria-label="Multilevel List"]') as HTMLButtonElement;
    const numberingStyle = () => container.querySelector('[aria-label="Numbering style"]') as HTMLSelectElement;
    const lists = () => Array.from(container.querySelectorAll(".notepad-prosemirror > ol"));
    expect(numberedButton.getAttribute("data-active")).toBe("true");
    expect(numberingStyle().value).toBe("");
    expect(multilevelButton().getAttribute("data-active")).not.toBe("true");

    act(() => multilevelButton().click());
    await flushPromises();
    expect(lists().map((list) => ({
      nodeId: list.getAttribute("data-node-id"),
      numberingStyle: list.getAttribute("data-notepad-numbering-style"),
      multilevel: list.getAttribute("data-notepad-multilevel")
    }))).toEqual([
      { nodeId: "mixed-number-first", numberingStyle: "decimal", multilevel: "true" },
      { nodeId: "mixed-number-second", numberingStyle: "decimal", multilevel: "true" }
    ]);
    expect(numberingStyle().value).toBe("decimal");
    expect(multilevelButton().getAttribute("data-active")).toBe("true");
    expect(lists().map((list) => list.textContent).join("")).toBe(originalText);
    expect(container.querySelector('[data-node-id="mixed-number-first-paragraph"] strong')?.textContent).toBe(first);
    expect(container.querySelector('a[href="https://example.com/mixed-numbering"]')?.textContent).toBe(second);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(lists().map((list) => ({
      type: list.getAttribute("type"),
      numberingStyle: list.getAttribute("data-notepad-numbering-style"),
      multilevel: list.getAttribute("data-notepad-multilevel")
    }))).toEqual([
      { type: "I", numberingStyle: "upperRoman", multilevel: "true" },
      { type: "a", numberingStyle: "lowerAlpha", multilevel: null }
    ]);
    expect(numberingStyle().value).toBe("");
    expect(multilevelButton().getAttribute("data-active")).not.toBe("true");
    expect(lists().map((list) => list.textContent).join("")).toBe(originalText);
  });

  it("applies decimal and CJK multilevel numbering to bilingual headings", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.attrs = {
      citationSources: [], commentThreads: [], trackedChanges: [],
      headingNumbering: { enabled: false, style: "decimal", maxLevel: 3 }
    };
    content.document.content = [
      { type: "heading", attrs: { nodeId: "h-overview", level: 1 }, content: [{ type: "text", text: "项目概览 Project overview" }] },
      { type: "heading", attrs: { nodeId: "h-scope", level: 2 }, content: [{ type: "text", text: "治理范围 Governance scope" }] },
      { type: "heading", attrs: { nodeId: "h-roles", level: 3 }, content: [{ type: "text", text: "角色职责 Roles and responsibilities" }] }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());
    act(() => buttonByExactText(container, "Number headings").click());
    await flushPromises();
    expect(Array.from(container.querySelectorAll("h1, h2, h3")).map((heading) => heading.getAttribute("data-notepad-outline-number")))
      .toEqual(["1", "1.1", "1.1.1"]);
    const style = container.querySelector('[aria-label="Numbering style"]') as HTMLSelectElement;
    act(() => {
      style.value = "cjk";
      style.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();
    expect(Array.from(container.querySelectorAll("h1, h2, h3")).map((heading) => heading.getAttribute("data-notepad-outline-number")))
      .toEqual(["一", "一、一", "一、一、一"]);
    expect(container.querySelector("h2")?.textContent).toBe("治理范围 Governance scope");
    act(() => buttonByExactText(container, "References").click());
    act(() => buttonByExactText(container, "Table of contents").click());
    await flushPromises();
    expect(container.querySelector(".notepad-table-of-contents")?.textContent)
      .toContain("一、一 治理范围 Governance scope");
  });

  it("applies Word multilevel numbering to selected body paragraphs without changing heading numbering", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const texts = [
      "规划范围 Planning scope",
      "验证证据 Verification evidence",
      "批准发布 Approve release"
    ];
    content.document.attrs = {
      citationSources: [], commentThreads: [], trackedChanges: [],
      headingNumbering: { enabled: false, style: "decimal", maxLevel: 3 }
    };
    content.document.content = texts.map((text, index) => ({
      type: "paragraph",
      attrs: { nodeId: `multilevel-body-${String(index + 1)}` },
      content: [{ type: "text", text }]
    }));
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Select all").click());
    const multilevelList = () => container.querySelector('[aria-label="Multilevel List"]') as HTMLButtonElement;
    expect(multilevelList().disabled).toBe(false);
    act(() => multilevelList().click());
    await flushPromises();

    const list = container.querySelector('ol[data-notepad-multilevel="true"]') as HTMLOListElement;
    expect(list).toBeTruthy();
    expect(list.getAttribute("data-notepad-numbering-style")).toBe("decimal");
    expect(list.querySelectorAll(":scope > li")).toHaveLength(3);
    expect(list.textContent).toBe(texts.join(""));
    expect(container.querySelector("[data-notepad-outline-number]")).toBeNull();
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(container.querySelector('ol[data-notepad-multilevel="true"]')).toBeNull();
    expect(Array.from(container.querySelectorAll('.notepad-prosemirror[aria-label="Notepad editor"] > p'))
      .map((paragraph) => paragraph.textContent))
      .toEqual(texts);
  });

  it("configures a governed two-column bilingual page with a separator", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());
    const columns = container.querySelector('[aria-label="Columns"]') as HTMLSelectElement;
    expect(columns.value).toBe("one");
    act(() => setSelectValue(columns, "two"));
    await flushPromises();
    expect((container.querySelector('[aria-label="Columns"]') as HTMLSelectElement).value).toBe("two");
    act(() => setSelectValue(container.querySelector('[aria-label="Columns"]') as HTMLSelectElement, "more"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Columns");

    const widthPreset = container.querySelector('[aria-label="Column width preset"]') as HTMLSelectElement;
    const spacing = container.querySelector('[aria-label="Column spacing"]') as HTMLInputElement;
    act(() => {
      setSelectValue(widthPreset, "leftNarrow");
      setInputValue(spacing, "4.5");
      checkboxByLabel(container, "Separator").click();
      buttonByExactText(container, "Apply").click();
    });
    expect(container.textContent).toContain("spacing from 5 to 30 mm");
    expect((container.querySelector('[aria-label="Columns"]') as HTMLSelectElement).value).toBe("two");
    expect(container.querySelectorAll(".notepad-column-separator")).toHaveLength(0);

    act(() => {
      setInputValue(spacing, "15");
      buttonByExactText(container, "Apply").click();
    });
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect((container.querySelector('[aria-label="Columns"]') as HTMLSelectElement).value).toBe("left");
    expect(container.querySelectorAll(".notepad-column-separator").length).toBeGreaterThan(0);

    act(() => setSelectValue(container.querySelector('[aria-label="Columns"]') as HTMLSelectElement, "more"));
    expect((container.querySelector('[aria-label="Column spacing"]') as HTMLInputElement).value).toBe("15");
    expect((container.querySelector('[aria-label="Column width preset"]') as HTMLSelectElement).value).toBe("leftNarrow");
    expect(checkboxByLabel(container, "Separator").checked).toBe(true);
    act(() => setSelectValue(
      container.querySelector('[aria-label="Column width preset"]') as HTMLSelectElement,
      "custom"
    ));
    const columnWidth = (column: number) => container.querySelector(`[aria-label="Column ${column} width (%)"]`) as HTMLInputElement;
    expect(columnWidth(1).value).toBe("35");
    expect(columnWidth(2).value).toBe("65");
    act(() => setInputValue(columnWidth(1), "30"));
    act(() => setInputValue(columnWidth(2), "70"));
    expect(columnWidth(1).value).toBe("30");
    expect(columnWidth(2).value).toBe("70");
    act(() => buttonByExactText(container, "Apply").click());
    await flushPromises();
    expect((container.querySelector('[aria-label="Columns"]') as HTMLSelectElement).value).toBe("custom");
    act(() => setSelectValue(container.querySelector('[aria-label="Columns"]') as HTMLSelectElement, "more"));
    expect((container.querySelector('[aria-label="Column width preset"]') as HTMLSelectElement).value).toBe("custom");
    expect(columnWidth(1).value).toBe("30");
    expect(columnWidth(2).value).toBe("70");
    act(() => buttonByExactText(container, "Cancel").click());
    expect(buttonByExactText(container, "Delete column break").disabled).toBe(true);
    act(() => setSelectValue(container.querySelector('[aria-label="Breaks"]') as HTMLSelectElement, "column"));
    await flushPromises();
    expect(container.querySelector(".notepad-column-break")?.getAttribute("data-notepad-column-break")).toBe("true");
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("客户支持政策");
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("least-privilege principle");
  });

  it("inserts a Word-style page break from the compact Layout Breaks menu", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "分页控制 Page layout keeps 中文正文 and English appendices on governed physical pages without rewriting authored text.";
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "layout-break-source" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    setEditorCaretInNode(container, "layout-break-source", 4);
    act(() => buttonByExactText(container, "Layout").click());

    const breaks = container.querySelector('[aria-label="Breaks"]') as HTMLSelectElement;
    expect(breaks.value).toBe("");
    act(() => setSelectValue(breaks, "page"));
    await flushPromises();

    expect(container.querySelectorAll('[data-notepad-page-break="true"]')).toHaveLength(1);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(bilingual);
    expect((container.querySelector('[aria-label="Breaks"]') as HTMLSelectElement).value).toBe("");
  });

  it("routes every Word section break through the compact Layout Breaks menu", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "section-break-source" },
      content: [{ type: "text", text: "Section planning 分节排版" }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    setEditorCaretInNode(container, "section-break-source", 1);
    act(() => buttonByExactText(container, "Layout").click());

    for (const kind of ["nextPage", "continuous", "oddPage", "evenPage"] as const) {
      act(() => setSelectValue(container.querySelector('[aria-label="Breaks"]') as HTMLSelectElement, kind));
      await flushPromises();
    }

    expect(Array.from(container.querySelectorAll(".notepad-section-break"))
      .map((element) => element.getAttribute("data-notepad-section-break")))
      .toEqual(["nextPage", "continuous", "oddPage", "evenPage"]);
    expect(Array.from(container.querySelectorAll(".notepad-section-break"))
      .every((element) => /^[0-9a-f-]{36}$/u.test(element.getAttribute("data-node-id") ?? ""))).toBe(true);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("Section planning 分节排版");
  });

  it("configures Word-compatible line numbering modes from the Layout ribbon", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.pageSetup.lineNumbering = { mode: "continuous", startAt: 1, countBy: 1, distanceMm: 5 };
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());

    const lineNumbers = container.querySelector('[aria-label="Line numbers"]') as HTMLSelectElement;
    expect(lineNumbers.value).toBe("continuous");
    act(() => {
      lineNumbers.value = "restartPage";
      lineNumbers.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();
    expect(lineNumbers.value).toBe("restartPage");
    act(() => {
      lineNumbers.value = "restartSection";
      lineNumbers.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();
    expect(lineNumbers.value).toBe("restartSection");

    act(() => setSelectValue(lineNumbers, "options"));
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Line Numbers");
    const dialogInput = (label: string) => container.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
    const mode = container.querySelector('[aria-label="Numbering"]') as HTMLSelectElement;
    expect(mode.value).toBe("restartSection");
    expect(dialogInput("Start at").value).toBe("1");
    expect(dialogInput("Count by").value).toBe("1");
    expect(dialogInput("From text").value).toBe("5");

    act(() => {
      setInputValue(dialogInput("From text"), "20.1");
      buttonByExactText(container, "Apply").click();
    });
    expect(container.textContent).toContain("0 to 20 mm in 0.5 mm steps");
    expect((container.querySelector(".notepad-page") as HTMLElement).dataset.lineNumberingMode).toBe("restartSection");

    act(() => {
      setSelectValue(mode, "restartPage");
      setInputValue(dialogInput("Start at"), "7");
      setInputValue(dialogInput("Count by"), "3");
      setInputValue(dialogInput("From text"), "8.5");
      buttonByExactText(container, "Apply").click();
    });
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect((container.querySelector('[aria-label="Line numbers"]') as HTMLSelectElement).value).toBe("restartPage");
    expect((container.querySelector(".notepad-page") as HTMLElement).dataset.lineNumberingMode).toBe("restartPage");

    act(() => setSelectValue(
      container.querySelector('[aria-label="Line numbers"]') as HTMLSelectElement,
      "options"
    ));
    expect(dialogInput("Start at").value).toBe("7");
    expect(dialogInput("Count by").value).toBe("3");
    expect(dialogInput("From text").value).toBe("8.5");
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("least-privilege principle");
  });

  it("renders governed alignment, indent and padding around 300-character bilingual table content", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "表格治理 Table governance records Chinese requirements 中文要求, English evidence, responsible owners 责任人, and review decisions. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "table",
      attrs: {
        nodeId: "padded-browser-table", widthPct: 75, alignment: "left", leftIndentMm: 15, cellSpacingPt: 4
      },
      content: [{
        type: "tableRow",
        attrs: { nodeId: "padded-browser-row", minimumHeightPt: 36 },
        content: [{
          type: "tableCell",
          attrs: {
            nodeId: "padded-browser-cell", colspan: 1, rowspan: 1,
            align: "justify", wrapText: false,
            textDirection: "verticalRl",
            borderStyle: "dashed", borderColor: "#1f4b7a", borderWidthPt: 2,
            borderSides: ["bottom"],
            paddingTopPt: 4, paddingRightPt: 8, paddingBottomPt: 12, paddingLeftPt: 16
          },
          content: [{
            type: "paragraph",
            attrs: { nodeId: "padded-browser-text" },
            content: [{ type: "text", text: bilingual }]
          }]
        }]
      }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const cell = container.querySelector(".notepad-prosemirror td") as HTMLElement;
    const row = container.querySelector(".notepad-prosemirror tr") as HTMLElement;
    const table = container.querySelector(".notepad-prosemirror table") as HTMLElement;
    expect(table.getAttribute("data-notepad-table-alignment")).toBe("left");
    expect(table.getAttribute("data-notepad-table-left-indent-mm")).toBe("15");
    expect(table.style.width).toBe("75%");
    expect(table.style.maxWidth).toBe("calc(100% - 15mm)");
    expect(table.style.marginLeft).toBe("15mm");
    expect(table.style.marginRight).toBe("0px");
    expect(table.getAttribute("data-notepad-table-cell-spacing-pt")).toBe("4");
    expect(table.style.borderCollapse).toBe("separate");
    expect(table.style.borderSpacing).toBe("4pt");
    expect(row.getAttribute("data-notepad-row-minimum-height-pt")).toBe("36");
    expect(row.style.height).toBe("36pt");
    expect(cell.getAttribute("data-notepad-cell-padding-top-pt")).toBe("4");
    expect(cell.getAttribute("data-notepad-cell-text-direction")).toBe("verticalRl");
    expect(cell.getAttribute("data-notepad-cell-horizontal-align")).toBe("justify");
    expect(cell.style.textAlign).toBe("justify");
    expect(cell.getAttribute("data-notepad-cell-wrap-text")).toBe("false");
    expect(cell.style.whiteSpace).toBe("nowrap");
    expect(cell.style.overflowWrap).toBe("normal");
    expect(cell.style.writingMode).toBe("vertical-rl");
    expect(cell.style.textOrientation).toBe("mixed");
    expect(cell.getAttribute("data-notepad-cell-border-style")).toBe("dashed");
    expect(cell.getAttribute("data-notepad-cell-border-color")).toBe("#1f4b7a");
    expect(cell.getAttribute("data-notepad-cell-border-width-pt")).toBe("2");
    expect(cell.getAttribute("data-notepad-cell-border-sides")).toBe("bottom");
    expect(cell.style.borderTopStyle).toBe("none");
    expect(cell.style.borderRightStyle).toBe("none");
    expect(cell.style.borderBottomStyle).toBe("dashed");
    expect(cell.style.borderLeftStyle).toBe("none");
    expect(cell.style.borderColor).toBe("#1f4b7a");
    expect(cell.style.borderWidth).toBe("2pt");
    expect(cell.getAttribute("data-notepad-cell-padding-right-pt")).toBe("8");
    expect(cell.getAttribute("data-notepad-cell-padding-bottom-pt")).toBe("12");
    expect(cell.getAttribute("data-notepad-cell-padding-left-pt")).toBe("16");
    expect(cell.style.paddingTop).toBe("4pt");
    expect(cell.style.paddingRight).toBe("8pt");
    expect(cell.style.paddingBottom).toBe("12pt");
    expect(cell.style.paddingLeft).toBe("16pt");
    expect(cell.textContent).toBe(bilingual);
  });

  it("applies governed paragraph borders and shading to mixed-language text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "bilingual-callout" },
        content: [{ type: "text", text: "重要提示 Important: 发布前核对 approval evidence。" }]
      },
      {
        type: "paragraph",
        attrs: { nodeId: "bilingual-callout-followup" },
        content: [{ type: "text", text: "复核说明 Follow-up: 保留全部 authored text 与段落结构。" }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Select all").click());
    const paragraph = () => container.querySelector(".notepad-prosemirror > p") as HTMLElement;
    const paragraphs = () => [
      container.querySelector('[data-node-id="bilingual-callout"]') as HTMLElement,
      container.querySelector('[data-node-id="bilingual-callout-followup"]') as HTMLElement
    ];
    const openDialog = () => {
      act(() => (container.querySelector('[aria-label="Borders menu"]') as HTMLButtonElement).click());
      return container.querySelector('[role="dialog"]') as HTMLElement;
    };
    const select = (dialog: HTMLElement, label: string, value: string) => {
      const element = dialog.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement;
      act(() => {
        element.value = value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    const configureDraft = (dialog: HTMLElement) => {
      expect(dialog.querySelector("h2")?.textContent).toBe("Borders and Shading");
      expect(buttonByExactText(dialog, "Borders").getAttribute("aria-selected")).toBe("true");
      act(() => buttonByExactText(dialog, "Box").click());
      select(dialog, "Border style", "double");
      select(dialog, "Border color", "#d9822b");
      select(dialog, "Border width", "1.5");
      select(dialog, "Paragraph padding", "8");
      act(() => buttonByExactText(dialog, "Shading").click());
      select(dialog, "Paragraph shading", "#fff3cd");
    };

    let dialog = openDialog();
    configureDraft(dialog);
    expect(paragraph().getAttribute("data-notepad-paragraph-background")).toBeNull();
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBeNull();
    act(() => buttonByExactText(dialog, "Cancel").click());
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(paragraph().getAttribute("data-notepad-paragraph-background")).toBeNull();
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBeNull();

    dialog = openDialog();
    configureDraft(dialog);
    act(() => buttonByExactText(dialog, "OK").click());
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(paragraph().getAttribute("data-notepad-paragraph-background")).toBe("#fff3cd");
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBe("double");
    expect(paragraph().style.backgroundColor).toBe("#fff3cd");
    expect(paragraph().style.borderColor).toBe("#d9822b");
    expect(paragraph().style.borderWidth).toBe("1.5pt");
    expect(paragraph().style.padding).toBe("8pt");
    expect(paragraph().textContent).toContain("重要提示 Important: 发布前核对 approval evidence。");
    expect(paragraphs()).toHaveLength(2);
    expect(paragraphs().every((item) => item.getAttribute("data-notepad-paragraph-border-style") === "double")).toBe(true);
    expect(paragraphs()[1]?.textContent).toContain("复核说明 Follow-up");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-paragraph-background")).toBeNull();
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBeNull();
    expect(paragraph().style.backgroundColor).toBe("");
    expect(paragraph().style.borderStyle).toBe("");
    expect(paragraph().textContent).toContain("重要提示 Important: 发布前核对 approval evidence。");
    expect(paragraphs().every((item) => item.getAttribute("data-notepad-paragraph-background") === null)).toBe(true);
    expect(paragraphs().every((item) => item.getAttribute("data-notepad-paragraph-border-style") === null)).toBe(true);

    act(() => (container.querySelector('[aria-label="Borders"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBe("double");
    expect(paragraph().style.borderColor).toBe("#d9822b");
    expect(paragraph().style.borderWidth).toBe("1.5pt");
    expect(paragraph().style.padding).toBe("8pt");
    expect(paragraphs().every((item) => item.getAttribute("data-notepad-paragraph-border-style") === "double")).toBe(true);
  });

  it("runs the Home paragraph layout controls against 300-character Chinese-English text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "平台文本编排需要同时验证中文标点、English words, long identifiers such as governance-review-owner-2026, 数字 3,500.25，以及可追踪的审批结论。Layout changes must preserve every authored character while line spacing, indentation, shading, borders and formatting marks remain reversible. ".repeat(3);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "home-layout-bilingual" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const paragraph = () => container.querySelector(".notepad-prosemirror > p") as HTMLElement;
    const increaseIndent = container.querySelector('[aria-label="Increase Indent"]') as HTMLButtonElement;
    const decreaseIndent = container.querySelector('[aria-label="Decrease Indent"]') as HTMLButtonElement;
    const spacing = container.querySelector('[aria-label="Line and Paragraph Spacing"]') as HTMLSelectElement;
    const shading = container.querySelector('[aria-label="Shading"]') as HTMLButtonElement;
    const borders = container.querySelector('[aria-label="Borders"]') as HTMLButtonElement;
    const marks = container.querySelector('[aria-label="Show/Hide Formatting Marks"]') as HTMLButtonElement;

    expect(increaseIndent.disabled).toBe(false);
    act(() => increaseIndent.click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-left-indent-mm")).toBe("12.5");
    expect(paragraph().style.marginLeft).toBe("12.5mm");

    act(() => {
      spacing.value = "1.5";
      spacing.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-line-spacing")).toBe("1.5");
    expect(paragraph().style.lineHeight).toBe("1.5");

    act(() => shading.click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-paragraph-background")).toBe("#fff3cd");
    act(() => borders.click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBe("solid");
    expect(paragraph().style.borderColor).toBe("#5f6b7c");
    expect(paragraph().style.borderWidth).toBe("1pt");
    expect(paragraph().style.padding).toBe("4pt");

    act(() => marks.click());
    expect(container.querySelector(".notepad-editor-workspace")?.classList.contains("is-showing-format-marks")).toBe(true);
    act(() => marks.click());
    expect(container.querySelector(".notepad-editor-workspace")?.classList.contains("is-showing-format-marks")).toBe(false);

    act(() => decreaseIndent.click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-left-indent-mm")).toBeNull();
    act(() => shading.click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-paragraph-background")).toBeNull();
    act(() => borders.click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-paragraph-border-style")).toBeNull();
    expect(paragraph().textContent).toBe(bilingual);
  });

  it("shows Word editing marks for spaces, tabs, line breaks and paragraph ends without changing text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const firstLine = "核心 排版\tCore layout";
    const secondLine = "第二行 keeps authored text";
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-formatting-marks" },
      content: [
        { type: "text", text: firstLine },
        { type: "hardBreak" },
        { type: "text", text: secondLine }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const workspace = container.querySelector(".notepad-editor-workspace") as HTMLElement;
    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const paragraph = editor.querySelector('[data-node-id="word-formatting-marks"]') as HTMLElement;
    const marks = container.querySelector('[aria-label="Show/Hide Formatting Marks"]') as HTMLButtonElement;
    const authoredText = `${firstLine}${secondLine}`;

    expect(paragraph.textContent).toBe(authoredText);
    expect(paragraph.querySelectorAll("[data-notepad-format-space]")).toHaveLength(5);
    expect(paragraph.querySelectorAll("[data-notepad-format-tab]")).toHaveLength(1);
    expect(paragraph.querySelectorAll("[data-notepad-hard-break-marker]")).toHaveLength(1);
    expect(workspace.classList.contains("is-showing-format-marks")).toBe(false);

    act(() => marks.click());
    expect(workspace.classList.contains("is-showing-format-marks")).toBe(true);
    expect(paragraph.textContent).toBe(authoredText);

    const shortcut = dispatchEditorShortcut(editor, "8", true);
    expect(shortcut.defaultPrevented).toBe(true);
    expect(workspace.classList.contains("is-showing-format-marks")).toBe(false);
    expect(paragraph.textContent).toBe(authoredText);

    dispatchEditorShortcut(editor, "8", true);
    expect(workspace.classList.contains("is-showing-format-marks")).toBe(true);
    expect(paragraph.textContent).toBe(authoredText);
  });

  it("inserts Word nonbreaking spaces and hyphens without changing surrounding bilingual formatting", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "核心排版 Core typography keeps Chinese terms, English product names, version 2026, numbers and measurement units together without rewriting authored text。".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-protected-characters" },
      content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const protectedSpace = new KeyboardEvent("keydown", {
      key: " ", code: "Space", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(protectedSpace));
    const protectedHyphen = new KeyboardEvent("keydown", {
      key: "_", code: "Minus", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(protectedHyphen));
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="word-protected-characters"]') as HTMLElement;
    expect(protectedSpace.defaultPrevented).toBe(true);
    expect(protectedHyphen.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(`\u00a0\u2011${bilingual}`);
    expect(paragraph.querySelector("strong")?.textContent).toBe(`\u00a0\u2011${bilingual}`);
    expect(paragraph.querySelectorAll("[data-notepad-format-space]")).toHaveLength(
      Array.from(bilingual).filter((character) => character === " ").length
    );
    expect(paragraph.querySelectorAll("[data-notepad-format-nonbreaking-space]")).toHaveLength(1);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.textContent).toBe(bilingual);
    expect(paragraph.querySelector("strong")?.textContent).toBe(bilingual);
  });

  it("deletes and restores one English word with the Word Ctrl+Delete shortcut", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const tail = "核心排版 keeps Chinese and English text, marks, punctuation, stable identities, and collaboration positions unchanged。".repeat(5);
    expect(tail.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-delete-word" },
      content: [{ type: "text", text: `Governance ${tail}`, marks: [{ type: "bold" }] }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const deletion = new KeyboardEvent("keydown", {
      key: "Delete", code: "Delete", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(deletion));
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="word-delete-word"]') as HTMLElement;
    expect(deletion.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(` ${tail}`);
    expect(paragraph.querySelector("strong")?.textContent).toBe(` ${tail}`);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.textContent).toBe(`Governance ${tail}`);
    expect(paragraph.querySelector("strong")?.textContent).toBe(`Governance ${tail}`);
  });

  it("moves to the next Word boundary before deleting through Ctrl+Right", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const tail = "核心正文 keeps bilingual content, bold formatting, stable paragraph identity, and collaboration positions unchanged。".repeat(5);
    expect(tail.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-navigation-shortcut" },
      content: [{ type: "text", text: `Governance policy ${tail}`, marks: [{ type: "bold" }] }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const movement = new KeyboardEvent("keydown", {
      key: "ArrowRight", code: "ArrowRight", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(movement));
    const deletion = new KeyboardEvent("keydown", {
      key: "Delete", code: "Delete", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(deletion));
    await flushPromises();

    const paragraph = container.querySelector('[data-node-id="word-navigation-shortcut"]') as HTMLElement;
    expect(movement.defaultPrevented).toBe(true);
    expect(deletion.defaultPrevented).toBe(true);
    expect(paragraph.textContent).toBe(`Governance  ${tail}`);
    expect(paragraph.querySelector("strong")?.textContent).toBe(`Governance  ${tail}`);

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph.textContent).toBe(`Governance policy ${tail}`);
  });

  it("moves to the document end before deleting and undoing the final Word", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "文档首尾导航 keeps 300-character Chinese-English body text, marks, stable identities, and collaboration positions unchanged。".repeat(5);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "document-navigation-body" },
        content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
      },
      { type: "pageBreak", attrs: { nodeId: "document-navigation-page-break" } },
      {
        type: "paragraph",
        attrs: { nodeId: "document-navigation-closing" },
        content: [{ type: "text", text: "Closing bilingual terminal", marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const movement = new KeyboardEvent("keydown", {
      key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(movement));
    const deletion = new KeyboardEvent("keydown", {
      key: "Backspace", code: "Backspace", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(deletion));
    await flushPromises();

    const body = container.querySelector('[data-node-id="document-navigation-body"]') as HTMLElement;
    const closing = container.querySelector('[data-node-id="document-navigation-closing"]') as HTMLElement;
    expect(movement.defaultPrevented).toBe(true);
    expect(deletion.defaultPrevented).toBe(true);
    expect(body.querySelector("strong")?.textContent).toBe(bilingual);
    expect(closing.querySelector("em")?.textContent).toBe("Closing bilingual ");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(closing.querySelector("em")?.textContent).toBe("Closing bilingual terminal");
  });

  it("moves to the next semantic paragraph through the Word Ctrl+Down shortcut", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "Core paragraph navigation keeps long Chinese-English content, bold formatting, page boundaries, stable identities, and collaboration positions unchanged. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-navigation-body" },
        content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
      },
      { type: "pageBreak", attrs: { nodeId: "paragraph-navigation-page-break" } },
      {
        type: "paragraph",
        attrs: { nodeId: "paragraph-navigation-closing" },
        content: [{ type: "text", text: "Closing bilingual terminal", marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    act(() => editor.focus());
    const movement = new KeyboardEvent("keydown", {
      key: "ArrowDown", code: "ArrowDown", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(movement));
    const deletion = new KeyboardEvent("keydown", {
      key: "Delete", code: "Delete", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(deletion));
    await flushPromises();

    const body = container.querySelector('[data-node-id="paragraph-navigation-body"]') as HTMLElement;
    const closing = container.querySelector('[data-node-id="paragraph-navigation-closing"]') as HTMLElement;
    expect(movement.defaultPrevented).toBe(true);
    expect(deletion.defaultPrevented).toBe(true);
    expect(body.querySelector("strong")?.textContent).toBe(bilingual);
    expect(closing.querySelector("em")?.textContent).toBe(" bilingual terminal");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(closing.querySelector("em")?.textContent).toBe("Closing bilingual terminal");
  });

  it("returns to the last edited Word position through Shift+F5", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const remainder = " Core long-document editing keeps Chinese-English text, formatting, stable identities, and collaboration positions intact while navigating between distant paragraphs. ".repeat(4);
    expect(remainder.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      {
        type: "paragraph",
        attrs: { nodeId: "last-edit-shortcut-opening" },
        content: [{ type: "text", text: `Opening${remainder}` }]
      },
      { type: "pageBreak", attrs: { nodeId: "last-edit-shortcut-break" } },
      {
        type: "paragraph",
        attrs: { nodeId: "last-edit-shortcut-closing" },
        content: [{ type: "text", text: "Closing collaboration paragraph", marks: [{ type: "italic" }] }]
      }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "Find").click());
    const findInput = container.querySelector('[aria-label="Find text"]') as HTMLInputElement;
    act(() => setInputValue(findInput, "Opening"));
    await flushPromises();
    act(() => (container.querySelector('[aria-label="Next result"]') as HTMLButtonElement).click());
    act(() => (container.querySelector('[aria-label="Bold"]') as HTMLButtonElement).click());
    await flushPromises();

    const editor = container.querySelector(".notepad-prosemirror") as HTMLElement;
    const documentEnd = new KeyboardEvent("keydown", {
      key: "End", code: "End", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(documentEnd));
    const lastEdit = new KeyboardEvent("keydown", {
      key: "F5", code: "F5", shiftKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(lastEdit));
    const deletion = new KeyboardEvent("keydown", {
      key: "Backspace", code: "Backspace", ctrlKey: true, bubbles: true, cancelable: true
    });
    act(() => editor.dispatchEvent(deletion));
    await flushPromises();

    const opening = container.querySelector('[data-node-id="last-edit-shortcut-opening"]') as HTMLElement;
    const closing = container.querySelector('[data-node-id="last-edit-shortcut-closing"]') as HTMLElement;
    expect(documentEnd.defaultPrevented).toBe(true);
    expect(lastEdit.defaultPrevented).toBe(true);
    expect(deletion.defaultPrevented).toBe(true);
    expect(opening.textContent).toBe(remainder);
    expect(closing.querySelector("em")?.textContent).toBe("Closing collaboration paragraph");

    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(opening.textContent).toBe(`Opening${remainder}`);
    expect(opening.querySelector("strong")?.textContent).toBe("Opening");
  });

  it("uses the Word line-spacing menu for 2.5/3.0 spacing, paragraph spacing and options", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "核心段落排版需要保留中文标点、English terminology、金额 3,500.25 和审批责任人。Word line and paragraph spacing must remain reversible without rewriting authored text. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-line-spacing-menu", paragraphStyle: "normal" },
      content: [{ type: "text", text: bilingual, marks: [{ type: "bold" }] }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const paragraph = () => container.querySelector('[data-node-id="word-line-spacing-menu"]') as HTMLElement;
    const spacing = container.querySelector('[aria-label="Line and Paragraph Spacing"]') as HTMLSelectElement;
    const optionValues = () => Array.from(spacing.options).map((option) => option.value);
    expect(optionValues()).toEqual(expect.arrayContaining([
      "2.5", "3", "addSpaceBefore", "removeSpaceAfter", "options"
    ]));

    act(() => setSelectValue(spacing, "2.5"));
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-line-spacing")).toBe("2.5");
    expect(paragraph().style.lineHeight).toBe("2.5");
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-line-spacing")).toBeNull();

    act(() => setSelectValue(spacing, "addSpaceBefore"));
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-space-before-pt")).toBe("12");
    expect(optionValues()).toContain("removeSpaceBefore");
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();

    act(() => setSelectValue(spacing, "removeSpaceAfter"));
    await flushPromises();
    expect(paragraph().getAttribute("data-notepad-space-after-pt")).toBe("0");
    expect(paragraph().style.marginBottom).toBe("0pt");
    expect(optionValues()).toContain("addSpaceAfter");
    expect(paragraph().textContent).toBe(bilingual);
    expect(paragraph().querySelector("strong")?.textContent).toBe(bilingual);
    act(() => (container.querySelector('[aria-label="Undo"]') as HTMLButtonElement).click());
    await flushPromises();

    act(() => setSelectValue(spacing, "options"));
    await flushPromises();
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Paragraph");
    act(() => buttonByExactText(container, "Cancel").click());
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("uses the horizontal ruler to persist first-line, hanging, left and right indents", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "平台文本编排需要让中文标点、English words、金额 3,500.25、治理术语 governance review 和长标识符 traceable-approval-evidence-2026 在缩进变化后保持完全一致。The ruler must update structured paragraph geometry through one ProseMirror transaction, while Yjs collaboration preserves every authored character and stable node identity. ".repeat(3);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "ruler-layout-bilingual" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "View").click());
    act(() => buttonByExactText(container, "Horizontal ruler").click());

    const paragraph = () => container.querySelector(".notepad-prosemirror > p") as HTMLElement;
    const press = async (label: string, key: "ArrowLeft" | "ArrowRight") => {
      const handle = container.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
      expect(handle.disabled).toBe(false);
      act(() => {
        handle.focus();
        handle.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key }));
      });
      await flushPromises();
    };

    await press("Ruler left indent", "ArrowRight");
    expect(paragraph().getAttribute("data-notepad-left-indent-mm")).toBe("0.5");
    expect(paragraph().style.marginLeft).toBe("0.5mm");

    await press("Ruler first-line indent", "ArrowRight");
    expect(paragraph().getAttribute("data-notepad-first-line-indent-mm")).toBe("0.5");
    expect(paragraph().style.textIndent).toBe("0.5mm");

    await press("Ruler right indent", "ArrowLeft");
    expect(paragraph().getAttribute("data-notepad-right-indent-mm")).toBe("0.5");
    expect(paragraph().style.marginRight).toBe("0.5mm");

    await press("Ruler hanging indent", "ArrowRight");
    expect(paragraph().getAttribute("data-notepad-left-indent-mm")).toBe("1");
    expect(paragraph().getAttribute("data-notepad-first-line-indent-mm")).toBeNull();
    await press("Ruler hanging indent", "ArrowRight");
    expect(paragraph().getAttribute("data-notepad-left-indent-mm")).toBe("1.5");
    expect(paragraph().getAttribute("data-notepad-first-line-indent-mm")).toBe("-0.5");
    expect(paragraph().style.textIndent).toBe("-0.5mm");
    expect(paragraph().textContent).toBe(bilingual);
  });

  it("applies a three-line drop cap to a 300-character bilingual paragraph", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "治理 Governance begins with shared meaning, 明确责任 explicit accountability, 可追溯证据 traceable evidence, and careful review before publication. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "drop-cap-report" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());
    const mode = container.querySelector('[aria-label="Drop cap style"]') as HTMLSelectElement;
    const lines = container.querySelector('[aria-label="Lines to drop"]') as HTMLSelectElement;
    act(() => {
      mode.value = "dropped";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => {
      lines.value = "3";
      lines.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushPromises();

    const paragraph = container.querySelector(".notepad-prosemirror > p") as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-drop-cap")).toBe("dropped");
    expect(paragraph.getAttribute("data-notepad-drop-cap-lines")).toBe("3");
    expect(paragraph.style.getPropertyValue("--notepad-drop-cap-lines")).toBe("3");
    expect(paragraph.textContent).toBe(bilingual);
  });

  it("applies a governed default tab interval and inserts a real tab", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "项目 Project\t负责人 Owner\t状态 Status；治理 Governance\t平台 Platform\t已验证 Verified。".repeat(7);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "tabbed-register",
        tabStops: [
          { positionMm: 35, alignment: "center", leader: "dots" },
          { positionMm: 82.5, alignment: "right", leader: "dashes" }
        ]
      },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());
    const interval = container.querySelector('[aria-label="Default tab interval"]') as HTMLSelectElement;
    act(() => {
      interval.value = "12.5";
      interval.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => buttonByExactText(container, "Insert tab").click());
    await flushPromises();
    act(() => buttonByExactText(container, "View").click());
    act(() => buttonByExactText(container, "Horizontal ruler").click());

    const paragraph = container.querySelector(".notepad-prosemirror > p") as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-tab-interval-mm")).toBe("12.5");
    expect(paragraph.getAttribute("data-notepad-tab-stops")).toContain('"positionMm":35');
    expect(paragraph.style.tabSize).toBe("12.5mm");
    expect(container.querySelectorAll(".notepad-ruler-marker.is-tab-stop")).toHaveLength(2);
    expect(container.querySelector(".notepad-ruler-marker.is-tab-center.has-leader-dots")).toBeTruthy();
    expect(container.querySelector(".notepad-ruler-marker.is-tab-right.has-leader-dashes")).toBeTruthy();
    expect(container.querySelectorAll(".notepad-tab-character").length).toBeGreaterThanOrEqual(1);
    expect(paragraph.textContent?.startsWith("\t")).toBe(true);
    expect(paragraph.textContent?.slice(1)).toBe(bilingual);
  });

  it("projects semantic bilingual footer fields with each page number and total pages", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "年度治理报告 Annual Governance Report records decisions, 责任 owners, evidence 证据, and review status 复核状态。".repeat(5);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "page-one" }, content: [{ type: "text", text: bilingual }] },
      { type: "pageBreak", attrs: { nodeId: "break-page-two" } },
      { type: "paragraph", attrs: { nodeId: "page-two" }, content: [{ type: "text", text: "第二页 Page Two" }] },
      { type: "pageBreak", attrs: { nodeId: "break-page-three" } },
      { type: "paragraph", attrs: { nodeId: "page-three" }, content: [{ type: "text", text: "第三页 Page Three" }] }
    ];
    content.footer.content![0]!.content = [
      { type: "text", text: "第 " },
      { type: "pageField", attrs: { nodeId: "footer-page", fieldKind: "pageNumber" } },
      { type: "text", text: " / " },
      { type: "pageField", attrs: { nodeId: "footer-pages", fieldKind: "pageCount" } },
      { type: "text", text: " 页 Page" }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    expect(container.querySelectorAll(".notepad-page")).toHaveLength(3);
    const footerPreviews = Array.from(container.querySelectorAll(".notepad-page:not(.is-current) .notepad-page-region-preview.is-footer"));
    expect(footerPreviews.map((node) => node.textContent)).toEqual(["第 2 / 3 页 Page", "第 3 / 3 页 Page"]);
    const activeFooter = container.querySelector(".notepad-page-region.is-footer") as HTMLElement;
    expect(activeFooter.style.getPropertyValue("--notepad-page-field-number")).toBe('"1"');
    expect(activeFooter.style.getPropertyValue("--notepad-page-field-count")).toBe('"3"');
    expect(activeFooter.querySelector('[data-notepad-page-field="pageNumber"]')).toBeTruthy();
    expect(activeFooter.querySelector('[data-notepad-page-field="pageCount"]')).toBeTruthy();
    expect(container.textContent).toContain("Page number");
    expect(container.textContent).toContain("Total pages");
  });

  it("restarts formatted page numbers at a bilingual section boundary", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "前言 Preface explains governance principles, 责任分工 ownership, audit evidence 审计证据, and publication review 发布复核。".repeat(5);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageNumbering = { format: "lowerRoman", startAt: 3, restart: false };
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "preface-one" }, content: [{ type: "text", text: bilingual }] },
      { type: "pageBreak", attrs: { nodeId: "preface-break" } },
      { type: "paragraph", attrs: { nodeId: "preface-two" }, content: [{ type: "text", text: "前言续 Preface continued" }] },
      { type: "sectionBreak", attrs: { nodeId: "main-break", breakType: "nextPage", sectionId: "main-body" } },
      { type: "paragraph", attrs: { nodeId: "main-body-text" }, content: [{ type: "text", text: "正文 Main Body" }] }
    ];
    content.sectionOverrides = [{
      sectionId: "main-body",
      pageSetup: {
        ...content.pageSetup,
        pageNumbering: { format: "decimal", startAt: 10, restart: true }
      }
    }];
    content.footer.content![0]!.content = [
      { type: "text", text: "第 " },
      { type: "pageField", attrs: { nodeId: "section-page", fieldKind: "pageNumber" } },
      { type: "text", text: " / " },
      { type: "pageField", attrs: { nodeId: "section-pages", fieldKind: "pageCount" } },
      { type: "text", text: " 页 Page" }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    expect(container.querySelectorAll(".notepad-page")).toHaveLength(3);
    const pages = Array.from(container.querySelectorAll(".notepad-page"));
    expect(pages.map((page) => page.getAttribute("data-page-number"))).toEqual(["iii", "iv", "10"]);
    const footerPreviews = Array.from(container.querySelectorAll(".notepad-page:not(.is-current) .notepad-page-region-preview.is-footer"));
    expect(footerPreviews.map((node) => node.textContent)).toEqual(["第 iv / 3 页 Page", "第 10 / 3 页 Page"]);
    expect((container.querySelector(".notepad-page-region.is-footer") as HTMLElement)
      .style.getPropertyValue("--notepad-page-field-number")).toBe('"iii"');
  });

  it("projects inherited and section-specific bilingual watermarks without changing body text", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "机密项目报告 Confidential Project Report records governance decisions, 责任人 owners, evidence 证据, and review status 复核状态。".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.watermark = {
      text: "内部审阅 INTERNAL REVIEW",
      layout: "diagonal",
      color: "#b83232",
      fontSizePt: 48,
      opacity: 0.15
    };
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "watermark-one" }, content: [{ type: "text", text: bilingual }] },
      { type: "pageBreak", attrs: { nodeId: "watermark-page-two" } },
      { type: "paragraph", attrs: { nodeId: "watermark-two" }, content: [{ type: "text", text: "第二页 Page Two" }] },
      { type: "sectionBreak", attrs: { nodeId: "watermark-section", breakType: "nextPage", sectionId: "released" } },
      { type: "paragraph", attrs: { nodeId: "watermark-three" }, content: [{ type: "text", text: "正式正文 Released Body" }] }
    ];
    content.sectionOverrides = [{
      sectionId: "released",
      pageSetup: {
        ...content.pageSetup,
        watermark: {
          text: "正式发布 FINAL",
          layout: "horizontal",
          color: "#1f5f99",
          fontSizePt: 36,
          opacity: 0.1
        }
      }
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const watermarks = Array.from(container.querySelectorAll(".notepad-watermark")) as HTMLElement[];
    expect(watermarks.map((node) => node.textContent)).toEqual([
      "内部审阅 INTERNAL REVIEW",
      "内部审阅 INTERNAL REVIEW",
      "正式发布 FINAL"
    ]);
    expect(watermarks[0]!.getAttribute("data-watermark-layout")).toBe("diagonal");
    expect(watermarks[0]!.style.color).toBe("#b83232");
    expect(watermarks[0]!.style.fontSize).toBe("48pt");
    expect(watermarks[2]!.getAttribute("data-watermark-layout")).toBe("horizontal");
    expect(watermarks[2]!.style.opacity).toBe("0.1");
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(bilingual);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).not.toContain("INTERNAL REVIEW");
  });

  it("mirrors duplex page margins and keeps the gutter on each binding edge", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "双面治理报告 Duplex Governance Report aligns 中文条款 Chinese clauses, English evidence, 责任签署 owner signatures, and audit notes 审计说明。".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.marginLeftMm = 20;
    content.pageSetup.marginRightMm = 15;
    content.pageSetup.mirrorMargins = true;
    content.pageSetup.gutterMm = 10;
    content.document.content = [
      { type: "paragraph", attrs: { nodeId: "duplex-one" }, content: [{ type: "text", text: bilingual }] },
      { type: "pageBreak", attrs: { nodeId: "duplex-break" } },
      { type: "paragraph", attrs: { nodeId: "duplex-two" }, content: [{ type: "text", text: "偶数页 Even Page" }] }
    ];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const pages = Array.from(container.querySelectorAll(".notepad-page")) as HTMLElement[];
    expect(pages).toHaveLength(2);
    expect(pages[0]!.style.getPropertyValue("--notepad-margin-left")).toBe("30mm");
    expect(pages[0]!.style.getPropertyValue("--notepad-margin-right")).toBe("15mm");
    expect(pages[1]!.style.getPropertyValue("--notepad-margin-left")).toBe("15mm");
    expect(pages[1]!.style.getPropertyValue("--notepad-margin-right")).toBe("30mm");
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(bilingual);
  });

  it("projects governed bilingual line breaking and automatic English hyphenation", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "跨语言排版 Cross-language typography must preserve 中文治理条款, English accountability, and extraordinarilylongunbrokenidentifiers without rewriting source content. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: {
        nodeId: "flow-report", lineSpacingMode: "exact", exactLineSpacingPt: 20,
        textWrapStyle: "pretty", cjkPunctuationSpacing: "trimStart", cjkTextAutospace: "normal", cjkLineBreakRule: "strict",
        paragraphDirection: "rtl", justificationMode: "interCharacter",
        lastLineAlignment: "center", compactSpacing: true,
        spaceBeforePt: 12, spaceAfterPt: 18, textAlign: "justify"
      },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());
    const select = (label: string, value: string) => {
      const element = container.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement;
      act(() => {
        element.value = value;
        element.dispatchEvent(new Event("change", { bubbles: true }));
      });
    };
    select("Line-break strategy", "breakAnywhere");
    select("Hyphenation", "auto");
    select("CJK punctuation spacing", "trimStart");
    select("Chinese/Latin spacing", "normal");
    select("CJK line-break rule", "strict");
    await flushPromises();

    const paragraph = container.querySelector(".notepad-prosemirror > p") as HTMLElement;
    expect(paragraph.getAttribute("data-notepad-line-break")).toBe("breakAnywhere");
    expect(paragraph.getAttribute("data-notepad-hyphenation")).toBe("auto");
    expect(paragraph.style.wordBreak).toBe("normal");
    expect(paragraph.style.overflowWrap).toBe("anywhere");
    expect(paragraph.style.hyphens).toBe("auto");
    expect(paragraph.getAttribute("data-notepad-cjk-punctuation-spacing")).toBe("trimStart");
    expect(paragraph.getAttribute("data-notepad-cjk-text-autospace")).toBe("normal");
    expect(paragraph.style.getPropertyValue("text-spacing-trim")).toBe("trim-start");
    expect(paragraph.style.getPropertyValue("text-autospace")).toBe("normal");
    expect(paragraph.getAttribute("data-notepad-cjk-line-break-rule")).toBe("strict");
    expect(paragraph.style.getPropertyValue("line-break")).toBe("strict");
    expect(paragraph.getAttribute("data-notepad-line-spacing-mode")).toBe("exact");
    expect(paragraph.getAttribute("data-notepad-exact-line-spacing-pt")).toBe("20");
    expect(paragraph.style.lineHeight).toBe("20pt");
    expect(paragraph.style.overflow).toBe("visible");
    expect(paragraph.getAttribute("data-notepad-paragraph-direction")).toBe("rtl");
    expect(paragraph.getAttribute("dir")).toBe("rtl");
    expect(paragraph.style.direction).toBe("rtl");
    expect(paragraph.style.unicodeBidi).toBe("plaintext");
    expect(paragraph.getAttribute("data-notepad-compact-spacing")).toBe("true");
    expect(paragraph.style.marginTop).toBe("0px");
    expect(paragraph.style.marginBottom).toBe("0px");
    expect(paragraph.getAttribute("data-notepad-last-line-alignment")).toBe("center");
    expect(paragraph.style.textAlign).toBe("justify");
    expect(paragraph.style.textAlignLast).toBe("center");
    expect(paragraph.getAttribute("data-notepad-justification-mode")).toBe("interCharacter");
    expect(paragraph.style.getPropertyValue("text-justify")).toBe("inter-character");
    expect(paragraph.getAttribute("data-notepad-text-wrap-style")).toBe("pretty");
    expect(paragraph.style.getPropertyValue("text-wrap-style")).toBe("pretty");
    expect(paragraph.textContent).toBe(bilingual);
  });

  it("projects an explicit language mark for a 300-character English selection", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "平台治理 Platform governance requires accountable owners, traceable evidence, explicit review status, and predictable hyphenation for internationally understandable documentation. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "language-report", lineBreakMode: "standard", hyphenation: "auto" },
      content: [{
        type: "text", text: bilingual,
        marks: [
          { type: "textStyle", attrs: {
            language: "en-US", emphasisStyle: "sesame", emphasisPosition: "under",
            fontKerning: "normal", fontLigatures: "common",
            numericSpacing: "tabular", numericFigure: "lining",
            numericFraction: "diagonal", slashedZero: true
          } },
          { type: "underline", attrs: { underlineStyle: "wavy", underlineColor: "#c23030" } },
          { type: "strike", attrs: { strikeStyle: "double", strikeColor: "#1f5f99" } },
          { type: "highlight", attrs: { color: "#fff2a8" } }
        ]
      }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    const marked = container.querySelector('[data-notepad-language="en-US"]') as HTMLElement;
    expect(marked).toBeTruthy();
    expect(marked.getAttribute("lang")).toBe("en-US");
    expect(marked.getAttribute("data-notepad-emphasis-style")).toBe("sesame");
    expect(marked.getAttribute("data-notepad-emphasis-position")).toBe("under");
    expect(marked.style.textEmphasisStyle).toBe("filled sesame");
    expect(marked.style.textEmphasisPosition).toBe("under right");
    expect(marked.getAttribute("data-notepad-font-kerning")).toBe("normal");
    expect(marked.getAttribute("data-notepad-font-ligatures")).toBe("common");
    expect(marked.style.fontKerning).toBe("normal");
    expect(marked.style.fontVariantLigatures).toBe("common-ligatures");
    expect(marked.getAttribute("data-notepad-numeric-spacing")).toBe("tabular");
    expect(marked.getAttribute("data-notepad-numeric-figure")).toBe("lining");
    expect(marked.getAttribute("data-notepad-numeric-fraction")).toBe("diagonal");
    expect(marked.getAttribute("data-notepad-slashed-zero")).toBe("true");
    expect(marked.style.fontVariantNumeric).toBe("tabular-nums lining-nums diagonal-fractions slashed-zero");
    const underlined = container.querySelector('[data-notepad-underline-style="wavy"]') as HTMLElement;
    expect(underlined.textContent).toBe(bilingual);
    expect(underlined.getAttribute("data-notepad-underline-color")).toBe("#c23030");
    expect(underlined.style.textDecorationStyle).toBe("wavy");
    expect(underlined.style.textDecorationColor).toBe("#c23030");
    const struck = container.querySelector('[data-notepad-strike-style="double"]') as HTMLElement;
    expect(struck.textContent).toBe(bilingual);
    expect(struck.getAttribute("data-notepad-strike-color")).toBe("#1f5f99");
    expect(struck.style.textDecorationLine).toBe("line-through");
    expect(struck.style.textDecorationStyle).toBe("double");
    expect(struck.style.textDecorationColor).toBe("#1f5f99");
    const highlighted = container.querySelector('mark[data-color="#fff2a8"]') as HTMLElement;
    expect(highlighted).toBeTruthy();
    expect(highlighted.textContent).toBe(bilingual);
    expect(highlighted.style.backgroundColor).toBe("#fff2a8");
    expect(marked.textContent).toBe(bilingual);
  });

  it("renders Chinese phonetic ruby without flattening a 300-character bilingual source", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const remainder = " Governance requires accountable owners, traceable evidence, explicit review status, and predictable bilingual publication. ".repeat(5);
    expect(2 + remainder.length).toBeGreaterThanOrEqual(300);
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "ruby-browser" },
      content: [
        {
          type: "ruby",
          attrs: { nodeId: "ruby-browser-governance", annotation: "zhì lǐ" },
          content: [{ type: "text", text: "治理", marks: [{ type: "textStyle", attrs: { language: "zh-CN" } }] }]
        },
        { type: "text", text: remainder, marks: [{ type: "textStyle", attrs: { language: "en-US" } }] }
      ]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    const ruby = container.querySelector('ruby[data-notepad-ruby="zhì lǐ"]') as HTMLElement;
    expect(ruby).toBeTruthy();
    expect(ruby.querySelector(".notepad-ruby-base")?.textContent).toBe("治理");
    expect(ruby.querySelector("rt")?.textContent).toBe("zhì lǐ");
    expect(ruby.querySelector('[lang="zh-CN"]')?.textContent).toBe("治理");
    expect(container.querySelector('[lang="en-US"]')?.textContent).toBe(remainder);
  });

  it("switches canonical A5 and landscape Legal geometry for a bilingual report", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "标准纸张 Standard paper sizes keep 中文合同 Chinese contracts, English appendices, signatures 签署, and print geometry consistent. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageSize = "A5";
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "paper-report" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    let page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.getAttribute("data-page-size")).toBe("A5");
    expect(Number.parseFloat(page.style.width)).toBeLessThan(Number.parseFloat(page.style.height));

    act(() => buttonByExactText(container, "Layout").click());
    const paper = container.querySelector('[aria-label="Paper"]') as HTMLSelectElement;
    act(() => {
      paper.value = "Legal";
      paper.dispatchEvent(new Event("change", { bubbles: true }));
      buttonByExactText(container, "Landscape").click();
    });
    await flushPromises();
    page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.getAttribute("data-page-size")).toBe("Legal");
    expect(page.getAttribute("data-page-orientation")).toBe("landscape");
    expect(Number.parseFloat(page.style.width)).toBeGreaterThan(Number.parseFloat(page.style.height));
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(bilingual);
  });

  it("applies bounded custom millimetre paper geometry to a bilingual report", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "自定义版面 Custom paper supports specialized Chinese forms 中文表单, English certificates, signatures 签署, and archival print workflows. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageSize = "Custom";
    content.pageSetup.customWidthMm = 180.5;
    content.pageSetup.customHeightMm = 260.7;
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "custom-paper-report" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());
    const width = container.querySelector('[aria-label="Custom paper width (mm)"]') as HTMLInputElement;
    const height = container.querySelector('[aria-label="Custom paper height (mm)"]') as HTMLInputElement;
    expect(width.value).toBe("180.5");
    expect(height.value).toBe("260.7");

    const page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.getAttribute("data-page-size")).toBe("Custom");
    expect(Number.parseFloat(page.style.width) / Number.parseFloat(page.style.height))
      .toBeCloseTo(180.5 / 260.7, 3);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(bilingual);
  });

  it("switches Word-compatible JIS B4, JIS B5 and Executive paper sizes", async () => {
    const resource = notepadResource();
    const content = structuredClone(demoDocumentContent);
    const bilingual = "JIS 纸张与 Executive paper keep 中文报告, English appendices, signatures 签署, and governed print geometry consistent. ".repeat(4);
    expect(bilingual.length).toBeGreaterThanOrEqual(300);
    content.pageSetup.pageSize = "B5Jis";
    content.document.content = [{
      type: "paragraph",
      attrs: { nodeId: "word-paper-report" },
      content: [{ type: "text", text: bilingual }]
    }];
    resource.metadata.content = content;
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [resource], page: { limit: 100, nextCursor: null } });
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "Layout").click());

    const paper = container.querySelector('[aria-label="Paper"]') as HTMLSelectElement;
    expect(paper.value).toBe("B5Jis");
    let page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.getAttribute("data-page-size")).toBe("B5Jis");
    expect(Number.parseFloat(page.style.width) / Number.parseFloat(page.style.height)).toBeCloseTo(182 / 257, 3);

    act(() => setSelectValue(paper, "B4Jis"));
    await flushPromises();
    page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.getAttribute("data-page-size")).toBe("B4Jis");
    expect(Number.parseFloat(page.style.width) / Number.parseFloat(page.style.height)).toBeCloseTo(257 / 364, 3);

    act(() => {
      setSelectValue(paper, "Executive");
      buttonByExactText(container, "Landscape").click();
    });
    await flushPromises();
    page = container.querySelector(".notepad-page") as HTMLElement;
    expect(page.getAttribute("data-page-size")).toBe("Executive");
    expect(page.getAttribute("data-page-orientation")).toBe("landscape");
    expect(Number.parseFloat(page.style.width) / Number.parseFloat(page.style.height)).toBeCloseTo(266.7 / 184.15, 3);
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain(bilingual);
  });

  it("keeps the active document open when the parent refreshes the same project context", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderRefreshingProjectNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    expect(container.querySelector(".notepad-editor")).toBeTruthy();

    act(() => buttonByExactText(container, "Refresh project context").click());
    await flushPromises();

    expect(container.querySelector(".notepad-editor")).toBeTruthy();
    expect(apiGet).toHaveBeenCalledTimes(1);
  });

  it("previews governed bilingual text interchange before download or document replacement", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:notepad-markdown");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const downloadClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();

    act(() => buttonByExactText(container, "File").click());
    expect(buttonByExactText(container, "Import text")).toBeTruthy();
    act(() => buttonByExactText(container, "Markdown").click());
    const exportDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(exportDialog.textContent).toContain("Export preview");
    expect((exportDialog.querySelector('[aria-label="Text interchange preview"]') as HTMLTextAreaElement).value)
      .toContain("Company Support Policy");
    act(() => buttonByExactText(exportDialog, "Download").click());
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(downloadClick).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:notepad-markdown");

    const importText = `# 企业物流政策 Enterprise Logistics Policy

本政策用于验证 Notepad text interchange architecture。Customer service must verify order ID, delivery address, risk level, and tracking number before creating a shipment request. 华东区域标准件应在 24 小时内出库，remote regions should receive a promised lead time of 3–5 business days。异常发生后 2 小时内提交 incident report，并保留 audit evidence。

- **准确性 Accuracy**：物料编码和数量必须 double-check。
- 透明性 Transparency：延迟超过 12 小时应发送 bilingual notification。
- 安全性 Security：禁止在文档中记录 password、private key 或 access token。

1. 客户提交 refund request。
2. 运营团队核验 package status。
3. 财务团队完成 settlement。`;
    expect(importText.length).toBeGreaterThan(300);
    const file = new File([importText], "企业物流政策.md", { type: "text/markdown" });
    Object.defineProperty(file, "text", { value: async () => importText });
    const input = container.querySelector('[aria-label="Import text"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await flushPromises();
    const importDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(importDialog.textContent).toContain("Import preview");
    expect(importDialog.textContent).toContain("replaces the current document body");
    act(() => buttonByExactText(importDialog, "Replace document").click());
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("企业物流政策 Enterprise Logistics Policy");
    expect(container.querySelector(".notepad-prosemirror [data-node-id]")).toBeTruthy();
  });

  it("uses the platform DOCX adapter for reviewed bilingual export and import", async () => {
    apiGet.mockResolvedValueOnce({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const importedText = `企业物流与客户支持政策 Enterprise Logistics and Customer Support Policy。本文用于验证 Notepad 与平台 DOCX adapter 的职责边界：浏览器只上传原始文件并展示 review result，OOXML parsing、safe link validation、table mapping 与 loss diagnostics 全部由平台服务完成。客服团队收到 refund request 后，应先核对 order ID、delivery address、customer impact 和 evidence；物流团队必须在 24 小时内更新 tracking status，并在跨境、偏远地区或 extreme weather 场景下明确 revised ETA。任何 password、access token、private key 或未经授权的 personal data 都不得写入业务文档。When a shipment is delayed for more than 12 hours, the operator sends a bilingual notification, records the incident owner, and creates an auditable next action. 审核人员确认导入时，正文和根页面尺寸经过现有 ProseMirror/Yjs authority 一次性更新；页眉页脚仍由 Notepad 独立治理，不允许 DOCX client 绕过 contract 直接修改 JSON。`;
    expect(importedText.length).toBeGreaterThan(300);
    apiPost.mockImplementation(async (path: string) => {
      if (path.endsWith("/notepad-docx/export")) {
        return {
          kind: "foundry.notepad.docx.export",
          fileName: "Company Support Policy.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          byteLength: 4,
          contentBase64: "UEsDBA==",
          diagnostics: []
        };
      }
      if (path.endsWith("/notepad-docx/import-preview")) {
        return {
          kind: "foundry.notepad.docx.import-preview",
          fileName: "企业物流政策.docx",
          title: "企业物流政策 Enterprise Logistics Policy",
          document: {
            ...structuredClone(demoDocumentContent.document),
            content: [{
              type: "paragraph",
              attrs: { nodeId: "docx-import-paragraph-1" },
              content: [{ type: "text", text: importedText }]
            }]
          },
          pageSetup: { ...structuredClone(demoDocumentContent.pageSetup), orientation: "landscape" },
          diagnostics: [{ code: "unsupported-table-merge", count: 1 }]
        };
      }
      throw new Error(`Unexpected POST ${path}`);
    });
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:notepad-docx");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const downloadClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const container = renderNotepad();
    await flushPromises();
    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    act(() => buttonByExactText(container, "File").click());

    act(() => buttonByExactText(container, "Word DOCX").click());
    await flushPromises();
    const exportDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(exportDialog.textContent).toContain("Review Word export");
    expect(exportDialog.textContent).toContain("supported Word interchange subset");
    expect(apiPost.mock.calls[0]?.[0]).toBe("/api/projects/project-a/resources/doc-1/notepad-docx/export");
    expect((apiPost.mock.calls[0]?.[1] as { content: { document: unknown } }).content.document).toBeTruthy();
    act(() => buttonByExactText(exportDialog, "Save DOCX").click());
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(downloadClick).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:notepad-docx");

    const file = new File([new Uint8Array([80, 75, 3, 4])], "企业物流政策.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array([80, 75, 3, 4]).buffer });
    const input = container.querySelector('[aria-label="Word document"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await flushPromises();
    const importDialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(importDialog.textContent).toContain("Review Word import");
    expect(importDialog.textContent).toContain("merged table cells were flattened");
    expect((importDialog.querySelector('[aria-label="Extracted Word document content"]') as HTMLTextAreaElement).value)
      .toContain("Enterprise Logistics and Customer Support Policy");
    act(() => buttonByExactText(importDialog, "Replace document").click());
    expect(container.querySelector(".notepad-prosemirror")?.textContent).toContain("企业物流与客户支持政策");
    expect(apiPost.mock.calls[1]?.[0]).toBe("/api/projects/project-a/resources/doc-1/notepad-docx/import-preview");
  });

  it("restores the active document from the workspace route after a full Notepad remount", async () => {
    apiGet.mockResolvedValue({ kind: "platform_project_resources", items: [notepadResource()], page: { limit: 100, nextCursor: null } });
    const container = renderRemountingProjectNotepad();
    await flushPromises();

    act(() => rowByText(container, "Company Support Policy").click());
    await flushPromises();
    expect(window.location.search).toContain("notepadDocument=doc-1");

    act(() => buttonByExactText(container, "Remount Notepad").click());
    await flushPromises();

    expect(container.querySelector(".notepad-editor")).toBeTruthy();
    expect(apiGet).toHaveBeenCalledTimes(2);
  });
});

function renderNotepad(): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <NotepadTestHost>
        <Notepad authSession={null} projectContext={project} selection={null} onNavigate={() => undefined} />
      </NotepadTestHost>
    );
  });
  return container;
}

function renderRefreshingProjectNotepad(): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <NotepadTestHost>
        <RefreshingProjectNotepad />
      </NotepadTestHost>
    );
  });
  return container;
}

function renderRemountingProjectNotepad(): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <NotepadTestHost>
        <RemountingProjectNotepad />
      </NotepadTestHost>
    );
  });
  return container;
}

function RefreshingProjectNotepad() {
  const [contextVersion, setContextVersion] = useState(0);
  return (
    <>
      <button onClick={() => setContextVersion((current) => current + 1)}>Refresh project context</button>
      <Notepad
        authSession={null}
        projectContext={{ ...project, payload: { contextVersion } }}
        selection={null}
        onNavigate={() => undefined}
      />
    </>
  );
}

function RemountingProjectNotepad() {
  const [instance, setInstance] = useState(0);
  return (
    <>
      <button onClick={() => setInstance((current) => current + 1)}>Remount Notepad</button>
      <Notepad
        key={instance}
        authSession={null}
        projectContext={project}
        selection={null}
        onNavigate={() => undefined}
      />
    </>
  );
}

function NotepadTestHost({ children }: { children: ReactNode }) {
  const i18n = useMemo(() => createI18n("en-US"), []);
  const [actions, setActions] = useState<ReactNode | null>(null);
  const [crumb, setCrumb] = useState<ReactNode | null>(null);
  return (
    <I18nProvider value={i18n}>
      <ProductContextActionsProvider setActions={setActions} setCrumb={setCrumb} setMenu={() => undefined}>
        <div>{crumb}</div>
        <div>{actions}</div>
        {children}
      </ProductContextActionsProvider>
    </I18nProvider>
  );
}

function dispatchEditorClipboard(
  editor: HTMLElement,
  type: "copy" | "cut" | "paste",
  plainText = "",
  html = ""
): { data: Map<string, string>; defaultPrevented: boolean } {
  const data = new Map<string, string>();
  if (plainText) data.set("text/plain", plainText);
  if (html) data.set("text/html", html);
  const clipboardData = {
    clearData: (format?: string) => format ? data.delete(format) : data.clear(),
    getData: (format: string) => data.get(format) ?? "",
    setData: (format: string, value: string) => {
      data.set(format, value);
    }
  };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  act(() => editor.dispatchEvent(event));
  return { data, defaultPrevented: event.defaultPrevented };
}

function dispatchEditorShortcut(editor: HTMLElement, key: string, shiftKey = false, altKey = false): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    code: /^[0-9]$/u.test(key)
      ? `Digit${key}`
      : key === ">"
        ? "Period"
        : key === "<"
          ? "Comma"
          : key === "]"
            ? "BracketRight"
            : key === "["
              ? "BracketLeft"
          : key === "="
            ? "Equal"
          : `Key${key.toUpperCase()}`,
    ctrlKey: true,
    shiftKey,
    altKey,
    bubbles: true,
    cancelable: true
  });
  act(() => editor.dispatchEvent(event));
  return event;
}

async function flushPromises(): Promise<void> {
  await act(async () => Promise.resolve());
  // The first deferred editor import compiles the complete ProseMirror/Yjs
  // graph in Vitest. Yield separate act scopes so React can commit the resolved
  // Suspense boundary between polls.
  const deadline = Date.now() + 30_000;
  while (
    document.querySelector(".notepad-loading, .notepad-ai-loading, .notepad-dialog-loading")
    && Date.now() < deadline
  ) {
    await act(async () => {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 10));
    });
  }
  await act(async () => Promise.resolve());
}

async function waitForMockCalls(
  mock: { mock: { calls: unknown[][] } },
  expectedCalls: number
): Promise<void> {
  await act(async () => {
    const deadline = Date.now() + 1_000;
    while (mock.mock.calls.length < expectedCalls && Date.now() < deadline) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 10));
    }
  });
  expect(mock.mock.calls.length).toBeGreaterThanOrEqual(expectedCalls);
}

async function waitForSelector(container: HTMLElement, selector: string): Promise<void> {
  await act(async () => {
    const deadline = Date.now() + 1_000;
    while (!container.querySelector(selector) && Date.now() < deadline) {
      await new Promise((resolve) => globalThis.setTimeout(resolve, 10));
    }
  });
  expect(container.querySelector(selector)).toBeTruthy();
}

function rowByText(container: HTMLElement, text: string): HTMLTableRowElement {
  const row = Array.from(container.querySelectorAll("tr")).find((candidate) => candidate.textContent?.includes(text));
  if (!row) throw new Error(`Could not find document row containing ${text}`);
  return row;
}

function buttonByExactText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button"))
    .find((candidate) => candidate.textContent === text);
  if (!button) throw new Error(`Could not find button with text ${text}`);
  return button;
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function setTextAreaValue(input: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function selectEntireNotepadNode(container: HTMLElement, nodeId: string): HTMLElement {
  const editor = container.querySelector(".notepad-prosemirror") as HTMLElement | null;
  const node = container.querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement | null;
  if (!editor || !node) throw new Error(`Notepad node ${nodeId} was not rendered`);
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
  const first = textNodes[0];
  const last = textNodes.at(-1);
  if (!first || !last) throw new Error(`Notepad node ${nodeId} has no selectable text`);
  act(() => {
    editor.focus();
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.textContent?.length ?? 0);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  });
  return node;
}

function setEditorCaretInNode(container: HTMLElement, nodeId: string, offset: number): HTMLElement {
  const editor = container.querySelector(".notepad-prosemirror") as HTMLElement | null;
  const node = container.querySelector(`[data-node-id="${nodeId}"]`) as HTMLElement | null;
  const text = node?.firstChild;
  if (!editor || !node || !(text instanceof Text)) {
    throw new Error(`Notepad node ${nodeId} has no direct text caret target`);
  }
  if (offset < 0 || offset > text.data.length) throw new Error(`Invalid caret offset ${offset}`);
  act(() => {
    editor.focus();
    const range = document.createRange();
    range.setStart(text, offset);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  });
  return node;
}

function enableAiCoWrite(container: HTMLElement): void {
  act(() => buttonByExactText(container, "AI co-write: Off").click());
  const masterSwitch = container.querySelector('[aria-label="AI co-write master switch"]') as HTMLInputElement | null;
  if (!masterSwitch) throw new Error("AI co-write master switch not found");
  act(() => masterSwitch.click());
}

function checkboxByLabel(container: HTMLElement, text: string): HTMLInputElement {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) => candidate.textContent?.includes(text));
  const input = label?.querySelector('input[type="checkbox"]');
  if (!(input instanceof HTMLInputElement)) throw new Error(`Checkbox not found: ${text}`);
  return input;
}

function proposalStream(proposal: unknown): Response {
  const progress = {
    phase: "model",
    status: "running",
    message: "The governed platform model is generating."
  };
  return new Response(
    `event: progress\ndata: ${JSON.stringify(progress)}\n\nevent: result\ndata: ${JSON.stringify(proposal)}\n\n`,
    { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8" } }
  );
}

function notepadResource() {
  return {
    resourceId: "doc-1",
    projectId: "project-a",
    name: "Company Support Policy",
    kind: "file",
    resourceType: "runtime-notepad",
    status: "active",
    icon: "document",
    createdAt: "2026-06-17T00:00:00.000Z",
    createdBy: "Platform Admin",
    updatedAt: "2026-06-17T02:42:00.000Z",
    updatedBy: "Platform Admin",
    tags: ["notepad"],
    section: "notepad",
    metadata: {
      projectName: "AIP Agents",
      aipAssist: true,
      notepadStatus: "published",
      documentationTitle: "Company Support Policy",
      content: structuredClone(demoDocumentContent)
    }
  };
}
