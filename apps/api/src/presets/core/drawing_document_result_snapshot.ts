import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentIndexManifest} from "#shared/applications";
import {PDF_INDEX_LIMITS} from "./platform_core_runtime_drawing_document_index_contract.js";

const MAX_BYTES=512*1024;

/**
 * Snapshot the sealed result's JSON wire data, never its private server access
 * symbols. In-memory persistence can retain those symbols in toolCall.input;
 * PostgreSQL and an HTTP response retain only JSON. This is an identity/value
 * fence, not an authorization function or a recomputation of a result SHA.
 */
export function snapshotDrawingDocumentResult<T>(value:T):T {
  return snapshotBoundedWire(value,MAX_BYTES);
}

function snapshotBoundedWire<T>(value:T,maximumBytes:number):T {
  const serialized=JSON.stringify(value);
  if(typeof serialized!=="string"||Buffer.byteLength(serialized)>maximumBytes)
    throw new Error("The drawing result's sealed metadata exceeds the bounded snapshot policy.");
  return JSON.parse(serialized) as T;
}

/**
 * Compares only manifests already byte-verified and parsed by the index access
 * guard. Their separate 2 MiB reference policy must not be confused with the
 * 512 KiB ToolRecord/origin metadata policy. This is an identity fence, not
 * source authorization, parser validation or a recomputation of a seal.
 */
export function sameDrawingDocumentManifestSnapshot(left:DrawingDocumentIndexManifest,right:DrawingDocumentIndexManifest):boolean {
  try{return isDeepStrictEqual(snapshotBoundedWire(left,PDF_INDEX_LIMITS.manifestBytes),snapshotBoundedWire(right,PDF_INDEX_LIMITS.manifestBytes));}
  catch{return false;}
}

/** Object key order and out-of-wire access symbols do not alter sealed values. */
export function sameDrawingDocumentResultSnapshot(left:unknown,right:unknown):boolean {
  if(left===undefined||right===undefined)return left===right;
  try{return isDeepStrictEqual(snapshotDrawingDocumentResult(left),snapshotDrawingDocumentResult(right));}
  catch{return false;}
}
