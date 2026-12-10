import {createHash} from "node:crypto";
import {parsePdfIndexRecord, PDF_INDEX_LIMITS} from "./index_contract.js";
import type {DrawingDocumentBounds, DrawingDocumentIndexRecord, DrawingDocumentRecordKind, DrawingDocumentVectorRecord} from "./index_types.js";

/** Storage codec only. A containing manifest must bind source/page/profile and
 * independently address its dictionary. This stream is not a random-chunk reader,
 * a source-closure proof, or permission to enlarge query expansion budgets. */
export const DRAWING_DOCUMENT_CLIP_PATH_POOL_SCHEMA = "drawing-document-clip-path-pool.v1" as const;
export const DRAWING_DOCUMENT_CLIP_PATH_POOL_LIMITS = Object.freeze({cacheBytes: 32 * 1024 * 1024,
  pathBytes: 8 * 1024 * 1024, pathRecords: 16384, dictionaryEntries: 4096,
  records: PDF_INDEX_LIMITS.records, identityBytes: 256 * 1024 * 1024});
type Clip = DrawingDocumentVectorRecord & {kind: "clip"};
export type DrawingDocumentClipPathTemplate = Omit<Clip, "id" | "ordinal" | "pathId" | "contextIds">;
export type DrawingDocumentClipPathPoolPacket =
  | {type: "record"; record: DrawingDocumentIndexRecord}
  | {type: "clip_template"; sha256: string; members: DrawingDocumentClipPathTemplate[]}
  | {type: "clip_occurrence"; sha256: string; firstOrdinal: number; pathId: string; contextIds: string[]; recordIds: string[]}
  | {type: "end"; schemaVersion: typeof DRAWING_DOCUMENT_CLIP_PATH_POOL_SCHEMA;
      firstOrdinal: number; recordCount: number; recordsSha256: string};
export interface DrawingDocumentClipPathPoolOptions {
  cacheBytes?: number; pathBytes?: number; pathRecords?: number; dictionaryEntries?: number;
  records?: number; identityBytes?: number; startOrdinal?: number; signal?: AbortSignal;
}
export class DrawingDocumentClipPathPoolError extends Error {
  constructor(readonly code: "invalid" | "capacity" | "aborted" | "closed", message: string) {
    super(message); this.name = "DrawingDocumentClipPathPoolError";
  }
}
function fail(message: string): never {throw new DrawingDocumentClipPathPoolError("invalid", message);}
function capacity(message: string): never {throw new DrawingDocumentClipPathPoolError("capacity", message);}
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const shaPattern = /^[a-f0-9]{64}$/u;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return fail("A plain JSON object is required.");
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(value).length !== allowed.length || Object.keys(value).some(key => !allowed.includes(key)))
    fail("The clip-pool packet contains missing or unknown fields.");
}
function identifier(value: unknown): string {
  if (typeof value !== "string" || !value.length || value.length > 256) return fail("Invalid original record or path identifier.");
  return value;
}
/** Exact JSON values: preserve Float64 numbers and negative zero, with no rounding,
 * normalization, path reversal or field omission. Use this for persisted packets. */
function canonical(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return fail("Non-finite JSON value.");
    return Object.is(value, -0) ? "-0" : JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const record = object(value);
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(",")}}`;
}
export function serializeDrawingDocumentClipPathPoolPacket(packet: DrawingDocumentClipPathPoolPacket): string {
  return canonical(packet);
}
/** Same exact representation used by the logical-stream digest and byte charges.
 * This serializer is not independent source/index authorization. */
export function serializeDrawingDocumentClipPathPoolRecord(record: DrawingDocumentIndexRecord): string {
  return canonical(record);
}
declare const preparationBrand: unique symbol;
declare const preparedRecordBrand: unique symbol;
declare const preparedPacketBrand: unique symbol;
/** Internal transport only, not source authorization. Neither a row-shaped
 * object nor a caller-supplied canonical string can stand in for these handles. */
export interface DrawingDocumentIndexRecordPreparation {readonly [preparationBrand]: true;}
export interface DrawingDocumentPreparedIndexRecord {readonly [preparedRecordBrand]: true;}
/** Writer-only immutable packet transport; never a caller supplied text/cache flag. */
export interface DrawingDocumentPreparedClipPathPoolPacket {readonly [preparedPacketBrand]: true;}
interface PreparedRecordView {
  readonly row: DrawingDocumentIndexRecord;
  readonly text: string;
  readonly lineBytes: number;
  readonly packetText: string;
}
const preparations = new WeakMap<object, WeakMap<object, PreparedRecordView>>();
interface PreparedPacketView {
  readonly packet: DrawingDocumentClipPathPoolPacket;
  readonly templateText?: string;
}
const packetPreparations = new WeakMap<object, WeakMap<object, PreparedPacketView>>();
function preparationRecords(preparation: DrawingDocumentIndexRecordPreparation) {
  const records = preparation && preparations.get(preparation);
  if (!records) return fail("An internally issued record preparation context is required.");
  return records;
}
/** Internal transport validation, before any source read or child creation.
 * An object with the right fields cannot impersonate a WeakMap-issued context. */
export function assertDrawingDocumentIndexRecordPreparation(value: unknown): asserts value is DrawingDocumentIndexRecordPreparation {
  preparationRecords(value as DrawingDocumentIndexRecordPreparation);
}
function freezeRecord(value: unknown): void {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  for (const nested of Object.values(value)) freezeRecord(nested);
  Object.freeze(value);
}
export function createDrawingDocumentIndexRecordPreparation(): DrawingDocumentIndexRecordPreparation {
  const preparation = Object.freeze({}) as DrawingDocumentIndexRecordPreparation;
  preparations.set(preparation, new WeakMap()); packetPreparations.set(preparation, new WeakMap()); return preparation;
}
export function prepareDrawingDocumentIndexRecord(preparation: DrawingDocumentIndexRecordPreparation,
  value: unknown): DrawingDocumentPreparedIndexRecord {
  const records = preparationRecords(preparation);
  let row: DrawingDocumentIndexRecord;
  try {row = parsePdfIndexRecord(value);} catch {return fail("Invalid or unsupported native record.");}
  const text = canonical(row);
  if (canonical(value) !== text) return fail("The native record cannot be represented losslessly by the known schema.");
  const lineBytes = Buffer.byteLength(text) + 1;
  if (lineBytes > PDF_INDEX_LIMITS.lineBytes) return capacity("A native record exceeds its fixed line budget.");
  freezeRecord(row);
  const prepared = Object.freeze({}) as DrawingDocumentPreparedIndexRecord;
  // This fixed envelope is exactly canonical({type:'record', record:row}). The
  // complete row fragment came from the same canonical serializer above.
  records.set(prepared, Object.freeze({row, text, lineBytes, packetText: '{"record":' + text + ',"type":"record"}'}));
  return prepared;
}
export function readDrawingDocumentPreparedIndexRecord(preparation: DrawingDocumentIndexRecordPreparation,
  prepared: DrawingDocumentPreparedIndexRecord): PreparedRecordView {
  const view = prepared && preparationRecords(preparation).get(prepared);
  if (!view) return fail("The prepared native record belongs to another context or is not an issued handle.");
  return view;
}
export function readDrawingDocumentPreparedClipPathPoolPacket(preparation: DrawingDocumentIndexRecordPreparation,
  prepared: DrawingDocumentPreparedClipPathPoolPacket): PreparedPacketView {
  preparationRecords(preparation);
  const view = prepared && packetPreparations.get(preparation)!.get(prepared);
  if (!view) return fail("The prepared clip packet belongs to another context or is not an issued handle.");
  return view;
}
function snapshot(value: unknown): DrawingDocumentIndexRecord {
  let row: DrawingDocumentIndexRecord;
  try {row = parsePdfIndexRecord(value);} catch {return fail("Invalid or unsupported native record.");}
  // Reject non-JSON/unknown evidence rather than silently dropping it in a codec.
  if (canonical(value) !== canonical(row)) return fail("The native record cannot be represented losslessly by the known schema.");
  if (Buffer.byteLength(canonical(row)) + 1 > PDF_INDEX_LIMITS.lineBytes) return capacity("A native record exceeds its fixed line budget.");
  return row;
}
function template(row: Clip): DrawingDocumentClipPathTemplate {
  const {id: _id, ordinal: _ordinal, pathId: _pathId, contextIds: _contextIds, ...body} = row;
  return body;
}
// Both arrays came from the strict record snapshot (or the same-context
// immutable prepared row), never from an unknown caller flag. JSON string
// encoding is injective: equal length and ordered string values preserve
// exactly the prior canonical equality, including escapes and duplicates.
const same = (a: readonly string[], b: readonly string[]) => {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
};
/** A display projection only. Every omitted logical record still participates in
 * the original canonical digest, bounds/kinds, ordinals, identities and limits. */
export const DRAWING_DOCUMENT_CLIP_PATH_POOL_PROJECTION = "exclude-clip-context.v1" as const;
export type DrawingDocumentClipPathPoolProjection = typeof DRAWING_DOCUMENT_CLIP_PATH_POOL_PROJECTION;
export interface DrawingDocumentClipPathPoolProjectionBatch {
  slots: (DrawingDocumentIndexRecord | null)[];
  usage: {firstOrdinal: number; expandedRecords: number; expandedBytes: number; bounds: DrawingDocumentBounds | null;
    kinds: DrawingDocumentRecordKind[]; materializedRecords: number; unmaterializedRecords: number;
    retainedOutputRecords: number; omittedSlots: number; templateOccurrenceParses: number};
}
type OccurrenceKey = "contextIds" | "id" | "ordinal" | "pathId";
type CompiledMember = {parts: readonly string[]; slots: readonly OccurrenceKey[]; bounds: readonly number[]};
type CompiledTemplate = {members: readonly CompiledMember[]; charge: number};
type Cached = {bytes: Buffer; charge: number; uses: number; compiled?: CompiledTemplate};
const occurrenceKeys = new Set<OccurrenceKey>(["contextIds", "id", "ordinal", "pathId"]);
function compileMember(row: Clip): CompiledMember {
  const member = template(row), names = [...Object.keys(member), ...occurrenceKeys].sort();
  const parts: string[] = [], slots: OccurrenceKey[] = []; let literal = "{";
  for (const [index, name] of names.entries()) {
    literal += (index ? "," : "") + JSON.stringify(name) + ":";
    if (occurrenceKeys.has(name as OccurrenceKey)) {parts.push(literal); slots.push(name as OccurrenceKey); literal = "";}
    else literal += canonical(member[name as keyof typeof member]);
  }
  parts.push(literal + "}");
  return Object.freeze({parts: Object.freeze(parts), slots: Object.freeze(slots), bounds: Object.freeze([...row.bounds])});
}
function projectedText(member: CompiledMember, values: Record<OccurrenceKey, string>): string {
  let text = member.parts[0]!;
  for (let index = 0; index < member.slots.length; index++) text += values[member.slots[index]!] + member.parts[index + 1]!;
  return text;
}
function projectionBatch(firstOrdinal: number) {
  const slots: (DrawingDocumentIndexRecord | null)[] = [], kinds: DrawingDocumentRecordKind[] = [];
  let bounds: DrawingDocumentBounds | null = null, expandedBytes = 0, materializedRecords = 0, retainedOutputRecords = 0;
  return {accept(row: DrawingDocumentIndexRecord | null, box: readonly number[], kind: DrawingDocumentRecordKind, text: string, materialized: boolean) {
    slots.push(row); if (row) retainedOutputRecords++; if (materialized) materializedRecords++; expandedBytes += Buffer.byteLength(text) + 1;
    if (!kinds.includes(kind)) kinds.push(kind);
    if (!bounds) bounds = [...box] as DrawingDocumentBounds;
    else {bounds[0] = Math.min(bounds[0], box[0]!); bounds[1] = Math.min(bounds[1], box[1]!);
      bounds[2] = Math.max(bounds[2], box[2]!); bounds[3] = Math.max(bounds[3], box[3]!);}
  }, result(): DrawingDocumentClipPathPoolProjectionBatch {
    return {slots, usage: {firstOrdinal, expandedRecords: slots.length, expandedBytes, bounds, kinds,
      // Raw context/clip packets are validated snapshots before being omitted.
      // Only pooled occurrences avoid reconstructing their original logical row.
      materializedRecords, unmaterializedRecords: slots.length - materializedRecords,
      retainedOutputRecords, omittedSlots: slots.length - retainedOutputRecords, templateOccurrenceParses: 0}};
  }};
}

type PoolLimits = {-readonly [K in keyof typeof DRAWING_DOCUMENT_CLIP_PATH_POOL_LIMITS]: number};
class State {
  readonly limits: Readonly<PoolLimits>;
  readonly firstOrdinal: number;
  readonly signal?: AbortSignal;
  protected closed = false;
  protected failed = false;
  protected identities = new Set<string>();
  protected occurrencePaths = new Set<string>();
  protected cache = new Map<string, Cached>();
  protected hash = createHash("sha256");
  protected count = 0;
  protected identityBytes = 0;
  protected cacheBytes = 0;
  protected peakCacheBytes = 0;
  protected definitions = 0;
  protected occurrences = 0;
  protected rawRecords = 0;
  protected pooledRecords = 0;
  constructor(options: DrawingDocumentClipPathPoolOptions = {}) {
    const input = object(options);
    if (Object.keys(input).some(key => ![...Object.keys(DRAWING_DOCUMENT_CLIP_PATH_POOL_LIMITS), "startOrdinal", "signal"].includes(key)))
      fail("Unknown clip-pool option.");
    const limits: PoolLimits = {...DRAWING_DOCUMENT_CLIP_PATH_POOL_LIMITS};
    for (const key of Object.keys(limits) as Array<keyof typeof limits>) {
      const value = options[key] ?? limits[key], minimum = key === "cacheBytes" || key === "dictionaryEntries" ? 0 : 1;
      if (!Number.isSafeInteger(value) || value < minimum || value > limits[key]) fail("Clip-pool limits may only reduce the fixed budgets.");
      limits[key] = value;
    }
    this.limits = Object.freeze(limits);
    this.firstOrdinal = options.startOrdinal ?? 0;
    if (!Number.isSafeInteger(this.firstOrdinal) || this.firstOrdinal < 0 || this.firstOrdinal >= PDF_INDEX_LIMITS.records) fail("Invalid starting ordinal.");
    if (options.signal !== undefined && !(options.signal instanceof AbortSignal)) fail("A real abort signal is required.");
    this.signal = options.signal;
  }
  get stats() {
    return {records: this.count, definitions: this.definitions, occurrences: this.occurrences,
      rawRecords: this.rawRecords, pooledRecords: this.pooledRecords,
      cachedTemplates: this.cache.size, cacheBytes: this.cacheBytes, peakCacheBytes: this.peakCacheBytes,
      retainedIdentityBytes: this.identityBytes, closed: this.closed, failed: this.failed};
  }
  protected check() {
    if (this.closed) throw new DrawingDocumentClipPathPoolError("closed", "The clip-pool stream is closed.");
    if (this.signal?.aborted) throw new DrawingDocumentClipPathPoolError("aborted", "The clip-pool stream was canceled.");
  }
  protected retainIdentity(id: string, path = false) {
    const set = path ? this.occurrencePaths : this.identities;
    if (set.has(id)) fail(path ? "Duplicate pooled path occurrence." : "Duplicate original record identifier.");
    // Conservative retained-string/entry charge, separate from dictionary bytes.
    const charge = 2 * id.length + 128;
    if (this.identityBytes + charge > this.limits.identityBytes) capacity("Clip-pool identity tracking exceeds its fixed budget.");
    this.identityBytes += charge; set.add(id);
  }
  protected accept(row: DrawingDocumentIndexRecord) {
    this.acceptCanonical(row.id, row.ordinal, canonical(row));
  }
  /** Shared logical acceptance for full rows and validated template projections. */
  protected acceptCanonical(id: string, ordinal: number, text: string) {
    this.check();
    if (this.count >= this.limits.records) capacity("The clip-pool logical record count exceeds its fixed budget.");
    if (ordinal !== this.firstOrdinal + this.count || ordinal >= PDF_INDEX_LIMITS.records) fail("Native record ordinals are missing, repeated or out of order.");
    this.retainIdentity(id); this.hash.update(text + "\n"); this.count++;
  }
  protected store(digest: string, bytes: Buffer, compiled?: CompiledTemplate): boolean {
    const charge = bytes.length + 256 + 2 * digest.length + (compiled?.charge ?? 0);
    if (this.cache.size >= this.limits.dictionaryEntries || this.cacheBytes + charge > this.limits.cacheBytes) return false;
    this.cache.set(digest, {bytes: Buffer.from(bytes), charge, uses: 0, ...(compiled ? {compiled} : {})}); this.cacheBytes += charge;
    this.peakCacheBytes = Math.max(this.peakCacheBytes, this.cacheBytes); this.definitions++; return true;
  }
  protected release() {this.cache.clear(); this.identities.clear(); this.occurrencePaths.clear(); this.cacheBytes = 0; this.identityBytes = 0;}
  protected abort(error: unknown): never {this.closed = true; this.failed = true; this.release(); throw error;}
  cancel() {this.closed = true; this.failed = true; this.release();}
}

export class DrawingDocumentClipPathPoolEncoder extends State {
  private pending: Clip[] = [];
  private pendingBytes = 0;
  private rawPathId: string | undefined;
  private capturingPreparedPackets = false;
  private capturedTemplateText = new Map<DrawingDocumentClipPathPoolPacket, string>();
  private capturedTemplateBytes = 0;
  private peakCapturedTemplateBytes = 0;
  constructor(options: DrawingDocumentClipPathPoolOptions = {}, private readonly preparation?: DrawingDocumentIndexRecordPreparation) {
    super(options); if (preparation !== undefined) preparationRecords(preparation);
  }
  private clearPending() {this.pending = []; this.pendingBytes = 0;}
  override cancel() {this.clearPending(); this.clearCapturedTemplates(); super.cancel();}
  private clearCapturedTemplates() {this.capturedTemplateText.clear(); this.capturedTemplateBytes = 0;}
  get preparedPacketStats() {
    return {cachedTemplateTexts: this.capturedTemplateText.size, cachedTemplateBytes: this.capturedTemplateBytes,
      peakCachedTemplateBytes: this.peakCapturedTemplateBytes, maximumTemplateBytes: this.limits.pathBytes + 256};
  }
  private capturePackets(action: () => DrawingDocumentClipPathPoolPacket[]): DrawingDocumentPreparedClipPathPoolPacket[] {
    try {
      this.check(); if (!this.preparation) return fail("The encoder has no prepared-packet context.");
      if (this.capturingPreparedPackets) return fail("Prepared packet capture cannot be reentered.");
      this.capturingPreparedPackets = true;
      return action().map(packet => {
        const templateText = this.capturedTemplateText.get(packet);
        // These packets were produced synchronously by this encoder from its
        // issued frozen rows. Public mutable packets never enter this path.
        freezeRecord(packet);
        const prepared = Object.freeze({}) as DrawingDocumentPreparedClipPathPoolPacket;
        packetPreparations.get(this.preparation!)!.set(prepared, Object.freeze({packet,
          ...(templateText === undefined ? {} : {templateText})}));
        return prepared;
      });
    } catch (error) {this.clearPending(); return this.abort(error);}
    finally {this.capturingPreparedPackets = false; this.clearCapturedTemplates();}
  }
  pushPreparedPackets(prepared: DrawingDocumentPreparedIndexRecord): DrawingDocumentPreparedClipPathPoolPacket[] {
    return this.capturePackets(() => this.pushPrepared(prepared));
  }
  finishPreparedPackets(): DrawingDocumentPreparedClipPathPoolPacket[] {
    return this.capturePackets(() => this.finish());
  }
  private flush(raw = false): DrawingDocumentClipPathPoolPacket[] {
    if (!this.pending.length) return [];
    this.check(); const rows = this.pending; this.clearPending();
    const rawPackets = (): DrawingDocumentClipPathPoolPacket[] => {this.rawRecords += rows.length; return rows.map(record => ({type: "record", record}));};
    if (raw) return rawPackets();
    const members = rows.map(template), membersText = canonical(members), bytes = Buffer.from(membersText), digest = sha(bytes), existing = this.cache.get(digest);
    if (bytes.length > this.limits.pathBytes) return rawPackets();
    const packets: DrawingDocumentClipPathPoolPacket[] = [];
    if (existing) {if (!existing.bytes.equals(bytes)) return fail("A template hash collision cannot be encoded.");}
    else {
      if (!this.store(digest, bytes)) return rawPackets();
      const packet: DrawingDocumentClipPathPoolPacket = {type: "clip_template", sha256: digest, members};
      if (this.capturingPreparedPackets) {
        // Exact canonical key order. The member fragment is the very same text
        // whose UTF-8 bytes were hashed above; no geometry is serialized twice.
        const text = '{"members":' + membersText + ',"sha256":' + JSON.stringify(digest) + ',"type":"clip_template"}';
        const size = Buffer.byteLength(text);
        if (this.capturedTemplateText.size || size > this.limits.pathBytes + 256)
          return capacity("Prepared template text exceeds its single bounded path envelope.");
        this.capturedTemplateText.set(packet, text); this.capturedTemplateBytes = size;
        this.peakCapturedTemplateBytes = Math.max(this.peakCapturedTemplateBytes, size);
      }
      packets.push(packet);
    }
    this.retainIdentity(rows[0]!.pathId, true); this.cache.get(digest)!.uses++;
    this.occurrences++; this.pooledRecords += rows.length;
    packets.push({type: "clip_occurrence", sha256: digest, firstOrdinal: rows[0]!.ordinal,
      pathId: rows[0]!.pathId, contextIds: [...rows[0]!.contextIds], recordIds: rows.map(row => row.id)});
    return packets;
  }
  private pushRow(row: DrawingDocumentIndexRecord, text: string, lineBytes: number): DrawingDocumentClipPathPoolPacket[] {
      this.check(); this.acceptCanonical(row.id, row.ordinal, text);
      const packets: DrawingDocumentClipPathPoolPacket[] = [];
      if (row.kind !== "clip") {packets.push(...this.flush()); this.rawPathId = undefined; this.rawRecords++; packets.push({type: "record", record: row}); return packets;}
      const clip = row as Clip, first = this.pending[0];
      if (first && first.pathId === clip.pathId
        && (!same(first.contextIds, clip.contextIds) || clip.segmentIndex !== first.segmentIndex + this.pending.length)) {
        packets.push(...this.flush(true)); this.rawPathId = clip.pathId;
      } else if (first && first.pathId !== clip.pathId) packets.push(...this.flush());
      if (this.rawPathId && this.rawPathId !== clip.pathId) this.rawPathId = undefined;
      if (!this.pending.length && (this.rawPathId === clip.pathId || new Set(clip.contextIds).size !== clip.contextIds.length || this.occurrencePaths.has(clip.pathId))) {
        this.rawPathId = clip.pathId; this.rawRecords++; packets.push({type: "record", record: clip}); return packets;
      }
      const bytes = lineBytes;
      if (this.pending.length + 1 > this.limits.pathRecords || this.pendingBytes + bytes > this.limits.pathBytes) {
        packets.push(...this.flush(true)); this.rawPathId = clip.pathId; this.rawRecords++; packets.push({type: "record", record: clip}); return packets;
      }
      this.pending.push(clip); this.pendingBytes += bytes; return packets;
  }
  push(value: unknown): DrawingDocumentClipPathPoolPacket[] {
    try {
      this.check(); const row = snapshot(value), text = canonical(row);
      return this.pushRow(row, text, Buffer.byteLength(text) + 1);
    } catch (error) {this.clearPending(); return this.abort(error);}
  }
  pushPrepared(prepared: DrawingDocumentPreparedIndexRecord): DrawingDocumentClipPathPoolPacket[] {
    try {
      this.check();
      if (!this.preparation) return fail("The encoder has no prepared-record context.");
      const view = readDrawingDocumentPreparedIndexRecord(this.preparation, prepared);
      return this.pushRow(view.row, view.text, view.lineBytes);
    } catch (error) {this.clearPending(); return this.abort(error);}
  }
  finish(): DrawingDocumentClipPathPoolPacket[] {
    try {
      this.check(); const packets = this.flush();
      packets.push({type: "end", schemaVersion: DRAWING_DOCUMENT_CLIP_PATH_POOL_SCHEMA,
        firstOrdinal: this.firstOrdinal, recordCount: this.count, recordsSha256: this.hash.digest("hex")});
      this.closed = true; this.release(); return packets;
    } catch (error) {this.clearPending(); return this.abort(error);}
  }
}

export class DrawingDocumentClipPathPoolDecoder extends State {
  private ended = false;
  private mode: "full" | DrawingDocumentClipPathPoolProjection | undefined;
  private templateOccurrenceParses = 0;
  private templateValidationRecords = 0;
  get materializationStats() {return {templateOccurrenceParses: this.templateOccurrenceParses, templateValidationRecords: this.templateValidationRecords};}
  private selectMode(mode: "full" | DrawingDocumentClipPathPoolProjection) {
    this.check(); if (this.mode !== undefined && this.mode !== mode) fail("A decoder cannot change its logical materialization mode."); this.mode = mode;
  }
  push(input: unknown): DrawingDocumentIndexRecord[] {
    try {this.selectMode("full"); return this.decode(input);} catch (error) {return this.abort(error);}
  }
  /** Same strict decoder and end seal; null occupies every excluded original
   * ordinal. Context packets are still fully parsed before their row is dropped. */
  pushProjection(input: unknown): DrawingDocumentClipPathPoolProjectionBatch {
    try {this.selectMode(DRAWING_DOCUMENT_CLIP_PATH_POOL_PROJECTION); const batch = projectionBatch(this.firstOrdinal + this.count);
      this.decode(input, batch); return batch.result();} catch (error) {return this.abort(error);}
  }
  private decode(input: unknown, projection?: ReturnType<typeof projectionBatch>): DrawingDocumentIndexRecord[] {
    try {
      this.check();
      let value: unknown = input;
      if (typeof input === "string" || Buffer.isBuffer(input)) {
        const bytes = Buffer.byteLength(input);
        const packetLimit = Math.max(this.limits.pathBytes + PDF_INDEX_LIMITS.lineBytes, PDF_INDEX_LIMITS.lineBytes + 1024);
        if (bytes > packetLimit) capacity("An encoded clip-pool packet exceeds its fixed budget.");
        try {value = JSON.parse(typeof input === "string" ? input : new TextDecoder("utf-8", {fatal: true}).decode(input));}
        catch {return fail("The clip-pool JSON/UTF-8 packet is invalid.");}
      }
      const packet = object(value);
      if (packet.type === "record") {
        keys(packet, ["type", "record"]); const row = snapshot(packet.record); this.accept(row); this.rawRecords++;
        if (projection) {projection.accept(row.kind === "clip" || row.kind === "context" ? null : row, row.bounds, row.kind, canonical(row), true); return [];}
        return [row];
      }
      if (packet.type === "clip_template") {
        keys(packet, ["type", "sha256", "members"]);
        if (typeof packet.sha256 !== "string" || !shaPattern.test(packet.sha256) || this.cache.has(packet.sha256)) fail("Invalid or duplicate template definition.");
        if (!Array.isArray(packet.members) || !packet.members.length || packet.members.length > this.limits.pathRecords) fail("Invalid template member count.");
        let memberBytes = 2; const compiled: CompiledMember[] = [], admittedMembers: string[] = []; let compiledCharge = 128;
        const firstSegment = object(packet.members[0]).segmentIndex;
        if (!Number.isSafeInteger(firstSegment) || Number(firstSegment) < 0) fail("Invalid first template segment index.");
        for (let index = 0; index < packet.members.length; index++) {
          this.check(); const member = object(packet.members[index]);
          if (["id", "ordinal", "pathId", "contextIds"].some(key => Object.hasOwn(member, key))) fail("A template cannot supply occurrence identity.");
          const row = snapshot({...member, id: "pool-template-validation", ordinal: index, pathId: "pool-template-validation", contextIds: []});
          if (row.kind !== "clip" || row.segmentIndex !== Number(firstSegment) + index) fail("A template must preserve a continuous ordered clip path.");
          this.templateValidationRecords++;
          let memberText: string;
          if (projection) {
            // Hash and compiled fragments must bind the same validated snapshot.
            // Public object callers may have accessors; never bind their later
            // values to bytes while compiling an earlier, different value.
            memberText = canonical(template(row as Clip));
            if (memberText !== canonical(member)) fail("A clip template changed while its snapshot was validated.");
            admittedMembers.push(memberText);
            const view = compileMember(row as Clip); compiled.push(view);
            // UTF-16 strings, array entries, bounds and object headers are charged
            // conservatively in addition to the original canonical body Buffer.
            compiledCharge += view.parts.reduce((n, text) => n + 2 * text.length + 64, 0) + 512;
          } else memberText = canonical(member);
          memberBytes += Buffer.byteLength(memberText) + (index ? 1 : 0);
          if (memberBytes > this.limits.pathBytes) capacity("A clip template exceeds its fixed byte budget.");
          if (projection && this.cacheBytes + memberBytes + compiledCharge + 384 > this.limits.cacheBytes)
            capacity("The clip dictionary and validated projection fragments exceed their fixed cache budget.");
        }
        const bytes = Buffer.from(projection ? "[" + admittedMembers.join(",") + "]" : canonical(packet.members));
        if (sha(bytes) !== packet.sha256) fail("The clip template hash changed.");
        if (!this.store(packet.sha256, bytes, projection ? {members: Object.freeze(compiled), charge: compiledCharge} : undefined)) capacity("The clip dictionary exceeds its fixed cache budget.");
        return [];
      }
      if (packet.type === "clip_occurrence") {
        keys(packet, ["type", "sha256", "firstOrdinal", "pathId", "contextIds", "recordIds"]);
        if (typeof packet.sha256 !== "string" || !shaPattern.test(packet.sha256)) fail("Invalid clip template reference.");
        const cached = this.cache.get(packet.sha256); if (!cached) fail("Unknown clip template reference.");
        if (packet.firstOrdinal !== this.firstOrdinal + this.count) fail("Clip occurrence ordinal changed.");
        const pathId = identifier(packet.pathId);
        if (!Array.isArray(packet.contextIds) || packet.contextIds.length > 1000) fail("Invalid clip context bindings.");
        const contextIds = packet.contextIds.map(identifier);
        if (new Set(contextIds).size !== contextIds.length) fail("Duplicate clip context binding.");
        if (!Array.isArray(packet.recordIds) || !packet.recordIds.length || packet.recordIds.length > this.limits.pathRecords) fail("Invalid original record identifiers.");
        const recordIds = packet.recordIds.map(identifier);
        if (projection) {
          const members = cached.compiled?.members; if (!members || members.length !== recordIds.length) fail("Clip reference count changed.");
          this.retainIdentity(pathId, true); let expandedBytes = 0;
          const contextText = canonical(contextIds), pathText = canonical(pathId);
          for (const [index, member] of members.entries()) {
            this.check(); const ordinal = Number(packet.firstOrdinal) + index;
            const text = projectedText(member, {contextIds: contextText, id: canonical(recordIds[index]), ordinal: canonical(ordinal), pathId: pathText});
            const bytes = Buffer.byteLength(text) + 1;
            if (bytes > PDF_INDEX_LIMITS.lineBytes) capacity("A native record exceeds its fixed line budget.");
            expandedBytes += bytes; if (expandedBytes > this.limits.pathBytes) capacity("A clip occurrence exceeds its fixed expanded byte budget.");
            this.acceptCanonical(recordIds[index]!, ordinal, text); projection.accept(null, member.bounds, "clip", text, false);
          }
          cached.uses++; this.occurrences++; this.pooledRecords += members.length; return [];
        }
        this.templateOccurrenceParses++;
        const members = JSON.parse(cached.bytes.toString("utf8")) as DrawingDocumentClipPathTemplate[];
        if (members.length !== recordIds.length) fail("Clip reference count changed.");
        this.retainIdentity(pathId, true);
        const rows: DrawingDocumentIndexRecord[] = []; let expandedBytes = 0;
        for (let index = 0; index < members.length; index++) {
          this.check(); const row = snapshot({...members[index]!, id: recordIds[index], ordinal: Number(packet.firstOrdinal) + index, pathId, contextIds});
          expandedBytes += Buffer.byteLength(canonical(row)) + 1;
          if (expandedBytes > this.limits.pathBytes) capacity("A clip occurrence exceeds its fixed expanded byte budget.");
          this.accept(row); rows.push(row);
        }
        cached.uses++; this.occurrences++; this.pooledRecords += rows.length; return rows;
      }
      if (packet.type === "end") {
        keys(packet, ["type", "schemaVersion", "firstOrdinal", "recordCount", "recordsSha256"]);
        if (packet.schemaVersion !== DRAWING_DOCUMENT_CLIP_PATH_POOL_SCHEMA || packet.firstOrdinal !== this.firstOrdinal
          || packet.recordCount !== this.count || packet.recordsSha256 !== this.hash.digest("hex")) fail("The clip-pool stream is truncated or its logical records changed.");
        if ([...this.cache.values()].some(entry => entry.uses === 0)) fail("A clip dictionary definition was never used.");
        this.ended = true; this.closed = true; this.release(); return [];
      }
      return fail("Unknown clip-pool packet type.");
    } catch (error) {return this.abort(error);}
  }
  finish(expectedRecords?: number): void {
    if (!this.ended || this.failed || expectedRecords !== undefined && expectedRecords !== this.count) {
      this.closed = true; this.failed = true; this.release(); fail("The clip-pool stream has no verified matching end record.");
    }
  }
}
