import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {DrawingDocumentClipPathPoolEncoder as Encoder, DrawingDocumentClipPathPoolDecoder as Decoder,
  DrawingDocumentClipPathPoolError, serializeDrawingDocumentClipPathPoolPacket as serialize,
  serializeDrawingDocumentClipPathPoolRecord as serializeRecord,
  type DrawingDocumentClipPathPoolPacket as Packet} from "../src/clip_path_pool.js";
import type {DrawingDocumentIndexRecord, DrawingDocumentVectorRecord} from "../src/index_types.js";

const id = (kind: string, seed: string | number) => `pdf-${kind}:${createHash("sha256").update(String(seed)).digest("hex")}`;
function clip(ordinal: number, path: string, segmentIndex: number, context = path): DrawingDocumentVectorRecord {
  return {id: id("clip", ordinal), ordinal, kind: "clip", pathId: id("clip-path", path), segmentIndex,
    contextIds: [id("context", context)], bounds: [segmentIndex, 1, segmentIndex + 1, 2],
    shape: "line", points: [[segmentIndex, 1], [segmentIndex + 1, 2]], layer: "裁剪",
    clipLevel: 0, nativeSequence: -1, quantityEligible: false, scissor: [0, 0, 100, 100],
    style: {type: "clip", stroke: null, fill: null, width: 0, strokeOpacity: 1, fillOpacity: 1,
      dash: "[] 0", lineCap: [0, 0, 0], lineJoin: 0, closePath: false, evenOdd: false}};
}
const context = (ordinal: number, seed: string): DrawingDocumentIndexRecord => ({kind: "context", id: id("context", seed),
  ordinal, contextIds: [], bounds: [0, 0, 100, 100], layer: "", clipLevel: 0, nativeSequence: -1,
  contextType: "clip", quantityEligible: false});
function encode(rows: DrawingDocumentIndexRecord[], options: ConstructorParameters<typeof Encoder>[0] = {}) {
  const encoder = new Encoder(options), packets = rows.flatMap(row => encoder.push(row)); packets.push(...encoder.finish());
  return {packets, stats: encoder.stats};
}
function decode(packets: Packet[], options: ConstructorParameters<typeof Decoder>[0] = {}) {
  const decoder = new Decoder(options), rows = packets.flatMap(packet => decoder.push(serialize(packet)));
  decoder.finish(rows.length); return {rows, stats: decoder.stats};
}
const copy = <T>(value: T): T => structuredClone(value);
const defs = (packets: Packet[]) => packets.filter(packet => packet.type === "clip_template");
function rejectPackets(packets: Packet[], pattern: RegExp, options: ConstructorParameters<typeof Decoder>[0] = {}) {
  const decoder = new Decoder(options);
  assert.throws(() => {for (const packet of packets) decoder.push(serialize(packet)); decoder.finish();}, pattern);
  assert.equal(decoder.stats.failed, true); assert.equal(decoder.stats.cacheBytes, 0); assert.equal(decoder.stats.retainedIdentityBytes, 0);
}

test("different clip contexts share one ordered template while every original record remains deepEqual", () => {
  const rows = [context(0, "a"), clip(1, "a", 0), clip(2, "a", 1), context(3, "b"), clip(4, "b", 0), clip(5, "b", 1)];
  const before = copy(rows), encoded = encode(rows), decoded = decode(encoded.packets);
  assert.deepEqual(decoded.rows, before); assert.deepEqual(rows, before);
  assert.equal(defs(encoded.packets).length, 1); assert.equal(encoded.stats.occurrences, 2);
  assert.equal(encoded.stats.pooledRecords, 4); assert.equal(decoded.stats.records, 6);
  assert(encoded.stats.peakCacheBytes > 0); assert.equal(encoded.stats.cacheBytes, 0);
  const body = defs(encoded.packets)[0]!.members[0]!;
  for (const key of ["id", "ordinal", "pathId", "contextIds"]) assert.equal(Object.hasOwn(body, key), false);
  assert.deepEqual(body.style, (rows[1] as DrawingDocumentVectorRecord).style);
});

test("nonclip records pass unchanged, including Unicode, Float64 and negative zero through persisted JSON", () => {
  const row: DrawingDocumentIndexRecord = {kind: "text", id: id("text", 0), ordinal: 0, bounds: [-0, 0, 9.123456789012345, 9],
    contextIds: [], layer: "", nativeSequence: -1, clipLevel: -1, quantityEligible: false,
    text: "Ａ e\u0301\n𠮷", font: "F", fontSize: 1, flags: 0, color: 0, origin: [-0, 1], direction: [1, 0],
    writingMode: 0, blockNumber: 0, lineNumber: 0, spanNumber: 0, partNumber: 0};
  const encoded = encode([row]); assert.equal(encoded.packets[0]!.type, "record");
  const actual = decode(encoded.packets).rows; assert.deepEqual(actual, [row]); assert(Object.is(actual[0]!.bounds[0], -0));
  assert.deepEqual(JSON.parse(serializeRecord(row)), row);
});

for (const [name, change] of [
  ["style width", (row: DrawingDocumentVectorRecord) => {row.style.width = 0.25;}],
  ["fill rule", (row: DrawingDocumentVectorRecord) => {row.style.evenOdd = true;}],
  ["scissor", (row: DrawingDocumentVectorRecord) => {row.scissor = [1, 0, 100, 100];}],
  ["layer", (row: DrawingDocumentVectorRecord) => {row.layer = "other";}],
  ["native sequence", (row: DrawingDocumentVectorRecord) => {row.nativeSequence = 4;}],
  ["clip level", (row: DrawingDocumentVectorRecord) => {row.clipLevel = 3;}],
] as const) test(`${name} is semantic content and cannot incorrectly share a template`, () => {
  const a = clip(0, "a", 0), b = clip(1, "b", 0); change(b);
  const encoded = encode([a, b]); assert.equal(defs(encoded.packets).length, 2);
  assert.deepEqual(decode(encoded.packets).rows, [a, b]);
});

test("rectangle orientation and member order participate in template identity", () => {
  const a = clip(0, "a", 0), b = clip(1, "b", 0);
  for (const row of [a, b]) {row.shape = "rectangle"; row.points = [[0, 0], [1, 0], [1, 1], [0, 1]];}
  a.rectangleOrientation = 1; b.rectangleOrientation = -1;
  assert.equal(defs(encode([a, b]).packets).length, 2);
  const rows = [clip(0, "a", 0), clip(1, "a", 1), clip(2, "b", 0), clip(3, "b", 1)];
  [rows[2]!.points, rows[3]!.points] = [copy(rows[1]!.points), copy(rows[0]!.points)];
  const encoded = encode(rows); assert.equal(defs(encoded.packets).length, 2); assert.deepEqual(decode(encoded.packets).rows, rows);
});

test("negative zero differs from positive zero in both template hash and restored values", () => {
  const a = clip(0, "a", 0), b = clip(1, "b", 0); a.points[0]![0] = -0;
  const encoded = encode([a, b]); assert.equal(defs(encoded.packets).length, 2);
  assert.deepEqual(decode(encoded.packets).rows, [a, b]);
});

test("independent paged slices accept nonzero source ordinal and continuous nonzero segment indices", () => {
  const rows = [clip(2500, "a", 256), clip(2501, "a", 257)], options = {startOrdinal: 2500, pathRecords: 256, pathBytes: 256 * 1024};
  const encoded = encode(rows, options); assert.equal(defs(encoded.packets).length, 1);
  assert.deepEqual(decode(encoded.packets, options).rows, rows);
  rejectPackets(encoded.packets, /ordinal/u);
});

test("path row/byte budgets fall back without truncating, and later paths can still be pooled", () => {
  const rows = [clip(0, "a", 0), clip(1, "a", 1), clip(2, "a", 2), clip(3, "b", 0)];
  for (const options of [{pathRecords: 1}, {pathBytes: 128}, {cacheBytes: 0}, {dictionaryEntries: 0}]) {
    const encoded = encode(rows, options); assert(encoded.stats.rawRecords >= 3);
    assert.deepEqual(decode(encoded.packets, options).rows, rows);
  }
  const fallback = encode(rows, {pathRecords: 1}); assert.equal(fallback.stats.pooledRecords, 1);
});

test("a near-line-limit raw fallback remains lossless when the path pooling byte budget is one", () => {
  const row = clip(0, "a", 0), target = 32760; row.contextIds = [];
  while (Buffer.byteLength(serializeRecord(row)) < target) {
    const remaining = target - Buffer.byteLength(serializeRecord(row)), overhead = row.contextIds.length ? 3 : 2;
    assert(remaining > overhead); row.contextIds.push("c".repeat(Math.min(256, remaining - overhead)));
  }
  assert.equal(Buffer.byteLength(serializeRecord(row)), target);
  const options = {pathBytes: 1}, encoded = encode([row], options);
  assert.equal(encoded.stats.rawRecords, 1); assert(Buffer.byteLength(serialize(encoded.packets[0]!)) > 32769);
  assert.deepEqual(decode(encoded.packets, options).rows, [row]);
});

test("a full dictionary preserves existing references and passes new templates through unchanged", () => {
  const rows = [clip(0, "a", 0), clip(1, "b", 0), clip(2, "c", 0)]; rows[1]!.style.width = 1;
  const encoded = encode(rows, {dictionaryEntries: 1}); assert.equal(defs(encoded.packets).length, 1);
  assert.equal(encoded.stats.rawRecords, 1); assert.equal(encoded.stats.occurrences, 2);
  assert.deepEqual(decode(encoded.packets, {dictionaryEntries: 1}).rows, rows);
});

test("inconsistent same-path context, segment continuity or repeated context binding uses raw lossless fallback", () => {
  for (const change of [(row: DrawingDocumentVectorRecord) => {row.contextIds = ["other"];},
    (row: DrawingDocumentVectorRecord) => {row.segmentIndex = 3;}]) {
    const rows = [clip(0, "a", 0), clip(1, "a", 1)]; change(rows[1]!);
    const encoded = encode(rows); assert.equal(defs(encoded.packets).length, 0); assert.deepEqual(decode(encoded.packets).rows, rows);
  }
  const row = clip(0, "a", 0); row.contextIds.push(row.contextIds[0]!);
  const encoded = encode([row]); assert.equal(encoded.stats.rawRecords, 1); assert.deepEqual(decode(encoded.packets).rows, [row]);
});

test("encoder snapshots held input and decoder snapshots admitted template definitions", () => {
  const row = clip(0, "a", 0), expected = copy(row), encoder = new Encoder(); assert.deepEqual(encoder.push(row), []);
  row.points[0]![0] = 99; row.style.width = 5;
  const packets = encoder.finish(), decoder = new Decoder(), actual: DrawingDocumentIndexRecord[] = [];
  const definition = packets[0]!; actual.push(...decoder.push(definition));
  assert.equal(definition.type, "clip_template"); if (definition.type === "clip_template") definition.members[0]!.style.width = 20;
  for (const packet of packets.slice(1)) actual.push(...decoder.push(packet)); decoder.finish(1);
  assert.deepEqual(actual, [expected]);
});

test("damaged template, unknown reference, duplicate definition and occurrence identity are rejected", () => {
  const packets = encode([clip(0, "a", 0), clip(1, "b", 0)]).packets;
  const damaged = copy(packets); const definition = damaged.find(packet => packet.type === "clip_template")!;
  assert.equal(definition.type, "clip_template"); if (definition.type === "clip_template") definition.members[0]!.points[0]![0] = 8;
  rejectPackets(damaged, /hash/u);
  const unknown = copy(packets); const occurrence = unknown.find(packet => packet.type === "clip_occurrence")!;
  assert.equal(occurrence.type, "clip_occurrence"); if (occurrence.type === "clip_occurrence") occurrence.sha256 = "f".repeat(64);
  rejectPackets(unknown, /Unknown/u);
  rejectPackets([packets[0]!, packets[0]!, ...packets.slice(1)], /duplicate/u);
  const sameId = copy(packets); const occurrences = sameId.filter(packet => packet.type === "clip_occurrence");
  occurrences[1]!.recordIds = [...occurrences[0]!.recordIds]; rejectPackets(sameId, /Duplicate original/u);
  const samePath = copy(packets).filter(packet => packet.type === "clip_occurrence");
  samePath[1]!.pathId = samePath[0]!.pathId;
  rejectPackets([packets[0]!, ...samePath, packets.at(-1)!], /Duplicate pooled path/u);
});

test("unknown fields, nonfinite values and occurrence/ordinal/count corruption cannot be silently accepted", () => {
  const packets = encode([clip(0, "a", 0), clip(1, "a", 1)]).packets;
  const decoder = new Decoder(); assert.throws(() => decoder.push({...packets[0]!, extra: true}), /unknown/u);
  const ordinal = copy(packets); const occurrence = ordinal.find(packet => packet.type === "clip_occurrence")!;
  if (occurrence.type === "clip_occurrence") occurrence.firstOrdinal = 2;
  rejectPackets(ordinal, /ordinal/u);
  const count = copy(packets); const altered = count.find(packet => packet.type === "clip_occurrence")!;
  if (altered.type === "clip_occurrence") altered.recordIds.pop();
  rejectPackets(count, /count/u);
  assert.throws(() => new Encoder().push({...clip(0, "a", 0), extra: true}), /unsupported/u);
  const nonfinite = clip(0, "a", 0); nonfinite.points[0]![0] = Number.NaN;
  assert.throws(() => new Encoder().push(nonfinite), /unsupported/u);
});

test("a missing end, changed end digest or expected logical count cannot claim stream completion", () => {
  const packets = encode([clip(0, "a", 0)]).packets;
  rejectPackets(packets.slice(0, -1), /end/u);
  const changed = copy(packets); const end = changed.at(-1)!; if (end.type === "end") end.recordsSha256 = "0".repeat(64);
  rejectPackets(changed, /logical records/u);
  const decoder = new Decoder(); for (const packet of packets) decoder.push(packet);
  assert.throws(() => decoder.finish(2), /end/u);
});

test("decoder enforces dictionary, expanded path, record count and identity retention limits", () => {
  const packets = encode([clip(0, "a", 0), clip(1, "a", 1)]).packets;
  rejectPackets(packets, /cache budget/u, {cacheBytes: 1});
  rejectPackets(packets, /member count/u, {pathRecords: 1});
  rejectPackets(packets, /identity tracking/u, {identityBytes: 1});
  rejectPackets(packets, /logical record count/u, {records: 1});
  const decoder = new Decoder({pathBytes: 4096});
  assert.throws(() => decoder.push(" ".repeat(4096 + 32769)), /encoded.*budget/u);
  assert.equal(decoder.stats.failed, true);
});

test("abort/cancel discards pending work and releases dictionaries without producing a valid end", () => {
  const controller = new AbortController(), encoder = new Encoder({signal: controller.signal}); encoder.push(clip(0, "a", 0));
  controller.abort(); assert.throws(() => encoder.finish(), error => error instanceof DrawingDocumentClipPathPoolError && error.code === "aborted");
  assert.equal(encoder.stats.cacheBytes, 0); assert.equal(encoder.stats.retainedIdentityBytes, 0);
  const packets = encode([clip(0, "a", 0)]).packets, decoder = new Decoder(); decoder.push(packets[0]); decoder.cancel();
  assert.throws(() => decoder.push(packets[1]), /closed/u); assert.throws(() => decoder.finish(), /end/u);
  assert.equal(decoder.stats.cacheBytes, 0); assert.equal(decoder.stats.retainedIdentityBytes, 0);
});

test("global duplicate IDs/gapped ordinals and unknown or increased options fail explicitly", () => {
  const encoder = new Encoder(); encoder.push(clip(0, "a", 0)); const duplicate = clip(1, "a", 1); duplicate.id = id("clip", 0);
  assert.throws(() => encoder.push(duplicate), /Duplicate original/u); assert.equal(encoder.stats.failed, true);
  assert.throws(() => new Encoder().push(clip(1, "a", 0)), /ordinals/u);
  assert.throws(() => new Encoder({cacheBytes: 33 * 1024 * 1024}), /reduce/u);
  assert.throws(() => new Encoder({unexpected: true} as never), /Unknown/u);
});
