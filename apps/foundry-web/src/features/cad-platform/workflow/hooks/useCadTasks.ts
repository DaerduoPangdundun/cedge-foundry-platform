import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { cadBackgroundJob, cadDocumentBackgroundRequest } from "../domain/jobs";
import { useState } from "react";
import { electricalBomCopy } from "../copy";
import { cadPaginationChanged, CadPaginationChangedError } from "../domain/errors";
import { cadColorGroups } from "../domain/scenes";
import { cadTaskInput, taskScopes } from "../domain/tasks";
import { assertElectricalBomResult, candidateFromRow, electricalBomReferenceTargets, electricalBomReferenceDrawing } from "../domain/candidates";
import { inspectCadTaskDrawing } from "../domain/drawings";
import { record, records, text, unwrapToolResponse } from "../domain/value";
import { type CadCostResult, type CadDrawing, type CadTask, type CadTaskDraft } from "../domain/types";

import { hasMore, initialDraft, parameters, previewId, type AnalysisRun, type Page } from "../domain/workspace";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadHistory } from './useCadHistory';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "locale" | "selectedDrawingId" | "pendingResultFocus" | "setTemplateEditingId" | "setTemplateName" | "drawings" | "setSelectedDrawingId" | "setTaskStep" | "setDraft" | "copy" | "taskLabel" | "setError" | "setPreviewExpanded" | "setPriceSourceNeeded" | "setTaskOpen" | "busy" | "documentFile" | "draft" | "perform" | "documentPage" | "documentRotation" | "setJobs" | "setDocumentOpen" | "setDrawer" | "setScreen" | "selectedDrawing" | "generation" | "setJobsFailed" | "setTaskProgress" | "setHiddenColorGroups" | "setColorMode" | "setLegendOpen" | "lastColorFocus" | "setRuns" | "setCurrentRunId" | "setSelectedCandidateId" | "setSelectedEvidenceIndex" | "resetSelection" | "run"> & Pick<ReturnType<typeof useCadHistory>, "collectSegmentDisplay" | "retainRun" | "updateRun">;

export function useCadTasks(input: Input) {
  const {clearPreviewViewport,enqueueTask,runTool}=useCadNativeSdk();

  const [staleRunIds, setStaleRunIds] = useState<string[]>([]);
  const { locale, selectedDrawingId, pendingResultFocus, setTemplateEditingId, setTemplateName, drawings, setSelectedDrawingId, setTaskStep, setDraft, copy, taskLabel, setError, setPreviewExpanded, setPriceSourceNeeded, setTaskOpen, busy, documentFile, draft, perform, documentPage, documentRotation, setJobs, setDocumentOpen, setDrawer, setScreen, selectedDrawing, generation, setJobsFailed, setTaskProgress, collectSegmentDisplay, retainRun, setHiddenColorGroups, setColorMode, setLegendOpen, lastColorFocus, setRuns, setCurrentRunId, setSelectedCandidateId, setSelectedEvidenceIndex, resetSelection, run, updateRun } = input;
  async function openTask(drawingId = run?.drawing.id ?? selectedDrawingId, task: CadTask = "candidates", forPricing = false) {
    pendingResultFocus.current = null;
    setTemplateEditingId(null);setTemplateName("");
    await clearPreviewViewport({id: previewId}).catch(() => {});
    const drawing = drawings.find(item => item.id === drawingId);
    setSelectedDrawingId(drawingId); setTaskStep(0); setDraft({...initialDraft, task, scope: taskScopes(task)[0]!, outputName: `${drawing?.name.replace(/\.(?:dwg|dxf)$/iu, "") ?? copy.defaultRun} · ${taskLabel(task)}`.slice(0,120)});
    setError(""); setPreviewExpanded(false); setPriceSourceNeeded(forPricing); setTaskOpen(true);
  }

  function closeTask() {if (!busy) {setTaskOpen(false); setError("");}}

  async function submitDocumentPage(){if(!documentFile||busy||!draft.outputName.trim())return;const file=documentFile;
    await perform(async()=>{const drawing:CadDrawing={id:file.fileId,name:file.name,sourceScope:"project_file",fileId:file.fileId,sourceResourceId:file.resourceId,sourceSha256:file.sha256};
      const response=record(await enqueueTask(cadDocumentBackgroundRequest(drawing,{...draft,task:"evidence",scope:"document_page",outputName:draft.outputName.trim()},crypto.randomUUID(),documentPage,documentRotation))),job=cadBackgroundJob(response.job);if(!job)throw new Error("The document page job was not retained.");setJobs(previous=>[job,...previous.filter(old=>old.jobId!==job.jobId)]);setDocumentOpen(false);setDrawer(null);setScreen("home");});
  }

  async function taskResult(drawing: CadDrawing, taskDraft: CadTaskDraft, previous?: AnalysisRun): Promise<CadCostResult> {
    const morePage = record(previous?.response.result.page) as Page, blockedPage = record(previous?.response.result.blockedPage) as Page;
    const more = Boolean(previous), candidates = taskDraft.task === "candidates";
    const response=unwrapToolResponse(await runTool("agent.cad", {...parameters(drawing), ...cadTaskInput(taskDraft), previewFirst: false, limit: taskDraft.scope === "electrical_parts_list" ? 100 : 20,
      offset: more ? morePage.nextOffset ?? morePage.totalRows ?? 0 : 0,
      ...(candidates ? {blockedLimit: 20, blockedOffset: more ? blockedPage.nextOffset ?? blockedPage.totalRows ?? 0 : 0} : {}),
      ...(more ? {expectedSnapshotId: text(candidates ? previous?.response.result.snapshotId : morePage.snapshotId)} : {})}));
    if(taskDraft.scope==="electrical_parts_list"){assertElectricalBomResult(response.result);if(previous&&(response.result.schema!==previous.response.result.schema||response.result.sourceTable!==previous.response.result.sourceTable))throw new Error("The electrical source-list profile changed while paging.");}
    return response;
  }

  function resultRows(response: CadCostResult, task: CadTask) {
    const raw = records(task === "candidates" ? response.result.lines : response.result.rows);
    return {sourceRows: raw, rows: task === "evidence" ? [] : raw.flatMap(row => {const value = candidateFromRow(row,response.result); return value ? [value] : [];})};
  }

  async function runDrawingTask(drawing:CadDrawing,taskDraft:CadTaskDraft,ticket:number){
      const specialist = taskDraft.task === "evidence" && taskDraft.scope === "segments";
      setTaskProgress({stage: "readingDrawing"});
      let {inspection, sourceFragments} = await inspectCadTaskDrawing(drawing, taskDraft,
        previewFirst => runTool("agent.cad", {...parameters(drawing), operation: "inspect", analysisMode: "auto", componentReview: taskDraft.task === "candidates", componentReviewRetryFailed: taskDraft.task === "candidates", previewFirst, limit: 20,
          ...(previewFirst && (taskDraft.task === "evidence" || taskDraft.task === "candidates") ? {previewMode: "available_geometry"} : {})}));
      // Completed source regions are durable; each new call uses a fresh model context.
      for(let continuation=0;continuation<64;continuation++){
        const visual=record(inspection.result.visualAnalysis),progress=record(visual.componentReview);
        if(Number.isSafeInteger(progress.totalRegions))setTaskProgress({stage:"readingDrawing",completed:Number(progress.completedRegions),total:Number(progress.totalRegions)});
        if(visual.status!=="partial"||progress.stopAutoContinuation||!(Number(progress.pendingRegions)>0)||generation.current!==ticket)break;
        const before=Number(progress.completedRegions)+Number(progress.unresolvedRegions);
        const next=unwrapToolResponse(await runTool("agent.cad",{...parameters(drawing),operation:"inspect",analysisMode:"auto",componentReview:true,previewFirst:true,previewMode:"available_geometry",limit:20}));
        const updated=record(record(next.result.visualAnalysis).componentReview);
        if(updated.planDigest!==progress.planDigest||updated.sourceSha256!==drawing.sourceSha256)throw new Error("The component review source or partition changed.");
        inspection=next;
        if(Number(updated.completedRegions)+Number(updated.unresolvedRegions)<=before)break;
      }
      if(generation.current!==ticket)return;
      setTaskProgress({stage: "readingResults"});
      let response = await taskResult(drawing, taskDraft); if (generation.current !== ticket) return;
      const primaryResultId = response.resultId; let analysisResultIds = [primaryResultId];
      let loaded = resultRows(response, taskDraft.task), annotationResultIds = [response.resultId], geometryResultIds: string[] = [], colorRows = loaded.sourceRows;
      if (specialist && loaded.sourceRows.length) {
        const display = await collectSegmentDisplay(drawing, response); if (generation.current !== ticket) return;
        response = display.response; loaded = {...loaded, sourceRows: display.segmentRows}; colorRows = display.segmentRows;
        analysisResultIds = display.resultIds; annotationResultIds = display.resultIds; geometryResultIds = display.geometryResultIds;
      } else if (taskDraft.task === "candidates" && [...loaded.sourceRows, ...records(response.result.blocked)].some(row => row.sourceTable === "spec_segments")) {
        const first = unwrapToolResponse(await runTool("agent.cad", {...parameters(drawing), operation: "query_evidence", table: "spec_segments", previewFirst: false, limit: 200, offset: 0}));
        const display = await collectSegmentDisplay(drawing, first); if (generation.current !== ticket) return;
        colorRows = [...loaded.sourceRows.filter(row => row.sourceTable !== "spec_segments"), ...display.segmentRows];
        annotationResultIds.push(...display.resultIds); geometryResultIds = display.geometryResultIds;
      }
      const newRun: AnalysisRun = {id: primaryResultId, name: taskDraft.outputName.trim() || copy.defaultRun, createdAt: new Date().toISOString(),
        drawing, draft: taskDraft, inspection, response, ...loaded, blocked: records(response.result.blocked), reviews: {}, selectedCandidateId: loaded.rows[0]?.id,
        primaryResultId, analysisResultIds, annotationResultIds, geometryResultIds, colorGroups: taskDraft.task === "evidence" && !specialist ? [] : cadColorGroups(colorRows, copy.group, copy.blockedSegment), sourceFragments};
      await retainRun(newRun);
      setHiddenColorGroups([]); setColorMode(true); setLegendOpen(false); lastColorFocus.current = [];
      setRuns(previous => [newRun, ...previous]); setCurrentRunId(newRun.id); setSelectedCandidateId(newRun.rows[0]?.id ?? "");
      setSelectedEvidenceIndex(0); resetSelection(); setDrawer(null); setPreviewExpanded(false); setTaskOpen(false); setScreen("workspace");
  }

  async function submitTask() {
    if (busy || !selectedDrawing) return;
    const outputName = draft.outputName.trim();
    if (!outputName || outputName.length > 120) {setError("outputNameRequired"); return;}
    const drawing = selectedDrawing, taskDraft = {...draft, outputName}, ticket = ++generation.current;
    await perform(async () => {
      await runDrawingTask(drawing,taskDraft,ticket);
    });
  }

  async function readReferencedBom(target:string) {
    if(busy||!run)return;
    const parent=run,ticket=generation.current,labels=electricalBomCopy(locale);
    const sourceResourceId=parent.drawing.sourceResourceId;
    if(!["electrical_parts_list","electrical_schematic"].includes(parent.draft.scope)||parent.drawing.sourceScope!=="project_file"||!sourceResourceId
      ||!electricalBomReferenceTargets(parent.response.result).includes(target))return;
    await perform(async()=>{
      let drawing:CadDrawing;
      try {
        drawing=electricalBomReferenceDrawing(drawings,sourceResourceId,target);
      } catch {throw new Error(labels.referenceUnavailable+' '+target);}
      if(generation.current!==ticket)return;
      const taskDraft:CadTaskDraft={...parent.draft,task:"candidates",scope:"electrical_parts_list",outputName:(target+' · '+labels.title).slice(0,120)};
      await runDrawingTask(drawing,taskDraft,ticket);
    });
  }

  async function loadRemaining(all = false) {
    if (busy || !run || run.repeatable===false || staleRunIds.includes(run.id) || !hasMore(run)) return;
    const ticket = generation.current; let current = run; let exportReady=false;
    await perform(async () => {
      do {
        const before = JSON.stringify([record(current.response.result.page).nextOffset, record(current.response.result.blockedPage).nextOffset]);
        let response: CadCostResult;
        try { response = await taskResult(current.drawing, current.draft, current); }
        catch (error) {
          if (generation.current !== ticket) return;
          if (!cadPaginationChanged(error)) throw error;
          setStaleRunIds(previous => [...previous.filter(id => id !== current.id), current.id].slice(-40));
          throw new CadPaginationChangedError();
        }
        if (generation.current !== ticket) return;
        const loaded = resultRows(response, current.draft.task);
        current = {...current, response, rows: [...current.rows, ...loaded.rows.filter(item => !current.rows.some(old => old.id === item.id))],
          sourceRows: [...current.sourceRows, ...loaded.sourceRows], blocked: [...current.blocked, ...records(response.result.blocked)],
          analysisResultIds: [...current.analysisResultIds, response.resultId], annotationResultIds: [...current.annotationResultIds, response.resultId],
          colorGroups: [...current.colorGroups, ...cadColorGroups(loaded.sourceRows.filter(row => row.sourceTable !== "spec_segments"), copy.group, copy.blockedSegment).filter(group => !current.colorGroups.some(old => old.id === group.id))]};
        updateRun(current);
        const after = JSON.stringify([record(response.result.page).nextOffset, record(response.result.blockedPage).nextOffset]);
        if (hasMore(current) && before === after) throw new Error("The source page did not advance.");
      } while (all && hasMore(current));
      await retainRun(current);exportReady=!all||!hasMore(current);
    });
    return exportReady?current:undefined;
  }

  async function restartPagination() {
    if (busy || !run || run.repeatable===false || !staleRunIds.includes(run.id)) return;
    const drawing = run.drawing, taskDraft = {...run.draft,
      outputName: `${run.name.slice(0, 90)} · ${copy.paginationNewTask}`.slice(0, 120)};
    if (drawing.sourceScope !== "project_file" || !drawing.fileId || !/^[a-f0-9]{64}$/u.test(drawing.sourceSha256 ?? "")) {
      // Existing project-scoped sources use the ordinary explicit new-task dialog and its source checks.
      await openTask(drawing.id, taskDraft.task);
      setDraft(taskDraft);
      return;
    }
    await perform(async () => {
      // Keep the old sealed pages and annotations intact; the new run starts at offset zero.
      await runDrawingTask(drawing,taskDraft,++generation.current);
    });
  }
  return { openTask, closeTask, submitDocumentPage, taskResult, resultRows, submitTask, readReferencedBom, loadRemaining,
    paginationStale: Boolean(run && staleRunIds.includes(run.id)), restartPagination };
}
