import {usableNet,type PrimaryGraph,type PrimaryPort} from "./primaryGraph";
import type {Connection,Plan,Terminal} from "./terminalPlan";

export type PrimaryAssignment={terminal:string;port:string};
export type PrimaryBinding={layerId:string;mode:"manual"|"tags";assignments:PrimaryAssignment[]};
export type MappedLink=Connection&{start:string;end:string};

export function readPrimaryBinding(value:PrimaryBinding,terminals:Terminal[]):PrimaryBinding{
 const valid=(v:unknown,n:number)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
 if(!value||!valid(value.layerId,256)||!["manual","tags"].includes(value.mode)||!Array.isArray(value.assignments)||
    !terminals.length||value.assignments.length!==terminals.length)throw Error("primary");
 const todo=new Set(terminals.map(t=>t.id));
 const assignments=value.assignments.map(({terminal,port})=>{
  if(!todo.delete(terminal)||!valid(port,2400))throw Error("primary");
  const ref=JSON.parse(port);
  if(!Array.isArray(ref)||ref.length!==7||ref.some((x,i)=>i===2?!Number.isSafeInteger(x)||x<=0:!valid(x,256))||
     JSON.stringify(ref)!==port)throw Error("primary");
  return {terminal,port};
 });
 return {layerId:value.layerId,mode:value.mode,assignments};
}

export function bindingFor(links:MappedLink[],layerId:string,mode:PrimaryBinding["mode"]):PrimaryBinding{
 return {layerId,mode,assignments:links.flatMap(l=>[{terminal:l.from,port:l.start},{terminal:l.to,port:l.end}])};
}

/** Require each used phase to span its entire net. A branch may have several
 * physical landings on one logical port, but never reuse a physical hole. */
export function checkPrimary(p:Pick<Plan,"terminals"|"links"|"primary">,graph?:PrimaryGraph){
 if(!p.primary)return "manual";
 if(!graph||graph.layerId!==p.primary.layerId)return "missing";
 const wires=new Map(graph.nets.flatMap(n=>n.ports.map(port=>[port.key,n] as const)));
 const assignments=new Map(p.primary.assignments.map(a=>[a.terminal,a.port]));
 const pins=new Map(p.terminals.map(t=>[t.id,t]));
 if(!p.links.length||p.links.length*2!==pins.size||assignments.size!==pins.size)return "incomplete";
 const used=new Set<string>();
 const adj=new Map<string,Map<string,Set<string>>>();
 for(const l of p.links){
  const a=assignments.get(l.from),b=assignments.get(l.to),s=pins.get(l.from),t=pins.get(l.to);
  if(!a||!b||a===b||!s||!t||s.side!=="from"||t.side!=="to"||s.phase!==t.phase||used.has(l.from)||used.has(l.to))return "invalid";
  used.add(l.from);used.add(l.to);
  const net=wires.get(a);
  if(!net||!usableNet(net)||net!==wires.get(b))return "changed";
  if(!adj.has(s.phase))adj.set(s.phase,new Map());
  const phase=adj.get(s.phase)!;
  for(const [u,v] of [[a,b],[b,a]]){
   if(!phase.has(u))phase.set(u,new Set());
   phase.get(u)!.add(v);
  }
 }
 for(const phase of adj.values()){
  const visited=new Set<string>();
  for(const port of phase.keys()){
   if(visited.has(port))continue;
   const stack=[port];let n=0;
   while(stack.length){
    const key=stack.pop()!;
    if(visited.has(key))continue;
    visited.add(key);n++;stack.push(...phase.get(key)!);
   }
   if(n!==wires.get(port)!.ports.length)return "branch";
  }
 }
 return "ok";
}

/** Only exact, unique terminal identifiers on two-port nets qualify for
 * suggestions. No association by proximity, drawing order or equipment code. */
export function linksFromTags(graph:PrimaryGraph,terminals:Terminal[]):MappedLink[]{
 const pins=new Map(terminals.map(t=>[t.id,t])),found:MappedLink[]=[],seen=new Set<string>();
 for(const net of graph.nets){
  if(!usableNet(net)||net.ports.length!==2)continue;
  const endpoint=(p:PrimaryPort)=>p.tag&&pins.get(p.tag);
  let [a,b]=net.ports;
  const u=endpoint(a),v=endpoint(b);
  if(!u||!v||u.phase!==v.phase||u.side===v.side)continue;
  if(seen.has(u.id)||seen.has(v.id))return [];
  if(u.side==="to")[a,b]=[b,a];
  found.push({from:a.tag!,to:b.tag!,start:a.key,end:b.key});seen.add(u.id);seen.add(v.id);
 }
 return found.sort((a,b)=>terminals.findIndex(p=>p.id===a.from)-terminals.findIndex(p=>p.id===b.from));
}

// Optional user-picked bundles. Keep each distinct from/to and match by phase,
// never array order. Singletons remain available for split and parallel runs.
export function terminalBundles(list:Terminal[]){
 const groups=new Map<string,Terminal[]>();
 for(const p of list){
  const match=/^(.+?[:._-])([ABC])$/.exec(p.id)??/^(.+?)([ABC])\s+\/\s+#\d+$/.exec(p.id);
  if(!match||match[2]!==p.phase)continue;
  const name=match[1];
  if(!groups.has(name))groups.set(name,[]);
  groups.get(name)!.push(p);
 }
 const triples=[...groups.values()].filter(g=>g.length===3&&new Set(g.map(t=>t.phase)).size===3);
 return [...triples.map(g=>g.sort((a,b)=>a.phase.localeCompare(b.phase))),...list.map(p=>[p])];
}
