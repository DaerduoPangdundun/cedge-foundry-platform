// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { WorkflowLineageModeRail } from "./WorkflowLineageModeRail";

vi.mock("@blueprintjs/core", () => ({
  Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkflowLineageModeRail", () => {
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

  it("keeps the official compact mode rail without duplicate resource and history tabs", () => {
    const callbacks = {
      onBranchPanelToggle: vi.fn(),
      onDetailsPanelToggle: vi.fn(),
      onGraphOpen: vi.fn(),
      onMarketplacePanelToggle: vi.fn(),
      onSearchOpen: vi.fn()
    };

    act(() => root.render(
      <WorkflowLineageModeRail
        branchPanelOpen={false}
        branchResourceCount={138}
        detailsAvailable
        detailsPanelOpen={false}
        i18n={createI18n("en-US")}
        marketplacePanelOpen={false}
        searchActive={false}
        {...callbacks}
      />
    ));

    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons).toHaveLength(5);
    expect(container.querySelector('[aria-label="Resources"]')).toBeNull();
    expect(container.querySelector('[aria-label="History"]')).toBeNull();
    expect(container.textContent).toContain("138");

    act(() => buttons.forEach((button) => button.click()));
    expect(callbacks.onGraphOpen).toHaveBeenCalledOnce();
    expect(callbacks.onSearchOpen).toHaveBeenCalledOnce();
    expect(callbacks.onBranchPanelToggle).toHaveBeenCalledOnce();
    expect(callbacks.onDetailsPanelToggle).toHaveBeenCalledOnce();
    expect(callbacks.onMarketplacePanelToggle).toHaveBeenCalledOnce();
  });

  it("keeps Selection details unavailable until a graph node is selected", () => {
    act(() => root.render(
      <WorkflowLineageModeRail
        branchPanelOpen={false}
        branchResourceCount={0}
        detailsAvailable={false}
        detailsPanelOpen={false}
        i18n={createI18n("en-US")}
        marketplacePanelOpen={false}
        searchActive={false}
        onBranchPanelToggle={vi.fn()}
        onDetailsPanelToggle={vi.fn()}
        onGraphOpen={vi.fn()}
        onMarketplacePanelToggle={vi.fn()}
        onSearchOpen={vi.fn()}
      />
    ));

    expect(container.querySelector<HTMLButtonElement>("[data-testid='workflow-lineage-scope-toggle']")?.disabled).toBe(true);
  });
});
