import { cadDisplaySceneIndex } from "./scenes";
import { record } from "./value";
import { type CadAnalysisRun, type CadBackgroundJob, type CadCostResult, type CadDrawing, type CadTaskDraft } from "./types";

export type Page = {nextOffset?: number | null; totalRows?: number; snapshotId?: string};

export type AnalysisRun = CadAnalysisRun;

export type Rect = {x: number; y: number; width: number; height: number};

export type TaskProgress = {stage: "readingDrawing" | "readingResults" | "readingSourceGeometry"; completed?: number; total?: number};

export type AnalysisJob = CadBackgroundJob & {error?:string};

export const previewId = "drawing-main";

export const initialDraft: CadTaskDraft = {task: "candidates", scope: "all", layer: "", textFilter: "", reviewNote: "", outputName: ""};

export function parameters(drawing: CadDrawing): Record<string, unknown> {
  return {sourceScope: drawing.sourceScope, ...(drawing.fileId ? {fileId: drawing.fileId} : {drawingId: drawing.id})};
}

export function hasMore(run: AnalysisRun): boolean {
  const page = record(run.response.result.page), blockedPage = record(run.response.result.blockedPage);
  return page.nextOffset != null || (run.draft.task === "candidates" && blockedPage.nextOffset != null);
}

export function sceneIndex(result: CadCostResult): number {
  return cadDisplaySceneIndex(result);
}

export async function saveCsv(downloadText:(options:Record<string,unknown>)=>Promise<unknown>, name: string, content: string): Promise<void> {
  await downloadText({fileName: name, content, mimeType: "text/csv"});
}
