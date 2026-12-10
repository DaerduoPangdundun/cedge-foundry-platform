import {z} from "zod";
import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {readCadHvacFittingPorts,type cadHvacPipeFittingsSchema} from "./cad_hvac_pipe_fittings.js";
import {finitePipePoint,pipeDistance as dist,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import {clipCadHvacTerminalRoutes,type CadHvacTerminalEnd} from "./cad_hvac_terminal_clipping.js";
import type {cadHvacPipeFramesSchema} from "./cad_hvac_pipe_frames.js";
import type {cadHvacRefrigerantSystemsSchema} from "./cad_hvac_refrigerant_systems.js";
import type {cadHvacPipeSizingSchema} from "./cad_hvac_pipe_sizing.js";
import type {cadHvacTerminalContactsSchema} from "./cad_hvac_terminal_contacts.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),station=z.number().finite().nonnegative();
const spanSchema=z.strictObject({route:handle,fromMeters:station,toMeters:station,meters:z.number().positive()});
const feedSchema=z.strictObject({frame:handle,caption:z.string().min(1).max(64),system:z.string().min(1).max(64),systemLabel:handle,
  inletCircles:z.array(handle).min(1).max(32),firstFitting:handle,conditionHandle:handle,tablePlacements:z.array(handle).min(1).max(32),
  equipment:z.array(handle).min(2).max(300),capacityLabels:z.array(handle).min(2).max(300),capacityKw:z.number().positive(),
  gasMm:z.number().positive(),liquidMm:z.number().positive(),spans:z.array(spanSchema).min(1).max(400),meters:z.number().positive()});
export const cadHvacFeedSizingSchema=z.strictObject({kind:z.literal("cad-hvac-floor-feed-sizing.v1"),basis:z.literal("conditional_floor_capacity"),
  feeds:z.array(feedSchema).min(1).max(80)});
type Line=[PipePoint,PipePoint];
type Route={handle:string;line:Line};
type Fitting={handle:string;ports:[PipePoint,PipePoint,PipePoint]};
type End={route:string;end:0|1};
type Round={center:PipePoint;radius:number};
const rounded=(n:number)=>Number(n.toFixed(9));

function along(p:PipePoint,[a,b]:Line,tol:number){
  if(Math.abs(p[2]-a[2])>tol)return;
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
  if(len<=tol||Math.abs((p[0]-a[0])*dy-(p[1]-a[1])*dx)>tol*len)return;
  const offset=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len;
  if(offset>=-tol&&offset<=len+tol)return Math.max(0,Math.min(len,offset));
}
const forward=(a:Line,b:Line,tol:number)=>{
  const dx=a[1][0]-a[0][0],dy=a[1][1]-a[0][1],ex=b[1][0]-b[0][0],ey=b[1][1]-b[0][1];
  return dx*ex+dy*ey>0&&Math.abs(dx*ey-dy*ex)<=tol*Math.max(Math.hypot(dx,dy),Math.hypot(ex,ey));
};
function intersectsInside([p,q]:Line,[a,b]:Line,tol:number){
  if(Math.abs(p[2]-a[2])>tol)return false;
  const dx=q[0]-p[0],dy=q[1]-p[1],ex=b[0]-a[0],ey=b[1]-a[1],cross=dx*ey-dy*ex;
  const len=Math.hypot(dx,dy),other=Math.hypot(ex,ey);
  if(Math.abs(cross)<=tol*Math.max(len,other)){
    if(along(p,[a,b],tol)===undefined&&along(q,[a,b],tol)===undefined&&along(a,[p,q],tol)===undefined)return false;
    const range=[a,b].map(v=>((v[0]-p[0])*dx+(v[1]-p[1])*dy)/len);
    return Math.min(len,Math.max(...range))-Math.max(0,Math.min(...range))>tol;
  }
  const x=a[0]-p[0],y=a[1]-p[1],t=(x*ey-y*ex)/cross,u=(x*dy-y*dx)/cross;
  return t*len>tol&&(1-t)*len>tol&&u*other>=-tol&&(1-u)*other>=-tol;
}

/** A closed depicted floor circuit must account for every pipe end and every native fitting port. */
export function measureCadHvacFeed(input:{routes:Route[];fittings:Fitting[];bends:Round[];inlet:End;terminals:CadHvacTerminalEnd[];scale:number}){
  const {fittings,scale,inlet}=input,tol=0.00002/scale;
  const routes=clipCadHvacTerminalRoutes(input.routes,input.terminals,scale);
  if(!routes?.length||routes.length>400||!fittings.length||fittings.length>150||input.terminals.length<2)return;
  const byHandle=new Map(routes.map(r=>[r.handle,r])),ends=routes.flatMap(r=>([0,1] as const).map(end=>({route:r.handle,end,p:r.line[end]})));
  if(byHandle.size!==routes.length||routes.some(r=>dist(...r.line)<=tol||Math.abs(r.line[0][2]-r.line[1][2])>tol))return;
  const contact=(a:PipePoint,b:PipePoint)=>dist(a,b)<=tol;
  const named=new Set([inlet,...input.terminals].map(e=>e.route+"/"+e.end));
  if(named.size!==input.terminals.length+1||[inlet,...input.terminals].some(e=>!byHandle.has(e.route)))return;
  const joins=new Set<string>();
  for(const r of input.bends){
    const center=ends.filter(e=>contact(e.p,r.center));
    const rim=ends.filter(e=>Math.abs(dist(e.p,r.center)-r.radius)<=tol&&forward([r.center,e.p],[e.p,byHandle.get(e.route)!.line[1-e.end]!],tol));
    if(center.length!==1||rim.length!==1||center[0]!.route===rim[0]!.route)return;
    for(const e of [center[0]!,rim[0]!])joins.add(e.route+"/"+e.end);
  }
  const ports=fittings.flatMap(f=>f.ports.map(p=>({p,f})));
  for(const e of ends){
    const touching=ends.some(o=>o.route!==e.route&&contact(o.p,e.p))||ports.some(o=>contact(o.p,e.p))||joins.has(e.route+"/"+e.end);
    if(named.has(e.route+"/"+e.end)?touching:!touching)return;
  }
  for(const {p,f} of ports){
    const axis:Line=[f.ports[0],f.ports[1]];
    if(ports.some(o=>o.f!==f&&contact(p,o.p))||ends.some(e=>contact(p,e.p)))continue;
    if(!routes.some(r=>along(p,r.line,tol)!==undefined&&(forward(axis,r.line,tol)||forward([axis[1],axis[0]],r.line,tol))))return;
  }
  const visited=new Set<string>(),spans:z.infer<typeof spanSchema>[]=[];
  let current=inlet;
  while(!visited.has(current.route)){
    visited.add(current.route);
    const route=byHandle.get(current.route)!,a=route.line[current.end],b=route.line[1-current.end]!,len=dist(a,b);
    const hits=ports.flatMap(o=>{const at=along(o.p,[a,b],tol);return at!==undefined?[{...o,at}]:[];}).sort((u,v)=>u.at-v.at);
    const first=hits[0];
    if(first&&(first.at<=tol||first.p!==first.f.ports[0]||hits.some(o=>o!==first&&Math.abs(o.at-first.at)<=tol)||
      !forward([a,b],[first.f.ports[0],first.f.ports[1]],tol)))return;
    const length=first?.at??len,limit=first?.p??b;
    if(routes.some(r=>r!==route&&intersectsInside([a,limit],r.line,tol)))return;
    const start=current.end===0?0:len,finish=current.end===0?length:len-length;
    spans.push({route:route.handle,fromMeters:rounded(route.sourceStartMeters+start*scale),
      toMeters:rounded(route.sourceStartMeters+finish*scale),meters:rounded(length*scale)});
    if(first)return {spans,firstFitting:first.f.handle,meters:rounded(spans.reduce((n,s)=>n+s.meters,0))};
    const next=ends.filter(e=>e.route!==route.handle&&contact(e.p,b));
    if(next.length!==1||named.has(route.handle+"/"+(1-current.end))||joins.has(route.handle+"/"+(1-current.end)))return;
    current=next[0]!;
  }
}

export function projectCadHvacFeedSizing(input:{
  scale:number;plan:z.infer<typeof cadHvacPipeFramesSchema>;network:z.infer<typeof cadHvacRefrigerantSystemsSchema>;
  schedule:z.infer<typeof cadHvacPipeSizingSchema>;terminals:z.infer<typeof cadHvacTerminalContactsSchema>;
  fittings:z.infer<typeof cadHvacPipeFittingsSchema>;routes:HvacSourceSelection;marks:HvacSourceSelection;fittingGeometry:HvacSourceSelection;
}){
  const {plan,network,schedule,terminals}=input;
  if(schedule.tables.length!==1||plan.unassigned.refrigerant.handles.length||terminals.rows.some(r=>!r.frame))return;
  const table=schedule.tables[0]!,routeRows=uniqueDuctSourceRows(input.routes.rows,r=>r.handle),markRows=uniqueDuctSourceRows(input.marks.rows,r=>r.handle);
  const symbols=new Map(input.fittings.pieces.map(f=>[f.symbolHandles[0],f.symbolHandles]));
  const fitRows=new Map(input.fittingGeometry.rows.map(r=>[r.handle!,r]));
  const tol=0.00002/input.scale,feeds:z.infer<typeof feedSchema>[]=[];
  function round(h:string,type:"ARC"|"CIRCLE"):Round|undefined{
    const row=markRows.get(h),g=JSON.parse(row?.geometryJson??"null");
    if(row?.entityType===type&&g?.type===type&&finitePipePoint(g.center)&&Number.isFinite(g.radius)&&g.radius>tol)return {center:g.center,radius:g.radius};
  }
  for(const sys of network.systems){
    const frame=plan.views.find(v=>v.frameHandle===sys.frame),indoor=terminals.rows.filter(r=>r.frame===sys.frame);
    if(!frame||sys.routeHandles.length>400||sys.routeHandles.length!==frame.refrigerant.handles.length||
      !frame.refrigerant.handles.every(h=>sys.routeHandles.includes(h))||indoor.length<2||indoor.length>300||
      indoor.some(r=>!r.contact||!r.capacityKw||!r.capacityLabel||!sys.routeHandles.includes(r.contact.route)))continue;
    const capacityKw=Number(indoor.reduce((sum,r)=>sum+r.capacityKw!,0).toFixed(3));
    const rules=table.rules.filter(r=>r.selector.kind==="total_capacity_kw"&&capacityKw>=r.selector.minimumKw&&
      (r.selector.belowKw===null||capacityKw<r.selector.belowKw));
    if(rules.length!==1)continue;
    const routes=sys.routeHandles.flatMap(handle=>{
      const row=routeRows.get(handle),line=row&&readDuctLine(row);return line?[{handle,line}]:[];
    });
    const fittings=sys.fittingHandles.flatMap(handle=>{
      const ids=symbols.get(handle),ports=ids&&readCadHvacFittingPorts(ids,fitRows);return ports?[{handle,ports}]:[];
    });
    const circles=sys.anchor.circles.map(h=>round(h,"CIRCLE")),bends=sys.connectionMarks.map(h=>round(h,"ARC"));
    if(routes.length!==sys.routeHandles.length||fittings.length!==sys.fittingHandles.length||bends.some(r=>!r)||!circles[0]||
      circles.some(c=>!c||dist(c.center,circles[0]!.center)>tol||Math.abs(c.radius-circles[0]!.radius)>tol))continue;
    const first=routes.find(r=>r.handle===sys.anchor.route),root=circles[0];
    const ends=([0,1] as const).filter(i=>first&&Math.abs(dist(first.line[i],root.center)-root.radius)<=tol);
    if(ends.length!==1)continue;
    const measured=measureCadHvacFeed({routes,fittings,bends:bends as Round[],inlet:{route:sys.anchor.route,end:ends[0]!},
      terminals:indoor.map(r=>r.contact!),scale:input.scale});
    if(!measured)continue;
    const rule=rules[0]!;
    feeds.push({frame:sys.frame,caption:frame.caption,system:sys.identifier,systemLabel:sys.anchor.label,inletCircles:sys.anchor.circles,
      equipment:indoor.map(r=>r.equipment),capacityLabels:indoor.map(r=>r.capacityLabel!),capacityKw,
      conditionHandle:rule.conditionHandle,tablePlacements:table.placementHandles,gasMm:rule.gasMm,liquidMm:rule.liquidMm,...measured});
  }
  if(feeds.length)return cadHvacFeedSizingSchema.parse({kind:"cad-hvac-floor-feed-sizing.v1",basis:"conditional_floor_capacity",feeds});
}
