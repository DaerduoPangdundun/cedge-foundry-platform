import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingCurvePathCandidate} from './cadDrawingPathEditPrecision';
import {cadDrawingArcRoundoffEnvelope} from './cadDrawingArcPrecision';
import {cadDrawingArcPoint,cadDrawingArcContainsAngle} from './cadDrawingArc';
import {cadDrawingPathEdge} from './cadDrawingPath';
import {cadDrawingAngularGeometryFromEntity} from './cadDrawingAngularDimension';
import {createCadPlanarPredicates} from '../geometry/cadPlanarPredicates';
import {cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint,type CadDrawingSourceRef} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';

export type CadDrawingJoinOptions={tolerance:number};
export type CadDrawingJoinResult={document:CadDrawingDocument;selectedIds:string[];mergedEndpointCount:number;maxEndpointDisplacement:number;remappedDimensionCount:number};
export const CAD_DRAWING_JOIN_MAX_COMPARISONS=2_000_000;
type Point=CadDrawingPoint;
type Path=Extract<CadDrawingEntity,{kind:'line'|'polyline'|'arc'|'path'}>;
type Entry={path:number;forward:boolean};
const fail=(message:string):never=>{throw Error(`Cannot join drawing: ${message}`);};
const pointKey=(point:Point)=>JSON.stringify(point);
const refKey=(ref:CadDrawingSourceRef)=>JSON.stringify([ref.handle,ref.entityType,ref.sourceInstanceKey,ref.primitivePath]);

/** Branches and overlapping duplicate geometry are never hidden by a polyline.
 * Proper interior crossings remain ordinary crossings, not inferred junctions
 * or region unions; quantities retain the drawing's algebraic-area semantics.
 */
function assertNoBranchOrOverlap(points:Point[],closed:boolean,budget:{count:number},bulges?:number[]){
 const seen=new Set<string>();for(const point of points){const key=pointKey(point);if(seen.has(key))fail('result revisits a vertex and branches');seen.add(key);}
 const predicates=createCadPlanarPredicates(),count=points.length-(closed?0:1);
 const segments=Array.from({length:count},(_,index)=>{const a=points[index]!,b=points[(index+1)%points.length]!;return{a,b,index,minX:Math.min(a[0],b[0]),maxX:Math.max(a[0],b[0]),minY:Math.min(a[1],b[1]),maxY:Math.max(a[1],b[1])};}).filter(edge=>!bulges||bulges[edge.index]===0).sort((a,b)=>a.minX-b.minX||a.index-b.index);
 const on=(a:Point,b:Point,p:Point)=>p[0]>=Math.min(a[0],b[0])&&p[0]<=Math.max(a[0],b[0])&&p[1]>=Math.min(a[1],b[1])&&p[1]<=Math.max(a[1],b[1]);
 for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){
  const a=segments[i]!,b=segments[j]!;if(b.minX>a.maxX)break;
  if(++budget.count>CAD_DRAWING_JOIN_MAX_COMPARISONS)fail('topology verification budget exceeded');
  if(a.maxY<b.minY||b.maxY<a.minY)continue;
  const ac=predicates.orientation(a.a,a.b,b.a),ad=predicates.orientation(a.a,a.b,b.b);
  if(ac===0&&ad===0){const axis=Math.abs(a.b[0]-a.a[0])>=Math.abs(a.b[1]-a.a[1])?0:1;
   if(Math.min(Math.max(a.a[axis]!,a.b[axis]!),Math.max(b.a[axis]!,b.b[axis]!))>Math.max(Math.min(a.a[axis]!,a.b[axis]!),Math.min(b.a[axis]!,b.b[axis]!)))fail('duplicate or overlapping edges');}
  if(Math.abs(a.index-b.index)===1||closed&&Math.abs(a.index-b.index)===count-1)continue;
  const ca=predicates.orientation(b.a,b.b,a.a),cb=predicates.orientation(b.a,b.b,a.b);
  if(ac===0&&on(a.a,a.b,b.a)||ad===0&&on(a.a,a.b,b.b)||ca===0&&on(b.a,b.b,a.a)||cb===0&&on(b.a,b.b,a.b))fail('an endpoint touches another edge and branches');
 }
}

/** Join selected analytic linear paths into one unique chain/cycle. Source paths
 * are atomic pieces; no intermediate vertex, crossing or unselected object is
 * silently snapped, split or edited. Explicit near joins weld at the midpoint.
 */
export function cadDrawingJoin(input:CadDrawingDocument,entityIds:readonly string[],options:CadDrawingJoinOptions):CadDrawingJoinResult{
 if(!options||!Number.isFinite(options.tolerance)||options.tolerance<0)fail('tolerance must be finite and nonnegative');
 if(!Array.isArray(entityIds)||entityIds.length<2||Array.from(entityIds).some(id=>typeof id!=='string'))fail('select at least two editable paths');
 const document=cadValidateDrawingDocument(input),selected=cadDrawingEditableSelection(document,entityIds),first=selected[0]!;
 if(selected.some(entity=>entity.layerId!==first.layerId))fail('all selected paths must share a layer');
 const widthSource=selected.find(entity=>entity.kind==='path'&&entity.constantWidth!==undefined),constantWidth=widthSource?.kind==='path'?widthSource.constantWidth:undefined;
 if(selected.some(entity=>(entity.kind==='path'?entity.constantWidth??0:0)!==(constantWidth??0)))fail('selected paths must have the same constant width');
 if(selected.some(entity=>entity.kind!=='line'&&entity.kind!=='arc'&&((entity.kind!=='polyline'&&entity.kind!=='path')||entity.closed)))fail('only lines, arcs and open paths can be joined');
 const paths = selected as Path[];
 const converted = paths.map(entity => {
  if (entity.kind !== 'arc') return undefined;
  const start = cadDrawingArcPoint(entity, 0), end = cadDrawingArcPoint(entity, 1);
  if (Math.hypot(end[0] - start[0], end[1] - start[1]) <= 1e-9) return cadDrawingCurvePathCandidate(entity);
  return {shape: {kind: 'path' as const, points: [start, end], bulges: [Math.tan(entity.sweepAngle / 4)], closed: false}, radialEdgeIndex: 0};
 });
 const vertices = paths.map((entity, index) => entity.kind === 'line' ? [entity.start, entity.end] : entity.kind === 'arc' ? converted[index]!.shape.points : entity.points);
 const pathBulges = paths.map((entity, index) => entity.kind === 'arc' ? converted[index]!.shape.bulges : entity.kind === 'path' ? entity.bulges : Array(vertices[index]!.length - 1).fill(0));
 const mixed = paths.some(entity => entity.kind === 'arc' || entity.kind === 'path');
 const endpointEnvelopes=paths.flatMap((entity,i)=>[0,1].map(side=>{const bulge=pathBulges[i]![side===0?0:pathBulges[i]!.length-1]!;if(!bulge)return 0;const edge=entity.kind==='arc'?entity:cadDrawingPathEdge(entity as Extract<CadDrawingEntity,{kind:'path'}>,side===0?0:pathBulges[i]!.length-1).arc!;return cadDrawingArcRoundoffEnvelope([edge],[vertices[i]![side===0?0:vertices[i]!.length-1]!]);}));
 const endpointCurved=pathBulges.flatMap(bulges=>[bulges[0]!==0,bulges[bulges.length-1]!==0]);
 const endpoints:Point[]=vertices.flatMap(points=>[points[0]!,points[points.length-1]!]);
 const pairs=Array<number>(endpoints.length).fill(-1),welds:Point[]=Array(endpoints.length),budget={count:0};let mergedEndpointCount=0,maxEndpointDisplacement=0;
 function connect(a:number,b:number){
  if(pairs[a]!==-1||pairs[b]!==-1)fail('ambiguous neighbours or a branched endpoint');
  if(Math.floor(a/2)===Math.floor(b/2))fail('a selected open path closes onto itself');
  const p=endpoints[a]!,q=endpoints[b]!,gap=Math.hypot(p[0]-q[0],p[1]-q[1]),curved=endpointCurved[a]||endpointCurved[b];if(curved&&gap>endpointEnvelopes[a]!+endpointEnvelopes[b]!)fail('joining an arc across a real gap would change its radius; use exact shared endpoints');const middle:Point=curved?[...(!endpointCurved[a]?p:!endpointCurved[b]?q:p)]:[(p[0]+q[0])/2,(p[1]+q[1])/2];
  pairs[a]=b;pairs[b]=a;welds[a]=middle;welds[b]=middle;mergedEndpointCount++;
  maxEndpointDisplacement=Math.max(maxEndpointDisplacement,Math.hypot(p[0]-middle[0],p[1]-middle[1]),Math.hypot(q[0]-middle[0],q[1]-middle[1]));
 }
 if(mixed){const maximum=Math.max(options.tolerance,...endpointEnvelopes),ordered=endpoints.map((point,index)=>({point,index})).sort((a,b)=>a.point[0]-b.point[0]);for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){const a=ordered[i]!,b=ordered[j]!;if(b.point[0]-a.point[0]>maximum*2)break;if(++budget.count>CAD_DRAWING_JOIN_MAX_COMPARISONS)fail('endpoint verification budget exceeded');const gap=Math.hypot(a.point[0]-b.point[0],a.point[1]-b.point[1]);if(gap<=Math.max(options.tolerance,endpointEnvelopes[a.index]!+endpointEnvelopes[b.index]!))connect(a.index,b.index);}}else if(options.tolerance===0){
  const exact=new Map<string,number>();endpoints.forEach((point,index)=>{const key=pointKey(point),other=exact.get(key);if(other!==undefined)connect(other,index);else exact.set(key,index);});
 }else{
  const cells=new Map<string,number[]>(),tolerance=options.tolerance;
  endpoints.forEach((point,index)=>{
   const x=Math.floor(point[0]/tolerance),y=Math.floor(point[1]/tolerance),neighbours=new Set<string>();
   for(const dx of [-1,0,1])for(const dy of [-1,0,1])neighbours.add(`${x+dx},${y+dy}`);
   for(const key of neighbours)for(const other of cells.get(key)??[]){if(++budget.count>CAD_DRAWING_JOIN_MAX_COMPARISONS)fail('endpoint verification budget exceeded');const q=endpoints[other]!;if(Math.hypot(point[0]-q[0],point[1]-q[1])<=tolerance)connect(other,index);}
   const key=`${x},${y}`,cell=cells.get(key);if(cell)cell.push(index);else cells.set(key,[index]);
  });
 }
 const loose=pairs.filter(pair=>pair===-1).length;if(loose!==0&&loose!==2)fail('selection is disconnected');
 const closed=loose===0,visited=new Set<number>([0]),order:Entry[]=[{path:0,forward:true}],prefix:Entry[]=[];
 let tail=1;
 while(pairs[tail]!==-1){const other=pairs[tail]!,path=Math.floor(other/2);
  if(visited.has(path)){if(closed&&other===0)break;fail('selection does not form a unique chain');}
  const forward=other%2===0;order.push({path,forward});visited.add(path);tail=other^1;
 }
 if(!closed){let head=0;while(pairs[head]!==-1){const other=pairs[head]!,path=Math.floor(other/2);if(visited.has(path))fail('selection does not form a unique chain');const forward=other%2===1;prefix.push({path,forward});visited.add(path);head=other^1;}}
 if(visited.size!==paths.length)fail('selection is disconnected');
 const entries=[...prefix.reverse(),...order],points:Point[]=[],bulges:number[]=[],edgeMap=new Map<string,Map<number,{index:number;reversed:boolean;edgeIndices:number[];radialEdgeIndex:number}>>();
 for(const entry of entries){
  const original=vertices[entry.path]!,oriented=entry.forward?original:[...original].reverse(),head=entry.path*2+(entry.forward?0:1);
  if(points.length)points[points.length-1]=[...welds[head]!];
  const startIndex=points.length?points.length-1:0;const orientedBulges=entry.forward?pathBulges[entry.path]!:pathBulges[entry.path]!.slice().reverse().map(b=>-b);for(const b of orientedBulges)bulges.push(b);
  const mapping=new Map<number,{index:number;reversed:boolean;edgeIndices:number[];radialEdgeIndex:number}>(),source=paths[entry.path]!;
  if (source.kind === 'arc') {
   const count = oriented.length - 1;
   const indices = Array.from({length: count}, (_, i) => startIndex + (entry.forward ? i : count - 1 - i));
   const radial = converted[entry.path]!.radialEdgeIndex;
   mapping.set(0, {index: indices[0]!, reversed: !entry.forward, edgeIndices: indices, radialEdgeIndex: startIndex + (entry.forward ? radial : count - 1 - radial)});
  } else for (let edge = 0; edge < oriented.length - 1; edge++) {
   const index = startIndex + edge;
   mapping.set(entry.forward ? edge : oriented.length - 2 - edge, {index, reversed: !entry.forward, edgeIndices: [index], radialEdgeIndex: index});
  }
  edgeMap.set(source.id,mapping);
  for(let i=points.length?1:0;i<oriented.length;i++)points.push([...oriented[i]!] as Point);
 }
 if(closed){const start=entries[0]!.path*2+(entries[0]!.forward?0:1),middle=welds[start]!;points[0]=[...middle];points[points.length-1]=[...middle];points.pop();}
 assertNoBranchOrOverlap(points,closed,budget,mixed?bulges:undefined);
 if(mixed){const path={id:first.id,layerId:first.layerId,kind:'path' as const,points,bulges,closed},curves=bulges.map((b,i)=>b!==0?{index:i,edge:cadDrawingPathEdge(path,i)}:null).filter((value):value is NonNullable<typeof value>=>value!==null);
  for(const {index,edge} of curves){const arc=edge.arc!;for(let vertex=0;vertex<points.length;vertex++){if(vertex===index||vertex===(index+1)%points.length)continue;if(++budget.count>CAD_DRAWING_JOIN_MAX_COMPARISONS)fail('curved topology verification budget exceeded');const p=points[vertex]!,gap=Math.abs(Math.hypot(p[0]-arc.center[0],p[1]-arc.center[1])-arc.radius),envelope=Number.EPSILON*16*Math.max(arc.radius,...p.map(Math.abs));if(gap<=envelope&&cadDrawingArcContainsAngle(arc,Math.atan2(p[1]-arc.center[1],p[0]-arc.center[0]),0))fail('an endpoint touches a curved edge and branches');}}
  for(let i=0;i<curves.length;i++)for(let j=i+1;j<curves.length;j++){if(++budget.count>CAD_DRAWING_JOIN_MAX_COMPARISONS)fail('curved topology verification budget exceeded');const a=curves[i]!.edge.arc!,b=curves[j]!.edge.arc!,envelope=Number.EPSILON*16*Math.max(a.radius,b.radius,...a.center.map(Math.abs),...b.center.map(Math.abs));if(Math.hypot(a.center[0]-b.center[0],a.center[1]-b.center[1])<=envelope&&Math.abs(a.radius-b.radius)<=envelope){const inside=(x:typeof a,y:typeof b)=>{const point=cadDrawingArcPoint(x,.5);return cadDrawingArcContainsAngle(y,Math.atan2(point[1]-y.center[1],point[0]-y.center[0]),0);};if(inside(a,b)||inside(b,a))fail('duplicate or overlapping circular edges');}}
 }

 const references=new Map<string,CadDrawingSourceRef>();for(const entity of paths)for(const ref of [...(entity.sourceRef?[entity.sourceRef]:[]),...(entity.sourceRefs??[])])if(!references.has(refKey(ref)))references.set(refKey(ref),ref);
 const refs=[...references.values()];
 const result:CadDrawingEntity={id:first.id,layerId:first.layerId,...(first.name!==undefined?{name:first.name}:{}),...(refs.length===1?{sourceRef:refs[0]}:refs.length>1?{sourceRefs:refs}:{}),...(mixed?{kind:'path' as const,bulges,...(constantWidth!==undefined?{constantWidth}:{})}:{kind:'polyline' as const}),points,closed};
 const ids=new Set(entityIds),sourceById=new Map(paths.map(entity=>[entity.id,entity]));let remappedDimensionCount=0;
 const dimensions = document.dimensions.map(dimension => {
  if (!ids.has(dimension.entityId)) return dimension;
  const mapped = edgeMap.get(dimension.entityId)!.get(dimension.kind === 'angle' ? dimension.vertexIndex! : dimension.edgeIndex ?? 0)!;
  remappedDimensionCount++;
  if (dimension.kind === 'angle') {
   const flipSector = mapped.reversed && cadDrawingAngularGeometryFromEntity(sourceById.get(dimension.entityId)!, dimension).valueRad === Math.PI;
   return {...dimension, entityId: first.id, vertexIndex: (mapped.index + (mapped.reversed ? 1 : 0)) % points.length, ...(flipSector ? {reflex: !dimension.reflex} : {})};
  }
  if (dimension.kind === 'arc-length' || dimension.kind === 'arc-sweep') {
   const source = sourceById.get(dimension.entityId)!;
   const arcSource = source.kind === 'arc' || source.kind === 'path' ? source : fail('the original arc annotation lost its path');
   const targetPath = result.kind === 'path' ? result : fail('the original arc annotation lost its path');
   const range = cadDrawingRemapArcDimensionRange(dimension, arcSource, targetPath, index => edgeMap.get(source.id)!.get(index)?.edgeIndices, {reversed: mapped.reversed});
   if (!range) fail('the complete arc annotation cannot be preserved');
   return range;
  }
  return {...dimension, entityId: first.id, edgeIndex: dimension.kind === 'radius' || dimension.kind === 'diameter' ? mapped.radialEdgeIndex : mapped.index, offset: mapped.reversed && dimension.kind === 'aligned' && dimension.axis === undefined ? -dimension.offset : dimension.offset};
 });
 return{document:cadValidateDrawingDocument({...document,entities:document.entities.flatMap(entity=>entity.id===first.id?[result]:ids.has(entity.id)?[]:[entity]),dimensions}),selectedIds:[first.id],mergedEndpointCount,maxEndpointDisplacement,remappedDimensionCount};
}
