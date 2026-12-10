type CadMatrix = [number, number, number, number, number, number];

export type CadSpatialEntity = [string, string, number, number, unknown[]];
export type CadSpatialScene = { version: "cad-scene.v2"; layers: string[]; model: CadSpatialEntity[];
  blocks: [string, string, [number, number, number], CadSpatialEntity[]][] };
/** Source ancestry of one placed INSERT occurrence, including array cells. */
export type CadAncestorInstance = {
  key: string; handle: string; entityType: string; blockName: string; ordinal: number; rows: number; columns: number;
};
/** Already placed XYZ in raw source units. No conversion, authorization or solid/quantity claim. */
export type CadPlacedSpatialPrimitive =
  | readonly ["L3", number, number, number, number, number, number]
  | readonly ["D3", number, number, number]
  | readonly ["P3", readonly number[], boolean]
  | readonly ["S3" | "F3", readonly number[]]
  | readonly ["M3", readonly number[], readonly number[]]
  | readonly ["H3", readonly (readonly number[])[]]
  | readonly ["G3", readonly [number, number, number], readonly [number, number, number], readonly [number, number, number], readonly unknown[]];
export type CadSpatialPlaneWriter = (u: number, v: number, du: number, dv: number, out: number[], offset: number) => void;
export type CadSpatialPlaneWriterFactory = (anchorUV?: readonly [number, number]) => CadSpatialPlaneWriter;
export type CadSpatialSourcePlaneWriterFactory = (frame:{origin:readonly[number,number,number];xAxis:readonly[number,number,number];yAxis:readonly[number,number,number]},anchorUV?:readonly[number,number],referenceOriginRaw?:readonly[number,number,number])=>{write:CadSpatialPlaneWriter;xAxis:readonly[number,number,number];yAxis:readonly[number,number,number]};
export interface CadPlacedSpatialEntity {
  readonly entity: readonly [string, string, number, number, CadPlacedSpatialPrimitive];
  readonly ancestorLayers: readonly number[];
  readonly ancestorHandles: readonly string[];
  readonly ancestorInstances: readonly Readonly<CadAncestorInstance>[];
  readonly sourceInstanceKey: string;
  /** Compound child identity within the existing entity occurrence, not an authorization token. */
  readonly primitivePath: readonly number[];
  readonly primitiveKey: string;
  /** Opt-in display-coordinate evaluator retaining the native G3 frame and parent anchor. */
  readonly createPlaneWriter?: CadSpatialPlaneWriterFactory;
  /** Caller supplies the identity-bound native source plane for a planar boundary. */
  readonly createSourcePlaneWriter?: CadSpatialSourcePlaneWriterFactory;
}
/** Opt-in validated native mesh reference, not a placed primitive. Source arrays
 * are borrowed from an immutable owned scene; only projection creates XYZ data. */
export interface CadDeferredSpatialMesh extends Omit<CadPlacedSpatialEntity,'entity'|'createPlaneWriter'|'createSourcePlaneWriter'> {
 readonly header:readonly[string,string,number,number];
 readonly createSourcePlaneWriter?:CadSpatialSourcePlaneWriterFactory;
 readonly coordinateCount:number;
 readonly triangles:readonly number[];
 projectCoordinates():number[];
}

type XYZ = [number, number, number];
/** Anchored affine: outputOrigin + linear * (point - inputOrigin).
 * Keep a block's native base separate; folding it into translation loses local deltas. */
type Matrix3 = {linear: number[]; inputOrigin: XYZ; outputOrigin: XYZ; outputRemainder?: XYZ; outputSteps?: readonly XYZ[]};
const IDENTITY3: Matrix3 = {linear: [1, 0, 0, 0, 1, 0, 0, 0, 1], inputOrigin: [0, 0, 0], outputOrigin: [0, 0, 0]};
const IDENTITY2: CadMatrix = [1, 0, 0, 1, 0, 0];
const MAX_VISITS = 1_000_000;
function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`CAD spatial scene: ${message}`);
}
function numbers(value: unknown, length?: number): number[] {
  requireValue(Array.isArray(value) && (length === undefined || value.length === length)
    && value.every(n => typeof n === "number" && Number.isFinite(n)), "finite coordinates required");
  return value;
}
function xyz(value: unknown): XYZ { return numbers(value, 3) as XYZ; }
function scaledDelta(scale: number, value: number, base: number, delta: number): number {
  if (scale === 0) return 0;
  // A finite input pair can have an overflowing difference but a finite scaled delta.
  return Number.isFinite(delta) ? scale * delta : scale * value - scale * base;
}
/** Error-free subtraction residual for finite differences; overflowing differences
 * use scaledDelta's expanded path instead of propagating a NaN residual. */
function differenceError(value: number, base: number, delta: number): number {
  if (!Number.isFinite(delta)) return 0;
  const virtual = delta - value;
  return (value - (delta - virtual)) + (-base - virtual);
}
/** Shared by points, packed coordinates and G3 frames; XY also validates placed Z.
 * Writes directly into the output array to avoid per-vertex temporary XYZ arrays. */
function writePoint(m: Matrix3, x: number, y: number, z: number, output: number[], offset: number, dimensions: 2 | 3, direction = false, steps?: readonly XYZ[], remainder?: XYZ): void {
  const base = direction ? IDENTITY3.inputOrigin : m.inputOrigin;
  const dx = x - base[0], dy = y - base[1], dz = z - base[2];
  const ex = differenceError(x, base[0], dx), ey = differenceError(y, base[1], dy), ez = differenceError(z, base[2], dz);
  const inputSteps = direction ? undefined : steps;
  for (let row = 0; row < 3; row++) {
    const a = m.linear[row * 3]!, b = m.linear[row * 3 + 1]!, c = m.linear[row * 3 + 2]!, origin = direction ? 0 : m.outputOrigin[row]!;
    // Axis-aligned rows without low input/output terms need only one product
    // and one addition. Keep its TwoSum residual when composing, while packed
    // public vertices avoid the general compensated dot-product loop.
    if (!(inputSteps?.length) && ex === 0 && ey === 0 && ez === 0 && (direction || !m.outputRemainder?.[row])
      && Number(a !== 0) + Number(b !== 0) + Number(c !== 0) <= 1) {
      const product = a !== 0 ? scaledDelta(a, x, base[0], dx) : b !== 0 ? scaledDelta(b, y, base[1], dy) : scaledDelta(c, z, base[2], dz);
      const value = product + origin;
      if (Number.isFinite(value)) {
        if (row < dimensions) output[offset + row] = value;
        if (remainder) {const virtual = value - product; remainder[row] = (product - (value - virtual)) + (origin - virtual);}
        continue;
      }
    }
    let sum = 0, correction = 0;
    // Neumaier summation retains small array steps across opposing large terms.
    // Keep each parent-space step separate: neither child axes nor a rounded
    // origin+step may consume it before the parent placement is evaluated.
    for (let term = 0; term < 8 + (inputSteps?.length ?? 0) * 3; term++) {
      let value: number;
      if (term === 0) value = scaledDelta(a, x, base[0], dx);
      else if (term === 1) value = scaledDelta(b, y, base[1], dy);
      else if (term === 2) value = scaledDelta(c, z, base[2], dz);
      else if (term === 3) value = a * ex;
      else if (term === 4) value = b * ey;
      else if (term === 5) value = c * ez;
      else if (term === 6) value = origin;
      else if (term === 7) value = direction ? 0 : m.outputRemainder?.[row] ?? 0;
      else {const index = term - 8, axis = index % 3; value = m.linear[row * 3 + axis]! * inputSteps![Math.floor(index / 3)]![axis]!;}
      if (value === 0) continue;
      const next = sum + value;
      if (!Number.isFinite(next)) {sum = next; correction = 0; break;}
      correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
      sum = next;
    }
    let value = sum + correction, low = 0;
    // Preserve finite results previously expressible by the expanded affine when an
    // anchored product overflows and cancels with the output origin. Never use this
    // less precise ordering for a finite anchored result.
    if (!Number.isFinite(value)) {
      value = a * x + b * y + c * z + (origin - a * base[0] - b * base[1] - c * base[2]);
      value += direction ? 0 : m.outputRemainder?.[row] ?? 0;
      for (const step of inputSteps ?? []) value += a * step[0] + b * step[1] + c * step[2];
    } else {
      // General TwoSum normalization preserves the low translation for the next
      // composition; only the final public XYZ output rounds it to one double.
      const virtual = value - sum;
      low = (sum - (value - virtual)) + (correction - virtual);
    }
    requireValue(Number.isFinite(value) && Number.isFinite(low), "finite coordinates required");
    if (row < dimensions) output[offset + row] = value;
    if (remainder) remainder[row] = low;
  }
}
function point(m: Matrix3, p: XYZ, direction = false, steps?: readonly XYZ[]): XYZ {
  const result: XYZ = [0, 0, 0];
  writePoint(m, p[0], p[1], p[2], result, 0, 3, direction, steps);
  return result;
}
function compose(parent: Matrix3, child: Matrix3): Matrix3 {
  const outputOrigin: XYZ = [0, 0, 0], outputRemainder: XYZ = [0, 0, 0];
  const steps = [...child.outputSteps ?? []];
  if (child.outputRemainder?.some(value => value !== 0)) steps.push(child.outputRemainder);
  writePoint(parent, child.outputOrigin[0], child.outputOrigin[1], child.outputOrigin[2], outputOrigin, 0, 3, false, steps, outputRemainder);
  return {linear: numbers([0, 1, 2].flatMap(r => [0, 1, 2].map(c =>
    parent.linear[r * 3]! * child.linear[c]! + parent.linear[r * 3 + 1]! * child.linear[c + 3]!
    + parent.linear[r * 3 + 2]! * child.linear[c + 6]!)), 9),
    inputOrigin: child.inputOrigin, outputOrigin, outputRemainder};
}
function count(value: unknown): number {
  requireValue(typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 10000, "invalid INSERT count");
  return value;
}
function insertMatrix(value: unknown, base: XYZ, row: number, column: number): Matrix3 {
  requireValue(value && typeof value === "object" && !Array.isArray(value), "missing INSERT frame");
  const f = value as Record<string, unknown>;
  requireValue(f.contract === "insert_block_delta_to_parent_xyz_v1", "unknown INSERT frame contract");
  const origin = xyz(f.origin), x = xyz(f.xAxis), y = xyz(f.yAxis), z = xyz(f.zAxis);
  const rowStep = xyz(f.rowStep), columnStep = xyz(f.columnStep);
  return {linear: [0, 1, 2].flatMap(i => [x[i]!, y[i]!, z[i]!]), inputOrigin: base, outputOrigin: origin,
    outputSteps: [xyz(rowStep.map(value => row * value)), xyz(columnStep.map(value => column * value))]};
}
function projectedPoints(m: Matrix3, value: unknown, minimum: number, dimensions: 2 | 3 = 2): number[] {
  const coords = numbers(value);
  requireValue(coords.length % 3 === 0 && coords.length >= minimum * 3, "invalid XYZ vertex sequence");
  const projected = new Array<number>(coords.length / 3 * dimensions);
  for (let i = 0, output = 0; i < coords.length; i += 3, output += dimensions) {
    writePoint(m, coords[i]!, coords[i + 1]!, coords[i + 2]!, projected, output, dimensions);
  }
  return projected;
}
function planarPrimitive(value: unknown): unknown[] {
  requireValue(Array.isArray(value), "planar primitive required");
  const p = value, tag = p[0];
  function vertices(value: unknown, minimum: number, multiple = 2): number[] {
    const result = numbers(value);
    requireValue(result.length >= minimum * 2 && result.length % multiple === 0, "invalid planar vertices");
    return result;
  }
  if (tag === "L" || tag === "D") numbers(p.slice(1), tag === "L" ? 4 : 2);
  else if (tag === "C" || tag === "A") {
    numbers(p.slice(1), tag === "C" ? 3 : 5);
    requireValue((p[3] as number) > 0, "positive radius required");
  } else if (tag === "R") {
    const [, , outer, inner] = numbers(p.slice(1), 4);
    requireValue(outer! > 0 && inner! >= 0 && inner! < outer!, "invalid filled ring radii");
  } else if (tag === "P" || tag === "S" || tag === "F") {
    vertices(p[1], tag === "F" ? 3 : 2, tag === "S" ? 4 : 2);
    if (tag === "P") requireValue(typeof p[2] === "boolean", "polyline closure required");
  } else if (tag === "H") {
    requireValue(Array.isArray(p[1]) && p[1].length > 0, "hatch paths required");
    p[1].forEach(path => vertices(path, 2));
  } else if (tag === "M") {
    const coords = vertices(p[1], 3), triangles = numbers(p[2]);
    requireValue(triangles.length > 0 && triangles.length % 3 === 0 && triangles.every(i =>
      Number.isSafeInteger(i) && i >= 0 && i < coords.length / 2), "invalid mesh triangle index");
  } else if (tag === "T") {
    numbers(p.slice(1, 3), 2);
    requireValue(typeof p[3] === "string" && p.length >= 6 && p.length <= 11, "invalid text primitive");
    numbers(p.slice(4));
    requireValue((p[4] as number) > 0, "positive text height required");
  } else requireValue(false, "unsupported planar primitive");
  return p;
}
function projectPrimitive(p: unknown[], matrix: Matrix3, placedXYZ = false): { primitive: unknown[]; matrix: CadMatrix } {
  const tag = p[0];
  const dimensions = placedXYZ ? 3 : 2;
  if (tag === "L3") return { primitive: [placedXYZ ? "L3" : "L", ...projectedPoints(matrix, numbers(p.slice(1), 6), 2, dimensions)], matrix: IDENTITY2 };
  if (tag === "D3") return { primitive: [placedXYZ ? "D3" : "D", ...point(matrix, xyz(p.slice(1))).slice(0, dimensions)], matrix: IDENTITY2 };
  if (tag === "P3" || tag === "S3" || tag === "F3") {
    if (tag === "P3") requireValue(typeof p[2] === "boolean", "polyline closure required");
    const coords = numbers(p[1]);
    if (tag === "S3") requireValue(coords.length % 6 === 0, "segment endpoints must be paired");
    if (tag === "S3" && coords.length === 0) return { primitive: [placedXYZ ? "S3" : "S", []], matrix: IDENTITY2 };
    return { primitive: [placedXYZ ? tag : String(tag).slice(0, 1), projectedPoints(matrix, coords, tag === "F3" ? 3 : 2, dimensions), ...(tag === "P3" ? [p[2]] : [])], matrix: IDENTITY2 };
  }
  if (tag === "H3") {
    requireValue(Array.isArray(p[1]), "hatch paths required");
    return { primitive: [placedXYZ ? "H3" : "H", p[1].map(path => projectedPoints(matrix, path, 2, dimensions))], matrix: IDENTITY2 };
  }
  if (tag === "M3") {
    const coords = projectedPoints(matrix, p[1], 3, dimensions), triangles = numbers(p[2]);
    requireValue(triangles.length % 3 === 0 && triangles.every(i => Number.isSafeInteger(i) && i >= 0 && i < coords.length / dimensions), "invalid mesh triangle index");
    return { primitive: [placedXYZ ? "M3" : "M", coords, placedXYZ ? triangles.slice() : triangles], matrix: IDENTITY2 };
  }
  if (tag === "G3") {
    const origin = point(matrix, xyz(p[1])), x = point(matrix, xyz(p[2]), true), y = point(matrix, xyz(p[3]), true);
    const primitive = planarPrimitive(p[4]);
    if (placedXYZ) return { primitive: ["G3", origin, x, y, structuredClone(primitive)], matrix: IDENTITY2 };
    return { primitive, matrix: [x[0], x[1], y[0], y[1], origin[0], origin[1]] };
  }
  throw new Error(`CAD spatial scene: unsupported primitive ${String(tag)}`);
}

type SpatialVisitor =
  (entity: CadSpatialEntity, matrix: CadMatrix, ancestorLayers: number[], ancestorHandles: string[],
    ancestorInstances: CadAncestorInstance[], sourceInstanceKey: string, primitivePath?: readonly number[], createPlaneWriter?: CadSpatialPlaneWriterFactory,createSourcePlaneWriter?:CadSpatialSourcePlaneWriterFactory) => void;

/** One bounded recursion owns block/base/array/compound placement for both display outputs. */
function walkSpatialScene(scene: CadSpatialScene, visitor: SpatialVisitor, placedXYZ = false, planarWriters = false, beforeProjectPrimitive?: (primitive: readonly unknown[]) => void, onDeferredMesh?: (mesh:CadDeferredSpatialMesh) => void): void {
  requireValue(scene.version === "cad-scene.v2" && Array.isArray(scene.blocks) && Array.isArray(scene.model), "invalid scene contract");
  const blocks = new Map<string, CadSpatialScene["blocks"][number]>();
  for (const block of scene.blocks) {
    requireValue(typeof block[0] === "string" && block[0].length > 0 && !blocks.has(block[0]) && Array.isArray(block[3]), "invalid or duplicate block");
    xyz(block[2]); blocks.set(block[0], block);
  }
  let visits = 0;
  function emit(e: CadSpatialEntity, p: unknown[], parent: Matrix3, layers: number[], handles: string[],
    instances: CadAncestorInstance[], sourceInstanceKey: string, depth = 0, primitivePath?: readonly number[]) {
    if (p[0] === "Z3") {
      requireValue(p.length === 2 && p[1] === "skipped_explicit_zero_target_insert",
        "invalid explicit-zero INSERT sentinel");
      return;
    }
    if (p[0] === "C3") {
      requireValue(depth < 32 && p.length === 2 && Array.isArray(p[1]) && p[1].length > 0,
        "invalid or too-deep compound primitive");
      requireValue(p[1].length <= MAX_VISITS - visits, "scene expansion limit");
      for (let index = 0; index < p[1].length; index++) {
        const child = p[1][index];
        requireValue(++visits <= MAX_VISITS && Array.isArray(child), "invalid compound child or expansion limit");
        emit(e, child, parent, layers, handles, instances, sourceInstanceKey, depth + 1, placedXYZ ? [...primitivePath ?? [], index] : undefined);
      }
      return;
    }
    beforeProjectPrimitive?.(p);
    if(placedXYZ&&onDeferredMesh&&p[0]==='M3'){
      const coords=numbers(p[1]),triangles=numbers(p[2]);
      requireValue(coords.length%3===0&&coords.length>=9,"invalid XYZ vertex sequence");
      requireValue(triangles.length%3===0&&triangles.every(i=>Number.isSafeInteger(i)&&i>=0&&i<coords.length/3),"invalid mesh triangle index");
      const snapshot:Matrix3={linear:[...parent.linear],inputOrigin:[...parent.inputOrigin],outputOrigin:[...parent.outputOrigin],
        ...(parent.outputRemainder?{outputRemainder:[...parent.outputRemainder] as XYZ}:{}),
        ...(parent.outputSteps?{outputSteps:parent.outputSteps.map(step=>[...step] as XYZ)}:{})};
      const path=primitivePath??[];
      onDeferredMesh({header:[e[0],e[1],e[2],e[3]],coordinateCount:coords.length,triangles,
        ancestorLayers:layers.slice(),ancestorHandles:handles.slice(),ancestorInstances:instances.map(instance=>({...instance})),
        sourceInstanceKey,primitivePath:path.slice(),primitiveKey:JSON.stringify([sourceInstanceKey,path]),
        ...(planarWriters&&e[1].toUpperCase()==='REGION'?{createSourcePlaneWriter:sourcePlaneWriterFactory(snapshot)}:{}),
        projectCoordinates:()=>projectedPoints(snapshot,coords,3,3)});
      return;
    }
    const projected = projectPrimitive(p, parent, placedXYZ);
    const entity: CadSpatialEntity = [e[0], e[1], e[2], e[3], projected.primitive];
    if (placedXYZ) {
      const createPlaneWriter = planarWriters && p[0] === "G3"
        ? nativePlaneWriterFactory(p, parent, projected.primitive as unknown as CadPlacedSpatialPrimitive) : undefined;
      const sourceRegionPlane=e[1].toUpperCase()==='REGION'&&p[0]==='P3'&&p[2]===true;
      const sourcePointPlane=e[1].toUpperCase()==='POINT'&&p[0]==='D3';
      const sourceCurvePlane = ['ELLIPSE', 'SPLINE'].includes(e[1].toUpperCase()) && p[0] === 'P3';
      const sourcePathPlane = e[1].toUpperCase() === 'LWPOLYLINE' && p[0] === 'G3' && Array.isArray(p[4]) && p[4][0] === 'P';
      const sourceCircularPlane = p[0] === 'G3' && Array.isArray(p[4]) && (p[4][0] === 'A' || p[4][0] === 'C');
      const createSourcePlaneWriter=planarWriters&&(p[0]==='H3'||sourceRegionPlane||sourcePointPlane||sourceCircularPlane||sourceCurvePlane||sourcePathPlane)?sourcePlaneWriterFactory(parent):undefined;
      visitor(entity, projected.matrix, layers, handles, instances, sourceInstanceKey, primitivePath ?? [], createPlaneWriter,createSourcePlaneWriter);
    }
    else visitor(entity, projected.matrix, layers, handles, instances, sourceInstanceKey);
  }
  function visit(entities: CadSpatialEntity[], parent: Matrix3, active: Set<string>, layers: number[], handles: string[],
    instances: CadAncestorInstance[], parentKey: string) {
    for (let index = 0; index < entities.length; index++) {
      const e = entities[index]!, sourceInstanceKey = `${parentKey}/${index}:${e[0]}`;
      requireValue(++visits <= MAX_VISITS, "scene expansion limit");
      requireValue(Array.isArray(e) && Array.isArray(e[4]), "invalid entity");
      const p = e[4];
      if (p[0] !== "I3") {
        emit(e, p, parent, layers, handles, instances, sourceInstanceKey);
        continue;
      }
      const name = String(p[1]), block = blocks.get(name);
      requireValue(block && !active.has(name) && active.size < 32, "missing, cyclic, or too-deep block");
      const rows = count(p[3]), columns = count(p[4]);
      requireValue(rows * columns <= MAX_VISITS - visits, "array expansion limit");
      const next = new Set(active).add(name), ancestorLayers = [...layers, e[2]];
      for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
        requireValue(++visits <= MAX_VISITS, "scene expansion limit");
        const matrix = compose(parent, insertMatrix(p[2], block[2], row, column));
        const key = `${sourceInstanceKey}[${row},${column}]`;
        const instance = { key, handle: e[0], entityType: e[1], blockName: name, ordinal: row * columns + column, rows, columns };
        visit(block[3], matrix, next, ancestorLayers, [...handles, e[0]], [...instances, instance], key);
      }
    }
  }
  visit(scene.model, IDENTITY3, new Set(), [], [], [], "model");
}

/** Compose XYZ placements before the existing final orthographic XY display projection. */
export function cadWalkSpatialScene(scene: CadSpatialScene,
  visitor: (entity: CadSpatialEntity, matrix: CadMatrix, ancestorLayers: number[], ancestorHandles: string[],
    ancestorInstances: CadAncestorInstance[], sourceInstanceKey: string) => void): void {
  walkSpatialScene(scene, visitor);
}

/** Streaming validated leaves in raw source units. A later invalid leaf can still fail the scene:
 * callers must complete traversal before publishing a replacement. This port grants no source access.
 */
export function cadWalkPlacedSpatialScene(scene: CadSpatialScene, visitor: (placed: CadPlacedSpatialEntity) => void, options?: {planarWriters?: boolean;
  /** Optional allocation admission before XYZ projection/copies. May throw; does not replace validation or grant access. */
  beforeProjectPrimitive?: (primitive: readonly unknown[]) => void;
  /** Observe M3 before placed-coordinate allocation; raw data is never passed as a placed entity. */
  onDeferredMesh?: (mesh:CadDeferredSpatialMesh) => void}): void {
  walkSpatialScene(scene, (entity, _matrix, layers, handles, instances, sourceInstanceKey, path = [], createPlaneWriter,createSourcePlaneWriter) => {
    visitor({entity: entity as unknown as CadPlacedSpatialEntity["entity"], ancestorLayers: layers.slice(), ancestorHandles: handles.slice(),
      ancestorInstances: instances.map(instance => ({...instance})), sourceInstanceKey, primitivePath: path.slice(),
      primitiveKey: JSON.stringify([sourceInstanceKey, path]), ...(createPlaneWriter ? {createPlaneWriter} : {}),...(createSourcePlaneWriter?{createSourcePlaneWriter}:{})});
  }, true, options?.planarWriters === true, options?.beforeProjectPrimitive, options?.onDeferredMesh);
}

/** Evaluate a planar primitive in an already placed G3 frame. The optional UV
 * anchor and separate radial offset avoid rounding large UV plus small deltas.
 * An already rounded public frame cannot recover native parent anchor precision;
 * opt-in walker factories retain that context without another traversal. */
export function cadCreatePlacedSpatialPlaneWriter(primitive: CadPlacedSpatialPrimitive, anchorUV?: readonly [number, number]): CadSpatialPlaneWriter {
  return planeWriter(planeMatrix(primitive), anchorUV);
}
function planeMatrix(primitive: CadPlacedSpatialPrimitive): Matrix3 {
  requireValue(primitive[0] === "G3", "placed planar frame required");
  const origin = xyz(primitive[1]), x = xyz(primitive[2]), y = xyz(primitive[3]);
  return {linear: [x[0], y[0], 0, x[1], y[1], 0, x[2], y[2], 0], inputOrigin: [0, 0, 0], outputOrigin: origin};
}
function planeAnchor(anchorUV?: readonly [number, number]): XYZ {
  if (anchorUV === undefined) return [0, 0, 0];
  const uv = numbers(anchorUV, 2);
  return [uv[0]!, uv[1]!, 0];
}
function anchoredPlane(matrix: Matrix3, anchor: XYZ): Matrix3 {
  const outputOrigin: XYZ = [0, 0, 0], outputRemainder: XYZ = [0, 0, 0];
  writePoint(matrix, anchor[0], anchor[1], 0, outputOrigin, 0, 3, false, undefined, outputRemainder);
  return {linear: matrix.linear, inputOrigin: anchor, outputOrigin, outputRemainder};
}
function planeWriter(matrix: Matrix3, anchorUV?: readonly [number, number]): CadSpatialPlaneWriter {
  return matrixPlaneWriter(anchorUV === undefined ? matrix : anchoredPlane(matrix, planeAnchor(anchorUV)));
}
function matrixPlaneWriter(matrix: Matrix3): CadSpatialPlaneWriter {
  const delta: XYZ = [0, 0, 0], steps = [delta];
  return (u, v, du, dv, output, offset): void => {
    requireValue(Number.isFinite(u) && Number.isFinite(v) && Number.isFinite(du) && Number.isFinite(dv), "finite planar coordinates required");
    delta[0] = du; delta[1] = dv;
    writePoint(matrix, u, v, 0, output, offset, 3, false, du === 0 && dv === 0 ? undefined : steps);
  };
}
function nativePlaneWriterFactory(native: unknown[], parent: Matrix3, placed: CadPlacedSpatialPrimitive,referenceOriginRaw?:XYZ): CadSpatialPlaneWriterFactory {
  // Copy the validated native frame: callers may retain a factory after traversal.
  const local = planeMatrix(native as unknown as CadPlacedSpatialPrimitive), world = planeMatrix(placed);
  local.outputOrigin = [...local.outputOrigin]; local.linear = [...local.linear];
  // compose retains the validated block base array as inputOrigin. A factory
  // may outlive traversal, so later source edits must not move its placement.
  const capturedParent: Matrix3 = {
    linear: [...parent.linear], inputOrigin: [...parent.inputOrigin], outputOrigin: [...parent.outputOrigin],
    ...(parent.outputRemainder ? {outputRemainder: [...parent.outputRemainder] as XYZ} : {}),
    ...(parent.outputSteps ? {outputSteps: parent.outputSteps.map(step => [...step] as XYZ)} : {}),
  };
  return anchorUV => {
    const anchor = planeAnchor(anchorUV), localAnchor = anchoredPlane(local, anchor);
    const outputOrigin: XYZ = [0, 0, 0], outputRemainder: XYZ = [0, 0, 0];
    writePoint(capturedParent, ...localAnchor.outputOrigin, outputOrigin, 0, 3, false,
      localAnchor.outputRemainder?.some(value => value !== 0) ? [localAnchor.outputRemainder] : undefined, outputRemainder);
    if(referenceOriginRaw){
      const relativeOrigin:XYZ=[0,0,0],relativeRemainder:XYZ=[0,0,0];
      // Subtract before the retained low translation is rounded into absolute
      // WCS. The identity transform keeps TwoDiff and composition residuals.
      writePoint({linear:IDENTITY3.linear,inputOrigin:referenceOriginRaw,outputOrigin:[0,0,0]},...outputOrigin,relativeOrigin,0,3,false,[outputRemainder],relativeRemainder);
      return matrixPlaneWriter({linear:world.linear,inputOrigin:anchor,outputOrigin:relativeOrigin,outputRemainder:relativeRemainder});
    }
    return matrixPlaneWriter({linear: world.linear, inputOrigin: anchor, outputOrigin, outputRemainder});
  };
}

function sourcePlaneWriterFactory(parent:Matrix3):CadSpatialSourcePlaneWriterFactory {
  const captured:Matrix3={linear:[...parent.linear],inputOrigin:[...parent.inputOrigin],outputOrigin:[...parent.outputOrigin],
    ...(parent.outputRemainder?{outputRemainder:[...parent.outputRemainder] as XYZ}:{}),
    ...(parent.outputSteps?{outputSteps:parent.outputSteps.map(step=>[...step] as XYZ)}:{})};
  return(frame,anchorUV,referenceOriginRaw)=>{
    requireValue([frame.origin,frame.xAxis,frame.yAxis].every(value=>Array.isArray(value)&&value.length===3&&[0,1,2].every(index=>Object.hasOwn(value,index)&&Number.isFinite(value[index]))),'finite dense source plane frame required');
    if(referenceOriginRaw!==undefined)requireValue(Array.isArray(referenceOriginRaw)&&referenceOriginRaw.length===3&&[0,1,2].every(index=>Object.hasOwn(referenceOriginRaw,index)&&Number.isFinite(referenceOriginRaw[index])),'finite dense source reference origin required');
    const native:unknown[]=['G3',xyz(frame.origin),xyz(frame.xAxis),xyz(frame.yAxis),['P',[0,0,1,0],false]];
    const placed=projectPrimitive(native,captured,true).primitive as unknown as CadPlacedSpatialPrimitive;
    requireValue(placed[0]==='G3','source plane placement must preserve its frame');
    return{write:nativePlaneWriterFactory(native,captured,placed,referenceOriginRaw?[...referenceOriginRaw] as XYZ:undefined)(anchorUV),xAxis:[...placed[2]] as XYZ,yAxis:[...placed[3]] as XYZ};
  };
}
