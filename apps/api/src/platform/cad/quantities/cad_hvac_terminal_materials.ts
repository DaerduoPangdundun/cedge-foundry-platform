import {z} from "zod";
import {cadHvacBranchSections} from "./cad_hvac_branch_sizing.js";
import type {BranchSpan} from "./cad_hvac_branch_topology.js";
import type {CadHvacTakeoff} from "./cad_hvac_takeoff.js";
import {terminalAlignmentMeters} from "./cad_hvac_terminal_route_alignment.js";
import type {CadHvacTerminalJunction} from "./cad_hvac_terminal_junctions.js";

type Takeoff=Pick<CadHvacTakeoff,"branchSizing"|"pipeSizing"|"terminalContacts">;
type Run={equipment:string;frame:string;whole:boolean;fromFitting:string|null;outlet:number|null;meters:number;marks:string[];spans:BranchSpan[]};
const rounded=(n:number)=>Number(n.toFixed(9));
export const cadHvacTerminalMaterialSummarySchema=z.strictObject({
  partialCount:z.number().int().nonnegative().max(1500),partialMeters:z.number().nonnegative(),gasMeters:z.number().positive(),liquidMeters:z.number().positive(),
  modelTableInsulation:z.strictObject({ruleCount:z.number().int().positive().max(80),thicknessMm:z.number().positive(),meters:z.number().positive()}).optional(),
  alignedTerminals:z.strictObject({count:z.number().int().positive(),additionalRouteMeters:z.number().positive(),modelTableInsulationMeters:z.number().positive().optional()}).optional(),
  closedTipExtension:z.strictObject({terminals:z.number().int().positive(),additionalRouteMeters:z.number().positive(),
    modelTableInsulationMeters:z.number().positive().optional()}).optional(),
  junctionExtension:z.strictObject({arcTerminals:z.number().int().positive(),additionalRouteMeters:z.number().positive(),
    modelTableInsulationMeters:z.number().positive().optional()}).optional(),
});
/** Every interval is bound to a unique indoor casing and source pipe station, including incomplete branches. */
export function cadHvacTerminalRuns(t:Takeoff){
  const runs=new Map<string,Run>(),units=new Map(t.terminalContacts?.rows.map(u=>[u.equipment,u]));
  function add(run:Run){
    const unit=units.get(run.equipment),contact=unit?.contact,s=run.whole?run.spans.at(-1):run.spans[0];
    if(runs.has(run.equipment)||!unit||unit.frame!==run.frame||!s||contact?.route!==s.route||run.meters<=0)return false;
    if(contact.penetration&&Math.abs((run.whole?s.toMeters:s.fromMeters)-contact.penetration.stationMeters)>1e-8)return false;
    runs.set(run.equipment,run);return true;
  }
  for(const s of cadHvacBranchSections(t.branchSizing).filter(s=>s.target==="terminal"&&s.meters>0))
    if(!add({equipment:s.to,frame:s.frame,whole:true,fromFitting:s.from,outlet:s.outlet,meters:s.meters,marks:s.marks,spans:s.spans}))return new Map<string,Run>();
  for(const tail of t.branchSizing?.tails??[])
    if(!add({...tail,whole:false,fromFitting:null,outlet:null}))return new Map<string,Run>();
  return runs;
}
export function cadHvacTerminalJunctionRuns(t:Pick<CadHvacTakeoff,"branchSizing">){
  const result=new Map<string,{junction:CadHvacTerminalJunction;meters:number;portMeters:number;tailMeters:number;stemSpans:BranchSpan[]}>();
  for(const j of t.branchSizing?.terminalJunctions??[]){
    const port=t.branchSizing!.portRuns?.find(p=>p.frame===j.frame&&p.from===j.from&&p.port===j.outlet&&p.spans.at(-1)?.route===j.stemRoute);
    const tail=t.branchSizing!.tails?.find(p=>p.frame===j.frame&&p.equipment===j.equipment&&p.spans.at(-1)?.route===j.tailRoute);
    if(!port||!tail||result.has(j.equipment)||port.spans.some(p=>tail.spans.some(s=>s.route===p.route)))continue;
    result.set(j.equipment,{junction:j,meters:rounded(port.meters+tail.meters),portMeters:port.meters,tailMeters:tail.meters,stemSpans:port.spans});
  }
  return result;
}
export function cadHvacTerminalModelRules(t:Pick<CadHvacTakeoff,"pipeSizing">){
  if(t.pipeSizing?.tables.length!==1)return [];
  const rules=t.pipeSizing.tables[0]!.rules.flatMap(r=>r.selector.kind==="equipment_model"?
    [{low:r.selector.fromModel,high:r.selector.throughModel,condition:r.condition,conditionHandle:r.conditionHandle,gasMm:r.gasMm,liquidMm:r.liquidMm}]:[])
    .sort((a,b)=>a.low-b.low);
  if(rules.some((r,i)=>r.high<r.low||i>0&&rules[i-1]!.high>=r.low)||new Set(rules.map(r=>r.conditionHandle)).size!==rules.length)return [];
  return rules;
}
export function cadHvacTracedTerminalMeters(m:z.infer<typeof cadHvacTerminalMaterialSummarySchema>){
  return rounded(m.gasMeters+(m.alignedTerminals?.additionalRouteMeters??0)
    +(m.junctionExtension?.additionalRouteMeters??0)+(m.closedTipExtension?.additionalRouteMeters??0));
}
export function cadHvacTerminalMaterials(t:Takeoff,runs=cadHvacTerminalRuns(t)):z.infer<typeof cadHvacTerminalMaterialSummarySchema>|undefined{
  const notes=t.branchSizing?.materialNotes;
  if(!notes||!runs.size)return;
  const measured=[...runs.values()],partial=measured.filter(r=>!r.whole);
  const total=rounded(measured.reduce((n,r)=>n+r.meters,0)),partialMeters=rounded(partial.reduce((n,r)=>n+r.meters,0));
  const rules=cadHvacTerminalModelRules(t),bands=notes.insulation;
  const sides=rules.flatMap(r=>[r.gasMm,r.liquidMm]),thickness=bands?
    [...new Set(sides.map(mm=>mm<=bands.thresholdMm?bands.lowerMm:bands.upperMm))]:[];
  const joined=[...cadHvacTerminalJunctionRuns(t).values()].filter(v=>runs.has(v.junction.equipment));
  const arcs=joined.filter(v=>v.junction.kind==="arc"),tips=joined.filter(v=>v.junction.kind==="tee"&&v.junction.closedPlan);
  const tipMeters=rounded(tips.reduce((n,r)=>n+r.portMeters,0));
  const extension=rounded(arcs.reduce((n,r)=>n+r.portMeters,0));
  const aligned=t.branchSizing?.terminalRouteLinks??[];
  const extra=rounded(aligned.reduce((n,c)=>n+terminalAlignmentMeters(c,true),0));
  const closedTipExtension=tips.length?{terminals:tips.length,additionalRouteMeters:tipMeters,
    ...(thickness.length===1?{modelTableInsulationMeters:rounded(2*tipMeters)}:{})}:undefined;
  return {...(closedTipExtension?{closedTipExtension}:{}),...(extra?{alignedTerminals:{count:aligned.length,additionalRouteMeters:extra,...(thickness.length===1?{modelTableInsulationMeters:rounded(extra*2)}:{})}}:{}),partialCount:partial.length,partialMeters,gasMeters:total,liquidMeters:total,...(arcs.length?{junctionExtension:{arcTerminals:arcs.length,additionalRouteMeters:extension,
    ...(thickness.length===1?{modelTableInsulationMeters:rounded(extension*2)}:{})}}:{}),...(thickness.length===1?
    {modelTableInsulation:{ruleCount:rules.length,thicknessMm:thickness[0]!,meters:rounded(total*2)}}:{})};
}
