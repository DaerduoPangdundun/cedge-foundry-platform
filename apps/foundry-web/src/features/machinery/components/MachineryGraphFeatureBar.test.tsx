// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MachineryGraphFeatureState } from "./MachineryGraphFeatureBar";
import { MachineryGraphFeatureBar } from "./MachineryGraphFeatureBar";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      active: _active,
      icon,
      minimal: _minimal,
      small: _small,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) =>
      React.createElement(
        "button",
        { ...props, type: "button" },
        icon ? React.createElement("span", { "data-icon": icon }) : null,
        props.children,
      ),
    ButtonGroup: ({ children, className, minimal: _minimal }: { children?: ReactNode; className?: string; minimal?: boolean }) =>
      React.createElement("div", { className }, children),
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

const allFeatures: MachineryGraphFeatureState = {
  conformanceFiltering: true,
  showTransitionNodes: true,
  showSubprocesses: true,
  showDeviations: false,
};

describe("MachineryGraphFeatureBar", () => {
  it("exposes official graph feature toggles without editing the definition", () => {
    const onChange = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphFeatureBar onChange={onChange} value={allFeatures} />,
    ));

    const buttons = [...container.querySelectorAll("button")];
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull();
    expect([...container.querySelectorAll("[data-icon]")].map((icon) => icon.getAttribute("data-icon")))
      .toEqual(["filter-list", "play", "inheritance", "warning-sign"]);
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Conformance filtering",
      "Show transition nodes",
      "Show subprocesses",
      "Show deviations",
    ]);
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Conformance filtering",
      "Show transition nodes",
      "Show subprocesses",
      "Show deviations",
    ]);
    act(() => buttons[1]?.click());
    expect(onChange).toHaveBeenCalledWith({ showTransitionNodes: false });
    act(() => buttons[3]?.click());
    expect(onChange).toHaveBeenCalledWith({ showDeviations: true });
  });

  it("disables conformance when the governed log limit is exceeded", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphFeatureBar
        conformanceAvailable={false}
        conformanceLimit={1_000_000}
        onChange={vi.fn()}
        value={allFeatures}
      />,
    ));

    const button = container.querySelector<HTMLButtonElement>("button");
    expect(button?.disabled).toBe(true);
    expect(button?.title).toContain("1,000,000");
  });
});
