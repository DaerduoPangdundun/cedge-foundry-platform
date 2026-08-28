import { useVisibilityAwarePolling } from "../../../../shared/useVisibilityAwarePolling";

export type UseMapLatestPollingOptions = {
  enabled: boolean;
  intervalSeconds: number;
  refresh: (signal: AbortSignal) => Promise<void>;
  onError?: (error: unknown) => void;
};

export function useMapLatestPolling({
  enabled,
  intervalSeconds,
  refresh,
  onError
}: UseMapLatestPollingOptions) {
  useVisibilityAwarePolling({
    enabled,
    intervalMs: intervalSeconds * 1_000,
    poll: refresh,
    onError,
    requestKey: refresh
  });
}
