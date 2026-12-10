import { createHash } from "node:crypto";
import {
  absoluteHandle, absoluteHandleOrNull, integer, opaqueSourceObjectType
} from "./bridge_dwg_class_catalog_validation.js";
import type { RawLibreDwgObject } from "./bridge_dwg_catalog_types.js";

export interface LibreDwgMpolygonSourceRecord {
  entityType: "MPOLYGON";
  sourceClassId: number;
  handle: string;
  ownerHandle: string;
  layerHandle: string;
  sourceObjectIndex: number;
  sourceEntityMode: number;
  colorIndex: number;
  invisible: boolean;
  sourceDwgVersion: string;
  sourceSizeBytes: number;
  sourceBitSize: number;
  retainedBitCount: number;
  retainedHex: string;
  retainedSha256: string;
}

const VERIFIED_VERSIONS = new Set(["AC1015", "AC1018", "AC1021", "AC1024", "AC1027", "AC1032"]);
export const MAX_MPOLYGON_RETAINED_BYTES = 8 * 1024 * 1024;
export const MAX_MPOLYGON_TOTAL_RETAINED_BYTES = 64 * 1024 * 1024;

// This is a bounded transport, not a TypeScript geometry decoder. C++ decodes
// the original retained bits after the source and class catalogs are bound.
export function retainedMpolygonSource(
  raw: RawLibreDwgObject, sourceVersion: unknown, classNames: ReadonlyMap<number, string>
): LibreDwgMpolygonSourceRecord | null {
  if (typeof raw.type !== "number" || classNames.get(raw.type) !== "MPOLYGON") return null;
  if (opaqueSourceObjectType(raw) !== "UNKNOWN_ENT") {
    throw new Error("LibreDWG MPOLYGON requires the verified UNKNOWN_ENT source layout");
  }
  if (typeof sourceVersion !== "string" || !VERIFIED_VERSIONS.has(sourceVersion)) {
    throw new Error("LibreDWG MPOLYGON source DWG version is unverified");
  }
  const sourceClassId = integer(raw.type, "MPOLYGON class id");
  const sourceSizeBytes = integer(raw.size, "MPOLYGON source size");
  const sourceBitSize = integer(raw.bitsize, "MPOLYGON data bit size");
  const retainedBitCount = integer(raw.num_unknown_bits, "MPOLYGON retained bit count");
  if (sourceSizeBytes <= 0 || sourceSizeBytes > MAX_MPOLYGON_RETAINED_BYTES ||
      retainedBitCount <= 0 || retainedBitCount > sourceSizeBytes * 8 ||
      sourceBitSize < sourceSizeBytes * 8 - retainedBitCount || sourceBitSize > sourceSizeBytes * 8) {
    throw new Error("LibreDWG MPOLYGON source bit range is inconsistent");
  }
  const retainedBytes = Math.ceil(retainedBitCount / 8);
  if (retainedBytes > MAX_MPOLYGON_RETAINED_BYTES || typeof raw.unknown_bits !== "string" ||
      raw.unknown_bits.length !== retainedBytes * 2 || !/^[0-9a-f]+$/iu.test(raw.unknown_bits)) {
    throw new Error("LibreDWG MPOLYGON retained payload length/encoding is invalid");
  }
  const bytes = Buffer.from(raw.unknown_bits, "hex");
  const remainder = retainedBitCount % 8;
  if (remainder && (bytes[bytes.length - 1]! >> remainder) !== 0) {
    throw new Error("LibreDWG MPOLYGON partial byte exceeds its bit range");
  }
  const sourceEntityMode = integer(raw.entmode, "MPOLYGON source entity mode");
  if (sourceEntityMode < 0 || sourceEntityMode > 2) throw new Error("LibreDWG MPOLYGON source entity mode is invalid");
  const ownerHandle = absoluteHandleOrNull(raw.ownerhandle) ?? "";
  if (sourceEntityMode === 0 && ownerHandle === "") throw new Error("LibreDWG MPOLYGON explicit owner is unavailable");
  const rawColor = typeof raw.color === "number" ? raw.color :
    raw.color && typeof raw.color === "object" && !Array.isArray(raw.color)
      ? (raw.color as Record<string, unknown>).index : undefined;
  const colorIndex = integer(rawColor, "MPOLYGON source color index");
  if (colorIndex < 0 || colorIndex > 256) throw new Error("LibreDWG MPOLYGON source color index is invalid");
  if (raw.invisible !== 0 && raw.invisible !== 1) throw new Error("LibreDWG MPOLYGON source visibility is unavailable");
  // The reader's exact zero-size layer token is unresolved, not the named layer "0".
  // Keep object identities and every other malformed reference under strict validation.
  const nullLayerReference = Array.isArray(raw.layer) && raw.layer.length === 2 && raw.layer[0] === 0 && raw.layer[1] === 0;
  return {
    entityType: "MPOLYGON", sourceClassId,
    handle: absoluteHandle(raw.handle, "MPOLYGON source handle"), ownerHandle,
    layerHandle: nullLayerReference ? "" : absoluteHandleOrNull(raw.layer) ?? "",
    sourceObjectIndex: integer(raw.index, "MPOLYGON source object index"),
    sourceEntityMode, colorIndex, invisible: raw.invisible === 1, sourceDwgVersion: sourceVersion,
    sourceSizeBytes, sourceBitSize, retainedBitCount, retainedHex: raw.unknown_bits,
    retainedSha256: createHash("sha256").update(bytes).digest("hex")
  };
}
