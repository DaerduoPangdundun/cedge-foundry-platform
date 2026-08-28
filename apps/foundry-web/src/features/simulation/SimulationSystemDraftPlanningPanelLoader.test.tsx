// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n/context";
import {
  buildSimulationSystemDraftPlanningPanelData,
  buildSimulationSystemDraftPlanningReport
} from "./clients";
import { readySimulationCapabilities } from "./clients/simulationSystemDraftTestCapabilities";
import { runSimulationSystemDraftPlanningPipeline } from "./clients/simulationSystemDraftPlanningPipeline";
import { SimulationSystemDraftPlanningPanelLoader } from "./SimulationSystemDraftPlanningPanelLoader";
import { simulationPlanningTestI18n } from "./testing/simulationPlanningTestI18n";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const loadPanelDataMock = vi.fn();

vi.mock("./clients", async () => {
  const actual = await vi.importActual<typeof import("./clients")>("./clients");
  return {
    ...actual,
    loadSimulationSystemDraftPlanningPanelData: (...args: unknown[]) => loadPanelDataMock(...args)
  };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      children,
      icon: _icon,
      loading: _loading,
      minimal: _minimal,
      small: _small,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & {
      icon?: string;
      loading?: boolean;
      minimal?: boolean;
      small?: boolean;
    }) => (
      React.createElement("button", props, children)
    ),
    ButtonGroup: ({
      children,
      minimal: _minimal,
      ...props
    }: {
      children?: ReactNode;
      minimal?: boolean;
      [key: string]: unknown;
    }) => React.createElement("div", props, children),
    Callout: ({ children, title }: { children?: ReactNode; title?: string }) => (
      React.createElement("div", { role: "alert" }, title, children)
    ),
    Card: ({ children, ...props }: { children?: ReactNode; [key: string]: unknown }) => (
      React.createElement("div", props, children)
    ),
    Collapse: ({ children, isOpen }: { children?: ReactNode; isOpen?: boolean }) => (
      isOpen ? React.createElement("div", null, children) : null
    ),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    Intent: {
      DANGER: "danger",
      SUCCESS: "success",
      WARNING: "warning"
    },
    Spinner: () => React.createElement("span", { "data-spinner": "true" }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", { "data-tag": "true" }, children),
    TextArea: ({
      fill: _fill,
      ...props
    }: TextareaHTMLAttributes<HTMLTextAreaElement> & { fill?: boolean }) => React.createElement("textarea", props)
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  loadPanelDataMock.mockReset();
});

describe("SimulationSystemDraftPlanningPanelLoader", () => {
  it("loads panel data and renders the read-only planning panel", async () => {
    loadPanelDataMock.mockResolvedValue(buildSimulationSystemDraftPlanningPanelData(
      readySimulationCapabilities(),
      { fixtureKeys: ["pipeline_table_extraction"], targetLevel: "basic_ready" }
    ));

    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader />);
    await flushPromises();

    expect(loadPanelDataMock).toHaveBeenCalledTimes(1);
    expect(loadPanelDataMock).toHaveBeenCalledWith(expect.objectContaining({ targetLevel: "async_ready" }));
    expect(container.textContent).toContain("Planning readiness");
    expect(container.textContent).toContain("Basic closed-loop planning can start.");
    expect(container.textContent).not.toContain("Baseline snapshot or report JSON");
    expect(container.textContent).toContain("No baseline");
    expect(buttonWithText(container, "Compare baseline")?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector(".simulation-planning-panel-loader__configuration")).toBeTruthy();
    expect(buttonWithText(container, "Async")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows an error callout when the read-only planning load fails", async () => {
    loadPanelDataMock.mockRejectedValue(new Error("capabilities unavailable"));

    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader />);
    await flushPromises();

    expect(container.textContent).toContain("Simulation planning failed");
    expect(container.textContent).toContain("capabilities unavailable");
  });

  it("can stay idle until refresh is clicked", async () => {
    loadPanelDataMock.mockResolvedValue(buildSimulationSystemDraftPlanningPanelData(
      readySimulationCapabilities(),
      { fixtureKeys: ["pipeline_table_extraction"], targetLevel: "basic_ready" }
    ));

    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader autoLoad={false} />);
    expect(loadPanelDataMock).not.toHaveBeenCalled();

    act(() => {
      buttonWithText(container, "Refresh")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(loadPanelDataMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Planning readiness");
  });

  it("reloads read-only planning when the target maturity changes", async () => {
    loadPanelDataMock.mockResolvedValue(buildSimulationSystemDraftPlanningPanelData(
      readySimulationCapabilities(),
      { fixtureKeys: ["pipeline_table_extraction"], targetLevel: "basic_ready" }
    ));

    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader autoLoad={false} />);

    act(() => {
      buttonWithText(container, "Derived")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => {
      buttonWithText(container, "Refresh")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(loadPanelDataMock).toHaveBeenCalledWith(expect.objectContaining({ targetLevel: "derived_ready" }));
  });

  it("passes pasted baseline snapshots into the next planning refresh", async () => {
    const baselineSnapshot = runSimulationSystemDraftPlanningPipeline(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    }).snapshot;
    loadPanelDataMock.mockResolvedValue(buildSimulationSystemDraftPlanningPanelData(
      readySimulationCapabilities(),
      { fixtureKeys: ["pipeline_table_extraction"], previousSnapshot: baselineSnapshot, targetLevel: "basic_ready" }
    ));

    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader autoLoad={false} />);
    openBaselineEditor(container);
    act(() => {
      updateBaselineInput(container, JSON.stringify(baselineSnapshot, null, 2));
    });
    expect(container.textContent).toContain("Baseline snapshot accepted");
    expect(container.textContent).toContain("1 profiles / 0 actions");
    act(() => {
      buttonWithText(container, "Basic")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => {
      buttonWithText(container, "Refresh")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(loadPanelDataMock).toHaveBeenCalledWith(expect.objectContaining({
      baselineSource: "snapshot",
      previousSnapshot: baselineSnapshot,
      targetLevel: "basic_ready"
    }));
  });

  it("passes pasted planning reports into the next planning refresh", async () => {
    const baselineData = buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
      fixtureKeys: ["pipeline_table_extraction"],
      targetLevel: "basic_ready"
    });
    const report = buildSimulationSystemDraftPlanningReport(baselineData);
    loadPanelDataMock.mockResolvedValue(buildSimulationSystemDraftPlanningPanelData(
      readySimulationCapabilities(),
      { fixtureKeys: ["pipeline_table_extraction"], previousSnapshot: report.snapshot, targetLevel: "basic_ready" }
    ));

    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader autoLoad={false} />);
    openBaselineEditor(container);
    act(() => {
      updateBaselineInput(container, JSON.stringify(report, null, 2));
    });
    expect(container.textContent).toContain("Baseline report accepted");
    expect(container.textContent).toContain("1 profiles / 0 actions");
    act(() => {
      buttonWithText(container, "Basic")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => {
      buttonWithText(container, "Refresh")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(loadPanelDataMock).toHaveBeenCalledWith(expect.objectContaining({
      baselineSource: "report",
      previousSnapshot: report.snapshot,
      targetLevel: "basic_ready"
    }));
  });

  it("rejects invalid baseline snapshots before loading panel data", async () => {
    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader autoLoad={false} />);
    openBaselineEditor(container);

    act(() => {
      updateBaselineInput(container, "{");
    });
    expect(container.textContent).toContain("Baseline needs review");
    act(() => {
      buttonWithText(container, "Refresh")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();

    expect(loadPanelDataMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Baseline rejected");
    expect(container.textContent).toContain("simulation planning baseline is not valid JSON");
  });

  it("clears pasted baseline input without loading panel data", async () => {
    const container = renderLoader(<SimulationSystemDraftPlanningPanelLoader autoLoad={false} />);
    openBaselineEditor(container);

    act(() => {
      updateBaselineInput(container, "{");
    });
    act(() => {
      buttonWithText(container, "Refresh")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await flushPromises();
    expect(container.textContent).toContain("Baseline rejected");
    expect(loadPanelDataMock).not.toHaveBeenCalled();

    act(() => {
      buttonWithText(container, "Clear baseline")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(baselineInput(container)?.value).toBe("");
    expect(container.textContent).toContain("No baseline");
    expect(container.textContent).not.toContain("Baseline rejected");
    expect(loadPanelDataMock).not.toHaveBeenCalled();
  });
});

function renderLoader(element: ReactNode): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(<I18nProvider value={simulationPlanningTestI18n}>{element}</I18nProvider>);
  });
  return container;
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function buttonWithText(container: HTMLDivElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll("button")).find((button) => button.textContent === text);
}

function baselineInput(container: HTMLDivElement): HTMLTextAreaElement | null {
  return container.querySelector("#simulation-planning-baseline-json");
}

function openBaselineEditor(container: HTMLDivElement): void {
  act(() => {
    buttonWithText(container, "Compare baseline")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

function updateBaselineInput(container: HTMLDivElement, value: string): void {
  const input = baselineInput(container);
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
