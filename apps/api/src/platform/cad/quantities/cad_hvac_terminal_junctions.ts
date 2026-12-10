import {z} from "zod";
import type {BranchFitting,BranchLeg,BranchRoute,BranchSpan,BranchTail,BranchTerminal,traceCadHvacBranchFrame} from "./cad_hvac_branch_topology.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {cadHvacRefrigerantSystemsSchema} from "./cad_hvac_refrigerant_systems.js";
import type {cadHvacTerminalContactsSchema} from "./cad_hvac_terminal_contacts.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantitySubtract} from "./quantity_decimal.js";

const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu),positive=z.number().finite().positive();
const base=z.strictObject({frame:handle,from:handle,outlet:z.union([z.literal(1),z.literal(2)]),equipment:handle,capacityLabel:handle,
  stemRoute:handle,tailRoute:handle,tailRoutes:z.array(handle).min(1).max(1200),systemLabel:handle.nullable()});
export const cadHvacTerminalJunctionSchema=z.discriminatedUnion("kind",[
  base.extend({kind:z.literal("arc"),marker:handle,referenceMarker:handle,referenceTerminal:handle,referenceStem:handle,
    radiusMm:positive,tipToCenterMm:positive,rimToTipMm:positive}),
  base.extend({kind:z.literal("tee"),excessMm:positive,closedPlan:z.strictObject({firstFitting:handle,fittings:z.number().int().positive(),units:z.number().int().positive(),capacityKw:positive,
    fromMeters:z.number().nonnegative(),toMeters:z.number().nonnegative(),nearestRoute:handle,clearanceMm:positive,face:handle}).optional()}),
]);
export type CadHvacTerminalJunction=z.infer<typeof cadHvacTerminalJunctionSchema>;
export function cadHvacTerminalSingleLoad(j:CadHvacTerminalJunction){
  return j.kind==="arc"||!!j.closedPlan;
}
export type JunctionMark={handle:string;center:PipePoint;radius:number;startDegrees:number;owner:string};
export function cadHvacTerminalJunctionHandles(j:CadHvacTerminalJunction){
  return [j.stemRoute,j.tailRoute,j.equipment,j.capacityLabel,j.from,...(j.kind==="arc"?[j.marker,j.referenceMarker,j.referenceTerminal,j.referenceStem]:[]),...j.tailRoutes,...(j.kind==="tee"&&j.closedPlan?[j.closedPlan.firstFitting,j.closedPlan.nearestRoute,j.closedPlan.face,...(j.systemLabel?[j.systemLabel]:[])]:[])];
}
export function cadHvacTerminalJunctionText(j:CadHvacTerminalJunction){
  return j.kind==="arc"?`${j.stemRoute} 与弧 ${j.marker} 相交，${j.tailRoute} 止于弧心。同图框对照 ${j.referenceMarker}（${j.referenceTerminal} / ${j.referenceStem}）。`:
    `${j.tailRoute} 止于 ${j.stemRoute} 的直角交点，上游原线越过交点 ${j.excessMm} mm。`+(j.closedPlan?`该伸出段没有其他图示接点，最近的其他冷媒管 ${j.closedPlan.nearestRoute} 相距 ${j.closedPlan.clearanceMm} mm。入口至 ${j.closedPlan.firstFitting}，本平面 ${j.closedPlan.fittings} 个分歧件可追至全部 ${j.closedPlan.units} 台室内机，共 ${j.closedPlan.capacityKw} kW。`:"");
}
type Geometry={get(h:string):Record<string,string>|undefined};
type PortRun=ReturnType<typeof traceCadHvacBranchFrame>["portRuns"][number];
type Line=BranchRoute["line"];
type Input={frame:string;scale:number;geometry:Geometry;routes:BranchRoute[];fittings:BranchFitting[];marks:JunctionMark[];terminals:BranchTerminal[];
  legs:BranchLeg[];tails:BranchTail[];runs:PortRun[];labelOf:(r:BranchRoute)=>string|null};
const lengthMm=(value:number,scale:number)=>Number((value*scale*1000).toFixed(6));
function station(line:Line,span:BranchSpan,scale:number):PipePoint{
  const len=pipeDistance(...line),t=span.toMeters/(scale*len);
  return line[0].map((v,i)=>v+t*(line[1][i]!-v)) as PipePoint;
}
function tipEnd(line:Line,pt:PipePoint,tol:number){
  if(pipeDistance(line[0],pt)<=tol)return 0;
  if(pipeDistance(line[1],pt)<=tol)return 1;
  return undefined;
}
function relativeAngle(mark:JunctionMark,pt:PipePoint){
  const a=Math.atan2(pt[1]-mark.center[1],pt[0]-mark.center[0])*180/Math.PI-mark.startDegrees;
  return (a%360+360)%360;
}
// Only original pipe geometry inside the disk can cover a 270-degree drafting mark.
function diskLines(mark:Pick<JunctionMark,"center"|"radius">,routes:BranchRoute[],tol:number){
  const [x,y,z]=mark.center;
  return routes.filter(({line:[a,b]})=>{
    if(Math.abs(a[2]-z)>tol||Math.abs(b[2]-z)>tol)return false;
    const dx=b[0]-a[0],dy=b[1]-a[1],sq=dx*dx+dy*dy;
    if(!sq)return false;
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/sq));
    return Math.hypot(a[0]+t*dx-x,a[1]+t*dy-y)<=mark.radius+tol;
  });
}
function visibleRim(mark:JunctionMark,tip:PipePoint,back:PipePoint,tol:number){
  const length=pipeDistance(tip,back);
  if(length<=tol||pipeDistance(tip,mark.center)>=mark.radius-tol||pipeDistance(back,mark.center)<=mark.radius+tol)return;
  const ux=(back[0]-tip[0])/length,uy=(back[1]-tip[1])/length,x=mark.center[0]-tip[0],y=mark.center[1]-tip[1];
  const off=x*uy-y*ux,radicand=mark.radius**2-off**2;if(radicand<=0)return;
  const along=x*ux+y*uy+Math.sqrt(radicand);
  const hit:PipePoint=[tip[0]+along*ux,tip[1]+along*uy,tip[2]],angle=relativeAngle(mark,hit);
  if(along>tol&&along<length-tol&&angle>1e-6&&angle<270-1e-6)return {distance:along,sector:Math.floor(angle/90)};
}
function references(input:Input,byHandle:Map<string,BranchRoute>,byMark:Map<string,JunctionMark>,tol:number){
  const result:{mark:JunctionMark;tail:string;stem:string;sector:number}[]=[];
  for(const leg of input.legs.filter(l=>l.target==="terminal")){
    const handle=leg.spans.at(-1)?.route,tail=handle&&byHandle.get(handle);
    if(!tail||!input.terminals.some(t=>t.equipment===leg.to&&t.route===handle))continue;
    for(const h of leg.marks){
      const m=byMark.get(h);if(!m||input.geometry.get(tail.handle)?.ownerHandle!==m.owner)continue;
      const i=tipEnd(tail.line,m.center,tol);if(i===undefined||relativeAngle(m,tail.line[1-i]!)<=270)continue;
      const pair=diskLines(m,input.routes,tol),stem=pair.find(r=>r!==tail);
      if(pair.length!==2||!stem||!leg.spans.some(s=>s.route===stem.handle)||input.geometry.get(stem.handle)?.ownerHandle!==m.owner)continue;
      const ends=stem.line.filter(p=>Math.abs(pipeDistance(p,m.center)-m.radius)<=tol);
      if(ends.length!==1)continue;
      const bearing=relativeAngle(m,ends[0]!);
      if(bearing>1e-6&&bearing<270-1e-6)result.push({mark:m,tail:tail.handle,stem:stem.handle,sector:Math.floor(bearing/90)});
    }
  }
  return result.sort((a,b)=>a.mark.handle.localeCompare(b.mark.handle));
}

/** Match a measured casing tail to one exposed fitting outlet, keeping each original station and witness. */
export function projectCadHvacTerminalJunctions(input:Input):CadHvacTerminalJunction[]{
  if(!(input.scale>0)||!Number.isFinite(input.scale)||!input.tails.length||!input.runs.length)return [];
  const {scale}=input,tol=.00002/scale,byHandle=new Map(input.routes.map(r=>[r.handle,r])),byMark=new Map(input.marks.map(m=>[m.handle,m]));
  if(byHandle.size!==input.routes.length||byMark.size!==input.marks.length)return [];
  const examples=references(input,byHandle,byMark,tol),hits:CadHvacTerminalJunction[]=[];
  for(const t of input.tails){
    const unit=input.terminals.filter(u=>u.equipment===t.equipment&&u.route===t.spans[0]?.route);
    if(unit.length!==1||input.legs.some(l=>l.to===t.equipment))continue;
    const span=t.spans.at(-1),tail=span&&byHandle.get(span.route);if(!span||!tail)continue;
    const tip=station(tail.line,span,scale),end=tipEnd(tail.line,tip,tol),owner=input.geometry.get(tail.handle)?.ownerHandle;
    const isOwnedRoute=(s:BranchSpan)=>byHandle.has(s.route)&&input.geometry.get(s.route)?.ownerHandle===owner;
    if(end===undefined||!owner||!t.spans.every(isOwnedRoute))continue;
    const marks=input.marks.filter(m=>m.owner===owner&&pipeDistance(m.center,tip)<=tol);
    for(const run of input.runs){
      if(!run.port||input.legs.some(l=>l.from===run.from&&l.outlet===run.port))continue;
      const s=run.spans.at(-1),stem=s&&byHandle.get(s.route);
      if(!s||!stem||stem===tail||!run.spans.every(isOwnedRoute))continue;
      const last=station(stem.line,s,scale),tailRoutes=[...new Set(t.spans.map(p=>p.route))],label=input.labelOf(stem);
      if(new Set([...tailRoutes,...run.spans.map(p=>p.route)].map(h=>input.labelOf(byHandle.get(h)!)).filter(Boolean)).size>1)continue;
      const info={frame:input.frame,from:run.from,outlet:run.port,equipment:t.equipment,capacityLabel:unit[0]!.label,stemRoute:stem.handle,tailRoute:tail.handle,tailRoutes,systemLabel:label};
      if(t.stop==="open_end"&&run.stop==="open_end"&&marks.length===1&&run.stopHandles.length===1&&run.stopHandles[0]===stem.handle){
        const m=marks[0]!,i=tipEnd(stem.line,last,tol);
        if(i===undefined||pipeDistance(tip,last)<=tol||relativeAngle(m,tail.line[1-end]!)<=270||pipeDistance(m.center,tail.line[1-end]!)<=m.radius+tol)continue;
        const rim=visibleRim(m,last,stem.line[1-i]!,tol);if(!rim)continue;
        const pair=diskLines(m,input.routes,tol);
        if(pair.length!==2||!pair.includes(stem)||!pair.includes(tail))continue;
        const witness=examples.find(e=>e.mark.owner===owner&&Math.abs(e.mark.radius-m.radius)<=tol&&e.sector===rim.sector);
        if(witness)hits.push({...info,kind:"arc",marker:m.handle,referenceMarker:witness.mark.handle,referenceTerminal:witness.tail,referenceStem:witness.stem,
          radiusMm:lengthMm(m.radius,scale),tipToCenterMm:lengthMm(pipeDistance(tip,last),scale),rimToTipMm:lengthMm(rim.distance,scale)});
      }else if(t.stop==="ambiguous_junction"&&run.stop==="ambiguous_junction"&&!marks.length&&pipeDistance(tip,last)<=tol&&tipEnd(stem.line,last,tol)===undefined){
        const stops=new Set(run.stopHandles);
        if(stops.size!==2||!stops.has(stem.handle)||!stops.has(tail.handle)||input.fittings.some(f=>f.ports.some(p=>pipeDistance(p,tip)<=tol)))continue;
        const [a,b]=stem.line,[c,d]=tail.line,dx=b[0]-a[0],dy=b[1]-a[1],tx=d[0]-c[0],ty=d[1]-c[1];
        if(Math.abs(dx*tx+dy*ty)>Math.hypot(dx,dy)*Math.hypot(tx,ty)*1e-6)continue;
        const vertexLines=diskLines({center:tip,radius:0},input.routes,tol);
        if(vertexLines.length!==2||!vertexLines.includes(stem)||!vertexLines.includes(tail))continue;
        hits.push({...info,kind:"tee",excessMm:lengthMm(pipeDistance(last,stem.line[s.toMeters>s.fromMeters?1:0]),scale)});
      }
    }
  }
  return hits.filter(h=>hits.filter(v=>v.from===h.from&&v.outlet===h.outlet).length===1&&hits.filter(v=>v.equipment===h.equipment).length===1&&
    hits.every(v=>v===h||v.tailRoutes.every(r=>!h.tailRoutes.includes(r))));
}

type Network=z.infer<typeof cadHvacRefrigerantSystemsSchema>;
type Contacts=z.infer<typeof cadHvacTerminalContactsSchema>;
/** Attribute a source line only when the witnessed tail covers its full extent outside the casing. */
export function assignCadHvacTerminalRoutes(network:Network,junctions:CadHvacTerminalJunction[],tails:(BranchTail&{frame:string})[],contacts:Contacts):Network{
  if(!junctions.length||network.terminalConnections)return network;
  const unassigned=new Set(network.unassigned.routeHandles),segments=new Map(network.segments.map(s=>[s.handle,s])),reserved=new Set<string>();
  const owners=new Map(network.systems.flatMap(s=>s.routeHandles.map(h=>[h,s.anchor.label] as const)));
  for(const c of network.crossings?.groups??[])for(const h of c.routeHandles)owners.set(h,c.label);
  const groups:NonNullable<Network["terminalConnections"]>["groups"]=[];
  const add=(xs:string[])=>xs.reduce((sum,v)=>quantityAdd(sum,quantityDecimal(v)),quantityDecimal("0"));
  for(const j of junctions){
    const system=network.systems.find(s=>s.frame===j.frame&&s.anchor.label===j.systemLabel);
    const tail=tails.find(r=>r.frame===j.frame&&r.equipment===j.equipment),unit=contacts.rows.find(r=>r.frame===j.frame&&r.equipment===j.equipment);
    if(!system||owners.get(j.stemRoute)!==j.systemLabel||!tail||!unit?.contact||unit.capacityLabel!==j.capacityLabel)continue;
    const routes=j.tailRoutes.filter(h=>{
      const seg=segments.get(h);if(!unassigned.has(h)||!seg||seg.frame!==j.frame)return false;
      const spans=tail.spans.filter(p=>p.route===h).map(p=>[Math.min(p.fromMeters,p.toMeters),Math.max(p.fromMeters,p.toMeters)] as const);
      const p=unit.contact!;
      if(p.route===h&&p.penetration)spans.push(p.end===0?[0,p.penetration.stationMeters]:[p.penetration.stationMeters,Number(seg.meters)]);
      spans.sort((a,b)=>a[0]-b[0]);
      let end=0;
      for(const [left,right] of spans){if(Math.abs(left-end)>.00002||right<=left)return false;end=right;}
      return spans.length>0&&Math.abs(end-Number(seg.meters))<=.00002;
    });
    if(routes.some(h=>reserved.has(h)))return network;
    for(const h of routes)reserved.add(h);
    if(routes.length)groups.push({frame:j.frame,label:system.anchor.label,equipment:j.equipment,routeHandles:routes,meters:quantityFormat(add(routes.map(h=>segments.get(h)!.meters)),9)});
  }
  if(!groups.length)return network;
  const moved=add(groups.map(g=>g.meters)),remaining=quantitySubtract(quantityDecimal(network.unassigned.meters),moved);
  const unanchoredGroups=network.unassigned.unanchoredGroups?.filter(g=>g.every(h=>!reserved.has(h)));
  return {...network,terminalConnections:{groups,meters:quantityFormat(moved,9)},unassigned:{routeHandles:network.unassigned.routeHandles.filter(h=>!reserved.has(h)),meters:quantityFormat(remaining,9),
    ...(unanchoredGroups?.length?{unanchoredGroups}:{})}};
}
