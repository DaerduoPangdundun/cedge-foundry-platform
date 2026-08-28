import { useCallback, useRef, useState } from "react";

export type ContourBoardInsertTarget = "default" | "filter" | "findReplace" | "convertTypes";

export function useContourBoardInsertionController() {
  const boardInsertTimerRef = useRef<number | null>(null);
  const [boardInsertPending, setBoardInsertPending] = useState(false);
  const [boardInsertTarget, setBoardInsertTarget] = useState<ContourBoardInsertTarget>("default");

  const clearBoardInsertTimer = useCallback(() => {
    if (boardInsertTimerRef.current !== null) {
      window.clearTimeout(boardInsertTimerRef.current);
      boardInsertTimerRef.current = null;
    }
  }, []);

  const beginBoardInsert = useCallback((target: ContourBoardInsertTarget = "default") => {
    setBoardInsertPending(true);
    setBoardInsertTarget(target);
  }, []);

  const resetBoardInsert = useCallback(() => {
    clearBoardInsertTimer();
    setBoardInsertPending(false);
    setBoardInsertTarget("default");
  }, [clearBoardInsertTimer]);

  const scheduleBoardInsert = useCallback(({
    delayMs,
    onComplete,
    resetTarget = true
  }: {
    delayMs: number;
    onComplete: () => void;
    resetTarget?: boolean;
  }) => {
    clearBoardInsertTimer();
    boardInsertTimerRef.current = window.setTimeout(() => {
      boardInsertTimerRef.current = null;
      setBoardInsertPending(false);
      if (resetTarget) setBoardInsertTarget("default");
      onComplete();
    }, delayMs);
  }, [clearBoardInsertTimer]);

  return {
    beginBoardInsert,
    boardInsertPending,
    boardInsertTarget,
    clearBoardInsertTimer,
    resetBoardInsert,
    scheduleBoardInsert
  };
}
