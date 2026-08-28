// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineryModeTabs } from "./MachineryModeTabs";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      active,
      children,
      icon,
      small: _small,
      ...props
    }: Record<string, unknown>) => React.createElement(
      "button",
      { ...props, "data-active": active, "data-icon": icon, type: "button" },
      children as ReactNode,
    ),
    ButtonGroup: ({
      children,
      minimal: _minimal,
      ...props
    }: Record<string, unknown>) => React.createElement("div", props, children as ReactNode),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("MachineryModeTabs", () => {
  it("renders an accessible, icon-stable mode switcher", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const onSelect = vi.fn();

    act(() => root?.render(
      <MachineryModeTabs activeMode="design" dataConfigured={false} onSelect={onSelect} />,
    ));

    const tablist = container.querySelector('[role="tablist"]');
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tablist?.getAttribute("aria-label")).toBe("Process modes");
    expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "Design",
      "Mine",
      "Analyze",
      "Monitor",
    ]);
    expect(tabs.map((tab) => tab.dataset.icon)).toEqual([
      "edit",
      "heat-grid",
      "panel-stats",
      "pulse",
    ]);
    expect(tabs.map((tab) => tab.disabled)).toEqual([false, true, true, true]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]?.title).toBe("Connect process or log object data before opening this mode.");
    act(() => tabs[0]?.click());
    expect(onSelect).toHaveBeenCalledWith("design");
  });
});
