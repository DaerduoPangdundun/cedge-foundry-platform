// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
  type MachineryRuntimeExploreResponse,
} from "#shared/machinery";
import { createMachinerySampleProcess } from "../domain/MachinerySampleProcess";
import { MachineryAnalysisPanel } from "./MachineryAnalysisPanel";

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
      className = "",
      icon,
      minimal: _minimal,
      small: _small,
      ...props
    }: Record<string, unknown>) => React.createElement(
      "button",
      {
        ...props,
        className: `${className}${active ? " bp6-active" : ""}`.trim(),
        "data-icon": icon,
        type: "button",
      },
      children as ReactNode,
    ),
    ButtonGroup: ({ children, fill: _fill, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      React.createElement("div", props, children),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    Icon: ({ icon, size, ...props }: { icon?: string; size?: number } & Record<string, unknown>) =>
      React.createElement("span", { ...props, "data-icon": icon, "data-size": size }),
    Tag: ({ children, minimal: _minimal, ...props }: { children?: ReactNode } & Record<string, unknown>) =>
      React.createElement("span", { ...props, className: "bp6-tag" }, children),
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

describe("MachineryAnalysisPanel", () => {
  it("places monitor metrics in a spaced semantic summary instead of the graph canvas", () => {
    const definition = createMachinerySampleProcess();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryAnalysisPanel
        conformance={{ conforming: 0, deviating: 0, deviatingProcessIds: [] }}
        definition={definition}
        events={[]}
        monitorSummary={{
          activeCases: 3,
          bottleneck: null,
          completedCases: 7,
          medianCycleMillis: 7_200_000,
        }}
        onClose={() => undefined}
        onHoverPath={() => undefined}
        outputBaselineProcessIds={[]}
        processObservations={[]}
        runtimeExplore={null}
        selection={null}
      />,
    ));

    const summary = container.querySelector('.machinery-analysis-monitor-metrics[aria-label="Monitor"]');
    expect(summary).not.toBeNull();
    expect(summary?.querySelectorAll(".machinery-analysis-monitor-metric")).toHaveLength(4);
    expect(container.querySelector(".machinery-analysis-panel-heading-copy > strong")?.textContent).toBe("Monitor");
    expect(container.querySelector(
      '.machinery-analysis-panel-heading-icon [data-icon="pulse"][data-size="16"]',
    )).not.toBeNull();
    expect(summary?.querySelector('[data-icon="pulse"][data-size="13"]')).not.toBeNull();
    expect(summary?.querySelector('[data-icon="tick-circle"][data-size="13"]')).not.toBeNull();
    expect(summary?.querySelector('[data-icon="time"][data-size="13"]')).not.toBeNull();
    expect(summary?.querySelector('[data-icon="path-search"][data-size="13"]')).not.toBeNull();
    expect(summary?.textContent).toContain("3");
    expect(summary?.textContent).toContain("7");
    expect(summary?.textContent).toContain("2h");
    expect(summary?.textContent).toContain("None");
  });

  it("uses semantic tabs and aligned arrows for analysis results", () => {
    const definition = createMachinerySampleProcess();
    const rootContainer = definition.containers.find((item) => !item.parentContainerId)!;
    const runtimeExplore: MachineryRuntimeExploreResponse = {
      ok: true,
      kind: "machinery_runtime_explore",
      generatedAt: "2026-08-14T00:00:00.000Z",
      projectId: "project",
      machineryResourceId: "machinery",
      definitionRevision: definition.revision,
      focusedProcessObjectId: rootContainer.processObjectId,
      conformance: {
        enabled: true,
        reason: "available",
        logObjectLimit: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
        logObjectCount: 1,
        bindingCounts: [],
      },
      processCount: 1,
      capabilities: {
        paths: { available: true },
        duration: { available: true },
      },
      paths: [{ id: "path-1", states: ["planned", "berthed", "completed"], count: 1, percentage: 1 }],
      duration: [{ label: "0–1h", minMillis: 0, maxExclusive: 3_600_000, count: 1 }],
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryAnalysisPanel
        conformance={{ conforming: 1, deviating: 0, deviatingProcessIds: [] }}
        definition={definition}
        events={[]}
        onClose={() => undefined}
        onHoverPath={() => undefined}
        outputBaselineProcessIds={[]}
        processObservations={[]}
        runtimeExplore={runtimeExplore}
        selection={null}
      />,
    ));

    expect(container.querySelector(
      '.machinery-analysis-panel-heading-icon [data-icon="panel-stats"][data-size="16"]',
    )).not.toBeNull();
    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
    expect(container.querySelector('#machinery-analysis-paths-tab')?.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelectorAll(
      '.machinery-path-arrow [data-icon="arrow-right"][data-size="12"]',
    )).toHaveLength(2);
    expect(container.querySelector('#machinery-analysis-paths-panel[role="tabpanel"]')).not.toBeNull();

    act(() => container?.querySelector<HTMLButtonElement>("#machinery-analysis-duration-tab")?.click());
    expect(container.querySelector('#machinery-analysis-duration-tab')?.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector('#machinery-analysis-duration-panel[role="tabpanel"]')).not.toBeNull();
  });
});
