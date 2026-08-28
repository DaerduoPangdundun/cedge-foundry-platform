// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ObjectTypeConfigForm } from "../../../shared/types";
import { ObjectTypeConfigEditor } from "./ObjectTypeConfigEditor";
import type { ObjectPropertyRow, ObjectValidationItem } from "./ObjectTypeDetailModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  function Button({ children, text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { text?: ReactNode }) {
    return React.createElement("button", props, text ?? children);
  }
  function HTMLSelect({ children, fill: _fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) {
    return React.createElement("select", props, children);
  }
  function InputGroup({ fill: _fill, ...props }: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean }) {
    return React.createElement("input", props);
  }
  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { ...props, "data-icon": icon });
  }
  function Tag({ children }: { children?: ReactNode }) {
    return React.createElement("span", null, children);
  }
  return {
    Button,
    HTMLSelect,
    InputGroup,
    Icon,
    Intent: { DANGER: "danger", PRIMARY: "primary", SUCCESS: "success", WARNING: "warning" },
    Tag
  };
});

vi.mock("./ObjectValidationSummary", () => ({ ObjectValidationSummary: () => null }));

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("ObjectTypeConfigEditor", () => {
  it("disables reset and save controls while configuration is review-locked", () => {
    renderEditor(true);

    expect(buttonNamed("Reset")?.disabled).toBe(true);
    expect(buttonNamed("Save config draft")?.disabled).toBe(true);
    expect(container?.querySelector<HTMLFieldSetElement>("fieldset")?.disabled).toBe(true);
  });

  it("keeps reset and save controls available when configuration is editable", () => {
    renderEditor(false);

    expect(buttonNamed("Reset")?.disabled).toBe(false);
    expect(buttonNamed("Save config draft")?.disabled).toBe(false);
    expect(container?.querySelector<HTMLFieldSetElement>("fieldset")?.disabled).toBe(false);
  });

  it("makes promoted object types prominent in the same draft patch", () => {
    const onChange = vi.fn();
    renderEditor(false, onChange);
    const statusSelect = Array.from(container?.querySelectorAll("select") ?? [])
      .find((select) => Array.from(select.options).some((option) => option.value === "promoted"));

    expect(Array.from(statusSelect?.options ?? []).map((option) => option.value)).toEqual([
      "", "promoted", "active", "experimental", "deprecated", "example"
    ]);
    act(() => {
      if (!statusSelect) throw new Error("Development status select not found");
      statusSelect.value = "promoted";
      statusSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({
      developmentStatus: "promoted",
      displayVisibility: "prominent"
    });
  });
});

function renderEditor(locked: boolean, onChange = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <ObjectTypeConfigEditor
        changed
        form={configForm()}
        i18n={createI18n("en-US")}
        locked={locked}
        lockedReason="This configuration is under review."
        properties={properties()}
        saving={false}
        validationItems={[] as ObjectValidationItem[]}
        validationStatus="validated"
        onChange={onChange}
        onReset={vi.fn()}
        onSave={vi.fn()}
      />
    );
  });
}

function configForm(): ObjectTypeConfigForm {
  return {
    name: "Monster",
    label: "Monster",
    description: "",
    developmentStatus: "experimental",
    displayVisibility: "normal",
    primaryKey: "monster_id",
    displayField: "monster_id",
    keyProperties: "monster_id",
    lifecycleStates: "",
    mappedTools: "",
    derivedSignals: "",
    defaultSelectionPanel: "properties"
  };
}

function properties(): ObjectPropertyRow[] {
  return [{
    id: "monster_id",
    apiName: "monster_id",
    name: "Monster Id",
    role: "Key property",
    source: "monster_id",
    sourceKind: "mapped",
    type: "string",
    required: true,
    title: true,
    isMapped: true,
    columnLabel: "monster_id",
    developmentStatus: "experimental",
    displayVisibility: "normal",
    primary: true
  }];
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return Array.from(container?.querySelectorAll("button") ?? [])
    .find((button) => button.textContent === name);
}
