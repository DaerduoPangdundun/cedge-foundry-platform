import type {CadReviewCoordinateFrame} from '#shared/applications';
import {drawingDocumentViewTransform} from '../../free-application/documents/freeApplicationDrawingDocumentIndex';
import {comparisonRegionScale,COMPARISON_REGION_MAX_DENSITY} from '../../free-application/documents/freeApplicationComparisonRegion';

export type CadComparisonLodBounds=[number,number,number,number];
export type CadComparisonLodMatrix=[number,number,number,number,number,number];
export type CadComparisonLodTile=Readonly<{key:string;bounds:CadComparisonLodBounds;pixelsPerPagePoint:number}>;
export type CadComparisonLodPlan=Readonly<{identity:string;key:string;pixelsPerPagePoint:number;visibleBounds:CadComparisonLodBounds|null;tiles:readonly CadComparisonLodTile[];limited:boolean}>;
export type CadComparisonLodInput={identity:string;primaryFrame:CadReviewCoordinateFrame;secondaryFrame:CadReviewCoordinateFrame;canonicalToView:CadComparisonLodMatrix;
 parentBounds:CadComparisonLodBounds;matrix:CadComparisonLodMatrix;view:{x:number;y:number;scale:number};viewport:{width:number;height:number};devicePixelRatio:number;maxDensity?:32|64};
const MAX_EDGE=1280,EDGE_MARGIN=16,MAX_TILES=12;
function fail():never{throw new Error('The comparison display tile differs from its current page camera.');}
function finite(v:unknown):v is number{return typeof v==='number'&&Number.isFinite(v);}
function numbers(v:unknown,n:number):v is number[]{return Array.isArray(v)&&v.length===n&&v.every(finite)&&Array.from({length:n},(_,i)=>i).every(i=>Object.hasOwn(v,i));}
function bounds(v:unknown):v is CadComparisonLodBounds{return numbers(v,4)&&v[0]!<v[2]!&&v[1]!<v[3]!;}
function intersect(a:readonly number[],b:readonly number[]):CadComparisonLodBounds|null{const box:CadComparisonLodBounds=[Math.max(a[0]!,b[0]!),Math.max(a[1]!,b[1]!),Math.min(a[2]!,b[2]!),Math.min(a[3]!,b[3]!)];return bounds(box)?box:null;}
function inverse(m:CadComparisonLodMatrix):CadComparisonLodMatrix{const[a,b,c,d,e,f]=m,det=a*d-b*c;if(!finite(det)||Math.abs(det)<1e-12)fail();const result:CadComparisonLodMatrix=[d/det,-b/det,-c/det,a/det,(c*f-d*e)/det,(b*e-a*f)/det];if(!result.every(finite))fail();return result;}
function mapped(box:readonly number[],m:CadComparisonLodMatrix):CadComparisonLodBounds{const points=[box[0]!,box[2]!].flatMap(x=>[box[1]!,box[3]!].map(y=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]));return[Math.min(...points.map(p=>p[0]!)),Math.min(...points.map(p=>p[1]!)),Math.max(...points.map(p=>p[0]!)),Math.max(...points.map(p=>p[1]!))];}
export const cadComparisonLodScale=comparisonRegionScale;
/** Fixed canonical tiles retain the requested camera×DPR density. A large viewport is never squeezed into one 1280 px raster. */
export function cadComparisonLodPlan(input:CadComparisonLodInput):CadComparisonLodPlan{
 const {identity,primaryFrame:a,secondaryFrame:b,parentBounds:coverage,view,viewport}=input;
 if(typeof identity!=='string'||!identity||identity.length>32768||!numbers(input.canonicalToView,6)||!numbers(input.matrix,6)||!bounds(coverage)
  ||![a.width,a.height,b.width,b.height,viewport.width,viewport.height,view.scale,input.devicePixelRatio].every(v=>finite(v)&&v>0)
  ||![view.x,view.y].every(finite)||Math.max(a.width,a.height,b.width,b.height)>1_000_000||viewport.width>32768||viewport.height>32768||input.devicePixelRatio>16)fail();
 const transform=([0,90,180,270] as const).map(delta=>drawingDocumentViewTransform(a,delta)).find(candidate=>candidate.matrix.every((n,i)=>n===input.canonicalToView[i]));if(!transform)fail();
 const page:CadComparisonLodBounds=[0,0,a.width,a.height],allowed=intersect(coverage,page);if(!allowed||!coverage.every((v,i)=>v===allowed[i]))fail();
 const inverseView=inverse(input.canonicalToView),world:CadComparisonLodBounds=[-view.x/view.scale,(view.y-viewport.height)/view.scale,(viewport.width-view.x)/view.scale,view.y/view.scale],visible=intersect(mapped(world,inverseView),allowed);
 const maxDensity=input.maxDensity??COMPARISON_REGION_MAX_DENSITY;if(maxDensity!==32&&maxDensity!==64)fail();
 const requestedDensity=view.scale*input.devicePixelRatio,targetDensity=Math.min(maxDensity,requestedDensity),float=new DataView(new ArrayBuffer(4));float.setFloat32(0,targetDensity);if(float.getFloat32(0)>targetDensity)float.setUint32(0,float.getUint32(0)-1);
 const density=maxDensity===32?cadComparisonLodScale(targetDensity):float.getFloat32(0),densityLimited=requestedDensity>maxDensity,empty=(limited=densityLimited):CadComparisonLodPlan=>Object.freeze({identity,key:JSON.stringify([identity,density,[]]),pixelsPerPagePoint:density,visibleBounds:visible,tiles:Object.freeze([]),limited});
 if(!visible)return empty();const m=input.matrix,inv=inverse(m),det=m[0]*m[3]-m[1]*m[2],trace=m[0]*m[0]+m[1]*m[1]+m[2]*m[2]+m[3]*m[3],norm=Math.sqrt((trace+Math.sqrt(Math.max(0,trace*trace-4*det*det)))/2);
 const expansion=Math.max(1,norm*Math.max(Math.abs(inv[0])+Math.abs(inv[2]),Math.abs(inv[1])+Math.abs(inv[3]))),cell=(MAX_EDGE-EDGE_MARGIN)/(density*expansion);if(!(cell>0&&finite(cell)))fail();
 const x0=Math.floor(visible[0]/cell),x1=Math.ceil(visible[2]/cell)-1,y0=Math.floor(visible[1]/cell),y1=Math.ceil(visible[3]/cell)-1;
 if(![x0,x1,y0,y1].every(Number.isSafeInteger)||(x1-x0+1)*(y1-y0+1)>MAX_TILES)return empty(true);
 const tiles:CadComparisonLodTile[]=[];let limited=densityLimited;for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
  const box=intersect([x*cell,y*cell,(x+1)*cell,(y+1)*cell],allowed);if(!box)continue;
  const secondary=intersect(mapped(box,inv),[0,0,b.width,b.height]);if(!secondary){limited=true;continue;}
  // Both native primary and inverse-affine secondary bounds keep 16 px for floor/ceil and warp rounding.
  if(Math.max(box[2]-box[0],box[3]-box[1],(secondary[2]-secondary[0])*norm,(secondary[3]-secondary[1])*norm)*density>MAX_EDGE-8+1e-6)fail();
  const key=JSON.stringify([identity,density,box]);Object.freeze(box);tiles.push(Object.freeze({key,bounds:box,pixelsPerPagePoint:density}));
 }
 const cx=(visible[0]+visible[2])/2,cy=(visible[1]+visible[3])/2;tiles.sort((l,r)=>((l.bounds[0]+l.bounds[2])/2-cx)**2+((l.bounds[1]+l.bounds[3])/2-cy)**2-((r.bounds[0]+r.bounds[2])/2-cx)**2-((r.bounds[1]+r.bounds[3])/2-cy)**2);
 Object.freeze(visible);return Object.freeze({identity,key:JSON.stringify([identity,density,tiles.map(tile=>tile.key)]),pixelsPerPagePoint:density,visibleBounds:visible,tiles:Object.freeze(tiles),limited});
}

export type CadComparisonLodState<T>=Readonly<{identity:string|null;planKey:string|null;tiles:readonly Readonly<{tile:CadComparisonLodTile;value:T}>[];pending:number;failed:boolean;limited:boolean}>;
export type CadComparisonLodBatch=readonly [CadComparisonLodTile]|readonly [CadComparisonLodTile,CadComparisonLodTile];
export type CadComparisonLodPorts<T>={read:(tile:CadComparisonLodTile,signal:AbortSignal)=>Promise<T>;
 /** Success transfers every returned value to the cache. Rejection must first drain/release any values still owned by the port. */
 readBatch?:(tiles:CadComparisonLodBatch,signal:AbortSignal)=>Promise<readonly T[]>;
 revalidate:(signal:AbortSignal)=>Promise<void>;release:(value:T)=>void;changed:()=>void};
/** Two bounded tile pipelines share one fresh plan. Superseding plans drain both real read promises before starting. */
export class CadComparisonLodCache<T>{
 private readonly read:(tile:CadComparisonLodTile,signal:AbortSignal)=>Promise<T>;
 private readonly readBatch:CadComparisonLodPorts<T>['readBatch'];
 private readonly revalidate:(signal:AbortSignal)=>Promise<void>;
 private readonly release:(value:T)=>void;
 private readonly changed:()=>void;
 private readonly cache=new Map<string,{tile:CadComparisonLodTile;value:T}>();
 private readonly displayed=new Set<string>();
 private plan:CadComparisonLodPlan|null=null;private active:AbortController|null=null;private flight:Promise<void>|null=null;private epoch=0;private closed=false;private readyEpoch=-1;private failed=false;private notBefore=0;private timer:ReturnType<typeof setTimeout>|null=null;
 constructor(ports:CadComparisonLodPorts<T>){
  const readBatch=ports.readBatch;if(readBatch!==undefined&&typeof readBatch!=='function')fail();this.readBatch=readBatch?.bind(ports);
  this.read=ports.read.bind(ports);this.revalidate=ports.revalidate.bind(ports);this.release=ports.release.bind(ports);this.changed=ports.changed.bind(ports);
 }
 update(plan:CadComparisonLodPlan,delayMs=0):void{if(this.closed||!Number.isSafeInteger(delayMs)||delayMs<0||delayMs>1000)fail();if(this.plan?.key===plan.key)return;const identityChanged=this.plan?.identity!==plan.identity;this.plan=plan;this.epoch++;this.readyEpoch=-1;this.failed=false;this.notBefore=performance.now()+delayMs;if(this.timer!==null){clearTimeout(this.timer);this.timer=null;}this.active?.abort();if(identityChanged)this.clear();this.changed();this.pump();}
 get state():CadComparisonLodState<T>{const plan=this.plan,wanted=plan?.tiles??[],current=this.readyEpoch===this.epoch?wanted.filter(tile=>this.cache.has(tile.key)):[],keys=[...this.displayed].filter(key=>!current.some(tile=>tile.key===key)).concat(current.map(tile=>tile.key)),tiles=keys.flatMap(key=>{const hit=this.cache.get(key);return hit?[hit]:[];});return{identity:plan?.identity??null,planKey:plan?.key??null,tiles,pending:plan?Math.max(0,wanted.length-current.length):0,failed:this.failed,limited:plan?.limited??false};}
 private clear(){for(const {value}of this.cache.values())this.release(value);this.cache.clear();this.displayed.clear();}
 private pump(){if(this.closed||this.flight||!this.plan)return;const remaining=this.notBefore-performance.now();if(remaining>0){if(this.timer===null)this.timer=setTimeout(()=>{this.timer=null;this.pump();},remaining);return;}const plan=this.plan,ticket=this.epoch,controller=new AbortController();this.active=controller;if(!plan.tiles.length){this.readyEpoch=ticket;this.active=null;this.changed();return;}
  const valid=()=>!this.closed&&!controller.signal.aborted&&ticket===this.epoch&&this.plan?.key===plan.key;
   const samePlan=()=>!this.closed&&ticket===this.epoch&&this.plan?.key===plan.key;
   this.flight=(async()=>{try{
    // Fresh authority is required even if every image is already in the local cache.
    await this.revalidate(controller.signal);if(!valid())return;this.readyEpoch=ticket;this.changed();
    let cursor=0,inFlight=0,failed=false,failure:unknown;const wanted=new Set(plan.tiles.map(tile=>tile.key));
    const evict=()=>{const key=[...this.cache.keys()].find(key=>!wanted.has(key))??this.cache.keys().next().value;if(key===undefined)fail();const old=this.cache.get(key)!;this.cache.delete(key);this.displayed.delete(key);this.release(old.value);this.changed();};
    if(this.readBatch){
     let ready=[...this.displayed].some(key=>this.cache.has(key))||plan.tiles.some(tile=>this.cache.has(tile.key));
     const nextMissing=()=>{while(cursor<plan.tiles.length){const tile=plan.tiles[cursor++]!,hit=this.cache.get(tile.key);if(!hit)return tile;this.cache.delete(tile.key);this.cache.set(tile.key,hit);this.displayed.add(tile.key);ready=true;}return undefined;};
     const readNextBatch=async():Promise<boolean>=>{
      if(!valid())return false;
      const first=nextMissing();if(!first)return false;
      // A completely empty view publishes its centre before the two bounded pipelines start.
      const second=ready?nextMissing():undefined,batch:CadComparisonLodBatch=second?Object.freeze([first,second]):Object.freeze([first]);
      while(this.cache.size+inFlight+batch.length>MAX_TILES)evict();inFlight+=batch.length;
      const readController=new AbortController(),cancel=()=>readController.abort(controller.signal.reason);controller.signal.addEventListener('abort',cancel,{once:true});if(controller.signal.aborted)cancel();
      let reserved=true;
      try{
       const returned=await this.readBatch!(batch,readController.signal);
       inFlight-=batch.length;reserved=false;
       const values:T[]=[];if(Array.isArray(returned))for(let i=0;i<returned.length;i++)if(Object.hasOwn(returned,i))values.push(returned[i]!);
       if(!Array.isArray(returned)||returned.length!==batch.length||values.length!==batch.length){for(const value of values)this.release(value);fail();}
       if(!valid()){for(const value of values)this.release(value);return false;}
       // Every transferred batch is complete and current; no await exposes a partial pair.
       for(let i=0;i<batch.length;i++){const tile=batch[i]!,value=values[i]!;this.cache.set(tile.key,{tile,value});this.displayed.add(tile.key);}ready=true;this.changed();return true;
      }finally{if(reserved)inFlight-=batch.length;controller.signal.removeEventListener('abort',cancel);}
     };
     if(!ready)await readNextBatch();
     const runBatch=async()=>{try{while(valid()&&await readNextBatch()){}
      }catch(error){if(!failed){failed=true;failure=error;}controller.abort(error);}};
     // The Host FIFO still admits one render POST. Up to two batches may prepare, decode or revalidate concurrently.
     await Promise.allSettled([runBatch(),runBatch()]);if(failed)throw failure;
     return;
    }
    const run=async()=>{try{while(valid()){
     const tile=plan.tiles[cursor++];if(!tile)return;let hit=this.cache.get(tile.key);if(hit){this.cache.delete(tile.key);this.cache.set(tile.key,hit);this.displayed.add(tile.key);continue;}
     // Reserve capacity before decode: cached values plus both in-flight values never exceed twelve tiles.
     while(this.cache.size+inFlight>=MAX_TILES)evict();inFlight++;
     const readController=new AbortController(),cancel=()=>readController.abort(controller.signal.reason);controller.signal.addEventListener('abort',cancel,{once:true});if(controller.signal.aborted)cancel();
     let value:T;try{value=await this.read(tile,readController.signal);}finally{inFlight--;controller.signal.removeEventListener('abort',cancel);}
     if(!valid()){this.release(value);return;}hit={tile,value};this.cache.set(tile.key,hit);this.displayed.add(tile.key);this.changed();
    }}catch(error){if(!failed){failed=true;failure=error;}controller.abort(error);}};
    // Client transport keeps render POSTs single-flight; metadata, decode and final fences can overlap.
    await Promise.allSettled(Array.from({length:Math.min(2,plan.tiles.length)},run));if(failed)throw failure;
   }catch{if(samePlan()){this.clear();this.failed=true;this.changed();}}finally{this.active=null;this.flight=null;if(!this.closed&&this.epoch!==ticket)this.pump();}})();
 }
 async close():Promise<void>{if(this.closed)return this.flight??Promise.resolve();this.closed=true;this.epoch++;if(this.timer!==null){clearTimeout(this.timer);this.timer=null;}this.active?.abort();this.clear();const pending=this.flight;if(pending)await pending;}
}
