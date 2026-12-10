import {z} from "zod";
import type {CadHvacTakeoff,HvacSelections} from "./cad_hvac_takeoff.js";
import {uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {visiblePipeMeasure} from "./cad_hvac_pipe_geometry.js";
import {readCadHvacRefrigerantMark} from "./cad_hvac_refrigerant_systems.js";

type P=[number,number];
type Box={minX:number;maxX:number;minY:number;maxY:number};
const tol=.02;
const length=(a:P,b:P)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const round=(v:number)=>Number(v.toFixed(9));
const meter=(mm:number)=>round(mm/1000);
const nonnegative=z.number().finite().nonnegative(),handle=z.string().regex(/^[A-F0-9]{1,24}$/iu);
const projection=z.strictObject({label:handle,gapMm:nonnegative,exitRimMeters:nonnegative.optional()});
export const cadHvacRoofCommonRouteSchema=z.strictObject({exitMeters:nonnegative,exteriorBranches:z.array(handle).min(1).max(100).optional(),risers:z.array(projection).min(1).max(160)});

/** Station of the sole exit of an open, straight-edged polyline from a rectangular enclosure, in millimetres. */
export function cadRoofEnclosureExit(path:readonly P[],b:Box){
  if(path.length<2||path.some(p=>!p.every(Number.isFinite)))return;
  const start=path[0]!,end=path.at(-1)!;
  if(!(start[0]>b.minX+tol&&start[0]<b.maxX-tol&&start[1]>b.minY+tol&&start[1]<b.maxY-tol))return;
  if(end[0]>=b.minX-tol&&end[0]<=b.maxX+tol&&end[1]>=b.minY-tol&&end[1]<=b.maxY+tol)return;
  const hits:number[]=[];
  let walked=0;
  for(let i=1;i<path.length;i++){
    const a=path[i-1]!,p=path[i]!,len=length(a,p);
    if(len<=tol)return;
    for(const [axis,bound,lo,hi] of [[0,b.minX,b.minY,b.maxY],[0,b.maxX,b.minY,b.maxY],[1,b.minY,b.minX,b.maxX],[1,b.maxY,b.minX,b.maxX]] as const){
      const other=axis===0?1:0,delta=p[axis]-a[axis];
      if(Math.abs(delta)<=tol){
        if(Math.abs(a[axis]-bound)<=tol&&Math.min(Math.max(a[other],p[other]),hi)-Math.max(Math.min(a[other],p[other]),lo)>tol)return;
        continue;
      }
      const fraction=(bound-a[axis])/delta,side=a[other]+fraction*(p[other]-a[other]);
      if(fraction*len< -tol||(fraction-1)*len>tol||side<lo-tol||side>hi+tol)continue;
      const at=walked+Math.max(0,Math.min(1,fraction))*len;
      if(!hits.some(station=>Math.abs(station-at)<=tol))hits.push(at);
    }
    walked+=len;
  }
  if(hits.length===1)return hits[0];
}

/** Clip each straight leg against the enclosure. A boundary departure is allowed, a return into the enclosure is not. */
export function cadRoofExteriorLegs(path:readonly P[],box:Box){
  if(path.length<2||path.some(p=>!p.every(Number.isFinite)))return false;
  for(let i=1;i<path.length;i++){
    const a=path[i-1]!,b=path[i]!,len=length(a,b);if(len<=tol)return false;
    let lo=0,hi=1;
    for(const [axis,min,max] of [[0,box.minX,box.maxX],[1,box.minY,box.maxY]] as const){
      const dx=b[axis]-a[axis];
      if(Math.abs(dx)<1e-10){
        if(a[axis]<min-tol||a[axis]>max+tol){hi=-1;break;}
      }else{
        const first=(min-a[axis])/dx,last=(max-a[axis])/dx;
        lo=Math.max(lo,Math.min(first,last));hi=Math.min(hi,Math.max(first,last));
      }
    }
    if((hi-lo)*len>tol||hi>=lo&&(i>1||lo*len>tol))return false;
  }
  return true;
}

/** Compare the drawn riser circle to the part of the common line inside its enclosure. */
export function cadRoofRiserProjection(path:readonly P[],stop:number,center:P,radius:number,startRim:boolean){
  if(path.length<2||!Number.isFinite(stop)||stop<=tol||!Number.isFinite(radius)||radius<=tol||!center.every(Number.isFinite))return;
  let walked=0,minDistance=Infinity,firstDirection=0,tangent=false;
  const interior:{from:number;to:number}[]=[];
  for(let i=1;i<path.length&&walked<stop;i++){
    const a=path[i-1]!,b=path[i]!,full=length(a,b);
    if(!Number.isFinite(full)||full<=tol)return;
    const len=Math.min(full,stop-walked),ux=(b[0]-a[0])/full,uy=(b[1]-a[1])/full;
    const dx=center[0]-a[0],dy=center[1]-a[1],along=dx*ux+dy*uy,lateral=Math.abs(dx*uy-dy*ux);
    if(i===1)firstDirection=along;
    const closest=Math.max(0,Math.min(len,along));
    minDistance=Math.min(minDistance,Math.hypot(dx-closest*ux,dy-closest*uy));
    if(Math.abs(lateral-radius)<=tol&&along>=-tol&&along<=len+tol)tangent=true;
    if(lateral<radius){
      const half=Math.sqrt((radius-lateral)*(radius+lateral));
      const lo=Math.max(0,along-half),hi=Math.min(len,along+half);
      if(hi-lo>tol){
        const previous=interior.at(-1);
        if(previous&&Math.abs(previous.to-walked-lo)<=tol)previous.to=walked+hi;
        else interior.push({from:walked+lo,to:walked+hi});
      }
    }
    walked+=len;
  }
  if(walked<stop-tol||!Number.isFinite(minDistance))return;
  const gapMm=Number(Math.max(0,minDistance-radius).toFixed(3));
  const starts=startRim&&!tangent&&Math.abs(length(center,path[0]!)-radius)<=tol,span=interior[0];
  if(starts&&interior.length===1&&span&&span.from<=tol&&span.to<stop-tol)return {gapMm,exitRimMeters:meter(span.to)};
  if(starts&&!interior.length&&firstDirection< -tol)return {gapMm,exitRimMeters:0};
  return {gapMm};
}

export function projectCadRoofRiserApproaches(input:{path:readonly P[];exteriorBranches:string[];bounds:Box;frameOrigin:P;owner:string;scale:number;sha:string;startRims:string[];
  systems:NonNullable<CadHvacTakeoff["verticalRisers"]>["refrigerant"];selections:HvacSelections}){
  const {path,bounds,frameOrigin,owner,systems,selections,scale,sha,startRims}=input,exit=cadRoofEnclosureExit(path,bounds);
  const geometry=selections.refrigerantSystemGeometry,source=selections.refrigerantSystemLedger;
  if(exit===undefined||!geometry||!source||!input.exteriorBranches.length)return;
  const byHandle=uniqueDuctSourceRows(geometry.rows,r=>r.handle),ledger=uniqueDuctSourceRows(source.rows,r=>r.entityId);
  const factor=scale*1000,used=new Set<string>(),layers=new Set<string>();
  const risers:z.infer<typeof projection>[]=[];
  for(const {top:p} of systems){
    if(!p.tag||!p.circles.length)return;
    let first:{center:P;radius:number}|undefined;
    for(const h of p.circles){
      const row=byHandle.get(h),meters=row&&visiblePipeMeasure(row,ledger,sha),mark=meters&&row&&readCadHvacRefrigerantMark(row,meters,scale);
      if(!mark||!mark.circle||!row?.layer||row.ownerHandle!==owner||used.has(h))return;
      const center:P=[mark.center[0]*factor,mark.center[1]*factor],radius=mark.radius*factor;
      if(length(center,[frameOrigin[0]+p.localMm[0],frameOrigin[1]+p.localMm[1]])>tol||Math.abs(radius-p.radiusMm)>tol||
        Math.abs(mark.center[2]*scale-p.modelElevationMeters)>.00002||first&&(length(first.center,center)>tol||Math.abs(first.radius-radius)>tol))return;
      first??={center,radius};used.add(h);layers.add(row.layer);
    }
    const atStart=p.circles.length===startRims.length&&p.circles.every(c=>startRims.includes(c));
    const result=cadRoofRiserProjection(path,exit,first!.center,first!.radius,atStart);
    if(!result)return;
    risers.push({label:p.tag.label,...result});
  }
  let ambiguousStart=false;
  for(const row of geometry.rows){
    if(row.ownerHandle!==owner||row.containerName!=="Model"||row.entityType!=="CIRCLE"||!layers.has(row.layer!)||used.has(row.handle!))continue;
    const g=JSON.parse(row.geometryJson??"null");
    if(!g||!Array.isArray(g.center)||!Number.isFinite(g.radius)){ambiguousStart=true;continue;}
    const x=g.center[0]*factor,y=g.center[1]*factor,rad=g.radius*factor;
    if(length([x,y],path[0]!)<=rad+tol)ambiguousStart=true;
  }
  if(!risers.length||new Set(risers.map(q=>q.label)).size!==risers.length)return;
  return {exitMeters:meter(exit),exteriorBranches:input.exteriorBranches,risers:ambiguousStart?risers.map(({label,gapMm})=>({label,gapMm})):risers};
}

export const cadHvacRoofRouteSummarySchema=z.strictObject({basis:z.literal("outdoor_location_sketch"),common:handle,enclosure:handle,
  commonOutsideMeters:nonnegative,matchedRims:z.number().int().nonnegative(),reachesCasing:z.number().int().nonnegative(),endsOpen:z.number().int().nonnegative(),
  sharedRouteScenario:z.strictObject({systems:z.number().int().positive(),allocatedCommonMeters:nonnegative,toCasingMeters:nonnegative,toOpenEndMeters:nonnegative,
    bySize:z.array(z.strictObject({mm:z.number().positive(),branches:z.number().int().positive(),meters:nonnegative})).max(200)})});
export function cadHvacRoofRouteSummary(t:Source){
  const s=cadHvacRoofRouteSchedule(t);if(!s)return;
  return {basis:"outdoor_location_sketch" as const,common:s.common,enclosure:s.enclosure,commonOutsideMeters:s.lineMeters,
    matchedRims:s.rows.filter(r=>r.fromRimMeters!==undefined).length,reachesCasing:s.rows.filter(r=>r.endpoint==="casing").length,endsOpen:s.rows.filter(r=>r.endpoint==="line_end").length,
    sharedRouteScenario:{systems:s.rows.length,allocatedCommonMeters:s.allocatedMeters,toCasingMeters:s.toCasingMeters,toOpenEndMeters:s.openEndMeters,bySize:s.bySize}};
}
type Source=Pick<CadHvacTakeoff,"roofSchematic"|"roofConnections"|"verticalRisers">;
export function cadHvacRoofRouteSchedule(t:Source){
  const s=t.roofSchematic,p=t.roofConnections,v=t.verticalRisers,r=p?.routing;
  const exterior=r?.exteriorBranches;
  if(!s||!p||!r||!exterior||!p.origin||!v||v.roof.frame!==p.frame||s.frame!==p.frame||s.title!==p.title||s.commonPath.handle!==p.common||r.exitMeters>=s.commonPath.meters)return;
  const byBranch=new Map(s.branches.map(b=>[b.handle,b])),byLabel=new Map(r.risers.map(k=>[k.label,k]));
  const systems=new Map<string,typeof v.refrigerant[number]|undefined>();
  for(const sys of v.refrigerant){
    const label=sys.top.tag?.label;
    if(label)systems.set(label,systems.has(label)?undefined:sys);
  }
  if(byLabel.size!==r.risers.length||byBranch.size!==s.branches.length)return;
  const rows=p.rows.flatMap(b=>{
    const diameter=byBranch.get(b.branch)?.diameter,system=b.system;
    if(!system||!exterior.includes(b.branch)||p.rows.filter(q=>q.equipment===b.equipment||q.branch===b.branch||q.system?.systemLabel===system.systemLabel).length!==1)return [];
    const top=systems.get(system.systemLabel),source=byLabel.get(system.systemLabel),tag=top?.top.tag;
    if(!top||!tag||!source||system.identifier!==top.identifier||!top.top.circles.every(h=>p.origin!.circles.includes(h)))return [];
    const line=byBranch.get(b.branch);
    if(!line||b.commonStationMeters<r.exitMeters||b.commonStationMeters>s.commonPath.meters+.00002)return [];
    const commonMeters=round(b.commonStationMeters-r.exitMeters);
    const branchMeters=round(b.kind==="casing_projection"?b.toFaceMeters:line.meters);
    const outsideMeters=round(commonMeters+branchMeters),rim=source.exitRimMeters;
    const fromRim=rim!==undefined&&rim<=r.exitMeters&&p.origin!.startRims.length===top.top.circles.length&&
      top.top.circles.every(h=>p.origin!.startRims.includes(h))?round(b.commonStationMeters-rim+branchMeters):undefined;
    return [{branch:b.branch,equipment:b.equipment,system:system.identifier,circles:top.top.circles,tag,equipmentLabel:system.equipmentLabel,definition:b.definition,faces:b.faces,diameter,
      commonStationMeters:b.commonStationMeters,commonMeters,branchMeters,outsideMeters,rimGapMm:source.gapMm,
      endpoint:b.kind==="casing_projection"?"casing" as const:"line_end" as const,tipGapMm:b.kind==="open_projection"?b.gapMm:undefined,
      ...(fromRim!==undefined?{fromRimMeters:fromRim,exitRimMeters:rim}:{})}];
  });
  if(!rows.length)return;
  const end=round(s.commonPath.meters),stations=[...new Set([r.exitMeters,end,...rows.map(b=>Math.min(b.commonStationMeters,end))])].sort((a,b)=>a-b);
  const spans=stations.slice(1).map((stop,i)=>{
    const start=stations[i]!,members=rows.filter(b=>b.commonStationMeters>=stop);
    return {start,stop,meters:round(stop-start),branches:members.map(b=>b.branch),allocated:round((stop-start)*members.length)};
  });
  const sum=(values:number[])=>round(values.reduce((a,b)=>a+b,0));
  const lineMeters=round(end-r.exitMeters),allocatedMeters=sum(rows.map(b=>b.commonMeters));
  if(Math.abs(sum(spans.map(s=>s.allocated))-allocatedMeters)>1e-7)return;
  const sizes=new Map<number,{mm:number;branches:number;meters:number}>();
  for(const b of rows)if(b.diameter)for(const mm of [b.diameter.firstMm,b.diameter.secondMm]){
    const group=sizes.get(mm)??{mm,branches:0,meters:0};group.branches++;group.meters+=b.outsideMeters;sizes.set(mm,group);
  }
  return {frame:p.frame,title:p.title,common:p.common,enclosure:p.origin.enclosure,exitMeters:r.exitMeters,lineMeters,allocatedMeters,
    outsideMeters:sum(rows.map(b=>b.outsideMeters)),branchMeters:sum(rows.map(b=>b.branchMeters)),
    toCasingMeters:sum(rows.filter(b=>b.endpoint==="casing").map(b=>b.outsideMeters)),openEndMeters:sum(rows.filter(b=>b.endpoint==="line_end").map(b=>b.outsideMeters)),
    bySize:[...sizes.values()].map(g=>({...g,meters:round(g.meters)})),rows,spans};
}
