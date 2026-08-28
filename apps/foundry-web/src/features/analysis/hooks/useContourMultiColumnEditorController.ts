import { useState, type MutableRefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCalculatePreview,
  contourCalculationConfigForColumn,
  type ContourAnalysisBoardState,
  type ContourCalculationConfig,
  type ContourCalculationResult,
  type ContourVisualizeBoardId
} from "../ContourAnalysisModel";
import type {
  ContourAnalysisMetadataConfigSnapshot,
  ContourAppliedMultiColumnState
} from "../ContourAnalysisWorkspaceModel";
import type { ContourTableDataTarget } from "./useContourWorkspaceDataPanelController";

type ApplyCalculationSummary = (input: {
  activeBoardInstance: ContourAnalysisBoardState["activeBoardInstance"];
  nextActiveVisualizeBoard: ContourVisualizeBoardId;
  primaryConfig: ContourCalculationConfig;
  primaryResult: ContourCalculationResult;
  reason: string;
  secondaryConfig?: ContourCalculationConfig;
  secondaryResult?: ContourCalculationResult;
}) => void;

export function useContourMultiColumnEditorController({
  applyCalculationSummary,
  canEdit,
  clearMultiColumnApplyTimer,
  currentBoardState,
  enqueueAnalysisAutosaveRef,
  i18n,
  multiColumnApplyTimerRef,
  requestedAppliedMultiColumnState,
  resetTableData,
  setNotice,
  table
}: {
  applyCalculationSummary: ApplyCalculationSummary;
  canEdit: boolean;
  clearMultiColumnApplyTimer: () => void;
  currentBoardState: (overrides?: Partial<ContourAnalysisBoardState>) => ContourAnalysisBoardState;
  enqueueAnalysisAutosaveRef: MutableRefObject<(
    boardState: ContourAnalysisBoardState,
    source: string,
    configSnapshot?: ContourAnalysisMetadataConfigSnapshot
  ) => void>;
  i18n: I18nApi;
  multiColumnApplyTimerRef: MutableRefObject<number | null>;
  requestedAppliedMultiColumnState: ContourAppliedMultiColumnState | null;
  resetTableData: (target?: ContourTableDataTarget) => void;
  setNotice: (notice: string | null) => void;
  table: DatasetPreviewTable;
}) {
  const [appliedMultiColumnState, setAppliedMultiColumnState] = useState<ContourAppliedMultiColumnState | null>(() =>
    cloneAppliedMultiColumnState(requestedAppliedMultiColumnState)
  );
  const [multiColumnApplyPending, setMultiColumnApplyPending] = useState(false);

  function resetMultiColumnEditorState() {
    clearMultiColumnApplyTimer();
    setAppliedMultiColumnState(null);
    setMultiColumnApplyPending(false);
  }

  function restoreMultiColumnEditorState(nextState: ContourAppliedMultiColumnState | null) {
    clearMultiColumnApplyTimer();
    setAppliedMultiColumnState(cloneAppliedMultiColumnState(nextState));
    setMultiColumnApplyPending(false);
  }

  function applyMultiColumnEditor(nextState: ContourAppliedMultiColumnState) {
    setAppliedMultiColumnState(nextState);
    setMultiColumnApplyPending(true);
    resetTableData("table");
    clearMultiColumnApplyTimer();
    multiColumnApplyTimerRef.current = window.setTimeout(() => {
      multiColumnApplyTimerRef.current = null;
      setMultiColumnApplyPending(false);
      enqueueAnalysisAutosaveRef.current(currentBoardState({
        activeBoardInstance: "multiColumnEditor",
        activeSuggestedBoard: "multiColumnEditor"
      }), "contour-autosave-multi-column-editor-config", {
        appliedMultiColumnState: nextState
      });
    }, 1200);
  }

  function calculateMultiColumnSummary() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const primaryColumnId = table.columns.some((column) => column.id === "part_id")
      ? "part_id"
      : table.columns[0]?.id;
    const secondaryColumnId = table.columns.some((column) => column.id === "eq_id")
      ? "eq_id"
      : table.columns[1]?.id ?? primaryColumnId;
    if (!primaryColumnId || !secondaryColumnId) {
      setNotice(i18n.t("contourAnalysis.noColumns"));
      return;
    }
    const primaryConfig = contourCalculationConfigForColumn({
      aggregate: "uniqueCount",
      columnId: primaryColumnId,
      label: `${i18n.t("contourAnalysis.uniqueCount")} of ${primaryColumnId}`
    }, table);
    const secondaryConfig = contourCalculationConfigForColumn({
      aggregate: "uniqueCount",
      columnId: secondaryColumnId,
      label: `${i18n.t("contourAnalysis.uniqueCount")} of ${secondaryColumnId}`
    }, table);
    const primaryResult = contourCalculatePreview(table, primaryConfig);
    const secondaryResult = contourCalculatePreview(table, secondaryConfig);
    if (!primaryResult || !secondaryResult) {
      setNotice(i18n.t("contourAnalysis.noColumns"));
      return;
    }
    applyCalculationSummary({
      activeBoardInstance: "multiColumnEditor",
      nextActiveVisualizeBoard: "calculation",
      primaryConfig,
      primaryResult,
      reason: "contour-autosave-multi-column-summary",
      secondaryConfig,
      secondaryResult
    });
    setNotice(null);
  }

  return {
    appliedMultiColumnState,
    applyMultiColumnEditor,
    calculateMultiColumnSummary,
    multiColumnApplyPending,
    resetMultiColumnEditorState,
    restoreMultiColumnEditorState,
    setAppliedMultiColumnState,
    setMultiColumnApplyPending
  };
}

function cloneAppliedMultiColumnState(state: ContourAppliedMultiColumnState | null): ContourAppliedMultiColumnState | null {
  return state
    ? {
      keptColumnIds: [...state.keptColumnIds],
      renames: { ...state.renames }
    }
    : null;
}
