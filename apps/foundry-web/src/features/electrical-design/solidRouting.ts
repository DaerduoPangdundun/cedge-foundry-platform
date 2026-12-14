import limits from "#shared/electrical-limits" with {type:"json"};
import {decodeMeshes,type Asset as Mesh} from "./displayMeshes";
import {readAccess,toolLimits,type ToolAccess} from "./toolAccess";
import type {Point} from "./circuit";
import type {Plan,Path,Terminal} from "./terminalPlan";

export type SolidChoice={
 key:string;sha256:string;angles:number[];leads:number[];length:number;diameter:number;radius:number;
 areas:number[];volume:number;overlap:number;mesh:Mesh;
};
type Row={
 from:string;to:string;phase:Terminal["phase"];start:Point;end:Point;startBody:number;endBody:number;
 originalBody:number;originalVolume:number;originalMesh:Mesh;choices:SolidChoice[];
};
export type SolidStudy={
 sourceSha256:string;total:number;retained:number;rows:Row[];pairs:[string,string,number][];
 access?:ToolAccess;seats:{body:number;mesh:Mesh}[];obstruction?:{body:number;sha256:string;enabled:boolean};
};

function requireValid(ok:boolean):asserts ok {if(!ok)throw Error("solid")}
const digest=(s:string)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const dimension=(n:number)=>Number.isFinite(n)&&n>0&&n<1e12;
const pairKey=(a:string,b:string)=>a<b?a+":"+b:b+":"+a;
const same=(a:Point,b:Point)=>Array.isArray(a)&&a.length===3&&a.every((x,i)=>x===b[i]);
const decoded=new WeakMap<Mesh,ReturnType<typeof decodeMeshes>[number]>();
export function partFor(mesh:Mesh){
 const part=decoded.get(mesh);
 if(!part)throw Error("mesh");
 return part;
}

// Only the native compiler measures the solids. These meshes are for display.
// Reuse decoded geometry when editing a validated plan without serialising it.
export function readSolid(s:SolidStudy,p:Plan):SolidStudy{
 requireValid(digest(s.sourceSha256)&&s.sourceSha256===p.sha256&&Number.isSafeInteger(s.total)&&
   Number.isSafeInteger(s.retained)&&s.retained>0&&s.total>=s.retained+p.terminals.length/2&&
   Array.isArray(s.rows)&&s.rows.length>0&&s.rows.length*2===p.terminals.length&&Array.isArray(s.seats));
 const validId=(i:number)=>Number.isSafeInteger(i)&&i>0&&i<=s.total;
 const pins=new Map(p.terminals.map(t=>[t.id,t]));
 const assigned=new Map(p.links.map(l=>[l.from,l.to]));
 const owners=new Map<string,string>(),seen=new Set<string>(),seats=new Set<number>(),originals=new Set<number>();
 const assets:Mesh[]=[];
 let size=0,expected=0;
 function mesh(m:Mesh):Mesh{
  requireValid(typeof m.v==="string"&&typeof m.t==="string");
  size+=m.v.length+m.t.length;
  requireValid(size<=limits.fileBytes);
  if(decoded.has(m))return m;
  const asset=Object.freeze({v:m.v,t:m.t});
  assets.push(asset);return asset;
 }
 const rows=s.rows.map(r=>{
  const a=pins.get(r.from),b=pins.get(r.to);
  requireValid(!!a&&!!b&&a.side==="from"&&b.side==="to"&&a.phase===r.phase&&b.phase===r.phase&&
    same(r.start,a.point)&&same(r.end,b.point)&&(!assigned.has(r.from)||assigned.get(r.from)===r.to)&&
    validId(r.originalBody)&&!originals.has(r.originalBody)&&validId(r.startBody)&&validId(r.endBody)&&
    dimension(r.originalVolume)&&Array.isArray(r.choices)&&r.choices.length>0&&r.choices.length<=6);
  pins.delete(r.from);pins.delete(r.to);seats.add(r.startBody);seats.add(r.endBody);originals.add(r.originalBody);
  expected+=owners.size*r.choices.length;
  const choices=r.choices.map(c=>{
   requireValid(typeof c.key==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(c.key)&&!owners.has(c.key)&&
    digest(c.sha256)&&!seen.has(c.sha256)&&Array.isArray(c.angles)&&[2,3].includes(c.angles.length)&&
    c.angles.every(n=>Number.isFinite(n)&&n>=90&&n<180)&&
    (c.angles.length===2?c.angles[0]===c.angles[1]:Math.abs(Math.abs(c.angles[0]-c.angles[2])-(180-c.angles[1]))<1e-6)&&
    [c.leads,c.areas].every(a=>Array.isArray(a)&&a.length===2&&a.every(dimension))&&
    [c.length,c.diameter,c.radius,c.volume].every(dimension)&&c.radius>c.diameter/2&&
    (c.overlap===0||(s.obstruction!==undefined&&dimension(c.overlap))));
   owners.set(c.key,r.from);seen.add(c.sha256);
   const {key,sha256,angles,leads,length,diameter,radius,areas,volume,overlap}=c;
   return {key,sha256,angles,leads,length,diameter,radius,areas,volume,overlap,mesh:mesh(c.mesh)};
  });
  const {from,to,phase,start,end,startBody,endBody,originalBody,originalVolume}=r;
  return {from,to,phase,start,end,startBody,endBody,originalBody,originalVolume,originalMesh:mesh(r.originalMesh),choices};
 });
 requireValid(!pins.size&&s.seats.length===seats.size&&s.retained>=seats.size&&Array.isArray(s.pairs)&&s.pairs.length===expected);
 const used=new Set<string>();
 const pairs=s.pairs.map((pair):[string,string,number]=>{
  requireValid(Array.isArray(pair)&&pair.length===3);
  const [a,b,d]=pair,k=pairKey(a,b);
  requireValid(owners.has(a)&&owners.has(b)&&owners.get(a)!==owners.get(b)&&!used.has(k)&&Number.isFinite(d)&&d>=0);
  used.add(k);return [a,b,d];
 });
 const obstruction=s.obstruction;
 if(obstruction!==undefined)requireValid(validId(obstruction.body)&&!seats.has(obstruction.body)&&!originals.has(obstruction.body)&&
   s.total>s.retained+rows.length&&digest(obstruction.sha256)&&typeof obstruction.enabled==="boolean");
 const context=s.seats.map(x=>{
  requireValid(seats.delete(x.body)&&!originals.has(x.body));return {body:x.body,mesh:mesh(x.mesh)};
 });
 const access=s.access===undefined?undefined:readAccess(s.access,s,mesh);
 if(assets.length){
  const parts=decodeMeshes({assets,parts:assets.map((_,asset)=>({asset,role:"copper",name:"part",group:"study",
   origin:[0,0,0],color:[1,1,1],hide:false}))},"Y");
  assets.forEach((m,i)=>decoded.set(m,parts[i]));
 }
 return {sourceSha256:s.sourceSha256,total:s.total,retained:s.retained,rows,pairs,seats:context,...(access?{access}:{}),
  ...(obstruction?{obstruction:{body:obstruction.body,sha256:obstruction.sha256,enabled:obstruction.enabled}}:{})};
}

export function solidOptions(plan:Plan,study:SolidStudy) {
 const {blocked,denied}=toolLimits(study);
 if(blocked.length)throw Error("tool");
 const byStart=new Map(study.rows.map(r=>[r.from,r])),pins=new Map(plan.terminals.map(t=>[t.id,t]));
 const rows=plan.links.map(l=>{
  const r=byStart.get(l.from),a=pins.get(l.from)!,b=pins.get(l.to)!;
  if(study.sourceSha256!==plan.sha256||r?.to!==l.to||r.phase!==a.phase||!same(r.start,a.point)||!same(r.end,b.point))throw Error("solid");
  const clear=r.choices.filter(c=>!study.obstruction?.enabled||!c.overlap);
  if(!clear.length)throw Error("obstruction");
  const choices=clear.filter(c=>!denied.has(c.key));
  if(!choices.length)throw Error("tool");
  return choices.map((c):Path=>({phase:r.phase,points:[r.start,r.end],angle:c.angles[0],length:c.length,solid:c}));
 });
 const gaps=new Map(study.pairs.map(([a,b,d])=>[pairKey(a,b),d]));
 return {rows,minimum:plan.rules.minimum,distance:(a:Path,b:Path)=>{
  const gap=gaps.get(pairKey(a.solid!.key,b.solid!.key));
  if(gap===undefined)throw Error("pair");return gap;
 }};
}
