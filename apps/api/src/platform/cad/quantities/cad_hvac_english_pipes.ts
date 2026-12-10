import {z} from "zod";
import type {CadHvacTakeoff,HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {projectCadCenterlineRoutes} from "./cad_centerline_routes.js";
import {readCadSourceDiameterValue,readSourcePipeMaterialAnnotations,reviewSourcePipeAnnotations} from "../cad_source_area_annotations.js";
import {normalizedBuildingLength} from "./building_quantity_engine.js";
import {quantityFormat} from "./quantity_decimal.js";
import {cadHvacRefrigerantAndDrainTerms,cadHydronicSystems,foldCadSourceIdentifier,foldCadSourceTerm,
  indexCadSourceTerms,readCadSourceIdentifierConcept,type CadHydronicRole} from "../cad_source_terms.js";

const roles=["refrigerant","liquid","gas","suction","hot_gas","condensate",...cadHydronicSystems.flatMap(system=>system.roles)] as const;
type Role=typeof roles[number];
export const englishPipeNames:Record<Role,string>={refrigerant:"冷媒管",liquid:"冷媒液管",gas:"冷媒气管",
  suction:"冷媒吸气管",hot_gas:"冷媒热气管",condensate:"冷凝水管",
  chilled_water:"冷冻水管（供回未分）",chilled_water_supply:"冷冻水供水管",chilled_water_return:"冷冻水回水管",
  heating_water:"采暖热水管（供回未分）",heating_water_supply:"采暖热水供水管",heating_water_return:"采暖热水回水管",
  condenser_water:"冷却水管（供回未分）",condenser_water_supply:"冷却水供水管",condenser_water_return:"冷却水回水管"};
const disallowed=["ANNO","ANNOTATION","TEXT","DIM","TAG","LABEL","NOTE","NOTES","LEGEND","SCHEDULE","DETAIL","DEMO",
  "DEMOLITION","EXIST","EXISTING","REMOVED","FITTING","FITTINGS","INSULATION","SYMBOL","SYMBOLS","OUTLINE","DOUBLE","SLEEVE",
  "RISER","RISERS","ELEVATION","SECTION","SCHEMATIC","HIDDEN","XREF"];
const snapshot=z.string().min(1).max(512);
const positive=z.number().finite().positive();
const sourceSelection=z.strictObject({geometrySnapshotId:snapshot,ledgerSnapshotId:snapshot});
const pipeNoteEvidence=z.strictObject({mark:z.string().min(1).max(14),textHandle:z.string().regex(/^[0-9A-F]{1,32}$/u),
  textSnapshotId:snapshot,rawText:z.string().min(1).max(512)});
const diameterEvidence=pipeNoteEvidence.extend({outerDiameterMm:z.string().regex(/^\d+(?:\.\d+)?$/u)});
const nominalEvidence=pipeNoteEvidence.extend({notation:z.enum(["DN","NPS"]),size:z.string().min(1).max(20)});
const materialEvidence=pipeNoteEvidence.extend({name:z.string().min(1).max(120)});
const materialReview=z.discriminatedUnion("status",[
  z.strictObject({status:z.literal("declared"),declarations:z.tuple([materialEvidence])}),
  z.strictObject({status:z.literal("conflicting"),declarations:z.array(materialEvidence).min(2).max(4)}),
]);
export const cadHvacEnglishPipesSchema=z.strictObject({geometrySnapshotId:snapshot,ledgerSnapshotId:snapshot,layersSnapshotId:snapshot,
  additionalSelections:z.array(sourceSelection).min(1).max(599).optional(),
  sections:z.array(z.strictObject({role:z.enum(roles),layer:z.string().min(1).max(160),handle:z.string().regex(/^[0-9A-F]{1,24}$/u),
    raw:positive.nullable(),meters:positive.nullable(),sourceSelection:z.number().int().positive().optional(),straight:z.boolean().optional(),
    diameter:diameterEvidence.optional(),diameterConflict:z.array(diameterEvidence).min(2).max(4).optional(),
    nominalSize:nominalEvidence.optional(),material:materialReview.optional(),
    status:z.enum(["measured","units_unverified","overlap","geometry_unverified"])})).min(1).max(600)})
  .refine(plan=>plan.sections.every(section=>(section.sourceSelection??0)<=(plan.additionalSelections?.length??0)),
    {message:"An English pipe refers to a missing source selection"});
type Plan=z.infer<typeof cadHvacEnglishPipesSchema>;
type Section=Plan["sections"][number];
const tokens=(name:string)=>foldCadSourceTerm(name).split(/[\s_.-]+/u);
const qualifiedPipeLayers=indexCadSourceTerms(cadHvacRefrigerantAndDrainTerms,foldCadSourceIdentifier);
const pipeLayerMark=/[ ._-]+(?:MARK|ID|编号)[ ._-]+([A-Z]{1,6}-?\d{1,6}[A-Z]?)(?:[ ._-]+(?:CENTERLINE|CENTRELINE|CL))?$/u;
const refrigerantAndDrainQuestionTerms=indexCadSourceTerms({
  refrigerant:[...cadHvacRefrigerantAndDrainTerms.refrigerant,"REFRIGERANT","REFRIGERATION","VRF","VRV"],
  liquid:[...cadHvacRefrigerantAndDrainTerms.liquid,"LIQUID LINE","REFRIGERANT LIQUID","REF LIQ","DX LIQUID","VRF LIQUID","VRV LIQUID"],
  gas:[...cadHvacRefrigerantAndDrainTerms.gas,"REFRIGERANT GAS","REF GAS LINE","VAPOR LINE","VAPOUR LINE","VRF GAS","VRV GAS"],
  suction:[...cadHvacRefrigerantAndDrainTerms.suction,"SUCTION LINE","REFRIGERANT SUCTION","REF SUCTION","DX SUCTION","VRF SUCTION","VRV SUCTION"],
  hot_gas:[...cadHvacRefrigerantAndDrainTerms.hot_gas,"HOT GAS LINE","REFRIGERANT HOT GAS","REFRIGERANT DISCHARGE","REF DISCHARGE",
    "DX DISCHARGE","VRF HOT GAS","VRV HOT GAS"],
  condensate:[...cadHvacRefrigerantAndDrainTerms.condensate,"CONDENSATE","AC DRAIN","A C DRAIN"],
},foldCadSourceIdentifier);
const latinPipeTerms=[...refrigerantAndDrainQuestionTerms.keys()].filter(term=>/^[A-Z0-9 ]+$/u.test(term));
const questionPipePattern=new RegExp("\\b(?:"+latinPipeTerms.sort((a,b)=>b.length-a.length).join("|")+")\\b","gu");
const questionOdLabel=String.raw`(?:\bO\.?D\b\.?|\b(?:OUTSIDE|OUTER)\s+DIAMETER\b|外径|[⌀ØΦφ]|%%C)`;
const questionOdValue=String.raw`(?:\d{1,6}(?:[ -]\d{1,4}/\d{1,4}|/\d{1,4}|\.\d{1,8})?)(?:[ \t]*(?:(?:mm|cm|m|in(?:ch(?:es)?)?)\b|毫米|厘米|米|英寸|["″]))?`;
const questionOdPrefix=new RegExp(questionOdLabel+String.raw`[ \t]*[:：=]?[ \t]*(`+questionOdValue+String.raw`)(?![\d/-]|\.\d)`,"giu");
const questionOdSuffix=new RegExp(String.raw`(?<![\w./-])(`+questionOdValue+String.raw`)[ \t]*`+questionOdLabel,"giu");
const pipeAccessories=["VALVE","VALVES","PUMP","PUMPS","STRAINER","STRAINERS","TRAP","TRAPS","EQUIP","EQUIPMENT"];
const hydronicAccessories=["VALVE","VALVES","PUMP","PUMPS","CHILLER","CHILLERS","EQUIP","EQUIPMENT",
  "STRAINER","STRAINERS","METER","METERS","MEASUREMENT","DRAIN","VENT","TANK","TANKS","COIL","COILS"];

export function cadHvacHydronicRoles(words:readonly string[],question?:string):CadHydronicRole[]{
  return cadHydronicSystems.flatMap(({roles:[system,supply,returnRole],codes,english:systemWords,chinese})=>{
    const hasSystem=codes.some(code=>words.includes(code))||systemWords.every(word=>words.includes(word))||
      (question!==undefined&&chinese.test(question));
    const isSupply=words.includes(codes[1])||hasSystem&&(words.includes("SUPPLY")||/供水/u.test(question??""));
    const isReturn=words.includes(codes[2])||hasSystem&&(words.includes("RETURN")||/回水/u.test(question??""));
    if(isSupply||isReturn)return [...(isSupply?[supply]:[]),...(isReturn?[returnRole]:[])];
    if(!hasSystem)return [];
    return question===undefined?[system]:[system,supply,returnRole];
  });
}

export function cadHvacHydronicQuestionRoles(question:string){
  const classify=(part:string)=>cadHvacHydronicRoles(foldCadSourceTerm(part).match(/[A-Z]+/gu)??[],part);
  const clauses=question.split(/\band\b|[,，、；;]|以及|和/iu).map(classify).filter(candidates=>candidates.length);
  return new Set<Role>(clauses.length>1?clauses.flat():classify(question));
}

export function cadHvacPipeQuestionRoles(question:string){
  const requested=cadHvacHydronicQuestionRoles(question);
  for(const clause of question.split(/\band\b|[,，、；;]|以及|和/iu)){
    const words=foldCadSourceTerm(clause).match(/[A-Z0-9]+/gu)??[];
    const normalized=words.map(word=>/^(?:PIPES|LINES|DRAINS)$/u.test(word)?word.slice(0,-1):word).join(" ");
    const matches=new Set([...normalized.matchAll(questionPipePattern)].flatMap(match=>{
      if(match[0]==="CONDENSATE"&&/^ (?:PUMPS?|TRAPS?)\b/u.test(normalized.slice(match.index+match[0].length)))return [];
      const role=refrigerantAndDrainQuestionTerms.get(match[0]);
      return role?[role]:[];
    }));
    if(matches.has("refrigerant")&&[...matches].every(role=>role==="refrigerant"||role==="condensate")){
      for(const role of ["liquid","gas","suction","hot_gas"] as const)requested.add(role);
    }else matches.delete("refrigerant");
    for(const role of matches)requested.add(role);
  }
  return requested;
}

export function cadHvacPipeDiameterQuestion(question:string){
  const diameters=new Set<string>();
  const spans:Array<{start:number;end:number}>=[];
  const parse=(match:RegExpExecArray)=>{
    const value=match[1]!.trim();
    const measured=readCadSourceDiameterValue(value)??
      (/^\d+(?:\.\d+)?$/u.test(value)?readCadSourceDiameterValue(value+" mm"):undefined);
    if(!measured)return;
    const meters=normalizedBuildingLength(measured.declaredValue,measured.canonicalUnit);
    diameters.add(quantityFormat({n:meters.n*1000n,d:meters.d},12));
    spans.push({start:match.index,end:match.index+match[0].length});
  };
  for(const match of question.matchAll(questionOdPrefix))parse(match);
  for(const match of question.matchAll(questionOdSuffix)){
    if(!spans.some(span=>match.index<span.end&&match.index+match[0].length>span.start))parse(match);
  }
  const remaining=[...spans].sort((a,b)=>b.start-a.start)
    .reduce((text,{start,end})=>text.slice(0,start)+" ".repeat(end-start)+text.slice(end),question);
  const nominal=/\b(?:DN\s*\d+|NPS\s*\d+|nominal\s+(?:diameter|pipe size))\b|公称(?:管径|直径)/iu.test(question);
  return {diameters,remaining:remaining.replace(/\b(?:DN|NPS)[ \t]*\d+(?:[./-]\d+)?/giu," "),nominal};
}

export function discoverCadHvacEnglishPipeLayers(layers:HvacSourceSelection,excluded:ReadonlySet<string>){
  const unique=uniqueDuctSourceRows(layers.rows,row=>row.name),result=new Map<string,Role>();
  for(const row of layers.rows){
    const name=row.name;
    if(!name||name.length>160||name.includes("|")||unique.get(name)!==row||excluded.has(name)||
      row.isOff!=="false"||row.isFrozen!=="false")continue;
    const words=tokens(name),has=(...values:string[])=>values.some(value=>words.includes(value));
    if(has(...disallowed)||!has("M","MECH","MECHANICAL","HVAC"))continue;
    const unmarked=foldCadSourceTerm(name).replace(pipeLayerMark,"");
    const descriptor=/^(?:M|MECH|MECHANICAL|HVAC) (.+)$/u.exec(foldCadSourceIdentifier(unmarked))?.[1]
      ?.replace(/ (?:CENTERLINE|CENTRELINE|CL)$/u,"");
    const qualified=descriptor&&readCadSourceIdentifierConcept(qualifiedPipeLayers,descriptor);
    if(qualified){
      result.set(name,qualified);
      continue;
    }
    if(!/^[\w .-]+$/u.test(name))continue;
    const drain=has("CONDENSATE")||has("COND","CD")&&has("DRAIN","PIPE","PIPING");
    const refrigerant=has("REFRIGERANT","REFRIG")||has("VRF","VRV")&&has("PIPE","PIPING","LIQ","LIQUID","GAS","SUCT","SUCTION");
    const hydronic=cadHvacHydronicRoles(words);
    if(hydronic.length){
      const role=hydronic[0]!;
      if(hydronic.length===1&&["M","MECH","MECHANICAL","HVAC"].includes(words[0]!)&&!drain&&!refrigerant&&!has(...hydronicAccessories)&&
        (!cadHydronicSystems.some(system=>system.roles[0]===role)||has("PIPE","PIPING")))result.set(name,role);
      continue;
    }
    if(drain===refrigerant||has(...pipeAccessories))continue;
    const types:Role[]=[];
    if(has("LIQ","LIQUID"))types.push("liquid");
    if(has("GAS"))types.push(has("HOT")?"hot_gas":"gas");
    if(has("SUCT","SUCTION"))types.push("suction");
    if(types.length>1||drain&&types.length)continue;
    result.set(name,drain?"condensate":types[0]??"refrigerant");
  }
  return result;
}

export function projectCadHvacEnglishPipes(input:Parameters<typeof projectCadCenterlineRoutes<Role>>[0]):Plan|undefined{
  const routes=projectCadCenterlineRoutes(input);
  return routes?.sections.length?cadHvacEnglishPipesSchema.parse(routes):undefined;
}

export function cadHvacEnglishPipeSource(plan:Plan,section:Section){
  return section.sourceSelection?plan.additionalSelections![section.sourceSelection-1]!:plan;
}

export function cadHvacEnglishPipeMarks(plan:Plan){
  const byMark=new Map<string,Map<string,Role>>();
  for(const {layer,role} of plan.sections){
    const mark=pipeLayerMark.exec(foldCadSourceTerm(layer))?.[1];
    if(!mark)continue;
    const targets=byMark.get(mark)??new Map<string,Role>();
    targets.set(layer,role);
    byMark.set(mark,targets);
  }
  return new Map([...byMark].flatMap(([mark,targets])=>{
    if(targets.size!==1)return [];
    const [layer,role]=[...targets][0]!;
    return [[mark,{layer,role}] as const];
  }));
}

function retainDeclaration<T>(byMark:Map<string,Map<string,T>>,mark:string,key:string,evidence:T){
  const values=byMark.get(mark)??new Map<string,T>();
  if(!values.has(key))values.set(key,evidence);
  byMark.set(mark,values);
}

export function associateCadHvacEnglishPipeSpecifications(plan:Plan,sourceSha256:string,marks:ReturnType<typeof cadHvacEnglishPipeMarks>,
  textBatches:readonly {selection:HvacSourceSelection;marks:readonly string[]}[],visibleLayers:ReadonlySet<string>):Plan{
  const diameters=new Map<string,Map<string,z.infer<typeof diameterEvidence>>>();
  const nominalSizes=new Map<string,Map<string,z.infer<typeof nominalEvidence>>>();
  const materials=new Map<string,Map<string,z.infer<typeof materialEvidence>>>();
  for(const {selection:batch,marks:searched} of textBatches){
    const rows=batch.rows.filter(row=>row.drawingId==="cad-drawing:"+sourceSha256.slice(0,32)&&
      row.containerName==="Model"&&visibleLayers.has(row.layer!)&&/^[0-9A-F]{1,32}$/u.test(row.handle??""));
    const items=reviewSourcePipeAnnotations(rows,sourceSha256,batch.snapshotId).items;
    for(const item of items){
      const mark=item.declaredPipeMark?.mark,target=mark&&marks.get(mark);
      if(!mark||!target||!searched.includes(mark)||item.declaredPipeFamily&&item.declaredPipeFamily!==target.role||
        item.rawText.length>512)continue;
      const note={mark,textHandle:item.handle,textSnapshotId:batch.snapshotId,rawText:item.rawText};
      const size=item.pipeSize;
      if(size.kind==="outside_diameter"){
        const meters=normalizedBuildingLength(size.declaredValue,size.canonicalUnit);
        retainDeclaration(diameters,mark,`${meters.n}/${meters.d}`,
          {...note,outerDiameterMm:quantityFormat({n:meters.n*1000n,d:meters.d},12)});
      }else{
        retainDeclaration(nominalSizes,mark,`${size.notation}:${size.declaredValue}`,
          {...note,notation:size.notation,size:size.declaredValue});
      }
    }
    for(const item of readSourcePipeMaterialAnnotations(rows,sourceSha256,batch.snapshotId)){
      const mark=item.declaredPipeMark.mark,target=marks.get(mark);
      if(!target||!searched.includes(mark)||item.declaredPipeFamily&&item.declaredPipeFamily!==target.role||item.rawText.length>512)continue;
      retainDeclaration(materials,mark,foldCadSourceTerm(item.declaredMaterial),
        {mark,name:item.declaredMaterial,textHandle:item.handle,textSnapshotId:batch.snapshotId,rawText:item.rawText});
    }
  }
  const layerMarks=new Map([...marks].map(([mark,target])=>[target.layer,mark]));
  return {...plan,sections:plan.sections.map(section=>{
    const mark=layerMarks.get(section.layer);
    if(!mark)return section;
    const outside=diameters.get(mark),nominal=nominalSizes.get(mark);
    const declarations=[...(materials.get(mark)?.values()??[])].slice(0,4);
    const material:Section["material"]=declarations.length===1?{status:"declared",declarations:[declarations[0]!]}:
      declarations.length>1?{status:"conflicting",declarations}:undefined;
    const outsideEvidence=[...(outside?.values()??[])].slice(0,4);
    return {...section,...(outsideEvidence.length===1?{diameter:outsideEvidence[0]!}:
      outsideEvidence.length>1?{diameterConflict:outsideEvidence}:{}),
      ...(nominal?.size===1?{nominalSize:[...nominal.values()][0]!}:{}),...(material?{material}:{})};
  })};
}

export function summarizeCadHvacEnglishPipes(plan:Plan){
  return roles.flatMap(role=>{
    const sections=plan.sections.filter(section=>section.role===role);
    if(!sections.length)return [];
    const measured=sections.filter(section=>section.meters!==null);
    return [{role,sections:sections.length,pending:sections.length-measured.length,
      meters:measured.length?Number(measured.reduce((total,section)=>total+section.meters!,0).toFixed(9)):null}];
  });
}

export function summarizeCadHvacEnglishPipeDiameters(plan:Plan){
  const groups=new Map<string,{role:Role;diameterMm:string|null;segments:number;pending:number;meters:number|null}>();
  for(const section of plan.sections){
    if(section.role==="condensate"||!Object.hasOwn(cadHvacRefrigerantAndDrainTerms,section.role))continue;
    const diameterMm=section.diameter?.outerDiameterMm??null;
    const key=JSON.stringify([section.role,diameterMm]);
    const group=groups.get(key)??{role:section.role,diameterMm,segments:0,pending:0,meters:null};
    group.segments++;
    if(section.meters===null)group.pending++;
    else group.meters=(group.meters??0)+section.meters;
    groups.set(key,group);
  }
  return [...groups.values()].map(group=>({...group,meters:group.meters===null?null:Number(group.meters.toFixed(9))}));
}

export function cadHvacEnglishPipeDiameterText(plan:Plan,question:string,requested:ReadonlySet<Role>,
  diameters:ReadonlySet<string>,nominal:boolean){
  const chinese=/\p{Script=Han}/u.test(question);
  const explicitRoles=new Set(requested);
  for(const [role,terms] of Object.entries(cadHvacRefrigerantAndDrainTerms)){
    if(!["refrigerant","condensate"].includes(role)&&terms.some(term=>/\p{Script=Han}/u.test(term)&&question.includes(term)))
      explicitRoles.add(role as Role);
  }
  if(!diameters.size)return chinese?"原图外径分组需要明确的外径。公称管径 DN 或 NPS 无法代替外径。":
    "Drawing lengths are grouped by explicit outside diameter. A DN or NPS value does not establish an outside diameter.";
  if(diameters.size>3)return chinese?"请一次查询至多三个外径规格。":"Query up to three outside diameters at a time.";
  const groups=summarizeCadHvacEnglishPipeDiameters(plan).filter(group=>!explicitRoles.size||explicitRoles.has(group.role));
  const pending=groups.filter(group=>group.diameterMm===null).reduce((count,group)=>count+group.segments,0);
  const lines=[...diameters].map(diameter=>{
    const matched=groups.filter(group=>group.diameterMm===diameter);
    const size=(chinese?"Φ":"OD ")+diameter+" mm";
    if(!matched.length)return chinese?`图上未核实 ${size} 的管段。`:`No drawing section is verified at ${size}.`;
    const measured=matched.flatMap(group=>group.meters===null?[]:[group.meters]);
    const meters=measured.length?Number(measured.reduce((sum,value)=>sum+value,0).toFixed(9)):null;
    const held=matched.reduce((count,group)=>count+group.pending,0);
    const sections=plan.sections.filter(section=>section.diameter?.outerDiameterMm===diameter&&
      (!explicitRoles.size||explicitRoles.has(section.role)));
    const source=[...new Set(sections.map(section=>section.handle))].slice(0,4).join(" / ");
    const annotations=[...new Set(sections.map(section=>section.diameter!.textHandle))].slice(0,4).join(" / ");
    return chinese
      ?`${size} ${meters===null?"图面长度待核":`已核图面长度 ${meters} m`}。长度待核 ${held} 段，原图句柄 ${source}，外径标注句柄 ${annotations}。`
      :`${size} ${meters===null?"drawing length pending":`verified drawing length ${meters} m`}. ${held} ${held===1?"section":"sections"} pending length review. Source handles ${source}. OD notes ${annotations}.`;
  });
  if(pending)lines.push(chinese?`另有 ${pending} 段外径待核，未计入所问规格。`:
    `${pending} ${pending===1?"section still lacks":"sections still lack"} a verified outside diameter.`);
  if(nominal)lines.push(chinese?"公称管径未代入外径分组。":"Nominal sizes were left out of the outside-diameter groups.");
  return lines.join("\n");
}

export function cadHvacEnglishPipeText(plan:Plan,language:"zh"|"en"="zh",requested?:ReadonlySet<Role>){
  const names:Record<Role,string>={refrigerant:"Refrigerant pipe",liquid:"Refrigerant liquid line",gas:"Refrigerant gas line",
    suction:"Refrigerant suction line",hot_gas:"Refrigerant hot gas line",condensate:"Condensate drain",
    chilled_water:"Chilled water pipe (direction unassigned)",chilled_water_supply:"Chilled water supply",chilled_water_return:"Chilled water return",
    heating_water:"Heating hot water pipe (direction unassigned)",heating_water_supply:"Heating hot water supply",heating_water_return:"Heating hot water return",
    condenser_water:"Condenser water pipe (direction unassigned)",condenser_water_supply:"Condenser water supply",condenser_water_return:"Condenser water return"};
  return summarizeCadHvacEnglishPipes(plan).filter(group=>!requested||requested.has(group.role)).map(group=>language==="en"?
    names[group.role]+(group.meters===null?" drawing length pending":" drawing length "+group.meters+" m")+
      " ("+group.pending+" of "+group.sections+" entities pending review).":
    englishPipeNames[group.role]+(group.meters===null?"图面长度待核":"图面线长 "+group.meters+" m")+
      "，共 "+group.sections+" 段，"+group.pending+" 段待核。").join(language==="en"?" ":"");
}

export function addCadHvacEnglishPipes(takeoff:CadHvacTakeoff,plan:Plan):CadHvacTakeoff{
  const layers=new Set(plan.sections.map(section=>section.layer));
  const rows=takeoff.rows.filter(row=>!(row.basis==="source_layer_candidate"&&row.family==="pipe"&&layers.has(row.specification)));
  for(const group of summarizeCadHvacEnglishPipes(plan)){
    const references=new Map<string,string[]>();
    for(const section of plan.sections){
      if(section.role!==group.role||group.meters!==null&&section.meters===null)continue;
      const snapshotId=cadHvacEnglishPipeSource(plan,section).ledgerSnapshotId;
      const handles=references.get(snapshotId)??[];
      if(handles.length<4)handles.push(section.handle);
      references.set(snapshotId,handles);
    }
    rows.push({id:"plan-en:pipe:"+group.role,family:"pipe",name:englishPipeNames[group.role],unit:"m",
      quantity:group.meters===null?null:String(group.meters),basis:"visible_drawing_length",specification:"按英文图层归类的原图线长",
      detail:group.sections+" 段图线，"+group.pending+" 段待核。管径和安装工程量待核对。",
      sources:[...references].slice(0,4).map(([snapshotId,handles])=>({table:"quantity_primitives",snapshotId,handles}))});
  }
  const openItems=takeoff.openItems.filter(item=>item!=="supported_hvac_source_conventions_not_found"&&
    (item!=="source_layer_roles_unconfirmed"||rows.some(row=>row.basis==="source_layer_candidate")));
  if(openItems.length<24&&!openItems.includes("english_pipe_specification_pending"))openItems.push("english_pipe_specification_pending");
  return {...takeoff,rows,englishPipes:plan,openItems};
}
