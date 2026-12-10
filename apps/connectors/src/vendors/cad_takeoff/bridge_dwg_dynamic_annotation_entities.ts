import {
  absoluteHandle,
  finiteNumber,
  integer,
  plausibleCoordinate,
  point3
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamicDimensionEntity,
  LibreDwgDynamicLeaderEntity,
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

export function dynamicDimensionEntity(
  raw: RawLibreDwgObject,
  entityType: "DIMENSION_LINEAR" | "DIMENSION_ALIGNED"
): LibreDwgDynamicDimensionEntity {
  const handle = absoluteHandle(raw.handle, `dynamic ${entityType} handle`);
  const sourceObjectIndex = integer(raw.index, `dynamic ${entityType} index`);
  const layerHandle = nullableSourceHandle(raw.layer, `dynamic ${entityType} layer`) ?? "";
  const ownerHandle = nullableSourceHandle(raw.ownerhandle, `dynamic ${entityType} owner`) ?? "";
  const flags = boundedInteger(raw.flag ?? 0, `dynamic ${entityType} flags`, 0, 0x7fffffff);
  const flags1 = boundedInteger(raw.flag1 ?? 0, `dynamic ${entityType} flags1`, 0, 0x7fffffff);
  const dimensionType = flags & 15;
  const expectedType = entityType === "DIMENSION_LINEAR" ? 0 : 1;
  if (dimensionType !== expectedType) {
    throw new Error(`dynamic ${entityType} ${handle} type flags are inconsistent`);
  }
  const measurement = boundedNumber(
    raw.act_measurement, `dynamic ${entityType} ${handle} measurement`, -MAXIMUM_PLAUSIBLE_COORDINATE,
    MAXIMUM_PLAUSIBLE_COORDINATE
  );
  const userText = raw.user_text == null ? "" : raw.user_text;
  if (typeof userText !== "string" || Buffer.byteLength(userText, "utf8") > MAXIMUM_TEXT_BYTES) {
    throw new Error(`dynamic ${entityType} ${handle} user text is invalid`);
  }
  // LibreDWG uses an all-zero vector as the legacy "not stored" sentinel for
  // ordinary dimensions in some AC1018 drawings. It is not a usable scale;
  // preserve the entity while applying the same unit default as an omitted
  // field. Partial-zero or otherwise malformed vectors remain rejected below.
  const rawInsertionScale = raw.ins_scale == null ||
    (Array.isArray(raw.ins_scale) && raw.ins_scale.length === 3 &&
      raw.ins_scale.every((value) => value === 0))
    ? [1, 1, 1] : raw.ins_scale;
  const insertionScale = validPlane(
    sourcePoint(rawInsertionScale,
      `dynamic ${entityType} ${handle} insertion scale`),
    `dynamic ${entityType} ${handle} insertion scale`
  );
  if (insertionScale.some((value) => value === 0 || Math.abs(value) > 1.0e6)) {
    throw new Error(`dynamic ${entityType} ${handle} insertion scale is invalid`);
  }
  const extrusion = validPlane(
    point3(raw.extrusion == null ? [0, 0, 1] : raw.extrusion,
      `dynamic ${entityType} ${handle} extrusion`),
    `dynamic ${entityType} ${handle} extrusion`
  );
  const invisible = boundedInteger(raw.invisible ?? 0,
    `dynamic ${entityType} ${handle} invisible`, 0, 1) === 1;
  return {
    entityType, handle, sourceObjectIndex, layerHandle, ownerHandle,
    dimensionType, dimensionFlags: flags, dimensionFlags1: flags1, measurement, userText,
    definitionPoint: sourcePoint(raw.def_pt, `dynamic ${entityType} ${handle} definition point`),
    extensionPoint1: sourcePoint(raw.xline1_pt, `dynamic ${entityType} ${handle} extension point 1`),
    extensionPoint2: sourcePoint(raw.xline2_pt, `dynamic ${entityType} ${handle} extension point 2`),
    textMidpoint: sourcePoint(raw.text_midpt, `dynamic ${entityType} ${handle} text midpoint`),
    textRotationDegrees: degreesFromRadians(raw.text_rotation ?? 0,
      `dynamic ${entityType} ${handle} text rotation`),
    dimensionRotationDegrees: degreesFromRadians(raw.dim_rotation ?? 0,
      `dynamic ${entityType} ${handle} dimension rotation`),
    horizontalDirection: boundedNumber(raw.horiz_dir ?? 0,
      `dynamic ${entityType} ${handle} horizontal direction`, -1.0e12, 1.0e12),
    insertionRotationDegrees: degreesFromRadians(raw.ins_rotation ?? 0,
      `dynamic ${entityType} ${handle} insertion rotation`),
    insertionScale,
    attachmentPoint: boundedInteger(raw.attachment ?? 0,
      `dynamic ${entityType} ${handle} attachment`, 0, 9),
    lineSpacingStyle: boundedInteger(raw.lspace_style ?? 0,
      `dynamic ${entityType} ${handle} line spacing style`, 0, 2),
    lineSpacingFactor: boundedNumber(raw.lspace_factor ?? 1,
      `dynamic ${entityType} ${handle} line spacing factor`, 0, MAXIMUM_PLAUSIBLE_COORDINATE),
    flipArrow1: boundedInteger(raw.flip_arrow1 ?? 0,
      `dynamic ${entityType} ${handle} flip arrow 1`, 0, 1),
    flipArrow2: boundedInteger(raw.flip_arrow2 ?? 0,
      `dynamic ${entityType} ${handle} flip arrow 2`, 0, 1),
    cloneInsertionPoint: sourcePoint(raw.clone_ins_pt ?? [0, 0],
      `dynamic ${entityType} ${handle} clone insertion point`),
    obliqueAngleDegrees: degreesFromRadians(raw.oblique_angle ?? 0,
      `dynamic ${entityType} ${handle} oblique angle`),
    dimensionStyleHandle: nullableSourceHandle(raw.dimstyle,
      `dynamic ${entityType} ${handle} dimension style`),
    graphicsBlockHandle: nullableSourceHandle(raw.block,
      `dynamic ${entityType} ${handle} graphics block`),
    invisible,
    extrusion
  };
}

export function dynamicLeaderEntity(raw: RawLibreDwgObject): LibreDwgDynamicLeaderEntity {
  const handle = absoluteHandle(raw.handle, "dynamic LEADER handle");
  const sourceObjectIndex = integer(raw.index, "dynamic LEADER index");
  const layerHandle = nullableSourceHandle(raw.layer, "dynamic LEADER layer") ?? "";
  const ownerHandle = nullableSourceHandle(raw.ownerhandle, "dynamic LEADER owner") ?? "";
  if (!Array.isArray(raw.points) || raw.points.length < 1 || raw.points.length > 100_000) {
    throw new Error(`dynamic LEADER ${handle} points are invalid`);
  }
  const points = raw.points.map((value, index) =>
    sourcePoint(value, `dynamic LEADER ${handle} point ${index}`));
  const extrusion = validPlane(
    point3(raw.extrusion == null ? [0, 0, 1] : raw.extrusion,
      `dynamic LEADER ${handle} extrusion`),
    `dynamic LEADER ${handle} extrusion`
  );
  const xDirection = validPlane(
    sourcePoint(raw.x_direction == null ? [1, 0, 0] : raw.x_direction,
      `dynamic LEADER ${handle} x direction`),
    `dynamic LEADER ${handle} x direction`
  );
  const binary = (value: unknown, name: string) => boundedInteger(value ?? 0, name, 0, 1);
  return {
    entityType: "LEADER", handle, sourceObjectIndex, layerHandle, ownerHandle,
    annotationType: boundedInteger(raw.annot_type ?? 0, `dynamic LEADER ${handle} annotation type`, 0, 255),
    pathType: boundedInteger(raw.path_type ?? 0, `dynamic LEADER ${handle} path type`, 0, 1),
    points,
    origin: sourcePoint(raw.origin ?? [0, 0, 0], `dynamic LEADER ${handle} origin`),
    xDirection,
    insertionPointOffset: sourcePoint(raw.inspt_offset ?? [0, 0, 0],
      `dynamic LEADER ${handle} insertion point offset`),
    endpointProjection: sourcePoint(raw.endptproj ?? [0, 0, 0],
      `dynamic LEADER ${handle} endpoint projection`),
    // LibreDWG preserves signed source box dimensions. Negative heights occur
    // in valid source LEADERs without an associated annotation (the sign is
    // part of the source record, not a geometry direction to infer). Keep the
    // signs as evidence while bounding both magnitudes.
    boxHeight: boundedNumber(raw.box_height ?? 0, `dynamic LEADER ${handle} box height`, -MAXIMUM_PLAUSIBLE_COORDINATE, MAXIMUM_PLAUSIBLE_COORDINATE),
    boxWidth: boundedNumber(raw.box_width ?? 0, `dynamic LEADER ${handle} box width`, -MAXIMUM_PLAUSIBLE_COORDINATE, MAXIMUM_PLAUSIBLE_COORDINATE),
    hooklineDirection: boundedInteger(raw.hookline_dir ?? 0, `dynamic LEADER ${handle} hookline direction`, 0, 1),
    arrowheadOn: binary(raw.arrowhead_on, `dynamic LEADER ${handle} arrowhead on`),
    // LibreDWG exposes this as BITCODE_BS (an unsigned 16-bit source field);
    // real AC1032 drawings use 256, so preserve that source value instead of
    // narrowing it to the previous 8-bit validation range.
    arrowheadType: boundedInteger(raw.arrowhead_type ?? 0, `dynamic LEADER ${handle} arrowhead type`, 0, 0xffff),
    hooklineOn: binary(raw.hookline_on, `dynamic LEADER ${handle} hookline on`),
    unknownBit1: binary(raw.unknown_bit_1, `dynamic LEADER ${handle} unknown bit 1`),
    unknownBit4: binary(raw.unknown_bit_4, `dynamic LEADER ${handle} unknown bit 4`),
    unknownBit5: binary(raw.unknown_bit_5, `dynamic LEADER ${handle} unknown bit 5`),
    associatedAnnotationHandle: nullableSourceHandle(raw.associated_annotation,
      `dynamic LEADER ${handle} associated annotation`),
    dimensionStyleHandle: nullableSourceHandle(raw.dimstyle,
      `dynamic LEADER ${handle} dimension style`),
    invisible: binary(raw.invisible, `dynamic LEADER ${handle} invisible`) === 1,
    extrusion
  };
}
