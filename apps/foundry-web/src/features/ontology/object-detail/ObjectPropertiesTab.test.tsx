// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TableHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { OntologyPropertyDefinition } from "#shared/ontology";
import type { CreateObjectTypeProperty, ValueType } from "../../../shared/types";
import { ObjectPropertiesTab } from "./ObjectPropertiesTab";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    active: _active,
    children,
    disabled,
    fill: _fill,
    icon: _icon,
    intent: _intent,
    loading: _loading,
    minimal: _minimal,
    onClick,
    outlined: _outlined,
    rightIcon: _rightIcon,
    small: _small,
    text,
    type,
    ...buttonProps
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    fill?: boolean;
    icon?: string;
    intent?: string;
    loading?: boolean;
    minimal?: boolean;
    outlined?: boolean;
    rightIcon?: string;
    small?: boolean;
    text?: ReactNode;
  }) {
    return React.createElement(
      "button",
      { ...buttonProps, disabled, onClick, type: type ?? "button" },
      children ?? text
    );
  }

  function Callout({ children }: { children?: ReactNode }) {
    return React.createElement("div", null, children);
  }

  function Checkbox({ checked, disabled, label, onChange }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) {
    return React.createElement("label", null,
      React.createElement("input", { checked, disabled, onChange, type: "checkbox" }),
      label
    );
  }

  function Dialog({ children, isOpen, title }: { children?: ReactNode; isOpen?: boolean; title?: ReactNode }) {
    return isOpen ? React.createElement("section", { "aria-label": title, role: "dialog" }, children) : null;
  }

  function FormGroup({ children, label, labelFor }: { children?: ReactNode; label?: ReactNode; labelFor?: string }) {
    return React.createElement("div", null, React.createElement("label", { htmlFor: labelFor }, label), children);
  }

  function HTMLSelect(props: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) {
    const { fill: _fill, ...selectProps } = props;
    return React.createElement("select", selectProps);
  }

  function HTMLTable(props: TableHTMLAttributes<HTMLTableElement> & { compact?: boolean; interactive?: boolean; striped?: boolean }) {
    const { compact: _compact, interactive: _interactive, striped: _striped, ...tableProps } = props;
    return React.createElement("table", tableProps);
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function InputGroup(props: InputHTMLAttributes<HTMLInputElement> & { fill?: boolean; leftIcon?: string; small?: boolean }) {
    const { fill: _fill, leftIcon: _leftIcon, small: _small, ...inputProps } = props;
    return React.createElement("input", inputProps);
  }

  function Switch(props: InputHTMLAttributes<HTMLInputElement> & {
    innerLabel?: ReactNode;
    innerLabelChecked?: ReactNode;
  }) {
    const {
      innerLabel: _innerLabel,
      innerLabelChecked: _innerLabelChecked,
      ...inputProps
    } = props;
    return React.createElement("input", { ...inputProps, type: "checkbox" });
  }

  function Tag({ children }: { children?: ReactNode }) {
    return React.createElement("span", null, children);
  }

  function Tooltip({ children }: { children?: ReactNode }) {
    return React.createElement(React.Fragment, null, children);
  }

  return {
    Button,
    Callout,
    Checkbox,
    Classes: { DIALOG_BODY: "dialog-body", DIALOG_FOOTER: "dialog-footer", DIALOG_FOOTER_ACTIONS: "dialog-footer-actions" },
    Dialog,
    FormGroup,
    HTMLSelect,
    HTMLTable,
    Icon,
    InputGroup,
    Switch,
    Tag,
    Tooltip
  };
});

vi.mock("../../../components/LocalizedDialog", async () => {
  const React = await import("react");

  return {
    LocalizedDialog: ({ children, isOpen, title }: {
      children?: ReactNode;
      isOpen?: boolean;
      title?: ReactNode;
    }) => isOpen
      ? React.createElement("section", { "aria-label": title, role: "dialog" }, children)
      : null
  };
});

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

describe("ObjectPropertiesTab", () => {
  it("opens the clean property mapping workbench when requested by the overview", () => {
    const onCreateDialogRequestHandled = vi.fn();
    renderTab(vi.fn(), {
      createDialogRequested: true,
      onCreateDialogRequestHandled
    });

    expect(container?.querySelector("section[aria-label='Column mapping']")).not.toBeNull();
    expect(container?.querySelector("[aria-label='Create property']")).toBeNull();
    expect(onCreateDialogRequestHandled).toHaveBeenCalledOnce();
  });

  it("creates a typed property draft from the toolbar dialog", () => {
    const onCreateProperty = vi.fn();
    renderTab(onCreateProperty);

    const toolbarCreateButton = buttonsNamed("Create property")[0];
    act(() => toolbarCreateButton?.click());
    act(() => container?.querySelector<HTMLButtonElement>(".property-mapping-properties-toolbar button")?.click());

    changeInput("ontology-property-id", "windSpeedKnots");
    changeInput("ontology-property-label", "Wind speed knots");
    changeSelect("ontology-property-type", "double");

    const dialogCreateButton = buttonsNamed("Create property").at(-1);
    act(() => dialogCreateButton?.click());

    expect(onCreateProperty).toHaveBeenCalledWith({
      id: "windSpeedKnots",
      label: "Wind speed knots",
      type: "double",
      required: false,
      sourceField: ""
    });
  });

  it("creates property-owned Struct fields in the property composer", () => {
    const onCreateProperty = vi.fn();
    renderTab(onCreateProperty);

    act(() => buttonsNamed("Create property")[0]?.click());
    act(() => container?.querySelector<HTMLButtonElement>(".property-mapping-properties-toolbar button")?.click());
    changeInput("ontology-property-label", "Location");
    changeInput("ontology-property-id", "location");
    changeSelect("ontology-property-type", "struct");
    act(() => buttonsNamed("Create property").at(-1)?.click());

    expect(onCreateProperty).toHaveBeenCalledWith(expect.objectContaining({
      id: "location",
      type: "struct",
      structFields: [{ id: "field_1", apiName: "field_1", label: "Field 1", type: "string" }]
    }));
  });

  it("infers an official camelCase API name from an acronym-led display name", () => {
    const onCreateProperty = vi.fn();
    renderTab(onCreateProperty);

    act(() => buttonsNamed("Create property")[0]?.click());
    act(() => container?.querySelector<HTMLButtonElement>(".property-mapping-properties-toolbar button")?.click());
    changeInput("ontology-property-label", "UI parity test field");

    expect(container?.querySelector<HTMLInputElement>("#ontology-property-id")?.value).toBe("uiParityTestField");
  });

  it("blocks a new property when its API name matches an existing property API name", () => {
    const onCreateProperty = vi.fn();
    renderTab(onCreateProperty, {
      properties: [{
        ...properties()[0]!,
        id: "displayId",
        apiName: "weatherObservationId",
        name: "Display ID"
      }]
    });

    act(() => buttonsNamed("Create property")[0]?.click());
    act(() => container?.querySelector<HTMLButtonElement>(".property-mapping-properties-toolbar button")?.click());
    changeInput("ontology-property-label", "Duplicate ID");
    changeInput("ontology-property-id", "weatherObservationId");

    expect(container?.textContent).toContain("This API name already exists. Choose another name.");
    expect(buttonsNamed("Create property").at(-1)?.disabled).toBe(true);
    expect(onCreateProperty).not.toHaveBeenCalled();
  });

  it("switches between the property registry and column mapping workspaces", () => {
    renderTab(vi.fn());

    act(() => buttonsNamed("Column mapping")[0]?.click());

    expect(container?.querySelector("section[aria-label='Column mapping']")).not.toBeNull();
    expect(container?.textContent).toContain("Weather observation");
    expect(container?.querySelector(".property-mapping-properties-toolbar button")).not.toBeNull();
  });

  it("maps a property only from governed source-column choices and reports automap results", () => {
    const onMapProperty = vi.fn(() => true);
    const onAutomapProperties = vi.fn(() => ({
      assignments: { windSpeedKnots: "wind_speed_knots" },
      mappedCount: 1,
      skippedCount: 0
    }));
    const windSpeedProperty: ObjectPropertyRow = {
      ...properties()[0]!,
      id: "windSpeedKnots",
      apiName: "windSpeedKnots",
      name: "Wind speed knots",
      role: "Property",
      source: "Registry",
      sourceKind: "registry",
      type: "double",
      required: false,
      primary: false,
      isMapped: false,
      columnLabel: "Edit-only"
    };
    renderTab(vi.fn(), {
      onAutomapProperties,
      onMapProperty,
      properties: [windSpeedProperty],
      selectedProperty: windSpeedProperty,
      sourceColumns: [{
        sourceField: "wind_speed_knots",
        sourceType: "double",
        mappingIds: ["mapping-weather"],
        ambiguous: false
      }]
    });

    act(() => buttonsNamed("Column mapping")[0]?.click());
    const mappingSelect = container?.querySelector<HTMLSelectElement>(
      "select[aria-label='Map Wind speed knots to a column']"
    );
    act(() => {
      if (!mappingSelect) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(mappingSelect, "wind_speed_knots");
      mappingSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onMapProperty).toHaveBeenCalledWith("windSpeedKnots", "wind_speed_knots");

    act(() => buttonsNamed("Automap all")[0]?.click());
    expect(onAutomapProperties).toHaveBeenCalledOnce();
    expect(container?.textContent).toContain("Mapped 1 properties");
  });

  it("bulk edits render hints and value formatting for selected compatible properties", () => {
    const onUpdateProperty = vi.fn();
    const selectedProperties: ObjectPropertyRow[] = [
      properties()[0]!,
      {
        ...properties()[0]!,
        id: "areaName",
        apiName: "areaName",
        name: "Area name",
        source: "area_name",
        columnLabel: "area_name",
        primary: false
      }
    ];
    renderTab(vi.fn(), { onUpdateProperty, properties: selectedProperties });

    act(() => container?.querySelector<HTMLInputElement>("input[aria-label='Select Weather observation ID']")?.click());
    act(() => container?.querySelector<HTMLInputElement>("input[aria-label='Select Area name']")?.click());
    const renderHints = container?.querySelector<HTMLSelectElement>("select[aria-label='Edit render hints']");
    act(() => {
      if (!renderHints) return;
      renderHints.value = "add:searchable";
      renderHints.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onUpdateProperty).toHaveBeenCalledWith("weatherObservationId", { renderHints: ["searchable"] });
    expect(onUpdateProperty).toHaveBeenCalledWith("areaName", { renderHints: ["searchable"] });

    const valueFormatting = container?.querySelector<HTMLSelectElement>("select[aria-label='Edit value formatting']");
    act(() => {
      if (!valueFormatting) return;
      valueFormatting.value = "foundry_id";
      valueFormatting.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onUpdateProperty).toHaveBeenCalledWith("weatherObservationId", {
      valueFormatting: { kind: "foundry_id" }
    });
    expect(onUpdateProperty).toHaveBeenCalledWith("areaName", {
      valueFormatting: { kind: "foundry_id" }
    });
  });

  it("requires confirmation before deleting an experimental property", () => {
    const onDeleteProperty = vi.fn();
    const experimentalProperty: ObjectPropertyRow = {
      ...properties()[0]!,
      id: "windSpeedKnots",
      apiName: "windSpeedKnots",
      name: "Wind speed knots",
      role: "Property",
      required: false,
      primary: false
    };
    renderTab(vi.fn(), {
      editorOpen: true,
      onDeleteProperty,
      selectedProperty: experimentalProperty,
      properties: [...properties(), experimentalProperty]
    });

    act(() => buttonsNamed("Delete property")[0]?.click());

    expect(onDeleteProperty).not.toHaveBeenCalled();
    expect(container?.querySelector("[role='dialog']")?.textContent).toContain("Wind speed knots");

    act(() => buttonsNamed("Delete property").at(-1)?.click());

    expect(onDeleteProperty).toHaveBeenCalledWith("windSpeedKnots");
  });

  it("labels selection and row operations with their property context", () => {
    const onOpenEditor = vi.fn();
    const onSelectProperty = vi.fn();
    renderTab(vi.fn(), { onOpenEditor, onSelectProperty });

    expect(container?.querySelector("th[aria-label='Selection']")).not.toBeNull();
    expect(container?.querySelector("input[aria-label='Select all visible properties']")).not.toBeNull();
    expect(container?.querySelector("input[aria-label='Select Weather observation ID']")).not.toBeNull();

    act(() => buttonsNamed("Operations for Weather observation ID")[0]?.click());

    expect(onSelectProperty).toHaveBeenCalledWith("weatherObservationId");
    expect(onOpenEditor).toHaveBeenCalledOnce();
  });
});

function renderTab(
  onCreateProperty: (property: CreateObjectTypeProperty) => void,
  options: {
    createDialogRequested?: boolean;
    editorOpen?: boolean;
    onCreateDialogRequestHandled?: () => void;
    onDeleteProperty?: (propertyId: string) => void;
    onAutomapProperties?: () => { assignments: Record<string, string>; mappedCount: number; skippedCount: number };
    onMapProperty?: (propertyId: string, sourceField?: string) => boolean;
    onOpenEditor?: () => void;
    onSelectProperty?: (propertyId: string) => void;
    onUpdateProperty?: (propertyId: string, patch: Partial<OntologyPropertyDefinition>) => void;
    properties?: ObjectPropertyRow[];
    selectedProperty?: ObjectPropertyRow;
    valueTypes?: ValueType[];
    sourceColumns?: Array<{
      sourceField: string;
      sourceType?: string;
      nullable?: boolean;
      mappedPropertyId?: string;
      mappingIds: string[];
      ambiguous: boolean;
    }>;
  } = {}
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const renderedProperties = options.properties ?? properties();

  act(() => {
    root?.render(
      <ObjectPropertiesTab
        changed={false}
        configForm={{
          name: "Weather observation",
          label: "Weather observation",
          description: "",
          developmentStatus: "",
          displayVisibility: "",
          primaryKey: "weatherObservationId",
          displayField: "areaName",
          keyProperties: "weatherObservationId\nareaName",
          lifecycleStates: "",
          mappedTools: "",
          derivedSignals: "",
          defaultSelectionPanel: "properties"
        }}
        configuredPropertyCount={1}
        aipControl={null}
        displayName="Weather observation"
        editorOpen={options.editorOpen ?? false}
        i18n={createI18n("en-US")}
        mappedColumnCount={1}
        properties={renderedProperties}
        objectCountLabel="Object type - 0 objects"
        saving={false}
        selectedProperty={options.selectedProperty ?? renderedProperties[0] ?? null}
        sourceColumns={options.sourceColumns ?? []}
        valueTypes={options.valueTypes}
        createDialogRequested={options.createDialogRequested}
        onCloseEditor={vi.fn()}
        onConfigChange={vi.fn()}
        onCreateProperty={onCreateProperty}
        onCreateDialogRequestHandled={options.onCreateDialogRequestHandled}
        onDeleteProperty={options.onDeleteProperty ?? vi.fn()}
        onAutomapProperties={options.onAutomapProperties ?? vi.fn(() => ({ assignments: {}, mappedCount: 0, skippedCount: 0 }))}
        onMapProperty={options.onMapProperty ?? vi.fn(() => true)}
        onOpenEditor={options.onOpenEditor ?? vi.fn()}
        onReset={vi.fn()}
        onSave={vi.fn()}
        onSelectProperty={options.onSelectProperty ?? vi.fn()}
        onUpdateProperty={options.onUpdateProperty ?? vi.fn()}
      />
    );
  });
}

function properties(): ObjectPropertyRow[] {
  return [{
    id: "weatherObservationId",
    apiName: "weatherObservationId",
    name: "Weather observation ID",
    role: "Key property",
    source: "primary-key",
    sourceKind: "mapped",
    type: "string",
    required: true,
    title: false,
    isMapped: true,
    columnLabel: "primary-key",
    developmentStatus: "experimental",
    displayVisibility: "normal",
    primary: true
  }];
}

function buttonsNamed(name: string): HTMLButtonElement[] {
  return Array.from(container?.querySelectorAll("button") ?? []).filter((button) =>
    button.getAttribute("aria-label") === name || button.textContent === name);
}

function changeInput(id: string, value: string) {
  const input = container?.querySelector<HTMLInputElement>(`#${id}`);
  act(() => {
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function changeSelect(id: string, value: string) {
  const select = container?.querySelector<HTMLSelectElement>(`#${id}`);
  act(() => {
    if (!select) return;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
