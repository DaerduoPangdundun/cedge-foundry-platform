import type {CadRegionLoop} from '#shared/cad-region';
import type {CadDrawingSourceHatchGeometry} from './cadDrawingSourceHatchEvidence';

export type CadDrawingSourceRegionGeometry = Omit<CadDrawingSourceHatchGeometry, 'sourcePattern' | 'sourceReconstruction'> & {
  readonly sourceDxf: Readonly<{handle: string; layer: string; owner: string; version: number}>;
  readonly sourcePattern?: never;
};
export type CadDrawingSourceRegionEvidence = CadDrawingSourceRegionGeometry & {
  readonly handle: string;
  readonly entityId: string;
  readonly layer: string;
  readonly scaleToMetres: number;
  readonly unitSource: string;
  readonly quantityIds: readonly string[];
};
type Unsupported = {readonly reason: 'unsupported-geometry'; readonly message: string};
function fail(message: string): never {
  throw Error(`Invalid source REGION evidence: ${message}`);
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('expected an object');
  return value as Record<string, unknown>;
}
function finite(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fail('expected a finite source coordinate');
  return value;
}
function text(value: unknown, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && !value.length) || value.length > 512 || /[\u0000-\u001f\u007f]/u.test(value)) return fail('invalid source identity');
  return value;
}
function point(value: unknown, size: number): number[] {
  if (!Array.isArray(value) || value.length !== size || Array.from({length: size}, (_, index) => index).some(index => !Object.hasOwn(value, index))) return fail('expected a dense source point');
  return value.map(finite);
}

/** A horizontal SAT line loop retains its authored XY coordinates. Body XY
 * translation remains separate. The native WCS plane Z already includes the
 * body translation, while the scene walker owns every outer INSERT transform. */
export function cadReadDrawingSourceRegionGeometry(
  geometryJson: unknown,
  expected?: Readonly<{handle: string; layer: string}>,
): CadDrawingSourceRegionGeometry | Unsupported {
  let decoded: unknown;
  try { decoded = typeof geometryJson === 'string' ? JSON.parse(geometryJson) : undefined; }
  catch { return fail('malformed geometry JSON'); }
  const geometry = object(decoded);
  if (geometry.type !== 'REGION') return fail('REGION geometry type mismatch');
  const boundary = object(geometry.boundary);
  if (geometry.modelerDerivedBoundary !== true || boundary.representation !== 'sat_linear_loop'
    || boundary.proof !== 'complete_single_planar_line_loop_sat_v1' || boundary.closed !== true) {
    return Object.freeze({reason: 'unsupported-geometry', message: 'A complete native single planar SAT line-loop certificate is required.'});
  }
  const dxf = object(geometry.dxf);
  const sourceDxf = Object.freeze({handle: text(dxf.handle), layer: text(dxf.layer), owner: text(dxf.owner, true), version: finite(dxf.version)});
  if (!/^[A-F0-9]{1,16}$/u.test(sourceDxf.handle)) return fail('invalid original REGION handle');
  if (expected && (sourceDxf.handle !== expected.handle || sourceDxf.layer !== expected.layer)) return fail('source REGION identity contradicts its bound native row');
  if (finite(geometry.area) < 0 || finite(geometry.length) < 0) return fail('negative source measurement');
  const translation = point(boundary.bodyTranslation, 3);
  const source = boundary.sourcePointsXY, placed = boundary.pointsWcs;
  if (!Array.isArray(source) || source.length < 3 || source.length > 100000 || !Array.isArray(placed) || placed.length !== source.length) return fail('source boundary vertex inventory mismatch');
  let plane: number | undefined;
  const points = Array.from(source, (value, index) => {
    if (!Object.hasOwn(source, index) || !Object.hasOwn(placed, index)) return fail('sparse source boundary inventory');
    const xy = point(value, 2), xyz = point(placed[index], 3);
    if (xy[0]! + translation[0]! !== xyz[0] || xy[1]! + translation[1]! !== xyz[1]) return fail('native body placement contradicts original SAT coordinates');
    plane ??= xyz[2]!;
    if (xyz[2] !== plane) return fail('the native line-loop certificate is not horizontal');
    return Object.freeze([xy[0]!, xy[1]!] as const);
  });
  const loop: CadRegionLoop = Object.freeze({id: 'source-loop-0', points: Object.freeze(points), bulges: Object.freeze(Array(points.length).fill(0) as number[])});
  return Object.freeze({
    loops: Object.freeze([loop]), hatchStyle: 0,
    elevationOcs: Object.freeze([0, 0, plane!] as const), extrusion: Object.freeze([0, 0, 1] as const),
    sourceCoordinateTranslation: Object.freeze([translation[0]!, translation[1]!] as const), sourceDxf,
  });
}
