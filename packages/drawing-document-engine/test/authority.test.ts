import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {createDrawingDocumentEngine,type PdfSource} from "../src/engine.js";

const content=Buffer.from("%PDF-1.7\nIsolated authority boundary; native parsing is not expected in these denial tests.\n"),sourceSha256=createHash("sha256").update(content).digest("hex");
const source=(authorize:()=>Promise<void>):PdfSource=>({sourceSha256,sizeBytes:content.length,loadContent:async()=>content,authorize});
const engine=()=>createDrawingDocumentEngine({pythonExecutable:"unavailable-isolated-pdf-authority-runtime",memoryLimitMiB:192});

test("PDF metadata and page execution recheck the original host authority after asset verification and before native spawn",async()=>{
  for(const method of ["inspect","page"] as const){
    let checks=0;
    const input=source(async()=>{if(++checks===3)throw Error("Original authority withdrawn at native dispatch");});
    const runtime=engine();
    await assert.rejects(method==="inspect"?runtime.inspect(input):runtime.page(input,{pageNumber:1}),/withdrawn at native dispatch/u);
    assert.equal(checks,3,"Before-read, after-EOF and immediately-before-spawn checks all run");
  }
});
test("PDF streamed indexing refuses dispatch after the original source authority changes",async()=>{
  let checks=0,messages=0;
  await assert.rejects(engine().streamIndex(source(async()=>{if(++checks===3)throw Error("Index source authority revoked before spawn");}),
    {pageNumber:1,onMessage:async()=>{messages++;}}),/revoked before spawn/u);
  assert.equal(checks,3);assert.equal(messages,0);
});
test("queued PDF execution retains its host callback when the caller mutates the source object",async()=>{
  let checks=0,release!:()=>void,entered!:()=>void;
  const waiting=new Promise<void>(done=>{release=done;}),started=new Promise<void>(done=>{entered=done;});
  const input=source(async()=>{checks++;if(checks===1){entered();await waiting;}if(checks===3)throw Error("Captured original callback denied native spawn");});
  const pending=engine().inspect(input);await started;
  input.authorize=async()=>{throw Error("Replacement callback must not run");};release();
  await assert.rejects(pending,/Captured original callback/u);assert.equal(checks,3);
});
