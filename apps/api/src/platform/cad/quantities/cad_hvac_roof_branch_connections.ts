import {z} from "zod";
import {cadHvacRoofCommonRouteSchema,cadRoofExteriorLegs,projectCadRoofRiserApproaches} from "./cad_hvac_roof_common_route.js";
import {uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {visiblePipeMeasure} from "./cad_hvac_pipe_geometry.js";
import {readCadHvacPlanFrame} from "./cad_hvac_pipe_frames.js";
import {readCadHvacRoofFrame} from "./cad_hvac_roof_schematic.js";
import type {CadHvacTakeoff,HvacSelections} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[A-F0-9]{1,24}$/iu);
const association=z.strictObject({identifier:z.string().max(64),equipmentLabel:handle,systemLabel:handle,tagGapMm:z.number().nonnegative()});
const row=z.strictObject({branch:handle,equipment:handle,definition:handle,faces:z.array(handle).min(1).max(16),
  commonStationMeters:z.number().nonnegative(),routeZ:z.number(),bodyZ:z.number(),system:association.optional()});
export const cadHvacRoofConnectionsSchema=z.strictObject({frame:handle,title:handle,common:handle,
  routing:cadHvacRoofCommonRouteSchema.optional(),
  origin:z.strictObject({enclosure:handle,circles:z.array(handle).min(1).max(256),startRims:z.array(handle).max(256),shaftZ:z.number().optional()}).optional(),
  rows:z.array(z.discriminatedUnion("kind",[
    row.extend({kind:z.literal("casing_projection"),toFaceMeters:z.number().nonnegative(),insideMeters:z.number().nonnegative()}),
    row.extend({kind:z.literal("open_projection"),gapMm:z.number().positive()})])).min(1).max(100)});

type RecordSet=z.infer<typeof cadHvacRoofConnectionsSchema>;
type Body=NonNullable<NonNullable<CadHvacTakeoff["roofSupports"]>["units"][number]["casing"]>;
type P=[number,number];
const xy=(p:number[]):P=>[p[0]!,p[1]!];
const sub=(a:P,b:P):P=>[a[0]-b[0],a[1]-b[1]];
const dot=(a:P,b:P)=>a[0]*b[0]+a[1]*b[1];
const cross=(a:P,b:P)=>a[0]*b[1]-a[1]*b[0];
const length=(p:P)=>Math.hypot(...p);
const tol=.02;
const meters=(mm:number)=>Number((mm/1000).toFixed(9));
const decimalMm=(n:number)=>Number(n.toFixed(3));
function pointOnSegment(p:P,a:P,b:P){
  const d=sub(b,a),v=sub(p,a),t=Math.max(0,Math.min(1,dot(v,d)/dot(d,d)));
  return {fraction:t,gap:Math.hypot(v[0]-t*d[0],v[1]-t*d[1])};
}
function bodyPoint(body:Body,p:P){
  const edges=body.cornersMm.map((c,i)=>{
    const a=xy(c),b=xy(body.cornersMm[(i+1)%4]!);
    return {gap:pointOnSegment(p,a,b).gap,halfPlane:cross(sub(b,a),sub(p,a))/length(sub(b,a)),handles:body.sides[i]!};
  });
  const onOrInside=edges.every(e=>e.halfPlane>=-tol)||edges.every(e=>e.halfPlane<=tol);
  const gap=Math.min(...edges.map(e=>e.gap));
  return {inside:onOrInside,gap:onOrInside?0:gap,faces:edges.filter(e=>Math.abs(e.gap-gap)<=tol).flatMap(e=>e.handles).sort()};
}
function intersections(body:Body,a:P,b:P){
  const v=sub(b,a),len=length(v);
  return body.cornersMm.flatMap((corner,i)=>{
    const c=xy(corner),d=xy(body.cornersMm[(i+1)%4]!),w=sub(d,c),other=length(w),den=cross(v,w),p=sub(c,a);
    if(Math.abs(den)<=tol*Math.max(len,other)){
      // A collinear leg overlapping a side has no unique first crossing.
      if(Math.abs(cross(p,v))>tol*len)return [];
      const ends=[dot(p,v)/len,dot(sub(d,a),v)/len].sort((x,y)=>x-y);
      return Math.min(len,ends[1]!)-Math.max(0,ends[0]!)>tol?[{fraction:NaN,faces:body.sides[i]!}]:[];
    }
    const t=cross(p,w)/den,u=cross(p,v)/den;
    return t*len>=-tol&&(1-t)*len>=-tol&&u*other>=-tol&&(1-u)*other>=-tol?
      [{fraction:Math.max(0,Math.min(1,t)),faces:body.sides[i]!}]:[];
  });
}

export function projectCadHvacRoofConnections(t:CadHvacTakeoff,s:HvacSelections,scale:number,systemLayer:string){
  const sk=t.roofSchematic,units=t.roofSupports,geo=s.pipeFrames,native=s.roofLedger;
  if(!sk||!units||units.frame!==sk.frame||!geo||!native||!Number.isFinite(scale)||scale<=0)return;
  const scope=readCadHvacRoofFrame(geo,tol/(1000*scale));
  if(!scope||scope.frame.r.handle!==sk.frame||scope.header.r.handle!==sk.title)return;
  const factor=1000*scale,geometry=uniqueDuctSourceRows(scope.rows,r=>r.handle),ledger=uniqueDuctSourceRows(native.rows,r=>r.entityId);
  const measured=(h:string)=>{
    const r=geometry.get(h),l=r&&ledger.get(r.entityId!);
    if(!r||!l||r.ownerHandle!==scope.frame.r.ownerHandle||r.layer!==scope.frame.r.layer||JSON.parse(l.evidenceJson??"null")?.geometryJson!==r.geometryJson)return;
    const value=visiblePipeMeasure(r,ledger,t.sourceSha256);
    return value?{row:r,g:JSON.parse(r.geometryJson!),meters:Number(value)}:undefined;
  };
  const path=(p:{handle:string;meters:number})=>{
    const proof=measured(p.handle),g=proof?.g;
    if(!proof||Math.abs(proof.meters-p.meters)>.00002||g?.type!=="LWPOLYLINE"||g.closed!==false||g.points?.length!==3||!Number.isFinite(g.elevation))return;
    const points=g.points.map((v:{x:number;y:number}):P=>[v.x*factor,v.y*factor]) as [P,P,P];
    if(!points.flat().every(Number.isFinite))return;
    return {points,z:g.elevation*scale};
  };
  const trunk=path(sk.commonPath);
  const casings=units.units.flatMap(unit=>unit.casing?[{unit,body:unit.casing}]:[]);
  if(!trunk||!casings.length||casings.length!==units.units.length)return;
  const candidates=units.casingCandidates,verified=new Set(casings.map(c=>c.unit.equipment));
  if(!candidates||new Set(candidates).size!==candidates.length||candidates.length!==verified.size||candidates.some(h=>!verified.has(h)))return;
  const [origin,bend,top]=trunk.points,firstLength=length(sub(bend,origin)),lastLength=length(sub(top,bend));
  const risers=t.verticalRisers?.roof.frame===sk.frame?t.verticalRisers:undefined;
  const bounds=scope.frame.b;
  const labels=new Map<string,z.infer<typeof association>[]>();
  const tagLayer=s.roofLayers&&uniqueDuctSourceRows(s.roofLayers.rows,r=>r.name).get(systemLayer);
  const systems=tagLayer?.isOff==="false"&&tagLayer.isFrozen==="false"?risers?.refrigerant:undefined;
  for(const sys of systems??[]){
    if(!sys.top.tag)continue;
    const other=s.texts.rows.filter(r=>r.containerName==="Model"&&r.entityType==="TEXT"&&r.layer===systemLayer&&
      r.plainText===sys.identifier&&r.handle!==sys.top.tag!.label&&Number(r.insertX)>bounds.minX&&Number(r.insertX)<bounds.maxX&&Number(r.insertY)>bounds.minY&&Number(r.insertY)<bounds.maxY);
    if(other.length!==1)continue;
    const label=other[0]!,height=Number(label.height)*factor,p:P=[Number(label.insertX)*factor,Number(label.insertY)*factor];
    const ranked=casings.map(c=>({unit:c.unit.equipment,gap:bodyPoint(c.body,p).gap})).sort((a,b)=>a.gap-b.gap);
    const best=ranked[0]!,next=ranked[1];
    if(!Number.isFinite(height)||height<=0||best.gap>4*height||next&&next.gap-best.gap<height/2)continue;
    const matches=labels.get(best.unit)??[];
    matches.push({identifier:sys.identifier,equipmentLabel:label.handle!,systemLabel:sys.top.tag.label,tagGapMm:decimalMm(best.gap)});
    labels.set(best.unit,matches);
  }
  const rows:RecordSet["rows"]=[];
  for(const b of sk.branches){
    const route=path(b);if(!route)continue;
    const [a,knee,end]=route.points,tap=pointOnSegment(a,bend,top);
    if(tap.gap>tol||Math.abs(route.z-trunk.z)*1000>tol)continue;
    const ranked=casings.map(c=>({...c,tip:bodyPoint(c.body,end),first:intersections(c.body,a,knee),last:intersections(c.body,knee,end)})).sort((x,y)=>x.tip.gap-y.tip.gap);
    const best=ranked[0]!,next=ranked[1],leg=length(sub(end,knee));
    if(next&&next.tip.gap-best.tip.gap<=tol||ranked.some(c=>c.first.length||c!==best&&c.last.length)||bodyPoint(best.body,knee).inside)continue;
    const system=labels.get(best.unit.equipment);
    const refs={branch:b.handle,equipment:best.unit.equipment,definition:best.unit.definition,routeZ:route.z,bodyZ:best.body.cornersMm[0]![2]/1000,
      commonStationMeters:meters(firstLength+lastLength*tap.fraction),...(system?.length===1?{system:system[0]}:{})};
    if(best.tip.inside){
      if(best.last.length!==1||!Number.isFinite(best.last[0]!.fraction))continue;
      const hit=best.last[0]!,inside=leg*(1-hit.fraction);
      rows.push({...refs,kind:"casing_projection",faces:hit.faces,toFaceMeters:Number((b.meters-inside/1000).toFixed(9)),insideMeters:meters(inside)});
    }else if(!best.last.length&&best.tip.gap<=leg&&best.tip.gap>tol){
      rows.push({...refs,kind:"open_projection",faces:best.tip.faces,gapMm:decimalMm(best.tip.gap)});
    }
  }
  if(!rows.length)return;
  let group:RecordSet["origin"],routing:RecordSet["routing"];
  if(risers){
    const stations=risers.refrigerant.map(sys=>sys.top),ox=bounds.minX*factor,oy=bounds.minY*factor;
    const enclosing=scope.rows.filter(r=>r.handle!==sk.frame&&r.layer===scope.frame.r.layer&&r.ownerHandle===scope.frame.r.ownerHandle).filter(r=>{
      const rect=readCadHvacPlanFrame(r,tol/factor);
      if(!rect||rect.minX<=bounds.minX||rect.maxX>=bounds.maxX||rect.minY<=bounds.minY||rect.maxY>=bounds.maxY)return false;
      const inside=(x:number,y:number,rad:number)=>x-rad>rect.minX*factor&&x+rad<rect.maxX*factor&&y-rad>rect.minY*factor&&y+rad<rect.maxY*factor;
      return inside(...origin,0)&&stations.every(p=>inside(ox+p.localMm[0],oy+p.localMm[1],p.radiusMm))&&!!measured(r.handle!);
    });
    if(enclosing.length===1){
      const rims=stations.filter(p=>Math.abs(Math.hypot(p.localMm[0]+ox-origin[0],p.localMm[1]+oy-origin[1])-p.radiusMm)<=tol);
      const heights=new Set(stations.map(p=>p.modelElevationMeters));
      group={enclosure:enclosing[0]!.handle!,circles:stations.flatMap(p=>p.circles).sort(),startRims:rims.flatMap(p=>p.circles).sort(),
        ...(heights.size===1?{shaftZ:stations[0]!.modelElevationMeters}:{})};
      const box=readCadHvacPlanFrame(enclosing[0]!,tol/factor)!;
      const boundsMm={minX:box.minX*factor,maxX:box.maxX*factor,minY:box.minY*factor,maxY:box.maxY*factor};
      const exteriorBranches=sk.branches.flatMap(b=>{const route=path(b);return route&&cadRoofExteriorLegs(route.points,boundsMm)?[b.handle]:[];});
      routing=projectCadRoofRiserApproaches({path:trunk.points,bounds:boundsMm,exteriorBranches,
        frameOrigin:[ox,oy],owner:scope.frame.r.ownerHandle!,scale,sha:t.sourceSha256,startRims:group.startRims,systems:risers.refrigerant,selections:s});
    }
  }
  return cadHvacRoofConnectionsSchema.parse({frame:sk.frame,title:sk.title,common:sk.commonPath.handle,rows,...(group?{origin:group}:{}),...(routing?{routing}:{})});
}

export function cadHvacRoofBranchTotals(t:Pick<CadHvacTakeoff,"roofSchematic"|"roofConnections">){
  const sketch=t.roofSchematic,proof=t.roofConnections;if(!sketch)return;
  const map=new Map(sketch.branches.map(b=>[b.handle,b])),sizes=new Map<number,number>();
  let reached=0,toFace=0,inside=0,open=0;
  for(const r of proof?.rows??[]){
    const b=map.get(r.branch);if(!b)continue;
    if(r.kind==="casing_projection"){reached+=b.meters;toFace+=r.toFaceMeters;inside+=r.insideMeters;}else open+=b.meters;
  }
  for(const b of sketch.branches)if(b.diameter)for(const d of [b.diameter.firstMm,b.diameter.secondMm])sizes.set(d,(sizes.get(d)??0)+b.meters);
  const rounded=(v:number)=>Number(v.toFixed(9));
  return {reachedMeters:rounded(reached),toFaceMeters:rounded(toFace),insideMeters:rounded(inside),openMeters:rounded(open),
    perSize:[...sizes].map(([mm,v])=>({mm,sketchMeters:rounded(v)}))};
}
