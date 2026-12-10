import {z} from "zod";
import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {finitePipePoint,pipeDistance,visiblePipeMeasure} from "./cad_hvac_pipe_geometry.js";
import type {cadHvacCondensateRoutesSchema} from "./cad_hvac_condensate_routes.js";
import type {cadHvacPipeFramesSchema} from "./cad_hvac_pipe_frames.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {cadHvacTerminalContactsSchema} from "./cad_hvac_terminal_contacts.js";
import {drainBreakWidths,drainLine,traceDrainLinks,type DrainLine,type DrainMarker} from "./cad_hvac_condensate_links.js";
import {cadHvacDrainPlanSchema,projectCadHvacDrainPlan} from "./cad_hvac_drain_plan.js";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),id=z.string().min(1).max(512);
const basis=z.enum(["continuous","symbol","inferred_crossing"]);
const route=z.strictObject({handle,basis,parent:handle.optional()});
const floorDrain=z.strictObject({circle:handle,pipe:handle,label:handle,leader:handle});
const joint=z.strictObject({first:handle,second:handle,kind:z.enum(["symbol_rim","symbol_crossing","symmetric_crossing","corner_crossing"]),
  gapMm:z.number().finite().positive(),marker:handle.optional(),crossing:handle.optional()});
export const cadHvacCondensateNetworkSchema=z.strictObject({kind:z.literal("cad-hvac-condensate-network.v1"),
  geometrySnapshotId:id,ledgerSnapshotId:id,circleSnapshotId:id,circleLedgerSnapshotId:id,
  networks:z.array(z.strictObject({circle:handle,rimPipe:handle,frame:handle,drain:floorDrain.optional(),
    plan:cadHvacDrainPlanSchema.optional(),meters:z.string().regex(/^\d+(?:\.\d{1,9})?$/u),routes:z.array(route).min(1).max(3000)})).max(1500),
  joins:z.array(joint).max(6000),unassigned:z.array(handle).max(3000),openCircles:z.array(handle).max(1500),
  equipment:cadHvacTerminalContactsSchema.optional()});
type Routes=z.infer<typeof cadHvacCondensateRoutesSchema>;
type Network=z.infer<typeof cadHvacCondensateNetworkSchema>;
type Step={next:string;rank:number};

export function projectCadHvacCondensateNetwork(input:{
  sha:string;scale:number;routes:Routes;plan:z.infer<typeof cadHvacPipeFramesSchema>;geometry:HvacSourceSelection;ledger:HvacSourceSelection;
  marks:HvacSourceSelection;markLedger:HvacSourceSelection;riserLayer:string;waterLayer:string;coldLayer:string;
  drains:z.infer<typeof floorDrain>[];equipment?:Network["equipment"];
}){
  const {scale,routes}=input,tol=0.00002/scale;
  if(!(scale>0)||!Number.isFinite(scale)||input.geometry.rows.length>3000||input.marks.rows.length>3000||
    routes.geometrySnapshotId!==input.geometry.snapshotId||routes.ledgerSnapshotId!==input.ledger.snapshotId)return;
  const geom=uniqueDuctSourceRows(input.geometry.rows,r=>r.handle),ledger=uniqueDuctSourceRows(input.ledger.rows,r=>r.entityId);
  const markLedger=uniqueDuctSourceRows(input.markLedger.rows,r=>r.entityId);
  const water=new Map<string,DrainLine>(),meters=new Map<string,string>(),markers=new Map<string,DrainMarker[]>();
  const planLines=new Map<string,DrainLine>();
  const measured=routes.segments.filter(r=>r.role==="straight"||r.role==="connected_arc");
  for(const s of routes.segments){
    if(!s.frame)continue;
    const r=geom.get(s.handle);
    if(!r||r.layer!==input.waterLayer||!visiblePipeMeasure(r,ledger,input.sha))continue;
    if(s.role==="straight"){
      const points=readDuctLine(r),l=points&&drainLine(s.handle,s.frame,r.ownerHandle!,points,tol);
      if(l){
        water.set(s.handle,l);meters.set(s.handle,s.meters);
        const evidence=ledger.get(r.entityId!);
        const nativeLine=evidence&&readDuctLine({...r,geometryJson:JSON.parse(evidence.evidenceJson??"null")?.geometryJson});
        if(nativeLine&&pipeDistance(l.a,nativeLine[0])===0&&pipeDistance(l.b,nativeLine[1])===0&&
           Math.abs(l.length*scale-Number(s.meters))<=.0000001)planLines.set(s.handle,l);
      }
    }else if(s.centerPipe&&(s.role==="center_rim_symbol"||s.role==="center_only_arc")){
      const g=JSON.parse(r.geometryJson??"null");
      if(!finitePipePoint(g?.center)||!Number.isFinite(g.radius)||!(g.radius>0)||!Number.isFinite(g.startAngle)||!Number.isFinite(g.endAngle))continue;
      const group=markers.get(s.frame)??[];
      group.push({handle:s.handle,center:g.center,radius:g.radius,start:g.startAngle,sweep:((g.endAngle-g.startAngle)%360+360)%360,
        centerPipe:s.centerPipe,...(s.rimPipe?{rimPipe:s.rimPipe}:{})});
      markers.set(s.frame,group);
    }
  }
  if(!water.size)return;
  const views=input.plan.views.map(v=>{
    const cold=v.refrigerant.handles.flatMap(h=>{
      const r=geom.get(h),p=r&&readDuctLine(r);
      if(!r||r.layer!==input.coldLayer||!p||!visiblePipeMeasure(r,ledger,input.sha))return [];
      const l=drainLine(h,v.frameHandle,r.ownerHandle!,p,tol);
      return l?[l]:[];
    });
    return traceDrainLinks(v.condensate.handles.flatMap(h=>water.has(h)?[water.get(h)!]:[]),cold,markers.get(v.frameHandle)??[],scale);
  });
  const widths=drainBreakWidths(views.flatMap(v=>v.samples),tol),joins=views.flatMap(v=>v.finish(widths));
  const ends=views.flatMap(v=>v.ends),adj=new Map([...water.keys()].map(h=>[h,[] as Step[]]));
  const connect=(a:string,b:string,rank:number)=>{adj.get(a)!.push({next:b,rank});adj.get(b)!.push({next:a,rank});};
  for(const view of views)for(const [a,b] of view.direct)connect(a,b,0);
  for(const r of measured){
    if(r.role!=="connected_arc"||!r.endPipes)continue;
    const a=water.get(r.endPipes[0]),b=water.get(r.endPipes[1]),arc=geom.get(r.handle);
    if(!a||!b||!arc||a.frame!==r.frame||b.frame!==r.frame||a.owner!==arc.ownerHandle||b.owner!==arc.ownerHandle||!visiblePipeMeasure(arc,ledger,input.sha))continue;
    adj.set(r.handle,[]);meters.set(r.handle,r.meters);connect(a.handle,r.handle,0);connect(r.handle,b.handle,0);
  }
  for(const j of joins)connect(j.first,j.second,j.kind==="symbol_rim"?1:2);
  const circles=new Set<string>(),landings=new Map<string,string[]>(),ambiguous=new Set<string>();
  const rootEnds=new Map<string,0|1>();
  for(const r of input.marks.rows){
    if(r.layer!==input.riserLayer||r.entityType!=="CIRCLE")continue;
    const native=visiblePipeMeasure(r,markLedger,input.sha),g=JSON.parse(r.geometryJson??"null");
    if(!native||!finitePipePoint(g?.center)||g.extrusion!==undefined||!(g.radius>tol)||Math.abs(2*Math.PI*g.radius*scale-Number(native))>0.00002)continue;
    const circle=r.handle!,c=g.center;
    if(circles.has(circle))return;
    circles.add(circle);
    const rim=ends.filter(e=>e.line.owner===r.ownerHandle&&Math.abs(c[2]-e.point[2])<=tol&&Math.abs(pipeDistance(c,e.point)-g.radius)<=tol);
    if(rim.length!==1){for(const e of rim)ambiguous.add(e.line.handle);continue;}
    const e=rim[0]!,x=e.point[0]-c[0],y=e.point[1]-c[1];
    if(Math.abs(x*e.dy-y*e.dx)>tol||x*e.dx+y*e.dy<=0){ambiguous.add(e.line.handle);continue;}
    if(JSON.parse(markLedger.get(r.entityId!)?.evidenceJson??"null")?.geometryJson===r.geometryJson)rootEnds.set(circle,e.point===e.line.a?0:1);
    const matches=landings.get(e.line.handle)??[];matches.push(circle);landings.set(e.line.handle,matches);
  }
  if(!circles.size)return;
  const networks:Network["networks"]=[],visited=new Set<string>(),assigned=new Set<string>(),rooted=new Set<string>();
  for(const first of water.keys()){
    if(visited.has(first))continue;
    const members=[first],roots:{pipe:string;circle:string}[]=[];
    visited.add(first);let conflict=false;
    for(let i=0;i<members.length;i++){
      const h=members[i]!;
      if(ambiguous.has(h))conflict=true;
      for(const circle of landings.get(h)??[])roots.push({pipe:h,circle});
      for(const {next} of adj.get(h)!)if(!visited.has(next)){members.push(next);visited.add(next);}
    }
    if(conflict||roots.length!==1)continue;
    const {pipe,circle}=roots[0]!;
    const traced=new Map<string,z.infer<typeof route>>([[pipe,{handle:pipe,basis:"continuous"}]]);
    for(const [rank,label] of basis.options.entries()){
      const queue=[...traced.keys()];
      for(let i=0;i<queue.length;i++){
        const parent=queue[i]!;
        for(const {next,rank:edge} of adj.get(parent)!)if(edge<=rank&&!traced.has(next)){
          traced.set(next,{handle:next,basis:label,parent});queue.push(next);
        }
      }
    }
    const length=members.reduce((sum,h)=>quantityAdd(sum,quantityDecimal(meters.get(h)!)),quantityDecimal("0"));
    const drain=input.drains.find(d=>d.circle===circle&&d.pipe===pipe);
    const rootEnd=rootEnds.get(circle);
    const lines=members.flatMap(h=>planLines.has(h)?[planLines.get(h)!]:[]);
    const plan=rootEnd!==undefined&&lines.length===members.length&&input.equipment?projectCadHvacDrainPlan({
      lines,scale,joins:joins.filter(j=>traced.has(j.first)||traced.has(j.second)),root:{route:pipe,end:rootEnd},
      loads:input.equipment.rows.flatMap(u=>u.contact&&traced.has(u.contact.route)?[{unit:u.equipment,route:u.contact.route,end:u.contact.end as 0|1}]:[])
    }):undefined;
    networks.push({circle,rimPipe:pipe,frame:water.get(pipe)!.frame,...(plan?{plan}:{}),meters:quantityFormat(length,9),routes:[...traced.values()],...(drain?{drain}:{})});
    rooted.add(circle);for(const h of traced.keys())assigned.add(h);
  }
  return cadHvacCondensateNetworkSchema.parse({kind:"cad-hvac-condensate-network.v1",geometrySnapshotId:input.geometry.snapshotId,
    ledgerSnapshotId:input.ledger.snapshotId,circleSnapshotId:input.marks.snapshotId,circleLedgerSnapshotId:input.markLedger.snapshotId,
    networks,joins,unassigned:measured.map(s=>s.handle).filter(h=>!assigned.has(h)),openCircles:[...circles].filter(h=>!rooted.has(h)),equipment:input.equipment});
}
