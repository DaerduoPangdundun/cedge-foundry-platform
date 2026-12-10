/** Camera-to-world optical orientation, using quaternion XYZW components. */
export type CadViewportOrientation = readonly [x: number, y: number, z: number, w: number];
export type CadViewportOrientationBasis = Readonly<{
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  backward: readonly [number, number, number];
}>;

/** Normalize finite dense tuples without overflow, retaining one sign for q/-q. */
export function cadNormalizeViewportOrientation(value: unknown): CadViewportOrientation | null {
  if (!Array.isArray(value) || value.length !== 4) return null;
  for (let index = 0; index < 4; index++) {
    if (!Object.hasOwn(value, index) || typeof value[index] !== 'number' || !Number.isFinite(value[index])) return null;
  }
  const scale = Math.max(...value.map(Math.abs));
  if (scale === 0) return null;
  const scaled = value.map(component => component / scale);
  const length = Math.hypot(...scaled);
  const sign = (scaled[3] || scaled[0] || scaled[1] || scaled[2]) < 0 ? -1 : 1;
  const normalized = scaled.map(component => component === 0 ? 0 : component / length * sign);
  return Object.freeze([normalized[0], normalized[1], normalized[2], normalized[3]] as const);
}

/** World-space screen axes, including optical roll at every viewing direction. */
export function cadViewportOrientationBasis(value: unknown): CadViewportOrientationBasis | null {
  const orientation = cadNormalizeViewportOrientation(value);
  if (!orientation) return null;
  const [x, y, z, w] = orientation;
  return Object.freeze({
    right: Object.freeze([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)] as const),
    up: Object.freeze([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)] as const),
    backward: Object.freeze([2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)] as const),
  });
}
