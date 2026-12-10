import {z} from "zod";
import {pipeDistance,pipePortIndex,type PipePoint,type PipePort} from "./cad_hvac_pipe_geometry.js";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";

type Line=[PipePoint,PipePoint];
export type CrossoverPipe={handle:string;line:Line;frame?:string};
export type CrossoverComponent={
  frame?:string;identifier?:string;label?:string;blocked:boolean;
  routes:{handle:string;value:string}[];
};
const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const meters=z.string().regex(/^\d+(?:\.\d{1,9})?$/u).max(30);
const gapSchema=z.strictObject({pipeA:handle,pipeB:handle,crossingPipe:handle,gapMm:z.number().positive().max(400)});
export const cadHvacPipeCrossingsSchema=z.strictObject({
  meters,groups:z.array(z.strictObject({
    frame:handle,identifier:z.string().min(1).max(120),label:handle,meters,
    routeHandles:z.array(handle).min(1).max(3000),breaks:z.array(gapSchema).min(1).max(200),
  })).min(1).max(160),
});
type Gap=z.infer<typeof gapSchema>;
type End=PipePort&{far:PipePoint;frame:string};
const sum=(values:{value:string}[])=>values.reduce((s,r)=>quantityAdd(s,quantityDecimal(r.value)),quantityDecimal("0"));

/** Infer continuity only for repeated, centered graphic breaks across a different, source-visible service. */
export function projectCadHvacPipeCrossings(input:{
  scale:number;routes:CrossoverPipe[];crossingPipes:CrossoverPipe[];components:CrossoverComponent[];ports:PipePort[];
}){
  const {scale,routes,crossingPipes,components,ports}=input;
  if(!(scale>0)||!Number.isFinite(scale)||!crossingPipes.length||routes.length>3000||crossingPipes.length>3000)return;
  const tolerance=0.00002/scale,maxGap=0.4/scale;
  const allPorts=pipePortIndex(ports);
  const ends:End[]=[];
  for(const pipe of routes)if(pipe.frame){
    for(const [i,point] of pipe.line.entries()){
      if(allPorts(point,tolerance).some(p=>p.handle!==pipe.handle&&pipeDistance(point,p.point)<=tolerance))continue;
      ends.push({point,far:pipe.line[1-i]!,handle:pipe.handle,frame:pipe.frame});
    }
  }
  const endByPoint=new Map(ends.map(end=>[end.point,end]));
  const nearby=pipePortIndex(ends);
  const waters=new Map<string,CrossoverPipe[]>();
  for(const pipe of crossingPipes)if(pipe.frame){
    if(!waters.has(pipe.frame))waters.set(pipe.frame,[]);
    waters.get(pipe.frame)!.push(pipe);
  }
  const candidates:{a:End;b:End;gap:Gap}[]=[];
  for(const a of ends){
    for(const other of nearby(a.point,maxGap)){
      const b=endByPoint.get(other.point)!;
      if(b.handle<=a.handle||a.frame!==b.frame)continue;
      const gap=pipeDistance(a.point,b.point);
      if(gap<=2*tolerance||gap>maxGap||Math.abs(a.point[2]-b.point[2])>tolerance)continue;
      const x=(b.point[0]-a.point[0])/gap,y=(b.point[1]-a.point[1])/gap;
      const along=(p:PipePoint)=>(p[0]-a.point[0])*x+(p[1]-a.point[1])*y;
      const across=(p:PipePoint)=>(p[1]-a.point[1])*x-(p[0]-a.point[0])*y;
      if(Math.abs(a.far[2]-a.point[2])>tolerance||Math.abs(b.far[2]-a.point[2])>tolerance||
        Math.abs(across(a.far))>tolerance||Math.abs(across(b.far))>tolerance||along(a.far)>=-tolerance||along(b.far)<=gap+tolerance)continue;
      const matches=(waters.get(a.frame)??[]).filter(({line:[p,q]})=>Math.abs(p[2]-a.point[2])<=tolerance&&Math.abs(q[2]-a.point[2])<=tolerance&&
        Math.abs(along(p)-gap/2)<=tolerance&&Math.abs(along(q)-gap/2)<=tolerance&&
        across(p)*across(q)<0&&Math.min(Math.abs(across(p)),Math.abs(across(q)))>tolerance);
      if(matches.length===1)candidates.push({a,b,gap:{pipeA:a.handle,pipeB:b.handle,crossingPipe:matches[0]!.handle,
        gapMm:Math.round(gap*scale*1e6)/1000}});
      if(candidates.length>200)return;
    }
  }
  const counts=new Map<End,number>();
  for(const {a,b} of candidates)for(const end of [a,b])counts.set(end,(counts.get(end)??0)+1);
  const unique=candidates.filter(c=>counts.get(c.a)===1&&counts.get(c.b)===1);
  const repeated=unique.filter(c=>unique.some(other=>other!==c&&other.gap.crossingPipe!==c.gap.crossingPipe&&
    Math.abs(other.gap.gapMm-c.gap.gapMm)<=tolerance*scale*1000&&pipeDistance(other.a.point,c.a.point)>maxGap));
  const owner=new Map(components.flatMap((c,i)=>c.routes.map(r=>[r.handle,i] as const)));
  const edges=new Map<number,{next:number;gap:Gap}[]>();
  for(const {gap} of repeated){
    const a=owner.get(gap.pipeA),b=owner.get(gap.pipeB);
    if(a===undefined||b===undefined||a===b)continue;
    for(const [from,to] of [[a,b],[b,a]] as const){
      if(!edges.has(from))edges.set(from,[]);
      edges.get(from)!.push({next:to,gap});
    }
  }
  const seen=new Set<number>(),groups:z.infer<typeof cadHvacPipeCrossingsSchema>["groups"]=[];
  let inferred=quantityDecimal("0");
  for(const first of edges.keys()){
    if(seen.has(first))continue;
    const ids=[first],gaps=new Set<Gap>();
    seen.add(first);
    for(let i=0;i<ids.length;i++)for(const {next,gap} of edges.get(ids[i]!)??[]){
      gaps.add(gap);
      if(!seen.has(next)){seen.add(next);ids.push(next);}
    }
    const joined=ids.map(i=>components[i]!),roots=joined.filter(c=>c.identifier&&c.label);
    if(roots.length!==1||joined.some(c=>c.blocked||!c.frame||c.frame!==roots[0]!.frame))continue;
    const root=roots[0]!,extras=joined.filter(c=>c!==root).flatMap(c=>c.routes);
    const amount=sum(extras);
    inferred=quantityAdd(inferred,amount);
    groups.push({frame:root.frame!,identifier:root.identifier!,label:root.label!,meters:quantityFormat(amount,9),
      routeHandles:extras.map(r=>r.handle).sort(),breaks:[...gaps]});
  }
  if(!groups.length||groups.length>160)return;
  return cadHvacPipeCrossingsSchema.parse({meters:quantityFormat(inferred,9),groups});
}
