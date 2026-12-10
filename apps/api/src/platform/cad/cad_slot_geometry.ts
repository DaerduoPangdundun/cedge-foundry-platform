import type {CadModelLeaderEvidence,CadPlacedModelArrow} from './cad_model_leader_evidence.js';
import {finiteModelPoint,type CadModelGeometrySource,type CadModelGeometryRow,type CadModelPoint} from './cad_source_model_geometry.js';
import type {readCadSlotAnnotations} from './cad_slot_annotations.js';
import {readCadSlotPolyline,slotGeometryTolerance as tolerance,slotPointDistance as distance,type SlotLine as Line,
  type SlotCap as Cap} from './cad_slot_polyline.js';

type SlotAnnotation=NonNullable<ReturnType<typeof readCadSlotAnnotations>>['items'][number];
type SlotPolyline=NonNullable<ReturnType<typeof readCadSlotPolyline>>;
type Outline={lines:[Line,Line];caps:[Cap,Cap];width:number;centerDistance:number;key:string;polyline?:SlotPolyline};
const wrap=(degrees:number)=>(degrees%360+360)%360;
const shift=(point:CadModelPoint,direction:[number,number],length:number):CadModelPoint=>
  [point[0]+direction[0]*length,point[1]+direction[1]*length,point[2]];

function readSlotSegments(rows:CadModelGeometryRow[]){
  const lines:Line[]=[],caps:Cap[]=[];
  for(const row of rows){
    let geometry;
    try{geometry=JSON.parse(row.geometryJson||'null');}catch{continue;}
    if(!geometry||geometry.type!==row.entityType||geometry.extrusion!==undefined)continue;
    if(row.entityType==='LINE'&&finiteModelPoint(geometry.start)&&finiteModelPoint(geometry.end)&&geometry.start[2]===geometry.end[2]){
      const length=distance(geometry.start,geometry.end);
      if(Number.isFinite(length)&&length>0)lines.push({row,ends:[geometry.start,geometry.end],length});
    }
    if(row.entityType==='ARC'&&finiteModelPoint(geometry.center)&&Number.isFinite(geometry.radius)&&geometry.radius>0&&
      Number.isFinite(geometry.startAngle)&&Number.isFinite(geometry.endAngle)&&Math.abs(wrap(geometry.endAngle-geometry.startAngle)-180)<=1e-5){
      const start=geometry.startAngle*Math.PI/180,end=geometry.endAngle*Math.PI/180;
      const center=geometry.center,radius=Number(geometry.radius);
      caps.push({row,center,radius,ends:[shift(center,[Math.cos(start),Math.sin(start)],radius),shift(center,[Math.cos(end),Math.sin(end)],radius)],
        outward:[-Math.sin(start),Math.cos(start)]});
    }
  }
  return {lines,caps};
}

function arrowOnLine(tip:CadModelPoint,line:Line){
  const [a,b]=line.ends,dx=b[0]-a[0],dy=b[1]-a[1];
  const station=((tip[0]-a[0])*dx+(tip[1]-a[1])*dy)/line.length;
  const eps=tolerance(line.length);
  return station>=-eps&&station<=line.length+eps&&distance(tip,shift(a,[dx/line.length,dy/line.length],station))<=eps;
}

function arrowOnCap(tip:CadModelPoint,cap:Cap){
  const x=tip[0]-cap.center[0],y=tip[1]-cap.center[1],eps=tolerance(cap.radius);
  return Math.abs(tip[2]-cap.center[2])<=eps&&Math.abs(Math.hypot(x,y)-cap.radius)<=eps&&x*cap.outward[0]+y*cap.outward[1]>=-eps;
}

function sidesAtEnd(root:Cap,end:CadModelPoint,lines:Line[]){
  return lines.flatMap(line=>{
    const eps=tolerance(Math.max(line.length,root.radius));
    const otherEnd=shift(end,root.outward,-line.length);
    const [a,b]=line.ends;
    return (distance(a,end)<=eps&&distance(b,otherEnd)<=eps||distance(b,end)<=eps&&distance(a,otherEnd)<=eps)?[line]:[];
  });
}

function slotOutlines(arrow:CadPlacedModelArrow,segments:ReturnType<typeof readSlotSegments>){
  const lines=segments.lines.filter(line=>line.row.ownerHandle===arrow.ownerHandle);
  const caps=segments.caps.filter(cap=>cap.row.ownerHandle===arrow.ownerHandle);
  const contactedLines=lines.filter(line=>arrowOnLine(arrow.tip,line));
  const contactedCaps=new Set(caps.filter(cap=>arrowOnCap(arrow.tip,cap)));
  const results=new Map<string,Outline>();
  for(const cap of caps){
    if(!contactedCaps.has(cap)&&!contactedLines.some(line=>cap.ends.some(end=>line.ends.some(point=>distance(point,end)<=tolerance(line.length)))))continue;
    const first=sidesAtEnd(cap,cap.ends[0],lines),second=sidesAtEnd(cap,cap.ends[1],lines);
    if(first.length*second.length>200)return;
    const contactsCap=contactedCaps.has(cap);
    for(const left of first)for(const right of second){
      if(left===right||Math.abs(left.length-right.length)>tolerance(left.length)||
        !contactsCap&&!contactedLines.includes(left)&&!contactedLines.includes(right))continue;
      const length=left.length,oppositeCenter=shift(cap.center,cap.outward,-length);
      for(const other of caps){
        if(other===cap||distance(other.center,oppositeCenter)>tolerance(length)||
          Math.abs(other.radius-cap.radius)>tolerance(cap.radius)||
          Math.hypot(other.outward[0]+cap.outward[0],other.outward[1]+cap.outward[1])>1e-7)continue;
        const key=[cap.row.entityId,other.row.entityId,left.row.entityId,right.row.entityId].sort().join(':');
        results.set(key,{caps:[cap,other],lines:[left,right],width:cap.radius*2,centerDistance:length,key});
        if(results.size>200)return;
      }
    }
  }
  return [...results.values()];
}

export async function reviewCadSlotGeometry(annotations:SlotAnnotation[],leaders:CadModelLeaderEvidence,source:CadModelGeometrySource){
  const arrows=annotations.flatMap(annotation=>leaders.placedByAnnotation.get(annotation.entityId??'')??[]);
  if(!arrows.length)return;
  const inventory=new Map<string,Outline[]|undefined>();
  const visible=await source.readVisibleLengths(()=>true,['LINE','ARC','LWPOLYLINE'],{selectGeometryRows:rows=>{
    const segments=readSlotSegments(rows),selected=new Set<CadModelGeometryRow>();
    const polylines=rows.flatMap(row=>{
      const polyline=row.entityType==='LWPOLYLINE'?readCadSlotPolyline(row):undefined;
      return polyline?[polyline]:[];
    });
    for(const arrow of arrows){
      const candidates=slotOutlines(arrow,segments);
      if(candidates){
        for(const polyline of polylines){
          if(polyline.row.ownerHandle!==arrow.ownerHandle)continue;
          const matches=slotOutlines({...arrow,tip:polyline.frame.toLocal(arrow.tip)},polyline);
          if(matches?.length===1)candidates.push({...matches[0]!,key:polyline.row.entityId!,polyline});
        }
      }
      inventory.set(arrow.leaderEntityId,candidates);
      for(const candidate of candidates??[])for(const segment of [...candidate.lines,...candidate.caps])selected.add(segment.row);
    }
    return [...selected];
  }});
  const nativeById=new Map(visible?.entries.map(entry=>[entry.row.entityId,entry]));
  const units=visible?.entries.length?await source.readDrawingUnits():undefined;
  const scale=units&&!units.unitConflictDetected&&units.unitSource!=='unknown'?Number(units.scaleToMeters)*1000:null;
  const items=annotations.map(annotation=>{
    const linkedArrows=(leaders.placedByAnnotation.get(annotation.entityId??'')??[]).map(arrow=>{
      const candidates=inventory.get(arrow.leaderEntityId);
      const evidence={leaderHandle:arrow.leaderHandle,leaderEntityId:arrow.leaderEntityId,arrowTipRaw:arrow.tip};
      if(!visible||!candidates)return {...evidence,status:'geometry_scope_unresolved'};
      const supported=candidates.filter(candidate=>{
        const verifies=(row:CadModelGeometryRow,expected:number)=>{
          const entry=nativeById.get(row.entityId);
          return entry?.primitiveCount==='1'&&Math.abs(entry.length-expected)<=tolerance(expected);
        };
        if(candidate.polyline){
          const perimeter=candidate.lines.reduce((sum,line)=>sum+line.length,0)+Math.PI*(candidate.caps[0].radius+candidate.caps[1].radius);
          return verifies(candidate.polyline.row,perimeter);
        }
        return candidate.lines.every(line=>verifies(line.row,line.length))&&candidate.caps.every(cap=>verifies(cap.row,Math.PI*cap.radius));
      });
      if(supported.length!==1)return {...evidence,status:supported.length?'ambiguous_slot_outlines':'no_supported_slot_outline',candidateCount:supported.length};
      const slot=supported[0]!;
      const raw={width:slot.width,overall_length:slot.centerDistance+slot.width,center_distance:slot.centerDistance};
      const widthMm=scale===null?null:raw.width*scale,overallLengthMm=scale===null?null:raw.overall_length*scale;
      const centerDistanceMm=scale===null?null:raw.center_distance*scale;
      const enclosedAreaRaw=slot.width*slot.centerDistance+Math.PI*(slot.width/2)**2;
      const boundaryLengthRaw=slot.polyline?nativeById.get(slot.polyline.row.entityId)!.length:
        [...slot.lines,...slot.caps].reduce((length,segment)=>length+nativeById.get(segment.row.entityId)!.length,0);
      const dimensions=annotation.dimensions.map(declaration=>{
        const measured=raw[declaration.kind as keyof typeof raw];
        const expected=declaration.unit?Number(declaration.value)*(declaration.unit==='in'?25.4:1):null;
        return {...declaration,agrees:measured===undefined||scale===null||expected===null?null:
          Math.abs(expected-measured*scale)<=tolerance(measured*scale)};
      });
      return {...evidence,status:'closed_straight_slot_outline',slot:{key:slot.key,
        ...(slot.polyline?{polyline:{handle:slot.polyline.row.handle,entityId:slot.polyline.row.entityId,
          sourceEdgeCount:slot.polyline.sourceEdgeCount,closure:slot.polyline.closure}}:{}),
        lines:slot.lines.map(line=>({handle:line.row.handle,entityId:line.row.entityId,
          ...(line.sourceSegmentIndices?{sourceSegmentIndices:line.sourceSegmentIndices}:{})})),
        endArcs:slot.caps.map(cap=>({handle:cap.row.handle,entityId:cap.row.entityId,
          centerRaw:slot.polyline?slot.polyline.frame.toWorld(cap.center):cap.center,
          ...(cap.sourceSegmentIndices?{sourceSegmentIndices:cap.sourceSegmentIndices}:{})})),
        widthRaw:raw.width,overallLengthRaw:raw.overall_length,centerDistanceRaw:raw.center_distance,widthMm,overallLengthMm,centerDistanceMm,
        enclosedAreaRaw,enclosedAreaMm2:scale===null?null:enclosedAreaRaw*scale**2,
        boundaryLengthRaw,boundaryLengthMm:scale===null?null:boundaryLengthRaw*scale},dimensions};
    });
    const matched=new Set(linkedArrows.flatMap(arrow=>'slot' in arrow&&arrow.slot?[arrow.slot.key]:[]));
    return {annotationHandle:annotation.handle,annotationEntityId:annotation.entityId,linkedArrows,linkedSlotCount:matched.size};
  });
  return {items,leaderAssociationSnapshotId:leaders.leaderAssociationSnapshotId,leaderEntitySnapshotId:leaders.leaderEntitySnapshotId,
    geometrySnapshotId:visible?.geometrySnapshotId??null,visibilitySnapshotId:visible?.visibilitySnapshotId??null,unitWitness:units??null,quantityEligible:false};
}
