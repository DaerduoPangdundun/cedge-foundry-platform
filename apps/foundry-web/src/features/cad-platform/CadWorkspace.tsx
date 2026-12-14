import type {CadSourceUnitPolicyChange} from './workspace/CadSourceQuantitiesDialog';
import { Button, FileInput, Spinner } from "@blueprintjs/core";
import "../../styles/vendor/blueprint-file-input.scss";
import { useEffect,useLayoutEffect,useMemo, useRef,useState } from "react";
import type { FileExplorerRecord, SectionId, Selection } from "../../shared/types";
import { useI18n } from "../../i18n/context";
import { CadDesktopWorkspace } from "./workspace/CadDesktopWorkspace";
import { loadCadProjectDrawings } from "./workspace/cadProjectDrawings";
import { readCadHatchReviewLink,readCadWallReviewLink } from "../../shared/cadHatchReviewLink";
import { cadWorkspaceCopy } from "./i18n/cadWorkspaceCopy";
import { useCadModeling } from "./modeling/useCadModeling";
import type { CadProjectDrawing } from "./modeling/cadModelingContracts";
import type {CadPreviewScenePolicy} from './services/cadMcpDrawingPreview';
import { useCadDrawingPreview } from "./workspace/useCadDrawingPreview";
import { CadProjectDrawingPreview,type CadSourceFocus,type CadSourceFocusFeedback } from "./workspace/CadProjectDrawingPreview";
import {cadSourceFocusHandle,cadSourceFocusMaxHandles} from './workspace/cadSourceFocus';
import type {CadWallCandidateFocus} from './native/cadWallCandidateOverlap';
import {useAuthOperationLifetime} from '../../shared/authOperationLifetime';
import {useCadSourcePresentation} from "./workspace/useCadSourcePresentation";
import type {ComponentProps} from 'react';
import {createCadDeferredView} from './loading/createCadDeferredView';
const CadLiveModelView=createCadDeferredView<ComponentProps<typeof import('./live/CadLiveModelView')['CadLiveModelView']>>(()=>import('./live/CadLiveModelView').then(module=>({default:module.CadLiveModelView})));
import {uploadCadMcpFile} from './native/cadMcpUpload';
import {cadProjectDrawingIdentity} from './modeling/cadProjectDrawingIdentity';
import {cadSourceComponentLink,type CadSourceComponentLink} from './modeling/cadSourceComponentLink';
import "./workspace/CadWorkspace.css";

export type CadWorkspaceProps = {
  projectContext: FileExplorerRecord | null; selection: Selection; onSelect: (selection: Selection) => void; onNavigate?: (section: SectionId) => void;
};
type CadProjectWorkspaceProps = CadWorkspaceProps & {
  renderDrawingTool?: (tools: {
    projectId: string;
    locale: string;
    files: CadProjectDrawing[];
    canEdit: boolean;
    busy: boolean;
    onDrawing: (file: CadProjectDrawing) => void;
    onRefresh: () => void;
    onUpload: () => void;
    onSave: (file: File) => Promise<CadProjectDrawing | undefined>;
  }) => ComponentProps<typeof CadDesktopWorkspace>['drawingTool'];
  shouldOpenUpload?: (file: File) => boolean;
  streamUploadLimit?: (file: File) => number | undefined;
};

/** Only the CAD section interprets links to live modeling sessions. */
export function CadWorkspace(props: CadWorkspaceProps) {
  const sessionId=typeof window!=="undefined"?new URLSearchParams(window.location.search).get("modelingSessionId"):null;
  if(sessionId)return <CadLiveModelView key={`${props.projectContext?.id??"no-project"}:${sessionId}`} projectId={props.projectContext?.id??null} projectName={props.projectContext?.name??"CAD"} sessionId={sessionId}/>;
  return <CadProjectWorkspace {...props} />;
}

/** Project tools share the desktop's directory, permissions and upload lifetime. */
export function CadProjectWorkspace(props: CadProjectWorkspaceProps) {
  return <CadWorkspaceContent key={props.projectContext?.id ?? "no-project"} {...props} />;
}
function CadWorkspaceContent({ projectContext, onNavigate, renderDrawingTool, shouldOpenUpload, streamUploadLimit }: CadProjectWorkspaceProps) {
  const i18n = useI18n(), copy = cadWorkspaceCopy(i18n.locale), projectId = projectContext?.id ?? null;
  const model = useCadModeling(projectId, i18n.locale);
  const directDrawing = useCadDrawingPreview(projectId, i18n.locale);
  const authLifetime=useAuthOperationLifetime();
  const [files, setFiles] = useState<CadProjectDrawing[]>([]);
  const [loading, setLoading] = useState(true), [fileError, setFileError] = useState("");
  const [attempt, setAttempt] = useState({sequence:0,openedGeneration:0}), [mode, setMode] = useState<"drawing" | "model">("drawing");
  const uploadInput=useRef<HTMLInputElement>(null),uploadFlight=useRef<AbortController|null>(null);
  // An upload may finish after a different source was explicitly opened. The
  // committed owner also fences permission/auth ABA without speculative refs.
  const uploadOwner=useMemo(()=>({projectId,role:projectContext?.role,authLifetime}),[projectId,projectContext?.role,authLifetime]);
  const committedUploadOwner=useRef<typeof uploadOwner|null>(null);
  useLayoutEffect(()=>{committedUploadOwner.current=uploadOwner;return()=>{if(committedUploadOwner.current===uploadOwner){committedUploadOwner.current=null;uploadFlight.current?.abort();}};},[uploadOwner]);
  const [uploadProgress,setUploadProgress]=useState<number|null>(null);
  const [unsupportedAttachment,setUnsupportedAttachment]=useState<CadProjectDrawing|null>(null);
  const [openedScenePolicy,setOpenedScenePolicy]=useState<CadPreviewScenePolicy>('partial-display');
  const [openedDrawing,setOpenedDrawing]=useState<CadProjectDrawing|null>(null);
  const openedDrawingGeneration=useRef(0);
  function refreshDirectory(){
    const openedGeneration=openedDrawingGeneration.current;
    setAttempt(previous=>({sequence:previous.sequence+1,openedGeneration}));
  }
  const sourceUnitView=useRef({projectId,file:openedDrawing,scenePolicy:openedScenePolicy});
  useLayoutEffect(()=>{sourceUnitView.current={projectId,file:openedDrawing,scenePolicy:openedScenePolicy};},[projectId,openedDrawing,openedScenePolicy]);
  function sourceUnitPolicyChanged(change:CadSourceUnitPolicyChange){
    const current=sourceUnitView.current;if(change.projectId!==current.projectId||change.signal.aborted)return;
    setSourceFocus(null);directDrawing.invalidateUnitPolicy();
    if(change.phase==='confirmed'&&current.file&&/\.(dwg|dxf)$/iu.test(current.file.name))void (current.scenePolicy==='complete'?directDrawing.open(current.file,change.signal):directDrawing.open(current.file,change.signal,current.scenePolicy));
  }

  const [sourceFocus,setSourceFocus]=useState<CadSourceFocus|null>(null),focusSequence=useRef(0);
  useEffect(()=>{
    const signal=sourceFocus?.areaScope;if(!signal)return;
    const clear=()=>setSourceFocus(previous=>previous===sourceFocus?null:previous);
    if(signal.aborted){clear();return;}
    signal.addEventListener('abort',clear,{once:true});return()=>signal.removeEventListener('abort',clear);
  },[sourceFocus]);
  const [locatedSource,setLocatedSource]=useState<CadSourceFocusFeedback>();
  const sourceFocusFeedback:CadSourceFocusFeedback|undefined=sourceFocus?
    locatedSource?.focus===sourceFocus?locatedSource:{focus:sourceFocus,status:directDrawing.error?'preview-failed':'loading'}:undefined;
  const sourcePresentation=useCadSourcePresentation(directDrawing,sourceFocus);
  const [entityQuantity,setEntityQuantity]=useState<{projectId:string;file:CadProjectDrawing;handle?:string;rootInsertHandle?:string;initialTable?:'source_hatch_failures'|'building_quantity_objects';initialUnitsOpen?:true;wallFocus?:CadWallCandidateFocus}>();
  function activateAttachment(file:CadProjectDrawing,scenePolicy:CadPreviewScenePolicy,keepQuantityReview=false){
    setOpenedScenePolicy(scenePolicy);
    if(!keepQuantityReview)setEntityQuantity(undefined);
    openedDrawingGeneration.current+=1;
    // A project save already verified this receipt. Make it available to file actions
    // immediately, independently of the following directory refresh.
    setFiles(previous=>[file,...previous.filter(item=>item.fileId!==file.fileId||item.resourceId!==file.resourceId)]);
    setOpenedDrawing(file);
    setMode('drawing');
  }
  // The native display request returns a complete scene whenever coverage permits.
  // Admitting an explicitly marked partial receipt here avoids parsing a DWG twice.
  function openAttachment(file:CadProjectDrawing,scenePolicy:CadPreviewScenePolicy='partial-display',keepQuantityReview=false){
    setSourceFocus(null);activateAttachment(file,scenePolicy,keepQuantityReview);
    if(/\.(dwg|dxf)$/iu.test(file.name)){setUnsupportedAttachment(null);void (scenePolicy==='complete'?directDrawing.open(file):directDrawing.open(file,undefined,scenePolicy));}else{directDrawing.clear();setUnsupportedAttachment(file);}
  }
  function focusDrawingEntity(file:CadProjectDrawing,handle:string,memberHandle?:string,keepQuantityReview=false,contextHandles?:readonly string[],edge?:CadSourceFocus['edge'],edgeRanges?:CadSourceFocus['edgeRanges'],areaBoundary?:CadSourceFocus['areaBoundary'],areaScope?:AbortSignal){
    if(!/\.(dwg|dxf)$/iu.test(file.name)||(!areaBoundary&&!cadSourceFocusHandle.test(handle)))return;
    const areaLease=areaBoundary?authLifetime?.capture():undefined;
    if(areaBoundary&&(!areaLease?.isCurrent()||areaScope?.aborted||areaBoundary.sourceSha256!==file.sha256))return;
    const context=contextHandles?.map(value=>value.toUpperCase());
    if(context?.length&&(memberHandle!==undefined||context.length>=cadSourceFocusMaxHandles||new Set([handle.toUpperCase(),...context]).size!==context.length+1||context.some(value=>!cadSourceFocusHandle.test(value))))return;
    const current=directDrawing.drawing;
    if(current&&cadProjectDrawingIdentity(current.file)===cadProjectDrawingIdentity(file)&&current.file.sha256===file.sha256&&current.preview.drawingSourceSha256===file.sha256)activateAttachment(file,openedScenePolicy,keepQuantityReview);
    else openAttachment(file,'partial-display',keepQuantityReview);
    setSourceFocus({fileKey:cadProjectDrawingIdentity(file),sourceSha256:file.sha256,handle,memberHandle,contextHandles:context,edge,edgeRanges,areaBoundary,areaScope:areaLease&&areaScope?AbortSignal.any([areaLease.signal,areaScope]):areaLease?.signal,sequence:++focusSequence.current});
  }
  function locateSource(link:CadSourceComponentLink){
    const accepted=cadSourceComponentLink(model.source,model.result,link.componentId);
    if(!accepted||cadProjectDrawingIdentity(accepted.file)!==cadProjectDrawingIdentity(link.file)||accepted.file.sha256!==link.file.sha256||accepted.entityId!==link.entityId||accepted.handle!==link.handle||accepted.fingerprint!==link.fingerprint)return;
    focusDrawingEntity(accepted.file,accepted.handle);
  }
  function fitDrawing(){setSourceFocus(null);directDrawing.fit();}
  function openAvailableDrawing(){
    const fallback=directDrawing.partialDisplay;
    if(!fallback?.canOpen)return;
    setOpenedScenePolicy('partial-display');
    void fallback.open();
  }
  useEffect(()=>()=>{uploadFlight.current?.abort();uploadFlight.current=null;},[projectId]);
  async function uploadDrawing(file:File){
    if(!projectId||projectContext?.role==='viewer'||uploadFlight.current||committedUploadOwner.current!==uploadOwner)return;
    const lease=authLifetime?.capture();if(lease&&!lease.isCurrent())return;
    const flight=new AbortController(),signal=lease?AbortSignal.any([flight.signal,lease.signal]):flight.signal,openedGeneration=openedDrawingGeneration.current;
    const current=()=>uploadFlight.current===flight&&committedUploadOwner.current===uploadOwner&&!signal.aborted&&(!lease||lease.isCurrent());
    uploadFlight.current=flight;setFileError('');setUploadProgress(0);
    try{const uploaded=await uploadCadMcpFile(projectId,file,{signal,streamLimit:streamUploadLimit?.(file),onProgress:(received,total)=>{if(current())setUploadProgress(Math.round(received/total*100));}});
      if(!current())return;
      const autoOpen=openedDrawingGeneration.current===openedGeneration && (shouldOpenUpload?.(file) ?? true);
      // A verified file also supersedes directory reads begun before this receipt.
      if(!autoOpen)openedDrawingGeneration.current+=1;
      setFiles(previous=>[uploaded,...previous.filter(item=>item.fileId!==uploaded.fileId||item.resourceId!==uploaded.resourceId)]);
      // Upload cancellation ends at the verified file receipt. A newer explicit
      // source selection owns parsing; retaining this file must not replace it.
      uploadFlight.current=null;setUploadProgress(null);
      if(autoOpen)openAttachment(uploaded);
      return uploaded;
    }catch(error){if(current())setFileError(error instanceof Error?error.message:String(error));}
    finally{if(uploadFlight.current===flight){uploadFlight.current=null;setUploadProgress(null);}}
  }
  useEffect(() => {
    setFileError("");
    if (!projectId) { setLoading(false); return; }
    // Capture the refresh intent, not the later effect execution: a verified save
    // can refresh and open its receipt in the same React batch.
    const controller = new AbortController(),openedGeneration=attempt.openedGeneration; setLoading(true);
    void loadCadProjectDrawings(projectId, controller.signal).then(drawings => {
      if (controller.signal.aborted||openedDrawingGeneration.current!==openedGeneration) return;
      setFiles(drawings);
      const hatchReview=openedGeneration===0
        ?readCadHatchReviewLink(window.location.search,projectId):undefined;
      const wallReview=openedGeneration===0
        ?readCadWallReviewLink(window.location.search,projectId):undefined;
      const review=hatchReview??wallReview;
      if(review){
        const sources=drawings.filter(file=>file.resourceId===review.resourceId&&file.fileId===review.fileId);
        const file=sources[0];
        if(!file||sources.length!==1||file.sha256!==review.sourceSha256||!/\.(dwg|dxf)$/iu.test(file.name)){
          setFileError(i18n.locale.startsWith('zh')?'此案件的原图不可用，或图纸版本已变更。':'The case drawing is unavailable or has changed.');
          return;
        }
        const [handle,...contextHandles]=wallReview?.handles??[];
        if(wallReview?.openingHandle)focusDrawingEntity(file,wallReview.openingHandle,undefined,true,wallReview.handles);
        else if(handle)focusDrawingEntity(file,handle,undefined,true,contextHandles,wallReview?.edge,wallReview?.ranges);
        else openAttachment(file);
        setEntityQuantity({projectId,file,initialTable:wallReview?'building_quantity_objects':'source_hatch_failures',
          ...(wallReview?.handles?.length?{wallFocus:{handles:wallReview.handles,edge:wallReview.edge,ranges:wallReview.ranges}}:{}),
          ...(wallReview?.openUnits?{initialUnitsOpen:true}:{})});
        return;
      }
      const sourceLink=openedGeneration===0?new URLSearchParams(window.location.search):undefined;
      const linkedResource=sourceLink?.get('cadDrawingResourceId');
      if(linkedResource&&sourceLink?.get('projectId')===projectId){
        const expectedSha=sourceLink.get('cadDrawingSha256');
        const matches=drawings.filter(file=>file.resourceId===linkedResource&&file.sha256===expectedSha&&/\.(dwg|dxf)$/iu.test(file.name));
        if(matches.length===1)openAttachment(matches[0]!);
        else setFileError(i18n.locale.startsWith('zh')?'链接中的图纸不可用，或图纸版本已变更。':'The linked drawing is unavailable or its version has changed.');
        return;
      }
      if(openedDrawing){
        const matching=drawings.filter(file=>cadProjectDrawingIdentity(file)===cadProjectDrawingIdentity(openedDrawing));
        const current=matching.length===1?matching[0]:undefined;
        const sizeChanged=current?.sizeBytes!==undefined&&openedDrawing.sizeBytes!==undefined&&current.sizeBytes!==openedDrawing.sizeBytes;
        if(!current||current.name!==openedDrawing.name||current.sha256!==openedDrawing.sha256||sizeChanged){
          openedDrawingGeneration.current++;
          directDrawing.invalidateSource();
          setOpenedDrawing(null);setSourceFocus(null);setEntityQuantity(undefined);setUnsupportedAttachment(null);
        }
      }
    }).catch(error=>{if(!controller.signal.aborted&&openedDrawingGeneration.current===openedGeneration)setFileError(error instanceof Error?error.message:String(error));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return () => controller.abort();
  }, [projectId, attempt]);
  if (!projectId || !projectContext) return <div className="cad-native-project-required"><h2>{copy.projectRequired}</h2><p>{copy.projectHint}</p><Button icon="folder-open" text={copy.chooseProject} onClick={() => onNavigate?.("files")} /></div>;
  const desktopCopy={...copy,upload:i18n.locale.startsWith('zh')?'上传文件':'Upload file'};
  const canEdit = projectContext.role !== 'viewer';
  const requestUpload = () => { if (canEdit && !uploadFlight.current) uploadInput.current?.click(); };
  return <div className="cad-native-section" data-native-cad="true">
    <CadDesktopWorkspace drawingTool={renderDrawingTool?.({
      projectId, locale: i18n.locale, files, canEdit, busy: uploadProgress !== null,
      onDrawing: openAttachment, onRefresh: refreshDirectory, onUpload: requestUpload, onSave: uploadDrawing
    })} projectId={projectId} projectName={projectContext.name} copy={desktopCopy} model={model} files={files} mode={mode} setMode={setMode} sourceViewContext={sourcePresentation.readonlyContext} drawingSource={directDrawing.drawing} canEdit={canEdit} onRefresh={refreshDirectory}
        workflow={null} onSourceUnitPolicyChange={sourceUnitPolicyChanged} onOpenFile={file => { if(file)openAttachment(file); }} onOpenPartialFile={file=>openAttachment(file,'partial-display')} onLocateSource={locateSource} onUpload={requestUpload} loading={loading||uploadProgress!==null}
        drawingName={openedDrawing?.name} drawingFileKey={openedDrawing?cadProjectDrawingIdentity(openedDrawing):undefined} onFitDrawing={directDrawing.drawing ? fitDrawing : undefined}
        drawingStats={directDrawing.drawing?.preview.kind==='cad_scene'?{entities:directDrawing.drawing.preview.modelEntityCount,layers:directDrawing.drawing.preview.layerCount}:undefined} drawingBusy={directDrawing.busy}
        entityQuantity={entityQuantity?.projectId===projectId?entityQuantity:undefined} onCloseEntityQuantity={()=>setEntityQuantity(undefined)} onLocateQuantityEntity={focusDrawingEntity}
        sourceFocusFeedback={sourceFocusFeedback}
        drawingContent={directDrawing.drawing || directDrawing.busy || directDrawing.error ? <CadProjectDrawingPreview locale={i18n.locale} drawing={directDrawing} presentation={sourcePresentation} copy={copy} focus={sourceFocus} onFocusResult={setLocatedSource} onClearFocus={()=>setSourceFocus(null)} onOpenAvailable={openAvailableDrawing} onMeasureEntity={(file,handle,rootInsertHandle)=>setEntityQuantity({projectId,file,handle,rootInsertHandle})}/> : undefined}
        workflowMessage={loading ? <Spinner size={22} /> : undefined} />
    {fileError ? <div className="cad-native-file-error" role="alert">{fileError}<Button small minimal text={copy.retry} onClick={refreshDirectory} /></div> : null}
    {unsupportedAttachment?<div className="cad-native-file-error" role="status">{unsupportedAttachment.name} · {i18n.locale.startsWith('zh')?'文件已保存，暂不支持 CAD 预览和算量。可下载原文件。':'File saved. CAD preview and quantities are not supported for this format. Download the original file.'}</div>:null}
    {uploadProgress!==null?<div className="cad-native-upload-status" role="status"><Spinner size={14}/><span>{desktopCopy.upload} · {uploadProgress}%</span><Button small minimal icon="cross" aria-label={copy.cancel} onClick={()=>uploadFlight.current?.abort()}/></div>:null}
    <FileInput className="cad-native-hidden-upload" text={desktopCopy.upload} inputProps={{ref:uploadInput,id:'cad-mcp-upload'}} onInputChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void uploadDrawing(file);}}/>
  </div>;
}
