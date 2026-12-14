import {createHash} from "node:crypto";
import {bilingualCadSourceIdentifierParts,cadBuildingRouteTerms,cadElectricalRouteTerms,cadFirePipeSpecificationTerms,cadPlumbingRouteTerms,foldCadSourceIdentifier,foldCadSourceTerm,indexCadSourceTerms,readCadSourceIdentifierConcept} from "../cad_source_terms.js";
import {readSourcePipeInsulationAnnotations,readSourcePipeMaterialAnnotations,reviewSourceDimensionAnnotations,reviewSourcePipeAnnotations} from "../cad_source_area_annotations.js";
import {reviewSourceCableAnnotations} from '../../drawing-review/electrical/cable_annotations.js';
import {readCadBuswayAnnotations} from "../cad_busway_annotations.js";
import {calculateBuildingQuantity,normalizedBuildingLength,type QuantityFact} from "./building_quantity_engine.js";
import {buildingQuantityField} from "./building_quantity_catalog.js";
import {cadCenterlineReviewLimits,projectCadCenterlineRoutes} from "./cad_centerline_routes.js";
import {readDuctLine} from "./cad_hvac_duct_surface.js";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";
import {readModelSourceSchedules,readVisibleSourceLayers,reviewBuswaySchedule} from "./building_quantity_source_schedules.js";

type Query={table:"layers"|"drawings"|"entities"|"quantity_primitives"|"texts";offset:number;limit:number;expectedSnapshotId?:string;
  filters?:Record<string,string|string[]>;fieldNames:string[]};
type ReadPage={rows:Record<string,string>[];page:{totalRows:number;nextOffset:number|null;snapshotId:string}};
type RouteSource="electrical_routes"|"plumbing_routes"|"structural_routes"|"wall_routes";
const plumbingLabels={domestic_cold_water:"生活冷水管中心线",domestic_hot_water:"生活热水管中心线",
  domestic_hot_water_return:"生活热水回水管中心线",sanitary_drain:"污废水管中心线",plumbing_vent:"排水通气管中心线",
  storm_drain:"雨水管中心线",reclaimed_water:"中水管中心线",
  sprinkler_pipe:"喷淋管中心线",fire_hydrant_pipe:"消火栓管中心线",
  fire_standpipe:"消防立管中心线",fire_water_supply:"消防给水中心线"} as const;
type PlumbingRole=keyof typeof plumbingLabels;
const labels={busway:"母线槽中心线",cable_tray:"桥架中心线",conduit:"电气线管中心线",cable:"电缆图面路线",
  cable_trunking:"电缆线槽中心线",electrical_duct_bank:"电缆排管中心线",
  rectangular_beam:"矩形梁中心线",wall:"墙体中心线",...plumbingLabels};
type Role=keyof typeof labels;
const excluded=new Set(["ANNO","ANNOTATION","DIM","TEXT","TAG","LABEL","LEGEND","DETAIL","SECTION","DEMO","DEMOLITION",
  "EXIST","EXISTING","REMOVED","OUTLINE","EDGE","DOUBLE","FITTING","FITTINGS","SUPPORT","SUPPORTS","HIDDEN","XREF"]);
const qualifiedPipeLayers=indexCadSourceTerms(cadPlumbingRouteTerms,foldCadSourceIdentifier);
const qualifiedElectricalLayers=indexCadSourceTerms(cadElectricalRouteTerms,foldCadSourceIdentifier);
const qualifiedBuildingLayers=indexCadSourceTerms(cadBuildingRouteTerms,foldCadSourceIdentifier);
const constantSectionPhrase=/\bCONSTANT (?:CROSS )?SECTION\b/u;
const serviceCenterlineLayer=/^[^ ._-]+[ ._-]+(.+?)(?:[ ._-]+(?:MARK|ID|编号)[ ._-]+([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?))?[ ._-]+(?:CENTERLINE|CENTRELINE|CL|中心线)$/u;
const trailingSectionQualifier=/ (?:CONSTANT (?:CROSS )?SECTION|UNIFORM|PRISMATIC|等截面)$/u;

function electricalCenterline(layer:string){
  const match=serviceCenterlineLayer.exec(layer);
  if(!match)return;
  const descriptor=match[1]!;
  const suffix=match[2]?null:/^(.+?)[ ._-]+([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)$/u.exec(descriptor);
  const key=foldCadSourceIdentifier(suffix?.[1]??descriptor);
  return {role:readCadSourceIdentifierConcept(qualifiedElectricalLayers,key),
    mark:match[2]??suffix?.[2],bilingual:bilingualCadSourceIdentifierParts(key).length>0};
}

function plumbingRole(words:string[],layer:string):PlumbingRole|undefined{
  const has=(...tokens:string[])=>tokens.some(token=>words.includes(token));
  const plumbingPrefix=["P","PLBG","PLUMBING","给排水"].includes(words[0]!);
  const firePrefix=["FP","FIRE","FIREPROTECTION","消防"].includes(words[0]!);
  if(!plumbingPrefix&&!firePrefix)return;
  const fireContext=firePrefix||has("FIRE","FIREPROTECTION","消防");
  const equipment=has("HEAD","HEADS","NOZZLE","NOZZLES","VALVE","VALVES","EQUIPMENT","FDC","喷头","阀门","设备");
  if(equipment)return;
  const system=serviceCenterlineLayer.exec(layer)?.[1];
  const systemKey=system&&foldCadSourceIdentifier(system);
  const qualified=systemKey&&readCadSourceIdentifierConcept(qualifiedPipeLayers,systemKey);
  if(qualified){
    if(Object.hasOwn(cadFirePipeSpecificationTerms,qualified)||plumbingPrefix&&!fireContext)return qualified;
    return;
  }
  if(systemKey&&bilingualCadSourceIdentifierParts(systemKey).length)return;
  const domestic=has("DOMESTIC","POTABLE")&&has("WATER");
  const hot=has("DHW","生活热水","生活热水管","生活热水供水")||domestic&&has("HOT");
  const hotReturn=has("DHWR","生活热水回水","生活热水回水管")||hot&&has("RETURN","RECIRC","RECIRCULATION","CIRCULATION","回水");
  if(hotReturn&&has("SUPPLY"))return;
  const roles:Array<[PlumbingRole,boolean]>=[
    ["domestic_cold_water",has("DCW","生活冷水","生活冷水管","生活给水","生活给水管")||domestic&&has("COLD")],
    ["domestic_hot_water",hot&&!hotReturn],
    ["domestic_hot_water_return",hotReturn],
    ["sanitary_drain",has("SAN","SANITARY","污废水","污水","污水管","废水","废水管","污废水管")],
    ["plumbing_vent",has("VENT","排水通气","排水通气管","通气管")],
    ["storm_drain",has("STORM","RAINWATER","雨水","雨水管")||has("RAIN")&&has("WATER")],
    ["reclaimed_water",has("中水","中水管","再生水","再生水管")||has("RECLAIMED")&&has("WATER")],
  ];
  const fireRoles:Array<[PlumbingRole,boolean]>=[
    ["sprinkler_pipe",has("SPRINKLER","SPRINKLERS","喷淋","喷淋管","喷淋管道","自动喷水灭火管")||fireContext&&has("SPRK")],
    ["fire_hydrant_pipe",has("消火栓","消火栓管","消火栓管道")||fireContext&&has("HYDRANT")],
    ["fire_standpipe",has("消防立管")||fireContext&&has("STANDPIPE")],
    ["fire_water_supply",has("消防给水","消防给水管","消防给水管道")||fireContext&&has("WATER")&&has("MAIN","SUPPLY")],
  ];
  const matches=[...roles,...fireRoles].filter(([,matched])=>matched);
  if(matches.length!==1)return;
  const match=matches[0]!;
  if(fireRoles.includes(match))return match[0];
  if(plumbingPrefix&&!fireContext)return match[0];
}

function sourceRouteRole(layer:Record<string,string>,source:RouteSource):Role|undefined{
  const name=layer.name;
  if(!name||name.length>160||name.includes("|")||layer.isOff!=="false"||layer.isFrozen!=="false")return;
  const label=foldCadSourceTerm(name);
  const words=label.split(/[\s_.-]+/u);
  const routeTokens=source==="structural_routes"
    ?words.join(" ").replace(constantSectionPhrase," ").split(/ +/u):words;
  if(routeTokens.some(word=>excluded.has(word))||/标注|轮廓|边线|详图|拆除|配件|支吊架/u.test(name))return;
  const has=(...tokens:string[])=>tokens.some(token=>words.includes(token));
  if(!has("CENTERLINE","CENTRELINE","CL","中心线"))return;
  if(source==="wall_routes"||source==="structural_routes"){
    const wall=source==="wall_routes";
    const prefixes=wall?["A","ARCH","ARCHITECTURAL","建筑","S","STR","结构"]:["S","STR","STRUCTURAL","结构"];
    if(!prefixes.includes(words[0]!)||wall&&has("EXST","既有","现状"))return;
    const descriptor=serviceCenterlineLayer.exec(label)?.[1];
    if(descriptor){
      const key=foldCadSourceIdentifier(descriptor).replace(trailingSectionQualifier,"");
      const role=readCadSourceIdentifierConcept(qualifiedBuildingLayers,key);
      if(role===(wall?"wall":"rectangular_beam"))return role;
      // An explicitly paired name must agree on both sides before legacy token matching.
      if(key.includes("/")||bilingualCadSourceIdentifierParts(key).length||
        /[()]/u.test(key)&&/[A-Z]/u.test(key)&&/\p{Script=Han}/u.test(key))return;
    }
    if(wall)return has("WALL","墙","墙体")?"wall":undefined;
    const rectangular=has("矩形梁","RECTANGULARBEAM")||has("BEAM","梁")&&has("RECT","RECTANGULAR","矩形");
    return rectangular?"rectangular_beam":undefined;
  }
  if(source==="plumbing_routes")return plumbingRole(words,label);
  if(!["E","ELEC","ELECTRICAL","电气"].includes(words[0]!))return;
  const qualified=electricalCenterline(label);
  if(qualified?.role)return qualified.role;
  if(has("BUSWAY","BUSDUCT","BUSBAR","母线槽","母線槽")||has("BUS")&&has("BAR","DUCT"))return;
  if(qualified?.bilingual||has("TRUNKING","WIREWAY","DUCT","DUCTBANK","线槽","电缆线槽","电气线槽","电缆沟","电缆排管","电力排管"))return;
  const tray=has("TRAY","CABLETRAY","桥架","电缆桥架")||has("CABLE")&&has("LADDER");
  const conduit=has("CONDUIT","电线管","电气导管","穿线管");
  const cable=!tray&&has("CABLE","电缆");
  if(Number(tray)+Number(conduit)+Number(cable)!==1)return;
  return tray?"cable_tray":conduit?"conduit":"cable";
}

const openTopSolidTrayLayer=/^(?:E|ELEC|ELECTRICAL|电气)[ ._-]+(?:CABLE[ ._-]+TRAY|TRAY|电缆桥架|桥架)[ ._-]+(?:OPEN[ ._-]+TOP[ ._-]+SOLID[ ._-]+BOTTOM|(?:开口|上开口?)实底)[ ._-]+(?:MARK|ID|编号)[ ._-]+([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)[ ._-]+(?:CENTERLINE|CENTRELINE|CL|中心线)$/u;

function sourceRouteMark(layer:string,role:Role,source:RouteSource){
  const label=foldCadSourceTerm(layer);
  if(source!=="electrical_routes")return /(?:^|[ ._-])(?:MARK|ID|编号)[ ._-]+([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)[ ._-]+(?:CENTERLINE|CENTRELINE|CL|中心线)$/u.exec(label)?.[1];
  const openTray=role==="cable_tray"?openTopSolidTrayLayer.exec(label):null;
  if(openTray)return openTray[1];
  const qualified=electricalCenterline(label);
  if((role==="cable"||role==="cable_tray"||role==="busway")&&qualified?.role===role)return qualified.mark;
}

function npsComparisonKey(value:string){
  const fraction=/^(?:([0-9]+)[ -])?([0-9]+)\/([0-9]+)$/u.exec(value);
  const exact=fraction?quantityAdd(quantityDecimal(fraction[1]??"0"),{n:BigInt(fraction[2]!),d:BigInt(fraction[3]!)}):
    quantityAdd(quantityDecimal(value),quantityDecimal("0"));
  return `${exact.n}/${exact.d}`;
}

async function readRouteSpecifications(sourceSha256:string,sections:readonly {layer:string;role:Role}[],query:(query:Query)=>Promise<ReadPage>,
  source:RouteSource,ambiguousMarks:ReadonlySet<string>,layers:{rows:ReadPage["rows"];snapshotId:string}){
  const plumbing=source==="plumbing_routes",structural=source==="structural_routes",wall=source==="wall_routes";
  const visibleNoteLayers=new Set(layers.rows.filter(row=>row.isOff==="false"&&row.isFrozen==="false").map(row=>row.name));
  const targets=new Map<string,{role:Role;mark:string}>();
  const output=new Map<string,unknown>();
  const rectangularSections=new Map<string,{width:QuantityFact;height:QuantityFact}>();
  const wallDimensions=new Map<string,Partial<Record<"rise"|"thickness",QuantityFact>>>();
  const pipeOuterDiameters=new Map<string,QuantityFact>();
  const pipeInsulation=new Map<string,QuantityFact|null>();
  for(const section of sections){
    const mark=sourceRouteMark(section.layer,section.role,source);
    if(!mark)continue;
    if(ambiguousMarks.has(mark))output.set(section.layer,{mark,status:"ambiguous_route_mark",matchCount:0,conflictingFields:[],
      annotations:[],physicalRouteAssociationConfirmed:false});
    else targets.set(section.layer,{role:section.role,mark});
  }
  const marks=[...new Set([...targets.values()].map(target=>target.mark))];
  const buswaySchedules=[...targets.values()].some(target=>target.role==="busway")?
    await readModelSourceSchedules(sourceSha256,query):undefined;
  for(let index=0;index<marks.length;index+=20){
    const batch=marks.slice(index,index+20);
    const texts=await query({table:"texts",offset:0,limit:200,filters:{containerName:"Model",textContains:batch},
      fieldNames:["drawingId","entityId","handle","entityType","containerName","layer","text","plainText"]});
    const complete=texts.page.nextOffset===null;
    const rows=complete?texts.rows.filter(row=>row.containerName==="Model"&&(!plumbing||visibleNoteLayers.has(row.layer))):[];
    const cables=source!=="electrical_routes"?[]:reviewSourceCableAnnotations(rows,sourceSha256,texts.page.snapshotId).items.flatMap(item=>{
      const mark=item.declaredCableMark?.mark;
      return mark&&batch.includes(mark)?[{role:"cable",mark,item,values:{cores:item.declaredCoreCount,
        [item.conductorSize.canonicalUnit]:item.conductorSize.kind==="cross_section_area"?
          quantityFormat(quantityDecimal(item.conductorSize.declaredValue),12):item.conductorSize.declaredValue}}]:[];
    });
    const dimensions=plumbing?[]:reviewSourceDimensionAnnotations(rows,sourceSha256,texts.page.snapshotId).items;
    const sizes=wall?[]:dimensions.flatMap(item=>{
      const mark=item.declaredComponentMark?.mark;
      if(!mark||!batch.includes(mark))return [];
      const section=readRouteSectionDimension(item,structural);
      return section?[{role:structural?"rectangular_beam":"cable_tray",mark,item,...section}]:[];
    });
    const walls=wall?dimensions.flatMap(item=>{
      const mark=item.declaredComponentMark?.mark;
      const field=item.declarationConcept==="wall_height"?"rise":item.declarationConcept==="wall_thickness"?"thickness":undefined;
      if(!field||!mark||!batch.includes(mark)||!("declaredValue" in item)||typeof item.declaredValue!=="string"||
        typeof item.canonicalUnit!=="string")return [];
      const exact=normalizedBuildingLength(item.declaredValue,item.canonicalUnit);
      const fact:QuantityFact={value:item.declaredValue,unit:item.canonicalUnit,basis:buildingQuantityField(field).basis,
        witness:{sourceSha256,snapshotId:texts.page.snapshotId,table:"texts",rowId:item.entityId,field:dimensionValueField(item),kind:"source_annotation"}};
      const wallDimension:{field:"rise"|"thickness";fact:QuantityFact}={field,fact};
      return [{role:"wall",mark,item,values:{[field]:String(exact.n)+"/"+String(exact.d)},wallDimension}];
    }):[];
    const pipes=plumbing?reviewSourcePipeAnnotations(rows,sourceSha256,texts.page.snapshotId).items.flatMap(item=>{
      const mark=item.declaredPipeMark?.mark;
      if(!mark||!batch.includes(mark))return [];
      const size=item.pipeSize;
      const values=size.kind==="outside_diameter"?{outside_diameter:exactLengthKey(size.declaredValue,size.canonicalUnit)}:
        {[size.notation]:size.notation==="NPS"?npsComparisonKey(size.declaredValue):size.declaredValue};
      const outerDiameter:QuantityFact|undefined=size.kind==="outside_diameter"?{
        value:size.declaredValue,unit:size.canonicalUnit,basis:buildingQuantityField("outerDiameter").basis,
        witness:{sourceSha256,snapshotId:texts.page.snapshotId,table:"texts",rowId:item.entityId,
          field:"pipeSize.declaredValue",kind:"source_annotation"},
      }:undefined;
      return [{role:item.declaredPipeFamily??"plumbing",mark,item,values,outerDiameter}];
    }):[];
    const insulation=plumbing?readSourcePipeInsulationAnnotations(rows,sourceSha256,texts.page.snapshotId).flatMap(item=>{
      const mark=item.declaredPipeMark.mark;
      if(!batch.includes(mark))return [];
      const {declaredValue,canonicalUnit}=item.insulationThickness;
      const insulationThickness:QuantityFact={value:declaredValue,unit:canonicalUnit,basis:buildingQuantityField("insulationThickness").basis,
        witness:{sourceSha256,snapshotId:texts.page.snapshotId,table:"texts",rowId:item.entityId,
          field:"insulationThickness.declaredValue",kind:"source_annotation"}};
      return [{role:item.declaredPipeFamily??"plumbing",mark,item,values:{insulation_thickness:exactLengthKey(declaredValue,canonicalUnit)},insulationThickness}];
    }):[];
    const materials=plumbing?readSourcePipeMaterialAnnotations(rows,sourceSha256,texts.page.snapshotId).flatMap(item=>{
      const mark=item.declaredPipeMark.mark;
      return batch.includes(mark)?[{role:item.declaredPipeFamily??"plumbing",mark,item,
        values:{material:foldCadSourceTerm(item.declaredMaterial)}}]:[];
    }):[];
    const buswayMarks=new Set([...targets.values()].filter(target=>target.role==="busway"&&batch.includes(target.mark)).map(target=>target.mark));
    const busways=buswayMarks.size===0?[]:readCadBuswayAnnotations(rows,sourceSha256,texts.page.snapshotId)
      .filter(item=>buswayMarks.has(item.mark)).map(item=>({
        role:"busway" as const,mark:item.mark,item,values:{rated_current_amperes:item.ratedCurrent.normalizedAmperes},
      }));
    const visibleBuswayNotes=await readVisibleSourceLayers([...new Set(busways.map(({item})=>item.layer))],sourceSha256,query);
    const candidates=[...cables,...sizes,...pipes,...insulation,...materials,...walls,...busways.filter(({item})=>visibleBuswayNotes.has(item.layer))];
    const witnessKeys=candidates.map(({item})=>JSON.stringify([item.entityId,"sourceDimensionIndex" in item?item.sourceDimensionIndex:null]));
    if(new Set(witnessKeys).size!==witnessKeys.length)throw Error("Duplicated route specification source text");
    const ids=[...new Set(candidates.map(({item})=>item.entityId))];
    const byId=new Map<string,Record<string,string>>(),scopeSnapshots:string[]=[];
    for(let start=0;start<ids.length;start+=16){
      const slice=ids.slice(start,start+16);
      const scope=await query({table:"entities",offset:0,limit:slice.length,filters:{entityId:slice},
        fieldNames:["drawingId","entityId","handle","containerName","containerType","entityType",...(visibleBuswayNotes.size?["layer"]:[])]});
      if(scope.rows.length!==slice.length||scope.page.nextOffset!==null||
        scope.rows.some(row=>!slice.includes(row.entityId!)||byId.has(row.entityId!)))throw Error("Route specification scope is incomplete");
      scopeSnapshots.push(scope.page.snapshotId);
      for(const row of scope.rows)byId.set(row.entityId!,row);
    }
    const verified=candidates.filter(({item,role})=>{
      const row=byId.get(item.entityId);
      if(!row||row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||row.handle!==item.handle||row.containerName!==item.containerName||
        role==="busway"&&"ratedCurrent" in item&&row.layer!==item.layer||
        !["TEXT","MTEXT"].includes(row.entityType??""))throw Error("Route specification scope changed");
      return row.containerType==="layout";
    });
    for(const [layer,target] of targets){
      if(!batch.includes(target.mark))continue;
      const matches=verified.filter(candidate=>candidate.mark===target.mark&&
        (candidate.role===target.role||plumbing&&candidate.role==="plumbing"));
      const schedule=target.role==="busway"&&buswaySchedules?reviewBuswaySchedule(buswaySchedules,target.mark,"Model"):undefined;
      const values=new Map<string,Set<string>>();
      for(const match of matches)for(const [field,value] of Object.entries(match.values)){
        const alternatives=values.get(field)??new Set<string>();
        alternatives.add(value);values.set(field,alternatives);
      }
      const scheduledAmperes=schedule?.ratedCurrentAmperes;
      if(scheduledAmperes)values.set("rated_current_amperes",new Set([...(values.get("rated_current_amperes")??[]),scheduledAmperes]));
      const conflictingFields=[...values].filter(([,alternatives])=>alternatives.size>1).map(([field])=>field);
      const ratedCurrent=values.get("rated_current_amperes");
      if(plumbing&&complete){
        if(conflictingFields.every(field=>field==="insulation_thickness"||field==="material")){
          const diameter=matches.find(match=>"outerDiameter" in match&&match.outerDiameter);
          if(diameter&&"outerDiameter" in diameter&&diameter.outerDiameter)pipeOuterDiameters.set(layer,diameter.outerDiameter);
        }
        const insulationNote=matches.find(match=>"insulationThickness" in match);
        if(insulationNote&&"insulationThickness" in insulationNote)
          pipeInsulation.set(layer,conflictingFields.includes("insulation_thickness")?null:insulationNote.insulationThickness);
      }
      const differentNotations=values.has("AWG")&&values.has("mm2")||values.has("DN")&&values.has("NPS");
      const sectionFacts:Partial<Record<"width"|"height",QuantityFact>>={};
      for(const match of matches)if("fields" in match&&match.fields){
        sectionFacts.width??=match.fields.width;
        sectionFacts.height??=match.fields.height;
      }
      const {width,height}=sectionFacts;
      const measuredPair=width&&height?[exactLengthKey(width.value,width.unit),exactLengthKey(height.value,height.unit)].sort():[];
      const unassignedPairs=matches.flatMap(match=>"unassigned" in match&&match.unassigned?[match.unassigned]:[]);
      const openTray=target.role==="cable_tray"&&openTopSolidTrayLayer.test(foldCadSourceTerm(layer));
      const unorderedConflict=(structural||openTray)&&measuredPair.length===2&&unassignedPairs.some(pair=>
        pair.length===2&&pair.some((value,index)=>value!==measuredPair[index]));
      const sectionUsable=(structural||openTray)&&width&&height&&!unorderedConflict&&unassignedPairs.every(pair=>pair.length===2);
      if(complete&&sectionUsable&&!conflictingFields.length&&width&&height)rectangularSections.set(layer,{width,height});
      if(wall&&complete){
        const fields:Partial<Record<"rise"|"thickness",QuantityFact>>={};
        for(const match of matches)if("wallDimension" in match&&match.wallDimension){
          const {field,fact}=match.wallDimension;
          if(!conflictingFields.includes(field))fields[field]??=fact;
        }
        wallDimensions.set(layer,fields);
      }
      const scheduleStatus=schedule?.status;
      const unresolvedSchedule=scheduleStatus&&scheduleStatus!=="no_matching_row"&&scheduleStatus!=="matched_schedule_row"&&
        scheduleStatus!=="schedule_values_missing"?scheduleStatus:undefined;
      const status=!complete?"search_incomplete":conflictingFields.length?"conflicting_specifications":unresolvedSchedule??(
        differentNotations?"different_size_notations":unorderedConflict?"conflicting_unordered_section":
        (structural||openTray)&&matches.length&&!sectionUsable?"section_axes_unverified":
        scheduleStatus==="matched_schedule_row"?(matches.length?"matched_text_and_schedule_candidates":"matched_schedule_candidates"):
        matches.length?"matched_text_candidates":"no_matching_declaration");
      const material=matches.find(match=>"declaredMaterial" in match.item)?.item;
      output.set(layer,{mark:target.mark,basis:target.role==="busway"?"explicit_busway_layer_and_matching_source_mark":
        "explicit_same_layout_layer_and_text_mark",sourceTextSnapshotId:texts.page.snapshotId,
        ...(plumbing&&matches.length?{textLayerSnapshotIds:[layers.snapshotId]}:{}),
        ...(complete&&material&&"declaredMaterial" in material&&values.get("material")?.size===1?
          {declaredMaterial:material.declaredMaterial,materialTextHandle:material.handle}:{}),
        ...(target.role==="busway"&&complete&&!unresolvedSchedule&&ratedCurrent?.size===1?{ratedCurrentAmperes:[...ratedCurrent][0]!}:{}),
        ...(schedule?.declaredModel&&complete?{declaredModel:schedule.declaredModel}:{}),
        ...(schedule?{scheduleReview:schedule}:{}),
        ...(target.role==="busway"&&matches.length?{textLayerSnapshotIds:[...new Set(matches.flatMap(({item})=>
          "ratedCurrent" in item?[visibleBuswayNotes.get(item.layer)!]:[]))]}:{}),
        textEntitySnapshotId:scopeSnapshots.length===1?scopeSnapshots[0]:null,
        ...(scopeSnapshots.length>1?{textEntitySnapshotIds:scopeSnapshots}:{}),matchCount:matches.length,conflictingFields,
        status,
        annotations:matches.slice(0,6).map(match=>match.item),physicalRouteAssociationConfirmed:false});
    }
  }
  return {reviews:output,rectangularSections,wallDimensions,pipeOuterDiameters,pipeInsulation};
}

function exactLengthKey(value:string,unit:string){
  const {n,d}=normalizedBuildingLength(value,unit);
  return `${n}/${d}`;
}

function dimensionValueField(item:ReturnType<typeof reviewSourceDimensionAnnotations>["items"][number]){
  return "sourceDimensionIndex" in item&&typeof item.sourceDimensionIndex==="number"?
    `declarations[${item.sourceDimensionIndex}].declaredValue`:"declaredValue";
}

function readRouteSectionDimension(item:ReturnType<typeof reviewSourceDimensionAnnotations>["items"][number],structural:boolean){
  const prefix=structural?"beam":"cable_tray",otherSide=structural?"height":"depth";
  const values:Record<string,string>={},fields:Partial<Record<"width"|"height",QuantityFact>>={};
  const add=(axis:"width"|"height"|"depth",value:string,unit:string,sourceField:string)=>{
    values[axis]=exactLengthKey(value,unit);
    const field=axis==="width"?"width":"height";
    fields[field]={value,unit,basis:buildingQuantityField(field).basis,
      witness:{sourceSha256:item.sourceSha256,snapshotId:item.sourceSnapshotId,table:"texts",rowId:item.entityId,
        field:sourceField,kind:"source_annotation"}};
  };
  if(item.declarationConcept===(structural?"beam_section_size":"cable_tray_size")&&"declaredValues" in item&&item.declaredValues){
    const axes=item.declaredAxes?.map(axis=>axis==="depth"||axis==="height"?otherSide:axis);
    const sourceDimensions="sourceDimensions" in item&&Array.isArray(item.sourceDimensions)?item.sourceDimensions:undefined;
    const units=sourceDimensions?.map(dimension=>dimension.canonicalUnit)??[item.canonicalUnit,item.canonicalUnit];
    if(units.length!==2||!units.every((unit):unit is string=>typeof unit==="string"))return;
    if(!axes?.includes("width")||!axes.includes(otherSide)){
      return {values,fields,unassigned:axes?[]:item.declaredValues.map((value,index)=>exactLengthKey(value,units[index]!)).sort()};
    }
    for(const axis of ["width",otherSide] as const){
      const index=axes.indexOf(axis);
      add(axis,item.declaredValues[index]!,units[index]!,sourceDimensions?
        `sourceDimensions[${index}].declaredValue`:`declaredValues[${index}]`);
    }
  }else{
    const axis=item.declarationConcept===`${prefix}_width`?"width":item.declarationConcept===`${prefix}_depth`?otherSide:undefined;
    if(!axis||!("declaredValue" in item)||typeof item.declaredValue!=="string"||typeof item.canonicalUnit!=="string")return;
    add(axis,item.declaredValue,item.canonicalUnit,dimensionValueField(item));
  }
  return {values,fields,unassigned:null};
}

export class CenterlineReviewBudgetError extends Error {}

async function readServiceCenterlines(routeSource:RouteSource,sourceSha256:string,query:(query:Query)=>Promise<ReadPage>,selectedRole?:Role){
  const drawingId="cad-drawing:"+sourceSha256.slice(0,32);
  let sourceBytes=0;
  const collect=async(selection:Omit<Query,"offset"|"limit"|"expectedSnapshotId">,cap:number)=>{
    const rows:ReadPage["rows"]=[];
    let snapshotId:string|undefined,total:number|undefined;
    for(let cursor=0;;){
      const hit=await query({...selection,offset:cursor,limit:200,...(snapshotId?{expectedSnapshotId:snapshotId}:{})});
      if(hit.page.totalRows>cap)throw new CenterlineReviewBudgetError("Centerline source selection exceeds the evidence budget");
      if(snapshotId&&(snapshotId!==hit.page.snapshotId||total!==hit.page.totalRows)||hit.rows.some(row=>row.drawingId!==drawingId))
        throw Error("Centerline source selection changed");
      for(const row of hit.rows)for(const value of Object.values(row))sourceBytes+=Buffer.byteLength(value);
      if(sourceBytes>cadCenterlineReviewLimits.sourceBytes)throw new CenterlineReviewBudgetError("Centerline source selection exceeds the evidence byte budget");
      snapshotId=hit.page.snapshotId;total=hit.page.totalRows;rows.push(...hit.rows);
      if(hit.page.nextOffset===null)return {snapshotId,rows};
      cursor=hit.page.nextOffset;
    }
  };
  const drawing=await collect({table:"drawings",fieldNames:["drawingId","sha256","unitSource","unitConflictDetected","declaredScaleToMeters"]},1);
  const units=drawing.rows[0];
  if(units?.sha256!==sourceSha256)throw Error("Centerline units are unavailable");
  const scale=Number(units.declaredScaleToMeters);
  const scaleToMeters=units.unitSource==="insunits"&&units.unitConflictDetected==="false"&&Number.isFinite(scale)&&scale>0?scale:undefined;
  const layers=await collect({table:"layers",fieldNames:["drawingId","name","isOff","isFrozen"]},10000);
  const roles=new Map<string,Role>(),seen=new Set<string>();
  for(const row of layers.rows){
    const name=row.name!;
    if(seen.has(name)){roles.delete(name);continue;}
    seen.add(name);
    const role=sourceRouteRole(row,routeSource);
    if(role&&(!selectedRole||role===selectedRole))roles.set(name,role);
  }
  const names=[...roles.keys()],entityType=["LINE","LWPOLYLINE","POLYLINE","ARC","SPLINE"];
  const scope={containerName:"Model",containerType:"layout",entityType};
  const batches:Array<{geometry:Awaited<ReturnType<typeof collect>>;ledger:Awaited<ReturnType<typeof collect>>}>=[];
  const sourceSnapshots=[drawing.snapshotId,layers.snapshotId];
  let remainingGeometry=cadCenterlineReviewLimits.sourceRows,remainingLedger=cadCenterlineReviewLimits.sourceRows;
  for(let start=0;start<names.length;start+=20){
    const layer=names.slice(start,start+20);
    const geometry=await collect({table:"entities",filters:{...scope,layer},
      fieldNames:["drawingId","entityId","handle","ownerHandle","entityType","containerName","containerType","layer","geometryJson"]},remainingGeometry);
    sourceSnapshots.push(geometry.snapshotId);
    if(!geometry.rows.length)continue;
    const ledger=await collect({table:"quantity_primitives",filters:{...scope,layer,quantityScope:"placed_entity",quantityKind:"length"},
      fieldNames:["drawingId","entityId","handle","entityType","containerName","containerType","layer","quantityId","quantityScope",
        "quantityKind","sourceValue","normalizedValue","normalizedUnit","evidenceJson"]},remainingLedger);
    sourceSnapshots.push(ledger.snapshotId);
    if([...geometry.rows,...ledger.rows].some(row=>!layer.includes(row.layer!)||row.containerName!==scope.containerName||
      row.containerType!==scope.containerType||!entityType.includes(row.entityType!)))throw Error("Centerline source rows do not match the selected layers");
    remainingGeometry-=geometry.rows.length;remainingLedger-=ledger.rows.length;
    batches.push({geometry,ledger});
  }
  const wall=routeSource==="wall_routes";
  const routes=projectCadCenterlineRoutes({sourceSha256,scale:scaleToMeters,roles,layers,batches,horizontalLinesOnly:wall});
  if(batches.length&&!routes)throw new CenterlineReviewBudgetError("Centerline geometry exceeds the overlap review budget");
  return {routes,roles,layers,batches,sourceSnapshots};
}

type BuswayRunLayer={sourceLayer:string;sourceEntityCount:number;segments:Array<{sourceHandle:string;sourceEntityId:string;geometrySnapshotId:string;
  ledgerSnapshotId:string;geometryStatus:string;measuredLengthM:number|null}>};

export async function readBuswayRunInventory(sourceSha256:string,query:(query:Query)=>Promise<ReadPage>){
  const {routes,layers,batches}=await readServiceCenterlines("electrical_routes",sourceSha256,query,"busway");
  const runs=new Map<string,Map<string,BuswayRunLayer>>();
  for(const {geometry} of batches)for(const row of geometry.rows){
    const layer=row.layer!;
    const mark=sourceRouteMark(layer,"busway","electrical_routes");
    if(!mark)continue;
    const markLayers=runs.get(mark)??new Map<string,BuswayRunLayer>();
    const run=markLayers.get(layer)??{sourceLayer:layer,sourceEntityCount:0,segments:[]};
    run.sourceEntityCount++;
    markLayers.set(layer,run);
    runs.set(mark,markLayers);
  }
  for(const section of routes?.sections??[]){
    const mark=sourceRouteMark(section.layer,"busway","electrical_routes");
    if(!mark)continue;
    const source=batches[section.sourceSelection??0]!;
    const entity=source.geometry.rows.find(row=>row.handle===section.handle)!;
    if(!/^cad-entity:[a-f0-9]{32}$/u.test(entity.entityId??""))throw Error("Busway centerline source identity changed");
    const run=runs.get(mark)?.get(section.layer);
    if(!run)throw Error("Busway centerline source layer changed");
    run.segments.push({sourceHandle:section.handle,sourceEntityId:entity.entityId!,geometrySnapshotId:source.geometry.snapshotId,
      ledgerSnapshotId:source.ledger.snapshotId,geometryStatus:section.status,measuredLengthM:section.meters});
  }
  return {layerSnapshotId:layers.snapshotId,runs};
}

export async function queryBuildingServiceRoutes(input:{source:RouteSource;sourceSha256:string;offset:number;limit:number;layer?:string;
  query:(query:Query)=>Promise<ReadPage>}){
  const {source:routeSource,sourceSha256,offset,limit,layer,query}=input;
  const {routes,roles,layers,batches,sourceSnapshots}=await readServiceCenterlines(routeSource,sourceSha256,query);
  const wall=routeSource==="wall_routes";
  const sections=(routes?.sections??[]).filter(section=>layer===undefined||section.layer===layer);
  if(offset>sections.length)throw Error("Centerline offset exceeds total");
  const selected=sections.slice(offset,offset+limit);
  const plumbing=routeSource==="plumbing_routes",structural=routeSource==="structural_routes";
  const rolesByMark=new Map<string,Set<Role>>();
  if(plumbing)for(const section of routes?.sections??[]){
    const mark=sourceRouteMark(section.layer,section.role,routeSource);
    if(!mark)continue;
    const group=rolesByMark.get(mark)??new Set<Role>();
    group.add(section.role);rolesByMark.set(mark,group);
  }
  const ambiguousMarks=new Set([...rolesByMark].filter(([,group])=>group.size>1).map(([mark])=>mark));
  const {reviews:specifications,rectangularSections,wallDimensions,pipeOuterDiameters,pipeInsulation}=
    await readRouteSpecifications(sourceSha256,selected,query,routeSource,ambiguousMarks,layers);
  const records=selected.map(section=>{
    const source=batches[section.sourceSelection??0]!;
    const entity=source.geometry.rows.find(row=>row.handle===section.handle)!;
    const native=source.ledger.rows.find(row=>row.handle===section.handle);
    if(section.meters!==null&&(!native?.quantityId||!native.normalizedValue))throw Error("Centerline length witness is missing");
    const witness={sourceSha256,snapshotId:source.ledger.snapshotId,table:"quantity_primitives",rowId:native?.quantityId??section.handle,
      field:"evidenceJson.sourceVisibility",kind:"native_geometry" as const};
    const tray=section.role==="cable_tray";
    const raceway=section.role==="cable_trunking"||section.role==="electrical_duct_bank"||section.role==="busway"?section.role:undefined;
    const objectType=wall?"wall":structural?"beam":tray?"cable_tray":plumbing?"pipe":raceway??"geometry_path";
    const discipline=wall?"wall":structural?"structural":plumbing?"plumbing":"electrical";
    const scope={containerType:"layout",containerName:"Model",quantityScope:`source_${discipline}_centerline`};
    const objectId=`cad-${discipline}-route:`+
      createHash("sha256").update(JSON.stringify([sourceSha256,section.handle])).digest("hex").slice(0,32);
    const field=tray||plumbing||structural||wall||raceway?"centerlineLength":"pathLength";
    const fact:QuantityFact|undefined=section.meters!==null?{value:native!.normalizedValue!,unit:"m",basis:buildingQuantityField(field).basis,witness}:undefined;
    const words=structural||wall?foldCadSourceTerm(section.layer).split(/[\s_.-]+/u):[];
    const sectionLabel=words.join(" ");
    const constantSection=structural&&constantSectionPhrase.test(sectionLabel);
    const incompatibleBeamSection=structural&&
      /\b(?:NON ?(?:UNIFORM|PRISMATIC|CONSTANT)|NOT (?:UNIFORM|PRISMATIC|CONSTANT)|VARIABLE|STEPPED|HAUNCH(?:ED)?|TAPER(?:ING)?|HOLLOW|HSS|RHS|BOX SECTION|[IH] SECTION)\b/u.test(sectionLabel);
    const uniform=(words.some(word=>["UNIFORM","PRISMATIC","等截面"].includes(word))||constantSection)&&
      !words.some(word=>["VARYING","TAPERED","变截面"].includes(word)||wall&&["STEPPED","变厚","变高"].includes(word))&&!incompatibleBeamSection;
    const sectionSize=rectangularSections.get(section.layer);
    const wallSize=wallDimensions.get(section.layer);
    const outerDiameter=pipeOuterDiameters.get(section.layer);
    const insulationThickness=pipeInsulation.get(section.layer);
    const openTray=tray&&openTopSolidTrayLayer.test(foldCadSourceTerm(section.layer));
    const trayLine=openTray?readDuctLine(entity):undefined;
    const trayAreaAllowed=Boolean(fact&&sectionSize&&trayLine&&trayLine[0][2]===trayLine[1][2]);
    const ruleIds:string[]=[];
    if(wall){
      if(uniform&&wallSize?.rise){
        ruleIds.push("wall.gross_face_area");
        if(wallSize.thickness)ruleIds.push("wall.gross_volume");
      }
    }else if(!structural||uniform&&sectionSize){
      ruleIds.push(structural?"beam.volume":tray?"tray.length":plumbing?"pipe.length":
        raceway==="cable_trunking"?"trunking.length":raceway==="electrical_duct_bank"?"duct_bank.length":
        raceway==="busway"?"busway.length":"geometry.path_length");
      if(trayAreaAllowed)ruleIds.push("tray.open_solid_bottom_area");
      if(plumbing&&outerDiameter&&section.straight){
        ruleIds.push("pipe.external_area");
        if(insulationThickness)ruleIds.push("pipe.insulation_volume");
      }
    }
    const calculations=fact?ruleIds.map(rule=>calculateBuildingQuantity({objectId,sourceSha256,objectType,scope,
      fields:{[field]:fact,...sectionSize,...wallSize,...(outerDiameter?{outerDiameter}:{}),...(insulationThickness?{insulationThickness}:{})}},rule)):[];
    const unresolvedReason=section.status!=="measured"?section.status:(structural||wall)&&!uniform?"uniform_section_unverified":
      structural&&!sectionSize?"section_dimensions_unverified":wall&&(!wallSize?.rise||!wallSize.thickness)?"wall_dimensions_unverified":null;
    const trayAreaStatus=openTray?(calculations.find(calc=>calc.ruleId==="tray.open_solid_bottom_area")?.status??
      (section.status!=="measured"?section.status:!trayLine||trayLine[0][2]!==trayLine[1][2]?"tray_geometry_unverified":"section_dimensions_unverified")):undefined;
    const pipeAreaStatus=plumbing?(calculations.find(calc=>calc.ruleId==="pipe.external_area")?.status??
      (section.status!=="measured"?section.status:!outerDiameter?"outer_diameter_unverified":"straight_pipe_unverified")):undefined;
    const insulationVolumeStatus=insulationThickness===null?"insulation_thickness_conflict":insulationThickness?
      calculations.find(calc=>calc.ruleId==="pipe.insulation_volume")?.status??pipeAreaStatus:undefined;
    return {objectId,objectType,label:labels[section.role],sourceSha256,sourceTable:"entities",sourceRowId:entity.entityId,
      sourceSnapshotId:source.geometry.snapshotId,sourceLayer:section.layer,sourceHandles:[section.handle],scope,
      rawMeasurement:{pathLength:section.raw,lengthM:section.meters,routeReview:{family:section.role,status:section.status,
        geometrySnapshotId:source.geometry.snapshotId,ledgerSnapshotId:source.ledger.snapshotId,layerSnapshotId:layers.snapshotId,
        ...(structural?{uniformRectangularSectionDeclared:uniform}:wall?{uniformSectionDeclared:uniform,openingDeductionsApplied:false}:{}),
        ...(trayAreaStatus?{openSolidBottomAreaStatus:trayAreaStatus}:{}),
        ...(pipeAreaStatus?{externalAreaStatus:pipeAreaStatus}:{}),
        ...(insulationVolumeStatus?{insulationVolumeStatus}:{})}},
      ...(specifications.has(section.layer)?{specification:specifications.get(section.layer)}:{}),
      classificationStatus:`explicit_${discipline}_centerline_layer`,calculationStatus:calculations[0]?.status??"needs_review",
      unresolvedReason,calculations,approvedQuantity:null,installationQuantity:null,
      quantityEligible:false,scopeAdditive:false,professionalObjectIdentityConfirmed:false};
  });
  const snapshotId=(wall?"cad-wall-centerlines:":structural?"cad-structural-centerlines:":plumbing?"cad-plumbing-centerlines:":"cad-electrical-centerlines:")+
    createHash("sha256").update(JSON.stringify([sourceSha256,sourceSnapshots])).digest("hex");
  const coverage={candidateLayers:layer===undefined?roles.size:Number(roles.has(layer)),sections:sections.length,
    pendingSections:sections.filter(section=>section.meters===null).length};
  return {records,snapshotId,totalRows:sections.length,nextOffset:offset+records.length<sections.length?offset+records.length:null,coverage};
}
