import type {BufferedStepPart} from "../cad-platform/workspace/cadProjectTools";
import {decodeMeshes,type Asset,type Part} from "./displayMeshes";

type Route = {body:number; pole:number; start:string; end:string; pieces:number[]; holes:number; areas:[number,number]};
type Device = {tag:string; model:string; routed:boolean};
type Clash = {a:number; b:number; mm3:number};
export type CabinetView = "assembly" | "copper" | "route" | "issues";
export type Cabinet = {
  format:"foundry.cabinet.v1"; source:string; sha256:string; assets:Asset[]; parts:Part[];
  routes:Route[]; issues:Clash[]; contacts:number; devices:Device[];
};
export type CabinetStudy = {record:Cabinet; meshes:BufferedStepPart[]};
const conductor = new Set(["copper","block","bus"]);
const label = (s:unknown) => typeof s==="string" && !!s.trim() && s.length<=160;
const nat = (n:number,limit:number) => Number.isSafeInteger(n) && n>0 && n<=limit;
const measure = (n:number) => Number.isFinite(n) && n>0 && n<1e9;
export function readCabinet(c:Cabinet):CabinetStudy {
  if(c?.format!=="foundry.cabinet.v1" || !label(c.source) || !/\.st(e)?p$/i.test(c.source) ||
    typeof c.sha256!=="string" || !/^[0-9a-f]{64}$/.test(c.sha256) ||
    !Array.isArray(c.parts) || !nat(c.parts.length,1200) ||
    !Array.isArray(c.assets) || !nat(c.assets.length,c.parts.length) ||
    !Array.isArray(c.routes) || !nat(c.routes.length,400) ||
    !Array.isArray(c.issues) || c.issues.length>1200 || !nat(c.contacts,4000) ||
    !Array.isArray(c.devices) || !nat(c.devices.length,c.parts.length)) throw Error("Cabinet");
  const validId=(i:number)=>nat(i,c.parts.length);
  const groups=new Set(c.parts.map(p=>p.group));
  if(c.devices.some(d=>!label(d.tag)||!label(d.model)||typeof d.routed!=="boolean"||!groups.has(d.tag)) ||
    new Set(c.devices.map(d=>d.tag)).size!==c.devices.length) throw Error("Cabinet devices");
  const endpoints=new Set([...c.devices.filter(d=>d.routed).map(d=>d.tag),...c.parts.filter(p=>p.role==="bus").map(p=>p.name)]);
  for(const r of c.routes){
    if(!validId(r.body)||c.parts[r.body-1].role!=="copper"||!nat(r.pole,4)||
      !endpoints.has(r.start)||!endpoints.has(r.end)||r.start===r.end||!nat(r.holes,8)||
      !Array.isArray(r.areas)||r.areas.length!==2||!r.areas.every(measure)||
      !Array.isArray(r.pieces)||!nat(r.pieces.length,3)||r.pieces[0]!==r.body||
      r.pieces.some(i=>!validId(i)||!conductor.has(c.parts[i-1].role))) throw Error("Cabinet link");
  }
  if(new Set(c.routes.map(r=>r.body)).size!==c.routes.length||
    c.issues.some(h=>!validId(h.a)||!validId(h.b)||h.a===h.b||!measure(h.mm3))) throw Error("Cabinet contacts");
  return {record:c,meshes:decodeMeshes(c)};
}

export function cabinetParts(study:CabinetStudy,view:CabinetView,index:number,door:boolean,issue:number){
  const {record:c,meshes}=study;
  const route=c.routes[index], hit=c.issues[issue];
  const result:BufferedStepPart[]=[];
  for(const [i,p] of c.parts.entries()){
    const selected=route.pieces.includes(i+1);
    if(view==="assembly" && !door && p.hide) continue;
    if(view==="copper" && !conductor.has(p.role)) continue;
    if(view==="issues" && hit?.a!==i+1 && hit?.b!==i+1) continue;
    if(view==="route" && !selected && p.group!==route.start && p.group!==route.end) continue;
    const m=meshes[i];
    if(view==="issues" && hit?.b===i+1) result.push({...m,color:[.92,.27,.13]});
    else if(view==="route" && p.role==="cover") result.push({...m,opacity:.14});
    else if(view==="route" && selected) result.push({...m,color:[.98,.53,.18]});
    else result.push(m);
  }
  return result;
}

// An imported contact survey has only one confirmed landing per bar. Keep it
// separate from generated links so no second landing or phase is invented.
type Survey = {
  format:"foundry.step-contacts.v1"; source:string; sha256:string; total:number; repaired:number;
  assets:Asset[]; parts:(Part&{originalId:number})[];
  connections:{bar:number; bushing:number; phase:"A"|"B"|"C"|null; area:number;
    housing:number|null; distance:number; near:{body:number;volume:number}[]}[];
};
export type ContactStudy = {record:Survey;meshes:BufferedStepPart[]};
export function readContacts(c:Survey):ContactStudy {
  if(c?.format!=="foundry.step-contacts.v1"||!label(c.source)||!/\.(step|stp)$/i.test(c.source)||
    typeof c.sha256!=="string"||!/^[0-9a-f]{64}$/.test(c.sha256)||!nat(c.total,1200)||!nat(c.repaired,c.total)||
    !Array.isArray(c.parts)||!nat(c.parts.length,c.total)||!Array.isArray(c.assets)||!nat(c.assets.length,c.parts.length)||
    !Array.isArray(c.connections)||!nat(c.connections.length,c.parts.length)) throw Error("Contact survey");
  const roles=new Map(c.parts.map(p=>[p.originalId,p.role]));
  if(roles.size!==c.parts.length||c.parts.some(p=>!nat(p.originalId,c.total))||
    new Set(c.connections.map(r=>r.bar)).size!==c.connections.length) throw Error("Survey identities");
  for(const r of c.connections){
    if(roles.get(r.bar)!=="copper"||roles.get(r.bushing)!=="bushing"||
      (r.housing!==null&&roles.get(r.housing)!=="housing")||
      !["A","B","C",null].includes(r.phase)||!measure(r.area)||!measure(r.distance)||
      !Array.isArray(r.near)||r.near.length>c.total||
      r.near.some(n=>!nat(n.body,c.total)||!Number.isFinite(n.volume)||n.volume<0||n.volume>1e10))
      throw Error("Invalid measured contact");
  }
  const meshes=decodeMeshes(c).map((m,i)=>({...m,name:"body-"+c.parts[i].originalId}));
  return {record:c,meshes};
}
