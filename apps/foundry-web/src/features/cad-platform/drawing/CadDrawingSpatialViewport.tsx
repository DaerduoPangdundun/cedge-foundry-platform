import type {CadDrawingSpatialSnap} from './CadDrawingCanvas';
import type {CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';
import {CadDrawingSpatialAnnotations} from './CadDrawingSpatialAnnotations';
import type {CadViewportProjectionFrame} from '../viewport/cadViewportContracts';
import {cadDrawingGridScale} from './cadDrawingGrid';
import {Button} from '@blueprintjs/core';
import {useMemo,useState,useCallback,useEffect,useRef,type KeyboardEvent} from 'react';
import type {CadViewportPlaneInput} from '../viewport/cadViewportPlaneInput';
import {CadModelViewport} from '../viewport/CadModelViewport';
import {CadViewCube} from '../viewport/CadViewCube';
import {useCadViewportControls} from '../viewport/useCadViewportControls';
import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingSpatialDisplay} from './cadDrawingSpatialDisplay';

export type CadDrawingSpatialNavigationRequest={sequence:number;kind:'frame-selected'|'box-select'};
type Props={navigationRequest?:CadDrawingSpatialNavigationRequest;snap:CadDrawingSpatialSnap|null;referencePaths?:readonly CadDraftSnapPath[];previewEntities:readonly CadDrawingEntity[];measurement:string;drawingEnabled:boolean;drawingPending:boolean;onZoom:(zoom:number)=>void;onPoint:CadViewportPlaneInput['onPoint'];onDrawingKey:(event:KeyboardEvent<HTMLElement>,released?:boolean)=>void;document:CadDrawingDocument;hiddenIds:readonly string[];selectedIds:string[];onSelect:(ids:string[])=>void;onPlan:()=>void;locale:string;showGrid:boolean;fitRequest:number};
export function CadDrawingSpatialViewport({navigationRequest,snap,referencePaths,previewEntities,measurement,drawingEnabled,drawingPending,onZoom,onPoint,onDrawingKey,document,hiddenIds,selectedIds,onSelect,onPlan,locale,showGrid,fitRequest}:Props){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const display=useMemo(()=>{
  try{
   const replacements=new Map(previewEntities.map(entity=>[entity.id,entity])),authored=new Set(document.entities.map(entity=>entity.id));
   const entities=[...document.entities.map(entity=>replacements.get(entity.id)??entity),...previewEntities.filter(entity=>!authored.has(entity.id))];
   const drawing={...document,entities},value=cadDrawingSpatialDisplay(drawing,hiddenIds,referencePaths);
   value.model={...value.model,lineSegments:value.model.lineSegments?.map(line=>replacements.has(line.id)?{...line,color:0x137cbd}:line)};
   return {value,error:'',drawing};
  }
  catch(error){return {value:null,error:error instanceof Error?error.message:String(error),drawing:document};}
 },[document,hiddenIds,previewEntities,referencePaths]);
 const ids=useMemo(()=>display.value?[...(display.value.model.lineSegments??[]),...(display.value.model.pointSets??[])].map(item=>item.id).filter(id=>document.entities.some(entity=>entity.id===id)):[],[display,document]);
 const selected=selectedIds.filter(id=>ids.includes(id)),active=selected.at(-1)??'';
 const controls=useCadViewportControls(active,id=>onSelect(id?[id]:[]),!!display.value,{selectedIds:selected,availableIds:ids,transformControls:false,transformToolsEnabled:false});
 const lastNavigationSequence=useRef(navigationRequest?.sequence);
 const {send}=controls;
 useEffect(()=>{
  if(!navigationRequest||lastNavigationSequence.current===navigationRequest.sequence)return;
  lastNavigationSequence.current=navigationRequest.sequence;
  send(navigationRequest.kind);
 },[navigationRequest,send]);
 const [projectionFrame,setProjectionFrame]=useState<{owner:string;frame:CadViewportProjectionFrame}|null>(null);
 const receiveProjectionFrame=useCallback((frame:CadViewportProjectionFrame,owner:string|undefined)=>{if(owner===controls.viewportOwner&&controls.isFocusOwnerCurrent())setProjectionFrame({owner,frame});},[controls.viewportOwner,controls.isFocusOwnerCurrent]);
 return <div className="cad-native-model-stage cad-drawing-spatial-viewport" data-testid="cad-drawing-spatial-viewport" ref={controls.focusTargetRef} tabIndex={0}
  style={{position:'absolute',top:0,left:0,right:0,bottom:32,height:'auto',minHeight:0,background:'#f7f8fa'}} onKeyDown={event=>{
   event.stopPropagation();
   if(event.key==='Escape'&&!drawingPending){event.preventDefault();onPlan();return;}
   if(event.code==='KeyB'&&!drawingEnabled&&!drawingPending&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.repeat&&!event.nativeEvent.isComposing&&event.nativeEvent.keyCode!==229){
    event.preventDefault();
    send('box-select');
    return;
   }
   if((event.code.startsWith('Numpad')&&!(event.code==='NumpadDecimal'&&drawingEnabled))||event.code==='Home')controls.onStageKeyDown(event);
   else onDrawingKey(event);
  }} onKeyUp={event=>{event.stopPropagation();onDrawingKey(event,true);}}>
  {display.value&&<CadModelViewport onProjectionFrame={receiveProjectionFrame} planeInput={{enabled:drawingEnabled,onPoint,onZoom,gridStep:zoom=>cadDrawingGridScale(zoom).step}} vectorFallback model={display.value.model} selectedId={active} selectedIds={selected} onSelect={id=>onSelect(ids.includes(id)?[id]:[])} onSelectionChange={selection=>onSelect(selection.filter(id=>ids.includes(id)))}
   view={controls.view} viewRequest={controls.viewRequest} fitRequest={fitRequest+controls.fitRequest} showGrid={showGrid} showAxes wireframe canTransform={false} tool="select"
   label={t('二维图纸空间观察','Spatial drawing view')} appearance="light" projection={controls.projection} onProjectionChange={controls.onProjectionChange}
   navigationPreferences={controls.navigationPreferences} command={controls.command} viewportOwner={controls.viewportOwner}
   onCameraDirection={controls.setCameraDirection} onCameraOrientation={controls.onCameraOrientation} locale={locale}/>}
  <div style={{position:'absolute',left:8,top:8,zIndex:12,display:'flex',gap:4}}>
   <Button small text={controls.projection==='perspective'?t('透视','Perspective'):t('正交','Orthographic')} onClick={controls.toggleProjection}/>
  </div>
  {measurement&&<p data-testid="cad-drawing-spatial-measurement" style={{position:'absolute',left:8,top:40,zIndex:12,margin:0,color:'#40596b',pointerEvents:'none'}}>{measurement}</p>}
  {projectionFrame?.owner===controls.viewportOwner&&<CadDrawingSpatialAnnotations snap={snap} document={display.drawing} frame={projectionFrame.frame} hiddenIds={hiddenIds} selectedIds={selectedIds} locale={locale}/>}
  <CadViewCube view={controls.view} activeView={controls.activeView??null} cameraDirection={controls.cameraDirection} cameraOrientation={controls.cameraOrientation} onView={controls.changeView}
   labels={{top:t('俯视','Top'),front:t('前视','Front'),right:t('右视','Right'),back:t('后视','Back'),left:t('左视','Left'),bottom:t('仰视','Bottom'),home:t('等轴测','Isometric')}}/>
  {(display.error||display.value&&display.value.partialCurves>0)&&<p role="status" style={{position:'absolute',bottom:8,left:8,right:8,zIndex:12,margin:0,color:'#64717d',fontSize:11}}>
   {display.error||t('部分曲线显示尚未完全细化，可返回绘图平面核对。','Some curve display paths are partially refined. Inspect their details in the drawing plane.')}
  </p>}
 </div>;
}
