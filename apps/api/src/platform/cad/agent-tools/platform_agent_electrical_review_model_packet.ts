import {isDeepStrictEqual} from "node:util";
import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";
import {jsonCharCount,recordArrayForModel,selectedRecordFields} from "../../agents/models/platform_agent_tool_result_model_support.js";
import {sourceDocumentReferenceModelFields} from "../../agents/support/platform_agent_source_document_references.js";
import {bomEvidenceSelection,bomDocumentNotesForModel} from "./platform_agent_bom_evidence_contract.js";

const schemas=new Set(["cad-electrical-schematic-review-v1","cad-electrical-symbol-properties-review-v1","cad-electrical-unit-text-review-v1","cad-electrical-text-annotation-review-v1","cad-electrical-panel-schedule-review-v1","cad-electrical-terminal-fields-review-v1"]);
export const isElectricalReviewSchema=(value:unknown)=>typeof value==="string"&&schemas.has(value);
const auditFields=["references","fieldEvidence","sourceCells","sourceAttributesJson","sourceAttributeEvidenceJson","sourceHeaderEvidence","sourceLocationEvidence","sourceReviewLineId","instruction"];

/** Keep row labels and positions inline, with large detail accessible through the sealed source. */
export function electricalReviewRowForModel(
  row:Record<string,unknown>,collection:string,index:number,componentFactBudget?:number
):Record<string,unknown>{
  const compact={...row};
  for(const field of auditFields)delete compact[field];
  const componentFacts=row.sourceComponentFacts;
  if(componentFactBudget!==undefined&&Array.isArray(componentFacts)&&jsonCharCount(componentFacts)>componentFactBudget){
    delete compact.sourceComponentFacts;
    compact.deferredEvidenceFields={...recordValue(row.deferredEvidenceFields),
      sourceComponentFacts:{itemCount:componentFacts.length,resultPath:`${collection}[${index}].sourceComponentFacts`}};
  }
  if(Array.isArray(row.references)){
    const handles=row.references.flatMap(value=>{
      const handle=recordValue(value).sourceHandle;
      return typeof handle==="string"&&handle.trim()?[handle]:[];
    });
    if(handles.length){
      compact.sourceReferenceHandles=handles.slice(0,32);
      compact.sourceReferenceHandleCount=handles.length;
      compact.sourceReferenceHandlesComplete=handles.length===row.references.length&&handles.length<=32;
    }
  }
  if(row.unit==="electrical_terminal_property_review"){
    const retained:Record<string,unknown>={},deferred:Record<string,unknown>={};let characters=0;
    for(const [field,value]of Object.entries(recordValue(row.sourceTerminalProperties))){
      if(typeof value==="string"&&(value.length>1000||characters+value.length>1600))
        deferred[field]={sourceCharacters:value.length,resultPath:`${collection}[${index}].sourceTerminalProperties.${field}`};
      else{retained[field]=value;if(typeof value==="string")characters+=value.length;}
    }
    compact.sourceTerminalProperties=retained;
    if(Object.keys(deferred).length)compact.deferredTerminalProperties=deferred;
  }
  if(collection==="blocked"&&row.reason==="symbol_device_identity_not_established"&&Object.keys(recordValue(row.sourceTerminalProperties)).length)
    for(const field of ["deviceTag","sourceDisplayedTag","sourceFullDeviceTag","sourceIdentifyingTag"])
      if(!Object.hasOwn(compact,field))compact[field]=null;
  compact.detailsResultPath=`${collection}[${index}]`;
  for(const [field,pathField] of [["references","referencesResultPath"],["fieldEvidence","fieldEvidenceResultPath"],["sourceCells","sourceCellsResultPath"]])
    if(Object.hasOwn(row,field!)||row[pathField!]===`${collection}[${index}].${field}`)compact[pathField!]=`${collection}[${index}].${field}`;
  if(Object.hasOwn(row,"sourceLocationEvidence"))compact.sourceLocationEvidenceResultPath=`${collection}[${index}].sourceLocationEvidence`;
  return compact;
}

function factor(rows:Record<string,unknown>[],collection:string){
  const values=rows.map(row=>({...row})),common:Record<string,unknown>={},evidence:Record<string,string>={};
  // Literal breaker text is a per-circuit ordered list. Repeating this small
  // field avoids presenting X/XX as one list to distribute across circuit rows.
  for(const key of ["sourceTable","sourceSha256","unit","quantityUnit","scope","deviceTag","sourceDisplayedTag","sourceFullDeviceTag","sourceIdentifyingTag","sourceDeviceBindingStatus","manufacturer","catalogNumber","specification","sourceScheduleId","sourceCircuitNumberRole","sourceDescriptionStatus",
    "quantityStatus","candidateQuantity","approvedQuantity","installationQuantity","physicalIdentityConfirmed","procurementEligible","requiresHumanReview",
    "automaticPromotionAllowed","crossScopeQuantitiesAdditive","unresolvedFields","reason","sourceReferenceHandlesComplete"]){
    // Keep identity and quantity facts beside each row's reference count.
    // Null quantities remain explicit source values in both current and historical packets.
    if(["sourceFullDeviceTag","quantityStatus","candidateQuantity","approvedQuantity","installationQuantity","physicalIdentityConfirmed"].includes(key))continue;
    if(["deviceTag","sourceDisplayedTag","sourceFullDeviceTag","sourceIdentifyingTag","manufacturer","catalogNumber","specification"].includes(key)&&values.some(row=>row[key]!==null))continue;
    if(values.length<2||!values.every(row=>Object.hasOwn(row,key)&&isDeepStrictEqual(row[key],values[0]![key])))continue;
    common[key]=values[0]![key];for(const row of values)delete row[key];
  }
  // Share only explicitly present empty lists. Missing fields and nonempty
  // per-device evidence keep their original row semantics and ordering.
  for(const key of Object.keys(values[0]??{})){
    if(values.length<2||!values.every(row=>Object.hasOwn(row,key)&&Array.isArray(row[key])&&row[key].length===0))continue;
    common[key]=[];for(const row of values)delete row[key];
  }
  for(const [key,suffix] of [["detailsResultPath",""],["referencesResultPath",".references"],["fieldEvidenceResultPath",".fieldEvidence"],["sourceCellsResultPath",".sourceCells"],["sourceLocationEvidenceResultPath",".sourceLocationEvidence"]]){
    if(values.length<2||!values.every((row,i)=>row[key!]===`${collection}[${i}]${suffix}`))continue;
    evidence[key!]=`${collection}[{i}]${suffix}`;for(const row of values)delete row[key!];
  }
  return {values,common,evidence};
}

export function electricalReviewModelPacket(preview:Record<string,unknown>,original:Record<string,unknown>):Record<string,unknown>{
  const lines=factor(recordArrayForModel(preview.lines),"lines"),blocked=factor(recordArrayForModel(preview.blocked),"blocked");
  const page=recordValue(preview.page),blockedPage=recordValue(preview.blockedPage);
  const compactPage=(value:Record<string,unknown>)=>selectedRecordFields(value,["offset","totalRows","returnedRows","nextOffset"]);
  const documentEvidence=Object.fromEntries(["sourceTitleBlocks","configurationNotes","sourceProductDeclarations","sourceDiagramDeclarations","sourcePanelDeclarations","sourceDocumentEvidence"]
    .filter(key=>Array.isArray(original[key])&&(original[key] as unknown[]).length>0)
    .map(key=>[key,{recordCount:(original[key] as unknown[]).length,resultPath:key,scope:"source_document_declarations_not_confirmed_component_options"}]));
  return {
    bomEvidenceSelection:bomEvidenceSelection(preview,original,"schematic"),
    ...bomDocumentNotesForModel(original),
    ...selectedRecordFields(preview,["operation","schema","sourceSha256","sourceTableReadComplete","scope","requiresHumanReview",
      "drawingBoqComplete","automaticPromotionAllowed","resolvedCandidateSource"]),
    ...(recordValue(preview.candidateFilter).applied===true?{candidateFilter:preview.candidateFilter}:{}),
    drawing:selectedRecordFields(original.drawing,["name"]),
    ...(original.sourceDocumentContext?{sourceDocumentContext:original.sourceDocumentContext}:{}),
    ...(original.schema==="cad-electrical-terminal-fields-review-v1"?{sourceTerminalFieldContext:original.sourceTerminalFieldContext}:{}),
    ...(original.schema==="cad-electrical-panel-schedule-review-v1"?{sourcePanelSchedule:original.sourcePanelSchedule}:{}),
    lines:lines.values,blocked:blocked.values,
    ...(Object.keys(lines.common).length?{commonLineFields:lines.common}:{}),
    ...(Object.keys(lines.evidence).length?{lineEvidence:lines.evidence}:{}),
    ...(Object.keys(blocked.common).length?{commonBlockedFields:blocked.common}:{}),
    ...(Object.keys(blocked.evidence).length?{blockedEvidence:blocked.evidence}:{}),
    ...(Object.keys(documentEvidence).length?{documentEvidence}:{}),
    ...sourceDocumentReferenceModelFields(original),
    page:{...compactPage(page),snapshotId:page.snapshotId},
    ...(Object.keys(blockedPage).length?{blockedPage:{...compactPage(blockedPage),
      ...(blockedPage.snapshotId&&blockedPage.snapshotId!==page.snapshotId?{snapshotId:blockedPage.snapshotId}:{})}}:{}),
    returnedChecklistComplete:preview.returnedChecklistComplete,
    ...(Number(preview.modelOmittedLineCount)>0||Number(preview.modelOmittedBlockedCount)>0
      ?selectedRecordFields(preview,["modelOmittedLineCount","modelOmittedBlockedCount"]):{}),
    instruction:String(preview.instruction??"")+" Row values override commonLineFields/commonBlockedFields. lines and blocked are independent collections. Evidence {i} is the zero-based row index within each sealed page, not an offset. Full details remain in the sealed result; missing rows do not establish zero equipment."
  };
}

export function electricalReviewModelRows(preview:Record<string,unknown>,collection:"lines"|"blocked"="lines"):Record<string,unknown>[] {
  const common=recordValue(preview[collection==="lines"?"commonLineFields":"commonBlockedFields"]);
  const paths=recordValue(preview[collection==="lines"?"lineEvidence":"blockedEvidence"]);
  return recordArrayForModel(preview[collection]).map((row,i)=>{
    const address:Record<string,unknown>={};
    for(const [key,suffix] of [["detailsResultPath",""],["referencesResultPath",".references"],["fieldEvidenceResultPath",".fieldEvidence"],["sourceCellsResultPath",".sourceCells"],["sourceLocationEvidenceResultPath",".sourceLocationEvidence"]])
      if(paths[key!]===`${collection}[{i}]${suffix}`)address[key!]=`${collection}[${i}]${suffix}`;
    return {...common,...address,...row};
  });
}
