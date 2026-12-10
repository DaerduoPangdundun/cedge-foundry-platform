import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";
import {cadHvacDrainSize,type CadDrainSchedule} from "./cad_hvac_drain_schedule.js";

type Floor=CadDrainSchedule["floors"][number];
type Equipment=NonNullable<NonNullable<CadHvacTakeoff["condensateNetwork"]>["equipment"]>["rows"][number];
type Edit={kind:"bridge"|"trim";route:string;end:0|1;node:number;meters:number;proof:string[];unit?:Equipment};
const round=(n:number)=>Number(n.toFixed(9));

function floorEdits(f:Floor,terminals:Equipment[]){
  const p=f.n.plan!,edits=new Map<string,Edit>();
  const incidents=new Map<number,typeof p.sections>();
  for(const [i,e] of p.sections.entries())for(const node of [i+1,e.parent]){
    const edges=incidents.get(node)??[];edges.push(e);incidents.set(node,edges);
  }
  const busy=new Set(p.loads.map(l=>l.node));
  for(const tip of p.openEnds){
    const leaf=f.flow.sections[tip.node-1];
    // An open route appearing at both ends cannot be identified by its handle alone downstream.
    if(!leaf||leaf.joinTo||leaf.route!==tip.route||busy.has(tip.node)||incidents.get(tip.node)?.length!==1||
      p.openEnds.some(o=>o!==tip&&o.route===tip.route))continue;
    const candidates=terminals.filter(u=>u.status==="no_face_contact"&&!u.contact&&u.nearContact?.route===tip.route&&u.nearContact.end===tip.end);
    if(candidates.length===1){
      const u=candidates[0]!,c=u.nearContact!;
      edits.set(tip.route,{kind:"bridge",...tip,meters:c.gapMeters,proof:[u.equipment,c.face],unit:u});
      continue;
    }
    if(candidates.length||leaf.length>.0100001||busy.has(leaf.parent))continue;
    const junction=incidents.get(leaf.parent)??[];
    const continuation=junction.some(e=>!e.joinTo&&e.route===tip.route&&
      ((Math.abs(e.nearMeters-leaf.nearMeters)<1e-8&&Math.abs(e.farMeters-leaf.farMeters)>1e-8)||
       Math.abs(e.farMeters-leaf.nearMeters)<1e-8));
    const touching=[...new Set(junction.filter(e=>!e.joinTo&&e.route!==tip.route).map(e=>e.route))];
    if(junction.length>=3&&continuation&&touching.length)
      edits.set(tip.route,{kind:"trim",...tip,meters:leaf.length,proof:touching});
  }
  return edits;
}

/** Optional plan interpretation. Source lengths and confirmed equipment contacts are preserved in the base schedule. */
export function cadHvacDrainConnectionScenario(t:CadHvacTakeoff,s:CadDrainSchedule){
  const eq=t.condensateNetwork?.equipment;
  if(!eq)return;
  const editsByFloor=s.floors.map(f=>floorEdits(f,eq.rows.filter(u=>u.frame===f.n.frame)));
  if(!editsByFloor.some(e=>e.size))return;
  const changes:{floor:string;circle:string;copies:number|null;edit:Edit}[]=[];
  const remaining:{floor:string;unit:string;copies:number|null}[]=[];
  const intervals=new Map<string,Map<number,{size:number|null;meters:number;reason:string}>>();
  const groups=new Map<string,{role:ReturnType<typeof cadHvacDrainSize>["role"];size:number|null;plan:number;expanded:number|null}>();
  const add=(v:ReturnType<typeof cadHvacDrainSize>,meters:number,copies:number|null)=>{
    const key=v.role+"/"+v.size,group=groups.get(key)??{role:v.role,size:v.size,plan:0,expanded:s.expanded?0:null};
    group.plan+=meters;if(group.expanded!==null&&copies!==null)group.expanded+=meters*copies;groups.set(key,group);
  };
  for(const [fi,f] of s.floors.entries()){
    const edits=editsByFloor[fi]!,copies=f.floors?.length??null;
    const rows=new Map<number,{size:number|null;meters:number;reason:string}>();intervals.set(f.n.circle,rows);
    const assumed=new Set<string>();
    for(const edit of edits.values()){
      changes.push({floor:f.label,circle:f.n.circle,copies,edit});
      if(edit.unit){
        const u=edit.unit;assumed.add(u.equipment);
        add(cadHvacDrainSize({units:[u.equipment],open:[],kw:u.capacityKw},f.frameKw,s.benchmark),edit.meters,copies);
      }
    }
    for(const unit of f.flow.unplaced)if(!assumed.has(unit))remaining.push({floor:f.label,unit,copies});
    for(const [i,e] of f.flow.sections.entries()){
      const applied=e.open.flatMap(h=>edits.has(h)?[edits.get(h)!]:[]);
      if(!applied.length){add(f.sizes[i]!,e.length,copies);continue;}
      const explanation=applied.map(v=>(v.unit?"补接 "+v.unit.equipment:"修剪管尾")+" · "+v.route).join(" / ");
      if(applied.some(v=>v.kind==="trim"&&v.node===i+1)){
        rows.set(i,{size:null,meters:0,reason:explanation});continue;
      }
      const extra=applied.flatMap(v=>v.unit?[v.unit]:[]);
      const kw=e.kw!==null&&extra.every(u=>u.capacityKw!==null)?round(e.kw+extra.reduce((a,u)=>a+u.capacityKw!,0)):null;
      const v=cadHvacDrainSize({units:[...e.units,...extra.map(u=>u.equipment)],open:e.open.filter(h=>!edits.has(h)),kw},f.frameKw,s.benchmark);
      add(v,e.length,copies);rows.set(i,{size:v.size,meters:e.length,reason:explanation});
    }
  }
  const sorted=[...groups.values()].map(g=>({...g,plan:round(g.plan),expanded:g.expanded===null?null:round(g.expanded)}))
    .sort((a,b)=>(a.size??Infinity)-(b.size??Infinity)||a.role.localeCompare(b.role));
  return {changes,remaining,intervals,groups:sorted,plan:round(sorted.reduce((a,g)=>a+g.plan,0)),
    expanded:s.expanded?round(sorted.reduce((a,g)=>a+g.expanded!,0)):null};
}
export type CadDrainConnectionScenario=NonNullable<ReturnType<typeof cadHvacDrainConnectionScenario>>;
