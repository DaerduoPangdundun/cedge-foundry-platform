import {Spinner} from "@blueprintjs/core";
import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from "react";
import {createPortal} from 'react-dom';
import type {CadPreviewArtifact} from "../../../shared/cad-preview/contracts";
import type {CadWorkspaceCopy} from "../i18n/cadWorkspaceCopy";
import type {CadProjectDrawing} from "../modeling/cadModelingContracts";
import {CadModelViewport} from "../viewport/CadModelViewport";
import {useCadViewportObjectVisibility} from '../viewport/useCadViewportObjectVisibility';
import {useCadViewportControls} from '../viewport/useCadViewportControls';
import {CadViewportToolbar} from '../viewport/CadViewportToolbar';
import {CadBlenderTools,CadBlenderSearch,cadViewerActions,cadViewerContextActions,useCadViewportContextMenu} from '../viewport/CadViewportWorkbench';
import {CadViewportState} from '../viewport/CadViewportInfo';
import {CadViewCube} from '../viewport/CadViewCube';
import {cadViewportCopy} from '../i18n/cadViewportCopy';
import {cadBlenderCopy} from '../i18n/cadBlenderCopy';
import type {CadSourceDisplayResult} from "./cadBuildSourceDisplay";
import {buildCadSourceDisplayInWorker,type CadSourceOpacityRequest} from "./cadSourceDisplayWorker";
import type {CadSourceDisplayBinding} from "./cadSourceDisplayContracts";
import type {CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import {cadSourceDrawingMatches,cadSourceOpacityInputsValid,type CadSourceDrawingIdentity} from './cadSourceDrawingIdentity';
export {cadSourceDrawingMatches} from './cadSourceDrawingIdentity';
import {cadSourceOpacityCopy} from '../i18n/cadSourceOpacityCopy';
import {CadSourceDisplayNotices, type CadSourceDisplayNotice} from './CadSourceDisplayNotices';
import './CadSourceDrawingViewport.css';
import {cadSourceObjectLabels} from './cadSourceObjectLabels';

export interface CadSourceDrawingViewportProps {
  preview: CadPreviewArtifact;
  binding: CadSourceDisplayBinding;
  resultId: string;
  projectId: string;
  file: CadProjectDrawing;
  fitRequest: number;
  copy: CadWorkspaceCopy;
  locale?:string;
  /** The project drawing header owns this slot. Standalone viewers render their own bar. */
  noticeTarget?:HTMLElement|null;
  coverageNotice?:string;
  /** Explicit externally pinned appearance input; never inferred from scene claims or requested automatically. */
  sourceOpacity?:CadSourceOpacityWorkerContext;
  /** Independently pinned index selection, fetched within this display lifetime. */
  sourceOpacityRequest?:CadSourceOpacityRequest;
}
type SourceProps = CadSourceDrawingIdentity;

function sourceIdentity({preview, binding, resultId, projectId, file,sourceOpacity,sourceOpacityRequest}: SourceProps): string {
  const text=(value:unknown)=>typeof value==='string'?value:undefined;
  return JSON.stringify([projectId, file?.resourceId, file?.fileId, file?.name, file?.sha256, resultId,
    binding?.kind, binding?.projectId, binding?.resourceId, binding?.resourceType, binding?.fileId, binding?.fileName,
    binding?.sourceSha256, binding?.catalogSha256, binding?.unitPolicySha256, binding?.engineRevision, binding?.jobId,
    binding?.payloadSha256, binding?.metadataSnapshotId, binding?.unitsCode, binding?.unitSource, binding?.scaleToMetres,
    preview?.version, preview?.encoding, preview?.drawingId, preview?.drawingSourceSha256, preview?.payloadSha256,
    preview?.compressedBytes, preview?.uncompressedBytes, preview?.modelEntityCount, preview?.reachableEntityCount,
    preview?.layerCount, preview?.blockCount, preview?.kind, preview?.complete, preview?.completenessScope,
    sourceOpacityRequest!==undefined,text(sourceOpacityRequest?.proofIndexSha256),text(sourceOpacityRequest?.modelContainerName),
    sourceOpacity!==undefined,text(sourceOpacity?.projectCatalogSha256),text(sourceOpacity?.sourceSha256),text(sourceOpacity?.catalogSha256),text(sourceOpacity?.expectedProofIndexSha256),text(sourceOpacity?.modelContainerName),
    Array.isArray(sourceOpacity?.requestedCapabilities)?sourceOpacity.requestedCapabilities.map(value=>text(value)):null]);
}

/** Source coordinates are a read-only display, never parameter models, quantities or editable solids. */
export function CadSourceDrawingViewport(props: CadSourceDrawingViewportProps) {
  const {preview, binding, fitRequest, copy,sourceOpacity,sourceOpacityRequest} = props;
  const requestProof=sourceOpacityRequest?.proofIndexSha256,requestModel=sourceOpacityRequest?.modelContainerName;
  const valid = cadSourceDrawingMatches(props), identity = sourceIdentity(props);
  const owner = useMemo(() => ({}), [identity, preview, valid,sourceOpacity,sourceOpacity?.trustedIndexBytes]);
  const current = useRef<object | null>(null);
  useLayoutEffect(() => {
    current.current = owner;
    return () => {if (current.current === owner) current.current = null;};
  }, [owner]);
  const [decoded, setDecoded] = useState<{identity: string; preview: CadPreviewArtifact; owner:object;result?: CadSourceDisplayResult; failed?: 'display'|'source_display'} | null>(null);
  const [selection, setSelection] = useState<{owner:object|null;id:string;ids:readonly string[]}>({owner:null,id:"",ids:[]});
  const instance=useId(),ownerSequence=useRef(0);
  const viewportOwner=useMemo(()=>`${instance}:${++ownerSequence.current}`,[owner,instance]);
  useEffect(() => {
    const controller = new AbortController();
    setDecoded(null);
    setSelection({owner:null,id:"",ids:[]});
    if (!valid) return () => controller.abort();
    const isCurrent = () => !controller.signal.aborted && current.current === owner;
    void (async () => {
      try {
        const result = await buildCadSourceDisplayInWorker(preview, binding, controller.signal,
          sourceOpacityRequest!==undefined?{sourceOpacityRequest:{proofIndexSha256:requestProof!,modelContainerName:requestModel!,isCurrentScope:isCurrent}}
            :sourceOpacity?{sourceOpacity}:undefined);
        if (isCurrent()) setDecoded({identity, preview,owner,result});
      } catch (error) {
        if (isCurrent()) setDecoded({identity, preview,owner,failed: typeof error==='object'&&error!==null&&'code' in error&&error.code==='source_display'?'source_display':'display'});
      }
    })();
    return () => controller.abort();
  }, [identity, preview, valid, owner,sourceOpacity,requestProof,requestModel]);
  // The render guard removes the old canvas before any replacement effect or delayed decode finishes.
  const displayed = valid && decoded?.identity === identity && decoded.preview === preview && decoded.owner===owner ? decoded : null;
  const result = displayed?.result, summary = result?.summary;
  const precisionOmittedSegments = summary?.precisionOmittedSegments ?? 0;
  const availableIds=useMemo(()=>result?Array.from(result.entities.keys()):[],[result]);
  const rawSelectedIds=useMemo(()=>result&&selection.owner===owner?selection.ids.filter(id=>result.entities.has(id)):[],[result,selection,owner]);
  const committedDisplay=useRef<{owner:object;result:CadSourceDisplayResult|undefined}|null>(null);
  useLayoutEffect(()=>{const snapshot={owner,result};committedDisplay.current=snapshot;return()=>{if(committedDisplay.current===snapshot)committedDisplay.current=null;};},[owner,result]);
  const canPublish=()=>current.current===owner&&committedDisplay.current?.owner===owner&&committedDisplay.current.result===result;
  const publishSelection=(ids:readonly string[],active:string,visibleOnly:boolean)=>{
    if(!result||!canPublish())return;
    const known=Array.from(new Set(ids)).filter(id=>result.entities.has(id));
    setSelection(previous=>{
      if(!canPublish())return previous;
      const validIds=visibleOnly?known.filter(id=>visibility.isVisible(id)):known;
      const previousActive=previous.owner===owner?previous.id:'';
      if(visibleOnly&&active&&active!==previousActive&&!visibility.isVisible(active))return previous;
      const nextActive=result.entities.has(active)?active:'';
      return {owner,ids:validIds,id:nextActive};
    });
  };
  const visibility=useCadViewportObjectVisibility({scope:viewportOwner,ids:availableIds,selectedIds:rawSelectedIds,activeId:selection.owner===owner?selection.id:'',onSelectionChange:(ids,active)=>publishSelection(ids,active,false)});
  const hidden=new Set(visibility.hiddenIds),selectedIds=rawSelectedIds.filter(id=>!hidden.has(id));
  const selectedId=selection.owner===owner&&result?.entities.has(selection.id)?selection.id:'';
  const onSelectionChange=(ids:readonly string[],active:string)=>publishSelection(ids,active,true);
  const onSelect=(id:string)=>onSelectionChange(id?[id]:[],id||selectedId);
  const changeVisibility=(action:'hide-selected'|'hide-unselected'|'show-all')=>{
    if(!result||!canPublish()||!visibility.isCurrent())return false;
    return action==='hide-selected'?visibility.hideSelected():action==='hide-unselected'?visibility.hideUnselected():visibility.showAll();
  };
  const controls=useCadViewportControls(selectedId,onSelect,Boolean(result?.model),{ownerKey:viewportOwner,selectedIds,availableIds:visibility.visibleIds,selectionEnabled:true,visibilityActions:{hideSelected:()=>changeVisibility('hide-selected'),hideUnselected:()=>changeVisibility('hide-unselected'),showAll:()=>changeVisibility('show-all'),canHideSelected:visibility.canHideSelected,canHideUnselected:visibility.canHideUnselected,canShowAll:visibility.canShowAll,hiddenCount:visibility.hiddenIds.length}});
  useLayoutEffect(()=>{controls.setShowGrid(false);},[owner]);
  const locale=props.locale??'en-US',vCopy=cadViewportCopy(locale),bCopy=cadBlenderCopy(locale),opacityCopy=cadSourceOpacityCopy(locale);
  const objectLabels=useMemo(()=>result?cadSourceObjectLabels(result.entities,locale):undefined,[result,locale]);
  const contextMenu=useCadViewportContextMenu({...controls,actions:cadViewerContextActions(controls,vCopy,bCopy),isDarkTheme:controls.appearance==='dark'});
  const opacityInputValid=cadSourceOpacityInputsValid(props);
  const entity = selectedId ? result?.entities.get(selectedId) : undefined;
  const styleMessage = result?.sourceOpacity ? opacityCopy.notice : copy.source3dNeutral;
  const notices: CadSourceDisplayNotice[] = [{
    id: 'style', version: styleMessage, label: copy.sourceNoticeStyle, intent: 'primary', details: styleMessage,
  }];
  const issueMessage = !valid ? (opacityInputValid ? copy.sourceChanged : opacityCopy.unavailable)
    : displayed?.failed ? (displayed.failed === 'source_display' ? opacityCopy.unavailable : copy.source3dFailed) : null;
  if (issueMessage) notices.push({id: 'issue', version: issueMessage, label: copy.sourceNoticeIssue, intent: 'warning', details: issueMessage});
  if (summary && (summary.partial || summary.unsupportedLeaves > 0 || preview.kind === 'cad_partial_scene' || precisionOmittedSegments > 0)) {
    const precisionMessage = precisionOmittedSegments > 0 ? copy.source3dPrecisionOmittedSegments.replace('{count}', String(precisionOmittedSegments)) : '';
    notices.push({
      id: 'partial', label: copy.sourceNoticePartial, intent: 'warning',
      version: JSON.stringify([props.coverageNotice ?? copy.source3dPartial, precisionMessage, summary.unsupportedLeaves, summary.hiddenLeaves]),
      details: <>{props.coverageNotice ?? copy.source3dPartial}{precisionMessage ? <> <span data-testid="cad-source-display-precision-omitted">{precisionMessage}</span></> : null}</>,
    });
  }
  if (summary && ((summary.sampledCurveLeaves ?? 0) > 0 || (summary.sampledSurfaceLeaves ?? 0) > 0)) {
    notices.push({
      id: 'sampling', label: copy.sourceNoticeSampling, intent: 'warning',
      version: JSON.stringify([copy.source3dSampledCurves, summary.sampledCurveLeaves, copy.source3dSampledSurfaces, summary.sampledSurfaceLeaves]),
      details: <>
        {(summary.sampledCurveLeaves ?? 0) > 0 ? <div data-testid="cad-source-display-sampled-curves">{copy.source3dSampledCurves}: {summary.sampledCurveLeaves}</div> : null}
        {(summary.sampledSurfaceLeaves ?? 0) > 0 ? <div data-testid="cad-source-display-sampled-surfaces">{copy.source3dSampledSurfaces}: {summary.sampledSurfaceLeaves}</div> : null}
      </>,
    });
  }
  if (summary) {
    const counts = [
      {id: 'displayed', label: copy.source3dRepresented, count: summary.representedLeaves},
      {id: 'unsupported', label: copy.source3dUnsupported, count: summary.unsupportedLeaves},
      {id: 'hidden', label: copy.source3dHidden, count: summary.hiddenLeaves},
      {id: 'view-hidden', label: vCopy.userHidden, count: visibility.hiddenIds.length},
    ];
    for (const count of counts) {
      const message = `${count.label} ${count.count}`;
      notices.push({id: count.id, version: message, label: message,
        intent: count.id === 'unsupported' && count.count > 0 ? 'warning' : 'primary', details: message});
    }
  }
  const noticeBar = <CadSourceDisplayNotices scope={owner} notices={notices} dismissLabel={copy.sourceNoticeDismiss} restoreLabel={copy.sourceNoticeRestore}/>;
  return <section className={`cad-source-drawing-viewport${controls.appearance==='dark'?' bp6-dark':''}`} data-cad-appearance={controls.appearance} style={{display: "flex", flexDirection: "column", flex: 1, minHeight: 0}} data-testid="cad-source-drawing-viewport">
    {props.noticeTarget === undefined ? noticeBar : props.noticeTarget ? createPortal(noticeBar, props.noticeTarget) : null}
    {valid && !displayed ? <div role="status"><Spinner size={16}/>{copy.loading}</div> : null}
    {result && !result.model && precisionOmittedSegments > 0 ? <p role="status" data-testid="cad-source-display-empty">{copy.source3dEmpty}</p> : null}
    {result?.model ? <>
      <div className="cad-source-drawing-handle" data-testid={entity?'cad-source-display-handle':undefined} style={{minHeight:24}}>{entity?<>{copy.sourceHandle}: <code>{entity.handle}</code>{selectedIds.length>1?` · ${selectedIds.length}`:null}</>:null}</div>
      <div ref={controls.focusTargetRef} className={`cad-native-model-stage cad-source-drawing-stage${controls.appearance==='dark'?' bp6-dark':''}`} tabIndex={0} onKeyDown={controls.onStageKeyDown} onContextMenu={contextMenu.onContextMenu}>
        {contextMenu.element}
        <CadViewportToolbar controls={controls} copy={vCopy} legacy={copy} hasModel selectedId={selectedId} locale={locale}/>
        <CadBlenderTools controls={controls} copy={vCopy} bcopy={bCopy}/>
        <CadModelViewport model={result.model} selectedId={selectedId} selectedIds={selectedIds} onSelect={onSelect} onSelectionChange={onSelectionChange} hiddenIds={visibility.hiddenIds} onVisibilityAction={changeVisibility} view={controls.view} viewRequest={controls.viewRequest} fitRequest={fitRequest} showGrid={controls.showGrid} wireframe={controls.wireframe} showMeshEdges={controls.showMeshEdges} showAxes={controls.showAxes} canTransform={false} tool={controls.tool} label={copy.modelView}
          projection={controls.projection} onProjectionChange={controls.onProjectionChange} navigationPreferences={controls.navigationPreferences} command={controls.command} viewportOwner={controls.viewportOwner} localView={controls.localView} onLocalViewChange={controls.onLocalViewChange} appearance={controls.appearance} onCameraDirection={controls.setCameraDirection} onCameraOrientation={controls.onCameraOrientation} locale={locale}/>
        <CadViewCube view={controls.view} activeView={controls.activeView??null} labels={{top:copy.top,front:copy.front,right:copy.right,back:vCopy.back,left:vCopy.left,bottom:vCopy.bottom,home:copy.iso}} cameraDirection={controls.cameraDirection} cameraOrientation={controls.cameraOrientation} onView={controls.changeView}/>
        <CadViewportState controls={controls} copy={vCopy} model={result.model} selectedId={selectedId} selectedIds={selectedIds} objectLabels={objectLabels}/>
      </div>
      <CadBlenderSearch controls={controls} copy={bCopy} actions={cadViewerActions(controls,vCopy,bCopy)}/>
    </> : null}
  </section>;
}
