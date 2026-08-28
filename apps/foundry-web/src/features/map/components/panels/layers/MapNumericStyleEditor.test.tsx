// @vitest-environment happy-dom

import { act, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { MapFunctionStyleCandidate } from "../../../model/functions/mapFunctionStyle";
import type { MapLayerState, MapNumericStyle } from "../../../model/shared/mapTypes";
import { MapNumericStyleEditor } from "./MapNumericStyleEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  ),
  Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  HTMLSelect: ({ fill: _fill, children, ...props }:
    SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => (
      <select {...props}>{children}</select>
    )
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapNumericStyleEditor", () => {
  it("offers official Property, Function, and Measure value sources", () => {
    const container = renderEditor({
      mode: "value",
      valueSource: { type: "time-series", propertyId: "riskMeasure" },
      mapping: "scaled",
      inputMin: 0,
      inputMax: 100,
      outputMin: 1,
      outputMax: 10
    }, vi.fn());

    const valueFrom = selectForLabel(container, "Value from");
    expect([...valueFrom.options].map(({ text, value, disabled }) => ({ text, value, disabled })))
      .toEqual([
        { text: "Property", value: "property", disabled: false },
        { text: "Function", value: "function", disabled: false },
        { text: "Measure", value: "time-series", disabled: false }
      ]);
    expect(selectForLabel(container, "Measure").value).toBe("riskMeasure");
    expect(container.textContent).toContain("Infer input range from data");
  });

  it("infers a property domain when scaled styling is selected", async () => {
    const onChange = vi.fn<(style: MapNumericStyle) => void>();
    const container = renderEditor({ mode: "fixed" }, onChange);
    const mode = selectForLabel(container, "Line width");
    await act(async () => {
      mode.value = "scaled";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });
    expect(onChange).toHaveBeenLastCalledWith({
      mode: "value",
      valueSource: { type: "property", propertyId: "severity" },
      mapping: "scaled",
      inputMin: 10,
      inputMax: 90,
      outputMin: 1,
      outputMax: 10
    });
  });
});

function renderEditor(style: MapNumericStyle, onChange: (style: MapNumericStyle) => void) {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <MapNumericStyleEditor
        fixedValue={2}
        functionDomainResolver={async () => [20, 80]}
        functionStyleCandidates={[functionCandidate()]}
        label="Line width"
        layer={layer()}
        onChange={onChange}
        onFixedValueChange={vi.fn()}
        propertyDomainResolver={async () => [10, 90]}
        propertyDomains={{}}
        style={style}
      />
    </I18nProvider>
  ));
  return container;
}

function layer(): MapLayerState {
  return {
    id: "routes",
    records: [],
    objectType: {
      id: "Route",
      properties: [
        { id: "severity", label: "Severity", type: "double", required: false },
        { id: "riskMeasure", label: "Risk measure", type: "double", required: false }
      ],
      timeSeriesProperties: [{ propertyId: "riskMeasure", valueType: "double" }]
    }
  } as unknown as MapLayerState;
}

function functionCandidate(): MapFunctionStyleCandidate {
  return {
    definition: { id: "route-width", version: "1.0.0" },
    objectInput: { id: "routes", type: "object_set", objectTypeId: "Route" },
    output: { id: "widthByRoute", type: "object" },
    block: { batchCalculation: { identityPath: "objectId" } }
  } as unknown as MapFunctionStyleCandidate;
}

function selectForLabel(container: HTMLDivElement, text: string): HTMLSelectElement {
  const label = [...container.querySelectorAll("label")].find(
    (candidate) => candidate.querySelector(":scope > span")?.textContent === text
  );
  const select = label?.querySelector("select");
  expect(select).toBeTruthy();
  return select!;
}
