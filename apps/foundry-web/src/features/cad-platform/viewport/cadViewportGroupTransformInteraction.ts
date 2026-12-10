import {cadSnapshotTransformGuideContext,type CadTransformGuideContext} from '../modeling/cadTransformGuideContext';
import {cadValid3dCursorPosition,cadValid3dCursorRotation,type Cad3dCursorPosition,type Cad3dCursorRotation} from '../modeling/cad3dCursor';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import type * as THREE from 'three';
import {cadCopyTransform,type CadObjectTransform,type CadTransformKind,type CadTransformMotion} from '../modeling/cadObjectTransform';
import {cadEvaluateObjectGroupGesture,type CadObjectGroupGesturePreview} from '../modeling/cadObjectGroupGesture';
import {cadObjectGroupPivot,type CadObjectGroupMember,type CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';
import {createCadViewportTransformInteraction,type CadViewportTransformFinishReason,type CadViewportTransformState} from './cadViewportTransformInteraction';
import type {CadViewportCamera} from './cadViewportCamera';
import {cadResolveTransformReferences,cadSnapshotTransformReferences,type CadTransformReferences} from '../modeling/cadTransformReferences';

export interface CadViewportGroupEditing {
 enabled:boolean;
 orientation?:CadTransformOrientation;
 cursorPosition?:Cad3dCursorPosition;
 cursorRotation?:Cad3dCursorRotation;
 activeId:string;
 references?:CadTransformReferences;
 context:string;
 members:readonly CadObjectGroupMember[];
 pivotMode:CadObjectGroupPivotMode;
 onCommit?: (items:readonly CadObjectGroupTransformItem[])=>void|boolean|Promise<boolean>;
}
interface Options {
 inputOwner?: 'canvas'|'external';
 pendingFeedback?: boolean;
 error?: (cause: unknown) => void;
 initialPointer?:Readonly<{x:number;y:number}>;
 canvas:HTMLCanvasElement;camera:()=>CadViewportCamera;target:()=>THREE.Vector3;
 editing:()=>CadViewportGroupEditing;
 previewMembers:(previews?:readonly CadObjectGroupGesturePreview[],items?:readonly CadObjectGroupTransformItem[])=>void;
 onFinish?:(reason:CadViewportTransformFinishReason)=>void;cancelOnUndo?:boolean;
 navigation:(enabled:boolean)=>void;state:(state:CadViewportTransformState|null)=>void;
}
/** Reuses the single modal input lifetime. The virtual transform is a gesture
 * marker; only the independently validated batch of real object TRS is committed. */
export function createCadViewportGroupTransformInteraction(options:Options){
 const definition=()=>{
  const owner=options.editing();
  if(!owner.enabled||!owner.context||!owner.onCommit||owner.members.length<(owner.references!==undefined||owner.pivotMode==='cursor'?1:2))return null;
  const resolved=cadResolveTransformReferences(owner.members,owner.activeId,owner.references);if(!resolved)return null;
  const references=owner.references===undefined?undefined:cadSnapshotTransformReferences(resolved);
  if(owner.orientation==='cursor'&&!cadValid3dCursorRotation(owner.cursorRotation))return null;
  const cursorRotation=owner.orientation==='cursor'&&cadValid3dCursorRotation(owner.cursorRotation)
   ?Object.freeze([...owner.cursorRotation]) as Cad3dCursorRotation:undefined;
  const cursorPosition=owner.pivotMode==='cursor'&&cadValid3dCursorPosition(owner.cursorPosition)?[...owner.cursorPosition] as Cad3dCursorPosition:undefined;
  const pivot=cadObjectGroupPivot(owner.members,owner.activeId,owner.pivotMode,cursorPosition,references);if(!pivot)return null;
  const members=owner.members.map(member=>({id:member.id,transform:cadCopyTransform(member.transform)}));
  const reference:CadObjectTransform={location:[...pivot],rotation:cadCopyTransform(resolved.orientation?.transform).rotation,scale:[1,1,1]};
  return {owner,members,reference,references,cursorPosition,cursorRotation,context:JSON.stringify([owner.context,owner.activeId,owner.pivotMode,owner.orientation??'global',cursorRotation,pivot,members,references])};
 };
 let staged:{context:string;virtual:CadObjectTransform;items:readonly CadObjectGroupTransformItem[];previews:readonly CadObjectGroupGesturePreview[]}|null=null;
 let guideContext:CadTransformGuideContext|undefined,guideContextKey:string|undefined;
 let info:Pick<CadViewportTransformState,'objectCount'|'displayValue'|'reason'|'pivotMode'>={};
 const evaluate=(kind:CadTransformKind,original:CadObjectTransform,motion:CadTransformMotion)=>{
  const current=definition();staged=null;
  if(!current){info={reason:'invalid'};return {transform:cadCopyTransform(original),valid:false};}
  info={objectCount:current.members.length,pivotMode:current.owner.pivotMode};
  const result=cadEvaluateObjectGroupGesture(current.members,current.owner.activeId,current.owner.pivotMode,kind,motion,current.cursorPosition,current.references);
  info.displayValue=result.displayValue;
  if(motion.constraint&&guideContextKey!==current.context){guideContext=cadSnapshotTransformGuideContext({members:current.members,activeId:current.owner.activeId,pivotMode:current.owner.pivotMode,references:current.references,cursorPosition:current.cursorPosition,cursorRotation:current.cursorRotation});guideContextKey=current.context;}
  if(!result.valid){info.reason=result.reason;return {transform:result.virtual,valid:false};}
  staged={context:current.context,virtual:cadCopyTransform(result.virtual),items:result.items,previews:result.previews};
  return {transform:result.virtual,valid:true,changed:result.changed};
 };
 const modal=createCadViewportTransformInteraction({
  inputOwner:options.inputOwner,
  pendingFeedback:options.pendingFeedback,
  error:options.error,
  initialPointer:options.initialPointer,
  onFinish:reason=>{guideContext=undefined;guideContextKey=undefined;options.onFinish?.(reason);},cancelOnUndo:options.cancelOnUndo,canvas:options.canvas,camera:options.camera,target:options.target,navigation:options.navigation,evaluate,
  editing:()=>{
   const current=definition();
   return {
    guideContext: current ? {
      members: current.members,
      activeId: current.owner.activeId,
      pivotMode: current.owner.pivotMode,
      references: current.references,
      cursorPosition: current.cursorPosition,
      cursorRotation: current.cursorRotation,
    } : undefined,
    enabled:Boolean(current),id:current?.owner.activeId||current?.members[0]?.id||'',orientation:current?.owner.orientation??'global',cursorRotation:current?.cursorRotation,context:current?.context,commitContext:current?.owner.context??options.editing().context,transform:current?.reference,onCommit:(_id,virtual)=>{
    const latest=definition(),candidate=staged;
    if(!latest||!candidate||latest.context!==candidate.context||JSON.stringify(candidate.virtual)!==JSON.stringify(virtual))return false;
    const items=candidate.items.map(item=>({id:item.id,originalTransform:cadCopyTransform(item.originalTransform),nextTransform:cadCopyTransform(item.nextTransform)}));
    return latest.owner.onCommit!(items);
   }};
  },
  preview:(_id,matrix)=>{
   if(!matrix){options.previewMembers();return;}
   const current=definition();
   if(current&&staged?.context===current.context){
    options.previewMembers(staged.previews,staged.items);
   }else options.previewMembers();
  },
  state: state => {
   if (!state) {
    options.state(null);
    return;
   }
   options.state({
    ...state,
    ...info,
    ...(state.rotationMode === 'trackball' ? {displayValue: state.displayValue} : {}),
    ...(state.constraint && guideContext ? {guideContext} : {}),
    ...(state.reason === 'numeric' ? {reason: 'numeric' as const} : {}),
   });
  }
 });
 return {...modal,dispose(){modal.dispose();staged=null;guideContext=undefined;guideContextKey=undefined;}};
}

