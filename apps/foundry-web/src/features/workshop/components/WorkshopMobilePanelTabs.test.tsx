// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkshopMobilePanelTabs, type WorkshopMobilePanelItem } from "./WorkshopMobilePanelTabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WorkshopMobilePanelTabs", () => {
  afterEach(() => document.body.replaceChildren());

  it("keeps the high-frequency panels visible and moves the rest into More", () => {
    const onPanelChange = vi.fn();
    const items: WorkshopMobilePanelItem[] = [
      { id: "apps", icon: "applications", label: "Applications" },
      { id: "overview", icon: "document", label: "Overview" },
      { id: "pages", icon: "page-layout", label: "Pages" },
      { id: "data", icon: "database", label: "Data" },
      { id: "layers", icon: "layers", label: "Layers" },
      { id: "objects", icon: "cube", label: "Objects" },
      { id: "settings", icon: "cog", label: "Settings" },
    ];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    act(() => root.render(
      <WorkshopMobilePanelTabs
        activePanel="overview"
        items={items}
        moreLabel="More panels"
        onPanelChange={onPanelChange}
      />,
    ));

    expect(container.querySelectorAll(".workshop-mobile-panel-tabs > .bp6-button")).toHaveLength(3);
    expect(container.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.getAttribute("aria-current")).toBe("page");
    const moreButton = container.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
    act(() => moreButton?.click());
    expect(document.body.textContent).toContain("Overview");
    const settings = [...document.querySelectorAll<HTMLButtonElement>(".bp6-menu-item")]
      .find((button) => button.textContent?.includes("Settings"));
    act(() => settings?.click());
    expect(onPanelChange).toHaveBeenCalledWith("settings");
    act(() => root.unmount());
  });
});
