import {pipeDistance as distance,type PipePoint as Point} from "./cad_hvac_pipe_geometry.js";
import {clipCadHvacTerminalRoutes,type CadHvacTerminalEnd} from "./cad_hvac_terminal_clipping.js";

type Line=[Point,Point];
export type BranchRoute={handle:string;line:Line;system?:string};
export type BranchFitting={handle:string;ports:[Point,Point,Point];mateStart:Point;system?:string};
export type BranchTerminal=CadHvacTerminalEnd&{equipment:string;label:string;kw:number};
export type BranchSpan={route:string;fromMeters:number;toMeters:number;meters:number};
export type BranchLeg={from:string;outlet:1|2;system:string;to:string;target:"terminal"|"fitting";marks:string[];spans:BranchSpan[]};
export type BranchTail={equipment:string;marks:string[];spans:BranchSpan[];stop:"open_end"|"ambiguous_junction"|"system_boundary"};
export type CoincidentPortSpan={from:string;outlet:1;to:string;span:BranchSpan;duplicate:BranchSpan};
type PortRun={from:string;port:0|1|2;marks:string[];spans:BranchSpan[];stop:BranchTail["stop"];stopHandles:string[]};
export type BranchInlet={route:string;end:0|1;system:string};
type InletRun=BranchInlet&{to:string;marks:string[];spans:BranchSpan[]};
type Port={handle:string;index:number};
type Vertex={p:Point;edges:Edge[];ports:Port[];terminals:BranchTerminal[];blocked:boolean};
type Edge={a:Vertex;b:Vertex;handle:string;system?:string;stations?:[number,number]};
type Bend={handle:string;center:Point;radius:number};
const rounded=(n:number)=>Number(n.toFixed(9));
function station(p:Point,[a,b]:Line,tol:number){
  if(Math.abs(p[2]-a[2])>tol)return;
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
  if(len<=tol||Math.abs((p[0]-a[0])*dy-(p[1]-a[1])*dx)>tol*len)return;
  const s=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len;
  if(s>=-tol&&s<=len+tol)return s<=tol?0:s>=len-tol?len:s;
}
function crossing([a,b]:Line,[p,q]:Line,tol:number):Point|undefined{
  if(Math.abs(a[2]-p[2])>tol)return;
  const dx=b[0]-a[0],dy=b[1]-a[1],ex=q[0]-p[0],ey=q[1]-p[1],det=dx*ey-dy*ex;
  const len=distance(a,b),other=distance(p,q);
  if(Math.abs(det)<=tol*Math.max(len,other))return;
  const x=p[0]-a[0],y=p[1]-a[1],t=(x*ey-y*ex)/det,u=(x*dy-y*dx)/det;
  if(Math.min(t,1-t)*len>tol&&Math.min(u,1-u)*other>tol)return [a[0]+t*dx,a[1]+t*dy,a[2]];
}

type FrameInput={routes:BranchRoute[];fittings:BranchFitting[];terminals:BranchTerminal[];bends:Bend[];scale:number;inlets?:BranchInlet[]};
/** Follow exposed route intervals between source ports, with zero-length drawing marks as connectors. */
export function traceCadHvacBranchFrame(input:FrameInput):{legs:BranchLeg[];tails:BranchTail[];inlets:InletRun[];portRuns:PortRun[];coincident?:CoincidentPortSpan[]}{
  const {fittings,scale}=input,tol=0.00002/scale;
  const routes=clipCadHvacTerminalRoutes(input.routes,input.terminals,scale);
  if(!routes||routes.length>400||fittings.length>150||!fittings.length||
    new Set(routes.map(r=>r.handle)).size!==routes.length||new Set(fittings.map(f=>f.handle)).size!==fittings.length||
    routes.some(r=>Math.abs(r.line[0][2]-r.line[1][2])>tol||distance(...r.line)<=tol))return {legs:[],tails:[],inlets:[],portRuns:[]};
  const vertices:Vertex[]=[];
  function vertex(p:Point){
    const matches=vertices.filter(v=>distance(v.p,p)<=tol);
    if(matches.length){if(matches.length>1)for(const v of matches)v.blocked=true;return matches[0]!;}
    const v:Vertex={p,edges:[],ports:[],terminals:[],blocked:false};vertices.push(v);return v;
  }
  function connect(e:Edge){e.a.edges.push(e);e.b.edges.push(e);}
  const ends=routes.flatMap(r=>r.line.map((p,i)=>({r,end:i,node:vertex(p)})));
  for(const t of input.terminals){
    const end=ends.find(e=>e.r.handle===t.route&&e.end===t.end);
    if(end)end.node.terminals.push(t);
  }
  const ports=new Map<BranchFitting,Vertex[]>(),strokes:Line[]=[];
  for(const f of fittings){
    const nodes=f.ports.map((p,index)=>{const v=vertex(p);v.ports.push({handle:f.handle,index});return v;});
    ports.set(f,nodes);vertex(f.mateStart);
    strokes.push([f.ports[0],f.ports[1]],[f.mateStart,f.ports[2]]);
  }
  for(let i=0;i<routes.length;i++)for(let j=i+1;j<routes.length;j++){
    const p=crossing(routes[i]!.line,routes[j]!.line,tol);
    if(p)vertex(p).blocked=true;
  }
  for(const r of routes){
    const cuts=vertices.flatMap(v=>{const s=station(v.p,r.line,tol);return s===undefined?[]:[{v,s}];}).sort((a,b)=>a.s-b.s);
    for(let i=1;i<cuts.length;i++){
      const a=cuts[i-1]!,b=cuts[i]!;
      if(b.s-a.s<=tol){a.v.blocked=true;b.v.blocked=true;continue;}
      // Some source lines continue underneath a drawn Y-piece. The piece already owns that interval.
      if(strokes.some(line=>station(a.v.p,line,tol)!==undefined&&station(b.v.p,line,tol)!==undefined))continue;
      connect({a:a.v,b:b.v,handle:r.handle,system:r.system,stations:[r.sourceStartMeters+a.s*scale,r.sourceStartMeters+b.s*scale]});
    }
  }
  for(const bend of input.bends){
    const center=ends.filter(e=>distance(e.node.p,bend.center)<=tol);
    const rim=ends.filter(e=>{
      if(Math.abs(distance(e.node.p,bend.center)-bend.radius)>tol)return false;
      const far=e.r.line[1-e.end]!,offset=station(e.node.p,[bend.center,far],tol);
      return offset!==undefined&&offset>tol&&distance(bend.center,far)>bend.radius+tol;
    });
    const system=center[0]?.r.system;
    if(system&&center.length===1&&rim.length===1&&center[0]!.r!==rim[0]!.r&&rim[0]!.r.system===system){
      connect({a:center[0]!.node,b:rim[0]!.node,handle:bend.handle,system});
    }else if(center.length&&rim.some(r=>center.some(c=>c.r!==r.r))){
      for(const e of [...center,...rim])e.node.blocked=true;
    }
  }
  function traverse(edge:Edge,v:Vertex,spans:BranchSpan[],marks:string[]){
    if(edge.stations){
      const [lo,hi]=edge.stations,forward=v===edge.a;
      spans.push({route:edge.handle,fromMeters:rounded(forward?lo:hi),toMeters:rounded(forward?hi:lo),meters:rounded(hi-lo)});
    }else marks.push(edge.handle);
    return v===edge.a?edge.b:edge.a;
  }
  function walk(startVertex:Vertex,system:string,origin?:Port):Pick<BranchLeg,"to"|"target"|"spans"|"marks">|undefined{
    let v=startVertex,previous:Edge|undefined;
    const spans:BranchSpan[]=[],marks:string[]=[],visited=new Set<Vertex>();
    while(!v.blocked&&!visited.has(v)){
      const start=!previous,available=v.edges.filter(e=>e!==previous);
      const events=v.ports.filter(p=>!(start&&p.handle===origin?.handle&&p.index===origin.index));
      if(events.length||v.terminals.length){
        if(available.length||events.length+v.terminals.length!==1)return;
        const port=events[0],terminal=v.terminals[0];
        if(port&&(port.index!==0||port.handle===origin?.handle||fittings.find(p=>p.handle===port.handle)?.system!==system))return;
        if(terminal&&(!previous?.stations||previous.handle!==terminal.route))return;
        return {to:port?.handle??terminal!.equipment,target:port?"fitting":"terminal",marks,spans};
      }
      if(available.length!==1)return;
      const edge=available[0]!;if(edge.system!==system)return;
      visited.add(v);
      previous=edge;v=traverse(edge,v,spans,marks);
    }
  }
  const legs:BranchLeg[]=fittings.flatMap(f=>([1,2] as const).flatMap(outlet=>{
    const run=f.system&&walk(ports.get(f)![outlet]!,f.system,{handle:f.handle,index:outlet});
    return run?[{from:f.handle,outlet,system:f.system!,...run}]:[];
  }));
  const destinations=new Map<string,number>(),used=new Map<string,number>();
  const key=(s:BranchSpan)=>[s.route,Math.min(s.fromMeters,s.toMeters),Math.max(s.fromMeters,s.toMeters)].join("/");
  for(const leg of legs){
    destinations.set(leg.to,(destinations.get(leg.to)??0)+1);
    for(const s of leg.spans)used.set(key(s),(used.get(key(s))??0)+1);
  }
  function fromIndoor(t:BranchTerminal):BranchTail|undefined{
    if(destinations.has(t.equipment))return;
    const end=ends.find(e=>e.r.handle===t.route&&e.end===t.end);
    if(!end?.r.system||end.node.blocked||end.node.terminals.length!==1||end.node.ports.length||end.node.edges.length!==1)return;
    let v=end.node,previous:Edge|undefined;
    const visited=new Set<Vertex>(),spans:BranchSpan[]=[],marks:string[]=[];
    let stop:BranchTail["stop"]="open_end";
    while(!visited.has(v)){
      if(previous&&v.terminals.length)return;
      const next=v.edges.filter(e=>e!==previous);
      if(v.blocked||v.ports.length||next.length>1){stop="ambiguous_junction";break;}
      const edge=next[0];if(!edge)break;
      if(edge.system!==end.r.system){stop="system_boundary";break;}
      if(!previous&&(edge.handle!==t.route||!edge.stations))return;
      visited.add(v);previous=edge;v=traverse(edge,v,spans,marks);
    }
    if(!spans.length||visited.has(v)||spans.some(s=>used.has(key(s))))return;
    return {equipment:t.equipment,marks,spans,stop};
  }
  const tails=input.terminals.flatMap(t=>{const tail=fromIndoor(t);return tail?[tail]:[];});
  const tailUses=new Map<string,number>();
  for(const t of tails)for(const s of t.spans)tailUses.set(key(s),(tailUses.get(key(s))??0)+1);
  const inletRuns:InletRun[]=[];
  for(const inlet of input.inlets??[]){
    const end=ends.find(e=>e.r.handle===inlet.route&&e.end===inlet.end),v=end?.node;
    if(end?.r.system!==inlet.system||!v||v.ports.length||v.terminals.length||v.edges.length!==1||v.edges[0]!.handle!==inlet.route||!v.edges[0]!.stations)continue;
    const run=walk(v,inlet.system);
    if(run?.target==="fitting"&&run.spans.length&&!destinations.has(run.to)&&run.spans.every(s=>!used.has(key(s))&&!tailUses.has(key(s))))
      inletRuns.push({...inlet,to:run.to,marks:run.marks,spans:run.spans});
  }
  const claimed=new Set([...used.keys(),...tailUses.keys(),...inletRuns.flatMap(r=>r.spans.map(key))]);
  const floorStarts=new Set((input.inlets??[]).map(i=>ends.find(e=>i.route===e.r.handle&&i.end===e.end)?.node));
  function exposedPort(f:BranchFitting,port:0|1|2):PortRun|undefined{
    let v=ports.get(f)![port]!,previous:Edge|undefined;
    if(!f.system||v.blocked||v.ports.length!==1||v.terminals.length||v.edges.length!==1||floorStarts.has(v))return;
    const visited=new Set<Vertex>(),spans:BranchSpan[]=[],marks:string[]=[];
    while(!visited.has(v)){
      if(previous&&(v.ports.length||v.terminals.length||floorStarts.has(v)))return;
      const next=v.edges.filter(e=>e!==previous),edge=next[0];
      const stop=v.blocked||next.length>1?"ambiguous_junction":!edge?"open_end":edge.system!==f.system?"system_boundary":undefined;
      if(stop){
        if(!previous||!spans.length||spans.some(s=>claimed.has(key(s))))return;
        return {from:f.handle,port,marks,spans,stop,stopHandles:[...new Set([previous.handle,...next.map(e=>e.handle)])]};
      }
      visited.add(v);previous=edge!;v=traverse(edge!,v,spans,marks);
    }
  }
  const portsToBreak=fittings.flatMap(f=>([0,1,2] as const).flatMap(port=>{
    const run=exposedPort(f,port);return run?[run]:[];
  }));
  const portUses=new Map<string,number>();
  for(const r of portsToBreak)for(const s of r.spans)portUses.set(key(s),(portUses.get(key(s))??0)+1);
  // Preserve both raw edges. A single exposed span can be proved when two lines cover the same two ports.
  const coincident:CoincidentPortSpan[]=[];
  const sourceLines=new Map(input.routes.map(r=>[r.handle,r.line]));
  for(const from of fittings){
    const start=ports.get(from)![1]!;
    if(!from.system||start.blocked||start.terminals.length||start.ports.length!==1||start.edges.length!==2)continue;
    const [first,second]=start.edges as [Edge,Edge],end=first.a===start?first.b:first.a;
    if((second.a===start?second.b:second.a)!==end||end.blocked||end.terminals.length||end.edges.length!==2||
      end.ports.length!==1||end.ports[0]!.index!==0||start.edges.some(e=>!e.stations||e.system!==from.system))continue;
    const to=fittings.find(f=>f.handle===end.ports[0]!.handle);
    if(!to||to===from||to.system!==from.system||floorStarts.has(start)||floorStarts.has(end))continue;
    const single=start.edges.filter(e=>{const line=sourceLines.get(e.handle)!;
      return line.some(p=>distance(p,start.p)<=tol)&&line.some(p=>distance(p,to.ports[1])<=tol);});
    if(single.length!==1||station(start.p,[from.ports[0],end.p],tol)===undefined||
      station(end.p,[start.p,to.ports[1]],tol)===undefined)continue;
    const kept=single[0]!,other=first===kept?second:first,overlay=sourceLines.get(other.handle)!;
    if(station(from.ports[0],overlay,tol)===undefined||!overlay.some(p=>{
      const s=station(p,[end.p,to.ports[1]],tol);
      return s!==undefined&&s>tol&&s<distance(end.p,to.ports[1])-tol;
    }))continue;
    if(input.bends.some(b=>station(b.center,[start.p,end.p],tol)!==undefined)||
      input.terminals.some(t=>t.route===kept.handle||t.route===other.handle))continue;
    const spans:BranchSpan[]=[];
    traverse(kept,start,spans,[]);traverse(other,start,spans,[]);
    if(spans.length===2&&spans.every(s=>!claimed.has(key(s)))&&Math.abs(spans[0]!.meters-spans[1]!.meters)<=2e-8)
      coincident.push({from:from.handle,outlet:1,to:to.handle,span:spans[0]!,duplicate:spans[1]!});
  }
  return {...(coincident.length?{coincident}:{}),legs:legs.filter(l=>destinations.get(l.to)===1&&l.spans.every(s=>used.get(key(s))===1)),
    tails:tails.filter(t=>t.spans.every(s=>tailUses.get(key(s))===1)),
    inlets:inletRuns.filter(r=>inletRuns.filter(other=>other.to===r.to).length===1),
    portRuns:portsToBreak.filter(r=>r.spans.every(s=>portUses.get(key(s))===1))};
}

export const traceCadHvacBranchLegs=(input:FrameInput)=>traceCadHvacBranchFrame(input).legs;

export type FittingOverlap={route:string;from:string;outlet:1;to:string;meters:number;
  sourceInterval?:{fromMeters:number;toMeters:number}};
export function touchesSpan(line:Line,interval:Line,tol:number){
  return line.some(p=>station(p,interval,tol)!==undefined)||interval.some(p=>station(p,line,tol)!==undefined)||crossing(line,interval,tol)!==undefined;
}

export function bendTouchesSpan(bend:Bend,[a,b]:Line,tol:number){
  if(Math.abs(bend.center[2]-a[2])>tol)return false;
  const dx=b[0]-a[0],dy=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((bend.center[0]-a[0])*dx+(bend.center[1]-a[1])*dy)/(dx*dx+dy*dy)));
  return Math.hypot(a[0]+t*dx-bend.center[0],a[1]+t*dy-bend.center[1])<=bend.radius+tol;
}

// An original pipe may run through the two symbols. Only their common body interval witnesses the connection.
function partialFittingOverlaps(input:FrameInput,legs:BranchLeg[],tol:number):FittingOverlap[]{
  const {routes,fittings,scale}=input,result:FittingOverlap[]=[];
  for(const from of fittings){
    if(!from.system||legs.some(l=>l.from===from.handle&&l.outlet===1))continue;
    for(const to of fittings){
      if(from===to||from.system!==to.system||legs.some(l=>l.to===to.handle))continue;
      const common:Line=[from.ports[1],to.ports[0]],axis:Line=[from.ports[0],to.ports[1]];
      const height=axis[0][2],length=distance(...axis);
      if([axis[1],...common].some(p=>Math.abs(p[2]-height)>tol))continue;
      const outlet=station(common[0],axis,tol),inlet=station(common[1],axis,tol);
      if(outlet===undefined||inlet===undefined||inlet<=tol||outlet>=length-tol||outlet-inlet<=tol)continue;
      const evidence=routes.filter(r=>touchesSpan(r.line,common,tol));
      if(evidence.length!==1)continue;
      const pipe=evidence[0]!;
      if(pipe.system!==from.system||Math.abs(pipe.line[0][2]-pipe.line[1][2])>tol)continue;
      const a=station(common[0],pipe.line,tol),b=station(common[1],pipe.line,tol);
      if(a===undefined||b===undefined)continue;
      const endsAt=(p:Point)=>pipe.line.some(end=>distance(end,p)<=tol);
      const atOutlet=endsAt(common[0]),atInlet=endsAt(common[1]);
      if(atOutlet&&atInlet)continue;
      const crossesBodies=axis.every(p=>station(p,pipe.line,tol)!==undefined);
      const stoppedInBody=atOutlet!==atInlet&&pipe.line.every(p=>station(p,axis,tol)!==undefined);
      if(!crossesBodies&&!stoppedInBody)continue;
      if(input.terminals.some(t=>t.route===pipe.handle)||input.bends.some(b=>bendTouchesSpan(b,common,tol))||
        input.inlets?.some(i=>i.route===pipe.handle&&station(pipe.line[i.end],common,tol)!==undefined))continue;
      const conflict=fittings.some(f=>f===from||f===to?station(f.ports[2],common,tol)!==undefined:
        touchesSpan([f.ports[0],f.ports[1]],common,tol)||touchesSpan([f.mateStart,f.ports[2]],common,tol));
      if(conflict)continue;
      result.push({route:pipe.handle,from:from.handle,outlet:1,to:to.handle,meters:rounded(distance(...common)*scale),
        sourceInterval:{fromMeters:rounded(a*scale),toMeters:rounded(b*scale)}});
    }
  }
  return result;
}

/** Connect collinear fitting bodies where the original pipe covers both ports and there is no exposed straight pipe. */
export function projectCadHvacFittingOverlaps(input:FrameInput,legs:BranchLeg[]):FittingOverlap[]{
  const {routes,fittings,scale}=input;
  if(!Number.isFinite(scale)||scale<=0||routes.length>400||fittings.length>150)return [];
  const tol=.00002/scale,ports=fittings.flatMap(f=>f.ports.map((point,index)=>({f,point,index})));
  const possible:FittingOverlap[]=[];
  for(const r of routes){
    if(!r.system||Math.abs(r.line[0][2]-r.line[1][2])>tol||distance(...r.line)<=tol)continue;
    const [first,last]=r.line.map(p=>ports.filter(v=>distance(v.point,p)<=tol));
    if(first?.length!==1||last?.length!==1)continue;
    const pair=[first[0]!,last[0]!],outlet=pair.find(p=>p.index===1),inlet=pair.find(p=>p.index===0);
    if(!outlet||!inlet||outlet.f===inlet.f||outlet.f.system!==r.system||inlet.f.system!==r.system)continue;
    if(legs.some(l=>(l.from===outlet.f.handle&&l.outlet===1)||l.to===inlet.f.handle))continue;
    const covers=fittings.filter(f=>r.line.every(p=>station(p,[f.ports[0],f.ports[1]],tol)!==undefined));
    if(covers.length!==2||!covers.includes(inlet.f)||!covers.includes(outlet.f))continue;
    if(ports.some(p=>!pair.includes(p)&&station(p.point,r.line,tol)!==undefined)||
      input.terminals.some(t=>t.route===r.handle)||input.bends.some(b=>station(b.center,r.line,tol)!==undefined))continue;
    const intersects=routes.some(other=>other!==r&&(other.line.some(p=>station(p,r.line,tol)!==undefined)||
      r.line.some(p=>station(p,other.line,tol)!==undefined)||crossing(r.line,other.line,tol)!==undefined));
    if(!intersects)possible.push({route:r.handle,from:outlet.f.handle,outlet:1,to:inlet.f.handle,meters:rounded(distance(...r.line)*scale)});
  }
  possible.push(...partialFittingOverlaps(input,legs,tol));
  return possible.filter(c=>possible.every(other=>c===other||(other.from!==c.from&&other.to!==c.to)));
}

/** Both outlets of every downstream fitting must resolve to different, evidenced indoor units. */
export function cadHvacBranchLoads(legs:BranchLeg[],terminals:BranchTerminal[]){
  const equipment=new Map(terminals.map(t=>[t.equipment,t])),outgoing=new Map<string,BranchLeg[]>();
  for(const l of legs){const list=outgoing.get(l.from)??[];list.push(l);outgoing.set(l.from,list);}
  function load(leg:BranchLeg,visited:Set<string>,units:BranchTerminal[],fittings:string[]):boolean{
    if(visited.has(leg.to))return false;
    visited.add(leg.to);
    if(leg.target==="terminal"){
      const unit=equipment.get(leg.to);
      if(!unit||units.some(t=>t.label===unit.label))return false;
      units.push(unit);return true;
    }
    const children=outgoing.get(leg.to);
    if(children?.length!==2||children[0]!.outlet===children[1]!.outlet)return false;
    fittings.push(leg.to);
    return children.every(l=>l.system===leg.system&&load(l,visited,units,fittings));
  }
  return legs.flatMap(leg=>{
    const units:BranchTerminal[]=[],fittings:string[]=[];
    return load(leg,new Set([leg.from]),units,fittings)?[{leg,units,fittings}]:[];
  });
}
