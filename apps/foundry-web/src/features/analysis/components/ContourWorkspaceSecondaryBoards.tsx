import { useMemo, type Dispatch, type Ref, type SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourSuggestedBoard } from "../AnalysisViewModel";
import type { ContourSuggestedBoardId, ContourVisualizeBoardId } from "../ContourAnalysisModel";
import {
  isContourCatalogSuggestedBoard,
  type ContourCatalogItem
} from "../ContourAnalysisCatalogModel";
import {
  DEFAULT_CONTOUR_FILTER_CONFIG,
  contourFilterRuleForColumn,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFilterOperator,
  type ContourFilterParameter,
  type ContourFilterRule,
  type ContourFindReplaceConfig
} from "../ContourAnalysisWorkspaceModel";
import type { ContourBoardInsertTarget } from "../hooks/useContourBoardInsertionController";
import type { ContourTableDataTarget } from "../hooks/useContourWorkspaceDataPanelController";
import { ContourFindReplaceBoard } from "./ContourCatalogPanels";
import { ContourConvertTypesBoard } from "./ContourConvertTypesBoard";
import { ContourFilterBoard } from "./ContourFilterBoard";
import {
  ContourBoardInsertionLoading,
  ContourFlowArrow
} from "./ContourWorkspaceShell";

type CatalogBoardItem = ContourCatalogItem | ContourSuggestedBoard;

export function ContourWorkspaceSecondaryBoards({
  activeSuggestedCatalogItem,
  boardInsertPending,
  boardInsertTarget,
  canEdit,
  convertTypesBoardRef,
  convertTypesColumnMenuOpen,
  convertTypesConfig,
  convertTypesDataOpen,
  convertTypesDataTitle,
  convertTypesSavedConfig,
  convertTypesDataTable,
  filterBoardRef,
  filterColumnMenuOpen,
  filterConfig,
  filterInputTable,
  joinAvailable = false,
  filterDataOpen,
  filterDataTable,
  filterDataTitle,
  filterOperatorMenuOpen,
  filterSaved,
  parameters,
  findReplaceBoardRef,
  findReplaceColumnMenuOpen,
  findReplaceConfig,
  findReplaceDataTable,
  findReplaceSavePending,
  findReplaceSaved,
  hasConvertTypesBoard,
  hasFilterBoard,
  hasFindReplaceBoard,
  multiColumnDataTable,
  previewColumns,
  suggestedBoardOpen,
  suggestedBoardSearch,
  suggestedBoards,
  tableDataLoading,
  tableDataTarget,
  cancelConvertTypesBoard,
  cancelFilterBoard,
  cancelFindReplaceBoard,
  canEditPath,
  canPasteBoard,
  closeFilterBoard,
  hideTableData,
  onEditPathFromPath,
  onInsertBoardFromPath,
  onPasteBoardFromPath,
  saveConvertTypesBoard,
  selectExportBoard,
  saveFilterBoard,
  saveFindReplaceBoard,
  selectCombineColumnsBoard,
  selectConvertTypesBoard,
  selectDuplicateColumnBoard,
  selectExpressionBoard,
  selectFindReplaceBoard,
  selectJoinBoard,
  selectMultiColumnEditorBoard,
  selectObfuscateBoard,
  selectParseDateBoard,
  selectRemoveColumnsBoard,
  selectRemoveDuplicatesBoard,
  selectRenameColumnsBoard,
  selectReorderColumnsBoard,
  selectSplitColumnBoard,
  selectSortBoard,
  selectTextBoard,
  selectUnpivotColumnsBoard,
  selectUngroupRowsBoard,
  selectUnionBoard,
  selectSuggestedBoard,
  selectVisualizeBoard,
  setConvertTypesColumnMenuOpen,
  setFilterColumnMenuOpen,
  setFilterOperatorMenuOpen,
  setFindReplaceColumnMenuOpen,
  setHoveredSuggestedBoard,
  setNotice,
  setSuggestedBoardOpen,
  setSuggestedBoardSearch,
  showTableData,
  updateConvertTypesConfig,
  updateConvertTypesTitle,
  updateFilterConfig,
  updateFilterRule,
  updateFindReplaceConfig
}: {
  activeSuggestedCatalogItem: CatalogBoardItem;
  boardInsertPending: boolean;
  boardInsertTarget: ContourBoardInsertTarget;
  canEdit: boolean;
  convertTypesBoardRef: Ref<HTMLElement>;
  convertTypesColumnMenuOpen: boolean;
  convertTypesConfig: ContourConvertTypesConfig;
  convertTypesDataOpen: boolean;
  convertTypesDataTitle: string;
  convertTypesSavedConfig: ContourConvertTypesConfig | null;
  convertTypesDataTable: DatasetPreviewTable;
  filterBoardRef: Ref<HTMLElement>;
  filterColumnMenuOpen: boolean;
  filterConfig: ContourFilterConfig;
  filterInputTable?: DatasetPreviewTable;
  joinAvailable?: boolean;
  filterDataOpen: boolean;
  filterDataTable: DatasetPreviewTable;
  filterDataTitle: string;
  filterOperatorMenuOpen: boolean;
  filterSaved: boolean;
  parameters?: ReadonlyArray<ContourFilterParameter>;
  findReplaceBoardRef: Ref<HTMLElement>;
  findReplaceColumnMenuOpen: boolean;
  findReplaceConfig: ContourFindReplaceConfig;
  findReplaceDataTable: DatasetPreviewTable;
  findReplaceSavePending: boolean;
  findReplaceSaved: boolean;
  hasConvertTypesBoard: boolean;
  hasFilterBoard: boolean;
  hasFindReplaceBoard: boolean;
  multiColumnDataTable: DatasetPreviewTable;
  previewColumns: string[];
  suggestedBoardOpen: boolean;
  suggestedBoardSearch: string;
  suggestedBoards: ReadonlyArray<CatalogBoardItem>;
  tableDataLoading: boolean;
  tableDataTarget: ContourTableDataTarget;
  cancelConvertTypesBoard: () => void;
  cancelFilterBoard: () => void;
  cancelFindReplaceBoard: () => void;
  canEditPath: boolean;
  canPasteBoard: boolean;
  closeFilterBoard: () => void;
  hideTableData: () => void;
  onEditPathFromPath: () => void;
  onInsertBoardFromPath: () => void;
  onPasteBoardFromPath: () => void;
  saveConvertTypesBoard: () => void;
  selectExportBoard: () => void;
  saveFilterBoard: () => void;
  saveFindReplaceBoard: () => void;
  selectCombineColumnsBoard: () => void;
  selectConvertTypesBoard: () => void;
  selectDuplicateColumnBoard: () => void;
  selectExpressionBoard: () => void;
  selectFindReplaceBoard: () => void;
  selectJoinBoard: () => void;
  selectMultiColumnEditorBoard: () => void;
  selectObfuscateBoard: () => void;
  selectParseDateBoard: () => void;
  selectRemoveColumnsBoard: () => void;
  selectRemoveDuplicatesBoard: () => void;
  selectRenameColumnsBoard: () => void;
  selectReorderColumnsBoard: () => void;
  selectSplitColumnBoard: () => void;
  selectSortBoard: () => void;
  selectTextBoard: () => void;
  selectUnpivotColumnsBoard: () => void;
  selectUngroupRowsBoard: () => void;
  selectUnionBoard: (operationFamily?: "union" | "setMath") => void;
  selectSuggestedBoard: (boardId: ContourSuggestedBoardId) => void;
  selectVisualizeBoard: (boardId: ContourVisualizeBoardId) => void;
  setConvertTypesColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterOperatorMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setHoveredSuggestedBoard: Dispatch<SetStateAction<string | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSuggestedBoardOpen: Dispatch<SetStateAction<boolean>>;
  setSuggestedBoardSearch: Dispatch<SetStateAction<string>>;
  showTableData: (target: ContourTableDataTarget, loadingDurationMs?: number) => void;
  updateConvertTypesConfig: (patch: Partial<ContourConvertTypesConfig>) => void;
  updateConvertTypesTitle: (title: string) => void;
  updateFilterConfig: (patch: Partial<ContourFilterConfig>) => void;
  updateFilterRule: (ruleIndex: number, patch: Partial<ContourFilterRule>) => void;
  updateFindReplaceConfig: (patch: Partial<ContourFindReplaceConfig>) => void;
}) {
  const i18n = useI18n();
  const contourFilterMonthLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(i18n.locale, { month: "long", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, month) => formatter.format(new Date(Date.UTC(2025, month, 1))));
  }, [i18n.locale]);
  const contourFilterWeekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(i18n.locale, { timeZone: "UTC", weekday: "short" });
    return Array.from({ length: 7 }, (_, index) => formatter.format(new Date(Date.UTC(2025, 0, 5 + index))));
  }, [i18n.locale]);
  const convertTypesRulesSaved = Boolean(
    convertTypesSavedConfig &&
    JSON.stringify(convertTypesSavedConfig.rules) === JSON.stringify(convertTypesConfig.rules)
  );

  return (
    <>
      {boardInsertPending && boardInsertTarget === "findReplace" ? (
        <>
          <ContourBoardInsertionLoading label={i18n.t("contourAnalysis.insertingBoard")} />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasFindReplaceBoard ? (
        <>
          <ContourFindReplaceBoard
            activeCatalogItem={activeSuggestedCatalogItem}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            canEdit={canEdit}
            calculateSummaryLabel={i18n.t("contourAnalysis.calculateSummary")}
            cancelLabel={i18n.t("common.cancel")}
            caseSensitiveLabel={i18n.t("contourAnalysis.caseSensitive")}
            catalogItems={suggestedBoards}
            catalogOpen={suggestedBoardOpen}
            catalogSearchLabel={i18n.t("contourAnalysis.boardSearch")}
            catalogSearchPlaceholder={i18n.t("contourAnalysis.boardSearchPlaceholder")}
            catalogSearchValue={suggestedBoardSearch}
            columnMenuOpen={findReplaceColumnMenuOpen}
            columnsLabel={i18n.t("contourAnalysis.findReplaceColumns")}
            config={findReplaceConfig}
            emptyCellsLabel={i18n.t("contourAnalysis.emptyCells")}
            findLabel={i18n.t("contourAnalysis.findReplaceFind")}
            nullCellsLabel={i18n.t("contourAnalysis.nullCells")}
            noPreviewLabel={i18n.t("contourAnalysis.noPreviewImage")}
            noSuggestedBoardsLabel={i18n.t("contourAnalysis.noSuggestedBoards")}
            previewColumns={previewColumns}
            replaceWithLabel={i18n.t("contourAnalysis.replaceWith")}
            rootRef={findReplaceBoardRef}
            saveLabel={i18n.t("common.save")}
            selectColumnLabel={i18n.t("contourAnalysis.selectColumn")}
            table={multiColumnDataTable}
            title={i18n.t("contourAnalysis.untitledFindReplaceBoard")}
            useRegexLabel={i18n.t("contourAnalysis.useRegex")}
            valueOrPatternLabel={i18n.t("contourAnalysis.valueOrPattern")}
            onColumnMenuToggle={() => setFindReplaceColumnMenuOpen((open) => !open)}
            onColumnSelect={(columnId) => {
              updateFindReplaceConfig({ columnId });
              setFindReplaceColumnMenuOpen(false);
            }}
            onConfigChange={updateFindReplaceConfig}
            onCancel={cancelFindReplaceBoard}
            onSave={saveFindReplaceBoard}
            onCatalogItemFocus={(boardId) => setHoveredSuggestedBoard(boardId)}
            onCatalogItemSelect={(board) => {
              if ("suggestedBoardId" in board && board.suggestedBoardId) {
                selectSuggestedBoard(board.suggestedBoardId);
                return;
              }
              if (board.id === "findReplace") {
                selectFindReplaceBoard();
                return;
              }
              if (board.id === "columnEditor" || board.id === "multiColumnEditor") {
                selectMultiColumnEditorBoard();
                return;
              }
              if (board.id === "combine") {
                selectCombineColumnsBoard();
                return;
              }
              if (board.id === "duplicate") {
                selectDuplicateColumnBoard();
                return;
              }
              if (board.id === "split") {
                selectSplitColumnBoard();
                return;
              }
              if (board.id === "expression") {
                selectExpressionBoard();
                return;
              }
              if (board.id === "convertTypes") {
                selectConvertTypesBoard();
                return;
              }
              if (board.id === "parseDate") {
                selectParseDateBoard();
                return;
              }
              if (board.id === "sort") {
                selectSortBoard();
                return;
              }
              if (board.id === "unpivot") {
                selectUnpivotColumnsBoard();
                return;
              }
              if (board.id === "ungroup") {
                selectUngroupRowsBoard();
                return;
              }
              if (board.id === "removeDuplicates") {
                selectRemoveDuplicatesBoard();
                return;
              }
              if (board.id === "obfuscate") {
                selectObfuscateBoard();
                return;
              }
              if (board.id === "remove") {
                selectRemoveColumnsBoard();
                return;
              }
              if (board.id === "rename") {
                selectRenameColumnsBoard();
                return;
              }
              if (board.id === "reorderColumns") {
                selectReorderColumnsBoard();
                return;
              }
              if (board.id === "join" || board.id === "enrich" || board.id === "link") {
                selectJoinBoard();
                return;
              }
              if (board.id === "text") {
                selectTextBoard();
                return;
              }
              if (board.id === "union") {
                selectUnionBoard("union");
                return;
              }
              if (board.id === "setMath") {
                selectUnionBoard("setMath");
                return;
              }
              if (board.id === "export") {
                selectExportBoard();
                return;
              }
              if (isContourCatalogSuggestedBoard(board.id)) selectSuggestedBoard(board.id);
            }}
            onCatalogSearchChange={setSuggestedBoardSearch}
            enabledLabel={i18n.t("contourAnalysis.enabled")}
            isPending={findReplaceSavePending}
            isSaved={findReplaceSaved}
            savedLabel={i18n.t("logic.saved")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            updatingTransformationsLabel={i18n.t("contourAnalysis.updatingTransformations")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {boardInsertPending && boardInsertTarget === "convertTypes" ? (
        <>
          <ContourBoardInsertionLoading label={i18n.t("contourAnalysis.insertingBoard")} />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasConvertTypesBoard ? (
        <>
          <ContourConvertTypesBoard
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            canEdit={canEdit}
            calculateSummaryLabel={i18n.t("contourAnalysis.calculateSummary")}
            cancelLabel={i18n.t("common.cancel")}
            columnMenuOpen={convertTypesColumnMenuOpen}
            config={convertTypesConfig}
            dataOpen={convertTypesDataOpen}
            enabledLabel={i18n.t("contourAnalysis.enabled")}
            filterColumnsLabel={i18n.t("contourAnalysis.filterColumns")}
            hideDataLabel={i18n.t("contourAnalysis.hideData")}
            isApplied={Boolean(convertTypesSavedConfig && convertTypesConfig.rules.length && convertTypesRulesSaved)}
            isSaved={convertTypesRulesSaved || !convertTypesConfig.rules.length}
            rootRef={convertTypesBoardRef}
            saveLabel={i18n.t("common.save")}
            savedLabel={i18n.t("logic.saved")}
            selectColumnLabel={i18n.t("contourAnalysis.selectColumn")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={findReplaceDataTable}
            title={convertTypesDataTitle}
            typeConversionsLabel={i18n.t("contourAnalysis.typeConversions")}
            onCancel={cancelConvertTypesBoard}
            onCalculateSummary={() => selectVisualizeBoard("calculation")}
            onColumnMenuToggle={() => setConvertTypesColumnMenuOpen((open) => !open)}
            onColumnSelect={(ruleIndex, columnId) => {
              const column = findReplaceDataTable.columns.find((candidate) => candidate.id === columnId);
              const nextRules = [...convertTypesConfig.rules];
              if (columnId && column) {
                nextRules[ruleIndex] = {
                  columnId,
                  targetType: nextRules[ruleIndex]?.targetType ?? "string"
                };
              } else if (ruleIndex < nextRules.length) {
                nextRules.splice(ruleIndex, 1);
              }
              updateConvertTypesConfig({ rules: nextRules.filter((rule) => rule.columnId) });
              setConvertTypesColumnMenuOpen(false);
            }}
            onTypeSelect={(ruleIndex, targetType) => {
              const nextRules = convertTypesConfig.rules.map((rule, index) => index === ruleIndex
                ? { ...rule, targetType }
                : rule);
              updateConvertTypesConfig({ rules: nextRules });
            }}
            onHideData={hideTableData}
            onSave={saveConvertTypesBoard}
            onShowData={() => showTableData("convertTypes")}
            onTitleChange={updateConvertTypesTitle}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {boardInsertPending && boardInsertTarget === "filter" ? (
        <>
          <ContourBoardInsertionLoading label={i18n.t("contourAnalysis.insertingBoard")} />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}

      {hasFilterBoard ? (
        <>
          <label>{i18n.t("contourAnalysis.filterInput.label")}
            <select disabled={!canEdit} value={filterConfig.inputStage ?? "source"}
              onChange={event=>updateFilterConfig({inputStage:event.target.value as "source" | "join",rules:DEFAULT_CONTOUR_FILTER_CONFIG.rules.map(rule=>({...rule}))})}>
              <option value="source">{i18n.t("contourAnalysis.filterInput.source")}</option>
              <option value="join" disabled={!joinAvailable}>{i18n.t("contourAnalysis.filterInput.join")}</option>
            </select>
          </label>
          <ContourFilterBoard
            addFilterLabel={i18n.t("contourAnalysis.addFilter")}
            addParameterLabel={i18n.t("contourAnalysis.addParameterOrTerm")}
            allFiltersLabel={i18n.t("contourAnalysis.allFilters")}
            anyFiltersLabel={i18n.t("contourAnalysis.anyFilters")}
            boardMenuLabel={i18n.t("contourAnalysis.boardMenu")}
            canEdit={canEdit}
            calculateSummaryLabel={i18n.t("contourAnalysis.calculateSummary")}
            calculatingLabel={i18n.t("contourAnalysis.calculating")}
            cancelLabel={i18n.t("common.cancel")}
            caseSensitiveLabel={i18n.t("contourAnalysis.caseSensitive")}
            columnMenuOpen={filterColumnMenuOpen}
            configureBoardLabel={i18n.t("contourAnalysis.configureBoard")}
            config={filterConfig}
            dataLoading={tableDataLoading && tableDataTarget === "filter"}
            dataOpen={filterDataOpen}
            dataSizeLabel={i18n.t("contourAnalysis.rowsColumnsSize", {
              rows: i18n.number(filterDataTable.totalRows || filterDataTable.rows.length),
              columns: i18n.number(filterDataTable.columns.length)
            })}
            datePlaceholderLabel={i18n.t("contourAnalysis.datePlaceholder")}
            enabledLabel={i18n.t("contourAnalysis.enabled")}
            filterOneLabel={i18n.t("contourAnalysis.filterOne")}
            hideDataLabel={i18n.t("contourAnalysis.hideData")}
            isSaved={filterSaved}
            keepLabel={i18n.t("contourAnalysis.keep")}
            monthLabels={contourFilterMonthLabels}
            nextMonthLabel={i18n.t("contourAnalysis.nextMonth")}
            operatorMenuOpen={filterOperatorMenuOpen}
            parameters={parameters}
            removeDuplicateRowsLabel={i18n.t("contourAnalysis.removeDuplicateRows")}
            removeLabel={i18n.t("contourAnalysis.remove")}
            removeRowsLabel={i18n.t("contourAnalysis.removeRows")}
            rootRef={filterBoardRef}
            rowsThatMatchLabel={i18n.t("contourAnalysis.rowsThatMatch")}
            saveLabel={i18n.t("common.save")}
            savedLabel={i18n.t("logic.saved")}
            selectColumnLabel={i18n.t("contourAnalysis.selectColumn")}
            showDataLabel={i18n.t("contourAnalysis.showData")}
            table={filterInputTable ?? convertTypesDataTable}
            title={filterDataTitle}
            previousMonthLabel={i18n.t("contourAnalysis.previousMonth")}
            weekdayLabels={contourFilterWeekdayLabels}
            onCancel={cancelFilterBoard}
            onColumnMenuToggle={() => {
              setFilterOperatorMenuOpen(false);
              setFilterColumnMenuOpen((open) => !open);
            }}
            onColumnSelect={(ruleIndex, columnId) => {
              const currentRule = filterConfig.rules[ruleIndex] ?? DEFAULT_CONTOUR_FILTER_CONFIG.rules[0];
              const column = (filterInputTable ?? convertTypesDataTable).columns.find((candidate) => candidate.id === columnId);
              updateFilterRule(ruleIndex, contourFilterRuleForColumn(currentRule, column));
              setFilterColumnMenuOpen(false);
            }}
            onConfigChange={updateFilterConfig}
            onCalculateSummary={() => selectVisualizeBoard("calculation")}
            onClose={closeFilterBoard}
            onHideData={hideTableData}
            onOperatorMenuToggle={() => {
              setFilterColumnMenuOpen(false);
              setFilterOperatorMenuOpen((open) => !open);
            }}
            onOperatorSelect={(ruleIndex, operator: ContourFilterOperator) => {
              updateFilterRule(ruleIndex, { operator });
              setFilterOperatorMenuOpen(false);
            }}
            onRuleChange={(ruleIndex, patch) => updateFilterRule(ruleIndex, patch)}
            onSave={saveFilterBoard}
            onShowData={() => showTableData("filter")}
          />
          <ContourFlowArrow canEditPath={canEditPath} canInsertBoard={canEdit} canPasteBoard={canPasteBoard} onEditPath={onEditPathFromPath} onInsertBoard={onInsertBoardFromPath} onPasteBoard={onPasteBoardFromPath} />
        </>
      ) : null}
    </>
  );
}
