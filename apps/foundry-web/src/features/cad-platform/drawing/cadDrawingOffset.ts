import {cadDrawingPathOffsetTask} from './cadDrawingPathOffset';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadDrawingLimits,cadValidateDrawingDocument,cadValidateDrawingEntity,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';

export type CadDrawingOffsetOptions={distance:number;allocateId:(sourceId:string)=>string};
export type CadDrawingOffsetResult={document:CadDrawingDocument;selectedIds:string[]};
/** Reject spikes rather than silently replacing a miter with a bevel or a mesh. */
export const CAD_DRAWING_OFFSET_MITER_LIMIT=20;
/** Shared across all source/result contours in one operation; never reset per entity. */
export const CAD_DRAWING_OFFSET_MAX_SEGMENT_PAIRS=2_000_000;
type Point=CadDrawingPoint;
type Segment={a:Point;b:Point;index:number;minX:number;maxX:number;minY:number;maxY:number};
type TopologyBudget={comparisons:number};
const fail=(reason:string):never=>{throw Error(`Cannot offset drawing: ${reason}`);};
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1];

/** Exact predicates inspect the received doubles; translated coordinate products
 * retain small-part topology at large drawing coordinates.
 */
function* sorted<T>(values:T[],compare:(a:T,b:T)=>number):Generator<void,T[],unknown>{let a=values.slice(),ordered=true;for(let i=1;i<a.length;i++){if(compare(a[i-1]!,a[i]!)>0)ordered=false;yield;}if(ordered)return a;let b=Array<T>(a.length);for(let width=1;width<a.length;width*=2){for(let start=0;start<a.length;start+=2*width){let i=start,j=Math.min(start+width,a.length),out=start;const mid=j,end=Math.min(start+2*width,a.length);while(i<mid||j<end){b[out++]=j>=end||i<mid&&compare(a[i]!,a[j]!)<=0?a[i++]!:a[j++]!;yield;}}[a,b]=[b,a];}return a;}
function* assertSimple(points:readonly Point[],closed:boolean,predicates:ReturnType<typeof createCadPlanarPredicates>,budget:TopologyBudget):Generator<void,void,unknown>{
 const count=points.length-(closed?0:1);
 let segments:Segment[]=[];for(let index=0;index<count;index++){
  const a=points[index]!,b=points[(index+1)%points.length]!;
  if(Math.hypot(b[0]-a[0],b[1]-a[1])<=1e-9)fail('a contour edge collapses');
  segments.push({a,b,index,minX:Math.min(a[0],b[0]),maxX:Math.max(a[0],b[0]),minY:Math.min(a[1],b[1]),maxY:Math.max(a[1],b[1])});yield;
 }
 for(let vertex=closed?0:1;vertex<points.length-(closed?0:1);vertex++){
  const a=points[(vertex+points.length-1)%points.length]!,b=points[vertex]!,c=points[(vertex+1)%points.length]!;
  if(predicates.orientation(a,b,c)===0&&dot([b[0]-a[0],b[1]-a[1]],[c[0]-b[0],c[1]-b[1]])<=0)fail('the contour doubles back');yield;
 }
 const on=(a:Point,b:Point,p:Point)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
 segments=yield* sorted(segments,(a,b)=>a.minX-b.minX||a.index-b.index);
 for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
  const a=segments[i]!,b=segments[j]!;if(b.minX>a.maxX)break;
  if(++budget.comparisons>CAD_DRAWING_OFFSET_MAX_SEGMENT_PAIRS)fail('operation topology verification budget exceeded');yield;
  if(a.maxY<b.minY||b.maxY<a.minY||Math.abs(a.index-b.index)===1||closed&&Math.abs(a.index-b.index)===count-1)continue;
  const ac=predicates.orientation(a.a,a.b,b.a),ad=predicates.orientation(a.a,a.b,b.b),ca=predicates.orientation(b.a,b.b,a.a),cb=predicates.orientation(b.a,b.b,a.b);
  if(ac*ad<0&&ca*cb<0||ac===0&&on(a.a,a.b,b.a)||ad===0&&on(a.a,a.b,b.b)||ca===0&&on(b.a,b.b,a.a)||cb===0&&on(b.a,b.b,a.b))fail('the contour self-intersects or touches itself');
 }
}
function* orientation(points:readonly Point[],predicates:ReturnType<typeof createCadPlanarPredicates>):Generator<void,number,unknown>{let index=0;for(let i=1;i<points.length;i++){if(points[i]![0]<points[index]![0]||points[i]![0]===points[index]![0]&&points[i]![1]<points[index]![1])index=i;yield;}return predicates.orientation(points[(index+points.length-1)%points.length]!,points[index]!,points[(index+1)%points.length]!);}
function* offsetPath(points:readonly Point[],closed:boolean,distance:number,budget:TopologyBudget):Generator<void,Point[],unknown>{
 const predicates=createCadPlanarPredicates();yield* assertSimple(points,closed,predicates,budget);
 const winding=closed?yield* orientation(points,predicates):0;
 if(closed&&!winding)fail('closed contour has no oriented area');
 // A CCW boundary has its interior on the left: exterior distance reverses it.
 const leftDistance=closed?-winding*distance:distance,count=points.length-(closed?0:1);
 const directions:Point[]=[];for(let i=0;i<count;i++){const a=points[i]!,b=points[(i+1)%points.length]!,length=Math.hypot(b[0]-a[0],b[1]-a[1]);directions.push([(b[0]-a[0])/length,(b[1]-a[1])/length]);yield;}
 const shifted:Point[]=[];for(let index=0;index<points.length;index++){const point=points[index]!;
  if(!closed&&(index===0||index===points.length-1)){
   const direction=directions[index===0?0:directions.length-1]!;
   shifted.push([point[0]-direction[1]*leftDistance,point[1]+direction[0]*leftDistance]);yield;continue;
  }
  const before=directions[(index+directions.length-1)%directions.length]!,after=directions[index%directions.length]!,denominator=1+dot(before,after);
  if(denominator<=0)fail('an adjacent turn is degenerate');
  const miter:Point=[(-before[1]-after[1])/denominator,(before[0]+after[0])/denominator];
  if(!miter.every(Number.isFinite)||Math.hypot(...miter)>CAD_DRAWING_OFFSET_MITER_LIMIT)fail(`a corner exceeds the ${CAD_DRAWING_OFFSET_MITER_LIMIT}:1 miter limit`);
  shifted.push([point[0]+miter[0]*leftDistance,point[1]+miter[1]*leftDistance]);yield;
 }
 if(shifted.some((point,index)=>!point.every(Number.isFinite)||point[0]===points[index]![0]&&point[1]===points[index]![1]))fail('the requested displacement cannot be represented');
 // Reject inward offsets after a local edge passes its neighbour, even when a
 // small inverted polygon would otherwise still look simple.
 for(let i=0;i<count;i++){
  const a=shifted[i]!,b=shifted[(i+1)%shifted.length]!;
  if(dot([b[0]-a[0],b[1]-a[1]],directions[i]!)<=1e-9)fail('an edge reverses or the contour collapses');yield;
 }
 yield* assertSimple(shifted,closed,predicates,budget);
 if(closed&&(yield* orientation(shifted,predicates))!==winding)fail('closed contour orientation collapses');
 return shifted;
}
function* offsetEntity(entity:CadDrawingEntity,distance:number,budget:TopologyBudget):Generator<void,CadDrawingEntity,unknown>{
 if(entity.kind==='point'||entity.kind==='text')return fail('offset requires geometric entities');
 if(entity.kind==='region')return fail('filled-region offset requires loop-specific editing');
 if (entity.kind === 'spline') throw Error('Spline intersections or parallel-curve operations are unavailable');
 if (entity.kind === 'ellipse') return fail('elliptic offsets require a general parallel-curve representation');
 if(entity.kind==='path'&&entity.bulges.some(bulge=>bulge!==0))return yield* cadDrawingPathOffsetTask(entity,distance,budget,{miterLimit:CAD_DRAWING_OFFSET_MITER_LIMIT,maxComparisons:CAD_DRAWING_OFFSET_MAX_SEGMENT_PAIRS});
 if(entity.kind==='circle'||entity.kind==='arc'){
  const radius=entity.radius+distance;
  if(radius===entity.radius)fail('the radius change cannot be represented');
  return cadValidateDrawingEntity({...entity,radius});
 }
 const points=entity.kind==='line'?[entity.start,entity.end]:entity.points,shifted=yield* offsetPath(points,(entity.kind==='polyline'||entity.kind==='path')&&entity.closed,distance,budget);
 return cadValidateDrawingEntity(entity.kind==='line'?{...entity,start:shifted[0],end:shifted[1]}:{...entity,points:shifted});
}

/** Create independent exact planar offset copies. All selected entities must be
 * editable, and every candidate is validated before IDs are allocated or a new
 * document is returned. Dimensions remain only on their unchanged originals.
 */
function* calculateOffset(input:CadDrawingDocument,entityIds:readonly string[],options:CadDrawingOffsetOptions):Generator<void,CadDrawingOffsetResult,unknown>{
 if(!options||!Number.isFinite(options.distance)||options.distance===0||typeof options.allocateId!=='function')fail('distance must be finite and nonzero and an ID allocator is required');
 const distance=options.distance,allocateId=options.allocateId,document=cadValidateDrawingDocument(input);
 if(!Array.isArray(entityIds)||!entityIds.length||Array.from(entityIds).some(id=>typeof id!=='string')||new Set(entityIds).size!==entityIds.length)fail('select distinct existing entities');
 const index=new Map(document.entities.map(entity=>[entity.id,entity])),layerIndex=new Map(document.layers.map(layer=>[layer.id,layer]));
 const selected=entityIds.map(id=>{const entity=index.get(id);if(!entity)fail('a selected entity no longer exists');const layer=layerIndex.get(entity!.layerId)!;if(!layer.visible||layer.locked)fail('every selected entity requires a visible unlocked layer');return entity!;});
 if(document.entities.length+selected.length>cadDrawingLimits.entities||[...document.entities,...selected].reduce((sum,entity)=>sum+(entity.kind==='spline'?entity.controlPoints.length:entity.kind==='region'?entity.loops.reduce((total,loop)=>total+loop.points.length,0):(entity.kind==='polyline'||entity.kind==='path')?entity.points.length:entity.kind==='line'?2:1),0)>cadDrawingLimits.vertices)fail('drawing entity or vertex budget exceeded');
 if(selected.some(entity=>entity.kind==='point'||entity.kind==='text'))fail('offset requires geometric entities');
 if(selected.some(entity=>entity.kind==='region'))fail('filled-region offset requires loop-specific editing');
 const references=(entity:CadDrawingEntity)=>(entity.sourceRef?1:0)+(entity.sourceRefs?.length??0);if(document.entities.reduce((sum,e)=>sum+references(e),0)+selected.reduce((sum,e)=>sum+references(e),0)>cadDrawingLimits.sourceRefs)fail('drawing source reference budget exceeded');
 yield;const budget:TopologyBudget={comparisons:0},candidates:CadDrawingEntity[]=[];for(const entity of selected){candidates.push(yield* offsetEntity(entity,distance,budget));yield;}
 const occupied=new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(dimension=>dimension.id)]);
 const copies:CadDrawingEntity[]=[];for(const entity of candidates){const id=allocateId(entity.id);if(occupied.has(id))fail('new entity ID collides with an existing identity');occupied.add(id);copies.push(cadValidateDrawingEntity({...entity,id}));yield;}
 return{document:cadValidateDrawingDocument({...document,entities:[...document.entities,...copies]}),selectedIds:copies.map(entity=>entity.id)};
}

export function cadDrawingOffset(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingOffsetOptions):CadDrawingOffsetResult{const task=calculateOffset(input,ids,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export type CadDrawingOffsetAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
export async function cadDrawingOffsetAsync(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingOffsetOptions,asyncOptions:CadDrawingOffsetAsyncOptions={}):Promise<CadDrawingOffsetResult>{const task=calculateOffset(input,ids,options),check=()=>{if(asyncOptions.signal?.aborted){const error=new Error('Offset was aborted');error.name='AbortError';throw error;}},pause=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0)));let first=true,start=performance.now();try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await pause();check();start=performance.now();}}}finally{task.return(undefined as never);}}
