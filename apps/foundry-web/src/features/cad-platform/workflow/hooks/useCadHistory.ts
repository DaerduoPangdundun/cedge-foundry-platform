import { collectCadSegmentDisplay } from "./cadSegmentDisplay";
import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { parameters, previewId, sceneIndex, type AnalysisJob, type AnalysisRun } from "../domain/workspace";

import {useCadHistoryPage} from "./useCadHistoryPage";
import { cadBackgroundJob, cadRunFromBackgroundJob } from "../domain/jobs";
import { cadColorGroups } from "../domain/scenes";
import { cadHistorySave, restoreCadHistory } from "../domain/history";
import { record, records, text, unwrapToolResponse } from "../domain/value";
import { type CadCostResult, type CadDrawing, type CadHistoryPage, type CadHistorySummary, type CadOpenedHistory } from "../domain/types";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadPricing } from './useCadPricing';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "locale" | "runs" | "setRuns" | "desiredSaves" | "pendingSaves" | "historyVersions" | "saveFailures" | "savedReviews" | "setHistory" | "setHistorySaveFailed" | "setHistoryLoading" | "setHistoryFailed" | "historyPage" | "setHistoryPage" | "jobFetching" | "setJobs" | "setJobsFailed" | "jobs" | "setTaskProgress" | "generation" | "reviewRows" | "setCurrentRunId" | "setSelectedCandidateId" | "setSelectedEvidenceIndex" | "resetSelection" | "setSelectedDrawingId" | "setDrawer" | "setPreviewExpanded" | "setScreen" | "setHiddenColorGroups" | "setColorMode" | "setLegendOpen" | "lastColorFocus" | "copy" | "perform"> & Pick<ReturnType<typeof useCadPricing>, "restorePriceFor">;

export function useCadHistory(input: Input) {
  const {clearPreviewViewport,listTaskJobs,openCadTask:openSavedTask,openTaskJob,runTool,saveCadTask:saveTask}=useCadNativeSdk();

  const historyPaging=useCadHistoryPage(input);
  const { setRuns, desiredSaves, pendingSaves, historyVersions, saveFailures, savedReviews, setHistory, setHistorySaveFailed, setHistoryLoading, setHistoryFailed, historyPage, setHistoryPage, jobFetching, setJobs, setJobsFailed, jobs, setTaskProgress, generation, reviewRows, setCurrentRunId, setSelectedCandidateId, setSelectedEvidenceIndex, resetSelection, restorePriceFor, setSelectedDrawingId, setDrawer, setPreviewExpanded, setScreen, setHiddenColorGroups, setColorMode, setLegendOpen, lastColorFocus, copy, perform } = input;
  function updateRun(updated: AnalysisRun) {setRuns(previous => previous.map(item => item.id === updated.id ? updated : item)); void retainRun(updated);}

  function retainRun(item: AnalysisRun, saveResult = false): Promise<void> {
    // Unsaved runs belong to this application instance. Native result receipts
    // remain evidence; they do not automatically become durable task history.
    if(!saveResult&&!historyVersions.current.has(item.id)&&!pendingSaves.current.has(item.id))return Promise.resolve();
    desiredSaves.current.set(item.id, item);
    const pending = pendingSaves.current.get(item.id); if (pending) return pending;
    const work = (async () => {
      try {
        while (desiredSaves.current.has(item.id)) {
          const current = desiredSaves.current.get(item.id)!; desiredSaves.current.delete(item.id);
          const version = historyVersions.current.get(item.id);
          const saved = await saveTask({...cadHistorySave(current), ...(version ? {expectedUpdatedAt: version} : {})}) as CadHistorySummary;
          historyVersions.current.set(item.id, saved.updatedAt);
          let retained=saved;
          if(saveResult){
            const opened=await openSavedTask(saved.taskId) as CadOpenedHistory;
            if(opened.task.taskId!==saved.taskId||opened.task.primaryResultId!==current.primaryResultId)throw new Error("The saved result identity changed.");
            retained=opened.task;historyVersions.current.set(item.id,retained.updatedAt);
          }
          setHistory(previous=>[retained,...previous.filter(value=>value.taskId!==retained.taskId)]);
          saveFailures.current.delete(item.id);savedReviews.current.set(item.id,JSON.stringify(current.reviewDrawing??null));
          setHistorySaveFailed(false);
        }
      } catch {saveFailures.current.add(item.id);setHistorySaveFailed(true);}
      finally {pendingSaves.current.delete(item.id);}
    })();
    pendingSaves.current.set(item.id, work); return work;
  }

  async function refreshJobs(){
    if(jobFetching.current)return;jobFetching.current=true;
    try{const result=record(await listTaskJobs());setJobs(records(result.jobs).flatMap(value=>{const job=cadBackgroundJob(value);return job?[job]:[];}));setJobsFailed(false);}
    catch{setJobsFailed(true);}finally{jobFetching.current=false;}
  }

  const activeJobs=jobs.some(job=>job.status==="queued"||job.status==="running");

  function collectSegmentDisplay(drawing: CadDrawing, first: CadCostResult) {
    return collectCadSegmentDisplay(drawing, first, { runTool, setTaskProgress });
  }

  async function showRun(item: AnalysisRun, nextDrawer: "price" | "comparison" | null = null) {
    await clearPreviewViewport({id: previewId}).catch(() => {}); generation.current += 1;
    const selected = [...item.rows,...(reviewRows[item.id]??[])].find(row => row.id === item.selectedCandidateId) ?? item.rows[0];
    setCurrentRunId(item.id); setSelectedCandidateId(selected?.id ?? ""); setSelectedEvidenceIndex(0); resetSelection(); restorePriceFor(item, selected);
    setSelectedDrawingId(item.drawing.id); setDrawer(nextDrawer); setPreviewExpanded(false); setScreen("workspace");
    setHiddenColorGroups([]); setColorMode(true); setLegendOpen(false); lastColorFocus.current = [];
  }

  async function restoreHistory(task: CadHistorySummary | string, nextDrawer: "price" | "comparison" | null = null, preloaded?:CadOpenedHistory) {
      const taskId=typeof task==="string" ? task : task.taskId;
      await pendingSaves.current.get(taskId);
      const opened = preloaded ?? await openSavedTask(taskId) as CadOpenedHistory;
      historyVersions.current.set(taskId, opened.task.updatedAt);
      let inspection: CadCostResult | undefined = opened.results.find(result => result.resultId === opened.task.inspectionResultId);
      if(record(record(opened.task.descriptor).draft).scope==="document_page"&&(!inspection||sceneIndex(inspection)<0))throw new Error("The saved document page is unavailable.");
      if (!inspection || sceneIndex(inspection) < 0 && record(opened.task.descriptor).sourceFragments !== true) {
        try {inspection = unwrapToolResponse(await runTool("agent.cad", {...parameters(opened.task.drawing), operation: "inspect", previewFirst: true, limit: 20}));}
        catch {inspection = unwrapToolResponse(await runTool("agent.cad", {...parameters(opened.task.drawing), operation: "inspect", previewFirst: false, limit: 20}));}
        if (text(record(inspection.result.drawing).sourceSha256) !== opened.task.drawing.sourceSha256) throw new Error("The drawing source changed.");
      }
      let restored = restoreCadHistory(opened, inspection, copy.group, copy.blockedSegment);
      restored={...restored,repeatable:opened.task.repeatable!==false&&(typeof task==="string"||task.repeatable!==false)};
      if (restored.repeatable!==false && restored.draft.task === "evidence" && restored.draft.scope === "segments" && !restored.geometryResultIds.length) {
        const first = opened.results.find(result => result.resultId === restored.primaryResultId)!;
        const display = await collectSegmentDisplay(restored.drawing, first);
        restored = {...restored, response: display.response, sourceRows: display.segmentRows, analysisResultIds: display.resultIds,
          annotationResultIds: display.resultIds, geometryResultIds: display.geometryResultIds, colorGroups: cadColorGroups(display.segmentRows, copy.group, copy.blockedSegment)};
      } else if (restored.repeatable!==false && restored.draft.task === "candidates" && !restored.geometryResultIds.length
        && [...restored.sourceRows, ...restored.blocked].some(row => row.sourceTable === "spec_segments")) {
        const first = unwrapToolResponse(await runTool("agent.cad", {...parameters(restored.drawing), operation: "query_evidence", table: "spec_segments", previewFirst: false, limit: 200, offset: 0}));
        const display = await collectSegmentDisplay(restored.drawing, first);
        restored = {...restored, annotationResultIds: [...restored.annotationResultIds, ...display.resultIds], geometryResultIds: display.geometryResultIds,
          colorGroups: cadColorGroups([...restored.sourceRows.filter(row => row.sourceTable !== "spec_segments"), ...display.segmentRows], copy.group, copy.blockedSegment)};
      }
      if(restored.repeatable!==false)await retainRun(restored);
      setRuns(previous => [restored, ...previous.filter(item => item.id !== restored.id)]);
      await showRun(restored, nextDrawer);
  }

  async function openHistory(task: CadHistorySummary | string, nextDrawer: "price" | null = null) {
    const local=input.runs.find(item=>item.id===(typeof task==="string"?task:task.taskId));
    if(local){await perform(()=>showRun(local,nextDrawer));return;}
    await perform(()=>restoreHistory(task,nextDrawer));
  }

  async function openBackgroundResult(job:AnalysisJob){
    await perform(async()=>{
      const completed=await openTaskJob(job.jobId),source=cadRunFromBackgroundJob(completed,copy.group,copy.blockedSegment);
      setRuns(previous=>[source,...previous.filter(item=>item.id!==source.id)]);
      await showRun(source);
    });
  }
  return { ...historyPaging, updateRun, retainRun, refreshJobs, activeJobs, collectSegmentDisplay, showRun, restoreHistory, openHistory, openBackgroundResult };
}
