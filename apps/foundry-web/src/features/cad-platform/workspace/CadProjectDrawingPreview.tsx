import { Button, Callout, Spinner } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {CadSourceDisplayNotices, type CadSourceDisplayNotice} from '../source/CadSourceDisplayNotices';
import './CadProjectDrawingPreview.css';
import type { CadDrawingPreviewController } from "./useCadDrawingPreview";
import type { CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";
import {cadProjectDrawingIdentity} from "../modeling/cadProjectDrawingIdentity";
import type {CadProjectDrawing} from "../modeling/cadModelingContracts";
import {cadSourceDrawingMatches} from '../source/cadSourceDrawingIdentity';
import type {CadSourceDrawingViewportProps} from '../source/CadSourceDrawingViewport';
import type {CadAreaBoundaryPresentation,CadPreviewFocusResult} from '../../../shared/cad-preview/contracts';
import {cadSourceFocusLabel} from './cadSourceFocus';
import {createCadDeferredView} from '../loading/createCadDeferredView';
const CadSourceDrawingViewport=createCadDeferredView<CadSourceDrawingViewportProps>(()=>import('../source/CadSourceDrawingViewport').then(module=>({default:module.CadSourceDrawingViewport})));
import type {CadSourcePresentation} from "./useCadSourcePresentation";
const loadDrawingPreview = () => import("../../agent-studio/editor/AgentRunCadPreview").then(module => ({ default: module.AgentRunCadPreview }));
const DrawingPreview = lazy(loadDrawingPreview);
export type CadSourceFocus={fileKey:string;sourceSha256:string;handle:string;memberHandle?:string;contextHandles?:readonly string[];edge?:import('#shared/agents').CadWallSourceSegmentEndpoints;edgeRanges?:readonly import('#shared/agents').CadWallEdgeRange[];areaBoundary?:CadAreaBoundaryPresentation;areaScope?:AbortSignal;sequence:number};
export type CadSourceFocusStatus = CadPreviewFocusResult | 'loading' | 'preview-failed';
export type CadSourceFocusFeedback = {focus:CadSourceFocus;status:CadSourceFocusStatus};

export function CadProjectDrawingPreview({ drawing, presentation, copy, focus, onClearFocus, onOpenAvailable, onMeasureEntity, onFocusResult,locale='en-US' }: { drawing: CadDrawingPreviewController; presentation:CadSourcePresentation;locale?:string; copy: CadWorkspaceCopy; focus?:CadSourceFocus|null; onClearFocus?:()=>void; onOpenAvailable?:()=>void; onMeasureEntity?:(file:CadProjectDrawing,handle:string,rootInsertHandle?:string)=>void;onFocusResult?:(feedback:CadSourceFocusFeedback)=>void }) {
  const visibleFocus=drawing.drawing&&focus&&!focus.areaScope?.aborted&&focus.fileKey===cadProjectDrawingIdentity(drawing.drawing.file)&&focus.sourceSha256===drawing.drawing.file.sha256&&focus.sourceSha256===drawing.drawing.preview.drawingSourceSha256?focus:undefined;
  const source=drawing.drawing??drawing.verified2D;
  useEffect(()=>{
    if(drawing.busy)void loadDrawingPreview().catch(()=>undefined);
  },[drawing.busy]);
  const noticeScope=useMemo(()=>({}),[source]);
  const [noticeTarget,setNoticeTarget]=useState<HTMLDivElement|null>(null);
  const availability=drawing.drawing?.sourceDisplay;
  const binding=availability?.kind==='ready'?availability.binding:null;
  const bindingMatches=!drawing.busy&&!!source&&!!binding&&cadSourceDrawingMatches({...source,binding});
  const isPartial=source?.preview.kind==='cad_partial_scene';
  const canViewSource=bindingMatches&&presentation.canView3D===true;
  const in3d=canViewSource&&presentation.mode==='3d';
  const unavailableReason=availability?.kind==='unavailable'?{
    legacy_scene:copy.source3dLegacy,inspection_unavailable:copy.source3dInspectionUnavailable,
    unknown_units:copy.source3dUnitsUnknown,unit_conflict:copy.source3dUnitsConflict
  }[availability.reason]:binding&&!bindingMatches&&!drawing.busy?copy.sourceChanged:undefined;
  const measureEntity=source?.preview.kind==='cad_scene'&&drawing.drawing&&!drawing.busy&&source.file.sha256===source.preview.drawingSourceSha256&&onMeasureEntity
    ?(handle:string,rootInsertHandle?:string)=>rootInsertHandle?onMeasureEntity(source.file,handle,rootInsertHandle):onMeasureEntity(source.file,handle):undefined;
  const coverageNotice = isPartial ? (locale.startsWith('zh')
    ? '此源图不完整，仅供查看可用部分，不可用于完整算量。'
    : 'This source drawing is incomplete. Available parts are view-only and must not be used for complete quantities.') : undefined;
  const notices: CadSourceDisplayNotice[] = [{
    id: 'style', version: copy.readonlySource, label: copy.sourceNoticeStyle,
    intent: 'primary', details: copy.readonlySource,
  }];
  if (coverageNotice) notices.push({
    id: 'partial', version: coverageNotice, label: copy.sourceNoticePartial,
    intent: 'warning', details: coverageNotice,
  });
  if (unavailableReason) notices.push({
    id: 'issue', version: unavailableReason, label: copy.sourceNoticeIssue,
    intent: 'warning', details: unavailableReason,
  });
  if (source && (source.preview.kind === 'cad_scene' || source.preview.kind === 'cad_partial_scene')) {
    const counts = [
      {id: 'entities', label: copy.sourceNoticeEntities, value: source.preview.modelEntityCount},
      {id: 'layers', label: copy.sourceNoticeLayers, value: source.preview.layerCount},
    ];
    for (const count of counts) {
      if (!Number.isSafeInteger(count.value) || count.value < 0) continue;
      const message = `${count.label} ${count.value}`;
      notices.push({id: count.id, version: message, label: message, intent: 'primary', details: message});
    }
  }
  return <div className="cad-native-project-drawing" data-testid="cad-project-drawing">
    {drawing.busy&&!source ? <div className="cad-native-direct-loading" role="status"><Spinner size={24} /><span>{copy.loading}</span><Button small minimal icon="cross" text={copy.close} aria-label={copy.close} onClick={()=>{onClearFocus?.();drawing.clear();}} /></div> : null}
    {drawing.error ? <Callout intent="danger" icon="error">{drawing.error}{drawing.partialDisplay?<div><Button small text={locale.startsWith('zh')?'\u67e5\u770b\u53ef\u7528\u90e8\u5206':'View available parts'} disabled={!drawing.partialDisplay.canOpen} onClick={onOpenAvailable??(()=>void drawing.partialDisplay?.open())}/>{!drawing.partialDisplay.canOpen?<p>{locale.startsWith('zh')?'\u539f\u4efb\u52a1\u505c\u6b62\u72b6\u6001\u672a\u786e\u8ba4\uff0c\u6682\u4e0d\u80fd\u542f\u52a8\u90e8\u5206\u67e5\u770b\u3002':'The original task has no confirmed stop; partial viewing cannot start yet.'}</p>:null}</div>:null}</Callout> : null}
    {source ? <>
      <div className="cad-native-source-bar cad-source-header"><strong title={source.file.name}>{source.file.name}</strong>
        <div className="cad-source-header-notices" data-testid="cad-source-header-notices" ref={setNoticeTarget}>
          {!in3d?<CadSourceDisplayNotices scope={noticeScope} notices={notices} dismissLabel={copy.sourceNoticeDismiss} restoreLabel={copy.sourceNoticeRestore}/>:null}
        </div>
        <code title={source.file.sha256}>{source.file.sha256.slice(0, 12)}</code>
        {drawing.verified2D?<span role="status" data-testid="cad-source-units-pending">{copy.sourceUnitsChecking}</span>:null}
        {visibleFocus?<><span role="status" data-testid="cad-source-focus">{visibleFocus.areaBoundary
          ?(locale.startsWith('zh')?(visibleFocus.areaBoundary.closures.length?'复核边界 · 橙色虚线为推断补缝':'复核边界'):(visibleFocus.areaBoundary.closures.length?'Review boundary · dashed orange inferred closure':'Review boundary'))
          :`${copy.source} · ${cadSourceFocusLabel(visibleFocus.handle,visibleFocus.contextHandles)}`}</span><Button small minimal icon="cross" aria-label={copy.clearSourceFocus} onClick={onClearFocus}/></>:null}
        <div className="cad-source-header-actions">{canViewSource?<><Button small active={!in3d} text={copy.drawingView} onClick={()=>presentation.select('2d')}/><Button small active={in3d} text={copy.modelView} onClick={()=>presentation.select('3d')}/></>:null}
        <Button small minimal icon="zoom-to-fit" aria-label={copy.fit} onClick={()=>{onClearFocus?.();drawing.fit();}} /><Button small minimal icon="cross" aria-label={copy.close} onClick={()=>{onClearFocus?.();drawing.clear();}} /></div></div>
      <Suspense fallback={<div className="cad-native-direct-loading" role="status"><Spinner size={24} /></div>}>
        {in3d&&binding?<CadSourceDrawingViewport locale={locale} {...source} binding={binding} fitRequest={drawing.fitRequest} copy={copy} noticeTarget={noticeTarget} coverageNotice={coverageNotice}/>:<DrawingPreview key={`${source.resultId}:${drawing.fitRequest}`} preview={source.preview} focusHandle={visibleFocus?.handle} focusMemberHandle={visibleFocus?.memberHandle} focusRevision={visibleFocus?.sequence}
          presentation={visibleFocus&&(visibleFocus.contextHandles?.length||visibleFocus.edge||visibleFocus.areaBoundary)?{focusHandles:[...(visibleFocus.contextHandles??[])],sourceEdge:visibleFocus.edge,sourceEdgeRanges:visibleFocus.edgeRanges,sourceAreaBoundary:visibleFocus.areaBoundary}:undefined} onMeasureEntity={measureEntity}
          onFocusResult={visibleFocus&&onFocusResult?status=>onFocusResult({focus:visibleFocus,status}):undefined} coverageNotice={null} embedded pickObjects />}
      </Suspense>
    </> : null}
  </div>;
}
