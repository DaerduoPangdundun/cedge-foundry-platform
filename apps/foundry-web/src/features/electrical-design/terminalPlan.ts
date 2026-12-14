import {parsePoint, type Branch, type Design, type Point} from "./circuit";
import {readPrimaryBinding,type PrimaryBinding} from "./primaryBinding";
import {readSolid,solidOptions,type SolidStudy,type SolidChoice} from "./solidRouting";
import {segmentDistance} from "./layout";

type Phase = Branch["phase"];
export type Terminal = {id:string; phase:Phase; side:"from"|"to"; point:Point};
export type Connection = {from:string; to:string};
export type Rules = {axis:"X"|"Y"|"Z"; lead:number; minimum:number; angle:number};
export type Selection = {origin:"rules"|"agent"|"mcp"|"fem"; picks:number[]; runId?:string};
export type Plan = {
  format:"foundry.terminal-plan.v1"; source:string; sha256?:string;
  terminals:Terminal[]; links:Connection[]; rules:Rules; primary?:PrimaryBinding;
  solid?:SolidStudy; stage:"terminals"|"links"|"design"; selected?:Selection;
};
export type Path = {points:Point[]; length:number; angle:number; phase:Phase; solid?:SolidChoice};
export type Options = ReturnType<typeof routeOptions>;

export function terminalPlan(design:Design):Plan {
  const terminals:Terminal[]=[];
  for(const branch of design.branches) {
    for(const side of ["from","to"] as const) {
      const id=branch[side].trim(), point=side==="from"?branch.start:branch.end;
      const old=terminals.find(t=>t.id===id);
      if(old && (old.side!==side || old.phase!==branch.phase || old.point.join()!==point.join()))
        throw Error("duplicate");
      if(!old)terminals.push({id,point,phase:branch.phase,side});
    }
  }
  return readPlan({format:"foundry.terminal-plan.v1",source:design.source,sha256:design.sha256,
    terminals,links:[],stage:"terminals",rules:{axis:"Y",lead:50,minimum:0,angle:160}});
}

export function validateTerminals(terminals:Terminal[], complete:boolean) {
  if(!Array.isArray(terminals)||terminals.length>200)throw Error("terminals");
  const ids=new Set<string>(), points=new Set<string>();
  for(const t of terminals) {
    if(typeof t?.id!=="string"||!t.id.trim()||t.id.trim()!==t.id||t.id.length>256||
      !["from","to"].includes(t.side)||!["A","B","C"].includes(t.phase)||
      !Array.isArray(t.point)||t.point.length!==3||!t.point.every(Number.isFinite))throw Error("terminal");
    const key=parsePoint(t.point.join(",")).map(n=>Math.round(n*1e6)).join();
    if(ids.has(t.id)||points.has(key))throw Error("duplicate");
    ids.add(t.id);points.add(key);
  }
  if(complete && (!terminals.length || (["A","B","C"] as const).some(phase=>
    terminals.reduce((s,t)=>s+(t.phase===phase?(t.side==="from"?1:-1):0),0)!==0)))
    throw Error("balance");
}

export function validateLinks(plan:Plan, complete:boolean) {
  validateTerminals(plan.terminals,true);
  if(!Array.isArray(plan.links)||plan.links.length>100)throw Error("links");
  const left=new Map(plan.terminals.map(t=>[t.id,t]));
  for(const l of plan.links) {
    const a=left.get(l.from),b=left.get(l.to);
    if(!a||!b||a.side!=="from"||b.side!=="to"||a.phase!==b.phase)throw Error("link");
    left.delete(l.from);left.delete(l.to);
  }
  if(complete && left.size)throw Error("incomplete");
}

export function readPlan(p:Plan):Plan {
  if(p?.format!=="foundry.terminal-plan.v1" || typeof p.source!=="string" || !p.source.trim() || p.source.length>256 ||
     (p.sha256!==undefined && (typeof p.sha256!=="string" || !/^[a-f0-9]{64}$/.test(p.sha256))) ||
     !["terminals","links","design"].includes(p.stage) || !Array.isArray(p.links) || p.links.length>100)
    throw Error("plan");
  const {axis,lead,minimum,angle}=p.rules;
  if(!["X","Y","Z"].includes(axis)||![lead,minimum,angle].every(Number.isFinite)||
      lead<=0||lead>1e7||minimum<0||minimum>1e7||angle<90||angle>=180)throw Error("rules");
  if(p.stage==="terminals" && !p.links.length)validateTerminals(p.terminals,false);
  else validateLinks(p,p.stage==="design");
  if(p.primary!==undefined)validateLinks(p,true);
  const solid=p.solid!==undefined?readSolid(p.solid,p):undefined;
  if(p.selected!==undefined) {
    if(p.stage!=="design"||!["agent","rules","mcp","fem"].includes(p.selected?.origin) ||
       (p.selected.origin==="fem" && (!solid||!/^fem-[a-f0-9-]{36}$/.test(p.selected.runId??""))) ||
       (p.selected.origin!=="rules" && (typeof p.selected.runId!=="string"||!p.selected.runId.trim()||p.selected.runId.length>256)))
      throw Error("selection");
    evaluate(routeOptions(p),p.selected.picks);
  }
  // Keep the application data contract closed. Never retain imported model instructions.
  return {format:p.format,source:p.source,sha256:p.sha256,stage:p.stage,
    terminals:p.terminals.map(({id,side,phase,point})=>({id,side,phase,point})),
    links:p.links.map(({from,to})=>({from,to})),rules:{axis,lead,minimum,angle},
    ...(solid?{solid}:{}),
    ...(p.primary!==undefined?{primary:readPrimaryBinding(p.primary,p.terminals)}:{}),
    ...(p.selected?{selected:{origin:p.selected.origin,picks:p.selected.picks,
      ...(p.selected.origin!=="rules"?{runId:p.selected.runId}:{})}}:{})};
}

function length(a:Point,b:Point) {
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
}

// Straight stock with parallel end runs. The bends are ideal centreline vertices.
// No mesh clearance, contact area or die compensation is inferred from this path.
function choices(a:Terminal,b:Terminal,rules:Rules):Path[] {
  const i="XYZ".indexOf(rules.axis),start=a.point,end=b.point;
  const sign=Math.sign(end[i]-start[i]),height=Math.abs(end[i]-start[i]);
  const offset=Math.hypot(...end.map((v,j)=>j===i?0:v-start[j]));
  if(height<2*rules.lead)throw Error("lead");
  if(offset===0)return [{points:[start,end],phase:a.phase,length:height,angle:180}];
  const available=height-2*rules.lead;
  const rows:Path[]=[];
  function add(angle:number,position:number) {
    const rise=angle===90?0:offset/Math.tan((180-angle)*Math.PI/180);
    if(rise>available+1e-8)return;
    const first=rules.lead+Math.max(0,available-rise)*position;
    const lo:Point=[...start],hi:Point=[...end];
    lo[i]+=sign*first;hi[i]=lo[i]+sign*rise;
    if(rows.some(r=>length(r.points[1],lo)<1e-7&&length(r.points[2],hi)<1e-7))return;
    rows.push({phase:a.phase,points:[start,lo,hi,end],angle,
      length:length(start,lo)+length(lo,hi)+length(hi,end)});
  }
  for(const angle of new Set([rules.angle,90]))for(const position of [.5,0,1])add(angle,position);
  return rows;
}

function pairDistance(a:Path,b:Path) {
  let gap=Infinity;
  for(let i=1;i<a.points.length;i++)for(let j=1;j<b.points.length;j++)
    gap=Math.min(gap,segmentDistance(a.points[i-1],a.points[i],b.points[j-1],b.points[j]));
  return gap;
}

export function routeOptions(plan:Plan) {
  if(plan.stage!=="design")throw Error("unconfirmed");
  validateLinks(plan,true);
  if(plan.solid)return solidOptions(plan,plan.solid);
  const pins=new Map(plan.terminals.map(t=>[t.id,t]));
  const rows=plan.links.map(l=>choices(pins.get(l.from)!,pins.get(l.to)!,plan.rules));
  return {rows,minimum:plan.rules.minimum,distance:pairDistance};
}

const fits=(gap:number,min:number)=>Number.isFinite(gap)&&gap>1e-6&&gap+1e-8>=min;
export function evaluate(options:Options,picks:number[]) {
  if(!Array.isArray(picks)||picks.length!==options.rows.length)throw Error("incomplete");
  const paths=options.rows.map((row,i)=>{
    if(!Number.isSafeInteger(picks[i])||!row[picks[i]])throw Error("unknown");
    return row[picks[i]];
  });
  let gap=Infinity;
  for(let i=0;i<paths.length;i++)for(let j=0;j<i;j++){
    gap=Math.min(gap,options.distance(paths[i],paths[j]));
    if(!fits(gap,options.minimum))throw Error("conflict");
  }
  return {paths,gap,length:paths.reduce((s,r)=>s+r.length,0)};
}

export type Objective="length"|"standard";
const datum=(path:Path)=>path.solid?Math.min(...path.solid.leads):length(path.points[0],path.points[1]);
const bends=(path:Path)=>path.solid?.angles.length??(path.angle===180?0:2);

// Use the same physical constraints for previews, agent proposals and saved plans.
// Count only complete assignments, retaining a feasible incumbent at the search limit.
export function solveRoutes(options:Options,objective:Objective|{microOhm:ReadonlyMap<string,number>}="length",limit=100_000) {
  const rows=options.rows, picks:number[]=[], settings=new Map<number,number>();
  let remaining=limit, feasible=0, best:number[]|undefined, score:number[]|undefined, tie="";
  const cache=new Map<number,boolean>();
  function compatible(i:number,k:number,j:number,l:number){
    const id=(i*6+k)*600+j*6+l;
    let ok=cache.get(id);
    if(ok===undefined){
      ok=fits(options.distance(rows[i][k],rows[j][l]),options.minimum);
      cache.set(id,ok);
    }
    return ok;
  }
  const dims=rows.map(row=>row.map(r=>{
    let cost=Math.round(r.length*1000);
    if(typeof objective==="object"){
      const value=r.solid&&objective.microOhm.get(r.solid.key);
      if(!value||value<=0||!Number.isFinite(value))throw Error("fem");
      cost=value;
    }
    return {cost,bends:bends(r),datum:Math.round(datum(r)*1000)};
  }));
  const order=dims.map(row=>row.map((_,k)=>k).sort((a,b)=>row[a].cost-row[b].cost||row[a].bends-row[b].bends));
  function visit(i:number,cost:number,n:number) {
    if(i===rows.length){
      feasible++;
      const rank=objective==="standard"?[n,settings.size,cost]:[cost,n,settings.size];
      const diff=score?rank[0]-score[0]||rank[1]-score[1]||rank[2]-score[2]:-1;
      if(diff>0)return;
      const key=rows[0][0].solid?picks.map((k,j)=>rows[j][k].solid!.key).sort().join("/"):picks.join("");
      if(diff<0||key<tie){score=rank;tie=key;best=picks.slice()}
      return;
    }
    for(const k of order[i]){
      if(--remaining<0)return;
      if(!picks.every((l,j)=>compatible(i,k,j,l)))continue;
      const dim=dims[i][k],count=settings.get(dim.datum)??0;
      settings.set(dim.datum,count+1);picks.push(k);
      visit(i+1,cost+dim.cost,n+dim.bends);
      picks.pop();
      if(count)settings.set(dim.datum,count);else settings.delete(dim.datum);
      if(remaining<0)return;
    }
  }
  visit(0,0,0);
  if(!best)throw Error(remaining<0?"limit":"conflict");
  return {picks:best,feasible,complete:remaining>=0,possible:rows.reduce((n,r)=>n*r.length,1)};
}
export function ruleSelection(options:Options,objective:Objective="length") {
  return solveRoutes(options,objective).picks;
}

export function routingDataset(options:Options,requestId:string) {
  // No absolute coordinates or free text are sent to a model.
  const conflicts:number[][]=[];
  const rows=options.rows.map((row,i)=>row.map((r,k)=>{
    for(let j=0;j<i;j++)for(const [l,other] of options.rows[j].entries()){
      if(!fits(options.distance(r,other),options.minimum))conflicts.push([j,l,i,k]);
      if(conflicts.length>800)throw Error("budget");
    }
    return [Number(r.length.toFixed(3)),Number(r.angle.toFixed(3)),Number(datum(r).toFixed(3))];
  }));
  const solid=options.rows[0][0].solid;
  return {requestId,rows,conflicts,...(solid?{angles:options.rows.map(row=>row.map(r=>r.solid!.angles))}:{})};
}

export function objectiveText(priority:Objective){
  return priority==="length"?"Minimize total length, then bend count, then distinct settings.":
    "Minimize total bend count, then distinct settings, then total length.";
}

export function designRequest(options:Options,requestId:string,priority:Objective) {
  const prompt=[
    "Choose one copper routing candidate for every fixed connection in order. Zero-based indices.",
    "Each row lists [length_mm,first_angle_deg,setting_mm] alternatives. 180 means straight.",
    options.rows[0][0].solid?"angles[row][choice] lists every bend. Settings are the shorter end runs. Lengths are between cuts.":
      "Each offset has two equal opposite bends. Settings are the first runs.",
    "Never combine conflicting choices [row,choice,row,choice]. Do not call tools or change connections.",
    objectiveText(priority),
    'Return only a JSON object {"requestId":"<same token>","picks":[<one integer per row>]}.',
    JSON.stringify(routingDataset(options,requestId))
  ].join("\n");
  if(prompt.length>12000)throw Error("budget");
  return prompt;
}

export function parseSelection(options:Options,requestId:string,answer:unknown) {
  const data=typeof answer==="string"?JSON.parse(answer.trim().replace(/^```json\s*([\s\S]*?)\s*```$/i,"$1")):answer;
  if(!data||typeof data!=="object"||Object.keys(data).length!==2||data.requestId!==requestId)throw Error("response");
  evaluate(options,data.picks);
  return data.picks as number[];
}
