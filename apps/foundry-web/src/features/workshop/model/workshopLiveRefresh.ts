/** Refresh idle live views; callers retain authority over editing and in-flight requests. */
export function startWorkshopLiveRefresh(options: {
  canRefresh: () => boolean;
  refresh: () => void;
  intervalMs?: number;
}): () => void {
  const timer = setInterval(() => {
    if (options.canRefresh()) options.refresh();
  }, options.intervalMs ?? 30_000);
  return () => clearInterval(timer);
}
