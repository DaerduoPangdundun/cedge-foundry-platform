import { useCallback, useState, type MutableRefObject } from "react";
import type { I18nApi } from "../../../i18n";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourAnalysisBoardState } from "../ContourAnalysisModel";
import {
  contourDefaultDistributionColumnId,
  contourDefaultHistogramColumnId,
  type ContourDistributionBin,
  type ContourHistogramPhase
} from "../AnalysisViewModel";

export function useContourHistogramBoardController({
  basePreviewTable,
  canEdit,
  clearHistogramTimers,
  histogramChartTimerRef,
  histogramConfigTimerRef,
  histogramDataTimerRef,
  histogramTransformTimerRef,
  i18n,
  requestedBoardState,
  setNotice,
}: {
  basePreviewTable: DatasetPreviewTable;
  canEdit: boolean;
  clearHistogramTimers: () => void;
  histogramChartTimerRef: MutableRefObject<number | null>;
  histogramConfigTimerRef: MutableRefObject<number | null>;
  histogramDataTimerRef: MutableRefObject<number | null>;
  histogramTransformTimerRef: MutableRefObject<number | null>;
  i18n: I18nApi;
  requestedBoardState: ContourAnalysisBoardState;
  setNotice: (notice: string | null) => void;
}) {
  const initialHistogramColumnId = requestedBoardState.activeBoardInstance === "histogram"
    ? requestedBoardState.activeVisualizeBoard === "distribution"
      ? contourDefaultDistributionColumnId(basePreviewTable)
      : contourDefaultHistogramColumnId(basePreviewTable)
    : null;
  const [histogramPhase, setHistogramPhase] = useState<ContourHistogramPhase>(
    requestedBoardState.activeBoardInstance === "histogram" ? "ready" : "configuring"
  );
  const [histogramColumnId, setHistogramColumnId] = useState<string | null>(initialHistogramColumnId);
  const [histogramColumnMenuOpen, setHistogramColumnMenuOpen] = useState(
    requestedBoardState.activeBoardInstance === "histogram" && !initialHistogramColumnId
  );
  const [histogramFilterValue, setHistogramFilterValue] = useState<string | null>(null);
  const [histogramUpdatingTransform, setHistogramUpdatingTransform] = useState(false);
  const [histogramDataOpen, setHistogramDataOpen] = useState(false);
  const [histogramDataLoading, setHistogramDataLoading] = useState(false);
  const [distributionMetricColumnId, setDistributionMetricColumnId] = useState<string | null>(
    contourDefaultDistributionColumnId(basePreviewTable)
  );
  const [distributionSelectedBin, setDistributionSelectedBin] = useState<ContourDistributionBin | null>(null);

  const closeHistogramData = useCallback(() => {
    if (histogramDataTimerRef.current !== null) {
      window.clearTimeout(histogramDataTimerRef.current);
      histogramDataTimerRef.current = null;
    }
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
  }, [histogramDataTimerRef]);

  const resetHistogramBoard = useCallback(() => {
    clearHistogramTimers();
    setHistogramPhase("configuring");
    setHistogramColumnId(null);
    setHistogramColumnMenuOpen(false);
    setHistogramFilterValue(null);
    setHistogramUpdatingTransform(false);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
    setDistributionMetricColumnId(contourDefaultDistributionColumnId(basePreviewTable));
    setDistributionSelectedBin(null);
  }, [basePreviewTable, clearHistogramTimers]);

  const resetHistogramBoardForState = useCallback((boardState: ContourAnalysisBoardState, nextTable: DatasetPreviewTable) => {
    clearHistogramTimers();
    setHistogramPhase(boardState.activeBoardInstance === "histogram" ? "ready" : "configuring");
    setHistogramColumnId(boardState.activeBoardInstance === "histogram"
      ? boardState.activeVisualizeBoard === "distribution"
        ? contourDefaultDistributionColumnId(nextTable)
        : contourDefaultHistogramColumnId(nextTable)
      : null);
    setHistogramColumnMenuOpen(false);
    setHistogramFilterValue(null);
    setHistogramUpdatingTransform(false);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
    setDistributionMetricColumnId(contourDefaultDistributionColumnId(nextTable));
    setDistributionSelectedBin(null);
  }, [clearHistogramTimers]);

  function openHistogramColumnConfig() {
    setHistogramPhase("configuring");
    setHistogramColumnId(null);
    setHistogramColumnMenuOpen(true);
  }

  function closeHistogramColumnConfig() {
    clearHistogramTimers();
    setHistogramColumnMenuOpen(false);
    setHistogramPhase(histogramColumnId ? "ready" : "configuring");
  }

  function selectHistogramColumn(columnId: string) {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    clearHistogramTimers();
    setHistogramColumnId(columnId);
    setHistogramColumnMenuOpen(false);
    setHistogramFilterValue(null);
    setHistogramUpdatingTransform(false);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
    setDistributionSelectedBin(null);
    setHistogramPhase("configUpdating");
    histogramConfigTimerRef.current = window.setTimeout(() => {
      histogramConfigTimerRef.current = null;
      setHistogramPhase("loading");
      histogramChartTimerRef.current = window.setTimeout(() => {
        histogramChartTimerRef.current = null;
        setHistogramPhase("ready");
      }, 620);
    }, 640);
  }

  function updateHistogramColumnConfig() {
    if (!histogramColumnId) return;
    selectHistogramColumn(histogramColumnId);
  }

  function applyHistogramFilter(value: string) {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    clearHistogramTimers();
    setHistogramUpdatingTransform(true);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
    histogramTransformTimerRef.current = window.setTimeout(() => {
      histogramTransformTimerRef.current = null;
      setHistogramFilterValue(value);
      setHistogramUpdatingTransform(false);
    }, 720);
  }

  function applyDistributionBin(bin: ContourDistributionBin) {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    clearHistogramTimers();
    setHistogramUpdatingTransform(true);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
    histogramTransformTimerRef.current = window.setTimeout(() => {
      histogramTransformTimerRef.current = null;
      setDistributionSelectedBin(bin);
      setHistogramUpdatingTransform(false);
    }, 720);
  }

  function removeHistogramFilter() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    clearHistogramTimers();
    setHistogramFilterValue(null);
    setHistogramUpdatingTransform(false);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
  }

  function removeDistributionBin() {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    clearHistogramTimers();
    setDistributionSelectedBin(null);
    setHistogramUpdatingTransform(false);
    setHistogramDataOpen(false);
    setHistogramDataLoading(false);
  }

  function selectDistributionMetricColumn(columnId: string | null) {
    if (!canEdit) {
      setNotice(i18n.t("contourAnalysis.viewingModeNotice"));
      return;
    }
    setDistributionMetricColumnId(columnId);
    setDistributionSelectedBin(null);
  }

  function showHistogramData() {
    clearHistogramTimers();
    setHistogramDataOpen(true);
    setHistogramDataLoading(true);
    histogramDataTimerRef.current = window.setTimeout(() => {
      histogramDataTimerRef.current = null;
      setHistogramDataLoading(false);
    }, 780);
  }

  return {
    applyHistogramFilter,
    applyDistributionBin,
    closeHistogramData,
    distributionMetricColumnId,
    distributionSelectedBin,
    histogramColumnId,
    histogramColumnMenuOpen,
    histogramDataLoading,
    histogramDataOpen,
    histogramFilterValue,
    histogramPhase,
    histogramUpdatingTransform,
    closeHistogramColumnConfig,
    openHistogramColumnConfig,
    removeHistogramFilter,
    removeDistributionBin,
    resetHistogramBoard,
    resetHistogramBoardForState,
    selectDistributionMetricColumn,
    selectHistogramColumn,
    setHistogramColumnMenuOpen,
    updateHistogramColumnConfig,
    showHistogramData
  };
}
