import {createHash} from "node:crypto";
import {cadSourceIndexDwgVersion,isCadSourceIndexProofForReceipt, type CadSourceIndexProof, type CadSourceIndexReceipt} from "./bridge_dwg_source_index.js";
import {isCadSourceClassInventoryForReceipt, type CadSourceClassInventory} from "./bridge_dwg_source_class_inventory.js";
import {parseCadAcDsReadEvidence,type CadAcDsReadEvidence} from "./bridge_dwg_acds_read_evidence.js";

import {validCadDwgSabEnvelope} from "./bridge_dwg_sab_envelope.js";

const families = new Set(["EXTRUDEDSURFACE", "LOFTEDSURFACE", "NURBSURFACE", "REVOLVEDSURFACE", "SWEPTSURFACE"]);
const MAX_PAYLOAD = 16 * 1024 * 1024, MAX_TOTAL = 128 * 1024 * 1024;
// Hex encoding plus bounded per-record metadata. Independent of catalog stdout budget.
export const MAX_CAD_SURFACE_SAB_BYTES = MAX_TOTAL * 2 + 100_000 * 512 + 1024;
export interface CadSurfaceSabRecord {
  readonly index: number; readonly handle: string; readonly rawType: number; readonly entityType: string;
  readonly objectSize: number; readonly acdsDataIndex: number; readonly acdsOffset: number;
  readonly acisDataBytes: number; readonly acisDataHex: string; readonly payloadSha256: string;
}
export interface CadInlineModelerSabRecord {
  readonly index:number;readonly handle:string;readonly rawType:number;readonly entityType:string;
  readonly objectSize:number;readonly storageDomain:"inline_object";readonly sourceDwgVersion:"AC1024";
  readonly acisDataBytes:number;readonly payloadSha256:string;
}
export interface CadSurfaceSabEvidence {
  readonly schemaVersion: "cad-dwg-surface-sab-binding-v1"|"cad-dwg-surface-sab-binding-v2"|"cad-dwg-surface-sab-binding-v3";
  readonly acdsReadEvidence?:Readonly<CadAcDsReadEvidence>;
  readonly inlineModelers?:readonly Readonly<CadInlineModelerSabRecord>[];
  readonly producerDwgVersion?:number;
  readonly scope: "indexed_objects";
  readonly sceneComplete: false; readonly quantityEligible: false;
  readonly pins: CadSourceIndexReceipt["pins"];
  readonly surfaceProofSha256: string; readonly acdsBytes: number;
  readonly records: readonly Readonly<CadSurfaceSabRecord>[];
}
const boundEvidence = new WeakMap<object, {proof:CadSourceIndexProof;receipt:Readonly<CadSourceIndexReceipt>;inventory:Readonly<CadSourceClassInventory>}>();
/** Structural binding only; the caller must await the enclosing owned spool. */
export function isCadSurfaceSabEvidenceForInventory(value: unknown, inventory: unknown): value is Readonly<CadSurfaceSabEvidence> {
  if (!value || typeof value !== "object") return false;
  const binding = boundEvidence.get(value);
  return Boolean(binding && binding.inventory === inventory && isCadSourceIndexProofForReceipt(binding.proof,binding.receipt) && isCadSourceClassInventoryForReceipt(inventory,binding.receipt));
}
function fail(message: string): never { throw new Error(`DWG surface SAB: ${message}`); }
function fields(raw: unknown, keys: readonly string[]): asserts raw is Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== keys.length || keys.some(k => !Object.hasOwn(raw,k))) fail("invalid fields");
}
function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) fail("integer bounds");
  return value;
}
/** Provisional until the enclosing owned invocation completes all host postconditions.
 * Validates indexed surface coverage only; declarations and physical absence remain unproven.
 * SAB topology is intentionally left to the native parser.
 */
export function parseCadSurfaceSab(bytes: Buffer, proof: CadSourceIndexProof, receipt: Readonly<CadSourceIndexReceipt>, inventory: Readonly<CadSourceClassInventory>,requireAcDsReadEvidence=false,sourcePayloadOrigins=false): Readonly<CadSurfaceSabEvidence> {
  if(sourcePayloadOrigins&&!requireAcDsReadEvidence)fail("storage origins require diagnostics");
  if (!isCadSourceIndexProofForReceipt(proof, receipt) || !isCadSourceClassInventoryForReceipt(inventory, receipt)) fail("matching completed object/type and class evidence required");
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_CAD_SURFACE_SAB_BYTES) fail("artifact bounds");
  let text: string;
  try { text = new TextDecoder("utf-8", {fatal:true}).decode(bytes); } catch { fail("invalid UTF-8"); }
  if (!text.endsWith("\n")) fail("incomplete framing");
  const lines = text.slice(0,-1).split("\n");
  if (lines.length < 2 || lines.length > (sourcePayloadOrigins?200_002:100_002)) fail("record count");
  const parse = (line: string): unknown => {
    if (!line.length || line.length > MAX_PAYLOAD * 2 + 512) fail("line bounds");
    let value: unknown;
    try { value = JSON.parse(line); } catch { fail("invalid JSON"); }
    if (JSON.stringify(value) !== line) fail("noncanonical or duplicate JSON fields");
    return value;
  };
  const header = parse(lines[0]), footer = parse(lines[lines.length-1]);
  fields(header,sourcePayloadOrigins?["schemaVersion","offsetDomain","objectCount","indexedSurfaceCount","acdsBytes","inlineModelerCount","producerDwgVersion"]:["schemaVersion","offsetDomain","objectCount","indexedSurfaceCount","acdsBytes"]);
  fields(footer,sourcePayloadOrigins?["end","payloadCount","inlinePayloadCount","acdsReadEvidence"]:requireAcDsReadEvidence?["end","payloadCount","acdsReadEvidence"]:["end","payloadCount"]);
  const acdsReadEvidence=requireAcDsReadEvidence?parseCadAcDsReadEvidence(footer.acdsReadEvidence):undefined;
  const inlineCount=sourcePayloadOrigins?integer(header.inlineModelerCount,0,100_000):0;
  const producerDwgVersion=sourcePayloadOrigins?integer(header.producerDwgVersion,1,255):undefined;
  if(sourcePayloadOrigins&&producerDwgVersion!==cadSourceIndexDwgVersion(proof))fail("source DWG versions differ");
  if(inlineCount&&producerDwgVersion!==36)fail("inline objects require the pinned AC1024 producer dialect");
  const count = integer(header.indexedSurfaceCount,0,100_000), acdsBytes = integer(header.acdsBytes,0,Number.MAX_SAFE_INTEGER);
  if (header.schemaVersion !== (sourcePayloadOrigins?"cad-dwg-surface-sab-v3":requireAcDsReadEvidence?"cad-dwg-surface-sab-v2":"cad-dwg-surface-sab-v1") || header.offsetDomain !== (sourcePayloadOrigins?"typed_source_storage":"decompressed_acds") || header.objectCount !== proof.objectCount || count+inlineCount !== lines.length-2 || footer.end !== true || footer.payloadCount !== count) fail("incomplete header or footer");
  if(acdsReadEvidence&&count&&(!acdsReadEvidence.allocatedSegmentsCovered||!acdsReadEvidence.parsedIndicesMatched||acdsBytes>acdsReadEvidence.logicalBytes))fail("surface payloads lack verified AcDs source coverage");
  const selected = new Map(inventory.classes.filter(c => families.has(c.className)).map(c => [c.classId,c.className]));
  const expected = proof.records.filter(r => selected.has(r.rawType));
  if (expected.length !== count || (!count && acdsBytes !== 0)) fail("selected indexed surface coverage differs");
  if(sourcePayloadOrigins&&footer.inlinePayloadCount!==inlineCount)fail("incomplete inline footer");
  const seenData = new Set<number>(), spans: {start:number; end:number; hex:string}[] = [];
  let total = 0;
  const records = expected.map((source,i) => {
    const row = parse(lines[i+1]);
    fields(row,["index","handle","rawType","entityType","objectSize","acdsDataIndex","acdsOffset","acisDataBytes","acisDataHex"]);
    if (row.index !== source.index || row.handle !== source.handle || row.rawType !== source.rawType || row.objectSize !== source.size || row.entityType !== selected.get(source.rawType)) fail("source identity, class or order mismatch");
    const dataIndex = integer(row.acdsDataIndex,0,0xffffffff), offset = integer(row.acdsOffset,0,acdsBytes), length = integer(row.acisDataBytes,1,MAX_PAYLOAD);
    if (seenData.has(dataIndex) || length > acdsBytes-offset || (total += length) > MAX_TOTAL) fail("payload index, span or total bounds");
    seenData.add(dataIndex);
    if (typeof row.acisDataHex !== "string" || row.acisDataHex.length !== length*2 || !/^[0-9A-F]+$/u.test(row.acisDataHex)) fail("invalid canonical payload hex");
    const payload = Buffer.from(row.acisDataHex,"hex");
    if (!payload.subarray(0,15).equals(Buffer.from("ASM BinaryFile4")) && !payload.subarray(0,15).equals(Buffer.from("ACIS BinaryFile"))) fail("unsupported binary envelope");
    spans.push({start:offset,end:offset+length,hex:row.acisDataHex});
    return Object.freeze({index:source.index,handle:source.handle,rawType:source.rawType,entityType:selected.get(source.rawType)!,objectSize:source.size,acdsDataIndex:dataIndex,acdsOffset:offset,acisDataBytes:length,acisDataHex:row.acisDataHex,payloadSha256:createHash("sha256").update(payload).digest("hex")});
  });
  spans.sort((a,b)=>a.start-b.start || a.end-b.end);
  for (let i=1;i<spans.length;++i) {
    const a=spans[i-1], b=spans[i];
    if (a.end>b.start && (a.start!==b.start || a.end!==b.end || a.hex!==b.hex)) fail("conflicting payload overlap");
  }
  let lastInline=-1;
  const modelerTypes=new Map([[37,"REGION"],[38,"3DSOLID"],[39,"BODY"]]);
  const inlineModelers=sourcePayloadOrigins?Array.from({length:inlineCount},(_,i)=>{
    const row=parse(lines[1+count+i]);fields(row,["index","handle","rawType","entityType","objectSize","storageDomain","sourceDwgVersion","acisDataBytes","acisDataHex"]);
    const index=integer(row.index,0,proof.objectCount-1),source=proof.records[index];
    if(index<=lastInline||row.handle!==source.handle||row.rawType!==source.rawType||row.objectSize!==source.size||row.entityType!==modelerTypes.get(source.rawType)||row.storageDomain!=="inline_object"||row.sourceDwgVersion!=="AC1024")fail("inline source identity or storage domain differs");
    lastInline=index;const length=integer(row.acisDataBytes,1,MAX_PAYLOAD);
    if((total+=length)>MAX_TOTAL||typeof row.acisDataHex!=="string"||row.acisDataHex.length!==length*2||!/^[0-9A-F]+$/u.test(row.acisDataHex))fail("inline payload bounds or canonical hex");
    const payload=Buffer.from(row.acisDataHex,"hex");if(!validCadDwgSabEnvelope(payload))fail("invalid inline SAB envelope");
    return Object.freeze({index,handle:source.handle,rawType:source.rawType,entityType:modelerTypes.get(source.rawType)!,objectSize:source.size,storageDomain:"inline_object" as const,sourceDwgVersion:"AC1024" as const,acisDataBytes:length,payloadSha256:createHash("sha256").update(payload).digest("hex")});
  }):undefined;
  const evidence:Readonly<CadSurfaceSabEvidence> = Object.freeze({schemaVersion:sourcePayloadOrigins?"cad-dwg-surface-sab-binding-v3":requireAcDsReadEvidence?"cad-dwg-surface-sab-binding-v2":"cad-dwg-surface-sab-binding-v1",scope:"indexed_objects" as const,sceneComplete:false as const,quantityEligible:false as const,pins:receipt.pins,surfaceProofSha256:createHash("sha256").update(bytes).digest("hex"),acdsBytes,records:Object.freeze(records),...(sourcePayloadOrigins?{inlineModelers:Object.freeze(inlineModelers!),producerDwgVersion}:{}),...(acdsReadEvidence?{acdsReadEvidence}:{})});
  boundEvidence.set(evidence,{proof,receipt,inventory});return evidence;
}
