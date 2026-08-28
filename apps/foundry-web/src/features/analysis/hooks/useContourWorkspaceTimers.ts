import { useCallback, useRef } from "react";

export function useContourWorkspaceTimers() {
  const tableBoardLoadingTimerRef = useRef<number | null>(null);
  const tableBoardReadyTimerRef = useRef<number | null>(null);
  const histogramConfigTimerRef = useRef<number | null>(null);
  const histogramChartTimerRef = useRef<number | null>(null);
  const histogramTransformTimerRef = useRef<number | null>(null);
  const histogramDataTimerRef = useRef<number | null>(null);
  const tableDataTimerRef = useRef<number | null>(null);
  const multiColumnApplyTimerRef = useRef<number | null>(null);
  const findReplaceSaveTimerRef = useRef<number | null>(null);

  const clearTableBoardPhaseTimers = useCallback(() => {
    [tableBoardLoadingTimerRef, tableBoardReadyTimerRef].forEach((timerRef) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    });
  }, []);

  const clearHistogramTimers = useCallback(() => {
    [
      histogramConfigTimerRef,
      histogramChartTimerRef,
      histogramTransformTimerRef,
      histogramDataTimerRef
    ].forEach((timerRef) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    });
  }, []);

  const clearTableDataTimer = useCallback(() => {
    if (tableDataTimerRef.current !== null) {
      window.clearTimeout(tableDataTimerRef.current);
      tableDataTimerRef.current = null;
    }
  }, []);

  const clearMultiColumnApplyTimer = useCallback(() => {
    if (multiColumnApplyTimerRef.current !== null) {
      window.clearTimeout(multiColumnApplyTimerRef.current);
      multiColumnApplyTimerRef.current = null;
    }
  }, []);

  const clearFindReplaceSaveTimer = useCallback(() => {
    if (findReplaceSaveTimerRef.current !== null) {
      window.clearTimeout(findReplaceSaveTimerRef.current);
      findReplaceSaveTimerRef.current = null;
    }
  }, []);

  const clearWorkspaceTimers = useCallback(() => {
    clearTableBoardPhaseTimers();
    clearHistogramTimers();
    clearTableDataTimer();
    clearMultiColumnApplyTimer();
    clearFindReplaceSaveTimer();
  }, [
    clearFindReplaceSaveTimer,
    clearHistogramTimers,
    clearMultiColumnApplyTimer,
    clearTableBoardPhaseTimers,
    clearTableDataTimer
  ]);

  return {
    clearFindReplaceSaveTimer,
    clearHistogramTimers,
    clearMultiColumnApplyTimer,
    clearTableBoardPhaseTimers,
    clearTableDataTimer,
    clearWorkspaceTimers,
    findReplaceSaveTimerRef,
    histogramChartTimerRef,
    histogramConfigTimerRef,
    histogramDataTimerRef,
    histogramTransformTimerRef,
    multiColumnApplyTimerRef,
    tableBoardLoadingTimerRef,
    tableBoardReadyTimerRef,
    tableDataTimerRef
  };
}
