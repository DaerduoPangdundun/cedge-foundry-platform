import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  plausibleCoordinate,
  point3
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamicAngularDimensionEntity,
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

function validVector(vector: [number, number, number], name: string): [number, number, number] {
  const length = Math.hypot(...vector);
  if (!Number.isFinite(length) || length <= 1.0e-12) throw new Error(`${name} is invalid`);
  return vector;
}

function validExtensionLine(
  start: [number, number, number],
  end: [number, number, number],
  name: string
): void {
  const length = Math.hypot(
    end[0] - start[0], end[1] - start[1], end[2] - start[2]
  );
  if (!Number.isFinite(length) || length <= 1.0e-12) {
    throw new Error(`${name} is degenerate`);
  }
}

export function isDynamicAngularDimensionSourceType(value: string): boolean {
  return value === "DIMENSION_ANG2LN";
}

export function dynamicAngularDimensionEntity(
  raw: RawLibreDwgObject
): LibreDwgDynamicAngularDimensionEntity {
  const handle = absoluteHandle(raw.handle, "dynamic DIMENSION_ANG2LN handle");
  const sourceObjectIndex = integer(raw.index, "dynamic DIMENSION_ANG2LN index");
  const layerHandle = nullableSourceHandle(raw.layer, "dynamic DIMENSION_ANG2LN layer") ?? "";
  const ownerHandle = nullableSourceHandle(raw.ownerhandle, "dynamic DIMENSION_ANG2LN owner") ?? "";
  const flags = boundedInteger(raw.flag ?? 0, "dynamic DIMENSION_ANG2LN flags", 0, 0x7fffffff);
  const flags1 = boundedInteger(raw.flag1 ?? 0, "dynamic DIMENSION_ANG2LN flags1", 0, 0x7fffffff);
  const dimensionType = flags & 15;
  if (dimensionType !== 2) {
    throw new Error(`dynamic DIMENSION_ANG2LN ${handle} type flags are inconsistent`);
  }
  const measurement = boundedNumber(
    raw.act_measurement, `dynamic DIMENSION_ANG2LN ${handle} measurement`,
    -MAXIMUM_PLAUSIBLE_COORDINATE, MAXIMUM_PLAUSIBLE_COORDINATE
  );
  const userText = raw.user_text == null ? "" : raw.user_text;
  if (typeof userText !== "string" || Buffer.byteLength(userText, "utf8") > MAXIMUM_TEXT_BYTES) {
    throw new Error(`dynamic DIMENSION_ANG2LN ${handle} user text is invalid`);
  }
  const angularDefinitionPoint = sourcePoint(
    raw.def_pt, `dynamic DIMENSION_ANG2LN ${handle} definition point`
  );
  const extensionLine1Start = sourcePoint(
    raw.xline1start_pt, `dynamic DIMENSION_ANG2LN ${handle} extension line 1 start`
  );
  const extensionLine1End = sourcePoint(
    raw.xline1end_pt, `dynamic DIMENSION_ANG2LN ${handle} extension line 1 end`
  );
  const extensionLine2Start = sourcePoint(
    raw.xline2start_pt, `dynamic DIMENSION_ANG2LN ${handle} extension line 2 start`
  );
  const extensionLine2End = sourcePoint(
    raw.xline2end_pt, `dynamic DIMENSION_ANG2LN ${handle} extension line 2 end`
  );
  validExtensionLine(extensionLine1Start, extensionLine1End,
    `dynamic DIMENSION_ANG2LN ${handle} extension line 1`);
  validExtensionLine(extensionLine2Start, extensionLine2End,
    `dynamic DIMENSION_ANG2LN ${handle} extension line 2`);
  const rawInsertionScale = raw.ins_scale == null ||
    (Array.isArray(raw.ins_scale) && raw.ins_scale.length === 3 &&
      raw.ins_scale.every((value) => value === 0))
    ? [1, 1, 1] : raw.ins_scale;
  const insertionScale = validVector(
    sourcePoint(rawInsertionScale,
      `dynamic DIMENSION_ANG2LN ${handle} insertion scale`),
    `dynamic DIMENSION_ANG2LN ${handle} insertion scale`
  );
  if (insertionScale.some((value) => value === 0 || Math.abs(value) > 1.0e6)) {
    throw new Error(`dynamic DIMENSION_ANG2LN ${handle} insertion scale is invalid`);
  }
  const extrusion = validVector(
    point3(raw.extrusion == null ? [0, 0, 1] : raw.extrusion,
      `dynamic DIMENSION_ANG2LN ${handle} extrusion`),
    `dynamic DIMENSION_ANG2LN ${handle} extrusion`
  );
  return {
    entityType: "DIMENSION_ANG2LN", handle, sourceObjectIndex, layerHandle, ownerHandle,
    dimensionType, dimensionFlags: flags, dimensionFlags1: flags1, measurement, userText,
    angularDefinitionPoint, extensionLine1Start, extensionLine1End,
    extensionLine2Start, extensionLine2End,
    textMidpoint: sourcePoint(raw.text_midpt, `dynamic DIMENSION_ANG2LN ${handle} text midpoint`),
    textRotationDegrees: degreesFromRadians(raw.text_rotation ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} text rotation`),
    horizontalDirection: boundedNumber(raw.horiz_dir ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} horizontal direction`, -1.0e12, 1.0e12),
    insertionRotationDegrees: degreesFromRadians(raw.ins_rotation ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} insertion rotation`),
    insertionScale,
    attachmentPoint: boundedInteger(raw.attachment ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} attachment`, 0, 9),
    lineSpacingStyle: boundedInteger(raw.lspace_style ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} line spacing style`, 0, 2),
    lineSpacingFactor: boundedNumber(raw.lspace_factor ?? 1,
      `dynamic DIMENSION_ANG2LN ${handle} line spacing factor`, 0,
      MAXIMUM_PLAUSIBLE_COORDINATE),
    flipArrow1: boundedInteger(raw.flip_arrow1 ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} flip arrow 1`, 0, 1),
    flipArrow2: boundedInteger(raw.flip_arrow2 ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} flip arrow 2`, 0, 1),
    cloneInsertionPoint: sourcePoint(raw.clone_ins_pt ?? [0, 0],
      `dynamic DIMENSION_ANG2LN ${handle} clone insertion point`),
    obliqueAngleDegrees: degreesFromRadians(raw.oblique_angle ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} oblique angle`),
    dimensionStyleHandle: nullableSourceHandle(raw.dimstyle,
      `dynamic DIMENSION_ANG2LN ${handle} dimension style`),
    graphicsBlockHandle: nullableSourceHandle(raw.block,
      `dynamic DIMENSION_ANG2LN ${handle} graphics block`),
    invisible: boundedInteger(raw.invisible ?? 0,
      `dynamic DIMENSION_ANG2LN ${handle} invisible`, 0, 1) === 1,
    extrusion
  };
}
