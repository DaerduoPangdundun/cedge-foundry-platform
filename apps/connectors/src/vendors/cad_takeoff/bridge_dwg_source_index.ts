import {createHash} from "node:crypto";
import type {SourceObjectIdentity} from "./bridge_dwg_source_object_observer.js";

export const MAX_CAD_DWG_BS_OBJECT_SECTION_BYTES = 200 * 1024 * 1024;
export const MAX_CAD_SOURCE_INDEX_BYTES = 192 * 1024 * 1024;
export interface CadSourceIndexPins { sourceSha256: string; readerSha256: string; proofSha256: string }
export interface CadSourceIndexRecord { index: number; handle: string; offset: number; bodyOffset: number; size: number; rawType: number }
export interface CadSourceIndexProof {
  readonly objectCount: number;
  readonly records: readonly Readonly<CadSourceIndexRecord>[];
  readonly rawTypeCounts: Readonly<Record<string, number>>;
  readonly pins: Readonly<CadSourceIndexPins>;
}
export interface CadSourceIndexReceipt {
  schemaVersion: "cad-dwg-source-index-binding-v2";
  objectCount: number;
  rawTypeCounts: Readonly<Record<string, number>>;
  pins: Readonly<CadSourceIndexPins>;
  allDecodedIdentitiesMatched: true;
  allDecodedRawTypesMatched: true;
}
const parsedProofs = new WeakSet<object>();
const proofVersions=new WeakMap<object,number>();
const proofEncodings=new WeakMap<object,"BOT"|"MS_BS_RL">();
export function cadSourceIndexObjectHeaderEncoding(proof:CadSourceIndexProof):"BOT"|"MS_BS_RL"|undefined{return proofEncodings.get(proof);}
export function cadSourceIndexDwgVersion(proof:CadSourceIndexProof):number|undefined{return proofVersions.get(proof);}
const completedReceipts = new WeakMap<object, () => boolean>();
export function isCadSourceIndexProofForReceipt(proof: CadSourceIndexProof, receipt: unknown): receipt is Readonly<CadSourceIndexReceipt> {
  return parsedProofs.has(proof) && isCompleteCadSourceIndexReceipt(receipt) && receipt.pins === proof.pins;
}
/** Internal completion evidence only; does not establish host invocation or ACL authority. */
export function isCompleteCadSourceIndexReceipt(value: unknown): value is Readonly<CadSourceIndexReceipt> {
  return Boolean(value && typeof value === "object" && completedReceipts.get(value)?.());
}
function fail(message: string): never { throw new Error(`DWG source index: ${message}`); }
function fields(value: unknown, names: readonly string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== names.length || names.some(name => !Object.hasOwn(value, name))) fail("invalid fields");
}
function number(value: unknown, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) fail("integer bounds");
  return value;
}
function handle(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9A-F][0-9A-F]{0,15}$/u.test(value)) fail("invalid handle");
  return value;
}
export function validCadSourceIndexDigest(value: unknown): value is string { return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value); }

/** Structural validation only. Host invocation/source/reader authority is established separately. */
export function parseCadSourceIndex(bytes: Buffer, pins: CadSourceIndexPins): CadSourceIndexProof {
  fields(pins, ["sourceSha256", "readerSha256", "proofSha256"]);
  if (!Object.values(pins).every(validCadSourceIndexDigest)) fail("invalid host pins");
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_CAD_SOURCE_INDEX_BYTES) fail("artifact size");
  if (createHash("sha256").update(bytes).digest("hex") !== pins.proofSha256) fail("artifact hash mismatch");
  let text: string;
  try { text = new TextDecoder("utf-8", {fatal: true}).decode(bytes); } catch { fail("invalid UTF-8"); }
  if (!text.endsWith("\n")) fail("incomplete framing");
  const lines = text.slice(0, -1).split("\n");
  if (lines.length < 3 || lines.length > 1_000_002) fail("record count");
  const parsed: unknown[] = lines.map(line => {
    if (!line.length || line.length > 1024) fail("line bounds");
    let value: unknown;
    try { value = JSON.parse(line); } catch { fail("invalid JSON"); }
    if (JSON.stringify(value) !== line) fail("noncanonical or duplicate JSON fields");
    return value;
  });
  const header = parsed[0], footer = parsed.at(-1), rows = parsed.slice(1, -1);
  const shortHeader=Boolean(header&&typeof header==="object"&&!Array.isArray(header)&&(header as Record<string,unknown>).schemaVersion==="cad-dwg-source-index-v2");
  fields(header, shortHeader?["schemaVersion","dwgVersion","sourceFormat","objectHeaderEncoding","objectCount","mapBytes","objectBytes","allPageAndObjectCrcsValid","allSelfHandlesMatch"]:["schemaVersion", "dwgVersion", "objectCount", "mapBytes", "objectBytes", "allPageAndObjectCrcsValid", "allSelfHandlesMatch"]);
  if(shortHeader&&(!((header.dwgVersion===31&&header.sourceFormat==="AC1018")||(header.dwgVersion===34&&header.sourceFormat==="AC1021"))||header.objectHeaderEncoding!=="MS_BS_RL"))fail("unsupported source/header dialect");
  number(header.dwgVersion, 1, 255); number(header.mapBytes, 4, 16 * 1024 * 1024);
  const count = number(header.objectCount, 1, 1_000_000), objectBytes = number(header.objectBytes, 1, Number.MAX_SAFE_INTEGER);
  if(shortHeader&&objectBytes>MAX_CAD_DWG_BS_OBJECT_SECTION_BYTES)fail(`${header.sourceFormat} object section budget`);
  if ((!shortHeader && header.schemaVersion !== "cad-dwg-source-index-v1") || count !== rows.length || header.allPageAndObjectCrcsValid !== true || header.allSelfHandlesMatch !== true) fail("invalid complete header");
  fields(footer, ["end", "objectCount"]);
  if (footer.end !== true || footer.objectCount !== count) fail("incomplete footer");
  let last = 0n;
  const counts: Record<string, number> = Object.create(null), spans: [number, number][] = [];
  const records = rows.map((raw, index) => {
    fields(raw, ["index", "handle", "offset", "bodyOffset", "size", "rawType"]);
    const value = handle(raw.handle), offset = number(raw.offset, 0, objectBytes), bodyOffset = number(raw.bodyOffset, 0, objectBytes);
    const size = number(raw.size, 1, 0x3fffffff), rawType = number(raw.rawType, 1, 65535);
    if (raw.index !== index || BigInt(`0x${value}`) <= last || (shortHeader ? bodyOffset-offset!==(size<=32767?2:4) : bodyOffset - offset < 3 || bodyOffset - offset > 12) || size > objectBytes - bodyOffset - 2) fail("invalid index record");
    last = BigInt(`0x${value}`); counts[rawType] = (counts[rawType] ?? 0) + 1; spans.push([offset, bodyOffset + size + 2]);
    return Object.freeze({index, handle: value, offset, bodyOffset, size, rawType});
  });
  spans.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; ++i) if (spans[i - 1][1] > spans[i][0]) fail("overlapping object spans");
  const proof: CadSourceIndexProof = Object.freeze({objectCount: count, records: Object.freeze(records), rawTypeCounts: Object.freeze(counts), pins: Object.freeze({...pins})});
  parsedProofs.add(proof);proofVersions.set(proof,header.dwgVersion as number);proofEncodings.set(proof,shortHeader?"MS_BS_RL":"BOT");return proof;
}
export function createCadSourceIndexVerifier(proof: CadSourceIndexProof) {
  if (!parsedProofs.has(proof)) fail("artifact was not validated");
  const seen = new Uint8Array(proof.objectCount); let count = 0, invalid = false, sealed = false;
  let receipt: Readonly<CadSourceIndexReceipt> | undefined;
  const reject = (reason: string): never => { invalid = true; return fail(reason); };
  return Object.freeze({
    observe(value: Readonly<SourceObjectIdentity>): void {
      if (invalid || sealed) reject("observer closed");
      if (!value || !Number.isSafeInteger(value.index) || value.index < 0 || value.index >= seen.length || seen[value.index]) reject("invalid observed identity");
      const record = proof.records[value.index];
      if (record.handle !== value.handle || record.size !== value.size || record.rawType !== value.rawType) reject("decoded identity differs from source index");
      seen[value.index] = 1; ++count;
    },
    finish(): Readonly<CadSourceIndexReceipt> {
      if (invalid || count !== seen.length) reject("decoded inventory incomplete");
      sealed = true;
      if (!receipt) {
        receipt = Object.freeze({schemaVersion: "cad-dwg-source-index-binding-v2", objectCount: count, rawTypeCounts: proof.rawTypeCounts, pins: proof.pins, allDecodedIdentitiesMatched: true, allDecodedRawTypesMatched: true});
        completedReceipts.set(receipt, () => !invalid && sealed && count === seen.length);
      }
      return receipt;
    }
  });
}
