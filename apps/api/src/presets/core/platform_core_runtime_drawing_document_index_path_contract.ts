import {z} from "zod";
import type {CadReviewCoordinateFrame, DrawingDocumentIndexRecord} from "#shared/applications";

/** Native membership only. This is not drawing-document-path-proof.v1 or source operator evidence. */
export const DRAWING_DOCUMENT_NATIVE_PATH_SCHEMA = "drawing-document-native-path.v1" as const;
export const DRAWING_DOCUMENT_NATIVE_PATH_PROFILE = "pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62" as const;
/** Index extraction identity only; this text/extraction receipt does not grant geometry or native membership authority. */
export const DRAWING_DOCUMENT_NATIVE_PATH_EXTRACTION_RECEIPT = "4c518af1e8f9030330a36e789d90336314291844ed39327d4fa6c41179091885" as const;
export const DRAWING_DOCUMENT_NATIVE_PATH_LIMITS = Object.freeze({
  requestBytes: 512, resultBytes: 64 * 1024, returnedRecords: 256,
  readChunks: 8, decodedReadBytes: 2 * 1024 * 1024, scannedRecords: 512,
  contextDepth: 16, timeoutMs: 2_000
});

export const drawingDocumentNativePathSeedSchema = z.object({
  id: z.string().regex(/^pdf-vector:[a-f0-9]{64}$/u),
  ordinal: z.number().int().min(0).max(999_999)
}).strict();
export const DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT='compact_path_records_v1' as const;
export const DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_DECODED_BYTES=2*1024*1024;
export const drawingDocumentNativePathRequestSchema = z.object({seed: drawingDocumentNativePathSeedSchema,
  transportProfile:z.literal(DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT).optional()}).strict();
export type DrawingDocumentNativePathRequest = z.infer<typeof drawingDocumentNativePathRequestSchema>;
export type DrawingDocumentNativePathSeed = DrawingDocumentNativePathRequest["seed"];

export type DrawingDocumentNativePathBinding = {
  indexResultId: string; indexResultSha256: string; indexManifestSha256: string;
  fileId: string; sourceSha256: string; pageNumber: number; pageFingerprint: string;
  parserProfile: string;
  /** null on an unavailable, unqualified profile; complete evidence requires the exact literal above. */
  extractionReceiptSha256: string | null;
  coordinateFrame: CadReviewCoordinateFrame;
};
export type DrawingDocumentNativePathBookend = {kind: "index_start" | "index_end"}
  | {kind: "record"; id: string; ordinal: number; valueSha256: string};
export type DrawingDocumentNativePathInterval = {
  kind: "vector" | "clip"; pathId: string; firstOrdinal: number; lastOrdinal: number;
  recordCount: number; recordsSha256: string;
  before: DrawingDocumentNativePathBookend; after: DrawingDocumentNativePathBookend;
};
export type DrawingDocumentNativePathRead = {
  chunks: Array<{ordinal: number; firstRecord: number; recordCount: number; decodedSha256: string}>;
  decodedBytes: number; scannedRecords: number;
};
export type DrawingDocumentNativePathFailureCode = "source_profile_unqualified" | "native_index_incomplete"
  | "seed_mismatch" | "path_incomplete" | "context_unavailable" | "context_incoherent"
  | "requires_capacity" | "index_integrity" | "request_invalid";
type Base = {
  schemaVersion: typeof DRAWING_DOCUMENT_NATIVE_PATH_SCHEMA;
  scope: "sealed-native-path-membership-and-contexts";
  binding: DrawingDocumentNativePathBinding; seed: DrawingDocumentNativePathSeed;
  quantityEligible: false; sourceClosureProved: false; loadedPageComplete: false;
};
/**
 * paths[0] is the seed vector path. Subsequent paths are only required clip paths, in main context-chain order.
 * records contains those path members, main context-chain records, and all-kind adjacent bookends, once by ordinal.
 * Bookends are evidence only; they must not be added as unrelated selectable paths.
 * SHA values use drawingDocumentPathValueSha256's typed, sorted-key binary encoding, never JSON key order.
 * Integrity authority is the governed stored result seal and retained request plus server sealed-chunk reads.
 * Membership scope additionally relies on the qualified b7 worker's contiguous path emission and independent
 * R10 paint/full-stream evidence. The original independent Selection geometry qualification remains mandatory.
 * A manifest SHA and these row digests alone are not a Merkle inclusion proof of compressed raw rows.
 */
export type DrawingDocumentNativePathEvidence = Base & ({
  status: "complete"; membershipComplete: true; dependenciesComplete: true;
  records: DrawingDocumentIndexRecord[]; transportProfile?: never; compactRecords?: never; paths: DrawingDocumentNativePathInterval[];
  contextIds: string[]; read: DrawingDocumentNativePathRead;
} | {status:"complete";membershipComplete:true;dependenciesComplete:true;transportProfile:typeof DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT;
  compactRecords:DrawingDocumentCompactPathRecords;records?:never;paths:DrawingDocumentNativePathInterval[];contextIds:string[];read:DrawingDocumentNativePathRead;
} | {status: "unavailable"; code: DrawingDocumentNativePathFailureCode;transportProfile?:typeof DRAWING_DOCUMENT_NATIVE_PATH_COMPACT_TRANSPORT});

export class DrawingDocumentNativePathError extends Error {
  constructor(readonly code: DrawingDocumentNativePathFailureCode, message: string) {
    super(message); this.name = "DrawingDocumentNativePathError";
  }
}

/**
 * Lossless transport only, not an authority reader. The API and Host clone this pure body exactly.
 * A dictionary shares only original path/common fields; coordinates, IDs and ordinal membership are never inferred.
 * Reconstructed rows still pass the existing canonical reader and original typed path/bookend digests.
 */
export type DrawingDocumentCompactPathRecords={common:Record<string,unknown>[];rows:unknown[][]};
const COMPACT_NATIVE_PATH_RECORD_LIMIT=256,COMPACT_NATIVE_PATH_WIRE_BYTES=64*1024;
const COMPACT_NATIVE_PATH_DECODED_BYTES=2*1024*1024,COMPACT_NATIVE_PATH_ROW_BYTES=32*1024;
function compactNativePathFail():never{throw new Error('The compact native path records are invalid or exceed their fixed transport/decoded budget.');}
function compactNativePathObject(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)return compactNativePathFail();return value as Record<string,unknown>;}
function compactNativePathKeys(value:Record<string,unknown>,names:readonly string[]):void{if(JSON.stringify(Object.keys(value).sort())!==JSON.stringify([...names].sort()))compactNativePathFail();}
function compactNativePathList(value:unknown,max:number):unknown[]{if(!Array.isArray(value)||value.length>max||Object.keys(value).length!==value.length||!Array.from({length:value.length},(_,i)=>i).every(i=>Object.hasOwn(value,i)))return compactNativePathFail();return value;}
function compactNativePathSize(value:unknown):number{let text:string|undefined;try{text=JSON.stringify(value);}catch{return compactNativePathFail();}if(typeof text!=='string')return compactNativePathFail();return new TextEncoder().encode(text).byteLength;}
function compactNativePathStable(value:unknown):unknown{if(Array.isArray(value))return value.map(compactNativePathStable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,compactNativePathStable((value as Record<string,unknown>)[key])]));return value;}
const COMPACT_NATIVE_PATH_COMMON_KEYS=['kind','pathId','layer','nativeSequence','clipLevel','contextIds','style','quantityEligible'] as const;

export function encodeDrawingDocumentCompactPathRecords(input:readonly DrawingDocumentIndexRecord[]):DrawingDocumentCompactPathRecords{
 const records=compactNativePathList(input,COMPACT_NATIVE_PATH_RECORD_LIMIT);if(!records.length)compactNativePathFail();
 const common:Record<string,unknown>[]=[],rows:unknown[][]=[],dictionary=new Map<string,number>();let decodedBytes=2;
 for(const value of records){const record=compactNativePathObject(value),size=compactNativePathSize(record);if(size>COMPACT_NATIVE_PATH_ROW_BYTES||(decodedBytes+=size+(rows.length?1:0))>COMPACT_NATIVE_PATH_DECODED_BYTES)compactNativePathFail();
  if(record.kind==='vector'||record.kind==='clip'){
   compactNativePathKeys(record,[...COMPACT_NATIVE_PATH_COMMON_KEYS,'id','ordinal','bounds','segmentIndex','shape','points',...(Object.hasOwn(record,'scissor')?['scissor']:[]),...(Object.hasOwn(record,'rectangleOrientation')?['rectangleOrientation']:[])]);
   const shared=Object.fromEntries(COMPACT_NATIVE_PATH_COMMON_KEYS.map(key=>[key,record[key]]));if(Object.hasOwn(record,'scissor'))shared.scissor=record.scissor;
   const key=JSON.stringify(compactNativePathStable(shared));let index=dictionary.get(key);if(index===undefined){index=common.length;dictionary.set(key,index);common.push(shared);}
   rows.push(['p',index,record.id,record.ordinal,record.bounds,record.segmentIndex,record.shape,record.points,...(Object.hasOwn(record,'rectangleOrientation')?[record.rectangleOrientation]:[])]);
  }else{if(!['text','image','context'].includes(String(record.kind)))compactNativePathFail();rows.push(['r',record]);}
 }
 return {common,rows};
}

export function decodeDrawingDocumentCompactPathRecords(value:unknown):DrawingDocumentIndexRecord[]{
 if(compactNativePathSize(value)>COMPACT_NATIVE_PATH_WIRE_BYTES)compactNativePathFail();const packed=compactNativePathObject(value);compactNativePathKeys(packed,['common','rows']);
 const common=compactNativePathList(packed.common,COMPACT_NATIVE_PATH_RECORD_LIMIT),entries=compactNativePathList(packed.rows,COMPACT_NATIVE_PATH_RECORD_LIMIT);if(!common.length||!entries.length)compactNativePathFail();
 const dictionary:Record<string,unknown>[]=[],unique=new Set<string>();
 for(const value of common){const shared=compactNativePathObject(value);compactNativePathKeys(shared,[...COMPACT_NATIVE_PATH_COMMON_KEYS,...(Object.hasOwn(shared,'scissor')?['scissor']:[])]);
  if(shared.kind!=='vector'&&shared.kind!=='clip'||shared.quantityEligible!==false)compactNativePathFail();
  const key=JSON.stringify(compactNativePathStable(shared));if(unique.has(key))compactNativePathFail();unique.add(key);dictionary.push(shared);
 }
 const rows:DrawingDocumentIndexRecord[]=[],used=new Set<number>();let decodedBytes=2,nextDictionary=0;
 for(const input of entries){const entry=compactNativePathList(input,9);let row:Record<string,unknown>;
  if(entry[0]==='p'){
   if(entry.length!==8&&entry.length!==9)compactNativePathFail();const index=entry[1];if(typeof index!=='number'||!Number.isSafeInteger(index)||index<0||index>=dictionary.length)compactNativePathFail();
   if(!used.has(index)){if(index!==nextDictionary++)compactNativePathFail();used.add(index);}
   row={...dictionary[index]!,id:entry[2],ordinal:entry[3],bounds:entry[4],segmentIndex:entry[5],shape:entry[6],points:entry[7],...(entry.length===9?{rectangleOrientation:entry[8]}:{})};
  }else if(entry[0]==='r'){
   if(entry.length!==2)compactNativePathFail();row=compactNativePathObject(entry[1]);if(!['text','image','context'].includes(String(row.kind)))compactNativePathFail();
  }else return compactNativePathFail();
  const size=compactNativePathSize(row);if(size>COMPACT_NATIVE_PATH_ROW_BYTES||(decodedBytes+=size+(rows.length?1:0))>COMPACT_NATIVE_PATH_DECODED_BYTES)compactNativePathFail();
  rows.push(row as unknown as DrawingDocumentIndexRecord);
 }
 if(used.size!==dictionary.length)compactNativePathFail();return rows;
}
