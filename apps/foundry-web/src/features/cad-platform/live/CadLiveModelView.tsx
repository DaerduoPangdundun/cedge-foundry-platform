import {AnchorButton,Button,Callout,Icon,Spinner} from "@blueprintjs/core";
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {useI18n} from "../../../i18n/context";
import {cadWorkspacePath} from "../../../shared/cad-workspace-route";
import {cadWorkspaceCopy} from "../i18n/cadWorkspaceCopy";
import {cadLiveCopy} from "./cadLiveCopy";
import {CadModelViewport} from "../viewport/CadModelViewport";
import {CadViewportNavigationWidget} from "../viewport/CadViewportNavigationWidget";
import type {CadViewportGizmoDrag} from "../viewport/cadViewportGizmoDrag";
import {cadViewportCopy} from "../i18n/cadViewportCopy";
import {useCadViewportObjectVisibility} from '../viewport/useCadViewportObjectVisibility';
import {useCadViewportControls} from "../viewport/useCadViewportControls";
import {CadBlenderOutliner} from '../workspace/CadBlenderOutliner';
import {CadBlenderPanelResizer,useCadBlenderLayout} from '../workspace/useCadBlenderLayout';
import {cadViewportModelObjectIds} from '../viewport/cadViewportModelObjectIds';
import {CadViewportToolbar} from "../viewport/CadViewportToolbar";
import {CadViewportProperties,CadViewportState} from "../viewport/CadViewportInfo";
import {cadBlenderCopy} from "../i18n/cadBlenderCopy";
import {cadEditorCopy,cadEditorObjectName} from "../i18n/cadEditorCopy";
import {cadViewerContextActions,useCadViewportContextMenu,CadBlenderMenus,CadBlenderTools,CadBlenderTasks,CadBlenderSearch,cadViewerActions} from "../viewport/CadViewportWorkbench";
import {useCadLiveModel} from "./useCadLiveModel";
import {cadCameraPathCopy,CadSceneCameraPreview,useCadCameraPathPlayback} from '../viewport/CadCameraPathPlayback';
import "./CadLiveModelView.css";

/** Displays accepted CAD-service geometry. Opening or reconnecting this page never compiles a model. */
export function CadLiveModelView({projectId,projectName,sessionId}:{projectId:string|null;projectName:string;sessionId:string}){
  const {locale}=useI18n(),copy=cadWorkspaceCopy(locale),liveCopy=cadLiveCopy(locale),live=useCadLiveModel(projectId,sessionId);
  const owner=useMemo(()=>({key:JSON.stringify([projectId,sessionId])}),[projectId,sessionId]);
  const modelMatchesOwner=live.session?.projectId===projectId&&live.session?.liveSessionId===sessionId;
  const visibleModel=modelMatchesOwner?live.model:null,visibleSession=modelMatchesOwner?live.session:null,visibleEvents=modelMatchesOwner?live.events:[];
  const cameraPath=visibleSession?.cameraPath;
  const cameraCopy=cadCameraPathCopy(locale);
  const cameraPathPlayback=useCadCameraPathPlayback(cameraPath,JSON.stringify([owner.key,live.modelId]));
  const cameraPreview=Boolean(visibleModel&&cameraPathPlayback.motion);
  const navigationGizmoSource=useRef<CadViewportGizmoDrag|null>(null);
  const [selection,setSelection]=useState<{owner:typeof owner;ids:string[];activeId:string;initialized:boolean}>(),[copied,setCopied]=useState("");
  const availableIds=useMemo(()=>modelMatchesOwner?cadViewportModelObjectIds(live.model):[],[live.model,modelMatchesOwner]);
  const available=useMemo(()=>new Set(availableIds),[availableIds]);
  const committed=useRef({owner,model:live.model,available,modelMatchesOwner});
  useLayoutEffect(()=>{committed.current={owner,model:live.model,available,modelMatchesOwner};});
  const rawSelectedIds=useMemo(()=>selection?.owner===owner?selection.ids.filter(id=>available.has(id)):[],[selection,owner,available]);
  const canPublish=()=>committed.current.owner===owner&&committed.current.model===live.model&&committed.current.modelMatchesOwner;
  const publishSelection=(ids:readonly string[],activeId:string,source:'viewport'|'outliner'|'visibility')=>{
    if(!canPublish())return;
    const valid=Array.from(new Set(ids)).filter(id=>committed.current.available.has(id));
    setSelection(previous=>{
      if(!canPublish())return previous;
      const previousActive=previous?.owner===owner?previous.activeId:'';
      if(source==='viewport'&&activeId&&activeId!==previousActive&&!visibility.isVisible(activeId))return previous;
      const accepted=valid.filter(id=>visibility.isVisible(id));
      const active=committed.current.available.has(activeId)?activeId:'';
      return {owner,ids:accepted,activeId:active,initialized:true};
    });
  };
  const visibility=useCadViewportObjectVisibility({scope:owner.key,ids:availableIds,selectedIds:rawSelectedIds,activeId:selection?.owner===owner?selection.activeId:'',onSelectionChange:(ids,active)=>publishSelection(ids,active,'visibility')});
  const hidden=new Set(visibility.hiddenIds),selectedIds=rawSelectedIds.filter(id=>!hidden.has(id));
  const selectedId=selection?.owner===owner&&available.has(selection.activeId)?selection.activeId:'';
  const onSelectionChange=(ids:readonly string[],activeId:string)=>publishSelection(ids,activeId,'viewport');
  const changeVisibility=(action:'hide-selected'|'hide-unselected'|'show-all')=>{
    if(!canPublish()||!visibility.isCurrent())return false;
    return action==='hide-selected'?visibility.hideSelected():action==='hide-unselected'?visibility.hideUnselected():visibility.showAll();
  };
  const onSelect=(id:string)=>onSelectionChange(id?[id]:[],id||selectedId);
  const viewport=useCadViewportControls(selectedId,onSelect,Boolean(visibleModel),{ownerKey:owner.key,selectedIds,availableIds:visibility.visibleIds,selectionEnabled:true,visibilityActions:{hideSelected:()=>changeVisibility('hide-selected'),hideUnselected:()=>changeVisibility('hide-unselected'),showAll:()=>changeVisibility('show-all'),canHideSelected:visibility.canHideSelected,canHideUnselected:visibility.canHideUnselected,canShowAll:visibility.canShowAll,hiddenCount:visibility.hiddenIds.length}}),viewportCopy=cadViewportCopy(locale);
  const [showTree,setShowTree]=useState(()=>typeof window==="undefined"||window.innerWidth>=760),[focus,setFocus]=useState(false);
  const {showProperties,setShowProperties}=viewport,bcopy=cadBlenderCopy(locale);
  const actions=cadViewerActions(viewport,viewportCopy,bcopy).map(action=>cameraPreview?{...action,disabled:true}:action);
  const exitCameraPreview=()=>{
    cameraPathPlayback.exit();
    viewport.captureFocusLease()?.target.focus({preventScroll:true});
  };
  const layout=useCadBlenderLayout(`live:${projectId??''}`);
  const toggleTree=()=>{
    setFocus(false);
    setShowTree(value=>!value);
  };
  const toggleProperties=()=>{
    setFocus(false);
    setShowProperties(value=>!value);
  };
  const contextMenu=useCadViewportContextMenu({...viewport,actions:cadViewerContextActions(viewport,viewportCopy,bcopy),isDarkTheme:viewport.appearance==='dark'});
  const components=visibleModel?.parameters.components??[],selected=components.find(component=>component.id===selectedId);
  const objectLabels=useMemo(()=>new Map((visibleModel?.parameters.components??[]).map((component,index)=>[component.id,`${cadEditorObjectName(component,locale)} ${index+1}`])),[visibleModel,locale]);
  const outlinerItems=useMemo(()=>components.map(component=>({id:component.id,label:objectLabels.get(component.id)??component.id,kind:component.kind==='primitive'?component.primitive:component.kind,detail:component.id})),[components,objectLabels]);
  useEffect(()=>{
    setSelection(previous=>{
      if(committed.current.owner!==owner||committed.current.model!==live.model)return previous;
      const sameOwner=previous?.owner===owner,initialized=sameOwner&&previous.initialized;
      if(!initialized&&live.model&&modelMatchesOwner){const first=components.find(component=>available.has(component.id))?.id??availableIds[0]??'';return {owner,ids:first?[first]:[],activeId:first,initialized:true};}
      const ids=sameOwner?previous.ids.filter(id=>available.has(id)):[],activeId=sameOwner&&available.has(previous.activeId)?previous.activeId:'';
      if(sameOwner&&ids.length===previous.ids.length&&ids.every((id,index)=>id===previous.ids[index])&&activeId===previous.activeId)return previous;
      return {owner,ids,activeId,initialized:Boolean(initialized)};
    });
  },[owner,live.model,modelMatchesOwner,available,availableIds]);
  const phase=visibleSession?.status??"waiting",loading=phase==="ready"&&visibleSession?.modelId!==live.modelId;
  const unavailable=live.connection==="unavailable";
  const status=unavailable?liveCopy.unavailable:live.connection==="connecting"?liveCopy.connecting
    :live.connection==="reconnecting"?liveCopy.reconnecting:loading?liveCopy.loading:liveCopy[phase];
  const active=!unavailable&&(loading||["waiting","validating","building"].includes(phase));
  return <div className="cad-native-section cad-live-section"><section className={`cad-native-workspace cad-blender-workspace cad-live-workspace is-modeling${viewport.appearance==="dark"?" bp6-dark":""}`} data-testid="cad-live-view" data-cad-appearance={viewport.appearance}
    data-model-id={visibleModel?live.modelId:""} data-model-sha256={visibleModel?live.modelSha256:""} aria-label={liveCopy.title}>
    <div className="cad-native-titlebar"><div className="cad-live-title-main"><Icon icon="cube"/><strong>{liveCopy.title}</strong>
      <CadBlenderMenus actions={actions} controls={viewport} copy={bcopy} mode={bcopy.readonly}/>
      <span className="cad-native-title-divider"/><span className="cad-live-title-name" title={visibleSession?.title||projectName}>{visibleSession?.title||projectName}</span></div>
      <div className="cad-native-title-actions"><span className={`cad-live-connection is-${live.connection}`}><i/>{live.connection==="live"?liveCopy.connection:live.connection==="unavailable"?viewportCopy.accessUnavailable:liveCopy.connecting}</span>
        <Button minimal small icon="panel-table" title={copy.showTree} aria-label={copy.showTree} aria-pressed={showTree} onClick={toggleTree}/>
        <Button minimal small icon="properties" title={copy.showProperties} aria-label={copy.showProperties} aria-pressed={showProperties} onClick={toggleProperties}/>
        <Button minimal small icon="fullscreen" title={copy.clean} aria-label={copy.clean} aria-pressed={focus} onClick={()=>setFocus(value=>!value)}/>
        <Button minimal small icon="link" text={copied||liveCopy.copyLink} onClick={async()=>{
          try{await navigator.clipboard.writeText(window.location.href);setCopied(liveCopy.copied);}
          catch{setCopied(liveCopy.copyFailed);}
        }}/><AnchorButton minimal small icon="folder-open" text={copy.title} href={cadWorkspacePath(projectId)}/></div>
    </div>
    <div className="cad-live-toolbar"><div className="cad-live-phase" role="status" data-testid="cad-live-status" data-status={unavailable?"unavailable":loading?"loading":phase}>
      {active?<Spinner size={15}/>:<Icon icon={phase==="failed"||unavailable?"error":"tick-circle"} intent={phase==="failed"||unavailable?"warning":"success"}/>}<strong>{status}</strong>
      {visibleModel&&["building","validating","failed"].includes(phase)?<span>{liveCopy.retained}</span>:null}</div>
      {!cameraPreview?<CadViewportToolbar compactHeader controls={viewport} copy={viewportCopy} legacy={copy} hasModel={Boolean(visibleModel)} selectedId={selectedId}/>:null}
      {visibleModel&&cameraPath&&!cameraPreview?<Button small icon="play" text={cameraPath.keyframes.length>1?cameraCopy.play:cameraCopy.preview}
        title={cameraPath.name} onClick={cameraPathPlayback.play}/>:null}
    </div>
    <div className={`cad-live-body${!showTree||focus?" is-tree-hidden":""}${!showProperties||focus?" is-properties-hidden":""}`} style={layout.style}>
      {!focus&&(showTree||showProperties)?<CadBlenderPanelResizer layout={layout} copy={bcopy} split={showTree&&showProperties}/>:null}
      <aside className="cad-native-tree-pane cad-live-activity">
        <CadBlenderOutliner key={owner.key} copy={bcopy} items={outlinerItems} selectedId={selectedId} selectedIds={selectedIds}
          onSelect={id=>publishSelection(id?[id]:[],id,'outliner')}
          onSelectionChange={(ids,activeId)=>publishSelection(ids,activeId,'outliner')}
          onHideSelection={request=>{if(canPublish()&&visibility.isCurrent())visibility.hideObjects(request);}} onShowAll={()=>{if(canPublish()&&visibility.isCurrent())visibility.unhideAll();}} hiddenIds={visibility.hiddenIds} disabled
          onVisibility={id=>{if(canPublish()&&visibility.isCurrent())visibility.toggle(id);}}/>
      </aside>
      <main ref={viewport.focusTargetRef} className="cad-native-model-stage cad-live-stage" tabIndex={0} aria-label={copy.modelView}
        onContextMenu={cameraPreview?event=>event.preventDefault():contextMenu.onContextMenu} onKeyDown={event=>{
          if(!cameraPreview){viewport.onStageKeyDown(event);return;}
          if(event.key==='Escape'){event.preventDefault();exitCameraPreview();}
          event.stopPropagation();
        }}>
        {!cameraPreview?<>{contextMenu.element}<CadBlenderTools controls={viewport} copy={viewportCopy} bcopy={bcopy}/></>:null}
        <CadModelViewport model={visibleModel} selectedId={selectedId} selectedIds={selectedIds} onSelect={onSelect} onSelectionChange={onSelectionChange} hiddenIds={visibility.hiddenIds} onVisibilityAction={changeVisibility} view={viewport.view} viewRequest={viewport.viewRequest} fitRequest={viewport.fitRequest} showGrid={viewport.showGrid} wireframe={viewport.wireframe} showMeshEdges={viewport.showMeshEdges} label={copy.modelView} onCameraDirection={viewport.setCameraDirection} onCameraOrientation={viewport.onCameraOrientation}
          sceneCameraMotion={cameraPreview?cameraPathPlayback.motion:undefined} navigationGizmoSource={navigationGizmoSource}
          projection={viewport.projection} onProjectionChange={viewport.onProjectionChange} navigationPreferences={viewport.navigationPreferences} tool={viewport.tool} showAxes={viewport.showAxes} command={viewport.command} viewportOwner={viewport.viewportOwner} localView={viewport.localView} onLocalViewChange={viewport.onLocalViewChange} appearance={viewport.appearance}/>
        {cameraPreview?<CadSceneCameraPreview locale={locale} playback={cameraPathPlayback} onExit={exitCameraPreview}/>:<>
          <CadViewportNavigationWidget controls={viewport} copy={viewportCopy} source={navigationGizmoSource}
            disabled={!visibleModel} onCamera={cameraPath?cameraPathPlayback.play:undefined} cameraLabel={cameraCopy.preview}/>
          <CadViewportState controls={viewport} copy={viewportCopy} model={visibleModel} selectedId={selectedId} selectedIds={selectedIds} objectLabels={objectLabels}/>
        </>}
        {!visibleModel?<div className="cad-live-empty">{unavailable?<Callout intent="warning" icon="lock">{liveCopy.unavailable}<Button small text={copy.retry} onClick={live.retry}/></Callout>
          :<><Icon icon="cube" size={40}/><h2>{status}</h2><p>{liveCopy.waitingHint}</p>{live.connection==="reconnecting"?<Button small text={copy.retry} onClick={live.retry}/>:null}</>}</div>:null}
      </main>
      <aside className="cad-native-property-pane cad-live-properties"><div className="cad-native-pane-heading"><strong>{copy.properties}</strong><Icon icon="properties"/></div>
        {visibleModel?<section className="cad-native-property-section"><div className="cad-native-section-label">{copy.latest}</div>
          <dl className="cad-native-property-list"><div><dt>{copy.volume}</dt><dd data-testid="cad-model-volume">{visibleModel.geometry.volumeM3.toLocaleString(locale,{maximumFractionDigits:6})} m³</dd></div>
            <div><dt>{copy.solids}</dt><dd>{visibleModel.geometry.solidCount}</dd></div><div><dt>{copy.components}</dt><dd>{components.length}</dd></div></dl>
          <span className="cad-native-review-status"><Icon icon="annotation" size={12}/>{copy.review}</span></section>:null}
        {selected?<section className="cad-native-property-section"><strong>{cadEditorObjectName(selected,locale)}</strong><code className="cad-live-component-id">{selected.id}</code>
          <dl className="cad-native-property-list">{selected.kind!=="primitive"?<><div><dt>{copy.height}</dt><dd>{selected.height} m</dd></div><div><dt>{copy.base}</dt><dd>{selected.base} m</dd></div></>:(["size","radius","depth","minorRadius"] as const).filter(field=>selected[field]!==undefined).map(field=><div key={field}><dt>{cadEditorCopy(locale)[field]}</dt><dd>{selected[field]} m</dd></div>)}
            {selected.kind==="wall"?<div><dt>{copy.thickness}</dt><dd>{selected.thickness} m</dd></div>:null}</dl></section>:null}
        <CadViewportProperties copy={viewportCopy} model={visibleModel} selectedId={selectedId} selectedIds={selectedIds} objectLabels={objectLabels} modelIdentity={visibleModel?live.modelId:undefined}/>
        {visibleSession?<section className="cad-native-property-section cad-live-expiry"><span>{liveCopy.expires}</span><time dateTime={visibleSession.expiresAt}>{new Date(visibleSession.expiresAt).toLocaleTimeString(locale)}</time></section>:null}
      </aside>
    </div>
    <CadBlenderTasks title={bcopy.tasks}>        <ol aria-label={liveCopy.history}>{visibleEvents.map(event=><li key={event.sequence} data-live-sequence={event.sequence} data-live-phase={event.status}>
          <i className={`is-${event.status}`}/><div><strong>{liveCopy[event.status]}</strong><time dateTime={event.at}>{new Date(event.at).toLocaleTimeString(locale)}</time></div>
        </li>)}</ol>
{!visibleEvents.length?<span>{bcopy.noTasks}</span>:null}</CadBlenderTasks>
    <CadBlenderSearch controls={viewport} copy={bcopy} actions={actions}/>
    <footer className="cad-native-statusbar">
      <span>{projectName}</span>
      <span>WCS · m</span>
      <span>{components.length} {copy.components}</span>
      <span data-testid="cad-live-user-hidden">{viewportCopy.userHidden}: {visibility.hiddenIds.length}</span>
      <div title={`${bcopy.mouse} ? ${liveCopy.readonly}`}>{bcopy.mouse} ? {liveCopy.readonly}</div>
    </footer>
  </section></div>;
}
