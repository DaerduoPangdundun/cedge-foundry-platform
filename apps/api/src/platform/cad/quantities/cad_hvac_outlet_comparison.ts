import {z} from "zod";
import {bendTouchesSpan,touchesSpan,type BranchFitting,type BranchRoute,type BranchLeg} from "./cad_hvac_branch_topology.js";
import {cadHvacFittingCircuit} from "./cad_hvac_fitting_circuit.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const fourPipes=z.tuple([handle,handle,handle,handle]);
export const cadHvacOutletComparisonSchema=z.strictObject({
  systemLabel:handle,commonBodyMeters:z.number().positive(),neighbours:fourPipes,
  firstFitting:handle,fittings:z.number().int().positive(),units:z.number().int().positive(),capacityKw:z.number().positive(),
  reference:z.strictObject({frame:handle,from:handle,to:handle,route:handle,systemLabel:handle,
    exposedMeters:z.number().positive(),bodyLines:z.tuple([handle,handle]),neighbours:fourPipes}),
});
type Proof=z.infer<typeof cadHvacOutletComparisonSchema>;
type Edge={frame:string;from:string;to:string;outlet:1|2};
type Frame={frame:string;owner:string;routes:Map<string,BranchRoute>;fittings:Map<string,BranchFitting>;legs:BranchLeg[]};
type System={frame:string;anchor:{label:string};routeHandles:string[];fittingHandles:string[]};
type Unit={frame:string|null;equipment:string;capacityLabel?:string|null;capacityKw?:number|null};
type Mark={handle:string;center:PipePoint;radius:number;owner?:string};
type Input={frames:Frame[];systems:System[];units:Unit[];edges:Edge[];entries:{frame:string;label:string;first:string}[];
  claimed:Set<string>;strokes:Map<string,{owner:string;body:string}>;marks:Mark[];openTees:Set<string>;scale:number};
type Pair={frame:Frame;from:BranchFitting;to:BranchFitting;route:BranchRoute;system:System;gap:number;shape:number[];
  bodyLines:[string,string];neighbours:[string,string,string,string]};
const rounded=(n:number)=>Number(n.toFixed(9));

function pairGeometry(frame:Frame,pipe:BranchRoute,from:BranchFitting,to:BranchFitting,system:System,input:Input,tol:number):Pair|undefined{
  const [first,origin,side]=from.ports,[inlet,outlet]=to.ports;
  const axis=pipeDistance(first,origin);
  if(axis<=tol)return;
  const x=(origin[0]-first[0])/axis,y=(origin[1]-first[1])/axis;
  const sideOffset=(side[1]-origin[1])*x-(side[0]-origin[0])*y,hand=Math.sign(sideOffset);
  const local=(p:PipePoint,o:PipePoint):[number,number]=>[(p[0]-o[0])*x+(p[1]-o[1])*y,((p[1]-o[1])*x-(p[0]-o[0])*y)*hand];
  const points=[...from.ports,from.mateStart,...to.ports,to.mateStart];
  if(Math.abs(sideOffset)<=tol||points.some(p=>Math.abs(p[2]-origin[2])>tol))return;
  const [gap,lateral]=local(inlet,origin),[end,drift]=local(outlet,origin);
  if(Math.abs(lateral)>tol||Math.abs(drift)>tol||end<=tol||gap<=-axis+tol||gap>=end-tol||Math.abs(gap)<=tol||
    local(to.ports[2],outlet)[1]!>=-tol)return;
  const a=input.strokes.get(from.handle),b=input.strokes.get(to.handle);
  if(!a||!b||a.owner!==frame.owner||b.owner!==frame.owner)return;
  const pipes=[...frame.routes.values()];
  const boundary:[PipePoint,0|1,1|-1][]=[[first,0,-1],[side,1,1],[outlet,1,1],[to.ports[2],1,-1]];
  const neighbours:string[]=[];
  for(const [port,dimension,sign] of boundary){
    const atPort=pipes.filter(r=>r!==pipe&&touchesSpan(r.line,[port,port],tol));
    if(atPort.length!==1)return;
    const r=atPort[0]!,ends=r.line.filter(p=>pipeDistance(p,port)>tol);
    if(ends.length!==1||r.system!==system.anchor.label||!system.routeHandles.includes(r.handle)||Math.abs(ends[0]![2]-port[2])>tol)return;
    const v=local(ends[0]!,port);
    if(sign*v[dimension]!<=tol||Math.abs(v[1-dimension]!)>tol)return;
    neighbours.push(r.handle);
  }
  const allowed=new Set([...neighbours,pipe.handle]),body:[PipePoint,PipePoint]=[first,outlet];
  if(allowed.size!==5||pipes.some(r=>!allowed.has(r.handle)&&touchesSpan(r.line,body,tol))||
    [...frame.fittings.values()].some(f=>f!==from&&f!==to&&(touchesSpan([f.ports[0],f.ports[1]],body,tol)||touchesSpan([f.mateStart,f.ports[2]],body,tol)))||
    input.marks.some(m=>m.owner===frame.owner&&bendTouchesSpan(m,body,tol)))return;
  if(gap<0&&pipes.some(r=>touchesSpan(r.line,[inlet,inlet],tol)))return;
  const shape=[from,to].flatMap(f=>[f.ports[0],f.ports[2],f.mateStart].flatMap(p=>local(p,f.ports[1])));
  return {frame,from,to,route:pipe,system,gap:gap,shape,bodyLines:[a.body,b.body],neighbours:neighbours as Pair["neighbours"]};
}

function sourcePairs(input:Input,tol:number){
  const pairs:Pair[]=[];
  for(const frame of input.frames){
    if(frame.routes.size>400||frame.fittings.size>150)continue;
    const systems=input.systems.filter(s=>s.frame===frame.frame);
    const ports=[...frame.fittings.values()].flatMap(f=>f.ports.map((p,index)=>({f,p,index})));
    for(const route of frame.routes.values()){
      const [a,b]=route.line.map(p=>ports.filter(port=>pipeDistance(p,port.p)<=tol));
      if(a?.length!==1||b?.length!==1||a[0]!.index!==1||b[0]!.index!==1||a[0]!.f===b[0]!.f)continue;
      const first=a[0]!.f,second=b[0]!.f;
      const system=systems.find(s=>s.anchor.label===route.system&&s.routeHandles.includes(route.handle)&&[first,second].every(f=>f.system===s.anchor.label&&s.fittingHandles.includes(f.handle)));
      if(!system)continue;
      for(const [from,to] of [[first,second],[second,first]] as const){
        const pair=pairGeometry(frame,route,from,to,system,input,tol);
        if(pair)pairs.push(pair);
      }
    }
  }
  return pairs;
}

function closedCircuit(pair:Pair,input:Input){
  if(input.openTees.has(pair.frame.frame))return;
  const edges=input.edges.filter(e=>e.frame===pair.frame.frame);
  return cadHvacFittingCircuit(pair.frame,pair.system.anchor.label,input,[...edges,{from:pair.from.handle,outlet:1,to:pair.to.handle}]);
}

export function projectCadHvacOutletComparisons(input:Input){
  const result:{frame:string;from:string;to:string;outlet:1;route:string;meters:number;bodyLines:[string,string];outletComparison:Proof}[]=[];
  if(!Number.isFinite(input.scale)||input.scale<=0)return result;
  const tol=.00002/input.scale,pairs=sourcePairs(input,tol);
  const references=pairs.filter(p=>p.gap>0&&p.frame.legs.some(l=>l.from===p.from.handle&&l.outlet===1&&l.to===p.to.handle&&l.target==="fitting"&&
    l.system===p.system.anchor.label&&!l.marks.length&&l.spans.length===1&&l.spans[0]!.route===p.route.handle&&Math.abs(l.spans[0]!.meters-p.gap*input.scale)<=.00002&&
    Math.abs(l.spans[0]!.fromMeters-pipeDistance(p.route.line[0],p.from.ports[1])*input.scale)<=.00002&&
    Math.abs(l.spans[0]!.toMeters-pipeDistance(p.route.line[0],p.to.ports[0])*input.scale)<=.00002));
  for(const p of pairs){
    if(p.gap>=0||input.claimed.has(p.route.handle))continue;
    const matches=references.filter(r=>r.frame.frame!==p.frame.frame&&r.frame.owner===p.frame.owner&&Math.abs(r.from.ports[0][2]-p.from.ports[0][2])<=tol&&
      r.shape.every((n,i)=>Math.abs(n-p.shape[i]!)<=tol));
    if(!matches.length)continue;
    const circuit=closedCircuit(p,input);
    if(!circuit)continue;
    // If multiple originals show this same directly traced connection, retain a reproducible witness.
    const ref=matches.sort((a,b)=>a.route.handle.localeCompare(b.route.handle))[0]!;
    result.push({frame:p.frame.frame,from:p.from.handle,to:p.to.handle,outlet:1,route:p.route.handle,meters:rounded(pipeDistance(...p.route.line)*input.scale),
      bodyLines:p.bodyLines,outletComparison:{systemLabel:p.system.anchor.label,commonBodyMeters:rounded(-p.gap*input.scale),neighbours:p.neighbours,...circuit,
        reference:{frame:ref.frame.frame,from:ref.from.handle,to:ref.to.handle,route:ref.route.handle,systemLabel:ref.system.anchor.label,
          exposedMeters:rounded(ref.gap*input.scale),bodyLines:ref.bodyLines,neighbours:ref.neighbours}}});
  }
  return result.filter(p=>result.every(q=>q===p||q.frame!==p.frame));
}
