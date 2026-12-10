import { recordValue } from "../../agents/runtime/platform_agent_runtime_values.js";
import { cadGeometryEvidenceForModel } from "./platform_agent_cad_geometry_evidence.js";
import { jsonCharCount, recordArrayForModel, selectedRecordFields } from "../../agents/models/platform_agent_tool_result_model_support.js";

/** Directories belong to the application picker, not to the CAD conversation. */
export function compactCadDirectoryForModel(
  envelope: Record<string, unknown>, source: Record<string, unknown>, maxChars: number
): Record<string, unknown> | undefined {
  if(source.operation!=="list_drawings"||source.ok===false||!Array.isArray(source.drawings))return;
  // The CAD conversation works on its current drawing. Directories remain in
  // the application/file picker, never in model context.
  return {ok:true,name:envelope.name,resultPreview:{operation:"list_drawings",directoryExcluded:true,
    drawingContentRead:false,instruction:"Read the current drawing by drawingQuery. If none is selected, ask for an upload or selection."}};
}

/** Compact a position-bearing text window without changing its sealed source cursor. */
export function compactCadTextWindowForModel(
  envelope: Record<string, unknown>, source: Record<string, unknown>, maxChars: number
): Record<string, unknown> | undefined {
  const page=recordValue(source.page),rows=recordArrayForModel(source.rows);
  const fields=["handle","plainText","insertX","insertY","layer","containerName"];
  if(source.operation!=="query_evidence"||source.table!=="texts"||!Number.isSafeInteger(page.offset)
    ||typeof page.snapshotId!=="string"||!rows.length
    ||new Set(rows.map(row=>row.handle)).size!==rows.length
    ||!rows.every(row=>typeof row.handle==="string"&&typeof row.plainText==="string"
      &&Object.keys(row).every(key=>fields.includes(key))))return;
  // Empty labels are not source absence. Their records and all original fields
  // remain sealed; they do not need repeated model tokens in a label-reading view.
  const nonEmpty=rows.map((row,index)=>({row,index})).filter(({row})=>(row.plainText as string).trim());
  const preview={
    ...selectedRecordFields(source,["ok","operation","table","filters","requiresHumanReview"]),
    drawing:selectedRecordFields(source.drawing,["name"]),page,
    columns:["sourceRowNumber",...fields],
    textRows:nonEmpty.map(({row,index})=>[Number(page.offset)+index+1,...fields.map(field=>row[field]??null)]),
    literalTextByHandle:Object.fromEntries(nonEmpty.map(({row})=>[row.handle,row.plainText])),
    sourcePageRowCount:rows.length,modelVisibleTextRowCount:nonEmpty.length,emptyTextRowsOmitted:rows.length-nonEmpty.length,
    drawingWideAbsenceEstablished:false,
    instruction:"textRows follows columns; literalTextByHandle is the original text index. page describes the native source window, including empty text records. Full attributes remain in the sealed result. Positions describe geometry; device/contact ownership is separate source information."
  };
  const result={...envelope,resultPreview:preview};
  return jsonCharCount(result)<=maxChars?result:undefined;
}

/** Preserve exact row identities; model-window paging must never skip sealed rows. */
export function fitCadQueryRowsForModel(
  envelope: Record<string, unknown>, source: Record<string, unknown>, maxChars: number
): Record<string, unknown> {
  const rows = recordArrayForModel(source.rows), page = recordValue(source.page);
  const offset = Number.isSafeInteger(page.offset) ? Number(page.offset) : 0;
  const hasCursor = Number.isSafeInteger(page.offset) && typeof page.snapshotId === "string";
  const metadata = selectedRecordFields(source, ["ok", "kind", "operation", "projectId", "drawing", "table", "filters",
    "matched", "querySummary", "summaryMemberEvidence", "decisionBoundary", "interpretationStatus", "requiresHumanReview"]);
  const excluded = /(?:evidenceJson|geometryJson|sceneData|previewDataUrl|base64)$/iu;
  const rich = rows.map((row, index) => ({ rowNumber: offset + index + 1, ...cadGeometryEvidenceForModel(row),
    ...Object.fromEntries(Object.entries(row).filter(([key]) => !excluded.test(key))) }));
  const identity = rows.map((row, index) => ({ rowNumber: offset + index + 1,
    ...Object.fromEntries(Object.entries(row).filter(([key, value]) =>
      value !== undefined && (/(?:Id|Handle)$/u.test(key) || ["handle", "id", "entityType", "layer", "containerName",
        "containerType", "specKind", "unit", "quantityUnit", "reviewRequired", "status"].includes(key)))) }));
  const primaryIdentity = rows.map((row, index) => {
    const key = ["handle", "sourceHandle", "segmentId", "candidateId", "evidenceId", "specId", "entityId", "summaryId", "id"]
      .find(key => typeof row[key] === "string" && row[key] !== "");
    // Never replace an unknown row identity with a fabricated row-number ID.
    return key ? { rowNumber: offset + index + 1, [key]: row[key] } : identity[index]!;
  });
  const make = (visible: Record<string, unknown>[], detail: string) => ({ ...envelope, resultPreview: {
    ...metadata, rows: visible,
    ...(hasCursor ? { sealedPage: page, page: { ...page, returnedRows: visible.length,
      nextOffset: visible.length < rows.length ? offset + visible.length : page.nextOffset } } : {}),
    modelVisibleRowCount: visible.length, omittedRowCount: rows.length - visible.length,
    modelRowsComplete: visible.length === rows.length, modelContextTruncated: true, rowDetail: detail,
    deferredFields: "Fields absent from these rows remain unread in the sealed result. Query the exact handle/ID with fieldNames to inspect them; omission is not absence.",
    guidance: visible.length < rows.length
      ? hasCursor
        ? "Continue from page.nextOffset with expectedSnapshotId=page.snapshotId and the same filters. This cursor starts at the first model-unread row, not sealedPage.nextOffset. Do not claim all rows were delivered yet."
        : "No resumable source cursor is available. Read the sealed result for omitted rows; do not claim complete delivery."
      : "All rows from this page are visible. For all matches continue page.nextOffset, if present, with expectedSnapshotId. A complete page is not whole-drawing or installed-quantity approval."
  } });
  for (const [candidate, detail] of [[rich, "geometry_and_large_evidence_deferred"], [identity, "identity_and_scope_only"],
    [primaryIdentity, "primary_identity_only_other_fields_unread"]] as const) {
    const complete = make(candidate, detail);
    if (jsonCharCount(complete) <= maxChars) return complete;
  }
  // Keep a contiguous prefix and whole strings; never abbreviate opaque IDs.
  for (let count = primaryIdentity.length - 1; count > 0; count--) {
    const partial = make(primaryIdentity.slice(0, count), "primary_identity_only_other_fields_unread");
    if (jsonCharCount(partial) <= maxChars) return partial;
  }
  const unavailable = { ok: false, name: envelope.name, resultPreview: {
    operation: source.operation, table: source.table, modelPreviewUnavailable: true,
    reason: "query_metadata_or_single_row_exceeds_model_budget",
    instruction: "Read the sealed result or request fewer fields. No empty-result or complete-coverage conclusion is established."
  } };
  const referenced = { ...unavailable, ...(envelope.resultRef ? { resultRef: envelope.resultRef } : {}) };
  return jsonCharCount(referenced) <= maxChars ? referenced : unavailable;
}
