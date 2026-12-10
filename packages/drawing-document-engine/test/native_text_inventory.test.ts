import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {setImmediate as nextTurn} from "node:timers/promises";
import test from "node:test";
import type {DrawingDocumentBlobStore} from "../src/blob_store.js";
import type {DrawingDocumentIndexHeader, DrawingDocumentIndexRecord, DrawingDocumentIndexSummary, DrawingDocumentTextRecord} from "../src/index_types.js";
import type {DrawingDocumentPooledIndexManifest} from "../src/pooled_index.js";
import {pdfIndexFrame} from "../src/index_storage.js";
import {serializeDrawingDocumentClipPathPoolRecord as canonical} from "../src/clip_path_pool.js";
import {drawingDocumentClipPoolStorageNamespace} from "../src/clip_pool_storage.js";
import {DRAWING_DOCUMENT_NATIVE_TEXT_INVENTORY_PRODUCER as PROFILE, createDrawingDocumentNativeTextInventoryProducer as producer,
  readDrawingDocumentNativeTextInventory as read, requireDrawingDocumentNativeTextInventoryQualification as requireQualification,
  type DrawingDocumentNativeTextInventoryDescriptor as Descriptor,
  type DrawingDocumentNativeTextInventoryQualification as Qualification, type DrawingDocumentNativeTextInventoryFinishOptions} from "../src/native_text_inventory.js";

// Synthetic protocol/storage controls. These records are not parser/PDF output;
// this test-only operator qualification must never be installed as a grant.
const SOURCE = "a".repeat(64), PARSER = "synthetic:native-text-inventory-tests-only", options = {concurrency: false, timeout: 10_000} as const;
const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const header = (): DrawingDocumentIndexHeader => ({type: "header", schemaVersion: "drawing-document-index.v1", parserProfile: PARSER,
  parserVersion: "synthetic", sourceSha256: SOURCE, pageNumber: 1, pageCount: 1,
  coordinateFrame: {coordinateSystem: "page-points-y-up", pageNumber: 1, width: 100, height: 100, rotation: 0, cropBox: [0, 0, 100, 100]},
  metadata: {synthetic: true}});
function row(kind: DrawingDocumentIndexRecord["kind"], ordinal: number): DrawingDocumentIndexRecord {
  const base = {kind, id: `${kind}:${ordinal}`, ordinal, bounds: [-0, 1, 20, 10] as [number, number, number, number], layer: "fixture",
    nativeSequence: ordinal, clipLevel: -1, contextIds: ["context:fixture"], quantityEligible: false as const};
  if (kind === "text") return {...base, kind, id: "pdf-text:" + digest(JSON.stringify(["drawing-document-index.v1", SOURCE, 1, PARSER, "text", 0, 0, ordinal, 0])),
    text: "Ａ😀", font: "Fixture", fontSize: 6, flags: 0, color: 0, origin: [-0, 1], direction: [1, -0], writingMode: 0,
    blockNumber: 0, lineNumber: 0, spanNumber: ordinal, partNumber: 0,
    glyphs: [{unicode: "Ａ", origin: [-0, 1], bounds: [-0, 1, 10, 10]}, {unicode: "😀", origin: [10, 1], bounds: [10, 1, 20, 10], synthetic: false}]};
  if (kind === "context") return {...base, kind, contextType: "clip", opacity: 0.5};
  if (kind === "image") return {...base, kind, xref: 1, pixelWidth: 1, pixelHeight: 1, transform: [1, 0, 0, 1, 0, 0]};
  return {...base, kind, pathId: "path:" + ordinal, segmentIndex: 0, shape: "line", points: [[-0, 1], [20, 10]],
    style: {type: "s", stroke: [0, 0, 0], fill: null, width: 1, strokeOpacity: 1, fillOpacity: 1, dash: "[] 0",
      lineCap: [0, 0, 0], lineJoin: 0, closePath: false, evenOdd: false}};
}
function deferred() {let resolve!: () => void; const promise = new Promise<void>(done => {resolve = done;}); return {promise, resolve};}
class MemoryStore implements DrawingDocumentBlobStore {
  readonly blobs = new Map<string, Buffer>(); readonly reads: string[] = []; readonly writes: Parameters<DrawingDocumentBlobStore["write"]>[0][] = [];
  activeReaders = 0; beforeRead?: (ref: string) => Promise<void>; beforeWrite?: (value: Parameters<DrawingDocumentBlobStore["write"]>[0]) => Promise<void> | void;
  constructor(readonly owner = "inventory-test-owner") {}
  async write(value: Parameters<DrawingDocumentBlobStore["write"]>[0]) {this.writes.push(value); await this.beforeWrite?.(value);
    const bytes = Buffer.from(value.content), sha256 = digest(bytes), blobRef = `local://platform-blobs/${this.owner}/${value.collection}/${sha256}`;
    this.blobs.set(blobRef, bytes); return {blobRef, sha256, sizeBytes: bytes.length};}
  async *stream(ref: string) {this.activeReaders++; this.reads.push(ref);
    try {await this.beforeRead?.(ref); const bytes = this.blobs.get(ref); assert.ok(bytes, "missing owned blob"); yield Buffer.from(bytes);} finally {this.activeReaders--;}}
}
const grant = (): Qualification => ({schemaVersion: "drawing-document-native-text-inventory-qualification.v1", status: "producer_contract_qualified",
  producerProfile: PROFILE, indexSchema: "drawing-document-index.v2", parserProfiles: [PARSER], qualificationReceiptSha256: "e".repeat(64),
  verification: "validated-original-production-stream", scope: "Synthetic tests only; not a runtime producer grant."});
async function fixture(records: DrawingDocumentIndexRecord[], change?: (manifest: DrawingDocumentPooledIndexManifest) => void) {
  const store = new MemoryStore(), h = header(), counts = {vector: 0, clip: 0, context: 0, image: 0, text: 0}; let scalars = 0;
  const lines = records.map(r => {counts[r.kind]++; if (r.kind === "text") scalars += [...r.text].length; return canonical(r) + "\n";});
  const summary: DrawingDocumentIndexSummary = {type: "summary", recordCount: records.length, pathCount: counts.vector + counts.clip,
    segmentCount: counts.vector, clipCount: counts.clip, contextCount: counts.context, imageCount: counts.image, textCount: counts.text, textCharacters: scalars,
    unsupportedItemCount: 0, complete: true, geometryComplete: true, clippingComplete: true, textComplete: true,
    coverageScope: "synthetic all-native stream,not visible-page proof", fallbackReasons: [], resourceUsage: {peakRssKiB: 5, cpuSeconds: 0}};
  const manifest: DrawingDocumentPooledIndexManifest = {schemaVersion: "drawing-document-index.v2", header: h, coordinateFrame: pdfIndexFrame(SOURCE, h.coordinateFrame), summary,
    storage: {schemaVersion: "drawing-document-clip-pool-storage.v2", recordCount: records.length, expandedBytes: Buffer.byteLength(lines.join("")),
      logicalRecordsSha256: digest(lines.join("")), chunkCount: records.length ? 1 : 0,
      payload: {kind: "tool_result_artifact", blobRef: `local://platform-blobs/${store.owner}/tool-result-artifacts/${"b".repeat(64)}`,
        sha256: "b".repeat(64), sizeBytes: 1, mediaType: "application/json"}}, quantityEligible: false};
  change?.(manifest);
  const bytes = Buffer.from(JSON.stringify(manifest)), saved = await store.write({collection: "tool-result-artifacts", content: bytes, fileName: "outer.json", mediaType: "application/json", metadata: {synthetic: true}});
  const outerPayload = {kind: "tool_result_artifact" as const, ...saved, mediaType: "application/json" as const};
  const finish: DrawingDocumentNativeTextInventoryFinishOptions = {outerManifest: manifest, outerPayload,
    storageLogicalRecordsSha256: manifest.storage.logicalRecordsSha256, blobStore: store, revalidateSource: async () => {}};
  const makeProducer = () => {const p = producer({header: h}); for (const r of records) p.add(r); return p;};
  return {store, manifest, outerPayload, finish, makeProducer};
}
async function ready(records: DrawingDocumentIndexRecord[] = [row("vector", 0), row("text", 1)]) {
  const f = await fixture(records), descriptor = await f.makeProducer().finish(f.finish); assert.ok(descriptor); return {...f, descriptor};
}
function request(f: Awaited<ReturnType<typeof ready>>) {return {store: f.store, descriptor: f.descriptor, expectedOuterPayload: f.outerPayload,
  expectedManifest: f.manifest, namespace: drawingDocumentClipPoolStorageNamespace(f.outerPayload.blobRef), qualifications: [grant()]};}
function reseal(f: Awaited<ReturnType<typeof ready>>, mutate: (value: Record<string, unknown>) => void): Descriptor {
  const body = JSON.parse(f.store.blobs.get(f.descriptor.payload.blobRef)!.toString("utf8")); mutate(body);
  const bytes = Buffer.from(JSON.stringify(body)), sha256 = digest(bytes), blobRef = `local://platform-blobs/${f.store.owner}/pdf-native-text-inventory/${sha256}`;
  f.store.blobs.set(blobRef, bytes); return {...f.descriptor, payload: {...f.descriptor.payload, blobRef, sha256, sizeBytes: bytes.length}};
}

test("all kinds,Unicode,negativezero andevery text field survive while geometry flags remain false", options, async () => {
  const records = [row("vector", 0), row("context", 1), row("clip", 2), row("image", 3), row("text", 4)];
  const f = await fixture(records, m => {m.summary.complete = false; m.summary.geometryComplete = false; m.summary.clippingComplete = false; m.summary.unsupportedItemCount = 1;});
  const p = f.makeProducer(), original = structuredClone(records[4]); (records[4] as DrawingDocumentTextRecord).text = "caller mutation after add";
  const descriptor = await p.finish(f.finish); assert.ok(descriptor);
  const result = await read(request({...f, descriptor})); assert.deepEqual(result.records, [original]);
  assert.equal(Object.is(result.records[0]!.bounds[0], -0), true); assert.equal(result.summary.geometryComplete, false);
  assert.equal(result.coverage.productionValidatedRecords, 5); assert.equal(result.coverage.validatedTextRecords, 1);
  assert.equal(result.coverage.fullStreamRevalidatedAtRead, false); assert.equal(result.coverage.documentComplete, false);
  assert.equal(result.coverage.qualificationReceiptSha256, grant().qualificationReceiptSha256); assert.equal("qualificationReceiptSha256" in descriptor, false);
  assert.equal(f.store.reads.some(ref => ref.includes("clip-pool")), false); assert.equal(f.store.activeReaders, 0);
});
test("zero text is independently bound to the full stream/footer rather than inferred from summary", options, async () => {
  const f = await ready([row("clip", 0), row("context", 1)]), r = await read(request(f));
  assert.deepEqual(r.records, []); assert.equal(r.coverage.productionValidatedRecords, 2); assert.equal(r.coverage.validatedTextRecords, 0);
  const p = producer({header: header()}); await assert.rejects(p.finish(f.finish), /counters|canonical/u); assert.equal(f.store.writes.length, 2);
});
test("513text overflow produces no sidecar andstill verifies the remaining whole stream", options, async () => {
  const records = Array.from({length: 513}, (_, i) => row("text", i)); records.push(row("vector", records.length));
  const f = await fixture(records); assert.equal(await f.makeProducer().finish(f.finish), null); assert.equal(f.store.writes.length, 1);
});
test("serialized2MiB inventory overflow returns null without partial writes", options, async () => {
  const records = Array.from({length: 300}, (_, i) => {const r = row("text", i) as DrawingDocumentTextRecord; delete r.glyphs; r.text = "a".repeat(8000); return r;});
  const f = await fixture(records); assert.equal(await f.makeProducer().finish(f.finish), null); assert.equal(f.store.writes.length, 1);
});
test("missing order,source-derived ID,glyph,exact counters andcanonical storage mismatches fail", options, async () => {
  assert.throws(() => producer({header: header()}).add(row("vector", 1)), /order/u);
  const id = row("text", 0) as DrawingDocumentTextRecord; id.id = "pdf-text:" + "c".repeat(64); assert.throws(() => producer({header: header()}).add(id), /lineage/u);
  const glyph = row("text", 0) as DrawingDocumentTextRecord; glyph.glyphs![0]!.unicode = "x"; assert.throws(() => producer({header: header()}).add(glyph), /glyph/u);
  const dup = producer({header: header()}), first = row("text", 0) as DrawingDocumentTextRecord; dup.add(first);
  assert.throws(() => dup.add({...first, ordinal: 1}), /Duplicate/u);
  for (const change of [(m: DrawingDocumentPooledIndexManifest) => {m.summary.segmentCount++;},
    (m: DrawingDocumentPooledIndexManifest) => {m.summary.textCharacters++;},
    (m: DrawingDocumentPooledIndexManifest) => {m.storage.logicalRecordsSha256 = "f".repeat(64);}]) {
    const f = await fixture([row("vector", 0), row("text", 1)], change); await assert.rejects(f.makeProducer().finish(f.finish)); assert.equal(f.store.writes.length, 1);
  }
});
test("missing,legacy,crossprofile,duplicate ormalformed operator qualifications reject before IO", options, async () => {
  const f = await ready();
  const originalGrant = grant(), captured = requireQualification(PARSER, [originalGrant]);
  originalGrant.parserProfiles = ["late-mutation"]; originalGrant.qualificationReceiptSha256 = "f".repeat(64);
  assert.deepEqual(captured.parserProfiles, [PARSER]); assert.equal(captured.qualificationReceiptSha256, "e".repeat(64));
  const wrong = (field: string, value: unknown) => [{...grant(), [field]: value}] as Qualification[];
  for (const qualifications of [[], wrong("indexSchema", "drawing-document-index.v1"), wrong("producerProfile", "native-text-directory-producer.v1:complete-line-bookends-exact-footer"),
    wrong("qualificationReceiptSha256", "bad"), wrong("parserProfiles", ["other-profile"]), wrong("scope", " "), [grant(), grant()], wrong("extra", true)]) {
    assert.throws(() => requireQualification(PARSER, qualifications), error => (error as {code?: string}).code === "unsupported_producer");
    f.store.reads.length = 0; await assert.rejects(read({...request(f), qualifications}), error => (error as {code?: string}).code === "unsupported_producer"); assert.deepEqual(f.store.reads, []);
  }
});
test("outer/source/profile/frame/footer/inner/fullhash andnamespace bindings cannot be moved", options, async () => {
  const f = await ready();
  await assert.rejects(read({...request(f), namespace: "local://platform-blobs/other-owner"}));
  const modifications = [(m: DrawingDocumentPooledIndexManifest) => {m.header.sourceSha256 = "c".repeat(64);},
    (m: DrawingDocumentPooledIndexManifest) => {m.header.parserProfile = "other";},
    (m: DrawingDocumentPooledIndexManifest) => {m.coordinateFrame.width++;},
    (m: DrawingDocumentPooledIndexManifest) => {m.summary.textComplete = false;},
    (m: DrawingDocumentPooledIndexManifest) => {m.storage.payload.sha256 = "f".repeat(64);},
    (m: DrawingDocumentPooledIndexManifest) => {m.storage.logicalRecordsSha256 = "f".repeat(64);}];
  for (const change of modifications) {const manifest = structuredClone(f.manifest); change(manifest); await assert.rejects(read({...request(f), expectedManifest: manifest}));}
  const payload = {...f.outerPayload, sha256: "0".repeat(64), blobRef: f.outerPayload.blobRef.replace(f.outerPayload.sha256, "0".repeat(64))};
  await assert.rejects(read({...request(f), expectedOuterPayload: payload})); assert.equal(f.store.activeReaders, 0);
});
test("strict sidecar schema,record/scalar completeness andtext seals failclosed", options, async () => {
  const f = await ready([row("text", 0), row("text", 1)]);
  for (const mutate of [(b: Record<string, unknown>) => {b.extra = true;}, (b: Record<string, unknown>) => {b.records = [];},
    (b: Record<string, unknown>) => {b.textRecordsSha256 = "f".repeat(64);}, (b: Record<string, unknown>) => {b.textRecordBytes = 2;},
    (b: Record<string, unknown>) => {b.records = [(b.records as unknown[])[0], (b.records as unknown[])[0]];},
    (b: Record<string, unknown>) => {(b.binding as Record<string, unknown>).outerManifestSha256 = "f".repeat(64);}]) {
    await assert.rejects(read({...request(f), descriptor: reseal(f, mutate)}));
  }
  await assert.rejects(read({...request(f), descriptor: {...f.descriptor, qualificationReceiptSha256: grant().qualificationReceiptSha256} as Descriptor}));
});
test("every read reopens sealed bytes;corruption ormissing inventory cannot use prior success", options, async () => {
  const f = await ready(); await read(request(f)); f.store.blobs.get(f.descriptor.payload.blobRef)![0] ^= 1;
  await assert.rejects(read(request(f))); f.store.blobs.delete(f.descriptor.payload.blobRef); await assert.rejects(read(request(f))); assert.equal(f.store.activeReaders, 0);
});
test("finish snapshots origin/ports beforeawait andrejects postwrite byte mutation", options, async () => {
  const f = await fixture([row("text", 0)]), p = f.makeProducer();
  const originalWrite = f.store.write.bind(f.store), running = p.finish(f.finish);
  f.finish.outerManifest.header.sourceSha256 = "f".repeat(64); f.finish.storageLogicalRecordsSha256 = "f".repeat(64);
  f.store.write = async () => {throw new Error("late replacement must not be used");};
  const descriptor = await running; assert.ok(descriptor); f.store.write = originalWrite;
  const g = await fixture([row("text", 0)]); g.store.beforeWrite = value => {value.content[0] = 32;};
  await assert.rejects(g.makeProducer().finish(g.finish), /sealed bytes/u);
});
test("cancel keeps finish pending until the actual heldwrite settles andpublishes no descriptor", options, async () => {
  const f = await fixture([row("text", 0)]), entered = deferred(), release = deferred(), p = f.makeProducer();
  f.store.beforeWrite = async () => {entered.resolve(); await release.promise;};
  const finishing = p.finish(f.finish); finishing.catch(() => {}); await entered.promise;
  let canceled = false; const draining = p.cancel().then(() => {canceled = true;}); await nextTurn(); assert.equal(canceled, false);
  release.resolve(); await assert.rejects(finishing); await draining; assert.equal(canceled, true);
  assert.throws(() => p.add(row("vector", 1))); assert.equal(f.store.activeReaders, 0);
});
test("resolver captures authority beforeawait;abort waits forhelditerator cleanup", options, async () => {
  const f = await ready(), entered = deferred(), release = deferred(), value = request(f);
  f.store.beforeRead = async () => {entered.resolve(); await release.promise;};
  const reading = read(value); await entered.promise;
  value.expectedManifest.summary.textCount = 99; value.qualifications[0]!.qualificationReceiptSha256 = "f".repeat(64);
  value.descriptor.recordCount = 999; f.store.beforeRead = undefined; release.resolve(); const result = await reading;
  assert.equal(result.coverage.qualificationReceiptSha256, "e".repeat(64)); assert.equal(result.records.length, 1);
  const g = await ready(), a = deferred(), b = deferred(), controller = new AbortController();
  g.store.beforeRead = async () => {a.resolve(); await b.promise;}; let settled = false;
  const aborting = read({...request(g), signal: controller.signal}).finally(() => {settled = true;}); aborting.catch(() => {}); await a.promise;
  controller.abort(); await nextTurn(); assert.equal(settled, false); b.resolve(); await assert.rejects(aborting); assert.equal(g.store.activeReaders, 0);
});
