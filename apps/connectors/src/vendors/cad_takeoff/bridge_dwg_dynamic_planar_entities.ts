import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  point3
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamicPointEntity,
  LibreDwgDynamicSolidEntity,
  LibreDwgDynamicTraceEntity,
  RawLibreDwgObject
} from "./bridge_dwg_catalog_types.js";

const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;

export function isDynamicPlanarSourceType(value: string): boolean {
  return value === "POINT" || value === "SOLID" || value === "TRACE";
}

export function dynamicPlanarEntity(
  raw: RawLibreDwgObject,
  entityType: string
): LibreDwgDynamicPointEntity | LibreDwgDynamicSolidEntity | LibreDwgDynamicTraceEntity | null {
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

  if (entityType === "POINT") {
    const x = finiteNumber(raw.x, `dynamic POINT ${handle} x`);
    const y = finiteNumber(raw.y, `dynamic POINT ${handle} y`);
    const z = raw.z == null ? 0 : finiteNumber(raw.z, `dynamic POINT ${handle} z`);
    const thickness = raw.thickness == null ? 0 : finiteNumber(
      raw.thickness, `dynamic POINT ${handle} thickness`
    );
    const xAngleRadians = raw.x_ang == null ? 0 : finiteNumber(
      raw.x_ang, `dynamic POINT ${handle} x angle`
    );
    if ([x, y, z].some((value) => Math.abs(value) > MAXIMUM_PLAUSIBLE_COORDINATE) ||
        Math.abs(thickness) > MAXIMUM_PLAUSIBLE_COORDINATE ||
        Math.abs(xAngleRadians) > MAXIMUM_PLAUSIBLE_COORDINATE) {
      throw new Error(`dynamic POINT ${handle} geometry is implausible`);
    }
    return {
      entityType: "POINT",
      handle,
      sourceObjectIndex,
      layerHandle,
      ownerHandle,
      location: [x, y, z],
      thickness,
      xAngleRadians,
      invisible: invisibleValue === 1,
      extrusion
    };
  }

  if (entityType !== "SOLID" && entityType !== "TRACE") return null;
  const faceEntityType: "SOLID" | "TRACE" = entityType;
  const elevation = raw.elevation == null ? 0 : finiteNumber(
    raw.elevation, `dynamic ${faceEntityType} ${handle} elevation`
  );
  const thickness = raw.thickness == null ? 0 : finiteNumber(
    raw.thickness, `dynamic ${faceEntityType} ${handle} thickness`
  );
  if (Math.abs(elevation) > MAXIMUM_PLAUSIBLE_COORDINATE ||
      Math.abs(thickness) > MAXIMUM_PLAUSIBLE_COORDINATE) {
    throw new Error(`dynamic ${faceEntityType} ${handle} plane parameters are implausible`);
  }
  const corners = [1, 2, 3, 4].map((index) => sourceSolidCorner(
    raw[`corner${index}` as "corner1" | "corner2" | "corner3" | "corner4"],
    elevation,
    `dynamic ${faceEntityType} ${handle} corner ${index}`
  )) as LibreDwgDynamicSolidEntity["corners"] | LibreDwgDynamicTraceEntity["corners"];
  // Coincident or collinear finite source corners are retained. The native
  // projection marks the degeneration and withholds filled-face/area output.
  return {
    entityType: faceEntityType,
    handle,
    sourceObjectIndex,
    layerHandle,
    ownerHandle,
    corners,
    elevation,
    thickness,
    invisible: invisibleValue === 1,
    extrusion
  };
}

function sourceSolidCorner(
  value: unknown,
  elevation: number,
  name: string
): [number, number, number] {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error(`${name} coordinates are invalid`);
  }
  const x = finiteNumber(value[0], `${name} x`);
  const y = finiteNumber(value[1], `${name} y`);
  const z = value.length >= 3 && value[2] != null
    ? finiteNumber(value[2], `${name} z`) : elevation;
  if ([x, y, z].some((coordinate) => Math.abs(coordinate) > MAXIMUM_PLAUSIBLE_COORDINATE)) {
    throw new Error(`${name} coordinates are implausible`);
  }
  return [x, y, z];
}
