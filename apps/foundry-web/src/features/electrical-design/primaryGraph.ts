import type {CadDrawingDocument,CadDrawingPoint as Point} from "../cad-platform/workspace/cadProjectTools";

export type PrimaryPort={key:string;device:string;label:string;pin:string;point:Point;tag?:string};
export type PrimaryNet={ports:PrimaryPort[];wires:string[];openEnds:number;ambiguous:boolean;loop:boolean};
export type PrimaryGraph={nets:PrimaryNet[];loose:PrimaryPort[];ignored:number;layerId:string};
type Tap={node:number;point:Point;endpoint?:boolean;explicit?:boolean};
type Segment={node:number;start:Point;end:Point};
const eps=1e-8; // metres, only to absorb numerical drift from CAD operations
export const usableNet=(n:PrimaryNet)=>n.ports.length>1&&!n.loop&&!n.ambiguous&&!n.openEnds;
export const netKey=(n:PrimaryNet)=>JSON.stringify(n.ports.map(p=>p.key).sort());

/** A connected conductor is independent of the state of any apparatus.
 * A line passing another line is not a junction. Only terminals, actual wire
 * ends and explicit junction symbols can attach to an interior point. */
export function tracePrimary(doc:CadDrawingDocument,layerId:string):PrimaryGraph{
 const entities=new Map(doc.entities.map(e=>[e.id,e]));
 const members=new Set(doc.blocks?.flatMap(b=>b.members));
 const parent:number[]=[],size:number[]=[],taps:Tap[]=[],segments:Segment[]=[];
 const ports=new Map<number,PrimaryPort>(),wires=new Map<number,string>();
 const node=()=>{const id=parent.length;parent.push(id);size.push(1);return id};
 function root(i:number){while(i!==parent[i]){parent[i]=parent[parent[i]];i=parent[i]}return i}
 function unite(a:number,b:number){
  a=root(a);b=root(b);if(a===b)return;
  if(size[a]<size[b])[a,b]=[b,a];
  size[a]+=size[b];parent[b]=a;
 }
 let ignored=0;
 for(const block of doc.blocks??[]){
  const first=entities.get(block.members[0])!;
  const conductor=block.library==="foundry.primary"&&["junction","busbar"].includes(block.symbol);
  if(conductor){
   const id=node();wires.set(id,first.id);
   for(const ref of Object.values(block.ports)){
    const e=entities.get(ref);
    if(e?.kind!=="line")throw Error("port");
    taps.push({node:id,point:e.start,explicit:true},{node:id,point:e.end,explicit:true});
    segments.push({node:id,start:e.start,end:e.end});
   }
   continue;
  }
  for(const [pin,ref] of Object.entries(block.ports)){
   const e=entities.get(ref);if(e?.kind!=="line")throw Error("port");
   const id=node(),key=JSON.stringify([first.id,block.library,block.revision,block.symbol,pin,ref,first.name??"-"]);
   const tag=first.name;
   const code=tag?.split(" · ")[0]||block.symbol;
   ports.set(id,{key,device:first.id,pin,tag,point:e.start,
    label:code+" / "+pin+" ("+e.start.map(n=>Number((n*1000).toFixed(3))).join(", ")+")"});
   taps.push({node:id,point:e.start});
  }
 }
 for(const e of doc.entities){
  if(members.has(e.id)||e.layerId!==layerId)continue;
  const pts=e.kind==="line"?[e.start,e.end]:
   e.kind==="polyline"&&!e.closed||e.kind==="path"&&!e.closed&&e.bulges.every(v=>v===0)?e.points:null;
  if(!pts){if(e.kind!=="text"&&e.kind!=="point")ignored++;continue}
  const id=node();wires.set(id,e.id);
  taps.push({node:id,point:pts[0],endpoint:true},{node:id,point:pts[pts.length-1],endpoint:true});
  for(let i=1;i<pts.length;i++)segments.push({node:id,start:pts[i-1],end:pts[i]});
 }
 if(taps.length>30000||segments.length>40000)throw Error("capacity");
 const open:number[]=[],ambiguous=new Set<number>();
 // Sweep on the narrower axis of each segment. Bound work even for coincident drawings.
 let budget=2_000_000;
 const hits=taps.map(()=>new Set<number>()),interiors=taps.map(()=>new Set<number>());
 const sorted=[0,1].map(axis=>taps.map((_,i)=>i).sort((i,j)=>taps[i].point[axis]-taps[j].point[axis]));
 function range(axis:number,l:number,h:number,visit:(i:number)=>void){
  const order=sorted[axis];let lo=0,hi=order.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(taps[order[mid]].point[axis]<l-eps)lo=mid+1;else hi=mid}
  for(let k=lo;k<order.length&&taps[order[k]].point[axis]<=h+eps;k++){
   if(--budget<0)throw Error("capacity");visit(order[k]);
  }
 }
 for(const [i,{point:p,node:a}] of taps.entries())range(0,p[0],p[0],j=>{
  const b=taps[j];
  if(i>=j||a===b.node||Math.hypot(p[0]-b.point[0],p[1]-b.point[1])>eps)return;
  hits[i].add(b.node);hits[j].add(a);
 });
 for(const {node:id,start:a,end:b} of segments){
  const x=b[0]-a[0],y=b[1]-a[1],len=Math.hypot(x,y);
  if(len<=eps)throw Error("degenerate");
  const axis=Math.abs(x)<Math.abs(y)?0:1;
  range(axis,Math.min(a[axis],b[axis]),Math.max(a[axis],b[axis]),i=>{
   const tap=taps[i];if(tap.node===id)return;
   const dx=tap.point[0]-a[0],dy=tap.point[1]-a[1],s=(dx*x+dy*y)/len;
   if(s< -eps||s>len+eps||Math.abs(dx*y-dy*x)>eps*len)return;
   hits[i].add(id);if(s>eps&&s<len-eps)interiors[i].add(id);
  });
 }
 const junctions=new Set(taps.filter(t=>t.explicit).map(t=>t.node));
 for(const [i,t] of taps.entries()){
  if(t.endpoint&&!hits[i].size)open.push(t.node);
  if(interiors[i].size>1&&!t.explicit&&![...hits[i]].some(id=>junctions.has(id))){
   ambiguous.add(t.node);for(const other of hits[i])ambiguous.add(other);
   continue;
  }
  for(const other of hits[i])unite(t.node,other);
 }
 const groups=new Map<number,PrimaryNet>();
 function group(id:number){
  const k=root(id);
  if(!groups.has(k))groups.set(k,{ports:[],wires:[],openEnds:0,ambiguous:false,loop:false});
  return groups.get(k)!;
 }
 for(const [id,p] of ports)group(id).ports.push(p);
 for(const [id,w] of wires)group(id).wires.push(w);
 for(const id of open)group(id).openEnds++;
 for(const id of ambiguous)group(id).ambiguous=true;
 const nets:PrimaryNet[]=[],loose:PrimaryPort[]=[];
 for(const net of groups.values()){
  if(net.ports.length===1&&!net.wires.length&&!net.ambiguous){loose.push(net.ports[0]);continue}
  net.loop=new Set(net.ports.map(p=>p.device)).size!==net.ports.length;
  net.ports.sort((a,b)=>b.point[1]-a.point[1]||a.point[0]-b.point[0]);
  nets.push(net);
 }
 return {nets,loose,ignored,layerId};
}
