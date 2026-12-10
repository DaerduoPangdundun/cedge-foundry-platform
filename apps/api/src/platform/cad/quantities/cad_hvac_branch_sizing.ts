import {z} from "zod";
import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {cadHvacOutletComparisonSchema,projectCadHvacOutletComparisons} from "./cad_hvac_outlet_comparison.js";
import {cadHvacBranchCrossingSchema,projectCadHvacBranchCrossings} from "./cad_hvac_branch_crossings.js";
import {cadHvacTerminalJunctionSchema,projectCadHvacTerminalJunctions,type CadHvacTerminalJunction} from "./cad_hvac_terminal_junctions.js";
import {cadHvacRepeatedPlanConnectionSchema,projectCadHvacRepeatedPlanConnections,repeatedPlanHandles} from "./cad_hvac_repeated_plan_connections.js";
import {cadHvacBranchLoads,projectCadHvacFittingOverlaps,traceCadHvacBranchFrame,type BranchFitting,type BranchInlet,type BranchRoute,type BranchSpan,type BranchTerminal} from "./cad_hvac_branch_topology.js";
import {cadHvacTerminalRouteAlignmentSchema,projectCadHvacTerminalRouteAlignments,type TerminalRouteFrame,type CadHvacTerminalPose} from "./cad_hvac_terminal_route_alignment.js";
import {closeCadHvacTerminalTips} from "./cad_hvac_terminal_tip.js";
import {readCadHvacFittingPorts} from "./cad_hvac_pipe_fittings.js";
import {pipeDistance,visiblePipeMeasure} from "./cad_hvac_pipe_geometry.js";
import {readCadHvacRefrigerantMark} from "./cad_hvac_refrigerant_systems.js";
import type {projectCadHvacFeedSizing} from "./cad_hvac_feed_sizing.js";
import type {CadHvacTakeoff,HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu),meters=z.number().finite().nonnegative();
const ownerSchema=z.strictObject({systemBasis:z.enum(["direct","crossing_inferred","repeated_plan_inferred","unassigned"]),system:z.string().min(1).max(120).nullable(),
  systemLabel:handle.nullable(),planOutletPipe:handle.optional(),crossingHandles:z.array(handle).max(600)});
const spanSchema=z.strictObject({route:handle,fromMeters:meters,toMeters:meters,meters:z.number().positive()});
const sectionSchema=z.strictObject({
  from:handle,outlet:z.union([z.literal(1),z.literal(2)]),to:handle,target:z.enum(["terminal","fitting"]),marks:z.array(handle).max(400),
  spans:z.array(spanSchema).max(1200),meters,
  capacityKw:z.number().positive(),equipment:z.array(handle).min(1).max(300),capacityLabels:z.array(handle).min(1).max(300),
  downstreamFittings:z.array(handle).max(150),sizing:z.strictObject({conditionHandle:handle,gasMm:z.number().positive(),
    liquidMm:z.number().positive(),tablePlacements:z.array(handle).min(1).max(32)}).nullable(),
});
const groupSchema=ownerSchema.extend({frame:handle,sections:z.array(sectionSchema).min(1).max(300)});
const tailSchema=z.strictObject({frame:handle,equipment:handle,meters:z.number().positive(),spans:z.array(spanSchema).min(1).max(1200),
  marks:z.array(handle).max(400),stop:z.enum(["open_end","ambiguous_junction","system_boundary"])});
const coincidentProofSchema=z.strictObject({duplicate:spanSchema,bodyLines:z.tuple([handle,handle]),systemLabel:handle});
const measuredLinkSchema=sectionSchema.pick({from:true,outlet:true,to:true,marks:true,spans:true,meters:true}).extend({frame:handle,coincident:coincidentProofSchema.optional()});
const portRunSchema=tailSchema.omit({equipment:true}).extend({from:handle,port:z.union([z.literal(0),z.literal(1),z.literal(2)]),
  stopHandles:z.array(handle).min(1).max(800)});
const openNetworkSchema=z.strictObject({
  contacts:z.array(measuredLinkSchema.pick({frame:true,from:true,outlet:true,to:true,marks:true})).max(3000),
  inlets:z.array(measuredLinkSchema.omit({outlet:true,coincident:true}).extend({route:handle,end:z.union([z.literal(0),z.literal(1)]),circles:z.array(handle).min(1).max(32)})).max(160),
});
const overlapSchema=z.strictObject({frame:handle,from:handle,outlet:z.literal(1),to:handle,route:handle,meters:z.number().positive(),
  bodyLines:z.tuple([handle,handle]),outletComparison:cadHvacOutletComparisonSchema.optional(),sourceInterval:z.strictObject({fromMeters:meters,toMeters:meters,systemLabel:handle}).optional()});
export type CadHvacFittingOverlap=z.infer<typeof overlapSchema>;
export function cadHvacFittingOverlapHandles(c:CadHvacFittingOverlap){
  const p=c.outletComparison,r=p?.reference;
  return [c.route,c.from,c.to,...c.bodyLines,...(c.sourceInterval?[c.sourceInterval.systemLabel]:[]),
    ...(p&&r?[r.route,r.frame,r.from,r.to,p.systemLabel,r.systemLabel,...p.neighbours,...r.bodyLines,...r.neighbours,p.firstFitting]:[])];
}
export function cadHvacFittingOverlapText(c:CadHvacFittingOverlap){
  const compare=c.outletComparison;
  if(compare){
    const r=compare.reference;
    return `原线 ${c.route} 的两个端点分别在 ${c.from}、${c.to} 的直通出口。全长 ${c.meters} m 位于下游管件直通边 ${c.bodyLines[1]} 内，直通边 ${c.bodyLines.join(" / ")} 的本体重叠 ${compare.commonBodyMeters} m，外露直管计 0 m。同图平面 ${r.frame} 的 ${r.from} 至 ${r.to} 有连续原线 ${r.route}，外露 ${r.exposedMeters} m。两处外围接管 ${compare.neighbours.join(" / ")} 与 ${r.neighbours.join(" / ")} 的方向分别一致。按此接法推定，系统 ${compare.systemLabel} 的 ${compare.fittings} 个分歧件可从编号入口追到 ${compare.units} 台、${compare.capacityKw} kW。`;
  }
  const p=c.sourceInterval,extent=p?`里程 ${p.fromMeters} 至 ${p.toMeters} m，图长 ${c.meters} m，系统文字 ${p.systemLabel}`:`全长 ${c.meters} m`;
  return `分歧件 ${c.from} 出口 ${c.outlet} 至 ${c.to} 入口。原线 ${c.route} 的${extent}。该区间由两管件直通边 ${c.bodyLines.join(" / ")} 共同覆盖，外露直管计 0 m。`;
}
const materialNotesSchema=z.strictObject({copperNote:handle,insulation:z.strictObject({thresholdMm:z.number().positive(),
  lowerMm:z.number().positive(),upperMm:z.number().positive(),handles:z.array(handle).min(1).max(12)}).optional()});
export const cadHvacBranchSizingSchema=z.strictObject({kind:z.literal("cad-hvac-branch-routes.v1"),groups:z.array(groupSchema).max(480),
  tails:z.array(tailSchema).min(1).max(1500).optional(),measuredLinks:z.array(measuredLinkSchema).min(1).max(3000).optional(),
  openNetwork:openNetworkSchema.optional(),portRuns:z.array(portRunSchema).min(1).max(4500).optional(),
  crossingLinks:z.array(cadHvacBranchCrossingSchema).min(1).max(1500).optional(),terminalJunctions:z.array(cadHvacTerminalJunctionSchema).min(1).max(1500).optional(),
  terminalRouteLinks:z.array(cadHvacTerminalRouteAlignmentSchema).min(1).max(1500).optional(),
  overlappingFittingPorts:z.array(overlapSchema).min(1).max(1500).optional(),repeatedPlanLinks:z.array(cadHvacRepeatedPlanConnectionSchema).min(1).max(160).optional(),
  materialNotes:materialNotesSchema.optional()
}).refine(b=>b.groups.length||b.tails?.length||b.measuredLinks?.length||b.openNetwork?.inlets.length||b.portRuns?.length);
type Section=z.infer<typeof sectionSchema>;
type Owner=z.infer<typeof ownerSchema>;
type MeasuredLink=z.infer<typeof measuredLinkSchema>;
export function cadHvacCoincidentConnection(link:MeasuredLink){
  if(link.coincident&&link.spans.length===1&&link.outlet===1)
    return {frame:link.frame,from:link.from,to:link.to,span:link.spans[0]!,...link.coincident};
}
export type CadHvacCoincidentConnection=NonNullable<ReturnType<typeof cadHvacCoincidentConnection>>;
export function cadHvacCoincidentHandles(c:CadHvacCoincidentConnection){
  return [c.span.route,c.duplicate.route,c.from,c.to,...c.bodyLines,c.systemLabel];
}
export function cadHvacCoincidentText(c:CadHvacCoincidentConnection){
  return `${c.from} 出口 1 至 ${c.to} 入口之间有两条同位原线。按 ${c.span.route} 里程 ${c.span.fromMeters} 至 ${c.span.toMeters} m 计一次 ${c.span.meters} m。${c.duplicate.route} 的对应里程为 ${c.duplicate.fromMeters} 至 ${c.duplicate.toMeters} m。管件直通边 ${c.bodyLines.join(" / ")}，系统文字 ${c.systemLabel}。`;
}
export function cadHvacBranchSections(branches:CadHvacTakeoff["branchSizing"]){
  const plans=new Map(branches?.repeatedPlanLinks?.map(p=>[p.outletPipe,p]));
  return branches?.groups.flatMap(({sections,...owner})=>{
    const proof=owner.planOutletPipe&&plans.get(owner.planOutletPipe);
    const systemEvidenceHandles=proof?repeatedPlanHandles(proof):owner.crossingHandles;
    return sections.map(s=>({...s,...owner,systemEvidenceHandles}));
  })??[];
}
const rounded=(n:number)=>Number(n.toFixed(9));
const overlaps=(a:BranchSpan,b:BranchSpan)=>Math.min(Math.max(a.fromMeters,a.toMeters),Math.max(b.fromMeters,b.toMeters))-
  Math.max(Math.min(a.fromMeters,a.toMeters),Math.min(b.fromMeters,b.toMeters))>1e-8;

/** Size inter-branch pipe only when both ports of each downstream fitting reach distinct indoor units. */
export function projectCadHvacBranchSizing(input:Parameters<typeof projectCadHvacFeedSizing>[0]&{
  sha:string;riserLayer:string;markLedger:HvacSourceSelection;terminalPoses?:Map<string,CadHvacTerminalPose>;allEquipmentLabelled?:boolean;feedSizing?:CadHvacTakeoff["feedSizing"];materialNotes?:z.infer<typeof materialNotesSchema>;
}){
  const {scale,network,plan,terminals,schedule}=input;
  if(!Number.isFinite(scale)||scale<=0||schedule.tables.length!==1)return;
  const table=schedule.tables[0]!,geometry=uniqueDuctSourceRows(input.routes.rows,r=>r.handle),
    fittings=uniqueDuctSourceRows(input.fittingGeometry.rows,r=>r.handle),ledger=uniqueDuctSourceRows(input.markLedger.rows,r=>r.entityId);
  const marks=input.marks.rows.flatMap(r=>{
    if(r.layer!==input.riserLayer||r.entityType!=="ARC"&&r.entityType!=="CIRCLE")return [];
    const value=visiblePipeMeasure(r,ledger,input.sha),mark=value&&readCadHvacRefrigerantMark(r,value,scale);
    return mark?[{...mark,owner:r.ownerHandle}]:[];
  });
  const bends=marks.filter(m=>!m.circle),circles=new Map(marks.filter(m=>m.circle).map(m=>[m.handle,m])),tol=0.00002/scale;
  const segments=new Map(network.segments.map(s=>[s.handle,s])),groups:z.infer<typeof groupSchema>[]=[];
  const tails:z.infer<typeof tailSchema>[]=[],measuredLinks:z.infer<typeof measuredLinkSchema>[]=[];
  const coincidentCandidates:MeasuredLink[]=[];
  const proofPieces=new Map(input.fittings.pieces.map(f=>[f.symbolHandles[0],f.symbolHandles]));
  const openNetwork:z.infer<typeof openNetworkSchema>={contacts:[],inlets:[]};
  const portRuns:z.infer<typeof portRunSchema>[]=[],terminalJunctions:CadHvacTerminalJunction[]=[],overlappingFittingPorts:CadHvacFittingOverlap[]=[];
  const sourceFrames:TerminalRouteFrame[]=[];
  const fittingStrokes=new Map(input.fittings.pieces.map(f=>[f.symbolHandles[0],f.symbolHandles[1]]));
  const inletSpans=new Map<string,BranchSpan[]>();
  for(const feed of input.feedSizing?.feeds??[])for(const s of feed.spans){
    const used=inletSpans.get(s.route)??[];used.push(s);inletSpans.set(s.route,used);
  }
  for(const v of plan.views){
    const members=new Set(v.refrigerant.handles),tokens=new Map<string,string>(),owners=new Map<string,Owner>();
    let valid=true;
    function assign(key:string,owner:Owner,handles:string[]){
      owners.set(key,owner);
      for(const h of handles){if(tokens.has(h)||!members.has(h))valid=false;tokens.set(h,key);}
    }
    for(const s of network.systems.filter(s=>s.frame===v.frameHandle))assign(s.anchor.label,{systemBasis:"direct",system:s.identifier,
      systemLabel:s.anchor.label,crossingHandles:[]},s.routeHandles);
    for(const g of network.crossings?.groups.filter(g=>g.frame===v.frameHandle)??[])assign("crossing/"+g.routeHandles[0],{
      systemBasis:"crossing_inferred",system:g.identifier,systemLabel:g.label,
      crossingHandles:[...new Set(g.breaks.flatMap(b=>[b.pipeA,b.pipeB,b.crossingPipe]))]},g.routeHandles);
    assign("unassigned",{systemBasis:"unassigned",system:null,systemLabel:null,crossingHandles:[]},
      network.unassigned.routeHandles.filter(h=>members.has(h)));
    if(!valid||tokens.size!==members.size)continue;
    const routes:BranchRoute[]=[];
    for(const h of members){
      const r=geometry.get(h),s=segments.get(h),line=r&&readDuctLine(r);
      if(s?.frame===v.frameHandle&&line&&Math.abs(pipeDistance(...line)*scale-Number(s.meters))<=0.00002)
        routes.push({handle:h,line,system:tokens.get(h)});
    }
    if(routes.length!==members.size)continue;
    const symbols:BranchFitting[]=[];
    for(const f of input.fittings.pieces.filter(f=>members.has(f.connectedPipeHandle))){
      const ports=readCadHvacFittingPorts(f.symbolHandles,fittings),mate=fittings.get(f.symbolHandles[2]),line=mate&&readDuctLine(mate);
      if(!ports||!line){valid=false;break;}
      symbols.push({handle:f.symbolHandles[0],ports,mateStart:line[0],system:tokens.get(f.connectedPipeHandle)});
    }
    if(!valid)continue;
    const units:BranchTerminal[]=terminals.rows.flatMap(r=>r.frame===v.frameHandle&&r.contact&&r.capacityLabel&&r.capacityKw?
      [{equipment:r.equipment,label:r.capacityLabel,kw:r.capacityKw,...r.contact}]:[]);
    const frameBends=bends.filter(b=>routes.some(r=>r.line.some(p=>pipeDistance(p,b.center)<=0.00002/scale)));
    const starts:BranchInlet[]=[],anchors=new Map<string,string[]>();
    for(const sys of network.systems.filter(s=>s.frame===v.frameHandle)){
      const rim=sys.anchor.circles.map(h=>circles.get(h)),first=rim[0],line=routes.find(r=>r.handle===sys.anchor.route)?.line;
      if(!line||!first||rim.some(c=>!c||pipeDistance(c.center,first.center)>tol||Math.abs(c.radius-first.radius)>tol))continue;
      const ends=([0,1] as const).filter(i=>Math.abs(line[i][2]-first.center[2])<=tol&&Math.abs(pipeDistance(line[i],first.center)-first.radius)<=tol&&
        pipeDistance(line[1-i]!,first.center)>first.radius+tol);
      if(ends.length!==1)continue;
      starts.push({system:sys.anchor.label,route:sys.anchor.route,end:ends[0]!});anchors.set(sys.anchor.label,sys.anchor.circles);
    }
    const frameInput={routes,fittings:symbols,terminals:units,bends:frameBends,inlets:starts,scale};
    const topology=traceCadHvacBranchFrame(frameInput);
    for(const c of topology.coincident??[]){
      const group=network.systems.find(s=>s.frame===v.frameHandle&&s.fittingHandles.includes(c.from)&&s.fittingHandles.includes(c.to)&&
        [c.span.route,c.duplicate.route].every(h=>s.routeHandles.includes(h)));
      const first=proofPieces.get(c.from),last=proofPieces.get(c.to),owner=geometry.get(c.span.route)?.ownerHandle;
      if(!group||!owner||geometry.get(c.duplicate.route)?.ownerHandle!==owner||!first||!last||
        [...first,...last].some(h=>fittings.get(h)?.ownerHandle!==owner))continue;
      coincidentCandidates.push({frame:v.frameHandle,from:c.from,to:c.to,outlet:c.outlet,marks:[],spans:[c.span],meters:c.span.meters,
        coincident:{duplicate:c.duplicate,bodyLines:[first[1],last[1]],systemLabel:group.anchor.label}});
    }
    const outsideFeed=(s:BranchSpan)=>!inletSpans.get(s.route)?.some(used=>overlaps(s,used));
    const legs=topology.legs.filter(l=>l.spans.every(outsideFeed));
    for(const link of projectCadHvacFittingOverlaps({...frameInput,bends},topology.legs)){
      const first=fittingStrokes.get(link.from),last=fittingStrokes.get(link.to),owner=geometry.get(link.route)?.ownerHandle;
      if(!first||!last||!owner||[link.from,link.to,first,last].some(h=>fittings.get(h)?.ownerHandle!==owner))continue;
      const {sourceInterval,...base}=link;
      if(!sourceInterval){
        if(!inletSpans.has(link.route))overlappingFittingPorts.push({...base,frame:v.frameHandle,bodyLines:[first,last]});
        continue;
      }
      const group=network.systems.find(s=>s.frame===v.frameHandle&&s.routeHandles.includes(link.route)&&s.fittingHandles.includes(link.from)&&s.fittingHandles.includes(link.to));
      if(!group||!outsideFeed({...sourceInterval,route:link.route,meters:link.meters}))continue;
      if([link.from,link.to].some(h=>proofPieces.get(h)?.some(stroke=>fittings.get(stroke)?.ownerHandle!==owner)))continue;
      overlappingFittingPorts.push({...base,frame:v.frameHandle,bodyLines:[first,last],sourceInterval:{...sourceInterval,systemLabel:group.anchor.label}});
    }
    const ownedBends=frameBends.flatMap(m=>m.startDegrees!==undefined&&m.owner?[{handle:m.handle,center:m.center,radius:m.radius,startDegrees:m.startDegrees,owner:m.owner}]:[]);
    {
      const frameOwners=new Set([...routes.map(r=>geometry.get(r.handle)?.ownerHandle),...symbols.map(s=>fittings.get(s.handle)?.ownerHandle)]);
      const owner=[...frameOwners][0];
      if(owner&&frameOwners.size===1)sourceFrames.push({frame:v.frameHandle,owner,routes:new Map(routes.map(r=>[r.handle,r])),fittings:new Map(symbols.map(f=>[f.handle,f])),
        bends:ownedBends,tails:topology.tails.filter(r=>r.spans.every(outsideFeed)),units:new Map(units.map(u=>[u.equipment,u])),legs,runs:topology.portRuns.filter(r=>r.spans.every(outsideFeed)),
        overlaps:overlappingFittingPorts.filter(p=>p.frame===v.frameHandle),marks:frameBends.map(b=>b.center)});
    }
    terminalJunctions.push(...projectCadHvacTerminalJunctions({frame:v.frameHandle,scale,geometry,routes,fittings:symbols,terminals:units,legs,
      marks:ownedBends,
      runs:topology.portRuns.filter(r=>r.spans.every(outsideFeed)),tails:topology.tails.filter(r=>r.spans.every(outsideFeed)),
      labelOf:r=>owners.get(r.system??"")?.systemLabel??null}));
    for(const run of topology.portRuns)if(run.spans.every(outsideFeed))
      portRuns.push({...run,frame:v.frameHandle,meters:rounded(run.spans.reduce((n,s)=>n+s.meters,0))});
    for(const r of topology.inlets)if(r.spans.every(outsideFeed))openNetwork.inlets.push({frame:v.frameHandle,from:r.system,to:r.to,
      route:r.route,end:r.end,circles:anchors.get(r.system)!,spans:r.spans,marks:r.marks,meters:rounded(r.spans.reduce((n,s)=>n+s.meters,0))});
    for(const tail of topology.tails)if(tail.spans.every(outsideFeed))
      tails.push({...tail,frame:v.frameHandle,meters:rounded(tail.spans.reduce((n,s)=>n+s.meters,0))});
    const byOwner=new Map<string,Section[]>();
    const loaded=cadHvacBranchLoads(legs,units),withLoad=new Set(loaded.map(s=>s.leg));
    for(const leg of legs)if(leg.target==="fitting"&&!withLoad.has(leg)){
      const {from,outlet,to,marks,spans}=leg;
      if(spans.length)measuredLinks.push({frame:v.frameHandle,from,outlet,to,marks,spans,meters:rounded(spans.reduce((n,s)=>n+s.meters,0))});
      else openNetwork.contacts.push({frame:v.frameHandle,from,outlet,to,marks});
    }
    for(const {leg,units:loads,fittings:downstreamFittings} of loaded){
      const capacityKw=rounded(loads.reduce((n,u)=>n+u.kw,0)),meters=rounded(leg.spans.reduce((n,s)=>n+s.meters,0));
      const rules=leg.target==="fitting"&&meters>0?table.rules.filter(r=>r.selector.kind==="total_capacity_kw"&&
        capacityKw>=r.selector.minimumKw&&(r.selector.belowKw===null||capacityKw<r.selector.belowKw)):[];
      const rule=rules.length===1?rules[0]:undefined;
      const sections=byOwner.get(leg.system)??[];
      sections.push({from:leg.from,outlet:leg.outlet,to:leg.to,target:leg.target,
        marks:leg.marks,spans:leg.spans,meters,capacityKw,equipment:loads.map(u=>u.equipment),capacityLabels:loads.map(u=>u.label),
        downstreamFittings,sizing:rule?{conditionHandle:rule.conditionHandle,gasMm:rule.gasMm,liquidMm:rule.liquidMm,
          tablePlacements:table.placementHandles}:null});
      byOwner.set(leg.system,sections);
    }
    for(const [token,sections] of byOwner)groups.push({frame:v.frameHandle,...owners.get(token)!,sections});
  }
  const crossingLinks=projectCadHvacBranchCrossings(network,portRuns,[...groups.flatMap(g=>g.sections.map(s=>({frame:g.frame,...s}))),
    ...measuredLinks,...openNetwork.contacts],geometry,scale);
  const freeContacts=overlappingFittingPorts.filter(p=>!crossingLinks.some(c=>c.frame===p.frame&&((c.from===p.from&&c.outlet===p.outlet)||c.to===p.to))&&
    !terminalJunctions.some(t=>t.frame===p.frame&&p.from===t.from&&p.outlet===t.outlet));
  const occupied=[...sourceFrames.flatMap(f=>f.legs.map(l=>({frame:f.frame,...l}))),
    ...freeContacts,...crossingLinks,...terminalJunctions.map(j=>({...j,to:j.equipment}))];
  const repeatedPlanLinks=projectCadHvacRepeatedPlanConnections(sourceFrames,network,occupied,scale);
  const terminalRouteLinks=projectCadHvacTerminalRouteAlignments(sourceFrames,network,terminals.rows,input.terminalPoses??new Map(),[...occupied,...repeatedPlanLinks],scale);
  for(const p of repeatedPlanLinks){
    const system=network.systems.find(s=>s.frame===p.frame&&s.anchor.label===p.systemLabel)!;
    const members=new Set(p.routeHandles),fittings=new Set(input.fittings.pieces.filter(f=>members.has(f.connectedPipeHandle)).map(f=>f.symbolHandles[0]));
    const assigned:Section[]=[];
    for(const g of groups.filter(g=>g.frame===p.frame&&g.systemBasis==="unassigned")){
      g.sections=g.sections.filter(s=>{
        const belongs=s.spans.length?s.spans.every(span=>members.has(span.route)):fittings.has(s.from)&&fittings.has(s.to);
        if(belongs)assigned.push(s);
        return !belongs;
      });
    }
    if(assigned.length)groups.push({frame:p.frame,system:system.identifier,systemLabel:p.systemLabel,systemBasis:"repeated_plan_inferred",
      crossingHandles:[],planOutletPipe:p.outletPipe,sections:assigned});
  }
  if(coincidentCandidates.length){
    const occupiedPorts=[...groups.flatMap(g=>g.sections),...measuredLinks,...openNetwork.contacts,...freeContacts,...crossingLinks,...repeatedPlanLinks,
      ...terminalJunctions.map(j=>({...j,to:j.equipment})),...terminalRouteLinks.map(l=>({...l,to:l.equipment}))];
    const used=[...groups.flatMap(g=>g.sections),...measuredLinks,...tails,...openNetwork.inlets,...portRuns,...terminalRouteLinks,
      ...(input.feedSizing?.feeds??[])].flatMap(l=>l.spans);
    for(const link of coincidentCandidates){
      const owned=[link.spans[0]!,link.coincident!.duplicate];
      if(coincidentCandidates.some(c=>c!==link&&c.frame===link.frame&&(c.from===link.from||c.to===link.to))||
        occupiedPorts.some(p=>p.from===link.from&&p.outlet===link.outlet||p.to===link.to)||
        owned.some(span=>used.some(s=>s.route===span.route&&overlaps(s,span))))continue;
      measuredLinks.push(link);used.push(...owned);
    }
  }
  const strokes=new Map<string,{owner:string;body:string}>();
  for(const [id,parts] of proofPieces){
    const owner=fittings.get(id)?.ownerHandle;
    if(owner&&parts.every(h=>fittings.get(h)?.ownerHandle===owner))strokes.set(id,{owner,body:parts[1]});
  }
  const edges=[...groups.flatMap(g=>g.sections.map(s=>({frame:g.frame,...s}))),...measuredLinks,...openNetwork.contacts,...crossingLinks,...freeContacts,...repeatedPlanLinks,
    ...terminalJunctions.map(j=>({...j,to:j.equipment})),...terminalRouteLinks.map(l=>({...l,to:l.equipment}))];
  const entries=[...openNetwork.inlets.map(e=>({frame:e.frame,label:e.from,first:e.to})),
    ...(input.feedSizing?.feeds??[]).map(e=>({frame:e.frame,label:e.systemLabel,first:e.firstFitting}))];
  const claimed=new Set([...groups.flatMap(g=>g.sections),...measuredLinks,...tails,...openNetwork.inlets,...portRuns,...terminalRouteLinks,...(input.feedSizing?.feeds??[])]
    .flatMap(r=>r.spans.map(s=>s.route)).concat(terminals.rows.flatMap(u=>u.contact?[u.contact.route]:[]),freeContacts.map(c=>c.route),measuredLinks.flatMap(m=>m.coincident?[m.coincident.duplicate.route]:[])));
  freeContacts.push(...projectCadHvacOutletComparisons({frames:sourceFrames,systems:network.systems,units:terminals.rows,edges,entries,claimed,strokes,marks,
    openTees:new Set(terminalJunctions.filter(j=>j.kind==="tee").map(j=>j.frame)),scale}));
  if(input.allEquipmentLabelled&&terminals.rows.every(u=>u.frame)&&input.terminalPoses&&marks.length===input.marks.rows.filter(r=>r.layer===input.riserLayer).length){
    const completeEdges=[...edges,...freeContacts.filter(p=>p.outletComparison)];
    closeCadHvacTerminalTips(terminalJunctions,{frames:sourceFrames,systems:network.systems,units:terminals.rows,edges:completeEdges,entries,
      marks,poses:input.terminalPoses,scale});
  }
  if(groups.length||tails.length||measuredLinks.length||openNetwork.inlets.length||portRuns.length)return cadHvacBranchSizingSchema.parse({kind:"cad-hvac-branch-routes.v1",groups:groups.filter(g=>g.sections.length),
    ...(crossingLinks.length?{crossingLinks}:{}),...(terminalJunctions.length?{terminalJunctions}:{}),...(freeContacts.length?{overlappingFittingPorts:freeContacts}:{}),
    ...(repeatedPlanLinks.length?{repeatedPlanLinks}:{}),...(terminalRouteLinks.length?{terminalRouteLinks}:{}),
    ...(tails.length?{tails}:{}),...(measuredLinks.length?{measuredLinks}:{}),...(portRuns.length?{portRuns}:{}),
    ...(measuredLinks.length||openNetwork.inlets.length||openNetwork.contacts.length?{openNetwork}:{}),
    ...(input.materialNotes?{materialNotes:input.materialNotes}:{})});
}

export function cadHvacBranchSummary(branches:z.infer<typeof cadHvacBranchSizingSchema>){
  const sections=branches.groups.flatMap(g=>g.sections),sized=sections.filter(s=>s.sizing),terminal=sections.filter(s=>s.target==="terminal"&&s.meters>0);
  const sum=(rows:Section[])=>rounded(rows.reduce((n,s)=>n+s.meters,0));
  return {sizedSections:sized.length,sizedMeters:sum(sized),terminalSections:terminal.length,terminalMeters:sum(terminal)};
}

/** One physical route interval contributes once to each of its two pipe diameters. */
export function cadHvacSizedSections({feedSizing,branchSizing}:Pick<CadHvacTakeoff,"feedSizing"|"branchSizing">){
  const feeds=(feedSizing?.feeds??[]).map(f=>({...f,evidence:[f.firstFitting,f.systemLabel,...f.tablePlacements,f.conditionHandle,...f.capacityLabels,...f.equipment]}));
  const branches=cadHvacBranchSections(branchSizing).flatMap(s=>s.sizing?[{...s,...s.sizing,
    evidence:[s.from,s.to,...s.sizing.tablePlacements,s.sizing.conditionHandle,...s.capacityLabels,...s.equipment,...s.downstreamFittings,...s.marks,
      ...(s.systemLabel?[s.systemLabel]:[]),...s.systemEvidenceHandles]}]:[]);
  return [...feeds,...branches];
}
