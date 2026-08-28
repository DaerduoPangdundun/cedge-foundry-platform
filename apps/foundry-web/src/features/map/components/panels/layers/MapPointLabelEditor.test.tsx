// @vitest-environment happy-dom

import {
  act,
  type ButtonHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { MapPointLabelStyle } from "../../../model/shared/mapTypes";
import {
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../model/functions/mapFunctionStyle";
import {
  MapPointLabelEditor,
  moveLabelRow,
  nextLabelRow
} from "./MapPointLabelEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    icon: _icon,
    minimal: _minimal,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    minimal?: boolean;
    text?: ReactNode;
  }) => <button {...props}>{text}</button>,
  Callout: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  HTMLSelect: ({
    fill: _fill,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => <select {...props} />,
  Switch: ({
    label,
    ...props
  }: React.InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => (
    <label><input type="checkbox" {...props} />{label}</label>
  )
}));

vi.mock("./MapZoomRangeEditor", () => ({
  MapZoomRangeEditor: () => <div>Zoom range</div>
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapPointLabelEditor", () => {
  it("exposes the official visibility, presentation, row, header, and missing-data controls", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapPointLabelEditor
          currentZoom={11}
          label={label()}
          onChange={onChange}
          properties={[
            { id: "callSign", label: "Call sign", type: "string" },
            { id: "draft", label: "Draft", type: "double" }
          ]}
        />
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Visibility");
    expect(container.textContent).toContain("Style");
    expect(container.textContent).toContain("Enable header");
    expect(container.textContent).toContain("Show missing data");
    expect(container.textContent).toContain("Add label row");
    expect(container.textContent).toContain("Row display name");
    expect(container.textContent).toContain("Show row title");
    const selects = container.querySelectorAll("select");
    expect(selects).toHaveLength(3);
    expect(selects[0]!.value).toBe("always");
    expect(selects[1]!.value).toBe("card");

    act(() => {
      selects[0]!.value = "hover";
      selects[0]!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      visibility: "hover"
    }));

    const add = [...container.querySelectorAll("button")]
      .find((button) => button.textContent === "Add label row");
    act(() => add!.click());
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      rows: [
        { type: "display-name" },
        { type: "property", propertyId: "callSign" }
      ]
    }));
  });

  it("reorders complete label rows without changing their governed sources", () => {
    expect(moveLabelRow([
      { type: "display-name", displayName: "Pond", showTitle: true },
      { type: "property", propertyId: "status" },
      { type: "time-series-property", propertyId: "oxygen" }
    ], 2, 0)).toEqual([
      { type: "time-series-property", propertyId: "oxygen" },
      { type: "display-name", displayName: "Pond", showTitle: true },
      { type: "property", propertyId: "status" }
    ]);
  });

  it("exposes drag ordering and applies row presentation edits through the editor", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapPointLabelEditor
          currentZoom={11}
          label={{
            ...label(),
            rows: [
              { type: "display-name" },
              { type: "property", propertyId: "status" }
            ]
          }}
          onChange={onChange}
          properties={[{ id: "status", label: "Status", type: "string" }]}
        />
      </I18nProvider>
    ));

    const handles = container.querySelectorAll<HTMLElement>('[draggable="true"]');
    const rows = container.querySelectorAll<HTMLElement>(".map-application__layer-style-row");
    expect(handles).toHaveLength(2);
    expect(handles[0]!.getAttribute("aria-label")).toBe("Drag to reorder label row 1");
    act(() => handles[0]!.dispatchEvent(new KeyboardEvent("keydown", {
      bubbles: true,
      key: "ArrowDown"
    })));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      rows: [
        { type: "property", propertyId: "status" },
        { type: "display-name" }
      ]
    }));
    onChange.mockClear();

    const displayNameInput = rows[0]!.querySelector<HTMLInputElement>('input[type="text"]');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")
        ?.set?.call(displayNameInput, "Asset name");
      displayNameInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      rows: [
        { type: "display-name", displayName: "Asset name" },
        { type: "property", propertyId: "status" }
      ]
    }));
  });

  it("chooses the first unused ontology property for a new row", () => {
    expect(nextLabelRow(
      [{ type: "property", propertyId: "callSign" }],
      ["callSign", "draft"]
    )).toEqual({ type: "property", propertyId: "draft" });
    expect(nextLabelRow(
      [{ type: "property", propertyId: "callSign" }],
      ["callSign"],
      ["oxygen"]
    )).toEqual({ type: "series", propertyId: "oxygen" });
  });

  it("offers published time-series properties as distinct governed rows", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapPointLabelEditor
          currentZoom={11}
          label={label()}
          onChange={onChange}
          properties={[{ id: "oxygen", label: "Dissolved oxygen", type: "double" }]}
          timeSeriesProperties={[{ propertyId: "oxygen", valueType: "number" }]}
        />
      </I18nProvider>
    ));
    const rowSelect = container.querySelectorAll("select")[2]!;
    const option = [...rowSelect.options].find(
      (candidate) => candidate.textContent === "Dissolved oxygen · Series"
    );
    expect(option).toBeDefined();
    act(() => {
      rowSelect.value = option!.value;
      rowSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      rows: [{ type: "series", propertyId: "oxygen" }]
    }));
  });

  it("offers only supplied compatible published Functions as versioned rows", () => {
    const onChange = vi.fn();
    const candidate = functionCandidate();
    const source = mapFunctionValueSource(candidate);
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapPointLabelEditor
          currentZoom={11}
          functionStyleCandidates={[candidate]}
          functionStyleErrors={{
            [mapFunctionValueSourceKey(source)]: "Configured Function version is unavailable"
          }}
          label={{ ...label(), rows: [{ type: "function", valueSource: source }] }}
          onChange={onChange}
          properties={[]}
        />
      </I18nProvider>
    ));
    const rowSelect = container.querySelectorAll("select")[2]!;
    const option = [...rowSelect.options].find(
      (candidate) => candidate.textContent === "Pond risk · 1.0.0 · Function"
    );
    expect(option).toBeDefined();
    expect(container.textContent).toContain("Configured Function version is unavailable");
    act(() => {
      rowSelect.value = option!.value;
      rowSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      rows: [{
        type: "function",
        valueSource: {
          type: "function",
          functionId: "pond-risk",
          version: "1.0.0",
          objectInputId: "ponds",
          outputId: "riskByPond",
          identityPath: "objectId"
        }
      }]
    }));
  });

  it("offers published linked Ontology Events and stores their system identities", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapPointLabelEditor
          currentZoom={11}
          label={label()}
          onChange={onChange}
          properties={[]}
          relatedLinks={[{
            direction: "outgoing",
            link: { id: "vessel-port-calls", label: "Port calls" },
            targetObjectType: {
              id: "PortCall",
              label: "Port call",
              properties: [
                { id: "arrival", type: "timestamp" },
                { id: "departure", type: "timestamp" }
              ],
              event: {
                startTimePropertyId: "arrival",
                endTimePropertyId: "departure"
              }
            }
          } as never]}
        />
      </I18nProvider>
    ));

    const rowSelect = container.querySelectorAll("select")[2]!;
    const linkedCountOption = [...rowSelect.options].find((option) => (
      option.textContent?.includes("linked object count")
    ));
    expect(linkedCountOption).toBeDefined();
    act(() => {
      rowSelect.value = linkedCountOption!.value;
      rowSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      rows: [{
        type: "linked-object-count",
        linkTypeId: "vessel-port-calls",
        linkedObjectTypeId: "PortCall",
        direction: "outgoing"
      }]
    }));
    const eventOption = [...rowSelect.options].find((option) => (
      option.textContent === "Active Port call count · Port calls"
    ));
    expect(eventOption).toBeDefined();
    act(() => {
      rowSelect.value = eventOption!.value;
      rowSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      rows: [{
        type: "active-linked-event-count",
        linkTypeId: "vessel-port-calls",
        linkedObjectTypeId: "PortCall",
        direction: "outgoing"
      }]
    }));
  });
});

function label(): MapPointLabelStyle {
  return {
    visibility: "always",
    presentation: "card",
    rows: [{ type: "display-name" }],
    enableHeader: true,
    showMissingData: true,
    zoom: { min: 8, max: 20 }
  };
}

function functionCandidate(): MapFunctionStyleCandidate {
  return {
    definition: {
      id: "pond-risk",
      title: "Pond risk",
      version: "1.0.0"
    },
    objectInput: {
      id: "ponds",
      type: "object_set",
      objectTypeId: "Pond"
    },
    output: { id: "riskByPond", type: "object" },
    block: {
      batchCalculation: { identityPath: "objectId" }
    }
  } as unknown as MapFunctionStyleCandidate;
}
