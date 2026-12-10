import type {CadDrawingControlOwner,CadDrawingControlSelection} from './cadDrawingControlSelection';
import {cadValidateDrawingDocument,type CadDrawingDocument} from './cadDrawingDocument';

export type CadDrawingControlHistoryContext={
  scopeId:string;
  entryId:string|null;
  retainedEntryIds:readonly string[];
  navigationVersion:number;
  ready:boolean;
};
export type CadDrawingCommittedControlOwner=CadDrawingControlOwner&{
  historyContext:CadDrawingControlHistoryContext;
};
export type CadDrawingControlCommitCandidate={
  commitState:'prepared'|'accepted'|'rejected';
  abortSignal?:AbortSignal;
  sourceSelection:CadDrawingControlSelection;
  sourceHistoryContext:CadDrawingControlHistoryContext;
  document:CadDrawingDocument;
  documentKey:string;
  sourceDocumentKey:string;
  acknowledgement:{
    owner:CadDrawingCommittedControlOwner;
    documentAccepted:boolean;
    targetEntryId:string|null;
  };
};

function fail(label:string,message:string):never {
  throw Error(label+': '+message);
}
function documentKey(document:CadDrawingDocument){
  return JSON.stringify(cadValidateDrawingDocument(document));
}
export function cadDrawingControlHistorySnapshot(owner:CadDrawingCommittedControlOwner,label='Control publication'):CadDrawingControlHistoryContext {
  const context=owner.historyContext;
  if(!context||!context.ready||typeof context.scopeId!=='string'||!context.scopeId
    ||context.entryId===null||typeof context.entryId!=='string'||context.entryId!==owner.historyEntryId
    ||!Number.isSafeInteger(context.navigationVersion)||context.navigationVersion<0
    ||!Array.isArray(context.retainedEntryIds)||!context.retainedEntryIds.includes(context.entryId)){
    fail(label,'wait for a real ready committed history entry; precomputed indices are not acceptance');
  }
  for(let index=0;index<context.retainedEntryIds.length;index++){
    if(!Object.hasOwn(context.retainedEntryIds,index)||typeof context.retainedEntryIds[index]!=='string')fail(label,'invalid retained history entries');
  }
  return{scopeId:context.scopeId,entryId:context.entryId,retainedEntryIds:[...context.retainedEntryIds],navigationVersion:context.navigationVersion,ready:true};
}
export function cadDrawingControlOwnerSnapshot(owner:CadDrawingCommittedControlOwner,label='Control publication'):CadDrawingCommittedControlOwner {
  if(!owner||typeof owner.readOnly!=='boolean'||owner.tool!=='vertex'||typeof owner.contextKey!=='string'||!owner.contextKey
    ||!Number.isSafeInteger(owner.committedGeneration)||owner.committedGeneration<0)fail(label,'invalid committed acceptance owner');
  return{document:owner.document,historyEntryId:owner.historyEntryId,contextKey:owner.contextKey,readOnly:owner.readOnly,tool:owner.tool,committedGeneration:owner.committedGeneration,historyContext:cadDrawingControlHistorySnapshot(owner,label)};
}

export function cadDrawingAcknowledgeControlCommit(candidate:CadDrawingControlCommitCandidate,accepted:boolean,label='Control publication'):CadDrawingControlCommitCandidate {
  if(candidate.abortSignal?.aborted)throw new DOMException(label.replace(/publication$/,'candidate')+' was permanently aborted','AbortError');
  if(candidate.commitState!=='prepared'||typeof accepted!=='boolean')fail(label,'commit result requires the current prepared token exactly once');
  return{...candidate,commitState:accepted?'accepted':'rejected'};
}

/** Every committed owner transition participates in acknowledgement. Returning
 * to a prior document or history entry cannot revive an earlier candidate. */
export function cadDrawingObserveControlCommit(candidate:CadDrawingControlCommitCandidate,actualOwner:CadDrawingCommittedControlOwner,label='Control publication'):CadDrawingControlCommitCandidate {
  if(candidate.abortSignal?.aborted)throw new DOMException(label.replace(/publication$/,'candidate')+' was permanently aborted','AbortError');
  if(candidate.commitState!=='accepted')fail(label,'only a true accepted commit may observe or publish history');
  const actual=cadDrawingControlOwnerSnapshot(actualOwner,label);
  const source=candidate.sourceSelection.owner;
  const previous=candidate.acknowledgement;
  const context=actual.historyContext;
  if(actual.contextKey!==source.contextKey||actual.readOnly||actual.tool!=='vertex'
    ||context.scopeId!==candidate.sourceHistoryContext.scopeId
    ||context.navigationVersion!==candidate.sourceHistoryContext.navigationVersion
    ||!context.retainedEntryIds.includes(candidate.sourceHistoryContext.entryId!)){
    fail(label,'candidate owner changed outside its permitted acceptance chain');
  }
  if(actual.committedGeneration===previous.owner.committedGeneration){
    if(actual.document!==previous.owner.document||actual.historyEntryId!==previous.owner.historyEntryId
      ||JSON.stringify(context)!==JSON.stringify(previous.owner.historyContext))fail(label,'changed owner without advancing generation');
    return candidate;
  }
  if(actual.committedGeneration!==previous.owner.committedGeneration+1)fail(label,'missed or stale committed generation; ABA cannot revive candidate');
  const key=documentKey(actual.document);
  const documentAccepted=key===candidate.documentKey;
  const isSource=key===candidate.sourceDocumentKey;
  if(!documentAccepted&&!isSource||previous.documentAccepted&&!documentAccepted)fail(label,'candidate document changed or returned to old source');
  const isSourceEntry=context.entryId===candidate.sourceHistoryContext.entryId;
  if(previous.targetEntryId!==null&&context.entryId!==previous.targetEntryId)fail(label,'accepted history entry changed or returned to source');
  if(isSourceEntry&&!documentAccepted)fail(label,'no candidate acceptance progress');
  return{...candidate,acknowledgement:{owner:actual,documentAccepted,targetEntryId:isSourceEntry?null:context.entryId}};
}
