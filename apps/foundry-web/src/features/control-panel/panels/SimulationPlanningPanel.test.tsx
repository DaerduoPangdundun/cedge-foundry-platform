// @vitest-environment happy-dom

import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../../i18n/context";
import { simulationPlanningTestI18n } from "../../simulation/testing/simulationPlanningTestI18n";
import { ControlPanelSimulationPlanning } from "./SimulationPlanningPanel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Tag: ({ children }: { children?: ReactNode }) => <span data-tag="true">{children}</span>
}));

vi.mock("../../simulation/SimulationSystemDraftPlanningPanelLoader", () => ({
  SimulationSystemDraftPlanningPanelLoader: () => <div data-testid="simulation-planning-loader" />
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("ControlPanelSimulationPlanning", () => {
  it("uses the shared Control Panel page chrome and bounded content body", () => {
    const container = renderPanel(<ControlPanelSimulationPlanning />);

    expect(container.querySelector(".control-panel-home-header h1")?.textContent).toBe("Simulation planning");
    expect(container.querySelector(".control-panel-home-body.control-panel-simulation-planning-body")).toBeTruthy();
    expect(container.querySelector('[data-testid="simulation-planning-loader"]')).toBeTruthy();
    expect(container.textContent).toContain("Read-only planning");
  });
});

function renderPanel(element: ReactNode): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => root.render(<I18nProvider value={simulationPlanningTestI18n}>{element}</I18nProvider>));
  return container;
}
