import {randomUUID} from "node:crypto";
import {lstat, mkdir, readFile, rename, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {FEM_OBJECT, FEM_SYNC, gmshElmerManifest, type DataConnectionConnectorRequest,
  type DataConnectionSyncRunRecord} from "#shared/data-connection";
import {fem, type DataConnectionConnectorRuntime} from "../../connector_runtime.js";
import type {Measurement,NativeWorker} from "./native.js";

const check:typeof fem.check=fem.check;
const fields=["caseId","body","phase","original","geometrySha256","meshMm","microOhm","wattsAt1mV",
  "nodes","tetrahedra","startMm2","endMm2","fieldSha256","sourceSha256","studySha256","runId","toolchain"]
  .map(name=>({name,type:["body","meshMm","microOhm","wattsAt1mV","nodes","tetrahedra","startMm2","endMm2"].includes(name)?"double":"string",
    origin:FEM_OBJECT,linked:0,nullable:["microOhm","wattsAt1mV","nodes","tetrahedra","startMm2","endMm2","fieldSha256","runId","toolchain"].includes(name)}));
const target="FEM / DC resistance";
const description="Ideal terminal faces, 1 mV, 58 MS/m. Excludes contact resistance, AC effects and temperature.";
const now=()=>new Date().toISOString();
type Config={input:string;work:string;worker:NativeWorker;parallel:number};
type Snapshot={runId:string; rows:string[][]};
const indexName=(work:string,b:Bundle)=>join(work,"latest-"+fem.hash(b.scope)+".json");

async function load(input:string, request:DataConnectionConnectorRequest) {
  const id=fem.studyPin(request),dir=join(input,id);
  try {
    check((await lstat(dir)).isDirectory(),"Invalid study folder");
    let budget=100*1024*1024;
    async function bytes(name:string,limit:number) {
      const path=join(dir,name), entry=await lstat(path);
      check(entry.isFile() && entry.size>0 && entry.size<=limit && (budget-=entry.size)>=0,"Invalid geometry size");
      const data=await readFile(path);
      check(data.length===entry.size,"Changed FEM file");
      return data;
    }
    const study=fem.parseStudy(await bytes("study.json",512*1024),request);
    const bars:Buffer[]=[];
    for(const c of study.cases){
      const data=await bytes(c.sha256+".brep",8*1024*1024);
      check(fem.hash(data)===c.sha256,"Changed BREP");
      bars.push(data);
    }
    return {study,id,bars,scope:JSON.stringify([request.projectId,request.sourceId,id])};
  } catch {
    throw Error("Study unavailable, changed or outside the configured project");
  }
}
type Bundle=Awaited<ReturnType<typeof load>>;
function records(b:Bundle, values?:Measurement[],runId?:string,tools?:string) {
  return b.study.cases.map((c,i)=>{
    const v=values?.[i];
    return [c.key,c.body,c.phase,c.original,c.sha256,b.study.meshMm,v?.microOhm,v?.watts,v?.nodes,
      v?.tetrahedra,v?.startMm2,v?.endMm2,v?.fieldSha256,b.study.sourceSha256,b.id,runId,tools].map(x=>String(x??""));
  });
}
// The preview index refers to an immutable, finished worker run. Platform
// snapshot history is written separately by the Data Connection artifact store.
async function lastSuccess(work:string,b:Bundle):Promise<Snapshot|undefined>{
  let pin:Buffer;
  try{pin=await readFile(indexName(work,b))}
  catch(error){
    if((error as NodeJS.ErrnoException).code==="ENOENT")return;
    throw Error("FEM preview unavailable");
  }
  try{
    const {runId,sha256}=JSON.parse(pin.toString());
    check(typeof runId==="string" && /^fem-[a-f0-9-]{36}$/.test(runId) && fem.isDigest(sha256),"Invalid run");
    const data=await readFile(join(work,runId,"summary.json"));
    check(fem.hash(data)===sha256,"Changed run");
    const saved=JSON.parse(data.toString());
    check(saved.runId===runId && saved.scope===fem.hash(b.scope) && saved.studySha256===b.id &&
      saved.rows.length===b.bars.length && saved.columns.join()===fields.map(f=>f.name).join() &&
      saved.rows.every((row:string[],i:number)=>row.length===fields.length && row[4]===b.study.cases[i].sha256 &&
        row[0]===b.study.cases[i].key && row[15]===runId),"Stale run");
    return {runId,rows:saved.rows};
  }catch{throw Error("Invalid FEM preview. Run a new sync.")}
}
async function batch(config:Config,b:Bundle,dir:string,signal?:AbortSignal){
  const failure=new AbortController();
  const stop=AbortSignal.any([failure.signal,AbortSignal.timeout(14*60_000),...signal?[signal]:[]]);
  const results:Measurement[]=[];
  let next=0;
  async function loop(){
    while(next<b.bars.length) {
      stop.throwIfAborted();
      const i=next++;
      try {
        results[i]=await config.worker.solve(join(dir,String(i)),b.study.cases[i],b.bars[i],b.study.meshMm,stop);
      } catch (error) {
        if(!stop.aborted)failure.abort(error);
        throw error;
      }
    }
  }
  await Promise.allSettled(Array.from({length:Math.min(config.parallel,b.bars.length)},loop));
  stop.throwIfAborted();
  check(results.length===b.bars.length,"Incomplete FEM batch");
  return results;
}
export function createFemRuntime(config:Config):DataConnectionConnectorRuntime {
  check(Number.isInteger(config.parallel)&&config.parallel>=1&&config.parallel<=4,"FEM_WORKERS must be 1 to 4");
  const manifest=gmshElmerManifest();
  const base=()=>({kind:"data_connection_connector_response" as const,generatedAt:now(),connectorId:manifest.id,
    sourceTypeId:manifest.sourceTypeId,ok:true,diagnostics:[]});
  let active=false;
  function select(refs?:string[],syncs?:string[]){
    check((refs===undefined || Array.isArray(refs)&&refs.every(r=>r===FEM_OBJECT)) &&
      (!syncs || (Array.isArray(syncs)&&syncs.length===1&&syncs[0]===FEM_SYNC)), "Unknown FEM object or sync");
  }
  return {manifest,
    async testConnection(request){
      try {
        const b=await load(config.input,request), tools=await config.worker.probe();
        return {...base(),operation:"testConnection",status:"ready",summary:tools+" · "+b.bars.length+" verified conductors"};
      } catch {
        return {...base(),operation:"testConnection",ok:false,status:"blocked",summary:"Check the pinned project study and FEM worker."};
      }
    },
    async discoverSources(request){
      const b=await load(config.input,request);
      const item={objectRef:FEM_OBJECT,syncId:FEM_SYNC,type:"table",name:target,description,
        metadata:{studySha256:b.id,conductors:String(b.bars.length)}};
      const match=!request.query || (target+" "+FEM_OBJECT).toLowerCase().includes(request.query.toLowerCase());
      return {...base(),operation:"discoverSources",sources:match?[item]:[]};
    },
    async inspectSchema(request){
      select([request.objectRef]);
      const b=await load(config.input,request);
      return {...base(),operation:"inspectSchema",schema:fields,rowCount:b.bars.length};
    },
    async previewRecords(request){
      select([request.objectRef]);
      const filter=request.filters?.body;
      const bodies=filter===undefined?[]:Array.isArray(filter)?filter:[filter];
      check(Object.keys(request.filters??{}).every(k=>k==="body") && bodies.length<=16 &&
        bodies.every(id=>typeof id==="string"&&/^[1-9][0-9]{0,9}$/.test(id)), "Invalid FEM filter");
      const b=await load(config.input,request), last=await lastSuccess(config.work,b);
      const snapshotId=last?.runId??b.id;
      check(!request.expectedSnapshotId||request.expectedSnapshotId===snapshotId,"FEM preview changed");
      const columns=request.fieldNames?.length?request.fieldNames.map(n=>fields.findIndex(f=>f.name===n)):fields.map((_,i)=>i);
      const offset=request.offset??0, limit=request.limit??50;
      check(columns.length<=fields.length && columns.every(i=>i>=0) && new Set(columns).size===columns.length &&
        Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>0,"Invalid FEM page");
      const all=(last?.rows??records(b)).filter(r=>!bodies.length||bodies.includes(r[1]));
      const rows=all.slice(offset,offset+Math.min(100,limit)).map(r=>columns.map(i=>r[i]));
      return {...base(),operation:"previewRecords",fields:columns.map(i=>fields[i]),rows,rowCount:all.length,masked:false,
        page:{offset,returnedRows:rows.length,totalRows:all.length,nextOffset:offset+rows.length<all.length?offset+rows.length:null,
          snapshotId,sourceSha256:b.study.sourceSha256}};
    },
    async planSync(request){
      select(request.objectRefs,request.syncIds);
      await load(config.input,request);
      check(!request.transactionType||request.transactionType==="snapshot","Only full snapshots are supported");
      return {...base(),operation:"planSync",plans:[{syncId:FEM_SYNC,sourceId:request.sourceId,name:target,mode:"manual",
        transactionType:"snapshot",target,objectRefs:[FEM_OBJECT],blockers:[]}]};
    },
    async runSyncStream(request,signal){
      signal?.throwIfAborted();
      select(request.objectRefs,request.syncIds);
      check(request.syncIds?.length===1 && (!request.transactionType||request.transactionType==="snapshot") &&
        !request.sourceCursor && !request.checkpointBefore,"Only full FEM snapshots are supported");
      const dryRun=request.dryRun!==false, runId="fem-"+randomUUID(),startedAt=now();
      check(!active,"FEM worker is busy");
      active=true;
      let snapshot:Snapshot|undefined;
      try {
        const b=await load(config.input,request);
        signal?.throwIfAborted();
        const dir=join(config.work,runId);
        const tools=await config.worker.probe();
        const run:DataConnectionSyncRunRecord={runId,projectId:request.projectId,resourceId:request.resourceId,
          resourceType:request.resourceType,sourceId:request.sourceId!,sourceName:manifest.name,syncId:FEM_SYNC,
          syncName:target,objectRefs:[FEM_OBJECT],mode:"manual",transactionType:"snapshot",target,startedAt,
          finishedAt:now(),status:"completed",dryRun,detail:"Verified inputs only. No solve.",rows:0,blockers:[],toolNames:[]};
        if(!dryRun){
          await mkdir(dir);
          const values=await batch(config,b,dir,signal);
          snapshot={runId,rows:records(b,values,runId,tools)};
          const summary=JSON.stringify({scope:fem.hash(b.scope),studySha256:b.id,toolchain:tools,description,
            columns:fields.map(f=>f.name),...snapshot});
          await writeFile(join(dir,"summary.json"),summary,{flag:"wx"});
          const temp=join(dir,"publish.json");
          await writeFile(temp,JSON.stringify({runId,sha256:fem.hash(summary)}),{flag:"wx"});
          signal?.throwIfAborted();
          run.toolNames=["gmsh","ElmerGrid","ElmerSolver"];
          run.rows=values.length;run.finishedAt=now();run.detail=description;run.snapshotId=runId;
          run.artifacts=[{artifactId:"dc-"+runId,kind:"snapshot_table",name:target,entityRef:FEM_OBJECT,fields,
            rowCount:values.length,generatedAt:run.finishedAt,truncated:false,
            metadata:{studySha256:b.id,sourceSha256:b.study.sourceSha256,stepSha256:b.study.stepSha256,
              model:b.study.format,assumptions:description,toolchain:tools}}];
          await rename(temp,indexName(config.work,b));
        }
        return {response:{...base(),operation:"runSync",runs:[run]},artifacts:snapshot?[{
          artifactId:run.artifacts![0].artifactId,runId,rows:snapshot.rows.map(row=>({rowKey:row[0],row}))
        }]:[]};
      }catch{
        signal?.throwIfAborted();
        throw Error("FEM batch failed. No partial snapshot published. Run "+runId);
      }finally{active=false;}
    }
  };
}
