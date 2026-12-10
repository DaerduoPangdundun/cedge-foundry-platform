import assert from "node:assert/strict";
import childProcess from "node:child_process";
import {createHash} from "node:crypto";
import {EventEmitter} from "node:events";
import {syncBuiltinESMExports} from "node:module";
import {PassThrough} from "node:stream";
import {setImmediate as nextTurn} from "node:timers/promises";
import {test, type TestContext} from "node:test";
import type {DrawingDocumentBlobStore} from "../src/blob_store.js";
import type {DrawingDocumentIndexHeader, DrawingDocumentIndexRecord, DrawingDocumentIndexSummary} from "../src/index_types.js";
import {DRAWING_DOCUMENT_ENGINE_BUNDLE} from "../src/runtime.js";
import {pdfIndexFrame} from "../src/index_storage.js";
import {createDrawingDocumentClipPoolStorageWriter, drawingDocumentClipPoolStorageNamespace} from "../src/clip_pool_storage.js";
import {DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER, readDrawingDocumentNativeTextInventory,
  type DrawingDocumentNativeTextInventoryQualification} from "../src/native_text_inventory.js";
import {buildDrawingDocumentPooledIndex, readDrawingDocumentPooledIndexManifest,
  type DrawingDocumentPooledIndexManifest} from "../src/pooled_index.js";

// These are protocol-only inputs, not PDFs or native parser outputs. The real
// index supervisor still validates its fixed assets, messages and close gate.
// spawn is replaced with an EventEmitter/PassThrough simulation and restored in
// finally. None of these controls starts Python or any operating-system child.
const SHA = "a".repeat(64), PROFILE = DRAWING_DOCUMENT_ENGINE_BUNDLE.indexParserProfile;
const CONTENT = Buffer.from("in-memory protocol control; deliberately not a PDF");
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const options = {concurrency: false, timeout: 10_000} as const;
function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {promise, resolve};
}
const header = (): DrawingDocumentIndexHeader => ({type: "header", schemaVersion: "drawing-document-index.v1",
  parserProfile: PROFILE, parserVersion: DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf, sourceSha256: SHA,
  pageNumber: 1, pageCount: 1, coordinateFrame: {coordinateSystem: "page-points-y-up", pageNumber: 1,
    width: 100, height: 100, rotation: 0, cropBox: [0, 0, 100, 100]}, metadata: {fixture: "simulated-child-only"}});
function row(ordinal: number): DrawingDocumentIndexRecord {
  return {kind: "vector", id: `pdf-vector:${hash(String(ordinal))}`, ordinal, pathId: `pdf-path:${hash(String(ordinal))}`,
    segmentIndex: 0, bounds: [0, 1, 2, 3], points: [[0, 1], [2, 3]], shape: "line", contextIds: [],
    layer: "", nativeSequence: ordinal, clipLevel: -1, quantityEligible: false,
    style: {type: "s", stroke: [0, 0, 0], fill: null, width: 1, strokeOpacity: 1, fillOpacity: 1,
      dash: "[] 0", lineCap: [0, 0, 0], lineJoin: 0, closePath: false, evenOdd: false}};
}
const summary = (count: number): DrawingDocumentIndexSummary => ({type: "summary", recordCount: count,
  pathCount: count, segmentCount: count, clipCount: 0, contextCount: 0, textCount: 0, textCharacters: 0,
  imageCount: 0, unsupportedItemCount: 0, complete: true, coverageScope: "synthetic protocol control; no original PDF read",
  fallbackReasons: [], geometryComplete: true, clippingComplete: true, textComplete: true,
  resourceUsage: {peakRssKiB: 1, cpuSeconds: 0, protection: "simulated-protocol-only"}});
function protocol(records: DrawingDocumentIndexRecord[]) {
  return Buffer.from([header(), ...records.map(record => ({type: "record", record})), summary(records.length)]
    .map(message => JSON.stringify(message) + "\n").join(""));
}

class SimulatedChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly footerConsumed = deferred();
  readonly killed = deferred();
  readonly input: Buffer[] = [];
  readonly pid = undefined; // Prevent a simulated PID from becoming a /proc read.
  closed = false;
  constructor(bytes: Buffer, readonly events: string[]) {
    super();
    const iterate = this.stdout[Symbol.asyncIterator].bind(this.stdout), consumed = this.footerConsumed;
    Object.defineProperty(this.stdout, Symbol.asyncIterator, {value: async function* () {
      let yielded = 0;
      for await (const value of {[Symbol.asyncIterator]: iterate}) {
        const block = Buffer.isBuffer(value) ? value : Buffer.from(value);
        yield block;
        // Resume after yield means the real supervisor has awaited every
        // onMessage in this block, including the last footer. No timing oracle.
        yielded += block.length;
        if (yielded === bytes.length) {events.push("footer-consumed"); consumed.resolve();}
      }
    }});
    this.stdin.on("data", (value: Buffer) => this.input.push(Buffer.from(value)));
    this.stdin.once("finish", () => {events.push("protocol-emitted"); this.stdout.end(bytes);});
  }
  kill() {this.events.push("kill-requested"); this.killed.resolve(); return true;}
  close(code = 0) {
    if (this.closed) return;
    this.closed = true; this.stdin.destroy(); this.stdout.destroy(); this.stderr.end();
    this.events.push("simulated-exit"); this.emit("exit", code, null);
    this.events.push("simulated-close"); this.emit("close", code, null);
  }
}
type Write = Parameters<DrawingDocumentBlobStore["write"]>[0];
class MemoryStore implements DrawingDocumentBlobStore {
  readonly blobs = new Map<string, Buffer>();
  readonly writes: Write[] = [];
  readonly reads: string[] = [];
  beforeWrite?: (input: Write) => Promise<void> | void;
  constructor(readonly owner = "outer-tests-owner") {}
  async write(input: Write) {
    this.writes.push(input); await this.beforeWrite?.(input);
    const content = Buffer.from(input.content), sha256 = hash(content);
    const blobRef = `local://platform-blobs/${this.owner}/${input.collection}/${sha256}`;
    this.blobs.set(blobRef, content); return {blobRef, sha256, sizeBytes: content.length};
  }
  async *stream(ref: string) {this.reads.push(ref); const content = this.blobs.get(ref); assert.ok(content, ref); yield content;}
}

async function simulated<T>(t: TestContext, records: DrawingDocumentIndexRecord[], run: (control: {
  child: SimulatedChild; events: string[]; spawned: ReturnType<typeof deferred<{executable: string; args: string[]}>>;
  track<V>(promise: Promise<V>): {promise: Promise<V>; state(): string}; cleanup(callback: () => void): void;
}) => Promise<T>): Promise<T> {
  const originalSpawn = childProcess.spawn, events: string[] = [], child = new SimulatedChild(protocol(records), events);
  const spawned = deferred<{executable: string; args: string[]}>(), pending: Promise<unknown>[] = [], cleanup: (() => void)[] = [];
  let calls = 0, stopping = false;
  const stop = () => {stopping = true; for (const callback of cleanup) callback(); if (calls) child.close();};
  t.signal.addEventListener("abort", stop, {once: true});
  t.mock.method(childProcess, "spawn", ((executable: string, args: string[]) => {
    calls++; assert.equal(calls, 1); events.push("simulated-spawn"); spawned.resolve({executable, args: [...args]});
    if (stopping) queueMicrotask(() => child.close());
    return child;
  }) as unknown as typeof childProcess.spawn);
  syncBuiltinESMExports();
  try {
    return await run({child, events, spawned, cleanup: callback => cleanup.push(callback), track<V>(promise: Promise<V>) {
      let state = "pending";
      const observed = promise.then(value => {state = "resolved"; events.push("public-resolved"); return value;},
        error => {state = "rejected"; events.push("public-rejected"); throw error;});
      observed.catch(() => {}); pending.push(observed); return {promise: observed, state: () => state};
    }});
  } finally {
    stop(); await Promise.allSettled(pending);
    t.mock.restoreAll(); syncBuiltinESMExports(); t.signal.removeEventListener("abort", stop);
    assert.equal(childProcess.spawn, originalSpawn);
    t.diagnostic(JSON.stringify({simulatedSpawnCalls: calls, operatingSystemChildSpawns: 0, pythonExecutions: 0,
      simulatedClose: child.closed, events}));
  }
}
function buildOptions(store: DrawingDocumentBlobStore) {
  return {sourceSha256: SHA, pageNumber: 1, expectedBytes: CONTENT.length, loadContent: async () => Buffer.from(CONTENT),
    revalidateSource: async () => {}, blobStore: store, runtime: {pythonExecutable: "SIMULATED-ONLY-NO-EXECUTABLE", memoryLimitMiB: 192}};
}

test("pooled builder cannot finish or publish after footer consumption until simulated actual close", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), build = c.track(buildDrawingDocumentPooledIndex(buildOptions(store)));
    await c.child.footerConsumed.promise;
    assert.equal(build.state(), "pending"); assert.equal(store.writes.length, 0);
    c.events.push("asserted-footer-before-close"); c.child.close();
    const result = await build.promise;
    assert.equal(result.manifest.summary.recordCount, 1);
    assert.equal(store.writes.filter(w => w.metadata.kind === "drawing_document_pooled_index").length, 1);
    assert(c.events.indexOf("simulated-close") < c.events.indexOf("public-resolved"));
  });
});

test("pooled outer write rejects an in-place Buffer mutation even with its newly matching returned SHA", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(); let mutated = false;
    store.beforeWrite = input => {
      if (input.metadata.kind !== "drawing_document_pooled_index") return;
      const needle = Buffer.from("drawing-document-index.v2"), offset = input.content.indexOf(needle);
      assert(offset >= 0); input.content[offset + needle.length - 1] = "9".charCodeAt(0); mutated = true;
    };
    const build = c.track(buildDrawingDocumentPooledIndex(buildOptions(store)));
    await c.child.footerConsumed.promise; c.child.close();
    await assert.rejects(build.promise, /inconsistent container seal/u); assert.equal(mutated, true);
  });
});

test("pooled builder captures source page ports callbacks runtime and signal before awaiting source load", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), entered = deferred(), release = deferred(); c.cleanup(() => release.resolve());
    let originalLoad = 0, originalRevalidate = 0, replacementCalls = 0;
    const params = {...buildOptions(store), loadContent: async () => {originalLoad++; entered.resolve(); await release.promise; return Buffer.from(CONTENT);},
      revalidateSource: async () => {originalRevalidate++;}, signal: new AbortController().signal};
    const build = c.track(buildDrawingDocumentPooledIndex(params)); await entered.promise;
    params.sourceSha256 = "b".repeat(64); params.pageNumber = 2; params.expectedBytes = 999;
    params.loadContent = async () => {replacementCalls++; throw new Error("replacement load must never run");};
    params.revalidateSource = async () => {replacementCalls++; throw new Error("replacement source must never run");};
    params.runtime.pythonExecutable = "REPLACED-EXECUTABLE"; params.runtime.memoryLimitMiB = 512;
    const stopped = new AbortController(); stopped.abort(); params.signal = stopped.signal;
    const rejectedStore = new MemoryStore("replacement-owner");
    rejectedStore.beforeWrite = () => {replacementCalls++; throw new Error("replacement port must never run");};
    params.blobStore = rejectedStore;
    store.write = async () => {replacementCalls++; throw new Error("late method must never run");};
    store.stream = async function* () {replacementCalls++; throw new Error("late stream must never run");};
    release.resolve(); const invocation = await c.spawned.promise;
    assert.equal(invocation.executable, "SIMULATED-ONLY-NO-EXECUTABLE");
    await c.child.footerConsumed.promise; c.child.close();
    const result = await build.promise;
    assert.equal(result.manifest.header.sourceSha256, SHA); assert.equal(result.manifest.header.pageNumber, 1);
    assert.equal(originalLoad, 1); assert.equal(originalRevalidate, 3); assert.equal(replacementCalls, 0);
    const request = JSON.parse(Buffer.concat(c.child.input).toString("utf8").split("\n", 1)[0]!);
    assert.equal(request.sourceSha256, SHA); assert.equal(request.pageNumber, 1); assert.equal(request.runtimeMemoryLimitMiB, 192);
  });
});

test("aborted pooled build waits for simulated close and then the held writer drain before rejecting", options, async t => {
  await simulated(t, Array.from({length: 257}, (_, i) => row(i)), async c => {
    const store = new MemoryStore(), entered = deferred(), release = deferred(), controller = new AbortController();
    c.cleanup(() => release.resolve()); let held = false;
    store.beforeWrite = async () => {if (held) return; held = true; c.events.push("store-held"); entered.resolve(); await release.promise; c.events.push("store-released");};
    const build = c.track(buildDrawingDocumentPooledIndex({...buildOptions(store), signal: controller.signal}));
    await entered.promise; controller.abort(new Error("user stop")); await c.child.killed.promise;
    assert.equal(build.state(), "pending"); c.events.push("asserted-abort-before-close"); c.child.close();
    // An event-loop turn drains promise reactions without a duration/sleep
    // oracle. The unresolved actual store-write promise is the drain witness.
    await nextTurn(); assert.equal(build.state(), "pending"); c.events.push("asserted-close-before-store-drain");
    release.resolve(); await assert.rejects(build.promise, /cancel|abort|closed|user stop/iu);
    assert(c.events.indexOf("simulated-close") < c.events.indexOf("store-released"));
    assert(c.events.indexOf("store-released") < c.events.indexOf("public-rejected"));
    assert.equal(store.writes.some(w => w.metadata.kind === "drawing_document_pooled_index"), false);
  });
});

test("pure double-sealed fixtures reject changed hash bytes binding source frame old directory and namespace", options, async t => {
  const store = new MemoryStore(), h = header(), frame = pdfIndexFrame(SHA, h.coordinateFrame);
  const writer = createDrawingDocumentClipPoolStorageWriter({blobStore: store,
    binding: {sourceSha256: SHA, pageNumber: 1, parserProfile: PROFILE, pageFingerprint: frame.pageFingerprint}});
  await writer.push(row(0)); const inner = await writer.finish();
  const value: DrawingDocumentPooledIndexManifest = {schemaVersion: "drawing-document-index.v2", header: h, coordinateFrame: frame,
    summary: summary(1), storage: {schemaVersion: "drawing-document-clip-pool-storage.v2", payload: inner.payload,
      recordCount: inner.manifest.recordCount, expandedBytes: inner.manifest.expandedBytes,
      logicalRecordsSha256: inner.manifest.logicalRecordsSha256, chunkCount: inner.manifest.chunks.length}, quantityEligible: false};
  const seal = async (manifest: unknown, owner = store) => {
    const result = await owner.write({collection: "tool-result-artifacts", content: Buffer.from(JSON.stringify(manifest)),
      fileName: "test-only", mediaType: "application/json", metadata: {kind: "test-only"}});
    return {kind: "tool_result_artifact" as const, ...result, mediaType: "application/json" as const};
  };
  const positive = await readDrawingDocumentPooledIndexManifest(store, await seal(value), SHA, 1);
  assert.deepEqual(positive.manifest, value); assert.deepEqual(positive.storage, inner.manifest);
  const rejected: string[] = [];
  for (const [label, mutate] of [
    ["outer-hash", (m: DrawingDocumentPooledIndexManifest) => {m.storage.logicalRecordsSha256 = "0".repeat(64);}],
    ["outer-bytes", (m: DrawingDocumentPooledIndexManifest) => {m.storage.expandedBytes++;}],
    ["outer-count", (m: DrawingDocumentPooledIndexManifest) => {m.storage.recordCount++;}],
    ["outer-source", (m: DrawingDocumentPooledIndexManifest) => {m.header.sourceSha256 = "b".repeat(64);}],
    ["outer-frame", (m: DrawingDocumentPooledIndexManifest) => {m.coordinateFrame.pageFingerprint = "f".repeat(64);}],
    ["legacy-text-directory", (m: DrawingDocumentPooledIndexManifest) => {Object.assign(m, {nativeTextDirectory: {}});}],
  ] as const) {
    const changed = structuredClone(value); mutate(changed);
    await assert.rejects(readDrawingDocumentPooledIndexManifest(store, await seal(changed), SHA, 1)); rejected.push(label);
  }
  for (const [label, mutate] of [
    ["inner-source", (m: typeof inner.manifest) => {m.binding.sourceSha256 = "b".repeat(64);}],
    ["inner-page", (m: typeof inner.manifest) => {m.binding.pageNumber = 2;}],
    ["inner-profile", (m: typeof inner.manifest) => {m.binding.parserProfile = "different-parser-profile";}],
    ["inner-frame", (m: typeof inner.manifest) => {m.binding.pageFingerprint = "f".repeat(64);}],
    ["inner-hash", (m: typeof inner.manifest) => {m.logicalRecordsSha256 = "0".repeat(64);}],
  ] as const) {
    const changed = structuredClone(inner.manifest); mutate(changed); const outer = structuredClone(value); outer.storage.payload = await seal(changed);
    await assert.rejects(readDrawingDocumentPooledIndexManifest(store, await seal(outer), SHA, 1)); rejected.push(label);
  }
  const foreign = new MemoryStore("foreign-owner"), outer = structuredClone(value); outer.storage.payload = await seal(inner.manifest, foreign);
  for (const [ref, bytes] of foreign.blobs) store.blobs.set(ref, bytes);
  const outerPayload = await seal(outer), before = store.reads.length;
  await assert.rejects(readDrawingDocumentPooledIndexManifest(store, outerPayload, SHA, 1), /namespace/u);
  assert.deepEqual(store.reads.slice(before), [outerPayload.blobRef]); rejected.push("foreign-inner-namespace-before-read");
  t.diagnostic(JSON.stringify({positiveDoubleSeal: true, negativeVariants: rejected, operatingSystemChildSpawns: 0, pythonExecutions: 0}));
});

// This operator-owned grant is synthetic fixture authority. It is never a
// product receipt and these simulated children are not parser qualification.
function inventoryGrant() {
  return {schemaVersion: "drawing-document-native-text-inventory-qualification.v1" as const, status: "producer_contract_qualified" as const,
    producerProfile: DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER, indexSchema: "drawing-document-index.v2" as const,
    parserProfiles: [PROFILE] as string[], qualificationReceiptSha256: hash("test-only inventory grant; not production admission"),
    verification: "validated-original-production-stream" as const, scope: "simulated lifecycle controls only; no native run"};
}

test("inventory publication waits for footer plus close0 and binds the already sealed original outer container", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), grant = inventoryGrant(); let outerPresentBeforeInventory = false;
    store.beforeWrite = input => {
      if (input.metadata.kind !== "drawing_document_native_text_inventory") return;
      const outer = store.writes.find(w => w.metadata.kind === "drawing_document_pooled_index"); assert(outer);
      const ref = `local://platform-blobs/${store.owner}/${outer.collection}/${hash(outer.content)}`;
      outerPresentBeforeInventory = store.blobs.has(ref); assert.equal(outerPresentBeforeInventory, true);
      assert(c.events.includes("simulated-close"));
    };
    const build = c.track(buildDrawingDocumentPooledIndex({...buildOptions(store), nativeTextInventoryQualifications: [grant]}));
    await c.child.footerConsumed.promise; assert.equal(build.state(), "pending");
    assert.equal(store.writes.length, 0); c.events.push("asserted-inventory-not-before-close"); c.child.close();
    const result = await build.promise; assert(result.nativeTextInventory); assert.equal(outerPresentBeforeInventory, true);
    const outerWrite = store.writes.findIndex(w => w.metadata.kind === "drawing_document_pooled_index"),
      inventoryWrite = store.writes.findIndex(w => w.metadata.kind === "drawing_document_native_text_inventory");
    assert(outerWrite >= 0 && inventoryWrite > outerWrite);
    assert.equal(result.nativeTextInventory.recordCount, 1); assert.equal(result.nativeTextInventory.textRecordCount, 0);
    assert.equal(result.nativeTextInventory.logicalRecordsSha256, result.manifest.storage.logicalRecordsSha256);
    assert.equal("nativeTextInventory" in result.manifest, false, "the new side descriptor must not rewrite the strict outer wire");
    const verified = await readDrawingDocumentNativeTextInventory({store, descriptor: result.nativeTextInventory,
      expectedOuterPayload: result.payload, expectedManifest: result.manifest, namespace: drawingDocumentClipPoolStorageNamespace(result.payload.blobRef), qualifications: [grant]});
    assert.deepEqual(verified.records, []); assert.equal(verified.coverage.productionValidatedRecords, 1);
    assert.equal(verified.coverage.documentComplete, false); assert.equal(verified.coverage.fullStreamRevalidatedAtRead, false);
    assert.equal(verified.coverage.qualificationReceiptSha256, grant.qualificationReceiptSha256);
  });
});

test("nonzero close and abort cannot publish inventory and cancellation waits for an already held sidecar write", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), build = c.track(buildDrawingDocumentPooledIndex({...buildOptions(store), nativeTextInventoryQualifications: [inventoryGrant()]}));
    await c.child.footerConsumed.promise; c.child.close(7); await assert.rejects(build.promise);
    assert.equal(store.writes.some(w => w.metadata.kind === "drawing_document_native_text_inventory" || w.metadata.kind === "drawing_document_pooled_index"), false);
  });
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), controller = new AbortController(), build = c.track(buildDrawingDocumentPooledIndex({
      ...buildOptions(store), signal: controller.signal, nativeTextInventoryQualifications: [inventoryGrant()]}));
    await c.child.footerConsumed.promise; controller.abort(new Error("inventory canceled before actual close")); await c.child.killed.promise;
    assert.equal(build.state(), "pending"); c.child.close(); await assert.rejects(build.promise, /cancel|abort/iu);
    assert.equal(store.writes.some(w => w.metadata.kind === "drawing_document_native_text_inventory"), false);
  });
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), entered = deferred(), release = deferred(), controller = new AbortController(); c.cleanup(() => release.resolve());
    store.beforeWrite = async input => {if (input.metadata.kind === "drawing_document_native_text_inventory") {
      c.events.push("sidecar-write-held"); entered.resolve(); await release.promise; c.events.push("sidecar-write-settling");}};
    const build = c.track(buildDrawingDocumentPooledIndex({...buildOptions(store), signal: controller.signal, nativeTextInventoryQualifications: [inventoryGrant()]}));
    await c.child.footerConsumed.promise; c.child.close();
    await Promise.race([entered.promise, build.promise.then(() => {throw new Error("The sidecar write was not reached.");})]);
    assert.equal(build.state(), "pending"); controller.abort(new Error("inventory canceled during actual store write"));
    await nextTurn(); assert.equal(build.state(), "pending");
    release.resolve(); await assert.rejects(build.promise, /cancel|abort/iu);
    assert(c.events.indexOf("sidecar-write-settling") < c.events.indexOf("public-rejected"));
    // A write can have physically settled after cancellation. Its private bytes
    // are not an adopted descriptor: the builder must reject the entire result.
    assert.equal(store.writes.filter(w => w.metadata.kind === "drawing_document_native_text_inventory").length, 1);
    const sidecar = store.writes.find(w => w.metadata.kind === "drawing_document_native_text_inventory")!;
    assert(store.blobs.has(`local://platform-blobs/${store.owner}/${sidecar.collection}/${hash(sidecar.content)}`),
      "the held authorized write actually settled before the canceled builder released its result");
  });
});

test("inventory is opt-in and empty unknown old-P2 or wrong-profile grants fail before any child or index write", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), build = c.track(buildDrawingDocumentPooledIndex(buildOptions(store)));
    await c.child.footerConsumed.promise; c.child.close(); const result = await build.promise;
    assert.equal(result.nativeTextInventory, undefined); assert.equal(store.writes.some(w => w.metadata.kind === "drawing_document_native_text_inventory"), false);
  });
  const unknown = {...inventoryGrant(), producerProfile: "unknown-producer"},
    oldP2 = {...inventoryGrant(), producerProfile: "native-text-directory-producer.v1:complete-line-bookends-exact-footer"},
    anotherProfile = {...inventoryGrant(), parserProfiles: ["pymupdf:unknown-profile"]};
  for (const candidate of [[], [unknown], [oldP2], [anotherProfile]]) await simulated(t, [row(0)], async c => {
    const store = new MemoryStore();
    const invalid = candidate as unknown as DrawingDocumentNativeTextInventoryQualification[];
    const build = c.track(buildDrawingDocumentPooledIndex({...buildOptions(store), nativeTextInventoryQualifications: invalid}));
    await assert.rejects(build.promise, {code: "unsupported_producer"});
    assert.equal(c.events.includes("simulated-spawn"), false); assert.equal(store.writes.length, 0); assert.equal(store.blobs.size, 0);
  });
});

test("inventory source callbacks qualification arrays and store ports remain captured across the first await", options, async t => {
  await simulated(t, [row(0)], async c => {
    const store = new MemoryStore(), entered = deferred(), release = deferred(), grant = inventoryGrant(), originalGrant = structuredClone(grant);
    c.cleanup(() => release.resolve()); let originalLoads = 0, originalRevalidations = 0, replacements = 0;
    const params = {...buildOptions(store), nativeTextInventoryQualifications: [grant],
      loadContent: async () => {originalLoads++; entered.resolve(); await release.promise; return Buffer.from(CONTENT);},
      revalidateSource: async () => {originalRevalidations++;}, signal: new AbortController().signal};
    const build = c.track(buildDrawingDocumentPooledIndex(params)); await entered.promise;
    grant.parserProfiles[0] = "late-profile"; grant.qualificationReceiptSha256 = hash("late grant"); grant.scope = "late scope";
    params.nativeTextInventoryQualifications.length = 0;
    params.sourceSha256 = "b".repeat(64); params.pageNumber = 2; params.expectedBytes = 999;
    params.loadContent = async () => {replacements++; throw new Error("late source must never run");};
    params.revalidateSource = async () => {replacements++; throw new Error("late revalidation must never run");};
    params.runtime.pythonExecutable = "REPLACED-NOT-A-REAL-EXECUTABLE"; params.runtime.memoryLimitMiB = 512;
    const stopped = new AbortController(); stopped.abort(); params.signal = stopped.signal;
    const rejectedStore = new MemoryStore("late-owner"); rejectedStore.beforeWrite = () => {replacements++; throw new Error("late owner cannot write");}; params.blobStore = rejectedStore;
    store.write = async () => {replacements++; throw new Error("late writer cannot run");};
    store.stream = async function* () {replacements++; throw new Error("late reader cannot run");};
    release.resolve(); const invocation = await c.spawned.promise; assert.equal(invocation.executable, "SIMULATED-ONLY-NO-EXECUTABLE");
    await c.child.footerConsumed.promise; c.child.close(); const result = await build.promise;
    assert(result.nativeTextInventory); assert.equal(originalLoads, 1); assert(originalRevalidations >= 3); assert.equal(replacements, 0);
    assert.equal(result.manifest.header.sourceSha256, SHA); assert.equal(result.manifest.header.parserProfile, PROFILE); assert.equal(result.manifest.header.pageNumber, 1);
    const sidecarWrite = store.writes.find(w => w.metadata.kind === "drawing_document_native_text_inventory"); assert(sidecarWrite);
    const body = JSON.parse(sidecarWrite.content.toString("utf8"));
    assert.equal(body.binding.sourceSha256, SHA); assert.equal(body.binding.pageNumber, 1); assert.equal(body.binding.parserProfile, PROFILE);
    assert.equal(body.binding.outerManifestSha256, result.payload.sha256); assert.deepEqual(body.binding.coordinateFrame, result.manifest.coordinateFrame);
    assert.equal(originalGrant.parserProfiles[0], PROFILE); assert.notEqual(originalGrant.qualificationReceiptSha256, grant.qualificationReceiptSha256);
    assert.equal(rejectedStore.writes.length, 0);
  });
});
