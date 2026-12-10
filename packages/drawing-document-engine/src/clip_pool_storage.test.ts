import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {gzipSync, gunzipSync} from "node:zlib";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import type {DrawingDocumentIndexRecord, DrawingDocumentTextRecord, DrawingDocumentVectorRecord} from "./index_types.js";
import {serializeDrawingDocumentClipPathPoolRecord} from "./clip_path_pool.js";
import {createDrawingDocumentClipPoolStorageWriter as writer, readDrawingDocumentClipPoolStorageChunk as readChunk,
  readDrawingDocumentClipPoolStorageManifest as readManifest, DRAWING_DOCUMENT_CLIP_POOL_STORAGE_LIMITS as limits,
  type DrawingDocumentClipPoolStorageManifest as Manifest, type DrawingDocumentClipPoolPayload as Payload} from "./clip_pool_storage.js";

const sha = (raw: Buffer | string) => createHash("sha256").update(raw).digest("hex");
const binding = {sourceSha256: sha("explicitly synthetic records, no PDF"), pageNumber: 1, parserProfile: "synthetic-storage-control", pageFingerprint: sha("synthetic-page-frame")};
const style = {type: "s", stroke: [0], fill: null, width: 1, strokeOpacity: 1, fillOpacity: 1,
  dash: "", lineCap: [0], lineJoin: 0, closePath: false, evenOdd: false};
function clip(ordinal: number, segment: number, pathId: string, context = "ctx"): DrawingDocumentVectorRecord {
  return {kind: "clip", id: "id-" + ordinal, ordinal, bounds: [segment, 0, segment + 1, 1], layer: "", nativeSequence: -1, clipLevel: 1,
    contextIds: [context], quantityEligible: false, pathId, segmentIndex: segment, shape: "line", points: [[segment, -0], [segment + 1, 1]], style: structuredClone(style)};
}
function text(ordinal: number, value = "PROJECT 工程項目"): DrawingDocumentTextRecord {
  return {kind: "text", id: "text-" + ordinal, ordinal, bounds: [0, 0, 10, 10], layer: "", nativeSequence: -1, clipLevel: 0, contextIds: [], quantityEligible: false,
    text: value, font: "Synthetic", fontSize: 8, flags: 0, color: 0, origin: [0, 0], direction: [1, 0], writingMode: 0, blockNumber: 0, lineNumber: ordinal, spanNumber: 0, partNumber: 0};
}
function deferred() {let resolve!: () => void; const promise = new Promise<void>(r => {resolve = r;}); return {promise, resolve};}
function memory(namespace: string) {
  const files = new Map<string, Buffer>(), reads: string[] = []; let readers = 0, writes = 0;
  const hooks: {read?: (ref: string) => Promise<void>; write?: () => Promise<void>} = {};
  const store: DrawingDocumentBlobStore = {
    async write(input) {writes++; try {await hooks.write?.(); const content = Buffer.from(input.content), sha256 = sha(content);
      const blobRef = `local://platform-blobs/${namespace}/${input.collection}/${sha256}`; files.set(blobRef, content); return {blobRef, sha256, sizeBytes: content.length};
    } finally {writes--; }},
    async *stream(ref) {reads.push(ref); readers++; try {await hooks.read?.(ref);
      if (!ref.startsWith(`local://platform-blobs/${namespace}/`) || !files.has(ref)) throw new Error("Synthetic owner denied or missing blob");
      yield Buffer.from(files.get(ref)!);
    } finally {readers--; }}
  };
  return {store, files, reads, hooks, get active() {return {readers, writes};}};
}
async function produce(h: ReturnType<typeof memory>, rows: DrawingDocumentIndexRecord[], options: {dictionaryBytes?: number; dictionaryEntries?: number; firstOrdinal?: number} = {}) {
  const w = writer({blobStore: h.store, binding, ...options}); for (const row of rows) await w.push(row); return w.finish();
}
async function manifestPayload(h: ReturnType<typeof memory>, manifest: Manifest): Promise<Payload> {
  const raw = Buffer.from(JSON.stringify(manifest)), p = await h.store.write({collection: "tool-result-artifacts", content: raw, fileName: "synthetic", mediaType: "application/json", metadata: {}});
  return {kind: "tool_result_artifact", ...p, mediaType: "application/json"};
}

test("fixed body pages share identical geometry while preserving every occurrence ID/context/order/Float64", async () => {
  const h = memory("owner-a"), rows = [...Array.from({length: 512}, (_, i) => clip(i, i + 7, "path-a", "ctx-a")),
    ...Array.from({length: 512}, (_, i) => clip(512 + i, i + 7, "path-b", "ctx-b")), text(1024)];
  const {manifest, payload} = await produce(h, rows);
  assert.equal(manifest.chunks.length, 5); assert.equal(manifest.bodyPages.length, 2); assert.equal(manifest.recordCount, rows.length);
  assert.ok(manifest.bodyPages.every(p => p.members <= 256 && p.decodedBytes <= 256 * 1024));
  assert.ok(manifest.chunks.every(c => c.recordCount <= 256 && c.decodedBytes <= 256 * 1024 && c.expandedBytes <= 256 * 1024));
  const restored: DrawingDocumentIndexRecord[] = [];
  for (const chunk of manifest.chunks) {const result = await readChunk(h.store, payload, binding, chunk.ordinal); restored.push(...result.records);
    assert.equal(result.usage.documentComplete, false); assert.equal(result.usage.expandedRecords, chunk.recordCount);}
  assert.deepEqual(restored, rows); assert.ok(Object.is((restored[0] as DrawingDocumentVectorRecord).points[0]![1], -0));
  assert.equal(manifest.logicalRecordsSha256, sha(rows.map(serializeDrawingDocumentClipPathPoolRecord).join("\n") + "\n"));
  assert.deepEqual(h.active, {readers: 0, writes: 0});
});

test("a cold late-chunk read loads only its manifest, occurrence page and exact referenced body pages", async () => {
  const h = memory("owner-a"), rows = [...Array.from({length: 512}, (_, i) => clip(i, i, "p1")), ...Array.from({length: 512}, (_, i) => clip(512 + i, i, "p2"))];
  const {manifest, payload} = await produce(h, rows), target = manifest.chunks[3]!; h.reads.length = 0;
  const result = await readChunk(h.store, payload, binding, 3);
  const expected = [payload.blobRef, target.payload.blobRef, ...target.bodyRefs.map(id => manifest.bodyPages.find(p => p.id === id)!.payload.blobRef)];
  assert.deepEqual(h.reads, expected); assert.deepEqual(result.records, rows.slice(768));
  assert.equal(h.reads.some(ref => ref === manifest.chunks[0]!.payload.blobRef), false);
});

test("non-integral repeated clip paths share fixed pages despite non-clip prefixes and shifted source ordinals", async () => {
  const h = memory("owner-a"), rows: DrawingDocumentIndexRecord[] = [text(0),
    ...Array.from({length: 513}, (_, i) => clip(i + 1, i + 20, "p1", "ctx-a")), text(514),
    ...Array.from({length: 513}, (_, i) => clip(i + 515, i + 20, "p2", "ctx-b")), text(1028)];
  const p = await produce(h, rows), clipChunks = p.manifest.chunks.filter(c => c.kinds.includes("clip"));
  assert.equal(p.manifest.bodyPages.length, 3); assert.equal(clipChunks.length, 6);
  assert.deepEqual(p.manifest.bodyPages.map(page => page.members).sort((a,b) => a-b), [1,256,256]);
  assert.deepEqual(clipChunks.slice(0,3).map(c => c.bodyRefs), clipChunks.slice(3).map(c => c.bodyRefs));
  const restored: DrawingDocumentIndexRecord[] = []; for (const c of p.manifest.chunks) restored.push(...(await readChunk(h.store, p.payload, binding, c.ordinal)).records);
  assert.deepEqual(restored, rows);
});

test("independent source/profile/page/frame expectations reject before any chunk read", async () => {
  const h = memory("owner-a"), p = await produce(h, [clip(0, 9, "p")]);
  for (const changed of [{...binding, sourceSha256: "a".repeat(64)}, {...binding, parserProfile: "other"}, {...binding, pageNumber: 2}, {...binding, pageFingerprint: "b".repeat(64)}]) {
    h.reads.length = 0; await assert.rejects(readChunk(h.store, p.payload, changed, 0), /binding|source\/profile\/frame/u); assert.deepEqual(h.reads, [p.payload.blobRef]);
  }
});

test("another owner's blobs cannot be borrowed, even after an earlier owner warmed identical templates", async () => {
  const a = memory("owner-a"), b = memory("owner-b"), pa = await produce(a, [clip(0, 0, "p")]), pb = await produce(b, [clip(0, 0, "p")]);
  await readChunk(a.store, pa.payload, binding, 0); await assert.rejects(readChunk(a.store, pb.payload, binding, 0), /owner/u);
  const foreign = structuredClone(pa.manifest); foreign.bodyPages[0]!.payload = pb.manifest.bodyPages[0]!.payload;
  const p = await manifestPayload(a, foreign); a.reads.length = 0;
  await assert.rejects(readChunk(a.store, p, binding, 0), /another owner/u); assert.deepEqual(a.reads, [p.blobRef]);
  b.files.delete(pb.manifest.bodyPages[0]!.payload.blobRef);
  await assert.rejects(readChunk(b.store, pb.payload, binding, 0), /missing blob/u);
});

test("missing, changed compressed, changed decoded and mismatched body seals fail closed without records", async () => {
  for (const kind of ["missing", "compressed", "decoded", "id"] as const) {
    const h = memory("owner-a"), original = await produce(h, [clip(0, 0, "p")]), manifest = structuredClone(original.manifest), body = manifest.bodyPages[0]!;
    if (kind === "missing") h.files.delete(body.payload.blobRef);
    if (kind === "compressed") h.files.set(body.payload.blobRef, Buffer.from("not the sealed gzip"));
    if (kind === "decoded") body.decodedSha256 = "f".repeat(64);
    if (kind === "id") {const id = "e".repeat(64); manifest.chunks[0]!.bodyRefs = [id]; body.id = id;}
    const p = await manifestPayload(h, manifest); await assert.rejects(readChunk(h.store, p, binding, 0)); assert.deepEqual(h.active, {readers: 0, writes: 0});
  }
});

test("logical records/bytes and codec/pool bytes are precharged before reading the target payload", async () => {
  const h = memory("owner-a"), p = await produce(h, [clip(0, 0, "p"), clip(1, 1, "p")]), chunk = p.manifest.chunks[0]!;
  for (const options of [{maximumRecords: 1}, {maximumExpandedBytes: chunk.expandedBytes - 1}, {maximumEncodedBytes: 1}, {maximumPoolBytes: 1}]) {
    h.reads.length = 0; await assert.rejects(readChunk(h.store, p.payload, binding, 0, options), {code: "capacity"}); assert.deepEqual(h.reads, [p.payload.blobRef]);
  }
});

test("zero dictionary capacity falls back to complete original records, without raising logical limits", async () => {
  const h = memory("owner-a"), rows = Array.from({length: 270}, (_, i) => clip(i, i % 256 + 19, i < 256 ? "p1" : "p2"));
  const p = await produce(h, rows, {dictionaryBytes: 0}); assert.deepEqual(p.manifest.bodyPages, []); assert.ok(p.manifest.chunks.every(c => !c.bodyRefs.length));
  const restored: DrawingDocumentIndexRecord[] = []; for (const c of p.manifest.chunks) restored.push(...(await readChunk(h.store, p.payload, binding, c.ordinal)).records);
  assert.deepEqual(restored, rows);
});

test("raw UTF-8 line and encoded-envelope reserves split oversized aggregate pages before retention", async () => {
  const h = memory("owner-a"), rows = Array.from({length: 22}, (_, i) => text(i, "A".repeat(16000))), p = await produce(h, rows);
  assert.ok(p.manifest.chunks.length > 1); assert.ok(p.manifest.chunks.every(c => c.decodedBytes <= limits.rawPageBytes && c.expandedBytes <= limits.rawPageBytes));
  const restored: DrawingDocumentIndexRecord[] = []; for (const c of p.manifest.chunks) restored.push(...(await readChunk(h.store, p.payload, binding, c.ordinal)).records);
  assert.deepEqual(restored, rows); const w = writer({blobStore: h.store, binding}); await assert.rejects(w.push(text(0, "界".repeat(16000)))); await w.cancel();
});

test("cancellation before IO and during a body read releases the actual iterable without returning partial records", async () => {
  const h = memory("owner-a"), p = await produce(h, [clip(0, 0, "p")]), a = new AbortController(); a.abort(); h.reads.length = 0;
  await assert.rejects(readChunk(h.store, p.payload, binding, 0, {signal: a.signal})); assert.deepEqual(h.reads, []);
  const b = new AbortController(); h.hooks.read = async ref => {if (ref === p.manifest.bodyPages[0]!.payload.blobRef) b.abort();};
  await assert.rejects(readChunk(h.store, p.payload, binding, 0, {signal: b.signal})); assert.deepEqual(h.active, {readers: 0, writes: 0});
});

test("cancel rejects new calls immediately but drains a real pending blob write before settling", async () => {
  const h = memory("owner-a"), started = deferred(), held = deferred(); let hit = false;
  h.hooks.write = async () => {if (!hit) {hit = true; started.resolve(); await held.promise;}};
  const w = writer({blobStore: h.store, binding}); await w.push(clip(0, 0, "p")); const finishing = w.finish();
  const failed = assert.rejects(finishing, {code: "closed"}); await started.promise; let canceled = false; const stop = w.cancel().then(() => {canceled = true;});
  await Promise.resolve(); assert.equal(canceled, false); assert.equal(h.active.writes, 1); await assert.rejects(w.push(clip(1, 1, "p")), {code: "closed"});
  held.resolve(); await failed; await stop; assert.equal(canceled, true); assert.deepEqual(h.active, {readers: 0, writes: 0});
});

test("non-contiguous ordinals, duplicate IDs across chunks and unknown evidence are rejected", async () => {
  const a = memory("owner-a"), gap = writer({blobStore: a.store, binding}); await assert.rejects(gap.push(clip(1, 0, "p")), /ordinal/u);
  const b = memory("owner-b"), w = writer({blobStore: b.store, binding}); for (let i = 0; i < 256; i++) await w.push(clip(i, i, "p1"));
  const dup = clip(256, 0, "p2"); dup.id = "id-0"; await assert.rejects(w.push(dup), /Duplicate/u);
  const c = memory("owner-c"), unknown = writer({blobStore: c.store, binding}); await assert.rejects(unknown.push({...clip(0, 0, "p"), unknownEvidence: true}));
});

test("manifest counts, exact dictionaries and pruning bounds/kinds cannot be relabeled", async () => {
  const h = memory("owner-a"), p = await produce(h, [clip(0, 7, "p")]);
  for (const mutate of [(m: Manifest) => {m.bodyPages.push(structuredClone(m.bodyPages[0]!));},
    (m: Manifest) => {m.chunks[0]!.bounds = [0, 0, 1, 1];}, (m: Manifest) => {m.chunks[0]!.kinds = ["text"];},
    (m: Manifest) => {m.chunks[0]!.bodyRefs = [];}, (m: Manifest) => {m.recordCount++;}]) {
    const changed = structuredClone(p.manifest); mutate(changed); await assert.rejects(readChunk(h.store, await manifestPayload(h, changed), binding, 0));
  }
});

test("a truncated or identity-altered occurrence cannot pass the unchanged codec end and logical seal", async () => {
  for (const change of ["truncate", "identity"]) {
    const h = memory("owner-a"), p = await produce(h, [clip(0, 0, "p")]), m = structuredClone(p.manifest), c = m.chunks[0]!;
    const packets = gunzipSync(h.files.get(c.payload.blobRef)!).toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));
    if (change === "truncate") packets.pop(); else packets[0].recordIds[0] = "forged";
    const raw = Buffer.from(packets.map(packet => JSON.stringify(packet)).join("\n") + "\n"), zipped = gzipSync(raw);
    const stored = await h.store.write({collection: "clip-pool-chunk", content: zipped, fileName: "synthetic", mediaType: "application/gzip", metadata: {}});
    c.payload = {kind: "tool_result_artifact", ...stored, mediaType: "application/gzip"}; c.decodedBytes = raw.length; c.decodedSha256 = sha(raw);
    await assert.rejects(readChunk(h.store, await manifestPayload(h, m), binding, 0));
  }
});

test("empty manifests remain explicitly partial and nonzero starts preserve the original slice ordinals", async () => {
  const h = memory("owner-a"), empty = await produce(h, []); assert.equal((await readManifest(h.store, empty.payload, binding)).recordCount, 0);
  await assert.rejects(readChunk(h.store, empty.payload, binding, 0));
  const rows = [clip(200, 50, "path-slice"), clip(201, 51, "path-slice")], p = await produce(h, rows, {firstOrdinal: 200});
  assert.deepEqual((await readChunk(h.store, p.payload, binding, 0)).records, rows); assert.equal(p.manifest.quantityEligible, false);
});
