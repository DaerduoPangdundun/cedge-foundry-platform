// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import type { ObjectSetVariable, PlacedWidget, WorkshopRuntimeObject, WorkshopWidgetDefinition } from "../workshopTypes";
import { WorkshopWidgetCard } from "./WorkshopWidgets";

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      children,
      minimal: _minimal,
      small: _small,
      ...props
    }: Record<string, unknown>) => React.createElement("button", props, children as React.ReactNode),
    HTMLTable: ({ children, compact: _compact, striped: _striped, ...props }: Record<string, unknown>) =>
      React.createElement("table", props, children as React.ReactNode),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", null, icon),
    Tag: ({ children, icon: _icon, minimal: _minimal, ...props }: Record<string, unknown>) =>
      React.createElement("span", props, children as React.ReactNode)
  };
});

vi.mock("./WorkshopMapWidget", () => ({
  WorkshopMapWidget: () => null
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("Workshop object table runtime", () => {
  it("renders governed ObjectSet records and publishes row selection", () => {
    const onSelectionChange = vi.fn();
    const container = renderObjectTable(onSelectionChange);
    const table = container.querySelector("table");
    const headers = Array.from(table?.querySelectorAll("thead th") ?? []).map((cell) => cell.textContent);
    const rows = Array.from(table?.querySelectorAll<HTMLTableRowElement>("tbody tr") ?? []);

    expect(headers).toEqual(["Name", "Status"]);
    expect(rows.map((row) => row.textContent)).toEqual(["Asset AlphaReady", "Asset BetaReview"]);

    act(() => rows[1]?.click());
    expect(onSelectionChange).toHaveBeenCalledWith("asset-2");

    act(() => rows[0]?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter" })));
    expect(onSelectionChange).toHaveBeenLastCalledWith("asset-1");
  });

  it("shows a resettable resize handle for the selected widget", () => {
    const onResize = vi.fn();
    const container = renderObjectTable(() => undefined, {
      active: true,
      previewMode: false,
      onResize
    });
    const handle = container.querySelector<HTMLElement>("[aria-label='Resize widget']");

    expect(handle).not.toBeNull();
    act(() => handle?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
    expect(onResize).toHaveBeenCalledWith({
      layoutWidthPercent: undefined,
      layoutHeight: undefined
    });
  });
});

function renderObjectTable(
  onSelectionChange: (objectId: string) => void,
  options: {
    active?: boolean;
    previewMode?: boolean;
    onResize?: (updates: Partial<Pick<PlacedWidget, "layoutWidthPercent" | "layoutHeight">>) => void;
  } = {}
): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  mountedRoots.push({ container, root });

  const objectType = {
    id: "Asset",
    name: "Asset",
    displayField: "name",
    primaryKey: "assetId",
    properties: [
      { id: "name", name: "Name", label: "Name", type: "string", required: true },
      { id: "status", name: "Status", label: "Status", type: "string", required: false }
    ]
  } as ObjectType;
  const widget: PlacedWidget = {
    id: "asset-table",
    kind: "objectTable",
    sectionId: "main",
    variableId: "asset-set",
    activeVariableId: "active-asset",
    objectListPropertyIds: ["name", "status"]
  };
  const variable = {
    id: "asset-set",
    name: "Assets",
    objectTypeId: "Asset",
    source: "saved_object_set",
    savedObjectSetId: "saved-object-set:assets"
  } as ObjectSetVariable;
  const runtimeObjects: WorkshopRuntimeObject[] = [
    { id: "asset-1", objectTypeId: "Asset", title: "Asset Alpha", properties: { name: "Asset Alpha", status: "Ready" }, createdAt: "2026-07-15T00:00:00.000Z" },
    { id: "asset-2", objectTypeId: "Asset", title: "Asset Beta", properties: { name: "Asset Beta", status: "Review" }, createdAt: "2026-07-15T00:00:00.000Z" }
  ];
  const widgetDefinition = {
    id: "objectTable",
    category: "properties",
    descriptionKey: "workshop.widget.objectTableDescription",
    icon: "panel-table",
    labelKey: "workshop.widget.objectTable",
    thumbnail: "table"
  } as WorkshopWidgetDefinition;

  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopWidgetCard
          active={options.active ?? false}
          activeObjectSelections={{}}
          actions={[]}
          objectType={objectType}
          placedWidgets={[widget]}
          previewMode={options.previewMode ?? true}
          resourceBinding={null}
          runtimeObjects={runtimeObjects}
          toolboxes={[]}
          variable={variable}
          widget={widget}
          widgetAction={null}
          widgetDefinition={widgetDefinition}
          onActionFormValueChange={() => undefined}
          onActionSelect={() => undefined}
          onActionSubmit={() => undefined}
          onObjectListActiveSelectionChange={onSelectionChange}
          onRemove={() => undefined}
          onResize={options.onResize}
          onSelect={() => undefined}
          onTextInputValueChange={() => undefined}
        />
      </I18nProvider>
    );
  });

  return container;
}
