// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineryMiningSummary } from "./MachineryMiningSummary";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Icon: ({ icon, size, ...props }: { icon?: string; size?: number } & Record<string, unknown>) =>
      React.createElement("span", { ...props, "data-icon": icon, "data-size": size }),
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

describe("MachineryMiningSummary", () => {
  it("distinguishes discovered states and transitions with the shared icon contract", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(<MachineryMiningSummary stateCount={0} transitionCount={3} />));

    const items = [...container.querySelectorAll(".machinery-mining-summary-item")];
    expect(items.map((item) => item.getAttribute("data-machinery-mining-kind")))
      .toEqual(["state", "transition"]);
    expect(items.map((item) => item.getAttribute("data-empty"))).toEqual(["true", "false"]);
    expect([...container.querySelectorAll("[data-icon]")].map((icon) => icon.getAttribute("data-icon")))
      .toEqual(["new-object", "play"]);
    expect([...container.querySelectorAll("[data-icon]")].map((icon) => icon.getAttribute("data-size")))
      .toEqual(["14", "14"]);
    expect(container.textContent).toContain("0discovered states");
    expect(container.textContent).toContain("3discovered transitions");
  });
});
