import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import {finitePipePoint,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import {distance,dot,norm,subtract,unit} from "./cad_hvac_paired_ducts.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";

type Segment=[PipePoint,PipePoint];
type Basis={normal:PipePoint;x:PipePoint;y:PipePoint};
type Trace={kind:"line";axis:Segment;length:number}|{kind:"arc";center:PipePoint;normal:PipePoint;
  radialStart:PipePoint;radius:number;sweep:number;length:number};
type Row=Record<string,string>;
const axes=[0,1,2] as const;
export const cadCenterlineReviewLimits={sourceRows:2400,traces:4800,pairCandidates:1_000_000,sourceBytes:64*1024*1024} as const;
const turn=2*Math.PI;
const angle=(value:number)=>((value%turn)+turn)%turn;

export type CadCenterlineSection<Role extends string>={role:Role;layer:string;handle:string;raw:number|null;meters:number|null;
  status:"measured"|"units_unverified"|"overlap"|"geometry_unverified";sourceSelection?:number;straight?:boolean};

function lineTrace(axis:Segment):Trace{
  return {kind:"line",axis,length:distance(...axis)};
}

function isStraightRoute(route:Trace[],tolerance:number){
  const first=route[0];
  if(first?.kind!=="line")return false;
  const origin=first.axis[0],direction=unit(subtract(first.axis[1],origin),first.length);
  return route.every(trace=>trace.kind==="line"&&dot(subtract(trace.axis[1],trace.axis[0]),direction)>0&&
    trace.axis.every(point=>norm(cross(direction,subtract(point,origin)))<=tolerance));
}

function cross(left:PipePoint,right:PipePoint):PipePoint{
  return [left[1]*right[2]-left[2]*right[1],left[2]*right[0]-left[0]*right[2],left[0]*right[1]-left[1]*right[0]];
}

function extrusionBasis(extrusion:unknown):Basis|undefined{
  if(extrusion===undefined)return {normal:[0,0,1],x:[1,0,0],y:[0,1,0]};
  if(!finitePipePoint(extrusion))return;
  const length=norm(extrusion);
  if(!length||!Number.isFinite(length))return;
  const normal=unit(extrusion,length);
  const helper:PipePoint=Math.abs(normal[0])<1/64&&Math.abs(normal[1])<1/64?[0,1,0]:[0,0,1];
  const x=unit(cross(helper,normal));
  return {normal,x,y:cross(normal,x)};
}

function worldPoint(basis:Basis,point:PipePoint):PipePoint{
  return [0,1,2].map(axis=>basis.x[axis]!*point[0]+basis.y[axis]!*point[1]+basis.normal[axis]!*point[2]) as PipePoint;
}

function arcTrace(basis:Basis,center:PipePoint,radius:number,start:number,sweep:number):Trace{
  return {kind:"arc",center:worldPoint(basis,center),normal:basis.normal,
    radialStart:worldPoint(basis,[Math.cos(start),Math.sin(start),0]),radius,sweep,length:radius*sweep};
}

function polylineTrace(basis:Basis,start:PipePoint,end:PipePoint,bulge:number):Trace{
  if(bulge===0)return lineTrace([worldPoint(basis,start),worldPoint(basis,end)]);
  const dx=end[0]-start[0],dy=end[1]-start[1],chord=Math.hypot(dx,dy);
  const offset=(1/bulge-bulge)/4;
  const center:PipePoint=[start[0]+dx/2-dy*offset,start[1]+dy/2+dx*offset,start[2]];
  const first=bulge>0?start:end;
  return arcTrace(basis,center,chord*(1/Math.abs(bulge)+Math.abs(bulge))/4,
    Math.atan2(first[1]-center[1],first[0]-center[0]),4*Math.atan(Math.abs(bulge)));
}

function traces(row:Row,tolerance:number):Trace[]|undefined{
  const line=readDuctLine(row);
  if(line)return [lineTrace(line)];
  if(row.entityType!=="LWPOLYLINE"&&row.entityType!=="ARC"&&row.entityType!=="POLYLINE")return;
  const geometry=JSON.parse(row.geometryJson??"null");
  if(row.entityType==="POLYLINE"){
    const vertices:unknown=geometry?.vertices;
    if(geometry?.type!=="POLYLINE"||geometry.meshMode!=="3d_polyline"||geometry.closed!==false||
      !Array.isArray(vertices)||vertices.length<2||vertices.length>1200||!vertices.every(finitePipePoint))return;
    return vertices.slice(1).map((point,index)=>lineTrace([vertices[index]!,point]));
  }
  const basis=extrusionBasis(geometry?.extrusion);
  if(!basis)return;
  if(row.entityType==="ARC"){
    if(geometry?.type!=="ARC"||!finitePipePoint(geometry.center)||!Number.isFinite(geometry.radius)||geometry.radius<=0||
      !Number.isFinite(geometry.startAngle)||!Number.isFinite(geometry.endAngle))return;
    if(geometry.centerWcs!==undefined&&(!finitePipePoint(geometry.centerWcs)||
      distance(worldPoint(basis,geometry.center),geometry.centerWcs)>tolerance))return;
    const delta=geometry.endAngle-geometry.startAngle;
    if(Math.abs(delta)>=360)return;
    return [arcTrace(basis,geometry.center,geometry.radius,geometry.startAngle*Math.PI/180,angle(delta*Math.PI/180))];
  }
  if(geometry?.type!=="LWPOLYLINE"||geometry.closed!==false||geometry.constantWidth||geometry.widthsValid===false||
    !Number.isFinite(geometry.elevation)||!Array.isArray(geometry.points)||geometry.points.length<2||geometry.points.length>1200||
    !geometry.points.every((point:{x:number;y:number;bulge:number;startWidth?:number;endWidth?:number})=>
      point&&Number.isFinite(point.x)&&Number.isFinite(point.y)&&Number.isFinite(point.bulge)&&!point.startWidth&&!point.endWidth))return;
  const points:PipePoint[]=geometry.points.map(({x,y}:{x:number;y:number})=>[x,y,geometry.elevation]);
  return points.slice(1).map((point,index)=>polylineTrace(basis,points[index]!,point,geometry.points[index].bulge));
}

function linesOverlap([from,to]:Segment,[start,end]:Segment,tolerance:number){
  const direction=unit(subtract(to,from)),axisLength=distance(from,to);
  const stations=[start,end].map(point=>dot(subtract(point,from),direction));
  if(Math.min(axisLength,Math.max(...stations))-Math.max(0,Math.min(...stations))<=tolerance)return false;
  return [start,end].every((point,index)=>distance(point,from.map((value,axis)=>
    value+stations[index]!*direction[axis]!) as PipePoint)<=tolerance);
}

function overlaps(left:Trace,right:Trace,tolerance:number){
  if(left.kind==="line"&&right.kind==="line")return linesOverlap(left.axis,right.axis,tolerance);
  if(left.kind!=="arc"||right.kind!=="arc"||distance(left.center,right.center)>tolerance||
    Math.abs(left.radius-right.radius)>tolerance)return false;
  const normalDifference=norm(cross(left.normal,right.normal));
  if(normalDifference>1e-9||normalDifference*Math.max(left.radius,right.radius)>tolerance)return false;
  const rightTangent=cross(right.normal,right.radialStart);
  const startInLeftDirection=dot(left.normal,right.normal)>0?right.radialStart:
    right.radialStart.map((value,index)=>value*Math.cos(right.sweep)+rightTangent[index]!*Math.sin(right.sweep)) as PipePoint;
  const relative=angle(Math.atan2(dot(left.normal,cross(left.radialStart,startInLeftDirection)),dot(left.radialStart,startInLeftDirection)));
  return [relative,relative-turn].some(start=>
    (Math.min(left.sweep,start+right.sweep)-Math.max(0,start))*left.radius>tolerance);
}

type SectionTrace<Role extends string>={section:CadCenterlineSection<Role>;trace:Trace;owner:string};
type TraceExtent={index:number;min:PipePoint;max:PipePoint};

function markCenterlineOverlaps<Role extends string>(segments:readonly SectionTrace<Role>[],tolerance:number){
  const groups=new Map<string,TraceExtent[]>();
  for(const [index,{section,trace,owner}] of segments.entries()){
    const key=JSON.stringify([owner,section.role,trace.kind]);
    const group=groups.get(key)??[];
    if(trace.kind==="line"){
      const [start,end]=trace.axis;
      group.push({index,min:axes.map(axis=>Math.min(start[axis],end[axis])) as PipePoint,
        max:axes.map(axis=>Math.max(start[axis],end[axis])) as PipePoint});
    }else group.push({index,min:trace.center,max:trace.center});
    groups.set(key,group);
  }
  let candidates=0;
  for(const group of groups.values()){
    if(group.length<2)continue;
    const spans=axes.map(axis=>{
      const starts=group.map(box=>box.min[axis]);
      return Math.max(...starts)-Math.min(...starts);
    });
    const axis=axes[spans.indexOf(Math.max(...spans))]!;
    group.sort((left,right)=>left.min[axis]-right.min[axis]);
    for(let index=0;index<group.length;index++){
      const left=group[index]!;
      for(let next=index+1;next<group.length;next++){
        const right=group[next]!;
        if(right.min[axis]-left.max[axis]>tolerance)break;
        if(++candidates>cadCenterlineReviewLimits.pairCandidates)return false;
        // Overlapping lines must have extents within tolerance. Arc pairs have
        // to share a center within tolerance before their sweeps can overlap.
        if(axes.some(dim=>right.min[dim]-left.max[dim]>tolerance||left.min[dim]-right.max[dim]>tolerance))continue;
        // Keep the original ordering of the exact, tolerance-aware predicate.
        const first=segments[Math.min(left.index,right.index)]!;
        const second=segments[Math.max(left.index,right.index)]!;
        if(!overlaps(first.trace,second.trace,tolerance))continue;
        first.section.status=second.section.status="overlap";
        first.section.meters=second.section.meters=null;
      }
    }
  }
  return true;
}

export function projectCadCenterlineRoutes<Role extends string>(input:{sourceSha256:string;scale?:number;roles:ReadonlyMap<string,Role>;
  layers:HvacSourceSelection;batches:readonly {geometry:HvacSourceSelection;ledger:HvacSourceSelection}[];horizontalLinesOnly?:boolean}){
  const {sourceSha256,scale,roles,layers,batches,horizontalLinesOnly}=input;
  const rowCount=(table:"geometry"|"ledger")=>batches.reduce((sum,batch)=>sum+batch[table].rows.length,0);
  if(!batches.length||rowCount("geometry")>cadCenterlineReviewLimits.sourceRows||
    rowCount("ledger")>cadCenterlineReviewLimits.sourceRows)return;
  const drawingId="cad-drawing:"+sourceSha256.slice(0,32);
  const byHandle=uniqueDuctSourceRows(batches.flatMap(batch=>batch.geometry.rows),row=>row.handle);
  const tolerance=scale?0.00002/scale:1e-7;
  const sections:CadCenterlineSection<Role>[]=[];
  const segments:SectionTrace<Role>[]=[];
  const rows=batches.flatMap(({geometry,ledger},index)=>{
    const byId=uniqueDuctSourceRows(ledger.rows,row=>row.entityId);
    return geometry.rows.map(row=>({row,index,native:byId.get(row.entityId!)}));
  });
  for(const {row,index,native} of rows){
    const role=roles.get(row.layer!);
    if(!role||!row.handle||!/^[0-9A-F]{1,24}$/u.test(row.handle)||byHandle.get(row.handle)!==row||
      row.drawingId!==drawingId||row.containerType!=="layout"||row.containerName!=="Model"||!row.ownerHandle)continue;
    const section:CadCenterlineSection<Role>={role,layer:row.layer!,handle:row.handle,raw:null,meters:null,status:"geometry_unverified",
      ...(index?{sourceSelection:index}:{})};
    if(native?.drawingId===drawingId&&native.handle===row.handle&&native.entityType===row.entityType&&native.layer===row.layer&&
      native.containerName==="Model"&&native.containerType==="layout"&&native.quantityScope==="placed_entity"&&native.quantityKind==="length"){
      const visibility=nativePrimitiveVisibility(native,sourceSha256);
      if(visibility?.status==="source_hidden")continue;
      const raw=Number(visibility?.sourceVisible?.sourceValue),meters=Number(visibility?.sourceVisible?.normalizedValue);
      const route=traces(row,tolerance);
      if(visibility?.status==="source_visible"&&visibility.visibleSourcePrimitiveContributions==="1"&&
        visibility.arrayMultiplicity==="1"&&raw>0&&Number.isFinite(raw)&&route?.length&&
        (!horizontalLinesOnly||route.every(trace=>trace.kind==="line"&&trace.axis[0][2]===trace.axis[1][2]))&&
        route.every(trace=>Number.isFinite(trace.length)&&trace.length>tolerance&&
          (trace.kind==="arc"?finitePipePoint(trace.center):trace.axis.every(finitePipePoint)))&&
        Math.abs(route.reduce((sum,trace)=>sum+trace.length,0)-raw)<=Math.max(tolerance,raw*1e-9)){
        section.raw=raw;
        section.straight=isStraightRoute(route,tolerance);
        if(scale&&native.normalizedUnit==="m"&&meters>0&&Math.abs(meters-raw*scale)<=Math.max(1e-8,meters*1e-9)){
          section.meters=meters;
          section.status="measured";
        }else section.status="units_unverified";
        if(segments.length+route.length>cadCenterlineReviewLimits.traces)return;
        for(const trace of route)segments.push({trace,section,owner:row.ownerHandle});
      }
    }
    sections.push(section);
  }
  if(!markCenterlineOverlaps(segments,tolerance))return;
  const [first,...additionalSelections]=batches.map(({geometry,ledger})=>({geometrySnapshotId:geometry.snapshotId,ledgerSnapshotId:ledger.snapshotId}));
  return {sections,...first!,layersSnapshotId:layers.snapshotId,
    ...(additionalSelections.length?{additionalSelections}:{})};
}

