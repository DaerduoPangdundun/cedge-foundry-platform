import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  contourAnalysisTitle,
  contourBoardStateFromMetadata,
  type ContourAnalysisBoardState,
  type ContourAnalysisRequest,
  type ContourSuggestedBoardId,
  type ContourVisualizeBoardId
} from "../ContourAnalysisModel";
import { metadataString } from "../AnalysisViewModel";
import {
  DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
  metadataAppliedMultiColumnState,
  metadataCombineState,
  metadataConvertTypesConfig,
  metadataDuplicateState,
  metadataExportState,
  metadataExpressionState,
  metadataFilterConfig,
  metadataFilterSaved,
  metadataFindReplaceConfig,
  metadataFindReplaceResultSaved,
  metadataJoinState,
  metadataMacroState,
  metadataObfuscateState,
  metadataRemoveState,
  metadataRemoveDuplicatesState,
  metadataRenameState,
  metadataReorderState,
  metadataSortState,
  metadataSplitState,
  metadataTextState,
  metadataUngroupState,
  metadataUnpivotState,
  metadataUnionState,
  type ContourAppliedMultiColumnState,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFindReplaceConfig,
  type ContourJoinState
} from "../ContourAnalysisWorkspaceModel";
import type { ContourJoinSaveConfig } from "../components/ContourJoinPanels";
import type { ContourJoinMode } from "./useContourJoinDatasetController";
import { contourFindReplaceTable } from "../ContourAnalysisWorkspaceModel";
import {
  contourDefaultCombineColumnsState,
  type ContourCombineColumnsState
} from "../models/ContourCombineColumnsModel";
import {
  contourDefaultDuplicateColumnState,
  type ContourDuplicateColumnState
} from "../models/ContourDuplicateColumnModel";
import {
  contourDefaultExportState,
  type ContourExportState
} from "../models/ContourExportModel";
import {
  DEFAULT_CONTOUR_EXPRESSION_STATE,
  DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE,
  type ContourExpressionState
} from "../models/ContourExpressionModel";
import {
  contourDefaultObfuscateState,
  type ContourObfuscateState
} from "../models/ContourObfuscateModel";
import {
  contourDefaultMacroState,
  type ContourMacroState
} from "../models/ContourMacroModel";
import {
  contourDefaultRemoveColumnsState,
  type ContourRemoveColumnsState
} from "../models/ContourRemoveColumnsModel";
import {
  contourDefaultRenameColumnsState,
  type ContourRenameColumnsState
} from "../models/ContourRenameColumnsModel";
import {
  contourDefaultReorderColumnsState,
  type ContourReorderColumnsState
} from "../models/ContourReorderColumnsModel";
import {
  contourDefaultRemoveDuplicatesState,
  type ContourRemoveDuplicatesState
} from "../models/ContourRemoveDuplicatesModel";
import {
  contourDefaultSortRowsState,
  type ContourSortRowsState
} from "../models/ContourSortRowsModel";
import {
  contourDefaultUnpivotColumnsState,
  type ContourUnpivotColumnsState
} from "../models/ContourUnpivotColumnsModel";
import {
  contourDefaultSplitColumnState,
  type ContourSplitColumnState
} from "../models/ContourSplitColumnModel";
import {
  contourDefaultUngroupRowsState,
  type ContourUngroupRowsState
} from "../models/ContourUngroupRowsModel";
import {
  contourDefaultTextState,
  type ContourTextState
} from "../models/ContourTextModel";
import {
  contourDefaultUnionRowsState,
  type ContourUnionRowsState
} from "../models/ContourUnionRowsModel";
import type { ContourTableBoardPhase } from "../components/ContourTableBoards";
import type { ContourTableDataTarget } from "./useContourWorkspaceDataPanelController";

export function useContourWorkspaceRestoreController({
  analysisResourceRef,
  analysisRevisionRef,
  basePreviewTable,
  cancelPendingSaveDialogRequests,
  clearCalculationComputeTimer,
  clearFindReplaceSaveTimer,
  clearMultiColumnApplyTimer,
  clearTableBoardPhaseTimers,
  request,
  resetBoardInsert,
  resetBoardPickers,
  resetCalculationState,
  resetHistogramBoardForState,
  resetJoinState,
  resetPathController,
  resetSaveDialog,
  resetTableData,
  showTableData,
  resource,
  restoreMultiColumnEditorState,
  setActiveBoardInstance,
  setAnalysisResource,
  setAnalysisStartedAt,
  setAutosaving,
  setCombineBoardOpen,
  setCombineState,
  setDuplicateBoardOpen,
  setDuplicateState,
  setSplitBoardOpen,
  setSplitState,
  setUngroupBoardOpen,
  setUngroupState,
  setRemoveBoardOpen,
  setRemoveState,
  setRenameBoardOpen,
  setRenameState,
  setReorderBoardOpen,
  setReorderState,
  setRemoveDuplicatesBoardOpen,
  setRemoveDuplicatesState,
  setObfuscateBoardOpen,
  setObfuscateState,
  setUnpivotBoardOpen,
  setUnpivotState,
  setMacroBoardOpen,
  setMacroState,
  setSortBoardOpen,
  setSortState,
  setJoinAppliedDatasetName,
  setJoinAppliedIncomingColumns,
  setJoinAppliedConfig,
  setJoinAppliedResultName,
  setJoinBoardOpen,
  setJoinMode,
  setJoinSelectedDatasetName,
  setJoinSelectedSource,
  setUnionBoardOpen,
  setUnionState,
  setTextBoardOpen,
  setTextState,
  setExportBoardOpen,
  setExportState,
  setExpressionBoardOpen,
  setExpressionState,
  setInspectionExpressionBoardOpen,
  setInspectionExpressionState,
  setConvertTypesBoardOpen,
  setConvertTypesColumnMenuOpen,
  setConvertTypesConfig,
  setConvertTypesSavedConfig,
  setConvertTypesTitle,
  setEditMode,
  setEditModeMenuOpen,
  setFilterBoardOpen,
  setFilterColumnMenuOpen,
  setFilterConfig,
  setFilterOperatorMenuOpen,
  setFilterSaved,
  setFilterSavedConfig,
  setFindReplaceBoardOpen,
  setFindReplaceColumnMenuOpen,
  setFindReplaceConfig,
  setFindReplaceResultTable,
  setFindReplaceSaved,
  setFindReplaceSavedConfig,
  setFindReplaceSavePending,
  setTableBoardPhase
}: {
  analysisResourceRef: MutableRefObject<PlatformProjectResourceRecord | null>;
  analysisRevisionRef: MutableRefObject<number>;
  basePreviewTable: DatasetPreviewTable;
  cancelPendingSaveDialogRequests: () => void;
  clearCalculationComputeTimer: () => void;
  clearFindReplaceSaveTimer: () => void;
  clearMultiColumnApplyTimer: () => void;
  clearTableBoardPhaseTimers: () => void;
  request: ContourAnalysisRequest;
  resetBoardInsert: () => void;
  resetBoardPickers: (state: {
    activeSuggestedBoard: ContourSuggestedBoardId;
    activeVisualizeBoard: ContourVisualizeBoardId;
  }) => void;
  resetCalculationState: (nextBoardState: ContourAnalysisBoardState) => void;
  resetHistogramBoardForState: (boardState: ContourAnalysisBoardState, nextTable: DatasetPreviewTable) => void;
  resetJoinState: () => void;
  resetPathController: () => void;
  resetSaveDialog: (nextName: string) => void;
  resetTableData: (target?: ContourTableDataTarget) => void;
  showTableData: (target?: ContourTableDataTarget, loadingDurationMs?: number) => void;
  resource: PlatformProjectResourceRecord;
  restoreMultiColumnEditorState: (nextState: ContourAppliedMultiColumnState | null) => void;
  setActiveBoardInstance: Dispatch<SetStateAction<ContourSuggestedBoardId | null>>;
  setAnalysisResource: Dispatch<SetStateAction<PlatformProjectResourceRecord | null>>;
  setAnalysisStartedAt: Dispatch<SetStateAction<string>>;
  setAutosaving: Dispatch<SetStateAction<boolean>>;
  setCombineBoardOpen: Dispatch<SetStateAction<boolean>>;
  setCombineState: Dispatch<SetStateAction<ContourCombineColumnsState>>;
  setDuplicateBoardOpen: Dispatch<SetStateAction<boolean>>;
  setDuplicateState: Dispatch<SetStateAction<ContourDuplicateColumnState>>;
  setSplitBoardOpen: Dispatch<SetStateAction<boolean>>;
  setSplitState: Dispatch<SetStateAction<ContourSplitColumnState>>;
  setUngroupBoardOpen: Dispatch<SetStateAction<boolean>>;
  setUngroupState: Dispatch<SetStateAction<ContourUngroupRowsState>>;
  setRemoveBoardOpen: Dispatch<SetStateAction<boolean>>;
  setRemoveState: Dispatch<SetStateAction<ContourRemoveColumnsState>>;
  setRenameBoardOpen: Dispatch<SetStateAction<boolean>>;
  setRenameState: Dispatch<SetStateAction<ContourRenameColumnsState>>;
  setReorderBoardOpen: Dispatch<SetStateAction<boolean>>;
  setReorderState: Dispatch<SetStateAction<ContourReorderColumnsState>>;
  setRemoveDuplicatesBoardOpen: Dispatch<SetStateAction<boolean>>;
  setRemoveDuplicatesState: Dispatch<SetStateAction<ContourRemoveDuplicatesState>>;
  setObfuscateBoardOpen: Dispatch<SetStateAction<boolean>>;
  setObfuscateState: Dispatch<SetStateAction<ContourObfuscateState>>;
  setUnpivotBoardOpen: Dispatch<SetStateAction<boolean>>;
  setUnpivotState: Dispatch<SetStateAction<ContourUnpivotColumnsState>>;
  setMacroBoardOpen: Dispatch<SetStateAction<boolean>>;
  setMacroState: Dispatch<SetStateAction<ContourMacroState>>;
  setSortBoardOpen: Dispatch<SetStateAction<boolean>>;
  setSortState: Dispatch<SetStateAction<ContourSortRowsState>>;
  setJoinAppliedDatasetName: Dispatch<SetStateAction<string | null>>;
  setJoinAppliedIncomingColumns: Dispatch<SetStateAction<string[]>>;
  setJoinAppliedConfig: Dispatch<SetStateAction<ContourJoinSaveConfig | null>>;
  setJoinAppliedResultName: Dispatch<SetStateAction<string | null>>;
  setJoinBoardOpen: Dispatch<SetStateAction<boolean>>;
  setJoinMode: Dispatch<SetStateAction<ContourJoinMode>>;
  setJoinSelectedDatasetName: Dispatch<SetStateAction<string | null>>;
  setJoinSelectedSource: Dispatch<SetStateAction<import("../services/contourDatasetSource").ContourDatasetSource | null>>;
  setUnionBoardOpen: Dispatch<SetStateAction<boolean>>;
  setUnionState: Dispatch<SetStateAction<ContourUnionRowsState>>;
  setTextBoardOpen: Dispatch<SetStateAction<boolean>>;
  setTextState: Dispatch<SetStateAction<ContourTextState>>;
  setExportBoardOpen: Dispatch<SetStateAction<boolean>>;
  setExportState: Dispatch<SetStateAction<ContourExportState>>;
  setExpressionBoardOpen: Dispatch<SetStateAction<boolean>>;
  setExpressionState: Dispatch<SetStateAction<ContourExpressionState>>;
  setInspectionExpressionBoardOpen: Dispatch<SetStateAction<boolean>>;
  setInspectionExpressionState: Dispatch<SetStateAction<ContourExpressionState>>;
  setConvertTypesBoardOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesConfig: Dispatch<SetStateAction<ContourConvertTypesConfig>>;
  setConvertTypesSavedConfig: Dispatch<SetStateAction<ContourConvertTypesConfig | null>>;
  setConvertTypesTitle: Dispatch<SetStateAction<string | null>>;
  setEditMode: Dispatch<SetStateAction<"editing" | "viewing">>;
  setEditModeMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterBoardOpen: Dispatch<SetStateAction<boolean>>;
  setFilterColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterConfig: Dispatch<SetStateAction<ContourFilterConfig>>;
  setFilterOperatorMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterSaved: Dispatch<SetStateAction<boolean>>;
  setFilterSavedConfig: Dispatch<SetStateAction<ContourFilterConfig | null>>;
  setFindReplaceBoardOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceConfig: Dispatch<SetStateAction<ContourFindReplaceConfig>>;
  setFindReplaceResultTable: Dispatch<SetStateAction<DatasetPreviewTable | null>>;
  setFindReplaceSaved: Dispatch<SetStateAction<boolean>>;
  setFindReplaceSavedConfig: Dispatch<SetStateAction<ContourFindReplaceConfig | null>>;
  setFindReplaceSavePending: Dispatch<SetStateAction<boolean>>;
  setTableBoardPhase: Dispatch<SetStateAction<ContourTableBoardPhase>>;
}) {
  useEffect(() => {
    analysisRevisionRef.current += 1;
    const nextStartedAt = request.requestedAt
      ?? metadataString(request.analysisResource?.metadata, "requestedAt")
      ?? new Date().toISOString();
    const nextBoardState = contourBoardStateFromMetadata(request.analysisResource?.metadata);
    const nextAppliedMultiColumnState = metadataAppliedMultiColumnState(request.analysisResource?.metadata);
    const nextFilterConfig = metadataFilterConfig(request.analysisResource?.metadata);
    const nextFilterSaved = metadataFilterSaved(request.analysisResource?.metadata, nextFilterConfig);
    const nextFindReplaceConfig = metadataFindReplaceConfig(request.analysisResource?.metadata);
    const nextFindReplaceResultSaved = metadataFindReplaceResultSaved(request.analysisResource?.metadata, nextFindReplaceConfig);
    const nextConvertTypesConfig = metadataConvertTypesConfig(request.analysisResource?.metadata, "convertTypesConfig")
      ?? { ...DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG };
    const nextConvertTypesSavedConfig = metadataConvertTypesConfig(request.analysisResource?.metadata, "convertTypesSavedConfig");
    const nextConvertTypesTitle = metadataString(request.analysisResource?.metadata, "convertTypesTitle");
    const nextCombineState = metadataCombineState(
      request.analysisResource?.metadata,
      contourDefaultCombineColumnsState(basePreviewTable)
    );
    const nextDuplicateState = metadataDuplicateState(
      request.analysisResource?.metadata,
      contourDefaultDuplicateColumnState(basePreviewTable)
    );
    const nextSplitState = metadataSplitState(
      request.analysisResource?.metadata,
      contourDefaultSplitColumnState(basePreviewTable)
    );
    const nextUngroupState = metadataUngroupState(
      request.analysisResource?.metadata,
      contourDefaultUngroupRowsState(basePreviewTable)
    );
    const nextRemoveState = metadataRemoveState(
      request.analysisResource?.metadata,
      contourDefaultRemoveColumnsState(basePreviewTable)
    );
    const nextRenameState = metadataRenameState(
      request.analysisResource?.metadata,
      contourDefaultRenameColumnsState(basePreviewTable)
    );
    const nextReorderState = metadataReorderState(
      request.analysisResource?.metadata,
      contourDefaultReorderColumnsState(basePreviewTable),
      basePreviewTable
    );
    const nextRemoveDuplicatesState = metadataRemoveDuplicatesState(
      request.analysisResource?.metadata,
      contourDefaultRemoveDuplicatesState(basePreviewTable),
      basePreviewTable
    );
    const nextObfuscateState = metadataObfuscateState(
      request.analysisResource?.metadata,
      contourDefaultObfuscateState(basePreviewTable)
    );
    const nextUnpivotState = metadataUnpivotState(
      request.analysisResource?.metadata,
      contourDefaultUnpivotColumnsState(basePreviewTable),
      basePreviewTable
    );
    const nextMacroState = metadataMacroState(
      request.analysisResource?.metadata,
      contourDefaultMacroState()
    );
    const nextSortState = metadataSortState(
      request.analysisResource?.metadata,
      contourDefaultSortRowsState(basePreviewTable),
      basePreviewTable
    );
    const nextJoinState = metadataJoinState(request.analysisResource?.metadata);
    const nextUnionState = metadataUnionState(request.analysisResource?.metadata, contourDefaultUnionRowsState());
    const nextTextState = metadataTextState(request.analysisResource?.metadata, contourDefaultTextState());
    const nextExportState = metadataExportState(
      request.analysisResource?.metadata,
      contourDefaultExportState(metadataString(request.analysisResource?.metadata, "sourceDatasetDisplayName") ?? resource.name)
    );
    const nextExpressionState = metadataExpressionState(
      request.analysisResource?.metadata,
      "expressionState",
      { ...DEFAULT_CONTOUR_EXPRESSION_STATE }
    );
    const nextInspectionExpressionState = metadataExpressionState(
      request.analysisResource?.metadata,
      "inspectionExpressionState",
      { ...DEFAULT_CONTOUR_INSPECTION_EXPRESSION_STATE }
    );
    setAnalysisStartedAt(nextStartedAt);
    setAnalysisResource(request.analysisResource ?? null);
    analysisResourceRef.current = request.analysisResource ?? null;
    resetSaveDialog(request.analysisResource?.name ?? contourAnalysisTitle(nextStartedAt));
    setAutosaving(false);
    setEditMode("editing");
    setEditModeMenuOpen(false);
    resetPathController();
    resetBoardPickers({
      activeSuggestedBoard: nextBoardState.activeSuggestedBoard,
      activeVisualizeBoard: nextBoardState.activeVisualizeBoard
    });
    setActiveBoardInstance(nextBoardState.activeBoardInstance);
    restoreMultiColumnEditorState(nextAppliedMultiColumnState);
    setFilterBoardOpen(Boolean(nextBoardState.filterBoardOpen));
    setFilterColumnMenuOpen(false);
    setFilterOperatorMenuOpen(false);
    setFilterConfig({
      ...nextFilterConfig,
      rules: nextFilterConfig.rules.map((rule) => ({ ...rule }))
    });
    setFilterSaved(nextFilterSaved);
    setFilterSavedConfig(nextFilterSaved
      ? {
        ...nextFilterConfig,
        rules: nextFilterConfig.rules.map((rule) => ({ ...rule }))
      }
      : null);
    setFindReplaceBoardOpen(Boolean(nextBoardState.findReplaceBoardOpen));
    setFindReplaceColumnMenuOpen(false);
    setFindReplaceConfig({ ...nextFindReplaceConfig });
    setFindReplaceResultTable(nextFindReplaceResultSaved ? contourFindReplaceTable(basePreviewTable, nextFindReplaceConfig) : null);
    setFindReplaceSaved(nextFindReplaceResultSaved);
    setFindReplaceSavedConfig(nextFindReplaceResultSaved ? { ...nextFindReplaceConfig } : null);
    setFindReplaceSavePending(false);
    setConvertTypesBoardOpen(Boolean(nextBoardState.convertTypesBoardOpen));
    setConvertTypesColumnMenuOpen(false);
    setConvertTypesConfig({ rules: nextConvertTypesConfig.rules.map((rule) => ({ ...rule })) });
    setConvertTypesSavedConfig(nextConvertTypesSavedConfig
      ? { rules: nextConvertTypesSavedConfig.rules.map((rule) => ({ ...rule })) }
      : null);
    setConvertTypesTitle(nextConvertTypesTitle);
    setCombineBoardOpen(Boolean(nextBoardState.combineBoardOpen));
    setCombineState(nextCombineState);
    setDuplicateBoardOpen(Boolean(nextBoardState.duplicateBoardOpen));
    setDuplicateState(nextDuplicateState);
    setSplitBoardOpen(Boolean(nextBoardState.splitBoardOpen));
    setSplitState(nextSplitState);
    setUngroupBoardOpen(Boolean(nextBoardState.ungroupBoardOpen));
    setUngroupState(nextUngroupState);
    setRemoveBoardOpen(Boolean(nextBoardState.removeBoardOpen));
    setRemoveState(nextRemoveState);
    setRenameBoardOpen(Boolean(nextBoardState.renameBoardOpen));
    setRenameState(nextRenameState);
    setReorderBoardOpen(Boolean(nextBoardState.reorderBoardOpen));
    setReorderState(nextReorderState);
    setRemoveDuplicatesBoardOpen(Boolean(nextBoardState.removeDuplicatesBoardOpen));
    setRemoveDuplicatesState(nextRemoveDuplicatesState);
    setObfuscateBoardOpen(Boolean(nextBoardState.obfuscateBoardOpen));
    setObfuscateState(nextObfuscateState);
    setUnpivotBoardOpen(Boolean(nextBoardState.unpivotBoardOpen));
    setUnpivotState(nextUnpivotState);
    setMacroBoardOpen(Boolean(nextBoardState.macroBoardOpen));
    setMacroState(nextMacroState);
    setSortBoardOpen(Boolean(nextBoardState.sortBoardOpen));
    setSortState(nextSortState);
    resetJoinState();
    setJoinBoardOpen(Boolean(nextBoardState.joinBoardOpen));
    setJoinSelectedDatasetName(nextJoinState?.selectedDatasetName ?? null);
    setJoinSelectedSource(nextJoinState?.source ?? null);
    setJoinMode(nextJoinState?.mode ?? "addColumns");
    setJoinAppliedDatasetName(nextJoinState?.selectedDatasetName ?? null);
    setJoinAppliedIncomingColumns(nextJoinState?.incomingColumns ?? []);
    setJoinAppliedConfig(nextJoinState ? joinConfigFromState(nextJoinState) : null);
    setJoinAppliedResultName(nextJoinState?.resultName ?? null);
    setUnionBoardOpen(Boolean(nextBoardState.unionBoardOpen));
    setUnionState(nextUnionState);
    setTextBoardOpen(Boolean(nextBoardState.textBoardOpen));
    setTextState(nextTextState);
    setExportBoardOpen(Boolean(nextBoardState.exportBoardOpen));
    setExportState(nextExportState);
    setExpressionBoardOpen(Boolean(nextBoardState.expressionBoardOpen));
    setExpressionState(nextExpressionState);
    setInspectionExpressionBoardOpen(Boolean(nextBoardState.inspectionExpressionBoardOpen));
    setInspectionExpressionState(nextInspectionExpressionState);
    resetBoardInsert();
    setTableBoardPhase("ready");
    resetCalculationState(nextBoardState);
    resetHistogramBoardForState(nextBoardState, basePreviewTable);
    const shouldRestoreJoinData = Boolean(nextBoardState.joinBoardOpen && nextJoinState);
    const shouldRestorePostJoinFilter = Boolean(
      shouldRestoreJoinData && nextBoardState.filterBoardOpen && nextFilterSaved && nextFilterConfig.inputStage === "join"
    );
    const restoredDataTarget = shouldRestorePostJoinFilter ? "filter" : shouldRestoreJoinData ? "join" : "table";
    resetTableData(restoredDataTarget);
    if (shouldRestoreJoinData) {
      showTableData(restoredDataTarget, 160);
    }
    cancelPendingSaveDialogRequests();
    clearTableBoardPhaseTimers();
    clearCalculationComputeTimer();
    clearMultiColumnApplyTimer();
    clearFindReplaceSaveTimer();
  }, [
    basePreviewTable,
    request.analysisResource?.resourceId,
    request.analysisResource?.updatedAt,
    request.analysisResource?.metadata,
    request.requestedAt,
    resource.projectId,
    resource.resourceId
  ]);
}

function joinConfigFromState(state: ContourJoinState): ContourJoinSaveConfig {
  return {
    source: state.source,
    incomingColumns: state.incomingColumns,
    matchMode: state.matchMode,
    matchConditions: state.matchConditions,
    incomingPrefixEnabled: state.incomingPrefixEnabled,
    incomingPrefix: state.incomingPrefix,
    removeDuplicateIncomingRows: state.removeDuplicateIncomingRows
  };
}
