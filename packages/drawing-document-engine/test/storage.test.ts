import assert from "node:assert/strict";
import childProcess from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {syncBuiltinESMExports} from "node:module";
import {test, type TestContext} from "node:test";
import {createDrawingDocumentEngine, readDrawingDocumentIndexManifest, readDrawingDocumentIndexChunk,
  type DrawingDocumentBlobStore} from "../src/index.js";
import {source, text, wire, SHA} from "./fixtures.js";
const actualSpawn = childProcess.spawn;
class MemoryStore implements DrawingDocumentBlobStore {
  readonly blobs = new Map<string, Buffer>();
  readonly writes: Array<{collection: string; fileName: string}> = [];
  async write(input: Parameters<DrawingDocumentBlobStore["write"]>[0]) {
    const bytes = Buffer.from(input.content), sha256 = createHash("sha256").update(bytes).digest("hex");
    const blobRef = `local://platform-blobs/portable-test/${input.collection}/${sha256}`;
    this.blobs.set(blobRef, bytes); this.writes.push({collection: input.collection, fileName: input.fileName});
    return {blobRef, sha256, sizeBytes: bytes.length};
  }
  async *stream(ref: string) {const bytes = this.blobs.get(ref); if (!bytes) throw new Error("missing"); yield bytes.subarray(0, 13); yield bytes.subarray(13);}
}
function substitute(t: TestContext, payload: string) {
  let child: childProcess.ChildProcessWithoutNullStreams | undefined, closed = false;
  t.mock.method(childProcess, "spawn", ((_exe: string, _args: string[], options: object) => {
    // Keep the OS command line bounded even when the streamed fixture spans
    // multiple chunks. The test payload travels over an owned IPC pipe.
    child = actualSpawn(process.execPath, ["-e", "let payload,ended=false;function done(){if(ended&&payload!==undefined)process.stdout.write(payload,()=>process.exit(0));}process.on('message',value=>{payload=value;done();});process.stdin.resume();process.stdin.on('end',()=>{ended=true;done();});"],
      {...options, stdio: ["pipe", "pipe", "pipe", "ipc"]}) as childProcess.ChildProcessWithoutNullStreams;
    child.send!(payload);
    child.once("close", () => {closed = true;}); return child;
  }) as typeof childProcess.spawn); syncBuiltinESMExports();
  t.after(async () => {if (child && child.exitCode === null && child.signalCode === null) {child.kill("SIGKILL"); await once(child, "close");} t.mock.restoreAll(); syncBuiltinESMExports();});
  return {get closed() {return closed;}};
}

test("actual builder streams multiple gzip chunks, seals a small manifest and strict readers reconstruct all rows", async t => {
  const rows = Array.from({length: 330}, (_, i) => text(i, "𠮷" + "x".repeat(650)));
  const process = substitute(t, wire(rows)), store = new MemoryStore(); let revalidations = 0;
  const result = await createDrawingDocumentEngine().buildIndex(source(), {pageNumber: 1, blobStore: store, revalidateSource: async () => {
    revalidations++; assert.equal(process.closed, true);
  }});
  assert.ok(result.manifest.chunks.length >= 2); assert.equal(result.manifest.summary.textCharacters, rows.length * 651);
  assert.equal(revalidations, 2); assert.equal(result.manifest.nativeTextDirectory, undefined);
  const manifest = await readDrawingDocumentIndexManifest(store, result.payload, SHA, 1), actual = [];
  for (const chunk of manifest.chunks) actual.push(...await readDrawingDocumentIndexChunk(store, chunk));
  assert.deepEqual(actual, rows); assert.equal(store.writes.filter(w => w.collection === "tool-result-artifacts").length, 1);
  await assert.rejects(readDrawingDocumentIndexManifest(store, result.payload, "0".repeat(64), 1), /different source/u);
  const first = manifest.chunks[0]!, bytes = store.blobs.get(first.payload.blobRef)!;
  store.blobs.set(first.payload.blobRef, Buffer.concat([bytes, Buffer.from("x")]));
  await assert.rejects(readDrawingDocumentIndexChunk(store, first), /declared size/u);
});

test("source revocation after native close prevents committing a manifest", async t => {
  const process = substitute(t, wire([text(0)])), store = new MemoryStore();
  await assert.rejects(createDrawingDocumentEngine().buildIndex(source(), {pageNumber: 1, blobStore: store,
    revalidateSource: async () => {assert.equal(process.closed, true); throw new Error("source grant revoked");}}), /revoked/u);
  assert.equal(store.writes.some(w => w.collection === "tool-result-artifacts"), false);
});

test("missing footer never commits a manifest or presents a prefix as a complete index", async t => {
  substitute(t, wire([text(0)]).split("\n").slice(0, 2).join("\n") + "\n"); const store = new MemoryStore();
  await assert.rejects(createDrawingDocumentEngine().buildIndex(source(), {pageNumber: 1, blobStore: store, revalidateSource: async () => undefined}), /before completing/u);
  assert.equal(store.writes.some(w => w.collection === "tool-result-artifacts"), false);
});
