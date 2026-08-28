// @vitest-environment happy-dom

import { act } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourSuggestedBoardId, ContourVisualizeBoardId } from "../ContourAnalysisModel";
import {
  CONTOUR_CATALOG_SEARCH_ITEMS,
  type ContourEditColumnsToolId,
  CONTOUR_EDIT_COLUMNS_TOOLS,
  CONTOUR_TRANSFORM_TOOLS,
  contourCatalogItemMatches
} from "../ContourAnalysisCatalogModel";
import { CONTOUR_SUGGESTED_BOARDS, CONTOUR_VISUALIZE_BOARDS } from "../AnalysisViewModel";
import { ContourWorkspaceBoardPickerArea } from "./ContourWorkspaceBoardPickerArea";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  function Button({
    children,
    icon,
    minimal: _minimal,
    small: _small,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & Record<string, unknown>) {
    return React.createElement("button", props, children ?? String(icon ?? ""));
  }

  function Icon({ icon, ...props }: HTMLAttributes<HTMLSpanElement> & { icon?: string }) {
    return React.createElement("span", { "data-icon": icon, ...props });
  }

  function Spinner() {
    return React.createElement("span", { "data-spinner": true });
  }

  function Tag({ children, ...props }: HTMLAttributes<HTMLSpanElement>) {
    return React.createElement("span", props, children);
  }

  return { Button, Icon, Spinner, Tag };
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

describe("ContourWorkspaceBoardPickerArea", () => {
  it("opens the real visualize picker and selects the distribution board", () => {
    const onToggleVisualizeBoards = vi.fn();
    const onSelectVisualizeBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: false,
      onToggleVisualizeBoards,
      onSelectVisualizeBoard
    });

    act(() => {
      toolbarButton("Visualize").click();
    });

    expect(onToggleVisualizeBoards).toHaveBeenCalledTimes(1);

    renderPicker({
      visualizeBoardOpen: true,
      onToggleVisualizeBoards,
      onSelectVisualizeBoard
    });

    act(() => {
      panelButton("Distribution").click();
    });

    expect(onSelectVisualizeBoard).toHaveBeenCalledWith("distribution");
  });

  it("selects the grid visualization from the visualize picker", () => {
    const onSelectVisualizeBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: true,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard
    });

    act(() => {
      panelButton("Grid").click();
    });

    expect(onSelectVisualizeBoard).toHaveBeenCalledWith("grid");
  });

  it("selects the heatmap visualization from the visualize picker", () => {
    const onSelectVisualizeBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: true,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard
    });

    act(() => {
      panelButton("Heatmap").click();
    });

    expect(onSelectVisualizeBoard).toHaveBeenCalledWith("heatmap");
  });

  it("selects the pie chart visualization from the visualize picker", () => {
    const onSelectVisualizeBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: true,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard
    });

    act(() => {
      panelButton("Pie chart").click();
    });

    expect(onSelectVisualizeBoard).toHaveBeenCalledWith("pie");
  });

  it("selects the map visualization from the visualize picker", () => {
    const onSelectVisualizeBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: true,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard
    });

    act(() => {
      panelButton("Map").click();
    });

    expect(onSelectVisualizeBoard).toHaveBeenCalledWith("map");
  });

  it("selects the time series visualization from the visualize picker", () => {
    const onSelectVisualizeBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: true,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard
    });

    act(() => {
      panelButton("Time series").click();
    });

    expect(onSelectVisualizeBoard).toHaveBeenCalledWith("timeSeries");
  });

  it("selects the group by board from the suggested picker", () => {
    const onSelectSuggestedBoard = vi.fn();

    renderPicker({
      suggestedBoardOpen: true,
      visualizeBoardOpen: false,
      onSelectSuggestedBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Group by").click();
    });

    expect(onSelectSuggestedBoard).toHaveBeenCalledWith("groupBy");
  });

  it("selects the summary board from the suggested picker", () => {
    const onSelectSuggestedBoard = vi.fn();

    renderPicker({
      suggestedBoardOpen: true,
      visualizeBoardOpen: false,
      onSelectSuggestedBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Summary").click();
    });

    expect(onSelectSuggestedBoard).toHaveBeenCalledWith("summary");
  });

  it("opens the join workflow from enrich and link catalog items", () => {
    const onSelectJoinBoard = vi.fn();
    const enrichItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "enrich");
    const linkItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "link");

    if (!enrichItem || !linkItem) throw new Error("Expected enrich and link catalog items");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [enrichItem, linkItem],
      visualizeBoardOpen: false,
      onSelectJoinBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Enrich").click();
    });

    act(() => {
      suggestedPanelButton("Link").click();
    });

    expect(onSelectJoinBoard).toHaveBeenCalledTimes(2);
  });

  it("opens the text annotation board from the catalog", () => {
    const onSelectTextBoard = vi.fn();
    const textItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "text");

    if (!textItem) throw new Error("Expected text catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [textItem],
      visualizeBoardOpen: false,
      onSelectTextBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Text").click();
    });

    expect(onSelectTextBoard).toHaveBeenCalledTimes(1);
  });

  it("opens the split column board from the catalog", () => {
    const onSelectEditColumnsTool = vi.fn();
    const splitItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "split");

    if (!splitItem) throw new Error("Expected split catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [splitItem],
      visualizeBoardOpen: false,
      onSelectEditColumnsTool,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Split").click();
    });

    expect(onSelectEditColumnsTool).toHaveBeenCalledWith("split");
  });

  it("opens the expression board from the catalog", () => {
    const onSelectEditColumnsTool = vi.fn();
    const expressionItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "expression");

    if (!expressionItem) throw new Error("Expected expression catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [expressionItem],
      visualizeBoardOpen: false,
      onSelectEditColumnsTool,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Expression").click();
    });

    expect(onSelectEditColumnsTool).toHaveBeenCalledWith("expression");
  });

  it("opens the column editor from the catalog", () => {
    const onSelectEditColumnsTool = vi.fn();
    const onSelectMultiColumnEditorBoard = vi.fn();
    const columnEditorItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "columnEditor");

    if (!columnEditorItem) throw new Error("Expected column editor catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [columnEditorItem],
      visualizeBoardOpen: false,
      onSelectEditColumnsTool,
      onSelectMultiColumnEditorBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Column Editor").click();
    });

    expect(onSelectMultiColumnEditorBoard).toHaveBeenCalledTimes(1);
    expect(onSelectEditColumnsTool).not.toHaveBeenCalled();
  });

  it("opens edit-column operation boards from the catalog", () => {
    const cases: Array<{ id: ContourEditColumnsToolId; label: string }> = [
      { id: "combine", label: "Combine" },
      { id: "duplicate", label: "Duplicate" },
      { id: "obfuscate", label: "Obfuscate" },
      { id: "remove", label: "Remove" },
      { id: "rename", label: "Rename" },
      { id: "reorderColumns", label: "Reorder Columns" }
    ];
    const onSelectEditColumnsTool = vi.fn();

    cases.forEach(({ id, label }, index) => {
      const item = CONTOUR_CATALOG_SEARCH_ITEMS.find((candidate) => candidate.id === id);

      if (!item) throw new Error(`Expected ${id} catalog item`);

      renderPicker({
        suggestedBoardOpen: true,
        suggestedBoards: [item],
        visualizeBoardOpen: false,
        onSelectEditColumnsTool,
        onToggleVisualizeBoards: vi.fn(),
        onSelectVisualizeBoard: vi.fn()
      });

      act(() => {
        suggestedPanelButton(label).click();
      });

      expect(onSelectEditColumnsTool).toHaveBeenCalledTimes(index + 1);
      expect(onSelectEditColumnsTool).toHaveBeenLastCalledWith(id);
    });
  });

  it("opens the unpivot columns board from the catalog", () => {
    const onSelectEditColumnsTool = vi.fn();
    const unpivotItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "unpivot");

    if (!unpivotItem) throw new Error("Expected unpivot catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [unpivotItem],
      visualizeBoardOpen: false,
      onSelectEditColumnsTool,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Unpivot").click();
    });

    expect(onSelectEditColumnsTool).toHaveBeenCalledWith("unpivot");
  });

  it("opens the union rows board from the catalog", () => {
    const onSelectUnionBoard = vi.fn();
    const unionItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "union");

    if (!unionItem) throw new Error("Expected union catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [unionItem],
      visualizeBoardOpen: false,
      onSelectUnionBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Union").click();
    });

    expect(onSelectUnionBoard).toHaveBeenCalledTimes(1);
  });

  it("opens the ungroup rows board from the catalog", () => {
    const onSelectUngroupRowsBoard = vi.fn();
    const ungroupItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "ungroup");

    if (!ungroupItem) throw new Error("Expected ungroup catalog item");

    renderPicker({
      suggestedBoardOpen: true,
      suggestedBoards: [ungroupItem],
      visualizeBoardOpen: false,
      onSelectUngroupRowsBoard,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Unpivot").click();
    });

    expect(onSelectUngroupRowsBoard).toHaveBeenCalledTimes(1);
  });

  it("opens the union rows board from the connection picker", () => {
    const onToggleConnectionTool = vi.fn();
    const onSelectUnionBoard = vi.fn();
    const unionItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "union");

    if (!unionItem) throw new Error("Expected union catalog item");

    renderPicker({
      connectionToolOpen: false,
      connectionToolItems: [unionItem],
      onToggleConnectionTool,
      onSelectUnionBoard,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      toolbarButton("Join").click();
    });

    expect(onToggleConnectionTool).toHaveBeenCalledTimes(1);

    renderPicker({
      connectionToolOpen: true,
      connectionToolItems: [unionItem],
      onToggleConnectionTool,
      onSelectUnionBoard,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Union").click();
    });

    expect(onSelectUnionBoard).toHaveBeenCalledTimes(1);
  });

  it("opens the set math board from the connection picker", () => {
    const onSelectUnionBoard = vi.fn();
    const setMathItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "setMath");

    if (!setMathItem) throw new Error("Expected set math catalog item");

    renderPicker({
      connectionToolOpen: true,
      connectionToolItems: [setMathItem],
      onSelectUnionBoard,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Set math").click();
    });

    expect(onSelectUnionBoard).toHaveBeenCalledWith("setMath");
  });

  it("opens the export board from the connection picker", () => {
    const onSelectExportBoard = vi.fn();
    const exportItem = CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "export");

    if (!exportItem) throw new Error("Expected export catalog item");

    renderPicker({
      connectionToolOpen: true,
      connectionToolItems: [exportItem],
      onSelectExportBoard,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn()
    });

    act(() => {
      suggestedPanelButton("Export").click();
    });

    expect(onSelectExportBoard).toHaveBeenCalledTimes(1);
  });

  it("selects the combine tool from the edit columns picker", () => {
    const onSelectEditColumnsTool = vi.fn();

    renderPicker({
      editColumnsOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectEditColumnsTool
    });

    act(() => {
      editColumnsPanelButton("Combine").click();
    });

    expect(onSelectEditColumnsTool).toHaveBeenCalledWith("combine");
  });

  it("opens the multi-column editor from the column editor entry", () => {
    const onSelectEditColumnsTool = vi.fn();
    const onSelectMultiColumnEditorBoard = vi.fn();

    renderPicker({
      editColumnsOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectEditColumnsTool,
      onSelectMultiColumnEditorBoard
    });

    act(() => {
      editColumnsPanelButton("Column Editor").click();
    });

    expect(onSelectMultiColumnEditorBoard).toHaveBeenCalledTimes(1);
    expect(onSelectEditColumnsTool).not.toHaveBeenCalled();
  });

  it("selects remove duplicates from the edit columns picker", () => {
    const onSelectEditColumnsTool = vi.fn();

    renderPicker({
      editColumnsOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectEditColumnsTool
    });

    act(() => {
      editColumnsPanelButton("Remove duplicates").click();
    });

    expect(onSelectEditColumnsTool).toHaveBeenCalledWith("removeDuplicates");
  });

  it("opens the transform picker and selects find and replace", () => {
    const onToggleTransformTool = vi.fn();
    const onSelectFindReplaceBoard = vi.fn();

    renderPicker({
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onToggleTransformTool,
      onSelectFindReplaceBoard
    });

    act(() => {
      toolbarButton("Transform").click();
    });

    expect(onToggleTransformTool).toHaveBeenCalledTimes(1);

    renderPicker({
      transformToolOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onToggleTransformTool,
      onSelectFindReplaceBoard
    });

    act(() => {
      transformPanelButton("Find and Replace").click();
    });

    expect(onSelectFindReplaceBoard).toHaveBeenCalledTimes(1);
  });

  it("selects parse date from the transform picker", () => {
    const onSelectParseDateBoard = vi.fn();

    renderPicker({
      transformToolOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectParseDateBoard
    });

    act(() => {
      transformPanelButton("Parse dates").click();
    });

    expect(onSelectParseDateBoard).toHaveBeenCalledTimes(1);
  });

  it("selects sort from the transform picker", () => {
    const onSelectSortBoard = vi.fn();

    renderPicker({
      transformToolOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectSortBoard
    });

    act(() => {
      transformPanelButton("Sort").click();
    });

    expect(onSelectSortBoard).toHaveBeenCalledTimes(1);
  });

  it("selects macro from the transform picker", () => {
    const onSelectMacroBoard = vi.fn();

    renderPicker({
      transformToolOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectMacroBoard
    });

    act(() => {
      transformPanelButton("Macro").click();
    });

    expect(onSelectMacroBoard).toHaveBeenCalledTimes(1);
  });

  it("selects obfuscate from the transform picker", () => {
    const onSelectEditColumnsTool = vi.fn();

    renderPicker({
      transformToolOpen: true,
      visualizeBoardOpen: false,
      onToggleVisualizeBoards: vi.fn(),
      onSelectVisualizeBoard: vi.fn(),
      onSelectEditColumnsTool
    });

    act(() => {
      transformPanelButton("Obfuscate").click();
    });

    expect(onSelectEditColumnsTool).toHaveBeenCalledWith("obfuscate");
  });

  it("matches catalog templates by stable ids when localized labels differ from tutorial search text", () => {
    const i18n = createI18n("zh-CN");
    const results = [
      ...CONTOUR_CATALOG_SEARCH_ITEMS,
      ...CONTOUR_SUGGESTED_BOARDS
    ]
      .filter((item) => contourCatalogItemMatches(item, "multi", i18n.t))
      .map((item) => item.id);

    expect(results).toContain("multiColumnEditor");
    expect(results).toContain("chart");
    expect(results).toContain("pivotTable");
    expect(results).toContain("groupBy");
    expect(contourCatalogItemMatches(CONTOUR_CATALOG_SEARCH_ITEMS.find((item) => item.id === "expression")!, "expression", i18n.t)).toBe(true);
  });
});

function renderPicker({
  connectionToolItems = CONTOUR_CATALOG_SEARCH_ITEMS.filter((item) => (
    item.id === "join" || item.id === "enrich" || item.id === "link" || item.id === "union" || item.id === "setMath" || item.id === "export"
  )),
  connectionToolOpen = false,
  editColumnsOpen = false,
  suggestedBoardOpen = false,
  transformToolOpen = false,
  visualizeBoardOpen,
  onSelectConvertTypesBoard = vi.fn(),
  onSelectEditColumnsTool = vi.fn(),
  onSelectExportBoard = vi.fn(),
  onSelectFindReplaceBoard = vi.fn(),
  onSelectJoinBoard = vi.fn(),
  onSelectMacroBoard = vi.fn(),
  onSelectMultiColumnEditorBoard = vi.fn(),
  onSelectParseDateBoard = vi.fn(),
  onSelectSortBoard = vi.fn(),
  onSelectTextBoard = vi.fn(),
  onSelectUngroupRowsBoard = vi.fn(),
  onSelectUnionBoard = vi.fn(),
  onSelectSuggestedBoard = vi.fn(),
  suggestedBoards = CONTOUR_SUGGESTED_BOARDS,
  onToggleConnectionTool = vi.fn(),
  onToggleTransformTool = vi.fn(),
  onToggleVisualizeBoards,
  onSelectVisualizeBoard
}: {
  connectionToolItems?: typeof CONTOUR_CATALOG_SEARCH_ITEMS;
  connectionToolOpen?: boolean;
  editColumnsOpen?: boolean;
  suggestedBoardOpen?: boolean;
  transformToolOpen?: boolean;
  visualizeBoardOpen: boolean;
  onSelectConvertTypesBoard?: () => void;
  onSelectEditColumnsTool?: (toolId: ContourEditColumnsToolId) => void;
  onSelectExportBoard?: () => void;
  onSelectFindReplaceBoard?: () => void;
  onSelectJoinBoard?: () => void;
  onSelectMacroBoard?: () => void;
  onSelectMultiColumnEditorBoard?: () => void;
  onSelectParseDateBoard?: () => void;
  onSelectSortBoard?: () => void;
  onSelectTextBoard?: () => void;
  onSelectUngroupRowsBoard?: () => void;
  onSelectUnionBoard?: (operationFamily?: "union" | "setMath") => void;
  onSelectSuggestedBoard?: (boardId: ContourSuggestedBoardId) => void;
  suggestedBoards?: typeof CONTOUR_CATALOG_SEARCH_ITEMS | typeof CONTOUR_SUGGESTED_BOARDS;
  onToggleConnectionTool?: () => void;
  onToggleTransformTool?: () => void;
  onToggleVisualizeBoards: () => void;
  onSelectVisualizeBoard: (boardId: ContourVisualizeBoardId) => void;
}) {
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }

  act(() => {
    root?.render(
      <I18nProvider value={createI18n("en-US")}>
        <ContourWorkspaceBoardPickerArea
          activeEditColumnsItem={CONTOUR_EDIT_COLUMNS_TOOLS[0]}
          activeConnectionToolItem={connectionToolItems[0] ?? CONTOUR_CATALOG_SEARCH_ITEMS[0]}
          activeFilterToolItem={CONTOUR_SUGGESTED_BOARDS[0]}
          activeSuggestedCatalogItem={suggestedBoards[0] ?? CONTOUR_SUGGESTED_BOARDS[0]}
          activeTransformToolItem={CONTOUR_TRANSFORM_TOOLS[0]}
          activeVisualizeBoard="distribution"
          canEdit
          editColumnsOpen={editColumnsOpen}
          editColumnsSearch=""
          editColumnsTools={CONTOUR_EDIT_COLUMNS_TOOLS}
          connectionToolItems={connectionToolItems}
          connectionToolOpen={connectionToolOpen}
          filterToolItems={CONTOUR_SUGGESTED_BOARDS.slice(0, 1)}
          filterToolOpen={false}
          findReplaceSavePending={false}
          hasFindReplaceBoard={false}
          hasHistogramBoard={false}
          hasJoinBoard={false}
          hasMultiColumnEditorBoard={false}
          hasTableBoard
          loading={false}
          multiColumnApplied={false}
          multiColumnApplyPending={false}
          notice={null}
          previewColumns={["Name", "Type"]}
          suggestedBoardOpen={suggestedBoardOpen}
          suggestedBoardSearch=""
          suggestedBoards={suggestedBoards}
          table={sampleTable}
          transformToolOpen={transformToolOpen}
          transformToolSearch=""
          transformTools={CONTOUR_TRANSFORM_TOOLS}
          visualizeBoardOpen={visualizeBoardOpen}
          visualizeBoardSearch=""
          visualizeBoards={CONTOUR_VISUALIZE_BOARDS}
          onActivateEditColumnsTool={vi.fn()}
          onCloseBoardPickers={vi.fn()}
          onCloseConnectionTool={vi.fn()}
          onCloseEditColumns={vi.fn()}
          onCloseFilterTool={vi.fn()}
          onCloseSuggestedBoards={vi.fn()}
          onCloseTransformTool={vi.fn()}
          onCloseVisualizeBoards={vi.fn()}
          onEditColumnsSearchChange={vi.fn()}
          onConnectionToolFocus={vi.fn()}
          onFilterToolFocus={vi.fn()}
          onNotice={vi.fn()}
          onSelectConvertTypesBoard={onSelectConvertTypesBoard}
          onSelectEditColumnsTool={onSelectEditColumnsTool}
          onSelectExportBoard={onSelectExportBoard}
          onSelectFindReplaceBoard={onSelectFindReplaceBoard}
          onSelectJoinBoard={onSelectJoinBoard}
          onSelectMacroBoard={onSelectMacroBoard}
          onSelectMultiColumnEditorBoard={onSelectMultiColumnEditorBoard}
          onSelectParseDateBoard={onSelectParseDateBoard}
          onSelectSortBoard={onSelectSortBoard ?? vi.fn()}
          onSelectTextBoard={onSelectTextBoard}
          onSelectUngroupRowsBoard={onSelectUngroupRowsBoard}
          onSelectUnionBoard={onSelectUnionBoard}
          onSelectSuggestedBoard={onSelectSuggestedBoard}
          onSelectVisualizeBoard={onSelectVisualizeBoard}
          onSuggestedBoardFocus={vi.fn()}
          onSuggestedBoardSearchChange={vi.fn()}
          onTransformToolFocus={vi.fn()}
          onTransformToolSearchChange={vi.fn()}
          onToggleEditColumns={vi.fn()}
          onToggleConnectionTool={onToggleConnectionTool}
          onToggleFilterTool={vi.fn()}
          onToggleSuggestedBoards={vi.fn()}
          onToggleTransformTool={onToggleTransformTool}
          onToggleVisualizeBoards={onToggleVisualizeBoards}
          onVisualizeSearchChange={vi.fn()}
        />
      </I18nProvider>
    );
  });
}

function toolbarButton(label: string): HTMLButtonElement {
  return findButton(label, ".contour-analysis-toolbar");
}

function panelButton(label: string): HTMLButtonElement {
  return findButton(label, ".contour-visualize-panel");
}

function suggestedPanelButton(label: string): HTMLButtonElement {
  return findButton(label, ".contour-suggested-panel");
}

function editColumnsPanelButton(label: string): HTMLButtonElement {
  return findButton(label, ".contour-edit-columns-panel");
}

function transformPanelButton(label: string): HTMLButtonElement {
  return findButton(label, ".contour-edit-columns-panel");
}

function findButton(label: string, rootSelector: string): HTMLButtonElement {
  const rootNode = container?.querySelector(rootSelector);
  const button = Array.from(rootNode?.querySelectorAll("button") ?? [])
    .find((candidate) => candidate.textContent?.includes(label));
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button not found`);
  return button;
}

const sampleTable: DatasetPreviewTable = {
  columns: [
    { id: "name", label: "Name", type: "string" },
    { id: "type", label: "Type", type: "string" }
  ],
  rows: [
    { name: "Part A", type: "Assembly" },
    { name: "Part B", type: "Component" }
  ],
  totalRows: 2
};
