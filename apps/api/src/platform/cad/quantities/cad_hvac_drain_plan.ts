import {z} from "zod";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import {drainLine,type DrainLine,type DrainLink} from "./cad_hvac_condensate_links.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const index=z.number().int().nonnegative(),end=z.union([z.literal(0),z.literal(1)]),meters=z.number().nonnegative();
const endpoint=z.strictObject({route:handle,end});
const span=z.strictObject({route:handle,joinTo:handle.optional(),parent:index,nearMeters:meters,farMeters:meters});
export const cadHvacDrainPlanSchema=z.strictObject({
  rootEnd:end,sections:z.array(span).min(1).max(12000),
  loads:z.array(z.strictObject({node:index,unit:handle})).max(3000),
  openEnds:z.array(endpoint.extend({node:index})).max(3000),
  overlaps:z.array(z.strictObject({first:handle,second:handle,route:handle,fromMeters:meters,toMeters:meters})).max(6000)
});
export type CadHvacDrainPlan=z.infer<typeof cadHvacDrainPlanSchema>;
type Tip=0|1;
type End={route:string;end:Tip};
type Node={point:PipePoint;tips:End[]};
type Atom={route:string;joinTo?:string;u:number;v:number;from:number;to:number};
type Input={lines:DrainLine[];joins:DrainLink[];root:End;loads:{unit:string;route:string;end:Tip}[];scale:number};

function station(line:DrainLine,p:PipePoint,tol:number){
  const x=p[0]-line.a[0],y=p[1]-line.a[1],along=x*line.ux+y*line.uy;
  if(Math.abs(p[2]-line.a[2])>tol||Math.abs(x*line.uy-y*line.ux)>tol||along< -tol||along>line.length+tol)return;
  return Math.min(line.length,Math.max(0,along));
}
function collinear(a:DrainLine,b:DrainLine,tol:number){
  const normal=(p:PipePoint)=>Math.abs((p[0]-a.a[0])*a.uy-(p[1]-a.a[1])*a.ux);
  return normal(b.a)<=tol&&normal(b.b)<=tol&&Math.abs(a.ux*b.uy-a.uy*b.ux)*Math.min(a.length,b.length)<=tol;
}

/** A node is an original pipe endpoint. A crossing of two interiors alone does not create a junction. */
export function projectCadHvacDrainPlan({lines,joins,root,loads,scale}:Input):CadHvacDrainPlan|undefined{
  if(!lines.length||!(scale>0)||!Number.isFinite(scale))return;
  const tol=.00002/scale,asMeters=(v:number)=>Number((v*scale).toFixed(9)),points=(l:DrainLine)=>[l.a,l.b] as const;
  const master=lines[0]!,byHandle=new Map(lines.map(l=>[l.handle,l]));
  if(byHandle.size!==lines.length||lines.some(l=>l.frame!==master.frame||l.owner!==master.owner))return;
  const nodes:Node[]=[],ends=new Map<string,[number,number]>();
  for(const l of lines){
    const pair:[number,number]=[-1,-1];
    for(const end of [0,1] as const){
      const point=points(l)[end],hits=nodes.flatMap((node,i)=>pipeDistance(node.point,point)<=tol?[i]:[]);
      if(hits.length>1)return;
      const i=hits[0]??nodes.length;
      if(!nodes[i])nodes.push({point,tips:[]});
      const n=nodes[i]!;
      if(n.tips.some(t=>pipeDistance(point,points(byHandle.get(t.route)!)[t.end])>tol))return;
      n.tips.push({route:l.handle,end});pair[end]=i;
    }
    if(pair[0]===pair[1])return;
    ends.set(l.handle,pair);
  }
  const rootNode=ends.get(root.route)?.[root.end];if(rootNode===undefined)return;
  const atoms=new Map<string,Atom>(),overlaps:CadHvacDrainPlan["overlaps"]=[];
  const partition=(line:DrainLine,n0:number,n1:number,other?:string)=>{
    const cuts=[{i:n0,d:0},{i:n1,d:line.length}];
    for(const [i,n] of nodes.entries()){
      if(i===n0||i===n1)continue;
      const d=station(line,n.point,tol);if(d===undefined)continue;
      // An inferred gap can only share intermediate stations with original pipe drawn on the same axis.
      if(other&&!n.tips.some(t=>collinear(line,byHandle.get(t.route)!,tol)))continue;
      cuts.push({i,d});
    }
    cuts.sort((a,b)=>a.d-b.d);
    for(let j=1;j<cuts.length;j++){
      const a=cuts[j-1]!,b=cuts[j]!;
      if(b.d-a.d<=tol)return false;
      const key=Math.min(a.i,b.i)+"/"+Math.max(a.i,b.i),existing=atoms.get(key);
      if(existing){
        if(!other||existing.joinTo||!collinear(line,byHandle.get(existing.route)!,tol))return false;
        overlaps.push({first:line.handle,second:other,route:existing.route,fromMeters:asMeters(a.d),toMeters:asMeters(b.d)});
      }else atoms.set(key,{route:line.handle,...(other?{joinTo:other}:{}),u:a.i,v:b.i,from:asMeters(a.d),to:asMeters(b.d)});
    }
    return true;
  };
  for(const l of lines){
    const [a,b]=ends.get(l.handle)!;
    if(!partition(l,a,b))return;
  }
  for(const j of joins){
    const a=byHandle.get(j.first),b=byHandle.get(j.second);if(!a||!b)return;
    const matched:Array<[Tip,Tip]>=[];
    for(const i of [0,1] as const)for(const k of [0,1] as const){
      if(Math.abs(pipeDistance(points(a)[i],points(b)[k])*scale*1000-j.gapMm)<=.02)matched.push([i,k]);
    }
    if(matched.length!==1)return;
    const [i,k]=matched[0]!,gap=drainLine(a.handle,a.frame,a.owner,[points(a)[i],points(b)[k]],tol);
    if(!gap||!partition(gap,ends.get(a.handle)![i],ends.get(b.handle)![k],b.handle))return;
  }
  const adj:Array<Atom[]>=nodes.map(()=>[]);
  for(const e of atoms.values()){adj[e.u]!.push(e);adj[e.v]!.push(e);}
  if(atoms.size!==nodes.length-1||!adj[rootNode]!.length)return;
  const ids=new Map([[rootNode,0]]),queue=[rootNode],sections:CadHvacDrainPlan["sections"]=[];
  for(let parent=0;parent<queue.length;parent++){
    const src=queue[parent]!;
    for(const e of adj[src]!){
      const forward=e.u===src,next=forward?e.v:e.u;if(ids.has(next))continue;
      ids.set(next,queue.length);queue.push(next);
      sections.push({route:e.route,...(e.joinTo?{joinTo:e.joinTo}:{}),parent,nearMeters:forward?e.from:e.to,farMeters:forward?e.to:e.from});
    }
  }
  if(queue.length!==nodes.length)return;
  const attachments:CadHvacDrainPlan["loads"]=[],usedUnits=new Set<string>(),usedNodes=new Set<number>();
  for(const load of loads){
    const original=ends.get(load.route)?.[load.end],node=original!==undefined?ids.get(original):undefined;
    if(node===undefined||usedUnits.has(load.unit))return;
    attachments.push({node,unit:load.unit});usedUnits.add(load.unit);usedNodes.add(node);
  }
  const openEnds:CadHvacDrainPlan["openEnds"]=[];
  for(const [i,edges] of adj.entries()){
    const node=ids.get(i)!;
    if(node===0||edges.length!==1||usedNodes.has(node))continue;
    const which=nodes[i]!.tips.find(e=>e.route===edges[0]!.route)??nodes[i]!.tips[0]!;
    openEnds.push({node,route:which.route,end:which.end});
  }
  return cadHvacDrainPlanSchema.parse({rootEnd:root.end,sections,loads:attachments,openEnds,overlaps});
}
