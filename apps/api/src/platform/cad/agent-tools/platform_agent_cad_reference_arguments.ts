import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import {requiresCadReferenceFollowup} from "./platform_agent_cad_reference_delivery.js";
import {isCadDrawingNumber} from "../../../presets/core/platform_core_runtime_cad_drawing_number.js";

/** A model may copy the referring file's identity into a new target request.
 * Clear only identities proven to belong to that sealed source reference.
 * Bound resources, target identities, filters and row limits remain intact. */
export function cadReferenceTargetArguments(args:Record<string,unknown>,history:AgentToolCallPreview[],input:string,config:Record<string,unknown>){
  if(config.argumentSelection!=="model"||config.allowDiscoveredDrawings!==true||Object.keys(row(config.modelInputSchema)).length
    ||config.fileId||config.sourceFileId||!requiresCadReferenceFollowup(input)
    ||args.sourceScope!=="project_file"||args.operation!=="boq_candidates"||args.candidateSource!=="electrical_parts_list")return args;
  const query=typeof args.drawingQuery==="string"?args.drawingQuery.trim():undefined;
  if(!isCadDrawingNumber(query))return args;
  for(const call of [...history].reverse()){
    const source=row(call.resultPreview),drawing=row(source.drawing);
    if(call.name!=="agent.cad"||call.ok!==true||!call.resultRef?.resultId||!/^[a-f0-9]{64}$/u.test(call.resultRef.sha256??"")
      ||!/^[a-f0-9]{64}$/u.test(String(source.sourceSha256??""))
      ||!["cad-text-source-parts-list-draft-v1","eplan-source-parts-list-draft-v1"].includes(String(source.schema))
      ||!Array.isArray(source.sourceDocumentReferences))continue;
    const explicitTarget=source.sourceDocumentReferences.some(value=>{
      const reference=row(value);
      return reference.referenceType==="bill_of_materials"&&reference.quantityTransferAllowed===false
        &&Array.isArray(reference.targetDrawingNumbers)&&reference.targetDrawingNumbers.some(target=>typeof target==="string"&&target.toUpperCase()===query.toUpperCase());
    });
    if(!explicitTarget)continue;
    const corrected={...args},sourceIds=[drawing.id,drawing.fileId,drawing.sourceFileId].filter(value=>typeof value==="string");
    if(typeof corrected.fileId==="string"&&sourceIds.includes(corrected.fileId))delete corrected.fileId;
    if(typeof corrected.drawingId==="string"&&sourceIds.includes(corrected.drawingId))delete corrected.drawingId;
    const snapshot=row(source.page).snapshotId??source.snapshotId;
    if(snapshot&&corrected.expectedSnapshotId===snapshot)delete corrected.expectedSnapshotId;
    if(source.sourceSha256&&corrected.expectedSourceSha256===source.sourceSha256)delete corrected.expectedSourceSha256;
    return corrected;
  }
  return args;
}
