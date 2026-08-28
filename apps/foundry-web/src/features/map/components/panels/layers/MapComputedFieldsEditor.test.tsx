// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../../i18n";
import { I18nProvider } from "../../../../../i18n/context";
import type { MapFunctionStyleCandidate } from "../../../model/functions/mapFunctionStyle";
import type { MapLayerState } from "../../../model/shared/mapTypes";
import { MapComputedFieldsEditor } from "./MapComputedFieldsEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: (props: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string }) => (
    <button {...props} />
  ),
  Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  HTMLSelect: ({
    fill: _fill,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => <select {...props} />
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("MapComputedFieldsEditor", () => {
  it("adds a compatible published Function as a persisted computed field", () => {
    const onStyleChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapComputedFieldsEditor
          candidates={[candidate()]}
          layer={layer()}
          onStyleChange={onStyleChange}
        />
      </I18nProvider>
    ));
    const select = container.querySelector("select");
    expect(select).not.toBeNull();
    const value = select!.querySelectorAll("option")[1]!.value;
    act(() => {
      select!.value = value;
      select!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onStyleChange).toHaveBeenCalledWith("vessels", {
      computedFields: [{
        id: value,
        valueSource: {
          type: "function",
          functionId: "recommended-speed",
          version: "1.0.0",
          objectInputId: "vessels",
          outputId: "speedByVessel",
          identityPath: "objectId"
        }
      }]
    });
  });
});

function layer(): MapLayerState {
  return {
    id: "vessels",
    objectType: { id: "Vessel", properties: [] },
    records: [],
    style: { opacity: 1, displays: [] }
  } as unknown as MapLayerState;
}

function candidate(): MapFunctionStyleCandidate {
  const valueSource = {
    sourceRef: "vessels",
    identityPath: "objectId",
    calculationSource: "item.properties.speed"
  };
  return {
    definition: {
      id: "recommended-speed",
      title: "Recommended speed",
      version: "1.0.0",
      status: "stable"
    },
    objectInput: {
      id: "vessels",
      label: "Vessels",
      type: "object_set",
      required: true,
      objectTypeId: "Vessel"
    },
    output: {
      id: "speedByVessel",
      label: "Speed by vessel",
      type: "object",
      required: true
    },
    block: {
      id: "calculate",
      kind: "create_variable",
      label: "Calculate",
      batchCalculation: valueSource
    }
  } as unknown as MapFunctionStyleCandidate;
}
