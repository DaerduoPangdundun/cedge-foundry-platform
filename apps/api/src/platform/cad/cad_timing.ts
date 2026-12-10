import {AsyncLocalStorage} from "node:async_hooks";
import {performance} from "node:perf_hooks";

const actions=["capabilities","entities","preview","fromSource","result","sourceResult","release","sourceRelease","inspect","sourceInspect","revise","sourceRevise","liveOpen","sourceLiveOpen","cameraPathSample","quantityCalculate"] as const;
type Action=typeof actions[number];
const readActions=["files","inspect","query","views"] as const;
type ReadAction=typeof readActions[number];
type Callback="grant"|"authorize"|"execute"|"authorizeResult";
const standaloneRoots=["live.read","job.area.page","job.area.snapshot","job.wall.snapshot","job.hvac.snapshot","job.scene","job.result.window","situation.wall.snapshot","mcp.cad.image","mcp.cad.save","mcp.cad.drawing","mcp.cad.step"] as const;
export type CadTimingRoot=`${Action}.${Callback}`|`read.${ReadAction}.${Callback}`|typeof standaloneRoots[number];
const rootLabels=new Set<string>([...readActions.flatMap(action=>["grant","authorize","execute","authorizeResult"].map(callback=>`read.${action}.${callback}`)),...standaloneRoots,...actions.flatMap(action=>["grant","authorize","execute","authorizeResult"].map(callback=>`${action}.${callback}`))]);
const spanLabels=["result.authority","result.jobCurrent","result.blobVerify","source.authority","source.principal","source.projectAcl","source.fileSnapshot","source.unitPolicy","source.nativeIdentity","source.unitPolicyCurrent","source.bytes",
  "preview.sceneDecode","preview.project","preview.raster","preview.pngValidation",
  "mcp.cad.dispatch","mcp.operation","mcp.presentation","mcp.cad.save.open","mcp.cad.save.source","mcp.cad.save.verify",
  "mcp.cad.drawing.inspect","mcp.cad.drawing.repair","mcp.cad.drawing.preview",
  "mcp.cad.step.open","mcp.cad.step.edit","mcp.cad.step.topology","mcp.cad.step.viewport","mcp.cad.step.image","mcp.cad.step.native","mcp.cad.step.pack","mcp.cad.step.transform","mcp.cad.step.raster",
  "upload.begin","upload.chunk","upload.commit","upload.cad.stage","upload.commit.lookup","upload.commit.read","upload.commit.publish",
  "credential.identity","credential.principal","modeling.projectAcl","modeling.authority","modeling.runtime","modeling.build",
  "live.viewer.principal","live.viewer.projectAcl","live.originalRead",
  "transport.identity.logical","transport.identity.http","transport.runtime.logical","transport.runtime.http","transport.build.http","transport.source.query","transport.source.queryBatch","transport.source.scene",
  "oauth.grant.kernel","oauth.grant.decode","oauth.client.kernel","oauth.client.decode","oauth.active.pair","oauth.human","route.principal.object","route.presentation",
  "transport.source.register","transport.register.headers","transport.sourceModel.headers","transport.query.headers","transport.scene.headers","transport.source.body",
  "job.capture","job.area.preflight","job.area.stream","job.wall.review","job.persist","job.authority","situation.snapshot.read","situation.snapshot.project"] as const;
export type CadTimingSpan=typeof spanLabels[number];
const labels=new Set<string>([...rootLabels,...spanLabels]);
interface Span {id:number;parentId?:number;label:string;start:number;end?:number;outcome:"ok"|"error"|"unfinished";active:number;covered:number;unionStart:number}
interface Trace {limit:number;id:number;start:number;spans:Span[];omitted:number;closed:boolean;included?:ReadonlySet<string>}
interface Context {trace:Trace;span:Span}
interface Options {enabled():boolean;roots?():string|undefined;maxRoots?():number;maxSpans?:number|(()=>number);
  selectSpans?(root:CadTimingRoot):ReadonlySet<string>|undefined;now?():number;sink?(line:string):void}

/** Stores only timing and static labels. Never attach input, result, error, identity or authorization state. */
export function createCadTiming(options:Options){
  const storage=new AsyncLocalStorage<Context>(),clock=options.now??(()=>performance.now());let roots=0;
  // Snapshot the server-owned budget at root admission; active traces never resize.
  const spanLimit=()=>{const value=typeof options.maxSpans==="function"?options.maxSpans():options.maxSpans??256;return Number.isSafeInteger(value)&&value>=1?Math.min(1024,value):256;};
  const round=(value:number)=>Math.round(Math.max(0,value)*1000)/1000;
  const startChild=(parent:Span,now:number)=>{if(parent.active++===0)parent.unionStart=now;};
  const endChild=(parent:Span,now:number)=>{if(--parent.active===0)parent.covered+=Math.max(0,Math.min(now,parent.end??now)-parent.unionStart);};
  async function span<T>(label:CadTimingSpan|CadTimingRoot,work:()=>Promise<T>):Promise<T>{
    const current=storage.getStore();
    if(!current||current.trace.closed||current.span.end!==undefined||!options.enabled()||!labels.has(label)
        || current.trace.included&&!current.trace.included.has(label))return work();
    const {trace,span:parent}=current,now=clock();startChild(parent,now);
    const record:Span|undefined=trace.spans.length<trace.limit?{id:trace.spans.length,parentId:parent.id,label,start:now,outcome:"ok",active:0,covered:0,unionStart:now}:undefined;
    if(record)trace.spans.push(record);else trace.omitted=Math.min(1_000_000,trace.omitted+1);
    let outcome:"ok"|"error"="ok";
    try{return record?await storage.run({trace,span:record},work):await work();}
    catch(error){outcome="error";throw error;}
    finally{if(!trace.closed){const end=clock();if(record){record.end=end;record.outcome=outcome;}endChild(parent,end);}}
  }
  /** Synchronous decode keeps its original stack, return value and thrown object. */
  function syncSpan<T>(label:CadTimingSpan,work:()=>T):T {
    const current=storage.getStore();
    if(!current||current.trace.closed||current.span.end!==undefined||!options.enabled()||!labels.has(label)
        || current.trace.included&&!current.trace.included.has(label))return work();
    const {trace,span:parent}=current,now=clock();startChild(parent,now);
    const record:Span|undefined=trace.spans.length<trace.limit?{id:trace.spans.length,parentId:parent.id,label,start:now,outcome:"ok",active:0,covered:0,unionStart:now}:undefined;
    if(record)trace.spans.push(record);else trace.omitted=Math.min(1_000_000,trace.omitted+1);
    let outcome:"ok"|"error"="ok";
    try{return record?storage.run({trace,span:record},work):work();}
    catch(error){outcome="error";throw error;}
    finally{if(!trace.closed){const end=clock();if(record){record.end=end;record.outcome=outcome;}endChild(parent,end);}}
  }
  async function root<T>(label:CadTimingRoot,work:()=>Promise<T>):Promise<T>{
    const existing=storage.getStore();
    if(existing&&!existing.trace.closed)return span(label,work);
    const filter=options.roots?.(),selected=filter===undefined||filter.trim()===""||filter.split(",").some(value=>value.trim()===label&&rootLabels.has(value.trim()));
    const requestedRoots=options.maxRoots?.()??64,budget=Number.isSafeInteger(requestedRoots)&&requestedRoots>=1?Math.min(128,requestedRoots):64;
    if(!options.enabled()||!rootLabels.has(label)||!selected||roots>=budget)return work();
    const now=clock(),record:Span={id:0,label,start:now,outcome:"ok",active:0,covered:0,unionStart:now};
    const trace:Trace={limit:spanLimit(),id:++roots,start:now,spans:[record],omitted:0,closed:false,included:options.selectSpans?.(label)};
    try{return await storage.run({trace,span:record},work);}
    catch(error){record.outcome="error";throw error;}
    finally{
      const end=clock();record.end=end;trace.closed=true;
      if(options.enabled())try{
        const spans=trace.spans.map(item=>{const stop=item.end??end,covered=item.covered+(item.active?Math.max(0,stop-item.unionStart):0),duration=Math.max(0,stop-item.start);
          return {id:item.id,...(item.parentId!==undefined?{parentId:item.parentId}:{}),label:item.label,startMs:round(item.start-trace.start),durationMs:round(duration),exclusiveMs:round(duration-covered),outcome:item.end===undefined?"unfinished":item.outcome};});
        (options.sink??(line=>{process.stderr.write(line);}))("[cad-timing] "+JSON.stringify({version:1,traceId:trace.id,startedAtMs:round(trace.start),durationMs:round(end-trace.start),omittedSpans:trace.omitted,spans})+"\n");
      }catch{/* Diagnostics must never replace a business outcome. */}
    }
  }
  return {root,span,syncSpan};
}

const saveSpans=new Set<CadTimingSpan>(["mcp.cad.dispatch","mcp.cad.save.open","mcp.cad.save.source","mcp.cad.save.verify","mcp.operation",
  "upload.begin","upload.chunk","upload.commit","upload.cad.stage","upload.commit.lookup","upload.commit.read","upload.commit.publish"]);
const timing=createCadTiming({enabled:()=>process.env.PLATFORM_CAD_TIMING_ENABLED==="1",roots:()=>process.env.PLATFORM_CAD_TIMING_ROOTS,maxSpans:()=>Number(process.env.PLATFORM_CAD_TIMING_MAX_SPANS),
  selectSpans:root=>root==="mcp.cad.save"?saveSpans:undefined,
  maxRoots:()=>{const value=Number(process.env.PLATFORM_CAD_TIMING_MAX_ROOTS);return Number.isSafeInteger(value)&&value>=1&&value<=128?value:64;}});
export const cadTimingRoot=timing.root;
export const cadTimingSpan=timing.span;
export const cadTimingSyncSpan=timing.syncSpan;
export const cadModelingTimingRoot=(action:Action,callback:Callback):CadTimingRoot=>`${action}.${callback}`;
export const cadReadTimingRoot=(action:ReadAction,callback:Callback):CadTimingRoot=>`read.${action}.${callback}`;
