import {cadBlockVertexSnap} from './cadDrawingBlocks';
import {CadBlockGlyph} from './CadBlockGlyph';
import { CadDrawingDimensionsSvg } from './CadDrawingDimensionsSvg';
import { useCadDrawingDraftPreview } from "./useCadDrawingDraftPreview";
import { cadDrawingViewportGrid,useCadDrawingViewport,useCadDrawingViewportFraming,useCadDrawingViewportWires } from "./useCadDrawingViewport";
import {
controlKey,isVertexPath,sameControlIds,useCadDrawingVertexEditing,type CircleRequestStamp,type ControlRecord,type ControlState
} from "./useCadDrawingVertexEditing";
import type { CadDrawingCanvasProps,CadDrawingCanvasStatus,CadDrawingShape,CadDrawingTool } from "./cadDrawingCanvasTypes";
import { CadDrawingAxes,CadDrawingAxisIndicator } from './CadDrawingAxes';
import { cadDrawingInk,cadDrawingLayerInk } from './cadDrawingAppearance';
import { CadDrawingCommandInput } from './CadDrawingCommandInput';
import { cadDrawingCommandNames,cadDrawingCommandPrompt,cadDrawingCommandToken,cadDrawingLineSeries,cadParseDrawingCommand } from './cadDrawingCommandLine';
import './CadDrawingSurface.css';
import { cadDrawingGridScale,cadDrawingSnapToGrid } from './cadDrawingGrid';
import { cadDrawingRectangleConstruction,type CadDrawingRectangleMode } from './cadDrawingRectangleConstruction';
import { cadDrawingEllipseConstruction } from './cadDrawingEllipseConstruction';
import { cadDrawingFormatNumber } from './cadDrawingNumberFormat';
import { cadDrawingCircleConstruction } from './cadDrawingCircleConstruction';
import type { CadDraftCircleMode } from '../drafting/cadDraftCircleConstruction';
import { cadDrawingPickBezierInsertion } from './cadDrawingBezierInsert';
import { cadRegionWorldPoint } from '#shared/cad-region';
import { cadDrawingBezierNodes,cadDrawingBezierNodeForControl,cadDrawingAppendBezierNode } from './cadDrawingBezier';
import { cadDrawingEmptyBezierDraft,cadDrawingBezierDraftShape,cadDrawingBezierDraftContinue,cadDrawingBezierDraftPoint,cadDrawingBezierDraftPen,cadDrawingBezierDraftHistoryStep,cadDrawingBezierDraftCancelExtension,type CadDrawingBezierDraftHistory } from './cadDrawingBezierDraft';
import { cadDrawingEmptyBezierPen,cadDrawingBezierPenAppend,cadDrawingBezierPenClose,cadDrawingBezierPenBegin,cadDrawingBezierPenMove,cadDrawingBezierPenModifiers,cadDrawingBezierPenFinish,cadDrawingBezierPenShape,type CadDrawingBezierPenDraft,type CadDrawingBezierPenGesture } from './cadDrawingBezierPen';
import { CadDrawingSplineSvg } from './CadDrawingSplineSvg';
import { cadDrawingSplineAnchorTargets } from './cadDrawingSplineSelection';
import { cadDrawingSplineControlPoints } from './cadDrawingSplineControls';
import { cadDrawingPrepareEllipseSnapReferences } from './cadDrawingEllipseSnap';
import { CadDrawingEllipseSvg } from './CadDrawingEllipseSvg';
import { cadDrawingEllipseClosed,cadDrawingEllipsePoint } from './cadDrawingEllipse';
import { cadDrawingEllipseAnchorTargets } from './cadDrawingEllipseSelection';
import { CadDrawingRegionSvg } from './CadDrawingRegionSvg';
import { cadDrawingRegionWorldVertices } from './cadDrawingRegion';
import { CadDrawingTextSvg } from './CadDrawingTextSvg';
import { cadDrawingTextQuad } from './cadDrawingText';
import { CAD_DRAWING_PATH_MITER_LIMIT } from './cadDrawingPath';
import { cadDrawingPathStrokeGeometry } from './cadDrawingPathStroke';
import { CadDrawingProportionalControls } from './CadDrawingProportionalControls';
import { cadDrawingPlanControlInfluence,type CadDrawingControlInfluenceTarget } from './cadDrawingControlInfluence';
import { CadDrawingCircleSelectOverlay,type CadDrawingCircleSelectOverlayHandle } from './CadDrawingCircleSelectOverlay';
import { cadDrawingCircleSelectionHits } from './cadDrawingCircleSelection';
import { cadDrawingPlanControlTransform,type CadDrawingControlTransformSpec,type CadDrawingProportionalSettings } from './cadDrawingControlTransform';
import { cadDrawingControlTransformGeometry,cadDrawingControlTransformWeightedGeometry,cadDrawingControlTransformWeightedPoint } from './cadDrawingControlTransformGeometry';
import { cadDrawingSetControlSelection,cadDrawingAssertControlOwner,type CadDrawingControlRef,type CadDrawingControlSelection } from './cadDrawingControlSelection';
import { cadDrawingDuplicateVertices } from './cadDrawingVertexFragments';
import { cadDrawingCanvasControlPoints,cadDrawingCanvasBoxControls } from './cadDrawingCanvasControls';
import { cadDrawingVertexSelection } from './cadDrawingVertexSelection';
import { CadDrawingConnectPreview } from './CadDrawingConnectPreview';
import { CadDrawingPathEditPreview } from './CadDrawingPathEditPreview';
import { cadDrawingSnapCandidates,cadDrawingSnapKinds } from './cadDrawingSnapTargets';
import { cadDrawingRegularPolygonShape } from './cadDrawingRegularPolygon';
import { cadDrawingPrimitiveUndo,cadDrawingPrimitiveRedo } from './cadDrawingPrimitiveHistory';
import { cadParseLengthMetres } from '../modeling/cadLengthInput';
import { cadDrawingSlotShape,cadDrawingSlotShapeFromPoint } from './cadDrawingSlot';
import { cadSketchParsePoint } from '../modeling/cadSketchGeometry';
import { cadDraftExpressionLength } from '../drafting/cadDraftExpression';
import { emptyCadDrawingSketch,cadDrawingSketchSetMode,cadDrawingSketchAddPoint,cadDrawingSketchFinish,cadDrawingSketchUndo,cadDrawingSketchInputOrigin,type CadDrawingSketchDraft } from './cadDrawingSketch';
import React,{ useEffect,useId,useLayoutEffect,useMemo,useRef,useState } from 'react';
import { cadDrawingBoundarySvg } from './cadDrawingBoundarySvg';
import { Alert,Button,Dialog,DialogBody,HTMLSelect,InputGroup } from '@blueprintjs/core';
import { cadDrawingLimits,cadValidateDrawingEntity,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint } from './cadDrawingDocument';
import { cadDrawingBounds,cadDrawingEntityPath,cadDrawingTransformEntity } from './cadDrawingGeometry';
import { createCadDrawingViewportIndex } from './cadDrawingViewportIndex';
import { createCadDrawingPointerSnapIndex } from './cadDrawingPointerSnapIndex';
import { CAD_OBJECT_PICK_CURSOR,cadApplyObjectPick,cadCanFocusPickSurface,cadCloseObjectHits,cadObjectPick,type CadPickCycle } from '../../../shared/cad-preview/cadObjectPick';
import { cadDrawingObjectPickCandidates,cadDrawingTrimHit } from './cadDrawingObjectHitTest';
import { CadOverlapChooser } from '../../../shared/cad-preview/CadOverlapChooser';
import { cadDraftPointInput } from '../drafting/cadDraftPointInput';
import { cadDraftParseModalValue } from '../drafting/cadDraftModalInput';
import { cadDrawingArcFromThreePoints,cadDrawingArcPoint } from './cadDrawingArc';
import { cadDrawingPathEdges } from './cadDrawingPath';
import { cadDrawingBoxIntersects } from './cadDrawingBoxSelection';
import { cadDrawingEditableSelection } from './cadDrawingSelection';
import { cadDrawingExtrudedEntity } from './cadDrawingExtrude';
import { cadDrawingEntityCenter,cadDrawingResolvePivot,cadDrawingScaleEntityAxis,type CadDrawingPivotMode } from './cadDrawingPivot';

// In the fixed XY drawing plane, excluding X leaves Y and excluding Y leaves X.
const xyTransformAxis=(axis:'x'|'y',exclude:boolean):'x'|'y'=>exclude?(axis==='x'?'y':'x'):axis;

export type { CadDrawingCanvasProps, CadDrawingCanvasStatus, CadDrawingCanvasVertexActions, CadDrawingShape, CadDrawingSpatialActions, CadDrawingSpatialSnap, CadDrawingTool } from "./cadDrawingCanvasTypes";
type Point=CadDrawingPoint;
type VertexDuplicateAllocation={kind:'entity'|'dimension';sourceId:string;id:string};
type Modal={mode:'translate'|'rotate'|'scale';origin:Point;pivot:Point;pivotMode?:CadDrawingPivotMode;entities:CadDrawingEntity[];duplicating?:boolean;vertexDuplicating?:boolean;duplicateAllocations?:VertexDuplicateAllocation[];duplicateSourceKey?:string;vertexIndices?:number[];extruding?:'start'|'end';controlSelection?:CadDrawingControlSelection;controlPivot?:CadDrawingControlTransformSpec['pivot'];controlRefs?:Map<string,CadDrawingControlRef[]>;snapSource?:Point;bezierNodes?:true;bezierExtending?:'start'|'end';bezierSelection?:CadDrawingControlSelection;influence?:CadDrawingControlInfluenceTarget[];proportional?:CadDrawingProportionalSettings};
type CircleSession={center:Point;token:object;sequence:number;ackSequence:number;promotedSequence?:number;latestControlState?:ControlState;document:CadDrawingDocument;entry:string|null;historyKey:string;tool:CadDrawingTool;context:string|undefined;viewKey:string;originMarks:string;candidates:{key:string;point:Point}[];refs:Map<string,CadDrawingControlRef>;ids:string[];controls?:CadDrawingControlSelection;stroke:null|{pointerId:number;previous:Point;subtract:boolean;baseIds:string[];baseControls?:CadDrawingControlSelection;hits:Set<string>}};
type Box={start:Point|null;end:Point|null;operation:'replace'|'add'|'subtract';scope:'objects'|'vertices';implied?:true;selectionKey?:string;entityId?:string;baseIndices?:number[];baseControls?:CadDrawingControlSelection};
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const chinesePickKinds:Record<CadDrawingEntity['kind'],string>={line:'直线',polyline:'多段线',path:'线弧路径',circle:'圆',arc:'圆弧',ellipse:'椭圆',spline:'样条曲线',point:'点',region:'填充区域',text:'文字'};
/** True planar entities only. Reference paths are visible/snap-able but never editable. */
export function CadDrawingCanvas(props:CadDrawingCanvasProps){
 const zh=props.locale?.startsWith('zh')??true;
 const appearance=props.appearance??'light',ink=cadDrawingInk[appearance];
 const commandLine=props.commandLine,activeCommand=commandLine?.active??null;
 const [commandNotice,setCommandNotice]=useState('');
 const root=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null),input=useRef<HTMLInputElement>(null);
 const composingInput=useRef<HTMLInputElement|null>(null);
 const [objectHover,setObjectHover]=useState<{id:string;index:number;count:number}|null>(null);
 const [objectChoice,setObjectChoice]=useState<{ids:string[];anchor:Point;active:number}>();
 const objectCycle=useRef<CadPickCycle<string>>(),objectPointer=useRef<Point>();
 const regionPatternId=`cad-net-region-${useId().replace(/:/g,'')}`;
 const viewport=useCadDrawingViewport(svg);
 const {view,size,screen,world,pathData,spatialZoom,setSpatialZoom}=viewport;
 const penMode=props.tool==='bezier'&&props.bezierInput==='pen';
 const bezierInputOwner=props.tool==='bezier'?(props.bezierInput??'controls'):null;
 const draftOwnerRef=useRef({document:props.document,tool:props.tool,entry:props.historyEntryId??null,readOnly:!!props.readOnly,context:props.draftContextKey,input:bezierInputOwner});
 const committedDraftOwner=draftOwnerRef.current;
 const draftDocumentOwnerMatches=committedDraftOwner.document===props.document&&committedDraftOwner.entry===(props.historyEntryId??null)&&committedDraftOwner.readOnly===!!props.readOnly&&committedDraftOwner.context===props.draftContextKey;
 const draftOwnerMatches=draftDocumentOwnerMatches&&committedDraftOwner.tool===props.tool&&committedDraftOwner.input===bezierInputOwner;
 const [bezierHistory,setBezierHistory]=useState(cadDrawingEmptyBezierDraft);
 const [penPreview,setPenPreview]=useState<CadDrawingBezierPenDraft|null>(null);
 const penSession=useRef<{owner:typeof committedDraftOwner;history:CadDrawingBezierDraftHistory;pointerId:number;client:Point;viewKey:string;leftControl:boolean;rightControl:boolean;gesture:CadDrawingBezierPenGesture}|null>(null);
 const penDraft=penMode&&penPreview?penPreview:bezierHistory.present.pen??cadDrawingEmptyBezierPen();
 const completeBezier=useMemo(()=>cadDrawingBezierDraftShape(penMode&&penPreview?{...bezierHistory.present,pen:penPreview}:bezierHistory.present),[bezierHistory.present,penMode,penPreview]);
 const bezierPoints=useMemo(()=>penMode&&penPreview?(completeBezier?.controlPoints??penPreview.nodes.map(node=>node.anchor)).map(p=>[p[0],p[1]] as Point):[...bezierHistory.present.points],[bezierHistory.present.points,penMode,penPreview,completeBezier]);
 const [storedPoints,setPoints]=useState<Point[]>([]),[storedPointer,setPointer]=useState<Point|null>(null),[storedSnapKind,setSnapKind]=useState(''),[storedSnapLimited,setSnapLimited]=useState(false),[storedEllipseSnapNotice,setEllipseSnapNotice]=useState('');
 const [storedAxis,setAxis]=useState<'x'|'y'|null>(null),[storedModal,setModal]=useState<Modal|null>(null),[storedText,setText]=useState(''),[storedError,setError]=useState('');
 const [storedBox,setBox]=useState<Box|null>(null);
 const [storedCircle,setCircle]=useState<{center:Point;radius:number}|null>(null),circleSession=useRef<CircleSession|null>(null),circleRadius=useRef(25),circleOverlay=useRef<CadDrawingCircleSelectOverlayHandle|null>(null),circleRequests=useRef({controls:new WeakMap<ControlRecord,CircleRequestStamp>(),ids:new WeakMap<readonly string[],CircleRequestStamp>()});
 const circle=draftOwnerMatches?storedCircle:null;
 const boxSelectionKey=useMemo(()=>JSON.stringify(props.selectedIds),[props.selectedIds]);
 const [storedSketch,setSketch]=useState<{draft:CadDrawingSketchDraft;future:Array<{mode:'line'|'arc';through:Point|null;point?:Point;bulge?:number}>}>({draft:emptyCadDrawingSketch(),future:[]});
 const [storedPendingShape,setPendingShape]=useState<CadDrawingShape|null>(null);
 const [storedPrimitiveFuture,setPrimitiveFuture]=useState<Parameters<typeof cadDrawingPrimitiveUndo>[1]>([]);
 // Speculative owners see no old draft and never mutate the committed owner.
 const points=draftOwnerMatches?(props.tool==='bezier'?bezierPoints:storedPoints):[],pointer=draftOwnerMatches?storedPointer:null,snapKind=draftOwnerMatches?storedSnapKind:'',snapLimited=draftOwnerMatches&&storedSnapLimited,ellipseSnapNotice=draftOwnerMatches?storedEllipseSnapNotice:'';
 const axis=draftOwnerMatches?storedAxis:null,modal=draftOwnerMatches?storedModal:null,text=draftOwnerMatches?storedText:'',error=draftOwnerMatches?storedError:'',box=draftOwnerMatches&&!(storedBox?.scope==='vertices'&&storedBox.selectionKey!==boxSelectionKey)?storedBox:null;
 const sketch=draftOwnerMatches?storedSketch:{draft:emptyCadDrawingSketch(),future:[]},pendingShape=draftOwnerMatches?storedPendingShape:null,primitiveFuture=draftOwnerMatches?storedPrimitiveFuture:[];
 const primitiveTool=['line','polyline','rectangle','circle','arc','slot','polygon','bezier','ellipse'].includes(props.tool);
 const [proportional,setProportional]=useState(false),[proportionalSettings,setProportionalSettings]=useState<CadDrawingProportionalSettings>({radius:1,falloff:'smooth',connectedOnly:false});
 const [polygonSides,setPolygonSides]=useState('6'),[polygonMode,setPolygonMode]=useState<'inscribed'|'circumscribed'>('inscribed');
 const [circleMode,setCircleMode]=useState<CadDraftCircleMode>('radius');
 const [rectangleMode,setRectangleMode]=useState<CadDrawingRectangleMode>('corners');
 const sideCount=/^\d+$/u.test(polygonSides.trim())?Number(polygonSides):NaN,validPolygonSides=Number.isInteger(sideCount)&&sideCount>=3&&sideCount<=10000;
 const typedCommand=commandLine?cadParseDrawingCommand(text):undefined;
 const draftInProgress=draftOwnerMatches&&!props.readOnly&&!modal&&(props.tool==='path'||primitiveTool)&&(points.length>0||pendingShape!==null||text.length>0&&!typedCommand);
 const canUndoDraft=draftOwnerMatches&&!props.readOnly&&!modal&&!box&&!circle&&(props.tool==='bezier'?!!penPreview||bezierHistory.past.length>0:props.tool==='path'?sketch.draft.points.length>0:primitiveTool&&(points.length>0||pendingShape!==null)),canRedoDraft=draftOwnerMatches&&!props.readOnly&&!modal&&!box&&!circle&&(props.tool==='bezier'?!penPreview&&bezierHistory.future.length>0:props.tool==='path'?sketch.future.length>0:primitiveTool&&primitiveFuture.length>0);
 const commandSequence=useRef<number|null>(null);
 const shiftCursorGesture=useRef(false);
 const idlePointer=useRef<Point|null>(null);
 const hoverStatus=useRef<CadDrawingCanvasStatus|null>(null);
 const layerIndex=useMemo(()=>new Map(props.document.layers.map(layer=>[layer.id,layer])),[props.document.layers]);
 const layerInk=useMemo(()=>new Map(props.document.layers.map(layer=>[layer.id,cadDrawingLayerInk(layer.id,appearance)])),[props.document.layers,appearance]);
 const selectedIdSet=useMemo(()=>new Set(props.selectedIds),[props.selectedIds]);
 const hiddenEntityIds=useMemo(()=>new Set(props.hiddenEntityIds??[]),[props.hiddenEntityIds]);
 const visible=useMemo(()=>props.document.entities.filter(e=>layerIndex.get(e.layerId)?.visible&&!hiddenEntityIds.has(e.id)),[props.document.entities,layerIndex,hiddenEntityIds]);
 const visibleIndex=useMemo(()=>new Map(visible.map(entity=>[entity.id,entity])),[visible]);
 const editable=useMemo(()=>visible.filter(e=>!layerIndex.get(e.layerId)?.locked),[visible,layerIndex]);
 const viewportIndex=useMemo(()=>createCadDrawingViewportIndex(visible),[visible]);
 const textQuads=useMemo(()=>new Map(visible.filter((entity):entity is Extract<CadDrawingEntity,{kind:'text'}>=>entity.kind==='text').map(entity=>[entity.id,cadDrawingTextQuad(entity)])),[visible]);
 const mixedEdges=useMemo(()=>new Map(visible.filter((e):e is Extract<CadDrawingEntity,{kind:'path'}>=>e.kind==='path').map(e=>[e.id,cadDrawingPathEdges(e)])),[visible]);
 const wideStrokes=useMemo(()=>new Map(visible.filter((entity):entity is Extract<CadDrawingEntity,{kind:'path'}>=>entity.kind==='path'&&(entity.constantWidth??0)>0).map(entity=>[entity.id,cadDrawingPathStrokeGeometry(entity)])),[visible]);
 const strokeAttributes=(entity:CadDrawingEntity,fallback:number)=>{const width=entity.kind==='path'?entity.constantWidth??0:0;return width>0?{strokeWidth:width*view.zoom,strokeLinecap:'butt' as const,strokeLinejoin:'miter' as const,strokeMiterlimit:CAD_DRAWING_PATH_MITER_LIMIT,'data-constant-width':width}:{strokeWidth:fallback};};
 const pointerSnapIndex=useMemo(()=>createCadDrawingPointerSnapIndex(visible,viewportIndex,mixedEdges,props.referencePaths),[visible,viewportIndex,mixedEdges,props.referencePaths]);
 const splineAnchors=useMemo(()=>visible.flatMap(entity=>entity.kind==='spline'?cadDrawingSplineAnchorTargets(entity):[]),[visible]);
 const ellipses=useMemo(()=>visible.filter((entity):entity is Extract<CadDrawingEntity,{kind:'ellipse'}>=>entity.kind==='ellipse'),[visible]);
 const ellipseAnchors=useMemo(()=>ellipses.flatMap(cadDrawingEllipseAnchorTargets),[ellipses]);
 const ellipseReferences=useMemo(()=>ellipses.length?cadDrawingPrepareEllipseSnapReferences(pointerSnapIndex.directionPaths):undefined,[pointerSnapIndex,ellipses.length]);
 const regionEntities=useMemo(()=>{const ids=props.regionPreviewIds??[];if(!ids.length||new Set(ids).size!==ids.length)return[];const index=new Map(props.document.entities.map(entity=>[entity.id,entity])),entities=ids.map(id=>index.get(id));if(entities.some(entity=>!entity||entity.kind!=='circle'&&(!isVertexPath(entity)||!entity.closed)))return[];return entities as (Extract<CadDrawingEntity,{kind:'circle'|'polyline'|'path'}>)[];},[props.document,props.regionPreviewIds]);
 const selected=useMemo(()=>editable.filter(e=>selectedIdSet.has(e.id)),[editable,selectedIdSet]);
 const {
  entry, controlOwner, getCommittedControlOwner, controlFlight, controlPending, controlFailurePreview, setControlFailurePreview,
  setControlState, canonicalCandidate, canonicalSelection, controlEligibilityError, vertexOwnerReady,
  selectionEntity, vertexEntity, vertexPoints, vertexIndices, explicitEdge, explicitEdgeKey, vertexStatusKey, regionVertexSelection,
  draftPending, operationIdle, selectionPending, displayControls, canSelectVertices, canExtrudeEndpoint, canSplitPath,
  canToggleClosed, canMakeSegment, canCloseEndpoints, canChamferVertex, canFilletVertex, handleMenu, handleMenuTypes,
  handleMenuOpposite, vertexDeleteRequest, vertexDeleteRequestRef, bezierNodeLayouts, selectedControlKeys,
  currentControlSelection, applyControlSelection, selectVertices, pickInspectedEdge, pickVertex, stageVertexPublication,
  setVertexIndices, discardVertexPublication, cancelVertexInteractions, makeSegment, assertCurrentVertexEditSelection,
  prepareVertexEdit, assertCurrentBezierEditSelection, prepareBezierEdit, assertCurrentControlTransform, prepareControlTransform,
  requestVertexDelete, closeVertexDelete, openHandleCommands, closeHandleMenu, applyHandleCommand, applyHandleType,
  pathOperation, requestChamfer, requestDissolve, requestFillet
 }=useCadDrawingVertexEditing({
  props, zh, root, input, visibleIndex, selected, zoom:view.zoom,
  storedControlSelection:storedModal?.controlSelection, modal:!!modal, box:!!box, circle:!!circle,
  pointCount:points.length, hasPendingShape:!!pendingShape, draftInProgress, draftOwnerMatches, beginCircle,
  getDraftOwner:()=>draftOwnerRef.current, isCircleActive:()=>circleSession.current!==null,
  noteCircleControl:(state,ticket)=>{circleRequests.current.controls.set(state,ticket);},
  clearGeometrySnap:()=>{setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');},
  cancelDrawingDraft, setError, setText
 });
 const placing=operationIdle&&props.tool==='select'&&!props.readOnly&&!props.spatialInput?props.blockPlacement:undefined;
 const [portHit,setPortHit]=useState<ReturnType<typeof cadBlockVertexSnap>>();
 useLayoutEffect(()=>{
  setPortHit(undefined);
  if(placing){rawPointer.current=null;setPointer(null);setSnapKind('');root.current?.focus({preventScroll:true});}
 },[placing?.stamp]);
 const canObjectPick=!placing&&operationIdle&&props.tool==='select'&&!props.spatialInput&&!props.navigationBlocked;
 useLayoutEffect(()=>{clearObjectHover();setObjectChoice(undefined);},[canObjectPick,editable,view,size]);
 const canFrameSelected=operationIdle&&!props.navigationBlocked&&(props.tool==='vertex'?vertexOwnerReady&&!!canonicalSelection?.controls.some(ref=>visibleIndex.has(ref.entityId)):visible.some(entity=>selectedIdSet.has(entity.id)));
 useLayoutEffect(()=>{if(storedBox?.scope==='vertices'&&storedBox.selectionKey!==boxSelectionKey)setBox(null);},[boxSelectionKey,storedBox]);
 function cursorSelection(){if(!props.selectedIds.length)return[];if(new Set(props.selectedIds).size!==props.selectedIds.length)throw Error('Selection contains duplicate entities.');const index=new Map(props.document.entities.map(entity=>[entity.id,entity])),visibleLayers=new Set(props.document.layers.filter(layer=>layer.visible).map(layer=>layer.id));return props.selectedIds.map(id=>{const entity=index.get(id);if(!entity)throw Error(`Selected entity "${id}" is missing.`);if(!visibleLayers.has(entity.layerId))throw Error(`Selected entity "${id}" is hidden.`);return entity;});}
 let canSnapCursorToSelection=false,canSnapSelectionToCursor=false;
 try{canSnapCursorToSelection=operationIdle&&!!props.onCursorChange&&cursorSelection().length>0&&(props.tool!=='vertex'||vertexOwnerReady&&vertexIndices.length>0&&!!vertexEntity);}catch{/* A requested action reports the complete eligibility error. */}
 try{canSnapSelectionToCursor=operationIdle&&!props.readOnly&&cadDrawingEditableSelection(props.document,props.selectedIds).length>0&&(props.tool==='vertex'?vertexOwnerReady&&vertexIndices.length>0&&!!props.onVertexCommit:!!props.onTransform);}catch{/* Never partially edit a mixed protected selection. */}
 const boundaryPath=cadDrawingBoundarySvg(props.boundaryPreview??[],screen,view.zoom);
 const rawPointer=useRef<{point:Point;controlHeld:boolean}|null>(null);
 const snapKindsKey=(props.snapKinds??cadDrawingSnapKinds).join('|');
 const origin=props.tool==='path'?cadDrawingSketchInputOrigin(sketch.draft)??undefined:points.at(-1);
 function publishSketch(draft:CadDrawingSketchDraft,future:typeof sketch.future=[]){if(!draftOwnerMatches)return;setSketch({draft,future});setPoints([...draft.points,...(draft.through?[draft.through]:[])]);setPendingShape(null);setText('');setError('');}
 function recordSketch(draft:CadDrawingSketchDraft){publishSketch(draft);}
 function draftMode(mode:'line'|'arc'){if(!draftOwnerMatches||props.readOnly)return;try{const next=cadDrawingSketchSetMode(sketch.draft,mode);if(next.mode===sketch.draft.mode)return;const unsubmitted=text;publishSketch(next);setText(unsubmitted);root.current?.focus();}catch(error){setError(error instanceof Error?error.message:String(error));}}
 function ownsPenDraft(session:NonNullable<typeof penSession.current>){
  return session.owner===draftOwnerRef.current&&draftOwnerMatches&&penMode&&!props.readOnly&&session.history===bezierHistory;
 }
 function ownsPenSession(session:NonNullable<typeof penSession.current>){
  return penSession.current===session&&ownsPenDraft(session)&&session.viewKey===JSON.stringify([view,size]);
 }
 function discardPenGesture(restoreDraft=true){
  const session=penSession.current,restore=restoreDraft&&session&&ownsPenDraft(session);
  penSession.current=null;setPenPreview(null);
  if(restore)setPendingShape(cadDrawingBezierDraftShape(session.history.present));
  if(session&&svg.current?.hasPointerCapture?.(session.pointerId))svg.current.releasePointerCapture(session.pointerId);
 }
 function showPenGesture(session:NonNullable<typeof penSession.current>,gesture:CadDrawingBezierPenGesture){
  if(!ownsPenSession(session)){discardPenGesture();return false;}
  session.gesture=gesture;setPenPreview(gesture.draft);setPendingShape(null);setText('');setError('');return true;
 }
 function penPointerDown(event:React.PointerEvent<SVGSVGElement>):boolean{
  if(!penMode)return false;
  if(penSession.current){if(event.button===2){event.preventDefault();cancel();}return true;}
  if(event.button!==0)return false;
  if(!draftOwnerMatches||props.readOnly||modal||box||circle||controlFlight.current)return true;
  event.preventDefault();
  try{
   const raw=world(event.clientX,event.clientY),anchor=snapped(raw,event.ctrlKey),first=penDraft.nodes[0],last=penDraft.nodes.at(-1);
   let kind:CadDrawingBezierPenGesture['kind']='append',side:'left'|'right'='right';
   if(first&&penDraft.nodes.length>1&&distance(raw,first.anchor)*view.zoom<=9)kind='close';
   else if(last&&distance(raw,last.anchor)*view.zoom<=9)kind='move';
   else if(last&&distance(raw,last.left)*view.zoom<=6){kind='handle';side='left';}
   else if(last&&distance(raw,last.right)*view.zoom<=6)kind='handle';
   const gesture=cadDrawingBezierPenBegin(penDraft,anchor,kind,{free:event.shiftKey,adjacent:event.ctrlKey,entire:false,lock:event.altKey},side);
   const session={owner:committedDraftOwner,history:bezierHistory,pointerId:event.pointerId,client:[event.clientX,event.clientY] as Point,
    viewKey:JSON.stringify([view,size]),leftControl:event.ctrlKey,rightControl:false,gesture:{...gesture,press:raw,previous:raw}};
   penSession.current=session;rawPointer.current=null;setPointer(anchor);setPenPreview(gesture.draft);setPendingShape(null);setText('');setError('');
   event.currentTarget.setPointerCapture?.(event.pointerId);
  }catch(error){discardPenGesture();setError(error instanceof Error?error.message:String(error));}
  return true;
 }
 function penPointerMove(event:React.PointerEvent<SVGSVGElement>):boolean{
  const session=penSession.current;if(!session)return false;
  if(session.pointerId!==event.pointerId)return true;
  if(!ownsPenSession(session)){discardPenGesture();return true;}
  try{
   const raw=world(event.clientX,event.clientY),dragging=session.gesture.dragging||Math.hypot(event.clientX-session.client[0],event.clientY-session.client[1])>=3;
   session.leftControl=event.ctrlKey&&(session.leftControl||!session.rightControl);
   const modifiers={...session.gesture.modifiers,free:event.shiftKey,adjacent:session.leftControl,lock:event.altKey};
   const changed=cadDrawingBezierPenModifiers(session.gesture,modifiers);
   showPenGesture(session,cadDrawingBezierPenMove(changed,raw,dragging));setPointer(raw);
  }catch(error){discardPenGesture();setError(error instanceof Error?error.message:String(error));}
  return true;
 }
 function penPointerUp(event:React.PointerEvent<SVGSVGElement>):boolean{
  const session=penSession.current;if(!session)return false;
  if(session.pointerId!==event.pointerId||event.button!==0)return true;
  event.preventDefault();
  if(!ownsPenSession(session)){discardPenGesture();return true;}
  try{
   const raw=world(event.clientX,event.clientY),dragging=session.gesture.dragging||Math.hypot(event.clientX-session.client[0],event.clientY-session.client[1])>=3;
   session.leftControl=event.ctrlKey&&(session.leftControl||!session.rightControl);
   const modifiers={...session.gesture.modifiers,free:event.shiftKey,adjacent:session.leftControl,lock:event.altKey};
   const gesture=cadDrawingBezierPenMove(cadDrawingBezierPenModifiers(session.gesture,modifiers),raw,dragging);
   const draft=cadDrawingBezierPenFinish(gesture),history=cadDrawingBezierDraftPen(session.history,draft);
   const closing=gesture.kind==='close'&&!gesture.dragging;
   discardPenGesture(false);publishBezier(history);rawPointer.current={point:raw,controlHeld:event.ctrlKey};setPointer(raw);
   if(closing){const shape=cadDrawingBezierPenShape(draft);if(shape)create(shape);}
  }catch(error){discardPenGesture();setError(error instanceof Error?error.message:String(error));}
  return true;
 }
 function penKey(event:React.KeyboardEvent,released=false):boolean{
  const session=penSession.current;if(!session)return false;
  if(!ownsPenSession(session)){discardPenGesture();return true;}
  event.preventDefault();event.stopPropagation();
  if(!released&&(event.key==='Escape'||(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z')){
   if(event.key==='Escape')cancel();else discardPenGesture();return true;
  }
  try{
   const modifiers={...session.gesture.modifiers},rightControl=event.code==='ControlRight'||event.key==='Control'&&event.location===2;
   if(event.key==='Shift'&&event.code!=='ShiftRight')modifiers.free=!released;
   else if(event.key==='Alt'&&event.code!=='AltRight')modifiers.lock=!released;
   else if(event.code==='Space'||event.key===' ')modifiers.entire=!released;
   else if(rightControl){session.rightControl=!released;if(!released&&!event.repeat)session.gesture={...session.gesture,linked:!session.gesture.linked};}
   else if(event.key==='Control'){session.leftControl=!released;modifiers.adjacent=session.leftControl;}
   showPenGesture(session,cadDrawingBezierPenModifiers(session.gesture,modifiers));
  }catch(error){discardPenGesture();setError(error instanceof Error?error.message:String(error));}
  return true;
 }
 function finishPenDraft(){
  if(!penMode||!draftOwnerMatches||props.readOnly||penSession.current)return false;
  try{const draft=cadDrawingBezierPenClose(penDraft),shape=cadDrawingBezierPenShape(draft);publishBezier(cadDrawingBezierDraftPen(bezierHistory,draft));return shape?create(shape):false;}
  catch(error){setError(error instanceof Error?error.message:String(error));return false;}
 }
 function publishBezier(history:CadDrawingBezierDraftHistory){setBezierHistory(history);setPendingShape(history.present.extending?null:cadDrawingBezierDraftShape(history.present));setText('');setAxis(null);setError('');}
 function continueBezier(){if(!draftOwnerMatches||props.readOnly)return;if(penMode){root.current?.focus();return;}try{publishBezier(cadDrawingBezierDraftContinue(bezierHistory));root.current?.focus();}catch(error){setError(error instanceof Error?error.message:String(error));}}
 function undoDraft(redo=false,inputText=text){if(penSession.current){discardPenGesture();return true;}if(redo?!canRedoDraft:!canUndoDraft)return false;if(props.tool==='bezier'){publishBezier(cadDrawingBezierDraftHistoryStep(bezierHistory,redo));return true;}if(primitiveTool){const result=(redo?cadDrawingPrimitiveRedo:cadDrawingPrimitiveUndo)({points,pendingShape,text:inputText,axis},primitiveFuture);if(!result.changed)return false;setPoints([...result.state.points]);setPendingShape(result.state.pendingShape);setText(result.state.text);setAxis(result.state.axis);setPrimitiveFuture(result.future);setError('');setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');return true;}if(redo){const step=sketch.future.at(-1)!;publishSketch({points:step.point?[...sketch.draft.points,step.point]:sketch.draft.points,bulges:step.bulge!==undefined?[...sketch.draft.bulges,step.bulge]:sketch.draft.bulges,mode:step.mode,through:step.through},sketch.future.slice(0,-1));}else{const before=sketch.draft,step={mode:before.mode,through:before.through,...(before.through?{}:{point:before.points.at(-1)!,...(before.bulges.length?{bulge:before.bulges.at(-1)!}:{})})};publishSketch(cadDrawingSketchUndo(before),[...sketch.future,step]);}return true;}
 function shapePointInput(value:string,tool:Parameters<typeof cadDraftPointInput>[1],base?:Point,point?:Point|null,constraint?:'x'|'y'|null):Point|null{
  // Coordinate and polar syntax keep their established local-metre contract.
  const coordinate=cadSketchParsePoint(value,base);if(coordinate)return coordinate;
  const scalar=cadDraftExpressionLength(value,Infinity);if(scalar===null)return null;
  const factor=/(?:mm|cm|m)\b/u.test(value)?1:props.document.displayUnit==='mm'?.001:props.document.displayUnit==='cm'?.01:1;
  // A typed polygon radius has a default +X orientation, like a circle.
  // Axis locks still use the signed line-distance interpretation.
  if(props.tool==='rectangle'&&rectangleMode==='three-point'&&points.length===2){
   if(scalar===0)return null;
   const [start,end]=points,dx=end![0]-start![0],dy=end![1]-start![1],length=Math.hypot(dx,dy);
   if(length<=1e-9)return null;
   return [end![0]-dy/length*scalar*factor,end![1]+dx/length*scalar*factor];
  }
  if(props.tool==='ellipse'&&points.length===2){
   if(scalar<=0)return null;
   const [center,endpoint]=points,dx=endpoint![0]-center![0],dy=endpoint![1]-center![1],length=Math.hypot(dx,dy);
   if(length<=1e-9)return null;
   return [center![0]-dy/length*scalar*factor,center![1]+dx/length*scalar*factor];
  }
  let inputTool=(props.tool==='ellipse'||props.tool==='polygon')&&!constraint?'circle':tool;
  if(props.tool==='rectangle'&&rectangleMode==='three-point')inputTool=constraint?'line':'circle';
  if(props.tool==='circle'&&(circleMode==='three-point'||circleMode==='diameter'&&constraint))inputTool='line';
  return cadDraftPointInput(`${scalar*factor} m`,inputTool,base,point,constraint);
 }
 function finishSketch(closed=false):boolean{if(!draftOwnerMatches||props.readOnly)return false;try{let draft=sketch.draft;let accepted=false;if(text.trim()){const point=shapePointInput(text,'line',origin,pointer,axis);if(!point)throw Error(zh?'\u8bf7\u8f93\u5165\u6709\u6548\u5750\u6807\u6216\u5e26\u5355\u4f4d\u957f\u5ea6':'Enter valid coordinates or a length with units');const next=cadDrawingSketchAddPoint(draft,point);if(next.completed){const accepted=create(next.completed);if(accepted)root.current?.focus();return accepted;}draft=next.draft;if(draft.through)throw Error(zh?'\u8bf7\u5148\u786e\u8ba4\u5706\u5f27\u63a7\u5236\u70b9\u5e76\u8865\u9f50\u7ec8\u70b9':'Complete the pending arc before finishing; confirm its through point and endpoint');const shape=cadDrawingSketchFinish(draft,closed);recordSketch(draft);accepted=create(shape);}else accepted=create(cadDrawingSketchFinish(draft,closed));if(accepted)root.current?.focus();return accepted;}catch(error){setError(error instanceof Error?error.message:String(error));return false;}}
 function snapped(p:Point,controlHeld=false,zoomOverride?:number):Point{
  const base=origin??modal?.origin,constraint=props.tool==='slot'&&points.length===2?null:axis;
  if(constraint&&base)p=constraint==='x'?[p[0],base[1]]:[base[0],p[1]];
  if((props.snapEnabled!==false)===controlHeld){if(placing)setPortHit(undefined);setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');return p;}
  // Translate the candidate query into the active control's moving frame.
  // Pointer/gesture origin can be offset from that control; preserve this offset
  // while resolving a real geometric target for the control itself.
  const snapSource=modal?.mode==='translate'?modal.snapSource:undefined,mouseOffset:Point=snapSource?[modal!.origin[0]-snapSource[0],modal!.origin[1]-snapSource[1]]:[0,0],query:Point=snapSource?[p[0]-mouseOffset[0],p[1]-mouseOffset[1]]:p,queryOrigin=snapSource??base;
  const snapZoom=zoomOverride??(props.spatialInput?(spatialZoom??view.zoom):view.zoom),tolerance=9/snapZoom;
  if(placing){
   const hit=(props.snapKinds??cadDrawingSnapKinds).includes('vertex')?cadBlockVertexSnap(placing.stamp,p,tolerance,near=>
    cadDrawingSnapCandidates({...pointerSnapIndex.query(near,tolerance),pointer:near,tolerance,kinds:['vertex']}).targets):undefined;
   setPortHit(hit);
   if(hit){setSnapKind('vertex');setSnapLimited(false);setEllipseSnapNotice('');return hit.base;}
  }
  const candidates=cadDrawingSnapCandidates({...pointerSnapIndex.query(query,tolerance),ellipses,ellipseAnchors,ellipseReferences,pointer:query,tolerance,origin:queryOrigin,axis:constraint,kinds:props.snapKinds});setSnapLimited(candidates.intersectionLimited);setEllipseSnapNotice(candidates.ellipseSnap?.complete===false?[...new Set(candidates.ellipseSnap.issues.map(issue=>issue.reason))].join(', '):'');
  const targets:{point:Point;kind:string}[]=[...((props.snapKinds??cadDrawingSnapKinds).includes('vertex')&&props.tool==='path'&&(sketch.draft.mode==='line'||!!sketch.draft.through)&&sketch.draft.points.length>1&&distance(sketch.draft.points[0]!,p)<=tolerance?[{point:sketch.draft.points[0]!,kind:'sketch-start'}]:[]),...candidates.targets,...splineAnchors.filter(target=>(props.snapKinds??cadDrawingSnapKinds).includes(target.kind)&&distance(target.point,query)<=tolerance)];
  const compatible=targets.filter(t=>!constraint||!queryOrigin||Math.abs(t.point[constraint==='x'?1:0]-queryOrigin[constraint==='x'?1:0])<1e-8);
  compatible.sort((a,b)=>distance(a.point,query)-distance(b.point,query));
  // Continuous edge projection supplements deliberate anchors; it must not
  // steal an endpoint/midpoint inside the existing snap aperture.
  const target=compatible.find(candidate=>candidate.kind!=='edge')??compatible[0];
  if(!target&&props.snapGrid&&(placing||primitiveTool||props.tool==='path'||modal?.mode==='translate')){
   const gridPoint=cadDrawingSnapToGrid(query,cadDrawingGridScale(snapZoom).step,constraint,queryOrigin);
   if(gridPoint){setSnapKind('grid');return snapSource?[gridPoint[0]+mouseOffset[0],gridPoint[1]+mouseOffset[1]]:gridPoint;}
  }
  setSnapKind(target?.kind??'');return target?snapSource?[target.point[0]+mouseOffset[0],target.point[1]+mouseOffset[1]]:target.point:p;
 }
 function cancel(){cancelVertexInteractions();cancelDrawingDraft();}
 function cancelDrawingDraft(){discardPenGesture(false);setBezierHistory(cadDrawingEmptyBezierDraft());endCircle();rawPointer.current=null;setPrimitiveFuture([]);setSketch({draft:emptyCadDrawingSketch(),future:[]});idlePointer.current=null;setPoints([]);setModal(null);setBox(null);setPendingShape(null);setAxis(null);setText('');setError('');setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');}
 function assertModalSelection(){const current=cadDrawingEditableSelection(props.document,props.selectedIds);if(!modal||current.length!==modal.entities.length||current.some(entity=>!modal.entities.some(source=>source.id===entity.id)))throw Error('The selection changed during this operation. No entities were changed.');}
 function cancelByUser(){
  if(activeCommand==='line'||activeCommand==='polyline'){setText('');finishDrawingCommand();return;}
  if(activeCommand==='select'){props.onSelect([]);cancel();commandLine?.finish();return;}
  if(props.tool==='bezier'&&bezierHistory.present.extending&&!modal){publishBezier(cadDrawingBezierDraftCancelExtension(bezierHistory));return;}if(controlFlight.current){cancel();return;}if(modal?.vertexDuplicating){commitVertexDuplicate(modal,[0,0]);return;}if(modal?.duplicating&&!props.readOnly){try{assertModalSelection();}catch(e){cancel();setError(e instanceof Error?e.message:String(e));return;}try{if(props.onDuplicateCommit?.(modal.entities)===false){setError(zh?'复制未被接受，请重试':'Duplicate was not accepted; retry');return;}}catch(e){setError(e instanceof Error?e.message:String(e));return;}}cancel();}
 useLayoutEffect(()=>{
  if(draftOwnerMatches)return;
  draftOwnerRef.current={document:props.document,tool:props.tool,entry:props.historyEntryId??null,readOnly:!!props.readOnly,context:props.draftContextKey,input:bezierInputOwner};
  // A redo delivered with a new owner belongs to the old draft, not the new
  // layer/document. Consume that request even if reset triggers another render.
  if(props.command&&(!draftDocumentOwnerMatches||props.command.action==='undo-draft'||props.command.action==='redo-draft'))commandSequence.current=props.command.sequence;
  cancelDrawingDraft();setPointer(null);
  if(!draftDocumentOwnerMatches&&activeCommand)commandLine?.finish();
 },[props.document,props.tool,props.historyEntryId,props.readOnly,props.draftContextKey,bezierInputOwner]);
 useLayoutEffect(()=>{const session=penSession.current;if(session&&!ownsPenSession(session))discardPenGesture();},[props.document,props.tool,props.historyEntryId,props.readOnly,props.draftContextKey,bezierInputOwner,view,size,bezierHistory]);
 useLayoutEffect(()=>{
  // Re-resolve the last raw hover when a committed preference changes. Enter
  // must not accept a cached point supplied by a target that is now disabled.
  const latest=rawPointer.current;if(latest&&draftOwnerMatches&&!controlFlight.current)setPointer(snapped(latest.point,latest.controlHeld));
 },[props.snapEnabled,props.snapGrid,snapKindsKey,axis,props.snapGrid?view.zoom:null]);
 useEffect(()=>{if(!modal||modal.vertexDuplicating)return;if(modal.entities.some(e=>!editable.some(current=>current.id===e.id&&JSON.stringify(current)===JSON.stringify(e)))){setModal(null);setText('');setAxis(null);}},[editable,modal]);
 const controlHandleCount=canonicalSelection?canonicalSelection.editEntityIds.reduce((sum,id)=>{const entity=visibleIndex.get(id);return sum+(entity?.kind==='spline'?entity.controlPoints.length:entity?.kind==='point'?1:entity?.kind==='arc'||entity?.kind==='ellipse'||entity?.kind==='line'?2:entity?.kind==='region'?entity.loops.reduce((count,loop)=>count+loop.points.length,0):isVertexPath(entity)?entity.points.length:0);},0):0;
 const regionControlHint=props.tool==='vertex'&&displayControls&&!modal&&canonicalSelection?.editEntityIds.some(id=>visibleIndex.get(id)?.kind==='region')?(zh?`顶点编辑 ${canonicalSelection.controls.length}/${controlHandleCount} · B 框选 · C 圆形刷选 · Shift 多选 · Ctrl L 连通选择 · Ctrl +/- 扩缩选择 · G / R / S 变换已选控制点`:`Vertex edit ${canonicalSelection.controls.length}/${controlHandleCount} · B box select · C circle select · Shift multi-select · Ctrl L linked · Ctrl +/- more/less · G / R / S transform selected controls`):'';
 const multiControlHint=regionControlHint||(props.tool==='vertex'&&displayControls&&!vertexEntity&&!modal?(zh?`\u9876\u70b9\u7f16\u8f91 ${canonicalSelection?.controls.length??0}/${controlHandleCount} \u00b7 B \u6846\u9009 \u00b7 C \u5706\u5f62\u5237\u9009 \u00b7 Shift \u591a\u9009 \u00b7 F \u8fde\u63a5\u4e24\u4e2a\u5f00\u653e\u7aef\u70b9 \u00b7 G / R / S \u53d8\u6362\u5df2\u9009\u63a7\u5236\u70b9`:`Vertex edit ${canonicalSelection?.controls.length??0}/${controlHandleCount} \u00b7 B box select · C circle select \u00b7 Shift multi-select \u00b7 F connect two open endpoints \u00b7 G / R / S transform selected controls`):'');
 const circleHint=circle?(zh?`\u5706\u5f62\u5237\u9009 \u00b7 ${Math.round(circle.radius)} px \u00b7 \u5de6\u952e\u6dfb\u52a0 / Shift\u5de6\u952e\u6216\u4e2d\u952e\u51cf\u53bb \u00b7 \u6eda\u8f6e\u8c03\u6574\u534a\u5f84 \u00b7 Esc / \u53f3\u952e\u9000\u51fa${props.tool==='select'?' \u00b7 \u6309\u84dd\u8272\u53c2\u8003\u4e2d\u5fc3\u9009\u62e9':''}`:`Circle select \u00b7 ${Math.round(circle.radius)} px \u00b7 LMB add / Shift LMB or MMB subtract \u00b7 Wheel radius \u00b7 Esc / RMB exit${props.tool==='select'?' \u00b7 Blue reference centres are selectable':''}`):'';
 const arcControlModal=modal?.controlSelection?.controls.some(ref=>ref.kind==='arc-endpoint')??false;
 const penHint=zh?`曲线钢笔 · ${penDraft.nodes.length>1?'点击起点闭合 · ':''}点按加节点，拖动控制柄 · Shift 自由/对齐 · Ctrl 相邻柄 · 空格移点 · Alt 锁方向 · 右Ctrl联动 · Enter 完成`:`Curve Pen · ${penDraft.nodes.length>1?'Click start to close · ':''}Click nodes, drag handles · Shift free/align · Ctrl adjacent · Space move point · Alt lock angle · Right Ctrl link · Enter finish`;
 const drawingCircleHint=props.tool!=='circle'?'':circleMode==='three-point'
  ?(zh?`\u4e09\u70b9\u5b9a\u5706 \u00b7 \u6307\u5b9a\u7b2c ${points.length+1}/3 \u4e2a\u5706\u5468\u70b9`:`Three-point circle \u00b7 Circumference point ${points.length+1}/3`)
  :circleMode==='diameter'
   ?(zh?`\u4e24\u70b9\u5b9a\u76f4\u5f84 \u00b7 ${points.length?'\u6307\u5b9a\u53e6\u4e00\u7aef\u70b9\u6216\u8f93\u5165\u76f4\u5f84':'\u6307\u5b9a\u7b2c\u4e00\u7aef\u70b9'}`:`Two-point diameter \u00b7 ${points.length?'Other endpoint or diameter distance':'First diameter endpoint'}`)
   :(zh?`\u5706\u5fc3\u4e0e\u534a\u5f84 \u00b7 ${points.length?'\u6307\u5b9a\u5706\u5468\u70b9\u6216\u8f93\u5165\u534a\u5f84':'\u6307\u5b9a\u5706\u5fc3'}`:`Centre and radius \u00b7 ${points.length?'Circumference point or radius':'Choose centre'}`);
 const ellipseHint=props.tool==='ellipse'?(zh?['椭圆 · 指定中心','椭圆 · 指定第一轴端点或输入半轴长度','椭圆 · 指定垂直半轴或输入半轴长度'][points.length]:['Ellipse · Choose centre','Ellipse · First axis endpoint or half-axis length','Ellipse · Perpendicular half-axis point or length'][points.length]):'';
 const rectangleHint=props.tool==='rectangle'?(zh?rectangleMode==='center'?(points.length?'中心矩形 · 指定角点':'中心矩形 · 指定中心'):rectangleMode==='three-point'?['旋转矩形 · 指定第一角点','旋转矩形 · 指定第一条边端点或输入边长','旋转矩形 · 指定垂直边宽或输入宽度'][points.length]:(points.length?'矩形 · 指定对角点':'矩形 · 指定第一角点'):rectangleMode==='center'?(points.length?'Centre rectangle · Choose corner':'Centre rectangle · Choose centre'):rectangleMode==='three-point'?['Rotated rectangle · First corner','Rotated rectangle · Edge endpoint or length','Rotated rectangle · Perpendicular width point or length'][points.length]:(points.length?'Rectangle · Opposite corner':'Rectangle · First corner')):'';
 const baseHint=error||circleHint||multiControlHint||drawingCircleHint||ellipseHint||rectangleHint||(props.tool==='bezier'?penMode?penHint:(zh?`三次贝塞尔 · ${bezierHistory.present.extending?'放置下一节点':points.length>=4?'E 延续 · Enter 完成':['选择起点','选择第一个控制柄','选择第二个控制柄','选择终点'][points.length]} · Backspace 撤回 · Esc 取消`:`Cubic Bezier · ${bezierHistory.present.extending?'Place next node':points.length>=4?'E continue · Enter to finish':['Choose start','First control handle','Second control handle','Choose end'][points.length]} · Backspace undo · Esc cancel`):props.tool==='polygon'?(zh?`\u6b63\u591a\u8fb9\u5f62 \u00b7 ${points.length?'\u9009\u62e9\u53c2\u8003\u70b9\uff1b\u5185\u63a5\u4e3a\u9996\u9876\u70b9\uff0c\u5916\u5207\u4e3a\u9996\u8fb9\u4e2d\u70b9':'\u9009\u62e9\u4e2d\u5fc3'} \u00b7 Ctrl Z / Enter / Esc`:`Regular polygon \u00b7 ${points.length?'Reference: first vertex (inscribed) or first edge midpoint (circumscribed)':'Choose centre'} \u00b7 Ctrl Z / Enter / Esc`):props.tool==='slot'?(zh?`\u957f\u5706\u69fd \u00b7 ${points.length===0?'\u9009\u62e9\u7b2c\u4e00\u4e2a\u7aef\u5706\u5706\u5fc3':points.length===1?'\u9009\u62e9\u7b2c\u4e8c\u4e2a\u7aef\u5706\u5706\u5fc3':'\u7b2c\u4e09\u70b9\u6216\u8f93\u5165\u5b8c\u6574\u69fd\u5bbd\uff08\u4f8b 20mm\uff09'} \u00b7 Backspace \u64a4\u56de \u00b7 Esc \u53d6\u6d88`:`Slot contour \u00b7 ${points.length===0?'First cap centre':points.length===1?'Second cap centre':'Third point or full slot width (e.g. 20mm)'} \u00b7 Backspace undo \u00b7 Esc cancel`):props.tool==='path'?(zh?`连续线弧 ${sketch.draft.mode==='arc'?'圆弧':'直线'} · L / A · Enter 完成 · Backspace 撤回`:`Line / arc path ${sketch.draft.mode} · L / A · Enter finish · Backspace undo`):props.tool==='trim'?(zh?'修剪 · 点击要移除的线、弧或路径区间 · Esc 取消':'Trim · Click the line, arc or path interval to remove · Esc cancel'):box?(zh?'框选 · 左键增选 · Shift / Ctrl / 中键减选 · Esc 取消':'Box select · LMB add · Shift / Ctrl / MMB subtract · Esc cancel'):modal?`${arcControlModal&&modal?.entities.some(entity=>entity.kind==='ellipse')?(zh?'椭圆弧端点 · 保持局部扫角与仿射支撑 · ':'ELLIPTIC ARC ENDPOINT · Fixed intrinsic sweep and affine support · '):arcControlModal?(zh?'\u5706\u5f27\u7aef\u70b9 \u00b7 \u4fdd\u6301\u6709\u5411\u626b\u89d2\uff0c\u91cd\u5efa\u771f\u5706\u5f27\uff0c\u4e0d\u751f\u6210\u692d\u5706 \u00b7 ':'ARC ENDPOINT \u00b7 Fixed signed sweep, circular support (no ellipse) \u00b7 '):''}${modal.duplicating?'DUPLICATE · ':modal.extruding?'EXTRUDE ENDPOINT · ':(modal.vertexIndices||modal.controlSelection)?'VERTEX · ':''}${modal.mode==='rotate'?(zh?'\u5e73\u9762\u65cb\u8f6c\uff08Z\u8f74\uff09':'ROTATE XY (Z)'):modal.mode.toUpperCase()} · ${modal.mode==='rotate'?'':'X / Y · Shift X / Y · '}Enter / Esc`:props.tool==='vertex'?(zh?`顶点编辑 ${vertexIndices.length}/${vertexPoints.length} · 点击顶点 · B 框选 · C 圆形刷选 · Ctrl I 反选 · Ctrl +/- 扩缩选 · Ctrl L 连选 · Shift 多选 · G 移动 · E 端点挤出 · Y 拆分 · F 连接端点 · Alt C 开闭`:`Vertex edit ${vertexIndices.length}/${vertexPoints.length} · Click handles · B box select · C circle select · Alt click / double click inspect edge · Shift multi-select · G move · E extrude endpoint · Y split · F connect endpoints · Alt C toggle closed`):props.tool==='select'?(zh?'单击加选 · Shift 取消选中 · 空白处框选 · Esc 清空 · Alt 单击检查边': 'Click to add · Shift-click to remove · Click blank space to box select · Esc clear · Alt-click to inspect edge'):(zh?'坐标 / @相对坐标 / 长度单位 · Enter 确认 · Esc 取消':'Coordinates / @relative / length units · Enter confirm · Esc cancel'));
 const shapeUnitHint=props.tool==='rectangle'&&rectangleMode!=='three-point'?(zh?'XY / \u6781\u5750\u6807\uff1am\uff08\u53ef\u663e\u5f0f\u5199\u5355\u4f4d\uff09':'XY / polar: m (or explicit units)'):(zh?`\u88f8\u957f\u5ea6\uff1a${props.document.displayUnit??'m'}\uff1bXY / \u6781\u5750\u6807\uff1am\uff08\u53ef\u663e\u5f0f\u5199\u5355\u4f4d\uff09`:`Bare lengths: ${props.document.displayUnit??'m'}; XY / polar: m (or explicit units)`);
 const proportionalHint=props.tool==='vertex'&&!error?(proportional?` \u00b7 ${zh?'\u6bd4\u4f8b\u7f16\u8f91':'Proportional'} ${cadDrawingFormatNumber(proportionalSettings.radius,props.locale)} m \u00b7 ${proportionalSettings.falloff} \u00b7 ${proportionalSettings.connectedOnly?(zh?'\u4ec5\u8fde\u901a':'Along edges'):(zh?'\u7a7a\u95f4\u8ddd\u79bb':'Spatial')} \u00b7 O / Alt O${modal?' / Wheel / PageUp / PageDown':''}`:(zh?' \u00b7 O \u6bd4\u4f8b\u7f16\u8f91 / Alt O \u4ec5\u8fde\u901a':' \u00b7 O proportional / Alt O connected')):'';
 const boxCrossing=!!(box?.implied&&box.start&&box.end&&box.end[0]<box.start[0]);
 const pickHint=box?.implied?(boxCrossing?(zh?'交叉框选 · 点击对角点 · Esc 取消':'Crossing · Pick opposite corner · Esc cancel'):(zh?'窗口框选 · 点击对角点 · Esc 取消':'Window · Pick opposite corner · Esc cancel')):
  canObjectPick&&objectHover&&objectHover.count>1?(zh?`重叠候选 ${objectHover.index+1}/${objectHover.count} · Shift+空格切换 · Ctrl+单击看候选`:`Overlapping objects ${objectHover.index+1}/${objectHover.count} · Shift+Space to cycle · Ctrl-click for choices`):null;
 const hint=(!error&&pickHint?pickHint:props.tool==='text'&&!modal&&!error?(zh?'\u70b9\u51fb\u9009\u62e9\u6587\u5b57\u63d2\u5165\u70b9':'Click to place text'):baseHint)+proportionalHint+((primitiveTool||props.tool==='path')?` \u00b7 ${shapeUnitHint}`:'')+(props.tool==='vertex'&&[...bezierNodeLayouts.values()].some(Boolean)?(zh?' \u00b7 Ctrl+\u5355\u51fb\u66f2\u7ebf\u63d2\u70b9\u5e76\u4fdd\u7559\u5f62\u72b6\uff1b\u53d7\u5f71\u54cd\u7684\u81ea\u52a8/\u77e2\u91cf\u67c4\u8f6c\u81ea\u7531':' \u00b7 Ctrl+click curve: insert node, keep shape; affected constrained handles may become Free'):'');
 const commandHint=activeCommand?cadDrawingCommandPrompt(activeCommand,points.length,props.selectedIds.length,zh):hint;
 const displayedHint=placing?((portHit?(zh?'接点 ':'Port ')+portHit.port+' · ':'')+(zh?'单击放置图块 · Esc 取消':'Click to place block · Esc to cancel')):error?hint:[commandNotice,commandHint].filter(Boolean).join(' · ');
 const enteringCommand=!!commandLine&&!modal&&(props.tool==='select'||props.tool==='vertex'||props.tool==='trim'||props.tool==='text');
 useLayoutEffect(()=>{hoverStatus.current={canFrameSelected,controlSelection:props.tool==='vertex'&&canonicalSelection?{editEntityIds:[...canonicalSelection.editEntityIds],controls:canonicalSelection.controls.map(ref=>({...ref})),revision:canonicalSelection.revision}:undefined,canMakeSegment,controlPending:controlPending||!!vertexDeleteRequest,message:hint,points,pointer,mode:modal?.mode??null,canSelectVertices,selectionPending,canExtrudeEndpoint,extruding:modal?.extruding,canSplitPath,canToggleClosed,canCloseEndpoints,canSnapCursorToSelection,canSnapSelectionToCursor,vertexSelection:regionVertexSelection??(vertexStatusKey?{entityId:vertexEntity!.id,indices:[...vertexIndices]}:undefined),canChamferVertex,canFilletVertex,canUndoDraft,canRedoDraft,draftPending,edgeSelection:(props.tool==='select'||props.tool==='vertex')?explicitEdge:undefined};props.onStatus?.(hoverStatus.current);},[canFrameSelected,canMakeSegment,controlPending,vertexDeleteRequest,JSON.stringify(canonicalSelection?.controls),canonicalSelection?.revision,JSON.stringify(canonicalSelection?.editEntityIds),hint,points,pointer,modal?.mode,modal?.extruding,canSelectVertices,selectionPending,canExtrudeEndpoint,canSplitPath,canToggleClosed,canCloseEndpoints,canSnapCursorToSelection,canSnapSelectionToCursor,vertexStatusKey,JSON.stringify(regionVertexSelection),canChamferVertex,canFilletVertex,canUndoDraft,canRedoDraft,draftPending,explicitEdgeKey,props.onStatus]);
 const {fit,frameSelected}=useCadDrawingViewportFraming({
  source:props, zh, root, viewport, visible, visibleIndex, selectedIds:selectedIdSet,
  controls:canonicalSelection?.controls, canFrameSelected, canMeasureLabels:()=>!modal&&!controlFlight.current
 });
 function polygonShape(reference:Point):CadDrawingShape{if(!validPolygonSides)throw Error(zh?'\u6b63\u591a\u8fb9\u5f62\u8fb9\u6570\u5fc5\u987b\u662f3\u81f310000\u7684\u6574\u6570':'Polygon sides must be an integer from 3 to 10000');return cadDrawingRegularPolygonShape(points[0]!,reference,sideCount,polygonMode);}
 function changePolygon(sides:string,mode:'inscribed'|'circumscribed'){if(!draftOwnerMatches||props.readOnly||modal||box)return;setPolygonSides(sides);setPolygonMode(mode);setPendingShape(null);setPrimitiveFuture([]);setError('');}
 function changeRectangleMode(mode:CadDrawingRectangleMode){
  if(!draftOwnerMatches||props.readOnly||modal||box||circleSession.current||mode===rectangleMode)return;
  cancelDrawingDraft();setRectangleMode(mode);root.current?.focus();
 }
 function changeCircleMode(mode:CadDraftCircleMode){
  if(!draftOwnerMatches||props.readOnly||modal||box||circleSession.current||mode===circleMode)return;
  cancelDrawingDraft();
  setCircleMode(mode);
  root.current?.focus();
 }
 function slotFromInput(value:string,point:Point|null):CadDrawingShape|null{
  if(points.length!==2)return null;
  if(value.trim()){
   let coordinate=cadSketchParsePoint(value,points[1]);
   // The side control is auxiliary, not a stored vertex: allow finite distant
   // XY controls without loosening either cap centre or final curve bounds.
   if(!coordinate){const trimmed=value.trim(),relative=trimmed.startsWith('@'),axes=(relative?trimmed.slice(1):trimmed).split(',');if(axes.length===2){const x=cadParseLengthMetres(axes[0]!,Infinity),y=cadParseLengthMetres(axes[1]!,Infinity);if(x!==null&&y!==null){const candidate:Point=[x+(relative?points[1]![0]:0),y+(relative?points[1]![1]:0)];if(candidate.every(Number.isFinite))coordinate=candidate;}}}
   if(coordinate)return cadDrawingSlotShapeFromPoint(points[0]!,points[1]!,coordinate);
   const parsedWidth=cadDraftExpressionLength(value,Infinity),width=parsedWidth===null?null:parsedWidth*(/(?:mm|cm|m)\b/u.test(value)?1:props.document.displayUnit==='mm'?.001:props.document.displayUnit==='cm'?.01:1);if(width===null)throw Error(zh?'\u8bf7\u8f93\u5165\u6709\u6548\u5750\u6807\u6216\u5b8c\u6574\u69fd\u5bbd':'Enter valid coordinates or a complete slot width');return cadDrawingSlotShape(points[0]!,points[1]!,width);
  }
  return point?cadDrawingSlotShapeFromPoint(points[0]!,points[1]!,point):null;
 }

 function create(shape:CadDrawingShape){if(props.tool==='bezier'&&draftOwnerRef.current!==committedDraftOwner)return false;if(!draftOwnerMatches||props.readOnly)return false;if(primitiveTool)setPrimitiveFuture([]);try{if(props.onCreate(shape)===false){setPendingShape(shape);setError(zh?'图元未被接受，草稿已保留，可重试':'Entity was not accepted; draft retained for retry');return false;}setSketch({draft:emptyCadDrawingSketch(),future:[]});setBezierHistory(cadDrawingEmptyBezierDraft());setPendingShape(null);setPoints([]);setText('');setAxis(null);setError('');return true;}catch(e){setPendingShape(shape);setError(e instanceof Error?e.message:String(e));return false;}}
 function accept(p:Point):boolean{
  if(props.tool==='bezier'&&draftOwnerRef.current!==committedDraftOwner)return false;
  if(!draftOwnerMatches||props.readOnly||props.tool==='select'||props.tool==='vertex'||props.tool==='trim')return false;
  if(props.tool==='text')return !!props.onPlaceText&&props.onPlaceText([...p],16/view.zoom);
  setPendingShape(null);
  if(props.tool==='path'){try{const result=cadDrawingSketchAddPoint(sketch.draft,p);if(result.completed)return create(result.completed);recordSketch(result.draft);return true;}catch(error){setError(error instanceof Error?error.message:String(error));}return false;}
  if(!p.every(Number.isFinite)||!(props.tool==='slot'&&points.length===2)&&!p.every(v=>Math.abs(v)<=100000)){setError(zh?'坐标超出范围':'Coordinate out of range');return false;}
  if(props.tool==='rectangle'){
   const controls=[...points,p];
   if(controls.length<(rectangleMode==='three-point'?3:2)){
    if(points.length&&distance(points[0]!,p)<=1e-9){setError(zh?'矩形第一条边不能为零':'Rectangle first edge must have positive length');return false;}
    setPrimitiveFuture([]);setPoints(controls);setText('');setError('');if(controls.length===2)setAxis(null);return true;
   }
   try{return create(cadDrawingRectangleConstruction(rectangleMode,controls));}
   catch{setError(zh?'请指定非零边长和垂直宽度，完整矩形须位于坐标范围内':'Choose nonzero sides and perpendicular width within the drawing bounds');return false;}
  }
  if(props.tool==='ellipse'){
   if(points.length<2){
    if(points.length&&distance(points[0]!,p)<=1e-9){setError(zh?'椭圆轴端点须与中心不同':'Ellipse axis endpoint must differ from its centre');return false;}
    setPrimitiveFuture([]);setPoints([...points,p]);setText('');setError('');setAxis(null);return true;
   }
   try{return create(cadDrawingEllipseConstruction(points[0]!,points[1]!,p));}
   catch{setError(zh?'请指定有效的垂直半轴，且完整椭圆须位于坐标范围内':'Choose a positive perpendicular half-axis within the drawing bounds');return false;}
  }
  if(props.tool==='bezier'){
   try{publishBezier(penMode?cadDrawingBezierDraftPen(bezierHistory,cadDrawingBezierPenAppend(penDraft,p)):cadDrawingBezierDraftPoint(bezierHistory,p));return true;}
   catch(error){setError(error instanceof Error?error.message:String(error));return false;}
  }
   if(props.tool==='circle'){
    const controls=[...points,p];
    if(controls.length<(circleMode==='three-point'?3:2)){
     if(points.some(point=>distance(point,p)<=1e-9)){
      setError(zh?'圆的构造点不能重合':'Circle construction points must be distinct');
      return false;
     }
     setPrimitiveFuture([]);setPoints(controls);setText('');setError('');return true;
    }
    try{return create(cadDrawingCircleConstruction(circleMode,controls).shape);}
    catch{setError(zh?'无法构造有效圆，请检查构造点、半径及完整圆的坐标范围':'Cannot construct a valid circle. Check the points, radius and full-circle coordinate bounds.');return false;}
   }
   if(props.tool==='polygon'){
   if(!points.length){setPrimitiveFuture([]);setPoints([p]);setText('');setError('');return true;}
   try{return create(polygonShape(p));}catch(error){setError(error instanceof Error?error.message:String(error));}return false;
  }
  if(props.tool==='slot'){
   if(points.length<2){if(points[0]&&distance(points[0],p)<=1e-9){setError(zh?'\u4e24\u4e2a\u7aef\u5706\u5706\u5fc3\u5fc5\u987b\u4e0d\u540c':'The two cap centres must be distinct');return false;}setPrimitiveFuture([]);setPoints([...points,p]);setText('');setError('');if(points.length===1)setAxis(null);return true;}
   try{return create(cadDrawingSlotShapeFromPoint(points[0]!,points[1]!,p));}catch(error){setError(error instanceof Error?error.message:String(error));}return false;
  }
  if(origin&&distance(origin,p)<1e-9){if(props.tool==='arc')setError(zh?'圆弧三点不能重合或共线':'Arc points must be distinct and non-collinear');return false;}
  if(props.tool==='arc'){if(points.length<2){setPrimitiveFuture([]);setPoints([...points,p]);setText('');setError('');return true;}try{cadDrawingArcFromThreePoints(points[0]!,points[1]!,p);return create({kind:'arc',points:[points[0]!,points[1]!,p]});}catch{setError(zh?'圆弧三点不能重合或共线':'Arc points must be distinct and non-collinear');}return false;}
  if(props.tool==='polyline'||activeCommand==='line'){
   if(!activeCommand&&points.length>=3&&distance(points[0]!,p)<9/view.zoom){return create({kind:'polyline',points,closed:true});}
   const limit=activeCommand==='line'?cadDrawingLimits.entities-props.document.entities.length+1:cadDrawingLimits.vertices;
   if(points.length>=limit){
    setError(activeCommand==='line'
     ?(zh?'已达到图元上限':'The drawing entity limit has been reached')
     :(zh?'多段线控制点已达到绘图顶点预算上限':'Polyline control points reached the drawing vertex budget'));
    return false;
   }
   setPrimitiveFuture([]);setPoints([...points,p]);setText('');setError('');return true;
  }
  if(!points.length){setPrimitiveFuture([]);setPoints([p]);setText('');return true;}
  return create({kind:props.tool,points:[points[0]!,p]});
 }
 function controlTransformSpec(source:Modal,pointOverride?:Point):CadDrawingControlTransformSpec{
  if(!source.controlSelection||!source.controlPivot)throw Error('Missing captured control transform');
  const p=pointOverride??pointer??source.origin,typed=text.trim()?cadDraftParseModalValue(text,source.mode==='translate'?'length':source.mode==='rotate'?'angle':'scale',true):null;
  if(typed&&typed.kind!=='valid')throw Error(zh?'\u8bf7\u8f93\u5165\u6709\u6548\u7684\u53d8\u6362\u503c':'Enter a valid transform value');
  const pivot=source.controlPivot;
  if(source.mode==='translate'){
   let delta:Point=[p[0]-source.origin[0],p[1]-source.origin[1]];
   if(typed?.kind==='valid'){const length=distance(p,source.origin);delta=axis==='y'?[0,typed.value]:axis==='x'?[typed.value,0]:length>0?[delta[0]/length*typed.value,delta[1]/length*typed.value]:[typed.value,0];}
   if(axis)delta=axis==='x'?[delta[0],0]:[0,delta[1]];
   return{mode:'translate',delta,axis,pivot,...(source.proportional?{proportional:source.proportional}:{}),...(source.bezierNodes?{bezierNodes:true}:{})};
  }
  if(source.mode==='rotate')return{mode:'rotate',radians:typed?.kind==='valid'?typed.value*Math.PI/180:Math.atan2(p[1]-source.pivot[1],p[0]-source.pivot[0])-Math.atan2(source.origin[1]-source.pivot[1],source.origin[0]-source.pivot[0]),axis:null,pivot,...(source.proportional?{proportional:source.proportional}:{}),...(source.bezierNodes?{bezierNodes:true}:{})};
  const factor=typed?.kind==='valid'?typed.value:distance(p,source.pivot)/Math.max(1e-9,distance(source.origin,source.pivot));
  if(!Number.isFinite(factor))throw Error('Scale must be finite.');
  return{mode:'scale',factor,axis,pivot,...(source.proportional?{proportional:source.proportional}:{}),...(source.bezierNodes?{bezierNodes:true}:{})};
 }
 function previewControlTransform(source:Modal,spec:CadDrawingControlTransformSpec):CadDrawingEntity[]{try{if(source.influence){const {proportional:ignored,...transform}=spec,grouped=new Map<string,CadDrawingControlInfluenceTarget[]>();for(const item of source.influence){const next={...item,target:cadDrawingControlTransformWeightedPoint(item.point,source.pivot,transform,item.weight)},list=grouped.get(item.ref.entityId);if(list)list.push(next);else grouped.set(item.ref.entityId,[next]);}return source.entities.map(entity=>cadDrawingControlTransformWeightedGeometry(entity,grouped.get(entity.id)??[],source.pivot,transform,source.controlRefs?.get(entity.id)??[]));}return source.entities.map(entity=>cadDrawingControlTransformGeometry(entity,source.controlRefs?.get(entity.id)??[],source.pivot,spec));}catch(error){if(zh&&source.controlSelection?.controls.some(ref=>ref.kind==='arc-endpoint'))throw Error('\u672c\u6b21\u5706\u5f27\u7aef\u70b9\u53d8\u6362\u672a\u5b8c\u6210\uff0c\u56fe\u7eb8\u672a\u4fee\u6539\u3002 '+(error instanceof Error?error.message:String(error)));throw error;}}
 function beginControlVertices(mode:Modal['mode']){
  if(props.readOnly||modal||box||circle||controlFlight.current||draftPending)return;
  const selection=currentControlSelection(),owner=getCommittedControlOwner();
  try{
   if(!selection)throw Error(controlEligibilityError||(zh?'\u8bf7\u5148\u9009\u62e9\u9876\u70b9\u6216\u5706\u5f27\u7aef\u70b9\u3002':'Select editable control points first.'));
   if(!selection.controls.length)throw Error(zh?'\u8bf7\u5148\u9009\u62e9\u8981\u53d8\u6362\u7684\u9876\u70b9\u6216\u5706\u5f27\u7aef\u70b9\u3002':'Select at least one vertex or arc endpoint before transforming.');
   if(!owner?.historyContext.ready||!owner.historyEntryId||!props.onControlTransformCommit)throw Error(zh?'\u56fe\u7eb8\u5c1a\u672a\u51c6\u5907\u597d\uff0c\u8bf7\u7a0d\u540e\u518d\u53d8\u6362\u9876\u70b9\u3002':'Wait for the drawing to be ready before transforming vertices.');
   const pivotMode=props.pivotMode??'geometry',last=selection.controls.at(-1)!,pivot:CadDrawingControlTransformSpec['pivot']={mode:pivotMode,cursor:[...(props.cursor??[0,0])],activeControl:{...last}};
   const initial=cadDrawingPlanControlTransform(selection,owner,selection.revision,{mode:'translate',delta:[0,0],axis:null,pivot,...(props.bezierHandles?{bezierNodes:true as const}:{})});
   const refs=new Map<string,CadDrawingControlRef[]>();for(const ref of selection.controls){let list=refs.get(ref.entityId);if(!list){list=[];refs.set(ref.entityId,list);}list.push(ref);}
   const hover=idlePointer.current??pointer,anchor=hover&&(mode==='translate'||distance(hover,initial.pivot)>1e-6)?hover:[initial.pivot[0]+1,initial.pivot[1]] as Point;
   const influence=proportional?cadDrawingPlanControlInfluence(selection,owner,selection.revision,{transform:{mode:'translate',delta:[0,0],axis:null,pivot,...(props.bezierHandles?{bezierNodes:true as const}:{})},proportional:proportionalSettings}).targets:undefined;
   setPointer(anchor);idlePointer.current=null;setModal({...(props.bezierHandles?{bezierNodes:true as const}:{}),influence,proportional:proportional?{...proportionalSettings}:undefined,mode,origin:anchor,pivot:initial.pivot,pivotMode,entities:initial.replacements,controlSelection:initial.sourceSelection,controlPivot:pivot,controlRefs:refs,snapSource:mode==='translate'?cadDrawingCanvasControlPoints(initial.replacements.find(entity=>entity.id===last.entityId)!).find(control=>controlKey(control.ref)===controlKey(last))!.point:undefined});setText('');setAxis(null);setError('');setControlFailurePreview(null);
  }catch(error){setError(error instanceof Error?error.message:String(error));}
 }
 function commitSelectedControls(pointOverride?:Point):boolean{
  if(!modal?.controlSelection||controlFlight.current)return false;
  try{
   const owner=assertCurrentControlTransform(modal.controlSelection),spec=controlTransformSpec(modal,pointOverride),preview=previewControlTransform(modal,spec);
   if(preview.every((entity,index)=>entity===modal.entities[index])){const plan=cadDrawingPlanControlTransform(modal.controlSelection,owner,modal.controlSelection.revision,spec);if(plan.changed)throw Error('Transform preview differs from its authoritative plan');cancelDrawingDraft();return true;}
   void prepareControlTransform(modal.controlSelection,spec,owner);return false;
  }catch(error){setError(error instanceof Error?error.message:String(error));return false;}
 }
 let previewFailure:string|null=null;
 function transformPreview(pointOverride?:Point):CadDrawingEntity[]|null{
  if(!modal)return null;
  if(modal.controlSelection&&!modal.vertexDuplicating){try{return previewControlTransform(modal,controlTransformSpec(modal,pointOverride));}catch(error){previewFailure=error instanceof Error?error.message:String(error);return null;}}
  const p=pointOverride??pointer??modal.origin,typed=text.trim()?cadDraftParseModalValue(text,modal.mode==='translate'?'length':modal.mode==='rotate'?'angle':'scale',true):null;
  if(typed&&typed.kind!=='valid')return null;
  try{
   if(modal.mode==='translate'){
    let delta:Point=[p[0]-modal.origin[0],p[1]-modal.origin[1]];
    if(typed?.kind==='valid'){
     const n=distance(p,modal.origin);
     let fallback:Point=[1,0];
     if(modal.bezierExtending){const entity=modal.entities[0];if(entity?.kind==='spline'){const controls=cadDrawingSplineControlPoints(entity),anchor=modal.bezierExtending==='start'?controls[0]!:controls.at(-1)!,neighbours=modal.bezierExtending==='start'?controls.slice(1):controls.slice(0,-1).reverse(),neighbour=neighbours.find(point=>point[0]!==anchor[0]||point[1]!==anchor[1]);if(neighbour){const length=distance(anchor,neighbour);fallback=[(anchor[0]-neighbour[0])/length,(anchor[1]-neighbour[1])/length];}}}
     if(modal.extruding){const entity=modal.entities[0]!,vertices=entity.kind==='line'?[entity.start,entity.end]:isVertexPath(entity)?entity.points:[],endpoint=modal.extruding==='start'?vertices[0]:vertices.at(-1),neighbour=modal.extruding==='start'?vertices[1]:vertices.at(-2);if(endpoint&&neighbour){const length=distance(endpoint,neighbour);fallback=[(endpoint[0]-neighbour[0])/length,(endpoint[1]-neighbour[1])/length];if(entity.kind==='path'){const arc=(mixedEdges.get(entity.id)??[])[modal.extruding==='start'?0:entity.bulges.length-1]?.arc;if(arc){const sign=Math.sign(arc.sweepAngle)*(modal.extruding==='start'?-1:1),rx=endpoint[0]-arc.center[0],ry=endpoint[1]-arc.center[1];fallback=[-ry/arc.radius*sign,rx/arc.radius*sign];}}}}
     delta=axis==='y'?[0,typed.value]:axis==='x'?[typed.value,0]:n>(modal.extruding?1e-9:0)?[delta[0]/n*typed.value,delta[1]/n*typed.value]:[fallback[0]*typed.value,fallback[1]*typed.value];
    }
    if(axis)delta=axis==='x'?[delta[0],0]:[0,delta[1]];
    return modal.entities.map(e=>{
     if(modal.bezierExtending){if(e.kind!=='spline')throw Error('Expected Bezier curve');return cadDrawingAppendBezierNode(e,modal.bezierExtending,[modal.origin[0]+delta[0],modal.origin[1]+delta[1]]);}
     if(modal.extruding)return cadDrawingExtrudedEntity(e,modal.extruding,[modal.origin[0]+delta[0],modal.origin[1]+delta[1]]);
     if(!modal.vertexIndices)return cadDrawingTransformEntity(e,{mode:'translate',delta});
     const move=(p:Point,index:number):Point=>modal.vertexIndices!.includes(index)?[p[0]+delta[0],p[1]+delta[1]]:p;
     if(e.kind==='line')return {...e,start:move(e.start,0),end:move(e.end,1)};
     if(isVertexPath(e))return e.kind==='path'?cadValidateDrawingEntity({...e,points:e.points.map(move)}):{...e,points:e.points.map(move)};
     return e;
    });
   }
   const angle=modal.mode==='rotate'?(typed?.kind==='valid'?typed.value*Math.PI/180:Math.atan2(p[1]-modal.pivot[1],p[0]-modal.pivot[0])-Math.atan2(modal.origin[1]-modal.pivot[1],modal.origin[0]-modal.pivot[0])):0;
   const factor=typed?.kind==='valid'?typed.value:distance(p,modal.pivot)/Math.max(1e-9,distance(modal.origin,modal.pivot));
   if(modal.mode==='scale'&&(!Number.isFinite(factor)||factor===0)){previewFailure='Scale must be finite and nonzero.';return null;}
   const transformPoint=(point:Point,pivot:Point):Point=>{
    if(modal.mode==='rotate'){const x=point[0]-pivot[0],y=point[1]-pivot[1],c=Math.cos(angle),s=Math.sin(angle);return[pivot[0]+x*c-y*s,pivot[1]+x*s+y*c];}
    return[pivot[0]+(point[0]-pivot[0])*(axis==='y'?1:factor),pivot[1]+(point[1]-pivot[1])*(axis==='x'?1:factor)];
   };
   return modal.entities.map(entity=>{
    if(modal.vertexIndices){const change=(point:Point,index:number):Point=>modal.vertexIndices!.includes(index)?modal.pivotMode==='individual'?[...point]:transformPoint(point,modal.pivot):point;if(entity.kind==='line')return{...entity,start:change(entity.start,0),end:change(entity.end,1)};if(isVertexPath(entity))return entity.kind==='path'?cadValidateDrawingEntity({...entity,points:entity.points.map(change)}):{...entity,points:entity.points.map(change)};throw Error('Vertex transforms require a line or polyline.');}
    const pivot=modal.pivotMode==='individual'?cadDrawingEntityCenter(entity):modal.pivot;
    if(modal.mode==='rotate')return cadDrawingTransformEntity(entity,{mode:'rotate',pivot,angle});
    return axis?cadDrawingScaleEntityAxis(entity,{axis,factor,pivot}):cadDrawingTransformEntity(entity,{mode:'scale',pivot,factor});
   });
  }catch(error){previewFailure=error instanceof Error?error.message:String(error);return null;}
 }
 const proportionalWeights=useMemo(()=>new Map(modal?.influence?.map(target=>[controlKey(target.ref),target.weight])??[]),[modal]);
 const proportionalGuidePoint=useMemo(()=>{const active=modal?.controlSelection?.controls.at(-1);return active&&modal?.influence?.find(target=>controlKey(target.ref)===controlKey(active))?.point;},[modal]);
 const preview=transformPreview();
 const previewIndex=new Map(preview?.map(entity=>[entity.id,entity]));
 const splinePreviewControlPoints=useMemo(()=>new Map((preview??[]).filter((entity):entity is Extract<CadDrawingEntity,{kind:'spline'}>=>entity.kind==='spline').map(entity=>[entity.id,cadDrawingSplineControlPoints(entity)])),[preview]);
 const regionPreviewControlPoints=useMemo(()=>{const result=new Map<string,Point[]>();for(const entity of preview??[])if(entity.kind==='region')result.set(entity.id,cadDrawingRegionWorldVertices(entity));return result;},[preview]);
 const snapMarkerPoint=placing&&portHit?portHit.point:pointer&&modal?.mode==='translate'&&modal.snapSource?[pointer[0]+modal.snapSource[0]-modal.origin[0],pointer[1]+modal.snapSource[1]-modal.origin[1]] as Point:pointer;
 const replacingPreview=previewIndex.size&&!modal?.duplicating&&!modal?.extruding?preview:null;
 const {paintEntities,viewportWirePaths}=useCadDrawingViewportWires(viewport,visible,viewportIndex,replacingPreview);
 const dimensionEntityIndex=replacingPreview&&props.document.dimensions.length?{
  has:(id:string)=>visibleIndex.has(id),
  get:(id:string)=>previewIndex.get(id)??visibleIndex.get(id),
 }:visibleIndex;
 function commitTransform(pointOverride?:Point):boolean{if(modal?.bezierExtending&&modal.bezierSelection){const accepted=transformPreview(pointOverride)?.[0];if(accepted?.kind!=='spline'){setError(previewFailure??'Enter a valid endpoint displacement');return false;}const point=cadRegionWorldPoint(accepted.frame,accepted.controlPoints[modal.bezierExtending==='start'?0:accepted.controlPoints.length-1]);void prepareBezierEdit(modal.bezierSelection,{kind:'extend',endpoint:modal.bezierExtending,point:[point[0],point[1]]});return false;}if(modal?.vertexDuplicating){try{const spec=controlTransformSpec(modal,pointOverride);if(spec.mode!=='translate')throw Error('Vertex duplication requires translation.');commitVertexDuplicate(modal,spec.delta);}catch(error){setError(error instanceof Error?error.message:String(error));}return false;}if(modal?.controlSelection)return commitSelectedControls(pointOverride);const accepted=pointOverride?transformPreview(pointOverride):preview;if(!accepted){setError(previewFailure??(zh?'请输入有效的变换值':'Enter a valid transform value'));return false;}try{assertModalSelection();if(modal?.extruding){const entity=accepted[0];if(!entity||!isVertexPath(entity)||!props.onExtrudeCommit)return false;const endpoint=modal.extruding,point=entity.points[endpoint==='start'?0:entity.points.length-1]!;stageVertexPublication(entity,[endpoint==='start'?0:entity.points.length-1]);if(props.onExtrudeCommit(entity.id,endpoint,point)===false){discardVertexPublication();setError(zh?'端点挤出未被接受，预览已保留':'Endpoint extrusion was not accepted; preview retained for retry');return false;}setVertexIndices([endpoint==='start'?0:entity.points.length-1]);setPointer(point);cancel();return true;}if(modal?.vertexIndices){const entity=accepted[0];if(!entity||(entity.kind!=='line'&&!isVertexPath(entity))||!props.onVertexCommit)return false;const candidates=entity.kind==='line'?[entity.start,entity.end]:entity.points,updates=modal.vertexIndices.map(index=>({index,point:candidates[index]!}));if(updates.some(update=>!update.point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000)))throw Error('Vertex point is outside the supported drawing range');stageVertexPublication(entity,modal.vertexIndices,false,false,true);if(props.onVertexCommit(entity.id,updates)===false){discardVertexPublication();setError(zh?'顶点修改未被接受，请检查轮廓':'Vertex edit was not accepted; check the contour');return false;}}else if(modal?.duplicating){if(props.onDuplicateCommit?.(accepted)===false){setError(zh?'复制未被接受，请重试':'Duplicate was not accepted; retry');return false;}}else {if(explicitEdge&&accepted.length===1&&selectionEntity&&accepted[0]!.id===selectionEntity.id)stageVertexPublication(accepted[0]!,vertexIndices,false,false,true);if(props.onTransform(accepted)===false){discardVertexPublication();setError(zh?'变换未被接受，预览已保留，可重试':'Transform was not accepted; preview retained for retry');return false;}}cancel();return true;}catch(e){discardVertexPublication();setError(e instanceof Error?e.message:String(e));return false;}}
 function changeProportional(enabled:boolean,settings:CadDrawingProportionalSettings=proportionalSettings){
  if(props.readOnly||props.tool!=='vertex'||box||circle||controlFlight.current||draftPending||!Number.isFinite(settings.radius)||settings.radius<=0)return false;
  try{
   if(modal){
    if(modal.extruding||modal.duplicating)return false;
    const selection=modal.controlSelection??currentControlSelection(),owner=getCommittedControlOwner();
    if(!selection||!owner?.historyContext.ready||!props.onControlTransformCommit)throw Error(zh?'\u56fe\u7eb8\u5c1a\u672a\u51c6\u5907\u597d':'Wait for the drawing to be ready.');
    const pivot=modal.controlPivot??{mode:props.pivotMode??'geometry',cursor:[...(props.cursor??[0,0])] as Point,activeControl:{...selection.controls.at(-1)!}};
    const initial=cadDrawingPlanControlTransform(selection,owner,selection.revision,{mode:'translate',delta:[0,0],axis:null,pivot,...(props.bezierHandles?{bezierNodes:true as const}:{})});
    const refs=new Map<string,CadDrawingControlRef[]>();for(const ref of selection.controls){const list=refs.get(ref.entityId);if(list)list.push(ref);else refs.set(ref.entityId,[ref]);}
    const influence=enabled?cadDrawingPlanControlInfluence(selection,owner,selection.revision,{transform:{mode:'translate',delta:[0,0],axis:null,pivot,...(props.bezierHandles?{bezierNodes:true as const}:{})},proportional:settings}).targets:undefined;
    setModal({...modal,vertexIndices:undefined,entities:initial.replacements,pivot:initial.pivot,controlSelection:initial.sourceSelection,controlPivot:pivot,controlRefs:refs,influence,proportional:enabled?{...settings}:undefined});
   }
   setProportional(enabled);setProportionalSettings({...settings});setError('');return true;
  }catch(error){setError(error instanceof Error?error.message:String(error));return false;}
 }
 function resizeProportional(factor:number){const radius=proportionalSettings.radius*factor;if(Number.isFinite(radius)&&radius>0)changeProportional(true,{...proportionalSettings,radius});}
 function beginVertices(mode:Modal['mode']='translate'){
  if(vertexEntity?.kind==='point'){beginControlVertices(mode);return;}
  if(proportional||canonicalCandidate.editEntityIds.length>1||canonicalCandidate.editEntityIds.some(id=>{const kind=visibleIndex.get(id)?.kind;return kind==='spline'||kind==='arc'||kind==='ellipse'||kind==='region';})){beginControlVertices(mode);return;}
  if(!vertexEntity||!canonicalSelection||canonicalSelection.editEntityIds.length!==1){setError(zh?'\u8bf7\u5148\u5728\u9876\u70b9\u6a21\u5f0f\u9009\u62e9\u53ef\u7f16\u8f91\u7684\u9876\u70b9\u6216\u5706\u5f27\u7aef\u70b9\u3002':'Select editable vertices or arc endpoints in vertex mode first.');return;}
  if(props.readOnly)return;if(!vertexOwnerReady){setError('Vertex selection is being restored. Try the action again.');return;}
  try{cadDrawingEditableSelection(props.document,props.selectedIds);if(!vertexEntity||!vertexIndices.length||!props.onVertexCommit)return;const pivotMode=props.pivotMode??'geometry',pivot=cadDrawingResolvePivot([vertexEntity],{mode:pivotMode,cursor:props.cursor??[0,0],vertexIndices,activeIndex:vertexIndices.at(-1)}),hover=idlePointer.current??pointer,anchor=hover&&(mode==='translate'||distance(hover,pivot)>1e-6)?hover:[pivot[0]+1,pivot[1]] as Point;setPointer(anchor);idlePointer.current=null;setModal({mode,origin:anchor,pivot,pivotMode,entities:[vertexEntity],vertexIndices:[...vertexIndices],snapSource:mode==='translate'?(vertexEntity.kind==='line'?(vertexIndices.at(-1)===0?vertexEntity.start:vertexEntity.end):vertexEntity.points[vertexIndices.at(-1)!]):undefined});setText('');setAxis(null);setError('');}catch(error){setError(error instanceof Error?error.message:String(error));}
 }
 function beginVertexDuplicate(){
  if(!operationIdle||props.readOnly||props.tool!=='vertex')return;
  try{
   const selection=currentControlSelection();
   if(!selection?.controls.length)throw Error('Select vertices or arc endpoints to duplicate first.');
   const owner=assertCurrentVertexEditSelection(selection),last=selection.controls.at(-1)!;
   if(!owner.historyContext.ready)throw Error('Wait for the drawing history to be ready.');
   const pivotMode=props.pivotMode??'geometry';
   const controlPivot:CadDrawingControlTransformSpec['pivot']={mode:pivotMode,cursor:[...(props.cursor??[0,0])],activeControl:{...last}};
   const initial=cadDrawingPlanControlTransform(selection,owner,selection.revision,{mode:'translate',delta:[0,0],axis:null,pivot:controlPivot});
   const allocations:VertexDuplicateAllocation[]=[];
   const planned=cadDrawingDuplicateVertices(selection,owner,selection.revision,{allocateId:(kind,sourceId)=>{
    const id=`${kind}-${crypto.randomUUID()}`;allocations.push({kind,sourceId,id});return id;
   }});
   const created=new Set(planned.createdEntityIds),entities=planned.document.entities.filter(entity=>created.has(entity.id));
   const hover=idlePointer.current??pointer,anchor=hover??initial.pivot;
   const snapSource=cadDrawingCanvasControlPoints(initial.replacements.find(entity=>entity.id===last.entityId)!).find(control=>controlKey(control.ref)===controlKey(last))!.point;
   setPointer(anchor);idlePointer.current=null;
   setModal({mode:'translate',origin:anchor,pivot:initial.pivot,pivotMode,entities,duplicating:true,vertexDuplicating:true,duplicateAllocations:allocations,duplicateSourceKey:planned.sourceDocumentKey,controlSelection:planned.sourceSelection,controlPivot,snapSource});
   setAxis(null);setText('');setError('');setControlFailurePreview(null);
  }catch(error){setError(error instanceof Error?error.message:String(error));}
 }
 function commitVertexDuplicate(source:Modal,delta:Point){
  if(!source.vertexDuplicating||!source.controlSelection||!source.duplicateAllocations)return;
  let index=0;
  const allocations=source.duplicateAllocations;
  void prepareVertexEdit(source.controlSelection,'duplicate-vertices',{delta,allocateId:(kind,sourceId)=>{
   const allocation=allocations[index++];
   if(!allocation||allocation.kind!==kind||allocation.sourceId!==sourceId)throw Error('The duplicate allocation plan changed.');
   return allocation.id;
  }},source.duplicateSourceKey);
 }
 function begin(mode:Modal['mode'],duplicating=false){
  if(props.readOnly||draftPending||points.length)return;
  try{const complete=cadDrawingEditableSelection(props.document,props.selectedIds);if(!complete.length)return;const pivotMode=props.pivotMode??'geometry',pivot=cadDrawingResolvePivot(complete,{mode:pivotMode,cursor:props.cursor??[0,0],activeId:props.selectedIds.at(-1)}),hover=idlePointer.current??pointer,anchor=hover&&(mode==='translate'||distance(hover,pivot)>1e-6)?hover:[pivot[0]+1,pivot[1]] as Point;setPointer(anchor);idlePointer.current=null;setModal({mode,pivot,pivotMode,origin:anchor,entities:complete,duplicating});setAxis(null);setText('');setError('');}catch(error){setError(error instanceof Error?error.message:String(error));}
 }
 function insertBezierAt(event:React.PointerEvent<SVGSVGElement>){
  if(props.tool!=='vertex'||!props.bezierHandles||!event.ctrlKey||event.shiftKey||event.altKey||event.button!==0||!operationIdle||props.readOnly||props.navigationBlocked)return false;
  const selection=currentControlSelection();if(!selection)return false;
  try{
   const point=world(event.clientX,event.clientY),tolerance=9/view.zoom;
   const candidates=selection.editEntityIds.map(id=>visibleIndex.get(id)).filter((e):e is Extract<CadDrawingEntity,{kind:'spline'}>=>e?.kind==='spline'&&!!cadDrawingBezierNodes(e));
   if(candidates.some(e=>cadDrawingSplineControlPoints(e).some(p=>distance(p,point)<=tolerance)))return false;
   let best:{entityId:string;segment:number;t:number;distance:number}|null=null;
   for(const entity of candidates){const id=entity.id;
    const hit=cadDrawingPickBezierInsertion(entity,point,tolerance);if(hit&&(!best||hit.distance<best.distance))best={entityId:id,...hit};
   }
   if(!best)return false;
   event.preventDefault();void prepareBezierEdit(selection,{kind:'insert-node',entityId:best.entityId,segment:best.segment,t:best.t});return true;
  }catch(error){event.preventDefault();setError(error instanceof Error?error.message:String(error));return true;}
 }
 function beginExtrude() {
    if (props.readOnly || controlFlight.current || modal || box || circle)
        return;
    if (props.bezierHandles) {
        try {
            const selected = currentControlSelection(), ref = selected?.controls.length === 1 ? selected.controls[0] : null, entity = ref ? visibleIndex.get(ref.entityId) : null;
            if (selected && ref?.kind === 'vertex' && entity?.kind === 'spline' && cadDrawingBezierNodes(entity)) {
                if(entity.closed)throw Error('Open the curve before extending a terminal node');
                if (ref.index !== 0 && ref.index !== entity.controlPoints.length - 1)
                    throw Error('Select a terminal Bezier node to continue the curve');
                assertCurrentBezierEditSelection(selected);
                const worldAnchor = cadRegionWorldPoint(entity.frame, entity.controlPoints[ref.index]), anchor: Point = [worldAnchor[0], worldAnchor[1]];
                setModal({ mode: 'translate', origin: anchor, pivot: anchor, entities: [entity], bezierExtending: ref.index === 0 ? 'start' : 'end', bezierSelection: selected });
                setPointer(anchor);
                setText('');
                setAxis(null);
                setError('');
                root.current?.focus();
                return;
            }
        }
        catch (error) {
            setError(error instanceof Error ? error.message : String(error));
            return;
        }
    }
    if (!vertexOwnerReady) {
        setError('Vertex selection is being restored. Try the action again.');
        return;
    }
    try {
        const complete = cadDrawingEditableSelection(props.document, props.selectedIds);
        if (props.tool !== 'vertex' || complete.length !== 1 || !vertexEntity)
            throw Error('Select one editable line or open polyline, then one endpoint.');
        if (isVertexPath(vertexEntity) && vertexEntity.closed)
            throw Error('Closed contours have no open endpoint. Select an open path.');
        if (vertexIndices.length !== 1)
            throw Error('Select exactly one endpoint before extruding.');
        const index = vertexIndices[0]!;
        if (index !== 0 && index !== vertexPoints.length - 1)
            throw Error('Only the start or end vertex can be extruded; an interior vertex cannot.');
        if (!props.onExtrudeCommit)
            throw Error('Endpoint extrusion is unavailable.');
        const endpoint = index === 0 ? 'start' : 'end', anchor = vertexPoints[index]!;
        setModal({ mode: 'translate', origin: anchor, pivot: anchor, entities: [vertexEntity], extruding: endpoint });
        setPointer(anchor);
        setText('');
        setAxis(null);
        setError('');
        root.current?.focus();
    }
    catch (error) {
        setError(error instanceof Error ? error.message : String(error));
    }
}
 function changeCursor(point:Point){try{if(!point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000))throw Error('Cursor is outside the supported drawing range.');if(!props.onCursorChange)throw Error('Cursor placement is unavailable.');if(props.onCursorChange([...point])===false)throw Error('The cursor change was not accepted.');setError('');}catch(error){setError(error instanceof Error?error.message:String(error));}}
 function snapCommand(action:'cursor-selection'|'cursor-origin'|'selection-cursor'){
  if(!operationIdle)return;
  try{
   if(action==='cursor-origin'){changeCursor([0,0]);return;}
   const entities=action==='selection-cursor'?cadDrawingEditableSelection(props.document,props.selectedIds):cursorSelection();
   if(!entities.length)throw Error('Select geometry before snapping.');
   const vertices=props.tool==='vertex';if(vertices&&(!vertexOwnerReady||!vertexEntity||!vertexIndices.length))throw Error('Select vertices before snapping.');
   const pivot=cadDrawingResolvePivot(entities,{mode:'geometry',...(vertices?{vertexIndices,activeIndex:vertexIndices.at(-1)}:{})});
   if(action==='cursor-selection'){changeCursor(pivot);return;}
   if(props.readOnly)throw Error('The drawing is read-only; geometry cannot be snapped.');
   const cursor=props.cursor??[0,0];if(!cursor.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000))throw Error('Cursor is outside the supported drawing range.');
   const delta:Point=[cursor[0]-pivot[0],cursor[1]-pivot[1]];
   if(vertices){
    if(!props.onVertexCommit)throw Error('Vertex editing is unavailable.');
    const updates=vertexIndices.map(index=>({index,point:[vertexPoints[index]![0]+delta[0],vertexPoints[index]![1]+delta[1]] as Point}));
    if(updates.some(update=>!update.point.every(value=>Number.isFinite(value)&&Math.abs(value)<=100000)))throw Error('Snapped vertices exceed the supported drawing range.');
    const entity=entities[0]!,change=(point:Point,index:number)=>updates.find(update=>update.index===index)?.point??point,candidate=entity.kind==='line'?{...entity,start:change(entity.start,0),end:change(entity.end,1)}:isVertexPath(entity)?{...entity,points:entity.points.map(change)}:null;
    if(!candidate)throw Error('Vertex snapping requires a line or polyline.');stageVertexPublication(candidate,vertexIndices,false,false,true);
    if(props.onVertexCommit(entity.id,updates)===false){discardVertexPublication();throw Error('The vertex snap was not accepted.');}setVertexIndices([...vertexIndices]);
   }else if(props.onTransform(entities.map(entity=>cadDrawingTransformEntity(entity,{mode:'translate',delta})))===false)throw Error('The geometry snap was not accepted.');
   setError('');
  }catch(error){discardVertexPublication();setError(error instanceof Error?error.message:String(error));}
 }
 function endCircle(){circleSession.current=null;setCircle(null);}
 function circleOwnerCurrent(session:CircleSession){return session.document===props.document&&session.entry===entry&&session.historyKey===JSON.stringify(props.historyContext??null)&&session.tool===props.tool&&session.context===props.draftContextKey&&!props.readOnly&&session.viewKey===JSON.stringify([view,size]);}
 function beginCircle(options:{focus?:boolean}={}):boolean{
  if(!operationIdle||props.readOnly||!draftOwnerMatches||controlFlight.current||circleSession.current||(props.tool!=='select'&&props.tool!=='vertex'))return false;
  const focused=document.activeElement;if(focused instanceof Element&&!root.current?.contains(focused)&&focused.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]'))return false;
  try{
   const controls=props.tool==='vertex'?currentControlSelection():undefined;
   if(props.tool==='vertex'&&(!controls||!canSelectVertices))return false;
   const refs=new Map<string,CadDrawingControlRef>(),candidates:{key:string;point:Point}[]=[];
   if(controls){for(const id of controls.editEntityIds){const entity=visibleIndex.get(id);if(!entity||layerIndex.get(entity.layerId)?.locked)throw Error('The complete editing selection must be editable.');for(const candidate of cadDrawingCanvasControlPoints(entity)){const key=controlKey(candidate.ref);refs.set(key,candidate.ref);candidates.push({key,point:screen(candidate.point)});}}}
   else for(const entity of editable)candidates.push({key:entity.id,point:screen(cadDrawingEntityCenter(entity))});
   // Admit the complete immutable screen projection before exposing a brush.
   cadDrawingCircleSelectionHits(candidates,[0,0],[0,0],circleRadius.current);
   const token={},center:Point=idlePointer.current?screen(idlePointer.current):[size.width/2,size.height/2];const session:CircleSession={center,token,sequence:0,ackSequence:0,document:props.document,entry,historyKey:JSON.stringify(props.historyContext??null),tool:props.tool,context:props.draftContextKey,viewKey:JSON.stringify([view,size]),originMarks:props.tool==='select'?candidates.map(candidate=>`M${candidate.point[0]-3},${candidate.point[1]}h6M${candidate.point[0]},${candidate.point[1]-3}v6`).join(' '):'',candidates,refs,ids:[...props.selectedIds],controls:controls??undefined,stroke:null};
   if(controls)circleRequests.current.controls.set(canonicalCandidate,{token,sequence:0});else circleRequests.current.ids.set(props.selectedIds,{token,sequence:0});
   circleSession.current=session;setCircle({center,radius:circleRadius.current});setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');setError('');if(options.focus!==false)root.current?.focus();return true;
  }catch(reason){endCircle();setError(reason instanceof Error?reason.message:String(reason));return false;}
 }
 function resizeCircle(radius:number){if(!circleSession.current)return;circleRadius.current=Math.max(4,Math.min(512,radius));setCircle(current=>current?{...current,radius:circleRadius.current}:current);}
 function circlePointer(clientX:number,clientY:number):Point{idlePointer.current=world(clientX,clientY);const rect=svg.current?.getBoundingClientRect();return[clientX-(rect?.left??0),clientY-(rect?.top??0)];}
 function moveCircleCursor(point:Point){const session=circleSession.current;if(!session||!circleOwnerCurrent(session)){endCircle();return;}if(!point.every(Number.isFinite))return;session.center=point;circleOverlay.current?.moveTo(point);}
 function paintCircle(point:Point){
  const session=circleSession.current,stroke=session?.stroke;if(!session||!stroke)return;
  if(!circleOwnerCurrent(session)){endCircle();return;}
  try{
   let requested=false;const hit=cadDrawingCircleSelectionHits(session.candidates,stroke.previous,point,circleRadius.current);stroke.previous=point;for(const key of hit)stroke.hits.add(key);
   if(session.controls){
    const before=stroke.baseControls!,active=before.controls.at(-1),selected=new Set(before.controls.map(controlKey));
    let values:CadDrawingControlRef[];
    if(stroke.subtract)values=before.controls.filter(ref=>!stroke.hits.has(controlKey(ref)));
    else{values=[...before.controls.filter(ref=>!active||controlKey(ref)!==controlKey(active)),...session.candidates.filter(candidate=>stroke.hits.has(candidate.key)&&!selected.has(candidate.key)).map(candidate=>session.refs.get(candidate.key)!),...(active?[active]:[])];}
    if(JSON.stringify(values)!==JSON.stringify(session.controls.controls)){requested=true;const next=cadDrawingSetControlSelection(session.controls,controlOwner,session.controls.revision,values);session.controls=next;session.sequence++;session.latestControlState=applyControlSelection(next,{token:session.token,sequence:session.sequence});}
   }else{
    const next=stroke.subtract?stroke.baseIds.filter(id=>!stroke.hits.has(id)):[...stroke.baseIds,...session.candidates.filter(candidate=>stroke.hits.has(candidate.key)&&!stroke.baseIds.includes(candidate.key)).map(candidate=>candidate.key)];
    if(!sameControlIds(next,session.ids)){requested=true;const requestedIds=[...next];session.ids=requestedIds;session.sequence++;circleRequests.current.ids.set(requestedIds,{token:session.token,sequence:session.sequence});props.onSelect(requestedIds);}
   }
   moveCircleCursor(point);if(requested)setCircle(current=>current?{...current}:current);
  }catch(reason){endCircle();setError(reason instanceof Error?reason.message:String(reason));}
 }
 function startCircleStroke(event:React.PointerEvent<SVGSVGElement>){
  const session=circleSession.current;if(!session||!circleOwnerCurrent(session)){endCircle();return;}
  event.preventDefault();if(session.stroke&&session.stroke.pointerId!==event.pointerId)return;if(event.button===2){endCircle();return;}if(session.stroke||event.button!==0&&event.button!==1)return;
  const point=circlePointer(event.clientX,event.clientY);session.stroke={pointerId:event.pointerId,previous:point,subtract:event.button===1||event.shiftKey,baseIds:[...session.ids],baseControls:session.controls,hits:new Set()};event.currentTarget.setPointerCapture?.(event.pointerId);paintCircle(point);
 }
 useLayoutEffect(()=>{
  const session=circleSession.current;if(!session)return;
  if(!circleOwnerCurrent(session)){endCircle();return;}
  // A discrete down may commit before the continuous move from the same stroke.
  // Accept only exact own request objects, never arbitrary revision/ID prefixes.
  const ticket=session.controls?circleRequests.current.controls.get(canonicalCandidate):circleRequests.current.ids.get(props.selectedIds);
  if(!ticket||ticket.token!==session.token||ticket.sequence<session.ackSequence||ticket.sequence>session.sequence||session.controls&&!sameControlIds(session.ids,props.selectedIds)){endCircle();return;}
  session.ackSequence=ticket.sequence;
  if(ticket.sequence===session.sequence){session.promotedSequence=undefined;if(session.controls){if(!canonicalSelection||canonicalSelection.revision!==canonicalCandidate.revision||JSON.stringify(canonicalSelection.controls)!==JSON.stringify(canonicalCandidate.controls)){endCircle();return;}session.controls=canonicalSelection;}return;}
  // Promote our already validated latest request once at committed layout
  // priority. A producer that does not acknowledge it cannot leave a dead lease.
  if(session.promotedSequence===session.sequence){endCircle();return;}
  session.promotedSequence=session.sequence;
  try{if(session.controls){if(!session.latestControlState){endCircle();return;}setControlState(session.latestControlState);}else props.onSelect(session.ids);setCircle(current=>current?{...current}:current);}catch(reason){endCircle();setError(reason instanceof Error?reason.message:String(reason));}
 });
 useEffect(()=>{const blur=()=>endCircle(),outside=(event:Event)=>{if(!circleSession.current||!(event.target instanceof Node)||root.current?.contains(event.target))return;if(event.type==='focusin'&&(!(event.target instanceof Element)||!event.target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]')))return;endCircle();};window.addEventListener('blur',blur);document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',outside,true);document.addEventListener('focusin',outside,true);return()=>{window.removeEventListener('blur',blur);document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',outside,true);document.removeEventListener('focusin',outside,true);circleSession.current=null;};},[]);

 function beginBox(){if(props.readOnly||modal||box||circle||draftPending||points.length||controlFlight.current)return;if(props.tool==='vertex'){const owner=currentControlSelection();if(!canSelectVertices||!owner)return;setBox({start:null,end:null,operation:'add',scope:'vertices',selectionKey:boxSelectionKey,baseControls:owner});}else if(props.tool==='select')setBox({start:null,end:null,operation:'add',scope:'objects'});else return;setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');root.current?.focus();}

 useEffect(()=>{const request=props.command;if(!request||commandSequence.current===request.sequence)return;commandSequence.current=request.sequence;if(request.action==='cancel'){cancel();return;}if(vertexDeleteRequestRef.current||controlFlight.current)return;if(request.action==='undo-draft'||request.action==='redo-draft'){undoDraft(request.action==='redo-draft');return;}if(modal||box||circle||draftPending||points.length)return;if(request.action==='frame-selected'){if(request.frameEntityId){const entity=visibleIndex.get(request.frameEntityId);if(entity)fit([entity]);}else frameSelected();return;}if(request.action==='circle-select'){beginCircle();return;}if(request.action==='cursor-selection'||request.action==='cursor-origin'||request.action==='selection-cursor'){snapCommand(request.action);return;}if(props.readOnly)return;if(props.tool==='vertex'){if(request.action==='delete-vertices'){requestVertexDelete();return;}if(request.action==='duplicate'){beginVertexDuplicate();root.current?.focus();return;}if(request.action==='make-segment'){void makeSegment();return;}if(request.action.startsWith('vertex-select-')){selectVertices(request.action.slice(14) as Parameters<typeof cadDrawingVertexSelection>[2]);return;}if(request.action==='box-select'){beginBox();return;}if(request.action==='chamfer'){requestChamfer();return;}if(request.action==='fillet'){requestFillet();return;}if(request.action==='split'||request.action==='toggle-closed'||request.action==='close-path'){pathOperation(request.action);return;}if(request.action==='extrude'){beginExtrude();return;}if(request.action==='translate'||request.action==='rotate'||request.action==='scale'){beginVertices(request.action);root.current?.focus();}return;}if(props.tool!=='select')return;if(request.action==='box-select')beginBox();else if(request.action==='duplicate'){if(props.onDuplicateCommit){begin('translate',true);root.current?.focus();}}else if(request.action==='translate'||request.action==='rotate'||request.action==='scale'){begin(request.action);root.current?.focus();}},[props.command?.sequence]);
 function editableInBox(start:Point,end:Point){
  const candidates=viewportIndex.query(start,end);
  return candidates===visible?editable:candidates.filter(entity=>!layerIndex.get(entity.layerId)?.locked);
 }
 function commitBox(next:Box){
  const {start,end}=next;
  if(!start||!end)return;
  if(next.scope==='vertices'){
   const owner=currentControlSelection();
   if(!owner||!next.baseControls||props.readOnly||modal||!draftOwnerMatches||props.tool!=='vertex'||boxSelectionKey!==next.selectionKey||owner.revision!==next.baseControls.revision){setBox(null);return;}
   try{
    cadDrawingAssertControlOwner(next.baseControls,controlOwner,owner.revision);
    applyControlSelection(cadDrawingCanvasBoxControls(next.baseControls,controlOwner,start,end,next.operation));
   }catch(error){setError(error instanceof Error?error.message:String(error));}
   setBox(null);setSnapKind('');setSnapLimited(false);setEllipseSnapNotice('');return;
  }
  const hit=editableInBox(start,end).filter(entity=>{
   if(!next.implied||end[0]<start[0])return cadDrawingBoxIntersects(entity,start,end);
   const bounds=cadDrawingBounds([entity]);
   return bounds&&bounds.min[0]>=start[0]&&bounds.max[0]<=end[0]&&
    bounds.min[1]>=Math.min(start[1],end[1])&&bounds.max[1]<=Math.max(start[1],end[1]);
  }).map(entity=>entity.id);
  const current=props.selectedIds.filter(id=>{
   const entity=visibleIndex.get(id);
   return entity&&!layerIndex.get(entity.layerId)?.locked;
  });
  const hits=new Set(hit);
  props.onSelect(next.operation==='add'?[...new Set([...current,...hit])]:next.operation==='subtract'?current.filter(id=>!hits.has(id)):hit);
  setBox(null);setSnapKind('');
 }
 function finishDrawingCommand(closed=false):boolean{
  if(!commandLine||!draftOwnerMatches||props.readOnly||(activeCommand!=='line'&&activeCommand!=='polyline'))return false;
  const first=points[0],last=points.at(-1);
  const repeatsStart=closed&&activeCommand==='polyline'&&first&&last&&first[0]===last[0]&&first[1]===last[1];
  const vertices=repeatsStart?points.slice(0,-1):points;
  if(closed&&vertices.length<3){
   setError(zh?'至少给出三个点才能闭合':'Specify at least three points to close');
   return false;
  }
  if(vertices.length>=2){
   if(activeCommand==='polyline'){
    if(!create({kind:'polyline',points:vertices,closed}))return false;
   }else if(!commandLine.createLines(cadDrawingLineSeries(vertices,closed))){
    setError(zh?'直线未能提交，已保留给点':'Line series was not accepted; the draft is ready to retry');
    return false;
   }
  }
  cancelDrawingDraft();
  setPointer(null);
  commandLine.finish();
  root.current?.focus({preventScroll:true});
  return true;
 }
 function runDrawingCommand():boolean|undefined{
  if(!commandLine)return undefined;
  const token=cadDrawingCommandToken(text);
  if(typedCommand?.kind==='snap'){
   const enabled=typedCommand.enabled??(props.snapEnabled===false);
   commandLine.setSnap(enabled);
   setText('');
   setError('');
   setCommandNotice(enabled?(zh?'捕捉已开启':'Snapping on'):(zh?'捕捉已关闭':'Snapping off'));
   return true;
  }
  if(activeCommand==='select'){
   if(!token){setError('');commandLine.finish();root.current?.focus({preventScroll:true});return true;}
   if(token==='ALL'){
    props.onSelect(editable.map(entity=>entity.id));
    setText('');setError('');return true;
   }
   setError(zh?'点选、框选，或输入 ALL':'Pick objects, use a selection window or enter ALL');
   return false;
  }
  if(activeCommand==='line'||activeCommand==='polyline'){
   if(!token)return finishDrawingCommand();
   if(token==='C'||token==='CLOSE')return finishDrawingCommand(true);
   if(token==='U'||token==='UNDO'){
    if(!undoDraft(false,'')){setError(zh?'没有可撤销的点':'There is no point to undo');return false;}
    return true;
   }
   return undefined;
  }
  if(typedCommand?.kind==='tool'){
   if(!operationIdle||props.navigationBlocked||!commandLine.start(typedCommand.tool)){
    setError(zh?'当前状态无法开始此命令':'This command is unavailable in the current state');
    return false;
   }
   setText('');setError('');setCommandNotice('');
   return true;
  }
  if(token&&(props.tool==='select'||props.tool==='vertex'||props.tool==='trim'||props.tool==='text')){
   setError(zh?'未知命令。可输入 L、PL、SELECT 或 OSNAP':'Unknown command. Enter L, PL, SELECT or OSNAP');
   return false;
  }
  return undefined;
 }
 function enter():boolean{
  if(circleSession.current){endCircle();return true;}
  if(controlFlight.current)return false;
  if(box){commitBox(box);return false;}
  if(modal)return commitTransform();
  if(draftOwnerMatches){
   const command=runDrawingCommand();
   if(command!==undefined)return command;
  }
  if(props.tool==='bezier'&&bezierHistory.present.extending&&!text.trim()){if(pointer)return accept(pointer);setError(zh?'请选择下一个节点':'Choose the next Bezier node');return false;}if(pendingShape)return create(pendingShape);if(props.tool==='polygon'&&points.length===1&&!text.trim()){if(pointer)return accept(pointer);else setError(zh?'\u8bf7\u9009\u62e9\u6b63\u591a\u8fb9\u5f62\u53c2\u8003\u70b9':'Choose a polygon reference point');return false;}if(props.tool==='slot'&&points.length===2){try{const shape=slotFromInput(text,pointer);if(shape)return create(shape);else setError(zh?'\u8bf7\u8f93\u5165\u5b8c\u6574\u69fd\u5bbd\u6216\u9009\u62e9\u7b2c\u4e09\u70b9':'Enter a full slot width or choose the third point');}catch(error){setError(error instanceof Error?error.message:String(error));}return false;}if(text.trim()){
  const point=shapePointInput(text,props.tool==='select'||props.tool==='vertex'||props.tool==='trim'||props.tool==='arc'||props.tool==='path'||props.tool==='slot'||props.tool==='polygon'||props.tool==='text'||props.tool==='bezier'||props.tool==='ellipse'?'line':props.tool,origin,pointer,axis);
  if(point)return accept(point);setError(zh?'请输入有效坐标或带单位长度':'Enter valid coordinates or a length with units');return false;
 }if(points.length&&pointer&&['line','rectangle','circle','arc','ellipse'].includes(props.tool))return accept(pointer);if(props.tool==='path')return finishSketch();if(props.tool==='polyline'&&points.length>=2)return create({kind:'polyline',points,closed:false});return false;}
 function updateControlHover(held:boolean){if(controlFlight.current?.kind==='transform'||controlFlight.current?.kind==='vertex-edit'||controlFlight.current?.kind==='bezier-edit')return;const latest=rawPointer.current;if(!latest||latest.controlHeld===held)return;rawPointer.current={point:latest.point,controlHeld:held};setPointer(snapped(latest.point,held));}
 function key(event:React.KeyboardEvent){
  if(event.target===composingInput.current||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
  if((props.tool==='bezier'||activeCommand||typedCommand)&&event.key==='Enter'&&event.repeat){event.preventDefault();event.stopPropagation();return;}
  if(penKey(event))return;
  if(event.code==='NumpadDecimal'){
   if((event.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]'))return;
   event.preventDefault();event.stopPropagation();
   if(!event.repeat&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){
    const decimalInput=['Decimal','.',','].includes(event.key)&&(modal||primitiveTool||props.tool==='path')&&!props.readOnly;
    if(decimalInput){setText('.');input.current?.focus();}
    else frameSelected();
   }
   return;
  }
  if(handleMenu){if(event.key==='Escape'){event.preventDefault();closeHandleMenu();}return;}
  if(vertexDeleteRequestRef.current)return;
  if(event.key==='Control'){updateControlHover(true);return;}
  const typing=(event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable="true"]');
  if(!typing&&event.key==='Tab'&&event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&props.onToggleSnapping){event.preventDefault();event.stopPropagation();props.onToggleSnapping();return;}
  if(typing&&event.target!==input.current)return;
  if(circleSession.current&&!typing){event.preventDefault();event.stopPropagation();if(event.key==='Escape'||event.key==='Enter')endCircle();else if(event.code==='NumpadAdd')resizeCircle(circleRadius.current+5);else if(event.code==='NumpadSubtract')resizeCircle(circleRadius.current-5);return;}
  if((controlFlight.current?.kind==='transform'||controlFlight.current?.kind==='vertex-edit'||controlFlight.current?.kind==='bezier-edit')&&event.key!=='Escape'){if(event.target===input.current||!typing){event.preventDefault();event.stopPropagation();}return;}
  if(props.tool==='vertex'&&!props.readOnly&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!box&&!circle&&(event.key.toLowerCase()==='o')&&(!modal||!modal.extruding&&!modal.duplicating)){event.preventDefault();event.stopPropagation();changeProportional(event.altKey?true:!proportional,event.altKey?{...proportionalSettings,connectedOnly:!proportionalSettings.connectedOnly}:proportionalSettings);return;}
  if(modal?.proportional&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&(event.key==='PageUp'||event.key==='PageDown')){event.preventDefault();event.stopPropagation();resizeProportional(event.key==='PageUp'?1.2:1/1.2);return;}
  if(modal&&modal.mode!=='rotate'&&!props.readOnly&&event.target===input.current&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
   const axisKey=event.key.toLowerCase();
   if(axisKey==='x'||axisKey==='y'){event.preventDefault();event.stopPropagation();const requestedAxis=xyTransformAxis(axisKey,event.shiftKey);setAxis(axis===requestedAxis?null:requestedAxis);return;}
  }
  if(!typing&&canObjectPick&&event.shiftKey&&event.code==='Space'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&objectPointer.current){
   if(updateObjectHover(objectPointer.current,true).count>1){event.preventDefault();event.stopPropagation();return;}
  }
  if(event.key==='Escape'){
   event.preventDefault();
   if(placing){placing.cancel();return;}
   if(objectChoice){closeObjectChoice();return;}
   if(canObjectPick&&props.selectedIds.length&&activeCommand!=='select')props.onSelect([]);
   clearObjectHover();cancelByUser();root.current?.focus();return;
  }
  if((props.tool==='path'||primitiveTool)&&(event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='z'&&(!typing||event.target===input.current&&!text)){if(undoDraft(event.shiftKey)){event.preventDefault();event.stopPropagation();}return;}
  if(event.key==='Enter'){event.preventDefault();return enter();}
  if(props.tool==='path'&&event.target===input.current&&event.key==='Backspace'&&!text&&undoDraft()){event.preventDefault();event.stopPropagation();return;}
  if(primitiveTool&&event.target===input.current&&event.key==='Backspace'&&!text&&undoDraft()){event.preventDefault();event.stopPropagation();return;}
  if(event.target instanceof HTMLInputElement)return;
  if(controlFlight.current){if(!(event.ctrlKey||event.metaKey)||!['z','s'].includes(event.key.toLowerCase())){event.preventDefault();event.stopPropagation();}return;}
  if(box?.scope==='vertices'){if(event.key.toLowerCase()==='a'||(event.ctrlKey||event.metaKey)&&(event.code==='NumpadAdd'||event.code==='NumpadSubtract'||['i','l'].includes(event.key.toLowerCase()))){event.preventDefault();event.stopPropagation();}return;}
  if(event.altKey&&event.key.toLowerCase()==='a'&&!event.ctrlKey&&!event.metaKey){event.preventDefault();if(modal)return;if(props.tool==='vertex')selectVertices('none');else props.onSelect([]);setBox(null);return;}
  if(event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&event.key.toLowerCase()==='c'&&props.tool==='vertex'){event.preventDefault();pathOperation('toggle-closed');return;}
  if(event.ctrlKey&&!event.shiftKey&&!event.altKey&&!event.metaKey&&event.key.toLowerCase()==='x'&&props.tool==='vertex'&&props.onDissolveRequest){event.preventDefault();event.stopPropagation();requestDissolve();return;}
  if(event.ctrlKey&&event.shiftKey&&!event.altKey&&!event.metaKey&&event.key.toLowerCase()==='b'){event.preventDefault();requestChamfer();return;}
  if(props.tool==='vertex'&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey){const operation=event.code==='NumpadAdd'?'more':event.code==='NumpadSubtract'?'less':event.key.toLowerCase()==='i'?'invert':event.key.toLowerCase()==='l'?'linked':null;if(operation){event.preventDefault();event.stopPropagation();selectVertices(operation);return;}}
  if(event.key.toLowerCase()==='h'&&props.tool==='select'&&props.onVisibilityCommand){
   if(typing||event.repeat||event.ctrlKey||event.metaKey||event.altKey&&event.shiftKey||!operationIdle)return;
   event.preventDefault();event.stopPropagation();
   props.onVisibilityCommand(event.altKey?'show-all':event.shiftKey?'hide-unselected':'hide-selected');return;
  }
  if(event.ctrlKey||event.metaKey||event.altKey)return;
  const k=event.key.toLowerCase();
  if(k==='home'){event.preventDefault();if(operationIdle&&!props.navigationBlocked)fit();return;}
  if(k==='c'&&!event.shiftKey&&(props.tool==='select'||props.tool==='vertex')){event.preventDefault();event.stopPropagation();beginCircle();return;}
  if(k==='b'&&(props.tool==='select'||props.tool==='vertex')&&!modal&&!points.length){event.preventDefault();beginBox();return;}
  if(box)return;
  if(k==='.'&&!event.shiftKey&&event.code!=='NumpadDecimal'&&operationIdle){event.preventDefault();props.onOpenPivotMenu?.();return;}
  if(k==='s'&&event.shiftKey){event.preventDefault();if(operationIdle)props.onOpenSnapMenu?.();return;}
  const idleCommandKey=props.tool==='select'&&!activeCommand&&operationIdle&&!props.navigationBlocked
    &&(k==='l'||k==='p'||k==='o'||k==='s'&&!props.selectedIds.length);
  const drawingOptionKey=(activeCommand==='line'||activeCommand==='polyline')&&(k==='u'||k==='c'||k==='o');
  if(commandLine&&(idleCommandKey||drawingOptionKey)&&!event.repeat){
   event.preventDefault();event.stopPropagation();
   setText(event.key);setError('');setCommandNotice('');input.current?.focus();return;
  }
  if(props.readOnly)return;
  if(props.tool==='path'){if(k==='a'||k==='l'){event.preventDefault();draftMode(k==='a'?'arc':'line');return;}if(k==='backspace'){event.preventDefault();undoDraft();return;}if(k==='c'){event.preventDefault();finishSketch(true);return;}if(k==='g'||k==='r'||k==='s'||k==='delete'){event.preventDefault();return;}}
  if(primitiveTool&&k==='backspace'){if(undoDraft()){event.preventDefault();event.stopPropagation();}return;}
  if(props.tool==='slot'&&points.length===2&&(k==='x'||k==='y')){event.preventDefault();return;}
  if((modal||points.length)&&(k==='x'||k==='y')){if(modal?.mode==='rotate'){event.preventDefault();event.stopPropagation();return;}event.preventDefault();const requestedAxis=xyTransformAxis(k,!!modal&&event.shiftKey);setAxis(axis===requestedAxis?null:requestedAxis);return;}
  if(modal){if(/^[\d.\-+=]$/.test(k)){event.preventDefault();setText(k);input.current?.focus();}return;}
  if(props.tool==='bezier'&&k==='e'&&!event.shiftKey){event.preventDefault();event.stopPropagation();continueBezier();return;}
  if(props.tool==='vertex'){if(k==='v'&&!event.shiftKey&&props.bezierHandles){if(event.repeat)return;event.preventDefault();event.stopPropagation();openHandleCommands();return;}if((k==='x'||k==='delete'||k==='backspace')&&!event.shiftKey){event.preventDefault();event.stopPropagation();requestVertexDelete();return;}if(k==='d'&&event.shiftKey){event.preventDefault();event.stopPropagation();beginVertexDuplicate();return;}if(k==='y'&&!event.shiftKey){event.preventDefault();pathOperation('split');}else if(k==='f'&&!event.shiftKey){event.preventDefault();event.stopPropagation();pathOperation('close-path');}else if(k==='e'&&!event.shiftKey){event.preventDefault();beginExtrude();}else if(k==='g'||k==='r'||k==='s'){event.preventDefault();beginVertices(k==='g'?'translate':k==='r'?'rotate':'scale');}else if(k==='a'&&!event.shiftKey&&canonicalSelection){event.preventDefault();selectVertices('all');}return;}
  if(props.tool==='trim')return;
  if(k==='f'&&props.tool==='select'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&selected.some(entity=>entity.kind==='spline'||entity.kind==='ellipse'&&!cadDrawingEllipseClosed(entity))){event.preventDefault();event.stopPropagation();setError(zh?'所选解析曲线暂不支持填充':'Filled regions from these analytic curves are unavailable');return;}
  if(k==='f'&&props.tool==='select'&&props.canCreateRegion&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey){event.preventDefault();event.stopPropagation();props.onCreateRegionRequest?.();return;}
  if(k==='d'&&event.shiftKey&&props.tool==='select'&&props.onDuplicateCommit){event.preventDefault();begin('translate',true);return;}
  if((props.tool==='slot'||props.tool==='polygon'||props.tool==='bezier'||activeCommand==='line'||activeCommand==='polyline')&&(k==='g'||k==='r'||k==='s'||k==='delete')){event.preventDefault();return;}
  if(k==='g'||k==='r'||k==='s'){event.preventDefault();begin(k==='g'?'translate':k==='r'?'rotate':'scale');return;}
  if(k==='a'&&!event.shiftKey&&props.tool==='select'){event.preventDefault();props.onSelect(editable.map(e=>e.id));return;}
  if(k==='x'&&!event.shiftKey&&props.tool==='select'){event.preventDefault();props.onRequestDelete?.();return;}
  if(k==='delete'||k==='backspace'){event.preventDefault();props.onDelete?.(selected.map(e=>e.id));return;}
  if(k==='c'&&props.tool==='polyline'&&points.length>=3){event.preventDefault();create({kind:'polyline',points,closed:true});return;}
  if(props.tool!=='select'&&props.tool!=='text'&&/^[\d.@\-+=]$/.test(k)){event.preventDefault();setText(k);input.current?.focus();}
 }
 function clearObjectHover(){objectPointer.current=undefined;objectCycle.current=undefined;setObjectHover(null);}
 function updateObjectHover(p:Point,advance=false,reportError=false){
  objectPointer.current=p;
  const hits=cadDrawingObjectPickCandidates(p,view.zoom,editableInBox,{mixedEdges,wideStrokes,textQuads},reportError?setError:undefined);
  const result=cadObjectPick(hits.map(hit=>hit.id),screen(p),objectCycle.current,advance);
  objectCycle.current=result.cycle;
  const id=result.item;
  setObjectHover(previous=>id===undefined?null:previous?.id===id&&previous.index===result.index&&previous.count===result.count
   ?previous:{id,index:result.index,count:result.count});
  return {...result,hits};
 }
 function closeObjectChoice(){setObjectChoice(undefined);root.current?.focus({preventScroll:true});}
 function applyObjectChoice(id:string,subtract:boolean){const next=cadApplyObjectPick(props.selectedIds,id,subtract);if(next)props.onSelect(next);}
 function pick(p:Point,shift:boolean,showOptions:boolean){
  const result=updateObjectHover(p,false,true),hit=result.item;
  if(hit!==undefined){
   if(!shift&&result.count>1&&(showOptions||!result.cycle&&cadCloseObjectHits(result.hits,view.zoom))){
    setObjectChoice({ids:result.hits.map(candidate=>candidate.id),anchor:screen(p),active:0});
   }else applyObjectChoice(hit,shift);
   return false;
  }
  setBox({start:p,end:p,operation:shift?'subtract':'add',scope:'objects',implied:true});
  return true;
 }
 function pointerDown(event:React.PointerEvent<SVGSVGElement>){
  if(vertexDeleteRequestRef.current)return;
  if(objectChoice)setObjectChoice(undefined);
  root.current?.focus();
  if(insertBezierAt(event)||penPointerDown(event))return;
  if(circleSession.current){startCircleStroke(event);return;}
  if(controlFlight.current){if(event.button===2){event.preventDefault();cancel();}return;}
  if(placing&&event.button===2){event.preventDefault();placing.cancel();return;}
  if(event.button===2)shiftCursorGesture.current=event.shiftKey;
  if(event.button===2&&event.shiftKey){event.preventDefault();if(operationIdle)changeCursor(world(event.clientX,event.clientY));return;}
  if(box&&(event.button===0||event.button===1&&!box.implied)){
   event.preventDefault();const point=world(event.clientX,event.clientY);
   if(box.implied){commitBox({...box,end:point,operation:event.shiftKey?'subtract':'add'});return;}
   setBox({...box,start:point,end:point,operation:event.button===1||event.ctrlKey||event.shiftKey?'subtract':'add'});
   event.currentTarget.setPointerCapture?.(event.pointerId);return;
  }
  if(event.button===1){
   event.preventDefault();clearObjectHover();viewport.beginPan(event.clientX,event.clientY);
   event.currentTarget.setPointerCapture?.(event.pointerId);return;
  }
  if(event.button!==0)return;
  const raw=world(event.clientX,event.clientY);
  if(placing){placing.place(snapped(raw,event.ctrlKey));return;}
  if(!modal&&(props.tool==='select'||props.tool==='vertex'||props.tool==='trim')){
   idlePointer.current=raw;
   if(event.altKey&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&(props.tool==='select'||props.tool==='vertex')){
    event.preventDefault();pickInspectedEdge(raw);return;
   }
   if(props.tool==='vertex')pickVertex(raw,event.shiftKey);
   else if(props.tool==='trim')trimAt(raw);
   else if(canObjectPick&&pick(raw,event.shiftKey,event.ctrlKey||event.metaKey))event.currentTarget.setPointerCapture?.(event.pointerId);
   return;
  }
  idlePointer.current=null;rawPointer.current={point:raw,controlHeld:event.ctrlKey};
  const point=snapped(raw,event.ctrlKey);setPointer(point);
  if(modal){commitTransform(point);return;}
  accept(point);
 }
 function pointerMove(event:React.PointerEvent<SVGSVGElement>){
  if(penPointerMove(event))return;
  if(circleSession.current){
   if(circleSession.current.stroke&&circleSession.current.stroke.pointerId!==event.pointerId)return;
   const point=circlePointer(event.clientX,event.clientY);
   if(circleSession.current.stroke)paintCircle(point);else moveCircleCursor(point);
   return;
  }
  if(controlFlight.current?.kind==='transform'||controlFlight.current?.kind==='vertex-edit'||controlFlight.current?.kind==='bezier-edit')return;
  if(viewport.movePan(event.clientX,event.clientY))return;
  const raw=world(event.clientX,event.clientY);
  if(placing){rawPointer.current={point:raw,controlHeld:event.ctrlKey};setPointer(snapped(raw,event.ctrlKey));return;}
  if(box){
   setPointer(raw);
   if(box.start)setBox({...box,end:raw,operation:box.implied?(event.shiftKey?'subtract':'add'):event.ctrlKey||event.shiftKey?'subtract':box.operation});
   return;
  }
  if(!modal&&(props.tool==='select'||props.tool==='vertex'||props.tool==='trim')){
   const previous=idlePointer.current;idlePointer.current=raw;
   if(canObjectPick&&event.pointerType!=='touch')updateObjectHover(raw);
   if((!previous||previous[0]!==raw[0]||previous[1]!==raw[1])&&hoverStatus.current)props.onStatus?.({...hoverStatus.current,pointer:raw});
   return;
  }
  idlePointer.current=null;rawPointer.current={point:raw,controlHeld:event.ctrlKey};setPointer(snapped(raw,event.ctrlKey));
 }
 function pointerUp(event:React.PointerEvent<SVGSVGElement>){
  if(penPointerUp(event))return;
  if(circleSession.current){
   const session=circleSession.current;
   if(session.stroke?.pointerId===event.pointerId){
    paintCircle(circlePointer(event.clientX,event.clientY));
    if(circleSession.current)circleSession.current.stroke=null;
    if(event.currentTarget.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
   }
   return;
  }
  const point=world(event.clientX,event.clientY);
  if(event.button===1&&viewport.endPan()){
   if(rawPointer.current){rawPointer.current={point,controlHeld:event.ctrlKey};setPointer(snapped(point,event.ctrlKey));}
   else idlePointer.current=point;
  }
  if(box?.start){
   if(box.implied){
    if(event.button===0&&distance(point,box.start)*view.zoom>4)commitBox({...box,end:point,operation:event.shiftKey?'subtract':'add'});
   }else if(event.button===0||event.button===1){
    commitBox({...box,end:point,operation:event.ctrlKey||event.shiftKey?'subtract':box.operation});
   }
  }
  if(event.currentTarget.hasPointerCapture?.(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
 }
 function trimAt(p:Point){
  if(props.readOnly||!props.onTrim)return;
  const result=cadDrawingTrimHit(p,view.zoom,editable,ellipses,{mixedEdges,wideStrokes},setError);
  if(result.kind==='spline'){setError(zh?'样条修剪尚未支持':'Trimming splines is unavailable');return;}
  if(result.kind==='ellipse'){setError(zh?'椭圆曲线尚不支持修剪':'Trimming elliptic curves is unavailable');return;}
  if(result.kind!=='target')return;
  try{
   if(props.onTrim(result.entity.id,p)===false)setError(zh?'修剪未被接受，请选择有效线段':'Trim was not accepted; choose a valid segment');
   else setError('');
  }catch(e){setError(e instanceof Error?e.message:String(e));}
 }
 // Inspection overlays use existing analytic geometry only; they never join
 // the fit, snap, picking, quantity or history inputs.
 let inspectedPath:ReturnType<typeof cadDrawingEntityPath>|null=null;
 const inspection=props.inspectedEdge,inspectionEntity=inspection?visibleIndex.get(inspection.entityId):undefined;
 if(operationIdle&&(props.tool==='select'||props.tool==='vertex')&&props.selectedIds.length===1&&inspectionEntity&&selectedIdSet.has(inspectionEntity.id)&&inspection&&Number.isInteger(inspection.edgeIndex)&&inspection.edgeIndex>=0){
  const edgeCount=inspectionEntity.kind==='line'?1:isVertexPath(inspectionEntity)?inspectionEntity.points.length-(inspectionEntity.closed?0:1):0;
  if(inspection.edgeIndex<edgeCount){
   if(inspectionEntity.kind==='line')inspectedPath=cadDrawingEntityPath(inspectionEntity);
   else if(isVertexPath(inspectionEntity)){
    const index=inspection.edgeIndex,start=inspectionEntity.points[index]!,end=inspectionEntity.points[(index+1)%inspectionEntity.points.length]!,edge=inspectionEntity.kind==='path'?(mixedEdges.get(inspectionEntity.id)??[])[index]:undefined;
    inspectedPath={entityId:inspectionEntity.id,layerId:inspectionEntity.layerId,outline:[start,end],closed:false,...(edge?{segments:[edge]}:{})};
   }
  }
 }
 const regionPath=regionEntities.map(entity=>pathData(cadDrawingEntityPath(entity))).join(' ');
 const subdivisionPoints=props.subdividePreview?.kind==='line'?[props.subdividePreview.start,props.subdividePreview.end]:isVertexPath(props.subdividePreview)?props.subdividePreview.points:[];
 // One SVG path renders every candidate handle without one DOM node per vertex.
 // These marks stay outside formal geometry, fit, snap and picking inputs.
 const subdivisionMarks=subdivisionPoints.map(point=>{const [x,y]=screen(point);return `M${x-3},${y}h6M${x},${y-3}v6`;}).join('');
 const dissolvePoints=isVertexPath(props.dissolvePreview?.entity)?props.dissolvePreview.entity.points:[];
 const dissolveRetainedMarks=dissolvePoints.map(point=>{const [x,y]=screen(point);return `M${x-3},${y}h6M${x},${y-3}v6`;}).join('');
 const dissolveRemovedMarks=(props.dissolvePreview?.removedPoints??[]).map(point=>{const [x,y]=screen(point);return `M${x-6},${y-6}l12,12M${x-6},${y+6}l12,-12`;}).join('');
 useLayoutEffect(()=>{
  const callback=props.onSpatialActions;if(!callback)return;
  callback({zoom:setSpatialZoom,key:(event,released)=>{if(released){if(event.key==='Control')updateControlHover(false);}else key(event);},point:(raw,phase,controlHeld,zoom)=>{
   if(!draftOwnerMatches||controlFlight.current||!raw.every(Number.isFinite))return;
   setSpatialZoom(zoom);
   if(!modal&&(props.tool==='select'||props.tool==='vertex'||props.tool==='trim')){idlePointer.current=raw;if(phase==='accept'&&props.tool==='trim')trimAt(raw);return;}
   rawPointer.current={point:raw,controlHeld};const point=snapped(raw,controlHeld,zoom);setPointer(point);
   if(phase==='accept'){if(modal)commitTransform(point);else accept(point);}
  }});
  return()=>callback(null);
 });
 const draftPreview=useCadDrawingDraftPreview({
  props, viewport, zh, previewColor:ink.preview, draftOwnerMatches, activeCommand,
  points, pointer, snapMarkerPoint, snapKind, origin, text, axis, pendingShape, modal, preview,
  sketchDraft:sketch.draft, circleMode, rectangleMode, penMode, penDraft, penGesture:penSession.current?.gesture??null,
  bezierHistory, completeBezier, shapePointInput, slotFromInput, polygonShape
 });
 const {planeOrigin,grid,gridBackground}=cadDrawingViewportGrid(viewport,props);
 const preselectedId=objectChoice?.ids[objectChoice.active]??objectHover?.id;
 const pointMark=(position:Point,color:string)=>{const [x,y]=screen(position);return <circle cx={x} cy={y} r={3} fill={color} stroke={color} strokeWidth={1} pointerEvents="none"/>;};
 return <div ref={root} className="cad-draft-surface" data-cad-draft-appearance={appearance} onFocus={event=>{if(props.spatialInput&&event.target===event.currentTarget){const stage=event.currentTarget.closest('.cad-drawing-canvas')?.querySelector<HTMLElement>('[data-testid="cad-drawing-spatial-viewport"]');(stage?.querySelector('canvas')??stage)?.focus();}}} tabIndex={0} aria-label={zh?'通用二维画布':'Generic 2D canvas'} data-testid="cad-drawing-canvas" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null)){endCircle();discardPenGesture();clearObjectHover();setObjectChoice(undefined);}}} onKeyDown={key} onKeyUp={event=>{if(penKey(event,true))return;if(event.key==='Control')updateControlHover(false);}}>
  <Dialog isOpen={!!handleMenu} title={zh?'贝塞尔控制柄类型':'Bezier handle types'} onClose={()=>closeHandleMenu()}><DialogBody>
   <p>{handleMenuTypes.size>1?(zh?'所选控制柄包含多种类型。':'Selected handles have mixed types.'):(zh?'设置所选节点或控制柄的类型。':'Set the type of selected nodes or handles.')}</p>
   {(['auto','vector','aligned','free'] as const).map(type=><Button key={type} active={handleMenuTypes.size===1&&handleMenuTypes.has(type)} text={type==='auto'?(zh?'自动':'Automatic'):type==='vector'?(zh?'矢量':'Vector'):type==='aligned'?(zh?'对齐':'Aligned'):(zh?'自由':'Free')} onClick={()=>applyHandleType(type)}/>)}
   <Button disabled={!handleMenuOpposite} text={zh?'对齐另一侧控制柄':'Align opposite handle'} onClick={()=>applyHandleCommand('align-opposite')}/><Button disabled={!handleMenuOpposite} text={zh?'镜像另一侧控制柄':'Mirror opposite handle'} onClick={()=>applyHandleCommand('mirror-opposite')}/>
  </DialogBody></Dialog>
  <Alert isOpen={!!vertexDeleteRequest} canEscapeKeyCancel canOutsideClickCancel intent="danger" icon="trash"
   confirmButtonText={zh?'\u5220\u9664\u9876\u70b9':'Delete vertices'} cancelButtonText={zh?'\u53d6\u6d88':'Cancel'}
   onOpening={node=>{if(vertexDeleteRequest&&vertexDeleteRequestRef.current===vertexDeleteRequest)node.querySelector<HTMLButtonElement>('button')?.focus();}}
   onConfirm={()=>{if(vertexDeleteRequest)closeVertexDelete(vertexDeleteRequest,true);}}
   onCancel={()=>{if(vertexDeleteRequest)closeVertexDelete(vertexDeleteRequest);}}>
   <p>{zh?'\u5220\u9664\u6240\u9009\u9876\u70b9\u53ca\u76f8\u90bb\u8fb9\uff1f\u4fdd\u7559\u7684\u5b64\u7acb\u9876\u70b9\u5c06\u6210\u4e3a\u70b9\u5bf9\u8c61\u3002':'Delete selected vertices and incident edges? Remaining isolated vertices become point objects.'}</p>
  </Alert>
  <svg ref={svg} className="cad-draft-plane" data-grid-step={props.showGrid===false?undefined:grid.step} width="100%" height="100%" style={{...gridBackground,cursor:viewport.isPanning?'grabbing':canObjectPick?CAD_OBJECT_PICK_CURSOR:props.tool==='select'&&!box?'default':'var(--cad-draft-crosshair)'}} role="img" aria-label={zh?'二维图形':'2D geometry'}
   onContextMenu={e=>{e.preventDefault();if(circleSession.current){endCircle();return;}if(e.shiftKey||shiftCursorGesture.current){shiftCursorGesture.current=false;return;}cancelByUser();}}
   onPointerDown={pointerDown}
   onPointerEnter={()=>{if(canObjectPick&&cadCanFocusPickSurface(document.activeElement))root.current?.focus({preventScroll:true});}}
   onPointerLeave={()=>{clearObjectHover();if(placing){rawPointer.current=null;setPortHit(undefined);setPointer(null);setSnapKind('');}}}
   onDoubleClick={e=>{if(e.button!==0||e.shiftKey||e.ctrlKey||e.metaKey||!operationIdle||(props.tool!=='select'&&props.tool!=='vertex'))return;e.preventDefault();pickInspectedEdge(world(e.clientX,e.clientY));}}
   onPointerMove={pointerMove}
   onPointerUp={pointerUp}
   onLostPointerCapture={event=>{if(penSession.current?.pointerId===event.pointerId)discardPenGesture();if(circleSession.current?.stroke?.pointerId===event.pointerId)endCircle();}} onPointerCancel={event=>{if(penSession.current?.pointerId===event.pointerId)discardPenGesture();if(circleSession.current?.stroke&&circleSession.current.stroke.pointerId!==event.pointerId)return;endCircle();viewport.endPan();setBox(null);}}
   onWheel={e=>{if(penSession.current){e.preventDefault();return;}if(circleSession.current){e.preventDefault();if(Number.isFinite(e.deltaY))resizeCircle(circleRadius.current*Math.exp(-e.deltaY*.002));return;}if(modal?.proportional){e.preventDefault();if(!controlFlight.current&&Number.isFinite(e.deltaY))resizeProportional(Math.exp(e.deltaY*.002));return;}const point=viewport.zoomAt(e.clientX,e.clientY,e.deltaY);if(point&&rawPointer.current)rawPointer.current={point,controlHeld:e.ctrlKey};}}>
   <CadDrawingAxes origin={planeOrigin} width={size.width} height={size.height}/>
   {paintEntities.filter((entity):entity is Extract<CadDrawingEntity,{kind:'region'}>=>entity.kind==='region').map(entity=>{const shown=modal?.duplicating||modal?.controlSelection?entity:previewIndex.get(entity.id)??entity;return shown.kind==='region'?<CadDrawingRegionSvg key={entity.id} entity={shown} screen={screen} zoom={view.zoom} selected={selectedIdSet.has(entity.id)} hovered={canObjectPick&&preselectedId===entity.id} locale={props.locale} layerInk={layerInk.get(entity.layerId)} lockedLayer={layerIndex.get(entity.layerId)?.locked}/>:null;})}
   {(props.previewEntities??[]).filter((entity):entity is Extract<CadDrawingEntity,{kind:'region'}>=>entity.kind==='region').map(entity=><CadDrawingRegionSvg key={`operation-region-${entity.id}`} entity={entity} screen={screen} zoom={view.zoom} preview locale={props.locale}/>)}
   {(props.arrayPreview??[]).filter((entity):entity is Extract<CadDrawingEntity,{kind:'region'}>=>entity.kind==='region').map((entity,index)=><CadDrawingRegionSvg key={`array-region-${index}-${entity.id}`} entity={entity} screen={screen} zoom={view.zoom} preview locale={props.locale}/>)}
   {modal?.duplicating&&preview?.filter((entity):entity is Extract<CadDrawingEntity,{kind:'region'}>=>entity.kind==='region').map(entity=><CadDrawingRegionSvg key={`duplicate-region-${entity.id}`} entity={entity} screen={screen} zoom={view.zoom} preview locale={props.locale}/>)}
   {modal?.controlSelection&&preview?.filter((entity):entity is Extract<CadDrawingEntity,{kind:'region'}>=>entity.kind==='region'&&!!modal.controlRefs?.has(entity.id)).map(entity=><g key={`control-region-${entity.id}`} data-control-transform-preview-id={entity.id}><CadDrawingRegionSvg entity={entity} screen={screen} zoom={view.zoom} preview locale={props.locale}/></g>)}
   {boundaryPath&&<path data-testid="cad-drawing-boundary-preview" data-boundary-count={props.boundaryPreview?.length??0} d={boundaryPath} fill="#83bdd64d" fillRule="evenodd" stroke="#4e8fac" strokeWidth={1} pointerEvents="none"/>}
   {regionPath&&<g pointerEvents="none"><defs><pattern id={regionPatternId} width={8} height={8} patternUnits="userSpaceOnUse"><rect width={8} height={8} fill="#d7ebf4" fillOpacity={.42}/><path d="M-2,2 L2,-2 M0,8 L8,0 M6,10 L10,6" stroke="#4e8fac" strokeOpacity={.38} strokeWidth={.8}/></pattern></defs><path data-testid="cad-drawing-net-region-preview" data-region-ids={regionEntities.map(entity=>entity.id).join(',')} d={regionPath} fill={`url(#${regionPatternId})`} fillRule="evenodd" stroke="none" pointerEvents="none"/></g>}
   {placing&&pointer&&<g data-cad-block-preview pointerEvents="none" color="var(--cad-accent,#4f79a6)" transform={`translate(${screen(pointer).join(',')})`}>
    <CadBlockGlyph definition={placing.stamp.definition} turns={placing.stamp.turns} zoom={placing.stamp.scale*view.zoom/1000} ports/>
   </g>}
   <g data-drawing-cursor data-cursor-world={(props.cursor??[0,0]).join(',')} transform={`translate(${screen(props.cursor??[0,0]).join(',')})`} pointerEvents="none" stroke="var(--cad-draft-anchor)" strokeWidth={1.3}><circle r={6} fill="var(--cad-draft-background)"/><path d="M-11,0 H11 M0,-11 V11"/></g>
   {modal&&<g data-transform-pivot data-pivot-mode={modal.pivotMode??'geometry'} data-pivot-world={modal.pivot.join(',')} transform={`translate(${screen(modal.pivot).join(',')})`} pointerEvents="none" stroke="var(--cad-draft-guide)" strokeWidth={1.3}><circle r={4} fill="var(--cad-draft-background)"/><path d="M-7,0 H7 M0,-7 V7"/></g>}
   {box?.start&&box.end&&<rect data-testid="cad-drawing-selection-box" data-selection-mode={box.implied?(boxCrossing?"crossing":"window"):undefined}
    x={Math.min(screen(box.start)[0],screen(box.end)[0])} y={Math.min(screen(box.start)[1],screen(box.end)[1])}
    width={Math.abs(screen(box.end)[0]-screen(box.start)[0])} height={Math.abs(screen(box.end)[1]-screen(box.start)[1])}
    fill={boxCrossing?'var(--cad-draft-crossing)':'var(--cad-draft-window)'} fillOpacity={.12} stroke={boxCrossing?'var(--cad-draft-crossing)':'var(--cad-draft-window)'} strokeDasharray={!box.implied||boxCrossing?'4 3':undefined} pointerEvents="none"/>}
   {(props.referencePaths??[]).map((path,i)=><path key={`reference-${i}`} d={pathData(path)} fill="none" stroke="var(--cad-draft-muted)" strokeOpacity={.65} strokeWidth={1} strokeDasharray="4 3"/>)}
   {paintEntities.filter(entity=>entity.kind!=='region').map(entity=>{
    const shown=modal?.duplicating||modal?.extruding||modal?.controlSelection?entity:previewIndex.get(entity.id)??entity;
    const hovered=canObjectPick&&preselectedId===entity.id,selected=selectedIdSet.has(entity.id);
    const color=selected?ink.selected:hovered?ink.preview:layerInk.get(entity.layerId)??ink.entity;
    const width=hovered?3:selected?2.3:1.5;
    const mark={'data-entity-id':entity.id,'data-preselected':hovered||undefined,
      'data-draft-locked':layerIndex.get(entity.layerId)?.locked&&!hovered&&!selected||undefined};
    if(shown.kind==='spline')return <CadDrawingSplineSvg key={entity.id} {...mark} entity={shown} screen={screen} zoom={view.zoom} color={color} strokeWidth={width} locale={props.locale}/>;
    if(shown.kind==='ellipse')return <CadDrawingEllipseSvg key={entity.id} {...mark} entity={shown} screen={screen} zoom={view.zoom} color={color} strokeWidth={width} locale={props.locale}/>;
    if(shown.kind==='point')return <g key={entity.id} {...mark} data-entity-kind="point">{pointMark(shown.position,color)}</g>;
    if(shown.kind==='text')return <g key={entity.id} {...mark} data-entity-kind="text"><CadDrawingTextSvg entity={shown} screen={screen} zoom={view.zoom} color={color}/></g>;
    const d=shown===entity?viewportWirePaths.get(entity.id):pathData(cadDrawingEntityPath(shown));
    return <path key={entity.id} {...mark} d={d} fill="none" stroke={color} {...strokeAttributes(shown,width)}/>;
   })}
   {inspectedPath&&inspection&&<path data-testid="cad-drawing-inspected-edge" data-inspected-entity-id={inspection.entityId} data-inspected-edge-index={inspection.edgeIndex} d={pathData(inspectedPath)} fill="none" stroke={ink.preview} strokeWidth={4} pointerEvents="none"/>}
   {(props.previewEntities??[]).filter(entity=>entity.kind!=='region').map(entity=>entity.kind==='spline'?<CadDrawingSplineSvg key={`spline-operation-${entity.id}`} data-operation-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='ellipse'?<CadDrawingEllipseSvg key={`operation-${entity.id}`} data-operation-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='point'?<g key={`operation-point-${entity.id}`} data-operation-preview-id={entity.id}>{pointMark(entity.position,ink.preview)}</g>:entity.kind==='text'?<g key={`operation-${entity.id}`} data-operation-preview-id={entity.id}><CadDrawingTextSvg entity={entity} screen={screen} zoom={view.zoom} color={ink.preview}/></g>:<path key={`operation-${entity.id}`} data-operation-preview-id={entity.id} d={pathData(cadDrawingEntityPath(entity))} fill="none" stroke={ink.preview} {...strokeAttributes(entity,2)} strokeDasharray="6 3" pointerEvents="none"/>)}
   {props.subdividePreview&&<g data-testid="cad-drawing-subdivide-preview" data-subdivide-preview-id={props.subdividePreview.id} data-preview-vertex-count={subdivisionPoints.length} pointerEvents="none" aria-label={zh?'细分预览顶点':'Subdivision preview vertices'}><path d={pathData(cadDrawingEntityPath(props.subdividePreview))} fill="none" stroke={ink.preview} {...strokeAttributes(props.subdividePreview,2)} strokeDasharray="6 3"/><path data-subdivide-preview-handles d={subdivisionMarks} fill="none" stroke={ink.preview} strokeWidth={1.5}/></g>}
   {props.extendPreview&&<path data-testid="cad-drawing-extend-preview" data-extend-preview-id={props.extendPreview.id} d={pathData(cadDrawingEntityPath(props.extendPreview))} fill="none" stroke={ink.preview} {...strokeAttributes(props.extendPreview,2)} strokeDasharray="6 3" pointerEvents="none"/>}
   {props.chamferPreview&&<path data-testid="cad-drawing-chamfer-preview" data-chamfer-preview-id={props.chamferPreview.id} d={pathData(cadDrawingEntityPath(props.chamferPreview))} fill="none" stroke={ink.preview} {...strokeAttributes(props.chamferPreview,2)} strokeDasharray="6 3" pointerEvents="none"/>}
   {props.filletPreview&&<path data-testid="cad-drawing-fillet-preview" data-fillet-preview-id={props.filletPreview.id} d={pathData(cadDrawingEntityPath(props.filletPreview))} fill="none" stroke={ink.preview} {...strokeAttributes(props.filletPreview,2)} strokeDasharray="6 3" pointerEvents="none"/>}
   {!!props.arrayPreview?.length&&<g data-testid="cad-drawing-array-preview" data-preview-count={props.arrayPreview.length} pointerEvents="none" aria-label={zh?`阵列预览：${props.arrayPreview.length}个图元`:`Array preview: ${props.arrayPreview.length} entities`}>
    {props.arrayPreview.filter(entity=>entity.kind!=='region').map((entity,index)=>entity.kind==='spline'?<CadDrawingSplineSvg key={`spline-array-${entity.id}`} data-array-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='ellipse'?<CadDrawingEllipseSvg key={`array-${index}-${entity.id}`} data-array-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='point'?<g key={`array-point-${entity.id}`} data-array-preview-id={entity.id}>{pointMark(entity.position,ink.preview)}</g>:entity.kind==='text'?<g key={`array-${index}-${entity.id}`} data-array-preview-id={entity.id}><CadDrawingTextSvg entity={entity} screen={screen} zoom={view.zoom} color={ink.preview}/></g>:<path key={`array-${index}-${entity.id}`} data-array-preview-id={entity.id} d={pathData(cadDrawingEntityPath(entity))} fill="none" stroke={ink.preview} {...strokeAttributes(entity,2)} strokeDasharray="6 3" pointerEvents="none"/>)}
    <text x={12} y={22} fill="var(--cad-draft-dimension-text)" stroke="none" fontSize={12} pointerEvents="none">{zh?`阵列预览：${props.arrayPreview.length}个图元`:`Array preview: ${props.arrayPreview.length} entities`}</text>
   </g>}
   {modal?.controlSelection&&preview&&<g data-testid="cad-drawing-control-transform-preview" data-control-transform-mode={modal.mode} data-preview-count={preview.length} pointerEvents="none">{preview.filter(entity=>entity.kind!=='region'&&modal.controlRefs?.has(entity.id)).map(entity=>entity.kind==='spline'?<CadDrawingSplineSvg key={`spline-control-transform-${entity.id}`} data-control-transform-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='ellipse'?<CadDrawingEllipseSvg key={`control-transform-${entity.id}`} data-control-transform-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='point'?<g key={`control-transform-point-${entity.id}`} data-control-transform-preview-id={entity.id}>{pointMark(entity.position,ink.preview)}</g>:<path key={`control-transform-${entity.id}`} data-control-transform-preview-id={entity.id} d={pathData(cadDrawingEntityPath(entity))} fill="none" stroke={ink.preview} {...strokeAttributes(entity,2)} strokeDasharray="5 3"/>)}</g>}
   {modal?.duplicating&&preview?.filter(entity=>entity.kind!=='region').map(entity=>entity.kind==='spline'?<CadDrawingSplineSvg key={`spline-duplicate-${entity.id}`} data-duplicate-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='ellipse'?<CadDrawingEllipseSvg key={`duplicate-${entity.id}`} data-duplicate-preview-id={entity.id} entity={entity} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:entity.kind==='point'?<g key={`duplicate-point-${entity.id}`} data-duplicate-preview-id={entity.id}>{pointMark(entity.position,ink.preview)}</g>:entity.kind==='text'?<g key={`duplicate-${entity.id}`} data-duplicate-preview-id={entity.id}><CadDrawingTextSvg entity={entity} screen={screen} zoom={view.zoom} color={ink.preview}/></g>:<path key={`duplicate-${entity.id}`} data-duplicate-preview-id={entity.id} d={pathData(cadDrawingEntityPath(entity))} fill="none" stroke={ink.preview} {...strokeAttributes(entity,2)} strokeDasharray="5 3" pointerEvents="none"/>)}
   {modal?.extruding&&preview?.map(entity=><path key={`extrude-${entity.id}`} data-extrude-preview-id={entity.id} data-testid="cad-drawing-extrude-preview" d={pathData(cadDrawingEntityPath(entity))} fill="none" stroke={ink.preview} {...strokeAttributes(entity,2)} strokeDasharray="5 3" pointerEvents="none"/>)}
   {props.tool==='vertex'&&props.bezierHandles&&canonicalSelection&&canonicalSelection.editEntityIds.flatMap(id=>{const entity=previewIndex.get(id)??visibleIndex.get(id),nodes=bezierNodeLayouts.get(id);if(entity?.kind!=='spline'||!nodes)return [];const controls=cadDrawingSplineControlPoints(entity);return nodes.flatMap(node=>[node.left,node.right].flatMap(handle=>handle===undefined?[]:[<line key={`bezier-link-${id}-${handle}`} data-bezier-handle-link={`${id}:${handle}`} x1={screen(controls[node.anchor]!)[0]} y1={screen(controls[node.anchor]!)[1]} x2={screen(controls[handle]!)[0]} y2={screen(controls[handle]!)[1]} stroke="#8996a3" strokeWidth={1} pointerEvents="none"/>]));})}
   {props.tool==='vertex'&&!props.readOnly&&canonicalSelection&&canonicalSelection.editEntityIds.flatMap(id=>{const entity=visibleIndex.get(id);return entity?cadDrawingCanvasControlPoints(entity):[];}).filter(({ref})=>{const nodes=bezierNodeLayouts.get(ref.entityId);return ref.kind!=='vertex'||nodes?.[0]?.duplicateAnchor!==ref.index;}).map(({ref,point})=>{const nodes=bezierNodeLayouts.get(ref.entityId),bezierRole=nodes&&ref.kind==='vertex'?cadDrawingBezierNodeForControl(nodes,ref.index):null,seamAlias=ref.kind==='vertex'&&bezierRole?.anchor===ref.index?bezierRole.duplicateAnchor:undefined,aliasKey=seamAlias===undefined?undefined:controlKey({entityId:ref.entityId,kind:'vertex',index:seamAlias});const influenceWeight=proportionalWeights.get(controlKey(ref)),selected=selectedControlKeys.has(controlKey(ref))||aliasKey!==undefined&&selectedControlKeys.has(aliasKey),active=selected&&(controlKey(canonicalSelection.controls[canonicalSelection.controls.length-1]!)===controlKey(ref)||aliasKey!==undefined&&controlKey(canonicalSelection.controls[canonicalSelection.controls.length-1]!)===aliasKey),candidate=modal?.controlSelection?previewIndex.get(ref.entityId):modal?.vertexIndices&&ref.kind==='vertex'&&ref.entityId===vertexEntity?.id?preview?.[0]:null,p=candidate?.kind==='spline'&&ref.kind==='vertex'?splinePreviewControlPoints.get(candidate.id)![ref.index]!:candidate?.kind==='region'&&ref.kind==='vertex'?regionPreviewControlPoints.get(candidate.id)![ref.index]!:candidate?.kind==='ellipse'&&ref.kind==='arc-endpoint'?cadDrawingEllipsePoint(candidate,ref.endpoint==='start'?0:1):candidate?.kind==='arc'&&ref.kind==='arc-endpoint'?cadDrawingArcPoint(candidate,ref.endpoint==='start'?0:1):candidate?.kind==='point'?candidate.position:candidate?.kind==='line'?(ref.kind==='vertex'&&ref.index===0?candidate.start:candidate.end):isVertexPath(candidate)&&ref.kind==='vertex'?candidate.points[ref.index]!:point,position=screen(p);const isHandle=!!bezierRole&&ref.kind==='vertex'&&ref.index!==bezierRole.anchor;return <rect key={controlKey(ref)} rx={isHandle?4:0} data-bezier-role={bezierRole?(isHandle?(ref.kind==='vertex'&&ref.index===bezierRole.left?'left-handle':'right-handle'):'node'):undefined} data-bezier-node-index={bezierRole?.index} data-vertex-entity-id={ref.entityId} data-vertex-index={ref.kind==='vertex'?ref.index:undefined} data-vertex-loop-id={ref.kind==='vertex'?ref.loopId:undefined} data-arc-endpoint={ref.kind==='arc-endpoint'?ref.endpoint:undefined} data-vertex-selected={selected?'true':'false'} data-control-active={active?'true':'false'} data-proportional-weight={influenceWeight} x={position[0]-4} y={position[1]-4} width={8} height={8} fill={active?'#ffffff':selected?'#e28b26':influenceWeight!==undefined&&influenceWeight>0?'#f5d6ad':'#ffffff'} stroke={active?'#d66b09':'#9b570d'} strokeWidth={active?2.5:1.5} pointerEvents="none"/>;})}
   {controlFailurePreview?.kind==='spline'?<CadDrawingSplineSvg data-testid="cad-drawing-control-f-preview" entity={controlFailurePreview} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:controlFailurePreview?.kind==='ellipse'?<CadDrawingEllipseSvg data-testid="cad-drawing-control-f-preview" entity={controlFailurePreview} screen={screen} zoom={view.zoom} color={ink.preview} strokeWidth={2} preview locale={props.locale}/>:controlFailurePreview?.kind==='point'?<g data-testid="cad-drawing-control-f-preview">{pointMark(controlFailurePreview.position,ink.preview)}</g>:controlFailurePreview?<path data-testid="cad-drawing-control-f-preview" d={pathData(cadDrawingEntityPath(controlFailurePreview))} fill="none" stroke={ink.preview} {...strokeAttributes(controlFailurePreview,2)} strokeDasharray="6 4" pointerEvents="none"/>:null}

   {props.dissolvePreview&&<g data-testid="cad-drawing-dissolve-preview" data-dissolve-preview-id={props.dissolvePreview.entity.id} data-preview-removed-count={props.dissolvePreview.removedPoints.length} pointerEvents="none" aria-label={zh?'消解预览顶点':'Dissolve preview vertices'}><path d={pathData(cadDrawingEntityPath(props.dissolvePreview.entity))} fill="none" stroke={ink.preview} {...strokeAttributes(props.dissolvePreview.entity,2)} strokeDasharray="6 3"/><path data-dissolve-retained-handles d={dissolveRetainedMarks} fill="none" stroke={ink.preview} strokeWidth={1.5}/><path data-dissolve-removed-handles d={dissolveRemovedMarks} fill="none" stroke="#b75b18" strokeWidth={1.8}/></g>}
   {!!props.pathEditPreview?.length&&<CadDrawingPathEditPreview entities={props.pathEditPreview} screen={screen} pathData={pathData} locale={props.locale}/>}
   {props.connectPreview&&<CadDrawingConnectPreview entity={props.connectPreview.entity} bridgeSegments={props.connectPreview.bridgeSegments} screen={screen} pathData={pathData} locale={props.locale}/>}
   <CadDrawingDimensionsSvg document={props.document} entityIndex={dimensionEntityIndex} screen={screen} zoom={view.zoom} locale={props.locale}/>
   {draftPreview}
   {modal?.proportional&&proportionalGuidePoint&&<circle data-testid="cad-drawing-proportional-radius" data-radius={modal.proportional.radius} data-connected-only={modal.proportional.connectedOnly} cx={screen(proportionalGuidePoint)[0]} cy={screen(proportionalGuidePoint)[1]} r={modal.proportional.radius*view.zoom} fill="none" stroke="#a36b16" strokeDasharray="4 4" pointerEvents="none"><title>{zh?'\u6d3b\u52a8\u63a7\u5236\u70b9\u534a\u5f84\u53c2\u8003\uff1b\u5b9e\u9645\u5f71\u54cd\u4ee5\u63a7\u5236\u70b9\u989c\u8272\u4e3a\u51c6':'Active-control radius reference; coloured controls show actual influence'}</title></circle>}
   {circle&&<CadDrawingCircleSelectOverlay ref={circleOverlay} center={circleSession.current?.center??circle.center} radius={circle.radius} scope={props.tool} originMarks={circleSession.current?.originMarks}/>}
   <CadDrawingAxisIndicator height={size.height}/>
  </svg>
  {canObjectPick&&objectChoice&&objectChoice.ids.every(id=>visibleIndex.has(id))&&<CadOverlapChooser label={zh?'选择重叠图元':'Choose overlapping object'}
   anchor={objectChoice.anchor} viewport={size} active={objectChoice.active}
   options={objectChoice.ids.map(id=>{
    const entity=visibleIndex.get(id)!;
    return {id,label:entity.name?.trim()||(zh?chinesePickKinds[entity.kind]:entity.kind),
     detail:[layerIndex.get(entity.layerId)?.name,entity.sourceRef?.handle??id].filter(Boolean).join(' · ')};
   })}
   onPreview={active=>setObjectChoice(current=>current&&current.active!==active?{...current,active}:current)}
   onPick={index=>{const id=objectChoice.ids[index];if(id)applyObjectChoice(id,false);closeObjectChoice();}}
   onClose={closeObjectChoice}/>}
  <div className="cad-draft-command-bar" data-command={activeCommand??undefined}>
   <span role={error?'alert':undefined} style={{flex:1,minWidth:0,overflow:'hidden',textOverflow:'ellipsis'}} title={displayedHint} aria-live={activeCommand?'polite':undefined}>{snapLimited&&<span data-testid="cad-drawing-snap-limit">{zh?' \u00b7 \u4ea4\u70b9\u8fc7\u5bc6\uff0c\u672c\u6b21\u4f7f\u7528\u7aef\u70b9\u7b49\u5438\u9644':'Dense intersections: endpoint and other snaps retained \u00b7 '}</span>}{displayedHint}{ellipseSnapNotice&&<span data-ellipse-snap-limit>{zh?' · 椭圆捕捉未完全解析':' · Ellipse snaps partially resolved'} ({ellipseSnapNotice})</span>}{snapKind?` · ${snapKind==='grid'?(zh?'网格':'Grid'):snapKind}`:''}{axis?` · ${axis.toUpperCase()}`:''}</span>
   {props.tool==='path'&&<div style={{display:'flex',gap:2,flexShrink:0}}><Button small minimal active={sketch.draft.mode==='line'} aria-label={zh?'直线模式':'Line mode'} title={zh?'直线 · L':'Line · L'} text="L" disabled={props.readOnly} onClick={()=>draftMode('line')}/><Button small minimal active={sketch.draft.mode==='arc'} aria-label={zh?'圆弧模式':'Arc mode'} title={zh?'圆弧 · A':'Arc · A'} text="A" disabled={props.readOnly} onClick={()=>draftMode('arc')}/><Button small minimal text={zh?'完成':'Finish'} aria-label={zh?'完成路径':'Finish path'} disabled={props.readOnly||!sketch.draft.bulges.length&&!text.trim()} onClick={()=>finishSketch()}/><Button small minimal text={zh?'闭合':'Close'} aria-label={zh?'闭合路径草稿':'Close sketch path'} disabled={props.readOnly||!sketch.draft.bulges.length&&!text.trim()} onClick={()=>finishSketch(true)}/></div>}
   {props.tool==='vertex'&&<CadDrawingProportionalControls document={props.document} locale={props.locale} enabled={proportional} settings={proportionalSettings} disabled={!!(props.readOnly||controlPending||vertexDeleteRequest||box||circle||draftPending||modal?.extruding||modal?.duplicating)} onChange={changeProportional} onToggleFocus={()=>root.current?.focus()}/>}
   {props.tool==='bezier'&&<>
    {props.onBezierInputChange&&<HTMLSelect minimal aria-label={zh?'贝塞尔输入方式':'Bezier input mode'} value={props.bezierInput??'controls'} disabled={props.readOnly} options={[{value:'pen',label:zh?'钢笔':'Pen'},{value:'controls',label:zh?'控制点':'Control points'}]} onChange={event=>props.onBezierInputChange?.(event.target.value as 'pen'|'controls')}/>}
    {!penMode&&<Button small minimal text={zh?'延续':'Continue'} aria-label={zh?'延续贝塞尔曲线':'Continue Bezier'} disabled={props.readOnly||!completeBezier||bezierHistory.present.extending} onClick={continueBezier}/>}
    {penMode&&<Button small minimal text={zh?'闭合':'Close'} aria-label={zh?'闭合贝塞尔草稿':'Close Bezier draft'} disabled={props.readOnly||penDraft.nodes.length<2||!!penPreview} onClick={()=>finishPenDraft()}/>}
    <Button small minimal text={zh?'完成':'Finish'} aria-label={zh?'完成贝塞尔曲线':'Finish Bezier'} disabled={props.readOnly||!pendingShape} onClick={()=>{if(enter())root.current?.focus();}}/>
   </>}
   {(props.showGrid!==false||props.snapGrid)&&<span className="cad-draft-grid-readout" aria-label={zh?'网格间距':'Grid spacing'} title={zh?'每小格的图纸尺寸':'Drawing length per minor grid cell'}>{zh?'网格':'Grid'} {cadDrawingFormatNumber(grid.step*(props.document.displayUnit==='mm'?1000:props.document.displayUnit==='cm'?100:1),props.locale)} {props.document.displayUnit??'m'}</span>}
   {props.tool==='rectangle'&&<HTMLSelect minimal aria-label={zh?'矩形构造方式':'Rectangle construction'} value={rectangleMode} disabled={props.readOnly||!!modal||!!box}
    options={[{value:'corners',label:zh?'两点对角':'Opposite corners'},{value:'center',label:zh?'中心与角点':'Centre and corner'},{value:'three-point',label:zh?'三点旋转矩形':'Three-point rotated'}]}
    onChange={event=>changeRectangleMode(event.target.value as CadDrawingRectangleMode)}/>}
   {props.tool==='circle'&&<HTMLSelect minimal aria-label={zh?'\u5706\u7684\u6784\u9020\u65b9\u5f0f':'Circle construction'}
    value={circleMode} disabled={props.readOnly||!!modal||!!box}
    options={[
     {value:'radius',label:zh?'\u5706\u5fc3\u4e0e\u534a\u5f84':'Centre and radius'},
     {value:'diameter',label:zh?'\u4e24\u70b9\u5b9a\u76f4\u5f84':'Two-point diameter'},
     {value:'three-point',label:zh?'\u4e09\u70b9\u5b9a\u5706':'Three-point circle'}
    ]} onChange={event=>changeCircleMode(event.target.value as CadDraftCircleMode)}/>}
   {props.tool==='polygon'&&<div style={{display:'flex',gap:4,alignItems:'center',flexShrink:0}}><span>{zh?'\u8fb9\u6570':'Sides'}</span><InputGroup small inputMode="numeric" aria-label={zh?'\u6b63\u591a\u8fb9\u5f62\u8fb9\u6570':'Polygon sides'} title={zh?'\u8fb9\u6570\uff083\u201310000\uff09':'Polygon sides (3\u201310000)'} value={polygonSides} intent={validPolygonSides?'none':'danger'} disabled={props.readOnly||!!modal||!!box} style={{width:62}} onChange={event=>changePolygon(event.target.value,polygonMode)}/><HTMLSelect minimal aria-label={zh?'\u6b63\u591a\u8fb9\u5f62\u6a21\u5f0f':'Polygon mode'} value={polygonMode} disabled={props.readOnly||!!modal||!!box} options={[{value:'inscribed',label:zh?'\u5185\u63a5':'Inscribed'},{value:'circumscribed',label:zh?'\u5916\u5207':'Circumscribed'}]} onChange={event=>changePolygon(polygonSides,event.target.value as 'inscribed'|'circumscribed')}/></div>}
   <CadDrawingCommandInput inputRef={input} composingInput={composingInput} value={text} readOnly={controlPending||!!penPreview}
    disabled={commandLine&&!modal?false:props.readOnly||(props.tool==='select'||props.tool==='vertex'||props.tool==='trim'||props.tool==='text')&&!modal}
    label={enteringCommand?(zh?'绘图命令':'Drawing command'):(zh?'坐标或变换值':'Coordinates or transform value')}
    commandName={commandLine?(activeCommand?cadDrawingCommandNames[activeCommand]:(zh?'命令':'Command')):undefined}
    placeholder={enteringCommand?(zh?'L、PL、SELECT 或 OSNAP':'L, PL, SELECT or OSNAP'):props.tool==='slot'&&points.length===2?(zh?'\u5b8c\u6574\u69fd\u5bbd\uff1a20mm':'Full slot width: 20mm'):modal?modal.mode==='translate'?'1 m':modal.mode==='rotate'?'90 deg':'2':'x, y / @dx, dy'}
    style={commandLine?undefined:{width:props.tool==='path'||props.tool==='polygon'?130:180,maxWidth:'32vw'}}
    onChange={value=>{
     if(penSession.current||controlFlight.current?.kind==='transform'||controlFlight.current?.kind==='vertex-edit'||controlFlight.current?.kind==='bezier-edit')return;
     setText(value);setCommandNotice('');
     setPendingShape(props.tool==='bezier'&&completeBezier&&!bezierHistory.present.extending&&!value.trim()?completeBezier:null);
     if(primitiveTool)setPrimitiveFuture([]);setError('');
    }} onKeyDown={event=>{
     const accepted=key(event);
     if(event.key==='Enter'&&accepted===true&&!activeCommand&&!typedCommand)root.current?.focus();
    }}/>
  </div>
 </div>;
}
