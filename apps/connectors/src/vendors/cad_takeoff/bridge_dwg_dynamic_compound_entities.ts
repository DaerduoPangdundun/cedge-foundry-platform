import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  plausibleCoordinate,
  point3
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamicLegacyPolylineEntity,
  LibreDwgDynamicLegacyPolylineFace,
  LibreDwgDynamicLegacyPolylineMode,
  LibreDwgDynamicLegacyPolylineVertex,
  LibreDwgDynamicMeshEntity,
  LibreDwgDynamicWipeoutEntity,
  RawLibreDwgObject
} from "./bridge_dwg_catalog_types.js";
import { isDynamicPlanarSourceType } from "./bridge_dwg_dynamic_planar_entities.js";
import { isDynamicRadialDimensionSourceType } from "./bridge_dwg_dynamic_radial_dimension.js";
import { isDynamicAngularDimensionSourceType } from "./bridge_dwg_dynamic_angular_dimension.js";
import { isDynamicStandardSourceType } from "./bridge_dwg_dynamic_standard_entities.js";
import { isDynamicCurveSourceType } from "./bridge_dwg_dynamic_curve_entities.js";

const MAXIMUM_COMPOUND_CHILDREN = 1_000_000;
const MAXIMUM_MESH_FACES = 1_000_000;
const MAXIMUM_MESH_EDGES = 5_000_000;
const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;

const entityTypeOf = (raw: RawLibreDwgObject): string => {
  const value = typeof raw.entity === "string" ? raw.entity : raw.dxfname;
  return typeof value === "string" ? value.toUpperCase() : "";
};

export function isDynamicLegacyPolylineParentType(value: string): boolean {
  return value === "POLYLINE_2D" || value === "POLYLINE_3D" ||
    value === "POLYLINE_MESH" || value === "POLYLINE_PFACE";
}

export function isDynamicLegacyPolylineSourceType(value: string): boolean {
  return isDynamicLegacyPolylineParentType(value) || value === "VERTEX_2D" ||
    value === "VERTEX_3D" || value === "VERTEX_MESH" ||
    value === "VERTEX_PFACE" || value === "VERTEX_PFACE_FACE" ||
    value === "SEQEND";
}

export function isDynamicCompoundSourceType(value: string): boolean {
  return isDynamicLegacyPolylineSourceType(value);
}

export function isDynamicSourceBoundType(value: string): boolean {
  return isDynamicCompoundSourceType(value) || value === "MESH" || value === "WIPEOUT" ||
    isDynamicPlanarSourceType(value) || isDynamicStandardSourceType(value) ||
    isDynamicCurveSourceType(value) ||
    value === "HATCH" ||
    value === "DIMENSION_LINEAR" || value === "DIMENSION_ALIGNED" ||
    isDynamicRadialDimensionSourceType(value) || isDynamicAngularDimensionSourceType(value) ||
    value === "LEADER";
}

function optionalInteger(value: unknown, name: string): number | null {
  if (value == null) return null;
  return integer(value, name);
}

function optionalBooleanInteger(value: unknown, name: string, fallback: boolean): boolean {
  if (value == null) return fallback;
  const parsed = integer(value, name);
  if (parsed !== 0 && parsed !== 1) throw new Error(`${name} must be 0 or 1`);
  return parsed === 1;
}

function optionalNumber(value: unknown, name: string, fallback: number): number {
  return value == null ? fallback : finiteNumber(value, name);
}

function handleAllowZero(value: unknown, name: string): string {
  if (value == null) return "";
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${name} must be a handle array`);
  }
  const absolute = value[value.length - 1];
  if (typeof absolute !== "number" || !Number.isSafeInteger(absolute) || absolute < 0) {
    throw new Error(`${name} absolute value must be a non-negative safe integer`);
  }
  return absolute === 0 ? "" : absolute.toString(16).toUpperCase();
}

function childOwnerMatches(raw: RawLibreDwgObject, parentHandle: string, name: string): void {
  const owner = absoluteHandleOrNull(raw.ownerhandle);
  if (owner !== null && owner !== parentHandle) {
    throw new Error(`${name} owner ${owner} does not match parent ${parentHandle}`);
  }
}

function rawPoint(value: unknown, name: string): [number, number, number] {
  return point3(value, name);
}

function rawPoint2(value: unknown, name: string): [number, number] {
  if (!Array.isArray(value) || value.length !== 2 ||
      !plausibleCoordinate(value[0]) || !plausibleCoordinate(value[1])) {
    throw new Error(`${name} coordinates are invalid`);
  }
  return [value[0], value[1]];
}

function rawChildHandles(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length === 0 ||
      value.length > MAXIMUM_COMPOUND_CHILDREN) {
    throw new Error(`${name} reference inventory is invalid`);
  }
  const result = value.map((item, index) => absoluteHandle(item, `${name} reference ${index}`));
  if (new Set(result).size !== result.length) {
    throw new Error(`${name} contains duplicate child references`);
  }
  return result;
}

function rawChildVertex(
  raw: RawLibreDwgObject,
  parentHandle: string,
  index: number,
  defaultStartWidth: number,
  defaultEndWidth: number
): LibreDwgDynamicLegacyPolylineVertex {
  const handle = absoluteHandle(raw.handle, `legacy polyline vertex ${index} handle`);
  childOwnerMatches(raw, parentHandle, `legacy polyline vertex ${handle}`);
  const flags = optionalInteger(raw.flag, `legacy polyline vertex ${handle} flags`) ?? 0;
  if (flags < 0) throw new Error(`legacy polyline vertex ${handle} flags are invalid`);
  const bulge = optionalNumber(raw.bulge, `legacy polyline vertex ${handle} bulge`, 0);
  const startWidth = optionalNumber(
    raw.start_width, `legacy polyline vertex ${handle} start width`, defaultStartWidth
  );
  const endWidth = optionalNumber(
    raw.end_width, `legacy polyline vertex ${handle} end width`, defaultEndWidth
  );
  if (Math.abs(bulge) > 1_000_000 || startWidth < 0 || endWidth < 0 ||
      startWidth > MAXIMUM_PLAUSIBLE_COORDINATE || endWidth > MAXIMUM_PLAUSIBLE_COORDINATE) {
    throw new Error(`legacy polyline vertex ${handle} geometry is invalid`);
  }
  return {
    handle,
    sourceObjectIndex: integer(raw.index, `legacy polyline vertex ${handle} index`),
    point: rawPoint(raw.point, `legacy polyline vertex ${handle} point`),
    flags,
    bulge,
    startWidth,
    endWidth
  };
}

function rawFaceVertexIndices(raw: RawLibreDwgObject, handle: string): {
  indices: number[];
  visibility: boolean[];
} {
  if (!Array.isArray(raw.vertind) || raw.vertind.length < 3 || raw.vertind.length > 4) {
    throw new Error(`legacy polyface face ${handle} vertex indices are invalid`);
  }
  const indices: number[] = [];
  const visibility: boolean[] = [];
  for (const [index, value] of raw.vertind.entries()) {
    const parsed = integer(value, `legacy polyface face ${handle} index ${index}`);
    if (parsed === 0) continue;
    const absolute = Math.abs(parsed);
    if (absolute < 1 || absolute > 1_000_000) {
      throw new Error(`legacy polyface face ${handle} vertex index is out of range`);
    }
    indices.push(absolute - 1);
    visibility.push(parsed > 0);
  }
  if (indices.length < 3 || new Set(indices).size !== indices.length) {
    throw new Error(`legacy polyface face ${handle} has fewer than three unique vertices`);
  }
  return { indices, visibility };
}

function rawChildFace(
  raw: RawLibreDwgObject,
  parentHandle: string,
  index: number
): LibreDwgDynamicLegacyPolylineFace {
  const handle = absoluteHandle(raw.handle, `legacy polyface face ${index} handle`);
  childOwnerMatches(raw, parentHandle, `legacy polyface face ${handle}`);
  const flags = optionalInteger(raw.flag, `legacy polyface face ${handle} flags`) ?? 128;
  if (flags < 0) throw new Error(`legacy polyface face ${handle} flags are invalid`);
  const { indices, visibility } = rawFaceVertexIndices(raw, handle);
  return {
    handle,
    sourceObjectIndex: integer(raw.index, `legacy polyface face ${handle} index`),
    flags,
    vertexIndices: indices,
    edgeVisibility: visibility
  };
}

function readMeshDimensions(raw: RawLibreDwgObject, handle: string): {
  mCount: number;
  nCount: number;
  mClosed: boolean;
  nClosed: boolean;
} {
  const mCount = optionalInteger(raw.num_m ?? raw.m_count, `legacy polygon mesh ${handle} m count`);
  const nCount = optionalInteger(raw.num_n ?? raw.n_count, `legacy polygon mesh ${handle} n count`);
  if (mCount === null || nCount === null || mCount < 2 || nCount < 2 ||
      mCount > 1_000_000 || nCount > 1_000_000) {
    throw new Error(`legacy polygon mesh ${handle} has no valid m/n dimensions`);
  }
  return {
    mCount,
    nCount,
    mClosed: optionalBooleanInteger(raw.mclosed, `legacy polygon mesh ${handle} m closed`, false),
    nClosed: optionalBooleanInteger(raw.nclosed, `legacy polygon mesh ${handle} n closed`, false)
  };
}

export function assembleDynamicLegacyPolylineEntity(
  raw: RawLibreDwgObject,
  sourceChildren: ReadonlyMap<string, RawLibreDwgObject>
): LibreDwgDynamicLegacyPolylineEntity | null {
  const entityType = entityTypeOf(raw);
  if (!isDynamicLegacyPolylineParentType(entityType)) return null;
  const handle = absoluteHandle(raw.handle, `legacy ${entityType} handle`);
  const sourceObjectIndex = integer(raw.index, `legacy ${entityType} ${handle} index`);
  const vertexHandles = rawChildHandles(raw.vertex, `legacy ${entityType} ${handle}`);
  const seqendHandle = absoluteHandle(raw.seqend, `legacy ${entityType} ${handle} SEQEND`);
  const flags = optionalInteger(raw.flag, `legacy ${entityType} ${handle} flags`) ??
    (entityType === "POLYLINE_PFACE" ? 64 : 0);
  if (flags < 0) throw new Error(`legacy ${entityType} ${handle} flags are invalid`);
  const parentOwnerHandle = absoluteHandleOrNull(raw.ownerhandle) ?? "";
  const startWidth = optionalNumber(raw.start_width, `legacy ${entityType} ${handle} start width`, 0);
  const endWidth = optionalNumber(raw.end_width, `legacy ${entityType} ${handle} end width`, 0);
  const thickness = optionalNumber(raw.thickness, `legacy ${entityType} ${handle} thickness`, 0);
  const elevation = optionalNumber(raw.elevation, `legacy ${entityType} ${handle} elevation`, 0);
  const extrusion = raw.extrusion == null ? [0, 0, 1] as [number, number, number] :
    rawPoint(raw.extrusion, `legacy ${entityType} ${handle} extrusion`);
  if (startWidth < 0 || endWidth < 0 || thickness < 0 ||
      startWidth > MAXIMUM_PLAUSIBLE_COORDINATE || endWidth > MAXIMUM_PLAUSIBLE_COORDINATE ||
      thickness > MAXIMUM_PLAUSIBLE_COORDINATE || Math.abs(elevation) > MAXIMUM_PLAUSIBLE_COORDINATE ||
      Math.hypot(...extrusion) <= 1.0e-12) {
    throw new Error(`legacy ${entityType} ${handle} placement is invalid`);
  }
  const mode: LibreDwgDynamicLegacyPolylineMode = entityType === "POLYLINE_PFACE"
    ? "polyface_mesh"
    : entityType === "POLYLINE_MESH" || (flags & 16) !== 0
      ? "polygon_mesh"
      : entityType === "POLYLINE_3D" || (flags & 8) !== 0
        ? "3d_polyline" : "2d_polyline";
  const childRows = vertexHandles.map((childHandle, index) => {
    const child = sourceChildren.get(childHandle);
    if (!child) throw new Error(
      `legacy ${entityType} ${handle} is missing referenced child ${childHandle}`
    );
    return { childHandle, index, child };
  });
  const vertices: LibreDwgDynamicLegacyPolylineVertex[] = [];
  const faces: LibreDwgDynamicLegacyPolylineFace[] = [];
  for (const { childHandle, index, child } of childRows) {
    const childType = entityTypeOf(child);
    if (mode === "polyface_mesh" && childType === "VERTEX_PFACE_FACE") {
      faces.push(rawChildFace(child, handle, index));
      continue;
    }
    const expected = mode === "polyface_mesh" ? "VERTEX_PFACE" :
      mode === "polygon_mesh" ? "VERTEX_MESH" :
        mode === "3d_polyline" ? "VERTEX_3D" : "VERTEX_2D";
    const compatible = childType === expected || childType === "VERTEX" ||
      (mode === "polygon_mesh" && childType === "VERTEX_2D");
    if (!compatible) throw new Error(
      `legacy ${entityType} ${handle} child ${childHandle} has unexpected type ${childType}`
    );
    vertices.push(rawChildVertex(child, handle, index, startWidth, endWidth));
  }
  const declaredVertexCount = optionalInteger(
    raw.numverts, `legacy ${entityType} ${handle} vertex count`
  );
  const declaredFaceCount = optionalInteger(
    raw.numfaces, `legacy ${entityType} ${handle} face count`
  );
  if (declaredVertexCount !== null && declaredVertexCount !== vertices.length &&
      mode === "polyface_mesh") {
    throw new Error(`legacy polyface ${handle} vertex count does not match source children`);
  }
  if (declaredFaceCount !== null && declaredFaceCount !== faces.length &&
      mode === "polyface_mesh") {
    throw new Error(`legacy polyface ${handle} face count does not match source children`);
  }
  const dimensions = mode === "polygon_mesh" ? readMeshDimensions(raw, handle) : null;
  if (mode === "polyface_mesh" && (vertices.length < 3 || faces.length === 0)) {
    throw new Error(`legacy polyface ${handle} has incomplete vertex/face source data`);
  }
  if (mode !== "polyface_mesh" && vertices.length < 2) {
    throw new Error(`legacy ${entityType} ${handle} has fewer than two vertices`);
  }
  for (const face of faces) {
    if (face.vertexIndices.some((index) => index >= vertices.length)) {
      throw new Error(`legacy polyface ${handle} face references an unavailable vertex`);
    }
  }
  const curveType = optionalInteger(raw.curve_type, `legacy ${entityType} ${handle} curve type`) ?? 0;
  if (curveType < 0) throw new Error(`legacy ${entityType} ${handle} curve type is invalid`);
  return {
    entityType: entityType as LibreDwgDynamicLegacyPolylineEntity["entityType"],
    handle,
    sourceObjectIndex,
    layerHandle: absoluteHandleOrNull(raw.layer) ?? "",
    ownerHandle: parentOwnerHandle,
    mode,
    flags,
    curveType,
    startWidth,
    endWidth,
    thickness,
    elevation,
    extrusion,
    vertexHandles,
    seqendHandle,
    vertices,
    faces,
    mCount: dimensions?.mCount ?? null,
    nCount: dimensions?.nCount ?? null,
    mClosed: dimensions?.mClosed ?? false,
    nClosed: dimensions?.nClosed ?? false,
    declaredVertexCount,
    declaredFaceCount
  };
}

function meshFaceInventory(value: unknown, handle: string, vertexCount: number): number[][] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAXIMUM_MESH_FACES * 8) {
    throw new Error(`dynamic MESH ${handle} face inventory is invalid`);
  }
  const result: number[][] = [];
  let cursor = 0;
  while (cursor < value.length) {
    const count = integer(value[cursor], `dynamic MESH ${handle} face vertex count`);
    cursor += 1;
    if (count < 3 || count > 1_000_000 || cursor + count > value.length) {
      throw new Error(`dynamic MESH ${handle} face definition is invalid`);
    }
    const face: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const vertex = integer(value[cursor], `dynamic MESH ${handle} face index`);
      cursor += 1;
      if (vertex < 0 || vertex >= vertexCount || face.includes(vertex)) {
        throw new Error(`dynamic MESH ${handle} face index is invalid`);
      }
      face.push(vertex);
    }
    result.push(face);
    if (result.length > MAXIMUM_MESH_FACES) {
      throw new Error(`dynamic MESH ${handle} face budget exceeded`);
    }
  }
  return result;
}

function meshEdgeInventory(value: unknown, handle: string, vertexCount: number): [number, number][] {
  if (!Array.isArray(value) || value.length > MAXIMUM_MESH_EDGES) {
    throw new Error(`dynamic MESH ${handle} edge inventory is invalid`);
  }
  const seen = new Set<string>();
  const result: [number, number][] = [];
  for (const [index, item] of value.entries()) {
    let first: unknown;
    let second: unknown;
    if (Array.isArray(item)) [first, second] = item;
    else if (typeof item === "object" && item !== null) {
      first = (item as { idxfrom?: unknown }).idxfrom;
      second = (item as { idxto?: unknown }).idxto;
    }
    const left = integer(first, `dynamic MESH ${handle} edge ${index} from`);
    const right = integer(second, `dynamic MESH ${handle} edge ${index} to`);
    if (left < 0 || right < 0 || left >= vertexCount || right >= vertexCount || left === right) {
      throw new Error(`dynamic MESH ${handle} edge ${index} is invalid`);
    }
    const key = `${Math.min(left, right)}:${Math.max(left, right)}`;
    if (!seen.add(key)) throw new Error(`dynamic MESH ${handle} has duplicate edges`);
    result.push([left, right]);
  }
  return result;
}

export function dynamicMeshEntity(raw: RawLibreDwgObject): LibreDwgDynamicMeshEntity | null {
  if (entityTypeOf(raw) !== "MESH") return null;
  const handle = absoluteHandle(raw.handle, "dynamic MESH handle");
  const rawVertices = raw.vertex;
  if (!Array.isArray(rawVertices) || rawVertices.length < 3 ||
      rawVertices.length > MAXIMUM_COMPOUND_CHILDREN) return null;
  const vertices = rawVertices.map((value, index) => rawPoint(
    value, `dynamic MESH ${handle} vertex ${index}`
  ));
  const faces = meshFaceInventory(raw.faces, handle, vertices.length);
  const edges = meshEdgeInventory(raw.edges ?? [], handle, vertices.length);
  const edgeCreases = raw.crease == null ? [] :
    (Array.isArray(raw.crease) ? raw.crease.map((value, index) => finiteNumber(
      value, `dynamic MESH ${handle} crease ${index}`
    )) : (() => { throw new Error(`dynamic MESH ${handle} crease inventory is invalid`); })());
  if (edgeCreases.length !== 0 && edgeCreases.length !== edges.length) {
    throw new Error(`dynamic MESH ${handle} crease inventory does not match edges`);
  }
  const subdivisionLevels = optionalInteger(
    raw.dlevel, `dynamic MESH ${handle} subdivision levels`
  ) ?? 0;
  if (subdivisionLevels < 0 || subdivisionLevels > 255) {
    throw new Error(`dynamic MESH ${handle} subdivision levels are invalid`);
  }
  return {
    entityType: "MESH",
    handle,
    sourceObjectIndex: integer(raw.index, `dynamic MESH ${handle} index`),
    layerHandle: absoluteHandleOrNull(raw.layer) ?? "",
    ownerHandle: absoluteHandleOrNull(raw.ownerhandle) ?? "",
    vertices,
    faces,
    edges,
    edgeCreases,
    subdivisionLevels,
    watertight: optionalBooleanInteger(
      raw.is_watertight, `dynamic MESH ${handle} watertight`, false
    )
  };
}

export function dynamicWipeoutEntity(raw: RawLibreDwgObject): LibreDwgDynamicWipeoutEntity | null {
  if (entityTypeOf(raw) !== "WIPEOUT") return null;
  const handle = absoluteHandle(raw.handle, "dynamic WIPEOUT handle");
  const insertion = rawPoint(raw.pt0, `dynamic WIPEOUT ${handle} insertion`);
  const uVector = rawPoint(raw.uvec, `dynamic WIPEOUT ${handle} u vector`);
  const vVector = rawPoint(raw.vvec, `dynamic WIPEOUT ${handle} v vector`);
  if (Math.hypot(...uVector) <= 1.0e-12 || Math.hypot(...vVector) <= 1.0e-12) {
    throw new Error(`dynamic WIPEOUT ${handle} has a zero image basis vector`);
  }
  if (!Array.isArray(raw.image_size) || raw.image_size.length !== 2) {
    throw new Error(`dynamic WIPEOUT ${handle} image size is invalid`);
  }
  const imageSize: [number, number] = [
    finiteNumber(raw.image_size[0], `dynamic WIPEOUT ${handle} image width`),
    finiteNumber(raw.image_size[1], `dynamic WIPEOUT ${handle} image height`)
  ];
  if (imageSize.some((value) => value <= 0 || value > MAXIMUM_PLAUSIBLE_COORDINATE)) {
    throw new Error(`dynamic WIPEOUT ${handle} image size is invalid`);
  }
  const clippingValue = optionalInteger(raw.clipping, `dynamic WIPEOUT ${handle} clipping`) ?? 1;
  if (clippingValue !== 0 && clippingValue !== 1) {
    throw new Error(`dynamic WIPEOUT ${handle} clipping flag is invalid`);
  }
  const clipBoundaryType = optionalInteger(
    raw.clip_boundary_type, `dynamic WIPEOUT ${handle} boundary type`
  ) ?? 1;
  const clipMode = optionalInteger(raw.clip_mode, `dynamic WIPEOUT ${handle} clip mode`) ?? 0;
  if (clipBoundaryType < 0 || clipBoundaryType > 255 || clipMode < 0 || clipMode > 255) {
    throw new Error(`dynamic WIPEOUT ${handle} clipping metadata is invalid`);
  }
  const rawBoundary = raw.clip_verts == null ? [] : raw.clip_verts;
  if (!Array.isArray(rawBoundary) || rawBoundary.length > 1_000_000) {
    throw new Error(`dynamic WIPEOUT ${handle} boundary inventory is invalid`);
  }
  const boundaryPath = rawBoundary.length >= 2
    ? rawBoundary.map((value, index) => rawPoint2(
        value, `dynamic WIPEOUT ${handle} boundary point ${index}`
      ))
    : [[-0.5, -0.5], [imageSize[0] - 0.5, imageSize[1] - 0.5]] as [number, number][];
  const percentage = (value: unknown, name: string, fallback: number) => {
    const parsed = optionalNumber(value, name, fallback);
    if (parsed < 0 || parsed > 100) throw new Error(`${name} is outside 0..100`);
    return parsed;
  };
  return {
    entityType: "WIPEOUT",
    handle,
    sourceObjectIndex: integer(raw.index, `dynamic WIPEOUT ${handle} index`),
    layerHandle: absoluteHandleOrNull(raw.layer) ?? "",
    ownerHandle: absoluteHandleOrNull(raw.ownerhandle) ?? "",
    insertion,
    uVector,
    vVector,
    imageSize,
    clipping: clippingValue === 1,
    clipBoundaryType,
    clipMode,
    boundaryPath,
    brightness: percentage(raw.brightness, `dynamic WIPEOUT ${handle} brightness`, 50),
    contrast: percentage(raw.contrast, `dynamic WIPEOUT ${handle} contrast`, 50),
    fade: percentage(raw.fade, `dynamic WIPEOUT ${handle} fade`, 0),
    displayProps: optionalInteger(raw.display_props, `dynamic WIPEOUT ${handle} display props`) ?? 0,
    imageDefinitionHandle: handleAllowZero(raw.imagedef, `dynamic WIPEOUT ${handle} image definition`),
    imageDefinitionReactorHandle: handleAllowZero(
      raw.imagedefreactor, `dynamic WIPEOUT ${handle} image definition reactor`
    )
  };
}
