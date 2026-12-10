import { pdfWorkspaceComparisonPrimary, type PdfWorkspaceComparisonPreview } from '../pdf/domain/pdfComparison';
import { readDrawingProfile } from "../domain/drawings";
import { record, text } from "../domain/value";
import { type CadCandidate } from "../domain/types";
import { visibleCadReviewMarks } from "../domain/planning";
import { type AnalysisRun, type Page } from "../domain/workspace";

/** Pure projections never write state, request tools, or manage persistence. */
export function cadWorkspaceSelectors({ run, reviewRows, selectedCandidateId, files, drawer, comparisonValue }: { run: AnalysisRun | undefined; reviewRows: Record<string, CadCandidate[]>; selectedCandidateId: string; files: Array<{ fileId: string; name: string; sha256: string; resourceId: string; sizeBytes: number }>; drawer: "results" | "price" | "source" | "drawings" | "map" | "ocr" | "pdf" | "comparison" | null; comparisonValue: PdfWorkspaceComparisonPreview | null }) {
  const manualRows=run ? reviewRows[run.id]??[]:[];
  const candidate = run ? [...run.rows,...manualRows].find(item => item.id === selectedCandidateId) : undefined;
  const visibleMarks=visibleCadReviewMarks(run?.reviewDrawing);
  const page = record(run?.response.result.page) as Page;
  const drawingProfile = readDrawingProfile(run?.inspection.result);
  const declaredUnit = text(record(record(run?.inspection.result.unitEvidence).declaredUnit).symbol);
  const sourceSha256 = text(run?.response.result.sourceSha256) || text(drawingProfile.sha256) || run?.drawing.sourceSha256 || "";
  const resultTotal = Number(page.totalRows ?? (run?.draft.task === "evidence" ? run.sourceRows.length : run?.rows.length) ?? 0);
  const loadedCount = run?.draft.task === "evidence" ? run.sourceRows.length : run?.rows.length ?? 0;
  const pdfComparisonPrimary=pdfWorkspaceComparisonPrimary(run,files);
  const pdfComparisonPreview=drawer==='comparison'&&comparisonValue?.sourceKey===pdfComparisonPrimary?.sourceKey?comparisonValue:null;
  return { manualRows, candidate, visibleMarks, page, drawingProfile, declaredUnit, sourceSha256, resultTotal, loadedCount, pdfComparisonPrimary, pdfComparisonPreview };
}

export function runSourceSha(item: AnalysisRun): string {return text(item.response.result.sourceSha256) || text(readDrawingProfile(item.inspection.result).sha256) || item.drawing.sourceSha256 || "";}
