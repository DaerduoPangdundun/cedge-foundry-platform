import {z} from "zod";
import type {BranchLeg,BranchRoute,BranchSpan,BranchTail} from "./cad_hvac_branch_topology.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {cadHvacRefrigerantSystemsSchema} from "./cad_hvac_refrigerant_systems.js";
import type {cadHvacTerminalContactsSchema} from "./cad_hvac_terminal_contacts.js";
import type {JunctionMark} from "./cad_hvac_terminal_junctions.js";
import type {RepeatedPlanFrame} from "./cad_hvac_repeated_plan_connections.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantitySubtract} from "./quantity_decimal.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),positive=z.number().positive();
const span=z.strictObject({route:handle,fromMeters:z.number().nonnegative(),toMeters:z.number().nonnegative(),meters:positive,previouslyMeasured:z.literal(true).optional()});
const measured=z.strictObject({frame:handle,from:handle,outlet:z.union([z.literal(1),z.literal(2)]),systemLabel:handle,equipment:handle,capacityLabel:handle,
  stem:handle,stub:handle,marker:handle,face:handle,routeHandles:z.array(handle).min(1).max(2),spans:z.array(span).min(2).max(3)});
const control=measured.pick({frame:true,from:true,equipment:true,capacityLabel:true,stem:true,stub:true,marker:true,face:true});
export const cadHvacTerminalRouteAlignmentSchema=z.discriminatedUnion("kind",[
  measured.extend({kind:z.literal("displaced_plan"),offsetMm:z.tuple([z.number(),z.number()]),faceGapMm:positive,reference:control}),
  measured.extend({kind:z.literal("overlaid_terminal"),overlay:handle,overlapMm:positive,pastCornerMm:positive}),
]);
export type CadHvacTerminalRouteAlignment=z.infer<typeof cadHvacTerminalRouteAlignmentSchema>;
export type CadHvacTerminalPose={frame:string;owner:string;definition:string;origin:PipePoint;xCorner:PipePoint;yCorner:PipePoint};
export type TerminalRouteFrame=RepeatedPlanFrame&{bends:JunctionMark[];tails:BranchTail[]};
type Network=z.infer<typeof cadHvacRefrigerantSystemsSchema>;
type Terminal=z.infer<typeof cadHvacTerminalContactsSchema>["rows"][number];
type Occupied={frame:string;from:string;outlet:1|2;to:string};
type Pair={stem:BranchRoute;stub:BranchRoute;bend:JunctionMark;atFitting:0|1;atUnit:0|1};
const rounded=(n:number)=>Number(n.toFixed(9));
const mm=(n:number,scale:number)=>Number((n*scale*1000).toFixed(6));
const minus=(p:PipePoint,q:PipePoint):PipePoint=>[p[0]-q[0],p[1]-q[1],p[2]-q[2]];
const dot=(p:PipePoint,q:PipePoint)=>p[0]*q[0]+p[1]*q[1]+p[2]*q[2];
const add=(p:PipePoint,q:PipePoint):PipePoint=>[p[0]+q[0],p[1]+q[1],p[2]+q[2]];
const times=(p:PipePoint,s:number):PipePoint=>[p[0]*s,p[1]*s,p[2]*s];
function along(line:BranchRoute["line"],p:PipePoint){
  const dir=minus(line[1],line[0]),len=pipeDistance(...line),station=dot(minus(p,line[0]),dir)/len;
  return {station,distance:pipeDistance(p,add(line[0],times(dir,Math.max(0,Math.min(len,station))/(len||1))))};
}
function atIndex(route:BranchRoute,p:PipePoint,tol:number):0|1|undefined{
  const a=pipeDistance(route.line[0],p)<=tol,b=pipeDistance(route.line[1],p)<=tol;
  return a===b?undefined:a?0:1;
}
function whole(r:BranchRoute,i:0|1,scale:number):BranchSpan{
  const n=rounded(pipeDistance(...r.line)*scale);
  return {route:r.handle,fromMeters:i?n:0,toMeters:i?0:n,meters:n};
}
const other=(i:0|1)=>i===0?1:0;
function orientedPair(stem:BranchRoute,stub:BranchRoute,bend:JunctionMark,tol:number):Pair|undefined{
  const center=atIndex(stub,bend.center,tol);if(center===undefined||[...stem.line,...stub.line].some(p=>Math.abs(p[2]-bend.center[2])>tol))return;
  const ends=([0,1] as const).filter(i=>Math.abs(pipeDistance(stem.line[i],bend.center)-bend.radius)<=tol&&pipeDistance(stem.line[other(i)],bend.center)>bend.radius+tol);
  if(ends.length!==1||along(stem.line,bend.center).distance<bend.radius-tol)return;
  return {stem,stub,bend,atFitting:other(ends[0]!),atUnit:other(center)};
}
function rigidMap(p:CadHvacTerminalPose,q:CadHvacTerminalPose,tol:number){
  if(p.owner!==q.owner||p.definition!==q.definition)return;
  const ax=minus(p.xCorner,p.origin),ay=minus(p.yCorner,p.origin),bx=minus(q.xCorner,q.origin),by=minus(q.yCorner,q.origin);
  const x=pipeDistance(p.origin,p.xCorner),y=pipeDistance(p.origin,p.yCorner);
  if(Math.min(x,y)<=tol||Math.abs(x-pipeDistance(q.origin,q.xCorner))>tol||Math.abs(y-pipeDistance(q.origin,q.yCorner))>tol||
    (ax[0]*ay[1]-ax[1]*ay[0])*(bx[0]*by[1]-bx[1]*by[0])<=0)return;
  return (v:PipePoint):PipePoint=>{
    const d=minus(v,p.origin),mapped=add(times(bx,dot(d,ax)/(x*x)),times(by,dot(d,ay)/(y*y)));
    return [q.origin[0]+mapped[0],q.origin[1]+mapped[1],q.origin[2]+d[2]];
  };
}
type Reference={f:TerminalRouteFrame;leg:BranchLeg;unit:Terminal;pose:CadHvacTerminalPose;pair:Pair};
function referencePairs(frames:TerminalRouteFrame[],units:Map<string,Terminal>,poses:Map<string,CadHvacTerminalPose>,scale:number,tol:number){
  const refs:Reference[]=[];
  for(const f of frames)for(const leg of f.legs){
    if(leg.target!=="terminal"||leg.spans.length!==2||leg.marks.length!==1)continue;
    const unit=units.get(leg.to),pose=poses.get(leg.to);
    if(!unit?.contact||unit.contact.penetration||!pose||pose.frame!==f.frame||pose.owner!==f.owner||unit.contact.route!==leg.spans[1]!.route)continue;
    const a=f.routes.get(leg.spans[0]!.route),b=f.routes.get(leg.spans[1]!.route),mark=f.bends.find(m=>m.handle===leg.marks[0]);
    if(!a||!b||!mark||mark.owner!==f.owner)continue;
    const p=orientedPair(a,b,mark,tol),out=f.fittings.get(leg.from)?.ports[leg.outlet];
    if(!p||!out||p.atUnit!==unit.contact.end||pipeDistance(out,a.line[p.atFitting])>tol||
      [a,b].some((r,i)=>Math.abs(pipeDistance(...r.line)*scale-leg.spans[i]!.meters)>.00002))continue;
    refs.push({f,leg,unit,pose,pair:p});
  }
  return refs.sort((a,b)=>a.f.frame.localeCompare(b.f.frame)||a.leg.from.localeCompare(b.leg.from));
}
function findDisplaced(f:TerminalRouteFrame,p:Pair,unit:Terminal,pose:CadHvacTerminalPose,ref:Reference,network:Network,scale:number,tol:number){
  if(f.frame===ref.f.frame||f.owner!==ref.f.owner||unit.capacityKw!==ref.unit.capacityKw||!unit.capacityLabel||!ref.unit.capacityLabel)return [];
  const transform=rigidMap(ref.pose,pose,tol);if(!transform)return [];
  const c=ref.pair,start=p.stub.line[p.atUnit],expected=transform(c.stub.line[c.atUnit]),shift=minus(start,expected);
  const size=pipeDistance(start,expected);
  if(size<=tol||size>=Math.min(p.bend.radius,c.bend.radius)||Math.abs(shift[2])>tol||Math.abs(p.bend.radius-c.bend.radius)>tol)return [];
  const matches=(v:PipePoint,w:PipePoint)=>pipeDistance(v,add(transform(w),shift))<=tol;
  if(!matches(p.stem.line[p.atFitting],c.stem.line[c.atFitting])||!matches(p.stem.line[other(p.atFitting)],c.stem.line[other(c.atFitting)])||
    !matches(p.bend.center,c.bend.center)||!matches(p.stub.line[other(p.atUnit)],c.stub.line[other(c.atUnit)]))return [];
  const arcStart=(m:JunctionMark):PipePoint=>add(m.center,[m.radius*Math.cos(m.startDegrees*Math.PI/180),m.radius*Math.sin(m.startDegrees*Math.PI/180),0]);
  if(!matches(arcStart(p.bend),arcStart(c.bend)))return [];
  const stubDirection=minus(p.stub.line[other(p.atUnit)],start),gap=dot(shift,stubDirection)/pipeDistance(...p.stub.line);
  if(gap<=tol)return [];
  const ports=ref.f.fittings.get(ref.leg.from)!.ports,outlet=ref.leg.outlet;
  const results:CadHvacTerminalRouteAlignment[]=[];
  for(const fit of f.fittings.values()){
    if(fit.ports.some((v,i)=>pipeDistance(v,transform(ports[i]!))>tol))continue;
    const port=fit.ports[outlet],cut=along(p.stem.line,port);
    if(cut.distance>tol||cut.station<=tol||cut.station>=pipeDistance(...p.stem.line)-tol||size>=pipeDistance(fit.ports[1],fit.ports[2])/2)continue;
    if([...f.routes.values()].some(r=>r!==p.stem&&along(r.line,port).distance<=tol))continue;
    const system=network.systems.find(s=>s.frame===f.frame&&s.fittingHandles.includes(fit.handle)&&s.anchor.label===fit.system);
    if(!system)continue;
    results.push({kind:"displaced_plan",frame:f.frame,from:fit.handle,outlet,equipment:unit.equipment,capacityLabel:unit.capacityLabel,systemLabel:system.anchor.label,
      stem:p.stem.handle,stub:p.stub.handle,marker:p.bend.handle,face:ref.unit.contact!.face,routeHandles:[p.stem.handle,p.stub.handle].sort(),
      spans:[whole(p.stem,p.atFitting,scale),whole(p.stub,other(p.atUnit),scale)],offsetMm:[mm(shift[0],scale),mm(shift[1],scale)],faceGapMm:mm(gap,scale),
      reference:{frame:ref.f.frame,from:ref.leg.from,equipment:ref.unit.equipment,capacityLabel:ref.unit.capacityLabel,stem:c.stem.handle,stub:c.stub.handle,marker:c.bend.handle,face:ref.unit.contact!.face}});
  }
  return results;
}
function findOverlay(f:TerminalRouteFrame,stub:BranchRoute,unit:Terminal,network:Network,scale:number,tol:number){
  const e=unit.contact;if(!e||e.route!==stub.handle||e.penetration||!unit.capacityLabel)return [];
  const tail=f.tails.find(t=>t.equipment===unit.equipment&&t.stop==="ambiguous_junction"&&t.spans.length===1&&!t.marks.length);
  if(!tail||tail.spans[0]!.route!==stub.handle)return [];
  const terminal=tail.spans[0]!,a=stub.line[e.end],b=stub.line[other(e.end)],length=pipeDistance(a,b);
  const marks=f.bends.filter(m=>m.owner===f.owner&&pipeDistance(m.center,b)<=tol);
  if(marks.length!==1)return [];
  const mark=marks[0]!,rim=add(a,times(minus(b,a),1-mark.radius/length));
  if(mark.radius>=length||Math.abs(terminal.meters-(length-mark.radius)*scale)>.00002)return [];
  const results:CadHvacTerminalRouteAlignment[]=[];
  for(const run of f.runs){
    if(!run.port||run.stop!=="ambiguous_junction"||run.stopHandles.length!==3||run.spans.length!==1||run.marks.length||!run.stopHandles.includes(stub.handle))continue;
    const span=run.spans[0]!,stem=f.routes.get(span.route),rem=run.stopHandles.filter(h=>h!==span.route&&h!==stub.handle);
    const overlay=rem.length===1&&f.routes.get(rem[0]!),fit=f.fittings.get(run.from);
    if(!stem||!overlay||!fit||!run.stopHandles.includes(stem.handle))continue;
    const sys=network.systems.find(s=>s.frame===f.frame&&s.fittingHandles.includes(fit.handle)&&s.routeHandles.includes(stem.handle)&&s.routeHandles.includes(overlay.handle));
    const at=atIndex(stem,fit.ports[run.port],tol),onRim=atIndex(overlay,rim,tol);
    if(!sys||at===undefined||onRim===undefined)continue;
    const corner=stem.line[other(at)],cut=along([a,b],corner),residual=length-cut.station;
    if(cut.distance>tol||residual<=tol||residual>=mark.radius-tol||pipeDistance(corner,overlay.line[other(onRim)])>tol||
      Math.abs(dot(minus(stem.line[at],corner),minus(b,a)))>tol*length||Math.abs(pipeDistance(...stem.line)*scale-span.meters)>.00002)continue;
    const disk=[...f.routes.values()].filter(r=>along(r.line,mark.center).distance<=mark.radius+tol);
    if(disk.length!==3||![stem,overlay,stub].every(r=>disk.includes(r)))continue;
    const back={route:terminal.route,fromMeters:terminal.toMeters,toMeters:terminal.fromMeters,meters:terminal.meters,previouslyMeasured:true as const};
    results.push({kind:"overlaid_terminal",frame:f.frame,from:fit.handle,outlet:run.port,equipment:unit.equipment,capacityLabel:unit.capacityLabel,
      systemLabel:sys.anchor.label,stem:stem.handle,overlay:overlay.handle,stub:stub.handle,marker:mark.handle,face:e.face,routeHandles:[stub.handle],
      overlapMm:mm(pipeDistance(...overlay.line),scale),pastCornerMm:mm(residual,scale),spans:[span,whole(overlay,other(onRim),scale),back]});
  }
  return results;
}
export function projectCadHvacTerminalRouteAlignments(frames:TerminalRouteFrame[],network:Network,terminalRows:Terminal[],poses:Map<string,CadHvacTerminalPose>,occupied:Occupied[],scale:number){
  const groups=network.unassigned.unanchoredGroups;
  if(!groups?.length||!Number.isFinite(scale)||scale<=0)return [];
  const tol=.00002/scale,units=new Map(terminalRows.map(u=>[u.equipment,u])),refs=referencePairs(frames,units,poses,scale,tol);
  const candidates:CadHvacTerminalRouteAlignment[]=[];
  for(const f of frames)for(const g of groups){
    if(g.length>2||!g.every(h=>f.routes.has(h)&&network.unassigned.routeHandles.includes(h)))continue;
    if(g.length===1){
      const stub=f.routes.get(g[0]!)!;
      for(const unit of terminalRows.filter(u=>u.frame===f.frame&&u.contact?.route===stub.handle))candidates.push(...findOverlay(f,stub,unit,network,scale,tol));
      continue;
    }
    const [a,b]=g.map(h=>f.routes.get(h)!);
    for(const bend of f.bends.filter(m=>m.owner===f.owner)){
      const p=orientedPair(a!,b!,bend,tol)??orientedPair(b!,a!,bend,tol);if(!p)continue;
      if([...f.routes.values()].some(r=>r!==a&&r!==b&&along(r.line,bend.center).distance<=bend.radius+tol))continue;
      for(const u of terminalRows.filter(u=>u.frame===f.frame&&u.status==="no_face_contact"&&!u.contact)){
        const pose=poses.get(u.equipment);if(!pose||pose.owner!==f.owner||pose.frame!==f.frame)continue;
        for(const ref of refs)candidates.push(...findDisplaced(f,p,u,pose,ref,network,scale,tol));
      }
    }
  }
  // Multiple controls may confirm one connection. Keep a single witness after requiring a unique unit, source port and set of drawing lines.
  const unique=new Map<string,CadHvacTerminalRouteAlignment>();
  for(const c of candidates){
    if(occupied.some(e=>e.frame===c.frame&&(e.from===c.from&&e.outlet===c.outlet||e.to===c.equipment)))continue;
    const k=[c.frame,c.from,c.outlet,c.equipment,c.kind,c.stem,c.stub,c.marker].join("/");
    if(!unique.has(k))unique.set(k,c);
  }
  const accepted=[...unique.values()];
  return accepted.filter(c=>accepted.every(o=>o===c||o.equipment!==c.equipment&&(o.from!==c.from||o.outlet!==c.outlet)&&c.spans.every(s=>!o.spans.some(p=>p.route===s.route))));
}
export function terminalAlignmentHandles(c:CadHvacTerminalRouteAlignment){
  const base=[c.from,c.stem,c.stub,c.marker,c.face,c.equipment,c.capacityLabel,c.systemLabel];
  if(c.kind==="overlaid_terminal")return [...base,c.overlay];
  const r=c.reference;return [...base,r.frame,r.from,r.stem,r.stub,r.marker,r.equipment,r.capacityLabel,r.face];
}
export function terminalAlignmentText(c:CadHvacTerminalRouteAlignment){
  if(c.kind==="overlaid_terminal")return `${c.from} 出口 ${c.outlet} 接到 ${c.equipment} 机旁短管。${c.stub} 与 ${c.overlay} 共线 ${c.overlapMm} mm，${c.stem} 的端点落在交点。重叠图线取一次。`;
  const r=c.reference;return `${c.from} 出口 ${c.outlet} 经 ${c.stem} / ${c.stub}、弧 ${c.marker} 至 ${c.equipment}。对照图框 ${r.frame} 的 ${r.from}、${r.stem} / ${r.stub}、${r.marker} 及设备 ${r.equipment}，两段管线相对本层设备和端口平移 (${c.offsetMm.join(", ")}) mm，管端距机壳边 ${c.faceGapMm} mm。`;
}
export const terminalAlignmentMeters=(c:CadHvacTerminalRouteAlignment,additional=false)=>rounded(c.spans.reduce((n,s)=>n+(additional&&s.previouslyMeasured?0:s.meters),0));
export function assignCadHvacAlignedTerminalRoutes(network:Network,links:CadHvacTerminalRouteAlignment[]):Network{
  if(!links.length)return network;
  const available=new Set(network.unassigned.routeHandles),segments=new Map(network.segments.map(s=>[s.handle,s])),groups=[...(network.terminalConnections?.groups??[])];
  let moved=quantityDecimal("0");
  for(const c of links){
    const exact=network.unassigned.unanchoredGroups?.find(g=>g.includes(c.stub));
    if(!exact||exact.length!==c.routeHandles.length||new Set(c.routeHandles).size!==exact.length||
      groups.some(g=>g.equipment===c.equipment)||!network.systems.some(s=>s.frame===c.frame&&s.anchor.label===c.systemLabel&&s.fittingHandles.includes(c.from)))return network;
    let amount=quantityDecimal("0");
    for(const h of c.routeHandles){const s=segments.get(h);if(!exact.includes(h)||s?.frame!==c.frame||!available.delete(h))return network;amount=quantityAdd(amount,quantityDecimal(s.meters));}
    groups.push({frame:c.frame,label:c.systemLabel,equipment:c.equipment,meters:quantityFormat(amount,9),routeHandles:c.routeHandles});moved=quantityAdd(moved,amount);
  }
  const left=quantitySubtract(quantityDecimal(network.unassigned.meters),moved);if(left.n<0n)return network;
  const rest=network.unassigned.unanchoredGroups!.filter(g=>g.every(h=>available.has(h)));
  return {...network,terminalConnections:{groups,meters:quantityFormat(quantityAdd(quantityDecimal(network.terminalConnections?.meters??"0"),moved),9)},
    unassigned:{routeHandles:[...available],meters:quantityFormat(left,9),...(rest.length?{unanchoredGroups:rest}:{})}};
}
