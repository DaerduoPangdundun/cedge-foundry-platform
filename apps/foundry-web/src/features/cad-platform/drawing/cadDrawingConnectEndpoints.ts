import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingLimits,cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingDimension,type CadDrawingPoint as Point,type CadDrawingSourceRef} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {cadDrawingCurvePathCandidate,cadDrawingCertifyReversedPathEdge} from './cadDrawingPathEditPrecision';
import {cadDrawingQuantity,cadDrawingDimensionGeometry} from './cadDrawingGeometry';
import {cadDrawingAngularGeometryFromEntity} from './cadDrawingAngularDimension';
import {cadDrawingArcPoint} from './cadDrawingArc';
import {cadDrawingCoordinateUlp} from './cadDrawingArcPrecision';
import {cadDrawingPathEdge,type CadDrawingAnalyticPath} from './cadDrawingPath';

export type CadDrawingConnectEndpoint='start'|'end';
export type CadDrawingConnectEndpointsOptions={firstEndpoint:CadDrawingConnectEndpoint;secondEndpoint:CadDrawingConnectEndpoint;close?:boolean};
export type CadDrawingConnectEndpointsRuntime={signal?:AbortSignal;yieldControl?:()=>Promise<void>};
export type CadDrawingConnectEdgeMapping={edgeIndices:number[];reversed:boolean;radialEdgeIndex:number};
export type CadDrawingConnectEndpointsResult={
 document:CadDrawingDocument;selectedIds:string[];entityId:string;consumedEntityIds:string[];
 addedEdgeIndices:number[];closed:boolean;vertexMappings:Record<string,number[]>;
 edgeMappings:Record<string,CadDrawingConnectEdgeMapping[]>;remappedDimensionCount:number;
 bridgeSegments:{start:Point;end:Point}[];addedLength:number;originalLength:number;resultLength:number;sharedEndpointCount:number;
};
type OpenEntity=Extract<CadDrawingEntity,{kind:'point'|'line'|'polyline'|'path'|'arc'}>;
type Prepared={entity:OpenEntity;path:CadDrawingAnalyticPath;vertices:number[];edges:CadDrawingConnectEdgeMapping[];reversed:boolean;directionError:number};
const equal=(a:Point,b:Point)=>a[0]===b[0]&&a[1]===b[1];
function fail(reason:string):never{throw Error('Cannot connect endpoints: '+reason+'. No entities were changed.');}
const count=(e:CadDrawingEntity)=>e.kind==='spline'?e.controlPoints.length:e.kind==='line'?2:e.kind==='polyline'||e.kind==='path'?e.points.length:1;
const refKey=(ref:CadDrawingSourceRef)=>JSON.stringify([ref.handle,ref.entityType,ref.sourceInstanceKey,ref.primitivePath]);
const sameDimension=(a:CadDrawingDimension,b:CadDrawingDimension)=>{const keys=Object.keys(a) as (keyof CadDrawingDimension)[];return keys.length===Object.keys(b).length&&keys.every(k=>a[k]===b[k]);};
function arcPointCount(e:OpenEntity){if(e.kind!=='arc')return count(e);const a=cadDrawingArcPoint(e,0),b=cadDrawingArcPoint(e,1);return Math.hypot(b[0]-a[0],b[1]-a[1])<=1e-9?4:2;}
function* calculate(document:CadDrawingDocument,ids:readonly string[],options:CadDrawingConnectEndpointsOptions):Generator<void,CadDrawingConnectEndpointsResult,unknown>{
 const selected=cadDrawingEditableSelection(document,ids),first=selected[0]!;
 if(selected.some(e=>e.layerId!==first.layerId))fail('both entities must share a layer');
 const widthSource=selected.find(entity=>entity.kind==='path'&&entity.constantWidth!==undefined),constantWidth=widthSource?.kind==='path'?widthSource.constantWidth:undefined;
 if(selected.some(entity=>entity.kind!=='point'&&(entity.kind==='path'?entity.constantWidth??0:0)!==(constantWidth??0)))fail('both paths must have the same constant width');
 if(selected.some(e=>e.kind!=='point'&&e.kind!=='line'&&e.kind!=='arc'&&((e.kind!=='polyline'&&e.kind!=='path')||e.closed)))fail('select two points or open lines, polylines, analytic paths or arcs');
 const hasPoint=selected.some(entity=>entity.kind==='point');
 if(hasPoint&&options.close)fail('point connections create one open bridge and cannot request closure');
 const identitySource=selected.find(entity=>entity.kind!=='point')??first;
 const sources=selected as OpenEntity[],references=new Map<string,CadDrawingSourceRef>();
 for(const e of sources)for(const ref of [...(e.sourceRef?[e.sourceRef]:[]),...(e.sourceRefs??[])])references.set(refKey(ref),ref);
 if(references.size>cadDrawingLimits.refsPerEntity)fail('combined source reference budget exceeded');
 const plannedCount=arcPointCount(sources[0]!)+arcPointCount(sources[1]!);
 const oldCount=document.entities.reduce((sum,e)=>sum+count(e),0)-count(sources[0]!)-count(sources[1]!);
 // Exact endpoint aliases are accounted for before admitting a near-capacity document.
 const endpoint=(e:OpenEntity,side:CadDrawingConnectEndpoint):Point=>e.kind==='point'?e.position:e.kind==='line'?e[side]:e.kind==='arc'?cadDrawingArcPoint(e,side==='start'?0:1):e.points[side==='start'?0:e.points.length-1]!;
 const primaryAlias=equal(endpoint(sources[0]!,options.firstEndpoint),endpoint(sources[1]!,options.secondEndpoint));
 if(hasPoint&&primaryAlias)fail('a point connection requires distinct selected endpoint positions');
 const opposite=(side:CadDrawingConnectEndpoint):CadDrawingConnectEndpoint=>side==='start'?'end':'start';
 const closingAlias=!!options.close&&equal(endpoint(sources[0]!,opposite(options.firstEndpoint)),endpoint(sources[1]!,opposite(options.secondEndpoint)));
 if(oldCount+plannedCount-Number(primaryAlias)-Number(closingAlias)>cadDrawingLimits.vertices)fail('total drawing vertex budget exceeded');
 yield;
 let work=0,last=performance.now();const checkpoint=()=>++work%256===0||performance.now()-last>=8;
 const prepared:Prepared[]=[];
 for(let sourceIndex=0;sourceIndex<2;sourceIndex++){
  const e=sources[sourceIndex]!,converted=e.kind==='arc'?cadDrawingCurvePathCandidate(e):undefined;
  const rawPoints=e.kind==='point'?[e.position]:e.kind==='line'?[e.start,e.end]:e.kind==='arc'?converted!.shape.points:e.points;
  const rawBulges=e.kind==='path'?e.bulges:e.kind==='arc'?converted!.shape.bulges:Array(rawPoints.length-1).fill(0) as number[];
  const sourcePath:CadDrawingAnalyticPath={id:e.id,layerId:e.layerId,kind:'path',closed:false,points:[],bulges:[]};
  for(const p of rawPoints){sourcePath.points.push([...p]);if(checkpoint()){last=performance.now();yield;}}
  for(const b of rawBulges){sourcePath.bulges.push(b);if(checkpoint()){last=performance.now();yield;}}
  const reversed=sourceIndex===0?options.firstEndpoint==='start':options.secondEndpoint==='end';
  let path=sourcePath,directionError=0;
  const n=sourcePath.points.length,m=n-1;
  if(reversed){path={...sourcePath,points:[],bulges:[]};for(let i=n-1;i>=0;i--){path.points.push([...sourcePath.points[i]!]);if(checkpoint()){last=performance.now();yield;}}for(let i=m-1;i>=0;i--){const b=sourcePath.bulges[i]!;path.bulges.push(b===0?0:-b);if(checkpoint()){last=performance.now();yield;}}
   for(let i=0;i<m;i++){if(sourcePath.bulges[i]!==0)directionError=Math.max(directionError,cadDrawingCertifyReversedPathEdge(sourcePath,path,i,m-1-i));if(checkpoint()){last=performance.now();yield;}}
  }
  const vertices:number[]=[],edges:CadDrawingConnectEdgeMapping[]=[];
  if(e.kind!=='arc')for(let i=0;i<n;i++){vertices.push(reversed?n-1-i:i);if(checkpoint()){last=performance.now();yield;}}
  if(e.kind==='arc'){const edgeIndices=Array.from({length:m},(_,i)=>reversed?m-1-i:i);edges.push({edgeIndices,reversed,radialEdgeIndex:reversed?m-1-converted!.radialEdgeIndex:converted!.radialEdgeIndex});}
  else for(let i=0;i<m;i++){const mapped=reversed?m-1-i:i;edges.push({edgeIndices:[mapped],reversed,radialEdgeIndex:mapped});if(checkpoint()){last=performance.now();yield;}}
  prepared.push({entity:e,path,vertices,edges,reversed,directionError});
 }
 const a=prepared[0]!,b=prepared[1]!,points:Point[]=[],bulges:number[]=[],addedEdgeIndices:number[]=[],bridgeSegments:{start:Point;end:Point}[]=[];let addedLength=0,sharedEndpointCount=0;
 for(const point of a.path.points){points.push([...point]);if(checkpoint()){last=performance.now();yield;}}
 for(const bulge of a.path.bulges){bulges.push(bulge);if(checkpoint()){last=performance.now();yield;}}
 const addBridge=(start:Point,end:Point)=>{const length=Math.hypot(end[0]-start[0],end[1]-start[1]);if(!Number.isFinite(length)||length<=1e-9)fail('a nonzero gap is too short to represent as a real edge');addedEdgeIndices.push(bulges.length);bulges.push(0);bridgeSegments.push({start:[...start],end:[...end]});addedLength+=length;};
 const shared=equal(points[points.length-1]!,b.path.points[0]!);let offset:number;
 if(shared){sharedEndpointCount++;offset=points.length-1;}else{addBridge(points[points.length-1]!,b.path.points[0]!);offset=points.length;}
 for(let i=shared?1:0;i<b.path.points.length;i++){points.push([...b.path.points[i]!]);if(checkpoint()){last=performance.now();yield;}}
 for(const value of b.path.bulges){bulges.push(value);if(checkpoint()){last=performance.now();yield;}}
 const vertexMappings:Record<string,number[]>=Object.create(null),edgeMappings:Record<string,CadDrawingConnectEdgeMapping[]>=Object.create(null);
 for(let i=0;i<2;i++){const p=prepared[i]!,shift=i===0?0:offset;if(p.entity.kind!=='arc'){const mapped:number[]=[];for(const index of p.vertices){mapped.push(index+shift);if(checkpoint()){last=performance.now();yield;}}vertexMappings[p.entity.id]=mapped;}const mapped:CadDrawingConnectEdgeMapping[]=[];for(const edge of p.edges){mapped.push({edgeIndices:edge.edgeIndices.map(index=>index+shift),reversed:edge.reversed,radialEdgeIndex:edge.radialEdgeIndex+shift});if(checkpoint()){last=performance.now();yield;}}edgeMappings[p.entity.id]=mapped;}
 if(options.close){if(equal(points[points.length-1]!,points[0]!)){sharedEndpointCount++;const oldLast=points.length-1;points.pop();for(const map of Object.values(vertexMappings))for(let i=0;i<map.length;i++){if(map[i]===oldLast)map[i]=0;if(checkpoint()){last=performance.now();yield;}}}else addBridge(points[points.length-1]!,points[0]!);}
 const refs=[...references.values()],identity={id:identitySource.id,layerId:identitySource.layerId,...(identitySource.name!==undefined?{name:identitySource.name}:{}),...(refs.length===1?{sourceRef:refs[0]}:refs.length>1?{sourceRefs:refs}:{})};
 const mixed=sources.some(e=>e.kind==='arc'||e.kind==='path')||!!options.close&&points.length===2;
 const target:CadDrawingEntity=sources.every(entity=>entity.kind==='point')?{...identity,kind:'line',start:points[0]!,end:points[1]!}:mixed?{...identity,kind:'path',points,bulges,closed:!!options.close,...(constantWidth!==undefined?{constantWidth}:{})}:{...identity,kind:'polyline',points,closed:!!options.close};
 const dimensions:CadDrawingDimension[]=[];let remappedDimensionCount=0;
 for(const dimension of document.dimensions){const sourceIndex=sources.findIndex(e=>e.id===dimension.entityId);let next=dimension;
  if(sourceIndex>=0){const p=prepared[sourceIndex]!,source=p.entity;
   if(dimension.kind==='angle'){
    const before=cadDrawingAngularGeometryFromEntity(source,dimension),vertexIndex=vertexMappings[source.id]![dimension.vertexIndex!]!;
    next={...dimension,entityId:identitySource.id,vertexIndex,...(p.reversed&&before.valueRad===Math.PI?{reflex:!dimension.reflex}:{})};
    const after=cadDrawingAngularGeometryFromEntity(target,next),unitReadError=8*Math.max(cadDrawingCoordinateUlp(before.center[0]),cadDrawingCoordinateUlp(before.center[1]),cadDrawingCoordinateUlp(1));
    if(Math.cos(before.textAngle-after.textAngle)<=0||Math.abs(before.valueRad-after.valueRad)>2*p.directionError+unitReadError)fail('the original angular sector cannot be preserved at this precision');
   }else{
    const mapping=edgeMappings[source.id]![dimension.edgeIndex??0]!;
    if(dimension.kind==='arc-length'||dimension.kind==='arc-sweep'){
     if((source.kind!=='path'&&source.kind!=='arc')||target.kind!=='path')fail('the original arc annotation lost its path');
     const mapped=cadDrawingRemapArcDimensionRange(dimension,source,target,index=>edgeMappings[source.id]![index]?.edgeIndices,{reversed:p.reversed});
     if(!mapped)fail('the complete arc annotation cannot be preserved');next=mapped;
    }else next={...dimension,entityId:identitySource.id,edgeIndex:dimension.kind==='aligned'?mapping.edgeIndices[0]!:mapping.radialEdgeIndex,...(p.reversed&&dimension.kind==='aligned'&&dimension.axis===undefined?{offset:-dimension.offset}:{})};
    if(dimension.kind==='radius'||dimension.kind==='diameter'){
     const before=cadDrawingDimensionGeometry({...document,entities:[source]},dimension),after=cadDrawingDimensionGeometry({...document,entities:[target]},next),arc=source.kind==='arc'?source:source.kind==='path'?cadDrawingPathEdge(source,dimension.edgeIndex!).arc:undefined;
     if(!arc||target.kind!=='path')fail('a radial dimension lost its analytic support');const nextArc=cadDrawingPathEdge(target,next.edgeIndex!).arc!;
     const cap=1e-7*Math.min(arc.radius,nextArc.radius,arc.radius*Math.abs(arc.sweepAngle),nextArc.radius*Math.abs(nextArc.sweepAngle));
     if(Math.hypot(before.end[0]-after.end[0],before.end[1]-after.end[1])>cap||Math.hypot(before.start[0]-after.start[0],before.start[1]-after.start[1])>2*cap||Math.abs(before.value-after.value)>2*cap)fail('the original radial annotation cannot be preserved at this precision');
    }
   }
   if(!sameDimension(dimension,next))remappedDimensionCount++;
  }
  dimensions.push(next);if(checkpoint()){last=performance.now();yield;}
 }
 yield;
 const result=cadValidateDrawingDocument({...document,entities:document.entities.flatMap(e=>e.id===identitySource.id?[target]:sources.some(source=>source.id===e.id)?[]:[e]),dimensions});
 const originalLength=cadDrawingQuantity(sources[0]!).length+cadDrawingQuantity(sources[1]!).length,resultLength=cadDrawingQuantity(result.entities.find(e=>e.id===identitySource.id)!).length;
 if(![addedLength,originalLength,resultLength].every(Number.isFinite))fail('length totals are not finite');
 return{document:result,selectedIds:[identitySource.id],entityId:identitySource.id,consumedEntityIds:sources.filter(source=>source.id!==identitySource.id).map(source=>source.id),addedEdgeIndices,closed:!!options.close,vertexMappings,edgeMappings,remappedDimensionCount,bridgeSegments,addedLength,originalLength,resultLength,sharedEndpointCount};
}
/** Connect explicit open endpoints with real straight edges. Exact equality is
 * a shared vertex alias, never a tolerance weld. Crossings stay ordinary CAD
 * crossings: this operation is not a region union or a net-area certificate. */
export async function cadDrawingConnectEndpointsAsync(input:CadDrawingDocument,ids:readonly string[],options:CadDrawingConnectEndpointsOptions,runtime:CadDrawingConnectEndpointsRuntime={}):Promise<CadDrawingConnectEndpointsResult>{
 const signal=runtime.signal,pause=runtime.yieldControl??(()=>new Promise<void>(resolve=>setTimeout(resolve,0))),check=()=>{if(signal?.aborted)throw new DOMException('Connect endpoints cancelled','AbortError');};check();
 if(!Array.isArray(ids)||ids.length!==2||ids.some(id=>typeof id!=='string')||!Object.hasOwn(ids,0)||!Object.hasOwn(ids,1))fail('select exactly two distinct editable open entities');
 if(!options||!['start','end'].includes(options.firstEndpoint)||!['start','end'].includes(options.secondEndpoint)||options.close!==undefined&&typeof options.close!=='boolean')fail('choose valid start/end endpoints and closure');
 const selected=[...ids],snapshot={firstEndpoint:options.firstEndpoint,secondEndpoint:options.secondEndpoint,close:options.close??false},document=cadValidateDrawingDocument(input),task=calculate(document,selected,snapshot);check();
 try{let step=task.next();while(!step.done){await pause();check();step=task.next();}check();return step.value;}finally{task.return(undefined as never);}
}
