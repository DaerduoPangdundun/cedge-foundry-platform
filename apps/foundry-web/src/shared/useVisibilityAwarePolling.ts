import { useEffect, useRef } from "react";

export type VisibilityAwarePollingOptions = {
  enabled: boolean;
  intervalMs: number;
  poll: (signal: AbortSignal) => Promise<void>;
  onError?: (error: unknown) => void;
  leading?: boolean;
  pauseWhenHidden?: boolean;
  requestKey?: unknown;
};

/**
 * Runs one poll at a time, suspends background work while the page is hidden,
 * and aborts transport when the owner is disabled or unmounted.
 */
export function useVisibilityAwarePolling({
  enabled,
  intervalMs,
  poll,
  onError,
  leading = true,
  pauseWhenHidden = true,
  requestKey
}: VisibilityAwarePollingOptions): void {
  const pollRef = useRef(poll);
  const onErrorRef = useRef(onError);
  pollRef.current = poll;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!enabled) return undefined;

    let disposed = false;
    let timeout: number | undefined;
    let controller: AbortController | undefined;

    const clearScheduledPoll = () => {
      if (timeout === undefined) return;
      window.clearTimeout(timeout);
      timeout = undefined;
    };
    const schedulePoll = () => {
      if (disposed || (pauseWhenHidden && document.visibilityState === "hidden")) return;
      clearScheduledPoll();
      timeout = window.setTimeout(() => void runPoll(), intervalMs);
    };
    const runPoll = async () => {
      if (disposed || controller || (pauseWhenHidden && document.visibilityState === "hidden")) return;
      const activeController = new AbortController();
      controller = activeController;
      try {
        await pollRef.current(activeController.signal);
      } catch (error) {
        if (!activeController.signal.aborted) onErrorRef.current?.(error);
      } finally {
        if (controller === activeController) {
          controller = undefined;
          schedulePoll();
        }
      }
    };
    const handleVisibilityChange = () => {
      if (!pauseWhenHidden) return;
      if (document.visibilityState === "hidden") {
        clearScheduledPoll();
        const activeController = controller;
        controller = undefined;
        activeController?.abort();
        return;
      }
      void runPoll();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    if (leading) void runPoll();
    else schedulePoll();
    return () => {
      disposed = true;
      clearScheduledPoll();
      const activeController = controller;
      controller = undefined;
      activeController?.abort();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [enabled, intervalMs, leading, pauseWhenHidden, requestKey]);
}
