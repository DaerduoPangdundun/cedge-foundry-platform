import assert from "node:assert/strict";
import childProcess from "node:child_process";
import {createHash} from "node:crypto";
import {EventEmitter} from "node:events";
import {syncBuiltinESMExports} from "node:module";
import {PassThrough, Writable} from "node:stream";
import type {TestContext} from "node:test";
import type {PdfSource, PdfRegionOptions} from "../src/engine.js";

export const SOURCE = Buffer.from("%PDF-1.7\nSYNTHETIC-REGION-TRANSPORT-ONLY-NOT-A-REAL-PDF");
export const hash = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
export const SHA = hash(SOURCE);
export const source = (loadContent: PdfSource["loadContent"] = async () => Buffer.from(SOURCE)): PdfSource =>
  ({sourceSha256: SHA, sizeBytes: SOURCE.length, loadContent});
export function deferred<T = void>() {let resolve!: (value: T) => void; const promise = new Promise<T>(r => {resolve = r;}); return {promise, resolve};}
export const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));
export function regionFixture() {
  const options: PdfRegionOptions = {pageNumber: 1, rotation: 0,
    expectedFrame: {coordinateSystem: "page-points-y-up", pageNumber: 1, width: 100, height: 80, rotation: 0, cropBox: [0,0,100,80]},
    roi: [10,20,30,40], maxEdge: 960, maxDpi: 600, pixelsPerPagePoint: 2};
  // PNG-shaped transport fixture only. No decoder, PDF or native process runs.
  const image = Buffer.alloc(33); Buffer.from([137,80,78,71,13,10,26,10]).copy(image);
  image.writeUInt32BE(13,8); image.write("IHDR",12); image.writeUInt32BE(40,16); image.writeUInt32BE(40,20);
  const metadata = {ok: true, kind: "drawing_document_region", schemaVersion: 1, sourceSha256: SHA, parserVersion: "1.27.2.3",
    coordinateFrame: structuredClone(options.expectedFrame), roi: [...options.roi],
    render: {pixelWidth: 40, pixelHeight: 40, sizeBytes: image.length, sha256: hash(image), scale: 2,
      imageToPage: [.5,0,0,-.5,10,40], pageBounds: [10,20,30,40]}, resourceUsage: {peakRssKiB: 1024}};
  return {options, image, metadata, output: Buffer.concat([Buffer.from(JSON.stringify(metadata)+"\n"),image])};
}

export class ControlledRegionChild extends EventEmitter {
  readonly stdout = new PassThrough(); readonly stderr = new PassThrough();
  readonly input: Buffer[] = []; readonly responseBuffered = deferred(); readonly signals: string[] = [];
  readonly stdin: Writable; closed = false; exited = false;
  constructor(readonly output: Buffer, readonly events: string[], readonly label: string) {
    super(); const self = this;
    this.stdin = new Writable({write(chunk, _encoding, callback) {self.input.push(Buffer.from(chunk)); callback();},
      final(callback) {self.stdout.write(self.output, () => {self.events.push(self.label+":stdout-consumed");self.responseBuffered.resolve();});callback();}});
  }
  kill(signal?: NodeJS.Signals) {this.signals.push(signal??"SIGTERM");this.events.push(this.label+":kill:"+(signal??"SIGTERM"));return true;}
  exitOnly(code = 0) {if (!this.exited) {this.exited=true;this.events.push(this.label+":exit");this.emit("exit",code,null);}}
  close(code = 0) {if (this.closed) return;this.exitOnly(code);this.closed=true;this.stdout.end();this.stderr.end();this.events.push(this.label+":close");this.emit("close",code,null);}
  request() {const bytes=Buffer.concat(this.input), newline=bytes.indexOf(10);assert.ok(newline>0);return {value:JSON.parse(bytes.subarray(0,newline).toString("utf8")),source:bytes.subarray(newline+1)};}
}

export async function controlledRegion(t: TestContext, outputs: Buffer[], run: (control: {
  children: ControlledRegionChild[]; events: string[]; invocations: {executable:string;args:string[]}[];
  started(index:number, promise?:Promise<unknown>):Promise<ControlledRegionChild>;
  track<T>(promise:Promise<T>):{promise:Promise<T>;state():string}; cleanup(callback:()=>void):void;
}) => Promise<void>) {
  const original=childProcess.spawn,children:ControlledRegionChild[]=[],events:string[]=[],invocations:{executable:string;args:string[]}[]=[],
    waiting=new Map<number,ReturnType<typeof deferred<ControlledRegionChild>>>(), pending:Promise<unknown>[]=[],cleanups:(()=>void)[]=[];
  let peak=0;
  t.mock.method(childProcess,"spawn",((executable:string,args:string[])=>{
    assert.ok(children.length<outputs.length,"No unplanned native child may start.");
    const index=children.length,child=new ControlledRegionChild(outputs[index]!,events,"child"+index);children.push(child);
    invocations.push({executable,args:[...args]});events.push("child"+index+":spawn");peak=Math.max(peak,children.filter(c=>!c.closed).length);
    waiting.get(index)?.resolve(child);return child;
  }) as unknown as typeof childProcess.spawn);syncBuiltinESMExports();
  try {await run({children,events,invocations,
    started(index,promise) {if(children[index])return Promise.resolve(children[index]);let d=waiting.get(index);if(!d){d=deferred<ControlledRegionChild>();waiting.set(index,d);}return promise?Promise.race([d.promise,promise.then(()=>{throw new Error("Request ended before expected controlled child.");})]):d.promise;},
    track<T>(promise:Promise<T>){let state="pending";const observed=promise.then(v=>{state="resolved";events.push("public:resolved");return v;},e=>{state="rejected";events.push("public:rejected");throw e;});observed.catch(()=>{});pending.push(observed);return{promise:observed,state:()=>state};},
    cleanup(callback){cleanups.push(callback);}
  });}
  finally {for(const cleanup of cleanups)cleanup();for(const child of children)child.close(1);await Promise.allSettled(pending);t.mock.restoreAll();syncBuiltinESMExports();
    assert.equal(childProcess.spawn,original);assert.ok(children.every(c=>c.closed));
    t.diagnostic(JSON.stringify({actualNativeChildren:0,simulatedChildren:children.length,simulatedCloses:children.filter(c=>c.closed).length,peakSimulatedActive:peak,events}));}
}
