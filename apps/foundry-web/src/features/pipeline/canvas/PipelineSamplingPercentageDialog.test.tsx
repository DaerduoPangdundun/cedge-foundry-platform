// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { I18nApi } from "../../../i18n";
import {
  PipelineSamplingPercentageDialog,
  type PipelineSamplingPercentageEditorState
} from "./PipelineSamplingPercentageDialog";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, disabled, onClick }: { children?: ReactNode; disabled?: boolean; onClick?: () => void }) =>
    createElement("button", { disabled, onClick, type: "button" }, children),
  Dialog: ({ children, isOpen, title }: { children?: ReactNode; isOpen?: boolean; title?: ReactNode }) => isOpen
    ? createElement("div", { role: "dialog" }, createElement("h2", null, title), children)
    : null,
  DialogBody: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  DialogFooter: ({ actions }: { actions?: ReactNode }) => createElement("footer", null, actions),
  FormGroup: ({ children, helperText, label }: { children?: ReactNode; helperText?: ReactNode; label?: ReactNode }) =>
    createElement("label", null, label, children, createElement("small", null, helperText)),
  InputGroup: ({ onChange, value }: { onChange?: (event: { currentTarget: HTMLInputElement }) => void; value?: string }) =>
    createElement("input", { onChange, value })
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("PipelineSamplingPercentageDialog", () => {
  it("saves a valid custom percentage and rejects values outside 1-100", () => {
    const onChange = vi.fn<(editor: PipelineSamplingPercentageEditorState) => void>();
    const onSave = vi.fn<(percentage: number) => void>();
    render({ value: "25" }, onChange, onSave);

    const input = container?.querySelector("input");
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(buttonByText("Save").disabled).toBe(false);

    act(() => changeInputValue(input as HTMLInputElement, "101"));
    expect(onChange).toHaveBeenCalledWith({ value: "101" });
    rerender({ value: "101" }, onChange, onSave);
    expect(buttonByText("Save").disabled).toBe(true);

    act(() => changeInputValue(input as HTMLInputElement, "37"));
    rerender({ value: "37" }, onChange, onSave);
    expect(buttonByText("Save").disabled).toBe(false);
    act(() => buttonByText("Save").click());
    expect(onSave).toHaveBeenCalledWith(37);
  });

  it("does not render when the editor is closed", () => {
    render(null, vi.fn(), vi.fn());
    expect(container?.querySelector("[role='dialog']")).toBeNull();
  });
});

function render(
  editor: PipelineSamplingPercentageEditorState | null,
  onChange: (editor: PipelineSamplingPercentageEditorState) => void,
  onSave: (percentage: number) => void
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <PipelineSamplingPercentageDialog
        editor={editor}
        i18n={testI18n()}
        onChange={onChange}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
  });
}

function rerender(
  editor: PipelineSamplingPercentageEditorState | null,
  onChange: (editor: PipelineSamplingPercentageEditorState) => void,
  onSave: (percentage: number) => void
) {
  act(() => {
    root?.render(
      <PipelineSamplingPercentageDialog
        editor={editor}
        i18n={testI18n()}
        onChange={onChange}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
  });
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent === text);
  expect(button).toBeInstanceOf(HTMLButtonElement);
  return button as HTMLButtonElement;
}

function changeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function testI18n(): I18nApi {
  const labels: Record<string, string> = {
    "common.cancel": "Cancel",
    "common.save": "Save",
    "pipeline.context.sampling.configurePercentage": "Configure percentage",
    "pipeline.context.sampling.percentageHelp": "Enter a value from 1 to 100.",
    "pipeline.context.sampling.percentageLabel": "Percentage"
  };
  return { locale: "en-US", t: (key: string) => labels[key] ?? key } as I18nApi;
}
