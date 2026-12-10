import { type CadAnalysisRun, type CadCostResult, type CadOpenedHistory, type CadTaskDraft, type CandidateReview } from "./types";
import { record, records, text } from "./value";
import { cadDraftSupported } from "./tasks";
import { cadRunFromDocumentPage } from "./jobs";
import { assertElectricalBomResult, candidateFromRow } from "./candidates";
import { cadColorGroups, sceneHasNoCompletePreview } from "./scenes";

export function cadHistorySave(run: CadAnalysisRun) {
  return {taskId: run.id, title: run.name, primaryResultId: run.primaryResultId, inspectionResultId: run.inspection.resultId,
    resultIds: [...new Set([run.primaryResultId, run.inspection.resultId, run.response.resultId, ...run.analysisResultIds, ...run.annotationResultIds, ...run.geometryResultIds])],
    descriptor: {draft: run.draft, reviews: run.reviews, ...(run.selectedCandidateId ? {selectedCandidateId: run.selectedCandidateId} : {}),
      responseResultId: run.response.resultId, analysisResultIds: run.analysisResultIds, annotationResultIds: run.annotationResultIds,
       geometryResultIds: run.geometryResultIds, sourceFragments: Boolean(run.sourceFragments), ...(run.reviewDrawing ? {reviewDrawing: run.reviewDrawing} : {})}};
}

export function restoreCadHistory(opened: CadOpenedHistory, inspection: CadCostResult, groupLabel: string, blockedLabel: string): CadAnalysisRun {
  const task = opened.task, descriptor = record(task.descriptor), draft = record(descriptor.draft) as CadTaskDraft;
  if (!cadDraftSupported(draft)) throw new Error("Unsupported saved task scope.");
  if(draft.scope==="document_page"){const primary=opened.results.find(result=>result.resultId===task.primaryResultId);if(!primary)throw new Error("Saved document page is unavailable.");const restored=cadRunFromDocumentPage(primary,{...draft,outputName:task.title},task.createdAt);if(restored.drawing.id!==task.drawing.id||restored.drawing.sourceSha256!==task.drawing.sourceSha256)throw new Error("Saved document source changed.");return {...restored,drawing:task.drawing,reviews:record(descriptor.reviews) as Record<string,CandidateReview>,selectedCandidateId:text(descriptor.selectedCandidateId),...(descriptor.reviewDrawing?{reviewDrawing:record(descriptor.reviewDrawing)}:{})};}
  const byId = new Map(opened.results.map(result => [result.resultId, result]));
  const referenceIds = (key: string) => Array.isArray(descriptor[key]) ? (descriptor[key] as unknown[]).filter((v): v is string => typeof v === "string") : [];
  const analysisResultIds = referenceIds("analysisResultIds"), annotationResultIds = referenceIds("annotationResultIds"), geometryResultIds = referenceIds("geometryResultIds");
  if (!analysisResultIds.length) analysisResultIds.push(task.primaryResultId);
  const pages = analysisResultIds.map(id => {const page = byId.get(id); if (!page) throw new Error("A saved result page is unavailable."); return page;});
  if (pages[0]?.resultId !== task.primaryResultId || new Set(analysisResultIds).size !== analysisResultIds.length) throw new Error("Saved task page order changed.");
  const primary = byId.get(task.primaryResultId)!;
  const primarySnapshot = text(record(primary.result.page).snapshotId) || text(primary.result.snapshotId);
  const sha = text(task.drawing.sourceSha256);
  if((draft.scope==="electrical_parts_list")!==(primary.request.candidateSource==="electrical_parts_list"))throw new Error("Saved electrical task family changed.");
  for (const page of pages) {
    if(draft.scope==="electrical_parts_list"){assertElectricalBomResult(page.result);if(page.result.schema!==primary.result.schema||page.result.sourceTable!==primary.result.sourceTable)throw new Error("Saved electrical source-list profile changed.");}
    if (text(record(page.result.drawing).sourceSha256) !== sha || page.request.operation !== primary.request.operation
      || page.request.table !== primary.request.table || page.request.layer !== primary.request.layer
      || page.request.textContains !== primary.request.textContains || page.request.metricKind !== primary.request.metricKind
      || page.request.candidateSource !== primary.request.candidateSource || page.request.quantityUnit !== primary.request.quantityUnit
      || (text(record(page.result.page).snapshotId) || text(page.result.snapshotId)) !== primarySnapshot) throw new Error("Saved task pages do not share the original source and query.");
  }
  for (let index = 1; index < pages.length; index++) {
    const before = record(pages[index - 1].result.page), blockedBefore = record(pages[index - 1].result.blockedPage);
    if (Number(pages[index].request.offset ?? record(pages[index].result.page).offset) !== Number(before.nextOffset ?? before.totalRows)
      || primary.request.operation === "boq_candidates" && Number(pages[index].request.blockedOffset ?? 0) !== Number(blockedBefore.nextOffset ?? blockedBefore.totalRows ?? 0)) {
      throw new Error("A saved task page is missing or out of order.");
    }
  }
  const sourceRows = pages.flatMap(page => records(draft.task === "candidates" ? page.result.lines : page.result.rows));
  const blocked = pages.flatMap(page => records(page.result.blocked));
  const rows = draft.task === "evidence" ? [] : sourceRows.flatMap(row => {const candidate = candidateFromRow(row,primary.result); return candidate ? [candidate] : [];});
  const colorRows = annotationResultIds.flatMap(id => {
    const page = byId.get(id); if (!page) throw new Error("A saved annotation page is unavailable.");
    return page.request.table === "spec_segments" ? records(page.result.rows)
      : records(page.request.operation === "boq_candidates" ? page.result.lines : page.result.rows).filter(row => row.sourceTable !== "spec_segments");
  });
  const response = byId.get(text(descriptor.responseResultId)) ?? pages.at(-1)!;
  if (response.resultId !== pages.at(-1)!.resultId) throw new Error("Saved task progress is not its final loaded page.");
  return {id: task.taskId, name: task.title, createdAt: task.createdAt, drawing: task.drawing,
    draft: {...draft, outputName: task.title}, inspection, response, sourceRows, rows, blocked,
    reviews: record(descriptor.reviews) as Record<string, CandidateReview>, selectedCandidateId: text(descriptor.selectedCandidateId) || rows[0]?.id,
    primaryResultId: task.primaryResultId, analysisResultIds, annotationResultIds, geometryResultIds,
    colorGroups: cadColorGroups(colorRows, groupLabel, blockedLabel), sourceFragments: sceneHasNoCompletePreview(inspection), historyOrigin: task.origin,
    ...(descriptor.reviewDrawing ? {reviewDrawing: record(descriptor.reviewDrawing)} : {})};
}
