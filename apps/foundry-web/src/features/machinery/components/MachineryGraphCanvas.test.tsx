// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  autoLayoutMachineryDefinition,
  enrichMachineryChangelog,
  mineMachineryProcess,
} from "../domain/MachineryProcessModel";
import { createMachinerySampleChangelog, createMachinerySampleProcess } from "../domain/MachinerySampleProcess";
import {
  MachineryGraphCanvas,
  machineryGraphDimensions,
  metricPinKey,
} from "./MachineryGraphCanvas";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({
      children,
      icon: _icon,
      intent: _intent,
      minimal: _minimal,
      small: _small,
      title,
      ...props
    }: Record<string, unknown>) => React.createElement(
      "button",
      { ...props, title, type: "button" },
      children as ReactNode,
    ),
    Icon: ({ className, icon, size }: { className?: string; icon?: string; size?: number }) => React.createElement(
      "span",
      { className, "data-icon": icon, "data-size": size },
    ),
    Menu: ({ children }: { children?: ReactNode }) => React.createElement(
      "div",
      { "data-menu": true },
      children,
    ),
    MenuItem: ({ icon, text, ...props }: Record<string, unknown>) =>
      React.createElement(
        "button",
        { ...props, "data-icon": icon, type: "button" },
        text as ReactNode,
      ),
    Popover: ({ children, content }: { children?: ReactNode; content?: ReactNode }) =>
      React.createElement("div", null, children, content),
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

describe("MachineryGraphCanvas official analysis interactions", () => {
  it("expands the canvas to contain a spacious auto-laid-out process", () => {
    const definition = autoLayoutMachineryDefinition(createMachinerySampleProcess());
    const dimensions = machineryGraphDimensions(definition);
    expect(dimensions.width).toBeGreaterThan(2600);
    expect(dimensions.height).toBeGreaterThanOrEqual(800);
  });
  it("starts from an official process-container action and exposes container drawing actions", () => {
    const blank = {
      ...createMachinerySampleProcess(),
      processObjects: [],
      containers: [],
      states: [],
      transitions: [],
      logBindings: [],
    };
    const onAddRootProcess = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={blank}
        events={[]}
        mining={mineMachineryProcess(blank, [])}
        mode="design"
        onAddRootProcess={onAddRootProcess}
        onMoveState={() => undefined}
        onSelect={() => undefined}
        selection={null}
      />,
    ));

    expect(container.textContent).toContain("Create your first process");
    const newProcess = [...container.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("New process"),
    );
    act(() => newProcess?.click());
    expect(onAddRootProcess).toHaveBeenCalledOnce();

    const definition = createMachinerySampleProcess();
    const target = definition.containers[0]!;
    const onFocusContainer = vi.fn();
    const onAddStateToContainer = vi.fn();
    const onSelect = vi.fn();
    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mineMachineryProcess(definition, [])}
        mode="design"
        onAddStateToContainer={onAddStateToContainer}
        onFocusContainer={onFocusContainer}
        onMoveState={() => undefined}
        onSelect={onSelect}
        selection={null}
        zoom={0.66}
      />,
    ));
    const rootProcessIcon = container.querySelector(
      ".machinery-container.is-root-process header [data-icon='cube']",
    );
    expect(rootProcessIcon).not.toBeNull();
    expect(rootProcessIcon?.getAttribute("data-size")).toBe("16");
    expect(rootProcessIcon?.classList.contains("machinery-container-title-icon")).toBe(true);
    expect(container.querySelector(
      ".machinery-container.is-root-process .machinery-container-title-label",
    )?.textContent).toBe(target.label);
    expect(container.querySelector(
      ".machinery-container.is-root-process",
    )?.classList.contains("has-content")).toBe(true);
    expect(container.querySelector(
      ".machinery-container.is-subprocess header [data-icon='inheritance']",
    )).not.toBeNull();
    const processTitle = container.querySelector<HTMLButtonElement>(
      ".machinery-container.is-root-process .machinery-container-title",
    );
    expect(processTitle?.type).toBe("button");
    expect(processTitle?.textContent).toBe(target.label);
    act(() => processTitle?.click());
    expect(onSelect).toHaveBeenCalledWith({ kind: "container", id: target.id });
    expect(container.querySelector<HTMLElement>(
      ".machinery-container.is-root-process",
    )?.style.getPropertyValue("--machinery-container-action-scale")).toBe("1.25");
    expect(container.querySelector<HTMLElement>(
      ".machinery-canvas",
    )?.style.getPropertyValue("--machinery-canvas-ui-scale")).toBe("1.25");
    expect(container.querySelector(
      ".machinery-transition-icon [data-icon='play'][data-size='12']",
    )).not.toBeNull();
    expect(container.querySelector(
      ".machinery-transition--automation .machinery-transition-icon [data-icon='lightning'][data-size='12']",
    )).not.toBeNull();
    expect(container.querySelectorAll(".machinery-state-icon"))
      .toHaveLength(definition.states.length);
    expect(container.querySelector(".machinery-state-icon [data-icon]"))
      .toBeNull();
    expect(container.querySelector(".machinery-state-icon")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".machinery-transition-icon")?.getAttribute("aria-hidden")).toBe("true");
    act(() => container?.querySelector<HTMLButtonElement>(
      `button[aria-label="Focus process ${target.label}"]`,
    )?.click());
    expect(onFocusContainer).toHaveBeenCalledWith(target.id);
    const addState = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add state",
    );
    const addAction = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add action",
    );
    const addAutomation = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add automation",
    );
    const addSubprocess = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add subprocess",
    );
    expect(addState?.dataset.icon).toBe("new-object");
    expect(addAction?.dataset.icon).toBe("play");
    expect(addAutomation?.dataset.icon).toBe("lightning");
    expect(addSubprocess?.dataset.icon).toBe("inheritance");
    act(() => addState?.click());
    expect(onAddStateToContainer).toHaveBeenCalledWith(target.id);
  });

  it("keeps the first-state action inside its empty process container", () => {
    const sample = createMachinerySampleProcess();
    const target = sample.containers.find((candidate) => !candidate.parentContainerId)!;
    const definition = {
      ...sample,
      states: sample.states.filter((state) => state.containerId !== target.id),
      transitions: sample.transitions.filter((transition) => transition.containerId !== target.id),
    };
    const onAddStateToContainer = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mineMachineryProcess(definition, [])}
        mode="design"
        onAddStateToContainer={onAddStateToContainer}
        onMoveState={() => undefined}
        onSelect={() => undefined}
        selection={null}
      />,
    ));

    const emptyProcess = container.querySelector(
      ".machinery-container.is-root-process .machinery-container-empty",
    );
    const addFirstState = emptyProcess?.querySelector<HTMLButtonElement>(
      `button[aria-label="Add state: ${target.label}"]`,
    );
    expect(emptyProcess).not.toBeNull();
    expect(emptyProcess?.parentElement?.classList.contains("is-empty")).toBe(true);
    expect(container.querySelector(".machinery-empty-canvas")).toBeNull();
    act(() => addFirstState?.click());
    expect(onAddStateToContainer).toHaveBeenCalledWith(target.id);
  });

  it("renders authoritative server metrics instead of the browser event preview", () => {
    const definition = createMachinerySampleProcess();
    const state = definition.states[0]!;
    const containerDefinition = definition.containers.find(
      (candidate) => candidate.id === state.containerId,
    )!;
    const transition = definition.transitions.find((candidate) =>
      candidate.containerId === state.containerId
      && candidate.inputStateIds.length === 1
      && candidate.outputStateIds.length === 1
    )!;
    const oldState = definition.states.find(
      (candidate) => candidate.id === transition.inputStateIds[0],
    )!;
    const newState = definition.states.find(
      (candidate) => candidate.id === transition.outputStateIds[0],
    )!;
    const mining = mineMachineryProcess(definition, []);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mining}
        mode="analyze"
        onMoveState={() => undefined}
        onSelect={() => undefined}
        runtimeAnalysis={{
          ok: true,
          kind: "machinery_runtime_analysis",
          generatedAt: "2026-08-13T00:00:00.000Z",
          projectId: "project-one",
          machineryResourceId: "machinery-one",
          medianCycleMillis: null,
          definitionRevision: definition.revision,
          rootInputs: [],
          conformance: {
            enabled: true,
            reason: "available",
            logObjectLimit: 1_000_000,
            logObjectCount: 0,
            bindingCounts: [],
          },
          stateMetrics: [{
            processObjectId: containerDefinition.processObjectId,
            state: state.value,
            historicalCount: 37,
            currentCount: 11,
            historicalDurationMillis: 7_200_000,
            currentDurationMillis: 3_600_000,
          }],
          transitionMetrics: [{
            processObjectId: containerDefinition.processObjectId,
            oldState: oldState.value,
            newState: newState.value,
            count: 9,
            medianDurationMillis: 900_000,
          }],
          actionMetrics: [{
            processObjectId: containerDefinition.processObjectId,
            actionTypeRid: transition.actionTypeRid!,
            count: 12,
            medianDurationMillis: 1_200_000,
          }],
        }}
        selection={null}
      />,
    ));

    const renderedState = container.querySelector<HTMLElement>(
      `.machinery-state[aria-label="${state.label}"]`,
    );
    expect(renderedState?.querySelector("em")?.textContent).toContain("37");
    expect(container.querySelector(
      `.machinery-transition[aria-label="${transition.label}"]`,
    )).toBeNull();
    expect([...container.querySelectorAll(".machinery-transition")].some(
      (element) => element.textContent?.includes("12"),
    )).toBe(true);
    expect([...container.querySelectorAll(".machinery-transition-metric")].some(
      (element) => element.textContent === "12",
    )).toBe(true);
  });

  it("renders pinned metric cards, conditional colors, and deviation overlays", () => {
    const base = createMachinerySampleProcess();
    const activeMetricViewId = base.analysis.activeMetricViewId;
    const definition = {
      ...base,
      analysis: {
        ...base.analysis,
        showDeviations: true,
        metricViews: base.analysis.metricViews.map((view) =>
          view.id === activeMetricViewId
            ? {
                ...view,
                conditionalColoring: [
                  {
                    id: "nonzero",
                    operator: "gte" as const,
                    threshold: 0,
                    color: "red" as const,
                  },
                ],
              }
            : view,
        ),
      },
    };
    const events = enrichMachineryChangelog(createMachinerySampleChangelog());
    const mining = mineMachineryProcess(definition, events);
    const deviationMining = mineMachineryProcess({
      ...definition,
      mining: {
        ...definition.mining,
        include: "both",
        threshold: 100,
        excludedElementIds: [],
      },
    }, events);
    const firstState = definition.states[0]!;
    const pin = metricPinKey(firstState.id, activeMetricViewId);
    const onToggleMetricPin = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        deviationMining={deviationMining}
        events={events}
        mining={mining}
        mode="analyze"
        onMoveState={() => undefined}
        onSelect={() => undefined}
        onToggleMetricPin={onToggleMetricPin}
        pinnedMetricKeys={[pin]}
        selection={null}
      />,
    ));

    const state = container.querySelector<HTMLElement>(
      `.machinery-state[aria-label="${firstState.label}"]`,
    );
    expect(state?.classList.contains("has-pinned-metrics")).toBe(true);
    expect(state?.classList.contains("has-conditional-color")).toBe(true);
    expect(state?.style.getPropertyValue("--machinery-metric-color")).toBe("#cd4246");
    expect(container.querySelectorAll(".machinery-state.is-deviation").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".machinery-edges path.is-deviation").length).toBeGreaterThan(0);

    const pinButton = state?.querySelector<HTMLButtonElement>(
      `button[aria-label^="Unpin"]`,
    );
    expect(pinButton?.title).toBe(`Unpin ${definition.analysis.metricViews[0]?.label}`);
    expect(pinButton?.querySelector(".machinery-metric-pin-icon.is-pinned")).not.toBeNull();
    expect(pinButton?.querySelector('.machinery-metric-pin-icon[data-size="12"]')).not.toBeNull();
    expect(pinButton?.querySelector(".machinery-metric-label > span")?.textContent)
      .toBe(definition.analysis.metricViews[0]?.label);
    expect(state?.querySelector(
      'button[aria-label^="Pin"] .machinery-metric-pin-icon:not(.is-pinned)',
    )).not.toBeNull();
    act(() => pinButton?.click());
    expect(onToggleMetricPin).toHaveBeenCalledWith(firstState.id, activeMetricViewId);
  });

  it("keeps a pinned metric visible at rest and all metrics available on hover", () => {
    const definition = createMachinerySampleProcess();
    const firstState = definition.states[0]!;
    const fourthView = definition.analysis.metricViews[3]!;
    const pinnedFourthView = metricPinKey(firstState.id, fourthView.id);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={enrichMachineryChangelog(createMachinerySampleChangelog())}
        mining={mineMachineryProcess(definition, [])}
        mode="analyze"
        onMoveState={() => undefined}
        onSelect={() => undefined}
        pinnedMetricKeys={[pinnedFourthView]}
        selection={null}
        showMetricCards
      />,
    ));

    const state = container.querySelector<HTMLElement>(
      `.machinery-state[aria-label="${firstState.label}"]`,
    );
    expect(state?.querySelector(`button[aria-label="Unpin ${fourthView.label}"]`)).not.toBeNull();
    expect(state?.querySelector(`button[aria-label="Unpin ${fourthView.label}"]`)?.classList.contains("is-pinned")).toBe(true);
    expect(state?.querySelectorAll(".machinery-state-metric-card > button").length).toBe(
      definition.analysis.metricViews.length,
    );
    const rightmostState = [...definition.states].sort((left, right) => right.position.x - left.position.x)[0];
    expect(
      container.querySelector(`.machinery-state[aria-label="${rightmostState.label}"]`)?.classList
        .contains("metric-card-left"),
    ).toBe(true);
  });

  it("keeps hidden transition edges selectable for analysis output filters", () => {
    const base = createMachinerySampleProcess();
    const definition = {
      ...base,
      analysis: {
        ...base.analysis,
        showTransitionNodes: false,
      },
    };
    const transition = definition.transitions.find((candidate) =>
      candidate.inputStateIds.length === 1 && candidate.outputStateIds.length === 1,
    )!;
    const onSelect = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mineMachineryProcess(definition, [])}
        mode="analyze"
        onMoveState={() => undefined}
        onSelect={onSelect}
        selection={null}
      />,
    ));

    expect(container.querySelector(
      `.machinery-transition[aria-label="${transition.label}"]`,
    )).toBeNull();
    const edge = container.querySelector<SVGPathElement>(
      `.machinery-selectable-edge[data-transition-id="${transition.id}"]`,
    );
    expect(edge?.getAttribute("role")).toBe("button");
    act(() => edge?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSelect).toHaveBeenCalledWith({ kind: "transition", id: transition.id });
  });

  it("converts scaled drag coordinates and snaps the preview to the canvas grid", () => {
    const definition = createMachinerySampleProcess();
    const state = definition.states[0]!;
    const onMoveState = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mineMachineryProcess(definition, [])}
        mode="design"
        onMoveState={onMoveState}
        onSelect={() => undefined}
        selection={null}
        zoom={0.5}
      />,
    ));

    const renderedState = container.querySelector<HTMLElement>(
      `.machinery-state[aria-label="${state.label}"]`,
    );
    const graphCanvas = renderedState?.parentElement;
    expect(renderedState).not.toBeNull();
    expect(graphCanvas).not.toBeNull();
    graphCanvas!.getBoundingClientRect = () => ({
      bottom: 800,
      height: 800,
      left: 10,
      right: 1910,
      top: 20,
      width: 1900,
      x: 10,
      y: 20,
      toJSON: () => ({}),
    });
    const pointerDown = pointerEvent("pointerdown", 40, 50);
    const pointerMove = pointerEvent(
      "pointermove",
      116.5,
      223.5,
    );
    const pointerUp = pointerEvent("pointerup", 110, 220);
    act(() => {
      renderedState?.dispatchEvent(pointerDown);
      renderedState?.dispatchEvent(pointerMove);
    });
    expect(pointerDown.defaultPrevented).toBe(true);
    expect(renderedState?.style.left).toBe("220px");
    expect(renderedState?.style.top).toBe("400px");
    act(() => {
      renderedState?.dispatchEvent(pointerUp);
    });

    expect(onMoveState).toHaveBeenCalledWith(state.id, { x: 200, y: 400 });
  });

  it("moves action and automation nodes on the manual canvas", () => {
    const definition = createMachinerySampleProcess();
    const transition = definition.transitions.find(
      (candidate) => !candidate.implicitSubprocessContainerId,
    )!;
    const onMoveTransition = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mineMachineryProcess(definition, [])}
        mode="design"
        onMoveState={() => undefined}
        onMoveTransition={onMoveTransition}
        onSelect={() => undefined}
        selection={null}
        zoom={0.5}
      />,
    ));

    const renderedTransition = container.querySelector<HTMLElement>(
      ".machinery-transition",
    );
    const graphCanvas = renderedTransition?.parentElement;
    expect(renderedTransition?.classList.contains("is-draggable")).toBe(true);
    graphCanvas!.getBoundingClientRect = () => ({
      bottom: 800,
      height: 800,
      left: 10,
      right: 1910,
      top: 20,
      width: 1900,
      x: 10,
      y: 20,
      toJSON: () => ({}),
    });
    act(() => {
      renderedTransition?.dispatchEvent(pointerEvent("pointerdown", 40, 50));
      renderedTransition?.dispatchEvent(pointerEvent("pointermove", 80, 90));
      renderedTransition?.dispatchEvent(pointerEvent("pointerup", 160, 170));
    });

    expect(onMoveTransition).toHaveBeenCalledWith(transition.id, { x: 300, y: 300 });
  });

  it("uses the process title as a zoom-aware group drag handle", () => {
    const definition = createMachinerySampleProcess();
    const process = definition.containers[0]!;
    const onMoveContainer = vi.fn();
    const onSelect = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => root?.render(
      <MachineryGraphCanvas
        definition={definition}
        events={[]}
        mining={mineMachineryProcess(definition, [])}
        mode="design"
        onMoveContainer={onMoveContainer}
        onMoveState={() => undefined}
        onSelect={onSelect}
        selection={null}
        zoom={0.5}
      />,
    ));

    const title = container.querySelector<HTMLButtonElement>(
      ".machinery-container-title",
    );
    expect(title?.classList.contains("is-draggable")).toBe(true);
    act(() => {
      title?.dispatchEvent(pointerEvent("pointerdown", 100, 120));
      title?.dispatchEvent(pointerEvent("pointermove", 120, 140));
    });
    const previewState = definition.states.find((state) => state.containerId === process.id)!;
    const renderedPreviewState = container.querySelector<HTMLElement>(
      `.machinery-state[aria-label="${previewState.label}"]`,
    );
    expect(Number.parseFloat(renderedPreviewState?.style.left ?? "0")).toBe(
      Math.round((previewState.position.x + 40) / 20) * 20,
    );
    expect(Number.parseFloat(renderedPreviewState?.style.top ?? "0")).toBe(
      Math.round((previewState.position.y + 40) / 20) * 20,
    );
    act(() => {
      title?.dispatchEvent(pointerEvent("pointerup", 140, 150));
    });

    expect(onSelect).toHaveBeenCalledWith({ kind: "container", id: process.id });
    expect(onMoveContainer).toHaveBeenCalledWith(process.id, { x: 90, y: 60 });
  });
});

function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    button: { value: 0 },
    clientX: { value: clientX },
    clientY: { value: clientY },
    pointerId: { value: 1 },
  });
  return event;
}
