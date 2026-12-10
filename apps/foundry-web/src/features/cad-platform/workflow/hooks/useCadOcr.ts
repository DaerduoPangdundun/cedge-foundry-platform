import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {useEffect,useRef,useState} from "react";

import {record,records,unwrapToolResponse} from "../domain/value";
import {geoSourceKey} from "../domain/georeference";
import {OCR_TOOL,OCR_STATE_KEY,newOcrDraft,ocrOrigin,ocrRequest,ocrRegion,ocrContextKey,ocrDraftFromRegion,ocrBackgroundRequest,readOcrJob,readOcrResult,readOcrJobResult,readOcrReceipts,retainOcrReceipt,matchingOcrReceipt,addOcrManualNote,type OcrDraft,type OcrResult,type OcrJob,type OcrRow} from "../domain/ocr";
import {ocrMessages,type OcrLocale} from "../i18n/ocr";
import type {useCadWorkspaceState} from "./useCadWorkspaceState";
import type {useCadSettings} from "./useCadSettings";
import type {useCadHistory} from "./useCadHistory";
import type {useCadReview} from "./useCadReview";
import type {CadAnalysisRun} from "../domain/types";

type Input=Pick<ReturnType<typeof useCadWorkspaceState>,"run"|"activeRun"|"busy"|"bindings"|"locale"|"drawer"|"ocrReceipts"|"setBusy"|"setGeoMode"|"perform">&Pick<ReturnType<typeof useCadSettings>,"saveSettings">&Pick<ReturnType<typeof useCadHistory>,"updateRun">&Pick<ReturnType<typeof useCadReview>,"refreshReviewMeasurements">;
export function useCadOcr(input:Input){
  const {runTool,enqueueTask,listTaskJobs,openTaskJob,retryTaskJob,cancelTaskJob,openApplicationResult,downloadTable}=useCadNativeSdk();

  const {run,activeRun,busy,bindings,locale,drawer,ocrReceipts,setBusy,setGeoMode,perform,saveSettings,updateRun,refreshReviewMeasurements}=input;
  const ocrCopy=ocrMessages[locale as OcrLocale]??ocrMessages["en-US"],origin=ocrOrigin(run),originKey=origin?geoSourceKey(origin):"";
  const [ocrDraft,setDraft]=useState<OcrDraft>(newOcrDraft),[ocrResult,setResult]=useState<OcrResult|null>(null),[ocrStatus,setStatus]=useState(""),[ocrSaved,setSaved]=useState(false),
    [ocrShowBoxes,setShowBoxes]=useState(true),[ocrFocusId,setFocusId]=useState(""),[ocrPreviewNonce,setPreviewNonce]=useState(0),[ocrJobs,setJobs]=useState<OcrJob[]>([]),[ocrLoading,setLoading]=useState(false);
  const context=useRef(""),fetching=useRef(false),requested=useRef<{jobId:string;context:string}|null>(null);
  try{context.current=origin?ocrContextKey(origin,ocrDraft):"";}catch{context.current="";}
  const ocrValid=!!context.current,ocrReceipt=origin?matchingOcrReceipt(ocrReceipts,origin):null;
  const ocrCurrent=()=>{const selected=ocrOrigin(activeRun.current);return selected&&geoSourceKey(selected)===originKey?selected:null;};
  useEffect(()=>{setResult(null);setStatus("");setSaved(false);setFocusId("");setDraft(newOcrDraft());requested.current=null;},[originKey]);
  function editOcrDraft(next:OcrDraft){requested.current=null;setResult(null);setSaved(false);setStatus("");setFocusId("");setDraft(next);setGeoMode("drawing");setPreviewNonce(n=>n+1);}
  async function retain(result:OcrResult){
    setResult(result);setGeoMode("drawing");setStatus("");setFocusId("");setSaved(false);setPreviewNonce(n=>n+1);
    try{await saveSettings(OCR_STATE_KEY,value=>retainOcrReceipt(readOcrReceipts(value),{origin:result.origin,roi:result.roi,resultId:result.resultId,resultSha256:result.resultSha256,savedAt:new Date().toISOString()}));setSaved(true);}catch{/* Actual evidence remains available; failed persistence is explicitly shown. */}
  }
  async function reopen(result:OcrResult){const opened=record(await openApplicationResult({resultId:result.resultId,sha256:result.resultSha256}));
    if(opened.resultId!==result.resultId||opened.sha256!==result.resultSha256)throw new Error("OCR result seal changed.");return readOcrResult(opened,result.origin,result.roi);}
  async function runOcrNow(){const selected=ocrCurrent();if(busy||!selected||!bindings.current.tools.includes(OCR_TOOL))return;
    let request:ReturnType<typeof ocrRequest>;try{request=ocrRequest(selected,ocrDraft);}catch{setStatus("invalidRegion");return;}const ticket=context.current;
    setBusy(true);setLoading(true);setResult(null);setSaved(false);setStatus("");
    try{const response=unwrapToolResponse(await runTool(OCR_TOOL,request));if(context.current!==ticket||!ocrCurrent())throw new Error("OCR inputs changed.");
      if(response.result.ok===false){const status=String(response.result.status);setStatus(({requires_capacity:"requiresCapacity",unavailable:"unavailable",busy:"busy",access_changed:"accessChanged"} as Record<string,string>)[status]??"failed");return;}
      await retain(readOcrResult(response,selected,ocrRegion(selected,ocrDraft)));
    }catch{setStatus("failed");}finally{setBusy(false);setLoading(false);}
  }
  async function refreshOcrJobs(){if(fetching.current)return;fetching.current=true;
    try{const response=record(await listTaskJobs()),jobs=records(response.jobs).flatMap(item=>{const job=readOcrJob(item);return job?[job]:[];});setJobs(jobs);
      const waiting=requested.current,ready=waiting?jobs.find(job=>job.jobId===waiting.jobId):undefined;
      if(ready?.status==="completed"){requested.current=null;if(waiting!.context===context.current&&ocrCurrent()){
        const opened=await openTaskJob(ready.jobId);
        if(waiting!.context===context.current&&ocrCurrent())await retain(readOcrJobResult(opened,ready));
      }}
      else if(ready?.status==="failed"||ready?.status==="canceled"){requested.current=null;setStatus(ready.status);}
    }catch{setStatus("failed");}finally{fetching.current=false;}
  }
  async function runOcrBackground(){const selected=ocrCurrent();if(busy||!selected||!bindings.current.tools.includes(OCR_TOOL))return;
    let request:ReturnType<typeof ocrBackgroundRequest>;try{request=ocrBackgroundRequest(selected,ocrDraft,crypto.randomUUID(),`${ocrCopy.title} · ${run?.name??"PDF"}`.slice(0,120));}catch{setStatus("invalidRegion");return;}
    const ticket=context.current;setBusy(true);setStatus("");setResult(null);setSaved(false);
    try{const job=readOcrJob(record(await enqueueTask(request)).job);if(!job||geoSourceKey(job.origin)!==geoSourceKey(selected))throw new Error("OCR background binding changed.");
      setJobs(previous=>[job,...previous.filter(item=>item.jobId!==job.jobId)]);
      if(ticket===context.current&&ocrCurrent()){requested.current={jobId:job.jobId,context:ticket};setStatus("queued");}
    }catch{setStatus("failed");}finally{setBusy(false);}
  }
  useEffect(()=>{if(drawer==="ocr"&&bindings.current.tools.includes(OCR_TOOL))void refreshOcrJobs();},[drawer,originKey]);
  const ocrPageJobs=origin?ocrJobs.filter(job=>geoSourceKey(job.origin)===originKey).slice(0,8):[];
  useEffect(()=>{if(!ocrJobs.some(job=>job.status==="queued"||job.status==="running"))return;
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void refreshOcrJobs();},2000);return()=>window.clearInterval(timer);
  },[ocrJobs.some(job=>job.status==="queued"||job.status==="running")]);
  async function restoreOcr(){const selected=ocrCurrent(),receipt=selected?matchingOcrReceipt(ocrReceipts,selected):null;if(busy||!selected||!receipt)return;
    setBusy(true);setLoading(true);setResult(null);setStatus("");
    try{const opened=record(await openApplicationResult({resultId:receipt.resultId,sha256:receipt.resultSha256}));if(opened.resultId!==receipt.resultId||opened.sha256!==receipt.resultSha256||!ocrCurrent())throw new Error("Saved OCR reference changed.");
      const result=readOcrResult(opened,selected,receipt.roi);setDraft(ocrDraftFromRegion(selected,receipt.roi));setResult(result);setSaved(true);setGeoMode("drawing");setPreviewNonce(n=>n+1);
    }catch{setStatus("accessChanged");}finally{setBusy(false);setLoading(false);}
  }
  async function openOcrJob(job:OcrJob){if(busy||geoSourceKey(job.origin)!==originKey)return;setBusy(true);setLoading(true);setStatus("");
    try{const result=readOcrJobResult(await openTaskJob(job.jobId),job);if(!ocrCurrent())throw new Error("OCR page changed.");setDraft(ocrDraftFromRegion(job.origin,job.roi));await retain(result);
    }catch{setStatus("accessChanged");}finally{setBusy(false);setLoading(false);}
  }
  async function changeOcrJob(job:OcrJob,action:"retry"|"cancel"){if(busy||action==="cancel"&&job.status!=="queued"||action==="retry"&&job.status!=="failed")return;
    setBusy(true);try{await(action==="cancel"?cancelTaskJob(job.jobId):retryTaskJob(job.jobId));await refreshOcrJobs();}catch{setStatus("failed");}finally{setBusy(false);}
  }
  function focusOcrRow(row:OcrRow){if(!ocrResult||!ocrCurrent())return;setShowBoxes(true);setFocusId(row.rowId);setGeoMode("drawing");setPreviewNonce(n=>n+1);}
  function toggleOcrBoxes(next:boolean){setShowBoxes(next);if(!next)setFocusId("");setPreviewNonce(n=>n+1);}
  async function copyOcrNote(row:OcrRow){const result=ocrResult;if(busy||!result)return;
    await perform(async()=>{const verified=await reopen(result),current=activeRun.current,selected=ocrCurrent(),candidate=verified.rows.find(item=>item.rowId===row.rowId);
      if(!current||!selected||!candidate||!current.reviewDrawing||context.current!==ocrContextKey(selected,ocrDraft))throw new Error("OCR note source changed.");
      const updated={...current,reviewDrawing:addOcrManualNote(current.reviewDrawing,selected,candidate,ocrCopy.noteCategory,crypto.randomUUID())};activeRun.current=updated;updateRun(updated);await refreshReviewMeasurements(updated);setFocusId("");setPreviewNonce(n=>n+1);
    });
  }
  async function exportOcr(){const result=ocrResult;if(busy||!result)return;await perform(async()=>{const verified=await reopen(result);if(!ocrCurrent()||context.current!==ocrContextKey(result.origin,ocrDraft))throw new Error("OCR source changed.");
    await downloadTable({fileName:"text-evidence.xlsx",sheetName:ocrCopy.title.slice(0,31),headers:[ocrCopy.title,ocrCopy.confidence,ocrCopy.truncated,ocrCopy.sourceSha],rows:verified.rows.map(row=>[row.text,String(row.confidence),String(row.textTruncated),verified.origin.source.sourceSha256])});});}
  function ocrPreviewFor(item:CadAnalysisRun){const selected=ocrOrigin(item);if(!ocrResult||!selected||geoSourceKey(selected)!==geoSourceKey(ocrResult.origin)||context.current!==ocrContextKey(selected,ocrDraft))return undefined;
    return {resultId:ocrResult.resultId,expectedResultSha256:ocrResult.resultSha256,showBoxes:ocrShowBoxes,...(ocrShowBoxes&&ocrFocusId?{focusRowId:ocrFocusId}:{})};}
  return {ocrCopy,ocrOrigin:origin,ocrDraft,editOcrDraft,ocrResult,ocrStatus,ocrSaved,ocrLoading,ocrValid,ocrReceipt,ocrShowBoxes,toggleOcrBoxes,ocrFocusId,ocrPageJobs,
    runOcrNow,runOcrBackground,restoreOcr,refreshOcrJobs,openOcrJob,changeOcrJob,focusOcrRow,copyOcrNote,exportOcr,ocrPreviewFor,ocrPreviewNonce};
}
