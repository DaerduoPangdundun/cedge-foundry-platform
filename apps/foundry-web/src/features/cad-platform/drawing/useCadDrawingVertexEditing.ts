import { useLayoutEffect, useMemo, useRef, useState, type RefObject, type SetStateAction } from "react";
import { cadDrawingBezierNodeForControl, cadDrawingBezierNodes, cadDrawingSplineClosureReplacement } from "./cadDrawingBezier";
import type { CadDrawingBezierHandleType } from "./cadDrawingBezierHandles";
import { cadDrawingCanvasPickControl, cadDrawingCanvasSelectControls } from "./cadDrawingCanvasControls";
import type { CadDrawingCanvasProps, CadDrawingCanvasVertexActions } from "./cadDrawingCanvasTypes";
import {
  cadDrawingAcknowledgeControlBezierEditCommit, cadDrawingControlBezierEditCandidateAsync,
  cadDrawingObserveControlBezierEditCandidate, cadDrawingPublishControlBezierEditCandidate,
  type CadDrawingBezierEdit, type CadDrawingControlBezierEditCandidate
} from "./cadDrawingControlBezierEditPublication";
import {
  cadDrawingAcknowledgeControlFCommit, cadDrawingControlFCandidateAsync, cadDrawingControlFPlan,
  cadDrawingObserveControlFCandidate, cadDrawingPublishControlFCandidate,
  type CadDrawingCommittedControlOwner, type CadDrawingControlFCandidate
} from "./cadDrawingControlFPublication";
import {
  cadDrawingAssertControlOwner, cadDrawingControlVertexRef, cadDrawingCreateControlSelection,
  type CadDrawingControlOwner, type CadDrawingControlRef, type CadDrawingControlSelection
} from "./cadDrawingControlSelection";
import type { CadDrawingControlTransformSpec } from "./cadDrawingControlTransform";
import {
  cadDrawingAcknowledgeControlTransformCommit, cadDrawingControlTransformCandidateAsync,
  cadDrawingObserveControlTransformCandidate, cadDrawingPublishControlTransformCandidate,
  type CadDrawingControlTransformCandidate
} from "./cadDrawingControlTransformPublication";
import {
  cadDrawingAcknowledgeControlVertexEditCommit, cadDrawingControlVertexEditCandidateAsync,
  cadDrawingObserveControlVertexEditCandidate, cadDrawingPublishControlVertexEditCandidate,
  type CadDrawingControlVertexEditCandidate, type CadDrawingControlVertexEditKind
} from "./cadDrawingControlVertexEditPublication";
import {
  cadValidateDrawingDocument, cadValidateDrawingEntity, type CadDrawingDocument, type CadDrawingEntity, type CadDrawingPoint
} from "./cadDrawingDocument";
import { cadDrawingPickEntityEdge } from "./cadDrawingEdgePick";
import { cadDrawingEllipseClosed } from "./cadDrawingEllipse";
import { cadDrawingEditableSelection } from "./cadDrawingSelection";
import type { cadDrawingVertexSelection } from "./cadDrawingVertexSelection";

type Point = CadDrawingPoint;
export type CircleRequestStamp = { token: object; sequence: number };

// Single-owner records are ephemeral compatibility projections, never stored.
type VertexRecord={entityId:string|null;indices:number[];edgeIndex?:number;edgeRevision?:number;edgeSignature?:string};
type VertexState=VertexRecord&{entry:string|null};
export type ControlRecord={editEntityIds:string[];controls:CadDrawingControlRef[];revision:number;edgeIndex?:number;edgeRevision?:number;edgeSignature?:string};
export type ControlState=ControlRecord&{entry:string|null;document:CadDrawingDocument};
type VertexPublication={record:ControlRecord;sourceEntry:string|null;signature:string|null;sourceDocument:CadDrawingDocument;annotationOnly?:boolean;awaitEntry?:boolean};
type ControlFlightBase={abort:AbortController;selection:CadDrawingControlSelection;committing:boolean;editGroupAccepted?:boolean;ackOwners:CadDrawingCommittedControlOwner[]};
type FControlFlight=ControlFlightBase&{kind:'f';candidate?:CadDrawingControlFCandidate};
type TransformControlFlight=ControlFlightBase&{kind:'transform';candidate?:CadDrawingControlTransformCandidate;focusOrigin:Element|null};
type VertexEditControlFlight=ControlFlightBase&{kind:'vertex-edit';candidate?:CadDrawingControlVertexEditCandidate;focusOrigin:Element|null};
type BezierEditControlFlight=ControlFlightBase&{kind:'bezier-edit';candidate?:CadDrawingControlBezierEditCandidate;focusOrigin:Element|null};
type ControlFlight=FControlFlight|TransformControlFlight|VertexEditControlFlight|BezierEditControlFlight;
type VertexDeleteRequest={selection:CadDrawingControlSelection;sourceDocumentKey:string;focus:ReturnType<NonNullable<CadDrawingCanvasVertexActions['captureFocusLease']>>};
export const controlKey=(ref:CadDrawingControlRef)=>JSON.stringify(ref);
export const sameControlIds=(a:readonly string[],b:readonly string[])=>JSON.stringify(a)===JSON.stringify(b);
const cloneControlRecord=(value:ControlRecord):ControlRecord=>({editEntityIds:[...value.editEntityIds],controls:value.controls.map(ref=>({...ref})),revision:value.revision,...(value.edgeIndex===undefined?{}:{edgeIndex:value.edgeIndex,edgeRevision:value.edgeRevision,edgeSignature:value.edgeSignature})});
const projectControlRecord=(value:ControlRecord):VertexRecord=>value.editEntityIds.length===1&&value.controls.every(ref=>ref.kind==='vertex'&&ref.loopId===undefined&&ref.entityId===value.editEntityIds[0])?{entityId:value.editEntityIds[0]!,indices:value.controls.map(ref=>(ref as Extract<CadDrawingControlRef,{kind:'vertex'}>).index),...(value.edgeIndex===undefined?{}:{edgeIndex:value.edgeIndex,edgeRevision:value.edgeRevision,edgeSignature:value.edgeSignature})}:{entityId:null,indices:[]};
export const isVertexPath=(entity:CadDrawingEntity|undefined|null):entity is Extract<CadDrawingEntity,{kind:'polyline'|'path'}>=>entity?.kind==='polyline'||entity?.kind==='path';
export const vertexSignature=(entity:CadDrawingEntity|undefined)=>entity?.kind==='spline'?JSON.stringify([entity.id,entity.kind,entity.frame,entity.degree,entity.knots,entity.controlPoints,entity.weights,entity.closed,entity.periodic]):entity?.kind==='ellipse'?JSON.stringify([entity.id,entity.kind,entity.frame,entity.center,entity.radius,entity.startAngle,entity.sweepAngle]):entity?.kind==='point'?JSON.stringify([entity.id,entity.kind,entity.position]):entity?.kind==='region'?JSON.stringify([entity.id,entity.kind,entity.frame,entity.loops,entity.hatchStyle]):entity?.kind==='line'?JSON.stringify([entity.id,entity.kind,entity.start,entity.end]):entity?.kind==='path'?JSON.stringify([entity.id,entity.kind,entity.points,entity.bulges,entity.closed,entity.constantWidth]):entity?.kind==='polyline'?JSON.stringify([entity.id,entity.kind,entity.points,entity.closed]):null;
const sameEdgeTopology=(a:CadDrawingEntity,b:CadDrawingEntity)=>a.kind===b.kind&&(a.kind==='line'||isVertexPath(a)&&isVertexPath(b)&&a.closed===b.closed&&a.points.length===b.points.length&&(a.kind!=='path'||b.kind==='path'&&a.bulges.length===b.bulges.length));

type VertexEditingOptions = {
  props: Pick<CadDrawingCanvasProps,
    "document" | "tool" | "selectedIds" | "readOnly" | "historyEntryId" | "historyContext" |
    "draftContextKey" | "navigationBlocked" | "bezierHandles" | "onExtrudeCommit" |
    "onSplitCommit" | "onSetClosedCommit" | "onControlTransformCommit" | "onControlBezierEditCommit" |
    "onControlVertexEditCommit" | "onControlFCommit" | "onChamferRequest" | "onFilletRequest" |
    "onDissolveRequest" | "onVertexActions">;
  zh: boolean;
  root: RefObject<HTMLDivElement>;
  input: RefObject<HTMLInputElement>;
  visibleIndex: ReadonlyMap<string, CadDrawingEntity>;
  selected: readonly CadDrawingEntity[];
  zoom: number;
  storedControlSelection: CadDrawingControlSelection | undefined;
  modal: boolean;
  box: boolean;
  circle: boolean;
  pointCount: number;
  hasPendingShape: boolean;
  draftInProgress: boolean;
  draftOwnerMatches: boolean;
  getDraftOwner: () => object;
  isCircleActive: () => boolean;
  beginCircle: (options?: { focus?: boolean }) => boolean;
  noteCircleControl: (state: ControlState, stamp: CircleRequestStamp) => void;
  clearGeometrySnap: () => void;
  cancelDrawingDraft: () => void;
  setError: (message: string) => void;
  setText: (text: string) => void;
};

export function useCadDrawingVertexEditing({
  props, zh, root, input, visibleIndex, selected, zoom, storedControlSelection, modal, box, circle,
  pointCount, hasPendingShape, draftInProgress, draftOwnerMatches, getDraftOwner, isCircleActive, beginCircle,
  noteCircleControl, clearGeometrySnap, cancelDrawingDraft, setError, setText
}: VertexEditingOptions) {
 const bezierNodeLayouts=useMemo(()=>{const selected=new Set(props.selectedIds);return new Map(props.bezierHandles&&props.tool==='vertex'?props.document.entities.filter(entity=>selected.has(entity.id)&&entity.kind==='spline').map(entity=>[entity.id,entity.kind==='spline'?cadDrawingBezierNodes(entity):null]):[]);},[props.bezierHandles,props.tool,props.document.entities,props.selectedIds]);
 const [handleMenu,setHandleMenu]=useState<CadDrawingControlSelection|null>(null);
 const draftPending=!!handleMenu||draftInProgress;
 const [controlState,setControlState]=useState<ControlState>({entry:props.historyEntryId??null,document:props.document,editEntityIds:[...props.selectedIds],controls:[],revision:0});
 const controlLifecycle=useRef({document:props.document,entry:props.historyEntryId??null,context:props.draftContextKey,tool:props.tool,readOnly:!!props.readOnly,historyKey:JSON.stringify(props.historyContext??null),generation:0});
 const controlTransformCommit=useRef<CadDrawingCanvasProps['onControlTransformCommit']>(undefined);
 const controlBezierEditCommit=useRef<CadDrawingCanvasProps['onControlBezierEditCommit']>(undefined);
 const controlVertexEditCommit=useRef<CadDrawingCanvasProps['onControlVertexEditCommit']>(undefined);
 const controlFlight=useRef<ControlFlight|null>(null),controlMounted=useRef(true),committedControls=useRef<CadDrawingControlSelection|null>(null),committedControlOwner=useRef<CadDrawingCommittedControlOwner|null>(null);
 const [controlPending,setControlPending]=useState(false),[controlFailurePreview,setControlFailurePreview]=useState<CadDrawingEntity|null>(null),[controlTick,setControlTick]=useState(0);
 const [vertexDeleteRequest,setVertexDeleteRequest]=useState<VertexDeleteRequest|null>(null),vertexDeleteRequestRef=useRef<VertexDeleteRequest|null>(null);
 const edgePickRevision=useRef(0);
 const vertexHistory=useRef(new Map<string,ControlRecord>()),nullVertexHistory=useRef(new WeakMap<CadDrawingDocument,ControlRecord>()),vertexPublication=useRef<VertexPublication|null>(null);

 const selectionEntity=props.selectedIds.length===1&&selected.length===1&&(selected[0]!.kind==='point'||selected[0]!.kind==='line'||isVertexPath(selected[0]))?selected[0]:null;
 const entry=props.historyEntryId??null,entityId=selectionEntity?.id??null,rawOwner=controlLifecycle.current;
 const controlTransition=rawOwner.document!==props.document||rawOwner.entry!==entry||rawOwner.context!==props.draftContextKey||rawOwner.tool!==props.tool||rawOwner.readOnly!==!!props.readOnly||rawOwner.historyKey!==JSON.stringify(props.historyContext??null);
 const controlGeneration=rawOwner.generation+(controlTransition?1:0);
 const controlOwner:CadDrawingControlOwner={document:props.document,historyEntryId:entry,contextKey:props.draftContextKey??'canvas',readOnly:!!props.readOnly,tool:'vertex',committedGeneration:controlGeneration};
 const retainedRecord=entry?vertexHistory.current.get(entry):nullVertexHistory.current.get(props.document),publication=vertexPublication.current;
 const knownHistoryTarget=!!publication&&entry!==publication.sourceEntry&&retainedRecord!==undefined;
 const publicationReady=!(publication?.annotationOnly||publication?.awaitEntry)||(entry!==null?entry!==publication.sourceEntry:props.document!==publication.sourceDocument);
 const publicationEntityId=publication?.record.editEntityIds.length===1?publication.record.editEntityIds[0]:null;
 const publicationMatches=!!publication&&publicationReady&&!knownHistoryTarget&&(publicationEntityId===null?entry!==publication.sourceEntry||props.document!==publication.sourceDocument&&entityId===null:publication.signature===vertexSignature(props.document.entities.find(entity=>entity.id===publicationEntityId)));
 const canonicalCandidate:ControlRecord=publicationMatches?publication!.record:publication&&entry===publication.sourceEntry?(retainedRecord??controlState):controlState.entry===entry&&sameControlIds(controlState.editEntityIds,props.selectedIds)?controlState:retainedRecord??{editEntityIds:[...props.selectedIds],controls:[],revision:controlState.revision};
 const controlIdsReady=sameControlIds(canonicalCandidate.editEntityIds,props.selectedIds),candidate=projectControlRecord(canonicalCandidate);
 const fAcknowledgementPending=!!controlFlight.current?.candidate&&(props.document!==controlFlight.current.selection.owner.document||entry!==controlFlight.current.selection.owner.historyEntryId);
 const canonicalView=useMemo(()=>{
  if(!fAcknowledgementPending&&controlIdsReady&&canonicalCandidate.editEntityIds.length&&!props.readOnly)try{return{selection:cadDrawingCreateControlSelection(controlOwner,canonicalCandidate.editEntityIds,canonicalCandidate.controls,canonicalCandidate.revision),error:''};}catch(error){return{selection:null,error:error instanceof Error?error.message:String(error)};}
  return{selection:null,error:''};
 },[props.document,entry,props.draftContextKey,props.readOnly,controlGeneration,canonicalCandidate,controlIdsReady,fAcknowledgementPending]);
 const canonicalSelection=canonicalView.selection,controlEligibilityError=canonicalView.error;
 const vertexEntity=props.tool==='vertex'&&canonicalCandidate.editEntityIds.length===1&&canonicalCandidate.editEntityIds[0]===selectionEntity?.id?selectionEntity:null;
 const historyPoints:Point[]=selectionEntity?.kind==='point'?[selectionEntity.position]:selectionEntity?.kind==='line'?[selectionEntity.start,selectionEntity.end]:isVertexPath(selectionEntity)?selectionEntity.points:[],vertexPoints:Point[]=vertexEntity?historyPoints:[];
 const vertexIndices=candidate.entityId===entityId?candidate.indices.filter(index=>Number.isInteger(index)&&index>=0&&index<historyPoints.length):[];
 const vertexOwnerReady=controlIdsReady&&(!publication||publicationMatches)&&(controlState.entry===entry||retainedRecord!==undefined||publicationMatches);
 const selectionSignature=useMemo(()=>vertexSignature(selectionEntity??undefined),[selectionEntity]);
 const explicitEdge=vertexOwnerReady&&candidate.entityId===entityId&&candidate.edgeSignature===selectionSignature&&Number.isInteger(candidate.edgeIndex)&&candidate.edgeIndex!>=0&&candidate.edgeIndex!<(selectionEntity?.kind==='line'?1:isVertexPath(selectionEntity)?selectionEntity.points.length-(selectionEntity.closed?0:1):0)?{entityId:entityId!,edgeIndex:candidate.edgeIndex!,revision:candidate.edgeRevision??0}:undefined;
 const explicitEdgeKey=explicitEdge?JSON.stringify(explicitEdge):'';
 const edgeFields=(value:VertexRecord)=>value.edgeIndex===undefined?{}:{edgeIndex:value.edgeIndex,edgeRevision:value.edgeRevision,edgeSignature:value.edgeSignature};
 function rememberControls(key:string|null,record:ControlRecord,document=props.document){const value=cloneControlRecord(record);if(!key){nullVertexHistory.current.set(document,value);return;}vertexHistory.current.set(key,value);if(vertexHistory.current.size>102)vertexHistory.current.delete(vertexHistory.current.keys().next().value!);}
 function legacyRecord(value:VertexRecord):ControlRecord{if(value.entityId)return{editEntityIds:[value.entityId],controls:value.indices.map(index=>{const entity=visibleIndex.get(value.entityId!);return entity?.kind==='region'?cadDrawingControlVertexRef(entity,index):{entityId:value.entityId!,kind:'vertex' as const,index};}),revision:canonicalCandidate.revision+1,...edgeFields(value)};return{editEntityIds:[...props.selectedIds],controls:sameControlIds(canonicalCandidate.editEntityIds,props.selectedIds)&&props.selectedIds.length>1?canonicalCandidate.controls.map(ref=>({...ref})):[],revision:canonicalCandidate.revision+1};}
 function rememberVertex(key:string|null,value:VertexRecord){rememberControls(key,legacyRecord(value));}
 function setVertexSelection(value:VertexState){setControlState({...legacyRecord(value),entry:value.entry,document:props.document});}
 function setVertexIndices(value:SetStateAction<number[]>){const indices=typeof value==='function'?value(vertexIndices):value,next={entry,entityId,indices:[...new Set(indices)],...(vertexPublication.current?.annotationOnly?edgeFields(projectControlRecord(vertexPublication.current.record)):{})};setVertexSelection(next);if(!vertexPublication.current)rememberVertex(entry,next);}
 function changeVertexSelection(value:SetStateAction<number[]>){vertexPublication.current=null;setVertexIndices(value);}
 function stageVertexPublication(entity:CadDrawingEntity|null,indices:number[],annotationOnly=false,awaitEntry=false,preserveEdge=false){rememberControls(entry,canonicalCandidate);const edge=annotationOnly?edgeFields(candidate):preserveEdge&&explicitEdge&&entity&&selectionEntity&&sameEdgeTopology(selectionEntity,entity)?{...edgeFields(candidate),edgeSignature:vertexSignature(entity)!}:{};vertexPublication.current={sourceEntry:entry,sourceDocument:props.document,record:legacyRecord({entityId:entity?.id??null,indices:[...indices],...edge}),signature:vertexSignature(entity??undefined),annotationOnly,awaitEntry};}
 function observeControlFlight(flight:ControlFlight,owner:CadDrawingCommittedControlOwner){
  if(flight.kind==='transform'){if(!flight.candidate)throw Error('Missing transform candidate');flight.candidate=cadDrawingObserveControlTransformCandidate(flight.candidate,owner);}
  else if(flight.kind==='bezier-edit'){if(!flight.candidate)throw Error('Missing Bezier edit candidate');flight.candidate=cadDrawingObserveControlBezierEditCandidate(flight.candidate,owner);}
  else if(flight.kind==='vertex-edit'){if(!flight.candidate)throw Error('Missing vertex edit candidate');flight.candidate=cadDrawingObserveControlVertexEditCandidate(flight.candidate,owner);}
  else{if(!flight.candidate)throw Error('Missing endpoint candidate');flight.candidate=cadDrawingObserveControlFCandidate(flight.candidate,owner);}
 }
 function publishControlFlight(flight:ControlFlight,owner:CadDrawingCommittedControlOwner){
  if(flight.kind==='transform'){if(!flight.candidate)throw Error('Missing transform candidate');return cadDrawingPublishControlTransformCandidate(flight.candidate,owner);}
  if(flight.kind==='bezier-edit'){if(!flight.candidate)throw Error('Missing Bezier edit candidate');return cadDrawingPublishControlBezierEditCandidate(flight.candidate,owner);}
  if(flight.kind==='vertex-edit'){if(!flight.candidate)throw Error('Missing vertex edit candidate');return cadDrawingPublishControlVertexEditCandidate(flight.candidate,owner);}
  if(!flight.candidate)throw Error('Missing endpoint candidate');return cadDrawingPublishControlFCandidate(flight.candidate,owner);
 }
 function cancelControlFlight(discardTransform=false){const flight=controlFlight.current;if(flight){controlFlight.current=null;flight.abort.abort();if(discardTransform&&(flight.kind==='transform'||flight.kind==='vertex-edit'||flight.kind==='bezier-edit'))cancelDrawingDraft();}setControlPending(false);setControlFailurePreview(null);}
 useLayoutEffect(()=>{
  controlLifecycle.current={document:props.document,entry,context:props.draftContextKey,tool:props.tool,readOnly:!!props.readOnly,historyKey:JSON.stringify(props.historyContext??null),generation:controlGeneration};
  const actualOwner:CadDrawingCommittedControlOwner|null=props.historyContext?{...controlOwner,historyContext:props.historyContext}:null;committedControlOwner.current=actualOwner;controlTransformCommit.current=props.onControlTransformCommit;controlVertexEditCommit.current=props.onControlVertexEditCommit;controlBezierEditCommit.current=props.onControlBezierEditCommit;
  const flight=controlFlight.current;if(!flight&&storedControlSelection&&(controlTransition||!sameControlIds(storedControlSelection.editEntityIds,props.selectedIds)||storedControlSelection.revision!==controlState.revision))cancelDrawingDraft();if(controlTransition&&!flight)setControlFailurePreview(null);
  if(flight){if(!actualOwner||props.tool!=='vertex'||props.readOnly||controlOwner.contextKey!==flight.selection.owner.contextKey||(flight.kind==='transform'?!props.onControlTransformCommit:flight.kind==='vertex-edit'?!props.onControlVertexEditCommit:flight.kind==='bezier-edit'?!props.onControlBezierEditCommit:!props.onControlFCommit)){cancelControlFlight(true);return;}if(flight.committing){if(controlTransition&&actualOwner)flight.ackOwners.push(actualOwner);return;}const accepted=flight.candidate;
   if(accepted?.commitState==='accepted'){const target=sameControlIds(props.selectedIds,accepted.editEntityIdsAfter),source=sameControlIds(props.selectedIds,flight.selection.editEntityIds);if(!target&&!source||flight.editGroupAccepted&&!target){cancelControlFlight(true);setError('Edit participants changed outside the accepted result.');return;}if(target)flight.editGroupAccepted=true;}
   if(accepted&&accepted.commitState==='accepted'&&actualOwner){try{if(retainedRecord&&entry!==accepted.sourceSelection.owner.historyEntryId)throw Error('Known history navigation cancels pending control publication');observeControlFlight(flight,actualOwner);if(flight.candidate?.acknowledgement.documentAccepted&&flight.candidate.acknowledgement.targetEntryId!==null){const result=publishControlFlight(flight,actualOwner);rememberControls(entry,result);controlFlight.current=null;if(flight.kind==='vertex-edit'||flight.kind==='bezier-edit'){cancelDrawingDraft();const active=document.activeElement;if((flight.focusOrigin===input.current||flight.focusOrigin===root.current)&&(active===input.current||active===root.current))root.current?.focus();}setControlPending(false);setControlFailurePreview(null);setControlState({...cloneControlRecord(result),entry,document:props.document});return;}}catch(error){cancelControlFlight(true);setError(error instanceof Error?error.message:String(error));}}
   else if(controlTransition||!sameControlIds(flight.selection.editEntityIds,props.selectedIds))cancelControlFlight(true);if(controlFlight.current)return;
  }
  const pending=vertexPublication.current;if(pending&&publicationMatches){const record=cloneControlRecord(pending.record);if(record.editEntityIds.length===1)record.controls=record.controls.filter(ref=>{if(ref.kind!=='vertex'||ref.index<0)return false;const entity=visibleIndex.get(ref.entityId);if(entity?.kind==='region'){try{return ref.loopId===cadDrawingControlVertexRef(entity,ref.index).loopId;}catch{return false;}}return ref.index<historyPoints.length;});rememberControls(entry,record);vertexPublication.current=null;setControlState({...record,entry,document:props.document});return;}
  if(pending&&entry===pending.sourceEntry)return;if(pending)vertexPublication.current=null;
  if(controlState.entry!==entry){const target=retainedRecord;if(target&&!sameControlIds(target.editEntityIds,props.selectedIds))return;const next=target??{editEntityIds:[...props.selectedIds],controls:[],revision:controlState.revision+1};rememberControls(entry,next);setControlState({...cloneControlRecord(next),entry,document:props.document});return;}
  if(!sameControlIds(controlState.editEntityIds,props.selectedIds)){const next={editEntityIds:[...props.selectedIds],controls:[],revision:controlState.revision+1};rememberControls(entry,next);setControlState({...next,entry,document:props.document});return;}
  const byId=new Map(props.document.entities.map(entity=>[entity.id,entity])),controls=controlState.controls.filter(ref=>{const e=byId.get(ref.entityId);if(ref.kind==='vertex'&&e?.kind==='region'){try{return ref.loopId===cadDrawingControlVertexRef(e,ref.index).loopId;}catch{return false;}}return ref.kind==='arc-endpoint'?e?.kind==='arc'||e?.kind==='ellipse'&&!cadDrawingEllipseClosed(e):e?.kind==='spline'?ref.index<e.controlPoints.length:e?.kind==='point'?ref.index===0:e?.kind==='line'?ref.index<2:isVertexPath(e)?ref.index<e.points.length:false;});const next={...cloneControlRecord(controlState),controls};rememberControls(entry,next);if(controlTransition||JSON.stringify(controls)!==JSON.stringify(controlState.controls))setControlState({...next,entry,document:props.document});
 },[entry,props.document,props.tool,props.readOnly,props.draftContextKey,JSON.stringify(props.selectedIds),props.historyContext,props.onControlTransformCommit,props.onControlFCommit,props.onControlVertexEditCommit,props.onControlBezierEditCommit,controlState,publicationMatches,controlTick]);
 useLayoutEffect(()=>{committedControls.current=canonicalSelection;return()=>{committedControls.current=null;};});
 useLayoutEffect(()=>{if(!handleMenu)return;const owner=committedControlOwner.current;try{if(!owner||!props.bezierHandles||props.readOnly)throw Error();cadDrawingAssertControlOwner(handleMenu,owner,handleMenu.revision);if(JSON.stringify(committedControls.current?.controls)!==JSON.stringify(handleMenu.controls))throw Error();}catch{setHandleMenu(null);}},[handleMenu,props.document,props.historyContext,props.readOnly,props.navigationBlocked,props.bezierHandles,props.draftContextKey,controlState]);
 useLayoutEffect(()=>{controlMounted.current=true;return()=>{controlMounted.current=false;const flight=controlFlight.current;controlFlight.current=null;flight?.abort.abort();vertexDeleteRequestRef.current=null;committedControlOwner.current=null;committedControls.current=null;};},[]);
 let canExtrudeEndpoint=false;try{canExtrudeEndpoint=vertexOwnerReady&&!props.readOnly&&!!props.onExtrudeCommit&&props.tool==='vertex'&&!modal&&!box&&!circle&&!pointCount&&cadDrawingEditableSelection(props.document,props.selectedIds).length===1&&!!vertexEntity&&(vertexEntity.kind==='line'||isVertexPath(vertexEntity)&&!vertexEntity.closed)&&vertexIndices.length===1&&(vertexIndices[0]===0||vertexIndices[0]===vertexPoints.length-1);}catch{/* Eligibility failures are explained when the user invokes E. */}
 const pathIdle=props.tool==='vertex'&&vertexOwnerReady&&!props.readOnly&&!modal&&!box&&!circle&&!pointCount&&isVertexPath(vertexEntity);
 const canSplitPath=!!pathIdle&&!!props.onSplitCommit&&vertexIndices.length===1&&(isVertexPath(vertexEntity)&&vertexEntity.closed||vertexIndices[0]!>0&&vertexIndices[0]!<vertexPoints.length-1);
 const splineRef=canonicalSelection?.controls.length===1?canonicalSelection.controls[0]:null,splineEntity=splineRef?visibleIndex.get(splineRef.entityId):null;
 const splineIdle=!!(vertexOwnerReady&&!props.readOnly&&!props.navigationBlocked&&props.tool==='vertex'&&!handleMenu&&!modal&&!box&&!circle&&!pointCount&&props.onControlBezierEditCommit&&splineEntity?.kind==='spline');
 if(splineIdle&&props.bezierHandles&&splineEntity?.kind==='spline'&&!splineEntity.closed&&splineRef?.kind==='vertex'&&cadDrawingBezierNodes(splineEntity)&&(splineRef.index===0||splineRef.index===splineEntity.controlPoints.length-1))canExtrudeEndpoint=true;
 const canToggleClosed=!!pathIdle&&!!props.onSetClosedCommit||splineIdle;
 const operationIdle=!handleMenu&&!modal&&!box&&!circle&&!pointCount&&!hasPendingShape&&!draftPending&&!controlPending&&!vertexDeleteRequest;

 const displayControls=canonicalSelection!==null,canSelectVertices=displayControls&&operationIdle&&draftOwnerMatches&&vertexOwnerReady&&!props.readOnly&&props.tool==='vertex';
 const selectionPending=!!box||!!circle;
 function currentControlSelection(){const live=committedControls.current;if(!live||props.tool!=='vertex'||props.readOnly||controlFlight.current||isCircleActive())return null;try{cadDrawingAssertControlOwner(live,controlOwner,live.revision);return live;}catch{return null;}}
 function applyControlSelection(next:CadDrawingControlSelection,ticket?:CircleRequestStamp){vertexPublication.current=null;setControlFailurePreview(null);const record=cloneControlRecord(next);rememberControls(entry,record);const state:ControlState={...record,entry,document:props.document};if(ticket)noteCircleControl(state,ticket);setControlState(state);setError('');clearGeometrySnap();return state;}
 function selectVertices(operation:Parameters<typeof cadDrawingVertexSelection>[2]){const owner=currentControlSelection();if(!canSelectVertices||!owner)return false;try{applyControlSelection(cadDrawingCanvasSelectControls(owner,controlOwner,operation));return true;}catch(error){setError(error instanceof Error?error.message:String(error));return false;}}

 let canMakeSegment=false;if(operationIdle&&canonicalSelection&&props.tool==='vertex'&&props.historyContext&&props.onControlFCommit)try{cadDrawingControlFPlan(canonicalSelection,controlOwner,canonicalSelection.revision);canMakeSegment=props.historyContext.ready&&entry!==null&&props.historyContext.entryId===entry&&props.historyContext.retainedEntryIds.includes(entry);}catch{/* Invocation explains invalid endpoint selections. */}
 const canCloseEndpoints=canMakeSegment&&isVertexPath(vertexEntity)&&!vertexEntity.closed&&vertexIndices.length===2&&vertexIndices.includes(0)&&vertexIndices.includes(vertexPoints.length-1);
 function controlFError(error:unknown){const message=error instanceof Error?error.message:String(error);if(!zh)return message;if(/exactly two|two highlighted/iu.test(message))return '\u53ea\u9009\u62e9\u4e24\u4e2a\u5f00\u653e\u7aef\u70b9\u3002';if(/interior|endpoint required|closed paths/iu.test(message))return '\u8bf7\u9009\u62e9\u8f6e\u5ed3\u7aef\u70b9\u3002';return message;}
 async function makeSegment(){
  const selected=currentControlSelection(),actual=committedControlOwner.current;
  if(!props.historyContext||!props.onControlFCommit||!actual){setError(zh?'\u56fe\u7eb8\u5c1a\u672a\u51c6\u5907\u597d\uff0c\u8bf7\u7a0d\u540e\u518d\u8fde\u63a5\u7aef\u70b9\u3002':'Wait for the drawing to be ready before connecting endpoints.');return;}
  if(!selected||!operationIdle){setError(controlEligibilityError||'Select exactly two editable open endpoints.');return;}
  try{cadDrawingControlFPlan(selected,actual,selected.revision);}catch(error){setError(controlFError(error));return;}
  const flight:FControlFlight={kind:'f',abort:new AbortController(),selection:cadDrawingCreateControlSelection(selected.owner,selected.editEntityIds,selected.controls,selected.revision),committing:false,ackOwners:[]};
  try{controlFlight.current=flight;setControlPending(true);setControlFailurePreview(null);setError('');
   const prepared=await cadDrawingControlFCandidateAsync(flight.selection,actual,selected.revision,{signal:flight.abort.signal});if(!controlMounted.current||controlFlight.current!==flight||flight.abort.signal.aborted)return;
   const live=committedControls.current,owner=committedControlOwner.current;if(!live||!owner||live.revision!==selected.revision||JSON.stringify(live.controls)!==JSON.stringify(selected.controls))throw Error('F control selection changed while preparing.');cadDrawingAssertControlOwner(flight.selection,owner,selected.revision);
   flight.candidate=prepared;flight.committing=true;rememberControls(entry,canonicalCandidate);const accepted=props.onControlFCommit(flight.selection,prepared);flight.committing=false;
   if(!accepted){cancelControlFlight();setControlFailurePreview(prepared.document.entities.find(entity=>entity.id===prepared.coreResult.result.entityId)??null);setError(zh?'\u672a\u80fd\u8fde\u63a5\uff0c\u5df2\u4fdd\u7559\u9009\u62e9\uff0c\u53ef\u6309 F \u91cd\u8bd5\u3002':'Could not connect. Selection retained; press F to retry.');return;}
   if(!controlMounted.current||controlFlight.current!==flight||flight.abort.signal.aborted)return;flight.candidate=cadDrawingAcknowledgeControlFCommit(prepared,true);for(const owner of flight.ackOwners)flight.candidate=cadDrawingObserveControlFCandidate(flight.candidate,owner);flight.ackOwners=[];setControlFailurePreview(prepared.document.entities.find(entity=>entity.id===prepared.coreResult.result.entityId)??null);setControlTick(value=>value+1);
  }catch(error){if(controlFlight.current===flight){const live=committedControls.current,retain=flight.candidate&&live&&live.owner.document===flight.selection.owner.document&&live.owner.committedGeneration===flight.selection.owner.committedGeneration&&live.revision===flight.selection.revision;cancelControlFlight();if(retain)setControlFailurePreview(flight.candidate!.document.entities.find(entity=>entity.id===flight.candidate!.coreResult.result.entityId)??null);if(!(error instanceof DOMException&&error.name==='AbortError'))setError(controlFError(error));}}
 }

 function assertCurrentVertexEditSelection(selection:CadDrawingControlSelection,sourceKey?:string){
  const live=committedControls.current,owner=committedControlOwner.current;
  if(!live||!owner||props.tool!=='vertex'||props.readOnly||!controlVertexEditCommit.current)throw Error('Vertex editing ownership is no longer current.');
  cadDrawingAssertControlOwner(selection,owner,selection.revision);
  if(live.revision!==selection.revision||!sameControlIds(live.editEntityIds,selection.editEntityIds)||JSON.stringify(live.controls)!==JSON.stringify(selection.controls))throw Error('Selected controls changed during vertex editing.');
  if(sourceKey!==undefined&&JSON.stringify(cadValidateDrawingDocument(owner.document))!==sourceKey)throw Error('The source drawing changed during vertex editing.');
  return owner;
 }

 async function prepareVertexEdit(selection:CadDrawingControlSelection,kind:CadDrawingControlVertexEditKind,options:{allocateId:(kind:'entity'|'dimension',sourceId:string)=>string;delta?:Point},sourceKey?:string){
  if(controlFlight.current)return;
  let flight:VertexEditControlFlight|undefined;
  try{
   const owner=assertCurrentVertexEditSelection(selection,sourceKey);
   flight={kind:'vertex-edit',abort:new AbortController(),selection:cadDrawingCreateControlSelection(selection.owner,selection.editEntityIds,selection.controls,selection.revision),committing:false,ackOwners:[],focusOrigin:document.activeElement};
   controlFlight.current=flight;setControlPending(true);setControlFailurePreview(null);setError('');
   const prepared=await cadDrawingControlVertexEditCandidateAsync(flight.selection,owner,selection.revision,kind,options,{signal:flight.abort.signal});
   if(!controlMounted.current||controlFlight.current!==flight||flight.abort.signal.aborted)return;
   assertCurrentVertexEditSelection(flight.selection,sourceKey);
   const commit=controlVertexEditCommit.current;if(!commit)throw Error('Vertex editing is unavailable.');
   flight.candidate=prepared;flight.committing=true;
   rememberControls(flight.selection.owner.historyEntryId,flight.selection,flight.selection.owner.document);
   const accepted=commit(flight.selection,prepared);flight.committing=false;
   if(!accepted){cancelControlFlight();setError(zh?'\u9876\u70b9\u7f16\u8f91\u672a\u88ab\u63a5\u53d7\uff0c\u9009\u62e9\u548c\u8349\u7a3f\u5df2\u4fdd\u7559\u3002':'Vertex edit was not accepted. Selection and draft retained.');return;}
   if(!controlMounted.current||controlFlight.current!==flight||flight.abort.signal.aborted)return;
   flight.candidate=cadDrawingAcknowledgeControlVertexEditCommit(prepared,true);
   for(const actual of flight.ackOwners)observeControlFlight(flight,actual);
   flight.ackOwners=[];setControlTick(value=>value+1);
  }catch(error){
   if(!flight||controlFlight.current===flight){if(flight)cancelControlFlight();if(!(error instanceof DOMException&&error.name==='AbortError'))setError(error instanceof Error?error.message:String(error));}
  }
 }

 function assertCurrentBezierEditSelection(selection: CadDrawingControlSelection, sourceKey?: string) {
    const live = committedControls.current, owner = committedControlOwner.current;
    if (!live || !owner || props.tool !== 'vertex' || props.readOnly || !controlBezierEditCommit.current)
        throw Error('Vertex editing ownership is no longer current.');
    cadDrawingAssertControlOwner(selection, owner, selection.revision);
    if (live.revision !== selection.revision || !sameControlIds(live.editEntityIds, selection.editEntityIds) || JSON.stringify(live.controls) !== JSON.stringify(selection.controls))
        throw Error('Selected controls changed during vertex editing.');
    if (sourceKey !== undefined && JSON.stringify(cadValidateDrawingDocument(owner.document)) !== sourceKey)
        throw Error('The source drawing changed during vertex editing.');
    return owner;
}

 async function prepareBezierEdit(selection: CadDrawingControlSelection, operation: CadDrawingBezierEdit, sourceKey?: string) {
    if (controlFlight.current)
        return;
    let flight: BezierEditControlFlight | undefined;
    try {
        const owner = assertCurrentBezierEditSelection(selection, sourceKey);
        flight = { kind: 'bezier-edit', abort: new AbortController(), selection: cadDrawingCreateControlSelection(selection.owner, selection.editEntityIds, selection.controls, selection.revision), committing: false, ackOwners: [], focusOrigin: document.activeElement };
        controlFlight.current = flight;
        setControlPending(true);
        setControlFailurePreview(null);
        setError('');
        const prepared = await cadDrawingControlBezierEditCandidateAsync(flight.selection, owner, selection.revision, operation, { signal: flight.abort.signal });
        if (!controlMounted.current || controlFlight.current !== flight || flight.abort.signal.aborted)
            return;
        assertCurrentBezierEditSelection(flight.selection, sourceKey);
        const commit = controlBezierEditCommit.current;
        if (!commit)
            throw Error('Vertex editing is unavailable.');
        flight.candidate = prepared;
        flight.committing = true;
        rememberControls(flight.selection.owner.historyEntryId, flight.selection, flight.selection.owner.document);
        const accepted = commit(flight.selection, prepared);
        flight.committing = false;
        if (!accepted) {
            cancelControlFlight();
            setError(zh ? '\u9876\u70b9\u7f16\u8f91\u672a\u88ab\u63a5\u53d7\uff0c\u9009\u62e9\u548c\u8349\u7a3f\u5df2\u4fdd\u7559\u3002' : 'Vertex edit was not accepted. Selection and draft retained.');
            return;
        }
        if (!controlMounted.current || controlFlight.current !== flight || flight.abort.signal.aborted)
            return;
        flight.candidate = cadDrawingAcknowledgeControlBezierEditCommit(prepared, true);
        for (const actual of flight.ackOwners)
            observeControlFlight(flight, actual);
        flight.ackOwners = [];
        setControlTick(value => value + 1);
    }
    catch (error) {
        if (!flight || controlFlight.current === flight) {
            if (flight)
                cancelControlFlight();
            if (!(error instanceof DOMException && error.name === 'AbortError'))
                setError(error instanceof Error ? error.message : String(error));
        }
    }
}

 function requestVertexDelete(){
  if(!operationIdle||props.readOnly||props.tool!=='vertex')return;
  try{
   const selection=currentControlSelection();
   if(!selection?.controls.length)throw Error(zh?'\u8bf7\u5148\u9009\u62e9\u8981\u5220\u9664\u7684\u9876\u70b9\u3002':'Select vertices to delete first.');
   const owner=assertCurrentVertexEditSelection(selection);
   if(!owner.historyContext.ready)throw Error('Wait for the drawing history to be ready.');
   if(selection.controls.some(ref=>visibleIndex.get(ref.entityId)?.kind==='region'))throw Error('Deleting region loop vertices is not supported.');
   const target=root.current,generation=selection.owner.committedGeneration;
   const focus=target?{target,isCurrent:()=>controlMounted.current&&root.current===target&&target.isConnected&&committedControlOwner.current?.committedGeneration===generation}:null;
   const request={selection,sourceDocumentKey:JSON.stringify(cadValidateDrawingDocument(owner.document)),focus};
   vertexDeleteRequestRef.current=request;setVertexDeleteRequest(request);setError('');
  }catch(error){setError(error instanceof Error?error.message:String(error));}
 }

 function closeVertexDelete(request:VertexDeleteRequest,confirm=false){
  if(vertexDeleteRequestRef.current!==request)return;
  vertexDeleteRequestRef.current=null;setVertexDeleteRequest(null);
  try{
   assertCurrentVertexEditSelection(request.selection,request.sourceDocumentKey);
   if(request.focus?.isCurrent())request.focus.target.focus();
   if(confirm)void prepareVertexEdit(request.selection,'delete-vertices',{allocateId:kind=>`${kind}-${crypto.randomUUID()}`},request.sourceDocumentKey);
  }catch(error){if(confirm)setError(error instanceof Error?error.message:String(error));}
 }

 useLayoutEffect(()=>{
  const request=vertexDeleteRequestRef.current;if(!request)return;
  try{assertCurrentVertexEditSelection(request.selection,request.sourceDocumentKey);}
  catch{vertexDeleteRequestRef.current=null;setVertexDeleteRequest(null);}
 },[vertexDeleteRequest,props.document,entry,props.tool,props.readOnly,props.draftContextKey,props.historyContext,canonicalSelection?.revision,JSON.stringify(canonicalSelection?.controls)]);

 const canChamferVertex=isVertexPath(vertexEntity)&&!!pathIdle&&operationIdle&&!!props.onChamferRequest&&vertexIndices.length>0&&vertexIndices.every(index=>isVertexPath(vertexEntity)&&vertexEntity.closed||index>0&&index<vertexPoints.length-1);
 const canFilletVertex=isVertexPath(vertexEntity)&&!!pathIdle&&operationIdle&&!!props.onFilletRequest&&vertexIndices.length>0&&vertexIndices.every(index=>isVertexPath(vertexEntity)&&vertexEntity.closed||index>0&&index<vertexPoints.length-1);
 const selectedControlKeys=new Set(canonicalSelection?.controls.map(controlKey)??[]);
 const vertexStatusKey=props.tool==='vertex'&&vertexOwnerReady&&vertexEntity?JSON.stringify([vertexEntity.id,vertexIndices]):'';
 const regionVertexSelection=useMemo(()=>{
  if(props.tool!=='vertex'||!vertexOwnerReady||canonicalSelection?.editEntityIds.length!==1)return undefined;
  const entity=visibleIndex.get(canonicalSelection.editEntityIds[0]!);
  if(entity?.kind!=='region')return undefined;
  return {entityId:entity.id,indices:canonicalSelection.controls.flatMap(ref=>ref.kind==='vertex'?[ref.index]:[])};
 },[props.tool,vertexOwnerReady,canonicalSelection,visibleIndex]);
 useLayoutEffect(()=>{
  let active=true;
  const actions:CadDrawingCanvasVertexActions={
   selectControl:ref=>{if(!active||!operationIdle||handleMenu||props.navigationBlocked||props.readOnly||props.tool!=='vertex')return false;const selection=currentControlSelection();if(!selection||!visibleIndex.has(ref.entityId))return false;try{applyControlSelection(cadDrawingCreateControlSelection(controlOwner,selection.editEntityIds,[ref],selection.revision+1));root.current?.focus();return true;}catch(error){setError(error instanceof Error?error.message:String(error));return false;}},
   beginCircleSelect:(options)=>active?beginCircle(options):false,
   captureFocusLease:()=>{const target=root.current,owner=getDraftOwner(),generation=controlLifecycle.current.generation;if(!active||!target)return null;return{target,isCurrent:()=>controlMounted.current&&root.current===target&&target.isConnected&&getDraftOwner()===owner&&controlLifecycle.current.generation===generation};},
   // Commands can query live pending state within the same event.
   isControlPending:()=>active&&(controlFlight.current!==null||isCircleActive()||vertexDeleteRequestRef.current!==null),
   makeSegment:()=>{if(active&&props.tool==='vertex'&&!props.readOnly)void makeSegment();},
   getControlSelection:()=>{const live=committedControls.current;if(!active||!live||props.tool!=='vertex'||props.readOnly)return null;try{cadDrawingAssertControlOwner(live,controlOwner,live.revision);return cadDrawingCreateControlSelection(live.owner,live.editEntityIds,live.controls,live.revision);}catch{return null;}},
   getEdgeSelection:()=>active&&vertexOwnerReady&&(props.tool==='select'||props.tool==='vertex')&&explicitEdge?{...explicitEdge}:null,
   getSelection:()=>active&&vertexOwnerReady&&(vertexEntity||explicitEdge)&&selectionEntity?{entityId:selectionEntity.id,indices:[...vertexIndices],canChamfer:canChamferVertex,canFillet:canFilletVertex}:null,
   commitReplacement:(replacement,indices,commit,options)=>{
   try{
    if(replacement.kind==='point'||replacement.kind==='spline'){
     const current=committedControls.current;
     if(!active||props.readOnly||props.tool!=='vertex'||!operationIdle||!vertexOwnerReady||!current||current.editEntityIds.length!==1||current.editEntityIds[0]!==replacement.id)throw Error('Point replacement requires its current idle vertex owner');
     const sources=cadDrawingAssertControlOwner(current,controlOwner,current.revision),source=sources[0];
     if(source?.kind!==replacement.kind||source.id!==replacement.id||source.layerId!==replacement.layerId||source.kind==='spline'&&replacement.kind==='spline'&&!cadDrawingSplineClosureReplacement(source,replacement)&&(source.controlPoints.length!==replacement.controlPoints.length||source.degree!==replacement.degree||JSON.stringify(source.knots)!==JSON.stringify(replacement.knots)||JSON.stringify(source.weights)!==JSON.stringify(replacement.weights)))throw Error('The complete point selection changed');
     if(JSON.stringify(indices)!==JSON.stringify(current.controls.map(ref=>ref.kind==='vertex'?ref.index:-1))||indices.some(index=>index<0||!Number.isSafeInteger(index)||index>=(replacement.kind==='point'?1:replacement.controlPoints.length))||!indices.length&&!options?.preserveEmptySelection)throw Error('Point control selection changed');
     cadValidateDrawingEntity(replacement);
     if(options?.annotationOnly&&vertexSignature(replacement)!==vertexSignature(source))throw Error('Annotation-only commits cannot replace point geometry');
     rememberControls(entry,canonicalCandidate);
     vertexPublication.current={sourceEntry:entry,sourceDocument:props.document,signature:vertexSignature(replacement),record:{editEntityIds:[replacement.id],controls:current.controls.map(ref=>({...ref})),revision:current.revision+1},annotationOnly:options?.annotationOnly,awaitEntry:true};
     if(!commit()){vertexPublication.current=null;return false;}
     setError('');return true;
    }
    if(replacement.kind==='region'){
     const current=committedControls.current;
     if(!active||props.readOnly||props.tool!=='vertex'||!operationIdle||!vertexOwnerReady||!current||current.editEntityIds.length!==1||current.editEntityIds[0]!==replacement.id)throw Error('Region replacement requires its current idle vertex owner');
     cadDrawingAssertControlOwner(current,controlOwner,current.revision);
     const chosen=cadDrawingEditableSelection(props.document,props.selectedIds),source=chosen[0];
     if(chosen.length!==1||source?.kind!=='region'||source.id!==replacement.id)throw Error('The complete region selection changed');
     if(!props.document.layers.some(layer=>layer.id===replacement.layerId&&layer.visible&&!layer.locked))throw Error('The region destination layer is not editable');
     if(source.loops.length!==replacement.loops.length||source.loops.some((loop,index)=>loop.id!==replacement.loops[index]!.id||loop.points.length!==replacement.loops[index]!.points.length))throw Error('Region property replacement must retain its loop identities and vertex counts');
     const expected=current.controls.map(ref=>ref.kind==='vertex'?ref.index:-1);
     if(JSON.stringify(expected)!==JSON.stringify(indices)||!indices.length&&!options?.preserveEmptySelection)throw Error('Region control selection changed');
     const controls=current.controls.map(ref=>{
      if(ref.kind!=='vertex')throw Error('Region vertices require persistent controls');
      const canonical=cadDrawingControlVertexRef(replacement,ref.index);
      if(canonical.loopId!==ref.loopId)throw Error('Region control loop identity changed');
      return canonical;
     });
     cadValidateDrawingEntity(replacement);
     if(options?.annotationOnly&&vertexSignature(replacement)!==vertexSignature(source))throw Error('Annotation-only commits cannot replace region geometry');
     rememberControls(entry,canonicalCandidate);
     vertexPublication.current={sourceEntry:entry,sourceDocument:props.document,signature:vertexSignature(replacement),record:{editEntityIds:[replacement.id],controls,revision:current.revision+1},annotationOnly:options?.annotationOnly,awaitEntry:true};
     if(!commit()){vertexPublication.current=null;return false;}
     setError('');return true;
    }
    const vertexEntity=props.tool==='vertex'&&canonicalCandidate.editEntityIds.length===1?selectionEntity:(options?.annotationOnly||options?.preserveEdge)&&explicitEdge?selectionEntity:null;
    const lineSubdivision=options?.allowLineSubdivision&&vertexEntity?.kind==='line'&&replacement.kind==='polyline'&&!replacement.closed&&replacement.points.length>2&&replacement.points[0]![0]===vertexEntity.start[0]&&replacement.points[0]![1]===vertexEntity.start[1]&&replacement.points.at(-1)![0]===vertexEntity.end[0]&&replacement.points.at(-1)![1]===vertexEntity.end[1];
    if(!active||props.readOnly||!operationIdle||!vertexOwnerReady||!vertexEntity||(vertexEntity.kind!=='line'&&!isVertexPath(vertexEntity))||(replacement.kind!=='line'&&!isVertexPath(replacement))||(replacement.kind!==vertexEntity.kind&&!lineSubdivision&&!(options?.allowPathUpgrade&&vertexEntity.kind==='polyline'&&replacement.kind==='path'))||replacement.id!==vertexEntity.id||replacement.layerId!==vertexEntity.layerId)throw Error('A replacement requires the current editable line or polyline of the same kind, or an explicitly allowed analytic path upgrade, in idle vertex mode.');
    const chosen=cadDrawingEditableSelection(props.document,props.selectedIds);if(chosen.length!==1||chosen[0]!.id!==vertexEntity.id)throw Error('The complete vertex selection is no longer editable.');
    const replacementPointCount=replacement.kind==='line'?2:replacement.points.length;
    const keepsEmpty=options?.preserveEmptySelection&&props.tool==='vertex'&&vertexIndices.length===0&&indices.length===0&&replacement.kind===vertexEntity.kind;
    if(!indices.length&&!keepsEmpty||new Set(indices).size!==indices.length||indices.some(index=>!Number.isInteger(index)||index<0||index>=replacementPointCount))throw Error('Replacement vertex selection is invalid.');
    if(options?.annotationOnly&&vertexSignature(replacement)!==vertexSignature(vertexEntity))throw Error('Annotation-only commits cannot replace vertex geometry.');
    stageVertexPublication(replacement,[...indices],options?.annotationOnly,true,options?.preserveEdge);
    if(!commit()){vertexPublication.current=null;return false;}
    setVertexIndices([...indices]);setError('');return true;
   }catch(error){vertexPublication.current=null;setError(error instanceof Error?error.message:String(error));return false;}
   }
  };
  props.onVertexActions?.(actions);
  return()=>{
   active=false;
   props.onVertexActions?.(null);
  };
 });
 function requestChamfer(){if(!operationIdle)return;if(!canChamferVertex){setError('Chamfer requires editable path corners in vertex mode. Select only interior vertices of an open path, or vertices of a closed contour.');return;}props.onChamferRequest?.();}
 function requestDissolve(){if(!operationIdle||props.readOnly)return;if(!isVertexPath(vertexEntity)||!vertexIndices.length){setError(zh?'请选择路径上的顶点。':'Select path vertices to dissolve.');return;}props.onDissolveRequest?.();}
 function requestFillet(){if(!operationIdle)return;if(!canFilletVertex){setError('Fillet requires editable path corners in vertex mode. Select only interior vertices of an open path, or vertices of a closed contour.');return;}props.onFilletRequest?.();}

 function assertCurrentControlTransform(selection:CadDrawingControlSelection){
  const live=committedControls.current,owner=committedControlOwner.current;
  if(!selection||!live||!owner||props.tool!=='vertex'||props.readOnly||!controlTransformCommit.current)throw Error('Vertex transform ownership is no longer current.');
  cadDrawingAssertControlOwner(selection,owner,selection.revision);
  if(live.revision!==selection.revision||!sameControlIds(live.editEntityIds,selection.editEntityIds)||JSON.stringify(live.controls)!==JSON.stringify(selection.controls))throw Error('Selected controls changed during the transform.');
  return owner;
 }

 async function prepareControlTransform(selected:CadDrawingControlSelection,spec:CadDrawingControlTransformSpec,owner:CadDrawingCommittedControlOwner){
  const flight:TransformControlFlight={kind:'transform',abort:new AbortController(),selection:cadDrawingCreateControlSelection(selected.owner,selected.editEntityIds,selected.controls,selected.revision),committing:false,ackOwners:[],focusOrigin:document.activeElement};
  controlFlight.current=flight;setControlPending(true);setError('');
  try{
   const prepared=await cadDrawingControlTransformCandidateAsync(flight.selection,owner,selected.revision,spec,{signal:flight.abort.signal});
   if(!controlMounted.current||controlFlight.current!==flight||flight.abort.signal.aborted)return;
   assertCurrentControlTransform(selected);const commit=controlTransformCommit.current;if(!commit)throw Error('Vertex transform is unavailable.');
   flight.candidate=prepared;flight.committing=true;rememberControls(flight.selection.owner.historyEntryId,flight.selection,flight.selection.owner.document);
   const accepted=commit(flight.selection,prepared);flight.committing=false;
   if(!accepted){cancelControlFlight();setError(zh?'\u53d8\u6362\u672a\u88ab\u63a5\u53d7\uff0c\u8f93\u5165\u548c\u9884\u89c8\u5df2\u4fdd\u7559\uff0c\u53ef\u91cd\u8bd5\u3002':'Transform was not accepted. Input and preview retained for retry.');return;}
   if(!controlMounted.current||controlFlight.current!==flight||flight.abort.signal.aborted)return;
   flight.candidate=cadDrawingAcknowledgeControlTransformCommit(prepared,true);
   for(const actual of flight.ackOwners)observeControlFlight(flight,actual);flight.ackOwners=[];
   const active=document.activeElement;if((flight.focusOrigin===input.current||flight.focusOrigin===root.current)&&(active===input.current||active===root.current))root.current?.focus();
   setControlTick(value=>value+1);
  }catch(error){if(controlFlight.current===flight){cancelControlFlight();if(!(error instanceof DOMException&&error.name==='AbortError'))setError(error instanceof Error?error.message:String(error));}}
 }

 function openHandleCommands() {
    if (!props.bezierHandles || !operationIdle || props.readOnly || props.navigationBlocked)
        return;
    try {
        const selection = currentControlSelection();
        if (!selection?.controls.length) throw Error('Select Bezier nodes or handles');
        for (const ref of selection.controls) {
            const entity = visibleIndex.get(ref.entityId);
            if (ref.kind !== 'vertex' || entity?.kind !== 'spline') throw Error('Select Bezier nodes or handles');
            const nodes = cadDrawingBezierNodes(entity);
            if (!nodes) throw Error('Select composite Bezier controls');
            cadDrawingBezierNodeForControl(nodes, ref.index);
        }
        assertCurrentBezierEditSelection(selection);
        setHandleMenu(selection);
    }
    catch (error) {
        setError(error instanceof Error ? error.message : String(error));
    }
}
 function applyHandleCommand(operation: 'align-opposite' | 'mirror-opposite') {
    const selection = handleMenu;
    if (!selection)
        return;
    setHandleMenu(null);
    void prepareBezierEdit(selection, { kind: operation });
}
 function applyHandleType(handleType: CadDrawingBezierHandleType) {
    const selection = handleMenu;
    if (!selection) return;
    setHandleMenu(null);
    void prepareBezierEdit(selection, {kind: 'set-handle-type', handleType});
 }
 const handleMenuTypes = new Set<CadDrawingBezierHandleType>();
 let handleMenuOpposite = false;
 if (handleMenu) {
    for (const ref of handleMenu.controls) {
        const entity = handleMenu.owner.document.entities.find(entity => entity.id === ref.entityId);
        if (ref.kind !== 'vertex' || entity?.kind !== 'spline') continue;
        const nodes = cadDrawingBezierNodes(entity);
        if (!nodes) continue;
        const node = cadDrawingBezierNodeForControl(nodes, ref.index), modes = entity.bezierHandles?.[node.index];
        if (ref.index === node.anchor || ref.index === node.duplicateAnchor) {
            if (node.left !== undefined) handleMenuTypes.add(modes?.left ?? 'free');
            if (node.right !== undefined) handleMenuTypes.add(modes?.right ?? 'free');
        } else {
            handleMenuTypes.add(ref.index === node.left ? modes?.left ?? 'free' : modes?.right ?? 'free');
            handleMenuOpposite = handleMenu.controls.length === 1 && node.left !== undefined && node.right !== undefined;
        }
    }
 }

 function pathOperation(kind:'split'|'toggle-closed'|'close-path'){
  if(kind==='toggle-closed'&&!props.readOnly&&operationIdle){const selected=currentControlSelection(),ref=selected?.controls.length===1?selected.controls[0]:null,entity=ref?visibleIndex.get(ref.entityId):null;if(selected&&entity?.kind==='spline'){void prepareBezierEdit(selected,{kind:'set-closed',closed:!entity.closed});return;}}
  if(controlFlight.current)return;if(kind==='close-path'){void makeSegment();return;}
  if(props.readOnly||modal||box||circle||pointCount)return;
  try{
   const complete=cadDrawingEditableSelection(props.document,props.selectedIds),entity=complete[0];
   if(props.tool!=='vertex'||complete.length!==1||!isVertexPath(entity))throw Error('Select one editable polyline in vertex mode.');
   if(!vertexOwnerReady)throw Error('Vertex selection is being restored. Try the action again.');
   if(kind==='split'){
    if(!props.onSplitCommit)throw Error('Split path is unavailable.');
    if(vertexIndices.length!==1)throw Error('Select exactly one vertex to split the path.');
    const index=vertexIndices[0]!;if(!entity.closed&&(index===0||index===entity.points.length-1))throw Error('Select an interior vertex to split an open path.');
    const nextIndices=entity.closed?[entity.points.length]:[],expected=entity.closed?{...entity,closed:false,points:[...entity.points.slice(index),...entity.points.slice(0,index),entity.points[index]!],...(entity.kind==='path'?{bulges:[...entity.bulges.slice(index),...entity.bulges.slice(0,index)]}:{})}:null;
    stageVertexPublication(expected,nextIndices);
    if(props.onSplitCommit(entity.id,index)===false){vertexPublication.current=null;setError('The split was not accepted; selection retained for retry.');return;}
    setVertexIndices(nextIndices);setText('');setError('');return;
   }
   if(!props.onSetClosedCommit)throw Error('Opening or closing a path is unavailable.');
   const closed=!entity.closed,last=entity.points.length-1,duplicate=closed&&entity.points[0]![0]===entity.points[last]![0]&&entity.points[0]![1]===entity.points[last]![1],nextPoints=duplicate?entity.points.slice(0,-1):entity.points;
   const nextIndices=[...new Set(vertexIndices.map(index=>duplicate&&index===last?0:index))].filter(index=>index<nextPoints.length);
   stageVertexPublication({...entity,closed,points:nextPoints,...(entity.kind==='path'?{bulges:closed?(duplicate?entity.bulges:[...entity.bulges,0]):entity.bulges.slice(0,-1)}:{})},nextIndices);
   if(props.onSetClosedCommit(entity.id,closed)===false){vertexPublication.current=null;setError('The path change was not accepted; selection retained for retry.');return;}
   setVertexIndices(nextIndices);setText('');setError('');
  }catch(error){vertexPublication.current=null;setError(error instanceof Error?error.message:String(error));}
 }

 function pickInspectedEdge(point:Point){
  if(!operationIdle||controlFlight.current||(props.tool!=='select'&&props.tool!=='vertex')||!selectionEntity||selectionEntity.kind==='point'||!vertexOwnerReady)return;
  try{
   const result=cadDrawingPickEntityEdge(selectionEntity,point,8/zoom);
   if(result.kind!=='edge'){setError(zh?(result.kind==='ambiguous'?'此处有多条边，请靠近目标边的中部点选。':'未在单选对象上找到足够近的边。'):(result.kind==='ambiguous'?'Ambiguous edge pick. Pick nearer the middle of the intended edge.':'No edge is close enough on the selected object.'));return;}
   const edgeIndex=result.edgeIndex,count=selectionEntity.kind==='line'?2:selectionEntity.points.length,indices=[edgeIndex,(edgeIndex+1)%count],revision=++edgePickRevision.current;
   vertexPublication.current=null;const next:VertexState={entry,entityId:selectionEntity.id,indices,edgeIndex,edgeRevision:revision,edgeSignature:selectionSignature!};rememberVertex(entry,next);setVertexSelection(next);setError('');
  }catch(reason){setError(reason instanceof Error?reason.message:String(reason));}
 }
 function pickVertex(p:Point,shift:boolean){
  if(props.readOnly||controlFlight.current)return;
  const owner=currentControlSelection();if(!owner){setError(controlEligibilityError||'The complete editing selection is not editable.');return;}
  try{
   if(props.bezierHandles){
    const hit=cadDrawingCanvasPickControl(owner,controlOwner,p,8/zoom,false).controls[0];
    const nodes=hit?bezierNodeLayouts.get(hit.entityId):undefined,seam=nodes?.[0];
    if(hit?.kind==='vertex'&&seam?.duplicateAnchor!==undefined&&(hit.index===seam.anchor||hit.index===seam.duplicateAnchor)){
     const isSeam=(ref:CadDrawingControlRef)=>ref.entityId===hit.entityId&&ref.kind==='vertex'&&(ref.index===seam.anchor||ref.index===seam.duplicateAnchor);
     const remaining=owner.controls.filter(ref=>!isSeam(ref)),selected=owner.controls.some(isSeam),canonical:CadDrawingControlRef={entityId:hit.entityId,kind:'vertex',index:seam.anchor};
     const controls=shift?(selected?remaining:[...remaining,canonical]):[canonical];
     applyControlSelection(cadDrawingCreateControlSelection(controlOwner,owner.editEntityIds,controls,owner.revision+1));return;
    }
   }
   applyControlSelection(cadDrawingCanvasPickControl(owner,controlOwner,p,8/zoom,shift));
  }catch(error){setError(error instanceof Error?error.message:String(error));}
 }

 function closeHandleMenu() {
  setHandleMenu(null);
 }

 function cancelVertexInteractions() {
  closeHandleMenu();
  vertexDeleteRequestRef.current = null;
  setVertexDeleteRequest(null);
  cancelControlFlight();
 }

 function discardVertexPublication() {
  vertexPublication.current = null;
 }

 return {
  entry, controlOwner, getCommittedControlOwner: () => committedControlOwner.current,
  controlFlight, controlPending, controlFailurePreview, setControlFailurePreview,
  setControlState, canonicalCandidate, canonicalSelection, controlEligibilityError, vertexOwnerReady,
  selectionEntity, vertexEntity, vertexPoints, vertexIndices, explicitEdge, explicitEdgeKey, vertexStatusKey, regionVertexSelection,
  draftPending, operationIdle, selectionPending, displayControls, canSelectVertices,
  canExtrudeEndpoint, canSplitPath, canToggleClosed, canMakeSegment, canCloseEndpoints, canChamferVertex, canFilletVertex,
  handleMenu, handleMenuTypes, handleMenuOpposite, vertexDeleteRequest, vertexDeleteRequestRef,
  bezierNodeLayouts, selectedControlKeys,
  currentControlSelection, applyControlSelection, selectVertices, pickInspectedEdge, pickVertex,
  stageVertexPublication, setVertexIndices, discardVertexPublication, cancelVertexInteractions,
  makeSegment, assertCurrentVertexEditSelection, prepareVertexEdit, assertCurrentBezierEditSelection, prepareBezierEdit,
  assertCurrentControlTransform, prepareControlTransform, requestVertexDelete, closeVertexDelete,
  openHandleCommands, closeHandleMenu, applyHandleCommand, applyHandleType, pathOperation,
  requestChamfer, requestDissolve, requestFillet
 };
}
