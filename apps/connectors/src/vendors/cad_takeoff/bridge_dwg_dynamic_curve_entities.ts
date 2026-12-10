import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  point3
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamicEllipseEntity,
  LibreDwgDynamicSplineEntity,
  RawLibreDwgObject
} from "./bridge_dwg_catalog_types.js";

const PI = Math.PI;
const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;
const MAXIMUM_CURVE_ITEMS = 1_000_000;

export function isDynamicCurveSourceType(value: string): boolean {
  return value === "ELLIPSE" || value === "SPLINE";
}

export function dynamicCurveEntity(
  raw: RawLibreDwgObject,
  entityType: string
): LibreDwgDynamicEllipseEntity | LibreDwgDynamicSplineEntity | null {
  const handle = absoluteHandle(raw.handle, "dynamic block entity handle");
  const sourceObjectIndex = integer(raw.index, "dynamic block entity index");
  const layerHandle = absoluteHandleOrNull(raw.layer) ?? "";
  const ownerHandle = absoluteHandleOrNull(raw.ownerhandle) ?? "";
  const extrusion = raw.extrusion == null
    ? [0, 0, 1] as [number, number, number]
    : point3(raw.extrusion, `dynamic ${entityType} ${handle} extrusion`);
  const normalLength = Math.hypot(...extrusion);
  if (!Number.isFinite(normalLength) || normalLength <= 1.0e-12) {
    throw new Error(`dynamic ${entityType} ${handle} extrusion is invalid`);
  }
  const invisibleValue = raw.invisible == null
    ? 0 : integer(raw.invisible, `dynamic ${entityType} ${handle} invisible flag`);
  if (invisibleValue !== 0 && invisibleValue !== 1) {
    throw new Error(`dynamic ${entityType} ${handle} invisible flag is invalid`);
  }

  if (entityType === "ELLIPSE") {
    const center = point3(raw.center, `dynamic ELLIPSE ${handle} center`);
    const majorAxis = point3(raw.sm_axis, `dynamic ELLIPSE ${handle} major axis`);
    const ratio = finiteNumber(raw.axis_ratio, `dynamic ELLIPSE ${handle} ratio`);
    const startParameter = raw.start_angle == null ? 0 : finiteNumber(
      raw.start_angle, `dynamic ELLIPSE ${handle} start parameter`
    );
    const endParameter = raw.end_angle == null ? 2 * PI : finiteNumber(
      raw.end_angle, `dynamic ELLIPSE ${handle} end parameter`
    );
    const majorLength = Math.hypot(...majorAxis);
    if (!(majorLength > 1.0e-12) || majorLength > MAXIMUM_PLAUSIBLE_COORDINATE ||
        !(ratio > 0) || ratio > MAXIMUM_PLAUSIBLE_COORDINATE ||
        Math.abs(startParameter) > 1.0e12 || Math.abs(endParameter) > 1.0e12) {
      throw new Error(`dynamic ELLIPSE ${handle} geometry is invalid`);
    }
    const crossLength = Math.hypot(
      extrusion[1] * majorAxis[2] - extrusion[2] * majorAxis[1],
      extrusion[2] * majorAxis[0] - extrusion[0] * majorAxis[2],
      extrusion[0] * majorAxis[1] - extrusion[1] * majorAxis[0]
    );
    if (!(crossLength > 1.0e-12)) {
      throw new Error(`dynamic ELLIPSE ${handle} major axis is not in the source plane`);
    }
    return {
      entityType: "ELLIPSE",
      handle,
      sourceObjectIndex,
      layerHandle,
      ownerHandle,
      center,
      majorAxis,
      ratio,
      startParameter,
      endParameter,
      invisible: invisibleValue === 1,
      extrusion
    };
  }

  if (entityType !== "SPLINE") return null;
  const rawControlPoints = Array.isArray(raw.ctrl_pts) ? raw.ctrl_pts : null;
  const rawKnots = Array.isArray(raw.knots) ? raw.knots : null;
  const rawFitPoints = raw.fit_pts == null ? [] : raw.fit_pts;
  if (!Array.isArray(rawFitPoints) || rawFitPoints.length > MAXIMUM_CURVE_ITEMS) {
    throw new Error(`dynamic SPLINE ${handle} fit points are invalid`);
  }
  const fitPointOnly = rawFitPoints.length >= 2 &&
    (rawControlPoints == null || rawControlPoints.length === 0) &&
    (rawKnots == null || rawKnots.length === 0);
  if (!fitPointOnly && (!rawControlPoints || !rawKnots || rawControlPoints.length === 0 ||
      rawControlPoints.length > MAXIMUM_CURVE_ITEMS ||
      rawKnots.length > MAXIMUM_CURVE_ITEMS)) return null;
  const degree = integer(raw.degree, `dynamic SPLINE ${handle} degree`);
  const scenario = raw.scenario == null ? 0 : integer(
    raw.scenario, `dynamic SPLINE ${handle} scenario`
  );
  const rational = binaryFlag(raw.rational ?? 0, `dynamic SPLINE ${handle} rational`);
  const closed = binaryFlag(raw.closed_b ?? 0, `dynamic SPLINE ${handle} closed flag`);
  const periodic = binaryFlag(
    raw.periodic_b ?? raw.periodic ?? 0,
    `dynamic SPLINE ${handle} periodic flag`
  );
  const weighted = binaryFlag(raw.weighted ?? 0, `dynamic SPLINE ${handle} weighted flag`);
  if (degree < 1 || degree > 16 || scenario < 0 || scenario > 32 ||
      (!fitPointOnly && rawKnots!.length !== rawControlPoints!.length + degree + 1)) {
    throw new Error(`dynamic SPLINE ${handle} definition is invalid`);
  }
  const controlPoints = fitPointOnly ? [] : rawControlPoints!.map((value, index) => sourceCurvePoint(
    value, `dynamic SPLINE ${handle} control point ${index}`
  ));
  const knots = fitPointOnly ? [] : rawKnots!.map((value, index) => finiteNumber(
    value, `dynamic SPLINE ${handle} knot ${index}`
  ));
  if (knots.some((value, index) => index > 0 && value < knots[index - 1])) {
    throw new Error(`dynamic SPLINE ${handle} knots are not monotonic`);
  }
  const embeddedWeights = fitPointOnly ? [] : rawControlPoints!.map((value, index) => {
    if (typeof value !== "object" || value === null || !("w" in value)) return null;
    const embedded = (value as { w?: unknown }).w;
    return finiteNumber(embedded, `dynamic SPLINE ${handle} embedded weight ${index}`);
  });
  const hasEmbeddedWeights = embeddedWeights.some((value) => value !== null);
  if (hasEmbeddedWeights && embeddedWeights.some((value) => value === null)) {
    throw new Error(`dynamic SPLINE ${handle} embedded weights are incomplete`);
  }
  const rawWeights = raw.weights == null
    ? (hasEmbeddedWeights ? embeddedWeights : []) : raw.weights;
  if (!Array.isArray(rawWeights) || rawWeights.length > MAXIMUM_CURVE_ITEMS ||
      (rawWeights.length !== 0 && rawWeights.length !== controlPoints.length)) {
    throw new Error(`dynamic SPLINE ${handle} weights are invalid`);
  }
  const weights = rawWeights.map((value, index) => {
    const weight = finiteNumber(value, `dynamic SPLINE ${handle} weight ${index}`);
    if (!(weight > 0) || weight > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`dynamic SPLINE ${handle} weight ${index} is invalid`);
    }
    return weight;
  });
  if (hasEmbeddedWeights && raw.weights != null &&
      weights.some((value, index) => value !== embeddedWeights[index])) {
    throw new Error(`dynamic SPLINE ${handle} explicit and embedded weights conflict`);
  }
  if ((weighted || rational) && weights.length !== controlPoints.length) {
    throw new Error(`dynamic SPLINE ${handle} weighted control points lack weights`);
  }
  const fitPoints = rawFitPoints.map((value, index) => sourceCurvePoint(
    value, `dynamic SPLINE ${handle} fit point ${index}`
  ));
  if (fitPointOnly && fitPoints.length < 2) {
    throw new Error(`dynamic SPLINE ${handle} fit-point definition is invalid`);
  }
  const tangent = (value: unknown, name: string): [number, number, number] | null => {
    if (value == null) return null;
    const point = sourceCurvePoint(value, name);
    return fitPointOnly && point.every((coordinate) => coordinate === 0) ? null : point;
  };
  const startTangent = tangent(
    raw.start_tangent ?? raw.beg_tan_vec, `dynamic SPLINE ${handle} start tangent`
  );
  const endTangent = tangent(
    raw.end_tangent ?? raw.end_tan_vec, `dynamic SPLINE ${handle} end tangent`
  );
  const knotTolerance = raw.knot_tol ?? 1.0e-10;
  const controlTolerance = raw.ctrl_tol ?? 1.0e-10;
  const fitTolerance = raw.fit_tol === undefined ? null : finiteNumber(
    raw.fit_tol, `dynamic SPLINE ${handle} fit tolerance`
  );
  const parsedKnotTolerance = finiteNumber(
    knotTolerance, `dynamic SPLINE ${handle} knot tolerance`
  );
  const parsedControlTolerance = finiteNumber(
    controlTolerance, `dynamic SPLINE ${handle} control tolerance`
  );
  if (parsedKnotTolerance < 0 || parsedKnotTolerance > MAXIMUM_PLAUSIBLE_COORDINATE ||
      parsedControlTolerance < 0 || parsedControlTolerance > MAXIMUM_PLAUSIBLE_COORDINATE ||
      (fitTolerance !== null && (fitTolerance < 0 || fitTolerance > MAXIMUM_PLAUSIBLE_COORDINATE))) {
    throw new Error(`dynamic SPLINE ${handle} tolerances are invalid`);
  }
  return {
    entityType: "SPLINE",
    handle,
    sourceObjectIndex,
    layerHandle,
    ownerHandle,
    scenario,
    degree,
    rational,
    closed,
    periodic,
    knotTolerance: parsedKnotTolerance,
    controlTolerance: parsedControlTolerance,
    fitTolerance,
    weighted,
    knots,
    controlPoints,
    weights,
    fitPoints: fitPoints.map((value, index) => sourceCurvePoint(
      value, `dynamic SPLINE ${handle} fit point ${index}`
    )),
    startTangent,
    endTangent,
    invisible: invisibleValue === 1,
    extrusion
  };
}

function binaryFlag(value: unknown, name: string): boolean {
  const parsed = integer(value, name);
  if (parsed !== 0 && parsed !== 1) throw new Error(`${name} must be 0 or 1`);
  return parsed === 1;
}

function sourceCurvePoint(value: unknown, name: string): [number, number, number] {
  if (Array.isArray(value)) return point3(value, name);
  if (typeof value !== "object" || value === null) {
    throw new Error(`${name} coordinates are invalid`);
  }
  const raw = value as { x?: unknown; y?: unknown; z?: unknown };
  const x = finiteNumber(raw.x, `${name} x`);
  const y = finiteNumber(raw.y, `${name} y`);
  const z = raw.z == null ? 0 : finiteNumber(raw.z, `${name} z`);
  if ([x, y, z].some((coordinate) => Math.abs(coordinate) > MAXIMUM_PLAUSIBLE_COORDINATE)) {
    throw new Error(`${name} coordinates are implausible`);
  }
  return [x, y, z];
}
