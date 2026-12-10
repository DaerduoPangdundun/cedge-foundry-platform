import {z} from "zod";
import type {BranchFitting,BranchLeg,BranchRoute,BranchTerminal,FittingOverlap,traceCadHvacBranchFrame} from "./cad_hvac_branch_topology.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {cadHvacRefrigerantSystemsSchema} from "./cad_hvac_refrigerant_systems.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantitySubtract} from "./quantity_decimal.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const arm=z.strictObject({pipe:handle,referencePipe:handle,equipment:handle,referenceEquipment:handle,shorteningMm:z.number().positive()});
const reference=z.strictObject({frame:handle,from:handle,to:handle,outletPipe:handle,inletPipe:handle,arms:z.array(arm).min(2).max(300)});
export const cadHvacRepeatedPlanConnectionSchema=z.strictObject({frame:handle,from:handle,outlet:z.union([z.literal(1),z.literal(2)]),to:handle,
  outletPipe:handle,inletPipe:handle,systemLabel:handle,gapMm:z.number().positive(),routeHandles:z.array(handle).min(1).max(400),
  references:z.array(reference).min(2).max(160)});
export type CadHvacRepeatedPlanConnection=z.infer<typeof cadHvacRepeatedPlanConnectionSchema>;
type Network=z.infer<typeof cadHvacRefrigerantSystemsSchema>;
type Edge={frame:string;from:string;outlet:1|2;to:string};
type PortRun=ReturnType<typeof traceCadHvacBranchFrame>["portRuns"][number];
export type RepeatedPlanFrame={frame:string;owner:string;routes:Map<string,BranchRoute>;fittings:Map<string,BranchFitting>;
  units:Map<string,BranchTerminal>;legs:BranchLeg[];overlaps:FittingOverlap[];runs:PortRun[];marks:PipePoint[]};
type LegEnd={at:PipePoint;tip:PipePoint;length:number;pipe:string;fitting:BranchFitting};
type Elbow={frame:RepeatedPlanFrame;out:LegEnd;into:LegEnd;outlet:1|2;u:PipePoint;v:PipePoint;gap:number};
type TerminalSide={fitting:string;leg:BranchLeg;unit:BranchTerminal};
type BranchTree={fits:Map<string,BranchFitting>;leaves:Map<string,TerminalSide>;pipes:Set<string>;joins:Map<string,string>};

const diff=(a:PipePoint,b:PipePoint):PipePoint=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:PipePoint,b:PipePoint)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=(p:PipePoint,l:number):PipePoint=>[p[0]/l,p[1]/l,0];
function local(e:Elbow,p:PipePoint,origin=e.out.at):PipePoint{
  const d=diff(p,origin);return [dot(d,e.u),dot(d,e.v),d[2]];
}
function legEnd(f:RepeatedPlanFrame,body:string,port:number,h:string,tol:number):LegEnd|undefined{
  const fitting=f.fittings.get(body),line=f.routes.get(h)?.line,at=fitting?.ports[port];
  if(!line||!fitting||!at||Math.abs(line[0][2]-line[1][2])>tol)return;
  const near=line.map(p=>pipeDistance(p,at)<=tol),length=pipeDistance(...line);
  if(near[0]===near[1]||length<=2*tol)return;
  return {at,tip:near[0]?line[1]:line[0],length,pipe:h,fitting};
}
function elbow(f:RepeatedPlanFrame,from:string,port:1|2,to:string,a:string,b:string,tol:number):Elbow|undefined{
  const out=legEnd(f,from,port,a,tol),into=legEnd(f,to,0,b,tol);
  if(!out||!into||a===b||from===to||Math.abs(out.at[2]-into.at[2])>tol)return;
  const u=unit(diff(out.tip,out.at),out.length),v=unit(diff(into.at,into.tip),into.length);
  if(Math.abs(dot(u,v))*Math.min(out.length,into.length)>tol)return;
  const delta=diff(into.tip,out.tip),gap=dot(delta,u);
  if(Math.abs(dot(delta,v))>tol||gap< -tol)return;
  return {frame:f,outlet:port,out,into,u,v,gap};
}
function tree(f:RepeatedPlanFrame,root:string):BranchTree|undefined{
  const fits=new Map<string,BranchFitting>(),leaves=new Map<string,TerminalSide>(),joins=new Map<string,string>(),pipes=new Set<string>();
  const visited=new Set<string>(),labels=new Set<string>();
  function visit(id:string,path:string):boolean{
    const fit=f.fittings.get(id);
    if(!fit||visited.has(id)||fits.size>=150)return false;
    visited.add(id);fits.set(path,fit);
    for(const port of [1,2] as const){
      const key=path+port,legs=f.legs.filter(l=>l.from===id&&l.outlet===port);
      const links=f.overlaps.filter(l=>l.from===id&&l.outlet===port);
      if(legs.length+links.length!==1)return false;
      const l=legs[0],link=links[0];
      if(link){pipes.add(link.route);joins.set(key,"body");if(!visit(link.to,key))return false;continue;}
      if(!l)return false;
      for(const span of l.spans)pipes.add(span.route);
      joins.set(key,[l.target,l.spans.length,l.marks.length].join("/"));
      if(l.target==="fitting"){if(!visit(l.to,key))return false;continue;}
      const t=f.units.get(l.to);
      if(!t||visited.has(t.equipment)||labels.has(t.label)||labels.size>=300||l.spans.at(-1)?.route!==t.route)return false;
      visited.add(t.equipment);labels.add(t.label);leaves.set(key,{fitting:id,leg:l,unit:t});
    }
    return true;
  }
  return visit(root,"")?{fits,leaves,joins,pipes}:undefined;
}
function unoccupied(e:Elbow,tol:number){
  const {out,into,frame}=e;
  // The gap has to lie inside one unoccupied port spacing and outside every other pipe.
  if(e.gap>=Math.min(out.length,into.length,pipeDistance(out.fitting.ports[1],out.fitting.ports[2])/2,pipeDistance(into.fitting.ports[1],into.fitting.ports[2])/2))return false;
  const inGap=(p:PipePoint)=>{const [x,y,z]=local(e,p,out.tip);return Math.abs(y)<=tol&&Math.abs(z)<=tol&&x>=-tol&&x<=e.gap+tol;};
  if(frame.marks.some(inGap)||[...frame.fittings.values()].some(f=>f.ports.some(inGap)))return false;
  for(const r of frame.routes.values()){
    if(r.handle===out.pipe||r.handle===into.pipe)continue;
    const [a,b]=r.line;
    if(Math.abs(a[2]-out.tip[2])>tol||Math.abs(b[2]-out.tip[2])>tol)continue;
    const [ax,ay]=local(e,a,out.tip),[bx,by]=local(e,b,out.tip);
    if(Math.min(ay,by)>tol||Math.max(ay,by)<-tol||Math.min(ax,bx)>e.gap+tol||Math.max(ax,bx)<-tol)continue;
    if(Math.abs(by-ay)<=tol||inGap(a)||inGap(b))return false;
    const x=ax-ay*(bx-ax)/(by-ay);if(x>=-tol&&x<=e.gap+tol)return false;
  }
  return true;
}
function findReference(e:Elbow,base:BranchTree,r:Elbow,drawn:BranchTree,tol:number,scale:number):z.infer<typeof reference>|undefined{
  if(r.outlet!==e.outlet||Math.abs(e.out.length-r.out.length)>tol||pipeDistance(r.out.tip,r.into.tip)>tol||
    base.fits.size!==drawn.fits.size||base.leaves.size!==drawn.leaves.size||
    [...base.joins].some(([k,shape])=>drawn.joins.get(k)!==shape))return;
  if(e.out.fitting.ports.some((p,i)=>pipeDistance(local(e,p),local(r,r.out.fitting.ports[i]!))>tol))return;
  for(const [k,fit] of base.fits){
    const copy=drawn.fits.get(k);
    if(!copy||fit.ports.some((p,i)=>pipeDistance(local(e,p,e.into.at),local(r,copy.ports[i]!,r.into.at))>tol))return;
  }
  const arms:z.infer<typeof arm>[]=[],claimed=new Set<string>();
  for(const [k,b] of base.leaves){
    const s=drawn.leaves.get(k);
    if(!s||s.unit.kw!==b.unit.kw)return;
    const h=b.leg.spans[0]?.route,ref=s.leg.spans[0]?.route;
    if(!h||!ref)continue;
    const a=legEnd(e.frame,b.fitting,b.leg.outlet,h,tol),other=legEnd(r.frame,s.fitting,s.leg.outlet,ref,tol);
    if(!a||!other||claimed.has(b.fitting)||Math.abs(a.length*scale-b.leg.spans[0]!.meters)>.00002||
      Math.abs(other.length*scale-s.leg.spans[0]!.meters)>.00002)continue;
    const p=local(e,a.at),q=local(e,a.tip),m=local(r,other.at),n=local(r,other.tip);
    const shortening=other.length-a.length;
    if(Math.abs(p[1]-q[1])<=tol&&Math.abs(m[1]-n[1])<=tol&&Math.abs(q[0]-n[0])<=tol&&
      Math.abs(p[0]-m[0]-e.gap)<=tol&&Math.abs(shortening-e.gap)<=tol){
      claimed.add(b.fitting);arms.push({pipe:h,referencePipe:ref,equipment:b.unit.equipment,referenceEquipment:s.unit.equipment,shorteningMm:Number((shortening*scale*1000).toFixed(6))});
    }
  }
  if(arms.length>=2)return {frame:r.frame.frame,from:r.out.fitting.handle,to:r.into.fitting.handle,outletPipe:r.out.pipe,inletPipe:r.into.pipe,arms};
}
/** Infer a displaced elbow only when separate, complete plan details explain the gap on two independent terminal arms. */
export function projectCadHvacRepeatedPlanConnections(frames:RepeatedPlanFrame[],network:Network,occupied:Edge[],scale:number):CadHvacRepeatedPlanConnection[]{
  if(!Number.isFinite(scale)||scale<=0||!network.unassigned.unanchoredGroups?.length)return [];
  const tol=.00002/scale,controls:Elbow[]=[],hits:CadHvacRepeatedPlanConnection[]=[];
  for(const f of frames)for(const l of f.legs){
    if(l.target!=="fitting"||l.spans.length!==2||l.marks.length)continue;
    const r=elbow(f,l.from,l.outlet,l.to,l.spans[0]!.route,l.spans[1]!.route,tol);
    if(r&&pipeDistance(r.out.tip,r.into.tip)<=tol)controls.push(r);
  }
  const open=(r:PortRun)=>r.spans.length===1&&!r.marks.length&&r.stop==="open_end"&&r.stopHandles.length===1&&r.stopHandles[0]===r.spans[0]!.route;
  const trees=new Map<string,BranchTree|undefined>();
  function subtree(f:RepeatedPlanFrame,h:string){const k=f.frame+"/"+h;if(!trees.has(k))trees.set(k,tree(f,h));return trees.get(k);}
  for(const f of frames){
    if(!f.owner)continue;
    const runs=f.runs.filter(open);
    for(const inlet of runs.filter(r=>r.port===0)){
      const into=inlet.spans[0]!.route,groups=network.unassigned.unanchoredGroups.filter(g=>g.includes(into)),base=subtree(f,inlet.from);
      if(groups.length!==1||!base||base.leaves.size<2||!base.pipes.size)continue;
      const members=new Set([into,...base.pipes]);
      if(groups[0]!.length!==members.size||!groups[0]!.every(h=>members.has(h)&&network.unassigned.routeHandles.includes(h)))continue;
      for(const out of runs){
        if(!out.port||occupied.some(l=>l.frame===f.frame&&((l.from===out.from&&l.outlet===out.port)||l.to===inlet.from)))continue;
        const from=out.spans[0]!.route,source=network.systems.filter(s=>s.frame===f.frame&&s.routeHandles.includes(from));
        if(source.length!==1||members.has(from))continue;
        const e=elbow(f,out.from,out.port,inlet.from,from,into,tol);
        if(!e||e.gap<=tol||!unoccupied(e,tol)||Math.abs(out.spans[0]!.meters-scale*e.out.length)>.00002||Math.abs(inlet.spans[0]!.meters-scale*e.into.length)>.00002)continue;
        const refs=controls.flatMap(r=>{
          if(r.frame.frame===f.frame||r.frame.owner!==f.owner||r.outlet!==out.port||Math.abs(e.out.length-r.out.length)>tol)return [];
          const drawn=subtree(r.frame,r.into.fitting.handle),ref=drawn&&findReference(e,base,r,drawn,tol,scale);
          return ref?[ref]:[];
        });
        if(refs.length<2||new Set(refs.map(r=>r.frame)).size!==refs.length)continue;
        hits.push({frame:f.frame,from:out.from,outlet:out.port,to:inlet.from,outletPipe:from,inletPipe:into,systemLabel:source[0]!.anchor.label,
          gapMm:Number((e.gap*scale*1000).toFixed(6)),routeHandles:[...members].sort(),references:refs});
      }
    }
  }
  return hits.filter(h=>hits.every(other=>h===other||(h.from!==other.from||h.outlet!==other.outlet)&&other.to!==h.to&&!h.routeHandles.some(r=>other.routeHandles.includes(r))));
}
export function assignCadHvacRepeatedPlanRoutes(network:Network,links:CadHvacRepeatedPlanConnection[]):Network{
  if(!links.length||network.repeatedPlans)return network;
  const available=new Set(network.unassigned.routeHandles),segments=new Map(network.segments.map(s=>[s.handle,s]));
  const groups:NonNullable<Network["repeatedPlans"]>["groups"]=[];
  let total=quantityDecimal("0");
  for(const c of links){
    const group=network.unassigned.unanchoredGroups?.find(g=>g.includes(c.inletPipe));
    if(!group||group.length!==c.routeHandles.length||new Set(c.routeHandles).size!==group.length||
      !network.systems.some(s=>s.frame===c.frame&&s.anchor.label===c.systemLabel&&s.routeHandles.includes(c.outletPipe)))return network;
    let amount=quantityDecimal("0");
    for(const h of c.routeHandles){
      const segment=segments.get(h);
      if(!group.includes(h)||!available.delete(h)||segment?.frame!==c.frame)return network;
      amount=quantityAdd(amount,quantityDecimal(segment.meters));
    }
    groups.push({frame:c.frame,label:c.systemLabel,outletPipe:c.outletPipe,routeHandles:c.routeHandles,meters:quantityFormat(amount,9)});
    total=quantityAdd(total,amount);
  }
  const left=quantitySubtract(quantityDecimal(network.unassigned.meters),total);
  if(left.n<0n)return network;
  const unanchoredGroups=network.unassigned.unanchoredGroups!.filter(g=>g.every(h=>available.has(h)));
  return {...network,repeatedPlans:{meters:quantityFormat(total,9),groups},unassigned:{meters:quantityFormat(left,9),routeHandles:[...available],
    ...(unanchoredGroups.length?{unanchoredGroups}:{})}};
}
export function repeatedPlanHandles(c:CadHvacRepeatedPlanConnection){
  return [c.outletPipe,c.inletPipe,c.from,c.to,...c.references.flatMap(r=>[r.frame,r.outletPipe,r.inletPipe,...r.arms.flatMap(a=>[a.pipe,a.referencePipe])])];
}
export function repeatedPlanText(c:CadHvacRepeatedPlanConnection){
  return `${c.outletPipe} 与 ${c.inletPipe} 的直角管端相距 ${c.gapMm} mm。`+
    `对照 ${c.references.map(r=>r.frame+"（"+r.outletPipe+" / "+r.inletPipe+"）").join("、")} 的连续接管，机旁支管长度差与端部位移吻合。`;
}
