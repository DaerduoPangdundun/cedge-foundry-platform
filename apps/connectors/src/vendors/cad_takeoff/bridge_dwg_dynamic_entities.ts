import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  opaqueSourceObjectType,
  point3,
  plausibleCoordinate,
  validateOpaqueSourceObject
} from "./bridge_dwg_class_catalog_validation.js";
import { dynamicDimensionEntity, dynamicLeaderEntity } from "./bridge_dwg_dynamic_annotation_entities.js";
import { dynamicAngularDimensionEntity } from "./bridge_dwg_dynamic_angular_dimension.js";
import { dynamicCurveEntity } from "./bridge_dwg_dynamic_curve_entities.js";
import { dynamicRadialDimensionEntity } from "./bridge_dwg_dynamic_radial_dimension.js";
import { dynamicPlanarEntity } from "./bridge_dwg_dynamic_planar_entities.js";
import {
  dynamicStandardEntity,
  type LibreDwgDynamicStandardEntity
} from "./bridge_dwg_dynamic_standard_entities.js";
import {
  dynamicMeshEntity,
  dynamicWipeoutEntity,
  isDynamicCompoundSourceType
} from "./bridge_dwg_dynamic_compound_entities.js";
import type {
  LibreDwgDynamicBlockEntity,
  LibreDwgDynamicHatchEdge,
  LibreDwgDynamicHatchPath,
  LibreDwgDynamicOpaqueSourceObjectEntity,
  RawLibreDwgObject
} from "./bridge_dwg_catalog_types.js";

const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;

export function dynamicBlockEntity(
  raw: RawLibreDwgObject,
  blockHeaderNames: ReadonlyMap<string, string>
): LibreDwgDynamicBlockEntity | null {
  const entityType = typeof raw.entity === "string"
    ? raw.entity.toUpperCase()
    : typeof raw.dxfname === "string" ? raw.dxfname.toUpperCase()
      : typeof raw.object === "string" ? raw.object.toUpperCase() : "";
  const handle = absoluteHandle(raw.handle, "dynamic block entity handle");
  const sourceObjectIndex = integer(raw.index, "dynamic block entity index");
  const opaqueType = opaqueSourceObjectType(raw);
  if (opaqueType) {
    const { objectType, ...record } = validateOpaqueSourceObject(raw, opaqueType);
    return {
      entityType: objectType,
      ...record,
      geometryAvailable: false
    } as LibreDwgDynamicOpaqueSourceObjectEntity;
  }
  // A zero-size null layer reference is unresolved, not the named layer "0".
  // Recognize only the exact reader token; object identities and other null/
  // malformed references still pass through their existing strict validators.
  const nullLayerReference = Array.isArray(raw.layer) && raw.layer.length === 2 &&
    raw.layer[0] === 0 && raw.layer[1] === 0;
  const layerHandle = nullLayerReference ? "" : absoluteHandleOrNull(raw.layer) ?? "";
  if (entityType === "3DFACE" || entityType === "MLINE" || entityType === "MULTILEADER") {
    return dynamicStandardEntity(raw, entityType) as LibreDwgDynamicStandardEntity;
  }
  if (entityType === "MESH") return dynamicMeshEntity(raw);
  if (entityType === "WIPEOUT") return dynamicWipeoutEntity(raw);
  if (isDynamicCompoundSourceType(entityType)) return null;
  if (entityType === "POINT" || entityType === "SOLID" || entityType === "TRACE") {
    return dynamicPlanarEntity(raw, entityType);
  }
  if (entityType === "LINE") {
    return {
      entityType: "LINE",
      handle,
      sourceObjectIndex,
      layerHandle,
      start: point3(raw.start, "dynamic LINE start"),
      end: point3(raw.end, "dynamic LINE end")
    };
  }
  if (entityType === "LWPOLYLINE") {
    const rawPoints = Array.isArray(raw.points) ? raw.points : null;
    if (!rawPoints || rawPoints.length === 0 || rawPoints.length > 1_000_000) {
      return null;
    }
    const points = rawPoints.map((value, index) => dynamicPolylinePoint(
      value, `dynamic LWPOLYLINE ${handle} point ${index}`
    ));
    const rawBulges = raw.bulges == null ? [] : raw.bulges;
    if (!Array.isArray(rawBulges) ||
        (rawBulges.length !== 0 && rawBulges.length !== points.length)) {
      throw new Error(`dynamic LWPOLYLINE ${handle} bulge inventory is invalid`);
    }
    const bulges = points.map((_, index) => rawBulges.length === 0
      ? 0 : finiteNumber(rawBulges[index],
          `dynamic LWPOLYLINE ${handle} point ${index} bulge`));
    if (bulges.some((value) => Math.abs(value) > 1_000_000)) {
      throw new Error(`dynamic LWPOLYLINE ${handle} bulge is implausible`);
    }
    const startWidths = points.map(() => 0);
    const endWidths = points.map(() => 0);
    if (raw.widths != null) {
      if (!Array.isArray(raw.widths) || raw.widths.length !== points.length) {
        throw new Error(`dynamic LWPOLYLINE ${handle} width inventory is invalid`);
      }
      for (const [index, value] of raw.widths.entries()) {
        if (typeof value !== "object" || value === null) {
          throw new Error(`dynamic LWPOLYLINE ${handle} width ${index} is invalid`);
        }
        const width = value as { start?: unknown; end?: unknown };
        startWidths[index] = dynamicPolylineWidth(
          width.start, `dynamic LWPOLYLINE ${handle} point ${index} start width`
        );
        endWidths[index] = dynamicPolylineWidth(
          width.end, `dynamic LWPOLYLINE ${handle} point ${index} end width`
        );
      }
    }
    const constantWidth = raw.const_width == null ? undefined :
      dynamicPolylineWidth(raw.const_width, `dynamic LWPOLYLINE ${handle} constant width`);
    const flag = raw.flag == null ? 0 : integer(raw.flag, `dynamic LWPOLYLINE ${handle} flags`);
    if (flag < 0) throw new Error(`dynamic LWPOLYLINE ${handle} flags are invalid`);
    const elevation = raw.elevation == null
      ? 0 : finiteNumber(raw.elevation, `dynamic LWPOLYLINE ${handle} elevation`);
    const extrusion = raw.extrusion == null ? [0, 0, 1] as [number, number, number]
      : point3(raw.extrusion, `dynamic LWPOLYLINE ${handle} extrusion`);
    return {
      entityType: "LWPOLYLINE",
      handle,
      sourceObjectIndex,
      layerHandle,
      points,
      bulges,
      startWidths,
      endWidths,
      ...(constantWidth === undefined ? {} : { constantWidth }),
      // LibreDWG stores closure in bit 512; bit 1 means explicit extrusion.
      // DXF group 70 uses bit 1 only after the source flags are converted.
      closed: (flag & 512) !== 0,
      elevation,
      extrusion
    };
  }
  if (entityType === "ARC" || entityType === "CIRCLE") {
    const center = point3(raw.center, `dynamic ${entityType} center`);
    const radius = finiteNumber(raw.radius, `dynamic ${entityType} radius`);
    if (!(radius > 0) || radius > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`dynamic ${entityType} radius is invalid`);
    }
    const extrusion = raw.extrusion == null ? [0, 0, 1] as [number, number, number]
      : point3(raw.extrusion, `dynamic ${entityType} extrusion`);
    if (entityType === "CIRCLE") {
      return {
        entityType,
        handle,
        sourceObjectIndex,
        layerHandle,
        center,
        radius,
        extrusion
      };
    }
    const startAngleRadians = finiteNumber(
      raw.start_angle, `dynamic ARC ${handle} start angle`
    );
    const endAngleRadians = finiteNumber(
      raw.end_angle, `dynamic ARC ${handle} end angle`
    );
    const startAngleDegrees = startAngleRadians * 180 / Math.PI;
    const endAngleDegrees = endAngleRadians * 180 / Math.PI;
    if (!Number.isFinite(startAngleDegrees) || !Number.isFinite(endAngleDegrees) ||
        Math.abs(startAngleDegrees) > 1.0e12 || Math.abs(endAngleDegrees) > 1.0e12) {
      throw new Error(`dynamic ARC ${handle} angles are invalid`);
    }
    return {
      entityType,
      handle,
      sourceObjectIndex,
      layerHandle,
      center,
      radius,
      startAngleDegrees,
      endAngleDegrees,
      extrusion
    };
  }
  if (entityType === "ELLIPSE" || entityType === "SPLINE") {
    return dynamicCurveEntity(raw, entityType);
  }
  if (entityType === "DIMENSION_LINEAR" || entityType === "DIMENSION_ALIGNED") {
    return dynamicDimensionEntity(raw, entityType);
  }
  if (entityType === "DIMENSION_RADIUS") return dynamicRadialDimensionEntity(raw);
  if (entityType === "DIMENSION_ANG2LN") return dynamicAngularDimensionEntity(raw);
  if (entityType === "LEADER") {
    return dynamicLeaderEntity(raw);
  }
  if (entityType === "TEXT" || entityType === "MTEXT" ||
      entityType === "ATTRIB" || entityType === "ATTDEF") {
    const rawText = entityType === "MTEXT" ? raw.text
      : entityType === "ATTDEF" ? raw.default_value : raw.text_value;
    if (typeof rawText !== "string" || rawText.length > 4 * 1024 * 1024) return null;
    const insertion = dynamicTextPoint(
      raw.ins_pt, `dynamic ${entityType} ${handle} insertion`
    );
    const alignmentPoint = raw.alignment_pt == null ? null : dynamicTextPoint(
      raw.alignment_pt, `dynamic ${entityType} ${handle} alignment`
    );
    const heightValue = entityType === "MTEXT" ? raw.text_height : raw.height;
    const height = heightValue == null ? 0 : finiteNumber(
      heightValue, `dynamic ${entityType} ${handle} height`
    );
    if (height < 0 || height > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`dynamic ${entityType} ${handle} height is implausible`);
    }
    const rotationRadians = raw.rotation == null ? 0 : finiteNumber(
      raw.rotation, `dynamic ${entityType} ${handle} rotation`
    );
    const rotationDegrees = rotationRadians * 180 / Math.PI;
    if (!Number.isFinite(rotationDegrees) || Math.abs(rotationDegrees) > 1.0e12) {
      throw new Error(`dynamic ${entityType} ${handle} rotation is invalid`);
    }
    const extrusion = raw.extrusion == null ? [0, 0, 1] as [number, number, number]
      : point3(raw.extrusion, `dynamic ${entityType} ${handle} extrusion`);
    const normalLength = Math.hypot(...extrusion);
    if (!Number.isFinite(normalLength) || normalLength <= 1.0e-12) {
      throw new Error(`dynamic ${entityType} ${handle} extrusion is invalid`);
    }
    const ownerHandle = absoluteHandleOrNull(raw.ownerhandle) ?? "";
    const styleHandle = absoluteHandleOrNull(raw.style) ?? "";
    const attributeTag = typeof raw.tag === "string" ? raw.tag : "";
    if (attributeTag.length > 255) {
      throw new Error(`dynamic ${entityType} ${handle} attribute tag is too long`);
    }
    const attributeFlags = raw.flags == null ? -1 : integer(
      raw.flags, `dynamic ${entityType} ${handle} attribute flags`
    );
    if (attributeFlags < -1) {
      throw new Error(`dynamic ${entityType} ${handle} attribute flags are invalid`);
    }
    const horizontalAlignment = entityType === "MTEXT" ? 0 : raw.horiz_alignment == null
      ? 0 : integer(raw.horiz_alignment, `dynamic ${entityType} ${handle} horizontal alignment`);
    const verticalAlignment = entityType === "MTEXT" ? 0 : raw.vert_alignment == null
      ? 0 : integer(raw.vert_alignment, `dynamic ${entityType} ${handle} vertical alignment`);
    const widthFactor = entityType === "MTEXT" || raw.width_factor == null ? 1 : finiteNumber(
      raw.width_factor, `dynamic ${entityType} ${handle} width factor`
    );
    if (widthFactor < 0 || widthFactor > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`dynamic ${entityType} ${handle} width factor is implausible`);
    }
    const mtextReferenceWidth = entityType === "MTEXT" && raw.rect_width != null
      ? finiteNumber(raw.rect_width, `dynamic MTEXT ${handle} reference width`)
      : null;
    if (mtextReferenceWidth !== null &&
        (mtextReferenceWidth < 0 || mtextReferenceWidth > MAXIMUM_PLAUSIBLE_COORDINATE)) {
      throw new Error(`dynamic MTEXT ${handle} reference width is implausible`);
    }
    const mtextAttachmentPoint = entityType === "MTEXT" && raw.attachment != null
      ? integer(raw.attachment, `dynamic MTEXT ${handle} attachment point`)
      : null;
    if (mtextAttachmentPoint !== null &&
        (mtextAttachmentPoint < 1 || mtextAttachmentPoint > 9)) {
      throw new Error(`dynamic MTEXT ${handle} attachment point is invalid`);
    }
    const xAxisDirection = entityType === "MTEXT" && raw.x_axis_dir != null
      ? dynamicTextPoint(raw.x_axis_dir, `dynamic MTEXT ${handle} x-axis direction`)
      : null;
    const invisible = raw.invisible == null ? false : integer(
      raw.invisible, `dynamic ${entityType} ${handle} invisible flag`
    );
    if (invisible !== 0 && invisible !== 1) {
      throw new Error(`dynamic ${entityType} ${handle} invisible flag is invalid`);
    }
    return {
      entityType,
      handle,
      sourceObjectIndex,
      layerHandle,
      ownerHandle,
      text: rawText,
      insertion,
      alignmentPoint,
      height,
      rotationDegrees,
      styleHandle,
      attributeTag,
      attributeFlags,
      horizontalAlignment,
      verticalAlignment,
      widthFactor,
      mtextReferenceWidth,
      mtextAttachmentPoint,
      xAxisDirection,
      invisible: invisible === 1,
      extrusion
    };
  }
  if (entityType === "INSERT") {
    const blockHeader = absoluteHandleOrNull(raw.block_header);
    const blockName = blockHeader ? blockHeaderNames.get(blockHeader) : undefined;
    if (!blockName) return null;
    const anchor = point3(raw.ins_pt, `source INSERT ${handle} anchor`);
    const scale = raw.scale == null
      ? [1, 1, 1] as [number, number, number]
      : point3(raw.scale, `source INSERT ${handle} scale`);
    if (scale.some((value) => value === 0 || Math.abs(value) > 1_000_000)) {
      throw new Error(`source INSERT ${handle} scale is invalid`);
    }
    const rotationRadians = raw.rotation == null
      ? 0 : finiteNumber(raw.rotation, `source INSERT ${handle} rotation`);
    const rotationDegrees = rotationRadians * 180 / Math.PI;
    if (!Number.isFinite(rotationDegrees) || Math.abs(rotationDegrees) > 1.0e12) {
      throw new Error(`source INSERT ${handle} rotation is invalid`);
    }
    const rowCount = raw.row_count == null ? 1 : integer(raw.row_count, `source INSERT ${handle} row count`);
    const columnCount = raw.column_count == null
      ? 1 : integer(raw.column_count, `source INSERT ${handle} column count`);
    if (rowCount < 1 || rowCount > 10_000 || columnCount < 1 || columnCount > 10_000) {
      throw new Error(`source INSERT ${handle} array dimensions are invalid`);
    }
    const rowSpacing = raw.row_spacing == null
      ? 0 : finiteNumber(raw.row_spacing, `source INSERT ${handle} row spacing`);
    const columnSpacing = raw.column_spacing == null
      ? 0 : finiteNumber(raw.column_spacing, `source INSERT ${handle} column spacing`);
    if (Math.abs(rowSpacing) > MAXIMUM_PLAUSIBLE_COORDINATE ||
        Math.abs(columnSpacing) > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`source INSERT ${handle} array spacing is implausible`);
    }
    const extrusion = raw.extrusion == null ? [0, 0, 1] as [number, number, number]
      : point3(raw.extrusion, `source INSERT ${handle} extrusion`);
    return {
      entityType: "INSERT",
      handle,
      sourceObjectIndex,
      layerHandle,
      blockName,
      anchor,
      scale,
      rotationDegrees,
      rowCount,
      columnCount,
      rowSpacing,
      columnSpacing,
      extrusion
    };
  }
  if (entityType !== "HATCH") return null;
  // LibreDWG omits a zero-count paths array. Preserve the empty source HATCH.
  const rawPaths = raw.paths === undefined ? [] : Array.isArray(raw.paths) ? raw.paths : null;
  if (!rawPaths) return null;
  const paths = rawPaths.map((value, pathIndex) => dynamicHatchPath(
    value, `dynamic HATCH ${handle} path ${pathIndex}`
  ));
  const extrusion = raw.extrusion == null ? [0, 0, 1] as [number, number, number]
    : point3(raw.extrusion, `dynamic HATCH ${handle} extrusion`);
  const elevation = raw.elevation == null ? 0 : finiteNumber(raw.elevation, "dynamic HATCH elevation");
  const hatchStyle = raw.style === undefined ? undefined : integer(raw.style, "dynamic HATCH style");
  if (hatchStyle !== undefined && (hatchStyle < 0 || hatchStyle > 2)) {
    throw new Error(`dynamic HATCH ${handle} style is invalid`);
  }
  return {
    entityType: "HATCH",
    handle,
    sourceObjectIndex,
    layerHandle,
    patternName: typeof raw.name === "string" ? raw.name : "",
    ...(hatchStyle === undefined ? {} : {hatchStyle}),
    elevation,
    extrusion,
    paths
  };
}

function dynamicHatchPath(value: unknown, name: string): LibreDwgDynamicHatchPath {
  if (typeof value !== "object" || value === null) throw new Error(`${name} is invalid`);
  const raw = value as {
    flag?: unknown;
    closed?: unknown;
    polyline_paths?: unknown;
    segs?: unknown;
    boundary_handles?: unknown;
  };
  const flags = integer(raw.flag ?? 0, `${name} flags`);
  // LibreDWG minJSON preserves extended boundary-path bits used by real
  // ordinary HATCH objects (for example 256/257). Keep the source value
  // intact while bounding it as a finite 16-bit flag field.
  if (flags < 0 || flags > 0xFFFF) throw new Error(`${name} flags are invalid`);
  // The decoder can emit a path record with only its flag and an explicitly
  // empty reference list. Retain the path as a missing boundary, not an area.
  if (raw.polyline_paths === undefined && raw.segs === undefined &&
      Array.isArray(raw.boundary_handles) && raw.boundary_handles.length === 0 &&
      (raw.closed === undefined || raw.closed === true || raw.closed === 1)) {
    return { flags, closed: true, points: [], bulges: [], unresolved: true };
  }
  if (raw.polyline_paths != null) {
    if (!Array.isArray(raw.polyline_paths)) throw new Error(`${name} polyline boundary is invalid`);
    if (raw.polyline_paths.length >= 3) {
      const points: [number, number][] = [];
      const bulges: number[] = [];
      for (const [index, item] of raw.polyline_paths.entries()) {
        if (typeof item !== "object" || item === null ||
            !Array.isArray((item as { point?: unknown }).point)) {
          throw new Error(`${name} point ${index} is invalid`);
        }
        const point = (item as { point: unknown }).point;
        if (!Array.isArray(point) || point.length < 2 ||
            !plausibleCoordinate(point[0]) || !plausibleCoordinate(point[1])) {
          throw new Error(`${name} point ${index} coordinates are invalid`);
        }
        points.push([point[0], point[1]]);
        const bulge = (item as { bulge?: unknown }).bulge;
        const parsedBulge = bulge == null ? 0 : finiteNumber(
          bulge, `${name} point ${index} bulge`
        );
        if (Math.abs(parsedBulge) > 1.0e6) {
          throw new Error(`${name} point ${index} bulge is invalid`);
        }
        bulges.push(parsedBulge);
      }
      const closed = raw.closed === true || raw.closed === 1;
      if (!closed) throw new Error(`${name} path must be closed`);
      return {
        flags,
        closed,
        points,
        bulges
      };
    }
  }
  // Some paths have decoded vertices, but too few to form a closed boundary.
  // Keep those vertices as evidence without constructing an area.
  if (Array.isArray(raw.polyline_paths) && raw.polyline_paths.length < 3 &&
      raw.segs == null) {
    const closed = raw.closed == null ? true : raw.closed === true || raw.closed === 1;
    if (!closed) throw new Error(`${name} path must be closed`);
    const points: [number, number][] = [];
    const bulges: number[] = [];
    for (const [index, item] of raw.polyline_paths.entries()) {
      if (typeof item !== "object" || item === null ||
          !Array.isArray((item as { point?: unknown }).point)) {
        throw new Error(`${name} unresolved point ${index} is invalid`);
      }
      const point = (item as { point: unknown }).point;
      if (!Array.isArray(point) || point.length < 2 ||
          !plausibleCoordinate(point[0]) || !plausibleCoordinate(point[1])) {
        throw new Error(`${name} unresolved point ${index} coordinates are invalid`);
      }
      const bulge = (item as { bulge?: unknown }).bulge;
      const parsedBulge = bulge == null ? 0 : finiteNumber(
        bulge, `${name} unresolved point ${index} bulge`
      );
      // Unresolved associative boundaries retain the value as source evidence
      // only; they are never sampled into geometry. Match the native catalog's
      // finite-number bound instead of rejecting large valid bulges.
      if (Math.abs(parsedBulge) > MAXIMUM_PLAUSIBLE_COORDINATE) {
        throw new Error(`${name} unresolved point ${index} bulge is invalid`);
      }
      points.push([point[0], point[1]]);
      bulges.push(parsedBulge);
    }
    return { flags, closed, points, bulges, unresolved: true };
  }
  if (!Array.isArray(raw.segs) || raw.segs.length === 0 || raw.segs.length > 1_000_000) {
    throw new Error(`${name} lacks a supported boundary path`);
  }
  const closed = raw.closed == null ? true : raw.closed === true || raw.closed === 1;
  if (!closed) throw new Error(`${name} path must be closed`);
  const edges: LibreDwgDynamicHatchEdge[] = [];
  for (const [index, value] of raw.segs.entries()) {
    const edge = dynamicHatchEdge(value, `${name} edge ${index}`);
    if ("unsupportedEdgeType" in edge) {
      // A boundary with an undecoded edge cannot define a closed fill.
      return { flags, closed, points: [], bulges: [], unresolved: true, ...edge };
    }
    edges.push(edge);
  }
  return {
    flags,
    // LibreDWG does not repeat the closed bit for its analytic edge-path form;
    // a boundary path is implicitly closed unless the source explicitly says otherwise.
    closed,
    points: [],
    bulges: [],
    edges
  };
}

function dynamicHatchEdge(value: unknown, name: string): LibreDwgDynamicHatchEdge | { unsupportedEdgeType: number } {
  if (typeof value !== "object" || value === null) throw new Error(`${name} is invalid`);
  const raw = value as {
    curve_type?: unknown;
    first_endpoint?: unknown;
    second_endpoint?: unknown;
    center?: unknown;
    radius?: unknown;
    start_angle?: unknown;
    end_angle?: unknown;
    is_ccw?: unknown;
    endpoint?: unknown;
    minor_major_ratio?: unknown;
    degree?: unknown;
    is_rational?: unknown;
    rational?: unknown;
    is_periodic?: unknown;
    periodic?: unknown;
    knots?: unknown;
    control_points?: unknown;
    weights?: unknown;
  };
  const edgeType = integer(raw.curve_type, `${name} type`);
  const angle = (value: unknown, field: string): number => {
    const parsed = finiteNumber(value, `${name} ${field}`);
    if (Math.abs(parsed) > 1.0e12) throw new Error(`${name} ${field} is implausible`);
    return parsed;
  };
  const direction = (value: unknown): boolean => {
    if (value === true || value === false) return value;
    const parsed = integer(value, `${name} counter-clockwise flag`);
    if (parsed !== 0 && parsed !== 1) {
      throw new Error(`${name} counter-clockwise flag is invalid`);
    }
    return parsed === 1;
  };
  if (edgeType === 1) {
    return {
      edgeType,
      start: dynamicPolylinePoint(raw.first_endpoint, `${name} start`),
      end: dynamicPolylinePoint(raw.second_endpoint, `${name} end`)
    };
  }
  if (edgeType === 2) {
    const radius = finiteNumber(raw.radius, `${name} radius`);
    if (!(radius > 0) || radius > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`${name} radius is invalid`);
    }
    return {
      edgeType,
      center: dynamicPolylinePoint(raw.center, `${name} center`),
      radius,
      startAngleRadians: angle(raw.start_angle, "start angle"),
      endAngleRadians: angle(raw.end_angle, "end angle"),
      counterClockwise: direction(raw.is_ccw == null ? 1 : raw.is_ccw)
    };
  }
  if (edgeType === 3) {
    const ratio = finiteNumber(raw.minor_major_ratio, `${name} minor-major ratio`);
    if (!(ratio > 0) || ratio > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`${name} minor-major ratio is invalid`);
    }
    return {
      edgeType,
      center: dynamicPolylinePoint(raw.center, `${name} center`),
      majorAxis: dynamicPolylinePoint(raw.endpoint, `${name} major axis`),
      ratio,
      startAngleRadians: angle(raw.start_angle, "start angle"),
      endAngleRadians: angle(raw.end_angle, "end angle"),
      counterClockwise: direction(raw.is_ccw == null ? 1 : raw.is_ccw)
    };
  }
  if (edgeType === 4) {
    const degree = integer(raw.degree, `${name} degree`);
    const rational = hatchEdgeFlag(
      raw.is_rational ?? raw.rational ?? 0, `${name} rational flag`
    );
    const periodic = hatchEdgeFlag(
      raw.is_periodic ?? raw.periodic ?? 0, `${name} periodic flag`
    );
    const rawKnots = raw.knots;
    const rawControlPoints = raw.control_points;
    if (!Array.isArray(rawKnots) || !Array.isArray(rawControlPoints) ||
        rawControlPoints.length === 0 ||
        rawControlPoints.length > 1_000_000 || rawKnots.length > 1_000_000 ||
        degree < 1 || degree > 16 ||
        rawKnots.length !== rawControlPoints.length + degree + 1) {
      throw new Error(`${name} spline definition is invalid`);
    }
    const knots = rawKnots.map((value, index) => {
      const knot = finiteNumber(value, `${name} knot ${index}`);
      if (Math.abs(knot) > MAXIMUM_PLAUSIBLE_COORDINATE) {
        throw new Error(`${name} knot ${index} is implausible`);
      }
      return knot;
    });
    if (knots.some((value, index) => index > 0 && value < knots[index - 1])) {
      throw new Error(`${name} spline knots are not monotonic`);
    }
    const controlPoints = rawControlPoints.map((value, index) => {
      if (typeof value !== "object" || value === null ||
          !Array.isArray((value as { point?: unknown }).point)) {
        throw new Error(`${name} control point ${index} is invalid`);
      }
      return dynamicPolylinePoint(
        (value as { point: unknown }).point,
        `${name} control point ${index}`
      );
    });
    const rawWeights = raw.weights == null ? [] : raw.weights;
    if (!Array.isArray(rawWeights) || rawWeights.length > 1_000_000 ||
        (rawWeights.length !== 0 && rawWeights.length !== controlPoints.length)) {
      throw new Error(`${name} spline weights are invalid`);
    }
    const weights = rawWeights.map((value, index) => {
      const weight = finiteNumber(value, `${name} weight ${index}`);
      if (!(weight > 0) || weight > MAXIMUM_PLAUSIBLE_COORDINATE) {
        throw new Error(`${name} weight ${index} is invalid`);
      }
      return weight;
    });
    if (rational && weights.length !== controlPoints.length) {
      throw new Error(`${name} rational spline edge lacks weights`);
    }
    // The bounded native sampler follows the non-periodic knot vector. Keep
    // periodic source evidence fail-closed until a periodic edge contract is
    // independently specified; do not silently unwrap it as an open spline.
    if (periodic) throw new Error(`${name} periodic spline edge is unsupported`);
    return { edgeType, degree, rational, periodic, knots, controlPoints, weights };
  }
  // Keep the decoder's numeric edge kind as source evidence. In particular,
  // LibreDWG can emit a bare curve_type of 0 with no geometry fields.
  if (edgeType >= 0 && edgeType <= 0xFF) return { unsupportedEdgeType: edgeType };
  throw new Error(`${name} has invalid edge type ${edgeType}`);
}

function hatchEdgeFlag(value: unknown, name: string): boolean {
  const parsed = integer(value, name);
  if (parsed !== 0 && parsed !== 1) throw new Error(`${name} must be 0 or 1`);
  return parsed === 1;
}

function dynamicPolylinePoint(value: unknown, name: string): [number, number] {
  if (!Array.isArray(value) || value.length < 2 ||
      !plausibleCoordinate(value[0]) || !plausibleCoordinate(value[1])) {
    throw new Error(`${name} coordinates are invalid`);
  }
  return [value[0], value[1]];
}

function dynamicTextPoint(value: unknown, name: string): [number, number, number] {
  if (!Array.isArray(value) || value.length < 2 ||
      !plausibleCoordinate(value[0]) ||
      !plausibleCoordinate(value[1]) ||
      (value.length >= 3 && !plausibleCoordinate(value[2]))) {
    throw new Error(`${name} coordinates are invalid`);
  }
  return [value[0], value[1], value.length >= 3 ? value[2] as number : 0];
}

function dynamicPolylineWidth(value: unknown, name: string): number {
  const width = finiteNumber(value, name);
  if (width < 0 || width > MAXIMUM_PLAUSIBLE_COORDINATE) {
    throw new Error(`${name} is implausible`);
  }
  return width;
}
