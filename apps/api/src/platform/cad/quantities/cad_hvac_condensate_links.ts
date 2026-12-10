import type {PipePoint} from "./cad_hvac_pipe_geometry.js";
import {pipeDistance} from "./cad_hvac_pipe_geometry.js";

export type DrainLine={handle:string;frame:string;owner:string;a:PipePoint;b:PipePoint;length:number;ux:number;uy:number};
export type DrainMarker={handle:string;center:PipePoint;radius:number;start:number;sweep:number;centerPipe:string;rimPipe?:string};
export type DrainLink={first:string;second:string;kind:"symbol_rim"|"symbol_crossing"|"symmetric_crossing"|"corner_crossing";
  marker?:string;crossing?:string;gapMm:number};
type End={line:DrainLine;point:PipePoint;dx:number;dy:number;key:string};
type Candidate={a:End;b:End;gap:number;crossing:DrainLine};
const dot=(ax:number,ay:number,bx:number,by:number)=>ax*bx+ay*by;
const transverse=(a:DrainLine,b:DrainLine)=>Math.abs(a.ux*b.uy-a.uy*b.ux)>0.001;
const sameView=(a:DrainLine,b:DrainLine)=>a.frame===b.frame&&a.owner===b.owner;

export function drainLine(handle:string,frame:string,owner:string,[a,b]:[PipePoint,PipePoint],tol:number):DrainLine|undefined{
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if(length<=tol||Math.abs(a[2]-b[2])>tol)return;
  return {handle,frame,owner,a,b,length,ux:(b[0]-a[0])/length,uy:(b[1]-a[1])/length};
}
function onInterior(l:DrainLine,p:PipePoint,tol:number){
  const x=p[0]-l.a[0],y=p[1]-l.a[1],station=dot(x,y,l.ux,l.uy);
  return Math.abs(p[2]-l.a[2])<=tol&&Math.abs(x*l.uy-y*l.ux)<=tol&&station>tol&&station<l.length-tol;
}
const behind=(e:End,d:number):PipePoint=>[e.point[0]-e.dx*d,e.point[1]-e.dy*d,e.point[2]];
function setback(e:End,p:PipePoint,tol:number){
  const x=p[0]-e.point[0],y=p[1]-e.point[1];
  return Math.abs(p[2]-e.point[2])<=tol&&Math.abs(x*e.dy-y*e.dx)<=tol?-dot(x,y,e.dx,e.dy):-1;
}
function markerFaces(m:DrainMarker,p:PipePoint){
  const angle=Math.atan2(p[1]-m.center[1],p[0]-m.center[0])*180/Math.PI;
  return ((angle-m.start)%360+360)%360<=m.sweep+0.00001;
}

/** Work within one plan view. Learn a paper gap only from separate, reciprocal breaks with a transverse source line. */
export function traceDrainLinks(water:DrainLine[],cold:DrainLine[],markers:DrainMarker[],scale:number){
  const tol=0.00002/scale,ends:End[]=water.flatMap(l=>[
    {line:l,point:l.a,dx:l.ux,dy:l.uy,key:l.handle+"/0"},{line:l,point:l.b,dx:-l.ux,dy:-l.uy,key:l.handle+"/1"}]);
  const direct:Array<[string,string]>=[],joins:DrainLink[]=[],occupied=new Set<string>(),used=new Set<string>();
  const crosses=(e:End,p:PipePoint)=>cold.filter(c=>sameView(e.line,c)&&transverse(e.line,c)&&onInterior(c,p,tol));
  const join=(kind:DrainLink["kind"],a:End,b:End,gap:number,marker?:string,crossing?:string)=>{
    joins.push({first:a.line.handle,second:b.line.handle,kind,gapMm:Number((gap*scale*1000).toFixed(6)),...(marker?{marker}:{}),...(crossing?{crossing}:{})});
    used.add(a.key);used.add(b.key);
  };
  const symmetric:Candidate[]=[];
  for(const [i,e] of ends.entries()){
    for(const v of ends.slice(i+1)){
      if(e.line===v.line||!sameView(e.line,v.line))continue;
      if(pipeDistance(e.point,v.point)<=tol){direct.push([e.line.handle,v.line.handle]);occupied.add(e.key);occupied.add(v.key);continue;}
      if(dot(e.dx,e.dy,v.dx,v.dy)>-0.9999999)continue;
      const gap=setback(e,v.point,tol);
      // Limit pattern learning to local drafting breaks, never long parallel runs between plans.
      if(gap<=tol||gap*scale>0.3||setback(v,e.point,tol)<=tol)continue;
      const hits=crosses(e,behind(e,gap/2));
      if(hits.length===1)symmetric.push({a:e,b:v,gap,crossing:hits[0]!});
    }
    for(const l of water)if(l!==e.line&&sameView(l,e.line)&&transverse(l,e.line)&&onInterior(l,e.point,tol)){
      direct.push([e.line.handle,l.handle]);occupied.add(e.key);
    }
  }
  const uniqueTips=(list:Candidate[])=>{
    const counts=new Map<string,number>();
    for(const c of list)for(const e of [c.a,c.b])counts.set(e.key,(counts.get(e.key)??0)+1);
    return list.filter(c=>counts.get(c.a.key)===1&&counts.get(c.b.key)===1);
  };
  return {ends,direct,finish:(drawingWidths:readonly number[])=>{
    const halfFor=(gap:number)=>drawingWidths.some(width=>Math.abs(width-gap)<=tol);
    for(const c of uniqueTips(symmetric.filter(s=>halfFor(s.gap))))
      join("symmetric_crossing",c.a,c.b,c.gap,undefined,c.crossing.handle);
    const marked:Array<{a:End;b:End;gap:number;marker:string;crossing?:string}>=[];
    for(const m of markers){
      const centerPorts=ends.filter(e=>e.line.handle===m.centerPipe&&pipeDistance(e.point,m.center)<=tol);
      if(centerPorts.length!==1)continue;
      const a=centerPorts[0]!,matches:typeof marked=[];
      for(const b of ends){
        if(a.line===b.line||!sameView(a.line,b.line)||used.has(b.key)||!markerFaces(m,b.point))continue;
        const gap=setback(b,m.center,tol);
        if(m.rimPipe){
          if(b.line.handle===m.rimPipe&&Math.abs(gap-m.radius)<=tol)matches.push({a,b,gap,marker:m.handle});
        }else if(gap>m.radius+tol){
          for(const width of drawingWidths){
            if(gap<=width/2+tol||gap>width+m.radius+tol||gap<width-m.radius-tol)continue;
            const hits=crosses(b,behind(b,width/2));
            if(hits.length===1)matches.push({a,b,gap,marker:m.handle,crossing:hits[0]!.handle});
          }
        }
      }
      if(matches.length===1)marked.push(matches[0]!);
    }
    const markerTips=new Map<string,number>();
    for(const c of marked)for(const e of [c.a,c.b])markerTips.set(e.key,(markerTips.get(e.key)??0)+1);
    for(const c of marked)if(markerTips.get(c.a.key)===1&&markerTips.get(c.b.key)===1)
      join(c.crossing?"symbol_crossing":"symbol_rim",c.a,c.b,c.gap,c.marker,c.crossing);
    const corners:Candidate[]=[];
    for(const a of ends){
      if(occupied.has(a.key)||used.has(a.key))continue;
      const candidates:Candidate[]=[];
      for(const width of drawingWidths){
        const hits=crosses(a,behind(a,width/2));
        if(hits.length!==1)continue;
        for(const b of ends){
          if(a.line===b.line||!sameView(a.line,b.line)||used.has(b.key)||!transverse(a.line,b.line))continue;
          const gap=setback(a,b.point,tol);
          if(gap>width/2+tol&&gap<=width+tol)candidates.push({a,b,gap,crossing:hits[0]!});
        }
      }
      const v=candidates[0];
      // Several incident lines meeting at the exact same original station describe one landing.
      if(v&&candidates.every(c=>pipeDistance(c.b.point,v.b.point)<=tol&&c.crossing===v.crossing))corners.push(v);
    }
    for(const c of uniqueTips(corners))join("corner_crossing",c.a,c.b,c.gap,undefined,c.crossing.handle);
    return joins;
  },samples:uniqueTips(symmetric).map(c=>({gap:c.gap,crossing:c.crossing.handle}))};
}

/** Each accepted width must recur on more than one independent crossing in the drawing. */
export function drainBreakWidths(samples:{gap:number;crossing:string}[],tol:number){
  const widths:{width:number;crossings:Set<string>}[]=[];
  for(const s of [...samples].sort((a,b)=>a.gap-b.gap)){
    let group=widths.at(-1);
    if(!group||Math.abs(s.gap-group.width)>tol){group={width:s.gap,crossings:new Set()};widths.push(group);}
    group.crossings.add(s.crossing);
  }
  return widths.filter(g=>g.crossings.size>=2).map(g=>g.width);
}
