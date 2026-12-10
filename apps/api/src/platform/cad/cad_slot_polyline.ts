import {cadBulgeArc,cadPolylineFrame} from './cad_polyline_math.js';
import {finiteModelPoint,type CadModelGeometryRow,type CadModelPoint} from './cad_source_model_geometry.js';

export type SlotLine={row:CadModelGeometryRow;ends:[CadModelPoint,CadModelPoint];length:number;sourceSegmentIndices?:number[]};
export type SlotCap={row:CadModelGeometryRow;center:CadModelPoint;radius:number;ends:[CadModelPoint,CadModelPoint];outward:[number,number];sourceSegmentIndices?:number[]};
type Edge={start:CadModelPoint;end:CadModelPoint;bulge:number;index:number};
export const slotPointDistance=(a:CadModelPoint,b:CadModelPoint)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export const slotGeometryTolerance=(length:number)=>Math.max(1e-8,length*1e-7);
function mergedLine(row:CadModelGeometryRow,edges:Edge[]):SlotLine|undefined{
  const start=edges[0]!.start,end=edges.at(-1)!.end,length=slotPointDistance(start,end);
  if(length<=0||!Number.isFinite(length))return;
  const ux=(end[0]-start[0])/length,uy=(end[1]-start[1])/length,eps=slotGeometryTolerance(length);
  for(const edge of edges){
    if((edge.end[0]-edge.start[0])*ux+(edge.end[1]-edge.start[1])*uy<=0||
        Math.abs((edge.end[0]-start[0])*uy-(edge.end[1]-start[1])*ux)>eps)return;
  }
  return {row,ends:[start,end],length,sourceSegmentIndices:edges.map(edge=>edge.index)};
}

function mergedCap(row:CadModelGeometryRow,edges:Edge[]):SlotCap|undefined{
  const arcs=edges.map(cadBulgeArc),first=arcs[0]!;
  const sign=Math.sign(first.sweep),eps=slotGeometryTolerance(first.radius);
  if(!finiteModelPoint(first.center)||!Number.isFinite(first.radius)||first.radius<=0||arcs.some(arc=>
      !finiteModelPoint(arc.center)||!Number.isFinite(arc.radius)||slotPointDistance(arc.center,first.center)>eps||
      Math.abs(arc.radius-first.radius)>eps||Math.sign(arc.sweep)!==sign))return;
  if(Math.abs(Math.abs(arcs.reduce((sum,arc)=>sum+arc.sweep,0))-Math.PI)>1e-7)return;
  const start=edges[0]!.start,end=edges.at(-1)!.end;
  if(Math.abs(slotPointDistance(start,end)-2*first.radius)>eps)return;
  const outward:[number,number]=[-sign*(start[1]-first.center[1])/first.radius,sign*(start[0]-first.center[0])/first.radius];
  return {row,center:first.center,radius:first.radius,ends:[start,end],outward,sourceSegmentIndices:edges.map(edge=>edge.index)};
}

export function readCadSlotPolyline(row:CadModelGeometryRow){
  let geometry;
  try{geometry=JSON.parse(row.geometryJson||'null');}catch{return;}
  if(row.entityType!=='LWPOLYLINE'||geometry?.type!=='LWPOLYLINE'||typeof geometry.closed!=='boolean'||
    !Number.isFinite(geometry.elevation)||geometry.widthsValid!==true||geometry.constantWidth!==undefined&&geometry.constantWidth!==0||
    !Array.isArray(geometry.points)||geometry.points.length<4||geometry.points.some((point:Record<string,unknown>)=>
      !point||![point.x,point.y,point.bulge].every(Number.isFinite)||point.startWidth!==0||point.endWidth!==0))return;
  const frame=cadPolylineFrame(geometry.extrusion);
  if(!frame)return;
  const vertices=geometry.points as {x:number;y:number;bulge:number}[];
  const first=vertices[0]!,last=vertices.at(-1)!;
  const repeatedEnd=first.x===last.x&&first.y===last.y;
  if(!geometry.closed&&!repeatedEnd||geometry.closed&&repeatedEnd&&last.bulge!==0)return;
  const points=repeatedEnd?vertices.slice(0,-1):vertices;
  const z=Number(geometry.elevation);
  const edges=points.map((p,index):Edge=>{
    const next=points[(index+1)%points.length]!;
    return {start:[p.x,p.y,z],end:[next.x,next.y,z],bulge:p.bulge,index};
  });
  if(edges.some(edge=>slotPointDistance(edge.start,edge.end)===0))return;
  const changes=edges.filter((edge,index)=>(edge.bulge===0)!==(edges[(index+edges.length-1)%edges.length]!.bulge===0));
  if(changes.length!==4)return;
  const runs=changes.map((edge,index)=>{
    const next=changes[(index+1)%changes.length]!.index;
    return next>edge.index?edges.slice(edge.index,next):[...edges.slice(edge.index),...edges.slice(0,next)];
  });
  const lines:SlotLine[]=[],caps:SlotCap[]=[];
  const arcSign=Math.sign(edges.find(edge=>edge.bulge!==0)!.bulge);
  for(const run of runs){
    if(run[0]!.bulge===0){
      const line=mergedLine(row,run);
      if(!line)return;
      lines.push(line);
    }else{
      if(Math.sign(run[0]!.bulge)!==arcSign)return;
      const cap=mergedCap(row,run);
      if(!cap)return;
      caps.push(cap);
    }
  }
  return {row,lines,caps,frame,sourceEdgeCount:edges.length,closure:geometry.closed?'closed_flag':'coincident_source_endpoints'};
}
