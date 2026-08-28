// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type ReactNode
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageGraphToolbarSettings } from "./WorkflowLineageGraphToolbarSettings";

vi.mock("@blueprintjs/core", () => ({
  Button: ({ active: _active, icon: _icon, small: _small, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    small?: boolean;
  }) => <button type="button" {...props} />,
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
  Menu: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MenuItem: ({ active: _active, icon: _icon, text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    icon?: string;
    text?: ReactNode;
  }) => <button type="button" {...props}>{text}</button>,
  Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) => <>{children}{content}</>
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageGraphToolbarSettings", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("keeps secondary graph tools available behind one settings control", async () => {
    const onResetLayout = vi.fn();
    const onFocusBranchResources = vi.fn();
    const onOpenHistory = vi.fn();
    const onOpenResources = vi.fn();
    const onTogglePreview = vi.fn();
    await act(async () => {
      root.render(
        <WorkflowLineageGraphToolbarSettings
          aipUsageAvailable
          aipUsagePanelOpen={false}
          i18n={createI18n("en-US")}
          previewCollapsed
          onAipUsageToggle={() => undefined}
          onFocusBranchResources={onFocusBranchResources}
          onOpenHistory={onOpenHistory}
          onOpenResources={onOpenResources}
          onResetLayout={onResetLayout}
          onTogglePreview={onTogglePreview}
        />
      );
    });

    expect(container.querySelector('button[aria-label="Settings"]')).toBeTruthy();
    expect(container.textContent).toContain("Reset");
    expect(container.textContent).toContain("Resources on branch");
    expect(container.textContent).toContain("Resources");
    expect(container.textContent).toContain("History");
    expect(container.textContent).toContain("Show preview");
    expect(container.textContent).not.toContain("Presentation");
    expect(container.textContent).not.toContain("Keyboard shortcuts");

    const reset = buttonByText("Reset");
    const branchResources = buttonByText("Resources on branch");
    const showPreview = buttonByText("Show preview");
    const resources = buttonByText("Resources");
    const history = buttonByText("History");
    await act(async () => {
      reset.click();
      branchResources.click();
      resources.click();
      history.click();
      showPreview.click();
    });
    expect(onResetLayout).toHaveBeenCalledOnce();
    expect(onFocusBranchResources).toHaveBeenCalledOnce();
    expect(onOpenResources).toHaveBeenCalledOnce();
    expect(onOpenHistory).toHaveBeenCalledOnce();
    expect(onTogglePreview).toHaveBeenCalledOnce();
  });

  function buttonByText(text: string): HTMLButtonElement {
    const button = Array.from(container.querySelectorAll("button"))
      .find((candidate) => candidate.textContent === text);
    if (!button) throw new Error(`button not found: ${text}`);
    return button;
  }
});
