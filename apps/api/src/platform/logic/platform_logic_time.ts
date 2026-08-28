export function nowIso(): string {
  return new Date().toISOString();
}

export function isoFromMs(value: number): string {
  return new Date(value).toISOString();
}

export function durationBetween(startedAt: string, completedAt: string): number {
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return 0;
  }
  return Math.max(0, end - start);
}
