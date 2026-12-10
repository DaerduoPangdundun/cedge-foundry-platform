import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import type {DrawingDocumentBlobStore} from "./blob_store.js";
import type {DrawingDocumentVectorRecord} from "./index_types.js";
import {createDrawingDocumentClipPoolStorageWriter, openDrawingDocumentClipPoolStorageReader as open,
  readDrawingDocumentClipPoolStorageChunk as cold} from "./clip_pool_storage.js";

const sha = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const binding = {sourceSha256: sha("synthetic request-local reader"), pageNumber: 1, parserProfile: "synthetic-storage-fixture", pageFingerprint: sha("synthetic-frame")};
const clip = (ordinal: number): DrawingDocumentVectorRecord => ({kind: "clip", id: "id-" + ordinal, ordinal,
  bounds: [ordinal % 256,0,ordinal % 256 + 1,1], layer: "", nativeSequence: -1, clipLevel: 1, contextIds: [ordinal < 512 ? "ctx-a" : "ctx-b"], quantityEligible: false,
  pathId: ordinal < 512 ? "path-a" : "path-b", segmentIndex: ordinal % 512, shape: "line", points: [[ordinal % 512,0],[ordinal % 512 + 1,1]],
  style: {type: "s", stroke: [0], fill: null, width: 1, strokeOpacity: 1, fillOpacity: 1, dash: "", lineCap: [0], lineJoin: 0, closePath: false, evenOdd: false}});
function deferred() {let resolve!: () => void; const promise = new Promise<void>(r => {resolve = r;}); return {promise, resolve};}
function memory(namespace: string) {
  const files = new Map<string, Buffer>(), reads: string[] = []; let active = 0, revoked = false;
  const hooks: {read?: (ref: string) => Promise<void>} = {};
  const store: DrawingDocumentBlobStore = {
    async write(input) {const raw = Buffer.from(input.content), hash = sha(raw), blobRef = `local://platform-blobs/${namespace}/${input.collection}/${hash}`;
      files.set(blobRef, raw); return {blobRef, sha256: hash, sizeBytes: raw.length};},
    async *stream(ref) {reads.push(ref); active++; try {await hooks.read?.(ref);
      if (revoked || !files.has(ref) || !ref.startsWith(`local://platform-blobs/${namespace}/`)) throw new Error("Synthetic owner revoked or missing blob");
      yield Buffer.from(files.get(ref)!);
    } finally {active--;}}
  };
  return {store, files, reads, hooks, revoke() {revoked = true;}, get active() {return active;}};
}
async function fixture(namespace = "owner-a") {
  const h = memory(namespace), writer = createDrawingDocumentClipPoolStorageWriter({blobStore: h.store, binding}), rows = Array.from({length:1024}, (_,i) => clip(i));
  for (const row of rows) await writer.push(row); const produced = await writer.finish(); return {...h, h, rows, ...produced};
}

test("one immutable directory serves multiple exact cold chunks while legacy usage still excludes manifestBytes", async () => {
  const f = await fixture(); f.reads.length = 0; const reader = await open(f.store, f.payload, binding);
  assert.deepEqual(f.reads, [f.payload.blobRef]); assert.equal(reader.manifestBytes, f.payload.sizeBytes); assert.ok(Object.isFrozen(reader.manifest));
  assert.ok(Object.isFrozen(reader.manifest.chunks)); assert.ok(Object.isFrozen(reader.manifest.chunks[0]!.payload));
  assert.throws(() => {reader.manifest.chunks[0]!.recordCount = 1;});
  const first = await reader.readChunk(1), last = await reader.readChunk(3);
  assert.deepEqual(first.records, f.rows.slice(256,512)); assert.deepEqual(last.records, f.rows.slice(768));
  assert.equal(first.usage.manifestBytes, 0); assert.equal(last.usage.manifestBytes, 0);
  assert.equal(f.reads.filter(ref => ref === f.payload.blobRef).length, 1); assert.equal(f.h.active, 0);
  f.reads.length = 0; const legacy = await cold(f.store, f.payload, binding, 3);
  const {manifestBytes: _manifest, ...usage} = last.usage; assert.deepEqual(legacy.usage, usage); assert.deepEqual(legacy.records, last.records);
  assert.equal(Object.hasOwn(legacy.usage, "manifestBytes"), false); assert.equal(f.reads[0], f.payload.blobRef); await reader.cancel();
});

test("opener captures actual read port, payload and source binding before its pending directory await", async () => {
  const f = await fixture(), started = deferred(), held = deferred(), expected = structuredClone(binding), p = structuredClone(f.payload);
  f.hooks.read = async ref => {if (ref === f.payload.blobRef) {started.resolve(); await held.promise;}};
  const pending = open(f.store, p, expected); await started.promise;
  expected.sourceSha256 = "e".repeat(64); expected.parserProfile = "mutated"; p.sha256 = "f".repeat(64); p.blobRef = "local://platform-blobs/other/collection/" + p.sha256;
  f.store.stream = async function* () {throw new Error("replacement stream must never run");}; held.resolve();
  const reader = await pending; assert.deepEqual(reader.manifest.binding, binding);
  assert.deepEqual((await reader.readChunk(0)).records, f.rows.slice(0,256)); await reader.cancel(); assert.equal(f.h.active, 0);
});

test("per-read options are captured before IO and the single reader slot releases before await settles", async () => {
  const f = await fixture(), reader = await open(f.store, f.payload, binding), started = deferred(), held = deferred();
  f.hooks.read = async ref => {if (ref === f.manifest.chunks[0]!.payload.blobRef) {started.resolve(); await held.promise;}};
  const options = {maximumRecords: 256, maximumExpandedBytes: 262144, signal: new AbortController().signal};
  const pending = reader.readChunk(0, options); await started.promise; options.maximumRecords = 1; options.maximumExpandedBytes = 1;
  const aborted = new AbortController(); aborted.abort(); options.signal = aborted.signal;
  await assert.rejects(reader.readChunk(1), {code: "busy"}); held.resolve(); assert.deepEqual((await pending).records, f.rows.slice(0,256));
  assert.deepEqual((await reader.readChunk(1)).records, f.rows.slice(256,512)); await reader.cancel();
});

test("every body and occurrence seal is still reread after a previous successful request-local chunk", async () => {
  const f = await fixture(), reader = await open(f.store, f.payload, binding), body = f.manifest.bodyPages[0]!.payload.blobRef, chunk = f.manifest.chunks[0]!.payload.blobRef;
  await reader.readChunk(0); const bodyBytes = f.files.get(body)!; f.files.set(body, Buffer.from("corrupt body")); await assert.rejects(reader.readChunk(0));
  f.files.set(body, bodyBytes); f.files.set(chunk, Buffer.from("corrupt occurrence")); await assert.rejects(reader.readChunk(0));
  assert.equal(f.reads.filter(ref => ref === f.payload.blobRef).length, 1); assert.equal(f.h.active, 0); await reader.cancel();
});

test("request cancel closes admission and waits for an actual held stream to settle", async () => {
  const f = await fixture(), reader = await open(f.store, f.payload, binding), started = deferred(), held = deferred();
  f.hooks.read = async ref => {if (ref === f.manifest.chunks[0]!.payload.blobRef) {started.resolve(); await held.promise;}};
  const pending = reader.readChunk(0), rejected = assert.rejects(pending); await started.promise; let stopped = false;
  const cancel = reader.cancel().then(() => {stopped = true;}); await Promise.resolve(); assert.equal(stopped, false); assert.equal(f.h.active, 1);
  await assert.rejects(reader.readChunk(1), {code: "closed"}); held.resolve(); await rejected; await cancel; assert.equal(stopped, true); assert.equal(f.h.active, 0);
});

test("invalid bounds or reductions fail before chunk IO without closing the request reader", async () => {
  const f = await fixture(), reader = await open(f.store, f.payload, binding); f.reads.length = 0;
  await assert.rejects(reader.readChunk(0, {maximumRecords: 1}), {code: "capacity"}); await assert.rejects(reader.readChunk(-1));
  await assert.rejects(reader.readChunk(0, {maximumExpandedBytes: 1}), {code: "capacity"}); assert.deepEqual(f.reads, []);
  assert.equal((await reader.readChunk(0)).records.length, 256); await reader.cancel();
});

test("open/read abort and host owner revocation remain authoritative after a directory was verified", async () => {
  const f = await fixture(), already = new AbortController(); already.abort(); f.reads.length = 0;
  await assert.rejects(open(f.store, f.payload, binding, already.signal)); assert.deepEqual(f.reads, []);
  const signal = new AbortController(), reader = await open(f.store, f.payload, binding, signal.signal); f.reads.length = 0;
  await assert.rejects(reader.readChunk(0, {signal: already.signal})); assert.deepEqual(f.reads, []);
  assert.equal((await reader.readChunk(0)).records.length, 256); f.h.revoke(); await assert.rejects(reader.readChunk(0), /revoked/u);
  signal.abort(); f.reads.length = 0; await assert.rejects(reader.readChunk(0)); assert.deepEqual(f.reads, []); await reader.cancel();
});

test("an identical dictionary in one owner never fills a missing body in another request or owner", async () => {
  const a = await fixture("owner-a"), b = await fixture("owner-b"), ra = await open(a.store, a.payload, binding), rb = await open(b.store, b.payload, binding);
  await ra.readChunk(0); const body = b.manifest.bodyPages[0]!.payload.blobRef; b.files.delete(body);
  await assert.rejects(rb.readChunk(0), /missing blob/u); assert.equal(b.h.active, 0); await ra.cancel(); await rb.cancel();
});
