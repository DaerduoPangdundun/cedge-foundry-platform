import {cadDrawingPathNetRegionsTask} from './cadDrawingPathNetRegions';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint,type CadDrawingSourceRef} from './cadDrawingDocument';
import {createCadDrawingNetCirclePredicates} from './cadDrawingNetRegionPredicates';

export type CadDrawingNetRegionsOptions={scope:'selection'|'all';selectedIds?:readonly string[];includeHidden?:boolean};
export type CadDrawingNetRegionContour={entityId:string;layerId:string;layerName:string;kind:'circle'|'polyline'|'path';name?:string;parentId:string|null;depth:number;role:'outer'|'hole'|'island';area:number;perimeter:number;sign:1|-1;sourceRef?:CadDrawingSourceRef;sourceRefs?:CadDrawingSourceRef[]};
export type CadDrawingNetRegionsReport={scope:'selection'|'all';includeHidden:boolean;contours:CadDrawingNetRegionContour[];netArea:number;positiveArea:number;holeArea:number;boundaryLength:number;rootCount:number;holeCount:number;islandCount:number;excludedOpenCount:number;excludedHiddenCount:number;originMetres:[number,number,number];sourceCopy?:{fileName:string;sourceSha256:string;unitPolicySha256:string;geometryQuality?:import('./cadDrawingDocument').CadDrawingSourceGeometryQuality}};
export type CadDrawingNetRegionsAsyncOptions={signal?:AbortSignal;yieldTask?:()=>Promise<void>};
export const CAD_DRAWING_NET_REGIONS_COMPARISON_LIMIT=2_000_000;
type Point=CadDrawingPoint;
type Closed=Extract<CadDrawingEntity,{kind:'circle'|'polyline'}>;
type Box={minX:number;minY:number;maxX:number;maxY:number};
type Segment=Box&{a:Point;b:Point;index:number};
type Contour={entity:Closed;box:Box;segments:Segment[];area:number;perimeter:number;containers:number[]};
const fail=(message:string):never=>{throw Error('Cannot calculate net regions: '+message);};
function compensated(){let sum=0,correction=0;return{add(value:number){const total=sum+value;correction+=Math.abs(sum)>=Math.abs(value)?(sum-total)+value:(value-total)+sum;sum=total;},value(){return sum+correction;}};}
const overlap=(a:Box,b:Box)=>a.minX<=b.maxX&&b.minX<=a.maxX&&a.minY<=b.maxY&&b.minY<=a.maxY;
const on=(a:Point,b:Point,p:Point)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
/** Keep large sorting phases cooperative too, rather than hiding an unbounded
 * native Array.sort inside an otherwise interruptible analysis slice. */
function* cooperativeSort<T>(values:readonly T[],compare:(a:T,b:T)=>number):Generator<void,T[],unknown>{
 let source=Array.from(values),target=Array<T>(source.length);
 for(let width=1;width<source.length;width*=2){
  for(let start=0;start<source.length;start+=width*2){let left=start,right=Math.min(start+width,source.length),output=start;const middle=right,end=Math.min(start+width*2,source.length);
   while(left<middle||right<end){target[output++]=right>=end||left<middle&&compare(source[left]!,source[right]!)<=0?source[left++]!:source[right++]!;yield;}}
  const old=source;source=target;target=old;
 }
 return source;
}

function* calculate(input:CadDrawingDocument,options:CadDrawingNetRegionsOptions):Generator<void,CadDrawingNetRegionsReport,unknown>{
 yield;
 if(!options||!['selection','all'].includes(options.scope)||options.includeHidden!==undefined&&typeof options.includeHidden!=='boolean')fail('invalid analysis scope');
 const doc=cadValidateDrawingDocument(input),includeHidden=options.includeHidden??false,layers=new Map(doc.layers.map(layer=>[layer.id,layer]));
 if(doc.entities.some(entity=>entity.kind==='path'&&(options.scope==='all'||options.selectedIds?.includes(entity.id))))return yield* cadDrawingPathNetRegionsTask(doc,options);
 let candidates:CadDrawingEntity[],excludedOpenCount=0,excludedHiddenCount=0,comparisons=0;
 const tick=()=>{if(++comparisons>CAD_DRAWING_NET_REGIONS_COMPARISON_LIMIT)fail('global topology comparison budget exceeded');};
 if(options.scope==='selection'){
  const ids=options.selectedIds??[];if(!Array.isArray(ids)||!ids.length)fail('selection must contain closed contours');const seen=new Set<string>(),entities=new Map(doc.entities.map(entity=>[entity.id,entity]));candidates=[];
  for(const id of ids){if(typeof id!=='string'||seen.has(id))fail('selection contains invalid or duplicate identities');seen.add(id);const entity=entities.get(id);if(!entity)fail('a selected entity is missing');if(!includeHidden&&!layers.get(entity!.layerId)!.visible)fail('explicitly include hidden layers before analyzing a hidden selection');if(entity!.kind!=='circle'&&(entity!.kind!=='polyline'||!entity!.closed))fail('every selected entity must be a closed circle or polyline');candidates.push(entity!);yield;}
 }else{
  candidates=[];for(const entity of doc.entities){if(entity.kind==='point'||entity.kind==='text'||entity.kind==='region')continue;if(!includeHidden&&!layers.get(entity.layerId)!.visible){excludedHiddenCount++;}else if(entity.kind!=='circle'&&(entity.kind!=='polyline'||!entity.closed)){excludedOpenCount++;}else candidates.push(entity);yield;}
 }
 const predicates=createCadPlanarPredicates(),circle=createCadDrawingNetCirclePredicates(),contours:Contour[]=[];
 function segmentHit(a:Segment,b:Segment){const ac=predicates.orientation(a.a,a.b,b.a),ad=predicates.orientation(a.a,a.b,b.b),ca=predicates.orientation(b.a,b.b,a.a),cb=predicates.orientation(b.a,b.b,a.b);return ac*ad<0&&ca*cb<0||ac===0&&on(a.a,a.b,b.a)||ad===0&&on(a.a,a.b,b.b)||ca===0&&on(b.a,b.b,a.a)||cb===0&&on(b.a,b.b,a.b);}
 for(const source of candidates){
  const entity=source as Closed;
  if(entity.kind==='circle'){const [x,y]=entity.center,r=entity.radius;contours.push({entity,box:{minX:x-r,minY:y-r,maxX:x+r,maxY:y+r},segments:[],area:Math.PI*r*r,perimeter:2*Math.PI*r,containers:[]});yield;continue;}
  const points=entity.points,origin=points[0]!,segments:Segment[]=[],twiceArea=compensated(),length=compensated();let magnitude=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  for(let i=0;i<points.length;i++){
   const a=points[i]!,b=points[(i+1)%points.length]!,left=(a[0]-origin[0])*(b[1]-origin[1]),right=(b[0]-origin[0])*(a[1]-origin[1]);twiceArea.add(left-right);magnitude+=Math.abs(left)+Math.abs(right);length.add(Math.hypot(b[0]-a[0],b[1]-a[1]));minX=Math.min(minX,a[0]);minY=Math.min(minY,a[1]);maxX=Math.max(maxX,a[0]);maxY=Math.max(maxY,a[1]);
   segments.push({a,b,index:i,minX:Math.min(a[0],b[0]),maxX:Math.max(a[0],b[0]),minY:Math.min(a[1],b[1]),maxY:Math.max(a[1],b[1])});yield;
  }
  const area=Math.abs(twiceArea.value())/2;
  if(!Number.isFinite(area)||area<=0||Math.abs(twiceArea.value())<=Number.EPSILON*64*magnitude)fail('polygon area is degenerate or numerically uncertain');
  const ordered=yield* cooperativeSort(segments,(a,b)=>a.minX-b.minX||a.index-b.index);
  for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
   const a=ordered[i]!,b=ordered[j]!;if(b.minX>a.maxX)break;tick();yield;if(!overlap(a,b))continue;
   const adjacent=Math.abs(a.index-b.index)===1||Math.abs(a.index-b.index)===points.length-1;
   if(adjacent){const ab=predicates.orientation(a.a,a.b,b.a),ac=predicates.orientation(a.a,a.b,b.b);if(ab===0&&ac===0){const axis=Math.abs(a.b[0]-a.a[0])>=Math.abs(a.b[1]-a.a[1])?0:1;if(Math.min(Math.max(a.a[axis]!,a.b[axis]!),Math.max(b.a[axis]!,b.b[axis]!))>Math.max(Math.min(a.a[axis]!,a.b[axis]!),Math.min(b.a[axis]!,b.b[axis]!)))fail('polygon doubles back or overlaps itself');}}
   else if(segmentHit(a,b))fail('polygon self-intersects or touches itself');
  }
  contours.push({entity,box:{minX,minY,maxX,maxY},segments:ordered,area,perimeter:length.value(),containers:[]});yield;
 }
 function* inPolygon(point:Point,contour:Contour):Generator<void,boolean,unknown>{let winding=0;for(const segment of contour.segments){tick();yield;const {a,b}=segment,side=predicates.orientation(a,b,point);if(side===0&&on(a,b,point))fail('contour probe touches another boundary');if(a[1]<=point[1]){if(b[1]>point[1]&&side>0)winding++;}else if(b[1]<=point[1]&&side<0)winding--;}return winding!==0;}
 function* relation(a:Contour,b:Contour):Generator<void,-1|0|1,unknown>{
  if(a.entity.kind==='circle'&&b.entity.kind==='circle'){tick();yield;return circle.circles(a.entity,b.entity);}
  if(a.entity.kind==='polyline'&&b.entity.kind==='polyline'){
   for(const first of a.segments)for(const second of b.segments){if(second.minX>first.maxX)break;tick();yield;if(overlap(first,second)&&segmentHit(first,second))fail('polygon boundaries intersect, touch or coincide');}
   const aInside=yield* inPolygon(a.entity.points[0]!,b),bInside=yield* inPolygon(b.entity.points[0]!,a);if(aInside&&bInside)fail('ambiguous containment');return aInside?1:bInside?-1:0;
  }
  const circular=a.entity.kind==='circle'?a:b,polygon=a.entity.kind==='polyline'?a:b,c=circular.entity as Extract<Closed,{kind:'circle'}>,p=polygon.entity as Extract<Closed,{kind:'polyline'}>;
  for(const segment of polygon.segments){tick();yield;if(overlap(segment,circular.box)&&circle.segmentTouchesCircle(segment.a,segment.b,c.center,c.radius))fail('circle and polygon boundaries intersect or touch');}
  tick();yield;const vertexSide=circle.pointCircle(p.points[0]!,c.center,c.radius);if(vertexSide===0)fail('circle and polygon boundaries touch');
  // Probe the polygon boundary first. Using both centres alone would falsely
  // claim mutual containment when a polygon surrounds the centre of its circle.
  if(vertexSide<0)return circular===a?-1:1;
  const circleInside=yield* inPolygon(c.center,polygon);return circleInside?(circular===a?1:-1):0;
 }
 const sweep=yield* cooperativeSort(contours.map((contour,index)=>({contour,index})),(a,b)=>a.contour.box.minX-b.contour.box.minX||a.index-b.index);
 for(let i=0;i<sweep.length;i++)for(let j=i+1;j<sweep.length;j++){
  const a=sweep[i]!,b=sweep[j]!;if(b.contour.box.minX>a.contour.box.maxX)break;tick();yield;if(!overlap(a.contour.box,b.contour.box))continue;const result=yield* relation(a.contour,b.contour);if(result===-1)b.contour.containers.push(a.index);else if(result===1)a.contour.containers.push(b.index);
 }
 const rows:CadDrawingNetRegionContour[]=[],positive=compensated(),holes=compensated(),net=compensated(),boundary=compensated();let rootCount=0,holeCount=0,islandCount=0;
 for(const contour of contours){
  const depth=contour.containers.length;let parent:number|null=null,parentDepth=-1;
  for(const candidate of contour.containers){tick();yield;const candidateDepth=contours[candidate]!.containers.length;if(candidateDepth===parentDepth)fail('ambiguous containment parents');if(candidateDepth>parentDepth){parent=candidate;parentDepth=candidateDepth;}}
  if(depth&&parentDepth!==depth-1)fail('containment does not form a unique nesting hierarchy');
  const role=depth===0?'outer':depth%2?'hole':'island',sign=depth%2?-1:1,entity=contour.entity,layer=layers.get(entity.layerId)!;
  if(role==='outer')rootCount++;else if(role==='hole')holeCount++;else islandCount++;
  if(sign===1)positive.add(contour.area);else holes.add(contour.area);net.add(sign*contour.area);boundary.add(contour.perimeter);
  rows.push({entityId:entity.id,layerId:entity.layerId,layerName:layer.name,kind:entity.kind,...(entity.name!==undefined?{name:entity.name}:{}),parentId:parent===null?null:contours[parent]!.entity.id,depth,role,area:contour.area,perimeter:contour.perimeter,sign,...(entity.sourceRef?{sourceRef:entity.sourceRef}:{}),...(entity.sourceRefs?{sourceRefs:entity.sourceRefs}:{})});yield;
 }
 const netArea=net.value(),positiveArea=positive.value(),holeArea=holes.value(),boundaryLength=boundary.value();
 if(![netArea,positiveArea,holeArea,boundaryLength].every(Number.isFinite)||rows.length&&(netArea<=0||netArea<=Number.EPSILON*64*(positiveArea+holeArea)))fail('net area is numerically uncertain');
 return{scope:options.scope,includeHidden,contours:rows,netArea,positiveArea,holeArea,boundaryLength,rootCount,holeCount,islandCount,excludedOpenCount,excludedHiddenCount,originMetres:[...(doc.originMetres??[0,0,0])],...(doc.sourceCopy?{sourceCopy:{...(doc.sourceCopy.geometryQuality?{geometryQuality:{...doc.sourceCopy.geometryQuality}}:{}),fileName:doc.sourceCopy.source.fileName,sourceSha256:doc.sourceCopy.source.sourceSha256,unitPolicySha256:doc.sourceCopy.source.unitPolicySha256}}:{})};
}
export function cadDrawingNetRegions(document:CadDrawingDocument,options:CadDrawingNetRegionsOptions):CadDrawingNetRegionsReport{const task=calculate(document,options);for(;;){const next=task.next();if(next.done)return next.value;}}
export async function cadDrawingNetRegionsAsync(document:CadDrawingDocument,options:CadDrawingNetRegionsOptions,asyncOptions:CadDrawingNetRegionsAsyncOptions={}):Promise<CadDrawingNetRegionsReport>{
 const check=()=>{if(asyncOptions.signal?.aborted){const error=new Error('Net region calculation was aborted');error.name='AbortError';throw error;}},yieldTask=asyncOptions.yieldTask??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),task=calculate(document,options);let start=performance.now(),first=true;
 try{for(;;){check();const next=task.next();if(next.done){check();return next.value;}if(first||performance.now()-start>=8){first=false;await yieldTask();check();start=performance.now();}}}finally{task.return(undefined as never);}
}
