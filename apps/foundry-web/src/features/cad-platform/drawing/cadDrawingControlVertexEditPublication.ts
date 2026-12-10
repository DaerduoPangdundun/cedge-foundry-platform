import {
  cadDrawingAssertControlOwner,cadDrawingCreateControlSelection,
  type CadDrawingControlRef,type CadDrawingControlSelection,
} from './cadDrawingControlSelection';
import {
  cadDrawingControlHistorySnapshot,cadDrawingControlOwnerSnapshot,
  cadDrawingAcknowledgeControlCommit,cadDrawingObserveControlCommit,
  type CadDrawingCommittedControlOwner,type CadDrawingControlCommitCandidate,
} from './cadDrawingControlCommit';
import {cadDrawingValidatePoint,cadValidateDrawingDocument} from './cadDrawingDocument';
import type {CadDrawingDuplicateOptions} from './cadDrawingOperations';
import {
  cadDrawingDeleteVertices,cadDrawingDuplicateVertices,
  type CadDrawingVertexFragmentsResult,
} from './cadDrawingVertexFragments';

export type CadDrawingControlVertexEditKind='delete-vertices'|'duplicate-vertices';
export type CadDrawingControlRecord=Pick<CadDrawingControlSelection,'editEntityIds'|'controls'|'revision'>;
export type CadDrawingControlVertexEditCandidate=CadDrawingControlCommitCandidate&{
  kind:CadDrawingControlVertexEditKind;
  coreResult:CadDrawingVertexFragmentsResult;
  editEntityIdsAfter:string[];
  controlsAfter:CadDrawingControlRef[];
  controlMapsKey:string;
};
const label='Vertex edit publication';
function fail(message:string):never {
  throw Error(label+': '+message);
}
function controlMapsKey(kind:CadDrawingControlVertexEditKind,result:CadDrawingVertexFragmentsResult){
  return JSON.stringify([kind,result.editEntityIdsAfter,result.controlsAfter,result.createdEntityIds,result.removedEntityIds,result.retiredDimensionIds,result.changed]);
}
function selectionKey(selection:CadDrawingControlSelection){
  return JSON.stringify([selection.editEntityIds,selection.controls,selection.revision]);
}
function assertResult(candidate:CadDrawingControlVertexEditCandidate){
  const result=candidate.coreResult;
  const source=candidate.sourceSelection,preparedSource=result.sourceSelection;
  cadDrawingAssertControlOwner(source,source.owner,source.revision);
  cadDrawingAssertControlOwner(preparedSource,source.owner,source.revision);
  if(selectionKey(preparedSource)!==selectionKey(source)
    ||JSON.stringify(cadValidateDrawingDocument(source.owner.document))!==candidate.sourceDocumentKey){
    fail('prepared source selection or document changed');
  }
  if(!result.changed||result.document!==candidate.document
    ||result.documentKey!==candidate.documentKey||result.sourceDocumentKey!==candidate.sourceDocumentKey
    ||controlMapsKey(candidate.kind,result)!==candidate.controlMapsKey
    ||JSON.stringify(result.editEntityIdsAfter)!==JSON.stringify(candidate.editEntityIdsAfter)
    ||JSON.stringify(result.controlsAfter)!==JSON.stringify(candidate.controlsAfter)
    ||JSON.stringify(cadValidateDrawingDocument(candidate.document))!==candidate.documentKey){
    fail('prepared geometry or control maps changed');
  }
}

export async function cadDrawingControlVertexEditCandidateAsync(
  selection:CadDrawingControlSelection,
  owner:CadDrawingCommittedControlOwner,
  expectedRevision:number,
  kind:CadDrawingControlVertexEditKind,
  options:CadDrawingDuplicateOptions,
  runtime:{signal?:AbortSignal;yieldControl?:()=>Promise<void>}={},
):Promise<CadDrawingControlVertexEditCandidate>{
  const signal=runtime.signal,yieldControl=runtime.yieldControl;
  const check=()=>signal?.throwIfAborted();
  check();
  if(kind!=='delete-vertices'&&kind!=='duplicate-vertices')fail('unknown vertex edit');
  if(!options||typeof options.allocateId!=='function')fail('vertex editing requires an ID allocator');
  if(kind==='delete-vertices'&&options.delta!==undefined)fail('vertex deletion does not take a translation');
  const allocation=options.allocateId,deltaKey=JSON.stringify(options.delta);
  const capturedOptions={allocateId:allocation,...(options.delta!==undefined?{delta:cadDrawingValidatePoint(options.delta)}:{})};
  cadDrawingAssertControlOwner(selection,owner,expectedRevision);
  if(expectedRevision===Number.MAX_SAFE_INTEGER||owner.committedGeneration===Number.MAX_SAFE_INTEGER)fail('revision/generation exhausted');
  const sourceHistoryContext=cadDrawingControlHistorySnapshot(owner,label);
  const sourceSelection=cadDrawingCreateControlSelection(owner,selection.editEntityIds,selection.controls,selection.revision);
  const sourceDocumentKey=JSON.stringify(cadValidateDrawingDocument(owner.document));
  const selectedKey=selectionKey(selection);
  const checkRequest=()=>{
    check();
    cadDrawingAssertControlOwner(sourceSelection,owner,expectedRevision);
    cadDrawingAssertControlOwner(selection,owner,expectedRevision);
    if(JSON.stringify(cadValidateDrawingDocument(owner.document))!==sourceDocumentKey)fail('source document changed while preparing');
    const currentHistory=cadDrawingControlHistorySnapshot(owner,label);
    if(currentHistory.scopeId!==sourceHistoryContext.scopeId||currentHistory.entryId!==sourceHistoryContext.entryId
      ||currentHistory.navigationVersion!==sourceHistoryContext.navigationVersion)fail('vertex edit history changed while preparing');
    if(selectionKey(selection)!==selectedKey)fail('vertex control selection changed while preparing');
    if(options.allocateId!==allocation||JSON.stringify(options.delta)!==deltaKey)fail('vertex edit options changed while preparing');
  };
  await(yieldControl??(()=>Promise.resolve()))();
  checkRequest();
  const result=kind==='delete-vertices'
    ?cadDrawingDeleteVertices(sourceSelection,owner,expectedRevision,capturedOptions)
    :cadDrawingDuplicateVertices(sourceSelection,owner,expectedRevision,capturedOptions);
  checkRequest();
  if(!result.changed)fail('select vertices before editing');
  if(result.sourceDocumentKey!==sourceDocumentKey)fail('prepared edit used a different source document');
  return{
    commitState:'prepared',...(signal?{abortSignal:signal}:{}),kind,
    sourceSelection,sourceHistoryContext,document:result.document,
    documentKey:result.documentKey,sourceDocumentKey:result.sourceDocumentKey,
    coreResult:result,editEntityIdsAfter:[...result.editEntityIdsAfter],
    controlsAfter:result.controlsAfter.map(ref=>({...ref})),controlMapsKey:controlMapsKey(kind,result),
    acknowledgement:{owner:cadDrawingControlOwnerSnapshot(owner,label),documentAccepted:false,targetEntryId:null},
  };
}

/** The controller rechecks the live selection and source before its unique
 * history commit. Geometry preparation alone cannot acknowledge that commit. */
export function cadDrawingAssertControlVertexEditCandidate(
  candidate:CadDrawingControlVertexEditCandidate,
  owner:CadDrawingCommittedControlOwner,
  liveSelection:CadDrawingControlSelection,
):CadDrawingVertexFragmentsResult{
  candidate.abortSignal?.throwIfAborted();
  if(candidate.commitState!=='prepared')fail('the prepared token has already been consumed');
  const source=candidate.sourceSelection;
  cadDrawingAssertControlOwner(source,owner,source.revision);
  cadDrawingAssertControlOwner(liveSelection,owner,source.revision);
  const context=cadDrawingControlHistorySnapshot(owner,label);
  if(selectionKey(liveSelection)!==selectionKey(source)
    ||context.scopeId!==candidate.sourceHistoryContext.scopeId
    ||context.entryId!==candidate.sourceHistoryContext.entryId
    ||context.navigationVersion!==candidate.sourceHistoryContext.navigationVersion
    ||JSON.stringify(cadValidateDrawingDocument(owner.document))!==candidate.sourceDocumentKey){
    fail('the source selection or history changed');
  }
  assertResult(candidate);
  return candidate.coreResult;
}

export function cadDrawingAcknowledgeControlVertexEditCommit(candidate:CadDrawingControlVertexEditCandidate,accepted:boolean):CadDrawingControlVertexEditCandidate{
  return{...candidate,...cadDrawingAcknowledgeControlCommit(candidate,accepted,label)};
}
export function cadDrawingObserveControlVertexEditCandidate(candidate:CadDrawingControlVertexEditCandidate,owner:CadDrawingCommittedControlOwner):CadDrawingControlVertexEditCandidate{
  const observed=cadDrawingObserveControlCommit(candidate,owner,label);
  return observed===candidate?candidate:{...candidate,...observed};
}
export function cadDrawingPublishControlVertexEditCandidate(candidate:CadDrawingControlVertexEditCandidate,owner:CadDrawingCommittedControlOwner):CadDrawingControlRecord{
  const observed=cadDrawingObserveControlVertexEditCandidate(candidate,owner);
  const acknowledgement=observed.acknowledgement;
  if(!acknowledgement.documentAccepted||acknowledgement.targetEntryId===null
    ||acknowledgement.owner.historyEntryId!==acknowledgement.targetEntryId
    ||acknowledgement.owner.committedGeneration<=candidate.sourceSelection.owner.committedGeneration){
    fail('wait for actual accepted drawing and new history entry');
  }
  assertResult(candidate);
  if(JSON.stringify(cadValidateDrawingDocument(owner.document))!==candidate.documentKey)fail('accepted geometry differs from the prepared edit');
  const revision=candidate.sourceSelection.revision+1;
  if(!candidate.editEntityIdsAfter.length){
    if(candidate.controlsAfter.length)fail('an empty edit cohort cannot retain controls');
    return{editEntityIds:[],controls:[],revision};
  }
  return cadDrawingCreateControlSelection(owner,candidate.editEntityIdsAfter,candidate.controlsAfter,revision);
}
