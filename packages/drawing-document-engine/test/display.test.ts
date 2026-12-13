import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import childProcess from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createDrawingDocumentEngine} from '../src/engine.js';
import {prepareDrawingDocumentDisplayExecution} from '../src/display.js';
import {workerAssetPath} from '../src/runtime.js';
import type {DrawingDocumentPageDisplayWorkerRequest} from '../src/display_types.js';

const bytes=Buffer.from('explicit source-byte fixture, not an engineering drawing');
const sha=createHash('sha256').update(bytes).digest('hex');
const frame={coordinateSystem:'page-points-y-up' as const,pageNumber:1,width:16,height:16,rotation:0 as const,cropBox:[0,0,16,16] as [number,number,number,number]};
const request=():DrawingDocumentPageDisplayWorkerRequest=>({operation:'page_region_display',sourceSha256:sha,pageNumber:1,rotation:0,expectedFrame:structuredClone(frame),roi:[0,0,16,16],maxEdge:1280,maxDpi:4608,pixelsPerPagePoint:4});
const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
const payload=JSON.stringify({ok:true,displayOnly:true,quantityEligible:false,resourceUsage:{peakRssKiB:1024},render:{sizeBytes:png.length}})+'\n';
const realSpawn=childProcess.spawn;
function worker(t:TestContext,hold=0){
 const children:childProcess.ChildProcessWithoutNullStreams[]=[],paths:string[]=[],inputs:string[]=[];
 t.mock.method(childProcess,'spawn',((_python:string,args:string[],options:object)=>{
  paths.push(args[2]!);
  const program=`const chunks=[];process.stdin.on('data',b=>chunks.push(b));process.stdin.on('end',()=>{process.stdout.write(${JSON.stringify(payload)});process.stdout.write(Buffer.from(${JSON.stringify([...png])}));setTimeout(()=>{},${hold});});`;
  const child=realSpawn(process.execPath,['-e',program],{...options,stdio:['pipe','pipe','pipe']});
  const write=child.stdin.write.bind(child.stdin);child.stdin.write=((chunk:unknown,...rest:unknown[])=>{inputs.push(String(chunk).split('\n')[0]!);return (write as Function)(chunk,...rest);}) as typeof child.stdin.write;
  children.push(child);return child;
 }) as typeof childProcess.spawn);syncBuiltinESMExports();
 t.after(async()=>{for(const child of children)if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await once(child,'close');}t.mock.restoreAll();syncBuiltinESMExports();});
 return {children,paths,inputs};
}

test('all display operations resolve sealed assets in the shared engine bundle',async()=>{
 for(const [operation, asset] of [
  ['page_region_display', 'drawing_document_page_display_worker.py'],
  ['comparison_region_display', 'drawing_document_comparison_display_worker.py'],
  ['comparison_region_batch_display', 'drawing_document_comparison_batch_display_worker.py']
 ] as const){
  assert.equal(await workerAssetPath(operation),fileURLToPath(new URL(`../src/assets/${asset}`,import.meta.url)));
 }
});
test('prepared display captures the source request, runs only once, and uses the shared asset',async t=>{
 const w=worker(t),r=request();let loads=0;
 const execute=prepareDrawingDocumentDisplayExecution(async()=>{loads++;return bytes;},bytes.length,r);
 assert.equal(loads,0);r.sourceSha256='0'.repeat(64);r.roi[2]=1;
 const result=await execute();assert.equal(result.metadata.displayOnly,true);assert.equal(loads,1);
 assert.equal(w.paths[0],await workerAssetPath('page_region_display'));
 const sent=JSON.parse(w.inputs[0]!);assert.equal(sent.sourceSha256,sha);assert.deepEqual(sent.roi,[0,0,16,16]);
 await assert.rejects(execute(),/cannot be reused/u);
});
test('source mismatch, pre-abort, and batch budget violations do not spawn a worker',async t=>{
 const w=worker(t),bad=request();bad.sourceSha256='0'.repeat(64);
 await assert.rejects(prepareDrawingDocumentDisplayExecution(async()=>bytes,bytes.length,bad)(),/changed during/u);
 const abort=new AbortController();abort.abort(new Error('display cancelled'));
 await assert.rejects(prepareDrawingDocumentDisplayExecution(async()=>{throw Error('must not read');},bytes.length,request(),{},abort.signal)(),/display cancelled/u);
 assert.throws(()=>prepareDrawingDocumentDisplayExecution(async()=>bytes,bytes.length,{operation:'comparison_region_batch_display'} as never,{memoryLimitMiB:512}),/192 MiB/u);
 assert.equal(w.children.length,0);
});
test('display and ordinary page operations share one admission and wait for actual child close',async t=>{
 const w=worker(t,100),engine=createDrawingDocumentEngine();let closed=false,nextLoaded=false;
 const first=engine.display(async()=>bytes,bytes.length,request());
 for(let i=0;i<100&&!w.children.length;i++)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(w.children.length,1);w.children[0]!.once('close',()=>{closed=true;});
 const second=assert.rejects(engine.page({sourceSha256:sha,sizeBytes:bytes.length,loadContent:async()=>{nextLoaded=true;assert.equal(closed,true);throw Error('ordinary page admitted');}},{pageNumber:1}),/ordinary page admitted/u);
 await new Promise(resolve=>setTimeout(resolve,25));assert.equal(nextLoaded,false);
 await first;await second;assert.equal(closed,true);assert.equal(w.children.length,1);
});
