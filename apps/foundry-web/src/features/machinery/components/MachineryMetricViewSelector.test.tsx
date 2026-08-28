// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMachinerySampleProcess } from "../domain/MachinerySampleProcess";
import { MachineryMetricViewSelector } from "./MachineryMetricViewSelector";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    HTMLSelect: ({
      children,
      fill: _fill,
      minimal: _minimal,
      ...props
    }: { children?: ReactNode } & Record<string, unknown>) =>
      React.createElement("select", props, children),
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

describe("MachineryMetricViewSelector", () => {
  it("keeps metric switching in one compact labeled control", () => {
    const definition = createMachinerySampleProcess();
    const views = definition.analysis.metricViews;
    const onSelect = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryMetricViewSelector
        activeViewId={views[0]!.id}
        onSelect={onSelect}
        views={views}
      />,
    ));

    expect(container.querySelector(
      '.machinery-metric-view-bar-label [data-icon="chart"][data-size="14"]',
    )).not.toBeNull();
    const select = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Metric views"]',
    );
    expect(select?.value).toBe(views[0]!.id);
    expect(select?.options).toHaveLength(views.length);

    act(() => {
      if (!select) return;
      select.value = views[1]!.id;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onSelect).toHaveBeenCalledWith(views[1]!.id);
  });
});
