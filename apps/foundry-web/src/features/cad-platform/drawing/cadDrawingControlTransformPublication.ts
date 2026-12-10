import {cadDrawingPlanControlTransform,type CadDrawingControlTransformPlan,type CadDrawingControlTransformSpec} from './cadDrawingControlTransform';
import {cadDrawingAssertControlOwner,cadDrawingCreateControlSelection,type CadDrawingControlSelection,type CadDrawingControlRef} from './cadDrawingControlSelection';
import {cadValidateDrawingDocument,type CadDrawingDocument} from './cadDrawingDocument';
import type {CadDrawingCommittedControlOwner,CadDrawingControlHistoryContext} from './cadDrawingControlFPublication';

export type CadDrawingControlTransformCandidate = {
  commitState:'prepared'|'accepted'|'rejected'; abortSignal?:AbortSignal;
  sourceSelection:CadDrawingControlSelection; sourceHistoryContext:CadDrawingControlHistoryContext;
  document:CadDrawingDocument; documentKey:string; sourceDocumentKey:string; specKey:string; planKey:string;
  editEntityIdsAfter:string[]; controlsAfter:CadDrawingControlRef[]; resultEntitySignatures:Record<string,string>;
  coreResult:CadDrawingControlTransformPlan;
  acknowledgement:{owner:CadDrawingCommittedControlOwner;documentAccepted:boolean;targetEntryId:string|null};
};
const fail=(message:string):never=>{throw Error('Control transform publication: '+message);};
const key=(document:CadDrawingDocument)=>JSON.stringify(cadValidateDrawingDocument(document));
function history(owner:CadDrawingCommittedControlOwner):CadDrawingControlHistoryContext {
  const h=owner.historyContext;
  if(!h||!h.ready||typeof h.scopeId!=='string'||!h.scopeId||typeof h.entryId!=='string'||!h.entryId||h.entryId!==owner.historyEntryId||!Number.isSafeInteger(h.navigationVersion)||h.navigationVersion<0||!Array.isArray(h.retainedEntryIds)||!h.retainedEntryIds.includes(h.entryId))fail('a ready real source history entry is required');
  const seen=new Set<string>();for(let i=0;i<h.retainedEntryIds.length;i++){const id=h.retainedEntryIds[i];if(!Object.hasOwn(h.retainedEntryIds,i)||typeof id!=='string'||!id||seen.has(id))fail('invalid retained history entries');seen.add(id);}
  return {...h,retainedEntryIds:[...h.retainedEntryIds]};
}
function ownerSnapshot(owner:CadDrawingCommittedControlOwner):CadDrawingCommittedControlOwner {
  if(!owner||owner.readOnly!==false||owner.tool!=='vertex'||typeof owner.contextKey!=='string'||!owner.contextKey||!Number.isSafeInteger(owner.committedGeneration)||owner.committedGeneration<0)fail('invalid committed editable owner');
  return {document:owner.document,historyEntryId:owner.historyEntryId,contextKey:owner.contextKey,readOnly:false,tool:'vertex',committedGeneration:owner.committedGeneration,historyContext:history(owner)};
}
const selectionKey=(s:CadDrawingControlSelection)=>JSON.stringify([s.editEntityIds,s.controls,s.revision,s.participantSignatures]);
const planKey=(plan:CadDrawingControlTransformPlan)=>JSON.stringify([plan.spec,selectionKey(plan.sourceSelection),plan.sourceDocumentKey,key(plan.document),plan.documentKey,plan.replacements,plan.editEntityIdsAfter,plan.controlsAfter,plan.pivot,plan.changedControlCount,plan.changedEntityCount,plan.changed]);
function aborted(candidate:{abortSignal?:AbortSignal}) {if(candidate.abortSignal?.aborted)throw new DOMException('Control transform permanently aborted','AbortError');}
/** Re-run the actual numeric planner from the unchanged captured source. A
 * self-consistent forged document/documentKey is never sufficient authority. */
function freshPlan(candidate:CadDrawingControlTransformCandidate):CadDrawingControlTransformPlan {
  aborted(candidate);
  const selection=candidate.sourceSelection,source=selection.owner;
  cadDrawingAssertControlOwner(selection,source,selection.revision);
  if(key(source.document)!==candidate.sourceDocumentKey||candidate.coreResult.document!==candidate.document||JSON.stringify(candidate.coreResult.spec)!==candidate.specKey)fail('source, spec or candidate reference drifted');
  const fresh=cadDrawingPlanControlTransform(selection,source,selection.revision,candidate.coreResult.spec);
  if(!fresh.changed||fresh.sourceDocumentKey!==candidate.sourceDocumentKey||fresh.documentKey!==candidate.documentKey||key(candidate.document)!==fresh.documentKey||planKey(fresh)!==candidate.planKey||planKey(candidate.coreResult)!==candidate.planKey)fail('candidate differs from the authoritative fresh transform plan');
  if(JSON.stringify(candidate.editEntityIdsAfter)!==JSON.stringify(fresh.editEntityIdsAfter)||JSON.stringify(candidate.controlsAfter)!==JSON.stringify(fresh.controlsAfter))fail('candidate selection mapping drifted');
  const signatures=Object.fromEntries(fresh.replacements.map(entity=>[entity.id,JSON.stringify(entity)]));
  if(JSON.stringify(signatures)!==JSON.stringify(candidate.resultEntitySignatures))fail('replacement signatures drifted');
  return fresh;
}
/** Dedicated Workspace CAS gate; does not commit or create a history entry. */
export function cadDrawingAssertControlTransformCandidate(candidate:CadDrawingControlTransformCandidate,currentOwner:CadDrawingCommittedControlOwner,expectedSelection:CadDrawingControlSelection):CadDrawingControlTransformPlan {
  if(candidate.commitState!=='prepared')fail('only a current prepared candidate may be committed');
  const current=ownerSnapshot(currentOwner),source=candidate.sourceSelection;
  cadDrawingAssertControlOwner(source,current,source.revision);
  cadDrawingAssertControlOwner(expectedSelection,current,source.revision);
  if(selectionKey(expectedSelection)!==selectionKey(source)||JSON.stringify(current.historyContext)!==JSON.stringify(candidate.sourceHistoryContext))fail('live controls or history changed before commit');
  return freshPlan(candidate);
}
/** PREPARE only. Awaited work must still pass the dedicated live CAS gate. */
export async function cadDrawingControlTransformCandidateAsync(selection:CadDrawingControlSelection,currentOwner:CadDrawingCommittedControlOwner,expectedRevision:number,spec:CadDrawingControlTransformSpec,runtime:{signal?:AbortSignal;yieldControl?:()=>Promise<void>}={}):Promise<CadDrawingControlTransformCandidate> {
  const check=()=>{if(runtime.signal?.aborted)throw new DOMException('Control transform preparation cancelled','AbortError');};check();
  const owner=ownerSnapshot(currentOwner);if(expectedRevision===Number.MAX_SAFE_INTEGER||owner.committedGeneration===Number.MAX_SAFE_INTEGER)fail('revision/generation exhausted');
  const plan=cadDrawingPlanControlTransform(selection,owner,expectedRevision,spec);
  if(!plan.changed)fail('unchanged transform must not create a history entry');
  const candidate:CadDrawingControlTransformCandidate={commitState:'prepared',...(runtime.signal?{abortSignal:runtime.signal}:{}),sourceSelection:plan.sourceSelection,sourceHistoryContext:owner.historyContext,document:plan.document,documentKey:plan.documentKey,sourceDocumentKey:plan.sourceDocumentKey,specKey:JSON.stringify(plan.spec),planKey:planKey(plan),editEntityIdsAfter:[...plan.editEntityIdsAfter],controlsAfter:plan.controlsAfter.map(ref=>({...ref})),resultEntitySignatures:Object.fromEntries(plan.replacements.map(entity=>[entity.id,JSON.stringify(entity)])),coreResult:plan,acknowledgement:{owner,documentAccepted:false,targetEntryId:null}};
  await(runtime.yieldControl??(()=>Promise.resolve()))();check();
  cadDrawingAssertControlTransformCandidate(candidate,owner,selection);return candidate;
}
/** Caller must retain only the returned token. False/cancel/throw irreversibly
 * aborts its pending flight; immutable helpers cannot revoke caller-held forks. */
export function cadDrawingAcknowledgeControlTransformCommit(candidate:CadDrawingControlTransformCandidate,accepted:boolean):CadDrawingControlTransformCandidate {
  freshPlan(candidate);if(candidate.commitState!=='prepared'||typeof accepted!=='boolean')fail('commit acknowledgement is consumed exactly once');return {...candidate,commitState:accepted?'accepted':'rejected'};
}
/** Observe every actual committed layout transition. Only one-way source->new
 * doc and source->one new entry ACKs are permitted, in either order. */
export function cadDrawingObserveControlTransformCandidate(candidate:CadDrawingControlTransformCandidate,actualOwner:CadDrawingCommittedControlOwner):CadDrawingControlTransformCandidate {
  freshPlan(candidate);if(candidate.commitState!=='accepted')fail('only an explicitly accepted commit may observe history');
  const actual=ownerSnapshot(actualOwner),base=candidate.sourceSelection.owner,previous=candidate.acknowledgement,context=actual.historyContext;
  if(actual.contextKey!==base.contextKey||context.scopeId!==candidate.sourceHistoryContext.scopeId||context.navigationVersion!==candidate.sourceHistoryContext.navigationVersion||!context.retainedEntryIds.includes(candidate.sourceHistoryContext.entryId!))fail('owner changed outside the permitted acceptance chain');
  if(actual.committedGeneration===previous.owner.committedGeneration){if(key(actual.document)!==(previous.documentAccepted?candidate.documentKey:candidate.sourceDocumentKey))fail('accepted document changed without advancing generation');if(actual.document!==previous.owner.document||actual.historyEntryId!==previous.owner.historyEntryId||JSON.stringify(context)!==JSON.stringify(previous.owner.historyContext))fail('owner changed without advancing generation');return candidate;}
  if(actual.committedGeneration!==previous.owner.committedGeneration+1)fail('missed committed generation; ABA cannot revive candidate');
  const actualKey=key(actual.document),documentAccepted=actualKey===candidate.documentKey,isSource=actualKey===candidate.sourceDocumentKey;
  if(!documentAccepted&&!isSource||previous.documentAccepted&&!documentAccepted)fail('unexpected document or source document return');
  const isSourceEntry=context.entryId===candidate.sourceHistoryContext.entryId;
  if(previous.targetEntryId!==null&&context.entryId!==previous.targetEntryId)fail('history returned or advanced to a second entry');
  if(!isSourceEntry&&candidate.sourceHistoryContext.retainedEntryIds.includes(context.entryId!))fail('an old retained entry is not a new commit');
  if(isSourceEntry&&!documentAccepted)fail('transition made no candidate acceptance progress');
  return {...candidate,acknowledgement:{owner:actual,documentAccepted,targetEntryId:isSourceEntry?null:context.entryId}};
}
/** Bind to the actual validated/cloned document only after observing its real
 * new history entry. Caller stores this selection per real entry for Undo/Redo. */
export function cadDrawingPublishControlTransformCandidate(candidate:CadDrawingControlTransformCandidate,actualOwner:CadDrawingCommittedControlOwner):CadDrawingControlSelection {
  if(actualOwner.committedGeneration!==candidate.acknowledgement.owner.committedGeneration)fail('observe the actual committed owner before publication');
  const observed=cadDrawingObserveControlTransformCandidate(candidate,actualOwner),ack=observed.acknowledgement;
  if(!ack.documentAccepted||ack.targetEntryId===null||ack.owner.historyEntryId!==ack.targetEntryId||ack.owner.committedGeneration<=candidate.sourceSelection.owner.committedGeneration)fail('wait for accepted drawing and real new history entry');
  const canonical=cadValidateDrawingDocument(actualOwner.document);
  if(JSON.stringify(canonical)!==candidate.documentKey)fail('full accepted document differs from the candidate');
  const acceptedEntities=new Map(canonical.entities.map(entity=>[entity.id,entity]));
  for(const [id,signature] of Object.entries(candidate.resultEntitySignatures))if(JSON.stringify(acceptedEntities.get(id))!==signature)fail('accepted replacement kind or signature differs');
  return cadDrawingCreateControlSelection(actualOwner,candidate.editEntityIdsAfter,candidate.controlsAfter,candidate.sourceSelection.revision+1);
}
