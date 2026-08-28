import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type {
  PlatformProjectResourceRecord,
  SectionId,
  Selection
} from "../../../shared/types";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourAnalysisTitle,
  type ContourSuggestedBoardId,
  type ContourVisualizeBoardId
} from "../ContourAnalysisModel";
import {
  DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
  DEFAULT_CONTOUR_FILTER_CONFIG,
  DEFAULT_CONTOUR_FIND_REPLACE_CONFIG,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFindReplaceConfig
} from "../ContourAnalysisWorkspaceModel";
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

export function useContourWorkspaceLifecycleController({
  analysisResourceRef,
  analysisRevisionRef,
  canEdit,
  clearFindReplaceSaveTimer,
  clearHistogramTimers,
  clearTableBoardPhaseTimers,
  hideTableData,
  i18n,
  onNavigate,
  onOpenHome,
  onSelect,
  resetBoardInsert,
  resetBoardPickers,
  resetCalculationForNewPath,
  resetHistogramBoard,
  resetJoinState,
  resetMultiColumnEditorState,
  resetPathController,
  resetTableData,
  resource,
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
  setUnionBoardOpen,
  setUnionState,
  setTextBoardOpen,
  setTextState,
  setExportBoardOpen,
  setExportState,
  setConvertTypesBoardOpen,
  setConvertTypesColumnMenuOpen,
  setConvertTypesConfig,
  setConvertTypesSavedConfig,
  setConvertTypesTitle,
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
  setNotice,
  setSaveName,
  setTableBoardPhase,
  table
}: {
  analysisResourceRef: MutableRefObject<PlatformProjectResourceRecord | null>;
  analysisRevisionRef: MutableRefObject<number>;
  canEdit: boolean;
  clearFindReplaceSaveTimer: () => void;
  clearHistogramTimers: () => void;
  clearTableBoardPhaseTimers: () => void;
  hideTableData: () => void;
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onOpenHome: () => void;
  onSelect: (selection: Selection) => void;
  resetBoardInsert: () => void;
  resetBoardPickers: (state: {
    activeSuggestedBoard: ContourSuggestedBoardId;
    activeVisualizeBoard: ContourVisualizeBoardId;
  }) => void;
  resetCalculationForNewPath: () => void;
  resetHistogramBoard: () => void;
  resetJoinState: () => void;
  resetMultiColumnEditorState: () => void;
  resetPathController: () => void;
  resetTableData: (target?: ContourTableDataTarget) => void;
  resource: PlatformProjectResourceRecord;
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
  setUnionBoardOpen: Dispatch<SetStateAction<boolean>>;
  setUnionState: Dispatch<SetStateAction<ContourUnionRowsState>>;
  setTextBoardOpen: Dispatch<SetStateAction<boolean>>;
  setTextState: Dispatch<SetStateAction<ContourTextState>>;
  setExportBoardOpen: Dispatch<SetStateAction<boolean>>;
  setExportState: Dispatch<SetStateAction<ContourExportState>>;
  setConvertTypesBoardOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesConfig: Dispatch<SetStateAction<ContourConvertTypesConfig>>;
  setConvertTypesSavedConfig: Dispatch<SetStateAction<ContourConvertTypesConfig | null>>;
  setConvertTypesTitle: Dispatch<SetStateAction<string | null>>;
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
  setNotice: (notice: string | null) => void;
  setSaveName: Dispatch<SetStateAction<string>>;
  setTableBoardPhase: Dispatch<SetStateAction<ContourTableBoardPhase>>;
  table: DatasetPreviewTable;
}) {
  function leaveAnalysisWorkspace() {
    analysisRevisionRef.current += 1;
    setAutosaving(false);
    clearHistogramTimers();
    hideTableData();
  }

  function openContourHome() {
    leaveAnalysisWorkspace();
    onOpenHome();
  }

  function openDatasetPreview() {
    leaveAnalysisWorkspace();
    onSelect({ type: "projectfile", id: resource.resourceId, payload: resource });
    onNavigate("datasetPreview");
  }

  function createNewPath() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    resetPathController();
    const nextStartedAt = new Date().toISOString();
    analysisRevisionRef.current += 1;
    setAnalysisStartedAt(nextStartedAt);
    setAnalysisResource(null);
    analysisResourceRef.current = null;
    setSaveName(contourAnalysisTitle(nextStartedAt));
    setNotice(i18n.t("contourAnalysis.newPathCreated"));
    setAutosaving(false);
    setActiveBoardInstance(null);
    resetMultiColumnEditorState();
    setFilterBoardOpen(false);
    setFilterColumnMenuOpen(false);
    setFilterOperatorMenuOpen(false);
    setFilterConfig({
      ...DEFAULT_CONTOUR_FILTER_CONFIG,
      rules: DEFAULT_CONTOUR_FILTER_CONFIG.rules.map((rule) => ({ ...rule }))
    });
    setFilterSaved(false);
    setFilterSavedConfig(null);
    setFindReplaceBoardOpen(false);
    setFindReplaceColumnMenuOpen(false);
    setFindReplaceConfig({ ...DEFAULT_CONTOUR_FIND_REPLACE_CONFIG });
    setFindReplaceResultTable(null);
    setFindReplaceSaved(false);
    setFindReplaceSavedConfig(null);
    setFindReplaceSavePending(false);
    resetBoardInsert();
    setTableBoardPhase("ready");
    resetCalculationForNewPath();
    resetBoardPickers({
      activeSuggestedBoard: "table",
      activeVisualizeBoard: "calculation"
    });
    resetHistogramBoard();
    setConvertTypesBoardOpen(false);
    setConvertTypesColumnMenuOpen(false);
    setConvertTypesConfig({ ...DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG });
    setConvertTypesSavedConfig(null);
    setConvertTypesTitle(null);
    setCombineBoardOpen(false);
    setCombineState(contourDefaultCombineColumnsState(table));
    setDuplicateBoardOpen(false);
    setDuplicateState(contourDefaultDuplicateColumnState(table));
    setSplitBoardOpen(false);
    setSplitState(contourDefaultSplitColumnState(table));
    setUngroupBoardOpen(false);
    setUngroupState(contourDefaultUngroupRowsState(table));
    setRemoveBoardOpen(false);
    setRemoveState(contourDefaultRemoveColumnsState(table));
    setRenameBoardOpen(false);
    setRenameState(contourDefaultRenameColumnsState(table));
    setReorderBoardOpen(false);
    setReorderState(contourDefaultReorderColumnsState(table));
    setRemoveDuplicatesBoardOpen(false);
    setRemoveDuplicatesState(contourDefaultRemoveDuplicatesState(table));
    setObfuscateBoardOpen(false);
    setObfuscateState(contourDefaultObfuscateState(table));
    setUnpivotBoardOpen(false);
    setUnpivotState(contourDefaultUnpivotColumnsState(table));
    setMacroBoardOpen(false);
    setMacroState(contourDefaultMacroState());
    setSortBoardOpen(false);
    setSortState(contourDefaultSortRowsState(table));
    setUnionBoardOpen(false);
    setUnionState(contourDefaultUnionRowsState());
    setTextBoardOpen(false);
    setTextState(contourDefaultTextState());
    setExportBoardOpen(false);
    setExportState(contourDefaultExportState(resource.name));
    resetJoinState();
    resetTableData("table");
    clearTableBoardPhaseTimers();
    clearFindReplaceSaveTimer();
    onSelect({
      type: "contourAnalysisDataset",
      id: resource.resourceId,
      payload: {
        resource,
        previewTable: table,
        requestedAt: nextStartedAt,
        source: "contour-new-path"
      }
    });
  }

  return {
    createNewPath,
    openContourHome,
    openDatasetPreview
  };
}
