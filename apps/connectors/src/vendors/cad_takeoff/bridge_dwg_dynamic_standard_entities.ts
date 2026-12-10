import {
  absoluteHandle,
  absoluteHandleOrNull,
  finiteNumber,
  integer,
  point3,
  plausibleCoordinate
} from "./bridge_dwg_class_catalog_validation.js";
import type {
  LibreDwgDynamic3dFaceEntity,
  LibreDwgDynamicMleaderBranch,
  LibreDwgDynamicMleaderEntity,
  LibreDwgDynamicMleaderLine,
  LibreDwgDynamicMlineElement,
  LibreDwgDynamicMlineEntity,
  LibreDwgDynamicMlineVertex,
  RawLibreDwgObject
} from "./bridge_dwg_catalog_types.js";

const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;
const MAXIMUM_SOURCE_POINTS = 100_000;

export type LibreDwgDynamicStandardEntity =
  | LibreDwgDynamic3dFaceEntity
  | LibreDwgDynamicMlineEntity
  | LibreDwgDynamicMleaderEntity;

export function isDynamicStandardSourceType(value: string): boolean {
  return value === "3DFACE" || value === "MLINE" || value === "MULTILEADER";
}

export function dynamicStandardEntity(
  raw: RawLibreDwgObject,
  entityType: string
): LibreDwgDynamicStandardEntity | null {
  if (entityType === "3DFACE") return dynamic3dFaceEntity(raw);
  if (entityType === "MLINE") return dynamicMlineEntity(raw);
  if (entityType === "MULTILEADER") return dynamicMleaderEntity(raw);
  return null;
}

function dynamic3dFaceEntity(raw: RawLibreDwgObject): LibreDwgDynamic3dFaceEntity {
  const handle = absoluteHandle(raw.handle, "dynamic 3DFACE handle");
  const corners = [
    point3(raw.corner1, `dynamic 3DFACE ${handle} corner 1`),
    point3(raw.corner2, `dynamic 3DFACE ${handle} corner 2`),
    point3(raw.corner3, `dynamic 3DFACE ${handle} corner 3`),
    point3(raw.corner4, `dynamic 3DFACE ${handle} corner 4`)
  ] as LibreDwgDynamic3dFaceEntity["corners"];
  return {
    entityType: "3DFACE",
    handle,
    sourceObjectIndex: integer(raw.index, "dynamic 3DFACE index"),
    layerHandle: absoluteHandleOrNull(raw.layer) ?? "",
    ownerHandle: absoluteHandleOrNull(raw.ownerhandle) ?? "",
    corners,
    invisible: binaryFlag(raw.invisible ?? 0, `dynamic 3DFACE ${handle} invisible flag`)
  };
}

function dynamicMlineEntity(raw: RawLibreDwgObject): LibreDwgDynamicMlineEntity {
  const handle = absoluteHandle(raw.handle, "dynamic MLINE handle");
  const rawVertices = Array.isArray(raw.verts) ? raw.verts : null;
  if (!rawVertices || rawVertices.length < 2 || rawVertices.length > 5_000) {
    throw new Error(`dynamic MLINE ${handle} vertex inventory is invalid`);
  }
  const flags = integer(raw.flags ?? 0, `dynamic MLINE ${handle} flags`);
  const justification = integer(raw.justification ?? 0, `dynamic MLINE ${handle} justification`);
  const scale = finiteNumber(raw.scale ?? 1, `dynamic MLINE ${handle} scale`);
  if (flags < 0 || justification < 0 || justification > 2 ||
      scale === 0 || Math.abs(scale) > MAXIMUM_PLAUSIBLE_COORDINATE) {
    throw new Error(`dynamic MLINE ${handle} parameters are invalid`);
  }
  const vertices = rawVertices.map((value, index) => dynamicMlineVertex(
    value, `dynamic MLINE ${handle} vertex ${index}`
  ));
  return {
    entityType: "MLINE",
    handle,
    sourceObjectIndex: integer(raw.index, "dynamic MLINE index"),
    layerHandle: absoluteHandleOrNull(raw.layer) ?? "",
    ownerHandle: absoluteHandleOrNull(raw.ownerhandle) ?? "",
    basePoint: raw.base_point == null ? null : point3(
      raw.base_point, `dynamic MLINE ${handle} base point`
    ),
    extrusion: raw.extrusion == null ? [0, 0, 1] : point3(
      raw.extrusion, `dynamic MLINE ${handle} extrusion`
    ),
    flags,
    justification,
    scale,
    styleHandle: absoluteHandleOrNull(raw.mlinestyle) ?? "",
    invisible: binaryFlag(raw.invisible ?? 0, `dynamic MLINE ${handle} invisible flag`),
    vertices
  };
}

function dynamicMlineVertex(value: unknown, name: string): LibreDwgDynamicMlineVertex {
  if (typeof value !== "object" || value === null) throw new Error(`${name} is invalid`);
  const raw = value as {
    vertex?: unknown;
    vertex_direction?: unknown;
    miter_direction?: unknown;
    lines?: unknown;
  };
  if (!Array.isArray(raw.lines) || raw.lines.length > 255) {
    throw new Error(`${name} element inventory is invalid`);
  }
  return {
    point: point3(raw.vertex, `${name} point`),
    vertexDirection: point3(raw.vertex_direction, `${name} vertex direction`),
    miterDirection: point3(raw.miter_direction, `${name} miter direction`),
    elements: raw.lines.map((value, index) => dynamicMlineElement(
      value, `${name} element ${index}`
    ))
  };
}

function dynamicMlineElement(value: unknown, name: string): LibreDwgDynamicMlineElement {
  if (typeof value !== "object" || value === null) throw new Error(`${name} is invalid`);
  const raw = value as { segparms?: unknown; areafillparms?: unknown };
  return {
    segmentParameters: finiteArray(raw.segparms, `${name} segment parameters`, 255),
    areaFillParameters: finiteArray(raw.areafillparms, `${name} area fill parameters`, 255)
  };
}

function dynamicMleaderEntity(raw: RawLibreDwgObject): LibreDwgDynamicMleaderEntity {
  const handle = absoluteHandle(raw.handle, "dynamic MULTILEADER handle");
  const source = raw as unknown as Record<string, unknown>;
  const field = (name: string): unknown => source[name];
  const rawBranches = field("ctx.leaders");
  if (!Array.isArray(rawBranches) || rawBranches.length === 0 || rawBranches.length > 10_000) {
    throw new Error(`dynamic MULTILEADER ${handle} branch inventory is invalid`);
  }
  const branches = rawBranches.map((value, index) => dynamicMleaderBranch(
    value, `dynamic MULTILEADER ${handle} branch ${index}`
  ));
  const numberLeaders = integer(
    field("ctx.num_leaders"), `dynamic MULTILEADER ${handle} leader count`
  );
  if (numberLeaders !== branches.length) {
    throw new Error(`dynamic MULTILEADER ${handle} leader count does not match branches`);
  }
  const contentText = field("ctx.content.txt.default_text");
  if (contentText != null && (typeof contentText !== "string" || contentText.length > 4 * 1024 * 1024)) {
    throw new Error(`dynamic MULTILEADER ${handle} content text is invalid`);
  }
  const hasContentText = binaryFlag(
    field("ctx.has_content_txt") ?? (contentText == null ? 0 : 1),
    `dynamic MULTILEADER ${handle} content flag`
  );
  const textLocation = field("ctx.content.txt.location");
  if (hasContentText && textLocation == null) {
    throw new Error(`dynamic MULTILEADER ${handle} text location is missing`);
  }
  const textHeight = finiteNumber(
    field("ctx.text_height") ?? field("ctx.content.txt.height") ?? 0,
    `dynamic MULTILEADER ${handle} text height`
  );
  const textWidth = finiteNumber(
    field("ctx.content.txt.width") ?? 0, `dynamic MULTILEADER ${handle} text width`
  );
  const textAlignment = integer(
    field("ctx.content.txt.alignment") ?? 0,
    `dynamic MULTILEADER ${handle} text alignment`
  );
  if (textHeight < 0 || textWidth < 0 || textAlignment < 0 || textAlignment > 9) {
    throw new Error(`dynamic MULTILEADER ${handle} text metrics are invalid`);
  }
  const flags = integer(field("flags") ?? 0, `dynamic MULTILEADER ${handle} flags`);
  const styleContent = integer(field("style_content") ?? 0,
    `dynamic MULTILEADER ${handle} style content`);
  const classVersion = integer(field("class_version") ?? 0,
    `dynamic MULTILEADER ${handle} class version`);
  const scaleFactor = finiteNumber(field("ctx.scale_factor") ?? 1,
    `dynamic MULTILEADER ${handle} scale factor`);
  const landingDistance = finiteNumber(field("landing_dist") ?? 0,
    `dynamic MULTILEADER ${handle} landing distance`);
  if (classVersion < 0 || classVersion > 255 || flags < 0 || styleContent < 0 ||
      scaleFactor <= 0 || scaleFactor > MAXIMUM_PLAUSIBLE_COORDINATE ||
      landingDistance < 0 || landingDistance > MAXIMUM_PLAUSIBLE_COORDINATE) {
    throw new Error(`dynamic MULTILEADER ${handle} scalar parameters are invalid`);
  }
  const contentBase = point3(field("ctx.content_base"),
    `dynamic MULTILEADER ${handle} content base`);
  const base = point3(field("ctx.base"), `dynamic MULTILEADER ${handle} base`);
  const baseDirection = point3(field("ctx.base_dir"),
    `dynamic MULTILEADER ${handle} base direction`);
  const baseVertical = point3(field("ctx.base_vert"),
    `dynamic MULTILEADER ${handle} base vertical`);
  const contextArrowSize = finiteNumber(field("ctx.arrow_size") ?? field("arrow_size") ?? 0,
    `dynamic MULTILEADER ${handle} context arrow size`);
  const arrowSize = finiteNumber(field("arrow_size") ?? 0,
    `dynamic MULTILEADER ${handle} arrow size`);
  if (contextArrowSize < 0 || arrowSize < 0) {
    throw new Error(`dynamic MULTILEADER ${handle} arrow size is invalid`);
  }
  return {
    entityType: "MULTILEADER",
    handle,
    sourceObjectIndex: integer(raw.index, "dynamic MULTILEADER index"),
    layerHandle: absoluteHandleOrNull(raw.layer) ?? "",
    ownerHandle: absoluteHandleOrNull(raw.ownerhandle) ?? "",
    classVersion,
    numberLeaders,
    scaleFactor,
    contentBase,
    textHeight,
    contextArrowSize,
    contentText: contentText == null ? null : contentText,
    textLocation: textLocation == null ? null : point3(
      textLocation, `dynamic MULTILEADER ${handle} text location`
    ),
    textDirection: field("ctx.content.txt.direction") == null ? null : point3(
      field("ctx.content.txt.direction"), `dynamic MULTILEADER ${handle} text direction`
    ),
    textRotation: finiteNumber(field("ctx.content.txt.rotation") ?? 0,
      `dynamic MULTILEADER ${handle} text rotation`),
    textWidth,
    textAlignment,
    textStyleHandle: absoluteHandleOrNull(field("ctx.content.txt.style")) ?? "",
    base,
    baseDirection,
    baseVertical,
    normalReversed: binaryFlag(field("ctx.is_normal_reversed") ?? 0,
      `dynamic MULTILEADER ${handle} normal reversal`),
    styleHandle: absoluteHandleOrNull(field("mleaderstyle")) ?? "",
    flags,
    hasLanding: binaryFlag(field("has_landing") ?? 0,
      `dynamic MULTILEADER ${handle} landing flag`),
    hasDogleg: binaryFlag(field("has_dogleg") ?? 0,
      `dynamic MULTILEADER ${handle} dogleg flag`),
    landingDistance,
    arrowHandle: sourceHandleOrEmpty(field("arrow_handle"),
      `dynamic MULTILEADER ${handle} arrow handle`),
    arrowSize,
    styleContent,
    invisible: binaryFlag(raw.invisible ?? 0,
      `dynamic MULTILEADER ${handle} invisible flag`),
    branches
  };
}

function dynamicMleaderBranch(value: unknown, name: string): LibreDwgDynamicMleaderBranch {
  if (typeof value !== "object" || value === null) throw new Error(`${name} is invalid`);
  const raw = value as Record<string, unknown>;
  const hasLast = binaryFlag(raw.has_lastleaderlinepoint ?? 0, `${name} last point flag`);
  const hasDogleg = binaryFlag(raw.has_dogleg ?? 0, `${name} dogleg flag`);
  const lastPoint = raw.lastleaderlinepoint == null ? null : point3(
    raw.lastleaderlinepoint, `${name} last leader line point`
  );
  if (hasLast && lastPoint == null) throw new Error(`${name} last leader line point is missing`);
  const doglegVector = raw.dogleg_vector == null ? null : point3(
    raw.dogleg_vector, `${name} dogleg vector`
  );
  if (hasDogleg && doglegVector == null) throw new Error(`${name} dogleg vector is missing`);
  const doglegLength = finiteNumber(raw.dogleg_length ?? 0, `${name} dogleg length`);
  const branchIndex = integer(raw.branch_index ?? 0, `${name} branch index`);
  const attachDirection = integer(raw.attach_dir ?? 0, `${name} attach direction`);
  const rawLines = Array.isArray(raw.lines) ? raw.lines : null;
  if (!rawLines || rawLines.length === 0 || rawLines.length > 10_000 ||
      branchIndex < 0 || doglegLength < 0 || attachDirection < 0 || attachDirection > 1) {
    throw new Error(`${name} parameters are invalid`);
  }
  return {
    hasLastLeaderLinePoint: hasLast,
    hasDogleg,
    lastLeaderLinePoint: lastPoint,
    doglegVector,
    branchIndex,
    doglegLength,
    attachDirection,
    lines: rawLines.map((line, index) => dynamicMleaderLine(
      line, `${name} line ${index}`
    ))
  };
}

function dynamicMleaderLine(value: unknown, name: string): LibreDwgDynamicMleaderLine {
  if (typeof value !== "object" || value === null) throw new Error(`${name} is invalid`);
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.points) || raw.points.length === 0 ||
      raw.points.length > MAXIMUM_SOURCE_POINTS) throw new Error(`${name} points are invalid`);
  const points = raw.points.map((point, index) => point3(point, `${name} point ${index}`));
  const lineIndex = integer(raw.line_index ?? 0, `${name} line index`);
  const type = integer(raw.type ?? 0, `${name} type`);
  const arrowSize = finiteNumber(raw.arrow_size ?? 0, `${name} arrow size`);
  if (lineIndex < 0 || type < 0 || arrowSize < 0) throw new Error(`${name} parameters are invalid`);
  return {
    points,
    lineIndex,
    type,
    arrowSize,
    arrowHandle: sourceHandleOrEmpty(raw.arrow_handle, `${name} arrow handle`)
  };
}

function sourceHandleOrEmpty(value: unknown, name: string): string {
  // LibreDWG represents a null object handle as a four-item reference whose
  // absolute value is zero. Preserve that source-level null instead of
  // treating it as a malformed positive handle.
  if (value == null) return "";
  if (Array.isArray(value) && value.length > 0 && value[value.length - 1] === 0) {
    return "";
  }
  return absoluteHandle(value, name);
}

function finiteArray(value: unknown, name: string, maximumLength: number): number[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > maximumLength) {
    throw new Error(`${name} is invalid`);
  }
  return value.map((item, index) => {
    const number = finiteNumber(item, `${name} ${index}`);
    if (!plausibleCoordinate(number)) throw new Error(`${name} ${index} is implausible`);
    return number;
  });
}

function binaryFlag(value: unknown, name: string): boolean {
  const parsed = integer(value, name);
  if (parsed !== 0 && parsed !== 1) throw new Error(`${name} must be 0 or 1`);
  return parsed === 1;
}
