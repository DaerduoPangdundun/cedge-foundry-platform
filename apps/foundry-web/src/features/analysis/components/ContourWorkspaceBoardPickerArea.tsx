import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useRef } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type {
  ContourSuggestedBoardId,
  ContourVisualizeBoardId
} from "../ContourAnalysisModel";
import {
  isContourCatalogSuggestedBoard,
  type ContourCatalogItem,
  type ContourEditColumnsToolId,
  type ContourI18nKey,
  type ContourTransformToolId
} from "../ContourAnalysisCatalogModel";
import { CONTOUR_VISUALIZE_BOARDS } from "../AnalysisViewModel";
import { ContourCatalogPreview, ContourEditColumnsPanel } from "./ContourCatalogPanels";
import { ContourVisualizePanel } from "./ContourVisualizePanel";

const TOOL_ITEMS = [
  { id: "suggested", icon: "endorsed", labelKey: "contourAnalysis.tool.suggested" },
  { id: "filter", icon: "filter", labelKey: "contourAnalysis.tool.filter" },
  { id: "visualize", icon: "timeline-bar-chart", labelKey: "contourAnalysis.tool.visualize" },
  { id: "join", icon: "join-table", labelKey: "contourAnalysis.tool.join" },
  { id: "transform", icon: "flows", labelKey: "contourAnalysis.tool.transform" },
  { id: "editColumns", icon: "panel-table", labelKey: "contourAnalysis.tool.editColumns" }
] as const;

type EditColumnsToolItem = ContourCatalogItem & { id: ContourEditColumnsToolId };
type TransformToolItem = ContourCatalogItem & { id: ContourTransformToolId };
type VisualizeBoardItem = (typeof CONTOUR_VISUALIZE_BOARDS)[number];

export function ContourWorkspaceBoardPickerArea({
  activeEditColumnsItem,
  activeConnectionToolItem,
  activeFilterToolItem,
  activeSuggestedCatalogItem,
  activeTransformToolItem,
  activeVisualizeBoard,
  canEdit,
  editColumnsOpen,
  editColumnsSearch,
  editColumnsTools,
  connectionToolItems,
  connectionToolOpen,
  filterToolItems,
  filterToolOpen,
  hasFindReplaceBoard,
  hasHistogramBoard,
  hasJoinBoard,
  hasMultiColumnEditorBoard,
  hasTableBoard,
  loading,
  multiColumnApplied,
  multiColumnApplyPending,
  notice,
  previewColumns,
  suggestedBoardOpen,
  suggestedBoardSearch,
  suggestedBoards,
  table,
  findReplaceSavePending,
  transformToolOpen,
  transformToolSearch,
  transformTools,
  visualizeBoardOpen,
  visualizeBoardSearch,
  visualizeBoards,
  onActivateEditColumnsTool,
  onCloseBoardPickers,
  onCloseConnectionTool,
  onCloseEditColumns,
  onCloseFilterTool,
  onCloseSuggestedBoards,
  onCloseTransformTool,
  onCloseVisualizeBoards,
  onEditColumnsSearchChange,
  onConnectionToolFocus,
  onFilterToolFocus,
  onNotice,
  onSelectConvertTypesBoard,
  onSelectEditColumnsTool,
  onSelectExportBoard,
  onSelectFindReplaceBoard,
  onSelectJoinBoard,
  onSelectMacroBoard,
  onSelectMultiColumnEditorBoard,
  onSelectParseDateBoard,
  onSelectSortBoard,
  onSelectTextBoard,
  onSelectUngroupRowsBoard,
  onSelectUnionBoard,
  onSelectSuggestedBoard,
  onSelectVisualizeBoard,
  onSuggestedBoardFocus,
  onSuggestedBoardSearchChange,
  onTransformToolFocus,
  onTransformToolSearchChange,
  onToggleEditColumns,
  onToggleConnectionTool,
  onToggleFilterTool,
  onToggleSuggestedBoards,
  onToggleTransformTool,
  onToggleVisualizeBoards,
  onVisualizeSearchChange
}: {
  activeEditColumnsItem: EditColumnsToolItem;
  activeConnectionToolItem: ContourCatalogItem;
  activeFilterToolItem: ContourCatalogItem;
  activeSuggestedCatalogItem: ContourCatalogItem;
  activeTransformToolItem: TransformToolItem;
  activeVisualizeBoard: ContourVisualizeBoardId;
  canEdit: boolean;
  editColumnsOpen: boolean;
  editColumnsSearch: string;
  editColumnsTools: readonly EditColumnsToolItem[];
  connectionToolItems: readonly ContourCatalogItem[];
  connectionToolOpen: boolean;
  filterToolItems: readonly ContourCatalogItem[];
  filterToolOpen: boolean;
  hasFindReplaceBoard: boolean;
  hasHistogramBoard: boolean;
  hasJoinBoard: boolean;
  hasMultiColumnEditorBoard: boolean;
  hasTableBoard: boolean;
  loading: boolean;
  multiColumnApplied: boolean;
  multiColumnApplyPending: boolean;
  notice: string | null;
  previewColumns: string[];
  suggestedBoardOpen: boolean;
  suggestedBoardSearch: string;
  suggestedBoards: readonly ContourCatalogItem[];
  table: DatasetPreviewTable;
  findReplaceSavePending: boolean;
  transformToolOpen: boolean;
  transformToolSearch: string;
  transformTools: readonly TransformToolItem[];
  visualizeBoardOpen: boolean;
  visualizeBoardSearch: string;
  visualizeBoards: readonly VisualizeBoardItem[];
  onActivateEditColumnsTool: (toolId: ContourEditColumnsToolId) => void;
  onCloseBoardPickers: () => void;
  onCloseConnectionTool: () => void;
  onCloseEditColumns: () => void;
  onCloseFilterTool: () => void;
  onCloseSuggestedBoards: () => void;
  onCloseTransformTool: () => void;
  onCloseVisualizeBoards: () => void;
  onEditColumnsSearchChange: (value: string) => void;
  onConnectionToolFocus: (boardId: string) => void;
  onFilterToolFocus: (boardId: string) => void;
  onNotice: (notice: string | null) => void;
  onSelectConvertTypesBoard: () => void;
  onSelectEditColumnsTool: (toolId: ContourEditColumnsToolId) => void;
  onSelectExportBoard: () => void;
  onSelectFindReplaceBoard: () => void;
  onSelectJoinBoard: () => void;
  onSelectMacroBoard: () => void;
  onSelectMultiColumnEditorBoard: () => void;
  onSelectParseDateBoard: () => void;
  onSelectSortBoard: () => void;
  onSelectTextBoard: () => void;
  onSelectUngroupRowsBoard: () => void;
  onSelectUnionBoard: (operationFamily?: "union" | "setMath") => void;
  onSelectSuggestedBoard: (boardId: ContourSuggestedBoardId) => void;
  onSelectVisualizeBoard: (boardId: ContourVisualizeBoardId) => void;
  onSuggestedBoardFocus: (boardId: string) => void;
  onSuggestedBoardSearchChange: (value: string) => void;
  onTransformToolFocus: (toolId: ContourTransformToolId) => void;
  onTransformToolSearchChange: (value: string) => void;
  onToggleEditColumns: () => void;
  onToggleConnectionTool: () => void;
  onToggleFilterTool: () => void;
  onToggleSuggestedBoards: () => void;
  onToggleTransformTool: () => void;
  onToggleVisualizeBoards: () => void;
  onVisualizeSearchChange: (value: string) => void;
}) {
  const i18n = useI18n();
  const toolbarOpen = suggestedBoardOpen || filterToolOpen || connectionToolOpen || visualizeBoardOpen || transformToolOpen || editColumnsOpen;
  const toolbarDisabled = !canEdit || Boolean(multiColumnApplied && multiColumnApplyPending) || findReplaceSavePending;
  const pickerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!toolbarOpen) return;
    pickerRef.current?.scrollIntoView?.({ block: "center", inline: "nearest" });
  }, [toolbarOpen]);

  function selectCatalogItem(board: ContourCatalogItem) {
    if ("suggestedBoardId" in board && board.suggestedBoardId) {
      onSelectSuggestedBoard(board.suggestedBoardId);
      return;
    }
    if (board.id === "findReplace") {
      onSelectFindReplaceBoard();
      return;
    }
    if (board.id === "columnEditor" || board.id === "multiColumnEditor") {
      onSelectMultiColumnEditorBoard();
      return;
    }
    if (board.id === "combine" || board.id === "duplicate" || board.id === "remove" || board.id === "rename" || board.id === "reorderColumns" || board.id === "obfuscate") {
      onSelectEditColumnsTool(board.id);
      return;
    }
    if (board.id === "split") {
      onSelectEditColumnsTool("split");
      return;
    }
    if (board.id === "expression") {
      onSelectEditColumnsTool("expression");
      return;
    }
    if (board.id === "convertTypes") {
      onSelectConvertTypesBoard();
      return;
    }
    if (board.id === "parseDate") {
      onSelectParseDateBoard();
      return;
    }
    if (board.id === "sort") {
      onSelectSortBoard();
      return;
    }
    if (board.id === "groupBy") {
      onSelectSuggestedBoard("groupBy");
      return;
    }
    if (board.id === "unpivot") {
      onSelectEditColumnsTool("unpivot");
      return;
    }
    if (board.id === "ungroup") {
      onSelectUngroupRowsBoard();
      return;
    }
    if (board.id === "removeDuplicates") {
      onSelectEditColumnsTool("removeDuplicates");
      return;
    }
    if (board.id === "join" || board.id === "enrich" || board.id === "link") {
      onSelectJoinBoard();
      return;
    }
    if (board.id === "text") {
      onSelectTextBoard();
      return;
    }
    if (board.id === "union") {
      onSelectUnionBoard("union");
      return;
    }
    if (board.id === "setMath") {
      onSelectUnionBoard("setMath");
      return;
    }
    if (board.id === "export") {
      onSelectExportBoard();
      return;
    }
    if (isContourCatalogSuggestedBoard(board.id)) onSelectSuggestedBoard(board.id);
  }

  function selectFilterTool(item: ContourCatalogItem) {
    if (item.id === "filter") {
      onSelectSuggestedBoard("filter");
      return;
    }
    if (item.id === "chart" || item.id === "distribution" || item.id === "heatmap") {
      onSelectVisualizeBoard(item.id as ContourVisualizeBoardId);
      return;
    }
    onNotice(i18n.t("contourAnalysis.boardSelected", { name: i18n.t(item.labelKey) }));
    onCloseFilterTool();
  }

  function activateTransformTool(toolId: ContourTransformToolId) {
    onTransformToolFocus(toolId);
  }

  function selectTransformTool(toolId: ContourTransformToolId) {
    if (toolId === "findReplace") {
      onSelectFindReplaceBoard();
      return;
    }
    if (toolId === "parseDate") {
      onSelectParseDateBoard();
      return;
    }
    if (toolId === "macro") {
      onSelectMacroBoard();
      return;
    }
    if (toolId === "sort") {
      onSelectSortBoard();
      return;
    }
    if (toolId === "groupBy") {
      onSelectSuggestedBoard("groupBy");
      return;
    }
    if (toolId === "unpivot") {
      onSelectEditColumnsTool("unpivot");
      return;
    }
    onSelectEditColumnsTool("obfuscate");
  }

  function selectEditColumnsTool(toolId: ContourEditColumnsToolId) {
    if (toolId === "columnEditor") {
      onSelectMultiColumnEditorBoard();
      return;
    }
    onSelectEditColumnsTool(toolId);
  }

  return (
    <section className={`contour-analysis-board${hasTableBoard || hasJoinBoard ? " has-upstream-board" : ""}`} ref={pickerRef}>
      <div className="contour-analysis-board-heading">
        <span className="contour-analysis-find-board">
          <Icon icon="search" />
          {i18n.t("contourAnalysis.findBoard")}
          <span className="contour-analysis-find-shortcut" aria-hidden="true">
            <kbd>cmd</kbd>
            <kbd>B</kbd>
          </span>
        </span>
        <strong>{i18n.t(hasTableBoard || hasHistogramBoard || hasJoinBoard ? "contourAnalysis.continueDrilling" : "contourAnalysis.startAnalysis")}</strong>
        <Button aria-label={i18n.t("contourAnalysis.boardMenu")} icon="more" minimal small />
      </div>
      <div className={`contour-analysis-toolbar${toolbarOpen ? " is-open" : ""}`} role="toolbar" aria-label={i18n.t("contourAnalysis.startAnalysis")}>
        {TOOL_ITEMS.map((item) => {
          const isSuggested = item.id === "suggested";
          const isFilter = item.id === "filter";
          const isVisualize = item.id === "visualize";
          const isTransform = item.id === "transform";
          const isEditColumns = item.id === "editColumns";
          const isJoin = item.id === "join";
          const isOpen = (isSuggested && suggestedBoardOpen)
            || (isFilter && filterToolOpen)
            || (isJoin && connectionToolOpen)
            || (isVisualize && visualizeBoardOpen)
            || (isTransform && transformToolOpen)
            || (isEditColumns && editColumnsOpen);
          return (
            <button
              aria-expanded={isSuggested || isFilter || isJoin || isVisualize || isTransform || isEditColumns ? isOpen : undefined}
              aria-haspopup={isSuggested || isFilter || isJoin || isVisualize || isTransform || isEditColumns ? "dialog" : undefined}
              className={isOpen ? "active" : ""}
              disabled={toolbarDisabled}
              key={item.labelKey}
              onClick={isSuggested
                ? onToggleSuggestedBoards
                : isFilter
                  ? onToggleFilterTool
                  : isVisualize
                    ? onToggleVisualizeBoards
                    : isTransform
                      ? onToggleTransformTool
                        : isEditColumns
                          ? onToggleEditColumns
                          : isJoin
                          ? onToggleConnectionTool
                          : onCloseBoardPickers}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>{i18n.t(item.labelKey as ContourI18nKey)}</span>
              <Icon icon="caret-down" size={10} />
            </button>
          );
        })}
      </div>
      {suggestedBoardOpen && !hasFindReplaceBoard ? (
        <ContourSuggestedBoardPanel
          activeItem={activeSuggestedCatalogItem}
          items={suggestedBoards}
          previewColumns={previewColumns}
          searchValue={suggestedBoardSearch}
          table={table}
          toolIcon="endorsed"
          toolLabelKey="contourAnalysis.tool.suggested"
          onClose={onCloseSuggestedBoards}
          onFocus={onSuggestedBoardFocus}
          onSearchChange={onSuggestedBoardSearchChange}
          onSelect={selectCatalogItem}
        />
      ) : null}
      {filterToolOpen ? (
        <ContourSuggestedBoardPanel
          activeItem={activeFilterToolItem}
          items={filterToolItems}
          previewColumns={previewColumns}
          searchValue={suggestedBoardSearch}
          table={table}
          toolIcon="filter"
          toolLabelKey="contourAnalysis.tool.filter"
          variantClassName="contour-filter-tool-panel"
          onClose={onCloseFilterTool}
          onFocus={onFilterToolFocus}
          onSearchChange={onSuggestedBoardSearchChange}
          onSelect={selectFilterTool}
        />
      ) : null}
      {connectionToolOpen ? (
        <ContourSuggestedBoardPanel
          activeItem={activeConnectionToolItem}
          items={connectionToolItems}
          previewColumns={previewColumns}
          searchValue={suggestedBoardSearch}
          table={table}
          toolIcon="join-table"
          toolLabelKey="contourAnalysis.tool.join"
          variantClassName="contour-connection-tool-panel"
          onClose={onCloseConnectionTool}
          onFocus={onConnectionToolFocus}
          onSearchChange={onSuggestedBoardSearchChange}
          onSelect={selectCatalogItem}
        />
      ) : null}
      {visualizeBoardOpen ? (
        <ContourVisualizePanel
          activeBoardId={activeVisualizeBoard}
          boards={visualizeBoards}
          noPreviewLabel={i18n.t("contourAnalysis.noPreviewImage")}
          searchLabel={i18n.t("contourAnalysis.boardSearch")}
          searchPlaceholder={i18n.t("contourAnalysis.boardSearchPlaceholder")}
          toolLabel={i18n.t("contourAnalysis.tool.visualize")}
          value={visualizeBoardSearch}
          onChange={onVisualizeSearchChange}
          onClose={onCloseVisualizeBoards}
          onSelect={onSelectVisualizeBoard}
        />
      ) : null}
      {transformToolOpen ? (
        <ContourEditColumnsPanel
          activeItem={activeTransformToolItem}
          items={transformTools}
          noPreviewLabel={i18n.t("contourAnalysis.noPreviewImage")}
          searchLabel={i18n.t("contourAnalysis.boardSearch")}
          searchPlaceholder={i18n.t("contourAnalysis.boardSearchPlaceholder")}
          toolLabel={i18n.t("contourAnalysis.tool.transform")}
          value={transformToolSearch}
          onActivate={activateTransformTool}
          onChange={onTransformToolSearchChange}
          onClose={onCloseTransformTool}
          onSelect={selectTransformTool}
        />
      ) : null}
      {editColumnsOpen ? (
        <ContourEditColumnsPanel
          activeItem={activeEditColumnsItem}
          items={editColumnsTools}
          noPreviewLabel={i18n.t("contourAnalysis.noPreviewImage")}
          searchLabel={i18n.t("contourAnalysis.boardSearch")}
          searchPlaceholder={i18n.t("contourAnalysis.boardSearchPlaceholder")}
          toolLabel={i18n.t("contourAnalysis.tool.editColumns")}
          value={editColumnsSearch}
          onActivate={onActivateEditColumnsTool}
          onChange={onEditColumnsSearchChange}
          onClose={onCloseEditColumns}
          onSelect={selectEditColumnsTool}
        />
      ) : null}
      <div className="contour-analysis-board-canvas" aria-live="polite">
        {notice ? <Tag className="contour-analysis-board-status" minimal intent="warning">{notice}</Tag> : null}
        {loading ? (
          <div className="contour-analysis-loading">
            <Spinner size={48} />
            <span>{i18n.t("contourAnalysis.analysisCreating")}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function ContourSuggestedBoardPanel({
  activeItem,
  items,
  previewColumns,
  searchValue,
  table,
  toolIcon,
  toolLabelKey,
  variantClassName,
  onClose,
  onFocus,
  onSearchChange,
  onSelect
}: {
  activeItem: ContourCatalogItem;
  items: readonly ContourCatalogItem[];
  previewColumns: string[];
  searchValue: string;
  table: DatasetPreviewTable;
  toolIcon: string;
  toolLabelKey: ContourI18nKey;
  variantClassName?: string;
  onClose: () => void;
  onFocus: (itemId: string) => void;
  onSearchChange: (value: string) => void;
  onSelect: (item: ContourCatalogItem) => void;
}) {
  const i18n = useI18n();

  return (
    <section className={["contour-suggested-panel", variantClassName ?? ""].filter(Boolean).join(" ")} aria-label={i18n.t(toolLabelKey)}>
      <div className="contour-suggested-search">
        <Icon icon="search" />
        <input
          aria-label={i18n.t("contourAnalysis.boardSearch")}
          onChange={(event) => onSearchChange(event.currentTarget.value)}
          placeholder={i18n.t("contourAnalysis.boardSearchPlaceholder")}
          type="search"
          value={searchValue}
        />
        <button onClick={onClose} type="button">
          <Icon icon={toolIcon as never} size={13} />
          <span>{i18n.t(toolLabelKey)}</span>
          <Icon icon="cross" size={12} />
        </button>
      </div>
      <div className="contour-suggested-body">
        <div className="contour-suggested-list">
          {items.length ? items.map((item) => (
            <button
              className={item.id === activeItem.id ? "active" : ""}
              data-board-id={item.id}
              key={item.id}
              onClick={() => onSelect(item)}
              onFocus={() => onFocus(item.id)}
              onMouseEnter={() => onFocus(item.id)}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>
                <strong>
                  {i18n.t(item.labelKey)}
                  {item.supportLabelKey ? (
                    <small className="contour-suggested-support">{i18n.t(item.supportLabelKey)}</small>
                  ) : null}
                </strong>
                <small>{i18n.t(item.descriptionKey)}</small>
              </span>
              <span className="contour-suggested-capabilities" aria-hidden="true">
                {item.capabilityIcons.map((icon) => <Icon icon={icon as never} key={icon} size={13} />)}
              </span>
            </button>
          )) : (
            <div className="contour-suggested-empty">
              <Icon icon="search" />
              <span>{i18n.t("contourAnalysis.noSuggestedBoards")}</span>
            </div>
          )}
        </div>
        <div className={`contour-suggested-preview contour-suggested-preview--${activeItem.id}`} aria-label={i18n.t(activeItem.labelKey)}>
          <ContourCatalogPreview
            item={activeItem}
            noPreviewLabel={i18n.t("contourAnalysis.noPreviewImage")}
            previewColumns={previewColumns}
            table={table}
          />
        </div>
      </div>
    </section>
  );
}
