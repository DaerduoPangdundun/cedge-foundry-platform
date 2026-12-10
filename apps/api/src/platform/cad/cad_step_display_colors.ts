export type StepSurfaceColor = [number, number, number];
export type StepSurfaceColorRange = [number, number, ...StepSurfaceColor];
export const STEP_VIEWPORT_COLOR_RANGE_LIMIT = 512;

export function stepSurfaceColor(value: unknown): value is StepSurfaceColor {
  return Array.isArray(value) && value.length === 3 && [0, 1, 2].every(index =>
    Number.isFinite(value[index]) && value[index] >= 0 && value[index] <= 1);
}

export function stepSurfaceColorRanges(value: unknown, triangleCount: number, budget: number): value is StepSurfaceColorRange[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > Math.min(budget, 256)) return false;
  let lastEnd = 0;
  for (const range of value) {
    if (!Array.isArray(range) || range.length !== 5 || !Number.isSafeInteger(range[0]) || !Number.isSafeInteger(range[1])
      || range[0] < lastEnd || range[1] <= range[0] || range[1] > triangleCount || !stepSurfaceColor(range.slice(2))) return false;
    lastEnd = range[1];
  }
  return true;
}
