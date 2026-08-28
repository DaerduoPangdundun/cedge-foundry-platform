// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, SelectHTMLAttributes } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import { ObjectRadiusCapabilityEditor } from "./ObjectRadiusCapabilityEditor";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    HTMLSelect: ({ fill: _fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & {
      fill?: boolean;
    }) => React.createElement("select", props),
    Icon: ({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) => (
      React.createElement("span", { ...props, "data-icon": icon })
    )
  } satisfies Record<string, unknown>;
});

describe("Object radius capability editor", () => {
  it("offers only governed numeric non-derived properties", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(
      <ObjectRadiusCapabilityEditor
        form={form()}
        i18n={createI18n("en-US")}
        properties={[
          property("radiusMeters", "Radius", "double"),
          property("name", "Name", "string"),
          { ...property("derivedRadius", "Derived radius", "double"), derived: true }
        ]}
        onChange={onChange}
      />
    ));
    const select = container.querySelector("select")!;
    expect([...select.options].map((option) => option.value)).toEqual(["", "radiusMeters"]);
    act(() => {
      select.value = "radiusMeters";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({ radiusPropertyId: "radiusMeters" });
    act(() => root.unmount());
  });
});

function form(): ObjectTypeConfigForm {
  return {
    name: "Shrimp pond",
    label: "Shrimp pond",
    description: "",
    developmentStatus: "active",
    displayVisibility: "normal",
    primaryKey: "pondId",
    displayField: "pondId",
    keyProperties: "pondId",
    lifecycleStates: "",
    mappedTools: "",
    derivedSignals: "",
    defaultSelectionPanel: "properties",
    radiusPropertyId: ""
  };
}

function property(id: string, name: string, type: string) {
  return {
    id,
    apiName: id,
    name,
    role: "Property" as const,
    source: id,
    sourceKind: "mapped" as const,
    type,
    required: false,
    title: false,
    isMapped: true,
    columnLabel: id,
    developmentStatus: "active" as const,
    displayVisibility: "normal" as const,
    primary: false
  };
}
