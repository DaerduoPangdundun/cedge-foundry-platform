import {useCadNativeSdk} from "../../native/CadNativeProvider";
import { useEffect, useRef } from "react";
import type {useCadOcr} from "./useCadOcr";
import type {useCadPdfIndex} from "../pdf/hooks/useCadPdfIndex";

import { record, records, sourceHandle, text } from "../domain/value";
import { normalizeAppLocale } from "../i18n/messages";
import { cadApplicationFailure } from "../domain/errors";
import { previewId, sceneIndex } from "../domain/workspace";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadHistory } from './useCadHistory';
import type { useCadReview } from './useCadReview';
import type { useCadDrawings } from './useCadDrawings';
import type { useCadSettings } from './useCadSettings';
import type { useCadPreview } from './useCadPreview';
import type { useCadSelection } from './useCadSelection';

type Input = Pick<ReturnType<typeof useCadOcr>,"ocrPreviewNonce"> & Pick<ReturnType<typeof useCadPdfIndex>,"pdfPreviewNonce"|"pdfFocusId"|"pdfFocusNonce"> & Pick<ReturnType<typeof useCadWorkspaceState>, "drawer" | "pdfComparisonPrimary" | "pdfComparisonPreview" | "pdfComparisonNonce" | "geoMode" | "geoResult" | "geoPreviewNonce" | "activeRun" | "runSourceSha" | "setBusy" | "setLocale" | "bindings" | "setPlanningModels" | "setPlanningModel" | "configured" | "setError" | "generation" | "previewEpoch" | "locale" | "copy" | "dialogRef" | "taskOpen" | "documentDialogRef" | "documentOpen" | "shareDialogRef" | "shareOpen" | "setTaskPlan" | "setPlannedIds" | "setPlanningFailed" | "selectedDrawingId" | "draft" | "documentPage" | "documentRotation" | "planningModel" | "toolsDialogRef" | "toolsOpen" | "resultsDialogRef" | "resultsOpen" | "screen" | "run" | "setPreviewState" | "viewerRef" | "pendingResultFocus" | "perform" | "hiddenColorGroups" | "colorMode"> & Pick<ReturnType<typeof useCadHistory>, "updateRun" | "refreshJobs" | "activeJobs" | "refreshHistory"> & Pick<ReturnType<typeof useCadReview>, "refreshReviewMeasurements"> & Pick<ReturnType<typeof useCadDrawings>, "refresh"> & Pick<ReturnType<typeof useCadSettings>, "loadSettings"> & Pick<ReturnType<typeof useCadPreview>, "viewport" | "openDrawingPreview" | "previewRequest" | "locate"> & Pick<ReturnType<typeof useCadSelection>, "readEvidence"> & {previewSuspended?:boolean};

export function useCadLifecycle(input: Input) {
  const {previewMap,clearPreviewViewport,getContext,onCadReviewChange,updatePreviewViewport}=useCadNativeSdk();

  const { drawer,pdfComparisonPreview,pdfComparisonNonce,previewSuspended=false,pdfPreviewNonce,pdfFocusNonce,pdfFocusId,ocrPreviewNonce,geoMode,geoResult,geoPreviewNonce,activeRun, runSourceSha, updateRun, refreshReviewMeasurements, refreshJobs, activeJobs, setBusy, setLocale, bindings, setPlanningModels, setPlanningModel, configured, refresh, refreshHistory, loadSettings, setError, generation, previewEpoch, locale, copy, dialogRef, taskOpen, documentDialogRef, documentOpen, shareDialogRef, shareOpen, setTaskPlan, setPlannedIds, setPlanningFailed, selectedDrawingId, draft, documentPage, documentRotation, planningModel, toolsDialogRef, toolsOpen, resultsDialogRef, resultsOpen, screen, run, setPreviewState, viewerRef, viewport, openDrawingPreview, previewRequest, pendingResultFocus, perform, locate, hiddenColorGroups, colorMode, readEvidence } = input;
  const comparisonMode=drawer==="comparison";
  const displayedOcrNonce=useRef(ocrPreviewNonce),displayedComparisonNonce=useRef(pdfComparisonNonce),displayedComparison=useRef(pdfComparisonPreview);
  const displayedPdfNonce=useRef(pdfPreviewNonce),displayedPdfFocus=useRef(pdfFocusNonce);
  useEffect(() => onCadReviewChange((event: {taskId: string; resultId: string; document: Record<string, unknown>}) => {
    const current = activeRun.current;
    if (!current || event.taskId !== current.id || event.resultId !== current.inspection.resultId || event.document.sourceSha256 !== runSourceSha(current)) return;
    const updated = {...current, reviewDrawing: event.document}; activeRun.current = updated; updateRun(updated);
    void refreshReviewMeasurements(updated);
  }), []);

  useEffect(()=>{
    const visible=()=>{if(document.visibilityState==="visible")void refreshJobs();};document.addEventListener("visibilitychange",visible);
    const timer=activeJobs ? window.setInterval(()=>void refreshJobs(),2000) : undefined;
    return()=>{if(timer)window.clearInterval(timer);document.removeEventListener("visibilitychange",visible);};
  },[activeJobs]);

  useEffect(() => {
    let active = true; setBusy(true);
    (async () => {
      const context = record(await getContext()); if (!active) return;
      setLocale(normalizeAppLocale(context.locale));
      const binding=record(context.bindings);bindings.current={resourceIds:Array.isArray(binding.resourceIds)?binding.resourceIds.filter((v):v is string=>typeof v==="string"):[],tools:Array.isArray(binding.tools)?binding.tools.filter((v):v is string=>typeof v==="string"):[]};
      const modelIds=record(context.publicConfiguration).planningModelIds,models=Array.isArray(modelIds)?modelIds.filter((id):id is string=>typeof id==="string"&&!!id.trim()&&id.length<=200).slice(0,8):[];setPlanningModels(models);setPlanningModel(models[0]??"");
      configured.current = records(record(context.publicConfiguration).drawings).flatMap(row => {
        const id = text(row.id), name = text(row.name); return id && name ? [{id, name, sourceScope: "project" as const}] : [];
      });
      await refresh();
      if (active) {await loadSettings();}
    })().catch(error => {if (active) setError(cadApplicationFailure(error));}).finally(() => {if (active) setBusy(false);});
    return () => {active = false; generation.current += 1; previewEpoch.current += 1; void clearPreviewViewport({id: previewId}).catch(() => {});};
  }, []);


  useEffect(() => {
    const dialog = dialogRef.current;
    if (taskOpen && dialog && !dialog.open) dialog.showModal();
    else if (!taskOpen && dialog?.open) dialog.close();
  }, [taskOpen]);

  useEffect(()=>{const dialog=documentDialogRef.current;if(documentOpen&&dialog&&!dialog.open)dialog.showModal();else if(!documentOpen&&dialog?.open)dialog.close();},[documentOpen]);

  useEffect(()=>{const dialog=shareDialogRef.current;if(shareOpen&&dialog&&!dialog.open)dialog.showModal();else if(!shareOpen&&dialog?.open)dialog.close();},[shareOpen]);

  useEffect(()=>{setTaskPlan(null);setPlannedIds([]);setPlanningFailed(false);},[taskOpen,documentOpen,selectedDrawingId,draft.task,draft.scope,draft.layer,draft.textFilter,draft.reviewNote,draft.outputName,documentPage,documentRotation,planningModel,locale]);

  useEffect(() => {
    const dialog = toolsDialogRef.current;
    if (toolsOpen && dialog && !dialog.open) dialog.showModal();
    else if (!toolsOpen && dialog?.open) dialog.close();
  }, [toolsOpen]);

  useEffect(() => {
    const dialog = resultsDialogRef.current;
    if (resultsOpen && screen === "workspace" && !taskOpen && dialog && !dialog.open) dialog.showModal();
    else if ((!resultsOpen || screen !== "workspace" || taskOpen) && dialog?.open) dialog.close();
  }, [resultsOpen, screen, taskOpen]);

  useEffect(() => {
    const inspected = run?.inspection, index = inspected ? sceneIndex(inspected) : -1;
    if (previewSuspended || screen !== "workspace" || taskOpen || documentOpen || shareOpen || resultsOpen || !inspected || index < 0 && (!run?.sourceFragments || !run.colorGroups.length)) {
      if (!previewSuspended && screen === "workspace" && !taskOpen && !resultsOpen) setPreviewState("failed");
      return;
    }
    const slot = viewerRef.current; if (!slot) return;
    const epoch = ++previewEpoch.current; let frame = 0, pending = false, dirty = false, last = "", active = true;
    setPreviewState("opening");
    function sync() {
      if (!active) return;
      if (pending) {dirty = true; return;}
      const rect = viewport(), key = JSON.stringify(rect); if (key === last || !rect) return;
      last = key; pending = true;
      void updatePreviewViewport({id: previewId, rect}).catch(() => {}).finally(() => {
        pending = false; if (active && dirty) {dirty = false; schedule();}
      });
    }
    function schedule() {if (active && !frame) frame = requestAnimationFrame(() => {frame = 0; sync();});}
    const rect = viewport();
    if (rect && run) void (geoMode==="map"&&geoResult?previewMap({resultId:geoResult.resultId,expectedResultSha256:geoResult.resultSha256,viewport:{id:previewId,...rect}}):openDrawingPreview(run,previewRequest(run, rect)))
      .then(() => {if (previewEpoch.current === epoch) {
        setPreviewState("ready"); schedule();
        if(run&&geoMode==="drawing")void refreshReviewMeasurements(run);
        const pendingFocus = pendingResultFocus.current; pendingResultFocus.current = null;
        if (geoMode==="drawing"&&pendingFocus?.runId === run?.id) {
          const handles = pendingFocus.handle ? [pendingFocus.handle] : pendingFocus.candidate?.handles.map(sourceHandle).filter((h): h is string => Boolean(h)) ?? [];
          const ids = pendingFocus.candidate?.segmentIds?.length ? pendingFocus.candidate.segmentIds : pendingFocus.candidate ? [pendingFocus.candidate.id] : [];
          if(pendingFocus.candidate?.reviewMarkId)void perform(()=>locate([],[],false,hiddenColorGroups,colorMode,pendingFocus.candidate?.reviewMarkId));
          else if (handles.length || ids.length) void perform(() => locate(handles, ids));
          else if (pendingFocus.candidate?.primitiveQuery) void perform(() => readEvidence(false, pendingFocus.candidate, true));
        }
      }})
      .catch(() => {if (previewEpoch.current === epoch) setPreviewState("failed");});
    const observer = new ResizeObserver(schedule); observer.observe(slot);
    window.addEventListener("resize", schedule); window.addEventListener("scroll", schedule, true);
    return () => {
      active = false; previewEpoch.current += 1; observer.disconnect(); window.removeEventListener("resize", schedule); window.removeEventListener("scroll", schedule, true);
      if (frame) cancelAnimationFrame(frame); void clearPreviewViewport({id: previewId}).catch(() => {});
    };
  }, [screen, run?.id, taskOpen, documentOpen,shareOpen,resultsOpen,geoMode,geoResult?.resultId,geoResult?.resultSha256,geoPreviewNonce,previewSuspended,comparisonMode]);

  // Evidence changes update the existing canvas without clearing its viewport or manual camera.
  useEffect(()=>{
    const previousComparison=displayedComparison.current;
    const sourceChanged=!!previousComparison&&previousComparison.sourceKey!==input.pdfComparisonPrimary?.sourceKey;
    const comparisonChanged=(displayedComparisonNonce.current!==pdfComparisonNonce&&!!(previousComparison||pdfComparisonPreview))||sourceChanged;
    const changed=displayedOcrNonce.current!==ocrPreviewNonce||displayedPdfNonce.current!==pdfPreviewNonce||comparisonChanged;
    const focusChanged=!!pdfFocusId&&displayedPdfFocus.current!==pdfFocusNonce;
    displayedComparison.current=pdfComparisonPreview;displayedComparisonNonce.current=pdfComparisonNonce;displayedOcrNonce.current=ocrPreviewNonce;displayedPdfNonce.current=pdfPreviewNonce;displayedPdfFocus.current=pdfFocusNonce;
    if(previewSuspended||!changed||screen!=="workspace"||taskOpen||documentOpen||shareOpen||resultsOpen||geoMode!=="drawing"||!run||run.inspection.result.kind!=="drawing_document")return;
    // A changed source/page must never restore the old task presentation. A new
    // run is already owned by the ordinary lifecycle above; do not abort it.
    if(sourceChanged&&!pdfComparisonPreview){if(previousComparison?.runId===run.id)void clearPreviewViewport({id:previewId}).catch(()=>{});return;}
    const rect=viewport(),epoch=previewEpoch.current;if(!rect)return;let active=true;
    setPreviewState("opening");
    void openDrawingPreview(run,previewRequest(run,rect,[],[],comparisonChanged||!focusChanged,undefined,undefined,comparisonChanged&&!pdfComparisonPreview),comparisonChanged&&!pdfComparisonPreview)
      .then(()=>{if(active&&previewEpoch.current===epoch)setPreviewState("ready");})
      .catch(()=>{if(active&&previewEpoch.current===epoch)setPreviewState("failed");});
    return()=>{active=false;};
  },[pdfComparisonNonce,input.pdfComparisonPrimary?.sourceKey,ocrPreviewNonce,pdfPreviewNonce,pdfFocusNonce,pdfFocusId,screen,run?.id,taskOpen,documentOpen,shareOpen,resultsOpen,geoMode,previewSuspended,comparisonMode]);

}
