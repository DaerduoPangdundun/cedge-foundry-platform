import type {AgentToolCallPreview} from "../../agents/runtime/platform_agent_runtime_types.js";
import {verifiedCadCompleteSourceStatus} from "../../../core/runtime/cad/cad_complete_source.js";
import {recordValue as row} from "../../agents/runtime/platform_agent_runtime_values.js";
import {sourceDocumentReferenceModelFields} from "../../agents/support/platform_agent_source_document_references.js";
import {fitToolCallResultToModelBudget,selectedRecordFields} from "../../agents/models/platform_agent_tool_result_model_support.js";

/** Complete data stays sealed on the server; the model does not paginate it. */
export function cadCompleteSourceForModel(call:AgentToolCallPreview,maxChars:number):Record<string,unknown>|undefined{
  const original=row(call.resultPreview),status=verifiedCadCompleteSourceStatus(original);
  if(status===undefined)return;
  const sealed=Boolean(call.resultRef?.resultId)&&/^[a-f0-9]{64}$/u.test(call.resultRef?.sha256??"");
  const budget={maxPayloadChars:Math.min(2400,maxChars),maxStringChars:800,maxArrayItems:10,maxObjectKeys:32,maxDepth:6};
  if(!sealed||status==="invalid")return fitToolCallResultToModelBudget({ok:false,name:call.name,resultRef:call.resultRef,
    resultPreview:{modelPreviewUnavailable:true,sourceCountsEstablished:false,error:"Complete source data is unsealed or incomplete; do not infer zero counts."}},budget);
  const delivery=row(original.completeSourceDelivery),drawing=row(original.drawing),referenceFields=sourceDocumentReferenceModelFields(original);
  const references=Array.isArray(referenceFields.sourceDocumentReferences)?referenceFields.sourceDocumentReferences:[];
  const preview:Record<string,unknown>={ok:true,operation:"boq_candidates",schema:original.schema,deliveryScope:"all_rows",
    drawing:{name:drawing.name},sourceSha256:original.sourceSha256,snapshotId:row(original.page).snapshotId,
    completeSourceDelivery:delivery,sourceTableReadComplete:true,serverRenderReady:status==="ready",
    candidateFilter:selectedRecordFields(row(original.candidateFilter),["applied","quantityUnit","minQuantity","maxQuantity","minQuantityInclusive","maxQuantityInclusive","sourceCandidateLineCount","matchedCandidateLineCount"]),
    modelInspectedRowCount:0,fullRowsResultPath:"lines",unresolvedRowsResultPath:"blocked",
    ...(references.length?{sourceDocumentReferences:references,sourceDocumentReferenceCount:references.length,sourceDocumentReferencesResultPath:"sourceDocumentReferences"}:{}),
    instruction:status==="ready"
      ?"All matching source rows are sealed for server-side full-table delivery. Do not reread pages or enumerate the table in model prose. Give a brief status; the server renders the source table. Counts are source records, never physical quantities or procurement approval."
      :"Complete source evidence is unavailable or has unresolved entries. Counts do not establish zero equipment. Explicit BOM targets remain unread until separately opened; preserve source and target evidence. Do not invent missing values."};
  const payload={ok:call.ok!==false,name:call.name,resultRef:call.resultRef,resultPreview:preview};
  while(references.length&&JSON.stringify(payload).length>budget.maxPayloadChars){references.pop();preview.documentReferenceMetadataDeferred=true;}
  return fitToolCallResultToModelBudget(payload,budget);
}
