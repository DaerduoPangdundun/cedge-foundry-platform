import { useMemo } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourHistogramHandoffTable,
  contourSuggestedPreviewColumns
} from "../AnalysisViewModel";
import type { ContourJoinMode } from "../ContourAnalysisCatalogModel";
import { contourDatasetJoin } from "../services/contourDatasetJoin";
import { useContourDatasetSource } from "./useContourDatasetSource";
import { useContourFilterRuntime } from "./useContourFilterRuntime";
import {
  contourConvertTypesTable,
  contourFilterTable,
  contourFindReplaceTable,
  contourProjectedMultiColumnTable,
  type ContourAppliedMultiColumnState,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourJoinState
} from "../ContourAnalysisWorkspaceModel";
import {
  contourCombineColumnsTable,
  type ContourCombineColumnsState
} from "../models/ContourCombineColumnsModel";
import {
  contourDuplicateColumnTable,
  type ContourDuplicateColumnState
} from "../models/ContourDuplicateColumnModel";
import {
  contourExpressionTable,
  type ContourExpressionState
} from "../models/ContourExpressionModel";
import {
  contourMacroResultColumns,
  contourMacroTable,
  type ContourMacroState
} from "../models/ContourMacroModel";
import {
  contourObfuscateTable,
  type ContourObfuscateState
} from "../models/ContourObfuscateModel";
import type { ContourParameter } from "../components/ContourParametersPanel";
import {
  contourRemoveColumnsTable,
  type ContourRemoveColumnsState
} from "../models/ContourRemoveColumnsModel";
import {
  contourRemoveDuplicatesRemovedCount,
  contourRemoveDuplicatesTable,
  type ContourRemoveDuplicatesState
} from "../models/ContourRemoveDuplicatesModel";
import {
  contourRenameColumnsTable,
  type ContourRenameColumnsState
} from "../models/ContourRenameColumnsModel";
import {
  contourReorderColumnsTable,
  type ContourReorderColumnsState
} from "../models/ContourReorderColumnsModel";
import {
  contourSortRowsTable,
  type ContourSortRowsState
} from "../models/ContourSortRowsModel";
import {
  contourSplitColumnTable,
  type ContourSplitColumnState
} from "../models/ContourSplitColumnModel";
import {
  contourUngroupRowsTable,
  type ContourUngroupRowsState
} from "../models/ContourUngroupRowsModel";
import {
  contourUnionRowsTable,
  type ContourUnionRowsState
} from "../models/ContourUnionRowsModel";
import {
  contourUnpivotColumnsTable,
  contourUnpivotValueColumns,
  type ContourUnpivotColumnsState
} from "../models/ContourUnpivotColumnsModel";
import type { ContourJoinSaveConfig } from "../components/ContourJoinPanels";
import type { ContourTableDataTarget } from "./useContourWorkspaceDataPanelController";

export type ContourWorkspaceDerivedTablesArgs = {
  appliedMultiColumnState: ContourAppliedMultiColumnState | null;
  combineBoardOpen: boolean;
  combineState: ContourCombineColumnsState;
  convertTypesConfig: ContourConvertTypesConfig;
  convertTypesSavedConfig: ContourConvertTypesConfig | null;
  convertTypesTitle: string | null;
  datasetName: string;
  duplicateBoardOpen: boolean;
  duplicateState: ContourDuplicateColumnState;
  expressionState: ContourExpressionState;
  filterConfig: ContourFilterConfig;
  findReplaceConfig: Parameters<typeof contourFindReplaceTable>[1];
  findReplaceResultTable: DatasetPreviewTable | null;
  findReplaceSaved: boolean;
  hasConvertTypesBoard: boolean;
  hasExpressionBoard: boolean;
  hasFilterBoard: boolean;
  hasFindReplaceBoard: boolean;
  hasJoinBoard: boolean;
  hasMultiColumnEditorBoard: boolean;
  hasUnionBoard: boolean;
  histogramColumnId: string | null;
  histogramFilterValue: Parameters<typeof contourHistogramHandoffTable>[2];
  inspectionExpressionBoardOpen: boolean;
  inspectionExpressionState: ContourExpressionState;
  isResultingSetPath: boolean;
  joinAppliedConfig: ContourJoinSaveConfig | null;
  joinAppliedDatasetName: string | null;
  joinAppliedIncomingColumns: string[];
  joinAppliedResultName: string | null;
  joinMode: ContourJoinMode;
  macroBoardOpen: boolean;
  macroState: ContourMacroState;
  obfuscateBoardOpen: boolean;
  obfuscateState: ContourObfuscateState;
  parameters: ContourParameter[];
  removeBoardOpen: boolean;
  removeDuplicatesBoardOpen: boolean;
  removeDuplicatesState: ContourRemoveDuplicatesState;
  removeState: ContourRemoveColumnsState;
  renameBoardOpen: boolean;
  renameState: ContourRenameColumnsState;
  reorderBoardOpen: boolean;
  reorderState: ContourReorderColumnsState;
  resultingSetPathName: string;
  sortBoardOpen: boolean;
  sortState: ContourSortRowsState;
  splitBoardOpen: boolean;
  splitState: ContourSplitColumnState;
  table: DatasetPreviewTable;
  tableDataTarget: ContourTableDataTarget;
  tableSizeLabel: string;
  ungroupBoardOpen: boolean;
  ungroupState: ContourUngroupRowsState;
  unionState: ContourUnionRowsState;
  unpivotBoardOpen: boolean;
  unpivotState: ContourUnpivotColumnsState;
};

export function useContourWorkspaceDerivedTables({
  appliedMultiColumnState,
  combineBoardOpen,
  combineState,
  convertTypesConfig,
  convertTypesSavedConfig,
  convertTypesTitle,
  datasetName,
  duplicateBoardOpen,
  duplicateState,
  expressionState,
  filterConfig,
  findReplaceConfig,
  findReplaceResultTable,
  findReplaceSaved,
  hasConvertTypesBoard,
  hasExpressionBoard,
  hasFilterBoard,
  hasFindReplaceBoard,
  hasJoinBoard,
  hasMultiColumnEditorBoard,
  hasUnionBoard,
  histogramColumnId,
  histogramFilterValue,
  inspectionExpressionBoardOpen,
  inspectionExpressionState,
  isResultingSetPath,
  joinAppliedConfig,
  joinAppliedDatasetName,
  joinAppliedIncomingColumns,
  joinAppliedResultName,
  joinMode,
  macroBoardOpen,
  macroState,
  obfuscateBoardOpen,
  obfuscateState,
  parameters,
  removeBoardOpen,
  removeDuplicatesBoardOpen,
  removeDuplicatesState,
  removeState,
  renameBoardOpen,
  renameState,
  reorderBoardOpen,
  reorderState,
  resultingSetPathName,
  sortBoardOpen,
  sortState,
  splitBoardOpen,
  splitState,
  table,
  tableDataTarget,
  tableSizeLabel,
  ungroupBoardOpen,
  ungroupState,
  unionState,
  unpivotBoardOpen,
  unpivotState
}: ContourWorkspaceDerivedTablesArgs) {
  const i18n = useI18n();
  const tableBoardDataTitle = i18n.t("contourAnalysis.untitledTableBoard");
  const multiColumnDataTitle = i18n.t("contourAnalysis.untitledMultiColumnEditorBoard");
  const findReplaceDataTitle = i18n.t("contourAnalysis.untitledFindReplaceBoard");
  const convertTypesDataTitle = convertTypesTitle ?? i18n.t("contourAnalysis.untitledConvertTypesBoard");
  const filterDataTitle = i18n.t("contourAnalysis.untitledFilterBoard");
  const multiColumnDataTable = useMemo(
    () => contourProjectedMultiColumnTable(table, appliedMultiColumnState),
    [appliedMultiColumnState, table]
  );
  const findReplacePreviewTable = useMemo(
    () => contourFindReplaceTable(multiColumnDataTable, findReplaceConfig),
    [findReplaceConfig, multiColumnDataTable]
  );
  const findReplaceDataTable = findReplaceSaved
    ? findReplacePreviewTable
    : findReplaceResultTable ?? findReplacePreviewTable;
  const convertTypesDataTable = useMemo(
    () => contourConvertTypesTable(findReplaceDataTable, convertTypesSavedConfig ?? convertTypesConfig),
    [convertTypesConfig, convertTypesSavedConfig, findReplaceDataTable]
  );
  const filterRuntime = useContourFilterRuntime(filterConfig.rules.some(rule=>Boolean(rule.valueSource)),table);
  const sourceFilterDataTable = useMemo(
    () => filterConfig.inputStage === "join" ? convertTypesDataTable : contourFilterTable(convertTypesDataTable, filterConfig, parameters,filterRuntime.values),
    [convertTypesDataTable, filterConfig, parameters,filterRuntime.values.currentUser,filterRuntime.values.now,filterRuntime.values.dayStart,filterRuntime.values.nextDayStart]
  );

  const activePathName = isResultingSetPath ? resultingSetPathName : datasetName;
  const activePathTable = filterConfig.inputStage === "join" ? convertTypesDataTable : isResultingSetPath ? sourceFilterDataTable : table;
  const incomingSource = useContourDatasetSource(joinAppliedConfig?.source ?? null);
  const joined = useMemo(() => {
    if (!joinAppliedDatasetName) return {table:activePathTable,error:null};
    const empty = {...activePathTable,rows:[],totalRows:0};
    if (!incomingSource.data) return {table:empty,error:incomingSource.error};
    if (!joinAppliedConfig) return {table:empty,error:null};
    try {
      return {table:contourDatasetJoin(activePathTable,incomingSource.data.table,{
        keys:joinAppliedConfig.matchConditions.map(k=>({left:k.currentColumn,right:k.incomingColumn})),
        columns:joinAppliedIncomingColumns.map(source=>({source,output:joinAppliedConfig.incomingPrefixEnabled ? joinAppliedConfig.incomingPrefix+source : source})),
        mode:joinMode==='intersection'?'inner':joinMode==='switchToDataset'?'right':joinMode==='fullJoin'?'full':'left',
        match:joinAppliedConfig.matchMode,deduplicateRight:joinAppliedConfig.removeDuplicateIncomingRows
      }),error:null};
    } catch(error) {return {table:empty,error:error instanceof Error?error.message:String(error)};}
  },[activePathTable,joinAppliedConfig,joinAppliedDatasetName,joinAppliedIncomingColumns,joinMode,incomingSource.data,incomingSource.error]);
  const joinDataTable = joined.table;
  const filterInputTable = filterConfig.inputStage === "join"
    ? hasJoinBoard ? joinDataTable : {...table,columns:[],rows:[],totalRows:0}
    : convertTypesDataTable;
  const filterDataTable = useMemo(()=>filterConfig.inputStage === "join"
    ? contourFilterTable(filterInputTable,filterConfig,parameters,filterRuntime.values) : sourceFilterDataTable,
    [filterInputTable,filterConfig,parameters,sourceFilterDataTable,filterRuntime.values.currentUser,filterRuntime.values.now,filterRuntime.values.dayStart,filterRuntime.values.nextDayStart]);
  const unionInputTable = hasFilterBoard && filterConfig.inputStage === "join" ? filterDataTable : hasJoinBoard ? joinDataTable : activePathTable;
  const unionDataTable = useMemo(
    () => contourUnionRowsTable(unionInputTable, unionState),
    [unionInputTable, unionState]
  );
  const unionDataTitle = unionState.resultName
    ?? (unionState.selectedDatasetName
      ? i18n.t("contourAnalysis.unionResultTitle", { source: activePathName, target: unionState.selectedDatasetName })
      : i18n.t(unionState.operationFamily === "setMath" ? "contourAnalysis.untitledSetMathBoard" : "contourAnalysis.untitledUnionBoard"));
  const unionDataTableSizeLabel = tableDimensionsLabel(unionDataTable, i18n.number, i18n.t);

  const expressionInputTable = hasUnionBoard && unionState.saved ? unionDataTable : unionInputTable;
  const expressionDataTable = useMemo(
    () => contourExpressionTable(expressionInputTable, expressionState, parameters),
    [expressionInputTable, expressionState, parameters]
  );
  const inspectionExpressionDataTable = useMemo(
    () => contourExpressionTable(expressionDataTable, inspectionExpressionState, parameters),
    [expressionDataTable, inspectionExpressionState, parameters]
  );
  const finalExpressionState = inspectionExpressionBoardOpen ? inspectionExpressionState : expressionState;
  const finalExpressionDataTable = inspectionExpressionBoardOpen ? inspectionExpressionDataTable : expressionDataTable;
  const combineInputTable = hasExpressionBoard ? finalExpressionDataTable : expressionInputTable;
  const combineDataTable = useMemo(
    () => contourCombineColumnsTable(combineInputTable, combineState),
    [combineInputTable, combineState]
  );
  const combineDataTitle = combineState.outputColumnId.trim()
    ? i18n.t("contourAnalysis.combineDataTitle", { column: combineState.outputColumnId.trim() })
    : i18n.t("contourAnalysis.catalog.combine");
  const combineDataTableSizeLabel = tableDimensionsLabel(combineDataTable, i18n.number, i18n.t);

  const duplicateInputTable = combineBoardOpen && combineState.saved ? combineDataTable : combineInputTable;
  const duplicateDataTable = useMemo(
    () => contourDuplicateColumnTable(duplicateInputTable, duplicateState),
    [duplicateInputTable, duplicateState]
  );
  const duplicateDataTitle = duplicateState.outputColumnId.trim()
    ? i18n.t("contourAnalysis.duplicateDataTitle", { column: duplicateState.outputColumnId.trim() })
    : i18n.t("contourAnalysis.catalog.duplicate");
  const duplicateDataTableSizeLabel = tableDimensionsLabel(duplicateDataTable, i18n.number, i18n.t);

  const splitInputTable = duplicateBoardOpen && duplicateState.saved ? duplicateDataTable : duplicateInputTable;
  const splitDataTable = useMemo(
    () => contourSplitColumnTable(splitInputTable, splitState),
    [splitInputTable, splitState]
  );
  const splitDataTitle = splitState.sourceColumnId.trim()
    ? i18n.t("contourAnalysis.splitDataTitle", { column: splitState.sourceColumnId.trim() })
    : i18n.t("contourAnalysis.catalog.split");
  const splitDataTableSizeLabel = tableDimensionsLabel(splitDataTable, i18n.number, i18n.t);

  const ungroupInputTable = splitBoardOpen && splitState.saved ? splitDataTable : splitInputTable;
  const ungroupDataTable = useMemo(
    () => contourUngroupRowsTable(ungroupInputTable, ungroupState),
    [ungroupInputTable, ungroupState]
  );
  const ungroupDataTitle = ungroupState.sourceColumnId.trim()
    ? i18n.t("contourAnalysis.ungroupDataTitle", { column: ungroupState.sourceColumnId.trim() })
    : i18n.t("contourAnalysis.catalog.ungroup");
  const ungroupDataTableSizeLabel = tableDimensionsLabel(ungroupDataTable, i18n.number, i18n.t);

  const removeInputTable = ungroupBoardOpen && ungroupState.saved ? ungroupDataTable : ungroupInputTable;
  const removeDataTable = useMemo(
    () => contourRemoveColumnsTable(removeInputTable, removeState),
    [removeInputTable, removeState]
  );
  const removeDataTitle = removeState.removedColumnIds.length
    ? i18n.t("contourAnalysis.removeDataTitle", { count: i18n.number(removeState.removedColumnIds.length) })
    : i18n.t("contourAnalysis.catalog.remove");
  const removeDataTableSizeLabel = tableDimensionsLabel(removeDataTable, i18n.number, i18n.t);

  const renameInputTable = removeBoardOpen && removeState.saved ? removeDataTable : removeInputTable;
  const renameDataTable = useMemo(
    () => contourRenameColumnsTable(renameInputTable, renameState),
    [renameInputTable, renameState]
  );
  const renameCount = Object.entries(renameState.renames)
    .filter(([columnId, nextId]) => nextId.trim() && nextId.trim() !== columnId)
    .length;
  const renameDataTitle = renameCount
    ? i18n.t("contourAnalysis.renameDataTitle", { count: i18n.number(renameCount) })
    : i18n.t("contourAnalysis.catalog.rename");
  const renameDataTableSizeLabel = tableDimensionsLabel(renameDataTable, i18n.number, i18n.t);

  const reorderInputTable = renameBoardOpen && renameState.saved ? renameDataTable : renameInputTable;
  const reorderDataTable = useMemo(
    () => contourReorderColumnsTable(reorderInputTable, reorderState),
    [reorderInputTable, reorderState]
  );
  const reorderDataTitle = i18n.t("contourAnalysis.reorderDataTitle");
  const reorderDataTableSizeLabel = tableDimensionsLabel(reorderDataTable, i18n.number, i18n.t);

  const obfuscateInputTable = reorderBoardOpen && reorderState.saved ? reorderDataTable : reorderInputTable;
  const obfuscateDataTable = useMemo(
    () => contourObfuscateTable(obfuscateInputTable, obfuscateState),
    [obfuscateInputTable, obfuscateState]
  );
  const obfuscateColumnLabel = obfuscateInputTable.columns.find((column) => column.id === obfuscateState.columnId)?.label
    ?? obfuscateState.columnId;
  const obfuscateDataTitle = obfuscateColumnLabel
    ? i18n.t("contourAnalysis.obfuscateDataTitle", { column: obfuscateColumnLabel })
    : i18n.t("contourAnalysis.catalog.obfuscate");
  const obfuscateDataTableSizeLabel = tableDimensionsLabel(obfuscateDataTable, i18n.number, i18n.t);

  const unpivotInputTable = obfuscateBoardOpen && obfuscateState.saved ? obfuscateDataTable : obfuscateInputTable;
  const unpivotDataTable = useMemo(
    () => contourUnpivotColumnsTable(unpivotInputTable, unpivotState),
    [unpivotInputTable, unpivotState]
  );
  const unpivotValueColumnCount = contourUnpivotValueColumns(unpivotInputTable, unpivotState).length;
  const unpivotDataTitle = i18n.t("contourAnalysis.unpivotDataTitle", { count: i18n.number(unpivotValueColumnCount) });
  const unpivotDataTableSizeLabel = tableDimensionsLabel(unpivotDataTable, i18n.number, i18n.t);

  const macroInputTable = unpivotBoardOpen && unpivotState.saved ? unpivotDataTable : unpivotInputTable;
  const macroDataTable = useMemo(
    () => contourMacroTable(macroInputTable, macroState),
    [macroInputTable, macroState]
  );
  const macroAddedColumnCount = contourMacroResultColumns(macroInputTable, macroState).length;
  const macroDataTitle = i18n.t("contourAnalysis.macroDataTitle", { count: i18n.number(macroAddedColumnCount) });
  const macroDataTableSizeLabel = tableDimensionsLabel(macroDataTable, i18n.number, i18n.t);
  const expressionDataTitle = finalExpressionState.columnName.trim()
    ? i18n.t("contourAnalysis.expressionDataTitle", { column: finalExpressionState.columnName.trim() })
    : i18n.t("contourAnalysis.catalog.expression");
  const expressionDataTableSizeLabel = tableDimensionsLabel(finalExpressionDataTable, i18n.number, i18n.t);

  const joinDataTitle = joinAppliedResultName
    ?? (joinAppliedDatasetName
      ? i18n.t("contourAnalysis.joinResultTitle", { source: activePathName, target: joinAppliedDatasetName })
      : i18n.t("contourAnalysis.untitledJoinBoard"));
  const joinState: ContourJoinState | null = joinAppliedDatasetName && joinAppliedConfig
    ? {
      source: joinAppliedConfig.source,
      selectedDatasetName: joinAppliedDatasetName,
      mode: joinMode,
      incomingColumns: joinAppliedIncomingColumns,
      matchMode: joinAppliedConfig.matchMode,
      matchConditions: joinAppliedConfig.matchConditions,
      incomingPrefixEnabled: joinAppliedConfig.incomingPrefixEnabled,
      incomingPrefix: joinAppliedConfig.incomingPrefix,
      removeDuplicateIncomingRows: joinAppliedConfig.removeDuplicateIncomingRows,
      resultName: joinAppliedResultName
    }
    : null;
  const joinDataTableSizeLabel = tableDimensionsLabel(joinDataTable, i18n.number, i18n.t);
  const activePathTableSizeLabel = isResultingSetPath
    ? tableDimensionsLabel(activePathTable, i18n.number, i18n.t)
    : tableSizeLabel;

  const sourceBoardDataTitle = i18n.t("contourAnalysis.untitledStartingBoardBoard");
  const titlesByTarget: Partial<Record<ContourTableDataTarget, string>> = {
    source: sourceBoardDataTitle,
    findReplace: findReplaceDataTitle,
    convertTypes: convertTypesDataTitle,
    filter: filterDataTitle,
    join: joinDataTitle,
    union: unionDataTitle,
    expression: expressionDataTitle,
    combine: combineDataTitle,
    duplicate: duplicateDataTitle,
    split: splitDataTitle,
    ungroup: ungroupDataTitle,
    remove: removeDataTitle,
    rename: renameDataTitle,
    reorder: reorderDataTitle,
    obfuscate: obfuscateDataTitle,
    unpivot: unpivotDataTitle,
    macro: macroDataTitle,
    multiColumn: multiColumnDataTitle,
    table: tableBoardDataTitle
  };
  const activeDataTitle = titlesByTarget[tableDataTarget] ?? tableBoardDataTitle;

  const latestEditColumnsResult = firstSavedResult([
    [macroBoardOpen && macroState.saved, macroDataTable, macroDataTitle],
    [unpivotBoardOpen && unpivotState.saved, unpivotDataTable, unpivotDataTitle],
    [obfuscateBoardOpen && obfuscateState.saved, obfuscateDataTable, obfuscateDataTitle],
    [reorderBoardOpen && reorderState.saved, reorderDataTable, reorderDataTitle],
    [renameBoardOpen && renameState.saved, renameDataTable, renameDataTitle],
    [removeBoardOpen && removeState.saved, removeDataTable, removeDataTitle],
    [ungroupBoardOpen && ungroupState.saved, ungroupDataTable, ungroupDataTitle],
    [splitBoardOpen && splitState.saved, splitDataTable, splitDataTitle],
    [duplicateBoardOpen && duplicateState.saved, duplicateDataTable, duplicateDataTitle],
    [combineBoardOpen && combineState.saved, combineDataTable, combineDataTitle]
  ]);
  const latestEditColumnsTable = latestEditColumnsResult?.table ?? null;
  const latestEditColumnsTitle = latestEditColumnsResult?.title ?? null;
  const pipelineHandoffTable = hasFilterBoard
    ? filterDataTable
    : hasConvertTypesBoard
      ? convertTypesDataTable
      : hasFindReplaceBoard
        ? findReplaceDataTable
        : hasMultiColumnEditorBoard
          ? multiColumnDataTable
          : latestEditColumnsTable ?? (hasExpressionBoard ? finalExpressionDataTable : hasUnionBoard ? unionDataTable : table);
  const sortInputTitle = latestEditColumnsTitle ?? (hasFilterBoard
    ? filterDataTitle
    : hasConvertTypesBoard
      ? convertTypesDataTitle
      : hasFindReplaceBoard
        ? findReplaceDataTitle
        : hasMultiColumnEditorBoard
          ? multiColumnDataTitle
          : hasUnionBoard
            ? unionDataTitle
            : activeDataTitle);
  const sortInputTable = latestEditColumnsTable ?? pipelineHandoffTable;
  const sortDataTable = useMemo(
    () => contourSortRowsTable(sortInputTable, sortState),
    [sortInputTable, sortState]
  );
  const sortColumnLabel = sortInputTable.columns.find((column) => column.id === sortState.columnId)?.label
    ?? sortState.columnId;
  const sortDataTitle = sortColumnLabel
    ? i18n.t("contourAnalysis.sortDataTitle", { column: sortColumnLabel })
    : i18n.t("contourAnalysis.catalog.sort");
  const sortDataTableSizeLabel = tableDimensionsLabel(sortDataTable, i18n.number, i18n.t);
  const removeDuplicatesInputTable = sortBoardOpen && sortState.saved ? sortDataTable : sortInputTable;
  const removeDuplicatesInputTitle = sortBoardOpen && sortState.saved ? sortDataTitle : sortInputTitle;
  const removeDuplicatesDataTable = useMemo(
    () => contourRemoveDuplicatesTable(removeDuplicatesInputTable, removeDuplicatesState),
    [removeDuplicatesInputTable, removeDuplicatesState]
  );
  const removeDuplicatesRemovedCount = contourRemoveDuplicatesRemovedCount(removeDuplicatesInputTable, removeDuplicatesState);
  const removeDuplicatesDataTitle = i18n.t("contourAnalysis.removeDuplicatesDataTitle", {
    count: i18n.number(removeDuplicatesRemovedCount)
  });
  const removeDuplicatesDataTableSizeLabel = tableDimensionsLabel(removeDuplicatesDataTable, i18n.number, i18n.t);
  const analysisResultTable = removeDuplicatesBoardOpen && removeDuplicatesState.saved
    ? removeDuplicatesDataTable
    : sortBoardOpen && sortState.saved
      ? sortDataTable
      : latestEditColumnsTable ?? pipelineHandoffTable;
  const analysisResultTitle = removeDuplicatesBoardOpen && removeDuplicatesState.saved
    ? removeDuplicatesDataTitle
    : sortBoardOpen && sortState.saved
      ? sortDataTitle
      : sortInputTitle;
  const histogramHandoffTable = useMemo(
    () => contourHistogramHandoffTable(analysisResultTable, histogramColumnId, histogramFilterValue),
    [analysisResultTable, histogramColumnId, histogramFilterValue]
  );
  const boardPickerTable = isResultingSetPath ? activePathTable : histogramHandoffTable;
  const previewColumns = useMemo(() => contourSuggestedPreviewColumns(boardPickerTable), [boardPickerTable]);
  const pipelineHandoffTitle = hasFilterBoard
    ? filterDataTitle
    : hasConvertTypesBoard
      ? convertTypesDataTitle
      : hasFindReplaceBoard
        ? findReplaceDataTitle
        : hasMultiColumnEditorBoard
          ? multiColumnDataTitle
          : latestEditColumnsTitle ?? (hasUnionBoard ? unionDataTitle : activeDataTitle);

  return {
    activeDataTitle,
    activePathName,
    activePathTable,
    activePathTableSizeLabel,
    analysisResultTable,
    analysisResultTitle,
    boardPickerTable,
    combineDataTable,
    combineDataTableSizeLabel,
    combineDataTitle,
    combineInputTable,
    convertTypesDataTable,
    convertTypesDataTitle,
    duplicateDataTable,
    duplicateDataTableSizeLabel,
    duplicateDataTitle,
    duplicateInputTable,
    exportInputTable: analysisResultTable,
    exportInputTitle: analysisResultTitle,
    expressionDataTable,
    expressionDataTableSizeLabel,
    expressionDataTitle,
    expressionInputTable,
    filterDataTable,
    filterInputTable,
    filterDataTitle,
    finalExpressionDataTable,
    findReplaceDataTable,
    findReplaceDataTitle,
    histogramHandoffTable,
    joinDataTable,
    joinSourceError: joined.error,
    joinSourceLoading: incomingSource.loading,
    filterRuntimeError: filterRuntime.error,
    refreshJoinSource: incomingSource.refresh,
    joinDataTableSizeLabel,
    joinDataTitle,
    joinState,
    latestEditColumnsTable,
    latestEditColumnsTitle,
    macroDataTable,
    macroDataTableSizeLabel,
    macroDataTitle,
    macroInputTable,
    multiColumnDataTable,
    multiColumnDataTitle,
    obfuscateColumnLabel,
    obfuscateDataTable,
    obfuscateDataTableSizeLabel,
    obfuscateDataTitle,
    obfuscateInputTable,
    pipelineHandoffTable,
    pipelineHandoffTitle,
    previewColumns,
    removeDataTable,
    removeDataTableSizeLabel,
    removeDataTitle,
    removeDuplicatesDataTable,
    removeDuplicatesDataTableSizeLabel,
    removeDuplicatesDataTitle,
    removeDuplicatesInputTable,
    removeDuplicatesInputTitle,
    removeDuplicatesRemovedCount,
    removeInputTable,
    renameCount,
    renameDataTable,
    renameDataTableSizeLabel,
    renameDataTitle,
    renameInputTable,
    reorderDataTable,
    reorderDataTableSizeLabel,
    reorderDataTitle,
    reorderInputTable,
    sortColumnLabel,
    sortDataTable,
    sortDataTableSizeLabel,
    sortDataTitle,
    sortInputTable,
    sourceBoardDataTitle,
    splitDataTable,
    splitDataTableSizeLabel,
    splitDataTitle,
    splitInputTable,
    tableBoardDataTitle,
    ungroupDataTable,
    ungroupDataTableSizeLabel,
    ungroupDataTitle,
    ungroupInputTable,
    unionDataTable,
    unionDataTableSizeLabel,
    unionDataTitle,
    unionInputTable,
    unpivotDataTable,
    unpivotDataTableSizeLabel,
    unpivotDataTitle,
    unpivotInputTable,
    unpivotValueColumnCount
  };
}

type NumberFormatter = (value: number) => string;
type Translator = (key: "contourAnalysis.rowsColumnsSize", values: { rows: string; columns: string }) => string;

function tableDimensionsLabel(table: DatasetPreviewTable, number: NumberFormatter, t: Translator): string {
  return t("contourAnalysis.rowsColumnsSize", {
    rows: number(table.totalRows || table.rows.length),
    columns: number(table.columns.length)
  });
}

function firstSavedResult(
  candidates: Array<readonly [boolean, DatasetPreviewTable, string]>
): { table: DatasetPreviewTable; title: string } | null {
  const candidate = candidates.find(([saved]) => saved);
  return candidate ? { table: candidate[1], title: candidate[2] } : null;
}
