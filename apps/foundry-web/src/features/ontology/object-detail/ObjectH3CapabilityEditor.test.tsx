// @vitest-environment happy-dom

import { act } from "react";
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes
} from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import { ObjectH3CapabilityEditor } from "./ObjectH3CapabilityEditor";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ text, children, icon: _icon, minimal: _minimal, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
      text?: ReactNode;
      icon?: string;
      minimal?: boolean;
    }) => React.createElement("button", props, text ?? children),
    HTMLSelect: ({ fill: _fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) => (
      React.createElement("select", props)
    ),
    Icon: ({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) => (
      React.createElement("span", { ...props, "data-icon": icon })
    ),
    InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => React.createElement("input", props)
  };
});

describe("Object H3 capability editor", () => {
  it("derives a new governed binding from an available String property", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(
      <ObjectH3CapabilityEditor
        form={form()}
        i18n={createI18n("en-US")}
        properties={[{
          id: "h3Cell",
          apiName: "h3Cell",
          name: "H3 cell",
          role: "Property",
          source: "h3_cell",
          sourceKind: "mapped",
          type: "string",
          required: false,
          title: false,
          isMapped: true,
          columnLabel: "h3_cell",
          developmentStatus: "active",
          displayVisibility: "normal",
          primary: false
        }]}
        onChange={onChange}
      />
    ));
    const add = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Add H3 binding"
    );
    act(() => add?.click());
    expect(onChange).toHaveBeenCalledWith({
      h3Bindings: [{ bindingId: "h3-h3cell", propertyId: "h3Cell" }]
    });
    act(() => root.unmount());
  });
});

function form(): ObjectTypeConfigForm {
  return {
    name: "Pond reading",
    label: "Pond reading",
    description: "",
    developmentStatus: "active",
    displayVisibility: "normal",
    primaryKey: "readingId",
    displayField: "readingId",
    keyProperties: "readingId",
    lifecycleStates: "",
    mappedTools: "",
    derivedSignals: "",
    defaultSelectionPanel: "properties",
    h3Bindings: []
  };
}
