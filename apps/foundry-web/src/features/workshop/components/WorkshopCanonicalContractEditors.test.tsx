// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkshopEventBinding, WorkshopWidgetInstance } from "#shared/workshop";
import type { MachineryProcessDefinition } from "#shared/machinery";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { WorkshopCanonicalEventsEditor, WorkshopCanonicalWidgetsEditor } from "./WorkshopCanonicalContractEditors";
import { WorkshopCanonicalCoreWidgetConfiguration } from "./WorkshopCanonicalCoreWidgetConfiguration";
import { WorkshopMachinerySettingsEditor } from "./WorkshopMachinerySettingsEditor";
import { defaultMachineryWidgetSettings } from "../model/machineryWidgetSettingsModel";

vi.mock("../../../shared/projectResourcePagination", () => ({
  loadAllProjectResources: vi.fn(async () => ([{
    resourceId: "machinery-resource",
    name: "Singapore Machinery",
    resourceType: "machinery",
  }])),
}));

vi.mock("../../machinery/services/machineryResourceClient", () => ({
  loadMachineryDefinition: vi.fn(async () => machineryDefinition),
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const element = (tag: string) => ({ active: _active, children, compact: _compact, fill: _fill, icon: _icon, intent: _intent, minimal: _minimal, small: _small, text, ...props }: Record<string, unknown>) =>
    React.createElement(tag, props, (children ?? text) as React.ReactNode);
  return {
    Button: element("button"),
    Callout: element("div"),
    Card: element("div"),
    FormGroup: ({ children, helperText, label }: { children?: React.ReactNode; helperText?: React.ReactNode; label?: React.ReactNode }) =>
      React.createElement("label", null, label, children, helperText),
    HTMLSelect: element("select"),
    InputGroup: element("input"),
    Menu: element("div"),
    MenuItem: element("button"),
    NumericInput: ({ allowNumericCharactersOnly: _allow, fill: _fill, onValueChange, ...props }: Record<string, unknown>) =>
      React.createElement("input", {
        ...props,
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
          if (typeof onValueChange === "function") onValueChange(Number(event.target.value), event.target.value);
        },
      }),
    Switch: ({ label, ...props }: { label?: React.ReactNode } & Record<string, unknown>) =>
      React.createElement("label", null, React.createElement("input", { ...props, type: "checkbox" }), label),
    Tag: element("span"),
    TextArea: element("textarea"),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("Workshop canonical event editor", () => {
  it("offers every canonical effect kind and creates a page navigation effect", () => {
    const onChange = vi.fn();
    const container = renderEditor(onChange);
    const selects = Array.from(container.querySelectorAll("select"));
    const addEffect = selects.find((select) => (
      select.options[0]?.value === "" &&
      select.querySelector('option[value="set_variable"]') !== null &&
      select.querySelector('option[value="open_workshop_module"]') !== null
    ));

    expect(addEffect).toBeDefined();
    expect(Array.from(addEffect!.options).map((option) => option.value)).toEqual([
      "",
      "set_variable",
      "reset_variable",
      "recompute_variable",
      "navigate_page",
      "set_overlay_visibility",
      "refresh_data",
      "execute_action",
      "open_resource",
      "open_workshop_module",
    ]);

    act(() => {
      addEffect!.value = "navigate_page";
      addEffect!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({
        effects: [{ kind: "navigate_page", pageId: "page-1" }],
      }),
    ]);
  });

  it("shows only the selected event contract in the inspector", () => {
    const container = renderEventsEditor([
      { id: "event-1", trigger: { kind: "module_load" }, effects: [] },
      { id: "event-2", trigger: { kind: "module_load" }, effects: [] },
    ], "event-2");

    expect(container.querySelectorAll("[data-event-id]")).toHaveLength(1);
    expect(container.querySelector("[data-event-id='event-2']")).not.toBeNull();
    expect(container.querySelector("[data-event-id='event-1']")).toBeNull();
  });

  it("can leave event creation to the settings catalog", () => {
    const container = renderEventsEditor([{
      id: "event",
      trigger: { kind: "module_load" },
      effects: [],
    }], "event", vi.fn(), false);

    expect(Array.from(container.querySelectorAll("button")).some((button) => button.textContent === "Add event")).toBe(false);
  });

  it("keeps the first effect open and collapses the remaining effect contracts", () => {
    const container = renderEventsEditor([{
      id: "event",
      trigger: { kind: "module_load" },
      effects: [{ kind: "refresh_data" }, { kind: "refresh_data" }],
    }], "event");

    const disclosures = Array.from(container.querySelectorAll<HTMLDetailsElement>(
      ".workshop-canonical__event-effect-disclosure",
    ));
    expect(disclosures).toHaveLength(2);
    expect(disclosures[0]?.open).toBe(true);
    expect(disclosures[1]?.open).toBe(false);
    expect(disclosures[0]?.querySelector("summary")?.getAttribute("aria-expanded")).toBe("true");
    expect(disclosures[1]?.querySelector("summary")?.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Workshop canonical core widget configuration", () => {
  it("edits metric display settings on the canonical widget contract", () => {
    const onChange = vi.fn();
    const widget: WorkshopWidgetInstance = {
      id: "metric",
      kind: "metricCard",
      name: "Family count",
      inputs: {},
      outputs: {},
      configuration: {},
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });
    act(() => root.render(<WorkshopCanonicalCoreWidgetConfiguration actionTypes={[]} widget={widget} onChange={onChange} />));

    const labelInput = container.querySelector("input")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(labelInput, "Families");
      labelInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container.querySelector(".workshop-canonical__section-heading")?.textContent).toBeTruthy();
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      id: "metric",
      configuration: { label: "Families" },
    }));
  });
});

describe("Workshop canonical Machinery settings", () => {
  it("exposes metric formatting and conditional coloring on the persisted widget contract", () => {
    const onChange = vi.fn();
    const widget: WorkshopWidgetInstance = {
      id: "machinery",
      kind: "machineryOverview",
      name: "Port calls",
      inputs: {},
      outputs: {},
      configuration: {},
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });
    act(() => root.render(<WorkshopMachinerySettingsEditor widget={widget} onChange={onChange} />));

    expect(container.querySelectorAll("select").length).toBeGreaterThan(0);
    expect(container.querySelector(".workshop-canonical__machinery-color-rules")).not.toBeNull();
    const addRule = Array.from(container.querySelectorAll(".workshop-canonical__machinery-color-rules button")).find(
      (button) => Boolean(button.textContent?.trim()),
    );
    expect(addRule).toBeDefined();
    act(() => addRule!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      configuration: expect.objectContaining({
        machinerySettings: expect.objectContaining({
          metricViews: expect.arrayContaining([
            expect.objectContaining({
              id: "historical-count",
              conditionalColoring: [{ id: "color-1", operator: "gte", threshold: 0, color: "red" }],
            }),
          ]),
        }),
      }),
    }));
  });

  it("persists the official metric-view order controls", () => {
    const onChange = vi.fn();
    const widget: WorkshopWidgetInstance = {
      id: "machinery",
      kind: "machineryOverview",
      name: "Port calls",
      inputs: {},
      outputs: {},
      configuration: {},
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });
    act(() => root.render(<WorkshopMachinerySettingsEditor widget={widget} onChange={onChange} />));

    const historicalDurationCard = Array.from(
      container.querySelectorAll(".workshop-canonical__machinery-metric"),
    ).find((card) => card.querySelector("strong")?.getAttribute("title") === "historical-duration");
    const moveHistoricalDurationUp = historicalDurationCard?.querySelector("button");
    expect(moveHistoricalDurationUp).toBeDefined();
    act(() => moveHistoricalDurationUp!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      configuration: expect.objectContaining({
        machinerySettings: expect.objectContaining({
          metricViews: [
            expect.objectContaining({ id: "historical-count" }),
            expect.objectContaining({ id: "historical-duration" }),
            expect.objectContaining({ id: "current-count" }),
            expect.objectContaining({ id: "current-duration" }),
          ],
        }),
      }),
    }));
  });

  it("resets metric disclosures when the selected Machinery widget changes", () => {
    const onChange = vi.fn();
    const widget: WorkshopWidgetInstance = {
      id: "machinery-one",
      kind: "machineryOverview",
      name: "Port calls",
      inputs: {},
      outputs: {},
      configuration: {},
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => root.render(<WorkshopMachinerySettingsEditor widget={widget} onChange={onChange} />));
    const firstView = Array.from(container.querySelectorAll("details")).find(
      (detail) => detail.querySelector("strong")?.getAttribute("title") === "historical-count",
    );
    expect(firstView?.open).toBe(true);

    const nextWidget: WorkshopWidgetInstance = {
      ...widget,
      id: "machinery-two",
      configuration: {
        machinerySettings: {
          ...defaultMachineryWidgetSettings(),
          activeMetricViewId: "current-duration",
        },
      },
    };
    act(() => root.render(<WorkshopMachinerySettingsEditor widget={nextWidget} onChange={onChange} />));

    const activeView = Array.from(container.querySelectorAll("details")).find(
      (detail) => detail.querySelector("strong")?.getAttribute("title") === "current-duration",
    );
    const previousView = Array.from(container.querySelectorAll("details")).find(
      (detail) => detail.querySelector("strong")?.getAttribute("title") === "historical-count",
    );
    expect(activeView?.open).toBe(true);
    expect(previousView?.open).toBe(false);
  });
});

describe("Workshop canonical Machinery contract", () => {
  it("renders dynamic root ObjectSet inputs and process outputs from the selected graph", async () => {
    const onChange = vi.fn();
    const widget: WorkshopWidgetInstance = {
      id: "machinery",
      kind: "machineryOverview",
      name: "Port calls",
      inputs: {},
      outputs: {},
      configuration: { machineryResourceId: "machinery-resource" },
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopCanonicalWidgetsEditor
          actionTypes={[]}
          projectId="project"
          variables={[{
            id: "port-call-set",
            name: "Port calls",
            type: { kind: "object_set", objectTypeIds: ["PortCall"] },
            definition: { kind: "ontology_object_set", objectTypeIds: ["PortCall"], savedObjectSetId: "saved-object-set:port-call" },
          }]}
          widgets={[widget]}
          selected={widget}
          onAdd={() => undefined}
          onSelect={() => undefined}
          onChange={onChange}
          onRemove={() => undefined}
        />
      </I18nProvider>,
    ));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Root process inputs");
    expect(container.textContent).toContain("Process outputs");
    const dynamicPortLabels = Array.from(container.querySelectorAll("label"))
      .filter((label) => /ObjectSet (Input|Output)/.test(label.textContent ?? ""));
    expect(dynamicPortLabels).toHaveLength(3);
    expect(dynamicPortLabels.map((label) => label.textContent)).toEqual(expect.arrayContaining([
      expect.stringContaining("Port call"),
      expect.stringContaining("Vessel"),
    ]));
    const settingsDisclosure = container.querySelector<HTMLDetailsElement>(
      ".workshop-canonical__widget-settings-disclosure",
    );
    expect(settingsDisclosure?.open).toBe(false);
    act(() => settingsDisclosure?.querySelector("summary")?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(settingsDisclosure?.open).toBe(true);
  });

  it("does not synthesize optional output bindings when selecting a resource", async () => {
    const onChange = vi.fn();
    const widget: WorkshopWidgetInstance = {
      id: "machinery",
      kind: "machineryOverview",
      name: "Port calls",
      inputs: {},
      outputs: {},
      configuration: {},
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    mountedRoots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopCanonicalWidgetsEditor
          actionTypes={[]}
          projectId="project"
          variables={[{
            id: "port-call-set",
            name: "Port calls",
            type: { kind: "object_set", objectTypeIds: ["PortCall"] },
            definition: { kind: "ontology_object_set", objectTypeIds: ["PortCall"], savedObjectSetId: "saved-object-set:port-call" },
          }]}
          widgets={[widget]}
          selected={widget}
          onAdd={() => undefined}
          onSelect={() => undefined}
          onChange={onChange}
          onRemove={() => undefined}
        />
      </I18nProvider>,
    ));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const resourcePicker = Array.from(container.querySelectorAll("select")).find((select) =>
      Array.from(select.options).some((option) => option.value === "machinery-resource"),
    );
    expect(resourcePicker).toBeDefined();
    act(() => {
      resourcePicker!.value = "machinery-resource";
      resourcePicker!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ outputs: {} }));
  });
});

function renderEditor(onChange: (events: WorkshopEventBinding[]) => void): HTMLDivElement {
  return renderEventsEditor([{
    id: "event",
    trigger: { kind: "module_load" },
    effects: [],
  }], undefined, onChange);
}

function renderEventsEditor(events: WorkshopEventBinding[], selectedEventId?: string, onChange: (events: WorkshopEventBinding[]) => void = vi.fn(), showAddAction = true): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <WorkshopCanonicalEventsEditor
        events={events}
        onAdd={() => undefined}
        onChange={onChange}
        overlays={[{ id: "overlay-1", title: "Overlay" }]}
        pages={[{ id: "page-1", title: "Page one" }]}
        selectedEventId={selectedEventId}
        showAddAction={showAddAction}
        variables={[]}
        widgets={[]}
      />
    </I18nProvider>,
  ));
  return container;
}

const machineryDefinition: MachineryProcessDefinition = {
  processId: "port-call-lifecycle",
  name: "Port call lifecycle",
  description: "",
  revision: 1,
  processObjects: [
    { id: "port-call", label: "Port call", objectTypeId: "PortCall", statePropertyId: "status" },
    { id: "vessel", label: "Vessel", objectTypeId: "Vessel", statePropertyId: "status" },
  ],
  containers: [
    { id: "root-process", label: "Port call", processObjectId: "port-call" },
    {
      id: "vessel-process",
      label: "Vessel",
      processObjectId: "vessel",
      parentContainerId: "root-process",
      parentLink: { linkTypeId: "port-call-vessel", direction: "outgoing" },
    },
  ],
  states: [],
  transitions: [],
  logBindings: [],
  mining: { source: "log", include: "both", thresholdMode: "cumulative", threshold: 100, excludedElementIds: [] },
  analysis: {
    metricViews: [{ id: "historical-count", label: "Historical count", nodeMetric: "historical-count" }],
    activeMetricViewId: "historical-count",
    conformanceFiltering: true,
    showTransitionNodes: true,
    showSubprocesses: true,
    showDeviations: false,
    includeDeviationsInOutput: false,
    nodeSelection: "current",
    edgeSelection: "last",
  },
  layout: { autoLayout: true, orientation: "left-to-right" },
};
