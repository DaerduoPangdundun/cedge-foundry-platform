import {isDeepStrictEqual} from "node:util";
import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";
import {recordArrayForModel, selectedRecordFields} from "../../agents/models/platform_agent_tool_result_model_support.js";
import {sourceDocumentReferenceModelFields} from "./source_document_references.js";
import {bomEvidenceSelection,bomDocumentNotesForModel} from "./bom_evidence_contract.js";

export function sourceBomModelContext(source: Record<string, unknown>) {
  return {
    scopeSemantics: {
      interpretation: "source_authored_parts_list_not_approved_installation_or_procurement_bom",
      repeatedReferencesAreNotUniqueDeviceIdentities: true,
      catalogueValidation: "source_text_only_not_manufacturer_validated",
      unknownQuantityAndCatalogueRemainNull: true,
      crossScopeQuantitiesAdditive: false
    },
    drawing: selectedRecordFields(source.drawing, ["id", "name", "fileId", "sourceScope"]),
    ...(Array.isArray(source.sourceTablesEvidence) && source.sourceTablesEvidence.length ? {tableEvidence: {
      recordCount: source.sourceTablesEvidence.length, resultPath: "sourceTablesEvidence"
    }} : {}),
    ...(Array.isArray(source.configurationNotes) ? {configurationNotesEvidence: {
      recordCount: source.configurationNotes.length, resultPath: "configurationNotes", rowBindingEstablished: false
    }} : {})
  };
}

function authoredTableStatus(original:Record<string,unknown>):string|undefined {
  const count=original.recognizedTableCount,rows=original.partsListRowCount;
  if(original.sourceTableReadComplete!==true||typeof count!=="number"||!Number.isSafeInteger(count)||count<0)return;
  if(count===0)return "supported_authored_table_not_detected";
  if(typeof rows==="number"&&Number.isSafeInteger(rows)&&rows>0)return "authored_table_rows_available";
  return rows===0?"authored_table_detected_no_rows_extracted":"authored_table_detected";
}

// Only the model view changes. The sealed parser result is the full audit record.
export function sourceBomModelPacket(preview: Record<string, unknown>,original:Record<string,unknown>=preview): Record<string, unknown> {
  const lines = recordArrayForModel(preview.lines).map(row => ({...row}));
  const commonLineFields: Record<string, unknown> = {};
  // Keep source business columns in each row, even when their values repeat.
  for (const key of ["deviceTag", "sourceQuantityUnit", "quantityStatus", "unresolvedFields",
    "approvedQuantity", "installationQuantity", "procurementEligible"]) {
    if (key === "deviceTag" && lines.some(row => row.deviceTag !== null)) continue;
    if (lines.length < 2 || !lines.every(row => Object.hasOwn(row, key)
      && isDeepStrictEqual(row[key], lines[0]![key]))) continue;
    commonLineFields[key] = lines[0]![key];
    for (const row of lines) delete row[key];
  }
  const lineEvidence:Record<string,string>={};
  for(const [key,suffix] of [["detailsResultPath",""],["fieldEvidenceResultPath",".fieldEvidence"]] as const){
    if(lines.length<2 || !lines.every((row,i)=>row[key]===`lines[${i}]${suffix}`))continue;
    lineEvidence[key]=`lines[{i}]${suffix}`;
    for(const row of lines)delete row[key];
  }
  const lineAliases:Record<string,string>={};
  if(lines.length>=3 && lines.every(row=>Object.hasOwn(row,"sourceQuantity") && Object.hasOwn(row,"candidateQuantity")
    && isDeepStrictEqual(row.sourceQuantity,row.candidateQuantity))){
    lineAliases.candidateQuantity="sourceQuantity";
    for(const row of lines)delete row.candidateQuantity;
  }
  const page = recordValue(preview.page), blockedPage = recordValue(preview.blockedPage);
  const compactPage = (value: Record<string, unknown>) => selectedRecordFields(value,
    ["offset", "totalRows", "returnedRows", "nextOffset"]);
  const notes = recordValue(preview.configurationNotesEvidence);
  const filter = recordValue(preview.candidateFilter);
  const sourcePartsListStatus=authoredTableStatus(original);
  return {
    bomEvidenceSelection:bomEvidenceSelection(preview,original,"authored_table"),
    ...bomDocumentNotesForModel(original),
    ...selectedRecordFields(preview, ["operation", "schema", "sourceSha256", "sourceTableReadComplete",
      "scope", "drawingBoqComplete", "automaticPromotionAllowed", "requiresHumanReview"]),
    drawing: selectedRecordFields(preview.drawing, ["name"]),
    ...(sourcePartsListStatus?{sourcePartsListStatus}:{}),
    ...(original.sourceDocumentContext?{sourceDocumentContext:original.sourceDocumentContext}:{}),
    ...(Array.isArray(original.sourceDocumentEvidence)&&original.sourceDocumentEvidence.length?{
      sourceDocumentContextEvidence:{recordCount:original.sourceDocumentEvidence.length,resultPath:"sourceDocumentEvidence"}}:{}),
    lines,
    ...(Object.keys(commonLineFields).length ? {commonLineFields} : {}),
    ...(Object.keys(lineEvidence).length ? {lineEvidence} : {}),
    ...(Object.keys(lineAliases).length ? {lineAliases} : {}),
    ...(filter.applied === true ? {candidateFilter: filter} : {}),
    ...(Number(notes.recordCount) > 0 ? {configurationNotesEvidence: notes} : {}),
    ...(preview.tableEvidence ? {tableEvidence: preview.tableEvidence} : {}),
    ...sourceDocumentReferenceModelFields(original),
    blocked: preview.blocked,
    page: {...compactPage(page), snapshotId: page.snapshotId},
    ...(Object.keys(blockedPage).length ? {blockedPage: {...compactPage(blockedPage),
      ...(blockedPage.snapshotId && blockedPage.snapshotId !== page.snapshotId ? {snapshotId: blockedPage.snapshotId} : {})}} : {}),
    returnedChecklistComplete: preview.returnedChecklistComplete,
    // Deferring audit fields does not mean business rows were omitted.
    ...(Number(preview.modelOmittedLineCount) > 0 || Number(preview.modelOmittedBlockedCount) > 0
      ? selectedRecordFields(preview, ["modelOmittedLineCount", "modelOmittedBlockedCount"]) : {}),
    instruction: "Source parts-list readout; catalogue text is not manufacturer-validated. Keep repeated references as separate rows. Unknown quantities/catalogues stay null; scopes are not additive. Empty source rows do not establish zero equipment. Each row inherits commonLineFields; row values override them (including null). lineAliases are exact field copies, not quantity approval. lineEvidence templates use zero-based i within this sealed result page, independent of page.offset. For the full list follow BOTH nextOffset cursors, expectedSnapshotId=page.snapshotId; stop when both are null. Result paths address sealed evidence."
  };
}

/** Lossless expansion for consumers checking the compact model view. */
export function sourceBomModelLines(preview:Record<string,unknown>):Record<string,unknown>[] {
  const paths=recordValue(preview.lineEvidence);
  return recordArrayForModel(preview.lines).map((row,i)=>{
    const expanded:Record<string,unknown>={
    ...recordValue(preview.commonLineFields),
    ...(paths.detailsResultPath==="lines[{i}]"?{detailsResultPath:`lines[${i}]`}:{}),
    ...(paths.fieldEvidenceResultPath==="lines[{i}].fieldEvidence"?{fieldEvidenceResultPath:`lines[${i}].fieldEvidence`}:{}),
    ...row
    };
    if(recordValue(preview.lineAliases).candidateQuantity==="sourceQuantity" && Object.hasOwn(expanded,"sourceQuantity")
      && !Object.hasOwn(expanded,"candidateQuantity"))expanded.candidateQuantity=expanded.sourceQuantity;
    return expanded;
  });
}
