import {z} from "zod";
import {readDuctLine} from "./cad_hvac_duct_surface.js";
import type {cadHvacRefrigerantSystemsSchema} from "./cad_hvac_refrigerant_systems.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {BranchSpan} from "./cad_hvac_branch_topology.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
export const cadHvacBranchCrossingSchema=z.strictObject({frame:handle,from:handle,outlet:z.union([z.literal(1),z.literal(2)]),
  to:handle,outletPipe:handle,inletPipe:handle,crossingPipe:handle,gapMm:z.number().finite().positive(),systemLabel:handle});
export type BranchCrossing=z.infer<typeof cadHvacBranchCrossingSchema>;
type Run={frame:string;from:string;port:0|1|2;stop:string;stopHandles:string[];spans:BranchSpan[]};
type Edge={frame:string;from:string;outlet:1|2;to:string};
type Row=Record<string,string>;
type SourceNetwork=z.infer<typeof cadHvacRefrigerantSystemsSchema>;
type Group=NonNullable<SourceNetwork["crossings"]>["groups"][number];
type Network={systems:{routeHandles:string[];anchor:{label:string}}[];crossings?:{groups:Pick<Group,"frame"|"label"|"routeHandles"|"breaks">[]}};

function freeEnd(run:Run,geometry:{get(h:string):Row|undefined},scale:number){
  const end=run.spans.at(-1);
  if(run.stop!=="open_end"||!end||run.stopHandles.length!==1||run.stopHandles[0]!==end.route)return;
  const row=geometry.get(end.route),line=row&&readDuctLine(row);
  if(!row||!line)return;
  const meters=pipeDistance(...line)*scale,tol=0.00002;
  if(meters<=2*tol||Math.abs(end.toMeters-end.fromMeters)<=tol||Math.abs(line[0][2]-line[1][2])*scale>tol)return;
  if(Math.abs(end.toMeters)<=tol&&end.fromMeters>end.toMeters)return {p:line[0],back:line[1],row};
  if(Math.abs(end.toMeters-meters)<=tol&&end.fromMeters<end.toMeters)return {p:line[1],back:line[0],row};
}
const dot=(p:PipePoint,q:PipePoint,a:PipePoint)=>(q[0]-p[0])*(a[0]-p[0])+(q[1]-p[1])*(a[1]-p[1]);
/** Join two previously measured runs only when the witnessed crossing lies at their actual open ends. */
export function projectCadHvacBranchCrossings(network:Network,runs:Run[],existing:Edge[],geometry:{get(h:string):Row|undefined},scale:number){
  if(!(scale>0)||!Number.isFinite(scale)||!network.crossings)return [];
  const candidates:BranchCrossing[]=[],byRoute=new Map<string,Run[]>(),bySystem=new Map<string,string|null>();
  function register(h:string,label:string){
    if(!bySystem.has(h))bySystem.set(h,label);
    else if(bySystem.get(h)!==label)bySystem.set(h,null);
  }
  for(const s of network.systems)for(const h of s.routeHandles)register(h,s.anchor.label);
  for(const g of network.crossings.groups)for(const h of g.routeHandles)register(h,g.label);
  for(const r of runs){
    const h=r.spans.at(-1)?.route;if(!h)continue;
    const list=byRoute.get(h)??[];list.push(r);byRoute.set(h,list);
  }
  for(const g of network.crossings.groups)for(const b of g.breaks){
    if(bySystem.get(b.pipeA)!==g.label||bySystem.get(b.pipeB)!==g.label)continue;
    const first=byRoute.get(b.pipeA),second=byRoute.get(b.pipeB);
    if(first?.length!==1||second?.length!==1)continue;
    const a=first[0]!,c=second[0]!,out=a.port===0?c:a,into=a.port===0?a:c;
    if(out.port===0||into.port!==0||out.from===into.from||out.frame!==g.frame||into.frame!==g.frame)continue;
    const e=freeEnd(out,geometry,scale),f=freeEnd(into,geometry,scale),wet=geometry.get(b.crossingPipe);
    const water=wet&&readDuctLine(wet);
    if(!e||!f||!water||!e.row.ownerHandle||e.row.ownerHandle!==f.row.ownerHandle||wet?.ownerHandle!==e.row.ownerHandle)continue;
    const tol=0.00002/scale,gap=pipeDistance(e.p,f.p),across=pipeDistance(...water);
    if(across<=2*tol||gap<=tol||Math.abs(e.p[2]-f.p[2])>tol||water.some(p=>Math.abs(p[2]-e.p[2])>tol)||
      Math.abs(gap*scale*1000-b.gapMm)>0.02||dot(e.p,e.back,f.p)>=0||dot(f.p,f.back,e.p)>=0)continue;
    const ux=(f.p[0]-e.p[0])/gap,uy=(f.p[1]-e.p[1])/gap,wx=(water[1][0]-water[0][0])/across,wy=(water[1][1]-water[0][1])/across;
    const x=(f.p[0]+e.p[0])/2-water[0][0],y=(f.p[1]+e.p[1])/2-water[0][1],station=x*wx+y*wy;
    if(Math.abs(ux*wy-uy*wx)<0.001||Math.abs(x*wy-y*wx)>tol||station<=tol||station>=across-tol||
      [e,f].some(v=>Math.abs((v.back[0]-v.p[0])*uy-(v.back[1]-v.p[1])*ux)>tol))continue;
    candidates.push({frame:g.frame,from:out.from,outlet:out.port,to:into.from,outletPipe:e.row.handle!,inletPipe:f.row.handle!,
      crossingPipe:b.crossingPipe,gapMm:b.gapMm,systemLabel:g.label});
  }
  const edges=[...existing,...candidates];
  const unique=candidates.filter(c=>edges.filter(e=>e.frame===c.frame&&e.from===c.from&&e.outlet===c.outlet).length===1&&
    edges.filter(e=>e.frame===c.frame&&e.to===c.to).length===1);
  const children=new Map<string,string[]>();
  for(const e of [...existing,...unique]){
    const key=e.frame+"/"+e.from,list=children.get(key)??[];list.push(e.to);children.set(key,list);
  }
  return unique.filter(c=>{
    const seen=new Set<string>(),stack=[c.to];
    while(stack.length){
      const h=stack.pop()!;
      if(h===c.from)return false;
      if(seen.has(h))continue;
      seen.add(h);stack.push(...(children.get(c.frame+"/"+h)??[]));
    }
    return true;
  });
}
