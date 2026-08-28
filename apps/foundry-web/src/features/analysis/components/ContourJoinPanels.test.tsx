// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { CONTOUR_JOIN_MODES } from "../ContourAnalysisCatalogModel";
import { buildContourJoinedTable } from "../ContourJoinTableModel";
import { contourJoinResultPathName } from "./ContourAnalysisWorkspace";
import { ContourJoinBoard, type ContourJoinSaveConfig } from "./ContourJoinPanels";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    minimal: _minimal,
    small: _small,
    intent: _intent,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function InputGroup({
    leftIcon: _leftIcon,
    small: _small,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & Record<string, unknown>) {
    return React.createElement("input", props);
  }

  function Tag({ children, minimal: _minimal, icon: _icon, ...props }: HTMLAttributes<HTMLSpanElement> & Record<string, unknown>) {
    return React.createElement("span", props, children);
  }

  return { Button, Icon, InputGroup, Tag };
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

describe("ContourJoinBoard", () => {
  it("saves selected incoming columns with the configured eq_id equipment match", () => {
    const onSave = vi.fn<(config: ContourJoinSaveConfig) => void>();

    renderJoinBoard(onSave);

    act(() => {
      inputWithPlaceholder("Add columns").click();
    });
    act(() => {
      buttonWithText("Add all results").click();
    });
    act(() => {
      buttonWithText("Add match condition").click();
    });
    act(() => {
      buttonWithText("Save").click();
    });

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      incomingColumns: [
        "equipment_id",
        "equipment_name",
        "equipment_model",
        "equipment_type",
        "equipment_installation_date",
        "equipment_capacity",
        "equipment_inspection_date",
        "equipment_inspection_id"
      ],
      matchMode: "all",
      matchConditions: [
        expect.objectContaining({
          currentColumn: "eq_id",
          incomingColumn: "equipment_id"
        })
      ]
    }));
  });

  it("builds the saved parts and equipment join path with keyed equipment rows", () => {
    const joined = buildContourJoinedTable(partsTable, "equipment", ["equipment_id", "equipment_name"], {
      incomingColumns: ["equipment_id", "equipment_name"],
      incomingPrefix: "",
      incomingPrefixEnabled: false,
      matchConditions: [{
        id: "condition-1",
        currentColumn: "eq_id",
        incomingColumn: "equipment_id"
      }],
      matchMode: "all",
      removeDuplicateIncomingRows: false
    });

    expect(contourJoinResultPathName("parts", "equipment")).toBe("Parts and Equipment Join");
    expect(joined.columns.map((column) => column.id)).toEqual([
      "part_id",
      "eq_id",
      "equipment_id",
      "equipment_name"
    ]);
    expect(joined.rows[0]).toMatchObject({
      eq_id: "EQUIP002",
      equipment_id: "EQUIP002",
      equipment_name: "Assembly Robot 02"
    });
  });

  it("restores saved incoming columns and match conditions into the Join board controls", () => {
    const onSave = vi.fn<(config: ContourJoinSaveConfig) => void>();

    renderJoinBoard(onSave, {
      incomingColumns: ["equipment_id", "equipment_capacity"],
      incomingPrefix: "equipment_",
      incomingPrefixEnabled: true,
      matchConditions: [{
        id: "condition-1",
        currentColumn: "eq_id",
        incomingColumn: "equipment_id"
      }],
      matchMode: "all",
      removeDuplicateIncomingRows: true
    });

    expect(container?.textContent).toContain("equipment_equipment_id");
    expect(container?.textContent).toContain("equipment_equipment_capacity");
    expect((container?.querySelector("select") as HTMLSelectElement | null)?.value).toBe("eq_id");

    act(() => {
      buttonWithText("Save").click();
    });

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      incomingColumns: ["equipment_id", "equipment_capacity"],
      incomingPrefix: "equipment_",
      incomingPrefixEnabled: true,
      matchConditions: [expect.objectContaining({
        currentColumn: "eq_id",
        incomingColumn: "equipment_id"
      })],
      removeDuplicateIncomingRows: true
    }));
  });

  it("explains why the Join board cannot be saved yet", () => {
    const onSave = vi.fn<(config: ContourJoinSaveConfig) => void>();

    renderJoinBoard(onSave, null, { selectedDatasetName: null });

    expect(containerText()).toContain("Select dataset");
    expect(buttonWithText("Save").disabled).toBe(true);

    act(() => root?.unmount());
    root = undefined;
    container?.remove();
    container = undefined;

    renderJoinBoard(onSave);

    expect(containerText()).toContain("You must select some columns to join to your current set.");
    expect(buttonWithText("Save").disabled).toBe(true);
  });
});

function renderJoinBoard(
  onSave: (config: ContourJoinSaveConfig) => void,
  savedConfig?: ContourJoinSaveConfig | null,
  overrides: Partial<{
    selectedDatasetName: string | null;
  }> = {}
) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourJoinBoard
          boardMenuLabel="Board menu"
          cancelLabel="Cancel"
          chooseDatasetLabel="Choose dataset"
          closeLabel="Close"
          currentColumns={["part_id", "eq_id", "part_type"]}
          datasetMenuDatasets={["parts"]}
          datasetMenuOpen={false}
          datasetMenuPaths={["parts result"]}
          datasetsInAnalysisLabel="Datasets in analysis"
          joinModeLabel="Mode"
          menuOpen={false}
          modes={CONTOUR_JOIN_MODES}
          pathsInAnalysisLabel="Paths in analysis"
          rootRef={null}
          saveLabel="Save"
          savedConfig={savedConfig}
          selectDatasetLabel="Select dataset"
          selectedDatasetName={overrides.selectedDatasetName === undefined ? "equipment" : overrides.selectedDatasetName}
          selectedMode="addColumns"
          title="parts joined with equipment"
          onChangeDataset={vi.fn()}
          onClose={vi.fn()}
          onDatasetMenuSelect={vi.fn()}
          onDatasetMenuToggle={vi.fn()}
          onModeMenuToggle={vi.fn()}
          onModeSelect={vi.fn()}
          onSave={onSave}
        />
      </I18nProvider>
    );
  });
}

function buttonWithText(label: string): HTMLButtonElement {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent?.includes(label));
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button not found`);
  return button;
}

function containerText(): string {
  if (!container) throw new Error("Container not rendered");
  return container.textContent ?? "";
}

function inputWithPlaceholder(label: string): HTMLInputElement {
  const input = Array.from(container?.querySelectorAll("input") ?? [])
    .find((candidate) => candidate.placeholder?.includes(label));
  if (!(input instanceof HTMLInputElement)) throw new Error(`${label} input not found`);
  return input;
}

const partsTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "eq_id", label: "eq_id", type: "string" }
  ],
  rows: [
    { part_id: "PART-0001", eq_id: "EQUIP002" }
  ],
  totalRows: 1
};
