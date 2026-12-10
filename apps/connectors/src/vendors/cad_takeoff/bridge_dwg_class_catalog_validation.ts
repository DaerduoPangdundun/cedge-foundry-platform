import { createHash } from "node:crypto";
import {CAD_DWG_SAB_END_HEX} from "./bridge_dwg_sab_envelope.js";
import {retainCadSurfaceSourceIdentity} from "./bridge_dwg_surface_source_identity.js";
import type {
  LibreDwgClassRecord,
  LibreDwgDynamicOpaqueSourceObjectEntity,
  LibreDwgModelerEntityRecord,
  LibreDwgOpaqueSourceObjectRecord,
  LibreDwgOpaqueSourceObjectType,
  LibreDwgSurfacePreviewEntityRecord,
  LibreDwgSurfacePreviewEntityType,
  LibreDwgZeroTargetInsertRecord,
  RawLibreDwgClass,
  RawLibreDwgObject
} from "./bridge_dwg_class_catalog.js";

const DEFAULT_OBJECT_LIMIT = 8 * 1024 * 1024;
const DEFAULT_OBJECT_IDENTITY_LIMIT = 64 * 1024;
const MAXIMUM_PLAUSIBLE_COORDINATE = 1_000_000_000_000;
const MAXIMUM_MODELER_COLLECTION_ITEMS = 1_000_000;
const MAXIMUM_SURFACE_PREVIEW_BYTES = 64 * 1024 * 1024;
const MAXIMUM_SURFACE_PREVIEW_TOTAL_BYTES = 256 * 1024 * 1024;
const OPAQUE_SOURCE_OBJECT_TYPES = new Set<LibreDwgOpaqueSourceObjectType>([
  "ACAD_PROXY_OBJECT", "UNKNOWN_OBJ", "UNKNOWN_ENT"
]);
const SURFACE_PREVIEW_ENTITY_TYPES = new Set<LibreDwgSurfacePreviewEntityType>([
  "ACAD_TABLE", "EXTRUDEDSURFACE", "LOFTEDSURFACE", "NURBSURFACE",
  "REVOLVEDSURFACE", "SWEPTSURFACE"
]);
const ACIS_BINARY_PREFIXES = new Set(["ACIS BinaryFile", "ASM BinaryFile4"]);


export function isOpaqueSourceObjectTypeName(value: string): boolean {
  return OPAQUE_SOURCE_OBJECT_TYPES.has(value as LibreDwgOpaqueSourceObjectType);
}

export function dynamicOpaqueRecord(
  entity: LibreDwgDynamicOpaqueSourceObjectEntity
): LibreDwgOpaqueSourceObjectRecord {
  const { entityType, ...record } = entity;
  return { objectType: entityType, ...record };
}

export function point3(value: unknown, name: string): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3 || !value.slice(0, 3).every(plausibleCoordinate)) {
    throw new Error(`${name} coordinates are invalid`);
  }
  return [value[0], value[1], value[2]];
}

export function finiteNumber(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} is invalid`);
  return value;
}

export function absoluteHandleOrNull(value: unknown): string | null {
  if (value == null) return null;
  return absoluteHandle(value, "handle");
}

export function absoluteHandleFromJsonPrefix(value: string): string | null {
  const match = /"handle"\s*:\s*\[[^\]]*?(\d+)\s*\]/u.exec(value);
  if (!match) return null;
  const numberValue = Number(match[1]);
  return Number.isSafeInteger(numberValue) && numberValue > 0
    ? numberValue.toString(16).toUpperCase() : null;
}

export function explicitZeroTargetInsert(raw: RawLibreDwgObject): LibreDwgZeroTargetInsertRecord | null {
  if (!Array.isArray(raw.block_header) || raw.block_header.length !== 4 ||
      raw.block_header[0] !== 5 || raw.block_header[1] !== 0 ||
      raw.block_header[2] !== 0 || raw.block_header[3] !== 0) return null;
  return {
    handle: absoluteHandle(raw.handle, "handle"),
    referenceCode: 5,
    referenceSize: 0,
    referenceValue: 0,
    absoluteReference: 0
  };
}

export function normalizeLibreDwgNonFiniteNumbers(encoded: string): string {
  let result = "";
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < encoded.length; index += 1) {
    const character = encoded[index];
    if (quoted) {
      result += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") quoted = false;
      continue;
    }
    if (character === "\"") {
      quoted = true;
      result += character;
      continue;
    }
    const candidate = /^-?(?:nan|inf(?:inity)?)/iu.exec(encoded.slice(index));
    if (candidate) {
      const before = index === 0 ? "" : encoded[index - 1];
      const after = encoded[index + candidate[0].length] ?? "";
      const validBefore = index === 0 || /[\s\[:,]/u.test(before);
      const validAfter = after === "" || /[\s,\]}]/u.test(after);
      if (validBefore && validAfter) {
        result += "null";
        index += candidate[0].length - 1;
        continue;
      }
    }
    result += character;
  }
  return result;
}

export function parseLibreDwgSourceJson(encoded: string): unknown {
  try {
    return JSON.parse(encoded);
  } catch {
    // LibreDWG can emit bare non-finite literals. Keep the existing lexical
    // repair for those objects; valid JSON requires no extra scan or copy.
    return JSON.parse(normalizeLibreDwgNonFiniteNumbers(encoded));
  }
}

export function validateClasses(value: unknown, allowEmptyClasses = false): LibreDwgClassRecord[] {
  if (!Array.isArray(value) || (!allowEmptyClasses && value.length === 0)) {
    throw new Error("CLASSES must be a non-empty array");
  }
  const result: LibreDwgClassRecord[] = [];
  const ids = new Set<number>();
  for (const raw of value as RawLibreDwgClass[]) {
    const classId = integer(raw.number, "number");
    const name = text(raw.dxfname, "dxfname", true);
    const cppName = text(raw.cppname, "cppname", true);
    const instanceCount = integer(raw.num_instances, "num_instances");
    const proxyFlags = integer(raw.proxyflag, "proxyflag");
    const itemClassId = integer(raw.item_class_id, "item_class_id");
    if (name === "" && (cppName === "" || instanceCount !== 0 || proxyFlags !== 0 || itemClassId !== 499)) {
      throw new Error("unnamed class must be an inactive non-proxy object class");
    }
    if (classId < 500 || classId > 1_000_000) throw new Error(`invalid class number ${classId}`);
    if (ids.has(classId)) throw new Error(`duplicate class number ${classId}`);
    ids.add(classId);
    result.push({
      classId,
      name,
      cppName,
      applicationName: text(raw.appname, "appname", true),
      proxyFlags,
      instanceCount,
      itemClassId,
      ...(name === "" ? { unnamedClassObjectCount: 0 as const } : {})
    });
  }
  result.sort((left, right) => left.classId - right.classId);
  return result;
}

export function validateModelerEntity(
  raw: RawLibreDwgObject,
  entityType: LibreDwgModelerEntityRecord["entityType"]
): LibreDwgModelerEntityRecord {
  const handle = absoluteHandle(raw.handle, "handle");
  const pointPresent = optionalBinaryFlag(raw.point_present, "point_present");
  let point: [number, number, number] | null = null;
  const rawPoint = Array.isArray(raw.point) ? raw.point : null;
  const pointCoordinatesValid = pointPresent === true && rawPoint !== null &&
    rawPoint.length === 3 &&
    rawPoint.every((value) => plausibleCoordinate(value));
  if (pointCoordinatesValid && rawPoint) {
    point = [rawPoint[0] as number, rawPoint[1] as number, rawPoint[2] as number];
  }
  const isolines = boundedOptionalCount(raw.isolines);
  const acisPayload = validatedAcisPayload(raw.acis_data);
  const acisDataBytes = acisPayload?.bytes ?? 0;
  const wires = boundedArray(raw.wires);
  const silhouettes = boundedArray(raw.silhouettes);
  const wirePointCount = wires === null ? 0 : countPlausiblePointTriples(wires);
  const wireCount = wires?.length ?? 0;
  const silhouetteCount = silhouettes?.length ?? 0;
  const declaredWireCount = boundedOptionalCount(raw.num_wires);
  const declaredSilhouetteCount = boundedOptionalCount(raw.num_silhouettes);
  const wirePayloadValid = wireCount > 0 && wirePointCount > 0 &&
    (declaredWireCount === null || declaredWireCount === wireCount);
  // LibreDWG silhouettes are view-dependent metadata, not a complete BREP or
  // wire path. They remain auditable below but cannot prove recoverable geometry.
  const geometryPayloadAvailable = acisDataBytes > 0 || wirePayloadValid;
  const decoderContradiction =
    (raw.acis_empty != null && optionalBinaryFlag(raw.acis_empty, "acis_empty") === false &&
      acisDataBytes === 0) ||
    (raw.wireframe_data_present != null &&
      optionalBinaryFlag(raw.wireframe_data_present, "wireframe_data_present") === true &&
      !wirePayloadValid) ||
    (pointPresent === true && !pointCoordinatesValid) ||
    (raw.isolines != null && isolines === null) ||
    (raw.num_wires != null && declaredWireCount === null) ||
    (raw.num_silhouettes != null && declaredSilhouetteCount === null) ||
    (declaredWireCount !== null && declaredWireCount !== wireCount) ||
    (declaredSilhouetteCount !== null && declaredSilhouetteCount !== silhouetteCount);
  const sourceDecodeStatus = geometryPayloadAvailable
    ? "geometry_payload_valid"
    : decoderContradiction ? "decoder_anomaly" : "metadata_only";
  return {
    entityType,
    handle,
    ownerHandle: optionalAbsoluteHandle(raw.ownerhandle, "ownerhandle"),
    layerHandle: optionalAbsoluteHandle(raw.layer, "layer"),
    sourceObjectIndex: nonnegativeInteger(raw.index, "index"),
    hasDsData: optionalBinaryFlag(raw.has_ds_data, "has_ds_data"),
    acisEmpty: optionalBinaryFlag(raw.acis_empty, "acis_empty"),
    wireframeDataPresent: optionalBinaryFlag(
      raw.wireframe_data_present, "wireframe_data_present"
    ),
    pointPresent,
    pointCoordinatesValid,
    point,
    isolines,
    isolinePresent: optionalBinaryFlag(raw.isoline_present, "isoline_present"),
    geometryPayloadAvailable,
    sourceDecodeStatus,
    acisDataBytes,
    acisDataFormat: acisPayload?.format ?? null,
    acisDataSha256: acisPayload?.sha256 ?? null,
    acisDataHex: acisPayload?.hex ?? null,
    wireCount,
    wirePointCount,
    silhouetteCount
  };
}

export function opaqueSourceObjectType(
  raw: RawLibreDwgObject
): LibreDwgOpaqueSourceObjectType | null {
  const values = [raw.entity, raw.dxfname, raw.object];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const normalized = value.toUpperCase();
    if (OPAQUE_SOURCE_OBJECT_TYPES.has(normalized as LibreDwgOpaqueSourceObjectType)) {
      return normalized as LibreDwgOpaqueSourceObjectType;
    }
  }
  return null;
}

export function validateOpaqueSourceObject(
  raw: RawLibreDwgObject,
  objectType: LibreDwgOpaqueSourceObjectType = opaqueSourceObjectType(raw) ??
    (() => { throw new Error("source object is not an opaque DWG object"); })()
): LibreDwgOpaqueSourceObjectRecord {
  const optionalHandle = (value: unknown, name: string): string => {
    if (value == null) return "";
    if (Array.isArray(value) && value.length > 0 && value[value.length - 1] === 0) {
      return "";
    }
    return absoluteHandle(value, name);
  };
  const optionalBoundedInteger = (
    value: unknown, name: string, maximum = 1_000_000_000_000
  ): number | null => {
    if (value == null) return null;
    const parsed = integer(value, name);
    if (parsed < 0 || parsed > maximum) {
      throw new Error(`${name} is out of range`);
    }
    return parsed;
  };
  const referenceCount = (value: unknown, name: string): number => {
    if (value == null) return 0;
    if (!Array.isArray(value) || value.length > 1_000_000) {
      throw new Error(`${name} inventory is invalid`);
    }
    return value.length;
  };
  return {
    objectType,
    sourceTypeCode: optionalBoundedInteger(raw.type, "source object type"),
    ...(raw.entmode === undefined ? {} : { sourceEntityMode: optionalBoundedInteger(raw.entmode, "source object entmode", 2) }),
    handle: absoluteHandle(raw.handle, "source object handle"),
    ownerHandle: optionalHandle(raw.ownerhandle, "source object owner handle"),
    layerHandle: optionalHandle(raw.layer, "source object layer handle"),
    xdicObjectHandle: optionalHandle(raw.xdicobjhandle, "source object xdic handle"),
    sourceObjectIndex: nonnegativeInteger(raw.index, "source object index"),
    sourceSizeBytes: optionalBoundedInteger(raw.size, "source object size"),
    sourceBitSize: optionalBoundedInteger(raw.bitsize, "source object bit size"),
    hasDsData: optionalBinaryFlag(raw.has_ds_data, "source object has_ds_data"),
    fromDxf: optionalBinaryFlag(raw.from_dxf, "source object from_dxf"),
    isXdicMissing: optionalBinaryFlag(raw.is_xdic_missing, "source object is_xdic_missing"),
    reactorCount: referenceCount(raw.reactors, "source object reactors"),
    objectIdCount: referenceCount(raw.objids, "source object object ids"),
    dataPresent: raw.data !== undefined && raw.data !== null,
    dataBitCount: optionalBoundedInteger(raw.data_numbits, "source object data_numbits"),
    unknownBitCount: optionalBoundedInteger(
      raw.num_unknown_bits, "source object num_unknown_bits"
    ),
    proxyId: optionalBoundedInteger(raw.proxy_id, "source object proxy_id"),
    objectVersion: optionalBoundedInteger(raw.version, "source object version"),
    dwgVersion: optionalBoundedInteger(raw.dwg_version, "source object dwg_version"),
    maintenanceVersion: optionalBoundedInteger(
      raw.maint_version, "source object maint_version"
    ),
    sourceDecodeStatus: "opaque_metadata_only",
    geometryAvailable: false
  };
}

export function isSurfacePreviewEntityType(value: string): value is LibreDwgSurfacePreviewEntityType {
  return SURFACE_PREVIEW_ENTITY_TYPES.has(value as LibreDwgSurfacePreviewEntityType);
}

export function validateSurfacePreviewEntity<T extends string>(
  raw: RawLibreDwgObject,
  classId: number,
  entityType: T
): Omit<LibreDwgSurfacePreviewEntityRecord, "entityType"> & { entityType: T } {
  const handle = absoluteHandle(raw.handle, "handle");
  const previewExists = optionalBinaryFlag(raw.preview_exists, "preview_exists");
  const declaredBytes = boundedSurfacePreviewBytes(raw.preview_size);
  const encoded = typeof raw.preview === "string" ? raw.preview : null;
  let payload: Buffer | null = null;
  let sourceDecodeStatus: LibreDwgSurfacePreviewEntityRecord["sourceDecodeStatus"] =
    previewExists === false || (declaredBytes === 0 && (encoded === null || encoded.length === 0))
      ? "preview_absent" : "decoder_anomaly";
  if (previewExists !== false && declaredBytes !== null && declaredBytes >= 8 && encoded !== null &&
      encoded.length === declaredBytes * 2 && /^[0-9A-F]+$/iu.test(encoded)) {
    const candidate = Buffer.from(encoded, "hex");
    if (candidate.length === declaredBytes && candidate.readUInt32LE(0) === declaredBytes &&
        validProxyGraphicChunkEnvelope(candidate)) {
      payload = candidate;
      sourceDecodeStatus = "preview_graphic_only";
    }
  }
  return retainCadSurfaceSourceIdentity({
    entityType,
    classId,
    handle,
    ownerHandle: optionalAbsoluteHandle(raw.ownerhandle, "ownerhandle"),
    layerHandle: optionalAbsoluteHandle(raw.layer, "layer"),
    sourceObjectIndex: nonnegativeInteger(raw.index, "index"),
    previewPayloadAvailable: payload !== null,
    sourceDecodeStatus,
    previewBytes: payload?.length ?? 0,
    previewSha256: payload === null
      ? null : createHash("sha256").update(payload).digest("hex"),
    previewHex: payload?.toString("hex") ?? null
  },raw);
}

function boundedSurfacePreviewBytes(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 &&
    value <= MAXIMUM_SURFACE_PREVIEW_BYTES ? value : null;
}

function validProxyGraphicChunkEnvelope(payload: Buffer): boolean {
  if (payload.length < 8 || payload.readUInt32LE(0) !== payload.length) return false;
  const declaredChunks = payload.readUInt32LE(4);
  if (declaredChunks > 10_000) return false;
  let cursor = 8;
  let observedChunks = 0;
  while (cursor < payload.length) {
    if (cursor + 8 > payload.length) return false;
    const chunkBytes = payload.readUInt32LE(cursor);
    if (chunkBytes < 8 || chunkBytes > payload.length - cursor) return false;
    cursor += chunkBytes;
    observedChunks += 1;
    if (observedChunks > 10_000) return false;
  }
  return cursor === payload.length && observedChunks === declaredChunks;
}

export function plausibleCoordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    Math.abs(value) <= MAXIMUM_PLAUSIBLE_COORDINATE;
}

function boundedArray(value: unknown): unknown[] | null {
  return Array.isArray(value) && value.length <= MAXIMUM_MODELER_COLLECTION_ITEMS
    ? value : null;
}

function boundedOptionalCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 &&
    value <= MAXIMUM_MODELER_COLLECTION_ITEMS ? value : null;
}

function countPlausiblePointTriples(value: unknown): number {
  if (!Array.isArray(value)) {
    if (value === null || typeof value !== "object") return 0;
    const fields = Object.values(value);
    if (fields.length > MAXIMUM_MODELER_COLLECTION_ITEMS) return 0;
    let objectTotal = 0;
    for (const field of fields) {
      objectTotal += countPlausiblePointTriples(field);
      if (objectTotal > MAXIMUM_MODELER_COLLECTION_ITEMS) return 0;
    }
    return objectTotal;
  }
  if (value.length === 3 && value.every(plausibleCoordinate)) return 1;
  let total = 0;
  for (const item of value) {
    total += countPlausiblePointTriples(item);
    if (total > MAXIMUM_MODELER_COLLECTION_ITEMS) return 0;
  }
  return total;
}

function validatedAcisPayload(value: unknown): {
  bytes: number;
  format: "sab" | "sat";
  sha256: string;
  hex: string | null;
} | null {
  if (typeof value === "string") {
    if (value.length === 0) return null;
    const payload = Buffer.from(value, "utf8");
    return {
      bytes: payload.length,
      format: "sat",
      sha256: createHash("sha256").update(payload).digest("hex"),
      hex: null
    };
  }
  if (!Array.isArray(value) || value.length === 0 ||
      value.length > MAXIMUM_MODELER_COLLECTION_ITEMS ||
      !value.every((item) => typeof item === "string")) return null;
  if (value.length === 2 && ACIS_BINARY_PREFIXES.has(value[0])) {
    const encoded = value[1] as string;
    if (encoded.length === 0 || encoded.length % 2 !== 0 ||
        encoded.length > DEFAULT_OBJECT_LIMIT * 2 || !/^[0-9A-F]+$/iu.test(encoded) ||
        !CAD_DWG_SAB_END_HEX.some(end=>encoded.toUpperCase().endsWith(end))) return null;
    const remainder = Buffer.from(encoded, "hex");
    const payload = Buffer.concat([Buffer.from(value[0], "ascii"), remainder]);
    return {
      bytes: payload.length,
      format: "sab",
      sha256: createHash("sha256").update(payload).digest("hex"),
      hex: payload.toString("hex")
    };
  }
  // Binary-shaped unknown/malformed payloads must not become SAT text.
  if (typeof value[0] === "string" && /binaryfile/iu.test(value[0])) return null;
  const textValue = (value as string[]).filter((line) => line.length > 0).join("\n");
  if (textValue.length === 0 || Buffer.byteLength(textValue, "utf8") > DEFAULT_OBJECT_LIMIT) return null;
  const payload = Buffer.from(textValue, "utf8");
  return {
    bytes: payload.length,
    format: "sat",
    sha256: createHash("sha256").update(payload).digest("hex"),
    hex: null
  };
}

export function absoluteHandle(value: unknown, name: string): string {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${name} must be a handle array`);
  const absolute = value[value.length - 1];
  if (typeof absolute !== "number" || !Number.isSafeInteger(absolute) || absolute <= 0) {
    throw new Error(`${name} absolute value must be a positive safe integer`);
  }
  return absolute.toString(16).toUpperCase();
}

function optionalAbsoluteHandle(value: unknown, name: string): string {
  return value == null ? "" : absoluteHandle(value, name);
}

function binaryFlag(value: unknown, name: string): boolean {
  const parsed = integer(value, name);
  if (parsed !== 0 && parsed !== 1) throw new Error(`${name} must be 0 or 1`);
  return parsed === 1;
}

function optionalBinaryFlag(value: unknown, name: string): boolean | null {
  return value == null ? null : binaryFlag(value, name);
}

function nonnegativeInteger(value: unknown, name: string): number {
  const parsed = integer(value, name);
  if (parsed < 0) throw new Error(`${name} must be non-negative`);
  return parsed;
}

export function integer(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a safe integer`);
  }
  return value;
}

function text(value: unknown, name: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) {
    throw new Error(`${name} must be ${allowEmpty ? "a string" : "a non-empty string"}`);
  }
  return value;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
