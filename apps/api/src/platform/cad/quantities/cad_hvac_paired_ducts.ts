import type {PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {AirRole} from "./cad_hvac_plan_layer_roles.js";

export const planTolerance=.00002;
export const subtract=(a:PipePoint,b:PipePoint):PipePoint=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const norm=(a:PipePoint)=>Math.hypot(...a);
export const unit=(a:PipePoint,length=norm(a)):PipePoint=>[a[0]/length,a[1]/length,a[2]/length];
export const dot=(a:PipePoint,b:PipePoint)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const parallel=(a:PipePoint,b:PipePoint)=>Math.abs(a[0]*b[1]-a[1]*b[0])<1e-6;
export const distance=(a:PipePoint,b:PipePoint)=>norm(subtract(a,b));
export const midpoint=(a:PipePoint,b:PipePoint):PipePoint=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
export const segmentEquals=([a,b]:[PipePoint,PipePoint],[c,d]:[PipePoint,PipePoint])=>
  Math.max(distance(a,c),distance(b,d))<=planTolerance||Math.max(distance(a,d),distance(b,c))<=planTolerance;
export function pointOnEdge(point:PipePoint,[from,to]:[PipePoint,PipePoint],tol=planTolerance){
  const axis=subtract(to,from),length=norm(axis);
  if(length<=tol)return false;
  const delta=subtract(point,from),direction=unit(axis,length),station=dot(delta,direction);
  const residual=norm([delta[0]-station*direction[0],delta[1]-station*direction[1],delta[2]-station*direction[2]]);
  return station>=-tol&&station<=length+tol&&residual<=tol;
}

export type PlanRail={handle:string;layer:string;owner:string;points:[PipePoint,PipePoint];meters:number};
export type PairedDuctRun={rails:[PlanRail,PlanRail];role:AirRole;ends:[[PipePoint,PipePoint],[PipePoint,PipePoint]];axis:[PipePoint,PipePoint];
  direction:PipePoint;width:number;meters:number};

function pair(first:PlanRail,second:PlanRail,role:AirRole):PairedDuctRun|undefined{
  if(first.owner!==second.owner||first.layer!==second.layer||Math.abs(first.meters-second.meters)>planTolerance)return;
  const [a,b]=first.points;
  const direction=unit(subtract(b,a));
  if(!parallel(direction,unit(subtract(second.points[1],second.points[0]))))return;
  const [c,d]=dot(subtract(second.points[1],second.points[0]),direction)>0?second.points:[second.points[1],second.points[0]];
  const bias=subtract(c,a),other=subtract(d,b),width=norm(bias);
  if(Math.abs(bias[2])>planTolerance||Math.abs(dot(bias,direction))>planTolerance||
     distance(bias,other)>planTolerance||width<.04||width>2.5||first.meters<=width)return;
  return {rails:[first,second],role,ends:[[a,c],[b,d]],axis:[midpoint(a,c),midpoint(b,d)],direction,width,meters:(first.meters+second.meters)/2};
}

function overlaps(lead:PairedDuctRun,other:PairedDuctRun){
  if(lead.rails[0].owner!==other.rails[0].owner||!parallel(lead.direction,other.direction))return false;
  const anchor=lead.axis[0],otherStart=subtract(other.axis[0],anchor),otherEnd=subtract(other.axis[1],anchor);
  const station=dot(otherStart,lead.direction),signedEnd=dot(otherEnd,lead.direction);
  const offset=norm(otherStart.map((coord,index)=>coord-station*lead.direction[index]!) as PipePoint);
  return offset<=planTolerance&&Math.min(lead.meters,Math.max(station,signedEnd))-Math.max(0,Math.min(station,signedEnd))>planTolerance;
}

export function pairCadHvacDuctRails(rails:PlanRail[],roles:ReadonlyMap<string,AirRole>){
  const choices=new Map<string,{count:number;run:PairedDuctRun}>();
  for(const [layer,role] of roles){
    const lines=rails.filter(rail=>rail.layer===layer).sort((a,b)=>a.meters-b.meters);
    for(const [index,first] of lines.entries())for(let next=index+1;next<lines.length;next++){
      const second=lines[next]!;
      if(second.meters-first.meters>planTolerance)break;
      const match=pair(first,second,role);
      if(!match)continue;
      for(const {handle} of match.rails){
        const prior=choices.get(handle);
        if(prior)prior.count++;
        else choices.set(handle,{count:1,run:match});
      }
    }
  }
  const unique=[...new Set([...choices.values()].filter(choice=>choice.count===1&&
    choice.run.rails.every(rail=>choices.get(rail.handle)?.count===1)).map(choice=>choice.run))];
  return unique.filter(match=>!unique.some(other=>match!==other&&overlaps(match,other)));
}

export function cadHvacRunsTouch(first:PairedDuctRun,second:PairedDuctRun){
  if(first.role!==second.role||first.rails[0].owner!==second.rails[0].owner)return false;
  return first.axis.some(port=>second.axis.some(other=>distance(port,other)<=planTolerance))||
    (!parallel(first.direction,second.direction)&&([first,second] as const).some((run,index)=>
      run.ends.some(end=>(index===0?second:first).rails.some(rail=>end.every(point=>pointOnEdge(point,rail.points))))));
}
