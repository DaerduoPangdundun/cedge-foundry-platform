import {CAD_PARTIAL_INSPECTION_SEMANTICS,isCadPartialInspection} from "../../../core/runtime/cad/cad_failure_semantics.js";
import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {jsonCharCount,recordArrayForModel,selectedRecordFields,truncateModelString} from "../../agents/models/platform_agent_tool_result_model_support.js";
import {recordValue,stringValue} from "../../agents/runtime/platform_agent_runtime_values.js";

/** Preserve partial inspection meaning atomically when model context is bounded. */
export function cadPartialInspectionForModel(call:AgentToolCallPreview,maxPayloadChars:number):Record<string,unknown>|undefined {
  const source=recordValue(call.resultPreview);
  if(!isCadPartialInspection(source))return undefined;
  const tables=recordArrayForModel(source.tableAvailability);
  const status=(name:string)=>tables.find(table=>table.table===name)?.status;
  const summaries=status("takeoff_summary")==="available"?recordArrayForModel(source.measurements):null;
  const coverage=status("quantity_coverage")==="available"?recordArrayForModel(source.quantityCoverage)[0]:null;
  const profile=status("drawings")==="available"?recordArrayForModel(source.drawingProfile)[0]:null;
  const unit=recordValue(source.unitEvidence);
  const availableTables=tables.filter(table=>table.status==="available").map(table=>table.table);
  const unavailableTables=tables.filter(table=>table.status==="unavailable").map(table=>table.table);
  const selectedSummaries=(limit:number)=>summaries?.slice(0,limit).map(row=>selectedRecordFields(row,[
    "summaryId","drawingSourceSha256","itemCount","containerType","containerName","layer","entityType","definitionName",
    "quantityScope","metricKind","sourceUnitCode","sourceValue","normalizedUnit","normalizedValue","evidenceCount","calculation"]));
  const retention=(visible:number)=>({measurementTableStatus:status("takeoff_summary")??"unavailable",
    returnedSourceSummaryRows:summaries?.length??null,modelSummaryRowsVisible:visible,
    modelSummaryRowsOmitted:summaries?Math.max(0,summaries.length-visible):null,
    wholeTableCoverageEstablished:false,installationQuantity:null,professionalQuantityAccuracyEstablished:false});
  const envelope=(preview:Record<string,unknown>)=>({ok:false,name:call.name,
    resultSummary:truncateModelString(call.resultSummary,300),resultPreview:preview});
  const withReference=(payload:Record<string,unknown>)=>{
    if(!call.resultRef)return payload;
    const referenced={...payload,resultRef:call.resultRef};
    return jsonCharCount(referenced)<=maxPayloadChars?referenced:{...payload,resultRefOmitted:true};
  };
  for(const rowLimit of [12,6,2,1,0]){
    const measurements=selectedSummaries(rowLimit)??null;
    const payload=envelope({ok:false,kind:source.kind,operation:"inspect",inspectionComplete:false,
      error:truncateModelString(stringValue(source.error)??call.error??"CAD inspection incomplete",400),
      failureSemantics:CAD_PARTIAL_INSPECTION_SEMANTICS,
      drawing:source.drawing,drawingProfile:profile?selectedRecordFields(profile,["drawingId","fileName","relativePath","sha256",
        "unitsCode","unitSource","entityCount","layoutCount","layerCount","blockCount"]):null,
      tableAvailability:tables.map(table=>({table:table.table,status:table.status,
        rowCount:table.status==="available"?table.rowCount:null,returnedRows:table.status==="available"?table.returnedRows:null,
        diagnostics:Array.isArray(table.diagnostics)?table.diagnostics.filter(message=>typeof message==="string")
          .slice(0,2).map(message=>truncateModelString(String(message),250)):[]})),
      scenePreviewStatus:source.scenePreviewStatus,scenePreviewError:source.scenePreviewError?
        truncateModelString(String(source.scenePreviewError),400):undefined,
      measurementCoverage:coverage?selectedRecordFields(coverage,["scope","quantityExpansionComplete","quantityExpansionStatus",
        "quantityIncompleteReasonCount","quantityIncompleteReasonsJson","directQuantityPrimitiveCount","expandedQuantityPrimitiveCount",
        "insertInstanceCount","unmatchedDefinitionInstanceCount","definitionInstancesTruncated","primitiveBudgetExhausted"]):null,
      measurements,evidenceRetention:retention(measurements?.length??0),
      unitEvidence:selectedRecordFields(unit,["declaredUnitsCode","declaredUnit","declaredScaleToMeters","resolvedScaleToMeters",
        "resolvedUnitSource","conflictDetected","conflictReason","resolutionStatus","lengthNormalizationAvailable","engineeringScaleVerification"]),
      modelContextTruncated:true,requiresHumanReview:true});
    if(jsonCharCount(payload)+30<=maxPayloadChars)return withReference(payload);
  }
  // A very small context still carries the statuses and one source row intact.
  for(const rowLimit of [1,0]){
    const measurements=selectedSummaries(rowLimit)??null;
    const payload={ok:false,name:call.name,resultPreview:{ok:false,kind:source.kind,operation:"inspect",inspectionComplete:false,
      failureSemantics:CAD_PARTIAL_INSPECTION_SEMANTICS,availableTables,unavailableTables,
      scenePreviewStatus:source.scenePreviewStatus,
      error:truncateModelString(stringValue(source.error)??call.error??"CAD inspection incomplete",120),
      measurements,evidenceRetention:retention(measurements?.length??0),partialEvidenceDetailsDeferred:true}};
    if(jsonCharCount(payload)+30<=maxPayloadChars)return withReference(payload);
  }
  // Never relabel omitted evidence as an empty successful read.
  return {ok:false,name:call.name,resultPreview:{ok:false,operation:"inspect",inspectionComplete:false,
    failureSemantics:CAD_PARTIAL_INSPECTION_SEMANTICS,modelPreviewUnavailable:true,
    reason:"partial_inspection_metadata_exceeds_model_budget",availableTables,unavailableTables,
    instruction:"Read the sealed result for available evidence. No table rows or zero quantities were supplied in this model preview."}};
}
