import {cadWithNavigationContextMenu} from './cadViewportNavigationContextMenu';
import * as THREE from 'three';

import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

import type {CadViewportCamera} from './cadViewportCamera';

import type {CadViewportProjection} from './cadViewportCamera';

import type {CadViewportHistoryPresentation,CadViewportAcceptedLocalMembers,CadViewportLocalViewEvent,CadViewportLocalViewRequest} from './cadViewportLocalView';

/** Per-viewport request lifetime. Membership is captured once, never derived from selection. */

export function createCadViewportLocalViewRuntime<Snapshot>(port:{

 capture:()=>Snapshot; restore:(snapshot:Snapshot)=>void; cancel:()=>void;

 setIds:(ids:ReadonlySet<string>|null)=>void; allIds:()=>readonly string[];

 fit:()=>void; projection:()=>CadViewportProjection; notify:(event:CadViewportLocalViewEvent)=>void;

 ownerChanged?:()=>void;

}) {

 let owner:string|undefined,active:{request:CadViewportLocalViewRequest;ids:Set<string>;snapshot:Snapshot}|undefined;

 const consumed=new Map<string,number>();
 const historyProofs=new Map<string,readonly string[]>();
 const entryMemberships=new Map<string,readonly string[]>();
 let proofScope:string|undefined;
 const clearProofs=()=>{historyProofs.clear();entryMemberships.clear();proofScope=undefined;};
 const validHistory=(history:CadViewportHistoryPresentation|undefined):history is CadViewportHistoryPresentation=>Boolean(history
  &&typeof history.scopeId==='string'&&history.scopeId.length>0&&typeof history.ready==='boolean'
  &&(history.entryId===null||typeof history.entryId==='string'&&history.entryId.length>0)
  &&Number.isSafeInteger(history.navigationVersion)&&history.navigationVersion>=0
  &&Array.isArray(history.retainedEntryIds)&&history.retainedEntryIds.length<=101
  &&new Set(history.retainedEntryIds).size===history.retainedEntryIds.length
  &&history.retainedEntryIds.every(id=>typeof id==='string'&&id.length>0));
 const pruneProofs=(history:CadViewportHistoryPresentation|undefined)=>{
  if(!validHistory(history)){clearProofs();return;}
  if(proofScope!==history.scopeId){historyProofs.clear();entryMemberships.clear();proofScope=history.scopeId;}
  const retained=new Set(history.retainedEntryIds);
  for(const entry of historyProofs.keys())if(!retained.has(entry))historyProofs.delete(entry);
  for(const entry of entryMemberships.keys())if(!retained.has(entry))entryMemberships.delete(entry);
 };

 const rememberAcceptedMembers=(addition:CadViewportAcceptedLocalMembers,history:CadViewportHistoryPresentation|undefined):boolean=>{
  pruneProofs(history);
  const provenance=addition.provenance;
  if(!active||owner!==addition.ownerKey||active.request.ownerKey!==addition.ownerKey||active.request.sessionId!==addition.sessionId
    ||!provenance||!validHistory(history)||!history.ready||history.scopeId!==provenance.scopeId
    ||!history.retainedEntryIds.includes(provenance.entryId)
    ||!addition.ids.length||addition.ids.length>100||new Set(addition.ids).size!==addition.ids.length
    ||addition.ids.some(id=>typeof id!=='string'||!id))return false;
  const previous=historyProofs.get(provenance.entryId);
  if(previous)return previous.length===addition.ids.length&&previous.every((id,index)=>id===addition.ids[index]);
  if(!previous&&historyProofs.size>=101)return false;
  historyProofs.set(provenance.entryId,Object.freeze([...addition.ids]));return true;
 };
 const historicalMemberIds=(nextOwner:string|undefined,request:CadViewportLocalViewRequest|undefined,history:CadViewportHistoryPresentation|undefined):readonly string[]|undefined=>{
  if(!active||owner!==nextOwner||!request||request.ownerKey!==active.request.ownerKey||request.sessionId!==active.request.sessionId
    ||!validHistory(history)||!history.ready||history.scopeId!==proofScope||!history.entryId||!history.retainedEntryIds.includes(history.entryId))return;
  return entryMemberships.get(history.entryId);
 };
 const rememberPresentedMembers=(nextOwner:string|undefined,request:CadViewportLocalViewRequest|undefined,history:CadViewportHistoryPresentation|undefined):boolean=>{
  if(!active||owner!==nextOwner||!request||request.ownerKey!==active.request.ownerKey||request.sessionId!==active.request.sessionId
    ||!validHistory(history)||!history.ready||history.scopeId!==proofScope||!history.entryId||!history.retainedEntryIds.includes(history.entryId))return false;
  pruneProofs(history);
  const ids=[...active.ids],available=new Set(port.allIds());
  if(!ids.length||ids.some(id=>!available.has(id)))return false;
  const previous=entryMemberships.get(history.entryId);
  if(previous)return previous.length===ids.length&&previous.every((id,index)=>id===ids[index]);
  if(entryMemberships.size>=101)return false;
  entryMemberships.set(history.entryId,Object.freeze(ids));return true;
 };
 const emit=(request:CadViewportLocalViewRequest,ids:readonly string[],reason:CadViewportLocalViewEvent['reason'])=>port.notify({sessionId:request.sessionId,ownerKey:request.ownerKey,active:ids.length>0,ids:[...ids],projection:port.projection(),reason});

 const leave=(reason:CadViewportLocalViewEvent['reason'],restore:boolean)=>{

  if(!active)return;

  const previous=active;active=undefined;clearProofs();port.cancel();port.setIds(null);

  if(restore)port.restore(previous.snapshot);

  emit(previous.request,[],reason);

 };

 return {
  rememberAcceptedMembers,
  rememberPresentedMembers,
  historicalMemberIds,
  /** Pure candidate presentation: do not consume requests, move the camera or

   * publish Local events until the prepared model actually commits. */

  previewIds(nextOwner:string|undefined,request:CadViewportLocalViewRequest|undefined,availableIds:readonly string[]):readonly string[]|null{

   const current=owner===nextOwner?active:undefined,available=new Set(availableIds);

   const retained=()=>{const ids=current?[...current.ids].filter(id=>available.has(id)):[];return ids.length?ids:null;};

   if(!request)return null;

   if(current&&request.ownerKey===current.request.ownerKey&&request.sessionId===current.request.sessionId)return retained();

   const validKey=typeof request.ownerKey==='string'&&request.ownerKey.length>0&&Number.isSafeInteger(request.sessionId)&&request.sessionId>0;

   if(!validKey||request.ownerKey!==nextOwner||request.sessionId<=(consumed.get(request.ownerKey)??0))return retained();

   const ids=new Set(Array.isArray(request.ids)?request.ids:[]);

   if(!Array.isArray(request.ids)||!ids.size||ids.size!==request.ids.length||[...ids].some(id=>typeof id!=='string'||!available.has(id)))return null;

   return [...ids];

  },

  /** Pure mask for the exact new model before publication; no camera/events. */
  previewAcceptedIds(nextOwner:string|undefined,request:CadViewportLocalViewRequest|undefined,availableIds:readonly string[],addition:CadViewportAcceptedLocalMembers):readonly string[]|null {
   if(!active||owner!==nextOwner||!request||request.ownerKey!==active.request.ownerKey||request.sessionId!==active.request.sessionId
     ||addition.ownerKey!==active.request.ownerKey||addition.sessionId!==active.request.sessionId)return null;
   const available=new Set(availableIds),added=new Set(addition.ids);
   if(!addition.ids.length||addition.ids.length>100||added.size!==addition.ids.length||addition.ids.some(id=>typeof id!=='string'||!id||!available.has(id)))throw Error('Invalid accepted Local additions.');
   return [...new Set([...active.ids].filter(id=>available.has(id)).concat(addition.ids))];
  },
  /** Called only after exact accepted model publication; preserves its original snapshot. */
  includeAcceptedIds(addition:CadViewportAcceptedLocalMembers,history?:CadViewportHistoryPresentation):boolean {
   pruneProofs(history);
   if(!active||owner!==addition.ownerKey||active.request.ownerKey!==addition.ownerKey||active.request.sessionId!==addition.sessionId)return false;
   const available=new Set(port.allIds()),added=new Set(addition.ids);
   if(!addition.ids.length||addition.ids.length>100||added.size!==addition.ids.length||addition.ids.some(id=>typeof id!=='string'||!id||!available.has(id)))return false;
   const proven=rememberAcceptedMembers(addition,history);
   // Late authorized creation may extend only its own accepted history entry.
   if(proven&&history&&history.entryId===addition.provenance?.entryId){
    const previous=entryMemberships.get(history.entryId);
    if(previous){
     const expanded=[...new Set([...previous,...addition.ids])];
     entryMemberships.set(history.entryId,Object.freeze(expanded));
    }
   }
   const ids=new Set([...active.ids,...addition.ids]);
   if(ids.size===active.ids.size)return true;
   active.ids=ids;port.setIds(ids);emit(active.request,[...ids],'members-added');return true;
  },
  historicalAcceptedMembers(nextOwner:string|undefined,request:CadViewportLocalViewRequest|undefined,history:CadViewportHistoryPresentation|undefined):CadViewportAcceptedLocalMembers|undefined {
   if(!active||owner!==nextOwner||!request||request.ownerKey!==active.request.ownerKey||request.sessionId!==active.request.sessionId
     ||!validHistory(history)||!history.ready||history.scopeId!==proofScope||!history.entryId||!history.retainedEntryIds.includes(history.entryId))return;
   const ids=historyProofs.get(history.entryId);if(!ids)return;
   return {ownerKey:active.request.ownerKey,sessionId:active.request.sessionId,ids,provenance:{scopeId:history.scopeId,entryId:history.entryId}};
  },
  update(nextOwner:string|undefined,request:CadViewportLocalViewRequest|undefined,hasModel:boolean,modelChanged:boolean,history?:CadViewportHistoryPresentation){
   pruneProofs(history);

   if(owner!==nextOwner){const hadOwner=owner!==undefined;leave('owner-change',false);port.setIds(null);owner=nextOwner;if(hadOwner&&hasModel)port.ownerChanged?.();}

   const validKey=Boolean(request&&typeof request.ownerKey==='string'&&request.ownerKey.length>0&&Number.isSafeInteger(request.sessionId)&&request.sessionId>0);

   if(!hasModel){leave('model-empty',false);if(validKey){consumed.set(request!.ownerKey,Math.max(consumed.get(request!.ownerKey)??0,request!.sessionId));}return;}

   if(!request){leave('exit',true);return;}

   const prune=()=>{

    if(!modelChanged||!active)return;

    const available=new Set(port.allIds()),ids=new Set([...active.ids].filter(id=>available.has(id)));

    if(!ids.size){leave('members-removed',true);return;}

    const pruned=ids.size!==active.ids.size;active.ids=ids;port.setIds(ids);if(pruned)emit(active.request,[...ids],'members-removed');

   };

   if(active&&request.ownerKey===active.request.ownerKey&&request.sessionId===active.request.sessionId){
    const remembered=historicalMemberIds(nextOwner,request,history),available=new Set(port.allIds());
    if(remembered&&remembered.every(id=>available.has(id))){
     const added=remembered.some(id=>!active!.ids.has(id));
     const changed=added||remembered.length!==active.ids.size;
     active.ids=new Set(remembered);
     if(changed){port.setIds(active.ids);emit(active.request,remembered,added?'members-added':'members-removed');}
     return;
    }
    prune();return;

   }

   if(!validKey||request.ownerKey!==owner){prune();return;}

   if(request.sessionId<=(consumed.get(request.ownerKey)??0)){prune();return;}

   consumed.set(request.ownerKey,request.sessionId);

   const available=new Set(port.allIds()),ids=new Set(Array.isArray(request.ids)?request.ids:[]);

   if(!Array.isArray(request.ids)||!ids.size||ids.size!==request.ids.length||[...ids].some(id=>typeof id!=='string'||!available.has(id))){leave('invalid-entry',true);emit(request,[],'invalid-entry');return;}

   // A fresh request while local preserves the original global return view.

   const snapshot=active?active.snapshot:port.capture();clearProofs();if(validHistory(history))proofScope=history.scopeId;port.cancel();active={request:{...request,ids:[...ids]},ids,snapshot};port.setIds(ids);

   if(request.frameSelected!==false)port.fit();emit(active.request,[...ids],'enter');

  },

  active:()=>Boolean(active), ids:()=>active?[...active.ids]:null,

  dispose(){active=undefined;clearProofs();port.setIds(null);consumed.clear();}

 };

}

/** Recreate the public control lifetime, discarding residual damping and preserving optical roll. */

export function cadRestartViewportControls(previous:OrbitControls,camera:CadViewportCamera,canvas:HTMLElement,target:THREE.Vector3,onChange:()=>void,configure:(controls:OrbitControls)=>void) {

 previous.removeEventListener('change',onChange);previous.dispose();

 const pose=camera.quaternion.clone(),position=camera.position.clone(),up=camera.up.clone();
 const lookFrame=new THREE.Matrix4(),lookRotation=new THREE.Quaternion();

 const controls=cadWithNavigationContextMenu(canvas,()=>new OrbitControls(camera,canvas));
 camera.position.copy(position);camera.up.copy(up);camera.quaternion.copy(pose);camera.updateMatrixWorld(true);
 controls.target.copy(target);configure(controls);controls.addEventListener('change',onChange);

 lookFrame.lookAt(camera.position,target,camera.up);lookRotation.setFromRotationMatrix(lookFrame);

 const roll=lookRotation.invert().multiply(pose);

 const update=()=>{controls.update();lookFrame.lookAt(camera.position,controls.target,camera.up);camera.quaternion.setFromRotationMatrix(lookFrame).multiply(roll);camera.updateMatrixWorld(true);};

 update();return {controls,update};

}

