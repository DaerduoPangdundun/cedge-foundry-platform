import assert from "node:assert/strict";
import childProcess from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {syncBuiltinESMExports} from "node:module";
import {test, type TestContext} from "node:test";
import {createDrawingDocumentEngine, DrawingDocumentBusyError, DrawingDocumentWorkerError, splitDrawingDocumentVisualParts,
  DRAWING_DOCUMENT_ENGINE_BUNDLE, type DrawingDocumentIndexMessage} from "../src/index.js";
import {drawingDocumentMemoryBudget, enforceDrawingDocumentPeakRss, DrawingDocumentCapacityError} from "../src/memory.js";
import {workerAssetPath} from "../src/runtime.js";
import {FRAME, SOURCE, source, text, wire, inspectOutput} from "./fixtures.js";
const actualSpawn = childProcess.spawn;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const scripts = (payload: string, hold = 0) => `process.stdin.resume();process.stdin.on('end',()=>{process.stdout.write(${JSON.stringify(payload)});setTimeout(()=>process.exit(0),${hold});});`;
function launch(t: TestContext, programs: string[]) {
  const children: childProcess.ChildProcessWithoutNullStreams[] = [], requests: string[][] = [];
  t.mock.method(childProcess, "spawn", ((_python: string, args: string[], options: object) => {
    requests.push(args);
    const script = programs.shift(); if (script === undefined) throw new Error("Unexpected second worker launch.");
    const child = actualSpawn(process.execPath, ["-e", script], {...options, stdio: ["pipe", "pipe", "pipe"]});
    children.push(child); return child;
  }) as typeof childProcess.spawn); syncBuiltinESMExports();
  t.after(async () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) {child.kill("SIGKILL"); await once(child, "close");}
    t.mock.restoreAll(); syncBuiltinESMExports();
  });
  return {children, requests, async started(count = 1) {for (let i = 0; i < 300 && children.length < count; i++) await sleep(5); assert.equal(children.length, count); return children[count - 1]!;}};
}

test("bundle verifies all five fixed Python assets without executing them", async () => {
  for (const operation of ["inspect", "page", "region", "index", "compare_visual"] as const) assert.ok((await workerAssetPath(operation)).endsWith(".py"));
  assert.equal(DRAWING_DOCUMENT_ENGINE_BUNDLE.assets["drawing_document_worker.py"].sha256, "6d0fb71fce60ee63a4bbe949cb6ec6e8b3bcae25b22636106e54186f1a8897e1");
});

test("inspect and index share one slot and retain it until actual OS child close", async t => {
  const l = launch(t, [scripts(inspectOutput, 140), scripts(wire([text(0)]))]), engine = createDrawingDocumentEngine();
  let closed = false, nextLoaded = false;
  const first = engine.inspect(source()); const child = await l.started(); child.once("close", () => {closed = true;});
  const second = engine.streamIndex(source(async () => {nextLoaded = true; assert.equal(closed, true); return SOURCE;}), {pageNumber: 1, onMessage: async () => undefined});
  await sleep(40); assert.equal(nextLoaded, false); assert.equal(l.children.length, 1);
  await first; const result = await second;
  assert.equal(result.textCharacters, 3); assert.equal(nextLoaded, true); assert.equal(l.children.length, 2);
  assert.deepEqual(l.requests[0]!.slice(0, 2), ["-I", "-B"]); assert.deepEqual(l.requests[1]!.slice(0, 2), ["-I", "-B"]);
  assert.match(l.requests[0]![2]!, /drawing_document_worker\.py$/u); assert.match(l.requests[1]![2]!, /drawing_document_index_worker\.py$/u);
});

test("abort blocks the next lazy source until ignored soft kill and real SIGKILL close", async t => {
  const l = launch(t, ["process.stdin.resume();setInterval(()=>{},1000)"]), engine = createDrawingDocumentEngine(), abort = new AbortController();
  let nextLoaded = false, closed = false;
  const first = assert.rejects(engine.inspect(source(), {}, abort.signal), /canceled/u);
  const child = await l.started(), realKill = child.kill.bind(child), signals: string[] = [];
  child.once("close", () => {closed = true;});
  t.mock.method(child, "kill", (signal?: NodeJS.Signals | number) => {signals.push(String(signal ?? "SIGTERM")); return signals.length === 1 ? true : realKill(signal);});
  const second = assert.rejects(engine.page(source(async () => {nextLoaded = true; assert.equal(closed, true); throw new Error("next read only after close");}), {pageNumber: 1}), /only after close/u);
  abort.abort(); await sleep(80); assert.equal(closed, false); assert.equal(nextLoaded, false);
  await Promise.all([first, second]); assert.deepEqual(signals, ["SIGTERM", "SIGKILL"]); assert.equal(closed, true);
});

test("FIFO eight metadata waiters, queued abort and overload do not read sources", async () => {
  const engine = createDrawingDocumentEngine(); let release!: () => void; let loaded = 0;
  const held = new Promise<void>(resolve => {release = resolve;});
  const first = assert.rejects(engine.inspect(source(async () => {await held; throw new Error("first ends without a process");})), /first ends/u);
  const order: number[] = [], abort = new AbortController();
  const queued = Array.from({length: 8}, (_, i) => assert.rejects(engine.page(source(async () => {
    loaded++; order.push(i); throw new Error("queued lazy read");
  }), {pageNumber: 1}, i === 3 ? abort.signal : undefined), i === 3 ? /queued cancel/u : /queued lazy read/u));
  await assert.rejects(engine.inspect(source(async () => {loaded++; return SOURCE;})), DrawingDocumentBusyError);
  assert.equal(loaded, 0); abort.abort(new Error("queued cancel")); release();
  await Promise.all([first, ...queued]); assert.deepEqual(order, [0, 1, 2, 4, 5, 6, 7]); assert.equal(loaded, 7);
});

test("wrong SHA and combined input over cap fail before a process is spawned", async t => {
  const l = launch(t, []), engine = createDrawingDocumentEngine();
  await assert.rejects(engine.inspect({...source(), sourceSha256: "0".repeat(64)}), /changed during/u);
  const huge = {...source(async () => {throw new Error("must not load");}), sizeBytes: 20 * 1024 * 1024};
  assert.throws(() => engine.compareVisual({primary: {source: huge, pageNumber: 1, expectedFrame: {...FRAME, cropBox: [...FRAME.cropBox]}},
    secondary: {source: huge, pageNumber: 1, expectedFrame: {...FRAME, cropBox: [...FRAME.cropBox]}}, pairingConfirmed: true, matrix: [1,0,0,1,0,0]}), /combined input/u);
  assert.equal(l.children.length, 0);
});

test("streaming sink backpressure preserves order and a footer waits for true child close", async t => {
  const l = launch(t, [scripts(wire([text(0), text(1)]), 150)]), engine = createDrawingDocumentEngine();
  let release!: () => void, blocked!: () => void, closed = false, settled = false;
  const barrier = new Promise<void>(resolve => {release = resolve;}), entered = new Promise<void>(resolve => {blocked = resolve;});
  const received: DrawingDocumentIndexMessage[] = [];
  const run = engine.streamIndex(source(), {pageNumber: 1, onMessage: async message => {
    received.push(message); if (message.type === "record" && message.record.ordinal === 0) {blocked(); await barrier;}
  }}).then(result => {settled = true; assert.equal(closed, true); return result;});
  const child = await l.started(); child.once("close", () => {closed = true;});
  await entered; await sleep(20); assert.equal(received.length, 2); assert.equal(settled, false);
  release(); await run; assert.deepEqual(received.map(m => m.type), ["header", "record", "record", "summary"]);
});

test("cancel interrupts a permanently blocked index sink and still waits for actual close", async t => {
  const l = launch(t, [scripts(wire([text(0)]), 10_000)]), engine = createDrawingDocumentEngine(), abort = new AbortController();
  let entered!: () => void, consumerSignal: AbortSignal | undefined, closed = false;
  const blocked = new Promise<void>(resolve => {entered = resolve;});
  const run = assert.rejects(engine.streamIndex(source(), {pageNumber: 1, onMessage: async (message, signal) => {
    if (message.type === "record") {consumerSignal = signal; entered(); await new Promise(() => undefined);}
  }}, abort.signal), /canceled/u).then(() => assert.equal(closed, true));
  (await l.started()).once("close", () => {closed = true;});
  await blocked; abort.abort(); await run; assert.equal(consumerSignal?.aborted, true);
});

for (const [label, payload] of [
  ["wrong source", wire().replace(source().sourceSha256, "0".repeat(64))],
  ["missing footer", JSON.stringify({type: "record", record: text(0)}) + "\n"],
  ["data after footer", wire() + JSON.stringify({type: "record", record: text(0)}) + "\n"],
  ["wrong Unicode scalar footer", wire([text(0)]).replace('"textCharacters":3', '"textCharacters":4')]
] as const) test(`strict stream rejects ${label} and releases only after close`, async t => {
  const l = launch(t, [scripts(payload)]); let closed = false;
  const run = assert.rejects(createDrawingDocumentEngine().streamIndex(source(), {pageNumber: 1, onMessage: async () => undefined}));
  (await l.started()).once("close", () => {closed = true;}); await run; assert.equal(closed, true);
});

test("bounded worker codes are retained without exposing stderr", async t => {
  launch(t, [scripts(JSON.stringify({ok: false, code: "fixed_sampling_limit", error: "Fixed density exceeds the safe grid."}) + "\n")]);
  await assert.rejects(createDrawingDocumentEngine().inspect(source()), (e: unknown) => e instanceof DrawingDocumentWorkerError && e.code === "fixed_sampling_limit");
});

test("visual helper validates every PNG part, ordering, byte count and seal", () => {
  const signature = Buffer.from([137,80,78,71,13,10,26,10]);
  const parts = ["primary", "secondary_aligned", "difference"].map((role, i) => {
    const image = Buffer.alloc(33); signature.copy(image); image.writeUInt32BE(13, 8); image.write("IHDR", 12); image.writeUInt32BE(16, 16); image.writeUInt32BE(16, 20); image[32] = i;
    return {role, image, sizeBytes: image.length, sha256: createHash("sha256").update(image).digest("hex")};
  });
  const image = Buffer.concat(parts.map(p => p.image)), response = {metadata: {pixelWidth: 16, pixelHeight: 16, render: {sizeBytes: image.length, parts: parts.map(({image: _image, ...p}) => p)}}, image};
  assert.equal(splitDrawingDocumentVisualParts(response).length, 3);
  const broken = structuredClone(response.metadata); broken.render.parts[1]!.sha256 = "0".repeat(64);
  assert.throws(() => splitDrawingDocumentVisualParts({metadata: broken, image}), /failed its seal/u);
  assert.throws(() => splitDrawingDocumentVisualParts({metadata: response.metadata, image: Buffer.concat([image, Buffer.from("x")])}));
});

test("fixed memory configuration preserves Linux RSS gates without claiming Windows enforcement", () => {
  assert.equal(drawingDocumentMemoryBudget(1024, undefined, 192).rssLimitBytes, 128 * 1024 * 1024);
  assert.throws(() => enforceDrawingDocumentPeakRss({peakRssKiB: 128 * 1024 + 1}, 128 * 1024 * 1024, "linux"), DrawingDocumentCapacityError);
  assert.doesNotThrow(() => enforceDrawingDocumentPeakRss({}, 1, "win32"));
  assert.throws(() => createDrawingDocumentEngine({memoryLimitMiB: 1024}));
  assert.throws(() => createDrawingDocumentEngine({pythonExecutable: ""}));
});

for(const [label,document] of [
  ["missing document",undefined],
  ["wrong parser",{parser:"other",parserVersion:DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf}],
  ["missing version",{parser:"pymupdf"}],
  ["wrong version",{parser:"pymupdf",parserVersion:"1.26.7"}]
] as const)test(`binary response rejects ${label} at the receiver`,async t=>{
  // Controlled Node wire producers test the receiver, independently of actual Python qualification.
  const payload=JSON.stringify({ok:true,document,resourceUsage:{peakRssKiB:1024}})+"\n";
  launch(t,[scripts(payload)]);
  await assert.rejects(createDrawingDocumentEngine().inspect(source()),
    error=>error instanceof DrawingDocumentWorkerError&&error.code==="renderer_unavailable");
});

test("binary close receipt runs after actual close and its refusal withholds the native result",async t=>{
  const l=launch(t,[scripts(inspectOutput,120)]),engine=createDrawingDocumentEngine();let receipts=0;
  const denied=new Error("The native owner lost its lease before receipt commit");
  const run=assert.rejects(engine.inspect({...source(),onWorkerClosed:async()=>{
    receipts++;const child=l.children[0]!;assert(child.exitCode!==null||child.signalCode!==null);throw denied;
  }}),error=>error===denied);
  await l.started();await sleep(30);assert.equal(receipts,0);await run;assert.equal(receipts,1);
});

test("failed index close notifies once and preserves cancellation after real OS closure",async t=>{
  const l=launch(t,["process.stdin.resume();setInterval(()=>{},1000)"]),engine=createDrawingDocumentEngine(),abort=new AbortController();let receipts=0;
  const run=assert.rejects(engine.streamIndex({...source(),onWorkerClosed:async()=>{
    receipts++;const child=l.children[0]!;assert(child.exitCode!==null||child.signalCode!==null);
  }},{pageNumber:1,onMessage:async()=>undefined},abort.signal),/canceled/u);
  await l.started();assert.equal(receipts,0);abort.abort();await run;assert.equal(receipts,1);
});
