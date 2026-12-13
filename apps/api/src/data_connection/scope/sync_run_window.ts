// Date.parse normalizes the time zone but truncates the last three digits of
// PostgreSQL's microsecond precision. Compare those only for millisecond ties.
function submillisecondDigits(instant: string): string {
  const fraction = /\.(\d+)/.exec(instant)?.[1] ?? "";
  return fraction.slice(3, 6).padEnd(3, "0");
}

export function syncRunFinishedAfter(finishedAt: string, finishedAfter?: string): boolean {
  if (finishedAfter === undefined) return true;
  const end = Date.parse(finishedAt);
  const bound = Date.parse(finishedAfter);
  if (!Number.isFinite(end) || !Number.isFinite(bound)) {
    throw new Error("Invalid timestamp in Data Connection sync run completion window.");
  }
  return end > bound || (end === bound && submillisecondDigits(finishedAt) > submillisecondDigits(finishedAfter));
}
