// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/context";
import { buildSimulationSystemDraftPlanningPanelData } from "./clients";
import { readySimulationCapabilities } from "./clients/simulationSystemDraftTestCapabilities";
import { planSimulationSystemDraftProfiles } from "./clients/simulationSystemDraftPlanningOrchestrator";
import { snapshotSimulationSystemDraftPlanning } from "./clients/simulationSystemDraftPlanningSnapshot";
import { SimulationSystemDraftPlanningPanel } from "./SimulationSystemDraftPlanningPanel";
import { simulationPlanningTestI18n } from "./testing/simulationPlanningTestI18n";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      children,
      onClick
    }: {
      children?: ReactNode;
      onClick?: () => void;
    }) => React.createElement("button", { onClick, type: "button" }, children),
    Card: ({
      children,
      compact: _compact,
      ...props
    }: {
      children?: ReactNode;
      compact?: boolean;
      [key: string]: unknown;
    }) => React.createElement("div", props, children),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    Intent: {
      DANGER: "danger",
      SUCCESS: "success",
      WARNING: "warning"
    },
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", { "data-tag": "true" }, children)
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("SimulationSystemDraftPlanningPanel", () => {
  it("renders a ready planning summary without executing a simulation run", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const container = renderPanel(<SimulationSystemDraftPlanningPanel data={data} />);

    expect(container.textContent).toContain("Planning readiness");
    expect(container.textContent).toContain("Basic closed-loop planning can start.");
    expect(container.textContent).toContain("Simulation planning pipeline is ready");
    expect(container.textContent).toContain("Basic");
    expect(container.textContent).toContain("Report valid (0 issues)");
    expect(container.textContent).toContain("target");
    expect(container.textContent).toContain("fixtures");
    expect(container.textContent).toContain("runtime");
    expect(container.textContent).toContain("store");
    expect(container.textContent).not.toContain("Regression policy");
    expect(container.querySelector(".simulation-planning-panel")?.getAttribute("role")).toBe("region");
    expect(container.querySelectorAll(".simulation-planning-panel__metric")).toHaveLength(5);
    expect(container.querySelectorAll(".simulation-planning-panel__section")).toHaveLength(2);
  });

  it("renders degraded runtime surfaces and fixture upgrade guidance", () => {
    const data = buildSimulationSystemDraftPlanningPanelData(
      readySimulationCapabilities({ workersStatus: "not_ready" }),
      {
        fixtureKeys: ["city_block"],
        targetLevel: "async_ready"
      }
    );

    const container = renderPanel(<SimulationSystemDraftPlanningPanel data={data} />);

    expect(container.textContent).toContain("degraded");
    expect(container.textContent).toContain("Upgrade fixtures or runtime surfaces toward the target.");
    expect(container.textContent).toContain("workers");
    expect(container.textContent).toContain("not ready");
  });

  it("copies the current planning snapshot for baseline review", () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const container = renderPanel(<SimulationSystemDraftPlanningPanel data={data} />);
    const button = [...container.querySelectorAll("button")].find((candidate) =>
      candidate.textContent?.includes("Copy snapshot")
    );

    expect(button).toBeTruthy();
    act(() => button?.click());

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain('"targetLevel": "basic_ready"');
    expect(writeText.mock.calls[0]?.[0]).toContain('"version": 1');
  });

  it("copies the current planning report for closed-loop audit review", () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });

    const container = renderPanel(<SimulationSystemDraftPlanningPanel data={data} />);
    const button = [...container.querySelectorAll("button")].find((candidate) =>
      candidate.textContent?.includes("Copy report")
    );

    expect(button).toBeTruthy();
    act(() => button?.click());

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0]).toContain('"kind": "simulation_system_draft_planning_report"');
    expect(writeText.mock.calls[0]?.[0]).toContain('"status": "ready"');
    expect(writeText.mock.calls[0]?.[0]).toContain('"snapshot"');
    expect(writeText.mock.calls[0]?.[0]).toContain('"version": 1');
  });

  it("renders snapshot regression policy details when a baseline is supplied", () => {
    const previousSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        fixtureKeys: ["pipeline_table_extraction"],
        targetLevel: "basic_ready"
      })
    );
    const data = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      baselineSource: "report",
      fixtureKeys: ["pipeline_table_extraction", "city_block"],
      previousSnapshot,
      targetLevel: "basic_ready"
    });

    const container = renderPanel(<SimulationSystemDraftPlanningPanel data={data} />);

    expect(container.textContent).toContain("Regression policy");
    expect(container.textContent).toContain("Baseline may be accepted.");
    expect(container.textContent).toContain("warn");
    expect(container.textContent).toContain("total changes");
    expect(container.textContent).toContain("severity: info");
    expect(container.textContent).toContain("target changed: No");
    expect(container.textContent).toContain("baseline source: report");
    expect(container.textContent).toContain("simulation profile changes");
  });
});

function renderPanel(element: ReactNode): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(<I18nProvider value={simulationPlanningTestI18n}>{element}</I18nProvider>);
  });
  return container;
}
