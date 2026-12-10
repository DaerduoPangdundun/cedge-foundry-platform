import {z} from "zod";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";
import {nativePrimitiveVisibility,nativeSummaryVisibility} from "./native_quantity_visibility.js";
import {readHvacDesignNotes} from "./cad_hvac_design_notes.js";
import {cadHvacDuctInsulationSchema,cadHvacDuctMaterialPieces,projectCadHvacDuctInsulation} from "./cad_hvac_duct_materials.js";
import {cadHvacDuctSurfaceSchema,projectCadHvacDuctSurface} from "./cad_hvac_duct_surface.js";
import {cadHvacDuctFittingSizeKey,cadHvacDuctFittingsSchema,projectCadHvacDuctFittings,type DuctFitting} from "./cad_hvac_duct_fittings.js";
import {cadHvacDuctFlangesSchema,projectCadHvacDuctFlanges} from "./cad_hvac_duct_flanges.js";
import {cadHvacPipeFittingsSchema,projectCadHvacPipeFittings} from "./cad_hvac_pipe_fittings.js";
import {cadHvacDrainLoads} from "./cad_hvac_drain_loads.js";
import {projectCadHvacDrainConnections} from "./cad_hvac_drain_connections.js";
import {cadHvacPipeFramesSchema,projectCadHvacPipeFrames} from "./cad_hvac_pipe_frames.js";
import {cadHvacRefrigerantSystemsSchema,projectCadHvacRefrigerantSystems} from "./cad_hvac_refrigerant_systems.js";
import {assignCadHvacAlignedTerminalRoutes,type CadHvacTerminalPose} from "./cad_hvac_terminal_route_alignment.js";
import {assignCadHvacTerminalRoutes} from "./cad_hvac_terminal_junctions.js";
import {assignCadHvacRepeatedPlanRoutes} from "./cad_hvac_repeated_plan_connections.js";
import {cadHvacCondensateRoutesSchema,projectCadHvacCondensateRoutes} from "./cad_hvac_condensate_routes.js";
import {cadHvacCondensateNetworkSchema,projectCadHvacCondensateNetwork} from "./cad_hvac_condensate_network.js";
import {cadHvacPipeSizingSchema,projectCadHvacPipeSizing} from "./cad_hvac_pipe_sizing.js";
import {cadHvacTerminalContactsSchema,projectCadHvacTerminalContacts} from "./cad_hvac_terminal_contacts.js";
import {cadHvacFeedSizingSchema,projectCadHvacFeedSizing} from "./cad_hvac_feed_sizing.js";
import {cadHvacBranchSizingSchema,cadHvacBranchSummary,cadHvacSizedSections,projectCadHvacBranchSizing} from "./cad_hvac_branch_sizing.js";
import {cadHvacTerminalMaterials} from "./cad_hvac_terminal_materials.js";
import {cadHvacMeasuredLinkSummary,cadHvacOpenCapacitySummary} from "./cad_hvac_interbranch_materials.js";
import {cadHvacFloorScenarioSchema,projectCadHvacFloorScenario} from "./cad_hvac_floor_scenario.js";
import {cadHvacVerticalRisersSchema,projectCadHvacVerticalRisers,cadHvacRiserSchedule} from "./cad_hvac_vertical_risers.js";
import {cadHvacRoofSupportsSchema,projectCadHvacRoofSupports} from "./cad_hvac_roof_supports.js";
import {cadHvacRoofRouteSchedule} from "./cad_hvac_roof_common_route.js";
import {cadHvacRoofConnectionsSchema,projectCadHvacRoofConnections,cadHvacRoofBranchTotals} from "./cad_hvac_roof_branch_connections.js";
import {cadHvacRoofSchematicSchema,projectCadHvacRoofSchematic} from "./cad_hvac_roof_schematic.js";
import {cadHvacAirOutletsSchema,projectCadHvacAirOutlets} from "./cad_hvac_air_outlets.js";
import {readCadHvacPlanCallouts} from "./cad_hvac_plan_callouts.js";
import {cadHvacPlanCoordinationSchema,projectCadHvacPlanCoordination} from "./cad_hvac_plan_coordination.js";
import {cadHvacReturnCoordinationSchema,projectCadHvacReturnCoordination} from "./cad_hvac_return_coordination.js";
import {applyCadHvacSheetScope,cadHvacNoteGroups,cadHvacMaterialReference,cadHvacSheetLabel,cadHvacSheetScopeSchema,readCadHvacSheetScope} from "./cad_hvac_sheet_scope.js";
import {cadHvacSupplyCircuitsSchema,projectCadHvacSupplyCircuits} from "./cad_hvac_supply_circuits.js";
import {cadHvacEnglishPlanSchema} from "./cad_hvac_english_plan.js";
import {cadHvacEnglishPipesSchema} from "./cad_hvac_english_pipes.js";

export const CAD_HVAC_TAKEOFF_TABLE = "hvac_takeoff_inventory";
export const HVAC_MODEL = "Model";
export const HVAC_LAYERS = {
  indoor:"VRV-EQUIP", outlets:"DUCT-加压送风风口", outdoor:"DIM_LEAD", ductText:"DUCT-送风标注",
  refrigerant:"VRV-PIPE", condensate:"PIPE-空冷凝水", duct:"DUCT-送风中心线", ductOutline:"DUCT-送风管", ductOpening:"DUCT-送风管端线", paired:"冷媒管管径",
  notes:"N-note", details:"SUOMING", fanCoilDetail:"FZ_CCBZ", outdoorDetail:"ACS_DLJ_SBBZ", condensateRisers:"VPIPE-空冷凝水",
  refrigerantRisers:"VRV-VPIPE", pipeFittings:"VRV-配件", ductFlanges:"DUCT-送风法兰",
};

const bounded = z.string().min(1).max(512);
const id = z.string().regex(/^[a-z0-9_.:-]{1,120}$/u);
const sourceHandle = z.string().regex(/^[0-9a-fA-F]{1,24}$/u);
const sources = z.object({
  table:z.enum(["inserts","texts","entities","quantity_primitives","takeoff_summary"]),
  snapshotId:bounded, handles:z.array(sourceHandle).max(4),
}).strict();
const takeoffLine = z.object({
  id, family:z.enum(["indoor","outdoor","equipment","outlet","pipe","duct","accessory","insulation"]),
  name:bounded, specification:bounded,
  quantity:z.string().regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/u).max(28).nullable(),
  conditionalDrawingMeters:z.number().positive().optional(),
  referenceScenarioMeters:z.number().positive().optional(),
  referenceSheetFrames:z.array(sourceHandle).min(1).max(32).optional(),
  locatedDrawingCount:z.number().int().positive().optional(),
  unit:z.enum(["m","m²","m³","处","编号","条标注","件","套","kg","图块","待核"]),
  basis:z.enum(["visible_drawing_length","source_pipe_route_length","source_rectangular_duct_surface","source_duct_fitting_surface","source_duct_flange_positions","source_pipe_fitting_positions","source_insulation_covered_length","source_annotated_tie_in","paired_equipment_observation","drawing_instance_size","drawing_detail_symbol_count","distinct_source_label","source_annotation","design_note","source_layer_candidate","source_plan_component"]),
  detail:bounded, sources:z.array(sources).min(1).max(4),
}).strict();
export const cadHvacTakeoffSchema=z.object({
  kind:z.literal("cad-hvac-takeoff-evidence.v1"),
  sourceSha256:z.string().regex(/^[0-9a-f]{64}$/u),
  layout:z.literal(HVAC_MODEL),
  rows:z.array(takeoffLine).max(160),
  sheetScope:cadHvacSheetScopeSchema.optional(),
  returnCoordination:cadHvacReturnCoordinationSchema.optional(),
  planCoordination:cadHvacPlanCoordinationSchema.optional(),
  ductSurface:cadHvacDuctSurfaceSchema.optional(),
  ductFittings:cadHvacDuctFittingsSchema.optional(),
  ductInsulation:cadHvacDuctInsulationSchema.optional(),
  ductFlanges:cadHvacDuctFlangesSchema.optional(),
  pipeFittings:cadHvacPipeFittingsSchema.optional(),
  pipePlanFrames:cadHvacPipeFramesSchema.optional(),
  refrigerantSystems:cadHvacRefrigerantSystemsSchema.optional(),
  condensateRoutes:cadHvacCondensateRoutesSchema.optional(),
  condensateNetwork:cadHvacCondensateNetworkSchema.optional(),
  pipeSizing:cadHvacPipeSizingSchema.optional(),
  terminalContacts:cadHvacTerminalContactsSchema.optional(),
  feedSizing:cadHvacFeedSizingSchema.optional(),
  branchSizing:cadHvacBranchSizingSchema.optional(),
  floorScenario:cadHvacFloorScenarioSchema.optional(),
  roofSchematic:cadHvacRoofSchematicSchema.optional(),
  roofSupports:cadHvacRoofSupportsSchema.optional(),
  roofConnections:cadHvacRoofConnectionsSchema.optional(),
  verticalRisers:cadHvacVerticalRisersSchema.optional(),
  airOutlets:cadHvacAirOutletsSchema.optional(),
  supplyCircuits:cadHvacSupplyCircuitsSchema.optional(),
  englishPlan:cadHvacEnglishPlanSchema.optional(),
  englishPipes:cadHvacEnglishPipesSchema.optional(),
  checks:z.object({indoorSymbols:z.number().int().nonnegative(),indoorMatched:z.number().int().nonnegative(),
    outletSymbols:z.number().int().nonnegative(),outletDimensioned:z.number().int().nonnegative(),
    outdoorIdentifiers:z.number().int().nonnegative(),ductSectionLabels:z.number().int().nonnegative()}).strict(),
  openItems:z.array(id).min(1).max(24),
  settlement:z.object({status:z.literal("pending"),verifiedQuantity:z.literal(false),total:z.null(),
    missing:z.tuple([z.literal("approved_installation_quantities"),z.literal("contract_rates")])}).strict(),
}).strict();
export type CadHvacTakeoff = z.infer<typeof cadHvacTakeoffSchema>;
export function cadHvacDrawingPositions({ductFlanges,pipeFittings,airOutlets,supplyCircuits}:CadHvacTakeoff){
  if(!ductFlanges&&!pipeFittings&&!airOutlets&&!supplyCircuits)return;
  return {...(ductFlanges?{ductFlanges:ductFlanges.pieces.length}:{}),...(pipeFittings?{refrigerantFittings:pipeFittings.pieces.length}:{}),
    ...(supplyCircuits?{supplyCircuits:{runs:supplyCircuits.circuits.length,interfaces:supplyCircuits.circuits.reduce((n,c)=>n+c.ports.length,0),
      openEquipment:supplyCircuits.openEquipment.length,joints:supplyCircuits.circuits.reduce((n,c)=>n+c.joints.length,0)}}:{}),
    ...(airOutlets?{airOutlets:{onSupplyDuct:airOutlets.rows.filter(r=>r.location.kind==="supply_duct").length,
      onCasing:airOutlets.rows.filter(r=>r.location.kind==="casing_overlay").length,unresolved:airOutlets.rows.filter(r=>r.location.kind==="unresolved").length}}:{})};
}
export function cadHvacPipeSummary(t:CadHvacTakeoff){
  const {rows,refrigerantSystems,condensateRoutes,pipeSizing,terminalContacts,feedSizing,branchSizing}=t;
  const materialReferences=cadHvacMaterialReference(t).map(cadHvacSheetLabel);
  const length=rows.find(row=>row.id==="pipe:refrigerant")?.quantity;
  const refrigerant=refrigerantSystems&&length?{drawingMeters:Number(length),directMeters:Number(refrigerantSystems.tracedMeters),
    inferredMeters:Number(quantityFormat([refrigerantSystems.crossings,refrigerantSystems.terminalConnections,refrigerantSystems.repeatedPlans]
      .reduce((n,g)=>quantityAdd(n,quantityDecimal(g?.meters??"0")),quantityDecimal("0")),9)),
    ...(refrigerantSystems.terminalConnections?{terminalConnectionMeters:Number(refrigerantSystems.terminalConnections.meters),crossingMeters:Number(refrigerantSystems.crossings?.meters??0)}:{}),
    ...(refrigerantSystems.repeatedPlans?{repeatedPlanMeters:Number(refrigerantSystems.repeatedPlans.meters)}:{}),
    unassignedMeters:Number(refrigerantSystems.unassigned.meters)}:undefined;
  const condensate=condensateRoutes?{geometryMeters:Number(condensateRoutes.sourceMeters),routeMeters:Number(condensateRoutes.routeMeters),
    excludedArcMeters:Number(condensateRoutes.excludedArcMeters)}:undefined;
  if(!refrigerant&&!condensate&&!pipeSizing)return;
  const inferredContacts=branchSizing?.terminalRouteLinks?.filter(l=>l.kind==="displaced_plan").length??0;
  const terminalMaterials=cadHvacTerminalMaterials({branchSizing,pipeSizing,terminalContacts});
  const measuredLinks=cadHvacMeasuredLinkSummary({branchSizing,pipeSizing});
  const openCapacity=cadHvacOpenCapacitySummary({branchSizing,pipeSizing,terminalContacts});
  return {...(materialReferences.length?{materialReferences}:{}),...(refrigerant?{refrigerant}:{}),...(condensate?{condensate}:{}),
    ...(pipeSizing?{sizingRuleCount:pipeSizing.tables.reduce((n,t)=>n+t.rules.length,0)}:{}),
    ...(terminalContacts?{terminals:{equipmentCount:terminalContacts.rows.length,planContacts:terminalContacts.rows.filter(r=>r.contact).length,...(inferredContacts?{inferredContacts}:{})}}:{}),
    ...(feedSizing?{conditionalFeed:{count:feedSizing.feeds.length,routeMeters:Number(feedSizing.feeds.reduce((s,f)=>s+f.meters,0).toFixed(9))}}:{}),
    ...(branchSizing?{branches:cadHvacBranchSummary(branchSizing)}:{}),...(terminalMaterials?{terminalMaterials}:{}),...(measuredLinks?{measuredLinks}:{}),
    ...(openCapacity?{openCapacity}:{})};
}
type Line = CadHvacTakeoff["rows"][number];
type Row = Record<string,string>;
export interface HvacSourceSelection {snapshotId:string; rows:Row[]}
export type HvacSelections = Record<"texts"|"inserts"|"visibleCounts"|"lengths", HvacSourceSelection> & {
  titleFrames?:HvacSourceSelection;
  titleInserts?:HvacSourceSelection;
  projectTitleLabels?:HvacSourceSelection;
  projectTitleTexts?:HvacSourceSelection;
  projectTitleInserts?:HvacSourceSelection;
  projectTitleOuter?:HvacSourceSelection;
  projectTitleEntities?:HvacSourceSelection;
  definitions?: HvacSourceSelection;
  outletBlocks?:HvacSourceSelection;
  outletMembers?:HvacSourceSelection;
  outletLayers?:HvacSourceSelection;
  ductGeometry?:HvacSourceSelection;
  ductLengthLedger?:HvacSourceSelection;
  flangeLengthLedger?:HvacSourceSelection;
  pipeFittingGeometry?:HvacSourceSelection;
  pipeFittingLengthLedger?:HvacSourceSelection;
  drainGeometry?:HvacSourceSelection;
  drainLedger?:HvacSourceSelection;
  pipeFrames?:HvacSourceSelection;
  returnNotes?:HvacSourceSelection;
  returnGeometry?:HvacSourceSelection;
  returnBlocks?:HvacSourceSelection;
  returnPlacements?:HvacSourceSelection;
  returnClouds?:HvacSourceSelection;
  returnLayer?:HvacSourceSelection;
  coordinationSymbolBlocks?:HvacSourceSelection;
  coordinationSymbolLines?:HvacSourceSelection;
  coordinationSymbolLedger?:HvacSourceSelection;
  pipeRouteGeometry?:HvacSourceSelection;
  pipeRouteLedger?:HvacSourceSelection;
  refrigerantSystemGeometry?:HvacSourceSelection;
  refrigerantSystemLedger?:HvacSourceSelection;
  sizingBlocks?:HvacSourceSelection;
  sizingPlacements?:HvacSourceSelection;
  sizingCounts?:HvacSourceSelection;
  sizingGeometry?:HvacSourceSelection;
  sizingLayers?:HvacSourceSelection;
  terminalBlocks?:HvacSourceSelection;
  roofLedger?:HvacSourceSelection;
  roofLayers?:HvacSourceSelection;
  roofBlocks?:HvacSourceSelection;
  roofBlockLines?:HvacSourceSelection;
  roofMembers?:HvacSourceSelection;
  terminalGeometry?:HvacSourceSelection;
  terminalMembers?:HvacSourceSelection;
  terminalLayers?:HvacSourceSelection;
};
type Point = {row:Row; x:number; y:number};
const proof = (table:Line["sources"][number]["table"],selection:HvacSourceSelection,rows:Row[]=[]) => ({
  table,snapshotId:selection.snapshotId,
  handles:[...new Set(rows.map(row=>row.handle).filter((value):value is string=>!!value&&/^[0-9A-F]{1,24}$/iu.test(value)))].slice(0,4),
});
function scalar(value:string|undefined) {
  return value?.trim() && Number.isFinite(Number(value)) ? Number(value) : NaN;
}
function point(row:Row,scale:number):Point {
  return {row,x:scalar(row.insertX)*scale,y:scalar(row.insertY)*scale};
}
function closest(from:Point,points:Point[]){
  let nearest:Point|undefined,best=Infinity,second=Infinity;
  for(const other of points){
    const distance=Math.hypot(from.x-other.x,from.y-other.y);
    if(distance<best){nearest=other;second=best;best=distance;}
    else if(distance<second)second=distance;
  }
  return {nearest,best,margin:second-best};
}
function classify<T>(values:Iterable<T>,key:(value:T)=>string){
  const groups=new Map<string,T[]>();
  for(const value of values){
    const label=key(value),group=groups.get(label);
    if(group)group.push(value);
    else groups.set(label,[value]);
  }
  return [...groups].sort(([a],[b])=>a.localeCompare(b,"en",{numeric:true}));
}
const text = (row:Row)=>row.plainText?.trim()??"";
const literal = (rows:Row[],pattern:RegExp)=>rows.find(row=>pattern.test(text(row)));
const textsFor = (selection:HvacSourceSelection,layer:string)=>selection.rows.filter(row=>row.layer===layer);
const designBasis = (selection:HvacSourceSelection,rows:Row[])=>[proof("texts",selection,rows)];
const fittingSum=(items:readonly DuctFitting[],key:"lengthMeters"|"areaSquareMeters")=>items.reduce((total,item)=>
  quantityAdd(total,quantityDecimal(item[key].toFixed(9))),quantityDecimal("0"));

/** Exact CAD count-ledger identity is mandatory before assigning a visible symbol to a specification. */
export function visibleHvacInserts(selections:Pick<HvacSelections,"visibleCounts"|"inserts">,sourceSha256:string){
  const inserts=new Map<string,Row>();
  for(const row of selections.inserts.rows){
    if(!row.entityId||inserts.has(row.entityId))throw Error("HVAC insert identity is ambiguous");
    inserts.set(row.entityId,row);
  }
  const used=new Set<string>(),visible:Array<{insert:Row;count:Row}>=[],excluded=new Map<string,number>();
  for(const row of selections.visibleCounts.rows){
    const candidate=inserts.get(row.entityId??"");
    if(!row.entityId||used.has(row.entityId)||row.normalizedUnit!=="count"||
        (row.layer!==HVAC_LAYERS.indoor&&row.layer!==HVAC_LAYERS.outlets&&row.layer!==HVAC_LAYERS.outdoorDetail)||row.containerName!==HVAC_MODEL||
        row.containerType!=="layout"||row.quantityScope!=="placed_entity"||row.entityType!=="INSERT"||row.quantityKind!=="count")
      throw Error("HVAC insert count fell outside its drawing scope");
    used.add(row.entityId);
    const source=nativePrimitiveVisibility(row,sourceSha256),count=scalar(source?.sourceVisible?.normalizedValue??undefined);
    if(source?.status==="source_hidden")continue;
    if(!candidate||candidate.handle!==row.handle||candidate.layer!==row.layer||candidate.containerName!==HVAC_MODEL||
        source?.status!=="source_visible"||count!==1||scalar(candidate.rowCount)!==1||scalar(candidate.columnCount)!==1){
      excluded.set(row.layer,(excluded.get(row.layer)??0)+1);
      continue;
    }
    visible.push({insert:candidate,count:row});
  }
  for(const [entityId,row] of inserts)if(!used.has(entityId)&&row.layer)excluded.set(row.layer,(excluded.get(row.layer)??0)+1);
  return {visible,excluded};
}

function outline(rows:Row[]){
  if(rows.length<4||rows.some(row=>row.entityType!=="LINE"))return;
  const edges=rows.map(row=>{
    const geometry=JSON.parse(row.geometryJson??"null");
    return geometry?.type==="LINE"&&Array.isArray(geometry.start)&&Array.isArray(geometry.end)?[geometry.start,geometry.end]:[];
  });
  const points=edges.flat();
  if(edges.some(edge=>edge.length!==2)||points.some(p=>p.length!==3||p.some((value:unknown)=>typeof value!=="number"||!Number.isFinite(value))))return;
  const x=points.map(p=>Number(p[0])),y=points.map(p=>Number(p[1]));
  const left=Math.min(...x),right=Math.max(...x),top=Math.min(...y),bottom=Math.max(...y);
  if(right<=left||bottom<=top||points.some(p=>p[2]!==points[0]?.[2]))return;
  const corners=[[left,top],[right,top],[right,bottom],[left,bottom]];
  const matches=(a:number[],b:number[])=>Math.abs(a[0]!-b[0]!)<1e-8&&Math.abs(a[1]!-b[1]!)<1e-8;
  if(!corners.every((corner,index)=>edges.some(([a,b])=>{
    const next=corners[(index+1)%4]!;
    return matches(a,corner)&&matches(b,next)||matches(a,next)&&matches(b,corner);
  })))return;
  return [right-left,bottom-top] as const;
}

function ductLabels(selection:HvacSourceSelection){
  const rows=textsFor(selection,HVAC_LAYERS.ductText),candidates:Array<{size:string; evidence:Row[]}>=[],used=new Set<Row>();
  const numeric=(row:Row)=>/^[1-9]\d{1,4}$/u.test(text(row));
  for(const [index,row] of rows.entries()){
    const direct=/^([1-9]\d{1,4})\s*[×xX]\s*([1-9]\d{1,4})$/u.exec(text(row));
    if(direct){candidates.push({size:`${direct[1]}×${direct[2]}`,evidence:[row]});used.add(row);continue;}
    if(text(row)!=="×")continue;
    const a=rows[index-1],b=rows[index+1];
    if(!a||!b||used.has(a)||used.has(b)||!numeric(a)||!numeric(b))continue;
    const angle=scalar(row.rotation),h=scalar(row.height);
    if(!(h>0)||!Number.isFinite(angle)||[a,b].some(item=>Math.abs(scalar(item.rotation)-angle)>0.01))continue;
    const [left,center,right]=[a,row,b].map(item=>point(item,1)) as [Point,Point,Point];
    const radians=angle*Math.PI/180;
    const close=(from:Point,to:Point)=>{
      const dx=to.x-from.x,dy=to.y-from.y;
      const forward=dx*Math.cos(radians)+dy*Math.sin(radians);
      return forward>0.05*h&&forward<=4*h&&Math.abs(dx*Math.sin(radians)-dy*Math.cos(radians))<=0.03*h;
    };
    if(!close(left,center)||!close(center,right))continue;
    candidates.push({size:`${text(a)}×${text(b)}`,evidence:[a,row,b]});used.add(a);used.add(row);used.add(b);
  }
  return {candidates,unreconciled:rows.length-used.size};
}

/** Quantity rows from the native source; quantities stay separate from installation and rate authority. */
export function projectCadHvacTakeoff(sourceSha256:string,scaleToMeters:number|undefined,selections:HvacSelections,fileName=""):CadHvacTakeoff {
  const {texts,inserts,visibleCounts,lengths,definitions}=selections;
  const rows:Line[]=[];
  const openItems=new Set(["physical_material_identity","installed_quantity_by_floor","contract_rates_unavailable"]);
  const {visible,excluded}=visibleHvacInserts(selections,sourceSha256);
  if(excluded.size)openItems.add("unresolved_insert_scope");
  if(!scaleToMeters)openItems.add("source_units_unconfirmed");
  const scale=scaleToMeters??0;
  const indoorPlacements=visible.filter(item=>item.insert.layer===HVAC_LAYERS.indoor);
  const indoor=indoorPlacements.map(item=>point(item.insert,scale));
  const labels=textsFor(texts,HVAC_LAYERS.indoor).flatMap(row=>{
    const match=/^QL\s*=\s*(\d{1,3}(?:\.\d{1,3})?)\s*kW$/iu.exec(text(row));
    return match&&Number(match[1])>0?[{...point(row,scale),capacity:String(Number(match[1]))}]:[];
  });
  const matches=scaleToMeters?labels.flatMap(tag=>{
    const match=closest(tag,indoor);
    const equipment=match.nearest;
    return equipment&&match.best<=1.5&&match.margin>=0.4&&closest(equipment,labels).nearest===tag?[{equipment,tag}]:[];
  }):[];
  const indoorMatched=matches.length;
  if(indoorMatched!==indoor.length||indoorMatched!==labels.length)openItems.add("indoor_capacity_assignment_incomplete");
  for(const [capacity,items] of classify(matches,item=>item.tag.capacity)){
    rows.push({id:`indoor:${capacity}`,family:"indoor",name:"VRV 室内机",specification:`制冷量 ${capacity} kW`,
      quantity:String(items.length),unit:"处",basis:"paired_equipment_observation",detail:"同图层近邻双向核对的制冷量标注与可见设备图块",
      sources:[proof("texts",texts,items.map(item=>item.tag.row)),proof("inserts",inserts,items.map(item=>item.equipment.row))]});
  }
  if(indoor.length>indoorMatched)rows.push({id:"indoor:unassigned",family:"indoor",name:"VRV 室内机",specification:"制冷量归属待核",
    unit:"处",quantity:String(indoor.length-indoorMatched),basis:"source_annotation",detail:"已数到的模型空间设备图块，制冷量标注需定位",
    sources:[proof("quantity_primitives",visibleCounts,indoor.filter(item=>!matches.some(match=>match.equipment===item)).map(item=>item.row))]});
  const outdoor=textsFor(texts,HVAC_LAYERS.outdoor).filter(row=>/^KT-(?:\d+|\(\d+[~～]\d+\))F-\d{1,3}HP$/iu.test(text(row)));
  let outdoorIdentifiers=0;
  for(const [key,items] of classify(outdoor,row=>text(row).toUpperCase().replace(/-\d+HP$/u,""))){
    const labelsFound=new Set(items.map(item=>text(item).toUpperCase()));
    if(labelsFound.size!==1){openItems.add("outdoor_capacity_conflict");continue;}
    outdoorIdentifiers++;
    rows.push({id:`outdoor:${outdoorIdentifiers}`,family:"outdoor",name:"多联机室外机",specification:[...labelsFound][0]!,
      quantity:"1",unit:"编号",basis:"distinct_source_label",detail:"重复标注按设备编号清点，设备订货型号和安装台数待核",
      sources:[proof("texts",texts,items)]});
  }
  const drawnOutdoorSymbols=visible.filter(item=>item.insert.layer===HVAC_LAYERS.outdoorDetail&&
    item.insert.blockName?.trim()&&item.insert.blockName.length<=220);
  const outdoorSymbolsByBlock=classify(drawnOutdoorSymbols,item=>item.insert.blockName!);
  if(outdoorSymbolsByBlock.length>16)openItems.add("outdoor_detail_symbols_need_review");
  else for(const [index,[name,items]] of outdoorSymbolsByBlock.entries()){
    rows.push({id:`outdoor:detail-symbol:${index+1}`,family:"outdoor",name:"室外机大样层图块",specification:`原图块名 ${name}`,quantity:String(items.length),
      unit:"图块",basis:"drawing_detail_symbol_count",detail:"模型空间可见图块，未与机组编号逐一对应；不与编号组相加，不作采购台数",
      sources:[proof("inserts",inserts,items.map(item=>item.insert)),proof("quantity_primitives",visibleCounts,items.map(item=>item.count))]});
  }
  if(drawnOutdoorSymbols.length)openItems.add("outdoor_detail_symbols_not_bound_to_equipment_identifiers");
  const outlets=visible.filter(item=>item.insert.layer===HVAC_LAYERS.outlets);
  const outlines=new Map(classify(definitions?.rows??[],row=>row.containerName??"").map(([name,entities])=>[name,outline(entities)]));
  const sizes=scaleToMeters?outlets.flatMap(item=>{
    const size=outlines.get(item.insert.blockName??"");
    if(!size)return[];
    const values=size.map((value,index)=>value*Math.abs(scalar(index===0?item.insert.scaleX:item.insert.scaleY))*scale*1000);
    if(values.some(value=>!(value>0)||Math.abs(value-Math.round(value))>0.001))return[];
    return [{item,label:values.map(Math.round).join("×")}];
  }):[];
  if(sizes.length!==outlets.length)openItems.add("outlet_dimensions_incomplete");
  for(const [size,items] of classify(sizes,item=>item.label)){
    const blocks=new Set(items.map(item=>item.item.insert.blockName));
    rows.push({id:`outlet:${size.replace("×","x")}`,family:"outlet",name:"风口图块",specification:`${size} mm，图块外框`,
      quantity:String(items.length),unit:"处",basis:"drawing_instance_size",detail:`原图层 ${HVAC_LAYERS.outlets}。按可见图块及其外框尺寸清点，送回风用途另核。`,
      sources:[proof("inserts",inserts,items.map(item=>item.item.insert)),proof("entities",definitions!,definitions!.rows.filter(row=>blocks.has(row.containerName)))]});
  }
  if(outlets.length>sizes.length)rows.push({id:"outlet:unassigned",family:"outlet",name:"风口图块",specification:"图块外框尺寸待核",
    quantity:String(outlets.length-sizes.length),unit:"处",basis:"source_annotation",detail:"已数到的模型空间图块，暂无合格外框尺寸",
    sources:[proof("quantity_primitives",visibleCounts,outlets.filter(item=>!sizes.some(value=>value.item===item)).map(item=>item.count))]});
  const scope=readCadHvacSheetScope(selections,fileName),noteGroups=cadHvacNoteGroups(texts,scope);
  const copper=noteGroups.map(g=>literal(g.rows,/冷媒气液管.*紫铜管/u)).find(Boolean);
  const upvc=noteGroups.map(g=>g.rows.find(row=>row.layer===HVAC_LAYERS.notes&&/^(?:U[- ]?PVC)$/iu.test(text(row))&&g.rows.some(label=>
    label.layer===row.layer&&/冷凝排水管.*选用/u.test(text(label))&&Math.abs(scalar(label.insertY)-scalar(row.insertY))<1&&
    scalar(row.insertX)-scalar(label.insertX)>0&&scalar(row.insertX)-scalar(label.insertX)<20*scalar(row.height)))).find(Boolean);
  for(const bound of [
    {layer:HVAC_LAYERS.refrigerant,id:"pipe:refrigerant",family:"pipe",name:"冷媒配管路径",note:copper,detail:"原图路径按中心线计一次。气管、液管各自的管径和供料长度待核。"},
    {layer:HVAC_LAYERS.condensate,id:"pipe:condensate",family:"pipe",name:"冷凝排水图线",note:upvc,detail:"图层可见图元长度合计，管段与符号的归属待核。"},
    {layer:HVAC_LAYERS.duct,id:"duct:centerline",family:"duct",name:"送风风管",note:undefined,detail:"图示中心线长度。分材质工程量按管段与做法的对应关系核定。"},
  ] as const){
    const native=lengths.rows.filter(row=>row.layer===bound.layer);
    const normalized=native.map(row=>{
      if(row.containerName!==HVAC_MODEL||row.containerType!=="layout"||row.quantityScope!=="placed_entity"||row.metricKind!=="length")
        throw Error("HVAC takeoff read returned a different source scope");
      const audited=nativeSummaryVisibility(row,sourceSha256);
      return row.normalizedUnit==="m"?audited?.sourceVisible?.normalizedValue:null;
    });
    if(!normalized.length)continue;
    const allKnown=normalized.every(value=>typeof value==="string");
    if(!allKnown)openItems.add("length_normalization_incomplete");
    const value=allKnown?quantityFormat((normalized as string[]).reduce((total,v)=>quantityAdd(total,quantityDecimal(v)),quantityDecimal("0")),9):null;
    rows.push({id:bound.id,family:bound.family,name:bound.name,specification:bound.id==="duct:centerline"?"中心线长度":"图面长度合计",
      unit:"m",quantity:value,basis:"visible_drawing_length",detail:bound.detail,
      sources:[proof("takeoff_summary",lengths),...(bound.note?designBasis(texts,[bound.note]):[])]});
  }
  const duct=ductLabels(texts);
  if(duct.unreconciled)openItems.add("duct_section_labels_unreconciled");
  const totalDuctLength=rows.find(row=>row.id==="duct:centerline")?.quantity;
  const {ductGeometry,ductLengthLedger}=selections;
  const rectangular=scaleToMeters&&ductGeometry&&ductLengthLedger&&totalDuctLength?projectCadHvacDuctSurface({
    sourceSha256,scaleToMeters,geometry:ductGeometry,lengthLedger:ductLengthLedger,labels:duct.candidates,
    layers:{centerline:HVAC_LAYERS.duct,outline:HVAC_LAYERS.ductOutline,annotation:HVAC_LAYERS.ductText},totalCenterlineLength:totalDuctLength,
  }):undefined;
  const matchedLabels=new Set(rectangular?.surface.segments.map(item=>item.annotationHandles[0])??[]);
  const unassigned=duct.candidates.filter(item=>!matchedLabels.has(item.evidence[0]?.handle??""));
  if(unassigned.length)openItems.add("duct_sections_not_bound_to_surface_quantities");
  const fittings=rectangular&&scaleToMeters&&ductGeometry&&ductLengthLedger&&Number(rectangular.surface.unmatchedCenterlineLengthMeters)>0?projectCadHvacDuctFittings({
    sourceSha256,scaleToMeters,geometry:ductGeometry,lengthLedger:ductLengthLedger,annotated:rectangular.surface.segments,
    remainingMeters:rectangular.surface.unmatchedCenterlineLengthMeters,
    layers:{centerline:HVAC_LAYERS.duct,outline:HVAC_LAYERS.ductOutline,opening:HVAC_LAYERS.ductOpening},
  }):undefined;
  if(Number(fittings?.unmatchedCenterlineLengthMeters??rectangular?.surface.unmatchedCenterlineLengthMeters)>0)openItems.add("duct_other_sections_surface_unresolved");
  if(rectangular&&ductGeometry&&ductLengthLedger){
    const supplementalStraights=fittings?.pieces.filter(piece=>piece.kind==="unlabeled_straight")??[];
    for(const [size,items] of classify(rectangular.items,item=>`${item.segment.widthMm}×${item.segment.heightMm}`)){
      const summed=(key:"length"|"area")=>items.reduce((total,item)=>quantityAdd(total,item[key]),quantityDecimal("0"));
      const additional=supplementalStraights.filter(item=>`${item.widthsMm[0]}×${item.heightMm}`===size);
      const length=quantityAdd(summed("length"),fittingSum(additional,"lengthMeters"));
      const area=quantityAdd(summed("area"),fittingSum(additional,"areaSquareMeters"));
      rows.push({id:`duct:surface:${size.replace("×","x")}`,family:"duct",name:"送风风管直段",specification:`${size} mm`,unit:"m²",
        quantity:quantityFormat(area,9),basis:"source_rectangular_duct_surface",
        detail:`${items.length+additional.length} 段${additional.length?`，含 ${additional.length} 段邻接核定规格`:""} · 中心线 ${quantityFormat(length,3)} m`,
        sources:[proof("texts",texts,items.map(item=>({handle:item.segment.annotationHandles[0]}))),
          proof("entities",ductGeometry,items.map(item=>({handle:item.segment.outlineHandles[0]}))),
          proof("quantity_primitives",ductLengthLedger,items.map(item=>({handle:item.segment.centerlineHandle})))],
      });
    }
  }
  if(fittings&&ductGeometry&&ductLengthLedger){
    for(const [key,items] of classify(fittings.pieces.filter(piece=>piece.kind!=="unlabeled_straight"),cadHvacDuctFittingSizeKey)){
      const item=items[0]!;
      const spec=item.kind==="elbow"?`${item.widthsMm[0]}×${item.heightMm} mm · ${item.bendDegrees!.toFixed(2)}° · R${item.bendRadiusMm!.toFixed(2)} mm`
        :`${item.widthsMm.map(width=>`${width}×${item.heightMm}`).join(" / ")} mm`;
      rows.push({id:`duct:${key}`,family:"duct",name:item.kind==="elbow"?"送风风管弯头":"送风风管异径三通",specification:spec,unit:"m²",
        quantity:quantityFormat(fittingSum(items,"areaSquareMeters"),9),basis:"source_duct_fitting_surface",
        detail:`${items.length} 个 · 中心线统计长 ${quantityFormat(fittingSum(items,"lengthMeters"),3)} m · 按原图轮廓展开`,
        sources:[proof("entities",ductGeometry,items.flatMap(piece=>piece.wallHandles.map(handle=>({handle})))),
          proof("quantity_primitives",ductLengthLedger,items.flatMap(piece=>piece.centerlineHandles.map(handle=>({handle}))))],
      });
    }
  }
  for(const [size,items] of classify(unassigned,item=>item.size)){
    rows.push({id:`duct:${size.replace("×","x")}`,family:"duct",name:"送风风管",specification:`${size}，图面截面标注`,
      unit:"条标注",quantity:String(items.length),basis:"source_annotation",detail:"同一基线上的原图截面标注，展开面积待核",
      sources:designBasis(texts,items.flatMap(item=>item.evidence))});
  }
  const diameterPairs=textsFor(texts,HVAC_LAYERS.paired).filter(row=>/^(?:%%[cC]|[⌀ΦφØ])\s*\d+(?:\.\d+)?[\s/／]+\d+(?:\.\d+)?$/u.test(text(row)));
  if(diameterPairs.length)openItems.add("refrigerant_diameter_annotations_unassigned");
  for(const [index,[pair,items]] of classify(diameterPairs,row=>text(row).replace(/^%%c/iu,"Φ")).entries()){
    rows.push({id:`pipe:pair:${index+1}`,family:"pipe",name:"冷媒管",specification:pair,unit:"条标注",quantity:String(items.length),
      basis:"source_annotation",detail:"保留原图双径文字。单位、气液管和对应管段待核",sources:designBasis(texts,items)});
  }
  const {pipeFrames,pipeRouteGeometry,pipeRouteLedger}=selections;
  const refrigerantLength=rows.find(row=>row.id==="pipe:refrigerant")?.quantity;
  const condensate=rows.find(row=>row.id==="pipe:condensate");
  const condensateLength=condensate?.quantity;
  const pipePlanFrames=scaleToMeters&&pipeFrames&&pipeRouteGeometry&&pipeRouteLedger&&refrigerantLength&&condensateLength?
    projectCadHvacPipeFrames({sourceSha256,scale:scaleToMeters,frames:pipeFrames,geometry:pipeRouteGeometry,ledger:pipeRouteLedger,
      layers:{refrigerant:HVAC_LAYERS.refrigerant,condensate:HVAC_LAYERS.condensate},totals:{refrigerant:refrigerantLength,condensate:condensateLength}}):undefined;
  const condensateRoutes=scaleToMeters&&pipePlanFrames&&pipeRouteGeometry&&pipeRouteLedger&&condensateLength?
    projectCadHvacCondensateRoutes({sha:sourceSha256,scale:scaleToMeters,layer:HVAC_LAYERS.condensate,total:condensateLength,
      frames:pipePlanFrames,geometry:pipeRouteGeometry,ledger:pipeRouteLedger}):undefined;
  if(condensate&&condensateRoutes&&pipeRouteGeometry&&pipeRouteLedger){
    const counted=condensateRoutes.segments.filter(s=>s.role==="straight"||s.role==="connected_arc");
    const evidence=(counted.length?counted:condensateRoutes.segments).map(s=>({handle:s.handle}));
    condensate.name=upvc?"UPVC 冷凝排水管":"冷凝水管";
    condensate.specification="已识别图示路由";
    condensate.quantity=counted.length?condensateRoutes.routeMeters:null;
    condensate.basis="source_pipe_route_length";
    condensate.detail="直管及两端与直管接通的圆弧按原图计长。符号弧和待核弧详见冷凝水管段。";
    condensate.sources.push(proof("entities",pipeRouteGeometry,evidence),proof("quantity_primitives",pipeRouteLedger,evidence));
    if(counted.length<condensateRoutes.segments.length)openItems.add("condensate_symbol_and_unverified_arcs_excluded");
  }
  const notes=readHvacDesignNotes(texts,HVAC_LAYERS,condensate,noteGroups);
  const {drainGeometry,drainLedger}=selections;
  const drainNote=notes.rows.find(row=>row.id==="note:drain-tie-in");
  const positions=scaleToMeters&&drainGeometry&&drainLedger?projectCadHvacDrainConnections({sourceSha256,scale:scaleToMeters,geometry:drainGeometry,ledger:drainLedger,texts,
    layers:{pipe:HVAC_LAYERS.condensate,terminations:HVAC_LAYERS.condensateRisers}}):[];
  if(drainNote&&drainGeometry){
    if(positions.length){
      drainNote.name="冷凝水接驳（原图明示）";
      drainNote.quantity=String(positions.length);
      drainNote.basis="source_annotated_tie_in";
      drainNote.detail="仅计文字引线指向且与冷凝管相接的位置；未标注处不推算";
      drainNote.sources=[proof("texts",texts,positions.map(({label})=>({handle:label}))),
        proof("entities",drainGeometry,positions.flatMap(({leader,circle,pipe})=>[leader,circle,pipe].map(handle=>({handle}))))];
      openItems.add("condensate_other_drain_destinations_unverified");
    }
  }
  for(const item of notes.openItems)openItems.add(item);
  rows.push(...notes.rows);
  for(const candidate of [
    {layer:HVAC_LAYERS.refrigerantRisers,id:"pipe:refrigerant-riser",family:"pipe",name:"冷媒立管",unit:"m",detail:"图上有立管图元，实际长度按标高核定"},
    {layer:HVAC_LAYERS.condensateRisers,id:"pipe:condensate-riser",family:"pipe",name:"冷凝水立管",unit:"m",detail:"图上有立管图元，实际长度按标高核定"},
  ] as const){
    const found=lengths.rows.filter(row=>row.layer===candidate.layer);
    if(!found.some(row=>(nativeSummaryVisibility(row,sourceSha256)?.visibleContributingLedgerRowCount??0)>0))continue;
    rows.push({id:candidate.id,family:candidate.family,name:candidate.name,specification:"工程量待核",unit:candidate.unit,quantity:null,
      basis:"source_annotation",detail:candidate.detail,sources:[proof("takeoff_summary",lengths)]});
  }
  const visibleLengthRows=(layer:string)=>lengths.rows.filter(row=>row.layer===layer).reduce((count,row)=>
    count+(nativeSummaryVisibility(row,sourceSha256)?.visibleContributingLedgerRowCount??0),0);
  const {pipeFittingGeometry,pipeFittingLengthLedger}=selections;
  const pipeFittingRows=visibleLengthRows(HVAC_LAYERS.pipeFittings);
  const pipeFittings=pipeFittingRows&&scaleToMeters&&pipeFittingGeometry&&pipeFittingLengthLedger?projectCadHvacPipeFittings({
    sourceSha256,scaleToMeters,geometry:pipeFittingGeometry,lengthLedger:pipeFittingLengthLedger,visibleLengthRows:pipeFittingRows,
    layers:{pipe:HVAC_LAYERS.refrigerant,fittings:HVAC_LAYERS.pipeFittings},
  }):undefined;
  if(pipeFittings&&pipeFittingGeometry&&pipeFittingLengthLedger){
    rows.push({id:"pipe:fittings",family:"accessory",name:"冷媒管件位置",specification:"原图配件符号（型号待核）",unit:"处",
      quantity:String(pipeFittings.pieces.length),basis:"source_pipe_fitting_positions",
      detail:"一组三图元归并为一处，并与原图冷媒管相接；不是采购件数",
      sources:[proof("entities",pipeFittingGeometry,pipeFittings.pieces.flatMap(item=>
        [...item.symbolHandles,item.connectedPipeHandle].map(handle=>({handle})))),
      proof("quantity_primitives",pipeFittingLengthLedger,pipeFittings.pieces.map(item=>({handle:item.symbolHandles[0]})))],
    });
  }else if(pipeFittingRows){
    openItems.add("refrigerant_fitting_positions_unresolved");
    rows.push({id:"pipe:fittings",family:"accessory",name:"冷媒管件位置",specification:"符号归并待核",unit:"处",quantity:null,
      basis:"source_annotation",detail:"原图配件图层有几何线，尚未证实构件归并",sources:[proof("takeoff_summary",lengths)]});
  }
  const {flangeLengthLedger}=selections;
  const flangeCount=visibleLengthRows(HVAC_LAYERS.ductFlanges);
  const flangeEvidence=flangeCount&&scaleToMeters&&ductGeometry&&flangeLengthLedger&&fittings?projectCadHvacDuctFlanges({
    sourceSha256,scaleToMeters,geometry:ductGeometry,lengthLedger:flangeLengthLedger,fittings:fittings.pieces,visibleLengthRows:flangeCount,
    layers:{flange:HVAC_LAYERS.ductFlanges,opening:HVAC_LAYERS.ductOpening},
  }):undefined;
  const flangeGroups=classify(flangeEvidence?.pieces??[],piece=>`${piece.widthMm}x${piece.heightMm}`);
  const ductFlanges=rows.length+flangeGroups.length<=160?flangeEvidence:undefined;
  if(ductFlanges&&ductGeometry&&flangeLengthLedger){
    for(const [size,items] of flangeGroups){
      rows.push({id:`duct:flanges:${size}`,family:"accessory",name:"风管法兰位置",specification:`${size.replace("x","×")} mm（对应风管端口）`,
        unit:"处",quantity:String(items.length),basis:"source_duct_flange_positions",
        detail:"原图法兰线与已核风管端口一一对应；图示连接位置，不是采购套数",
        sources:[proof("entities",ductGeometry,items.flatMap(item=>[{handle:item.flangeHandle},{handle:item.openingHandle}])),
          proof("quantity_primitives",flangeLengthLedger,items.map(item=>({handle:item.flangeHandle})))],
      });
    }
  }else if(flangeCount){
    openItems.add("duct_flange_ports_unresolved");
    rows.push({id:"duct:flanges",family:"accessory",name:"风管法兰位置",specification:"端口对应待核",unit:"处",quantity:null,
      basis:"source_annotation",detail:"原图有法兰线，尚未证实法兰线与风管端口的一一对应",sources:[proof("takeoff_summary",lengths)]});
  }
  const {refrigerantSystemGeometry,refrigerantSystemLedger}=selections;
  let refrigerantSystems=scaleToMeters&&pipePlanFrames&&pipeRouteGeometry&&pipeRouteLedger&&refrigerantLength&&refrigerantSystemGeometry&&refrigerantSystemLedger?
    projectCadHvacRefrigerantSystems({sha:sourceSha256,scale:scaleToMeters,frames:pipePlanFrames,fittings:pipeFittings,
      fittingGeometry:pipeFittingGeometry,routes:pipeRouteGeometry,routeLedger:pipeRouteLedger,marks:refrigerantSystemGeometry,
      markLedger:refrigerantSystemLedger,texts,layers:{route:HVAC_LAYERS.refrigerant,riser:HVAC_LAYERS.refrigerantRisers,
        label:HVAC_LAYERS.outdoor,crossing:HVAC_LAYERS.condensate},
      total:refrigerantLength}):undefined;
  const {sizingBlocks,sizingPlacements,sizingCounts,sizingGeometry,sizingLayers}=selections;
  const pipeSizing=sizingBlocks&&sizingPlacements&&sizingCounts&&sizingGeometry&&sizingLayers?projectCadHvacPipeSizing({
    sha:sourceSha256,blocks:sizingBlocks,placements:sizingPlacements,counts:sizingCounts,geometry:sizingGeometry,layers:sizingLayers,
  }):undefined;
  if(sizingPlacements?.rows.length&&!pipeSizing)openItems.add("refrigerant_sizing_cells_need_review");
  const {terminalBlocks,terminalGeometry,terminalMembers,terminalLayers}=selections;
  const contactInputs=scaleToMeters&&pipePlanFrames&&pipeFrames&&terminalBlocks&&terminalGeometry&&terminalMembers&&terminalLayers&&pipeRouteGeometry?
    {sha:sourceSha256,scale:scaleToMeters,plan:pipePlanFrames,placements:indoorPlacements,
      capacities:new Map(matches.map(m=>[m.equipment.row.handle!,{label:m.tag.row,kw:Number(m.tag.capacity)}])),
      blocks:terminalBlocks,geometry:terminalGeometry,members:terminalMembers,layers:terminalLayers,frames:pipeFrames,routes:pipeRouteGeometry,
      insertId:inserts.snapshotId,countId:visibleCounts.snapshotId,textId:texts.snapshotId}:undefined;
  const terminalPoses=new Map<string,CadHvacTerminalPose>();
  const terminalContacts=contactInputs&&refrigerantSystems?projectCadHvacTerminalContacts({...contactInputs,network:refrigerantSystems,poses:terminalPoses}):undefined;
  const condensateNetwork=scaleToMeters&&condensateRoutes&&pipePlanFrames&&pipeRouteGeometry&&pipeRouteLedger&&drainGeometry&&drainLedger?
    projectCadHvacCondensateNetwork({sha:sourceSha256,scale:scaleToMeters,routes:condensateRoutes,plan:pipePlanFrames,geometry:pipeRouteGeometry,ledger:pipeRouteLedger,
      marks:drainGeometry,markLedger:drainLedger,waterLayer:HVAC_LAYERS.condensate,coldLayer:HVAC_LAYERS.refrigerant,riserLayer:HVAC_LAYERS.condensateRisers,drains:positions,
      equipment:contactInputs?projectCadHvacTerminalContacts({...contactInputs,nearGapMeters:.01,network:{segments:condensateRoutes.segments.filter(r=>r.role==="straight")}}):undefined}):undefined;
  if(condensateNetwork?.networks.length&&condensate){
    const assigned=condensateNetwork.networks.reduce((n,r)=>n+r.routes.length,0);
    condensate.detail+=` 其中 ${assigned} 段已沿平面追至 ${condensateNetwork.networks.length} 处立管圆位，跨线断口的图示留白另列。`;
    const plans=condensateNetwork.networks.map(n=>cadHvacDrainLoads(n,condensateNetwork.equipment));
    if(plans.every(p=>!!p)){
      const extra=plans.reduce((sum,p)=>sum+p.gaps,0),meters=plans.reduce((sum,p)=>sum+p.projected,0);
      condensate.detail+=` 扣除已绘管段后，断口水平净补 ${extra.toFixed(6)} m，接续后水平路径 ${meters.toFixed(6)} m，见「冷凝水汇流区间」。`;
    }
  }
  const equipmentReconciled=!excluded.has(HVAC_LAYERS.indoor)&&indoorMatched===indoor.length&&indoorMatched===labels.length;
  const sizingInputs=scaleToMeters&&pipePlanFrames&&refrigerantSystems&&pipeSizing&&terminalContacts&&pipeFittings&&pipeRouteGeometry&&refrigerantSystemGeometry&&pipeFittingGeometry?
    {scale:scaleToMeters,plan:pipePlanFrames,network:refrigerantSystems,schedule:pipeSizing,terminals:terminalContacts,
      fittings:pipeFittings,routes:pipeRouteGeometry,marks:refrigerantSystemGeometry,fittingGeometry:pipeFittingGeometry}:undefined;
  const feedSizing=sizingInputs&&equipmentReconciled?projectCadHvacFeedSizing(sizingInputs):undefined;
  const branchSizing=sizingInputs&&refrigerantSystemLedger?projectCadHvacBranchSizing({...sizingInputs,sha:sourceSha256,
    riserLayer:HVAC_LAYERS.refrigerantRisers,markLedger:refrigerantSystemLedger,terminalPoses,allEquipmentLabelled:equipmentReconciled,feedSizing,materialNotes:notes.terminalMaterialNotes}):undefined;
  if(refrigerantSystems&&branchSizing?.terminalJunctions&&terminalContacts)refrigerantSystems=assignCadHvacTerminalRoutes(refrigerantSystems,branchSizing.terminalJunctions,branchSizing.tails??[],terminalContacts);
  if(refrigerantSystems&&branchSizing?.repeatedPlanLinks)refrigerantSystems=assignCadHvacRepeatedPlanRoutes(refrigerantSystems,branchSizing.repeatedPlanLinks);
  if(refrigerantSystems&&branchSizing?.terminalRouteLinks)refrigerantSystems=assignCadHvacAlignedTerminalRoutes(refrigerantSystems,branchSizing.terminalRouteLinks);
  if(refrigerantSystems?.unassigned.routeHandles.length)openItems.add("refrigerant_system_connectivity_incomplete");
  if(feedSizing||branchSizing){
    const partial=new Map<string,number>();
    for(const section of cadHvacSizedSections({feedSizing,branchSizing}))for(const diameter of [section.gasMm,section.liquidMm]){
      const ids=[`pipe:copper:${diameter}`];
      if(notes.copperInsulationThresholdMm)ids.push(diameter<=notes.copperInsulationThresholdMm?"note:copper-insulation-lower":"note:copper-insulation-upper");
      for(const id of ids)partial.set(id,(partial.get(id)??0)+section.meters);
    }
    const bounds=cadHvacOpenCapacitySummary({branchSizing,pipeSizing,terminalContacts});
    for(const {id,meters} of bounds?.contributions??[])partial.set(id,(partial.get(id)??0)+meters);
    for(const row of rows){
      const meters=partial.get(row.id);
      if(meters&&row.unit==="m"&&row.quantity===null){
        row.conditionalDrawingMeters=Number(meters.toFixed(9));
        row.detail+=bounds?.contributions.some(c=>c.id===row.id)?"。包含按已核下游容量可确定的气管或液管材料，区间及适用表档见「入口与负荷下限」。":
          "。局部量按图示下游室内机制冷量及原图配管表推算，选径明细列有各管段里程。";
      }
    }
  }
  if(!rows.length)openItems.add("supported_hvac_source_conventions_not_found");
  const roofSchematic=scaleToMeters&&pipeFrames&&selections.roofLedger&&selections.roofLayers?projectCadHvacRoofSchematic({
    sha:sourceSha256,scale:scaleToMeters,frames:pipeFrames,texts,ledger:selections.roofLedger,layers:selections.roofLayers,pairLayer:HVAC_LAYERS.paired}):undefined;
  const takeoff=cadHvacTakeoffSchema.parse({
    kind:"cad-hvac-takeoff-evidence.v1",sourceSha256,layout:HVAC_MODEL,rows,...(rectangular?{ductSurface:rectangular.surface}:{}),
    ...(fittings?{ductFittings:fittings}:{}),...(ductFlanges?{ductFlanges}:{}),...(pipeFittings?{pipeFittings}:{}),
    ...(pipePlanFrames?{pipePlanFrames}:{}),...(refrigerantSystems?{refrigerantSystems}:{}),...(condensateRoutes?{condensateRoutes}:{}),...(condensateNetwork?{condensateNetwork}:{}),
    ...(pipeSizing?{pipeSizing}:{}),...(terminalContacts?{terminalContacts}:{}),...(feedSizing?{feedSizing}:{}),...(branchSizing?{branchSizing}:{}),...(roofSchematic?{roofSchematic}:{}),
    checks:{indoorSymbols:indoor.length,indoorMatched,outletSymbols:outlets.length,outletDimensioned:sizes.length,
      outdoorIdentifiers,ductSectionLabels:duct.candidates.length},
    openItems:[...openItems],settlement:{status:"pending",verifiedQuantity:false,total:null,missing:["approved_installation_quantities","contract_rates"]},
  });
  const floorScenario=scaleToMeters&&pipeFrames&&ductGeometry?projectCadHvacFloorScenario({takeoff,scale:scaleToMeters,frames:pipeFrames,texts,ducts:ductGeometry,
    outlets:outlets.map(v=>v.insert),outletSizes:new Map(sizes.map(s=>[s.item.insert.handle!,s.label])),outdoorLabelLayer:HVAC_LAYERS.outdoor,
    allEquipmentVisible:!excluded.has(HVAC_LAYERS.indoor)&&!excluded.has(HVAC_LAYERS.outlets)}):undefined;
  if(floorScenario)takeoff.floorScenario=floorScenario;
  const airOutlets=scaleToMeters?projectCadHvacAirOutlets(takeoff,selections,outlets,indoorPlacements,scaleToMeters,HVAC_LAYERS):undefined;
  if(airOutlets){
    takeoff.airOutlets=airOutlets;
    const supply=takeoff.rows.find(r=>r.id==="note:supply-air"),located=airOutlets.rows.filter(r=>r.location.kind==="supply_duct");
    if(supply&&located.length){
      supply.locatedDrawingCount=located.length;
      supply.detail=`已按可见内框和送风管逐一定位 ${located.length} 处，已含在风口规格行内。其他风口的功能及详图对应待核。`;
      supply.sources.push({table:"inserts",snapshotId:inserts.snapshotId,handles:located.slice(0,4).map(r=>r.outlet)});
    }
  }
  const circuits=scaleToMeters?projectCadHvacSupplyCircuits(takeoff,selections,indoorPlacements,scaleToMeters,HVAC_LAYERS):undefined;
  if(circuits){
    takeoff.supplyCircuits=circuits;
    const flexible=takeoff.rows.find(r=>r.id==="note:flexible"),ports=circuits.circuits.flatMap(c=>c.ports);
    if(flexible&&ports.length){
      flexible.detail=`已定位 ${ports.length} 处室内机送风接口，逐台截面见「室内机送风回路」。软接件数、做法及安装长度待核。`;
      flexible.sources.push({table:"entities",snapshotId:selections.ductGeometry!.snapshotId,handles:ports.slice(0,4).map(p=>p.opening)});
    }
  }

  if(scope)applyCadHvacSheetScope(takeoff,scope);
  const insulation=scaleToMeters&&ductGeometry?projectCadHvacDuctInsulation(takeoff,noteGroups,ductGeometry,scaleToMeters):undefined;
  if(insulation){
    takeoff.ductInsulation=insulation;
    const parts=cadHvacDuctMaterialPieces(takeoff)??[],evaluated=parts.filter(p=>p.insulation);
    if(evaluated.length){
      const outer=evaluated.reduce((s,p)=>s+p.insulation!.outer,0);
      const item=takeoff.rows.find(r=>r.id==="note:duct-insulation")!;
      item.detail=(item.detail+` 若采用该条款并覆盖已核的 ${evaluated.length} 件送风管，按 ${insulation.thicknessMm} mm 等厚、端口平切试算，外表面积 ${outer.toFixed(6)} m²。逐件面积与适用范围见「风管材料与保温」。`).slice(0,512);
    }
  }
  const roof=scaleToMeters&&drawnOutdoorSymbols.length?projectCadHvacRoofSupports(sourceSha256,scaleToMeters,selections,drawnOutdoorSymbols):undefined;
  if(roof){
    takeoff.roofSupports=roof;
    const positions=roof.units.reduce((n,u)=>n+u.projections.length,0);
    for(const row of takeoff.rows.filter(r=>r.id==="note:outdoor-pad"||r.id==="note:anchors")){
      const need=row.id==="note:anchors"?"逐脚锚固方式、螺栓规格和根数待设备详图确认。":"逐脚是否设垫、垫材规格和件数待设备详图确认。";
      row.detail=(`本项目点位示意图中 ${roof.units.length} 个外机图块的 ${positions} 处外伸轮廓完整落在 ${roof.strips.length} 条带内。`+need+row.detail).slice(0,512);
      row.sources.push(proof("entities",selections.roofBlockLines!,selections.roofBlockLines!.rows.filter(r=>roof.units[0]!.projections.some(p=>p.cap===r.handle))),
        proof("entities",pipeFrames!,roof.strips.slice(0,4).map(b=>({handle:b.handle}))));
    }
  }
  const risers=scaleToMeters?projectCadHvacVerticalRisers(takeoff,selections,scaleToMeters,HVAC_LAYERS):undefined;
  if(risers){
    takeoff.verticalRisers=risers;
    const schedule=cadHvacRiserSchedule(risers),cold=takeoff.rows.find(r=>r.id==="pipe:refrigerant-riser"),water=takeoff.rows.find(r=>r.id==="pipe:condensate-riser");
    if(cold){
      const stations=risers.refrigerant.flatMap(sys=>[...sys.plans,sys.top]);
      cold.locatedDrawingCount=stations.length;
      cold.detail=`楼层和屋面共定位 ${stations.length} 个圆位，核对 ${risers.refrigerant.length} 个系统。按图上对应关系有 ${schedule.cold.reduce((n,s)=>n+s.floors.length,0)} 个系统跨层区间。竖向净高待各层标高，安装长度另需接管和偏移尺寸。`;
      cold.sources.push(proof("entities",selections.refrigerantSystemGeometry!,stations.slice(0,4).map(p=>({handle:p.circles[0]}))),
        proof("texts",texts,risers.refrigerant.slice(0,4).map(sys=>({handle:sys.top.tag!.label}))));
    }
    if(water&&risers.condensate.length){
      const stations=risers.condensate.flatMap(g=>g.plans);
      water.locatedDrawingCount=stations.length;
      water.detail=`已定位 ${stations.length} 个与排水管端相接的圆位，另有 ${risers.openDrain.length} 个圆位的接管待核。按同位圆心可列 ${schedule.water.reduce((n,s)=>n+s.floors.length,0)} 个相邻层区间，竖向连续性、管底标高及实际去向待确认。`;
      water.sources.push(proof("entities",selections.drainGeometry!,stations.slice(0,4).map(p=>({handle:p.circles[0]}))));
    }
  }
  const roofConnections=scaleToMeters?projectCadHvacRoofConnections(takeoff,selections,scaleToMeters,HVAC_LAYERS.outdoor):undefined;
  if(roofConnections)takeoff.roofConnections=roofConnections;
  if(roofSchematic&&pipeFrames){
    const roofRoutes=cadHvacRoofRouteSchedule(takeoff);
    for(const {mm,sketchMeters} of cadHvacRoofBranchTotals(takeoff)!.perSize){
      const item=takeoff.rows.find(r=>r.id==="pipe:copper:"+mm);if(!item)continue;
      const branches=roofSchematic.branches.filter(b=>b.diameter&&(b.diameter.firstMm===mm||b.diameter.secondMm===mm));
      const trial=roofRoutes?.bySize.find(r=>r.mm===mm);
      const scope=trial?`若各对应系统均沿共用线并维持支线管径，围框出边至图示终点按该径试算 ${trial.meters.toFixed(6)} m。端点含已到机壳边及停在壳外的支线。`:"";
      item.detail=(`屋面点位示意图有 ${branches.length} 条支线按标注位置对应 Φ${mm}，图示长度 ${sketchMeters.toFixed(6)} m。`+scope+"楼层局部米数和屋面实际敷设另核。 "+item.detail).slice(0,512);
      const marks=proof("texts",texts,branches.slice(0,4).map(b=>({handle:b.diameter!.label})));
      const paths=proof("entities",pipeFrames,branches.slice(0,4).map(b=>({handle:b.handle})));
      item.sources.push(...[marks,paths].slice(0,4-item.sources.length));
    }
  }
  const annotations=scaleToMeters?readCadHvacPlanCallouts(takeoff,selections,scaleToMeters):undefined;
  const capacities=new Map(matches.map(m=>[m.equipment.row.handle!,{kw:Number(m.tag.capacity),label:m.tag.row.handle!}]));
  if(annotations&&scaleToMeters){
    const plan=projectCadHvacPlanCoordination(takeoff,selections,annotations.marks,indoorPlacements,outlets,capacities,
      {units:!excluded.has(HVAC_LAYERS.indoor),outlets:!excluded.has(HVAC_LAYERS.outlets)},scaleToMeters);
    if(plan)takeoff.planCoordination=plan;
  }
  const equipment=indoorPlacements.map(p=>({equipment:p.insert.handle!,capacityKw:capacities.get(p.insert.handle!)?.kw??null,capacityLabel:capacities.get(p.insert.handle!)?.label??null}));
  const coordination=annotations&&scaleToMeters&&!excluded.has(HVAC_LAYERS.indoor)?projectCadHvacReturnCoordination(takeoff,selections,scaleToMeters,annotations,equipment):undefined;
  if(coordination){
    takeoff.returnCoordination=coordination;
    const r=takeoff.rows.find(r=>r.id==="note:return-air");
    if(r){
      r.locatedDrawingCount=coordination.rows.length;
      const floors=coordination.rows.reduce((sum,c)=>sum+c.floors.length,0);
      const expansion=coordination.rows.every(c=>c.floors.length)?`按图框楼层展开 ${floors} 处`:"共用平面的展开层数待核";
      r.detail=(`本项目回风协调批注已定位 ${r.locatedDrawingCount} 处，${expansion}。开孔尺寸及引线见「回风协调与开孔」。风口形式和安装件数待定。`+r.detail).slice(0,512);
      if(r.sources.length<4)r.sources.push({table:"entities",snapshotId:selections.returnNotes!.snapshotId,handles:coordination.rows.slice(0,4).map(c=>c.note)});
    }
  }
  return takeoff;
}
