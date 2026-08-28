// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkshopLayoutNode } from "#shared/workshop";
import { WorkshopNestedPreviewTabs } from "./WorkshopNestedPreviewTabs";

describe("Workshop nested preview tabs", () => {
  afterEach(() => document.body.replaceChildren());

  it("moves selection and focus with arrow keys", async () => {
    const node: Extract<WorkshopLayoutNode, { kind: "tabs" }> = {
      id: "tabs",
      kind: "tabs",
      selectedTabVariableId: "",
      tabs: [
        { id: "first", title: "First", content: { id: "first-content", kind: "container", direction: "rows", children: [] } },
        { id: "second", title: "Second", content: { id: "second-content", kind: "container", direction: "rows", children: [] } },
      ],
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<WorkshopNestedPreviewTabs
      emptyMessage="No tabs"
      label="Preview tabs"
      node={node}
      render={(content) => <div data-testid="tab-content">{content.id}</div>}
    />));

    const tabs = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    tabs()[0].focus();
    await act(async () => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowRight" }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(tabs().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    expect(container.querySelector('[role="tabpanel"]')?.getAttribute("aria-labelledby")).toBe("workshop-tab-second");
    expect(document.activeElement).toBe(tabs()[1]);
    act(() => root.unmount());
  });
});
