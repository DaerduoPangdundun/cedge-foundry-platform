import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {gzipSync} from "node:zlib";
import {setImmediate as nextTurn} from "node:timers/promises";
import type {DrawingDocumentBlobStore} from "../src/blob_store.js";
import type {DrawingDocumentCanonicalFrame, DrawingDocumentIndexHeader, DrawingDocumentIndexManifest,
  DrawingDocumentIndexRecord, DrawingDocumentIndexSummary, DrawingDocumentVectorRecord} from "../src/index_types.js";
import {pdfIndexFrame} from "../src/index_storage.js";
import {serializeDrawingDocumentClipPathPoolRecord as serialize} from "../src/clip_path_pool.js";
import {createDrawingDocumentClipPoolStorageWriter as writer, type DrawingDocumentClipPoolPayload as Payload,
  type DrawingDocumentClipPoolStorageManifest as InnerManifest} from "../src/clip_pool_storage.js";
import type {DrawingDocumentPooledIndexManifest as OuterManifest} from "../src/pooled_index.js";
import {readDrawingDocumentStoredIndexManifest as readManifest, readDrawingDocumentStoredIndexChunk as readChunk,
  closeDrawingDocumentStoredIndex as closeSnapshot} from "../src/stored_index.js";

const sha = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const SOURCE = sha("synthetic metadata only; no PDF source is read"), PROFILE = "synthetic-stored-index-reader-profile";
const FRAME: DrawingDocumentCanonicalFrame = {coordinateSystem: "page-points-y-up", pageNumber: 1,
  width: 100, height: 80, rotation: 0, cropBox: [0, 0, 100, 80]};
const binding = {sourceSha256: SOURCE, pageNumber: 1, parserProfile: PROFILE, pageFingerprint: pdfIndexFrame(SOURCE, FRAME).pageFingerprint};
function header(): DrawingDocumentIndexHeader {return {type: "header", schemaVersion: "drawing-document-index.v1",
  sourceSha256: SOURCE, pageNumber: 1, pageCount: 1, parserProfile: PROFILE, parserVersion: "1.27.2.3",
  coordinateFrame: structuredClone(FRAME), metadata: {synthetic: true}};}
function context(ordinal: number, id: string): DrawingDocumentIndexRecord {return {kind: "context", id, ordinal,
  bounds: [0, 0, 100, 80], layer: "", nativeSequence: -1, clipLevel: 0, contextIds: [], quantityEligible: false, contextType: "clip"};}
function clip(ordinal: number, segment: number, pathId: string, contextId: string): DrawingDocumentVectorRecord {
  return {kind: "clip", id: `clip-${ordinal}`, ordinal, bounds: [segment, 0, segment + 1, 1], layer: "层",
    nativeSequence: -1, clipLevel: 0, contextIds: [contextId], quantityEligible: false,
    pathId, segmentIndex: segment, shape: "line", points: [[segment, -0], [segment + 1, 1]], scissor: [0, 0, 100, 80],
    style: {type: "clip", stroke: null, fill: null, width: 0, strokeOpacity: 1, fillOpacity: 1,
      dash: "[] 0", lineCap: [0], lineJoin: 0, closePath: false, evenOdd: true}};
}
function text(ordinal: number): DrawingDocumentIndexRecord {return {kind: "text", id: `text-${ordinal}`, ordinal,
  bounds: [1, 1, 20, 10], layer: "", nativeSequence: -1, clipLevel: -1, contextIds: [], quantityEligible: false,
  text: "PROJECT 工程項目", font: "Synthetic", fontSize: 8, flags: 0, color: 0, origin: [1, 1], direction: [1, 0],
  writingMode: 0, blockNumber: 0, lineNumber: ordinal, spanNumber: 0, partNumber: 0};}
function rows(): DrawingDocumentIndexRecord[] {return [context(0, "ctx-a"), clip(1, 0, "path-a", "ctx-a"), clip(2, 1, "path-a", "ctx-a"), text(3),
  context(4, "ctx-b"), clip(5, 0, "path-b", "ctx-b"), clip(6, 1, "path-b", "ctx-b"), text(7)];}
function summary(records: DrawingDocumentIndexRecord[]): DrawingDocumentIndexSummary {return {type: "summary", recordCount: records.length,
  pathCount: new Set(records.flatMap(row => row.kind === "vector" ? [row.pathId] : [])).size,
  segmentCount: records.filter(row => row.kind === "vector").length, clipCount: records.filter(row => row.kind === "clip").length,
  contextCount: records.filter(row => row.kind === "context").length, imageCount: records.filter(row => row.kind === "image").length,
  textCount: records.filter(row => row.kind === "text").length,
  textCharacters: records.reduce((n, row) => n + (row.kind === "text" ? [...row.text].length : 0), 0),
  unsupportedItemCount: 0, complete: true, geometryComplete: true, textComplete: true, clippingComplete: true,
  coverageScope: "synthetic immutable native records, no PDF execution", fallbackReasons: []};}
function memory(owner = "owner-a") {
  const blobs = new Map<string, Buffer>(), reads: string[] = []; let readers = 0;
  const hooks: {read?: (ref: string) => Promise<void>} = {};
  const store: DrawingDocumentBlobStore = {
    async write(input) {const bytes = Buffer.from(input.content), seal = sha(bytes), blobRef = `local://platform-blobs/${owner}/${input.collection}/${seal}`;
      blobs.set(blobRef, bytes); return {blobRef, sha256: seal, sizeBytes: bytes.length};},
    async *stream(ref) {reads.push(ref); readers++; try {await hooks.read?.(ref);
      if (!ref.startsWith(`local://platform-blobs/${owner}/`) || !blobs.has(ref)) throw new Error("Owner denied or blob missing");
      yield Buffer.from(blobs.get(ref)!);
    } finally {readers--;}}
  };
  async function put<T extends "application/json" | "application/gzip">(bytes: Buffer, mediaType: T, collection = "tool-result-artifacts"): Promise<Payload & {mediaType: T}> {
    return {kind: "tool_result_artifact", ...await store.write({collection, content: bytes, mediaType, fileName: "synthetic", metadata: {synthetic: true}}), mediaType};
  }
  return {store, blobs, reads, hooks, put, get readers() {return readers;}};
}
type Memory = ReturnType<typeof memory>;
async function classic(h: Memory, withDirectory = false) {
  const records = rows(), raw = Buffer.from(records.map(serialize).join("\n") + "\n"), chunk = await h.put(gzipSync(raw), "application/gzip", "pdf-index");
  const manifest: DrawingDocumentIndexManifest = {schemaVersion: "drawing-document-index.v1", header: header(), coordinateFrame: pdfIndexFrame(SOURCE, FRAME),
    summary: summary(records), chunks: [{ordinal: 0, firstRecord: 0, recordCount: records.length, bounds: [0, 0, 100, 80],
      kinds: ["context", "clip", "text"], encoding: "gzip", decodedBytes: raw.length, decodedSha256: sha(raw), payload: chunk}], quantityEligible: false};
  if (withDirectory) {
    // The router must retain this old opaque descriptor, without reading or
    // granting its P2 producer. Directory-content qualification is a separate API.
    const directory = await h.put(Buffer.from('{"syntheticDescriptorPreservationOnly":true}'), "application/json", "pdf-text-directory");
    manifest.nativeTextDirectory = {schemaVersion: "drawing-document-native-text-directory.v1",
      producerProfile: "native-text-directory-producer.v1:complete-line-bookends-exact-footer", qualificationReceiptSha256: sha("synthetic old receipt"),
      payload: directory, recordCount: records.length, textRecordCount: manifest.summary.textCount,
      textCharacters: manifest.summary.textCharacters, lineCount: 2};
  }
  const payload = await h.put(Buffer.from(JSON.stringify(manifest)), "application/json"); return {manifest, payload, records};
}
async function pooled(h: Memory) {
  const records = rows(), w = writer({blobStore: h.store, binding}); for (const row of records) await w.push(row);
  const inner = await w.finish();
  // Independent outer-container assembly deliberately avoids the native builder.
  const outer: OuterManifest = {schemaVersion: "drawing-document-index.v2", header: header(), coordinateFrame: pdfIndexFrame(SOURCE, FRAME),
    summary: summary(records), storage: {schemaVersion: "drawing-document-clip-pool-storage.v2", payload: inner.payload,
      recordCount: inner.manifest.recordCount, expandedBytes: inner.manifest.expandedBytes,
      logicalRecordsSha256: inner.manifest.logicalRecordsSha256, chunkCount: inner.manifest.chunks.length}, quantityEligible: false};
  const payload = await h.put(Buffer.from(JSON.stringify(outer)), "application/json"); return {records, inner, outer, payload};
}
async function rewrap(h: Memory, outer: OuterManifest, inner?: InnerManifest) {
  const copy = structuredClone(outer); if (inner) copy.storage.payload = await h.put(Buffer.from(JSON.stringify(inner)), "application/json");
  return h.put(Buffer.from(JSON.stringify(copy)), "application/json");
}
function deferred() {let resolve!: () => void; const promise = new Promise<void>(r => {resolve = r;}); return {promise, resolve};}

test("legacy v1 preserves its original chunk directory, records and optional opaque P2 descriptor without migration", async () => {
  for (const withDirectory of [false, true]) {
    const h = memory(), original = await classic(h, withDirectory), snapshot = await readManifest(h.store, original.payload, SOURCE, 1);
    assert.equal(snapshot.storageKind, "legacy-v1"); assert.deepEqual(snapshot.manifest, original.manifest); assert.equal(snapshot.pooledStorage, undefined);
    assert.equal(snapshot.manifestReadBytes, original.payload.sizeBytes); assert.deepEqual(h.reads, [original.payload.blobRef]);
    assert.deepEqual(snapshot.chunks.map(c => [c.ordinal, c.firstRecord, c.recordCount, c.decodedBytes]), [[0, 0, original.records.length, original.manifest.chunks[0]!.decodedBytes]]);
    assert.equal(snapshot.ownedPayloads.length, withDirectory ? 3 : 2);
    if (withDirectory) assert.deepEqual(snapshot.ownedPayloads.at(-1), original.manifest.nativeTextDirectory!.payload);
    h.reads.length = 0; const result = await readChunk(h.store, snapshot, 0);
    assert.deepEqual(result.records, original.records); assert.deepEqual(h.reads, [original.manifest.chunks[0]!.payload.blobRef]);
    assert.deepEqual(result.usage, {expandedRecords: original.records.length, expandedBytes: original.manifest.chunks[0]!.decodedBytes,
      encodedBytes: original.manifest.chunks[0]!.decodedBytes, compressedBytes: original.manifest.chunks[0]!.payload.sizeBytes,
      poolBytes: 0, occurrenceBytes: original.manifest.chunks[0]!.decodedBytes, manifestBytes: 0});
    assert.equal(h.readers, 0); await closeSnapshot(snapshot);
  }
});

test("v2 routes real pooled-writer bytes through a separately sealed outer container and cold reads exact logical rows", async () => {
  const h = memory(), original = await pooled(h), snapshot = await readManifest(h.store, original.payload, SOURCE, 1);
  assert.equal(snapshot.storageKind, "clip-pool-v2"); assert.deepEqual(snapshot.header, header()); assert.deepEqual(snapshot.summary, summary(original.records));
  assert.deepEqual(snapshot.manifest, original.outer); assert.deepEqual(snapshot.pooledStorage, original.inner.manifest);
  assert.equal(snapshot.manifestReadBytes, original.payload.sizeBytes * 2 + original.inner.payload.sizeBytes);
  assert.deepEqual(h.reads, [original.payload.blobRef, original.payload.blobRef, original.inner.payload.blobRef]);
  const restored: DrawingDocumentIndexRecord[] = [];
  for (const chunk of snapshot.chunks) restored.push(...(await readChunk(h.store, snapshot, chunk.ordinal)).records);
  assert.deepEqual(restored, original.records); assert(Object.is((restored[1] as DrawingDocumentVectorRecord).points[0]![1], -0));
  assert.equal(h.reads.filter(ref => ref === original.inner.payload.blobRef).length, 1,
    "the independently sealed inner directory is opened once for this request, not once per chunk");
  const target = original.inner.manifest.chunks.filter(c => c.kinds.includes("clip")).at(-1)!; h.reads.length = 0;
  const result = await readChunk(h.store, snapshot, target.ordinal);
  assert.deepEqual(result.records, original.records.slice(target.firstOrdinal, target.firstOrdinal + target.recordCount));
  assert.deepEqual(h.reads, [target.payload.blobRef,
    ...target.bodyRefs.map(id => original.inner.manifest.bodyPages.find(page => page.id === id)!.payload.blobRef)]);
  assert.equal(result.usage.expandedBytes, target.expandedBytes);
  assert.equal(snapshot.chunks[target.ordinal]!.decodedBytes, target.expandedBytes);
  assert.equal(result.usage.encodedBytes, result.usage.occurrenceBytes + result.usage.poolBytes);
  assert.equal(result.usage.manifestBytes, 0);
  assert("documentComplete" in result.usage); assert.equal(result.usage.documentComplete, false); assert.equal(h.readers, 0);
  await closeSnapshot(snapshot);
});

test("outer source/page/frame/profile and inner hash/bytes/count cannot be relabeled coherently", async () => {
  const h = memory(), original = await pooled(h);
  for (const mutate of [(m: OuterManifest) => {m.header.sourceSha256 = sha("wrong source");},
    (m: OuterManifest) => {m.header.pageNumber = 2;}, (m: OuterManifest) => {m.coordinateFrame.width++;},
    (m: OuterManifest) => {m.header.parserProfile = "different profile";},
    (m: OuterManifest) => {m.storage.expandedBytes++;}, (m: OuterManifest) => {m.storage.recordCount++; m.summary.recordCount++;},
    (m: OuterManifest) => {m.storage.chunkCount++;}, (m: OuterManifest) => {m.storage.logicalRecordsSha256 = sha("wrong stream");},
    (m: OuterManifest) => {m.storage.payload.sizeBytes++;}]) {
    const changed = structuredClone(original.outer); mutate(changed);
    await assert.rejects(readManifest(h.store, await rewrap(h, changed), SOURCE, 1)); assert.equal(h.readers, 0);
  }
  const inner = structuredClone(original.inner.manifest); inner.binding.parserProfile = "wrong inner profile";
  await assert.rejects(readManifest(h.store, await rewrap(h, original.outer, inner), SOURCE, 1), /source\/profile\/frame/u);
  const altered = await rewrap(h, original.outer); h.blobs.set(altered.blobRef, Buffer.from("changed root bytes"));
  await assert.rejects(readManifest(h.store, altered, SOURCE, 1), /seal|declared/u);
});

test("foreign inner or dictionary owners and changed body bytes never borrow a warmed decoder", async () => {
  const a = memory("owner-a"), b = memory("owner-b"), original = await pooled(a), foreign = await pooled(b);
  const snapshot = await readManifest(a.store, original.payload, SOURCE, 1), target = snapshot.chunks.find(c => c.kinds.includes("clip"))!;
  await readChunk(a.store, snapshot, target.ordinal);
  const mixedOuter = structuredClone(original.outer); mixedOuter.storage.payload = foreign.inner.payload;
  await assert.rejects(readManifest(a.store, await rewrap(a, mixedOuter), SOURCE, 1), /another owner/u);
  const mixedInner = structuredClone(original.inner.manifest); mixedInner.bodyPages[0]!.payload = foreign.inner.manifest.bodyPages[0]!.payload;
  await assert.rejects(readManifest(a.store, await rewrap(a, original.outer, mixedInner), SOURCE, 1), /another owner/u);
  const body = original.inner.manifest.bodyPages[0]!; a.blobs.set(body.payload.blobRef, Buffer.from("bad dictionary"));
  await assert.rejects(readChunk(a.store, snapshot, target.ordinal), /seal|declared/u); assert.equal(a.readers, 0);
  await assert.rejects(readManifest(a.store, foreign.payload, SOURCE, 1), /Owner denied/u);
  await closeSnapshot(snapshot);
});

test("caller payload and expected snapshot mutations across awaits cannot mix either storage format", async () => {
  for (const mode of ["v1", "v2"] as const) {
    const h = memory(), original = mode === "v1" ? await classic(h) : await pooled(h), gate = deferred(), entered = deferred();
    const offered = structuredClone(original.payload); let held = false;
    h.hooks.read = async () => {if (!held) {held = true; entered.resolve(); await gate.promise;}};
    const loading = readManifest(h.store, offered, SOURCE, 1); await entered.promise;
    offered.blobRef = "local://platform-blobs/foreign/tool-result-artifacts/" + "a".repeat(64); offered.sha256 = "a".repeat(64); offered.sizeBytes = 1;
    gate.resolve(); const snapshot = await loading; assert.equal(snapshot.header.sourceSha256, SOURCE); assert.equal(snapshot.payload.blobRef, original.payload.blobRef);
    h.hooks.read = undefined; const target = snapshot.chunks.find(c => c.kinds.includes("clip"))!, before = structuredClone(target);
    const nextGate = deferred(), nextEntered = deferred(); held = false;
    h.hooks.read = async () => {if (!held) {held = true; nextEntered.resolve(); await nextGate.promise;}};
    const reading = readChunk(h.store, snapshot, target.ordinal); await nextEntered.promise;
    snapshot.header.sourceSha256 = sha("late source"); snapshot.header.parserProfile = "late profile";
    snapshot.chunks[target.ordinal]!.recordCount = 999; snapshot.chunks[target.ordinal]!.decodedBytes = 1;
    if (snapshot.manifest.schemaVersion === "drawing-document-index.v1") snapshot.manifest.chunks[target.ordinal]!.payload.sha256 = "e".repeat(64);
    else {snapshot.manifest.storage.payload.sha256 = "e".repeat(64); snapshot.manifest.storage.payload.blobRef = offered.blobRef;}
    nextGate.resolve(); const result = await reading;
    assert.deepEqual(result.records, original.records.slice(before.firstRecord, before.firstRecord + before.recordCount));
    assert.equal(result.usage.expandedRecords, before.recordCount); assert.equal(result.usage.expandedBytes, before.decodedBytes); assert.equal(h.readers, 0);
    await closeSnapshot(snapshot);
  }
});

test("cancellation drains the owned iterator, unsupported schemas and bad ordinals do not return a prefix", async () => {
  const h = memory(), original = await pooled(h), snapshot = await readManifest(h.store, original.payload, SOURCE, 1), controller = new AbortController();
  const target = snapshot.chunks.find(c => c.kinds.includes("clip"))!; let once = false;
  h.hooks.read = async () => {if (!once) {once = true; controller.abort();}};
  await assert.rejects(readChunk(h.store, snapshot, target.ordinal, controller.signal)); assert.equal(h.readers, 0);
  h.hooks.read = undefined; h.reads.length = 0;
  await assert.rejects(readChunk(h.store, snapshot, snapshot.chunks.length), /ordinal/u); assert.deepEqual(h.reads, []);
  const unknown = {...original.outer, schemaVersion: "drawing-document-index.v3"};
  await assert.rejects(readManifest(h.store, await h.put(Buffer.from(JSON.stringify(unknown)), "application/json"), SOURCE, 1), /Unsupported/u);
  await closeSnapshot(snapshot);
});

test("a v2 snapshot cannot be reused by another store object or copied into a different request", async () => {
  const a = memory("owner-a"), b = memory("owner-b"), original = await pooled(a);
  const snapshot = await readManifest(a.store, original.payload, SOURCE, 1);
  const target = snapshot.chunks.find(c => c.kinds.includes("clip"))!, before = a.reads.length;
  try {
    // Even wrappers around the same callbacks do not inherit the request's
    // owner lease. Reopening the sealed directory is required for a new port.
    const wrapped: DrawingDocumentBlobStore = {...a.store};
    for (const store of [b.store, wrapped]) await assert.rejects(readChunk(store, snapshot, target.ordinal), /authorized owner request/u);
    await assert.rejects(readChunk(a.store, structuredClone(snapshot), target.ordinal), /authorized owner request/u);
    assert.equal(a.reads.length, before); assert.deepEqual(b.reads, []);
    const valid = await readChunk(a.store, snapshot, target.ordinal);
    assert.deepEqual(valid.records, original.records.slice(target.firstRecord, target.firstRecord + target.recordCount));
    assert.equal(valid.usage.manifestBytes, 0); assert.equal(a.readers, 0);
  } finally {await closeSnapshot(snapshot);}
});

test("closing a v2 request rejects new reads immediately but awaits the actual held iterator before releasing it", async () => {
  const h = memory(), original = await pooled(h), snapshot = await readManifest(h.store, original.payload, SOURCE, 1);
  const target = snapshot.chunks.find(c => c.kinds.includes("clip"))!, entered = deferred(), release = deferred();
  let held = false;
  h.hooks.read = async () => {if (!held) {held = true; entered.resolve(); await release.promise;}};
  const reading = readChunk(h.store, snapshot, target.ordinal);
  const rejected = assert.rejects(reading, /abort|cancel|closed/iu);
  await entered.promise; assert.equal(h.readers, 1);
  let closed = false; const closing = closeSnapshot(snapshot).then(() => {closed = true;});
  try {
    const readsAtClose = h.reads.length;
    await assert.rejects(readChunk(h.store, snapshot, target.ordinal), /authorized owner request/u);
    assert.equal(h.reads.length, readsAtClose);
    await nextTurn(); assert.equal(closed, false); assert.equal(h.readers, 1);
  } finally {release.resolve(); await Promise.all([rejected, closing]);}
  assert.equal(closed, true); assert.equal(h.readers, 0);
  const readsAfterClose = h.reads.length;
  await assert.rejects(readChunk(h.store, snapshot, target.ordinal), /authorized owner request/u);
  await closeSnapshot(snapshot); assert.equal(h.reads.length, readsAfterClose);
});
