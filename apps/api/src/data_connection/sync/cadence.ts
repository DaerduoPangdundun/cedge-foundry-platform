export function nextDataConnectionCadenceRunAt(
  scheduledAt: string,
  now: string,
  intervalMs: number
): string {
  const scheduledMs = Date.parse(scheduledAt);
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs) || !Number.isFinite(intervalMs) || intervalMs <= 0) return scheduledAt;
  if (Number.isFinite(scheduledMs) && scheduledMs > nowMs) return new Date(scheduledMs).toISOString();
  if (!Number.isFinite(scheduledMs)) return new Date(nowMs + intervalMs).toISOString();

  const elapsedIntervals = Math.floor((nowMs - scheduledMs) / intervalMs) + 1;
  const nextMs = scheduledMs + elapsedIntervals * intervalMs;
  return new Date(nextMs).toISOString();
}
