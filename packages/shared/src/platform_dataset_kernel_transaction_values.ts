export function platformDatasetKernelNonBlankString(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

export function platformDatasetKernelTemporalCursorBlockers(
  value: string | undefined,
  missingBlocker: string,
  invalidBlocker: string
): string[] {
  if (!platformDatasetKernelNonBlankString(value)) return [missingBlocker];
  return platformDatasetKernelValidTemporalCursor(value) ? [] : [`${invalidBlocker}:${value}`];
}

export function platformDatasetKernelValidTemporalCursor(value: string | undefined): value is string {
  return platformDatasetKernelNonBlankString(value) && !Number.isNaN(Date.parse(value));
}

export function platformDatasetKernelOptionalTemporalCursorBlockers(
  value: string | undefined,
  invalidBlocker: string
): string[] {
  if (value === undefined) return [];
  return platformDatasetKernelTemporalCursorBlockers(value, invalidBlocker, invalidBlocker);
}

export function platformDatasetKernelNonNegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

export function platformDatasetKernelOptionalNonNegativeIntegerBlockers(
  value: unknown,
  blocker: string
): string[] {
  return value === undefined || (typeof value === "number" && platformDatasetKernelNonNegativeInteger(value))
    ? []
    : [blocker];
}

export function platformDatasetKernelOptionalNonBlankStringBlockers(
  value: unknown,
  blocker: string
): string[] {
  return value === undefined || platformDatasetKernelNonBlankString(value) ? [] : [blocker];
}
