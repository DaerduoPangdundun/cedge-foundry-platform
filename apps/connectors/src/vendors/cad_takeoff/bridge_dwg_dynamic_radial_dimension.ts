import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  plausibleCoordinate,
  point3
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamicRadialDimensionEntity,
  RawLibreDwgObject
} from "./bridge_dwg_catalog_types.js";

const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;
const MAXIMUM_TEXT_BYTES = 4 * 1024 * 1024;

function sourcePoint(value: unknown, name: string): [number, number, number] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3 ||
      !plausibleCoordinate(value[0]) || !plausibleCoordinate(value[1]) ||
      (value.length === 3 && !plausibleCoordinate(value[2]))) {
    throw new Error(`${name} coordinates are invalid`);
  }
  return [value[0], value[1], value.length === 3 ? value[2] as number : 0];
}

function nullableSourceHandle(value: unknown, name: string): string | null {
  if (value == null) return null;
  if (Array.isArray(value) && value.length === 4 && value[0] === 5 &&
      value[1] === 0 && value[2] === 0 && value[3] === 0) return null;
  return absoluteHandle(value, name);
}

function degreesFromRadians(value: unknown, name: string): number {
  const radians = finiteNumber(value, name);
  const degrees = radians * 180 / Math.PI;
  if (!Number.isFinite(degrees) || Math.abs(degrees) > 1.0e12) {
    throw new Error(`${name} is implausible`);
  }
  return degrees;
}

function boundedInteger(value: unknown, name: string, minimum: number, maximum: number): number {
  const parsed = integer(value, name);
  if (parsed < minimum || parsed > maximum) throw new Error(`${name} is out of range`);
  return parsed;
}

function boundedNumber(value: unknown, name: string, minimum: number, maximum: number): number {
  const parsed = finiteNumber(value, name);
  if (parsed < minimum || parsed > maximum) throw new Error(`${name} is out of range`);
  return parsed;
}

function validPlane(vector: [number, number, number], name: string): [number, number, number] {
  const length = Math.hypot(...vector);
  if (!Number.isFinite(length) || length <= 1.0e-12) throw new Error(`${name} is invalid`);
  return vector;
}

export function isDynamicRadialDimensionSourceType(value: string): boolean {
  return value === "DIMENSION_RADIUS";
}

export function dynamicRadialDimensionEntity(
  raw: RawLibreDwgObject
): LibreDwgDynamicRadialDimensionEntity {
  const handle = absoluteHandle(raw.handle, "dynamic DIMENSION_RADIUS handle");
  const sourceObjectIndex = integer(raw.index, "dynamic DIMENSION_RADIUS index");
  const layerHandle = nullableSourceHandle(raw.layer, "dynamic DIMENSION_RADIUS layer") ?? "";
  const ownerHandle = nullableSourceHandle(raw.ownerhandle, "dynamic DIMENSION_RADIUS owner") ?? "";
  const flags = boundedInteger(raw.flag ?? 0, "dynamic DIMENSION_RADIUS flags", 0, 0x7fffffff);
  const flags1 = boundedInteger(raw.flag1 ?? 0, "dynamic DIMENSION_RADIUS flags1", 0, 0x7fffffff);
  const dimensionType = flags & 15;
  if (dimensionType !== 4) {
    throw new Error(`dynamic DIMENSION_RADIUS ${handle} type flags are inconsistent`);
  }
  const measurement = boundedNumber(
    raw.act_measurement, "dynamic DIMENSION_RADIUS measurement", -1,
    MAXIMUM_PLAUSIBLE_COORDINATE
  );
  // -1 is a saved, unevaluated measurement. Preserve it as source evidence;
  // the native projection exposes no numeric measurement for this sentinel.
  if (!(measurement > 0) && measurement !== -1) {
    throw new Error(`dynamic DIMENSION_RADIUS ${handle} measurement is invalid`);
  }
  const userText = raw.user_text == null ? "" : raw.user_text;
  if (typeof userText !== "string" || Buffer.byteLength(userText, "utf8") > MAXIMUM_TEXT_BYTES) {
    throw new Error(`dynamic DIMENSION_RADIUS ${handle} user text is invalid`);
  }
  const radialCenterPoint = sourcePoint(
    raw.def_pt, `dynamic DIMENSION_RADIUS ${handle} radial center point`
  );
  const firstArcPoint = sourcePoint(
    raw.first_arc_pt, `dynamic DIMENSION_RADIUS ${handle} first arc point`
  );
  const radiusVectorLength = Math.hypot(
    firstArcPoint[0] - radialCenterPoint[0],
    firstArcPoint[1] - radialCenterPoint[1],
    firstArcPoint[2] - radialCenterPoint[2]
  );
  if (!Number.isFinite(radiusVectorLength) || radiusVectorLength <= 1.0e-12) {
    throw new Error(`dynamic DIMENSION_RADIUS ${handle} center and arc points are degenerate`);
  }
  const rawInsertionScale = raw.ins_scale == null ||
    (Array.isArray(raw.ins_scale) && raw.ins_scale.length === 3 &&
      raw.ins_scale.every((value) => value === 0))
    ? [1, 1, 1] : raw.ins_scale;
  const insertionScale = validPlane(
    sourcePoint(rawInsertionScale,
      `dynamic DIMENSION_RADIUS ${handle} insertion scale`),
    `dynamic DIMENSION_RADIUS ${handle} insertion scale`
  );
  if (insertionScale.some((value) => value === 0 || Math.abs(value) > 1.0e6)) {
    throw new Error(`dynamic DIMENSION_RADIUS ${handle} insertion scale is invalid`);
  }
  const extrusion = validPlane(
    point3(raw.extrusion == null ? [0, 0, 1] : raw.extrusion,
      `dynamic DIMENSION_RADIUS ${handle} extrusion`),
    `dynamic DIMENSION_RADIUS ${handle} extrusion`
  );
  const invisible = boundedInteger(raw.invisible ?? 0,
    `dynamic DIMENSION_RADIUS ${handle} invisible`, 0, 1) === 1;
  return {
    entityType: "DIMENSION_RADIUS", handle, sourceObjectIndex, layerHandle, ownerHandle,
    dimensionType, dimensionFlags: flags, dimensionFlags1: flags1, measurement, userText,
    radialCenterPoint, firstArcPoint,
    textMidpoint: sourcePoint(raw.text_midpt, `dynamic DIMENSION_RADIUS ${handle} text midpoint`),
    textRotationDegrees: degreesFromRadians(raw.text_rotation ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} text rotation`),
    insertionRotationDegrees: degreesFromRadians(raw.ins_rotation ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} insertion rotation`),
    insertionScale,
    attachmentPoint: boundedInteger(raw.attachment ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} attachment`, 0, 9),
    lineSpacingStyle: boundedInteger(raw.lspace_style ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} line spacing style`, 0, 2),
    lineSpacingFactor: boundedNumber(raw.lspace_factor ?? 1,
      `dynamic DIMENSION_RADIUS ${handle} line spacing factor`, 0,
      MAXIMUM_PLAUSIBLE_COORDINATE),
    flipArrow1: boundedInteger(raw.flip_arrow1 ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} flip arrow 1`, 0, 1),
    flipArrow2: boundedInteger(raw.flip_arrow2 ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} flip arrow 2`, 0, 1),
    cloneInsertionPoint: sourcePoint(raw.clone_ins_pt ?? [0, 0],
      `dynamic DIMENSION_RADIUS ${handle} clone insertion point`),
    obliqueAngleDegrees: degreesFromRadians(raw.oblique_angle ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} oblique angle`),
    leaderLength: boundedNumber(raw.leader_len ?? 0,
      `dynamic DIMENSION_RADIUS ${handle} leader length`, 0,
      MAXIMUM_PLAUSIBLE_COORDINATE),
    dimensionStyleHandle: nullableSourceHandle(raw.dimstyle,
      `dynamic DIMENSION_RADIUS ${handle} dimension style`),
    graphicsBlockHandle: nullableSourceHandle(raw.block,
      `dynamic DIMENSION_RADIUS ${handle} graphics block`),
    invisible, extrusion
  };
}
