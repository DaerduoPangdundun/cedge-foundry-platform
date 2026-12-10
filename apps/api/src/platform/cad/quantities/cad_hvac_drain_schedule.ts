import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";
import {cadHvacDrainLoads} from "./cad_hvac_drain_loads.js";

// VC Pro Engineering Data Book, part 3, §6.3, table 3-6.1. Capacities are L/h at a 1:100 slope.
export const drainSizingManual="https://www.midea.com.ua/sites/default/files/downloadables-documents/pdf/vrf-v6-service-vc-pro-engineering-data-book.pdf";
const horizontalPvc=[
  {size:25,capacity:27},{size:32,capacity:50},{size:40,capacity:88},{size:50,capacity:175},{size:63,capacity:334},
];
const round=(x:number)=>Number(x.toFixed(9));
const waterPerHour=(kw:number)=>kw*2/2.8;
type Role="single"|"shared"|"open";
type Basis="known"|"bounded"|"open"|"capacity"|"geometry";
type Size={role:Role;basis:Basis;size:number|null;flow:number|null;upperFlow:number|null};
type DrainSection={units:string[];open:string[];kw:number|null};

export function cadHvacDrainSize(section:DrainSection,frameKw:number|null,benchmark:boolean):Size{
  const {units,open,kw}=section;
  const role:Role=units.length>=2?"shared":units.length===1&&!open.length?"single":"open";
  const valid=kw!==null&&Number.isFinite(kw)&&kw>0;
  const flow=valid&&benchmark?waterPerHour(kw):null;
  const upperFlow=flow!==null&&open.length&&frameKw!==null&&Number.isFinite(frameKw)&&frameKw>=kw! ? waterPerHour(frameKw):null;
  const result={role,flow,upperFlow,size:null};
  if(role==="open")return {...result,basis:"open"};
  if(!benchmark)return {...result,basis:"geometry"};
  if(flow===null)return {...result,basis:"capacity"};
  const allowed=horizontalPvc.filter(p=>role==="single"||p.size>=40);
  const size=allowed.find(p=>flow<=p.capacity)?.size;
  if(!size)return {...result,basis:"capacity"};
  if(!open.length)return {...result,basis:"known",size};
  if(upperFlow!==null&&allowed.find(p=>upperFlow<=p.capacity)?.size===size)return {...result,basis:"bounded",size};
  return {...result,basis:"open"};
}

export const drainRoleNames:Record<Role,string>={single:"单机支管",shared:"共用管",open:"接法待核"};
export const drainBasisNames:Record<Basis,string>={known:"按已接室内机",bounded:"按本层负荷上下限",open:"上游接法待核",capacity:"制冷量或表档待核",geometry:"按图示接法"};
type Amounts={drawn:number;gap:number;total:number};
type Group={role:Role;basis:Basis;size:number|null;count:number;plan:Amounts;expanded:Amounts|null};
const amounts=():Amounts=>({drawn:0,gap:0,total:0});
function add(into:Amounts,drawn:number,gap:number){
  into.drawn+=drawn;into.gap+=gap;into.total+=drawn+gap;
}
function rounded(a:Amounts):Amounts{return {drawn:round(a.drawn),gap:round(a.gap),total:round(a.total)};}

export function cadHvacDrainSchedule(t:CadHvacTakeoff){
  const network=t.condensateNetwork,eq=network?.equipment;
  if(!network||!eq)return;
  const definition=eq.commonDefinition;
  const benchmark=!!definition&&/美的|midea/iu.test(definition.name);
  const captions=new Map(t.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption]));
  const repeats=new Map(t.floorScenario?.views.map(v=>[v.frame,v]));
  const wholeInventory=t.checks.indoorMatched===eq.rows.length&&t.checks.indoorSymbols===eq.rows.length&&eq.rows.every(r=>r.frame!==null);
  const floors=network.networks.flatMap(n=>{
    const flow=cadHvacDrainLoads(n,eq);
    if(!flow)return [];
    const units=eq.rows.filter(u=>u.frame===n.frame),view=repeats.get(n.frame);
    const frameKw=wholeInventory&&units.length===view?.quantities.indoorUnits&&units.every(u=>u.capacityLabel&&u.capacityKw!==null)?
      round(units.reduce((a,u)=>a+u.capacityKw!,0)):null;
    return [{n,flow,label:captions.get(n.frame)??n.frame,floors:view?.floors,frameKw,
      sizes:flow.sections.map(e=>cadHvacDrainSize(e,frameKw,benchmark))}];
  }).sort((a,b)=>(a.floors?.[0]??Infinity)-(b.floors?.[0]??Infinity)||a.n.frame.localeCompare(b.n.frame));
  if(!floors.length)return;
  const canExpand=floors.every(f=>f.floors?.length),groups=new Map<string,Group>(),plan=amounts(),expanded=canExpand?amounts():null;
  for(const floor of floors)for(const [i,e] of floor.flow.sections.entries()){
    const {role,basis,size}=floor.sizes[i]!,key=[role,basis,size].join("/");
    let group=groups.get(key);
    if(!group){group={role,basis,size,count:0,plan:amounts(),expanded:canExpand?amounts():null};groups.set(key,group);}
    const drawn=e.joinTo?0:e.length,gap=e.joinTo?e.length:0;
    group.count++;add(group.plan,drawn,gap);add(plan,drawn,gap);
    if(expanded&&group.expanded){const copies=floor.floors!.length;add(group.expanded,drawn*copies,gap*copies);add(expanded,drawn*copies,gap*copies);}
  }
  const complete=network.unassigned.length===0&&floors.length===network.networks.length&&t.condensateRoutes!==undefined&&
    Math.abs(Number(t.condensateRoutes.routeMeters)-plan.drawn)<0.00001;
  const sorted=[...groups.values()].sort((a,b)=>(a.size??Infinity)-(b.size??Infinity)||a.role.localeCompare(b.role)||Number(b.basis==="known")-Number(a.basis==="known")||a.basis.localeCompare(b.basis));
  return {floors,groups:sorted.map(g=>({...g,plan:rounded(g.plan),expanded:g.expanded&&rounded(g.expanded)})),
    plan:rounded(plan),expanded:expanded&&rounded(expanded),floorCount:new Set(floors.flatMap(f=>f.floors??[])).size,
    complete,benchmark,definition:benchmark?definition:undefined};
}
export type CadDrainSchedule=NonNullable<ReturnType<typeof cadHvacDrainSchedule>>;
