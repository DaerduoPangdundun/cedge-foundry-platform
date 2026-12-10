import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {useEffect,useRef} from "react";
import { previewId, sceneIndex, type AnalysisRun, type Rect } from "../domain/workspace";
import { canLocateCadRun } from "../domain/scenes";
import { record } from "../domain/value";
import {buildingQuantityToolsCopy} from "../i18n/buildingQuantities";

import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type {useCadOcr} from './useCadOcr';
import type {useCadPdfIndex} from '../pdf/hooks/useCadPdfIndex';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "locale" | "drawer" | "geoMode" | "activeRun" | "pdfComparisonPrimary" | "pdfComparisonPreview" | "setGeoMode" | "lastColorFocus" | "hiddenColorGroups" | "colorMode" | "copy" | "runSourceSha" | "viewerRef" | "run" | "generation" | "previewEpoch" | "dialogRef" | "setPreviewState" | "setColorMode" | "perform" | "setHiddenColorGroups">&Pick<ReturnType<typeof useCadOcr>,"ocrPreviewFor">&Pick<ReturnType<typeof useCadPdfIndex>,"pdfPreviewFor"|"acceptPdfPreviewSummary">&Partial<Pick<ReturnType<typeof useCadPdfIndex>,"takePdfPathPreview"|"acceptPdfPathPreview"|"failPdfPathPreview"|"finishPdfPathPreview"|"cancelPdfPathReview">>&{previewSuspended?:boolean};

export function useCadPreview(input: Input) {
  const {previewCad,previewDocument}=useCadNativeSdk();

  const { setGeoMode,lastColorFocus, hiddenColorGroups, colorMode, copy, runSourceSha, viewerRef, run, generation, previewEpoch, dialogRef, setPreviewState, setColorMode, perform, setHiddenColorGroups } = input;
  const {ocrPreviewFor,pdfPreviewFor,acceptPdfPreviewSummary,takePdfPathPreview,acceptPdfPathPreview,failPdfPathPreview,finishPdfPathPreview,cancelPdfPathReview}=input;
  const inlineSuspended=useRef(Boolean(input.previewSuspended));inlineSuspended.current=Boolean(input.previewSuspended);
  useEffect(()=>{if(input.previewSuspended)cancelPdfPathReview?.();},[input.previewSuspended]);
  function annotationRequest(item: AnalysisRun, focusIds = lastColorFocus.current, hidden = hiddenColorGroups, colors = colorMode) {
    return item.colorGroups.length ? {resultIds: item.annotationResultIds, geometryResultIds: item.geometryResultIds, groups: item.colorGroups,
      focusIds: focusIds.filter(id => item.colorGroups.some(g => g.recordIds.includes(id))), hiddenGroupIds: colors ? hidden : item.colorGroups.map(g => g.id),
      labels: {unmapped: copy.unmappedAnnotations, blocked: copy.blockedSegment}} : undefined;
  }

  function previewRequest(item: AnalysisRun, rect: Rect, focusIds: string[] = [], handles: string[] = [], preserveCamera = false,
    hidden = hiddenColorGroups, colors = colorMode, restoreCamera = false) {
    const comparison=input.pdfComparisonPreview;
    if(input.drawer==="comparison"&&comparison&&comparison.runId===item.id&&comparison.sourceKey===input.pdfComparisonPrimary?.sourceKey){
      if(comparison.kind==='original')return {resultId:comparison.page.resultId,artifactIndex:0,viewport:{id:previewId,...rect},preserveCamera:false};
      return {resultId:item.inspection.resultId,artifactIndex:sceneIndex(item.inspection),viewport:{id:previewId,...rect},preserveCamera:true,
        visualComparison:{...comparison.visualComparison}};
    }
    // Comparison is read-only from its first page, before asynchronous pair loading.
    if(input.drawer==="comparison"&&item.draft.scope==="document_page")return {resultId:item.inspection.resultId,artifactIndex:sceneIndex(item.inspection),viewport:{id:previewId,...rect},preserveCamera:false};
    const ocr=ocrPreviewFor(item),native=pdfPreviewFor(item);
    // Restore the existing evidence without reapplying its old focus to the camera.
    const restoredOcr=ocr&&restoreCamera?{resultId:ocr.resultId,expectedResultSha256:ocr.expectedResultSha256,showBoxes:ocr.showBoxes}:ocr;
    const restoredNative=native&&restoreCamera?{indexResultId:native.indexResultId,indexResultSha256:native.indexResultSha256,queryResultId:native.queryResultId,queryResultSha256:native.queryResultSha256}:native;
    const annotations = annotationRequest(item, focusIds, hidden, colors);
    return {resultId: item.inspection.resultId, artifactIndex: sceneIndex(item.inspection),
      ...(item.drawing.fileId&&runSourceSha(item)&&!["electrical_schematic","electrical_parts_list","document_page"].includes(item.draft.scope)?{applicationTools:{label:buildingQuantityToolsCopy(input.locale).tools}}:{}),
      ...(restoredOcr?{ocr:restoredOcr}:{}),
      ...(restoredNative?{nativeIndex:restoredNative}:{}),
      ...(item.sourceFragments && sceneIndex(item.inspection) < 0 ? {evidenceOnly: true, caption: copy.sourceFragment} : {}),
      ...(annotations ? {annotations} : {}), ...(handles.length ? {focusHandles: handles} : {}), preserveCamera,
      ...(runSourceSha(item) ? {reviewTaskId: item.id, reviewDrawing: item.reviewDrawing ?? {
        schemaVersion: 1, sourceSha256: runSourceSha(item),...(item.inspection.result.kind==="drawing_document"?{coordinateFrame:record(record(item.inspection.result.page).coordinateFrame)}:{}),current: {categories: [], marks: []}, versions: []}} : {}),
      viewport: {id: previewId, ...rect}};
  }

  async function openDrawingPreview(item:AnalysisRun,request:ReturnType<typeof previewRequest>&{focusReviewMarkId?:string;startReviewEditing?:true},restoreCamera=false){
    if(inlineSuspended.current)return;
    if(input.drawer==="comparison"&&item.draft.scope==="document_page"||request.visualComparison||restoreCamera){
      const expected=request.visualComparison?{...request.visualComparison}:null;
      if(expected&&Object.hasOwn(expected,'focusRevision')&&(!Number.isSafeInteger(expected.focusRevision)||Number(expected.focusRevision)<0))throw new Error('The workspace comparison focus request is invalid.');
      const opened=await previewDocument(request),response=record(opened);
      if(response.opened!==true||response.mode!=='inline')throw new Error('The workspace presentation was not opened in its current viewport.');
      if(expected){const actual=record(response.visualComparison);if(actual.resultId!==expected.resultId||actual.sha256!==expected.sha256||actual.mode!==expected.mode||actual.opacity!==expected.opacity||actual.focusRegionId!==expected.focusRegionId||Object.hasOwn(expected,'focusRevision')&&actual.focusRevision!==expected.focusRevision||actual.readOnly!==true||actual.quantityEligible!==false)throw new Error('The workspace comparison reference changed.');}
      return opened;
    }
    const document=item.inspection.result.kind==="drawing_document",path=document?takePdfPathPreview?.(item):null;
    if(path?.pending)return {opened:false,reason:"native_path_review_pending"};
    try{const response=await(document?previewDocument({...request,...(path?{nativeIndex:path.nativeIndex}:{}),...(path?{preserveCamera:true}:{})}):previewCad(request));
      if(!inlineSuspended.current&&document){acceptPdfPreviewSummary(item,response);if(path)acceptPdfPathPreview?.(item,response,path.ticket);}return response;
    }catch(error){if(path){failPdfPathPreview?.(path.ticket);return {opened:false,reason:"native_path_review_failed"};}throw error;}
    finally{if(path)finishPdfPathPreview?.(path.ticket);}
  }

  function viewport(): Rect | null {
    if(inlineSuspended.current)return null;
    const value = viewerRef.current?.getBoundingClientRect();
    return value && value.width >= 100 && value.height >= 100 ? {x: value.x, y: value.y, width: value.width, height: value.height} : null;
  }

  async function locate(handle?: string | string[], focusIds: string[] = [], preserveCamera = false, hidden = hiddenColorGroups, colors = colorMode,focusReviewMarkId?:string) {
    if(inlineSuspended.current)return;
    if(input.drawer==="comparison"&&input.pdfComparisonPreview){
      if(!run)return;const rect=viewport();if(!rect)return;
      await openDrawingPreview(run,previewRequest(run,rect));return;
    }
    setGeoMode("drawing");
    if (!run || !canLocateCadRun(run)) return;
    const slot = viewerRef.current, ticket = generation.current, epoch = previewEpoch.current;
    if (!slot?.isConnected) return;
    const isCurrent = () => viewerRef.current === slot && slot.isConnected && generation.current === ticket
      && previewEpoch.current === epoch && !inlineSuspended.current && !dialogRef.current?.open;
    if (window.matchMedia("(max-width: 600px)").matches) {
      const bounds = slot.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
        (slot.closest<HTMLElement>(".cad-drawing-workspace") ?? slot).scrollIntoView({block: "start", inline: "nearest", behavior: "instant"});
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }
    }
    if (!isCurrent()) return;
    const rect = viewport();
    if (!rect) throw new Error("The drawing viewport is not visible.");
    lastColorFocus.current = focusIds;
    await openDrawingPreview(run,{...previewRequest(run, rect, focusIds, Array.isArray(handle) ? handle : handle ? [handle] : [], preserveCamera, hidden, colors),...(focusReviewMarkId?{focusReviewMarkId}:{})});
    if (isCurrent()) setPreviewState("ready");
  }

  function toggleColors() {const next = !colorMode; setColorMode(next); void perform(() => locate(undefined, lastColorFocus.current, true, hiddenColorGroups, next));}

  function toggleColorGroup(id: string) {const next = hiddenColorGroups.includes(id) ? hiddenColorGroups.filter(old => old !== id) : [...hiddenColorGroups, id];
    setHiddenColorGroups(next); void perform(() => locate(undefined, lastColorFocus.current, true, next));}
  const manualReviewAvailable=!!run&&input.geoMode==='drawing'&&input.drawer!=='comparison'&&!input.previewSuspended
    &&canLocateCadRun(run)&&/^[a-f0-9]{64}$/u.test(runSourceSha(run));
  async function openManualReview(handles:string[]=[],focusReviewMarkId?:string):Promise<void>{
    const item=input.activeRun.current,slot=viewerRef.current;
    if(!manualReviewAvailable||!item||item.id!==run?.id||!slot?.isConnected||dialogRef.current?.open)
      throw new Error('The current drawing review is not available.');
    const rect=viewport();if(!rect)throw new Error('The drawing viewport is not visible.');
    const ticket=generation.current,epoch=previewEpoch.current,resultId=item.inspection.resultId,sourceSha=runSourceSha(item);
    const current=()=>generation.current===ticket&&previewEpoch.current===epoch&&viewerRef.current===slot&&slot.isConnected&&!inlineSuspended.current
      &&input.activeRun.current?.id===item.id&&input.activeRun.current.inspection.resultId===resultId&&runSourceSha(input.activeRun.current)===sourceSha;
    const request=previewRequest(item,rect,[],handles,handles.length===0);
    if(!('reviewDrawing' in request)||!request.reviewDrawing||('visualComparison' in request&&request.visualComparison))throw new Error('The current source has no editable review document.');
    const opened=record(await openDrawingPreview(item,{...request,startReviewEditing:true,...(focusReviewMarkId?{focusReviewMarkId}:{})}));
    if(!current())return;
    if(opened.opened!==true||opened.mode!=='inline'||opened.reviewEditingRequested!==true)throw new Error('The drawing editor did not open in this workspace.');
    setPreviewState('ready');
  }
  return { annotationRequest, previewRequest, openDrawingPreview, viewport, locate, toggleColors, toggleColorGroup,openManualReview,manualReviewAvailable };
}
