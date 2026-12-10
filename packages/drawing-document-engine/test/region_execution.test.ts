import assert from "node:assert/strict";
import {test} from "node:test";
import {createDrawingDocumentEngine, prepareDrawingDocumentRegionExecution} from "../src/index.js";
import {controlledRegion, deferred, nextTurn, regionFixture, source, SOURCE, SHA} from "./region_execution_fixtures.js";

const TEST={timeout:5000,concurrency:false};
test("admitted region preparation reads no bytes and output/exit still wait for the controlled close",TEST,async t=>{
  const f=regionFixture();let loads=0;
  await controlledRegion(t,[f.output],async c=>{
    const execute=prepareDrawingDocumentRegionExecution(source(async()=>{loads++;return Buffer.from(SOURCE);}),f.options,{pythonExecutable:"SYNTHETIC-CONTROLLED-PYTHON"});
    assert.equal(loads,0);assert.equal(c.children.length,0);
    const run=c.track(execute()),child=await c.started(0,run.promise);await child.responseBuffered.promise;
    child.exitOnly();await nextTurn();assert.equal(run.state(),"pending");
    child.close();const result=await run.promise;assert.deepEqual(result,{metadata:f.metadata,image:f.image});assert.equal(loads,1);
    await assert.rejects(execute(),/cannot be reused/u);assert.equal(loads,1);assert.equal(c.children.length,1);
    assert.deepEqual(c.invocations[0]!.args.slice(0,2),["-I","-B"]);
  });
});

test("factory captures source loader, SHA, options/frame and runtime before any caller wait",TEST,async t=>{
  const f=regionFixture(),s=source(),config={pythonExecutable:"CAPTURED-PYTHON",memoryLimitMiB:192};
  await controlledRegion(t,[f.output],async c=>{
    const execute=prepareDrawingDocumentRegionExecution(s,f.options,config);
    s.sourceSha256="f".repeat(64);s.sizeBytes++;s.loadContent=async()=>{throw new Error("mutated loader must not run");};
    f.options.roi[0]=11;f.options.expectedFrame.width=999;f.options.expectedFrame.cropBox[2]=999;config.pythonExecutable="MUTATED-PYTHON";config.memoryLimitMiB=512;
    const run=c.track(execute()),child=await c.started(0,run.promise);await child.responseBuffered.promise;
    const request=child.request();assert.equal(request.value.sourceSha256,SHA);assert.deepEqual(request.value.roi,[10,20,30,40]);assert.equal(request.value.expectedFrame.width,100);
    assert.equal(request.value.expectedFrame.cropBox[2],100);assert.equal(request.value.runtimeMemoryLimitMiB,192);assert.deepEqual(request.source,SOURCE);assert.equal(c.invocations[0]!.executable,"CAPTURED-PYTHON");
    child.close();await run.promise;
  });
});

test("public engine uses the same region execution and retains its admission through close",TEST,async t=>{
  const f=regionFixture(),engine=createDrawingDocumentEngine({pythonExecutable:"CONTROLLED"});let queuedLoads=0;
  await controlledRegion(t,[f.output,f.output],async c=>{
    const first=c.track(engine.region(source(),f.options)),child=await c.started(0,first.promise);await child.responseBuffered.promise;
    const second=c.track(engine.region(source(async()=>{queuedLoads++;return Buffer.from(SOURCE);}),f.options));
    child.exitOnly();await nextTurn();assert.equal(queuedLoads,0);assert.equal(c.children.length,1);
    child.close();assert.deepEqual(await first.promise,{metadata:f.metadata,image:f.image});
    const next=await c.started(1,second.promise);await next.responseBuffered.promise;next.close();assert.deepEqual(await second.promise,{metadata:f.metadata,image:f.image});assert.equal(queuedLoads,1);
    assert.ok(c.events.indexOf("child0:close")<c.events.indexOf("child1:spawn"));
  });
});

test("abort before execution is metadata-only and active abort rejects only after controlled close",TEST,async t=>{
  const f=regionFixture(),before=new AbortController();let loads=0;
  const never=prepareDrawingDocumentRegionExecution(source(async()=>{loads++;return Buffer.from(SOURCE);}),f.options,{},before.signal);before.abort(new Error("queued region canceled"));
  await controlledRegion(t,[f.output],async c=>{
    await assert.rejects(never(),/queued region canceled/u);assert.equal(loads,0);assert.equal(c.children.length,0);
    const active=new AbortController(),run=c.track(prepareDrawingDocumentRegionExecution(source(),f.options,{},active.signal)()),child=await c.started(0,run.promise);
    await child.responseBuffered.promise;active.abort(new Error("active cancellation"));await nextTurn();assert.equal(run.state(),"pending");assert.deepEqual(child.signals,["SIGTERM"]);
    child.close(1);await assert.rejects(run.promise,/canceled/u);
  });
});

test("wrong source and invalid metadata remain fail closed without returning an unvalidated raster",TEST,async t=>{
  const f=regionFixture(),bad=structuredClone(f.metadata);bad.coordinateFrame.width=101;
  await controlledRegion(t,[Buffer.concat([Buffer.from(JSON.stringify(bad)+"\n"),f.image])],async c=>{
    await assert.rejects(prepareDrawingDocumentRegionExecution({...source(),sourceSha256:"0".repeat(64)},f.options)(),/changed during/u);assert.equal(c.children.length,0);
    assert.throws(()=>prepareDrawingDocumentRegionExecution(source(),{...f.options,roi:[1,1,1,2]}),/invalid|positive|outside|nonempty|region/u);
    const run=c.track(prepareDrawingDocumentRegionExecution(source(),f.options)()),child=await c.started(0,run.promise);await child.responseBuffered.promise;
    child.close();await assert.rejects(run.promise,/region raster|pixel-to-page/u);
  });
});
