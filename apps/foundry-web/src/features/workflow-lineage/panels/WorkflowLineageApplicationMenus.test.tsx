// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type ReactNode,
  type TableHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageApplicationMenus } from "./WorkflowLineageApplicationMenus";

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    icon: _icon,
    intent: _intent,
    minimal: _minimal,
    rightIcon: _rightIcon,
    small: _small,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    intent?: string;
    minimal?: boolean;
    rightIcon?: string;
    small?: boolean;
    text?: ReactNode;
  }) => <button type="button" {...props}>{children ?? text}</button>,
  Dialog: ({ children, isOpen, title }: { children?: ReactNode; isOpen?: boolean; title?: ReactNode }) => (
    isOpen ? <div role="dialog" aria-label={String(title)}>{children}</div> : null
  ),
  DialogBody: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ actions }: { actions?: ReactNode }) => <footer>{actions}</footer>,
  HTMLTable: ({
    bordered: _bordered,
    compact: _compact,
    striped: _striped,
    ...props
  }: TableHTMLAttributes<HTMLTableElement> & {
    bordered?: boolean;
    compact?: boolean;
    striped?: boolean;
  }) => <table {...props} />,
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuItem: ({
    icon: _icon,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    text?: ReactNode;
  }) => <button type="button" {...props}>{text}</button>,
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => <>{children}{content}</>
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageApplicationMenus", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("uses the official File menu for graph persistence actions", () => {
    const onSaveLayoutSnapshot = vi.fn();
    const onOpenSavedGraph = vi.fn();
    const onCopySavedGraphLink = vi.fn();
    const onExportGraphSvg = vi.fn();

    act(() => root.render(
      <WorkflowLineageApplicationMenus
        graphSaving={false}
        i18n={createI18n("en-US")}
        savedGraphAvailable
        shareCopied={false}
        onCopySavedGraphLink={onCopySavedGraphLink}
        onExportGraphSvg={onExportGraphSvg}
        onOpenSavedGraph={onOpenSavedGraph}
        onSaveLayoutSnapshot={onSaveLayoutSnapshot}
      />
    ));

    expect(buttonByText("File")).toBeTruthy();
    act(() => {
      buttonByText("Save graph").click();
      buttonByText("Open saved graph").click();
      buttonByText("Copy saved graph link").click();
      buttonByText("Export graph to SVG").click();
    });
    expect(onSaveLayoutSnapshot).toHaveBeenCalledOnce();
    expect(onOpenSavedGraph).toHaveBeenCalledOnce();
    expect(onCopySavedGraphLink).toHaveBeenCalledOnce();
    expect(onExportGraphSvg).toHaveBeenCalledOnce();
  });

  it("opens the complete hotkey reference through Help > View hotkeys", () => {
    act(() => root.render(
      <WorkflowLineageApplicationMenus
        graphSaving={false}
        i18n={createI18n("en-US")}
        savedGraphAvailable={false}
        shareCopied={false}
        onCopySavedGraphLink={() => undefined}
        onExportGraphSvg={() => undefined}
        onOpenSavedGraph={() => undefined}
        onSaveLayoutSnapshot={() => undefined}
      />
    ));

    expect(buttonByText("Help")).toBeTruthy();
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    act(() => buttonByText("View hotkeys").click());

    const dialog = container.querySelector('[role="dialog"][aria-label="Keyboard shortcuts"]');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain("macOS");
    expect(dialog?.textContent).toContain("Windows");
    expect(dialog?.textContent).toContain("Select all upstream or downstream");
    expect(dialog?.textContent).toContain("Previous frame");
  });

  function buttonByText(text: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === text);
    if (!button) throw new Error(`button not found: ${text}`);
    return button;
  }
});
