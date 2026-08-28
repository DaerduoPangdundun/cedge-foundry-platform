// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { ContourWorkspaceBoardResultDataBars as ContourWorkspaceResultDataBars } from "./ContourWorkspaceBoardResultDataBars";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    loading: _loading,
    minimal: _minimal,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function Tag({
    children,
    icon: _icon,
    minimal: _minimal,
    ...props
  }: HTMLAttributes<HTMLSpanElement> & Record<string, unknown>) {
    return React.createElement("span", props, children);
  }

  return { Button, Icon, Tag };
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

describe("ContourWorkspaceResultDataBars", () => {
  it("prefers the saved expression result over the upstream join result", () => {
    renderBars({
      expressionDataOpen: false,
      joinDataOpen: false,
      onToggleTableData: vi.fn()
    });

    expect(container?.textContent).toContain("average_purity expression");
    expect(container?.textContent).toContain("Rows1");
    expect(container?.textContent).toContain("Columns4");
    expect(container?.textContent).toContain("Source rows");
    expect(container?.textContent).toContain("+1");
    expect(buttonWithText("Save as dataset").disabled).toBe(false);
    expect(container?.textContent).not.toContain("Parts and Equipment Join");
  });

  it("opens the derived expression table drawer with the computed column", () => {
    renderBars({
      expressionDataOpen: true,
      joinDataOpen: true,
      onToggleTableData: vi.fn()
    });

    expect(container?.textContent).toContain("average_purity expression");
    expect(container?.textContent).toContain("average_purity");
    expect(container?.textContent).toContain("89.0");
    expect(container?.textContent).not.toContain("Assembly Robot 02");
  });

  it("uses the saved result dataset update label when provided", () => {
    renderBars({
      saveAsDatasetLabel: "Update dataset"
    });

    expect(buttonWithText("Update dataset").disabled).toBe(false);
    expect(container?.textContent).not.toContain("Save as dataset");
  });

  it("shows a source analysis action for saved result datasets", () => {
    const onOpenSourceAnalysis = vi.fn();
    renderBars({
      onOpenSourceAnalysis,
      sourceAnalysisName: "New Analysis - Join"
    });

    const sourceButton = buttonWithText("From New Analysis - Join");
    expect(sourceButton.disabled).toBe(false);
    act(() => {
      sourceButton.click();
    });
    expect(onOpenSourceAnalysis).toHaveBeenCalledTimes(1);
  });

  it("prefers the saved combine result over expression and join results", () => {
    renderBars({
      combineDataOpen: false,
      combineDataTable,
      combineDataTableSizeLabel: "1 rows - 5 columns",
      combineDataTitle: "house_id_name combined column",
      hasCombineBoard: true
    });

    expect(container?.textContent).toContain("house_id_name combined column");
    expect(container?.textContent).toContain("Columns5");
    expect(container?.textContent).toContain("+2");
    expect(container?.textContent).not.toContain("average_purity expression");
  });

  it("prefers the saved duplicate result over combine and expression results", () => {
    renderBars({
      combineDataOpen: false,
      combineDataTable,
      combineDataTableSizeLabel: "1 rows - 5 columns",
      combineDataTitle: "house_id_name combined column",
      duplicateDataOpen: false,
      duplicateDataTable,
      duplicateDataTableSizeLabel: "1 rows - 6 columns",
      duplicateDataTitle: "house_id_name_copy duplicate column",
      hasCombineBoard: true,
      hasDuplicateBoard: true
    });

    expect(container?.textContent).toContain("house_id_name_copy duplicate column");
    expect(container?.textContent).toContain("Columns6");
    expect(container?.textContent).not.toContain("house_id_name combined column");
    expect(container?.textContent).not.toContain("average_purity expression");
  });

  it("prefers the saved split result over duplicate and combine results", () => {
    renderBars({
      combineDataOpen: false,
      combineDataTable,
      combineDataTableSizeLabel: "1 rows - 5 columns",
      combineDataTitle: "house_id_name combined column",
      duplicateDataOpen: false,
      duplicateDataTable,
      duplicateDataTableSizeLabel: "1 rows - 6 columns",
      duplicateDataTitle: "house_id_name_copy duplicate column",
      splitDataOpen: false,
      splitDataTable,
      splitDataTableSizeLabel: "1 rows - 8 columns",
      splitDataTitle: "house_id_name_copy split columns",
      hasCombineBoard: true,
      hasDuplicateBoard: true,
      hasSplitBoard: true
    });

    expect(container?.textContent).toContain("house_id_name_copy split columns");
    expect(container?.textContent).toContain("Columns8");
    expect(container?.textContent).not.toContain("house_id_name_copy duplicate column");
    expect(container?.textContent).not.toContain("house_id_name combined column");
  });

  it("shows the table drawer when the table board data target is open even after a split result", () => {
    renderBars({
      hasSplitBoard: true,
      splitDataOpen: false,
      splitDataTable,
      splitDataTableSizeLabel: "1 rows - 8 columns",
      splitDataTitle: "house_id_name_copy split columns",
      tableDataOpen: true,
      tableDataTarget: "table"
    });

    expect(container?.textContent).toContain("Untitled table board");
    expect(container?.textContent).toContain("part_id");
    expect(container?.textContent).not.toContain("house_id_name_copy split columns");
    expect(container?.querySelector(".contour-analysis-result-bar")).toBeNull();
  });

  it("prefers the saved remove result over split and duplicate results", () => {
    renderBars({
      splitDataOpen: false,
      splitDataTable,
      splitDataTableSizeLabel: "1 rows - 8 columns",
      splitDataTitle: "house_id_name_copy split columns",
      removeDataOpen: false,
      removeDataTable,
      removeDataTableSizeLabel: "1 rows - 7 columns",
      removeDataTitle: "1 columns removed",
      hasSplitBoard: true,
      hasRemoveBoard: true
    });

    expect(container?.textContent).toContain("1 columns removed");
    expect(container?.textContent).toContain("Columns7");
    expect(container?.textContent).not.toContain("house_id_name_copy split columns");
  });

  it("prefers the saved rename result over remove and split results", () => {
    renderBars({
      removeDataOpen: false,
      removeDataTable,
      removeDataTableSizeLabel: "1 rows - 7 columns",
      removeDataTitle: "1 columns removed",
      renameDataOpen: false,
      renameDataTable,
      renameDataTableSizeLabel: "1 rows - 7 columns",
      renameDataTitle: "2 columns renamed",
      hasRemoveBoard: true,
      hasRenameBoard: true
    });

    expect(container?.textContent).toContain("2 columns renamed");
    expect(container?.textContent).toContain("Columns7");
    expect(container?.textContent).not.toContain("1 columns removed");
  });

  it("prefers the saved obfuscate result over rename and remove results", () => {
    renderBars({
      renameDataOpen: false,
      renameDataTable,
      renameDataTableSizeLabel: "1 rows - 7 columns",
      renameDataTitle: "2 columns renamed",
      obfuscateDataOpen: false,
      obfuscateDataTable,
      obfuscateDataTableSizeLabel: "1 rows - 7 columns",
      obfuscateDataTitle: "house_code obfuscated",
      hasRenameBoard: true,
      hasObfuscateBoard: true
    });

    expect(container?.textContent).toContain("house_code obfuscated");
    expect(container?.textContent).toContain("Columns7");
    expect(container?.textContent).not.toContain("2 columns renamed");
  });
});

function renderBars(overrides: Partial<Parameters<typeof ContourWorkspaceResultDataBars>[0]>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const props: Parameters<typeof ContourWorkspaceResultDataBars>[0] = {
    activeDataTitle: "Untitled table board",
    activePathTable: sourceTable,
    activePathTableSizeLabel: "1 rows - 3 columns",
    appliedMultiColumnState: null,
    canEdit: true,
    combineDataOpen: false,
    combineDataTable: sourceTable,
    combineDataTableSizeLabel: "1 rows - 4 columns",
    combineDataTitle: "house_label combined column",
    duplicateDataOpen: false,
    duplicateDataTable: sourceTable,
    duplicateDataTableSizeLabel: "1 rows - 4 columns",
    duplicateDataTitle: "house_label_copy duplicate column",
    splitDataOpen: false,
    splitDataTable: sourceTable,
    splitDataTableSizeLabel: "1 rows - 4 columns",
    splitDataTitle: "house_label_copy split columns",
    ungroupDataOpen: false,
    ungroupDataTable: sourceTable,
    ungroupDataTableSizeLabel: "1 rows - 3 columns",
    ungroupDataTitle: "house_label ungrouped rows",
    removeDataOpen: false,
    removeDataTable: sourceTable,
    removeDataTableSizeLabel: "1 rows - 4 columns",
    removeDataTitle: "1 columns removed",
    renameDataOpen: false,
    renameDataTable: sourceTable,
    renameDataTableSizeLabel: "1 rows - 4 columns",
    renameDataTitle: "1 columns renamed",
    reorderDataOpen: false,
    reorderDataTable: sourceTable,
    reorderDataTableSizeLabel: "1 rows - 3 columns",
    reorderDataTitle: "Columns reordered",
    obfuscateDataOpen: false,
    obfuscateDataTable: sourceTable,
    obfuscateDataTableSizeLabel: "1 rows - 4 columns",
    obfuscateDataTitle: "part_id obfuscated",
    unpivotDataOpen: false,
    unpivotDataTable: sourceTable,
    unpivotDataTableSizeLabel: "2 rows - 3 columns",
    unpivotDataTitle: "2 columns unpivoted",
    macroDataOpen: false,
    macroDataTable: sourceTable,
    macroDataTableSizeLabel: "1 rows - 5 columns",
    macroDataTitle: "Macro added 2 columns",
    sortDataOpen: false,
    sortDataTable: sourceTable,
    sortDataTableSizeLabel: "1 rows - 3 columns",
    sortDataTitle: "part_id sorted",
    removeDuplicatesDataOpen: false,
    removeDuplicatesDataTable: sourceTable,
    removeDuplicatesDataTableSizeLabel: "1 rows - 3 columns",
    removeDuplicatesDataTitle: "0 duplicate rows removed",
    convertTypesDataOpen: false,
    convertTypesDataTable: sourceTable,
    convertTypesDataTitle: "Untitled convert types board",
    expressionDataOpen: false,
    expressionDataTable,
    expressionDataTableSizeLabel: "1 rows - 4 columns",
    expressionDataTitle: "average_purity expression",
    filterDataOpen: false,
    filterDataTable: sourceTable,
    filterDataTitle: "Untitled filter board",
    findReplaceDataOpen: false,
    findReplaceDataTable: sourceTable,
    findReplaceDataTitle: "Untitled find and replace board",
    findReplaceSavePending: false,
    hasConvertTypesBoard: false,
    hasCombineBoard: false,
    hasDuplicateBoard: false,
    hasSplitBoard: false,
    hasUngroupBoard: false,
    hasRemoveBoard: false,
    hasRenameBoard: false,
    hasReorderBoard: false,
    hasObfuscateBoard: false,
    hasUnpivotBoard: false,
    hasMacroBoard: false,
    hasSortBoard: false,
    hasRemoveDuplicatesBoard: false,
    hasExpressionBoard: true,
    hasFilterBoard: false,
    hasFindReplaceBoard: false,
    hasJoinBoard: true,
    hasUnionBoard: false,
    hasMultiColumnEditorBoard: false,
    hasTableBoard: true,
    isResultingSetPath: false,
    joinDataOpen: false,
    joinDataTable,
    joinDataTableSizeLabel: "1 rows - 4 columns",
    joinDataTitle: "Parts and Equipment Join",
    unionDataOpen: false,
    unionDataTable: sourceTable,
    unionDataTableSizeLabel: "1 rows - 3 columns",
    unionDataTitle: "Untitled union board",
    multiColumnApplyPending: false,
    multiColumnDataOpen: false,
    multiColumnDataTable: sourceTable,
    multiColumnDataTitle: "Untitled multi-column editor board",
    table: sourceTable,
    tableDataLoading: false,
    tableDataOpen: false,
    tableDataTarget: "expression",
    tableSizeLabel: "1 rows - 3 columns",
    onCalculateSummary: vi.fn(),
    onConvertToPipelineBuilder: vi.fn(),
    onHideTableData: vi.fn(),
    onSaveAsDataset: vi.fn(),
    onStartPathFromResult: vi.fn(),
    onToggleTableData: vi.fn(),
    ...overrides
  };

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourWorkspaceResultDataBars {...props} />
      </I18nProvider>
    );
  });
}

const sourceTable: DatasetPreviewTable = {
  columns: [
    { id: "part_id", label: "part_id", type: "string" },
    { id: "part_purity", label: "part_purity", type: "double" },
    { id: "equipment_capacity", label: "equipment_capacity", type: "integer" }
  ],
  rows: [
    {
      part_id: "PART-001",
      part_purity: "83",
      equipment_capacity: "95"
    }
  ],
  totalRows: 1
};

const joinDataTable: DatasetPreviewTable = {
  ...sourceTable,
  columns: [
    ...sourceTable.columns,
    { id: "equipment_name", label: "equipment_name", type: "string" }
  ],
  rows: [
    {
      ...sourceTable.rows[0],
      equipment_name: "Assembly Robot 02"
    }
  ]
};

const expressionDataTable: DatasetPreviewTable = {
  ...sourceTable,
  columns: [
    ...sourceTable.columns,
    { id: "average_purity", label: "average_purity", type: "double" }
  ],
  rows: [
    {
      ...sourceTable.rows[0],
      average_purity: "89.0"
    }
  ]
};

const combineDataTable: DatasetPreviewTable = {
  columns: [
    ...expressionDataTable.columns,
    { id: "house_id_name", label: "house_id_name", type: "string" }
  ],
  rows: [
    { ...expressionDataTable.rows[0], house_id_name: "H1 Blood Manor" }
  ],
  totalRows: 1
};

const duplicateDataTable: DatasetPreviewTable = {
  columns: [
    ...combineDataTable.columns,
    { id: "house_id_name_copy", label: "house_id_name_copy", type: "string" }
  ],
  rows: [
    { ...combineDataTable.rows[0], house_id_name_copy: "H1 Blood Manor" }
  ],
  totalRows: 1
};

const splitDataTable: DatasetPreviewTable = {
  columns: [
    ...duplicateDataTable.columns,
    { id: "house_id_name_part_1", label: "house_id_name_part_1", type: "string" },
    { id: "house_id_name_part_2", label: "house_id_name_part_2", type: "string" }
  ],
  rows: [
    {
      ...duplicateDataTable.rows[0],
      house_id_name_part_1: "H1",
      house_id_name_part_2: "Blood Manor"
    }
  ],
  totalRows: 1
};

const removeDataTable: DatasetPreviewTable = {
  columns: splitDataTable.columns.filter((column) => column.id !== "house_id_name_part_2"),
  rows: [
    {
      ...splitDataTable.rows[0],
      house_id_name_part_2: undefined
    }
  ].map(({ house_id_name_part_2: _removed, ...row }) => row),
  totalRows: 1
};

const renameDataTable: DatasetPreviewTable = {
  columns: removeDataTable.columns.map((column) => column.id === "house_id_name_part_1"
    ? { ...column, id: "house_code", label: "house_code" }
    : column.id === "house_id_name_copy"
      ? { ...column, id: "house_label_copy", label: "house_label_copy" }
      : column
  ),
  rows: [
    {
      ...removeDataTable.rows[0],
      house_code: removeDataTable.rows[0].house_id_name_part_1,
      house_label_copy: removeDataTable.rows[0].house_id_name_copy
    }
  ],
  totalRows: 1
};

const obfuscateDataTable: DatasetPreviewTable = {
  columns: renameDataTable.columns,
  rows: [
    {
      ...renameDataTable.rows[0],
      house_code: "sha256:df71c931"
    }
  ],
  totalRows: 1
};

function buttonWithText(text: string) {
  const button = Array.from(container?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent?.includes(text));
  if (!button) throw new Error(`Missing button: ${text}`);
  return button;
}
