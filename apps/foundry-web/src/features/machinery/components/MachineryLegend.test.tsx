// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MachineryLegend } from "./MachineryLegend";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Icon: ({ icon, ...props }: { icon?: string } & Record<string, unknown>) =>
      React.createElement("span", { ...props, "data-icon": icon } as Record<string, unknown>),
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

describe("MachineryLegend", () => {
  it("renders one aligned marker for every graph status", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(<MachineryLegend />));

    expect(container.querySelector('[data-icon="key"]')).not.toBeNull();
    expect(container.querySelectorAll(".machinery-legend-row")).toHaveLength(3);
    expect(container.querySelector(".machinery-legend-mark.is-defined")).not.toBeNull();
    expect(container.querySelector(".machinery-legend-mark.is-discovered")).not.toBeNull();
    expect(container.querySelector(".machinery-legend-mark.is-unobserved")).not.toBeNull();
  });
});
