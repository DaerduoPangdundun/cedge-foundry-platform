import {createHash} from "node:crypto";
import {readCadBoqSourceRows,type CadBoqPage} from "./platform_core_runtime_cad_boq.js";
import {aggregateCadElectricalSchematic} from "./platform_core_runtime_cad_electrical_schematic.js";
import {cadElectricalDocumentContext} from "./platform_core_runtime_cad_electrical_document_context.js";
import {electricalBomDocumentReferences,electricalSourceCellText} from "./platform_core_runtime_cad_electrical_text_bom.js";

type Row=Record<string,unknown>;
const schema="cad-electrical-terminal-fields-review-v1";
const policy="source-owned-terminal-properties-v1";
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const text=(value:unknown)=>typeof value==="string"?value:"";
const object=(value:unknown):value is Row=>Boolean(value)&&typeof value==="object"&&!Array.isArray(value);
const coordinate=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value:
  typeof value==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(value.trim())&&Number.isFinite(Number(value))?Number(value):null;

export async function readCadElectricalConnectionPointCandidates(
  fetchInserts:(offset:number,snapshot?:string)=>Promise<CadBoqPage>,
  fetchTexts:(offset:number,snapshot?:string)=>Promise<CadBoqPage>
){
  const [inserts,texts]=await Promise.all([readCadBoqSourceRows(fetchInserts,{rowSourceBinding:"drawingId"}),
    readCadBoqSourceRows(fetchTexts,{rowSourceBinding:"drawingId"})]);
  if(inserts.sourceSha256!==texts.sourceSha256)throw Error("Mixed electrical terminal source snapshots");
  return aggregateCadElectricalConnectionPoints(inserts.rows,texts.rows,inserts.snapshotId,texts.snapshotId,inserts.sourceSha256);
}

/** A row is one source INSERT with witnessed terminal fields. It is neither one
 * physical terminal nor an inferred device. All associations use that same ID. */
export function aggregateCadElectricalConnectionPoints(inserts:Row[],texts:Row[],insertSnapshot:string,textSnapshot:string,sha:string){
  const review=aggregateCadElectricalSchematic(inserts,texts,insertSnapshot,textSnapshot,sha);
  const mapping=review.sourcePropertyMapping.terminalProperties;
  const qualified=new Map<string,{reference:Row;parentLineId:string|null}>(),rejected=new Map<string,Row>();
  for(const line of review.lines)for(const reference of line.references){
    if(reference.sourceTerminalProperties&&Object.keys(reference.sourceTerminalProperties).length)
      qualified.set(reference.sourceEntityId,{reference:{...reference},parentLineId:line.lineId});
  }
  for(const blocked of review.blocked){
    if(blocked.sourceTerminalProperties&&Object.keys(blocked.sourceTerminalProperties).length){
      if(qualified.has(blocked.sourceEntityId))throw Error("Duplicate electrical terminal source identity");
      qualified.set(blocked.sourceEntityId,{reference:blocked,parentLineId:null});continue;
    }
    let attributes:unknown;
    try{attributes=JSON.parse(blocked.sourceAttributesJson);}catch{rejected.set(blocked.sourceEntityId,{...blocked,reason:"terminal_source_property_assessment_unavailable"});continue;}
    if(object(attributes)&&Object.values(mapping).some(key=>text(attributes[key]).trim()))rejected.set(blocked.sourceEntityId,blocked);
  }
  const lines:Row[]=[],blocked:Row[]=[],roles:Record<string,number>={};
  for(const source of inserts){
    const id=text(source.entityId),item=qualified.get(id);
    if(rejected.has(id))blocked.push(rejected.get(id)!);
    if(!item)continue;
    const properties=item.reference.sourceTerminalProperties;
    if(!object(properties))throw Error("Missing qualified terminal source properties");
    const witnesses=item.reference.fieldEvidence;
    if(!object(witnesses))throw Error("Missing terminal field witnesses");
    const attributes:unknown=JSON.parse(String(source.attributesJson));
    if(!object(attributes))throw Error("Invalid terminal source attributes");
    const fieldEvidence:Row={};
    for(const [role,value]of Object.entries(properties)){
      const key=mapping[role as keyof typeof mapping],witness=witnesses[key];
      if(!key||typeof value!=="string"||!value.trim()||attributes[key]!==value||!object(witness)
        ||witness.rawValue!==value||typeof witness.attributeHandle!=="string"||!witness.attributeHandle)
        throw Error("Terminal field role does not match its source witness");
      fieldEvidence[key]=witness;roles[role]=(roles[role]??0)+1;
    }
    for(const key of ["17_20010","17_20006","17_20005"])if(object(witnesses[key]))fieldEvidence[key]=witnesses[key];
    const sourceDisplayedTag=typeof item.reference.sourceDisplayedTag==="string"?item.reference.sourceDisplayedTag:null;
    lines.push({lineId:"electrical-source-terminal:"+digest([sha,id]).slice(0,32),sourceTable:"inserts",sourceSha256:sha,
      sourceEntityId:id,sourceHandle:source.handle,sourceTerminalProperties:properties,
      sourceDisplayedTag,sourceFullDeviceTag:typeof item.reference.sourceFullDeviceTag==="string"?item.reference.sourceFullDeviceTag:null,
      sourceIdentifyingTag:typeof item.reference.sourceIdentifyingTag==="string"?item.reference.sourceIdentifyingTag:null,
      sourceReviewLineId:item.parentLineId,sourceDeviceBindingStatus:sourceDisplayedTag?"source_displayed_tag_only":"device_identity_not_established",
      deviceTag:null,manufacturer:null,catalogNumber:null,candidateQuantity:null,approvedQuantity:null,installationQuantity:null,
      quantityUnit:"electrical_terminal_property_review",unit:"electrical_terminal_property_review",quantityStatus:"source_properties_not_physical_quantity",
      physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,automaticPromotionAllowed:false,crossScopeQuantitiesAdditive:false,
      unresolvedFields:["full_device_identity","physical_quantity","manufacturer","catalogNumber","electrical_connectivity"],
      scope:"single_source_symbol_terminal_properties",fieldEvidence,
      sourceLocationEvidence:{blockName:source.blockName,layer:source.layer,position:{x:coordinate(source.insertX),y:coordinate(source.insertY),z:coordinate(source.insertZ),unit:"source_drawing_units"}},
      sourceAttributesJson:source.attributesJson,sourceAttributeEvidenceJson:source.attributeEvidenceJson});
  }
  if(lines.length!==qualified.size||blocked.length!==rejected.size)throw Error("Terminal source records could not be bound to their native table");
  const references=electricalBomDocumentReferences(texts,sha);
  return {schema,policy,sourceSha256:sha,sourceTable:"inserts" as const,sourceTables:["inserts","texts"],sourceRowsRead:inserts.length+texts.length,
    sourceTableReadComplete:true,snapshotId:"cad-electrical-terminal:"+digest([schema,policy,review.policy,sha,insertSnapshot,textSnapshot]),
    sourceSnapshots:{inserts:insertSnapshot,texts:textSnapshot},selectedSourceRowCount:lines.length+blocked.length,lines,blocked,
    sourceTerminalFieldContext:{exportProfile:"observed_EPLAN_17_properties",exportProfileObserved:review.selectedSourceRowCount>0,
      status:lines.length?"source_fields_observed":blocked.length?"source_fields_not_qualified":review.selectedSourceRowCount?"source_fields_not_observed":"source_export_profile_not_observed",
      sourceRecordCount:lines.length,sourceFieldValueCount:Object.values(roles).reduce((sum,value)=>sum+value,0),physicalQuantityEstablished:false},
    ...(!review.selectedSourceRowCount?cadElectricalDocumentContext(texts,sha,electricalSourceCellText):{}),
    ...(references.length?{sourceDocumentReferences:references}:{}),
    approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"source_owned_terminal_fields_not_procurement_bom",
    instruction:"One row is one source symbol with witnessed terminal properties, never a physical terminal or device count. Labels remain unsplit source text; a level of zero is not zero devices. A displayed device tag is associated only through that same source entity. Never bind a row to another list by position. Unknown identity, catalogue, connectivity and procurement quantities remain unresolved. Raw witnesses and locations stay in the sealed row."};
}
