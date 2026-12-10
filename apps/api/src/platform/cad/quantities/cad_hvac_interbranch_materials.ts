import {z} from "zod";
import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";
import {cadHvacBranchSections,cadHvacCoincidentConnection,type CadHvacCoincidentConnection,type CadHvacFittingOverlap} from "./cad_hvac_branch_sizing.js";
import type {BranchCrossing} from "./cad_hvac_branch_crossings.js";
import type {CadHvacTerminalJunction} from "./cad_hvac_terminal_junctions.js";
import type {CadHvacTerminalRouteAlignment} from "./cad_hvac_terminal_route_alignment.js";
import type {CadHvacRepeatedPlanConnection} from "./cad_hvac_repeated_plan_connections.js";

export const cadHvacMeasuredLinkSummarySchema=z.strictObject({
  count:z.number().int().positive().max(3000),routeMeters:z.number().positive(),pairedCopper:z.boolean(),
  tableInsulation:z.strictObject({ruleCount:z.number().int().positive().max(80),
    gasMm:z.number().positive().optional(),liquidMm:z.number().positive().optional()}).optional(),
});
type Inputs=Pick<CadHvacTakeoff,"branchSizing"|"pipeSizing">;
const rounded=(v:number)=>Number(v.toFixed(9));
export function cadHvacCapacityRules(pipeSizing:Inputs["pipeSizing"],minimum=0,exact=false){
  if(pipeSizing?.tables.length!==1)return [];
  const rules=pipeSizing.tables[0]!.rules.flatMap(r=>r.selector.kind==="total_capacity_kw"?[{...r.selector,gas:r.gasMm,liquid:r.liquidMm,
    condition:r.conditionHandle,gasHandle:r.gasHandle,liquidHandle:r.liquidHandle}]:[])
    .filter(r=>r.belowKw===null||r.belowKw>minimum).sort((a,b)=>a.minimumKw-b.minimumKw);
  if(exact){const matching=rules.filter(r=>r.minimumKw<=minimum);return matching.length===1?matching:[];}
  if(!rules.length||rules[0]!.minimumKw>minimum||rules.at(-1)!.belowKw!==null||
    rules.some((r,i)=>r.belowKw!==null&&r.belowKw<=r.minimumKw||i>0&&rules[i-1]!.belowKw!==r.minimumKw))return [];
  return rules;
}

/** Unknown loads can use a common material property only across an exhaustive, disjoint capacity schedule. */
export function cadHvacMeasuredLinkSummary({branchSizing,pipeSizing}:Inputs):z.infer<typeof cadHvacMeasuredLinkSummarySchema>|undefined{
  const links=branchSizing?.measuredLinks;
  if(!links?.length)return;
  const notes=branchSizing?.materialNotes,summary={count:links.length,routeMeters:Number(links.reduce((n,l)=>n+l.meters,0).toFixed(9)),pairedCopper:!!notes};
  const bands=notes?.insulation;
  const rules=cadHvacCapacityRules(pipeSizing);
  if(!bands||!rules.length)return summary;
  function commonThickness(side:"gas"|"liquid"){
    const thickness=new Set(rules.map(r=>r[side]<=bands!.thresholdMm?bands!.lowerMm:bands!.upperMm));
    return thickness.size===1?[...thickness][0]:undefined;
  }
  const gasMm=commonThickness("gas"),liquidMm=commonThickness("liquid");
  return gasMm||liquidMm?{...summary,tableInsulation:{ruleCount:rules.length,...(gasMm?{gasMm}:{}),...(liquidMm?{liquidMm}:{})}}:summary;
}

type Unit={equipment:string;label:string;kw:number};
type Child={to:string;outlet:1|2;terminal?:Unit;crossing?:BranchCrossing;junction?:CadHvacTerminalJunction;overlap?:CadHvacFittingOverlap;planLink?:CadHvacRepeatedPlanConnection;alignment?:CadHvacTerminalRouteAlignment;coincidence?:CadHvacCoincidentConnection};
type Scope=Inputs&Pick<CadHvacTakeoff,"terminalContacts">;
type Rules=ReturnType<typeof cadHvacCapacityRules>;
type Bands=NonNullable<NonNullable<CadHvacTakeoff["branchSizing"]>["materialNotes"]>["insulation"];
function commonSide(rules:Rules,side:"gas"|"liquid",bands:Bands){
  const sizes=[...new Set(rules.map(r=>r[side]))],diameterMm=sizes.length===1?sizes[0]:undefined;
  const bandsUsed=new Set(bands?sizes.map(mm=>mm<=bands.thresholdMm?"lower" as const:"upper" as const):[]);
  const band=bandsUsed.size===1?[...bandsUsed][0]:undefined;
  return {diameterMm,band,insulationMm:band==="lower"?bands!.lowerMm:band==="upper"?bands!.upperMm:undefined};
}
/** Every reached indoor unit contributes a minimum load. Open outlets may supply additional units. */
export function cadHvacOpenCapacitySections({branchSizing,pipeSizing,terminalContacts}:Scope){
  const network=branchSizing?.openNetwork;
  if(!branchSizing||(!network&&!branchSizing.portRuns?.some(r=>r.port===0)))return [];
  const children=new Map<string,Child[]>(),units=new Map(terminalContacts?.rows.map(u=>[u.equipment,u]));
  const add=(frame:string,from:string,child:Child)=>{
    const key=frame+"/"+from,list=children.get(key)??[];list.push(child);children.set(key,list);
  };
  for(const s of cadHvacBranchSections(branchSizing)){
    if(s.target==="fitting"){add(s.frame,s.from,{to:s.to,outlet:s.outlet});continue;}
    const unit=units.get(s.to);
    const last=s.spans.at(-1);
    if(unit?.frame===s.frame&&unit.contact&&last&&unit.contact.route===last.route&&unit.capacityKw===s.capacityKw&&
      (!unit.contact.penetration||Math.abs(unit.contact.penetration.stationMeters-last.toMeters)<=1e-8)&&
      s.equipment.length===1&&s.equipment[0]===s.to&&s.capacityLabels.length===1&&unit.capacityLabel===s.capacityLabels[0])
      add(s.frame,s.from,{to:s.to,outlet:s.outlet,terminal:{equipment:s.to,label:unit.capacityLabel!,kw:s.capacityKw}});
  }
  const measured=(branchSizing.measuredLinks??[]).map(r=>({...r,coincidence:cadHvacCoincidentConnection(r)}));
  for(const s of measured)add(s.frame,s.from,{to:s.to,outlet:s.outlet,coincidence:s.coincidence});
  for(const s of network?.contacts??[])add(s.frame,s.from,{to:s.to,outlet:s.outlet});
  for(const overlap of branchSizing.overlappingFittingPorts??[])add(overlap.frame,overlap.from,{to:overlap.to,outlet:overlap.outlet,overlap});
  const outgoing=branchSizing.crossingLinks??[];
  for(const c of outgoing)add(c.frame,c.from,{to:c.to,outlet:c.outlet,crossing:c});
  const planLinks=branchSizing.repeatedPlanLinks??[];
  for(const planLink of planLinks)add(planLink.frame,planLink.from,{to:planLink.to,outlet:planLink.outlet,planLink});
  const portRuns=branchSizing.portRuns??[];
  for(const junction of branchSizing.terminalJunctions??[]){
    const {frame,from,outlet,equipment,stemRoute,tailRoute,capacityLabel}=junction,u=units.get(equipment);
    const tail=branchSizing.tails?.find(r=>r.frame===frame&&r.equipment===equipment);
    const port=portRuns.find(r=>r.frame===frame&&r.from===from&&r.port===outlet);
    if(!u?.capacityKw||u.frame!==frame||u.capacityLabel!==capacityLabel||!u.contact||!tail||u.contact.route!==tail.spans[0]?.route||
      tail.spans.at(-1)?.route!==tailRoute||port?.spans.at(-1)?.route!==stemRoute)continue;
    add(frame,from,{to:equipment,outlet,terminal:{equipment,label:capacityLabel,kw:u.capacityKw},junction});
  }
  for(const alignment of branchSizing.terminalRouteLinks??[]){
    const {frame,from,outlet,equipment,capacityLabel}=alignment,u=units.get(equipment);
    if(!u?.capacityKw||u.frame!==frame||u.capacityLabel!==capacityLabel||!(alignment.kind==="overlaid_terminal"?u.contact?.route===alignment.stub:u.status==="no_face_contact"&&!u.contact))continue;
    add(frame,from,{to:equipment,outlet,terminal:{equipment,label:capacityLabel,kw:u.capacityKw},alignment});
  }
  const crossedOutlets=outgoing.flatMap(c=>{
    const run=portRuns.find(r=>r.frame===c.frame&&r.from===c.from&&r.port===c.outlet&&r.spans.at(-1)?.route===c.outletPipe);
    return run?[{...run,kind:"port_outlet" as const,to:c.to,circles:[] as string[],crossing:c}]:[];
  });
  const planOutlets=planLinks.flatMap(planLink=>{
    const run=portRuns.find(r=>r.frame===planLink.frame&&r.from===planLink.from&&r.port===planLink.outlet&&r.spans.at(-1)?.route===planLink.outletPipe);
    return run?[{...run,kind:"plan_outlet" as const,to:planLink.to,circles:[] as string[],planLink}]:[];
  });
  const routes=[...measured.map(r=>({...r,kind:"branch" as const,circles:[] as string[]})),
    ...(network?.inlets??[]).map(r=>({...r,kind:"inlet" as const,outlet:null})),
    ...portRuns.filter(r=>r.port===0).map(r=>({...r,kind:"port_inlet" as const,to:r.spans.at(-1)!.route,circles:[] as string[]})),...crossedOutlets,...planOutlets];
  return routes.map(route=>{
    const reached:Unit[]=[],fittings=new Set<string>(),labels=new Set<string>(),equipment=new Set<string>();
    const crossings=new Set<BranchCrossing>(route.kind==="port_outlet"?[route.crossing]:[]),junctions=new Set<CadHvacTerminalJunction>();
    const overlaps=new Set<CadHvacFittingOverlap>(),plans=new Set<CadHvacRepeatedPlanConnection>(route.kind==="plan_outlet"?[route.planLink]:[]);
    const alignments=new Set<CadHvacTerminalRouteAlignment>();
    const coincidences=new Set<CadHvacCoincidentConnection>(route.kind==="branch"&&route.coincidence?[route.coincidence]:[]);
    let closed=true,sound=true;
    function visit(h:string){
      if(fittings.has(h)){sound=false;return;}
      fittings.add(h);
      const next=children.get(route.frame+"/"+h)??[];
      if(new Set(next.map(c=>c.outlet)).size!==next.length){sound=false;return;}
      if(next.length!==2)closed=false;
      for(const c of next){
        if(c.crossing)crossings.add(c.crossing);
        if(c.overlap)overlaps.add(c.overlap);
        if(c.planLink)plans.add(c.planLink);
        if(c.alignment)alignments.add(c.alignment);
        if(c.coincidence)coincidences.add(c.coincidence);
        if(c.junction){junctions.add(c.junction);if(c.junction.kind==="tee"&&!c.junction.closedPlan)closed=false;}
        const u=c.terminal;
        if(!u){visit(c.to);continue;}
        if(equipment.has(u.equipment)||labels.has(u.label)){sound=false;continue;}
        reached.push(u);labels.add(u.label);equipment.add(u.equipment);
      }
    }
    visit(route.kind==="port_inlet"?route.from:route.to);
    const supported=sound?reached:[],minimumKw=rounded(supported.reduce((n,u)=>n+u.kw,0)),complete=sound&&closed&&supported.length>0;
    const rules=cadHvacCapacityRules(pipeSizing,minimumKw,complete);
    const notes=branchSizing!.materialNotes,bands=notes?.insulation;
    return {...route,minimumKw,complete,units:supported,descendantFittings:sound?[...fittings]:[],crossings:sound?[...crossings]:[],junctions:sound?[...junctions]:[],overlaps:sound?[...overlaps]:[],plans:sound?[...plans]:[],alignments:sound?[...alignments]:[],coincidences:sound?[...coincidences]:[],rules,
      gas:commonSide(rules,"gas",bands),liquid:commonSide(rules,"liquid",bands)};
  });
}

export function cadHvacCapacityConnectionBasis(r:{crossings:readonly unknown[];junctions:readonly unknown[];overlaps:readonly unknown[];plans?:readonly unknown[];alignments?:readonly unknown[];coincidences?:readonly unknown[]}){
  return [r.crossings.length?"跨线":"",r.junctions.length?"末端接点":"",r.overlaps.length?"分歧件端口重叠":"",r.plans?.length?"平面支路对照":"",r.alignments?.length?"末端支路复核":"",r.coincidences?.length?"管段重线":""].filter(Boolean).join("及");
}
export const cadHvacOpenCapacitySummarySchema=z.strictObject({inletCount:z.number().int().nonnegative().max(160),inletMeters:z.number().nonnegative(),
  exposedPorts:z.strictObject({count:z.number().int().positive().max(4500),meters:z.number().positive()}).optional(),
  contributions:z.array(z.strictObject({id:z.string().min(1).max(120),meters:z.number().positive()})).max(162)});
export function cadHvacOpenCapacitySummary(t:Scope,sections=cadHvacOpenCapacitySections(t)):z.infer<typeof cadHvacOpenCapacitySummarySchema>|undefined{
  const ports=t.branchSizing?.portRuns;
  if(!sections.length&&!ports?.length)return;
  const amounts=new Map<string,number>(),inlets=sections.filter(r=>r.kind==="inlet");
  if(t.branchSizing?.materialNotes)for(const r of sections)for(const side of [r.gas,r.liquid]){
    if(side.diameterMm){const id="pipe:copper:"+side.diameterMm;amounts.set(id,(amounts.get(id)??0)+r.meters);}
    if(side.band){const id="note:copper-insulation-"+side.band;amounts.set(id,(amounts.get(id)??0)+r.meters);}
  }
  return {inletCount:inlets.length,inletMeters:rounded(inlets.reduce((n,r)=>n+r.meters,0)),
    ...(ports?.length?{exposedPorts:{count:ports.length,meters:rounded(ports.reduce((n,r)=>n+r.meters,0))}}:{}),
    contributions:[...amounts].sort(([a],[b])=>a.localeCompare(b)).map(([id,n])=>({id,meters:rounded(n)}))};
}
