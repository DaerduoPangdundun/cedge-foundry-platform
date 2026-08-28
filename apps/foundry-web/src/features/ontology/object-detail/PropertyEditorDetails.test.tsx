// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { OntologyPropertyDefinition } from "#shared/ontology";
import type { ObjectTypeConfigForm, SharedProperty, ValueType } from "../../../shared/types";
import { PropertyEditorDetails } from "./PropertyEditorDetails";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    text,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    const label = children ?? (typeof text === "string" ? text : typeof icon === "string" ? icon : "");
    return React.createElement("button", props, label);
  }

  function Callout({ children, ...props }: HTMLAttributes<HTMLDivElement> & { children?: React.ReactNode }) {
    return React.createElement("div", { role: "alert", ...props }, children);
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function HTMLSelect(props: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) {
    const { fill: _fill, ...selectProps } = props;
    return React.createElement("select", selectProps);
  }

  function InputGroup(props: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean }) {
    const { fill: _fill, ...inputProps } = props;
    return React.createElement("input", inputProps);
  }

  function Switch(props: InputHTMLAttributes<HTMLInputElement>) {
    return React.createElement("input", { ...props, type: "checkbox" });
  }

  function Tag({ children }: { children?: React.ReactNode }) {
    return React.createElement("span", null, children);
  }

  function Tooltip({ children }: { children?: React.ReactNode }) {
    return React.createElement(React.Fragment, null, children);
  }

  return { Button, Callout, HTMLSelect, Icon, InputGroup, Switch, Tag, Tooltip };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("PropertyEditorDetails", () => {
  it("sets the selected property as the title key through the object config form", () => {
    const onConfigChange = vi.fn();
    renderDetails({ onConfigChange });

    expect(textContent()).toContain("Title key");
    expect(textContent()).toContain("Monster Id");

    const enabledSwitches = Array.from(container?.querySelectorAll<HTMLInputElement>("input[type='checkbox']:not(:disabled)") ?? []);
    act(() => {
      enabledSwitches[0]?.click();
    });

    expect(onConfigChange).toHaveBeenCalledWith({ displayField: "name" });
  });

  it("shows source, display, interaction, and dependent metadata in functional tabs", () => {
    renderDetails({ onConfigChange: vi.fn() });

    act(() => buttonNamed("Source")?.click());
    expect(activeTab()).toBe("Source");
    expect(textContent()).toContain("Source field");
    expect(Array.from(container?.querySelectorAll<HTMLSelectElement>("select") ?? [])
      .some((select) => select.value === "name")).toBe(true);

    act(() => buttonNamed("Interaction")?.click());
    expect(activeTab()).toBe("Interaction");
    expect(textContent()).toContain("Require values");
    expect(textContent()).toContain("Allow multiple");

    act(() => buttonNamed("Dependents")?.click());
    expect(activeTab()).toBe("Dependents");
    expect(textContent()).toContain("Identifier");
  });

  it("binds an eligible inline edit Action from the Interaction tab", () => {
    const onPropertyChange = vi.fn();
    renderDetails({
      inlineEditActions: [{
        id: "update_monster_name",
        title: "Update monster name",
        editablePropertyIds: ["name"]
      }],
      onConfigChange: vi.fn(),
      onPropertyChange
    });

    act(() => buttonNamed("Interaction")?.click());
    const select = container?.querySelector<HTMLSelectElement>(
      "select[aria-label='Inline edit Action']"
    );
    expect(Array.from(select?.options ?? []).map((option) => option.text)).toEqual([
      "No inline edit Action",
      "Update monster name"
    ]);
    act(() => {
      if (!select) return;
      select.value = "update_monster_name";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onPropertyChange).toHaveBeenCalledWith({
      inlineEditActionTypeId: "update_monster_name"
    });
  });

  it("locks active property API names and deletion", () => {
    renderDetails({ onConfigChange: vi.fn() });

    const apiNameInput = Array.from(container?.querySelectorAll<HTMLInputElement>("input") ?? [])
      .find((input) => input.value === "name");
    expect(apiNameInput?.disabled).toBe(true);
    expect(buttonNamed("Delete property")?.disabled).toBe(true);
  });

  it("locks display configuration controls for derived signals", () => {
    const derivedProperty: ObjectPropertyRow = {
      ...properties()[1],
      derived: true,
      role: "Derived signal",
      type: "number",
      valueFormatting: {
        kind: "numeric",
        style: "currency",
        currencyCode: "USD",
        useGrouping: true,
        notation: "standard"
      },
      conditionalFormatting: [{
        id: "risk-format-1",
        kind: "always",
        formatting: { intent: "warning" }
      }],
      typeClasses: [{ kind: "metric", name: "risk" }]
    };
    renderDetails({ onConfigChange: vi.fn(), selectedProperty: derivedProperty });

    act(() => buttonNamed("Display")?.click());
    const controls = Array.from(container?.querySelectorAll<HTMLElement>(
      ".property-editor-tab-panel input, .property-editor-tab-panel select, "
      + ".property-editor-tab-panel textarea, .property-editor-tab-panel button"
    ) ?? []);
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((control) => (control as HTMLInputElement).disabled)).toBe(true);
  });

  it("blocks saving a property when its API name conflicts with another property", () => {
    const duplicateProperty = {
      ...properties()[0],
      apiName: "name"
    };
    renderDetails({ onConfigChange: vi.fn(), selectedProperty: duplicateProperty });

    expect(textContent()).toContain('Property API name "name" must be unique within the object type.');
    const apiNameInput = Array.from(container?.querySelectorAll<HTMLInputElement>("input") ?? [])
      .find((input) => input.value === "name" && !input.disabled);
    expect(apiNameInput?.getAttribute("aria-invalid")).toBe("true");
    expect(buttonNamed("Save config draft")?.getAttribute("disabled")).toBe("");
  });

  it("blocks saving a property when its API name is blank", () => {
    const blankProperty = { ...properties()[0], apiName: " " };
    renderDetails({ onConfigChange: vi.fn(), selectedProperty: blankProperty });

    expect(textContent()).toContain("Property API name is required.");
    const apiNameInput = Array.from(container?.querySelectorAll<HTMLInputElement>("input") ?? [])
      .find((input) => input.value === " " && !input.disabled);
    expect(apiNameInput?.getAttribute("aria-invalid")).toBe("true");
    expect(buttonNamed("Save config draft")?.getAttribute("disabled")).toBe("");
  });

  it("persists render hints from the display tab", () => {
    const onPropertyChange = vi.fn();
    renderDetails({ onConfigChange: vi.fn(), onPropertyChange });

    act(() => buttonNamed("Display")?.click());
    expect(textContent()).toContain("Render hints");
    const sortableRow = Array.from(container?.querySelectorAll(".property-editor-switch-row") ?? [])
      .find((row) => row.textContent?.includes("Sortable"));
    const sortableSwitch = sortableRow?.querySelector<HTMLInputElement>("input[type='checkbox']");
    act(() => sortableSwitch?.click());

    expect(onPropertyChange).toHaveBeenCalledWith({ renderHints: ["sortable"] });
  });

  it("offers base-type-compatible value formatting and persists the selection", () => {
    const onPropertyChange = vi.fn();
    renderDetails({ onConfigChange: vi.fn(), onPropertyChange });

    act(() => buttonNamed("Display")?.click());
    const formattingSelect = Array.from(container?.querySelectorAll<HTMLSelectElement>("select") ?? [])
      .find((select) => Array.from(select.options).some((option) => option.text === "Foundry ID formatting"));
    expect(Array.from(formattingSelect?.options ?? []).map((option) => option.text)).toEqual([
      "No formatting",
      "Foundry ID formatting",
      "Resource RID formatting",
      "Artifact GID formatting"
    ]);
    act(() => {
      if (!formattingSelect) return;
      formattingSelect.value = "foundry_id";
      formattingSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(onPropertyChange).toHaveBeenCalledWith({ valueFormatting: { kind: "foundry_id" } });
  });

  it("offers registry-backed shared properties and value types for the property base type", () => {
    const onPropertyChange = vi.fn();
    renderDetails({
      onConfigChange: vi.fn(),
      onPropertyChange,
      sharedProperties: [{
        id: "shared-property:status",
        apiName: "status",
        label: "Status",
        description: "Shared status",
        type: "string",
        objectTypeIds: ["Monster"],
        propertyIds: ["Monster.name"],
        requiredCount: 0,
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:status",
        apiName: "status",
        label: "Status",
        description: "Status values",
        baseType: "text",
        version: "1.0.0",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }]
    });

    const valueTypeSelect = container?.querySelector<HTMLSelectElement>("select[aria-label='Value type']");
    expect(Array.from(valueTypeSelect?.options ?? []).map((option) => option.value)).toContain("value-type:status");
    act(() => {
      if (!valueTypeSelect) return;
      valueTypeSelect.value = "value-type:status";
      valueTypeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onPropertyChange).toHaveBeenCalledWith({ valueTypeId: "value-type:status" });

    const sharedPropertySelect = container?.querySelector<HTMLSelectElement>("select[aria-label='Shared property']");
    expect(Array.from(sharedPropertySelect?.options ?? []).map((option) => option.value)).toContain("shared-property:status");
    act(() => {
      if (!sharedPropertySelect) return;
      sharedPropertySelect.value = "shared-property:status";
      sharedPropertySelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onPropertyChange).toHaveBeenCalledWith({ sharedPropertyId: "shared-property:status" });
  });

  it("edits property-owned struct fields and retires Struct Value Type ids", () => {
    const onPropertyChange = vi.fn();
    renderDetails({
      onConfigChange: vi.fn(),
      onPropertyChange,
      selectedProperty: {
        ...properties()[1]!,
        type: "struct",
        structFields: [{ id: "street", apiName: "street", label: "Street", type: "string" }]
      }
    });

    expect(textContent()).toContain("Struct fields");
    const apiNameInput = Array.from(container?.querySelectorAll<HTMLInputElement>("input") ?? [])
      .find((input) => input.value === "street");
    act(() => {
      if (!apiNameInput) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(apiNameInput, "streetName");
      apiNameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onPropertyChange).toHaveBeenCalledWith({
      structFields: [{ id: "street", apiName: "streetName", label: "Street", type: "string", rid: undefined }],
      structTypeId: undefined
    });
  });

  it("matches Shared Properties by normalized type and canonical id", () => {
    renderDetails({
      onConfigChange: vi.fn(),
      selectedProperty: {
        ...properties()[1]!,
        sharedPropertyId: "status"
      },
      sharedProperties: [{
        id: "shared-property:status",
        apiName: "status",
        label: "Status",
        description: "Shared status",
        type: "text",
        objectTypeIds: ["Monster"],
        propertyIds: ["Monster.name"],
        requiredCount: 0,
        status: "ready"
      }]
    });

    const sharedPropertySelect = container?.querySelector<HTMLSelectElement>("select[aria-label='Shared property']");
    expect(Array.from(sharedPropertySelect?.options ?? []).map((option) => option.value)).toContain("shared-property:status");
    expect(textContent()).not.toContain("incompatible with shared property");
  });

  it("blocks saving known Value Type and Shared Property type mismatches", () => {
    renderDetails({
      onConfigChange: vi.fn(),
      selectedProperty: {
        ...properties()[1]!,
        valueTypeId: "value-type:number",
        sharedPropertyId: "shared-property:amount"
      },
      sharedProperties: [{
        id: "shared-property:amount",
        apiName: "amount",
        label: "Amount",
        description: "Numeric amount",
        type: "number",
        objectTypeIds: ["Monster"],
        propertyIds: ["Monster.name"],
        requiredCount: 0,
        status: "ready"
      }],
      valueTypes: [{
        id: "value-type:number",
        apiName: "number",
        label: "Number",
        description: "Numeric values",
        baseType: "number",
        version: "1.0.0",
        constraints: [],
        usedByProperties: [],
        status: "ready"
      }]
    });

    expect(textContent()).toContain("is incompatible with value type value-type:number base type number");
    expect(textContent()).toContain("is incompatible with shared property shared-property:amount type number");
    expect(buttonNamed("Save config draft")?.getAttribute("disabled")).toBe("");
  });

  it("adds and copies conditional formatting rules", () => {
    const onPropertyChange = vi.fn();
    const onCopyConditionalFormatting = vi.fn(() => true);
    renderDetails({ onConfigChange: vi.fn(), onPropertyChange, onCopyConditionalFormatting });

    act(() => buttonNamed("Display")?.click());
    act(() => buttonNamed("Add a rule")?.click());
    expect(onPropertyChange).toHaveBeenCalledWith({
      conditionalFormatting: [{
        id: "name-format-1",
        kind: "standard",
        propertyId: "name",
        operator: "equals",
        operand: { kind: "constant", value: "" },
        formatting: { intent: "primary", alignment: "left" }
      }]
    });

    const selectedProperty = {
      ...properties()[1],
      conditionalFormatting: [{
        id: "name-format-1",
        kind: "always" as const,
        formatting: { intent: "success" as const }
      }]
    };
    renderDetails({
      onConfigChange: vi.fn(),
      onCopyConditionalFormatting,
      selectedProperty
    });
    act(() => buttonNamed("Display")?.click());
    const copyTarget = Array.from(container?.querySelectorAll<HTMLSelectElement>("select") ?? [])
      .find((select) => select.getAttribute("aria-label") === "Copy rules to property");
    act(() => {
      if (!copyTarget) return;
      copyTarget.value = "monster_id";
      copyTarget.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => buttonNamed("Copy rules")?.click());
    expect(onCopyConditionalFormatting).toHaveBeenCalledWith("monster_id");
  });

  it("adds a type class as a kind and name pair", () => {
    const onPropertyChange = vi.fn();
    renderDetails({ onConfigChange: vi.fn(), onPropertyChange });
    act(() => buttonNamed("Display")?.click());
    const kind = container?.querySelector<HTMLInputElement>("input[aria-label='Kind']");
    const name = container?.querySelector<HTMLInputElement>("input[aria-label='Name']");
    act(() => {
      if (kind) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(kind, "timeseries");
        kind.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (name) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(name, "metric");
        name.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    act(() => container?.querySelector<HTMLButtonElement>("button[aria-label='Add type class']")?.click());

    expect(onPropertyChange).toHaveBeenCalledWith({
      typeClasses: [{ kind: "timeseries", name: "metric" }]
    });
  });
});

function renderDetails({
  inlineEditActions = [],
  onConfigChange,
  onCopyConditionalFormatting = vi.fn(() => false),
  onPropertyChange = vi.fn(),
  sharedProperties = [],
  selectedProperty,
  valueTypes = []
}: {
  inlineEditActions?: Array<{ id: string; title: string; editablePropertyIds: string[] }>;
  onConfigChange: (patch: Partial<ObjectTypeConfigForm>) => void;
  onCopyConditionalFormatting?: (targetPropertyId: string) => boolean;
  onPropertyChange?: (patch: Partial<OntologyPropertyDefinition>) => void;
  sharedProperties?: SharedProperty[];
  selectedProperty?: ObjectPropertyRow;
  valueTypes?: ValueType[];
}) {
  if (root) {
    act(() => root?.unmount());
    root = undefined;
  }
  container?.remove();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const propertyRows = properties();

  act(() => {
    root?.render(
      <PropertyEditorDetails
        changed
        aipControl={null}
        configForm={configForm()}
        displayName="Monster"
        i18n={createI18n("en-US")}
        inlineEditActions={inlineEditActions}
        properties={propertyRows}
        property={selectedProperty ?? propertyRows[1]}
        sharedProperties={sharedProperties}
        sourceColumns={[]}
        valueTypes={valueTypes}
        saving={false}
        onClose={vi.fn()}
        onConfigChange={onConfigChange}
        onCopyConditionalFormatting={onCopyConditionalFormatting}
        onDelete={vi.fn()}
        onMapProperty={vi.fn(() => true)}
        onPropertyChange={onPropertyChange}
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
    developmentStatus: "",
    displayVisibility: "",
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
  return [
    {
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
    },
    {
      id: "name",
      apiName: "name",
      name: "Name",
      role: "string",
      source: "name",
      sourceKind: "mapped",
      type: "string",
      required: false,
      title: false,
      isMapped: true,
      columnLabel: "name",
      developmentStatus: "active",
      displayVisibility: "normal",
      primary: false
    }
  ];
}

function textContent(): string {
  return container?.textContent ?? "";
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return Array.from(container?.querySelectorAll("button") ?? []).find((button) => button.textContent === name);
}

function activeTab(): string | null {
  return container?.querySelector("[role='tab'][aria-selected='true']")?.textContent ?? null;
}
