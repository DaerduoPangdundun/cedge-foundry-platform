import type {CadModelLeaderEvidence,CadPlacedModelArrow} from './cad_model_leader_evidence.js';
import {finiteModelPoint,readCadModelStraightStroke,type CadModelGeometryRow,type CadModelGeometrySource} from './cad_source_model_geometry.js';
import {readCadPolylineEdge} from './cad_polyline_edge.js';
type Annotation={entityId:string|null;handle:string};
const wrap=(degrees:number)=>(degrees%360+360)%360;

function readEdge(row:CadModelGeometryRow){
  let metadata;
  try{metadata=JSON.parse(row.geometryJson||'null');}catch{return;}
  if(!metadata||metadata.type!==row.entityType)return;
  if(row.entityType==='LWPOLYLINE'){
    const path=readCadPolylineEdge(metadata);
    return path?{row,kind:'polyline' as const,path,length:path.length}:undefined;
  }
  if(metadata.extrusion!==undefined)return;
  if(row.entityType==='LINE'){
    const {start,end}=metadata;
    if(finiteModelPoint(start)&&finiteModelPoint(end)){
      const stroke=readCadModelStraightStroke(row,Math.hypot(end[0]-start[0],end[1]-start[1]));
      if(stroke)return {row,kind:'straight' as const,stroke,length:stroke.length};
    }
  }
  if(row.entityType!=='CIRCLE'&&row.entityType!=='ARC')return;
  const {center,radius}=metadata;
  const start=row.entityType==='CIRCLE'?0:Number(metadata.startAngle);
  const sweep=row.entityType==='CIRCLE'?360:wrap(Number(metadata.endAngle)-start);
  if(finiteModelPoint(center)&&Number.isFinite(radius)&&radius>0&&Number.isFinite(start)&&Number.isFinite(sweep)&&sweep>0){
    return {row,kind:'circular' as const,center,radius:Number(radius),start,sweep,length:Number(radius)*sweep*Math.PI/180};
  }
}

type Edge=NonNullable<ReturnType<typeof readEdge>>;
function arrowTouches(arrow:CadPlacedModelArrow,edge:Edge){
  if(arrow.ownerHandle!==edge.row.ownerHandle)return false;
  if(edge.kind==='polyline')return edge.path.matchesPoint(arrow.tip);
  const [x,y,z]=arrow.tip;
  const eps=Math.max(1e-8,edge.length*1e-8);
  if(edge.kind==='straight'){
    const [a,b]=edge.stroke.points;
    const dx=(b[0]-a[0])/edge.length,dy=(b[1]-a[1])/edge.length;
    const projection=(x-a[0])*dx+(y-a[1])*dy;
    return projection>=-eps&&projection<=edge.length+eps&&Math.hypot(x-a[0]-projection*dx,y-a[1]-projection*dy,z-a[2])<=eps;
  }
  const dx=x-edge.center[0],dy=y-edge.center[1];
  if(Math.abs(z-edge.center[2])>eps||Math.abs(Math.hypot(dx,dy)-edge.radius)>eps)return false;
  const offset=wrap(Math.atan2(dy,dx)*180/Math.PI-edge.start);
  return offset<=edge.sweep+1e-6||offset>=360-1e-6;
}

export async function readCadModelEdgeContacts(annotations:Annotation[],leaders:CadModelLeaderEvidence,source:CadModelGeometrySource){
  const arrows=annotations.flatMap(annotation=>leaders.placedByAnnotation.get(annotation.entityId??'')??[]);
  if(!arrows.length)return;
  const touching=new Map<string,Edge[]>();
  const visible=await source.readVisibleLengths(()=>true,['LINE','ARC','CIRCLE','LWPOLYLINE'],{selectGeometryRows:rows=>{
    const edges=rows.flatMap(row=>{
      const edge=readEdge(row);
      return edge?[edge]:[];
    });
    const selected=new Set<CadModelGeometryRow>();
    for(const arrow of arrows){
      const matches=edges.filter(edge=>arrowTouches(arrow,edge));
      touching.set(arrow.leaderEntityId,matches);
      for(const edge of matches)selected.add(edge.row);
    }
    return [...selected];
  }});
  const visibleById=new Map(visible?.entries.map(entry=>[entry.row.entityId,entry]));
  const items=annotations.map(annotation=>({annotationHandle:annotation.handle,annotationEntityId:annotation.entityId,
    linkedArrows:(leaders.placedByAnnotation.get(annotation.entityId??'')??[]).map(arrow=>{
      const evidence={leaderHandle:arrow.leaderHandle,leaderEntityId:arrow.leaderEntityId,arrowTipRaw:arrow.tip,annotationBasis:arrow.basis};
      if(!visible)return {...evidence,status:'geometry_scope_unresolved'};
      const candidates=touching.get(arrow.leaderEntityId)?.filter(edge=>{
        const native=visibleById.get(edge.row.entityId);
        return native?.primitiveCount==='1'&&Math.abs(native.length-edge.length)<=edge.length*1e-7;
      })??[];
      if(candidates.length!==1)return {...evidence,status:candidates.length?'ambiguous_contacting_edges':'no_supported_edge_at_tip',candidateCount:candidates.length};
      const edge=candidates[0]!;
      const closedOutlineBasis=edge.kind==='polyline'?edge.path.closedOutlineBasis():edge.row.entityType==='CIRCLE'?'source_circle':null;
      return {...evidence,status:'single_visible_edge_contact',edge:{handle:edge.row.handle,entityId:edge.row.entityId,
        entityType:edge.row.entityType,layer:edge.row.layer,sourceLengthRaw:edge.length,closedOutlineBasis}};
    }),
  }));
  return {items,leaderAssociationSnapshotId:leaders.leaderAssociationSnapshotId,leaderEntitySnapshotId:leaders.leaderEntitySnapshotId,
    geometrySnapshotId:visible?.geometrySnapshotId??null,visibilitySnapshotId:visible?.visibilitySnapshotId??null,quantityEligible:false};
}
