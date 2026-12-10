export const CAD_IES_MAX_BYTES = 384 * 1024;
const maxAngles = 721;
const maxSamples = 65536;
const maxIntensity = 1e12;
const maxGain = 1e6;

export type CadIesProfile = Readonly<{
  name: string;
  source: string;
  mode: 'relative' | 'candela';
  gain: number;
}>;
type CadIesGrid = Readonly<{peak: number; words: Float32Array<ArrayBuffer>}>;

const decoded = new WeakMap<CadIesProfile, CadIesGrid>();
const numberToken = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu;
const isCount = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
const isBoundary = (value: number, edge: number) => Math.abs(value - edge) < 1e-4;
const invalid = () => { throw Error('Invalid or unsupported IES photometry.'); };

function angles(values: number[], min: number, max: number) {
  const result = Float32Array.from(values, value => isBoundary(value, Math.round(value / 90) * 90) ? Math.round(value / 90) * 90 : value);
  if (result.some((value, i) => value < min || value > max || (i > 0 && value <= result[i - 1]!))) invalid();
  return result;
}

function decode(source: string): CadIesGrid {
  if (!source || source.length > CAD_IES_MAX_BYTES) invalid();
  const tilt = /^\s*TILT\s*=\s*([^\r\n]+)\r?$/imu.exec(source);
  const header = tilt?.[1]?.trim().toUpperCase();
  if (!tilt || header !== 'NONE' && header !== 'INCLUDE') return invalid();
  const tokens = source.slice(tilt.index + tilt[0].length).trim().split(/[\s,]+/u);
  const numbers = tokens.map(token => {
    const value = Number(token);
    return numberToken.test(token) && Number.isFinite(value) ? value : invalid();
  });
  let offset = 0;
  if (header === 'INCLUDE') {
    const [geometry, count] = numbers;
    if (!isCount(geometry!, 1, 3) || !isCount(count!, 1, maxAngles)) invalid();
    offset = 2 + 2 * count!;
    if (numbers.length < offset) invalid();
    angles(numbers.slice(2, 2 + count!), -180, 180);
    if (numbers.slice(2 + count!, offset).some(value => value < 0)) invalid();
  }
  const [, , candela, verticalCount, horizontalCount, type, units, , , , ballast, photometric] = numbers.slice(offset, offset + 13);
  if (!isCount(type!, 1, 3) || !isCount(units!, 1, 2) || !isCount(verticalCount!, 2, maxAngles)
    || !isCount(horizontalCount!, 1, maxAngles) || verticalCount! * horizontalCount! > maxSamples
    || !(candela! > 0 && ballast! > 0 && photometric! >= 0)) return invalid();
  const scale = candela! * ballast! * (photometric || 1);
  const verticalStart = offset + 13, horizontalStart = verticalStart + verticalCount!;
  const valuesStart = horizontalStart + horizontalCount!;
  if (numbers.length !== valuesStart + horizontalCount! * verticalCount!) return invalid();
  const vertical = angles(numbers.slice(verticalStart, horizontalStart), type === 1 ? 0 : -90, type === 1 ? 180 : 90);
  const measured = angles(numbers.slice(horizontalStart, valuesStart), type === 1 ? 0 : -90, type === 1 ? 360 : 90);
  const first = measured[0]!, last = measured[measured.length - 1]!;
  let seam = false;
  if (type === 1 && measured.length > 1) {
    const symmetry = first === 0 && (last === 90 || last === 180 || last === 360) || first === 90 && last === 270;
    if (!symmetry) {
      const lastStep = last - measured[measured.length - 2]!;
      seam = first === 0 && last > 180 && isBoundary(360 - last, lastStep);
      if (!seam) return invalid();
    }
  }
  const values = numbers.slice(valuesStart);
  let peak = 0;
  for (const value of values) {
    if (value < 0) invalid();
    peak = Math.max(peak, value);
  }
  const peakCandela = peak * scale;
  if (!Number.isFinite(peakCandela) || peakCandela > maxIntensity || peak > 0 && peakCandela <= 0) return invalid();
  const rowCount = measured.length + Number(seam);
  const words = new Float32Array(3 + rowCount + vertical.length + rowCount * vertical.length);
  words.set([rowCount, vertical.length, type!]);
  words.set(measured, 3);
  if (seam) words[3 + measured.length] = 360;
  words.set(vertical, 3 + rowCount);
  const start = 3 + rowCount + vertical.length, denominator = peak || 1;
  for (let i = 0; i < values.length; i++) words[start + i] = values[i]! / denominator;
  if (seam) words.copyWithin(start + values.length, start, start + vertical.length);
  return {peak:peakCandela, words};
}

export function cadIesGrid(profile: CadIesProfile) {
  let grid = decoded.get(profile);
  if (!grid) {
    grid = decode(profile.source);
    decoded.set(profile, grid);
  }
  return grid;
}

export function cadIesGainLimit(peak: number) {
  return Math.min(maxGain, peak ? maxIntensity / peak : maxGain);
}

export function cadReadIesProfile(value: unknown, previous?: CadIesProfile): CadIesProfile | undefined {
  if (previous && value === previous) return previous;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const {name, source, mode, gain} = value as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.length > 96 || /[\x00-\x1f\x7f]/u.test(name)
    || typeof source !== 'string' || !source.length || source.length > CAD_IES_MAX_BYTES
    || (mode !== 'relative' && mode !== 'candela') || typeof gain !== 'number' || gain < 0 || !Number.isFinite(gain)) return;
  try {
    const grid = previous?.source === source ? cadIesGrid(previous) : decode(source);
    if (gain > cadIesGainLimit(grid.peak)) return;
    const result: CadIesProfile = {name:name.trim(),source,mode,gain};
    decoded.set(result, grid);
    return result;
  } catch { return; }
}

export async function cadImportIesProfile(file: File) {
  if (file.size > CAD_IES_MAX_BYTES) return invalid();
  const profile = cadReadIesProfile({name:file.name.trim().slice(0,96), source:await file.text(), mode:'relative',gain:1});
  return profile ?? invalid();
}

/** Coalesce identical embedded photometric data, including lamps duplicated in a saved scene. */
export function cadPackIesProfiles(profiles: Iterable<CadIesProfile>) {
  const offsets = new Map<string, number>();
  const grids: Float32Array<ArrayBuffer>[] = [];
  let size = 0;
  for (const profile of profiles) {
    if (offsets.has(profile.source)) continue;
    const {words} = cadIesGrid(profile);
    offsets.set(profile.source, size);
    grids.push(words);
    size += words.length;
  }
  const words = new Float32Array(size);
  let start = 0;
  for (const grid of grids) {
    words.set(grid, start);
    start += grid.length;
  }
  return {offsets, words};
}
