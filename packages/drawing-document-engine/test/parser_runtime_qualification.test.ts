import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import test from "node:test";
import {createDrawingDocumentEngine,DRAWING_DOCUMENT_ENGINE_BUNDLE,DrawingDocumentWorkerError} from "../src/index.js";

const qualified=process.env.DRAWING_DOCUMENT_TEST_QUALIFIED_PYTHON;
const mismatched=process.env.DRAWING_DOCUMENT_TEST_MISMATCHED_PYTHON;
const enabled=Boolean(qualified&&mismatched);
const version=(python:string)=>execFileSync(python,["-I","-B","-c","import pymupdf; print(pymupdf.VersionBind)"],{encoding:"utf8",timeout:30_000,windowsHide:true}).trim();
const fixture=()=>execFileSync(qualified!,["-I","-B","-c",'import sys,pymupdf; d=pymupdf.open(); p=d.new_page(width=200,height=100); p.insert_text((10,20),"SYNTHETIC PARSER QUALIFICATION"); sys.stdout.buffer.write(d.tobytes(garbage=4,deflate=True))'],{timeout:30_000,windowsHide:true,maxBuffer:1024*1024});
for(const operation of ["inspect","page"] as const){
  test(`actual qualified Python accepts ${operation} with one close receipt`,{skip:!enabled},async()=>{
    assert.equal(version(qualified!),DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf);
    const bytes=fixture();let closed=0;const source={sourceSha256:createHash("sha256").update(bytes).digest("hex"),sizeBytes:bytes.length,loadContent:async()=>bytes,onWorkerClosed:async()=>{closed++;}};
    const engine=createDrawingDocumentEngine({pythonExecutable:qualified!});
    const output=operation==="inspect"?await engine.inspect(source):await engine.page(source,{pageNumber:1});
    assert.equal((output.metadata.document as Record<string,unknown>).parserVersion,DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf);assert.equal(closed,1);
    if(operation==="page")assert(output.image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));else assert.equal(output.image.length,0);
  });
  test(`actual different Python parser rejects ${operation} after close without a result`,{skip:!enabled},async()=>{
    const actual=version(mismatched!);assert.notEqual(actual,DRAWING_DOCUMENT_ENGINE_BUNDLE.python.pymupdf,"Requires a real differently installed parser, not spoofed metadata");
    const bytes=fixture();let closed=0;const source={sourceSha256:createHash("sha256").update(bytes).digest("hex"),sizeBytes:bytes.length,loadContent:async()=>bytes,onWorkerClosed:async()=>{closed++;}};
    const engine=createDrawingDocumentEngine({pythonExecutable:mismatched!});
    await assert.rejects(operation==="inspect"?engine.inspect(source):engine.page(source,{pageNumber:1}),
      error=>error instanceof DrawingDocumentWorkerError&&error.code==="renderer_unavailable");assert.equal(closed,1);
  });
}
