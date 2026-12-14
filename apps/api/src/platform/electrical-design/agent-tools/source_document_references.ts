import {recordArrayForModel,selectedRecordFields} from "../../agents/models/platform_agent_tool_result_model_support.js";

/** Keep explicit document targets visible; long note text stays in sealed evidence. */
export function sourceDocumentReferenceModelFields(original:Record<string,unknown>):Record<string,unknown> {
  const references=recordArrayForModel(original.sourceDocumentReferences);
  if(!references.length)return {};
  return {sourceDocumentReferences:references.map((reference,index)=>({
    ...selectedRecordFields(reference,["referenceId","referenceType","sourceHandle","targetDrawingNumbers",
      "quantityTransferAllowed"]),
    ...((reference.targetResolutionStatus==="not_resolved"||reference.targetReadStatus==="not_attempted")
      ?{targetReadStatus:"not_attempted",targetAvailability:"not_checked"}
      :selectedRecordFields(reference,["targetReadStatus","targetAvailability"])),
    ...(Array.isArray(reference.targetDrawingNumbers)&&reference.targetDrawingNumbers.length===1
      ?{targetReadArguments:{operation:"boq_candidates",candidateSource:"electrical_parts_list",sourceScope:"project_file",drawingQuery:reference.targetDrawingNumbers[0]}}:{}),
    detailsResultPath:`sourceDocumentReferences[${index}]`
  })),documentReferenceInstruction:"not_attempted/not_checked means the target has NOT been opened or checked; it does NOT mean missing or unavailable. If asked to follow a BOM reference, use the exposed CAD tool with targetReadArguments and the requested row limit before answering. Only a real failed target lookup can establish missing or ambiguous availability. Keep source and target provenance separate; do not substitute a similar drawing number."};
}
