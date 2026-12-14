import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fem} from "../../connector_runtime.js";
import {createConnectorServiceRuntime} from "../../service_dispatch.js";
import {startConnectorServiceServer} from "../../service_server.js";
import {createFemRuntime} from "./service.js";
import type {NativeWorker} from "./native.js";

async function fixture(t:{after:(f:()=>Promise<void>)=>void},solve:NativeWorker["solve"]){
  const root=await mkdtemp(join(tmpdir(),"fem-test-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const start={axis:2,box:[0,0,0,10,10,0],point:[5,5,0],areaMm2:100};
  const end={axis:0,box:[30,0,0,30,10,10],point:[30,5,5],areaMm2:100};
  const cases=["original","trial"].map((key,i)=>({body:42,key,phase:"B",original:!i,start,end,sha256:fem.hash(key)}));
  const data=JSON.stringify({format:"foundry.fem.dc.v1",sourceSha256:fem.hash("raw"),stepSha256:fem.hash("copy"),
    projectId:"test",meshMm:1.4,cases});
  const studySha256=fem.hash(data),input=join(root,studySha256);
  await mkdir(input);await writeFile(join(input,"study.json"),data);
  for(const c of cases)await writeFile(join(input,c.sha256+".brep"),c.key);
  const restart=()=>createConnectorServiceRuntime(createFemRuntime({input:root,work:root,parallel:2,
    worker:{probe:async()=>"fixture",solve}}));
  const service=restart();
  const base={connectorId:"platform.gmsh-elmer",sourceTypeId:"gmsh-elmer",sourceId:"source",projectId:"test",config:{studySha256}};
  const run={...base,operation:"runSync" as const,syncIds:["sync-fem-dc"],dryRun:false};
  const preview={...base,operation:"previewRecords" as const,objectRef:"fem:dc-resistance"};
  return {restart,root,service,base,run,preview,damage:()=>writeFile(join(input,cases[0].sha256+".brep"),"changed")};
}
const value={microOhm:16,watts:0.0625,nodes:10,tetrahedra:12,fieldSha256:fem.hash("field"),startMm2:100,endMm2:100};

test("an authenticated heavy worker verifies the project and every solid before running",async t=>{
  let solves=0;
  const {restart,root,service,base,run,preview,damage}=await fixture(t,async()=>{solves++;return value});
  const server=await startConnectorServiceServer(service,{bearerToken:"test-only"});
  t.after(()=>server.close());
  assert.equal((await fetch(server.url+"/manifest")).status,401);
  const get=await fetch(server.url+"/manifest",{headers:{Authorization:"Bearer test-only"}});
  assert.equal(get.status,200);
  assert.equal((await get.json() as {manifest:{id:string}}).manifest.id,base.connectorId);
  const execute=service.dispatchRunSyncStream!;
  assert.equal((await execute({...run,dryRun:undefined})).artifacts.length,0);
  assert.equal((await service.dispatch(preview)).ok,true);
  for(const bad of [{config:{...base.config,script:"case.sif"}},{config:{studySha256:".."}},{projectId:"other"},
    {syncIds:["unknown"]},{objectRefs:["invalid"]},{connectorId:"another"}])await assert.rejects(execute({...run,...bad}));
  assert.equal(solves,0);
  const result=await execute(run);
  assert.equal(solves,2);assert.equal(result.response.runs[0].rows,2);
  assert.equal(result.response.runs[0].artifacts![0].rows,undefined);
  const page=await service.runtime.previewRecords!({...preview,fieldNames:["microOhm"],filters:{body:"42"},limit:1});
  assert.deepEqual(page.rows,[["16"]]);assert.equal(page.page?.nextOffset,1);
  assert.equal(page.page?.snapshotId,result.response.runs[0].runId);
  assert.deepEqual((await service.runtime.previewRecords!({...preview,fieldNames:["microOhm"],sourceId:"other"})).rows,[[""],[""]]);
  await assert.rejects(service.dispatch({...preview,expectedSnapshotId:"stale"}));
  const reloaded=restart();
  assert.deepEqual((await reloaded.runtime.previewRecords!({...preview,fieldNames:["microOhm"],filters:{body:"42"},limit:1})).rows,page.rows);
  await writeFile(join(root,result.response.runs[0].runId,"summary.json"),"{}");
  await assert.rejects(reloaded.dispatch(preview),/Invalid FEM preview/);
  await damage();await assert.rejects(execute(run));
  assert.equal((await service.dispatch({...base,operation:"testConnection"})).ok,false);
  assert.equal(solves,2);
});

test("cancellation holds the slot until both workers stop and never publishes a partial result",async t=>{
  let reached!:()=>void,started=0,closed=0;
  const ready=new Promise<void>(ok=>{reached=ok});
  const {service,run,preview}=await fixture(t,async(_dir,_bar,_data,_h,signal)=>{
    if(++started===2)reached();
    return new Promise((_,reject)=>signal.addEventListener("abort",()=>setTimeout(()=>{closed++;reject(signal.reason)},5)));
  });
  const abort=new AbortController(),execute=service.dispatchRunSyncStream!;
  const flight=execute(run,abort.signal);
  await ready;
  await assert.rejects(execute(run),/busy/);
  abort.abort();
  await assert.rejects(flight,/abort/i);assert.equal(closed,2);
  assert.deepEqual((await service.runtime.previewRecords!({...preview,fieldNames:["microOhm"]})).rows,[[""],[""]]);
});

test("a single failed solve invalidates the entire batch", async t=>{
  const {service,run,preview}=await fixture(t,async(_dir,c)=>{
    if(!c.original)throw Error("invalid mesh");
    return value;
  });
  await assert.rejects(service.dispatchRunSyncStream!(run),/No partial snapshot/);
  assert.deepEqual((await service.runtime.previewRecords!({...preview,fieldNames:["fieldSha256"]})).rows,[[""],[""]]);
});
