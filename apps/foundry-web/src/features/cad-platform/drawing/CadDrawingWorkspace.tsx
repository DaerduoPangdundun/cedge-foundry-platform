import {cadBlockPick,cadInsertBlock,type CadBlockInsert,type CadBlockStamp} from './cadDrawingBlocks';
import type {CadDrawingSpatialSnap} from './CadDrawingCanvas';
import {CadDrawingSpatialViewport,type CadDrawingSpatialNavigationRequest} from './CadDrawingSpatialViewport';
import {cadDrawingFormatNumber} from './cadDrawingNumberFormat';
import {cadSelectSimilar} from '../../../shared/cad-preview/cadSelectSimilar';
import {CadLayerMark,CadLayerTools,cadLayerMatches,useCadLayerMarks,type CadLayerFilter} from '../../../shared/cad-preview/CadLayerTools';
import {cadDrawingControlBezierEditCandidateAsync,cadDrawingAssertControlBezierEditCandidate,cadDrawingAcknowledgeControlBezierEditCommit,cadDrawingObserveControlBezierEditCandidate,cadDrawingPublishControlBezierEditCandidate,type CadDrawingControlBezierEditCandidate,type CadDrawingBezierEdit} from './cadDrawingControlBezierEditPublication';
import {cadDrawingBezierNodes} from './cadDrawingBezier';
import {cadDrawingEllipseClosed} from './cadDrawingEllipse';
import {CadDrawingEllipseIcon} from './CadDrawingEllipseSvg';
import {useCadDraftObjectVisibility} from '../drafting/useCadDraftObjectVisibility';
import type {KeyboardEvent as ReactKeyboardEvent} from 'react';
import {CadDrawingCreateRegionDialog} from './CadDrawingCreateRegionDialog';
import {cadDrawingRegionAnalyze} from './cadDrawingRegion';
import {CadDrawingTextDialog} from './CadDrawingTextDialog';
import {cadDrawingAssertControlTransformCandidate,type CadDrawingControlTransformCandidate} from './cadDrawingControlTransformPublication';
import {cadDrawingAssertControlVertexEditCandidate,type CadDrawingControlVertexEditCandidate} from './cadDrawingControlVertexEditPublication';
import {cadDrawingAssertControlOwner,type CadDrawingControlSelection} from './cadDrawingControlSelection';
import {cadDrawingAssertControlFCandidate,cadDrawingControlFPlan,type CadDrawingControlFCandidate,type CadDrawingControlHistoryContext} from './cadDrawingControlFPublication';
import {CadDrawingSnapSettings} from './CadDrawingSnapSettings';
import {cadDrawingSnapKinds,type CadDrawingSnapKind} from './cadDrawingSnapTargets';
import {CadDrawingRegularPolygonIcon} from './CadDrawingRegularPolygonIcon';
import {CadDrawingRadialArrayPanel} from './CadDrawingRadialArrayPanel';
import {CadDrawingRadialArrayIcon} from './CadDrawingRadialArrayIcon';
import {CadDrawingSlotIcon} from './CadDrawingSlotIcon';
import {CadDrawingFilletPanel} from './CadDrawingFilletPanel';
import {CadDrawingExtendPanel} from './CadDrawingExtendPanel';
import {cadDrawingAngularDimensionGeometry} from './cadDrawingAngularDimension';
import {CadDrawingChamferPanel} from './CadDrawingChamferPanel';
import {CadDrawingSubdividePanel} from './CadDrawingSubdividePanel';
import {cadDrawingSubdivideEdgeIndices} from './cadDrawingSubdivide';
import {CadDrawingConnectPanel} from './CadDrawingConnectPanel';
import type {CadDrawingVertexSelectionOperation} from './cadDrawingVertexSelection';
import type {CadDrawingConnectEndpointsResult} from './cadDrawingConnectEndpoints';
import {CadDrawingPathEditPanel} from './CadDrawingPathEditPanel';
import type {CadDrawingPathEditOperation,CadDrawingPathEditResult} from './cadDrawingPathEdit';
import {CadDrawingDissolvePanel} from './CadDrawingDissolvePanel';
import {cadDrawingCanDissolveVertices,type CadDrawingDissolveResult} from './cadDrawingDissolve';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {CadDrawingArrayPanel} from './CadDrawingArrayPanel';
import {CadDrawingRegionMeasurements} from './CadDrawingRegionMeasurements';
import type {CadDrawingBoundaryContour} from './cadDrawingBoundaryTypes';
import {CadDrawingPivotControls} from './CadDrawingPivotControls';
import {cadDrawingResolvePivot,type CadDrawingPivotMode} from './cadDrawingPivot';
import {cadDrawingSplitAtVertex} from './cadDrawingSplit';
import {cadDrawingSetClosed} from './cadDrawingTopology';
import {cadDrawingExtrudeEndpoint} from './cadDrawingExtrude';
import {CadDrawingJoinPanel} from './CadDrawingJoinPanel';
import {CadDrawingOffsetPanel} from './CadDrawingOffsetPanel';
import {CadDrawingArcIcon} from './CadDrawingArcIcon';
import {cadDrawingTrimCurve} from './cadDrawingCurvedTrim';
import {cadDrawingTrimPath} from './cadDrawingPathTrim';
import {CadDrawingTopologyPanel,type CadDrawingTopologyPanelProps} from './CadDrawingTopologyPanel';
import {cadDrawingTopologySelectedVertices} from './cadDrawingTopologySelection';
import {cadDrawingTrimLine} from './cadDrawingTrim';
import {cadDrawingDuplicate,cadDrawingMirror} from './cadDrawingOperations';
import {CadDrawingMeasurementDock,type CadDrawingDockTool,type CadDrawingMeasurementPane} from './CadDrawingMeasurementDock';
import {CadDrawingQuantityReport} from './CadDrawingQuantityReportPanel';
import {Alert, Button, Dialog, HTMLSelect, Icon, InputGroup} from '@blueprintjs/core';
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {CadDraftToolIcon} from '../drafting/CadDraftToolIcon';
import type {CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';
import {CadDrawingCanvas, type CadDrawingSpatialActions, type CadDrawingCanvasProps, type CadDrawingCanvasStatus, type CadDrawingCanvasVertexActions, type CadDrawingTool} from './CadDrawingCanvas';
import {cadDrawingValidatePoint, cadValidateDrawingEntity, cadValidateDrawingDocument, type CadDrawingDocument, type CadDrawingDimension, type CadDrawingEntity, type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingBounds, cadDrawingCreateEntity, type CadDrawingShape} from './cadDrawingGeometry';
import type {CadDrawingCommandTool} from './cadDrawingCommandLine';
import {CadDrawingProperties} from './CadDrawingProperties';
import {CadBlenderProperties,CadBlenderPropertyPanel} from '../workspace/CadBlenderProperties';
import {cadBlenderCopy} from '../i18n/cadBlenderCopy';
import {CadBlenderPanelResizer,type CadBlenderLayout} from '../workspace/useCadBlenderLayout';
import {cadDrawingLayerInk,type CadDrawingAppearance} from './cadDrawingAppearance';
import './CadDrawingWorkspace.css';

const isPointDraftTool=(tool:CadDrawingTool)=>tool!=='select'&&tool!=='vertex'&&tool!=='trim'&&tool!=='text';
const isWorkspacePath=(entity:CadDrawingEntity|undefined):entity is Extract<CadDrawingEntity,{kind:'polyline'|'path'}>=>entity?.kind==='polyline'||entity?.kind==='path';
type RegionDraft={id:string;document:CadDrawingDocument;historyKey:string;contextKey:string;layerId:string;sourceIds:readonly string[]};
type TextDraft={id:string;document:CadDrawingDocument;historyKey:string;contextKey:string;layerId:string;anchor:CadDrawingPoint;height:number};
export type CadDrawingWorkspaceActions={seedEmpty:(drawing:CadDrawingDocument,label:string)=>boolean;startBlock:CadBlockInsert;toggleGrid?:()=>void;canFrameSelected?:boolean;frameSelected?:()=>void;canHideSelected?:boolean;canHideUnselected?:boolean;canShowHidden?:boolean;hideSelected?:()=>void;hideUnselected?:()=>void;showHidden?:()=>void;canCreateRegion:boolean;showCreateRegion:()=>void;canUndoDraft:boolean;canRedoDraft:boolean;undoDraft:()=>boolean;redoDraft:()=>boolean;tool:CadDrawingTool;pending:boolean;canEditSelection:boolean;selectedCount:number;canJoinSelection:boolean;canExtrudeEndpoint:boolean;canSplitPath:boolean;canToggleClosed:boolean;canCloseEndpoints:boolean;canChamferVertex:boolean;canFilletVertex:boolean;canAddAngularDimension:boolean;canSubdivide:boolean;showSubdivide:()=>void;canDissolve:boolean;showDissolve:()=>void;canConvertToPath:boolean;showConvertToPath:()=>void;canReversePath:boolean;showReversePath:()=>void;canConnectEndpoints:boolean;showConnectEndpoints:()=>void;canEditVertices:boolean;canMakeSegment:boolean;makeSegment:()=>void;canSelectVertices:boolean;selectVertices:(operation:CadDrawingVertexSelectionOperation)=>void;canExtend:boolean;showExtend:()=>void;addAngularDimension:()=>void;canSnapCursorToSelection:boolean;canSnapSelectionToCursor:boolean;openPivotMenu:()=>void;openSnapMenu:()=>void;snap:(action:'undo-draft'|'redo-draft'|'cursor-selection'|'cursor-origin'|'selection-cursor')=>void;splitPath:()=>void;toggleClosed:()=>void;closeEndpoints:()=>void;extrude:()=>void;showJoin:()=>void;showOffset:()=>void;showArray:()=>void;showRadialArray:()=>void;showChamfer:()=>void;showFillet:()=>void;isPending:()=>boolean;cancelPending:()=>void;transform:(mode:'translate'|'rotate'|'scale')=>void;setTool:(tool:CadDrawingTool)=>void;selectAll:()=>void;deleteSelection:()=>void;getSelectedIds:()=>string[];fit:()=>void;duplicate:()=>void;boxSelect:()=>void;circleSelect:(options?:{focus?:boolean})=>void;captureFocusLease:()=>{readonly target:HTMLElement;isCurrent:()=>boolean}|null;mirror:(axis:'x'|'y')=>void;showQuantities:()=>void;showNetRegions:()=>void};
export type CadDrawingWorkspaceProps={
 dockTool?:Pick<CadDrawingDockTool,'label'|'icon'>&{open:boolean;setOpen:(open:boolean)=>void};
 appearance?:CadDrawingAppearance;document:CadDrawingDocument;onChange:(document:CadDrawingDocument,label:string)=>boolean|void;canEdit:boolean;busy?:boolean;locale?:string;referencePaths?:readonly CadDraftSnapPath[];onStatus?:(message:string)=>void;onActions?:(actions:CadDrawingWorkspaceActions|null)=>void;showTree?:boolean;showProperties?:boolean;panelLayout?:CadBlenderLayout;historyEntryId?:string|null;historyContext?:CadDrawingControlHistoryContext;controlContextKey?:string;cursor?:CadDrawingPoint;pivotMode?:CadDrawingPivotMode;onCursorChange?:(point:CadDrawingPoint)=>boolean|void;onPivotModeChange?:(mode:CadDrawingPivotMode)=>boolean|void};
export function CadDrawingWorkspace({dockTool,appearance='light',document,onChange,canEdit,busy=false,locale='zh-CN',referencePaths,onStatus,onActions,showTree=true,showProperties=true,panelLayout,historyEntryId,historyContext,controlContextKey='',cursor:cursorProp,pivotMode:pivotModeProp,onCursorChange,onPivotModeChange}:CadDrawingWorkspaceProps){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const [snapKinds,setSnapKinds]=useState<readonly CadDrawingSnapKind[]>(()=>[...cadDrawingSnapKinds]);
 const [canFrameSelected,setCanFrameSelected]=useState(false);
 const [drawingPropertyTab,setDrawingPropertyTab]=useState('geometry');
 const [collapsedLayers,setCollapsedLayers]=useState<ReadonlySet<string>>(()=>new Set());
 const [tool,setTool]=useState<CadDrawingTool>('select'),[pickedIds,setSelectedIds]=useState<string[]>([]),[activeLayer,setActiveLayer]=useState(document.layers[0]?.id??'0'),[status,setStatus]=useState(''),[newLayer,setNewLayer]=useState(''),[addingLayer,setAddingLayer]=useState(false),[snapEnabled,setSnapEnabled]=useState(true),[fitRequest,setFitRequest]=useState(0);
 const selectedIds=useMemo(()=>cadBlockPick(document.blocks,pickedIds),[document.blocks,pickedIds]);
 const [showGrid,setShowGrid]=useState(true);
 const [commandTool,setCommandTool]=useState<CadDrawingCommandTool|null>(null);
 const [spatialView,setSpatialView]=useState(false);
 const [spatialNavigation,setSpatialNavigation]=useState<CadDrawingSpatialNavigationRequest>();
 const requestSpatialNavigation=useCallback((kind:CadDrawingSpatialNavigationRequest['kind'])=>{
  setSpatialNavigation(previous=>({sequence:(previous?.sequence??0)+1,kind}));
 },[]);
 const spatialActions=useRef<CadDrawingSpatialActions|null>(null);
 const receiveSpatialActions=useCallback((actions:CadDrawingSpatialActions|null)=>{spatialActions.current=actions;},[]);
 const [spatialPreview,setSpatialPreview]=useState<{entities:readonly CadDrawingEntity[];measurement:string;snap:CadDrawingSpatialSnap|null}>({entities:[],measurement:'',snap:null});
 const receiveSpatialPreview=useCallback((entities:readonly CadDrawingEntity[],measurement:string,snap:CadDrawingSpatialSnap|null)=>{setSpatialPreview(previous=>JSON.stringify(previous.entities)===JSON.stringify(entities)&&previous.measurement===measurement&&JSON.stringify(previous.snap)===JSON.stringify(snap)?previous:{entities,measurement,snap});},[]);
 const [snapGrid,setSnapGrid]=useState(false);
 const toggleGrid=useCallback(()=>setShowGrid(value=>!value),[]);
 const [bezierInput,setBezierInput]=useState<'pen'|'controls'>('pen');
 const [textDraft,setTextDraft]=useState<TextDraft|null>(null),textDraftRef=useRef<TextDraft|null>(null);
 const [regionDraft,setRegionDraft]=useState<RegionDraft|null>(null),regionDraftRef=useRef<RegionDraft|null>(null);
 const [regionPreview,setRegionPreview]=useState<{owner:RegionDraft;entity:Extract<CadDrawingEntity,{kind:'region'}>|null}|null>(null);
 const regionPreviewRef=useRef(regionPreview);
 useLayoutEffect(()=>{regionPreviewRef.current=regionPreview;});
 const textHistoryKey=JSON.stringify([historyEntryId,historyContext?.scopeId,historyContext?.entryId,historyContext?.navigationVersion]);
 const [deleteRequest,setDeleteRequest]=useState<{document:CadDrawingDocument;historyKey:string;contextKey:string;ids:string[];focus:ReturnType<NonNullable<CadDrawingCanvasVertexActions['captureFocusLease']>>}|null>(null);
 const deleteRequestRef=useRef(deleteRequest);
 const [entityPage,setEntityPage]=useState(0);
 const bezierViewKey=JSON.stringify([controlContextKey,selectedIds]);
 const bezierCurves=useMemo(()=>{const ids=new Set(selectedIds);return document.entities.filter((entity):entity is Extract<CadDrawingEntity,{kind:'spline'}>=>ids.has(entity.id)&&entity.kind==='spline'&&cadDrawingBezierNodes(entity)!==null);},[document,selectedIds]);
 const [bezierView,setBezierView]=useState<{key:string;nodes:boolean}|null>(null);
 const bezierHandles=bezierView?.key===bezierViewKey?bezierView.nodes:bezierCurves.length>0&&bezierCurves.every(entity=>!entity.sourceRef&&!entity.sourceReconstruction);
 const bezierContextKey=JSON.stringify([controlContextKey,activeLayer,...(bezierCurves.length?[bezierHandles]:[]),...(tool==='bezier'?[bezierInput]:[])]);
 const [entitySearch,setEntitySearch]=useState('');
 const [layerQuery,setLayerQuery]=useState('');
 const [layerFilter,setLayerFilter]=useState<CadLayerFilter>('all');
 const [layerLocation,setLayerLocation]=useState<{id:string}>();
 const [layerIsolation,setLayerIsolation]=useState<{scope:string;before:Map<string,boolean>;only:Set<string>}>();
 const layerScope=JSON.stringify([controlContextKey,historyContext?.scopeId]);
 const marks=useCadLayerMarks<string>(layerScope);
 const isolatedLayers=layerIsolation?.scope===layerScope&&document.layers.length===layerIsolation.before.size&&
  document.layers.every(layer=>layerIsolation.before.has(layer.id)&&layer.visible===layerIsolation.only.has(layer.id))?layerIsolation:undefined;
 const entitySearchInput=useRef<HTMLInputElement|null>(null);
 const entityList=useRef<HTMLDivElement|null>(null);
 const entityFocusRequest=useRef<{id:string;token:object;document:CadDrawingDocument}|null>(null);
 const selectedSet=new Set(selectedIds),layerById=new Map(document.layers.map(layer=>[layer.id,layer])),entityById=new Map(document.entities.map(entity=>[entity.id,entity]));
 const filteredLayers=useMemo(()=>document.layers.filter(layer=>cadLayerMatches(layer.name,layerQuery,layer.visible,layerFilter)),[document.layers,layerQuery,layerFilter]);
 const filteredLayerIds=useMemo(()=>new Set(filteredLayers.map(layer=>layer.id)),[filteredLayers]);
 const markedLayerIds=marks.ids.filter(id=>layerById.has(id));
 const selectedLayerIds=[...new Set(selectedIds.flatMap(id=>{
  const entity=entityById.get(id);return entity&&layerById.get(entity.layerId)?.visible?[entity.layerId]:[];
 }))];
 useLayoutEffect(()=>{
  if(layerLocation)[...entityList.current?.querySelectorAll<HTMLElement>('[data-drawing-layer]')??[]]
   .find(row=>row.dataset.drawingLayer===layerLocation.id)?.scrollIntoView?.({block:'nearest'});
 },[layerLocation]);
 useLayoutEffect(()=>{if(layerIsolation&&!isolatedLayers)setLayerIsolation(undefined);},[layerIsolation,isolatedLayers]);
 const entityRows=useMemo(()=>{
  const label=(cn:string,en:string)=>zh?cn:en;
  const layers=new Map(document.layers.map(layer=>[layer.id,layer.name]));
  const kinds={spline:label('样条','Spline'),ellipse:label('椭圆 / 椭圆弧','Ellipse / elliptic arc'),point:label('点','Point'),arc:label('圆弧','Arc'),circle:label('圆','Circle'),line:label('直线','Line'),path:label('混合路径','Mixed path'),region:label('填充区域','Filled region')};
  const children=new Set(document.blocks?.flatMap(b=>b.members.slice(1)));
  return document.entities.map((entity,index)=>{
   let kind:string;
   if(entity.kind==='text')kind=Array.from(entity.text.split(/\r?\n/u)[0]??'').slice(0,40).join('')||label('文字','Text');
   else if(entity.kind==='polyline')kind=entity.closed?label('闭合轮廓','Closed contour'):label('连续线','Polyline');
   else kind=kinds[entity.kind];
   const display=entity.name??`${kind} ${index+1}`;
   const refs=[...(entity.sourceRef?[entity.sourceRef]:[]),...(entity.sourceRefs??[])];
   const search=[display,kind,entity.kind==='text'?label('文字','Text'):'',entity.id,entity.kind,layers.get(entity.layerId)??'',...refs.flatMap(ref=>[ref.handle,ref.entityType,ref.sourceInstanceKey])].join(' ').toLowerCase();
   return {entity,label:display,search};
  }).filter(row=>!children.has(row.entity.id));
 },[document.entities,document.layers,document.blocks,zh]);
 const matchedEntities=useMemo(()=>{
  const terms=entitySearch.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return terms.length||layerFilter!=='all'||layerQuery.trim()?entityRows.filter(row=>filteredLayerIds.has(row.entity.layerId)&&terms.every(term=>row.search.includes(term))):entityRows;
 },[entityRows,entitySearch,layerQuery,layerFilter,filteredLayerIds]);
 const page=Math.min(entityPage,Math.max(0,Math.ceil(matchedEntities.length/100)-1)),shownEntities=matchedEntities.slice(page*100,(page+1)*100);
 const visibleLayerRows=new Map<string,typeof shownEntities>();
 for(const row of shownEntities){
  const rows=visibleLayerRows.get(row.entity.layerId);
  if(rows)rows.push(row);else visibleLayerRows.set(row.entity.layerId,[row]);
 }
 function toggleLayerGroup(id:string){
  setCollapsedLayers(current=>{
   const next=new Set(current);
   if(next.has(id))next.delete(id);else next.add(id);
   return next;
  });
 }
 useEffect(()=>{setEntitySearch('');setEntityPage(0);setLayerQuery('');setLayerFilter('all');setLayerLocation(undefined);},[controlContextKey,historyContext?.scopeId]);
 const [localCursor,setLocalCursor]=useState<CadDrawingPoint>([0,0]),[localPivot,setLocalPivot]=useState<CadDrawingPivotMode>('geometry'),[pivotOpen,setPivotOpen]=useState(false),[snapOpen,setSnapOpen]=useState(false);
 const cursor=cursorProp??localCursor,pivotMode=pivotModeProp??localPivot;
 const viewAccess=useRef({cursor,pivotMode,cursorControlled:cursorProp!==undefined,pivotControlled:pivotModeProp!==undefined,onCursorChange,onPivotModeChange,busy});
 useLayoutEffect(()=>{viewAccess.current={cursor,pivotMode,cursorControlled:cursorProp!==undefined,pivotControlled:pivotModeProp!==undefined,onCursorChange,onPivotModeChange,busy};});
 const [snapEligibility,setSnapEligibility]=useState({cursor:false,selection:false});
 const [endpointExtrudable,setEndpointExtrudable]=useState(false);
 const [chamferEligible,setChamferEligible]=useState(false),[chamferContext,setChamferContext]=useState<{entityId:string;indices:number[]}|null>(null);
 const [filletEligible,setFilletEligible]=useState(false),[filletContext,setFilletContext]=useState<{entityId:string;indices:number[]}|null>(null);
 const [subdivideContext,setSubdivideContext]=useState<{entityId:string;indices:number[]}|null>(null);
 const [subdividePreview,setSubdividePreview]=useState<{owner:CadDrawingDocument;entity:CadDrawingEntity|null}>();
 const publishSubdividePreview=useCallback((entities:readonly CadDrawingEntity[])=>setSubdividePreview({owner:document,entity:entities[0]??null}),[document]);
 const [dissolveContext,setDissolveContext]=useState<{entityId:string;indices:number[]}|null>(null);
 const [dissolvePreview,setDissolvePreview]=useState<{owner:CadDrawingDocument;result:CadDrawingDissolveResult|null}>();
 const publishDissolvePreview=useCallback((result:CadDrawingDissolveResult|null)=>setDissolvePreview({owner:document,result}),[document]);
 const [pathEditContext,setPathEditContext]=useState<{operation:CadDrawingPathEditOperation;ids:string[];tool:CadDrawingTool;vertexSelection?:{entityId:string;indices:number[]}}|null>(null);
 const [pathEditPreview,setPathEditPreview]=useState<{owner:CadDrawingDocument;result:CadDrawingPathEditResult|null}>();
 const publishPathEditPreview=useCallback((result:CadDrawingPathEditResult|null)=>setPathEditPreview({owner:document,result}),[document]);
 const [connectContext,setConnectContext]=useState<{ids:string[]}|null>(null);
 const [connectPreview,setConnectPreview]=useState<{owner:CadDrawingDocument;result:CadDrawingConnectEndpointsResult|null}>();
 const publishConnectPreview=useCallback((result:CadDrawingConnectEndpointsResult|null)=>setConnectPreview({owner:document,result}),[document]);
 const [extendContext,setExtendContext]=useState<{entityId:string;endpoint:'start'|'end';vertexIndices?:number[]}|null>(null);
 const [extendPreview,setExtendPreview]=useState<{owner:CadDrawingDocument;entity:CadDrawingEntity|null}>();
 const publishExtendPreview=useCallback((entities:readonly CadDrawingEntity[])=>setExtendPreview({owner:document,entity:entities[0]??null}),[document]);
 const [edgeInspection,setEdgeInspection]=useState<{owner:CadDrawingDocument;selection:{entityId:string;edgeIndex:number}|null}>();
 const publishEdgeInspection=useCallback((selection:{entityId:string;edgeIndex:number}|null)=>setEdgeInspection(previous=>previous?.owner===document&&previous.selection?.entityId===selection?.entityId&&previous.selection?.edgeIndex===selection?.edgeIndex?previous:{owner:document,selection}),[document]);
 const vertexActions=useRef<CadDrawingCanvasVertexActions|null>(null);
 const [pickedEdge,setPickedEdge]=useState<{entityId:string;edgeIndex:number;revision:number}>();
 const [vertexInspection,setVertexInspection]=useState<{entityId:string;indices:readonly number[]}>();
 const receiveVertexActions=useCallback((actions:CadDrawingCanvasVertexActions|null)=>{vertexActions.current=actions;},[]);
 const [chamferPreview,setChamferPreview]=useState<{owner:CadDrawingDocument;entity:CadDrawingEntity|null}>();
 const [filletPreview,setFilletPreview]=useState<{owner:CadDrawingDocument;entity:CadDrawingEntity|null}>();
 const publishChamferPreview=useCallback((entities:readonly CadDrawingEntity[])=>setChamferPreview({owner:document,entity:entities[0]??null}),[document]);
 const publishFilletPreview=useCallback((entities:readonly CadDrawingEntity[])=>setFilletPreview({owner:document,entity:entities[0]??null}),[document]);
 const [pathEligibility,setPathEligibility]=useState({canSplitPath:false,canToggleClosed:false,canCloseEndpoints:false});
 const [draftHistory,setDraftHistory]=useState({canUndoDraft:false,canRedoDraft:false}),draftHistoryRef=useRef({canUndoDraft:false,canRedoDraft:false});
 const requestDraft=(redo=false)=>{if(!isPointDraftTool(toolRef.current)||!editableRef.current||offsetOpenRef.current||!(redo?draftHistoryRef.current.canRedoDraft:draftHistoryRef.current.canUndoDraft))return false;setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action:redo?'redo-draft':'undo-draft'}));return true;};
 const [pending,setPending]=useState(false),pendingRef=useRef(false),toolRef=useRef(tool);
 const isInteractionPending=()=>!!deleteRequestRef.current||pendingRef.current||!!textDraftRef.current||!!regionDraftRef.current||vertexActions.current?.isControlPending?.()===true;
 const [canMakeSegment,setCanMakeSegment]=useState(false);
 const [canSelectVertices,setCanSelectVertices]=useState(false);
 const historyContextRef=useRef(historyContext);
 useLayoutEffect(()=>{historyContextRef.current=historyContext;},[historyContext]);
 const [canvasCommand,setCanvasCommand]=useState<CadDrawingCanvasProps['command']>();
 const [measurementPane,setMeasurementPane]=useState<CadDrawingMeasurementPane|null>(null);
 const [selectionReport,setSelectionReport]=useState(0);
 const showNetRegionReport=measurementPane==='net-regions';
 const [netRegionPreview,setNetRegionPreview]=useState<{owner:CadDrawingDocument;ids:readonly string[]}>();
 const publishNetRegionPreview=useCallback((ids:readonly string[])=>setNetRegionPreview({owner:document,ids:[...ids]}),[document]);
 const [boundaryPreview,setBoundaryPreview]=useState<{owner:CadDrawingDocument;contours:readonly CadDrawingBoundaryContour[]}>();
 const publishBoundaryPreview=useCallback((contours:readonly CadDrawingBoundaryContour[])=>setBoundaryPreview({owner:document,contours}),[document]);
 const [showOffsetDialog,setShowOffsetDialog]=useState(false),[showJoinDialog,setShowJoinDialog]=useState(false),[showArrayDialog,setShowArrayDialog]=useState(false);
 const [arrayKind,setArrayKind]=useState<'linear'|'radial'>('linear');
 const offsetOpenRef=useRef(showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft);
 useLayoutEffect(()=>{offsetOpenRef.current=showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft;},[showOffsetDialog,showJoinDialog,showArrayDialog,chamferContext,filletContext,extendContext,subdivideContext,dissolveContext,pathEditContext,connectContext,textDraft,regionDraft]);
 const requestCanvas=useCallback((action:NonNullable<CadDrawingCanvasProps['command']>['action'])=>{if(isInteractionPending()||offsetOpenRef.current)return;if((action.startsWith('vertex-select-')||action==='make-segment'||action==='extrude'||action==='split'||action==='toggle-closed'||action==='close-path'||action==='delete-vertices')&&toolRef.current!=='vertex')return;if(action.startsWith('vertex-select-')&&!editableRef.current)return;if(action==='duplicate'){if(toolRef.current!=='vertex')setTool('select');}else if(toolRef.current!=='vertex')setTool('select');setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action}));},[]);
 const makeSegment=useCallback(()=>{if(!isInteractionPending()&&!offsetOpenRef.current&&editableRef.current&&toolRef.current==='vertex')vertexActions.current?.makeSegment?.();},[]);
 const selectVertices=useCallback((operation:CadDrawingVertexSelectionOperation)=>requestCanvas(`vertex-select-${operation}`),[requestCanvas]);
 const [offsetPreview,setOffsetPreview]=useState<{owner:CadDrawingDocument;entities:readonly CadDrawingEntity[]}>();
 const publishOffsetPreview=useCallback((entities:readonly CadDrawingEntity[])=>setOffsetPreview({owner:document,entities}),[document]);
 const [arrayPreview,setArrayPreview]=useState<{owner:CadDrawingDocument;entities:readonly CadDrawingEntity[]}>();
 const publishArrayPreview=useCallback((entities:readonly CadDrawingEntity[])=>setArrayPreview({owner:document,entities}),[document]);
 const requestSnap=useCallback((action:'undo-draft'|'redo-draft'|'cursor-selection'|'cursor-origin'|'selection-cursor')=>{if(isInteractionPending()||offsetOpenRef.current||viewAccess.current.busy)return;setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action}));},[]);
 const changeMeasurementPane=useCallback((pane:CadDrawingMeasurementPane|null)=>{
  if(pane&&(isInteractionPending()||offsetOpenRef.current||viewAccess.current.busy))return;
  if(pane!=='net-regions'){setNetRegionPreview(undefined);setBoundaryPreview(undefined);}
  setMeasurementPane(pane);
 },[]);
 const showNetRegions=useCallback(()=>changeMeasurementPane('net-regions'),[changeMeasurementPane]);
 const showQuantities=useCallback(()=>changeMeasurementPane('geometry'),[changeMeasurementPane]);
 const docRef=useRef(document);
 const selectionRef=useRef(selectedIds);
 const selectionHistory=useRef(new Map<string,string[]>()),selectionEntry=useRef(historyEntryId);
 useLayoutEffect(()=>{
  if(!historyEntryId)return;
  if(selectionEntry.current!==historyEntryId){
   selectionEntry.current=historyEntryId;
   const retained=selectionHistory.current.get(historyEntryId);
   if(retained){setSelectedIds(retained.filter(id=>{const entity=entityById.get(id);return !!entity&&!!layerById.get(entity.layerId)?.visible;}));return;}
  }
  selectionHistory.current.set(historyEntryId,[...selectedIds]);
  if(selectionHistory.current.size>102)selectionHistory.current.delete(selectionHistory.current.keys().next().value!);
 },[historyEntryId,selectedIds]);
 const changeRef=useRef(onChange);
 const statusRef=useRef(onStatus);
 const editable=canEdit&&!busy,editableRef=useRef(editable);
 // Events from the visible workspace must use one committed snapshot, even if
 // a replacement workspace has rendered and then suspended before committing.
 useLayoutEffect(()=>{docRef.current=document;selectionRef.current=selectedIds;toolRef.current=tool;changeRef.current=onChange;statusRef.current=onStatus;editableRef.current=editable;});
 const textAuthority=useRef({document,historyKey:textHistoryKey,contextKey:controlContextKey,layerId:activeLayer,editable,tool});
 const activeTextDraft=textDraft&&textDraft.document===document&&textDraft.historyKey===textHistoryKey&&textDraft.contextKey===controlContextKey&&textDraft.layerId===activeLayer&&editable&&tool==='text'?textDraft:null;
 useLayoutEffect(()=>{textAuthority.current={document,historyKey:textHistoryKey,contextKey:controlContextKey,layerId:activeLayer,editable,tool};textDraftRef.current=activeTextDraft;if(textDraft&&!activeTextDraft)setTextDraft(null);});
 const regionSelectionKey=JSON.stringify(selectedIds);
 const activeRegionDraft=regionDraft&&regionDraft.document===document&&regionDraft.historyKey===textHistoryKey&&regionDraft.contextKey===controlContextKey&&regionDraft.layerId===activeLayer&&JSON.stringify(regionDraft.sourceIds)===regionSelectionKey&&editable&&tool==='select'?regionDraft:null;
 useLayoutEffect(()=>{regionDraftRef.current=activeRegionDraft;if(regionDraft&&!activeRegionDraft){setRegionDraft(null);setRegionPreview(null);}});
 const activeDeleteRequest=deleteRequest&&deleteRequest.document===document&&deleteRequest.historyKey===textHistoryKey&&deleteRequest.contextKey===controlContextKey&&JSON.stringify(deleteRequest.ids)===regionSelectionKey&&editable&&tool==='select'?deleteRequest:null;
 useLayoutEffect(()=>{deleteRequestRef.current=activeDeleteRequest;if(deleteRequest&&!activeDeleteRequest)setDeleteRequest(null);});
 const canCreateRegion=editable&&tool==='select'&&!pending&&selectedIds.length>0&&!!layerById.get(activeLayer)?.visible&&!layerById.get(activeLayer)?.locked&&selectedIds.every(id=>{const entity=entityById.get(id);return !!entity&&!!layerById.get(entity.layerId)?.visible&&(entity.kind==='circle'||entity.kind==='ellipse'&&cadDrawingEllipseClosed(entity)||isWorkspacePath(entity)&&entity.closed);});
 const showCreateRegion=useCallback(()=>{
  const authority=textAuthority.current,ids=selectionRef.current,doc=docRef.current,layer=doc.layers.find(item=>item.id===authority.layerId);
  if(!authority.editable||authority.tool!=='select'||isInteractionPending()||offsetOpenRef.current||doc!==authority.document||!layer?.visible||layer.locked||!ids.length)return;
  if(ids.some(id=>{const entity=doc.entities.find(item=>item.id===id);return !entity||!doc.layers.find(item=>item.id===entity.layerId)?.visible||!(entity.kind==='circle'||entity.kind==='ellipse'&&cadDrawingEllipseClosed(entity)||isWorkspacePath(entity)&&entity.closed);}))return;
  const draft:RegionDraft={id:`entity-${crypto.randomUUID()}`,document:doc,historyKey:authority.historyKey,contextKey:authority.contextKey,layerId:authority.layerId,sourceIds:[...ids]};
  regionDraftRef.current=draft;setRegionDraft(draft);
 },[]);
 const publishRegionPreview=useCallback((entity:Extract<CadDrawingEntity,{kind:'region'}>|null)=>{const draft=activeRegionDraft;if(draft&&regionDraftRef.current===draft)setRegionPreview({owner:draft,entity});},[activeRegionDraft]);
 const closeRegion=(draft:RegionDraft)=>{if(regionDraftRef.current!==draft)return;regionDraftRef.current=null;setRegionDraft(null);setRegionPreview(null);};
 const applyRegion=(draft:RegionDraft,entity:Extract<CadDrawingEntity,{kind:'region'}>)=>{
  const authority=textAuthority.current,layer=authority.document.layers.find(item=>item.id===draft.layerId);
  if(regionDraftRef.current!==draft||regionPreviewRef.current?.owner!==draft||regionPreviewRef.current.entity!==entity||!authority.editable||authority.tool!=='select'||authority.document!==draft.document||authority.historyKey!==draft.historyKey||authority.contextKey!==draft.contextKey||authority.layerId!==draft.layerId||JSON.stringify(selectionRef.current)!==JSON.stringify(draft.sourceIds)||!layer?.visible||layer.locked||entity.id!==draft.id||entity.layerId!==draft.layerId)return false;
  try{cadDrawingRegionAnalyze(entity);if(!commit({...draft.document,entities:[...draft.document.entities,entity]},t('创建填充区域','Create filled region')))return false;if(regionDraftRef.current===draft){regionDraftRef.current=null;setRegionDraft(null);setRegionPreview(null);setSelectedIds([entity.id]);}return true;}catch(error){report(error instanceof Error?error.message:String(error));return false;}
 };
 const [placing,setPlacing]=useState<{stamp:CadBlockStamp;owner:typeof textAuthority.current}>();
 const changeTool=useCallback((next:CadDrawingTool)=>{
  if(isInteractionPending()||offsetOpenRef.current||next!=='select'&&!editableRef.current)return false;
  if(next==='vertex'&&selectionRef.current.some(id=>docRef.current.entities.find(entity=>entity.id===id)?.kind==='text'))return false;
  setPlacing(undefined);
  if(next==='vertex'||next==='bezier')setSpatialView(false);
  setCommandTool(null);
  setTool(next);
  return true;
 },[]);
 const startDrawingCommand=useCallback((next:CadDrawingCommandTool)=>{
  if(!changeTool(next))return false;
  setCommandTool(next);
  return true;
 },[changeTool]);
 const finishDrawingCommand=useCallback(()=>{setCommandTool(null);setTool('select');},[]);
 const requestArray=useCallback((kind:'linear'|'radial')=>{if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current==='vertex'||!selectionRef.current.length)return;setArrayKind(kind);setShowArrayDialog(true);},[]);
 const showChamfer=useCallback(()=>{if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current!=='vertex')return;const selected=vertexActions.current?.getSelection();if(!selected?.canChamfer||selectionRef.current.length!==1||selectionRef.current[0]!==selected.entityId)return;setChamferContext({entityId:selected.entityId,indices:[...selected.indices]});},[]);
 const showFillet=useCallback(()=>{if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current!=='vertex')return;const selected=vertexActions.current?.getSelection();if(!selected?.canFillet||selectionRef.current.length!==1||selectionRef.current[0]!==selected.entityId)return;setFilletContext({entityId:selected.entityId,indices:[...selected.indices]});},[]);
 const showSubdivide=useCallback(()=>{
  if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current!=='vertex')return;
  const selected=vertexActions.current?.getSelection(),doc=docRef.current;
  if(!selected||selectionRef.current.length!==1||selectionRef.current[0]!==selected.entityId)return;
  try{const entities=cadDrawingEditableSelection(doc,selectionRef.current),entity=entities[0];if(entities.length!==1||!entity||!cadDrawingSubdivideEdgeIndices(entity,selected.indices).length)return;setSubdivideContext({entityId:selected.entityId,indices:[...selected.indices]});}
  catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);}
 },[]);
 const showDissolve=useCallback(()=>{
  if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current!=='vertex')return;
  const selected=vertexActions.current?.getSelection(),doc=docRef.current;
  if(!selected||selectionRef.current.length!==1||selectionRef.current[0]!==selected.entityId)return;
  try{const entities=cadDrawingEditableSelection(doc,selectionRef.current),entity=entities[0];if(entities.length!==1||!entity||!cadDrawingCanDissolveVertices(entity,selected.indices))return;setDissolveContext({entityId:selected.entityId,indices:[...selected.indices]});}
  catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);}
 },[]);
 const showPathEdit=useCallback((operation:CadDrawingPathEditOperation)=>{
  if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current!=='select'&&toolRef.current!=='vertex'||operation==='convert'&&toolRef.current==='vertex')return;
  try{
   const entities=cadDrawingEditableSelection(docRef.current,selectionRef.current);
   if(!entities.length||entities.some(entity=>operation==='convert'?entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='circle'&&entity.kind!=='arc':entity.kind==='circle'||entity.kind==='text'||entity.kind==='region'))return;
   const handles=toolRef.current==='vertex'?vertexActions.current?.getSelection():undefined;
   if(toolRef.current==='vertex'&&(!handles||!handles.indices.length||entities.length!==1||entities[0]!.id!==handles.entityId))return;
   setPathEditContext({operation,ids:[...selectionRef.current],tool:toolRef.current,...(handles?{vertexSelection:{entityId:handles.entityId,indices:[...handles.indices]}}:{})});
  }catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);}
 },[]);
 const connectable=(chosen:readonly CadDrawingEntity[])=>chosen.length===2&&chosen[0]!.layerId===chosen[1]!.layerId&&chosen.every(entity=>entity.kind==='line'||entity.kind==='arc'||isWorkspacePath(entity)&&!entity.closed);
 const showConnectEndpoints=useCallback(()=>{
  if(isInteractionPending()||offsetOpenRef.current||!editableRef.current||toolRef.current!=='select')return;
  try{const chosen=cadDrawingEditableSelection(docRef.current,selectionRef.current);if(!connectable(chosen))return;setConnectContext({ids:[...selectionRef.current]});}
  catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);}
 },[]);
 const showConvertToPath=useCallback(()=>showPathEdit('convert'),[showPathEdit]);
 const showReversePath=useCallback(()=>showPathEdit('reverse'),[showPathEdit]);
 function angularCandidate(doc:CadDrawingDocument,entityId:string,index:number,id:string):CadDrawingDimension{
  const entity=doc.entities.find(item=>item.id===entityId);if(!isWorkspacePath(entity)||!Number.isInteger(index)||index<0||index>=entity.points.length||!entity.closed&&(index===0||index===entity.points.length-1))throw Error(t('请选择轮廓的一个有效角点。','Select one valid polyline corner.'));
  const points=entity.points,center=points[index]!,before=points[(index+points.length-1)%points.length]!,after=points[(index+1)%points.length]!,radius=Math.min(Math.hypot(before[0]-center[0],before[1]-center[1]),Math.hypot(after[0]-center[0],after[1]-center[1]))/3;
  const dimension:CadDrawingDimension={id,entityId,kind:'angle',vertexIndex:index,offset:radius};cadDrawingAngularDimensionGeometry(doc,dimension);return dimension;
 }
 const report=useCallback((message:string)=>{setStatus(message);statusRef.current?.(message);},[]);
 const changeCursor=useCallback((point:CadDrawingPoint)=>{if(isInteractionPending()||offsetOpenRef.current||viewAccess.current.busy)return false;try{const next=cadDrawingValidatePoint(point),access=viewAccess.current;if(access.onCursorChange?.(next)===false)return false;if(!access.cursorControlled)setLocalCursor(next);return true;}catch(error){report(error instanceof Error?error.message:String(error));return false;}},[report]);
 const changePivot=useCallback((mode:CadDrawingPivotMode)=>{if(isInteractionPending()||offsetOpenRef.current||viewAccess.current.busy||!['geometry','bounds','active','cursor','individual'].includes(mode))return false;const access=viewAccess.current;if(access.onPivotModeChange?.(mode)===false)return false;if(!access.pivotControlled)setLocalPivot(mode);return true;},[]);
 const commit=useCallback((next:CadDrawingDocument,label:string)=>{if(!editableRef.current)return false;try{return changeRef.current(cadValidateDrawingDocument(next),label)!==false;}catch(error){setStatus(error instanceof Error?error.message:String(error));return false;}},[]);
 useEffect(()=>{setSelectedIds(previous=>{const next=previous.filter(id=>{const entity=entityById.get(id);return !!entity&&!!layerById.get(entity.layerId)?.visible;});return next.length===previous.length?previous:next;});if(!document.layers.some(l=>l.id===activeLayer))setActiveLayer(document.layers[0]?.id??'0');},[document,activeLayer]);
 const addAngularDimension=()=>{if(!editableRef.current||toolRef.current!=='vertex'||isInteractionPending()||offsetOpenRef.current)return;const port=vertexActions.current,selection=port?.getSelection(),doc=docRef.current;if(!port||!selection||selection.indices.length!==1||selectionRef.current.length!==1||selectionRef.current[0]!==selection.entityId)return;try{const dimension=angularCandidate(doc,selection.entityId,selection.indices[0]!,`dimension-${crypto.randomUUID()}`),entity=doc.entities.find(item=>item.id===selection.entityId)!;port.commitReplacement(entity,selection.indices,()=>commit({...doc,dimensions:[...doc.dimensions,dimension]},t('添加角度标注','Add angular dimension')),{annotationOnly:true});}catch(error){report(error instanceof Error?error.message:String(error));}};
 const canEnterVertices=(doc:CadDrawingDocument,ids:readonly string[])=>{
  try{const chosen=cadDrawingEditableSelection(doc,ids);return chosen.length>0&&chosen.every(entity=>entity.kind==='spline'||entity.kind==='point'||entity.kind==='line'||isWorkspacePath(entity)||entity.kind==='arc'||entity.kind==='ellipse'&&!cadDrawingEllipseClosed(entity)||entity.kind==='region');}catch{return false;}
 };
 const commitControlF=useCallback((owner:CadDrawingControlSelection,candidate:CadDrawingControlFCandidate)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||offsetOpenRef.current||candidate.commitState!=='prepared'||candidate.abortSignal?.aborted)return false;
  const current=vertexActions.current?.getControlSelection?.(),context=historyContextRef.current,doc=docRef.current;
  if(!current||!context?.ready||doc!==owner.owner.document||current.owner.document!==doc||context.entryId!==owner.owner.historyEntryId||context.scopeId!==candidate.sourceHistoryContext.scopeId||context.navigationVersion!==candidate.sourceHistoryContext.navigationVersion||!context.retainedEntryIds.includes(context.entryId!))return false;
  if(JSON.stringify(selectionRef.current)!==JSON.stringify(owner.editEntityIds)||JSON.stringify(current.editEntityIds)!==JSON.stringify(owner.editEntityIds)||JSON.stringify(current.controls)!==JSON.stringify(owner.controls)||current.revision!==owner.revision||current.owner.committedGeneration!==owner.owner.committedGeneration)return false;
  const prepared=candidate.sourceSelection;
  if(prepared.owner.document!==doc||prepared.owner.historyEntryId!==context.entryId||prepared.owner.contextKey!==current.owner.contextKey||prepared.owner.committedGeneration!==current.owner.committedGeneration||prepared.revision!==current.revision||JSON.stringify(prepared.editEntityIds)!==JSON.stringify(current.editEntityIds)||JSON.stringify(prepared.controls)!==JSON.stringify(current.controls))return false;
  try{
   cadDrawingAssertControlOwner(current,owner.owner,owner.revision);
   cadDrawingAssertControlFCandidate(candidate,{...current.owner,document:doc,historyContext:context},current);
   const plan=cadDrawingControlFPlan(current,current.owner,current.revision),result=candidate.coreResult.result;
   if(plan.kind!==candidate.kind||candidate.coreResult.kind!==candidate.kind||result.document!==candidate.document||JSON.stringify(cadValidateDrawingDocument(candidate.document))!==candidate.documentKey)return false;
   if(plan.kind==='connect'){
    if(candidate.coreResult.kind!=='connect'||result.entityId!==plan.ids[0]||candidate.coreResult.result.consumedEntityIds.length!==1||candidate.coreResult.result.consumedEntityIds[0]!==plan.ids[1]||candidate.coreResult.result.closed||JSON.stringify(candidate.editEntityIdsAfter)!==JSON.stringify(current.editEntityIds.filter(id=>id!==plan.ids[1])))return false;
   }else if(result.entityId!==plan.entityId||JSON.stringify(candidate.editEntityIdsAfter)!==JSON.stringify(current.editEntityIds))return false;
   const label=candidate.kind==='connect'?(zh?'\u8fde\u63a5\u7aef\u70b9':'Connect endpoints'):(zh?'\u95ed\u5408\u6240\u9009\u7aef\u70b9':'Close selected endpoints');
   if(!commit(candidate.document,label))return false;
   setSelectedIds([...candidate.editEntityIdsAfter]);return true;
  }catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);return false;}
 },[commit,zh]);
 const commitControlTransform=useCallback((source:CadDrawingControlSelection,candidate:CadDrawingControlTransformCandidate)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||offsetOpenRef.current||candidate.commitState!=='prepared'||candidate.abortSignal?.aborted)return false;
  const current=vertexActions.current?.getControlSelection?.(),context=historyContextRef.current,doc=docRef.current;
  if(!current||!context?.ready||doc!==source.owner.document||current.owner.document!==doc||JSON.stringify(selectionRef.current)!==JSON.stringify(source.editEntityIds))return false;
  if(current.owner.document!==source.owner.document||current.owner.historyEntryId!==source.owner.historyEntryId||current.owner.contextKey!==source.owner.contextKey||current.owner.committedGeneration!==source.owner.committedGeneration||current.revision!==source.revision||JSON.stringify(current.editEntityIds)!==JSON.stringify(source.editEntityIds)||JSON.stringify(current.controls)!==JSON.stringify(source.controls))return false;
  try{
   const plan=cadDrawingAssertControlTransformCandidate(candidate,{...current.owner,historyContext:context},current);
   const label=plan.spec.mode==='translate'?(zh?'\u79fb\u52a8\u9876\u70b9':'Move vertices'):plan.spec.mode==='rotate'?(zh?'\u65cb\u8f6c\u9876\u70b9':'Rotate vertices'):(zh?'\u7f29\u653e\u9876\u70b9':'Scale vertices');
   return commit(candidate.document,label);
  }catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);return false;}
 },[commit,zh]);
 const commitControlVertexEdit=useCallback((source:CadDrawingControlSelection,candidate:CadDrawingControlVertexEditCandidate)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||offsetOpenRef.current||candidate.commitState!=='prepared'||candidate.abortSignal?.aborted)return false;
  const current=vertexActions.current?.getControlSelection?.(),context=historyContextRef.current,doc=docRef.current;
  if(!current||!context?.ready||doc!==source.owner.document||current.owner.document!==doc||JSON.stringify(selectionRef.current)!==JSON.stringify(source.editEntityIds))return false;
  if(current.owner.document!==source.owner.document||current.owner.historyEntryId!==source.owner.historyEntryId||current.owner.contextKey!==source.owner.contextKey||current.owner.committedGeneration!==source.owner.committedGeneration||current.revision!==source.revision||JSON.stringify(current.editEntityIds)!==JSON.stringify(source.editEntityIds)||JSON.stringify(current.controls)!==JSON.stringify(source.controls))return false;
  try{
   const result=cadDrawingAssertControlVertexEditCandidate(candidate,{...current.owner,historyContext:context},current);
   const label=candidate.kind==='delete-vertices'?(zh?'\u5220\u9664\u9876\u70b9':'Delete vertices'):(zh?'\u590d\u5236\u9876\u70b9':'Duplicate vertices');
   if(!commit(result.document,label))return false;
   setSelectedIds([...result.editEntityIdsAfter]);return true;
  }catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);return false;}
 },[commit,zh]);
 const commitControlBezierEdit=useCallback((source:CadDrawingControlSelection,candidate:CadDrawingControlBezierEditCandidate)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||offsetOpenRef.current||candidate.commitState!=='prepared'||candidate.abortSignal?.aborted)return false;
  const current=vertexActions.current?.getControlSelection?.(),context=historyContextRef.current,doc=docRef.current;
  if(!current||!context?.ready||doc!==source.owner.document||current.owner.document!==doc||JSON.stringify(selectionRef.current)!==JSON.stringify(source.editEntityIds))return false;
  if(current.owner.document!==source.owner.document||current.owner.historyEntryId!==source.owner.historyEntryId||current.owner.contextKey!==source.owner.contextKey||current.owner.committedGeneration!==source.owner.committedGeneration||current.revision!==source.revision||JSON.stringify(current.editEntityIds)!==JSON.stringify(source.editEntityIds)||JSON.stringify(current.controls)!==JSON.stringify(source.controls))return false;
  try{
   const result=cadDrawingAssertControlBezierEditCandidate(candidate,{...current.owner,historyContext:context},current);
   const label=candidate.operation.kind==='insert-node'?(zh?'\u63d2\u5165\u8d1d\u585e\u5c14\u8282\u70b9\uff08\u4fdd\u7559\u5f62\u72b6\uff09':'Insert Bezier node (keep shape)'):candidate.operation.kind==='set-handle-type'?(zh?'设置控制柄类型':'Set handle type'):candidate.operation.kind==='set-closed'?(candidate.operation.closed?(zh?'闭合曲线':'Close curve'):(zh?'打开曲线并保留当前形状':'Open curve and keep shape')):candidate.operation.kind==='extend'?(zh?'延续贝塞尔曲线':'Continue Bezier curve'):candidate.operation.kind==='align-opposite'?(zh?'对齐另一侧控制柄':'Align opposite handle'):(zh?'镜像另一侧控制柄':'Mirror opposite handle');
   if(!commit(result.document,label))return false;
   setSelectedIds([...result.editEntityIdsAfter]);return true;
  }catch(error){const message=error instanceof Error?error.message:String(error);setStatus(message);statusRef.current?.(message);return false;}
 },[commit,zh]);
 const commitProperties=(next:CadDrawingDocument,label:string,options?:{annotationOnly?:boolean})=>{if((isInteractionPending()||offsetOpenRef.current))return false;const port=vertexActions.current,selection=port?.getSelection();
  const controls=toolRef.current==='vertex'?port?.getControlSelection?.():null;
  if(port&&controls?.editEntityIds.length===1){const replacement=next.entities.find(entity=>entity.id===controls.editEntityIds[0]);if((replacement?.kind==='region'||replacement?.kind==='point'||replacement?.kind==='spline')&&next.layers.some(layer=>layer.id===replacement.layerId&&layer.visible&&!layer.locked))return port.commitReplacement(replacement,controls.controls.map(ref=>ref.kind==='vertex'?ref.index:-1),()=>commit(next,label),{annotationOnly:options?.annotationOnly,preserveEmptySelection:true});}
  if((toolRef.current==='vertex'||toolRef.current==='select')&&port&&selection?.indices.length){const replacement=next.entities.find(item=>item.id===selection.entityId);if(replacement&&(replacement.kind==='line'||isWorkspacePath(replacement)))return port.commitReplacement(replacement,selection.indices,()=>commit(next,label),{annotationOnly:options?.annotationOnly,preserveEdge:true});}return commit(next,label);};
 const commitTopologyChange=useCallback<CadDrawingTopologyPanelProps['onChange']>((next,label,result,owner)=>{
  if(isInteractionPending()||offsetOpenRef.current||!owner||!result||next!==result.document||owner.document!==docRef.current||selectionRef.current.length!==1||selectionRef.current[0]!==result.entityId||JSON.stringify(selectionRef.current)!==JSON.stringify(owner.selectedIds)||owner.vertexMode!==(toolRef.current==='vertex'))return false;
  const port=vertexActions.current,actualEdge=port?.getEdgeSelection?.()??undefined;
  if(JSON.stringify(actualEdge)!==JSON.stringify(owner.edgeSelection))return false;
  if(!owner.vertexMode)return commit(next,label);
  const actual=port?.getSelection(),expected=owner.vertexSelection;
  if(!actual||!expected||actual.entityId!==expected.entityId||actual.entityId!==result.entityId||JSON.stringify(actual.indices)!==JSON.stringify(expected.indices)){
   report(locale.startsWith('zh')?'\u6240\u9009\u9876\u70b9\u5df2\u53d8\u5316\uff0c\u8bf7\u6838\u5bf9\u5f53\u524d\u7f16\u53f7\u540e\u91cd\u8bd5\u3002':'The selected vertices changed. Check the current target number and retry.');return false;
  }
  try{
   const replacement=next.entities.find(entity=>entity.id===result.entityId);if(!replacement)return false;
   const indices=cadDrawingTopologySelectedVertices(result,actual.indices);
   return port?.commitReplacement(replacement,indices,()=>commit(next,label),{allowLineSubdivision:result.insertedVertexIndices.length>0,preserveEmptySelection:indices.length===0&&actual.indices.length===0})??false;
  }catch(error){report(error instanceof Error?error.message:String(error));return false;}
 },[commit,report,locale]);
 const showExtend=()=>{if(!editableRef.current||isInteractionPending()||offsetOpenRef.current)return;try{const selected=cadDrawingEditableSelection(docRef.current,selectionRef.current);if(selected.length!==1)return;const entity=selected[0]!;if(entity.kind!=='line'&&entity.kind!=='arc'&&(!isWorkspacePath(entity)||entity.closed))return;let endpoint:'start'|'end'='end',vertexIndices:number[]|undefined;if(toolRef.current==='vertex'){const handles=vertexActions.current?.getSelection(),count=entity.kind==='line'?2:isWorkspacePath(entity)?entity.points.length:0;if(!handles||handles.entityId!==entity.id||handles.indices.length!==1||!count||handles.indices[0]!==0&&handles.indices[0]!==count-1)return;vertexIndices=[...handles.indices];endpoint=handles.indices[0]===0?'start':'end';}else setTool('select');setExtendContext({entityId:entity.id,endpoint,vertexIndices});}catch(error){report(error instanceof Error?error.message:String(error));}};
 const deleteSelection=useCallback(()=>{
  if(toolRef.current==='vertex'){requestCanvas('delete-vertices');return;}
  if(isInteractionPending()||!editableRef.current)return;
  const doc=docRef.current;
  try{const ids=new Set(cadDrawingEditableSelection(doc,selectionRef.current).map(entity=>entity.id));if(!ids.size)return;
   if(commit({...doc,...(doc.blocks?{blocks:doc.blocks.filter(b=>!ids.has(b.members[0]!))}:{}),entities:doc.entities.filter(e=>!ids.has(e.id)),dimensions:doc.dimensions.filter(d=>!ids.has(d.entityId))},zh?'删除图元':'Delete entities'))setSelectedIds([]);
  }catch(error){report(error instanceof Error?error.message:String(error));}
 },[commit,report,zh,requestCanvas]);
 const requestDelete=useCallback(()=>{
  if(toolRef.current!=='select'||isInteractionPending()||offsetOpenRef.current||!editableRef.current)return;
  try{
   if(!cadDrawingEditableSelection(docRef.current,selectionRef.current).length)return;
   const authority=textAuthority.current;
   const request={document:docRef.current,historyKey:authority.historyKey,contextKey:authority.contextKey,ids:[...selectionRef.current],focus:vertexActions.current?.captureFocusLease?.()??null};
   deleteRequestRef.current=request;
   setDeleteRequest(request);
  }catch(error){report(error instanceof Error?error.message:String(error));}
 },[report]);
 const closeDeleteRequest=(confirm=false,expected=deleteRequestRef.current)=>{
  const request=deleteRequestRef.current;
  if(!request||request!==expected)return;
  deleteRequestRef.current=null;
  setDeleteRequest(null);
  const authority=textAuthority.current;
  const current=request.document===docRef.current&&request.historyKey===authority.historyKey&&request.contextKey===authority.contextKey&&JSON.stringify(request.ids)===JSON.stringify(selectionRef.current)&&authority.editable&&toolRef.current==='select';
  if(confirm&&current)deleteSelection();
  if(current&&request.focus?.target.isConnected)request.focus.target.focus();
 };
 const selectAll=useCallback(()=>{if(isInteractionPending()||offsetOpenRef.current)return;if(toolRef.current==='vertex'){requestCanvas('vertex-select-all');return;}const doc=docRef.current,hidden=new Set(visibilityAccess.current?.visibility.hiddenIds??[]);setSelectedIds(doc.entities.filter(e=>!hidden.has(e.id)&&doc.layers.some(l=>l.id===e.layerId&&l.visible&&!l.locked)).map(e=>e.id));},[requestCanvas]);
 const mirror=useCallback((axis:'x'|'y')=>{if(toolRef.current==='vertex'||isInteractionPending())return;const doc=docRef.current,ids=selectionRef.current;
  try{const entities=cadDrawingEditableSelection(doc,ids);if(!entities.length)return;const view=viewAccess.current,pivot=cadDrawingResolvePivot(entities,{mode:view.pivotMode,cursor:view.cursor,activeId:ids.at(-1)});commit(cadDrawingMirror(doc,ids,{axis,pivot,individual:view.pivotMode==='individual'}),zh?'镜像图元':'Mirror entities');}catch(error){report(error instanceof Error?error.message:String(error));}
 },[commit,report,zh]);
 const duplicateCommit=useCallback((replacements:CadDrawingEntity[])=>{
  if(!editableRef.current)return false;
  const doc=docRef.current,requested=new Map(replacements.map(entity=>[entity.id,entity])),sourceByClone=new Map<string,string>();
  try{const selected=cadDrawingEditableSelection(doc,selectionRef.current);if(!selected.length||requested.size!==selected.length||selected.some(entity=>!requested.has(entity.id)))return false;const copied=cadDrawingDuplicate(doc,[...requested.keys()],{allocateId:(kind,sourceId)=>{const id=`${kind}-${crypto.randomUUID()}`;if(kind==='entity')sourceByClone.set(id,sourceId);return id;}});
   if(!copied.selectedIds.length)return false;
   const next={...copied.document,entities:copied.document.entities.map(entity=>{const sourceId=sourceByClone.get(entity.id),candidate=sourceId?requested.get(sourceId):undefined;return candidate?{...candidate,id:entity.id,layerId:entity.layerId}:entity;})};
   if(!commit(next,zh?'复制图元':'Duplicate entities'))return false;
   setSelectedIds(copied.selectedIds);return true;
  }catch(error){report(error instanceof Error?error.message:String(error));return false;}
 },[commit,report,zh]);
 const visibilityOwner=JSON.stringify([controlContextKey,historyContext?.scopeId,historyContext?.navigationVersion]);
 const visibilityToken=useMemo(()=>({}),[visibilityOwner]);
 const objectIds=useMemo(()=>document.entities.map(entity=>entity.id),[document.entities]);
 const objectVisibility=useCadDraftObjectVisibility(visibilityOwner,objectIds);
 const hiddenObjects=useMemo(()=>new Set(objectVisibility.hiddenIds),[objectVisibility.hiddenIds]);
 const visibilityAccess=useRef<{token:object;visibility:ReturnType<typeof useCadDraftObjectVisibility>}|null>(null);
 useLayoutEffect(()=>{
  visibilityAccess.current={token:visibilityToken,visibility:objectVisibility};
  return()=>{if(visibilityAccess.current?.token===visibilityToken)visibilityAccess.current=null;};
 });
 const changeObjectVisibility=useCallback((action:'hide-selected'|'hide-unselected'|'show-all',targetId?:string)=>{
  const access=visibilityAccess.current;
  if(!access||access.token!==visibilityToken||!access.visibility.isCurrent()||toolRef.current!=='select'||viewAccess.current.busy||isInteractionPending()||offsetOpenRef.current)return;
  const doc=docRef.current,layers=new Map(doc.layers.map(layer=>[layer.id,layer])),hidden=new Set(access.visibility.hiddenIds);
  const visibleIds=doc.entities.filter(entity=>layers.get(entity.layerId)?.visible&&!hidden.has(entity.id)).map(entity=>entity.id);
  const visibleSet=new Set(visibleIds),selected=selectionRef.current.filter(id=>visibleSet.has(id)),selectedSet=new Set(selected);
  if(targetId!==undefined){
   if(!doc.entities.some(entity=>entity.id===targetId))return;
   const group=cadBlockPick(doc.blocks,[targetId]);
   if(hidden.has(targetId))access.visibility.reveal(group);
   else{access.visibility.hide(group);setSelectedIds(previous=>previous.filter(id=>!group.includes(id)));}
  }else if(action==='show-all'){
   const revealed=doc.entities.filter(entity=>hidden.has(entity.id)&&layers.get(entity.layerId)?.visible).map(entity=>entity.id);
   access.visibility.showAll();setSelectedIds(previous=>[...new Set([...previous,...revealed])]);
  }else if(action==='hide-unselected'){
   access.visibility.hide(visibleIds.filter(id=>!selectedSet.has(id)));
  }else{
   access.visibility.hide(selected);setSelectedIds(previous=>previous.filter(id=>!selectedSet.has(id)));
  }
 },[visibilityToken]);
 function selectLocatedEntity(id:string,preserveSelection=false){
  const access=visibilityAccess.current;
  if(!access||access.token!==visibilityToken||!access.visibility.isCurrent()||docRef.current!==document||viewAccess.current.busy||isInteractionPending()||offsetOpenRef.current)return false;
  const entity=entityById.get(id);
  if(!entity||!layerById.get(entity.layerId)?.visible)return false;
  if(access.visibility.hiddenIds.includes(id))access.visibility.reveal(cadBlockPick(document.blocks,[id]));
  if(!preserveSelection||!selectionRef.current.includes(id))setSelectedIds([id]);
  return true;
 }
 function focusSearchEntity(index:number){
  const row=matchedEntities[index];
   if(!row||!selectLocatedEntity(row.entity.id))return;
  entityFocusRequest.current={id:row.entity.id,token:visibilityToken,document};
  if(collapsedLayers.has(row.entity.layerId)&&!entitySearch.trim())toggleLayerGroup(row.entity.layerId);
  setEntityPage(Math.floor(index/100));
 }
 useLayoutEffect(()=>{
  const request=entityFocusRequest.current;
  if(!request)return;
  entityFocusRequest.current=null;
  if(request.token!==visibilityToken||request.document!==docRef.current||viewAccess.current.busy||isInteractionPending()||offsetOpenRef.current)return;
  const row=Array.from(entityList.current?.querySelectorAll<HTMLElement>('[data-entity-row]')??[]).find(candidate=>candidate.dataset.entityRow===request.id);
  row?.querySelector<HTMLButtonElement>('[role="option"]')?.focus();
 });
 function enterSearchEntity(id?:string){
  const available=matchedEntities.filter(row=>layerById.get(row.entity.layerId)?.visible);
  const row=id?available.find(candidate=>candidate.entity.id===id):available.find(candidate=>selectionRef.current.includes(candidate.entity.id))??available[0];
  if(row&&selectLocatedEntity(row.entity.id,true)){
   const lease=vertexActions.current?.captureFocusLease?.();
   if(lease?.isCurrent())lease.target.focus();
  }
 }
 function entitySearchKeyDown(event:ReactKeyboardEvent<HTMLInputElement>){
  if(visibilityAccess.current?.token!==visibilityToken||docRef.current!==document)return;
  if(event.defaultPrevented||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  if(event.key==='Escape'&&entitySearch){event.preventDefault();event.stopPropagation();setEntitySearch('');setEntityPage(0);return;}
  if(!['ArrowDown','ArrowUp','Enter'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  if(viewAccess.current.busy||isInteractionPending()||offsetOpenRef.current)return;
  if(event.key==='Enter'){if(!event.repeat)enterSearchEntity();return;}
  const start=event.key==='ArrowDown'?page*100:Math.min((page+1)*100,matchedEntities.length)-1;
  const step=event.key==='ArrowDown'?1:-1;
  for(let index=start;index>=0&&index<matchedEntities.length;index+=step){
   if(layerById.get(matchedEntities[index]!.entity.layerId)?.visible){focusSearchEntity(index);return;}
  }
 }
 function entityListNavigationKeyDown(event:ReactKeyboardEvent<HTMLDivElement>){
  if(visibilityAccess.current?.token!==visibilityToken||docRef.current!==document)return;
  const target=event.target as HTMLElement;
  if(!target.closest('[role="option"]')||!['ArrowDown','ArrowUp','Enter','Escape'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||viewAccess.current.busy||isInteractionPending()||offsetOpenRef.current)return;
  if(event.key==='Escape'){if(!event.repeat)entitySearchInput.current?.focus();return;}
  const id=target.closest<HTMLElement>('[data-entity-row]')?.dataset.entityRow;
  if(event.key==='Enter'){if(!event.repeat)enterSearchEntity(id);return;}
  const current=matchedEntities.findIndex(row=>row.entity.id===id),step=event.key==='ArrowDown'?1:-1;
  if(current<0)return;
  for(let index=current+step;index>=0&&index<matchedEntities.length;index+=step){
   if(layerById.get(matchedEntities[index]!.entity.layerId)?.visible){focusSearchEntity(index);return;}
  }
 }
 function entityListKeyDown(event:ReactKeyboardEvent<HTMLDivElement>){
  if(event.defaultPrevented)return;
  const target=event.target as HTMLElement;
  if(target.closest('input,textarea,select,[contenteditable="true"]'))return;
  if(!target.closest('[role="option"]')){
   const documentShortcut=(event.ctrlKey||event.metaKey)&&['KeyS','KeyO','KeyN','KeyZ','Space'].includes(event.code);
   if(target.closest('button,a,[role="button"]')&&!documentShortcut)event.stopPropagation();
   return;
  }
  if(event.key.toLowerCase()!=='h'||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.repeat||event.ctrlKey||event.metaKey||event.altKey&&event.shiftKey)return;
  event.preventDefault();event.stopPropagation();
  changeObjectVisibility(event.altKey?'show-all':event.shiftKey?'hide-unselected':'hide-selected');
 }
 const modificationBlocked=!!activeDeleteRequest||pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft;
 const visibilityIdle=tool==='select'&&!busy&&!pending&&!activeDeleteRequest&&!offsetOpenRef.current;
 const requestFrame=useCallback((selectedOnly:boolean)=>{
  const access=visibilityAccess.current;
  if(!access||access.token!==visibilityToken||!access.visibility.isCurrent()||viewAccess.current.busy||isInteractionPending()||offsetOpenRef.current)return;
  if(!selectedOnly){setFitRequest(value=>value+1);return;}
  if(spatialView)requestSpatialNavigation('frame-selected');
  else setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action:'frame-selected'}));
 },[visibilityToken,spatialView,requestSpatialNavigation]);
 function locateMeasuredEntity(id:string){
  if(selectionReport&&!spatialView&&selectedSet.has(id)&&visibleObjectSet.has(id)&&!modificationBlocked){
   setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action:'frame-selected',frameEntityId:id}));
   return;
  }
  if(!selectLocatedEntity(id))return;
  setTool('select');
  setDrawingPropertyTab('geometry');
  requestFrame(true);
 }
 const visibleObjectIds=document.entities.filter(entity=>layerById.get(entity.layerId)?.visible&&!hiddenObjects.has(entity.id)).map(entity=>entity.id);
 const visibleObjectSet=new Set(visibleObjectIds);
 function selectSimilar(){
  const available=document.entities.filter(entity=>visibleObjectSet.has(entity.id)&&!layerById.get(entity.layerId)?.locked);
  const samples=available.filter(entity=>selectedSet.has(entity.id));
  if(samples.length)setSelectedIds(cadSelectSimilar(available,samples,entity=>[entity.layerId,entity.kind]).map(entity=>entity.id));
 }
 const canHideSelected=visibilityIdle&&selectedIds.some(id=>visibleObjectSet.has(id));
 const canHideUnselected=visibilityIdle&&visibleObjectIds.some(id=>!selectedSet.has(id));
 const canShowHidden=visibilityIdle&&objectVisibility.hiddenIds.length>0;
 const canEditVertices=editable&&!pending&&canEnterVertices(document,selectedIds);
 let canEditSelection=false,canJoinSelection=false;try{const chosen=cadDrawingEditableSelection(document,selectedIds);canEditSelection=editable&&chosen.length>0;canJoinSelection=canEditSelection&&chosen.length>1&&chosen.every(entity=>(entity.kind==='line'||entity.kind==='arc'||isWorkspacePath(entity)&&!entity.closed)&&entity.layerId===chosen[0]!.layerId);}catch{/* Entire selection must be editable. */}
 const extrusionEntity=selectedIds.length===1?document.entities.find(entity=>entity.id===selectedIds[0]):undefined;
 const canExtrudeEndpoint=canEditSelection&&tool==='vertex'&&endpointExtrudable&&!pending&&!!extrusionEntity&&(extrusionEntity.kind==='line'||isWorkspacePath(extrusionEntity)&&!extrusionEntity.closed);
 let canAddAngularDimension=false;
 try{if(canEditSelection&&tool==='vertex'&&!pending&&vertexInspection?.indices.length===1&&vertexInspection.entityId===selectedIds[0]&&document.dimensions.length<10000){angularCandidate(document,vertexInspection.entityId,vertexInspection.indices[0]!,'angle-eligibility');canAddAngularDimension=true;}}catch{/* The requested operation reports the invalid corner. */}
 const extendEntity=selectedIds.length===1?document.entities.find(entity=>entity.id===selectedIds[0]):undefined;
 const extendVertexCount=extendEntity?.kind==='line'?2:isWorkspacePath(extendEntity)&&!extendEntity.closed?extendEntity.points.length:0;
 const canExtend=canEditSelection&&!pending&&!!extendEntity&&(extendEntity.kind==='line'||extendEntity.kind==='arc'||isWorkspacePath(extendEntity)&&!extendEntity.closed)&&(tool!=='vertex'||vertexInspection?.entityId===extendEntity.id&&vertexInspection.indices.length===1&&extendVertexCount>0&&(vertexInspection.indices[0]===0||vertexInspection.indices[0]===extendVertexCount-1));
 const canChamferVertex=canEditSelection&&tool==='vertex'&&!pending&&chamferEligible;
 const canFilletVertex=canEditSelection&&tool==='vertex'&&!pending&&filletEligible;
 const subdivideSelectionCurrent=!!subdivideContext&&tool==='vertex'&&selectedIds.length===1&&selectedIds[0]===subdivideContext.entityId&&vertexInspection?.entityId===subdivideContext.entityId&&JSON.stringify(vertexInspection.indices)===JSON.stringify(subdivideContext.indices);
 let canSubdivide=false;
 const canDissolve=canEditSelection&&tool==='vertex'&&!pending&&!!extrusionEntity&&vertexInspection?.entityId===extrusionEntity.id&&cadDrawingCanDissolveVertices(extrusionEntity,vertexInspection.indices);
 const dissolveSelectionCurrent=!!dissolveContext&&tool==='vertex'&&selectedIds.length===1&&selectedIds[0]===dissolveContext.entityId&&vertexInspection?.entityId===dissolveContext.entityId&&JSON.stringify(vertexInspection.indices)===JSON.stringify(dissolveContext.indices);
 const dissolveOriginal=dissolveContext?entityById.get(dissolveContext.entityId):undefined;
 const dissolveCandidate=dissolvePreview?.result?.document.entities.find(entity=>entity.id===dissolveContext?.entityId);
 const dissolveViewportPreview=dissolveContext&&dissolvePreview?.owner===document&&dissolvePreview.result&&isWorkspacePath(dissolveOriginal)&&dissolveCandidate?{entity:dissolveCandidate,removedPoints:dissolvePreview.result.removedVertexIndices.map(index=>dissolveOriginal.points[index]!)}:undefined;
 if(canEditSelection&&tool==='vertex'&&!pending&&extrusionEntity&&vertexInspection?.entityId===extrusionEntity.id){try{canSubdivide=cadDrawingSubdivideEdgeIndices(extrusionEntity,vertexInspection.indices).length>0;}catch{/* Selection must contain complete editable edges. */}}
 let canConvertToPath=false,canReversePath=false;
 if(canEditSelection&&!pending){try{const chosen=cadDrawingEditableSelection(document,selectedIds);canConvertToPath=tool==='select'&&chosen.every(entity=>entity.kind==='line'||entity.kind==='polyline'||entity.kind==='circle'||entity.kind==='arc');canReversePath=(tool==='select'||tool==='vertex'&&selectedIds.length===1&&vertexInspection?.entityId===selectedIds[0]&&!!vertexInspection.indices.length)&&chosen.every(entity=>entity.kind==='line'||entity.kind==='arc'||isWorkspacePath(entity));}catch{/* The entire selection must remain editable. */}}
 const pathEditSelectionCurrent=!!pathEditContext&&tool===pathEditContext.tool&&JSON.stringify(selectedIds)===JSON.stringify(pathEditContext.ids)&&(!pathEditContext.vertexSelection||vertexInspection?.entityId===pathEditContext.vertexSelection.entityId&&JSON.stringify(vertexInspection.indices)===JSON.stringify(pathEditContext.vertexSelection.indices));
 const pathEditPreviewIds=new Set(pathEditContext?.ids??[]);
 const pathEditPreviewEntities=pathEditSelectionCurrent&&pathEditPreview?.owner===document&&pathEditPreview.result?pathEditPreview.result.document.entities.filter(entity=>pathEditPreviewIds.has(entity.id)):undefined;
 let canConnectEndpoints=false;
 if(canEditSelection&&!pending&&tool==='select'){try{canConnectEndpoints=connectable(cadDrawingEditableSelection(document,selectedIds));}catch{/* Full selection admission is atomic. */}}
 const connectSelectionCurrent=!!connectContext&&tool==='select'&&JSON.stringify(selectedIds)===JSON.stringify(connectContext.ids);
 const connectResult=connectSelectionCurrent&&connectPreview?.owner===document?connectPreview.result:null;
 const connectEntity=connectResult?.document.entities.find(entity=>entity.id===connectResult.entityId);
 const connectViewportPreview=connectResult&&connectEntity?{entity:connectEntity,bridgeSegments:connectResult.bridgeSegments}:undefined;
 const pathEditingReady=canEditSelection&&tool==='vertex'&&!pending&&isWorkspacePath(extrusionEntity);
 const canSplitPath=pathEditingReady&&pathEligibility.canSplitPath,canToggleClosed=pathEditingReady&&pathEligibility.canToggleClosed,canCloseEndpoints=pathEditingReady&&pathEligibility.canCloseEndpoints;
 const seedEmpty=useCallback((drawing:CadDrawingDocument,label:string)=>{
  const current=docRef.current;
  if(!editableRef.current||current.entities.length||current.dimensions.length||current.sourceCopy||
     isInteractionPending()||offsetOpenRef.current||!changeTool('select'))return false;
  if(!commit(drawing,label))return false;
  setSpatialView(false);setSelectedIds([]);setFitRequest(n=>n+1);
  return true;
 },[changeTool,commit]);
 const startBlock=useCallback<CadBlockInsert>(stamp=>{
  if(!stamp){setPlacing(undefined);return true;}
  const owner=textAuthority.current;
  if(!owner.editable||!owner.document.layers.some(l=>l.id===owner.layerId&&l.visible&&!l.locked)||!changeTool('select'))return false;
  setSpatialView(false);setPlacing({stamp,owner});return true;
 },[changeTool]);
 const livePlacement=placing&&dockTool?.open&&editable&&!modificationBlocked&&tool==='select'&&!spatialView&&
  placing.owner.document===document&&placing.owner.layerId===activeLayer&&placing.owner.historyKey===textHistoryKey&&
  placing.owner.contextKey===controlContextKey?placing:undefined;
 useLayoutEffect(()=>{if(placing&&!livePlacement)setPlacing(undefined);},[placing,livePlacement]);
 const blockPlacement:CadDrawingCanvasProps['blockPlacement']=livePlacement&&{
  stamp:livePlacement.stamp,cancel:()=>setPlacing(undefined),place:point=>{
   setPlacing(undefined);
   if(docRef.current!==document||isInteractionPending()||offsetOpenRef.current||!editableRef.current)return;
   try{
    const added=cadInsertBlock(document,activeLayer,point,livePlacement.stamp,zh);
    if(commit(added.document,t('插入图块','Insert block')+' · '+added.name)){
     setSelectedIds(added.block.members);if(!document.entities.length)setFitRequest(n=>n+1);
    }
   }catch(error){report(error instanceof Error?error.message:String(error));}
  }
 };
 const selectedBlocks=document.blocks?.filter(b=>selectedSet.has(b.members[0]!));
 useEffect(()=>{onActions?.({seedEmpty,startBlock,toggleGrid,canFrameSelected:canFrameSelected&&!busy&&!modificationBlocked,frameSelected:()=>requestFrame(true),canHideSelected,canHideUnselected,canShowHidden,hideSelected:()=>changeObjectVisibility('hide-selected'),hideUnselected:()=>changeObjectVisibility('hide-unselected'),showHidden:()=>changeObjectVisibility('show-all'),canCreateRegion:canCreateRegion&&!regionDraft,showCreateRegion,canUndoDraft:isPointDraftTool(tool)&&draftHistory.canUndoDraft,canRedoDraft:isPointDraftTool(tool)&&draftHistory.canRedoDraft,undoDraft:()=>requestDraft(),redoDraft:()=>requestDraft(true),tool,pending:!!activeDeleteRequest||pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft,canEditSelection,canJoinSelection,canExtrudeEndpoint,canSplitPath,canToggleClosed,canCloseEndpoints,canChamferVertex,showChamfer,canFilletVertex,showFillet,canAddAngularDimension,addAngularDimension,canExtend,showExtend,canSubdivide,showSubdivide,canDissolve,showDissolve,canConvertToPath,showConvertToPath,canReversePath,showReversePath,canConnectEndpoints,showConnectEndpoints,canEditVertices,canMakeSegment:canMakeSegment&&tool==='vertex'&&canEditSelection&&!pending,makeSegment,canSelectVertices:canSelectVertices&&tool==='vertex'&&canEditSelection&&!pending,selectVertices,canSnapCursorToSelection:snapEligibility.cursor,canSnapSelectionToCursor:snapEligibility.selection,openPivotMenu:()=>{if(!isInteractionPending()&&!offsetOpenRef.current)setPivotOpen(true);},openSnapMenu:()=>{if(!isInteractionPending()&&!offsetOpenRef.current)setSnapOpen(true);},snap:requestSnap,splitPath:()=>requestCanvas('split'),toggleClosed:()=>requestCanvas('toggle-closed'),closeEndpoints:makeSegment,extrude:()=>requestCanvas('extrude'),showJoin:()=>{if(!isInteractionPending()&&!offsetOpenRef.current)setShowJoinDialog(true);},showArray:()=>requestArray('linear'),showRadialArray:()=>requestArray('radial'),selectedCount:selectedIds.length,showOffset:()=>{if(isInteractionPending()||offsetOpenRef.current)return;setShowOffsetDialog(true);},isPending:()=>isInteractionPending()||offsetOpenRef.current,cancelPending:()=>{setPlacing(undefined);closeDeleteRequest();regionDraftRef.current=null;setRegionDraft(null);setRegionPreview(null);textDraftRef.current=null;setTextDraft(null);setShowOffsetDialog(false);setShowJoinDialog(false);setShowArrayDialog(false);setChamferContext(null);setFilletContext(null);setExtendContext(null);setSubdivideContext(null);setDissolveContext(null);setPathEditContext(null);setConnectContext(null);setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action:'cancel'}));},transform:mode=>requestCanvas(mode),setTool:changeTool,selectAll,deleteSelection,getSelectedIds:()=>[...selectionRef.current],fit:()=>requestFrame(false),duplicate:()=>requestCanvas('duplicate'),boxSelect:()=>{
  if(!spatialView){requestCanvas('box-select');return;}
  if(toolRef.current==='select'&&!viewAccess.current.busy&&!isInteractionPending()&&!offsetOpenRef.current)requestSpatialNavigation('box-select');
 },circleSelect:options=>{if(editableRef.current&&!isInteractionPending()&&!offsetOpenRef.current&&(toolRef.current==='select'||toolRef.current==='vertex'))vertexActions.current?.beginCircleSelect?.(options);},captureFocusLease:()=>vertexActions.current?.captureFocusLease?.()??null,mirror,showQuantities,showNetRegions});return()=>onActions?.(null);},[seedEmpty,startBlock,toggleGrid,canFrameSelected,busy,modificationBlocked,requestFrame,spatialView,requestSpatialNavigation,canHideSelected,canHideUnselected,canShowHidden,changeObjectVisibility,activeDeleteRequest,onActions,changeTool,requestArray,draftHistory,selectAll,deleteSelection,requestCanvas,mirror,showQuantities,showNetRegions,showChamfer,canChamferVertex,showFillet,canFilletVertex,canAddAngularDimension,canExtend,extendContext,canSubdivide,showSubdivide,subdivideContext,canDissolve,showDissolve,dissolveContext,canConvertToPath,showConvertToPath,canReversePath,showReversePath,pathEditContext,canConnectEndpoints,showConnectEndpoints,connectContext,textDraft,regionDraft,canCreateRegion,showCreateRegion,canEditVertices,canMakeSegment,makeSegment,canSelectVertices,selectVertices,vertexInspection,chamferContext,filletContext,tool,pending,showOffsetDialog,showJoinDialog,showArrayDialog,canEditSelection,canJoinSelection,canExtrudeEndpoint,canSplitPath,canToggleClosed,canCloseEndpoints,snapEligibility,requestSnap,selectedIds.length]);
 const closeText=(draft:TextDraft)=>{if(textDraftRef.current!==draft)return;textDraftRef.current=null;setTextDraft(null);setCanvasCommand(previous=>({sequence:(previous?.sequence??0)+1,action:'cancel'}));};
 const placeText=(anchor:CadDrawingPoint,height:number)=>{
  const authority=textAuthority.current;
  if(!authority.editable||authority.tool!=='text'||isInteractionPending()||offsetOpenRef.current||docRef.current!==authority.document||authority.document!==document||authority.historyKey!==textHistoryKey||authority.contextKey!==controlContextKey||authority.layerId!==activeLayer)return false;
  const layer=authority.document.layers.find(item=>item.id===authority.layerId);
  if(!layer?.visible||layer.locked||!Number.isFinite(height)||height<=0||!anchor.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000))return false;
  const draft:TextDraft={id:crypto.randomUUID(),document:authority.document,historyKey:authority.historyKey,contextKey:authority.contextKey,layerId:authority.layerId,anchor:[...anchor],height};
  textDraftRef.current=draft;setTextDraft(draft);return true;
 };
 const applyText=(draft:TextDraft,content:string,height:number)=>{
  const authority=textAuthority.current,layer=authority.document.layers.find(item=>item.id===draft.layerId);
  if(textDraftRef.current!==draft||!authority.editable||authority.tool!=='text'||authority.document!==draft.document||authority.historyKey!==draft.historyKey||authority.contextKey!==draft.contextKey||authority.layerId!==draft.layerId||!layer?.visible||layer.locked)return false;
  try{
   const entity=cadValidateDrawingEntity({id:`entity-${crypto.randomUUID()}`,layerId:draft.layerId,kind:'text',text:content,anchor:[...draft.anchor],height,xAxis:[1,0],yAxis:[0,1],attachmentPoint:1});
   if(!commit({...draft.document,entities:[...draft.document.entities,entity]},t('\u6dfb\u52a0\u6587\u5b57','Add text')))return false;
   if(textDraftRef.current===draft){textDraftRef.current=null;setTextDraft(null);setSelectedIds([entity.id]);setTool('select');}
   return true;
  }catch(error){report(error instanceof Error?error.message:String(error));return false;}
 };
 const tools:Array<{id:CadDrawingTool;cn:string;en:string;icon:'select'|'minus'|'join-table'|'square'|'circle'|'edit'|'cut'|'font'|'flow-branch'}>=[{id:'select',cn:'选择',en:'Select',icon:'select'},{id:'line',cn:'直线',en:'Line',icon:'minus'},{id:'polyline',cn:'连续线',en:'Polyline',icon:'join-table'},{id:'rectangle',cn:'矩形轮廓',en:'Rectangle contour',icon:'square'},{id:'circle',cn:'圆',en:'Circle',icon:'circle'},{id:'ellipse',cn:'椭圆',en:'Ellipse',icon:'circle'},{id:'bezier',cn:'三次贝塞尔曲线',en:'Cubic Bezier',icon:'flow-branch'},{id:'vertex',cn:'顶点编辑',en:'Edit vertices',icon:'edit'},{id:'trim',cn:'修剪',en:'Trim',icon:'cut'},{id:'path',cn:'连续线弧路径',en:'Line / arc path',icon:'join-table'},{id:'arc',cn:'圆弧（三点）',en:'Arc (3 points)',icon:'circle'},{id:'slot',cn:'长圆槽轮廓',en:'Slot contour',icon:'circle'},{id:'polygon',cn:'正多边形',en:'Regular polygon',icon:'circle'},{id:'text',cn:'\u6587\u5b57',en:'Text',icon:'font'}];
 const createShapes=(shapes:readonly CadDrawingShape[],label:string)=>{
  const layer=document.layers.find(l=>l.id===activeLayer);
  if(!layer?.visible||layer.locked){report(t('请选择可见且未锁定的图层','Choose a visible, unlocked layer'));return false;}
  try{
   const entities=shapes.map((shape,index)=>cadDrawingCreateEntity(shape,{
    id:`entity-${globalThis.crypto?.randomUUID?.()??`${Date.now().toString(36)}-${index}`}`,layerId:activeLayer,
   }));
   const accepted=commit({...document,entities:[...document.entities,...entities]},label);
   if(accepted)setSelectedIds(entities.map(entity=>entity.id));
   return accepted;
  }catch(error){report(error instanceof Error?error.message:String(error));return false;}
 };
 const create=(shape:CadDrawingShape)=>createShapes([shape],t('绘制图元','Draw entity'));
 const vertexCommit=useCallback((entityId:string,updates:readonly {index:number;point:CadDrawingPoint}[])=>{
  if(!editableRef.current)return false;
  const doc=docRef.current,entity=doc.entities.find(entity=>entity.id===entityId);
  if(!entity||(entity.kind!=='line'&&!isWorkspacePath(entity))||!doc.layers.some(layer=>layer.id===entity.layerId&&layer.visible&&!layer.locked))return false;
  const points=(entity.kind==='line'?[entity.start,entity.end]:entity.points).map(point=>[...point] as CadDrawingPoint),seen=new Set<number>();
  if(!updates.length)return false;
  for(const update of updates){if(!Number.isInteger(update.index)||update.index<0||update.index>=points.length||seen.has(update.index))return false;seen.add(update.index);points[update.index]=update.point;}
  const replacement:CadDrawingEntity=entity.kind==='line'?{...entity,start:points[0]!,end:points[1]!}:{...entity,points};
  if(JSON.stringify(cadValidateDrawingEntity(replacement))===JSON.stringify(cadValidateDrawingEntity(entity)))return true;
  return commit({...doc,entities:doc.entities.map(item=>item.id===entity.id?replacement:item)},zh?'移动顶点':'Move vertices');
 },[commit,zh]);
 const extrudeCommit=useCallback((entityId:string,endpoint:'start'|'end',point:CadDrawingPoint)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||selectionRef.current.length!==1||selectionRef.current[0]!==entityId)return false;
  try{return commit(cadDrawingExtrudeEndpoint(docRef.current,entityId,endpoint,point),zh?'挤出端点':'Extrude endpoint');}catch(error){report(error instanceof Error?error.message:String(error));return false;}
 },[commit,report,zh]);
 const splitCommit=useCallback((entityId:string,index:number)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||isInteractionPending()||offsetOpenRef.current||selectionRef.current.length!==1||selectionRef.current[0]!==entityId)return false;
  try{const before=docRef.current.entities.find(entity=>entity.id===entityId),result=cadDrawingSplitAtVertex(docRef.current,entityId,index,{allocateId:()=>`entity-${crypto.randomUUID()}`});if(!commit(result.document,zh?'切开路径':'Split path'))return false;setSelectedIds(result.selectedIds);const splitNotice=isWorkspacePath(before)&&before.closed?(zh?'已切开闭合路径，所有线段和尺寸保留；开放路径不计算围合面积':'Closed path cut; all edges and dimensions retained. Open paths have no enclosed area.'):(zh?'路径已切为两条，原线段、尺寸和来源保留':'Path split into two; original edges, dimensions and sources retained.');report(result.retiredDimensionIds.length?`${zh?'路径已切开，边尺寸保留；已移除失效角度标注':'Path split; edge dimensions retained; invalid angular dimensions removed'}: ${result.retiredDimensionIds.length}`:splitNotice);return true;}catch(error){report(error instanceof Error?error.message:String(error));return false;}
 },[commit,report,zh]);
 const setClosedCommit=useCallback((entityId:string,closed:boolean)=>{
  if(!editableRef.current||toolRef.current!=='vertex'||isInteractionPending()||offsetOpenRef.current||selectionRef.current.length!==1||selectionRef.current[0]!==entityId)return false;
  try{const before=docRef.current.entities.find(entity=>entity.id===entityId);if(!isWorkspacePath(before)||before.closed===closed)return false;const result=cadDrawingSetClosed(docRef.current,entityId,closed),label=closed?(zh?'闭合路径':'Close path'):(zh?'打开路径':'Open path');if(!commit(result.document,label))return false;report(result.retiredDimensionIds.length?`${label} · ${zh?'已移除不再适用的关联尺寸':'Linked dimensions removed'}: ${result.retiredDimensionIds.length}`:label);return true;}catch(error){report(error instanceof Error?error.message:String(error));return false;}
 },[commit,report,zh]);
 const trim=useCallback((entityId:string,pick:CadDrawingPoint)=>{
  if(!editableRef.current)return false;
  try{const doc=docRef.current,options={entityId,pick,allocateId:()=>`entity-${crypto.randomUUID()}`},target=doc.entities.find(entity=>entity.id===entityId),result=target?.kind==='path'?cadDrawingTrimPath(doc,options):target?.kind==='line'?cadDrawingTrimLine(doc,options):cadDrawingTrimCurve(doc,options);
   if(!commit(result.document,zh?'修剪图元':'Trim entity'))return false;
   setSelectedIds(result.selectedIds);
   const unit=docRef.current.displayUnit??'m',factor=unit==='mm'?1000:unit==='cm'?100:1,length=cadDrawingFormatNumber(result.removedLength*factor);
   report(`${zh?'已修剪长度':'Trimmed length'}: ${length} ${unit}${result.retiredDimensionIds.length?` · ${zh?'修剪后已移除不再适用的关联尺寸':'Linked dimensions removed after trim'}: ${result.retiredDimensionIds.length}`:''}`);return true;
  }catch(error){report(`${zh?'修剪未完成':'Trim failed'}: ${error instanceof Error?error.message:String(error)}`);return false;}
 },[commit,report,zh]);
 const transform=(replacements:CadDrawingEntity[])=>{
  if(!editableRef.current)return false;
  const doc=docRef.current;
  try{const selected=cadDrawingEditableSelection(doc,selectionRef.current),ids=new Map(replacements.map(entity=>[entity.id,entity]));
   if(!selected.length||ids.size!==replacements.length||ids.size!==selected.length||selected.some(entity=>!ids.has(entity.id)))return false;
   if(replacements.some(entity=>entity.layerId!==doc.entities.find(original=>original.id===entity.id)?.layerId))return false;
   const next=cadValidateDrawingDocument({...doc,entities:doc.entities.map(entity=>ids.get(entity.id)??entity)});if(JSON.stringify(next)===JSON.stringify(cadValidateDrawingDocument(doc)))return true;
   return commit(next,t('变换图元','Transform entities'));
  }catch(error){report(error instanceof Error?error.message:String(error));return false;}
 };
 const canvasStatus=useCallback((next:CadDrawingCanvasStatus)=>{setCanFrameSelected(previous=>previous===!!next.canFrameSelected?previous:!!next.canFrameSelected);setPickedEdge(previous=>previous?.entityId===next.edgeSelection?.entityId&&previous?.edgeIndex===next.edgeSelection?.edgeIndex&&previous?.revision===next.edgeSelection?.revision?previous:next.edgeSelection);const draft={canUndoDraft:!!next.canUndoDraft,canRedoDraft:!!next.canRedoDraft};draftHistoryRef.current=draft;setDraftHistory(previous=>previous.canUndoDraft===draft.canUndoDraft&&previous.canRedoDraft===draft.canRedoDraft?previous:draft);setVertexInspection(previous=>previous?.entityId===next.vertexSelection?.entityId&&JSON.stringify(previous?.indices)===JSON.stringify(next.vertexSelection?.indices)?previous:next.vertexSelection?{entityId:next.vertexSelection.entityId,indices:[...next.vertexSelection.indices]}:undefined);setCanMakeSegment(previous=>previous===!!next.canMakeSegment?previous:!!next.canMakeSegment);setCanSelectVertices(previous=>previous===!!next.canSelectVertices?previous:!!next.canSelectVertices);const value=!!next.controlPending||!!next.selectionPending||!!next.draftPending||next.points.length>0||next.mode!==null;pendingRef.current=value;setPending(previous=>previous===value?previous:value);setChamferEligible(previous=>previous===!!next.canChamferVertex?previous:!!next.canChamferVertex);setFilletEligible(previous=>previous===!!next.canFilletVertex?previous:!!next.canFilletVertex);setEndpointExtrudable(previous=>previous===!!next.canExtrudeEndpoint?previous:!!next.canExtrudeEndpoint);setPathEligibility(previous=>previous.canSplitPath===!!next.canSplitPath&&previous.canToggleClosed===!!next.canToggleClosed&&previous.canCloseEndpoints===!!next.canCloseEndpoints?previous:{canSplitPath:!!next.canSplitPath,canToggleClosed:!!next.canToggleClosed,canCloseEndpoints:!!next.canCloseEndpoints});setSnapEligibility(previous=>previous.cursor===!!next.canSnapCursorToSelection&&previous.selection===!!next.canSnapSelectionToCursor?previous:{cursor:!!next.canSnapCursorToSelection,selection:!!next.canSnapSelectionToCursor});statusRef.current?.(next.message);},[]);
 const changeLayer=(id:string,field:'visible'|'locked')=>(isInteractionPending()||offsetOpenRef.current)?false:commit({...document,layers:document.layers.map(l=>l.id===id?{...l,[field]:!l[field]}:l)},t('更新图层','Update layer'));
 function setFilteredLayersVisible(visible:boolean){
  if(isolatedLayers||modificationBlocked)return;
  const target=markedLayerIds.length?new Set(markedLayerIds):filteredLayerIds;
  if(document.layers.some(layer=>target.has(layer.id)&&layer.visible!==visible))
   commit({...document,layers:document.layers.map(layer=>target.has(layer.id)?{...layer,visible}:layer)},
    visible?t('显示图层','Show layers'):t('隐藏图层','Hide layers'));
 }
 const isolationTargets=markedLayerIds.length?markedLayerIds:selectedLayerIds;
 function isolateLayers(){
  if(isolatedLayers||modificationBlocked||!isolationTargets.length)return;
  const only=new Set(isolationTargets), before=new Map(document.layers.map(layer=>[layer.id,layer.visible]));
  if(document.layers.every(layer=>only.has(layer.id)===layer.visible))return;
  if(commit({...document,layers:document.layers.map(layer=>({...layer,visible:only.has(layer.id)}))},t('隔离图层','Isolate layers')))
   setLayerIsolation({scope:layerScope,before,only});
 }
 function restoreLayers(){
  if(!isolatedLayers||modificationBlocked)return;
  if(commit({...document,layers:document.layers.map(layer=>({...layer,visible:isolatedLayers.before.get(layer.id)!}))},t('恢复图层显隐','Restore layer visibility')))
   setLayerIsolation(undefined);
 }
 return <section className="cad-drawing-workspace" aria-label={t('通用二维绘图','General 2D drawing')} onKeyDown={event=>{
   if(event.code==='NumpadDecimal'&&!event.defaultPrevented&&(event.target as HTMLElement).closest('[role="option"]')){
    event.preventDefault();event.stopPropagation();
    if(!event.nativeEvent.isComposing&&event.nativeEvent.keyCode!==229&&!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey)requestFrame(true);
    return;
   }
  if(event.defaultPrevented||event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||!editable||isInteractionPending()||offsetOpenRef.current)return;
  const target=event.target as HTMLElement;if(target.closest('input,textarea,select')||!target.closest('[data-testid="cad-drawing-canvas"]'))return;
  if(tool!=='vertex'&&!canEnterVertices(document,selectedIds))return;event.preventDefault();setTool(previous=>previous==='vertex'?'select':'vertex');
 }}>
  <header className="cad-drawing-topbar"><Button small minimal className="cad-drawing-compact-label" active={spatialView} icon="cube" aria-label={spatialView?t('返回绘图平面','Return to drawing plane'):t('空间观察','Spatial view')} text={spatialView?t('返回绘图平面','Return to drawing plane'):t('空间观察','Spatial view')} onClick={()=>setSpatialView(value=>!value)}/><span className="cad-drawing-mode">{t('二维绘图','2D drawing')}</span><HTMLSelect aria-label={t('当前图层','Active layer')} value={activeLayer} disabled={modificationBlocked} onChange={e=>setActiveLayer(e.target.value)} options={document.layers.map(l=>({value:l.id,label:l.name,disabled:!l.visible||l.locked}))}/><Button small minimal className="cad-drawing-compact-label" active={snapEnabled} icon="locate" aria-label={t('吸附','Snap')} onClick={()=>setSnapEnabled(value=>!value)} text={t('吸附','Snap')} title={t('切换吸附 · Shift Tab','Toggle snapping · Shift Tab')}/><CadDrawingSnapSettings locale={locale} kinds={snapKinds} onChange={setSnapKinds} gridEnabled={snapGrid} onGridChange={setSnapGrid} disabled={busy}/><Button small minimal className="cad-drawing-compact-label" icon="calculator" aria-label={t('量测明细','Measurements')} active={measurementPane!==null} aria-expanded={measurementPane!==null} text={t('量测明细','Measurements')} onClick={()=>changeMeasurementPane(measurementPane?null:'geometry')}/>
   {dockTool&&<Button small minimal className="cad-drawing-compact-label" icon={dockTool.icon} text={dockTool.label}
    aria-label={dockTool.label} active={dockTool.open} aria-expanded={dockTool.open} disabled={!dockTool.open&&(busy||modificationBlocked)}
    onClick={()=>dockTool.setOpen(!dockTool.open)}/>}
   {!!selectedBlocks?.length&&<Button small minimal icon="ungroup-objects" text={t('分解图块','Explode blocks')}
    disabled={!canEditSelection||modificationBlocked||!editable} onClick={()=>{
     if(isInteractionPending()||offsetOpenRef.current||docRef.current!==document)return;
     if(commit({...document,blocks:document.blocks?.filter(b=>!selectedSet.has(b.members[0]!))},t('分解图块','Explode blocks')))setSelectedIds(selectedIds);
    }}/>}
   {document.sourceCopy?<span className="cad-drawing-source-copy" title={`${document.sourceCopy.source.fileName} · ${document.sourceCopy.source.sourceSha256} · ${t('世界原点','World origin')}: ${document.originMetres?.join(', ')??'0, 0, 0'} m`}>{t('源图副本','Source copy')}: {document.sourceCopy.source.fileName}</span>:null}<Button small minimal className="cad-drawing-compact-label" icon="duplicate" aria-label={t('偏移副本','Offset copies')} text={t('偏移副本','Offset copies')} disabled={!canEditSelection||pending||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft} onClick={()=>setShowOffsetDialog(true)}/><Button small minimal icon="duplicate" aria-label={t("线性阵列","Linear array")} title={t("线性阵列","Linear array")} disabled={!canEditSelection||pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft||tool==='vertex'} onClick={()=>requestArray('linear')}/><Button small minimal icon={<CadDrawingRadialArrayIcon/>} aria-label={t("圆周阵列","Circular array")} title={t("圆周阵列","Circular array")} disabled={!canEditSelection||pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft||tool==='vertex'} onClick={()=>requestArray('radial')}/><Button small minimal icon="cut" aria-label={t("顶点直线倒角","Vertex chamfer")} title={t("顶点直线倒角 · Ctrl Shift B","Vertex chamfer · Ctrl Shift B")} disabled={!canChamferVertex||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft} onClick={showChamfer}/><Button small minimal icon="curved-range-chart" aria-label={t("顶点圆角","Vertex fillet")} title={t("顶点圆角","Vertex fillet")} disabled={!canFilletVertex||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft} onClick={showFillet}/><Button small minimal icon="polygon-filter" aria-label={t('净区域量测','Net region measurements')} title={t('净区域量测（含孔洞）','Net region measurements (including holes)')} disabled={busy||pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft||!document.entities.length} onClick={showNetRegions}/><CadDrawingPivotControls cursor={cursor} pivotMode={pivotMode} displayUnit={document.displayUnit} locale={locale} disabled={busy||pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft} pivotOpen={pivotOpen} snapOpen={snapOpen} onPivotOpenChange={setPivotOpen} onSnapOpenChange={setSnapOpen} onPivotModeChange={changePivot} onCursorChange={changeCursor} onCommand={requestSnap} canCursorToSelection={snapEligibility.cursor} canSelectionToCursor={snapEligibility.selection}/><span className="cad-drawing-topbar-spacer"/><label>{t('单位','Units')} <HTMLSelect aria-label={t('显示单位','Display units')} value={document.displayUnit??'m'} disabled={!editable||modificationBlocked} options={['m','cm','mm']} onChange={e=>commitProperties({...document,displayUnit:e.target.value as 'm'|'cm'|'mm'},t('切换显示单位','Change display units'),{annotationOnly:true})}/></label><Button small minimal icon="zoom-to-fit" title={t('显示全部 · Home','Frame all · Home')} disabled={busy||modificationBlocked} onClick={()=>requestFrame(false)}/></header>
  <Alert isOpen={!!activeDeleteRequest} canEscapeKeyCancel canOutsideClickCancel intent="danger" icon="trash" confirmButtonText={t('删除','Delete')} cancelButtonText={t('取消','Cancel')} onOpening={node=>{if(deleteRequestRef.current===activeDeleteRequest)node.querySelector<HTMLButtonElement>('button')?.focus();}} onConfirm={()=>closeDeleteRequest(true,activeDeleteRequest)} onCancel={()=>closeDeleteRequest(false,activeDeleteRequest)}><p>{t('删除选中的图元及其关联标注？','Delete selected entities and their linked dimensions?')}</p></Alert>
  <div className="cad-drawing-body" style={panelLayout?.style}>
   {panelLayout&&(showTree||showProperties)?<CadBlenderPanelResizer layout={panelLayout} copy={cadBlenderCopy(locale)} split={showTree&&showProperties}/>:null}<nav className="cad-drawing-tools" aria-label={t('绘图工具','Drawing tools')}>{tools.map(item=><Button key={item.id} minimal active={tool===item.id} icon={item.id==='select'?<CadDraftToolIcon tool="select"/>:item.id==='ellipse'?<CadDrawingEllipseIcon/>:item.id==='arc'?<CadDrawingArcIcon/>:item.id==='slot'?<CadDrawingSlotIcon/>:item.id==='polygon'?<CadDrawingRegularPolygonIcon/>:item.icon} title={t(item.cn,item.en)} aria-label={t(item.cn,item.en)} disabled={(!editable&&item.id!=='select')||item.id==='vertex'&&selectedIds.length>0&&!canEditVertices||((pending||showOffsetDialog||showJoinDialog||showArrayDialog||!!chamferContext||!!filletContext||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft)&&item.id!==tool)} onClick={()=>changeTool(item.id)} />)}<Button minimal icon="polygon-filter" aria-label={t("创建填充区域","Create filled region")} title={t("创建填充区域 · F","Create filled region · F")} disabled={!canCreateRegion||modificationBlocked} onClick={showCreateRegion}/></nav>
   <div className="cad-drawing-center">
    {tool==='select'&&!spatialView&&selectedIds.length>0&&<div className="cad-drawing-selection-actions">
     <Button small minimal icon="multi-select" disabled={busy||modificationBlocked} text={t('选择类似图元','Select similar objects')} onClick={selectSimilar}/>
     <Button small minimal icon="calculator" disabled={busy||modificationBlocked} text={t('量测所选','Measure selection')} onClick={()=>{setSelectionReport(value=>value+1);changeMeasurementPane('geometry');}}/>
    </div>}
    <div className="cad-drawing-canvas"><div style={{height:'100%'}}><CadDrawingCanvas appearance={appearance} spatialInput={spatialView} onSpatialActions={receiveSpatialActions} onSpatialPreview={spatialView?receiveSpatialPreview:undefined} showGrid={showGrid} snapGrid={snapGrid} bezierHandles={bezierHandles} bezierInput={bezierInput} onBezierInputChange={setBezierInput} document={document} navigationBlocked={busy||modificationBlocked} hiddenEntityIds={objectVisibility.hiddenIds} onVisibilityCommand={changeObjectVisibility} historyContext={historyContext} onControlFCommit={commitControlF} onControlBezierEditCommit={commitControlBezierEdit} onControlVertexEditCommit={commitControlVertexEdit} onControlTransformCommit={commitControlTransform} draftContextKey={bezierContextKey} inspectedEdge={edgeInspection?.owner===document?edgeInspection.selection:undefined} onVertexActions={receiveVertexActions} onChamferRequest={showChamfer} onDissolveRequest={showDissolve} dissolvePreview={dissolveViewportPreview} pathEditPreview={pathEditPreviewEntities} connectPreview={connectViewportPreview} onFilletRequest={showFillet} subdividePreview={subdivideContext&&subdividePreview?.owner===document?subdividePreview.entity:undefined} filletPreview={filletContext&&filletPreview?.owner===document?filletPreview.entity:undefined} chamferPreview={chamferContext&&chamferPreview?.owner===document?chamferPreview.entity:undefined} extendPreview={extendContext&&extendPreview?.owner===document?extendPreview.entity:undefined} arrayPreview={showArrayDialog&&arrayPreview?.owner===document?arrayPreview.entities:undefined} boundaryPreview={showNetRegionReport&&boundaryPreview?.owner===document?boundaryPreview.contours:undefined} regionPreviewIds={showNetRegionReport&&netRegionPreview?.owner===document?netRegionPreview.ids:undefined} pivotMode={pivotMode} cursor={cursor} onCursorChange={changeCursor} onOpenPivotMenu={()=>setPivotOpen(true)} onOpenSnapMenu={()=>setSnapOpen(true)} historyEntryId={historyEntryId} previewEntities={activeRegionDraft&&regionPreview?.owner===activeRegionDraft&&regionPreview.entity?[regionPreview.entity]:(showOffsetDialog||showJoinDialog)&&offsetPreview?.owner===document?offsetPreview.entities:undefined} tool={tool} selectedIds={selectedIds} blockPlacement={blockPlacement} onSelect={ids=>setSelectedIds(cadBlockPick(document.blocks,ids,selectedIds))} onCreateRegionRequest={showCreateRegion} canCreateRegion={canCreateRegion} onPlaceText={placeText} onCreate={create} commandLine={{active:commandTool===tool?commandTool:null,start:startDrawingCommand,finish:finishDrawingCommand,setSnap:setSnapEnabled,createLines:shapes=>createShapes(shapes,t('绘制连续直线','Draw line series'))}} onTransform={transform} onDelete={deleteSelection} onRequestDelete={requestDelete} onDuplicateCommit={duplicateCommit} onVertexCommit={vertexCommit} onExtrudeCommit={extrudeCommit} onSplitCommit={splitCommit} onSetClosedCommit={setClosedCommit} onTrim={trim} command={canvasCommand} onStatus={canvasStatus} locale={locale} readOnly={!editable||!!activeTextDraft||!!activeRegionDraft||!!activeDeleteRequest} referencePaths={referencePaths} snapEnabled={snapEnabled} snapKinds={snapKinds} onToggleSnapping={()=>setSnapEnabled(value=>!value)} fitRequest={fitRequest}/></div>{spatialView&&<CadDrawingSpatialViewport navigationRequest={spatialNavigation} snap={spatialPreview.snap} referencePaths={referencePaths} previewEntities={spatialPreview.entities} measurement={spatialPreview.measurement} drawingEnabled={editable&&!busy&&(tool!=='select'||pending)} drawingPending={pending} onZoom={zoom=>spatialActions.current?.zoom(zoom)} onPoint={(...args)=>spatialActions.current?.point(...args)} onDrawingKey={(event,released)=>spatialActions.current?.key(event,released)} document={document} hiddenIds={objectVisibility.hiddenIds} selectedIds={selectedIds} onSelect={setSelectedIds} onPlan={()=>setSpatialView(false)} locale={locale} showGrid={showGrid} fitRequest={fitRequest}/>}</div>
   </div>
   {(showTree||showProperties)&&<aside className="cad-drawing-sidebar" data-split={showTree&&showProperties} data-shared-layout={Boolean(panelLayout)}>
    {showTree&&<div className="cad-drawing-outliner-pane cad-drawing-outliner">
      <CadLayerTools zh={zh} query={layerQuery} onQuery={value=>{setLayerQuery(value);setEntityPage(0);setLayerLocation(undefined);}}
       shown={filteredLayers.length} total={document.layers.length} blocked={!editable||modificationBlocked||!!isolatedLayers}
       filter={layerFilter} onFilter={value=>{setLayerFilter(value);setEntityPage(0);setLayerLocation(undefined);}}
       marked={markedLayerIds.length} onMarkFiltered={()=>marks.mark(filteredLayers.map(layer=>layer.id))} onClearMarks={marks.clear}
       onVisibility={setFilteredLayersVisible} onLocate={selectedLayerIds.length===1?()=>{
        setLayerQuery('');setLayerFilter('all');setEntitySearch('');setEntityPage(0);setLayerLocation({id:selectedLayerIds[0]!});
       }:undefined} onIsolate={isolationTargets.length?isolateLayers:undefined} onRestore={isolatedLayers?restoreLayers:undefined}/>
      <header className="cad-native-browser-header">
        <Icon icon="diagram-tree" size={13}/>
        {document.entities.length>0&&<InputGroup small fill inputRef={entitySearchInput} leftIcon="search"
       aria-label={t('搜索图元','Search entities')} placeholder={t('名称、图层或源图句柄','Name, layer or source handle')}
       value={entitySearch} onChange={event=>{setEntitySearch(event.target.value);setEntityPage(0);}}
       onKeyDown={entitySearchKeyDown}
       rightElement={entitySearch?<Button small minimal icon="cross" aria-label={t('清除图元搜索','Clear entity search')}
        onClick={()=>{setEntitySearch('');setEntityPage(0);entitySearchInput.current?.focus();}}/>:undefined}/>}
        {!document.entities.length&&<strong>{t('图纸结构','Drawing structure')}</strong>}
      </header>
      {matchedEntities.length>100&&<nav aria-label={t('图元分页','Entity pages')} style={{display:'flex',alignItems:'center',gap:4,flexWrap:'wrap'}}><Button small minimal icon="chevron-left" aria-label={t('上一页图元','Previous entities')} disabled={page===0} onClick={()=>setEntityPage(page-1)}/><span>{page*100+1}–{Math.min((page+1)*100,matchedEntities.length)} / {matchedEntities.length}</span><Button small minimal icon="chevron-right" aria-label={t('下一页图元','Next entities')} disabled={(page+1)*100>=matchedEntities.length} onClick={()=>setEntityPage(page+1)}/></nav>}
      <div ref={entityList} role="listbox" onKeyDownCapture={entityListNavigationKeyDown} onKeyUpCapture={event=>{if(event.key==='Enter'&&(event.target as HTMLElement).closest('[role="option"]')){event.preventDefault();event.stopPropagation();}}} onKeyDown={entityListKeyDown} aria-label={t('图元列表','Entities')} aria-multiselectable="true">
         {filteredLayers.map(layer=>{
          const rows=visibleLayerRows.get(layer.id)??[];
          if(entitySearch.trim()&&!rows.length)return null;
          const expanded=Boolean(entitySearch.trim())||!collapsedLayers.has(layer.id);
          return <div role="group" aria-label={layer.name} key={layer.id}>
             <div className={`cad-drawing-layer-group${activeLayer===layer.id?' is-active':''}`} data-drawing-layer={layer.id}
               data-layer-located={layerLocation?.id===layer.id?'true':undefined} data-layer-marked={markedLayerIds.includes(layer.id)||undefined}>
              <Button small minimal icon={expanded?'chevron-down':'chevron-right'} aria-expanded={expanded}
                aria-label={`${expanded?t('收起图层','Collapse layer'):t('展开图层','Expand layer')} ${layer.name}`}
                disabled={Boolean(entitySearch.trim())} onClick={()=>toggleLayerGroup(layer.id)}/>
              <Button small minimal className="cad-drawing-layer-name" icon={<span className="cad-draft-layer-swatch" aria-hidden="true" style={{background:cadDrawingLayerInk(layer.id,appearance)}}/>} text={layer.name}
                title={layer.name} aria-pressed={activeLayer===layer.id} disabled={modificationBlocked} onClick={()=>setActiveLayer(layer.id)}/>
              <Button small minimal icon={layer.visible?'eye-open':'eye-off'} aria-label={`${layer.visible?t('隐藏图层','Hide layer'):t('显示图层','Show layer')} ${layer.name}`}
                disabled={!editable||modificationBlocked||!!isolatedLayers} onClick={()=>changeLayer(layer.id,'visible')}/>
              <Button small minimal icon={layer.locked?'lock':'unlock'} aria-label={`${layer.locked?t('解锁图层','Unlock layer'):t('锁定图层','Lock layer')} ${layer.name}`}
                disabled={!editable||modificationBlocked} onClick={()=>changeLayer(layer.id,'locked')}/>
               <CadLayerMark name={layer.name} zh={zh} marked={markedLayerIds.includes(layer.id)} onToggle={()=>marks.toggle(layer.id)}/>
            </div>
            {expanded&&rows.map(({entity,label})=>{return <div key={entity.id} data-entity-row={entity.id} data-object-hidden={hiddenObjects.has(entity.id)?'true':'false'} className="cad-blender-object-row cad-drawing-object-row"><Button small minimal fill role="option" aria-selected={selectedSet.has(entity.id)} active={selectedSet.has(entity.id)} disabled={!layer?.visible} icon={entity.kind==='spline'?'curved-range-chart':entity.kind==='ellipse'?<CadDrawingEllipseIcon/>:entity.kind==='text'?'font':entity.kind==='arc'?<CadDrawingArcIcon/>:entity.kind==='circle'?'circle':entity.kind==='line'?'minus':'polygon-filter'} text={label} onClick={e=>{const access=visibilityAccess.current;if(!access||access.token!==visibilityToken||!access.visibility.isCurrent())return;if(hiddenObjects.has(entity.id)){if(!visibilityIdle)return;access.visibility.reveal([entity.id]);}setSelectedIds(e.shiftKey?cadBlockPick(document.blocks,selectedIds.includes(entity.id)?selectedIds.filter(id=>id!==entity.id):[...selectedIds,entity.id],selectedIds):[entity.id]);}}/><Button small minimal icon={hiddenObjects.has(entity.id)?'eye-off':'eye-open'} aria-label={`${hiddenObjects.has(entity.id)?t('显示','Show'):t('隐藏','Hide')} ${entity.name??entity.id}`} title={hiddenObjects.has(entity.id)?t('显示图元','Show entity'):t('隐藏图元','Hide entity')} disabled={!visibilityIdle||!layer?.visible} onClick={()=>changeObjectVisibility('hide-selected',entity.id)}/></div>;})}
          </div>;
        })}
        {!matchedEntities.length&&<div role="status">{document.entities.length?t('未找到对象','No matching entities'):t('暂无对象','No entities yet')}</div>}
      </div>
      <div className="cad-drawing-layer-actions">{addingLayer?<form className="cad-drawing-new-layer" onSubmit={event=>{event.preventDefault();if((isInteractionPending()||offsetOpenRef.current))return;const name=newLayer.trim();if(!name)return;const id=`layer-${globalThis.crypto?.randomUUID?.()??Date.now().toString(36)}`;if(commit({...document,layers:[...document.layers,{id,name,visible:true,locked:false}]},t('添加图层','Add layer'))){setActiveLayer(id);setNewLayer('');setAddingLayer(false);}}}><InputGroup small autoFocus aria-label={t('新图层名称','New layer name')} placeholder={t('新图层','New layer')} value={newLayer} disabled={!editable||modificationBlocked} onChange={e=>setNewLayer(e.target.value)}/><Button small minimal icon="plus" type="submit" aria-label={t('添加图层','Add layer')} disabled={!editable||modificationBlocked||!newLayer.trim()}/></form>:editable&&<Button small minimal icon="plus" text={t('新建图层','New layer')} disabled={modificationBlocked} onClick={()=>setAddingLayer(true)}/>}</div>
    </div>}
    {showProperties&&<div className="cad-drawing-property-pane">
      <header className="cad-native-pane-heading cad-native-properties-heading"><Icon icon="properties" size={13}/><strong>{t('属性','Properties')}</strong></header>
      <CadBlenderProperties copy={cadBlenderCopy(locale)} active={drawingPropertyTab} onChange={setDrawingPropertyTab} tabs={[
        {id:'geometry',label:t('对象属性','Object properties'),icon:'properties',content:<CadBlenderPropertyPanel title={t('对象属性','Object properties')} icon="properties" summary={selectedIds.length}>{canJoinSelection&&<Button small minimal icon="join-table" text={t('连接路径','Join paths')} disabled={!canJoinSelection||pending||showOffsetDialog||showJoinDialog||!!extendContext||!!subdivideContext||!!dissolveContext||!!pathEditContext||!!connectContext||!!textDraft||!!regionDraft} onClick={()=>setShowJoinDialog(true)}/>}<CadDrawingProperties hideHeading bezierHandles={bezierHandles} onBezierControlSelect={tool==='vertex'?(entityId,index)=>{const port=vertexActions.current,owner=port?.getControlSelection?.();return !!owner&&owner.owner.document===docRef.current&&owner.editEntityIds.includes(entityId)&&!isInteractionPending()&&!!port?.selectControl?.({entityId,kind:'vertex',index});}:undefined} editContextKey={JSON.stringify([bezierContextKey,textHistoryKey])} onBezierViewChange={nodes=>{if(!isInteractionPending()&&!offsetOpenRef.current)setBezierView({key:bezierViewKey,nodes});}} document={document} selectedIds={selectedIds} canEdit={editable&&!modificationBlocked} locale={locale} vertexSelection={vertexInspection} edgeSelection={pickedEdge} onEdgeInspection={publishEdgeInspection} onChange={commitProperties} onError={report}/></CadBlenderPropertyPanel>},
        {id:'topology',label:t('拓扑','Topology'),icon:'graph',content:<CadBlenderPropertyPanel title={t('拓扑','Topology')} summary={selectedIds.length}><CadDrawingTopologyPanel document={document} selectedIds={selectedIds} vertexMode={tool==='vertex'} vertexSelection={tool==='vertex'?vertexInspection:undefined} edgeSelection={pickedEdge} canEdit={editable&&!modificationBlocked} locale={locale} onChange={commitTopologyChange} onStatus={report}/></CadBlenderPropertyPanel>},
      ]}/>
    </div>}
   </aside>}
  </div>
  {measurementPane&&<CadDrawingMeasurementDock locale={locale} pane={measurementPane} onPaneChange={changeMeasurementPane}
   onClose={()=>{setSelectionReport(0);changeMeasurementPane(null);}}>
   {showNetRegionReport?<CadDrawingRegionMeasurements embedded document={document} selectedIds={selectedIds} locale={locale}
    onPreviewChange={publishNetRegionPreview} onBoundaryPreviewChange={publishBoundaryPreview}/>:
    <CadDrawingQuantityReport key={selectionReport} initialScope={selectionReport?'selection':'all'} embedded docked document={document} selectedIds={selectedIds} locale={locale}
     navigation={{locate:locateMeasuredEntity,hiddenIds:hiddenObjects,disabled:busy||modificationBlocked}}/>}
  </CadDrawingMeasurementDock>}
  {status?<footer className="cad-drawing-status" role="status"><span>{status}</span><span>{selectedIds.length} / {document.entities.length}</span></footer>:null}
  {activeRegionDraft&&<CadDrawingCreateRegionDialog key={activeRegionDraft.id} document={activeRegionDraft.document} selectedIds={activeRegionDraft.sourceIds} id={activeRegionDraft.id} layerId={activeRegionDraft.layerId} locale={locale} onClose={()=>closeRegion(activeRegionDraft)} onApply={entity=>applyRegion(activeRegionDraft,entity)} onPreview={publishRegionPreview}/>}
  {activeTextDraft&&<CadDrawingTextDialog key={activeTextDraft.id} height={activeTextDraft.height} unit={document.displayUnit??'m'} locale={locale} onClose={()=>closeText(activeTextDraft)} onApply={(content,height)=>applyText(activeTextDraft,content,height)}/>}
  <Dialog isOpen={showOffsetDialog} onClose={()=>setShowOffsetDialog(false)} title={t('偏移副本','Offset copies')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(360px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}><CadDrawingOffsetPanel document={document} selectedIds={selectedIds} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishOffsetPreview} onChange={(next,label)=>{const accepted=commit(next,label);if(accepted)setShowOffsetDialog(false);return accepted;}} onSelectionChange={setSelectedIds} onStatus={report}/></Dialog>
  <Dialog isOpen={showJoinDialog} onClose={()=>setShowJoinDialog(false)} title={t('连接路径','Join paths')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(360px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}><CadDrawingJoinPanel document={document} selectedIds={selectedIds} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishOffsetPreview} onChange={(next,label)=>{const accepted=commit(next,label);if(accepted)setShowJoinDialog(false);return accepted;}} onSelectionChange={setSelectedIds} onStatus={report}/></Dialog>
  <Dialog isOpen={showArrayDialog} onClose={()=>setShowArrayDialog(false)} title={arrayKind==='linear'?t('线性阵列','Linear array'):t('圆周阵列','Circular array')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(360px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}><label style={{display:'flex',alignItems:'center',gap:8,padding:'12px 12px 0',color:'#344251'}}><span>{t('阵列方式','Array layout')}</span><HTMLSelect aria-label={t('阵列方式','Array layout')} value={arrayKind} onChange={event=>setArrayKind(event.target.value as 'linear'|'radial')} options={[{value:'linear',label:t('线性','Linear')},{value:'radial',label:t('圆周','Circular')}]}/></label>{arrayKind==='linear'?<CadDrawingArrayPanel embedded document={document} selectedIds={selectedIds} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishArrayPreview} onChange={(next,label)=>{const accepted=commit(next,label);if(accepted)setShowArrayDialog(false);return accepted;}} onSelectionChange={setSelectedIds} onStatus={report}/>:<CadDrawingRadialArrayPanel cursor={cursor} embedded document={document} selectedIds={selectedIds} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishArrayPreview} onChange={(next,label)=>{const accepted=commit(next,label);if(accepted)setShowArrayDialog(false);return accepted;}} onSelectionChange={setSelectedIds} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!chamferContext} onClose={()=>setChamferContext(null)} title={t('顶点直线倒角','Vertex chamfer')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(360px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{chamferContext&&<CadDrawingChamferPanel embedded document={document} entityId={chamferContext.entityId} vertexIndices={chamferContext.indices} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishChamferPreview} onChange={(next,label,result)=>{const selected=vertexActions.current?.getSelection();if(!result||!selected?.canChamfer||selected.entityId!==chamferContext.entityId||JSON.stringify(selected.indices)!==JSON.stringify(chamferContext.indices)){report(t('所选顶点已变化，请关闭后重新选择并预览。','Selected vertices changed. Close this panel, select corners and preview again.'));return false;}const replacement=next.entities.find(entity=>entity.id===chamferContext.entityId);if(!replacement)return false;const accepted=vertexActions.current?.commitReplacement(replacement,result.selectedVertexIndices,()=>commit(next,label))??false;if(accepted)setChamferContext(null);return accepted;}} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!connectContext} onClose={()=>setConnectContext(null)} title={t('\u8865\u7ebf\u8fde\u63a5\u7aef\u70b9','Connect endpoints')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(440px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{connectContext&&<CadDrawingConnectPanel embedded document={document} selectedIds={connectContext.ids} canEdit={editable&&!pending&&connectSelectionCurrent} locale={locale} onPreviewChange={publishConnectPreview} onChange={(next,label,result)=>{
   if(!result||next!==result.document||docRef.current!==document||toolRef.current!=='select'||JSON.stringify(selectionRef.current)!==JSON.stringify(connectContext.ids)||result.entityId!==connectContext.ids[0]||result.selectedIds.length!==1||result.selectedIds[0]!==result.entityId||result.consumedEntityIds.length!==1||result.consumedEntityIds[0]!==connectContext.ids[1])return false;
   try{if(!connectable(cadDrawingEditableSelection(docRef.current,selectionRef.current)))return false;if(!commit(next,label))return false;setSelectedIds([...result.selectedIds]);setConnectContext(null);return true;}
   catch(error){report(error instanceof Error?error.message:String(error));return false;}
  }} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!pathEditContext} onClose={()=>setPathEditContext(null)} title={pathEditContext?.operation==='convert'?t('\u8f6c\u6362\u4e3a\u53ef\u7f16\u8f91\u8def\u5f84','Convert to editable path'):t('\u53cd\u5411','Switch direction')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(420px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{pathEditContext&&<CadDrawingPathEditPanel embedded document={document} selectedIds={pathEditContext.ids} operation={pathEditContext.operation} vertexSelection={pathEditContext.vertexSelection} canEdit={editable&&!pending&&pathEditSelectionCurrent} locale={locale} onPreviewChange={publishPathEditPreview} onChange={(next,label,result)=>{
   if(!result||docRef.current!==document||toolRef.current!==pathEditContext.tool||JSON.stringify(selectionRef.current)!==JSON.stringify(pathEditContext.ids)||JSON.stringify(result.selectedIds)!==JSON.stringify(pathEditContext.ids))return false;
   let accepted=false;
   if(pathEditContext.vertexSelection){
    const port=vertexActions.current,selected=port?.getSelection(),expected=pathEditContext.vertexSelection;
    if(!selected||selected.entityId!==expected.entityId||JSON.stringify(selected.indices)!==JSON.stringify(expected.indices))return false;
    const replacement=next.entities.find(entity=>entity.id===expected.entityId),mapping=result.vertexMappings[expected.entityId];
    if(!replacement||!mapping)return false;
    accepted=port?.commitReplacement(replacement,selected.indices.map(index=>mapping[index]!),()=>commit(next,label))??false;
   }else accepted=commit(next,label);
   if(accepted)setPathEditContext(null);return accepted;
  }} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!dissolveContext} onClose={()=>setDissolveContext(null)} title={t('\u6d88\u89e3\u591a\u4f59\u9876\u70b9','Dissolve redundant vertices')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(400px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{dissolveContext&&<CadDrawingDissolvePanel embedded document={document} entityId={dissolveContext.entityId} vertexIndices={dissolveContext.indices} canEdit={editable&&!pending&&dissolveSelectionCurrent} locale={locale} onPreviewChange={publishDissolvePreview} onChange={(next,label,result)=>{const port=vertexActions.current,selected=port?.getSelection();if(!result||result.removedVertexCount===0||docRef.current!==document||toolRef.current!=='vertex'||selectionRef.current.length!==1||selectionRef.current[0]!==dissolveContext.entityId||!selected||selected.entityId!==dissolveContext.entityId||JSON.stringify(selected.indices)!==JSON.stringify(dissolveContext.indices)){report(t('\u6240\u9009\u9876\u70b9\u5df2\u53d8\u5316\uff0c\u8bf7\u5173\u95ed\u540e\u91cd\u65b0\u9009\u62e9\u5e76\u9884\u89c8\u3002','Selected vertices changed. Close this panel, select vertices and preview again.'));return false;}const replacement=next.entities.find(entity=>entity.id===dissolveContext.entityId);if(!replacement)return false;const accepted=port?.commitReplacement(replacement,result.selectedVertexIndices,()=>commit(next,label))??false;if(accepted)setDissolveContext(null);return accepted;}} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!subdivideContext} onClose={()=>setSubdivideContext(null)} title={t('\u7ec6\u5206\u8fb9','Subdivide edges')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(380px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{subdivideContext&&<CadDrawingSubdividePanel embedded document={document} entityId={subdivideContext.entityId} vertexIndices={subdivideContext.indices} canEdit={editable&&!pending&&subdivideSelectionCurrent} locale={locale} onPreviewChange={publishSubdividePreview} onChange={(next,label,result)=>{const port=vertexActions.current,selected=port?.getSelection();if(!result||docRef.current!==document||toolRef.current!=='vertex'||selectionRef.current.length!==1||selectionRef.current[0]!==subdivideContext.entityId||!selected||selected.entityId!==subdivideContext.entityId||JSON.stringify(selected.indices)!==JSON.stringify(subdivideContext.indices)){report(t('\u6240\u9009\u9876\u70b9\u5df2\u53d8\u5316\uff0c\u8bf7\u5173\u95ed\u540e\u91cd\u65b0\u9009\u62e9\u5e76\u9884\u89c8\u3002','Selected vertices changed. Close this panel, select vertices and preview again.'));return false;}const replacement=next.entities.find(entity=>entity.id===subdivideContext.entityId);if(!replacement)return false;const accepted=port?.commitReplacement(replacement,result.selectedVertexIndices,()=>commit(next,label),{allowLineSubdivision:true})??false;if(accepted)setSubdivideContext(null);return accepted;}} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!filletContext} onClose={()=>setFilletContext(null)} title={t('顶点圆角','Vertex fillet')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(360px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{filletContext&&<CadDrawingFilletPanel embedded document={document} entityId={filletContext.entityId} vertexIndices={filletContext.indices} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishFilletPreview} onChange={(next,label,result)=>{const selected=vertexActions.current?.getSelection();if(!result||!selected?.canFillet||selected.entityId!==filletContext.entityId||JSON.stringify(selected.indices)!==JSON.stringify(filletContext.indices)){report(t('所选顶点已变化，请关闭后重新选择并预览。','Selected vertices changed. Close this panel, select corners and preview again.'));return false;}const replacement=next.entities.find(entity=>entity.id===filletContext.entityId);if(!replacement)return false;const accepted=vertexActions.current?.commitReplacement(replacement,result.selectedVertexIndices,()=>commit(next,label),{allowPathUpgrade:true})??false;if(accepted)setFilletContext(null);return accepted;}} onStatus={report}/>}</Dialog>
  <Dialog isOpen={!!extendContext} onClose={()=>setExtendContext(null)} title={t('延伸到边界','Extend to boundary')} backdropProps={{style:{backgroundColor:'rgba(16,22,26,.12)'}}} style={{position:'absolute',right:12,bottom:70,margin:0,width:'min(380px, calc(100vw - 24px))',maxHeight:'calc(100vh - 150px)',overflowY:'auto'}}>{extendContext&&<CadDrawingExtendPanel embedded document={document} entityId={extendContext.entityId} endpoint={extendContext.endpoint} canEdit={editable&&!pending} locale={locale} onPreviewChange={publishExtendPreview} onChange={(next,label,result)=>{if(!result||result.entityId!==extendContext.entityId||selectionRef.current.length!==1||selectionRef.current[0]!==extendContext.entityId){report(t('所选图元已变化，请关闭后重新选择并预览。','Selected entity changed. Close this panel, select again and preview.'));return false;}const replacement=next.entities.find(entity=>entity.id===extendContext.entityId);if(!replacement)return false;let accepted=false;if(extendContext.vertexIndices){const port=vertexActions.current,selected=port?.getSelection();if(toolRef.current!=='vertex'||!port||selected?.entityId!==extendContext.entityId||JSON.stringify(selected.indices)!==JSON.stringify(extendContext.vertexIndices)||(replacement.kind!=='line'&&!isWorkspacePath(replacement))){report(t('所选端点已变化，请关闭后重新选择并预览。','Selected endpoint changed. Close this panel, select again and preview.'));return false;}const count=replacement.kind==='line'?2:replacement.points.length;accepted=port.commitReplacement(replacement,[result.endpoint==='start'?0:count-1],()=>commit(next,label));}else if(toolRef.current!=='vertex')accepted=commit(next,label);if(accepted)setExtendContext(null);return accepted;}} onStatus={report}/>}</Dialog>
 </section>;
}
