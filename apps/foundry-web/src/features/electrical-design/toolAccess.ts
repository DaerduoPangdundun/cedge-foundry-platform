import type {Point} from "./circuit";
import type {Asset} from "./displayMeshes";
import type {SolidStudy} from "./solidRouting";

export type Side="start"|"end";
type Reading<K>=[K,number,number]; // target, gap in mm (capped at 3), intersection in mm³
type Probe={
 from:string;seat:number;point:Point;normal:Point;mesh:Asset;distant:number;
 interferences?:{body:number;mesh:Asset}[];
 fixed:Reading<number>[];variant:Reading<number>[];original:Reading<number>[];choices:Reading<string>[];
};
export type Gauge={side:Side;diameter:number;offset:number;depth:number;travel:Point;probes:Probe[]};
export type ToolAccess={
 format:"foundry.tool-access.v1";sourceSha256:string;margin:number;start:number;end:number;
 gauges:Gauge[];strict:[number,string][];choices:[string,string][];context:{body:number;meshes:Asset[]}[];
};
const check=(value:unknown)=>{if(!value)throw Error("tool")};
const vector=(v:Point)=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const digest=(x:string)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const positive=(n:number)=>Number.isFinite(n)&&n>0&&n<=5000;
const sides=["start","end"] as const;

// Reuse the shared mesh budget. Only accept a complete matrix for the same
// source solids, physical seats and alternatives. Distances come from OCCT.
export function readAccess(a:ToolAccess,s:SolidStudy,mesh:(m:Asset)=>Asset):ToolAccess {
 const {format,sourceSha256,margin,start,end}=a;
 check(format==="foundry.tool-access.v1"&&sourceSha256===s.sourceSha256&&Number.isFinite(margin)&&margin>=.01&&margin<3&&
  Array.isArray(a.gauges)&&a.gauges.length>=2&&a.gauges.length<=12&&a.gauges.length*s.rows.length<=600);
 for(const side of sides)check(Number.isInteger(a[side])&&a.gauges[a[side]]?.side===side);
 const originals=new Set(s.rows.map(r=>r.originalBody)),seats=new Set(s.seats.map(r=>r.body));
 const alternative=new Set(s.obstruction?[s.obstruction.body]:[]);
 const valid=(id:number)=>Number.isSafeInteger(id)&&id>0&&id<=s.total;
 const fixedId=(id:number)=>valid(id)&&!originals.has(id)&&!alternative.has(id);
 const keys=new Map(s.rows.flatMap(r=>r.choices.map(c=>[c.key,c.sha256] as const)));
 const unique=new Set<number>();
 check(Array.isArray(a.strict)&&a.strict.length<=s.retained+s.rows.length&&Array.isArray(a.choices)&&a.choices.length===keys.size);
 const strict=a.strict.map(([id,sha]):[number,string]=>{
  check(valid(id)&&!alternative.has(id)&&digest(sha)&&!unique.has(id));unique.add(id);return [id,sha];
 });
 const choices=a.choices.map(([key,sha]):[string,string]=>{
  check(digest(sha)&&keys.get(key)===sha&&keys.delete(key));return [key,sha];
 });
 const names=new Set(choices.map(c=>c[0]));
 const frames=new Map<string,string>(),contextIds=new Set<number>(),fixed=new Set(seats);
 function table<K>(rows:Reading<K>[],allowed:Set<K>|((key:K)=>boolean)):Reading<K>[] {
  const dense=allowed instanceof Set;
  check(Array.isArray(rows)&&(!dense||rows.length===allowed.size));
  const seen=new Set<K>();
  return rows.map(row=>{
   const [key,gap,volume]=row;
   check(Array.isArray(row)&&row.length===3&&!seen.has(key)&&(dense?allowed.has(key):allowed(key))&&
    Number.isFinite(gap)&&gap>=0&&gap<=3&&Number.isFinite(volume)&&volume>=0&&(!volume||gap<=1e-6));
   seen.add(key);return [key,gap,volume];
  });
 }
 const gauges=a.gauges.map(({side,diameter,depth,offset,travel,probes}):Gauge=>{
  check(sides.includes(side)&&positive(diameter)&&positive(depth)&&(offset===0||positive(offset))&&
    vector(travel)&&Math.hypot(...travel)<=5000&&Array.isArray(probes)&&probes.length===s.rows.length);
  const byId=new Map(s.rows.map(r=>[r.from,r]));
  return {side,diameter,depth,offset,travel,probes:probes.map(p=>{
   const {from,seat,point,normal,distant}=p,r=byId.get(from),id=side+"/"+from;
   check(r&&byId.delete(from)&&seat===(side==="start"?r.startBody:r.endBody)&&vector(point)&&
     point.every((v,i)=>v===r[side][i])&&vector(normal)&&Math.abs(Math.hypot(...normal)-1)<1e-10&&
     Math.abs(normal.reduce((v,x,i)=>v+x*travel[i],0))<1e-9&&(!frames.has(id)||frames.get(id)===normal.join())&&
     Number.isSafeInteger(distant)&&distant>=0&&Array.isArray(p.fixed)&&distant+p.fixed.length===s.retained);
   frames.set(id,normal.join());
   const nearby=table(p.fixed,fixedId),variant=table(p.variant,alternative);
   for(const [body,mm] of nearby){check(mm<3);fixed.add(body);if(!seats.has(body))contextIds.add(body)}
   for(const [body,mm] of variant)if(mm<3)contextIds.add(body);
   const hits=new Set([...nearby,...variant].filter(([, ,v])=>v>0).map(([body])=>body));
   if(p.interferences!==undefined)check(Array.isArray(p.interferences)&&p.interferences.length===hits.size);
   const interferences=p.interferences?.map(x=>{check(hits.delete(x.body));return {body:x.body,mesh:mesh(x.mesh)}});
   return {from,seat,point,normal,distant,mesh:mesh(p.mesh),fixed:nearby,variant,interferences,
    original:table(p.original,originals),choices:table(p.choices,names)};
  })};
 });
 check(fixed.size<=s.retained&&Array.isArray(a.context)&&a.context.length===contextIds.size);
 const context=a.context.map(x=>{
  check(contextIds.delete(x.body)&&Array.isArray(x.meshes)&&x.meshes.length>0&&x.meshes.length<=512);
  return {body:x.body,meshes:x.meshes.map(mesh)};
 });
 return {format,sourceSha256,margin,start,end,gauges,strict,choices,context};
}

export const stationary=(p:Probe,extra:boolean)=>extra?[...p.fixed,...p.variant]:p.fixed;
export function toolLimits(s:SolidStudy) {
 const a=s.access,denied=new Set<string>(),blocked:{from:string;side:Side;body:number}[]=[];
 if(a)for(const side of sides)for(const p of a.gauges[a[side]].probes){
  for(const [body,mm,volume] of stationary(p,!!s.obstruction?.enabled)){
   if(mm<=a.margin||volume)blocked.push({from:p.from,side,body});
  }
  // A neighbouring bar can obstruct this seat, even when both of its own ends are clear.
  for(const [key,mm,volume] of p.choices)if(mm<=a.margin||volume)denied.add(key);
 }
 const empty=s.rows.filter(r=>r.choices.every(c=>denied.has(c.key)||(s.obstruction?.enabled&&c.overlap)));
 const stops:{side:Side;from:string}[]=[];
 const unavailable=new Set(empty.flatMap(r=>r.choices.map(c=>c.key)));
 if(a&&(blocked.length||empty.length))for(const side of sides)for(const p of a.gauges[a[side]].probes){
  if(blocked.some(b=>b.side===side&&b.from===p.from)||p.choices.some(([key,d])=>d<=a.margin&&unavailable.has(key)))
   stops.push({side,from:p.from});
 }
 return {blocked,denied,empty,stops,stopped:!!(blocked.length||empty.length)};
}
