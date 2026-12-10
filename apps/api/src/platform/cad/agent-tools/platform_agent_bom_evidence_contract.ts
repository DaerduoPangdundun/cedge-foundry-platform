import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";

/** The same read contract applies to each BOM question. Bounds select whole
 * source records, never fragments of a description, parameter or component. */
export function bomEvidenceSelection(preview:Record<string,unknown>,original:Record<string,unknown>,kind:"authored_table"|"schematic"):Record<string,unknown>{
 const page=recordValue(preview.page),blocked=recordValue(preview.blockedPage);
 const count=(v:unknown)=>Array.isArray(v)?v.length:0;
 const visible=count(preview.lines),unbound=count(preview.blocked);
 const samePage=visible===count(original.lines)&&unbound===count(original.blocked);
 const complete=original.sourceTableReadComplete===true&&samePage
  &&page.offset===0&&visible===page.totalRows&&page.nextOffset===null
  &&(!Object.keys(blocked).length||blocked.offset===0&&unbound===blocked.totalRows&&blocked.nextOffset===null);
 return {version:"bom-evidence-selection-v1",sourceKind:kind,selectionUnit:kind==="authored_table"?"whole_source_material_row":"whole_component_evidence",
  businessFields:"preserve_values_and_unknowns",auditDetails:"sealed_result_on_demand",
  visibleRows:visible,visibleUnboundRecords:unbound,currentSourcePageFullyRepresented:samePage,
  completeSourceInThisPacket:complete,quantityBasis:kind==="authored_table"?"authored_table_quantity":"physical_quantity_unconfirmed"};
}

/** New business columns survive without maintaining a per-drawing whitelist. */
export function sourceBomRowForModel(row:Record<string,unknown>,collection:string,index:number):Record<string,unknown>{
 const compact={...row};
 for(const field of ["fieldEvidence","sourceCells","sourceHeaderEvidence","sourceAttributesJson","sourceAttributeEvidenceJson","instruction"])
  delete compact[field];
 if(row.catalogNumber===null&&typeof recordValue(recordValue(row.fieldEvidence).catalogNumber).rawValue==="string")
  compact.sourcePartNumberRawText=recordValue(recordValue(row.fieldEvidence).catalogNumber).rawValue;
 compact.detailsResultPath=`${collection}[${index}]`;
 for(const field of ["fieldEvidence","sourceCells"])
  if(Object.hasOwn(row,field)||row[field+"ResultPath"]===`${collection}[${index}].${field}`)
   compact[field+"ResultPath"]=`${collection}[${index}].${field}`;
 return compact;
}

/** Options and kit codes are business context, not disposable audit metadata. */
export function bomDocumentNotesForModel(original:Record<string,unknown>):Record<string,unknown>{
 const source=Array.isArray(original.configurationNotes)?original.configurationNotes:[];
 if(!source.length)return {};
 const notes=source.map(value=>{const row=recordValue(value),raw=row.rawText??row.rawValue??row.text;
  return {...Object.fromEntries(Object.entries(row).filter(([key])=>!["fieldEvidence","sourceCells","rawText","readableText","rawValue","text"].includes(key))),
   ...(raw!==undefined?{text:raw}:{}),...(row.readableText!==undefined&&row.readableText!==raw?{readableText:row.readableText}:{})};});
 return {sourceConfigurationNotes:notes,configurationNoteCount:original.configurationNoteCount??source.length,
  ...(typeof original.configurationNotesTruncated==="boolean"?{configurationNotesTruncated:original.configurationNotesTruncated}:{})};
}
