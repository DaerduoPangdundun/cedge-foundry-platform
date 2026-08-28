import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCalculatePreview,
  contourCalculationConfigForColumn,
  contourDefaultCalculationConfig,
  type ContourAnalysisBoardState,
  type ContourCalculationConfig,
  type ContourCalculationResult,
  type ContourVisualizeBoardId
} from "../ContourAnalysisModel";

export type ContourSecondCalculationPatch = {
  open?: boolean;
  config?: ContourCalculationConfig;
  result?: ContourCalculationResult | null;
};

export function useContourCalculationController({
  buildBoardState,
  canEdit,
  enqueueAnalysisAutosaveRef,
  i18n,
  onNotice,
  requestedBoardState,
  setActiveBoardInstance,
  setActiveVisualizeBoardRef,
  table
}: {
  buildBoardState: (overrides?: Partial<ContourAnalysisBoardState>) => ContourAnalysisBoardState;
  canEdit: boolean;
  enqueueAnalysisAutosaveRef: MutableRefObject<(
    boardState: ContourAnalysisBoardState,
    reason: string
  ) => void>;
  i18n: I18nApi;
  onNotice: (notice: string) => void;
  requestedBoardState: ContourAnalysisBoardState;
  setActiveBoardInstance: (boardId: ContourAnalysisBoardState["activeBoardInstance"]) => void;
  setActiveVisualizeBoardRef: MutableRefObject<(boardId: ContourVisualizeBoardId) => void>;
  table: DatasetPreviewTable;
}) {
  const calculationComputeTimerRef = useRef<number | null>(null);
  const [calculationBoardOpen, setCalculationBoardOpen] = useState(requestedBoardState.calculationBoardOpen);
  const [calculationConfig, setCalculationConfig] = useState<ContourCalculationConfig>(requestedBoardState.calculationConfig);
  const [calculationResult, setCalculationResult] = useState<ContourCalculationResult | null>(requestedBoardState.calculationResult);
  const [secondCalculationOpen, setSecondCalculationOpen] = useState(requestedBoardState.secondCalculationOpen);
  const [secondCalculationConfig, setSecondCalculationConfig] = useState<ContourCalculationConfig>(requestedBoardState.secondCalculationConfig);
  const [secondCalculationResult, setSecondCalculationResult] = useState<ContourCalculationResult | null>(requestedBoardState.secondCalculationResult);
  const [calculationComputing, setCalculationComputing] = useState(false);

  const clearCalculationComputeTimer = useCallback(() => {
    if (calculationComputeTimerRef.current !== null) {
      window.clearTimeout(calculationComputeTimerRef.current);
      calculationComputeTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearCalculationComputeTimer(), [clearCalculationComputeTimer]);

  useEffect(() => {
    if (!table.columns.length) return;
    setCalculationConfig((current) => {
      const restored = current.columnId
        ? current
        : calculationResult
          ? contourCalculationConfigFromResult(calculationResult)
          : requestedBoardState.calculationConfig;
      const next = contourCalculationConfigForColumn(restored, table);
      return next.columnId === current.columnId && next.aggregate === current.aggregate && next.label === current.label
        ? current
        : next;
    });
    setSecondCalculationConfig((current) => {
      const restored = current.columnId
        ? current
        : secondCalculationResult
          ? contourCalculationConfigFromResult(secondCalculationResult)
          : requestedBoardState.secondCalculationConfig;
      const next = contourCalculationConfigForColumn(restored, table);
      return next.columnId === current.columnId && next.aggregate === current.aggregate && next.label === current.label
        ? current
        : next;
    });
  }, [calculationResult, requestedBoardState.calculationConfig, requestedBoardState.secondCalculationConfig, secondCalculationResult, table]);

  const resetCalculationState = useCallback((nextBoardState: ContourAnalysisBoardState) => {
    clearCalculationComputeTimer();
    setCalculationBoardOpen(nextBoardState.calculationBoardOpen);
    setCalculationConfig(nextBoardState.calculationConfig);
    setCalculationResult(nextBoardState.calculationResult);
    setSecondCalculationOpen(nextBoardState.secondCalculationOpen);
    setSecondCalculationConfig(nextBoardState.secondCalculationConfig);
    setSecondCalculationResult(nextBoardState.secondCalculationResult);
    setCalculationComputing(false);
  }, [clearCalculationComputeTimer]);

  function resetCalculationForNewPath() {
    clearCalculationComputeTimer();
    setCalculationBoardOpen(false);
    setCalculationConfig(contourDefaultCalculationConfig(table));
    setCalculationResult(null);
    setSecondCalculationOpen(false);
    setSecondCalculationConfig(contourDefaultCalculationConfig(table));
    setSecondCalculationResult(null);
    setCalculationComputing(false);
  }

  function prepareCalculationBoard(nextCalculationConfig: ContourCalculationConfig) {
    const nextSecondCalculationConfig = contourDefaultCalculationConfig(table);
    setCalculationBoardOpen(false);
    setCalculationConfig(nextCalculationConfig);
    setCalculationResult(null);
    setSecondCalculationOpen(false);
    setSecondCalculationConfig(nextSecondCalculationConfig);
    setSecondCalculationResult(null);
    setCalculationComputing(false);
    return nextSecondCalculationConfig;
  }

  function updateCalculationConfig(patch: Partial<ContourCalculationConfig>) {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const nextConfig = contourCalculationConfigForColumn({ ...calculationConfig, ...patch }, table);
    const nextSecondCalculationConfig = contourDefaultCalculationConfig(table);
    const nextBoardState = buildBoardState({
      activeBoardInstance: "table",
      calculationBoardOpen: true,
      activeVisualizeBoard: "calculation",
      calculationConfig: nextConfig,
      calculationResult: null,
      secondCalculationOpen: false,
      secondCalculationConfig: nextSecondCalculationConfig,
      secondCalculationResult: null
    });
    setActiveBoardInstance("table");
    setActiveVisualizeBoardRef.current("calculation");
    setCalculationBoardOpen(true);
    setCalculationConfig(nextConfig);
    setCalculationResult(null);
    setSecondCalculationOpen(false);
    setSecondCalculationConfig(nextSecondCalculationConfig);
    setSecondCalculationResult(null);
    setCalculationComputing(false);
    clearCalculationComputeTimer();
    enqueueAnalysisAutosaveRef.current(nextBoardState, "contour-autosave-calculation-config");
  }

  function computeCalculation() {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const normalizedConfig = contourCalculationConfigForColumn(calculationConfig, table);
    const selectedColumn = table.columns.find((column) => column.id === normalizedConfig.columnId);
    const aggregateLabel = selectedColumn ? i18n.t(`contourAnalysis.${normalizedConfig.aggregate}`) : "";
    const nextConfig = selectedColumn && !normalizedConfig.label
      ? {
        ...normalizedConfig,
        label: `${aggregateLabel} of ${selectedColumn.label || selectedColumn.id}`
      }
      : normalizedConfig;
    const nextResult = contourCalculatePreview(table, nextConfig);
    if (!nextResult) {
      onNotice(i18n.t("contourAnalysis.noColumns"));
      return;
    }
    const nextSecondCalculationConfig = contourDefaultCalculationConfig(table);
    const nextBoardState = buildBoardState({
      activeBoardInstance: "table",
      calculationBoardOpen: true,
      activeVisualizeBoard: "calculation",
      calculationConfig: nextConfig,
      calculationResult: nextResult,
      secondCalculationOpen: false,
      secondCalculationConfig: nextSecondCalculationConfig,
      secondCalculationResult: null
    });
    setActiveBoardInstance("table");
    setActiveVisualizeBoardRef.current("calculation");
    setCalculationBoardOpen(true);
    setCalculationConfig(nextConfig);
    setCalculationResult(null);
    setSecondCalculationOpen(false);
    setSecondCalculationConfig(nextSecondCalculationConfig);
    setSecondCalculationResult(null);
    setCalculationComputing(true);
    clearCalculationComputeTimer();
    calculationComputeTimerRef.current = window.setTimeout(() => {
      calculationComputeTimerRef.current = null;
      setCalculationComputing(false);
      setCalculationResult(nextResult);
      enqueueAnalysisAutosaveRef.current(nextBoardState, "contour-autosave-calculation-result");
    }, 900);
  }

  function updateSecondCalculationState(patch: ContourSecondCalculationPatch) {
    if (!canEdit) {
      onNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    const nextOpen = patch.open ?? secondCalculationOpen;
    const nextConfig = patch.config ?? secondCalculationConfig;
    const nextResult = Object.prototype.hasOwnProperty.call(patch, "result")
      ? patch.result ?? null
      : secondCalculationResult;
    setSecondCalculationOpen(nextOpen);
    setSecondCalculationConfig(nextConfig);
    setSecondCalculationResult(nextResult);
    enqueueAnalysisAutosaveRef.current(buildBoardState({
      secondCalculationOpen: nextOpen,
      secondCalculationConfig: nextConfig,
      secondCalculationResult: nextResult
    }), "contour-autosave-second-calculation");
  }

  function applyCalculationSummary({
    activeBoardInstance,
    nextActiveVisualizeBoard,
    primaryConfig,
    primaryResult,
    reason,
    secondaryConfig,
    secondaryResult
  }: {
    activeBoardInstance: ContourAnalysisBoardState["activeBoardInstance"];
    nextActiveVisualizeBoard: ContourVisualizeBoardId;
    primaryConfig: ContourCalculationConfig;
    primaryResult: ContourCalculationResult;
    reason: string;
    secondaryConfig?: ContourCalculationConfig;
    secondaryResult?: ContourCalculationResult;
  }) {
    const secondOpen = Boolean(secondaryConfig && secondaryResult);
    const nextSecondConfig = secondaryConfig ?? contourDefaultCalculationConfig(table);
    const nextSecondResult = secondaryResult ?? null;
    const nextBoardState = buildBoardState({
      activeBoardInstance,
      calculationBoardOpen: true,
      activeVisualizeBoard: nextActiveVisualizeBoard,
      calculationConfig: primaryConfig,
      calculationResult: primaryResult,
      secondCalculationOpen: secondOpen,
      secondCalculationConfig: nextSecondConfig,
      secondCalculationResult: nextSecondResult
    });
    setActiveBoardInstance(activeBoardInstance);
    setActiveVisualizeBoardRef.current(nextActiveVisualizeBoard);
    setCalculationBoardOpen(true);
    setCalculationConfig(primaryConfig);
    setCalculationResult(primaryResult);
    setSecondCalculationOpen(secondOpen);
    setSecondCalculationConfig(nextSecondConfig);
    setSecondCalculationResult(nextSecondResult);
    setCalculationComputing(false);
    clearCalculationComputeTimer();
    enqueueAnalysisAutosaveRef.current(nextBoardState, reason);
  }

  return {
    applyCalculationSummary,
    calculationBoardOpen,
    calculationComputing,
    calculationConfig,
    calculationResult,
    clearCalculationComputeTimer,
    computeCalculation,
    prepareCalculationBoard,
    resetCalculationForNewPath,
    resetCalculationState,
    secondCalculationConfig,
    secondCalculationOpen,
    secondCalculationResult,
    setCalculationBoardOpen,
    setCalculationComputing,
    setCalculationConfig,
    setCalculationResult,
    setSecondCalculationConfig,
    setSecondCalculationOpen,
    setSecondCalculationResult,
    updateCalculationConfig,
    updateSecondCalculationState
  };
}

function contourCalculationConfigFromResult(result: ContourCalculationResult): ContourCalculationConfig {
  return {
    aggregate: result.aggregate,
    columnId: result.columnId,
    label: result.label
  };
}
