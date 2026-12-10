import {quantityAdd, quantityDecimal, quantityFormat, quantityMultiply, quantitySubtract} from './quantities/quantity_decimal.js';

const unsigned = String.raw`(?:\d{1,15}(?:\.\d{1,12})?|\.\d{1,12})`;
const signed = `[+-]?${unsigned}`;
const diameter = String.raw`(?:%%[cC]|[Øø⌀Φφ])`;
const nominal = `(?:<>|${unsigned})`;
const fitPattern = new RegExp(`^(${diameter})?\\s*(${nominal})\\s*(([A-Za-z]{1,2})([0-9]{1,2}))$`, 'u');
const symmetricPattern = new RegExp(`^(${diameter})?\\s*(${nominal})\\s*(?:%%[pP]|±)\\s*(${unsigned})$`, 'u');
const stackedPattern = new RegExp(String.raw`^(${diameter})?\s*(${nominal})\s*\\S\s*(${signed})\s*\^\s*(${signed})\s*;$`, 'u');
const limitPattern = new RegExp(String.raw`^(?:(?:LIMITS?|极限尺寸)\s*[:：]?\s*(${diameter})?|(${diameter}))\s*\\S\s*(${unsigned})\s*\^\s*(${unsigned})\s*;$`, 'iu');
const chamferPattern = new RegExp(String.raw`^(?:(?:CHAMFER|倒角)\s*[:：]?\s*)?(${unsigned})\s*[x×]\s*(${unsigned})\s*(?:%%d|°)$`, 'iu');
const fitLetters = new Set('A B C CD D E EF F FG G H JS J K M N P R S T U V X Y Z ZA ZB ZC'.split(' '));

function mechanicalDecimal(value: string) {
  return quantityDecimal(value.replace(/^([+-]?)\./u, (_, sign: string) => `${sign}0.`));
}

function readMechanicalDeclaration(rawText: string) {
  const text = rawText.replace(/^(?:\\A[012];\s*)/u, '').replace(/\\~/gu, ' ').replace(/−/gu, '-').trim();
  const fit = fitPattern.exec(text);
  if (fit) {
    const [, prefix, value, code, letters, grade] = fit;
    const upperCase = letters === letters!.toUpperCase();
    if (!fitLetters.has(letters!.toUpperCase()) || Number(grade) > 18 || (!upperCase && letters !== letters!.toLowerCase())) return;
    return { kind: 'tolerance_class' as const, diameterMarked: Boolean(prefix),
      declaredNominal: value === '<>' ? null : value!, usesMeasurementPlaceholder: value === '<>',
      fitCode: code!, toleranceZone: letters!, grade: grade!, classBasis: upperCase ? 'hole' : 'shaft' };
  }
  const deviations = stackedPattern.exec(text) ?? symmetricPattern.exec(text);
  if (deviations) {
    const [, prefix, value, upper, lower] = deviations;
    const upperDeviation = lower === undefined ? `+${upper}` : upper!;
    const lowerDeviation = lower ?? `-${upper}`;
    const high = mechanicalDecimal(upperDeviation), low = mechanicalDecimal(lowerDeviation);
    if (high.n * low.d < low.n * high.d) return;
    const declaredNominal = value === '<>' ? null : value!;
    const center = declaredNominal === null ? null : mechanicalDecimal(declaredNominal);
    return { kind: 'deviations' as const, diameterMarked: Boolean(prefix),
      declaredNominal, usesMeasurementPlaceholder: value === '<>', upperDeviation, lowerDeviation,
      declaredLimits: center === null ? null : {
        minimum: quantityFormat(quantityAdd(center, low), 12), maximum: quantityFormat(quantityAdd(center, high), 12),
      } };
  }
  const limits = limitPattern.exec(text);
  if (limits) {
    const [, labelledDiameter, diameterOnly, maximum, minimum] = limits;
    const high = mechanicalDecimal(maximum!), low = mechanicalDecimal(minimum!);
    if (high.n * low.d < low.n * high.d) return;
    return { kind: 'limit_dimension' as const, diameterMarked: Boolean(labelledDiameter || diameterOnly),
      declaredLimits: { minimum: minimum!, maximum: maximum! } };
  }
  const chamfer = chamferPattern.exec(text);
  if (chamfer && Number.isFinite(Number(chamfer[1])) && Number(chamfer[1]) > 0 &&
      Number(chamfer[2]) > 0 && Number(chamfer[2]) < 90) {
    return { kind: 'chamfer' as const, declaredWidth: chamfer[1]!, declaredAngleDegrees: chamfer[2]! };
  }
}

function reviewNativeMeasurement(row: Record<string,string>, rawGeometry: string | undefined, sourceSha256: string,
  limits: {minimum: string; maximum: string}) {
  if (!row.measurement || !/^\d{1,3}$/u.test(row.dimensionType ?? '') ||
      ![0,1,3,4].includes(Number(row.dimensionType) & 15) || !rawGeometry || rawGeometry.length > 131072) {
    return { status: 'comparison_basis_unresolved' as const };
  }
  try {
    const style = JSON.parse(rawGeometry)?.effectiveStyle;
    if (style?.method !== 'dimension-effective-source-style-v1' || style.sourceDrawingSha256 !== sourceSha256 ||
        style.baseStyleIdentityResolved !== true || !['absent','decoded_source_pairs'].includes(style.overrideSyntaxStatus) ||
        !Array.isArray(style.parameters)) {
      return { status: 'comparison_basis_unresolved' as const };
    }
    const parameters = style.parameters as Array<{name?: string; status?: string; numericValue?: number}>;
    const scale = parameters.find(item => item.name === 'DIMLFAC');
    const format = parameters.find(item => item.name === 'DIMLUNIT');
    const alternate = parameters.find(item => item.name === 'DIMALT');
    if (scale?.status !== 'explicit' || typeof scale.numericValue !== 'number' || !(scale.numericValue > 0) ||
        format?.status !== 'explicit' || format.numericValue !== 2 || alternate?.status !== 'explicit' || alternate.numericValue !== 0) {
      return { status: 'comparison_basis_unresolved' as const };
    }
    const scaled = quantityMultiply(quantityDecimal(row.measurement), quantityDecimal(String(scale.numericValue)));
    const deltaLow = quantitySubtract(scaled, mechanicalDecimal(limits.minimum));
    const deltaHigh = quantitySubtract(scaled, mechanicalDecimal(limits.maximum));
    return { status: deltaLow.n < 0n ? 'below_declared_minimum' as const
      : deltaHigh.n > 0n ? 'above_declared_maximum' as const : 'within_declared_limits' as const,
      dimensionScale: scale.numericValue, scaledNativeMeasurement: quantityFormat(scaled, 15) };
  } catch {
    return { status: 'comparison_basis_unresolved' as const };
  }
}

export function reviewCadMechanicalDimensions(records: readonly Record<string, string>[], sourceSha256: string, sourceSnapshotId: string,
  sourceTable: 'dimensions' | 'texts', geometryRows: readonly (string | undefined)[] = []) {
  const items = records.flatMap((row, index) => {
    if (!row.handle || !row.text) return [];
    const declaration = readMechanicalDeclaration(row.text);
    if (!declaration) return [];
    if (sourceTable === 'texts' && (declaration.kind !== 'tolerance_class' ||
        !declaration.diameterMarked || declaration.usesMeasurementPlaceholder)) return [];
    const measurementComparison = sourceTable === 'dimensions' && 'declaredLimits' in declaration && declaration.declaredLimits
      ? reviewNativeMeasurement(row, geometryRows[index], sourceSha256, declaration.declaredLimits) : null;
    return [{ handle: row.handle, entityId: row.entityId ?? null, layer: row.layer ?? null, rawText: row.text,
      nativeMeasurement: row.measurement || null, storedActualMeasurement: row.actualMeasurement || null, declaration, measurementComparison }];
  });
  if (items.length) return { sourceSha256, sourceSnapshotId, sourceTable, quantityEligible: false, items };
}
