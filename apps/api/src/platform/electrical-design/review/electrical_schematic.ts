import {createHash} from "node:crypto";
import {readCadBoqSourceRows,type CadBoqPage} from "../../cad/quantities/cad_source_pages.js";
import {aggregateCadElectricalProperties} from "./electrical_properties.js";
import {attachCadElectricalFrameGeometry} from "./electrical_grid.js";
import {aggregateCadElectricalUnitText} from "./electrical_unit_text.js";
import {aggregateCadElectricalAnnotationText} from "./electrical_annotation_text.js";
import {aggregateCadElectricalPanelSchedule} from "./electrical_panel_schedule.js";
import {electricalBomDocumentReferences,electricalSourceCellText} from "./electrical_text_bom.js";
import {cadElectricalDocumentContext} from "./electrical_document_context.js";
import {cadElectricalComponentFacts} from "./electrical_component_facts.js";
import {attachElectricalSourceGroupFacts} from "./electrical_group_facts.js";

import {cadSymbolReviewer} from "#shared/cad-symbol-library";
import {primarySymbols} from "#shared/electrical-primary-symbols";

type Row=Record<string,unknown>;
export const primaryRevision=createHash("sha256").update(JSON.stringify(primarySymbols)).digest("hex");
const schema="cad-electrical-schematic-review-v1";
const policy="source-displayed-dt-and-model-grid-v6-source-groups";
// EPLAN's property definitions qualify this observed 17_* export profile only.
// https://www.eplan.help/en-us/Infoportal/Content/Plattform/2026/Content/htm/properties_o_main.htm
const terminalPropertyMapping={pinOrTerminal:"17_20030",level:"17_20034",pointWithDisplayedDt:"17_20036",
  allPointDesignations:"17_20038",allPointDescriptions:"17_20039"} as const;
function sourceTerminalProperties(witnesses:Record<string,{rawValue:string;attributeHandle:string}>){
  return Object.fromEntries(Object.entries(terminalPropertyMapping).flatMap(([name,property])=>{
    const value=witnesses[property]?.rawValue;return typeof value==="string"&&value.trim()?[[name,value]]:[];
  }));
}
const text=(v:unknown)=>typeof v==="string"?v.trim():"";
const object=(v:unknown):v is Row=>!!v&&typeof v==="object"&&!Array.isArray(v);
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const coordinate=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:typeof v==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
function sourcePosition(row:Row){return {x:coordinate(row.insertX),y:coordinate(row.insertY),z:coordinate(row.insertZ),rotation:coordinate(row.rotation),
  coordinateSystem:"native_model_coordinates",unit:"source_drawing_units"};}

function witnessed(row:Row,keys:string[]) {
  let attrs:unknown,evidence:unknown;
  try{attrs=JSON.parse(String(row.attributesJson));evidence=JSON.parse(String(row.attributeEvidenceJson));}catch{return null;}
  if(!object(attrs)||!Array.isArray(evidence)||evidence.some(e=>!object(e)))return null;
  if((evidence as Row[]).some(e=>e.ownershipResolved===false))return null;
  const witnesses:Record<string,{rawValue:string;attributeHandle:string}>={};
  for(const key of keys){
    if(!Object.hasOwn(attrs,key))continue;
    const matches=(evidence as Row[]).filter(e=>e.tag===key);
    if(typeof attrs[key]!=="string"||matches.length!==1||matches[0]!.value!==attrs[key]
      ||matches[0]!.duplicateDecodedTag!==false||matches[0]!.tagEncodingAmbiguous!==false||!text(matches[0]!.attributeHandle))return null;
    witnesses[key]={rawValue:attrs[key] as string,attributeHandle:text(matches[0]!.attributeHandle)};
  }
  return {attrs,witnesses};
}

/** Display-only MText normalization. The original string and native handle remain evidence. */
export function electricalReadableText(raw:string) {
  return raw.replace(/\\P/gu,"\n").replace(/\\[LlOoKk]/gu,"").replace(/\\~/gu," ").trim();
}

export async function readCadElectricalSchematicCandidates(
  fetchInserts:(offset:number,snapshot?:string)=>Promise<CadBoqPage>,
  fetchTexts:(offset:number,snapshot?:string)=>Promise<CadBoqPage>,
  geometry?:{fetchFrameEntities:(offset:number,snapshot?:string)=>Promise<CadBoqPage>;fetchBlocks:(offset:number,snapshot?:string)=>Promise<CadBoqPage>}
) {
  const [inserts,texts]=await Promise.all([readCadBoqSourceRows(fetchInserts,{rowSourceBinding:"drawingId"}),
    readCadBoqSourceRows(fetchTexts,{rowSourceBinding:"drawingId"})]);
  if(inserts.sourceSha256!==texts.sourceSha256)throw Error("Mixed electrical schematic source snapshots");
  const sourceDocumentReferences=electricalBomDocumentReferences(texts.rows,texts.sourceSha256);
  const eplan=aggregateCadElectricalSchematic(inserts.rows,texts.rows,inserts.snapshotId,texts.snapshotId,inserts.sourceSha256);
  const documentContext={primarySymbolReview:eplan.primarySymbolReview,...(sourceDocumentReferences.length?{sourceDocumentReferences}:{})};
  if(!eplan.selectedSourceRowCount){
    const properties=aggregateCadElectricalProperties(inserts.rows,texts.rows,inserts.snapshotId,texts.snapshotId,inserts.sourceSha256);
    if(properties.selectedSourceRowCount)return {...properties,sourceTitleBlocks:eplan.sourceTitleBlocks,...documentContext};
    const units=aggregateCadElectricalUnitText(texts.rows,texts.snapshotId,texts.sourceSha256);
    if(units.selectedSourceRowCount)return {...units,sourceTitleBlocks:eplan.sourceTitleBlocks,...documentContext};
    const annotations=aggregateCadElectricalAnnotationText(texts.rows,texts.snapshotId,texts.sourceSha256);
    if(annotations.selectedSourceRowCount)return {...annotations,sourceTitleBlocks:eplan.sourceTitleBlocks,...documentContext};
    const panel=aggregateCadElectricalPanelSchedule(texts.rows,texts.snapshotId,texts.sourceSha256);
    return {...(panel.selectedSourceRowCount?panel:units),sourceTitleBlocks:eplan.sourceTitleBlocks,...documentContext,
      ...(!panel.selectedSourceRowCount?cadElectricalDocumentContext(texts.rows,texts.sourceSha256,electricalSourceCellText):{})};
  }
  if(!geometry||!eplan.sourceTitleBlocks.length)return {...eplan,...documentContext};
  const [entities,blocks]=await Promise.all([readCadBoqSourceRows(geometry.fetchFrameEntities,{rowSourceBinding:"drawingId"}),readCadBoqSourceRows(geometry.fetchBlocks,{rowSourceBinding:"drawingId"})]);
  return {...attachCadElectricalFrameGeometry(eplan,entities,blocks),...documentContext};
}

/** Source-qualified EPLAN reference groups. A group is never an approved physical device count. */
export function aggregateCadElectricalSchematic(inserts:Row[],texts:Row[],insertSnapshot:string,textSnapshot:string,sha:string) {
  if(!/^[a-f0-9]{64}$/u.test(sha)||!insertSnapshot||!textSnapshot)throw Error("Invalid electrical schematic source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>();
  const groups=new Map<string,{label:string;displayed:string|null;full:string|null;identifying:string|null;members:Reference[]}>();
  const blocked:Array<{sourceTable:"inserts";sourceEntityId:string;sourceHandle:string;reason:string;candidateQuantity:null;approvedQuantity:null;
    sourceAttributesJson:string;sourceAttributeEvidenceJson:string;sourceTechnicalCharacteristics?:string;evidenceKind?:string;fieldEvidence?:Record<string,{rawValue:string;attributeHandle:string}>;
    sourceTerminalProperties?:Record<string,string>}>=[];
  const frames:Array<Record<string,unknown>>=[];
  const textByHandle=new Map<string,Row[]>();
  for(const row of texts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical note source identity");
    const handle=text(row.handle);if(handle&&row.containerName==="Model")textByHandle.set(handle,[...(textByHandle.get(handle)??[]),row]);
  }
  // Keep symbol-name hints separate from authored fields, quantities and connectivity.
  const reviewer=cadSymbolReviewer(primarySymbols);
  let selected=0;
  for(const row of inserts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical schematic drawing identity");
    const entityId=text(row.entityId),handle=text(row.handle);
    if(!entityId||!handle||seen.has(entityId))throw Error("Missing or duplicate electrical schematic source identity");
    seen.add(entityId);
    if(row.blockName==="EPLFRAME") {
      let frameAttrs:unknown;try{frameAttrs=JSON.parse(String(row.attributesJson));}catch{continue;}
      const keys=["4_1620","4_11000","4_11043","4_11011",...(object(frameAttrs)?Object.keys(frameAttrs).filter(key=>/^53_1900[56](?:_\d+)?$/u.test(key)):[])];
      const frame=witnessed(row,keys);
      const labels=(prefix:string)=>frame?Object.entries(frame.witnesses).filter(([key])=>key===prefix||key.startsWith(prefix+"_")).map(([property,value])=>{
        const matches=(textByHandle.get(value.attributeHandle)??[]).filter(source=>source.entityType==="ATTRIB"&&(text(source.plainText)||text(source.text))===value.rawValue.trim());
        const source=matches.length===1?matches[0]:undefined,position=source?sourcePosition(source):null;
        return {property,value:value.rawValue.trim(),attributeHandle:value.attributeHandle,sourceEntityId:source?text(source.entityId)||null:null,
          position,coordinateStatus:position&&position.x!==null&&position.y!==null?"source_attribute_text_position":"missing_or_ambiguous_attribute_text_position"};
      }):[];
      if(frame&&row.containerName==="Model")frames.push({sourceEntityId:entityId,sourceHandle:handle,
        sourcePlacement:{insertX:coordinate(row.insertX),insertY:coordinate(row.insertY),insertZ:coordinate(row.insertZ),rotation:coordinate(row.rotation),
          scaleX:coordinate(row.scaleX),scaleY:coordinate(row.scaleY),scaleZ:coordinate(row.scaleZ),rowCount:coordinate(row.rowCount),columnCount:coordinate(row.columnCount)},
        declaredDocumentSetLabel:text(frame.attrs["4_1620"])||null,
        declaredPageNumber:text(frame.attrs["4_11000"])||null,declaredPageCount:text(frame.attrs["4_11043"])||null,
        declaredPageTitle:text(frame.attrs["4_11011"])||null,fieldEvidence:frame.witnesses,
        sourceGrid:{columns:labels("53_19005"),rows:labels("53_19006"),authority:"source_grid_labels_not_electrical_connections"},
        authority:"source_title_block_only_not_unique_cabinet_identity"});
      continue;
    }
    reviewer.add(row);
    if(!text(row.blockName).startsWith("EPLSYM_"))continue;
    selected++;
    const reject=(reason:string,extra:{sourceTechnicalCharacteristics?:string;evidenceKind?:string;fieldEvidence?:Record<string,{rawValue:string;attributeHandle:string}>;
      sourceTerminalProperties?:Record<string,string>}={})=>blocked.push({sourceTable:"inserts",sourceEntityId:entityId,sourceHandle:handle,
      reason,candidateQuantity:null,approvedQuantity:null,sourceAttributesJson:typeof row.attributesJson==="string"?row.attributesJson:"",
      sourceAttributeEvidenceJson:typeof row.attributeEvidenceJson==="string"?row.attributeEvidenceJson:"",...extra});
    if(row.containerName!=="Model"||Number(row.rowCount)!==1||Number(row.columnCount)!==1){reject("schematic_reference_scope_unresolved");continue;}
    let raw:unknown;try{raw=JSON.parse(String(row.attributesJson));}catch{reject("schematic_attribute_evidence_invalid");continue;}
    if(!object(raw)){reject("schematic_attribute_evidence_invalid");continue;}
    // Preserve every authored symbol property. Unmapped properties can contain
    // ratings or additional references; retain evidence without inventing a meaning.
    const keys=Object.keys(raw).filter(key=>key.startsWith("17_"));
    const source=witnessed(row,keys);
    if(!source){reject("schematic_attribute_ownership_ambiguous");continue;}
    const terminalProperties=sourceTerminalProperties(source.witnesses);
    const terminalEvidence=Object.keys(terminalProperties).length?{sourceTerminalProperties:terminalProperties}:{};
    const sourceValue=(key:string)=>{const value=text(source.attrs[key]);return value&&!/^(?:[-?]+|TBD|UNKNOWN|N\/?A)$/iu.test(value)?value:null;};
    // EPLAN 20010 is DT(displayed), 20027 is technical characteristics, and
    // 20025 is engraving text. None supplies full device identity or a main-function flag.
    // Export mappings can be customized, so preserve the observed attribute profile explicitly.
    const displayed=sourceValue("17_20010"),full=sourceValue("17_20006"),identifying=sourceValue("17_20005");
    const label=displayed??full??identifying;
    if(!label){
      const technical=text(source.attrs["17_20027"]);
      const populated=Object.keys(source.witnesses).filter(key=>text(source.witnesses[key]!.rawValue));
      const evidenceKind=technical?"technical_characteristics_only":populated.some(key=>/^17_200(?:30|34|36|38|39)$/u.test(key))?"marker_fields_present"
        :populated.some(key=>/^17_2002[89]\[/u.test(key))?"terminal_fields_present":populated.length?"unclassified_properties_present":"no_nonempty_properties";
      reject("symbol_device_identity_not_established",{...(technical?{sourceTechnicalCharacteristics:technical}:{}),evidenceKind,fieldEvidence:source.witnesses,...terminalEvidence});continue;
    }
    const terminalFields=Object.fromEntries(Object.entries(source.witnesses).filter(([key])=>/^17_20028\[\d+\]$/u.test(key)));
    const terminalDescriptionFields=Object.fromEntries(Object.entries(source.witnesses).filter(([key])=>/^17_20029\[\d+\]$/u.test(key)));
    const terminals=Object.values(terminalFields).map(value=>text(value.rawValue)).filter(Boolean);
    const roleHints=[...(terminals.includes("A1")&&terminals.includes("A2")?["coil_terminal_hint"]:[]),
      ...(["11","12","14"].every(t=>terminals.includes(t))||["21","22","24"].every(t=>terminals.includes(t))?["changeover_contact_terminal_hint"]:[])];
    const member:Reference={sourceEntityId:entityId,sourceHandle:handle,blockName:text(row.blockName),
      sourcePosition:sourcePosition(row),
      sourceDisplayedTag:displayed,sourceFullDeviceTag:full,sourceIdentifyingTag:identifying,
      sourceTechnicalCharacteristics:sourceValue("17_20027"),sourceEngravingText:sourceValue("17_20025"),
      functionText:[text(source.attrs["17_20011"]),text(source.attrs["17_20011/1"])].filter(Boolean).join(" / ")||null,
      roleHints,terminals,terminalFields,terminalDescriptionFields,sourceCrossReference:text(source.attrs["17_20300"])||null,
      crossReferenceResolution:"unresolved_document_page_and_connection_binding",fieldEvidence:source.witnesses,...terminalEvidence};
    const groupKey=JSON.stringify([displayed,full,identifying]);
    let group=groups.get(groupKey);if(!group){group={label,displayed,full,identifying,members:[]};groups.set(groupKey,group);}group.members.push(member);
  }
  const notes:Array<{sourceEntityId:string;sourceHandle:string;rawText:string;readableText:string;kinds:string[];selectionStatus:string}>=[];
  for(const row of texts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical note source identity");
    if(row.containerName!=="Model")continue;
    const raw=text(row.plainText)||text(row.text);if(!raw)continue;
    const readable=electricalReadableText(raw),kinds=[...(/\boption(?:al|nal)?\b|可选|選配|选配|可選/iu.test(readable)?["optional_equipment_or_condition"]:[]),
      ...(/\bkits?\b|套件|组件包|組件包/iu.test(readable)?["kit_or_configuration_reference"]:[])];
    if(!kinds.length)continue;
    const id=text(row.entityId),handle=text(row.handle);if(!id||!handle)throw Error("Missing electrical note source identity");
    notes.push({sourceEntityId:id,sourceHandle:handle,rawText:raw,readableText:readable,kinds,selectionStatus:"not_established"});
  }
  const snapshotId="cad-electrical-schematic:"+digest([schema,policy,sha,insertSnapshot,textSnapshot,primaryRevision]);
  const lines=[...groups.values()].map(group=>({lineId:"electrical-tag:"+digest([sha,group.displayed,group.full,group.identifying]).slice(0,32),
    sourceTable:"inserts" as const,sourceSha256:sha,deviceTag:null,sourceDisplayedTag:group.displayed,sourceFullDeviceTag:group.full,sourceIdentifyingTag:group.identifying,
    sourceTechnicalCharacteristics:[...new Set(group.members.map(member=>member.sourceTechnicalCharacteristics).filter((value):value is string=>!!value))],
    definitionName:group.label,specification:group.label,
    scope:"source_property_tuple_within_single_drawing",nativeReferenceCount:group.members.length,
    candidateQuantity:null,quantityUnit:"electrical_tag_review",unit:"electrical_tag_review",approvedQuantity:null,installationQuantity:null,
    manufacturer:null,catalogNumber:null,physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,
    crossScopeQuantitiesAdditive:false,automaticPromotionAllowed:false,quantityStatus:"device_relationship_review_required",
    unresolvedFields:["full_device_identity","cabinet_identity","physical_quantity","manufacturer","catalogNumber","configuration_selection"],
    referenceRoleHints:[...new Set(group.members.flatMap(member=>member.roleHints))],references:group.members,
    sourceComponentFacts:cadElectricalComponentFacts(group.members),
    instruction:"Exact authored property tuples group references for review only. Displayed DT is not full device identity; technical characteristics and engraving text are not device tags. Coil/contact hints do not prove device ownership or quantity. Preserve full/identifying DT fields separately when actually exported. Do not merge labels across drawings without verified document and cabinet scope."}));
  for(const row of blocked){
    const facts=cadElectricalComponentFacts([row]);
    if(facts.length)Object.assign(row,{sourceComponentFacts:facts});
  }
  attachElectricalSourceGroupFacts(lines,blocked,inserts,sha);
  return {schema,policy,snapshotId,sourceSha256:sha,sourceTable:"inserts" as const,sourceTables:["inserts","texts"],
    sourceRowsRead:inserts.length+texts.length,sourceTableReadComplete:true,selectedSourceRowCount:selected,
    primarySymbolReview:{...reviewer.result(),sha256:primaryRevision},
    lines,blocked,sourceTitleBlocks:frames,configurationNotes:notes.slice(0,40),configurationNoteCount:notes.length,
    configurationNotesTruncated:notes.length>40,sourceSnapshots:{inserts:insertSnapshot,texts:textSnapshot},
    approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"source_qualified_schematic_reference_review_not_bom_inference",
    sourcePropertyMapping:{authority:"observed_EPLAN_export_profile_not_universal_DWG_schema",displayedDt:"17_20010",fullDt:"17_20006",identifyingDt:"17_20005",technicalCharacteristics:"17_20027",engravingText:"17_20025",mainFunction:"17_20122",terminalProperties:terminalPropertyMapping},
    instruction:"EPLAN schematic review, not a source parts list or completed manufacturing BOM. Preserve displayed DT, full/identifying DT only when exported, connection point designations/descriptions, notes, attribute handles and cross references. Reference appearances do not count devices. Display labels, technical characteristics and engraving text never establish physical identity. EPLAN export attribute mappings can be customized and DWG does not retain the full EPLAN logical data model. Optional equipment and kits remain unselected. Title blocks are source declarations, not unique cabinet identities or proof of an electrical connection. Keep this review separate from ordinary geometric takeoff and electrical_parts_list."};
}

type Reference={sourceEntityId:string;sourceHandle:string;blockName:string;functionText:string|null;
  sourcePosition:ReturnType<typeof sourcePosition>;
  sourceDisplayedTag:string|null;sourceFullDeviceTag:string|null;sourceIdentifyingTag:string|null;sourceTechnicalCharacteristics:string|null;sourceEngravingText:string|null;
  roleHints:string[];terminals:string[];terminalFields:Record<string,{rawValue:string;attributeHandle:string}>;
  terminalDescriptionFields:Record<string,{rawValue:string;attributeHandle:string}>;
  sourceCrossReference:string|null;crossReferenceResolution:string;fieldEvidence:Record<string,{rawValue:string;attributeHandle:string}>;
  sourceTerminalProperties?:Record<string,string>};
