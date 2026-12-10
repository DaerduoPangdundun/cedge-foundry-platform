export type PdfComparisonCoverageStats = {
  status: 'complete' | 'partial' | 'missing' | 'invalid';
  scope: 'page_overview' | 'selected_region' | null;
  totalPixels: number | null;
  comparablePixels: number | null;
  uncomparedPixels: number | null;
  comparableFraction: number | null;
  changedPixels: number | null;
  addedPixels: number | null;
  removedPixels: number | null;
  invalidFields: string[];
};

const counters = ['totalPixels', 'comparablePixels', 'changedPixels', 'addedPixels', 'removedPixels'] as const;
type Counter = typeof counters[number];
const emptyCounters = (): Record<Counter, number | null> => ({totalPixels: null, comparablePixels: null, changedPixels: null, addedPixels: null, removedPixels: null});
const own = (record: Record<string, unknown>, key: string) => Object.hasOwn(record, key);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const dimension = (value: unknown): value is number => count(value) && value > 0 && value <= 1280;

/** Interpret statistics already bound to a verified comparison. Never estimate
 * missing coverage from dimensions, regions, exclusions, or added + removed. */
export function readPdfComparisonCoverage(comparison: unknown, width: number, height: number): PdfComparisonCoverageStats {
  const values = emptyCounters(), invalidFields: string[] = [];
  const record = comparison && typeof comparison === 'object' && !Array.isArray(comparison) ? comparison as Record<string, unknown> : null;
  const scope = record && own(record, 'renderScope') && (record.renderScope === 'page_overview' || record.renderScope === 'selected_region') ? record.renderScope : null;
  if (!record) invalidFields.push('comparison');
  if (!dimension(width) || !dimension(height)) invalidFields.push('canvasDimensions');
  const canvasPixels = dimension(width) && dimension(height) ? width * height : null;
  if (record) {
    for (const [key, expected] of [['pixelWidth', width], ['pixelHeight', height]] as const) {
      if (own(record, key) && (!dimension(record[key]) || record[key] !== expected)) invalidFields.push(key);
    }
    for (const key of counters) {
      if (!own(record, key)) continue;
      const value = record[key];
      if (!count(value) || canvasPixels === null || value > canvasPixels) invalidFields.push(key);
      else values[key] = value;
    }
  }
  const {totalPixels, comparablePixels, changedPixels, addedPixels, removedPixels} = values;
  if (totalPixels !== null && totalPixels !== canvasPixels) invalidFields.push('totalPixels');
  if (comparablePixels !== null && totalPixels !== null && comparablePixels > totalPixels) invalidFields.push('comparablePixels');
  for (const key of ['changedPixels', 'addedPixels', 'removedPixels'] as const) {
    if (values[key] !== null && comparablePixels !== null && values[key]! > comparablePixels) invalidFields.push(key);
  }
  // changed is the union of added and removed: their intersection may be nonzero.
  if (changedPixels !== null) {
    if (addedPixels !== null && changedPixels < addedPixels) invalidFields.push('changedPixels');
    if (removedPixels !== null && changedPixels < removedPixels) invalidFields.push('changedPixels');
    if (addedPixels !== null && removedPixels !== null && changedPixels > addedPixels + removedPixels) invalidFields.push('changedPixels');
  }
  if (invalidFields.length) return {status: 'invalid', scope, ...emptyCounters(), uncomparedPixels: null, comparableFraction: null, invalidFields: [...new Set(invalidFields)]};
  return {
    status: totalPixels !== null && comparablePixels !== null && changedPixels !== null ? 'complete' : counters.some(key => values[key] !== null) ? 'partial' : 'missing',
    scope, ...values,
    uncomparedPixels: totalPixels !== null && comparablePixels !== null ? totalPixels - comparablePixels : null,
    comparableFraction: totalPixels !== null && comparablePixels !== null ? comparablePixels / totalPixels : null,
    invalidFields: [],
  };
}
