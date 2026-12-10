import {useCadNativeSdk} from "../../../native/CadNativeProvider";
import {useEffect,useRef,useState} from "react";


import {record,records} from "../../domain/value";
import {geoSourceKey} from "../../domain/georeference";
import {newOcrDraft} from "../../domain/ocr";
import {PDF_NATIVE_TOOL,pdfNativeOrigin,pdfSource,pdfSourceKey,newPdfFilterDraft,pdfIndexBackgroundRequest,readPdfNativeJob,pdfNativeJobRetryState,pdfNativeJobsForSource,pdfNativeJobResult,pdfIndexManifestReference,readPdfNativeIndex,pdfNativeQueryRequest,readPdfNativeQuery,pdfNativePreview,pdfNativeFallback,readPdfNativePathCapability,readPdfNativePathPreview,pdfNativePathSupported,readPdfNativeIndexReuseCapability,pdfNativeIndexCatalogRequest,readPdfNativeIndexCatalog,readReusedPdfNativeIndex,type PdfNativeIndexCatalog,type PdfNativeIndexChoice,type PdfNativeIndexReuseCapability,type PdfNativePathCapability,type PdfNativePathSummary,type PdfFilterDraft,type PdfNativeIndex,type PdfNativeQuery,type PdfNativeJob,type PdfNativeRow,type PdfNativeOrigin} from "../domain/pdfIndex";
import {pdfIndexMessages,type PdfIndexCopy} from "../../i18n/pdfIndex";
import type {useCadWorkspaceState} from "../../hooks/useCadWorkspaceState";
import type {useCadOcr} from "../../hooks/useCadOcr";
import type {CadAnalysisRun} from "../../domain/types";

type Input=Pick<ReturnType<typeof useCadWorkspaceState>,"run"|"activeRun"|"busy"|"bindings"|"locale"|"drawer"|"screen"|"setBusy"|"setGeoMode"|"setDrawer"|"setPreviewExpanded">&Pick<ReturnType<typeof useCadOcr>,"editOcrDraft">;
type Page={query:PdfNativeQuery;draft:PdfFilterDraft;search:boolean;number:number;browsed:number};
type PreviewSummary={displayedRecordCount:number;loadedPageComplete:boolean;queryWindowComplete:boolean;focusUnavailableIds:string[];unsupportedRendering:string[]};
const MAX_CACHED_PAGES=8;
type PathStatus=""|"checking"|"pending"|"complete"|"unavailable"|"failed"|"unsupported"|"canceled";
type PathFlight={id:number;key:string;authority:string;phase:"checking"|"queued"|"flight";seedId:string;valid:boolean};

/** The host reauthorizes every sealed result before displaying it in the existing drawing viewer. */
export function useCadPdfIndex(input:Input){
  const sdk=useCadNativeSdk();
  const {runTool,enqueueTask,listTaskJobs,openTaskJob,retryTaskJob,cancelTaskJob,openApplicationResult,readBinary,getContext}=sdk;

  const {run,activeRun,busy,bindings,locale,drawer,screen,setBusy,setGeoMode,setDrawer,setPreviewExpanded,editOcrDraft}=input;
  const pdfCopy=pdfIndexMessages[locale]??pdfIndexMessages["en-US"]!,origin=pdfNativeOrigin(run),originKey=origin?geoSourceKey(origin):"",sourceKey=origin?pdfSourceKey(pdfSource(origin)):"";
  const [pdfDraft,setDraft]=useState<PdfFilterDraft>(()=>newPdfFilterDraft(origin)),[storedIndex,setIndex]=useState<PdfNativeIndex|null>(null),[pages,setPages]=useState<Page[]>([]),[pageNumber,setPageNumber]=useState(0),
    [pdfStatus,setStatus]=useState<keyof PdfIndexCopy|"">(""),[pdfLoading,setLoading]=useState(false),[pdfJobs,setJobs]=useState<PdfNativeJob[]>([]),[pdfShowNative,setShowNative]=useState(true),
    [pdfFocusId,setFocusId]=useState(""),[pdfFocusNonce,setFocusNonce]=useState(0),[pdfPreviewNonce,setPreviewNonce]=useState(0),[summary,setSummary]=useState<PreviewSummary|null>(null);
  const [pathCapability,setPathCapability]=useState<PdfNativePathCapability|null>(null),[pathGateChecked,setPathGateChecked]=useState(false),[pdfPathStatus,setPathStatus]=useState<PathStatus>(""),[pdfPathSummary,setPathSummary]=useState<PdfNativePathSummary|null>(null),[pdfPathBusy,setPathBusy]=useState(false);
  const pathFlight=useRef<PathFlight|null>(null),pathSerial=useRef(0),pathMounted=useRef(true),pathLive=useRef({key:"",authority:""});
  const [reuseCapability,setReuseCapability]=useState<PdfNativeIndexReuseCapability|null>(null),[reuseGateChecked,setReuseGateChecked]=useState(false),[reusePages,setReusePages]=useState<PdfNativeIndexCatalog[]>([]),[reusePage,setReusePage]=useState(0),[reuseChoice,setReuseChoice]=useState(""),[pdfReuseStatus,setReuseStatus]=useState<""|"loading"|"ready"|"using"|"used"|"failed"|"changed"|"unsupported"|"canceled"|"incomplete"|"unqualified">(""),[pdfReuseBusy,setReuseBusy]=useState(false);
  const reuseFlight=useRef<{ticket:{epoch:number;context:string};canceled:boolean;key:string}|null>(null),reuseLive=useRef({key:"",capability:""});
  const context=useRef(originKey),storedContext=useRef(originKey),operation=useRef(0),locked=useRef(false),fetching=useRef(false),mounted=useRef(true),requested=useRef<{jobId:string;context:string}|null>(null);
  context.current=originKey;
  const pdfIndex=storedContext.current===originKey?storedIndex:null,currentPage=storedContext.current===originKey?pages.find(page=>page.number===pageNumber):undefined,pdfQuery=currentPage?.query??null;
  const currentOrigin=()=>{const selected=pdfNativeOrigin(activeRun.current);return selected&&geoSourceKey(selected)===originKey?selected:null;};
  const current=useRef({origin,originKey,busy,drawer,screen,jobs:pdfJobs});current.current={origin,originKey,busy,drawer,screen,jobs:pdfJobs};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current+=1;};},[]);
  useEffect(()=>{storedContext.current=originKey;operation.current+=1;requested.current=null;setIndex(null);setPages([]);setPageNumber(0);setStatus("");setSummary(null);setFocusId("");setShowNative(true);setDraft(newPdfFilterDraft(origin));setPreviewNonce(n=>n+1);},[originKey]);
  function start(){if(busy||locked.current)return null;locked.current=true;setBusy(true);setLoading(true);setStatus("");return {epoch:++operation.current,context:originKey};}
  function valid(ticket:{epoch:number;context:string}){return mounted.current&&operation.current===ticket.epoch&&context.current===ticket.context&&!!currentOrigin();}
  function finish(){locked.current=false;if(mounted.current){setBusy(false);setLoading(false);}}
  function editPdfDraft(next:PdfFilterDraft){invalidatePath();setDraft(next);setStatus("");}
  function retainQuery(query:PdfNativeQuery,draft:PdfFilterDraft,search:boolean,number:number,browsed:number,append=false){
    invalidatePath();const page={query,draft:{...draft},search,number,browsed};
    setPages(previous=>append?[...previous.filter(item=>item.number<number),page].slice(-MAX_CACHED_PAGES):[page]);setPageNumber(number);setFocusId("");setSummary(null);setShowNative(true);setGeoMode("drawing");setPreviewNonce(n=>n+1);setStatus("ready");
  }
  async function query(index:PdfNativeIndex,selected:PdfNativeOrigin,draft:PdfFilterDraft,search:boolean,cursor?:string){
    const request=pdfNativeQueryRequest(index,selected,draft,search,cursor);return readPdfNativeQuery(await runTool(PDF_NATIVE_TOOL,request),index,selected,request);
  }
  async function loadJob(job:PdfNativeJob){
    const selected=currentOrigin();if(!selected||pdfSourceKey(job.source)!==sourceKey)return;
    const ticket=start();if(!ticket)return;
    try{
      const result=pdfNativeJobResult(await openTaskJob(job.jobId),job);if(!valid(ticket))return;
      const ref=pdfIndexManifestReference(result,selected),bytes=await readBinary({resultId:ref.response.resultId,artifactIndex:ref.artifactIndex});if(!valid(ticket))return;
      if(!(bytes instanceof Uint8Array))throw new Error("Native index payload unavailable.");
      const index=await readPdfNativeIndex(result,bytes,selected);if(!valid(ticket))return;
      // An index can remain available even if the first bounded query needs a retry.
      storedContext.current=ticket.context;setIndex(index);setPages([]);setPageNumber(0);setFocusId("");setSummary(null);setDraft(newPdfFilterDraft(selected));setPreviewNonce(n=>n+1);
      // A reading task adopted this exact index; an older catalog choice is only history.
      setReuseChoice("");setReuseStatus("");
      const draft=newPdfFilterDraft(selected),resultPage=await query(index,selected,draft,false);if(valid(ticket))retainQuery(resultPage,draft,false,1,resultPage.rows.length);
    }catch{if(valid(ticket))setStatus("failed");}finally{finish();}
  }
  const loadLatest=useRef(loadJob);loadLatest.current=loadJob;
  async function refreshPdfJobs(){
    if(fetching.current)return;fetching.current=true;
    try{
      const response=record(await listTaskJobs()),jobs=records(response.jobs).flatMap(value=>{const job=readPdfNativeJob(value);return job?[job]:[];});if(!mounted.current)return;setJobs(jobs);
      const waiting=requested.current,ready=waiting?jobs.find(job=>job.jobId===waiting.jobId):undefined;
      if(ready?.status==="completed"&&waiting&&waiting.context===current.current.originKey&&!current.current.busy&&!locked.current&&current.current.screen==="workspace"){
        requested.current=null;await loadLatest.current(ready);
      }else if(ready?.status==="failed"||ready?.status==="canceled"){
        // The current task card owns its terminal reason; retain generic errors for other operations.
        requested.current=null;if(waiting?.context===current.current.originKey)setStatus("");
      }else if(ready&&waiting?.context===current.current.originKey)setStatus(ready.status==="running"?ready.cancellationRequestedAt?"canceling":"running":"queued");
    }catch{if(mounted.current)setStatus("failed");}finally{fetching.current=false;}
  }
  const refreshLatest=useRef(refreshPdfJobs);refreshLatest.current=refreshPdfJobs;
  useEffect(()=>{if(drawer==="pdf"&&originKey&&bindings.current.tools.includes(PDF_NATIVE_TOOL))void refreshLatest.current();},[drawer,originKey]);
  const pending=pdfJobs.some(job=>job.status==="queued"||job.status==="running");
  useEffect(()=>{
    const visible=()=>{if(document.visibilityState==="visible"&&(pending||current.current.drawer==="pdf"))void refreshLatest.current();};
    document.addEventListener("visibilitychange",visible);window.addEventListener("focus",visible);
    const timer=pending?window.setInterval(visible,2000):undefined;
    return()=>{if(timer)window.clearInterval(timer);document.removeEventListener("visibilitychange",visible);window.removeEventListener("focus",visible);};
  },[pending]);
  const pdfPageJobs=pdfNativeJobsForSource(pdfJobs,sourceKey),pdfCurrentJob=pdfPageJobs[0]??null,pdfHistoryJobs=pdfPageJobs.slice(1),pdfPending=pdfPageJobs.some(job=>job.status==="queued"||job.status==="running");
  async function buildPdfIndex(){
    const selected=currentOrigin();if(!selected||pdfPending||!bindings.current.tools.includes(PDF_NATIVE_TOOL))return;
    const ticket=start();if(!ticket)return;
    try{
      const request=pdfIndexBackgroundRequest(selected,crypto.randomUUID(),`${pdfCopy.taskTitle} · ${run?.name??"PDF"}`.slice(0,120)),job=readPdfNativeJob(record(await enqueueTask(request)).job);
      if(!job||pdfSourceKey(job.source)!==pdfSourceKey(pdfSource(selected)))throw new Error("Native index task source changed.");
      if(mounted.current)setJobs(previous=>[job,...previous.filter(item=>item.jobId!==job.jobId)]);
      if(valid(ticket)){requested.current={jobId:job.jobId,context:ticket.context};setStatus("queued");}
    }catch{if(valid(ticket))setStatus("failed");}finally{finish();}
  }
  async function changePdfJob(job:PdfNativeJob,action:"retry"|"cancel"){
    const latest=current.current.jobs.find(item=>item.jobId===job.jobId),pendingForSource=current.current.jobs.some(item=>pdfSourceKey(item.source)===sourceKey&&(item.status==="queued"||item.status==="running"));
    if(!currentOrigin()||!latest||pdfSourceKey(job.source)!==sourceKey||pdfSourceKey(latest.source)!==sourceKey||action==="cancel"&&(!["queued","running"].includes(latest.status)||!!latest.cancellationRequestedAt)||action==="retry"&&(pdfNativeJobRetryState(latest)!=="ready"||pendingForSource))return;
    const ticket=start();if(!ticket)return;
    try{await(action==="cancel"?cancelTaskJob(job.jobId):retryTaskJob(job.jobId));if(valid(ticket))requested.current={jobId:job.jobId,context:ticket.context};await refreshPdfJobs();}
    catch{if(valid(ticket))setStatus("failed");}finally{finish();}
  }
  async function applyPdfQuery(search=false,next=false){
    const selected=currentOrigin(),index=pdfIndex,page=currentPage;if(!selected||!index||next&&!page?.query.nextCursor)return;
    const draft=next?page!.draft:pdfDraft,isSearch=next?page!.search:search;
    try{pdfNativeQueryRequest(index,selected,draft,isSearch,next?page!.query.nextCursor??undefined:undefined);}catch{setStatus(isSearch&&!draft.text.trim()?"emptyKeyword":"invalidRegion");return;}
    const ticket=start();if(!ticket)return;setStatus("querying");
    try{
      const result=await query(index,selected,draft,isSearch,next?page!.query.nextCursor??undefined:undefined);
      if(valid(ticket))retainQuery(result,draft,isSearch,next?page!.number+1:1,(next?page!.browsed:0)+result.rows.length,next);
    }catch{if(valid(ticket))setStatus("queryFailed");}finally{finish();}
  }
  async function previousPdfPage(){
    const selected=currentOrigin(),index=pdfIndex,page=pages.find(page=>page.number===pageNumber-1);if(!selected||!index||!page)return;
    const ticket=start();if(!ticket)return;
    try{
      // Previously seen pages still require current permission and source/seal checks.
      const result=readPdfNativeQuery(await openApplicationResult({resultId:page.query.resultId,sha256:page.query.sha256}),index,selected,page.query.request);
      if(valid(ticket)){invalidatePath();setPages(previous=>previous.map(item=>item.number===page.number?{...page,query:result}:item));setPageNumber(page.number);setFocusId("");setSummary(null);setDraft({...page.draft});setGeoMode("drawing");setPreviewNonce(n=>n+1);setStatus("ready");}
    }catch{if(valid(ticket))setStatus("queryFailed");}finally{finish();}
  }
  function focusPdfRow(row:PdfNativeRow){if(busy||!currentOrigin()||!pdfQuery?.rows.some(item=>item.id===row.id))return;invalidatePath();setFocusId(row.id);setFocusNonce(n=>n+1);setShowNative(true);setGeoMode("drawing");setPreviewNonce(n=>n+1);}
  function togglePdfNative(shown:boolean){invalidatePath();setShowNative(shown);if(!shown)setFocusId("");setSummary(null);setPreviewNonce(n=>n+1);}
  function usePdfReviewRegion(){
    const selected=currentOrigin(),document=activeRun.current?.reviewDrawing,currentReview=record(document?.current);
    try{if(!selected||document?.sourceSha256!==selected.source.sourceSha256||geoSourceKey({...selected,source:{sourceSha256:selected.source.sourceSha256,coordinateFrame:document.coordinateFrame as PdfNativeOrigin["source"]["coordinateFrame"]}})!==geoSourceKey(selected))throw new Error("Review frame changed.");}catch{setStatus("invalidRegion");return;}
    const area=[...records(currentReview.marks)].reverse().find(mark=>mark.kind==="area"&&Array.isArray(mark.points)&&mark.points.length>=3),points=area?.points as unknown[][]|undefined;
    if(!points||points.some(point=>!Array.isArray(point)||point.length!==2||point.some(value=>typeof value!=="number"||!Number.isFinite(value)))){setStatus("invalidRegion");return;}
    const xs=points.map(p=>Number(p[0])),ys=points.map(p=>Number(p[1])),draft={...pdfDraft,useBounds:true,left:String(Math.min(...xs)),bottom:String(Math.min(...ys)),right:String(Math.max(...xs)),top:String(Math.max(...ys))};
    try{pdfNativeQueryRequest(pdfIndex!,selected,draft);}catch{setStatus("invalidRegion");return;}invalidatePath();setDraft(draft);setStatus("");
  }
  function pdfPreviewFor(item:CadAnalysisRun){return pdfNativePreview(pdfIndex,pdfQuery,pdfNativeOrigin(item),pdfFocusId,pdfShowNative);}
  function acceptPdfPreviewSummary(item:CadAnalysisRun,value:unknown){
    const selected=pdfNativeOrigin(item),response=record(value),native=record(response.nativeSummary);
    if(!selected||geoSourceKey(selected)!==context.current||!pdfIndex||!pdfQuery||native.indexResultId!==pdfIndex.resultId||native.queryResultId!==pdfQuery.resultId||response.opened!==true)return;
    if(native.pathReview===undefined&&!pathFlight.current&&pdfPathStatus)invalidatePath();
    setSummary({displayedRecordCount:Number(native.displayedRecordCount)||0,loadedPageComplete:native.loadedPageComplete===true,queryWindowComplete:native.queryWindowComplete===true,
      focusUnavailableIds:Array.isArray(native.focusUnavailableIds)?native.focusUnavailableIds.filter((id):id is string=>typeof id==="string"):[],unsupportedRendering:Array.isArray(native.unsupportedRendering)?native.unsupportedRendering.filter((id):id is string=>typeof id==="string"):[]});
  }
  const pdfFallback=pdfNativeFallback(pdfIndex,pdfQuery,pdfFocusId),pdfFallbackAllowed=["outlined","scanned","mixedRegion","unmapped"].includes(pdfFallback);
  function openPdfTextRecognition(){
    if(busy||!currentOrigin()||!pdfFallbackAllowed||!bindings.current.tools.includes("agent.ocr_drawing_page"))return;
    const unmapped=pdfFallback==="unmapped"?pdfQuery?.rows.find(row=>row.id===pdfFocusId&&row.kind==="text"&&/[\u0000\uFFFD]/u.test(row.text??"")):undefined;
    const bounds=unmapped?.bounds??pdfQuery?.filters.bounds as number[]|undefined,draft=newOcrDraft();
    editOcrDraft(bounds?{...draft,useRoi:true,left:String(bounds[0]),bottom:String(bounds[1]),right:String(bounds[2]),top:String(bounds[3])}:draft);
    setPreviewExpanded(false);setDrawer("ocr");
  }
  let pdfDraftChanged=false;try{pdfDraftChanged=!!pdfIndex&&!!origin&&!!pdfQuery&&JSON.stringify(pdfNativeQueryRequest(pdfIndex,origin,pdfDraft,currentPage?.search))!==JSON.stringify({...pdfQuery.request,cursor:undefined});}catch{pdfDraftChanged=!!pdfQuery;}
  const pathKey=JSON.stringify([originKey,pdfIndex?.resultId,pdfIndex?.sha256,pdfIndex?.manifestSha256,pdfIndex?.frame,pdfQuery?.resultId,pdfQuery?.sha256,pdfFocusId,pdfShowNative,pdfDraft]);
  pathLive.current={key:pathKey,authority:pathCapability?.key??""};
  function invalidatePath(status:PathStatus=""){const flight=pathFlight.current;if(flight){flight.valid=false;if(flight.phase==="queued"){pathFlight.current=null;setPathBusy(false);}}setPathStatus(status);setPathSummary(null);}
  useEffect(()=>{pathMounted.current=true;return()=>{pathMounted.current=false;if(pathFlight.current)pathFlight.current.valid=false;};},[]);
  useEffect(()=>{invalidatePath();},[pathKey,pathCapability?.key]);
  useEffect(()=>{let active=true;setPathGateChecked(false);void Promise.resolve().then(()=>getContext()).then(value=>{if(active&&pathMounted.current){setPathCapability(readPdfNativePathCapability(value));setPathGateChecked(true);}}).catch(()=>{if(active&&pathMounted.current){setPathCapability(null);setPathGateChecked(true);}});return()=>{active=false;};},[originKey]);
  function pathValid(flight:PathFlight){return pathMounted.current&&pathFlight.current===flight&&flight.valid&&pathLive.current.key===flight.key&&pathLive.current.authority===flight.authority&&!!currentOrigin();}
  function finishPdfPathPreview(ticket:number){if(pathFlight.current?.id!==ticket)return;pathFlight.current=null;if(pathMounted.current)setPathBusy(false);}
  async function reviewPdfPath(){
    const selected=pdfQuery?.rows.find(row=>row.id===pdfFocusId),authority=pathCapability;
    if(busy||locked.current||pathFlight.current||!currentOrigin()||!pdfIndex||!pdfQuery||!pdfShowNative||pdfDraftChanged||selected?.kind!=="vector"||!pdfNativePathSupported(pdfIndex)||!authority)return;
    const flight:PathFlight={id:++pathSerial.current,key:pathKey,authority:authority.key,phase:"checking",seedId:selected.id,valid:true};pathFlight.current=flight;setPathBusy(true);setPathSummary(null);setPathStatus("checking");let queued=false;
    try{
      const fresh=readPdfNativePathCapability(await getContext());if(!pathValid(flight))return;
      if(fresh?.key!==authority.key){setPathCapability(fresh);setPathGateChecked(true);invalidatePath("unsupported");return;}
      flight.phase="queued";queued=true;setPathStatus("pending");setGeoMode("drawing");setPreviewNonce(n=>n+1);
    }catch{if(pathValid(flight))setPathStatus("failed");}finally{if(!queued)finishPdfPathPreview(flight.id);}
  }
  /** A user request is claimed once. Ordinary reopen/resize never silently repeats the bounded query. */
  function takePdfPathPreview(item:CadAnalysisRun){const flight=pathFlight.current,selected=pdfNativeOrigin(item);if(!flight||!pathValid(flight)||!selected||geoSourceKey(selected)!==originKey)return null;if(flight.phase==="flight")return {pending:true as const};if(flight.phase!=="queued")return null;const native=pdfNativePreview(pdfIndex,pdfQuery,selected,flight.seedId,true);if(!native)return null;flight.phase="flight";return {pending:false as const,ticket:flight.id,nativeIndex:{...native,pathReview:{seedRecordId:flight.seedId}}};}
  function acceptPdfPathPreview(item:CadAnalysisRun,value:unknown,ticket:number){const flight=pathFlight.current;if(!flight||flight.id!==ticket||!pathValid(flight)||!pdfIndex||!pdfQuery)return;const selected=pdfNativeOrigin(item);if(!selected||geoSourceKey(selected)!==originKey)return;
    if(record(record(value).nativeSummary).pathReview===undefined){setPathSummary(null);setPathStatus("unsupported");return;}
    try{const outcome=readPdfNativePathPreview(value,pdfIndex,pdfQuery,selected,flight.seedId);setPathSummary(outcome);setPathStatus(outcome.status);}catch{setPathSummary(null);setPathStatus("failed");}}
  function failPdfPathPreview(ticket:number){const flight=pathFlight.current;if(flight?.id===ticket&&pathValid(flight)){setPathSummary(null);setPathStatus("failed");}}
  function cancelPdfPathReview(){if(!pathFlight.current&&!pdfPathStatus)return;invalidatePath("canceled");setPreviewNonce(n=>n+1);}
  const pdfPathSupported=pdfNativePathSupported(pdfIndex),pdfPathReady=!!pathCapability&&pathGateChecked&&pdfPathSupported&&!pdfDraftChanged&&pdfShowNative&&pdfQuery?.rows.some(row=>row.id===pdfFocusId&&row.kind==="vector")===true;
  const reuseKey=JSON.stringify([originKey,pdfIndex?.resultId,pdfIndex?.sha256,pdfQuery?.resultId,pdfDraft,pdfFocusId]);reuseLive.current={key:reuseKey,capability:reuseCapability?.key??""};
  useEffect(()=>{let active=true;setReuseGateChecked(false);setReusePages([]);setReusePage(0);setReuseChoice("");setReuseStatus("");if(reuseFlight.current)reuseFlight.current.canceled=true;
    void Promise.resolve().then(()=>getContext()).then(value=>{if(active&&mounted.current){setReuseCapability(readPdfNativeIndexReuseCapability(value));setReuseGateChecked(true);}}).catch(()=>{if(active&&mounted.current){setReuseCapability(null);setReuseGateChecked(true);}});return()=>{active=false;};},[originKey]);
  useEffect(()=>{setReusePages([]);setReusePage(0);setReuseChoice("");setReuseStatus(previous=>previous==="changed"||previous==="unsupported"?previous:"");if(reuseFlight.current)reuseFlight.current.canceled=true;},[reuseCapability?.key]);
  useEffect(()=>{const flight=reuseFlight.current;if(flight&&flight.key!==reuseKey){flight.canceled=true;if(flight.ticket.context===originKey)setReuseStatus("canceled");}},[reuseKey]);
  function beginReuse(status:"loading"|"using"){if(busy||locked.current||reuseFlight.current||pdfPathBusy||!currentOrigin())return null;locked.current=true;setBusy(true);setReuseBusy(true);setReuseStatus(status);const flight={ticket:{epoch:++operation.current,context:originKey},canceled:false,key:reuseKey};reuseFlight.current=flight;return flight;}
  function reuseValid(flight:NonNullable<typeof reuseFlight.current>){return reuseFlight.current===flight&&!flight.canceled&&valid(flight.ticket)&&reuseLive.current.key===flight.key;}
  function finishReuse(flight:NonNullable<typeof reuseFlight.current>){if(reuseFlight.current!==flight)return;reuseFlight.current=null;locked.current=false;if(mounted.current){setReuseBusy(false);setBusy(false);}}
  async function freshReuseAuthority(flight:NonNullable<typeof reuseFlight.current>){const next=readPdfNativeIndexReuseCapability(await getContext());if(!reuseValid(flight))return null;setReuseGateChecked(true);if(!next||next.key!==reuseLive.current.capability){setReuseCapability(next);setReuseStatus(next?"changed":"unsupported");return null;}return next;}
  async function discoverPdfIndices(next=false){const selected=currentOrigin(),page=reusePages[reusePage];if(!selected||next&&!page?.nextCursor)return;const flight=beginReuse("loading");if(!flight)return;
    try{const authority=await freshReuseAuthority(flight);if(!authority||!reuseValid(flight))return;if(typeof sdk.listDrawingDocumentIndices!=="function"){setReuseStatus("unsupported");return;}
      const request=pdfNativeIndexCatalogRequest(selected,next?page.nextCursor??undefined:undefined),value=await sdk.listDrawingDocumentIndices(request);if(!reuseValid(flight))return;
      const prior=next?reusePages.slice(0,reusePage+1):[],cursors=prior.map(p=>p.request.cursor).filter(Boolean),seen=prior.flatMap(p=>p.items.map(item=>item.resultId));
      const result=readPdfNativeIndexCatalog(value,selected,authority,request,seen);if(next&&result.catalogRevisionSha256!==page.catalogRevisionSha256)throw Object.assign(new Error("The index catalog changed."),{code:"STATE_CHANGED"});if(result.nextCursor&&cursors.includes(result.nextCursor))throw new Error("Repeated native index cursor.");
      const finalAuthority=await freshReuseAuthority(flight);if(!finalAuthority||!reuseValid(flight)||finalAuthority.key!==authority.key)return;
      setReusePages(next?[...prior,result].slice(-8):[result]);setReusePage(next?Math.min(prior.length,7):0);setReuseChoice("");setReuseStatus("ready");
    }catch(error){if(reuseValid(flight))setReuseStatus(record(error).code==="PUBLICATION_CHANGED"||record(error).code==="STATE_CHANGED"||record(error).status===409?"changed":"failed");}finally{finishReuse(flight);}}
  function choosePdfIndex(item:PdfNativeIndexChoice){if(busy||pdfReuseBusy||pdfReuseStatus==="changed"||!reusePages[reusePage]?.items.some(row=>row.resultId===item.resultId&&row.sha256===item.sha256))return;setReuseChoice(item.resultId);setReuseStatus("ready");}
  function previousPdfIndexCatalog(){if(busy||pdfReuseBusy||reusePage<1)return;setReusePage(n=>n-1);setReuseChoice("");setReuseStatus("ready");}
  function nextPdfIndexCatalog(){if(busy||pdfReuseBusy)return;if(reusePage+1<reusePages.length){setReusePage(n=>n+1);setReuseChoice("");setReuseStatus("ready");}else void discoverPdfIndices(true);}
  function cancelPdfIndexReuse(){const flight=reuseFlight.current;if(!flight)return;flight.canceled=true;setReuseStatus("canceled");}
  async function useExistingPdfIndex(){const selected=currentOrigin(),choice=reusePages[reusePage]?.items.find(row=>row.resultId===reuseChoice);if(!selected||!choice||pdfReuseStatus==="changed")return;if(!choice.complete||!choice.textComplete){setReuseStatus("incomplete");return;}const flight=beginReuse("using");if(!flight)return;
    try{const authority=await freshReuseAuthority(flight);if(!authority||!reuseValid(flight))return;
      const result=await openApplicationResult({resultId:choice.resultId,sha256:choice.sha256});if(!reuseValid(flight))return;const ref=pdfIndexManifestReference(result,selected),bytes=await readBinary({resultId:ref.response.resultId,artifactIndex:ref.artifactIndex});if(!reuseValid(flight))return;
      const page=activeRun.current?.inspection,source=record(page?.result.source),index=await readReusedPdfNativeIndex(result,bytes,selected,choice,authority,page,typeof source.sizeBytes==="number"?source.sizeBytes:undefined);if(!reuseValid(flight))return;
      const draft=newPdfFilterDraft(selected),resultPage=await query(index,selected,draft,false);if(!reuseValid(flight))return;
      const finalAuthority=await freshReuseAuthority(flight);if(!finalAuthority||!reuseValid(flight)||finalAuthority.key!==authority.key)return;
      storedContext.current=flight.ticket.context;setIndex(index);setDraft(draft);retainQuery(resultPage,draft,false,1,resultPage.rows.length);setReuseStatus("used");
    }catch(error){if(reuseValid(flight))setReuseStatus(record(error).reason==="unsupported"?"unqualified":record(error).reason==="changed"||record(error).code==="SOURCE_CHANGED"||record(error).code==="RESULT_CHANGED"||record(error).code==="PUBLICATION_CHANGED"?"changed":"failed");}finally{finishReuse(flight);}}
  const pdfIndexCatalog=reusePages[reusePage]??null,pdfIndexChoice=pdfIndexCatalog?.items.find(row=>row.resultId===reuseChoice)??null;
  return {pdfCopy,pdfOrigin:origin,pdfDraft,editPdfDraft,pdfIndex,pdfQuery,pdfPageNumber:pageNumber,pdfBrowsed:pages.reduce((count,page)=>Math.max(count,page.browsed),0),pdfHasPrevious:pages.some(page=>page.number===pageNumber-1),pdfDraftChanged,
    reuseGateChecked,pdfIndexReuseEnabled:!!reuseCapability,pdfReuseStatus:pdfReuseStatus==="used"&&(!pdfIndex||pdfIndexChoice?.resultId!==pdfIndex.resultId||pdfIndexChoice.sha256!==pdfIndex.sha256)?"ready":pdfReuseStatus,pdfReuseBusy,pdfIndexCatalog,pdfIndexChoice,pdfIndexCatalogPage:reusePage+1,pdfIndexCatalogHasPrevious:reusePage>0,pdfIndexCatalogHasNext:reusePage+1<reusePages.length||!!pdfIndexCatalog?.nextCursor,discoverPdfIndices,choosePdfIndex,previousPdfIndexCatalog,nextPdfIndexCatalog,cancelPdfIndexReuse,useExistingPdfIndex,
    pathGateChecked,pdfPathEnabled:!!pathCapability,pdfPathSupported,pdfPathReady,pdfPathStatus,pdfPathSummary,pdfPathBusy,reviewPdfPath,cancelPdfPathReview,takePdfPathPreview,acceptPdfPathPreview,failPdfPathPreview,finishPdfPathPreview,
    pdfStatus,pdfLoading,pdfPageJobs,pdfCurrentJob,pdfHistoryJobs,pdfJobLocale:locale,pdfPending,pdfShowNative,pdfFocusId,pdfFocusNonce,pdfSummary:summary,pdfFallback,pdfFallbackAllowed,pdfPreviewNonce,
    buildPdfIndex,refreshPdfJobs,openPdfJob:loadJob,changePdfJob,applyPdfQuery,previousPdfPage,focusPdfRow,togglePdfNative,usePdfReviewRegion,pdfPreviewFor,acceptPdfPreviewSummary,openPdfTextRecognition};
}
