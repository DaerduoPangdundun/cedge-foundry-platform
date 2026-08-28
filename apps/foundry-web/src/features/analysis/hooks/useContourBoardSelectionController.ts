import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCalculationConfigForColumn,
  contourDefaultCalculationConfig,
  type ContourAnalysisBoardState,
  type ContourCalculationConfig,
  type ContourCalculationResult,
  type ContourSuggestedBoardId,
  type ContourVisualizeBoardId
} from "../ContourAnalysisModel";
import {
  CONTOUR_SUGGESTED_BOARDS,
  CONTOUR_VISUALIZE_BOARDS
} from "../AnalysisViewModel";
import {
  DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG,
  DEFAULT_CONTOUR_FILTER_CONFIG,
  DEFAULT_CONTOUR_FIND_REPLACE_CONFIG,
  contourDefaultParseDateConfig,
  type ContourAnalysisMetadataConfigSnapshot,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFindReplaceConfig
} from "../ContourAnalysisWorkspaceModel";
import {
  contourEditColumnsToolUsesMultiColumnEditor,
  type ContourEditColumnsToolId
} from "../ContourAnalysisCatalogModel";
import type { ContourBoardInsertTarget } from "./useContourBoardInsertionController";
import type { ContourTableDataTarget } from "./useContourWorkspaceDataPanelController";
import type { ContourTableBoardPhase } from "../components/ContourTableBoards";

export type ContourConvertTypesBoardSeed = {
  autosaveReason?: string;
  config?: ContourConvertTypesConfig;
  title?: string | null;
};

export function useContourBoardSelectionController({
  beginBoardInsert,
  calculationConfig,
  canEdit,
  clearCalculationComputeTimer,
  clearFindReplaceSaveTimer,
  clearHistogramTimers,
  clearMultiColumnApplyTimer,
  clearTableBoardPhaseTimers,
  closeBoardPickers,
  closeHistogramData,
  closePathMenus,
  currentBoardState,
  enqueueAnalysisAutosave,
  i18n,
  openHistogramColumnConfig,
  openJoinBoard,
  resetBoardInsert,
  resetHistogramBoard,
  resetMultiColumnEditorState,
  resetTableData,
  scheduleBoardInsert,
  setActiveBoardInstance,
  setActiveEditColumnsTool,
  setActiveSuggestedBoard,
  setActiveVisualizeBoard,
  setCalculationBoardOpen,
  setCalculationComputing,
  setCalculationConfig,
  setCalculationResult,
  setConvertTypesBoardOpen,
  setConvertTypesColumnMenuOpen,
  setConvertTypesConfig,
  setConvertTypesSavedConfig,
  setConvertTypesTitle,
  setEditColumnsOpen,
  setFilterBoardOpen,
  setFilterColumnMenuOpen,
  setFilterConfig,
  setFilterOperatorMenuOpen,
  setFilterSaved,
  setFilterSavedConfig,
  setFilterToolOpen,
  setFindReplaceBoardOpen,
  setFindReplaceColumnMenuOpen,
  setFindReplaceConfig,
  setFindReplaceResultTable,
  setFindReplaceSaved,
  setFindReplaceSavedConfig,
  setHoveredSuggestedBoard,
  setNotice,
  setSecondCalculationConfig,
  setSecondCalculationOpen,
  setSecondCalculationResult,
  setSourceCardSelected,
  setSuggestedBoardOpen,
  setTableBoardPhase,
  setTableDataTarget,
  setVisualizeBoardOpen,
  table,
  tableBoardLoadingTimerRef,
  tableBoardReadyTimerRef
}: {
  beginBoardInsert: (target?: ContourBoardInsertTarget) => void;
  calculationConfig: ContourCalculationConfig;
  canEdit: boolean;
  clearCalculationComputeTimer: () => void;
  clearFindReplaceSaveTimer: () => void;
  clearHistogramTimers: () => void;
  clearMultiColumnApplyTimer: () => void;
  clearTableBoardPhaseTimers: () => void;
  closeBoardPickers: () => void;
  closeHistogramData: () => void;
  closePathMenus: () => void;
  currentBoardState: (overrides?: Partial<ContourAnalysisBoardState>) => ContourAnalysisBoardState;
  enqueueAnalysisAutosave: (
    boardState: ContourAnalysisBoardState,
    source: string,
    configSnapshot?: ContourAnalysisMetadataConfigSnapshot
  ) => void;
  i18n: I18nApi;
  openHistogramColumnConfig: () => void;
  openJoinBoard: () => void;
  resetBoardInsert: () => void;
  resetHistogramBoard: () => void;
  resetMultiColumnEditorState: () => void;
  resetTableData: (target?: ContourTableDataTarget) => void;
  scheduleBoardInsert: (input: {
    delayMs: number;
    onComplete: () => void;
    resetTarget?: boolean;
  }) => void;
  setActiveBoardInstance: Dispatch<SetStateAction<ContourSuggestedBoardId | null>>;
  setActiveEditColumnsTool: Dispatch<SetStateAction<ContourEditColumnsToolId>>;
  setActiveSuggestedBoard: Dispatch<SetStateAction<ContourSuggestedBoardId>>;
  setActiveVisualizeBoard: Dispatch<SetStateAction<ContourVisualizeBoardId>>;
  setCalculationBoardOpen: Dispatch<SetStateAction<boolean>>;
  setCalculationComputing: Dispatch<SetStateAction<boolean>>;
  setCalculationConfig: Dispatch<SetStateAction<ContourCalculationConfig>>;
  setCalculationResult: Dispatch<SetStateAction<ContourCalculationResult | null>>;
  setConvertTypesBoardOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setConvertTypesConfig: Dispatch<SetStateAction<ContourConvertTypesConfig>>;
  setConvertTypesSavedConfig: Dispatch<SetStateAction<ContourConvertTypesConfig | null>>;
  setConvertTypesTitle: Dispatch<SetStateAction<string | null>>;
  setEditColumnsOpen: Dispatch<SetStateAction<boolean>>;
  setFilterBoardOpen: Dispatch<SetStateAction<boolean>>;
  setFilterColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterConfig: Dispatch<SetStateAction<ContourFilterConfig>>;
  setFilterOperatorMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFilterSaved: Dispatch<SetStateAction<boolean>>;
  setFilterSavedConfig: Dispatch<SetStateAction<ContourFilterConfig | null>>;
  setFilterToolOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceBoardOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceColumnMenuOpen: Dispatch<SetStateAction<boolean>>;
  setFindReplaceConfig: Dispatch<SetStateAction<ContourFindReplaceConfig>>;
  setFindReplaceResultTable: Dispatch<SetStateAction<DatasetPreviewTable | null>>;
  setFindReplaceSaved: Dispatch<SetStateAction<boolean>>;
  setFindReplaceSavedConfig: Dispatch<SetStateAction<ContourFindReplaceConfig | null>>;
  setHoveredSuggestedBoard: Dispatch<SetStateAction<string | null>>;
  setNotice: (notice: string | null) => void;
  setSecondCalculationConfig: Dispatch<SetStateAction<ContourCalculationConfig>>;
  setSecondCalculationOpen: Dispatch<SetStateAction<boolean>>;
  setSecondCalculationResult: Dispatch<SetStateAction<ContourCalculationResult | null>>;
  setSourceCardSelected: Dispatch<SetStateAction<boolean>>;
  setSuggestedBoardOpen: Dispatch<SetStateAction<boolean>>;
  setTableBoardPhase: Dispatch<SetStateAction<ContourTableBoardPhase>>;
  setTableDataTarget: Dispatch<SetStateAction<ContourTableDataTarget>>;
  setVisualizeBoardOpen: Dispatch<SetStateAction<boolean>>;
  table: DatasetPreviewTable;
  tableBoardLoadingTimerRef: MutableRefObject<number | null>;
  tableBoardReadyTimerRef: MutableRefObject<number | null>;
}) {
  function closeCatalogMenus() {
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setHoveredSuggestedBoard(null);
    setVisualizeBoardOpen(false);
    setEditColumnsOpen(false);
  }

  function notifyViewingMode() {
    setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
  }

  function selectJoinBoard() {
    if (!canEdit) {
      notifyViewingMode();
      return;
    }
    resetBoardInsert();
    closeBoardPickers();
    closePathMenus();
    const nextBoardState = currentBoardState({
      activeBoardInstance: null,
      calculationBoardOpen: false,
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationResult: null,
      findReplaceBoardOpen: false,
      convertTypesBoardOpen: false,
      filterBoardOpen: false,
      joinBoardOpen: true
    });
    setActiveBoardInstance(null);
    setCalculationBoardOpen(false);
    setCalculationResult(null);
    setSecondCalculationOpen(false);
    setSecondCalculationResult(null);
    closeHistogramData();
    setFindReplaceBoardOpen(false);
    setConvertTypesBoardOpen(false);
    setFilterBoardOpen(false);
    openJoinBoard();
    resetTableData("join");
    setSourceCardSelected(false);
    setNotice(null);
    clearTableBoardPhaseTimers();
    clearHistogramTimers();
    clearCalculationComputeTimer();
    clearMultiColumnApplyTimer();
    clearFindReplaceSaveTimer();
    enqueueAnalysisAutosave(nextBoardState, "contour-autosave-join-board");
  }

  function selectSuggestedBoard(boardId: ContourSuggestedBoardId) {
    if (!canEdit) {
      notifyViewingMode();
      return;
    }
    const board = CONTOUR_SUGGESTED_BOARDS.find((candidate) => candidate.id === boardId);
    setActiveSuggestedBoard(boardId);
    setSuggestedBoardOpen(false);
    setFilterToolOpen(false);
    setHoveredSuggestedBoard(null);
    if (boardId === "table") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        activeSuggestedBoard: "table"
      });
      setActiveBoardInstance(null);
      beginBoardInsert();
      setTableBoardPhase("shell");
      resetTableData("table");
      setNotice(null);
      clearTableBoardPhaseTimers();
      scheduleBoardInsert({
        delayMs: 500,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("table");
          setTableBoardPhase("shell");
          tableBoardLoadingTimerRef.current = window.setTimeout(() => {
            tableBoardLoadingTimerRef.current = null;
            setTableBoardPhase("loading");
          }, 450);
          tableBoardReadyTimerRef.current = window.setTimeout(() => {
            tableBoardReadyTimerRef.current = null;
            setTableBoardPhase("ready");
            enqueueAnalysisAutosave(nextBoardState, "contour-autosave-table-board");
          }, 1500);
        }
      });
      return;
    }
    if (boardId === "summary") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "summary",
        activeSuggestedBoard: "summary"
      });
      setActiveBoardInstance(null);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 520,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("summary");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-summary-board");
        }
      });
      return;
    }
    if (boardId === "histogram") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: boardId,
        activeSuggestedBoard: boardId
      });
      setActiveBoardInstance(null);
      beginBoardInsert();
      setNotice(null);
      resetHistogramBoard();
      resetTableData("table");
      scheduleBoardInsert({
        delayMs: 700,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance(boardId);
          openHistogramColumnConfig();
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-histogram-board");
        }
      });
      return;
    }
    if (boardId === "pivotTable") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: boardId,
        activeSuggestedBoard: boardId
      });
      setActiveBoardInstance(null);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 640,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance(boardId);
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-pivot-table-board");
        }
      });
      return;
    }
    if (boardId === "groupBy") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: boardId,
        activeSuggestedBoard: boardId
      });
      setActiveBoardInstance(null);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 620,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance(boardId);
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-group-by-board");
        }
      });
      return;
    }
    if (boardId === "filter") {
      const nextBoardState = currentBoardState({
        filterBoardOpen: true,
        activeSuggestedBoard: "filter"
      });
      setActiveSuggestedBoard("filter");
      closeCatalogMenus();
      beginBoardInsert("filter");
      resetTableData("filter");
      setFilterBoardOpen(false);
      setFilterColumnMenuOpen(false);
      setFilterOperatorMenuOpen(false);
      setFilterConfig({
        ...DEFAULT_CONTOUR_FILTER_CONFIG,
        rules: DEFAULT_CONTOUR_FILTER_CONFIG.rules.map((rule) => ({ ...rule }))
      });
      setFilterSaved(false);
      setFilterSavedConfig(null);
      setNotice(null);
      scheduleBoardInsert({
        delayMs: 650,
        onComplete: () => {
          setFilterBoardOpen(true);
          setTableDataTarget("filter");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-filter-board", {
            filterConfig: {
              ...DEFAULT_CONTOUR_FILTER_CONFIG,
              rules: DEFAULT_CONTOUR_FILTER_CONFIG.rules.map((rule) => ({ ...rule }))
            },
            filterSaved: false
          });
        }
      });
      return;
    }
    if (board) setNotice(i18n.t("contourAnalysis.boardSelected", { name: i18n.t(board.labelKey) }));
  }

  function selectFindReplaceBoard() {
    if (!canEdit) {
      notifyViewingMode();
      return;
    }
    const nextBoardState = currentBoardState({
      findReplaceBoardOpen: true
    });
    closeCatalogMenus();
    beginBoardInsert("findReplace");
    resetTableData("table");
    setFindReplaceBoardOpen(false);
    setFindReplaceColumnMenuOpen(false);
    setFindReplaceConfig({ ...DEFAULT_CONTOUR_FIND_REPLACE_CONFIG });
    setFindReplaceResultTable(null);
    setFindReplaceSaved(false);
    setFindReplaceSavedConfig(null);
    setConvertTypesBoardOpen(false);
    setConvertTypesColumnMenuOpen(false);
    setConvertTypesConfig({ ...DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG });
    setConvertTypesSavedConfig(null);
    setConvertTypesTitle(null);
    setNotice(null);
    scheduleBoardInsert({
      delayMs: 650,
      onComplete: () => {
        setFindReplaceBoardOpen(true);
        enqueueAnalysisAutosave(nextBoardState, "contour-autosave-find-replace-board");
      }
    });
  }

  function selectConvertTypesBoard(seed: ContourConvertTypesBoardSeed = {}) {
    if (!canEdit) {
      notifyViewingMode();
      return;
    }
    const nextConfig = seed.config ?? DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG;
    const nextTitle = seed.title ?? null;
    const nextBoardState = currentBoardState({
      findReplaceBoardOpen: true,
      convertTypesBoardOpen: true
    });
    closeCatalogMenus();
    beginBoardInsert("convertTypes");
    resetTableData("table");
    setConvertTypesBoardOpen(false);
    setConvertTypesColumnMenuOpen(false);
    setConvertTypesConfig({
      rules: nextConfig.rules.map((rule) => ({ ...rule }))
    });
    setConvertTypesSavedConfig({ ...DEFAULT_CONTOUR_CONVERT_TYPES_CONFIG });
    setConvertTypesTitle(nextTitle);
    setNotice(null);
    scheduleBoardInsert({
      delayMs: 650,
      onComplete: () => {
        setConvertTypesBoardOpen(true);
        setTableDataTarget("convertTypes");
        enqueueAnalysisAutosave(nextBoardState, seed.autosaveReason ?? "contour-autosave-convert-types-board");
      }
    });
  }

  function selectMultiColumnEditorBoard() {
    if (!canEdit) {
      notifyViewingMode();
      return;
    }
    const nextBoardState = currentBoardState({
      activeBoardInstance: "multiColumnEditor",
      activeSuggestedBoard: "multiColumnEditor"
    });
    setActiveSuggestedBoard("multiColumnEditor");
    closeCatalogMenus();
    setActiveBoardInstance(null);
    resetMultiColumnEditorState();
    beginBoardInsert();
    resetTableData("table");
    setNotice(null);
    scheduleBoardInsert({
      delayMs: 650,
      resetTarget: false,
      onComplete: () => {
        setActiveBoardInstance("multiColumnEditor");
        enqueueAnalysisAutosave(nextBoardState, "contour-autosave-multi-column-editor-board");
      }
    });
  }

  function selectEditColumnsTool(toolId: ContourEditColumnsToolId) {
    setActiveEditColumnsTool(toolId);
    if (contourEditColumnsToolUsesMultiColumnEditor(toolId)) {
      selectMultiColumnEditorBoard();
    }
    if (toolId === "convertTypes") {
      selectConvertTypesBoard();
    }
  }

  function selectParseDateBoard() {
    selectConvertTypesBoard({
      autosaveReason: "contour-autosave-parse-date-board",
      config: contourDefaultParseDateConfig(table),
      title: i18n.t("contourAnalysis.untitledParseDateBoard")
    });
  }

  function selectVisualizeBoard(boardId: ContourVisualizeBoardId) {
    if (!canEdit) {
      notifyViewingMode();
      return;
    }
    const board = CONTOUR_VISUALIZE_BOARDS.find((candidate) => candidate.id === boardId);
    setActiveVisualizeBoard(boardId);
    setVisualizeBoardOpen(false);
    if (boardId === "distribution") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "histogram",
        activeVisualizeBoard: boardId,
        calculationBoardOpen: false,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationResult: null
      });
      setActiveBoardInstance(null);
      setCalculationBoardOpen(false);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      setNotice(null);
      resetHistogramBoard();
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 700,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("histogram");
          openHistogramColumnConfig();
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-distribution-board");
        }
      });
      return;
    }
    if (boardId === "chart") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "chart",
        activeVisualizeBoard: boardId
      });
      setActiveBoardInstance(null);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 640,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("chart");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-chart-board");
        }
      });
      return;
    }
    if (boardId === "pie") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        activeVisualizeBoard: boardId,
        calculationBoardOpen: false,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationResult: null
      });
      setActiveBoardInstance(null);
      setCalculationBoardOpen(false);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 660,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("table");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-pie-board");
        }
      });
      return;
    }
    if (boardId === "grid") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        activeVisualizeBoard: boardId,
        calculationBoardOpen: false,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationResult: null
      });
      setActiveBoardInstance(null);
      setCalculationBoardOpen(false);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 620,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("table");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-grid-board");
        }
      });
      return;
    }
    if (boardId === "heatmap") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        activeVisualizeBoard: boardId,
        calculationBoardOpen: false,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationResult: null
      });
      setActiveBoardInstance(null);
      setCalculationBoardOpen(false);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 660,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("table");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-heatmap-board");
        }
      });
      return;
    }
    if (boardId === "map") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        activeVisualizeBoard: boardId,
        calculationBoardOpen: false,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationResult: null
      });
      setActiveBoardInstance(null);
      setCalculationBoardOpen(false);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 660,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("table");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-map-board");
        }
      });
      return;
    }
    if (boardId === "timeSeries") {
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        activeVisualizeBoard: boardId,
        calculationBoardOpen: false,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationResult: null
      });
      setActiveBoardInstance(null);
      setCalculationBoardOpen(false);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      setNotice(null);
      resetTableData("table");
      clearTableBoardPhaseTimers();
      clearHistogramTimers();
      clearCalculationComputeTimer();
      clearMultiColumnApplyTimer();
      clearFindReplaceSaveTimer();
      scheduleBoardInsert({
        delayMs: 660,
        resetTarget: false,
        onComplete: () => {
          setActiveBoardInstance("table");
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-time-series-board");
        }
      });
      return;
    }
    if (boardId === "calculation") {
      const nextCalculationConfig = contourCalculationConfigForColumn(calculationConfig, table);
      const nextSecondCalculationConfig = contourDefaultCalculationConfig(table);
      const nextBoardState = currentBoardState({
        activeBoardInstance: "table",
        calculationBoardOpen: true,
        activeVisualizeBoard: boardId,
        calculationConfig: nextCalculationConfig,
        calculationResult: null,
        secondCalculationOpen: false,
        secondCalculationConfig: nextSecondCalculationConfig,
        secondCalculationResult: null
      });
      setActiveBoardInstance("table");
      setCalculationBoardOpen(false);
      setCalculationConfig(nextCalculationConfig);
      setCalculationResult(null);
      setSecondCalculationOpen(false);
      setSecondCalculationConfig(nextSecondCalculationConfig);
      setSecondCalculationResult(null);
      setCalculationComputing(false);
      beginBoardInsert();
      resetTableData("table");
      setNotice(null);
      scheduleBoardInsert({
        delayMs: 700,
        resetTarget: false,
        onComplete: () => {
          setCalculationBoardOpen(true);
          enqueueAnalysisAutosave(nextBoardState, "contour-autosave-calculation-board");
        }
      });
      return;
    }
    if (board) setNotice(i18n.t("contourAnalysis.boardSelected", { name: i18n.t(board.labelKey) }));
  }

  return {
    selectConvertTypesBoard,
    selectEditColumnsTool,
    selectFindReplaceBoard,
    selectJoinBoard,
    selectMultiColumnEditorBoard,
    selectParseDateBoard,
    selectSuggestedBoard,
    selectVisualizeBoard
  };
}
