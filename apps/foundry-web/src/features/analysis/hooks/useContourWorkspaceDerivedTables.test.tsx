// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
  DEFAULT_CONTOUR_FILTER_CONFIG,
  DEFAULT_CONTOUR_FIND_REPLACE_CONFIG
} from "../ContourAnalysisWorkspaceModel";
import { contourDefaultCombineColumnsState } from "../models/ContourCombineColumnsModel";
import { contourDefaultDuplicateColumnState } from "../models/ContourDuplicateColumnModel";
import {
  DEFAULT_CONTOUR_EXPRESSION_STATE,
  DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE
} from "../models/ContourExpressionModel";
import { contourDefaultMacroState } from "../models/ContourMacroModel";
import { contourDefaultObfuscateState } from "../models/ContourObfuscateModel";
import { contourDefaultRemoveColumnsState } from "../models/ContourRemoveColumnsModel";
import { contourDefaultRemoveDuplicatesState } from "../models/ContourRemoveDuplicatesModel";
import { contourDefaultRenameColumnsState } from "../models/ContourRenameColumnsModel";
import { contourDefaultReorderColumnsState } from "../models/ContourReorderColumnsModel";
import { contourDefaultSortRowsState } from "../models/ContourSortRowsModel";
import { contourDefaultSplitColumnState } from "../models/ContourSplitColumnModel";
import { contourDefaultUngroupRowsState } from "../models/ContourUngroupRowsModel";
import { contourDefaultUnionRowsState } from "../models/ContourUnionRowsModel";
import { contourDefaultUnpivotColumnsState } from "../models/ContourUnpivotColumnsModel";
import {
  useContourWorkspaceDerivedTables,
  type ContourWorkspaceDerivedTablesArgs
} from "./useContourWorkspaceDerivedTables";

const table: DatasetPreviewTable = {
  columns: [
    { id: "id", label: "id", type: "integer" },
    { id: "name", label: "name", type: "string" }
  ],
  rows: [
    { id: "2", name: "Beta" },
    { id: "1", name: "Alpha" },
    { id: "1", name: "Alpha" }
  ],
  totalRows: 3
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const mounted of mountedRoots.splice(0)) {
    act(() => mounted.root.unmount());
    mounted.container.remove();
  }
});

describe("useContourWorkspaceDerivedTables", () => {
  it("keeps a source-only path on the original table", () => {
    const { result } = renderDerivedTables();

    expect(result.current.activePathTable).toBe(table);
    expect(result.current.analysisResultTable).toBe(table);
    expect(result.current.boardPickerTable).toBe(table);
    expect(result.current.joinState).toBeNull();
  });

  it("hands off the latest saved edit-columns result", () => {
    const args = baseArgs();
    const combineState = {
      ...args.combineState,
      leftColumnId: "id",
      rightColumnId: "name",
      outputColumnId: "combined",
      saved: true
    };
    const duplicateState = {
      ...args.duplicateState,
      sourceColumnId: "combined",
      outputColumnId: "combined_copy",
      saved: true
    };
    const { result } = renderDerivedTables({
      combineBoardOpen: true,
      combineState,
      duplicateBoardOpen: true,
      duplicateState
    });

    expect(result.current.analysisResultTable.columns.map((column) => column.id)).toEqual([
      "id",
      "name",
      "combined",
      "combined_copy"
    ]);
    expect(result.current.analysisResultTitle).toContain("combined_copy");
  });

  it("applies saved sort and duplicate removal as the final result stages", () => {
    const args = baseArgs();
    const { result } = renderDerivedTables({
      removeDuplicatesBoardOpen: true,
      removeDuplicatesState: {
        ...args.removeDuplicatesState,
        columnIds: ["id", "name"],
        saved: true,
        useAllColumns: true
      },
      sortBoardOpen: true,
      sortState: {
        ...args.sortState,
        columnId: "id",
        direction: "ascending",
        saved: true
      }
    });

    expect(result.current.analysisResultTable.rows).toEqual([
      { id: "1", name: "Alpha" },
      { id: "2", name: "Beta" }
    ]);
    expect(result.current.removeDuplicatesRemovedCount).toBe(1);
  });
});

function renderDerivedTables(overrides: Partial<ContourWorkspaceDerivedTablesArgs> = {}) {
  const args = { ...baseArgs(), ...overrides };
  let current: ReturnType<typeof useContourWorkspaceDerivedTables> | undefined;
  function Harness() {
    current = useContourWorkspaceDerivedTables(args);
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <Harness />
      </I18nProvider>
    );
  });
  return {
    result: {
      get current() {
        if (!current) throw new Error("derived table hook did not render");
        return current;
      }
    }
  };
}

function baseArgs(): ContourWorkspaceDerivedTablesArgs {
  return {
    appliedMultiColumnState: null,
    combineBoardOpen: false,
    combineState: contourDefaultCombineColumnsState(table),
    convertTypesConfig: DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
    convertTypesSavedConfig: null,
    convertTypesTitle: null,
    datasetName: "parts",
    duplicateBoardOpen: false,
    duplicateState: contourDefaultDuplicateColumnState(table),
    expressionState: DEFAULT_CONTOUR_EXPRESSION_STATE,
    filterConfig: DEFAULT_CONTOUR_FILTER_CONFIG,
    findReplaceConfig: DEFAULT_CONTOUR_FIND_REPLACE_CONFIG,
    findReplaceResultTable: null,
    findReplaceSaved: false,
    hasConvertTypesBoard: false,
    hasExpressionBoard: false,
    hasFilterBoard: false,
    hasFindReplaceBoard: false,
    hasJoinBoard: false,
    hasMultiColumnEditorBoard: false,
    hasUnionBoard: false,
    histogramColumnId: null,
    histogramFilterValue: null,
    inspectionExpressionBoardOpen: false,
    inspectionExpressionState: DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE,
    isResultingSetPath: false,
    joinAppliedConfig: null,
    joinAppliedDatasetName: null,
    joinAppliedIncomingColumns: [],
    joinAppliedResultName: null,
    joinMode: "addColumns",
    macroBoardOpen: false,
    macroState: contourDefaultMacroState(),
    obfuscateBoardOpen: false,
    obfuscateState: contourDefaultObfuscateState(table),
    parameters: [],
    removeBoardOpen: false,
    removeDuplicatesBoardOpen: false,
    removeDuplicatesState: contourDefaultRemoveDuplicatesState(table),
    removeState: contourDefaultRemoveColumnsState(table),
    renameBoardOpen: false,
    renameState: contourDefaultRenameColumnsState(table),
    reorderBoardOpen: false,
    reorderState: contourDefaultReorderColumnsState(table),
    resultingSetPathName: "parts result",
    sortBoardOpen: false,
    sortState: contourDefaultSortRowsState(table),
    splitBoardOpen: false,
    splitState: contourDefaultSplitColumnState(table),
    table,
    tableDataTarget: "source",
    tableSizeLabel: "3 rows • 2 columns",
    ungroupBoardOpen: false,
    ungroupState: contourDefaultUngroupRowsState(table),
    unionState: contourDefaultUnionRowsState(),
    unpivotBoardOpen: false,
    unpivotState: contourDefaultUnpivotColumnsState(table)
  };
}
