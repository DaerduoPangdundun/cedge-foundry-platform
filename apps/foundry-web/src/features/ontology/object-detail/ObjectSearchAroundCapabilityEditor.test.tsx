// @vitest-environment happy-dom

import { act, type InputHTMLAttributes, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { LinkType, ObjectTypeConfigForm } from "../../../shared/types";
import { ObjectSearchAroundCapabilityEditor } from "./ObjectSearchAroundCapabilityEditor";

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  const Control = ({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => (
    React.createElement("label", null, React.createElement("input", { ...props, type: "checkbox" }), label)
  );
  return {
    Checkbox: Control,
    Switch: Control,
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon })
  };
});

describe("Object Search Around capability editor", () => {
  it("writes link merge selections to the governed object configuration", () => {
    const onChange = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<ObjectSearchAroundCapabilityEditor
      form={form()}
      i18n={createI18n("en-US")}
      links={[link("pond-inspection"), link("inspection-finding")]}
      onChange={onChange}
    />));
    const inputs = [...container.querySelectorAll("input")];
    act(() => inputs[1]?.click());
    expect(onChange).toHaveBeenLastCalledWith({
      searchAround: { incomingLinkTypeIdsToMerge: ["pond-inspection"] }
    });
    act(() => inputs[0]?.click());
    expect(onChange).toHaveBeenLastCalledWith({ searchAround: { linkMergeAlways: true } });
    act(() => root.unmount());
  });
});

function link(id: string): LinkType {
  return { id, label: id, description: "", from: "Pond", to: "Inspection",
    cardinality: "many_to_many", dataSources: [], resolverTools: [], implemented: true };
}

function form(): ObjectTypeConfigForm {
  return { name: "Inspection", label: "Inspection", description: "", developmentStatus: "active",
    displayVisibility: "normal", primaryKey: "id", displayField: "id", keyProperties: "id",
    lifecycleStates: "", mappedTools: "", derivedSignals: "", defaultSelectionPanel: "properties" };
}
