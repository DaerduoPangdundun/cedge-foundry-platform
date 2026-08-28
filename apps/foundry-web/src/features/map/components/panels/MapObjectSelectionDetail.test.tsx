// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapSelection } from "../../model/shared/mapTypes";
import type { MapTimeBinding, MapTimelineEntry } from "../../model/time/mapTime";
import { MapObjectSelectionDetail } from "./MapObjectSelectionDetail";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const linkedEventsRuntime = vi.hoisted(() => ({
  current: {
    events: [],
    error: null,
    loading: false,
    total: 0,
    truncated: false
  } as ReturnType<
    typeof import("../../runtime/hooks/useMapLinkedEvents")["useMapLinkedEvents"]
  >
}));

const awarenessRuntime = vi.hoisted(() => ({
  current: {
    actionTypeIds: undefined,
    application: null,
    applications: [],
    cancelAssessment: () => undefined,
    error: null,
    focus: {
      objectTypeId: "Vessel",
      objectId: "vessel-1"
    },
    loading: false,
    onApplicationChange: () => undefined,
    run: null,
    runAssessment: async () => undefined,
    running: false,
    situation: null,
    suggestedPrompts: [],
    timedOut: false
  } as ReturnType<
    typeof import("../../runtime/hooks/useMapOperationalAwareness")["useMapOperationalAwareness"]
  >
}));

vi.mock("../../runtime/hooks/useMapLinkedEvents", () => ({
  useMapLinkedEvents: () => linkedEventsRuntime.current
}));

vi.mock("../../runtime/hooks/useMapOperationalAwareness", () => ({
  useMapOperationalAwareness: () => awarenessRuntime.current
}));

vi.mock("../actions/MapObjectActions", () => ({
  MapObjectActions: () => <div>Applicable actions</div>
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      active: _active,
      icon: _icon,
      minimal: _minimal,
      small: _small,
      text,
      ...props
    }: ButtonHTMLAttributes<HTMLButtonElement> & {
      active?: boolean;
      icon?: string;
      minimal?: boolean;
      small?: boolean;
      text?: ReactNode;
    }) => <button {...props}>{text ?? props.children}</button>,
    ButtonGroup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    Dialog: ({
      children,
      isOpen,
      title
    }: {
      children: ReactNode;
      isOpen?: boolean;
      title?: ReactNode;
    }) => isOpen ? <section aria-label={String(title)} role="dialog">{children}</section> : null,
    FormGroup: ({
      children,
      label
    }: {
      children: ReactNode;
      label?: ReactNode;
    }) => <label>{label}{children}</label>,
    HTMLSelect: ({
      children,
      ...props
    }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props}>{children}</select>,
    Icon: ({ icon }: { icon: string }) => <span data-icon={icon} />,
    Menu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    MenuItem: ({
      label,
      onClick,
      text
    }: {
      label?: ReactNode;
      onClick?: () => void;
      text?: ReactNode;
    }) => <button onClick={onClick}>{text}{label}</button>,
    NumericInput: ({
      onValueChange,
      value,
      ...props
    }: Omit<InputHTMLAttributes<HTMLInputElement>, "value"> & {
      onValueChange?: (valueAsNumber: number, valueAsString: string) => void;
      value?: number | string;
    }) => (
      <input
        {...props}
        type="number"
        value={value}
        onChange={(event) => onValueChange?.(Number(event.target.value), event.target.value)}
      />
    ),
    Popover: ({
      children,
      content
    }: {
      children: ReactNode;
      content: ReactNode;
    }) => <div>{children}{content}</div>,
    Spinner: () => <span>loading</span>,
    Switch: ({
      label,
      ...props
    }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => (
      <label><input type="checkbox" {...props} />{label}</label>
    ),
    TextArea: (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
      <textarea {...props} />
    ),
    Tag: ({ children }: { children: ReactNode }) => <span>{children}</span>
  };
});

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
const defaultVesselObjectType = {
  id: "Vessel",
  displayField: "status",
  properties: [{ id: "speed", label: "Speed", type: "number" }],
  timeSeriesProperties: [{ propertyId: "speed", valueType: "number" }]
} as never;

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  linkedEventsRuntime.current = {
    events: [],
    error: null,
    loading: false,
    total: 0,
    truncated: false
  };
  vi.clearAllMocks();
});

describe("MapObjectSelectionDetail", () => {
  it("switches between real properties, series, situation, and fail-closed object view", () => {
    const container = renderDetail();
    expect(container.textContent).toContain("Underway");
    expect(container.textContent).toContain("recommended-speed");
    expect(container.textContent).toContain("12.5");
    expect(container.textContent).toContain("speedByVessel · 1.0.0");

    clickButton(container, "Series (1)");
    expect(container.textContent).toContain("Speed");
    expect(container.textContent).toContain("12");

    clickButton(container, "Situation");
    expect(container.textContent).toContain("Arrival");

    clickButton(container, "Object view");
    expect(container.textContent).toContain("Object view unavailable");
  });

  it("shows the selected-time value and toggles a declared series on the timeline", () => {
    const onTimeSeriesToggle = vi.fn();
    const container = renderDetail(undefined, { onTimeSeriesToggle });
    clickButton(container, "Series (1)");
    expect(container.textContent).toContain("Value at selected time: 12");
    clickButton(container, "Add to timeline");
    expect(onTimeSeriesToggle).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: "vessel-1" }),
      "speed"
    );
  });

  it("does not start Gotham assessment without an operator or Agent Studio prompt", () => {
    const originalAwareness = awarenessRuntime.current;
    const publishedApplication = {
      applicationId: "agent:test-awareness",
      title: "Configured awareness agent",
      description: "Agent Studio fixture"
    } as never;
    awarenessRuntime.current = {
      ...originalAwareness,
      application: publishedApplication,
      applications: [publishedApplication],
      suggestedPrompts: []
    };
    const container = renderDetail(undefined, {
      applicationRegistry: { apps: [] } as never
    });

    clickButton(container, "Situation");

    const assessButton = [...container.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === "Assess current situation"
    );
    expect(assessButton).toBeDefined();
    expect((assessButton as HTMLButtonElement).disabled).toBe(true);
    awarenessRuntime.current = originalAwareness;
  });

  it("renders the published Panel Object View and honors it as the default tab", () => {
    const container = renderDetail({
      id: "Vessel",
      label: "Vessel",
      description: "Vessel",
      category: "custom",
      dataSources: [],
      properties: [
        { id: "status", label: "Operational status", type: "string", required: false },
        { id: "tonnage", label: "Tonnage", type: "number", required: false }
      ],
      tools: [],
      defaultSelectionPanel: "object_view",
      panelObjectView: {
        id: "vessel-panel",
        title: "Vessel overview",
        sections: [{
          id: "operations",
          title: "Operations",
          propertyIds: ["status", "tonnage"],
          columns: 2
        }]
      }
    } as never);

    expect(container.textContent).toContain("Vessel overview");
    expect(container.textContent).toContain("Operations");
    expect(container.textContent).toContain("Operational status");
    expect(container.textContent).toContain("Underway");
    expect(container.textContent).toContain("Tonnage");
    expect(container.textContent).toContain("n/a");
  });

  it("opens a linked Ontology Event in Object Explorer through the official action", () => {
    const eventRecord = {
      objectTypeId: "VesselPositionObservation",
      objectId: "observation-1",
      displayName: "Observation 1",
      properties: { observedAt: "2026-07-25T01:00:00.000Z" }
    };
    linkedEventsRuntime.current = {
      events: [{
        id: "vessel-observations:VesselPositionObservation:observation-1",
        linkTypeId: "vessel-observations",
        objectType: {
          id: "VesselPositionObservation",
          properties: [],
          event: { startTimePropertyId: "observedAt" }
        } as never,
        record: eventRecord,
        start: Date.parse("2026-07-25T01:00:00.000Z"),
        end: Date.parse("2026-07-25T01:00:00.000Z")
      }],
      error: null,
      loading: false,
      total: 1,
      truncated: false
    };
    const onLinkedEventOpen = vi.fn();
    const container = renderDetail(undefined, {
      onLinkedEventOpen,
      selectedTime: null
    });

    clickButton(container, "Situation");
    clickButton(container, "Open in Object Explorer");

    expect(onLinkedEventOpen).toHaveBeenCalledWith(eventRecord);
  });

  it("adds a compatible published Function from the Situation panel", () => {
    const onComputedFieldAdd = vi.fn();
    const candidate = {
      definition: {
        id: "official-speed",
        title: "Official speed",
        version: "2.1.0"
      },
      objectInput: {
        id: "vessels",
        type: "object_set",
        objectTypeId: "Vessel"
      },
      output: {
        id: "speedByVessel",
        type: "object"
      },
      block: {
        batchCalculation: {
          identityPath: "objectId"
        }
      }
    } as never;
    const container = renderDetail(undefined, {
      functionStyleCandidates: [candidate],
      layers: [{
        id: "vessels",
        objectType: { id: "Vessel", properties: [] },
        records: [{
          objectTypeId: "Vessel",
          objectId: "vessel-1",
          properties: { status: "Underway" }
        }],
        points: [],
        style: { opacity: 1, displays: [] }
      } as never],
      onComputedFieldAdd
    });

    clickButton(container, "Situation");
    expect(container.textContent).toContain(
      "Add values returned by a published read-only Function"
    );
    clickButton(container, "Official speedVersion 2.1.0");

    expect(onComputedFieldAdd).toHaveBeenCalledWith("vessels", candidate);
  });

  it("removes a loaded Function from the Situation panel", () => {
    const onComputedFieldRemove = vi.fn();
    const container = renderDetail(undefined, { onComputedFieldRemove });

    clickButton(container, "Situation");
    clickButtonByLabel(container, "Remove computed field");

    expect(onComputedFieldRemove).toHaveBeenCalledWith(
      "vessels",
      "recommended-speed"
    );
  });

  it("lists a published read-only scalar Function bound to the selected object", () => {
    const container = renderDetail(undefined, {
      logicFunctionDefinitions: [{
        id: "logic.speed-advisory",
        title: { default: "Operational speed advisory" },
        version: "0.1.0",
        status: "beta",
        inputs: [{ id: "speed", label: { default: "Speed" }, type: "double", required: true }],
        outputs: [{ id: "result", label: { default: "Result" }, type: "number", required: true }],
        ontologyBinding: { objectTypeIds: ["Vessel"], readPolicy: "current_user" },
        execution: {
          defaultMode: "read_only",
          allowedModes: ["read_only"],
          reviewPolicy: "none",
          auditLevel: "full"
        }
      } as never],
      projectId: "project-one"
    });

    expect(container.textContent).toContain("Operational speed advisory");
    expect(container.textContent).toContain("Run function");
  });
});

function clickButton(container: HTMLDivElement, text: string) {
  const button = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === text
  );
  expect(button).toBeDefined();
  act(() => button!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

function clickButtonByLabel(container: HTMLDivElement, label: string) {
  const button = container.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  expect(button).not.toBeNull();
  act(() => button!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

function renderDetail(
  objectType?: Parameters<typeof MapObjectSelectionDetail>[0]["objectType"],
  overrides: Partial<Parameters<typeof MapObjectSelectionDetail>[0]> = {}
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  const selection = {
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Vessel 1",
    bindingId: "position",
    point: {
      id: "point-1",
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      displayName: "Vessel 1",
      bindingId: "position",
      longitude: 103.8,
      latitude: 1.3
    },
    record: {
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      properties: { status: "Underway" },
      timeSeries: {
        properties: {
          speed: [{ timestamp: "2026-07-25T01:00:00.000Z", value: 12 }]
        }
      }
    }
  } satisfies MapSelection;
  const binding = {
    id: "arrival",
    shape: "diamond"
  } as MapTimeBinding;
  const event = {
    id: "arrival-1",
    bindingId: "arrival",
    layerId: "vessels",
    objectTypeId: "Vessel",
    objectId: "vessel-1",
    displayName: "Arrival",
    shape: "diamond",
    timestamp: Date.parse("2026-07-25T01:00:00.000Z"),
    endTimestamp: Date.parse("2026-07-25T01:00:00.000Z"),
    isoTimestamp: "2026-07-25T01:00:00.000Z",
    endIsoTimestamp: "2026-07-25T01:00:00.000Z",
    color: "#2d72d2"
  } satisfies MapTimelineEntry;
  const valueSource = {
    type: "function",
    functionId: "recommended-speed",
    version: "1.0.0",
    objectInputId: "vessels",
    outputId: "speedByVessel",
    identityPath: "objectId"
  } as const;
  const sourceKey = [
    valueSource.functionId,
    valueSource.version,
    valueSource.objectInputId,
    valueSource.outputId,
    valueSource.identityPath
  ].map(encodeURIComponent).join(":");
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapObjectSelectionDetail
        bindings={[binding]}
        entries={[event]}
        extent={{
          start: Date.parse("2026-07-25T00:00:00.000Z"),
          end: Date.parse("2026-07-25T02:00:00.000Z")
        }}
        functionStyleValuesByLayerId={{
          vessels: { [sourceKey]: { "vessel-1": 12.5 } }
        }}
        linkedEventLimit={500}
        layers={[{
          id: "vessels",
          objectType: {
            id: "Vessel",
            displayField: "status",
            properties: [{ id: "speed", label: "Speed", type: "number" }],
            timeSeriesProperties: [{ propertyId: "speed", valueType: "number" }]
          },
          records: [selection.record],
          points: [selection.point],
          style: {
            opacity: 1,
            displays: [],
            computedFields: [{ id: "recommended-speed", valueSource }]
          }
        } as never]}
        objectType={objectType ?? defaultVesselObjectType}
        relatedLinks={[]}
        selectedTime={Date.parse("2026-07-25T01:00:00.000Z")}
        selection={selection}
        timeSettings={{ timeZone: "utc", timeFormat: "24-hour" }}
        viewport={null}
        {...overrides}
      />
    </I18nProvider>
  ));
  return container;
}
