import {cadDrawingControlHistorySnapshot,cadDrawingControlOwnerSnapshot,cadDrawingAcknowledgeControlCommit,cadDrawingObserveControlCommit,type CadDrawingControlHistoryContext,type CadDrawingCommittedControlOwner} from './cadDrawingControlCommit';
export type {CadDrawingControlHistoryContext,CadDrawingCommittedControlOwner} from './cadDrawingControlCommit';
import {cadDrawingCreateControlSelection,cadDrawingAssertControlOwner,type CadDrawingControlSelection,type CadDrawingControlOwner,type CadDrawingControlRef,type CadDrawingControlFPlan as FPlan} from './cadDrawingControlSelection';
import {cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity} from './cadDrawingDocument';
import {cadDrawingConnectEndpointsAsync,type CadDrawingConnectEndpointsResult} from './cadDrawingConnectEndpoints';
import {cadDrawingSetClosed,type CadDrawingTopologyResult} from './cadDrawingTopology';
import {cadDrawingArcPoint} from './cadDrawingArc';
export type CadDrawingControlFCandidate={
 commitState:'prepared'|'accepted'|'rejected';abortSignal?:AbortSignal;kind:'connect'|'close';sourceSelection:CadDrawingControlSelection;sourceHistoryContext:CadDrawingControlHistoryContext;
 document:CadDrawingDocument;documentKey:string;sourceDocumentKey:string;sourceSelectionKey:string;sourcePlanKey:string;editEntityIdsAfter:string[];controlsAfter:CadDrawingControlRef[];resultEntitySignature:string;
 coreResult:{kind:'connect';result:CadDrawingConnectEndpointsResult}|{kind:'close';result:CadDrawingTopologyResult};
 acknowledgement:{owner:CadDrawingCommittedControlOwner;documentAccepted:boolean;targetEntryId:string|null};
};
function fail(message:string):never{throw Error('F publication: '+message);}
function key(document:CadDrawingDocument){return JSON.stringify(cadValidateDrawingDocument(document));}
function history(owner:CadDrawingCommittedControlOwner){return cadDrawingControlHistorySnapshot(owner,'F publication');}
function ownerSnapshot(owner:CadDrawingCommittedControlOwner){return cadDrawingControlOwnerSnapshot(owner,'F publication');}
function selectionKey(selection:CadDrawingControlSelection){
 return JSON.stringify([selection.editEntityIds,selection.controls,selection.revision]);
}
function endpoint(entity:CadDrawingEntity,ref:CadDrawingControlRef):'start'|'end'{
 if(entity.kind==='point'){if(ref.kind!=='vertex'||ref.index!==0)fail('point requires its persistent control');return 'start';}
 if(entity.kind==='arc'){if(ref.kind!=='arc-endpoint')fail('analytic endpoint required');return ref.endpoint;}
 if(ref.kind!=='vertex'||entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path')fail('persistent endpoint required');if(entity.kind!=='line'&&entity.closed)fail('closed paths have no open endpoints');const n=entity.kind==='line'?2:entity.points.length;if(ref.index===0)return'start';if(ref.index===n-1)return'end';return fail('selected interior controls cannot be filtered out');
}
/** editEntityIds are the complete edit cohort, not the highlighted operation
 * targets. Two selected refs determine F; other valid participants remain. */
export function cadDrawingControlFPlan(selection:CadDrawingControlSelection,currentOwner:CadDrawingControlOwner,expectedRevision:number):FPlan{
 const entities=cadDrawingAssertControlOwner(selection,currentOwner,expectedRevision);if(selection.controls.length!==2)fail('exactly two highlighted endpoint controls are required');const byId=new Map(entities.map(e=>[e.id,e])),a=selection.controls[0]!,b=selection.controls[1]!,first=byId.get(a.entityId)!,second=byId.get(b.entityId)!,firstEndpoint=endpoint(first,a),secondEndpoint=endpoint(second,b);
 if(first.kind==='point'&&second.kind!=='point')return{kind:'connect',ids:[second.id,first.id],options:{firstEndpoint:secondEndpoint,secondEndpoint:firstEndpoint,close:false}};
 if(first.id!==second.id)return{kind:'connect',ids:[first.id,second.id],options:{firstEndpoint,secondEndpoint,close:false}};
 if(first.kind!=='polyline'&&first.kind!=='path'||a.kind!=='vertex'||b.kind!=='vertex'||firstEndpoint===secondEndpoint||first.points.length<(first.kind==='path'?2:3))fail('same-owner F requires eligible open path ends');return{kind:'close',entityId:first.id,indices:[a.index,b.index]};
}
function dedup(controls:CadDrawingControlRef[]){const seen=new Set<string>(),result:CadDrawingControlRef[]=[];for(let i=controls.length-1;i>=0;i--){const ref=controls[i]!,k=JSON.stringify(ref);if(!seen.has(k)){seen.add(k);result.push(ref);}}return result.reverse();}
function sourcePoint(selection:CadDrawingControlSelection,ref:CadDrawingControlRef){const e=selection.owner.document.entities.find(e=>e.id===ref.entityId)!;if(ref.kind==='arc-endpoint'&&e.kind==='arc')return cadDrawingArcPoint(e,ref.endpoint==='start'?0:1);if(ref.kind==='vertex'&&e.kind==='point')return e.position;if(ref.kind==='vertex'&&e.kind==='line')return ref.index===0?e.start:e.end;if(ref.kind==='vertex'&&(e.kind==='polyline'||e.kind==='path'))return e.points[ref.index]!;return fail('invalid source control');}
function mappedControls(selection:CadDrawingControlSelection,tag:CadDrawingControlFCandidate['coreResult']){
 const result=tag.result,target=result.document.entities.find(e=>e.id===result.entityId);if(!target||target.kind!=='line'&&target.kind!=='polyline'&&target.kind!=='path')fail('target must have real persistent vertices');
 const targetPoints=target.kind==='line'?[target.start,target.end]:target.points;
 return dedup(selection.controls.map((ref):CadDrawingControlRef=>{let index:number;
  if(tag.kind==='close'){if(ref.kind!=='vertex')fail('close requires persistent vertices');const mapped=tag.result.vertexMappings[ref.index];if(mapped===null||mapped===undefined)fail('selected close vertex removed without alias');index=mapped;}
  else if(ref.kind==='vertex'){const mapping=tag.result.vertexMappings[ref.entityId];if(!mapping||!Object.hasOwn(mapping,ref.index))fail('missing source control mapping');index=mapping[ref.index]!;}
  else{const mapping=tag.result.edgeMappings[ref.entityId]?.[0];if(!mapping||!mapping.edgeIndices.length)fail('missing analytic endpoint mapping');index=ref.endpoint==='start'?mapping.edgeIndices[0]!+Number(mapping.reversed):mapping.edgeIndices[mapping.edgeIndices.length-1]!+Number(!mapping.reversed);}
  if(!Number.isInteger(index)||index<0||index>=targetPoints.length)fail('mapped handle out of range');const p=sourcePoint(selection,ref),q=targetPoints[index]!;if(p[0]!==q[0]||p[1]!==q[1])fail('mapped control lost its exact source coordinate');return{entityId:target.id,kind:'vertex',index};
 }));
}
function closeCandidate(document:CadDrawingDocument,entityId:string):CadDrawingTopologyResult{
 const e=document.entities.find(e=>e.id===entityId)!;
 // Explicit representation bridge, not a relaxed old single-replacement port.
 if(e.kind==='polyline'&&e.points.length===3&&e.points[0]![0]===e.points[2]![0]&&e.points[0]![1]===e.points[2]![1])return cadDrawingSetClosed({...document,entities:document.entities.map(item=>item.id===entityId?{...e,kind:'path',bulges:[0,0]}:item)},entityId,true);
 return cadDrawingSetClosed(document,entityId,true);
}
function unchanged(source:CadDrawingDocument,candidate:CadDrawingDocument,targets:readonly string[]){
 const ids=new Set(targets),left=cadValidateDrawingDocument(source),right=cadValidateDrawingDocument(candidate),metadata=(d:CadDrawingDocument)=>JSON.stringify({...d,entities:[],dimensions:[]});if(metadata(left)!==metadata(right))fail('candidate changed metadata outside F');const survivors=left.entities.filter(e=>!ids.has(e.id)),actual=right.entities.filter(e=>!ids.has(e.id));if(JSON.stringify(survivors)!==JSON.stringify(actual))fail('unselected edit participants or unrelated geometry changed');const oldDims=left.dimensions.filter(d=>!ids.has(d.entityId)),newDims=right.dimensions.filter(d=>!ids.has(d.entityId)),dimensionIds=new Set(right.dimensions.map(d=>d.id));if(JSON.stringify(oldDims)!==JSON.stringify(newDims)||left.dimensions.length!==right.dimensions.length||left.dimensions.some(d=>!dimensionIds.has(d.id)))fail('unrelated dimensions changed or old dimensions removed');
}
/** PREPARE only: true geometry/maps, no history ID and no claim that the
 * controller accepted candidate.document. Recheck live source owner/revision
 * immediately before the unique consumed commit callback. */
export async function cadDrawingControlFCandidateAsync(selection:CadDrawingControlSelection,currentOwner:CadDrawingCommittedControlOwner,expectedRevision:number,runtime:{signal?:AbortSignal;yieldControl?:()=>Promise<void>}={}):Promise<CadDrawingControlFCandidate>{
 const signal=runtime.signal,yieldControl=runtime.yieldControl;
 const check=()=>{if(signal?.aborted)throw new DOMException('F preparation cancelled','AbortError');};check();const plan=cadDrawingControlFPlan(selection,currentOwner,expectedRevision),sourceHistoryContext=history(currentOwner);if(expectedRevision===Number.MAX_SAFE_INTEGER||currentOwner.committedGeneration===Number.MAX_SAFE_INTEGER)fail('revision/generation exhausted');
 const sourceSelection=cadDrawingCreateControlSelection(currentOwner,selection.editEntityIds,selection.controls,selection.revision),sourceDocument=cadValidateDrawingDocument(currentOwner.document),sourceDocumentKey=key(sourceDocument);let coreResult:CadDrawingControlFCandidate['coreResult'];
 const selectedKey=selectionKey(selection),sourcePlanKey=JSON.stringify(plan);
 const checkRequest=()=>{
  check();
  cadDrawingAssertControlOwner(sourceSelection,currentOwner,expectedRevision);
  cadDrawingAssertControlOwner(selection,currentOwner,expectedRevision);
  if(key(currentOwner.document)!==sourceDocumentKey)fail('source document changed while preparing');
  if(selectionKey(selection)!==selectedKey)fail('source control selection changed while preparing');
  if(JSON.stringify(history(currentOwner))!==JSON.stringify(sourceHistoryContext))fail('source history changed while preparing');
 };
 checkRequest();
 if(plan.kind==='connect')coreResult={kind:'connect',result:await cadDrawingConnectEndpointsAsync(sourceDocument,plan.ids,plan.options,{signal,yieldControl})};
 else{await(yieldControl??(()=>Promise.resolve()))();check();coreResult={kind:'close',result:closeCandidate(sourceDocument,plan.entityId)};}
 checkRequest();const document=coreResult.result.document,target=document.entities.find(e=>e.id===coreResult.result.entityId)!;
 const editEntityIdsAfter=coreResult.kind==='connect'?sourceSelection.editEntityIds.filter(id=>!coreResult.result.consumedEntityIds.includes(id)):sourceSelection.editEntityIds.slice(),controlsAfter=mappedControls(sourceSelection,coreResult);unchanged(sourceDocument,document,plan.kind==='connect'?plan.ids:[plan.entityId]);
 return{commitState:'prepared',...(signal?{abortSignal:signal}:{}),kind:coreResult.kind,sourceSelection,sourceHistoryContext,document,documentKey:key(document),sourceDocumentKey,sourceSelectionKey:selectedKey,sourcePlanKey,editEntityIdsAfter,controlsAfter,resultEntitySignature:JSON.stringify(target),coreResult,acknowledgement:{owner:ownerSnapshot(currentOwner),documentAccepted:false,targetEntryId:null}};
}
function assertPlannedResult(candidate:CadDrawingControlFCandidate,plan:FPlan){
 const expectedId=plan.kind==='connect'?plan.ids[0]:plan.entityId;
 if(candidate.coreResult.kind!==plan.kind||candidate.coreResult.result.entityId!==expectedId)fail('prepared target changed before publication');
 const consumed=plan.kind==='connect'?[plan.ids[1]]:[];
 if(plan.kind==='connect'&&(candidate.coreResult.kind!=='connect'||JSON.stringify(candidate.coreResult.result.consumedEntityIds)!==JSON.stringify(consumed)))fail('prepared consumed entities changed before publication');
 const expectedIds=candidate.sourceSelection.editEntityIds.filter(id=>!consumed.includes(id));
 if(JSON.stringify(candidate.editEntityIdsAfter)!==JSON.stringify(expectedIds))fail('prepared edit cohort changed before publication');
}
/** The unique controller callback rechecks the complete live source immediately
 * before committing. Matching participant signatures alone cannot detect an
 * unrelated in-place drawing edit made while geometry preparation yielded. */
export function cadDrawingAssertControlFCandidate(candidate:CadDrawingControlFCandidate,currentOwner:CadDrawingCommittedControlOwner,liveSelection:CadDrawingControlSelection):CadDrawingControlFCandidate['coreResult']{
 candidate.abortSignal?.throwIfAborted();
 if(candidate.commitState!=='prepared')fail('the prepared token has already been consumed');
 const source=candidate.sourceSelection;
 cadDrawingAssertControlOwner(source,currentOwner,source.revision);
 cadDrawingAssertControlOwner(liveSelection,currentOwner,source.revision);
 if(selectionKey(source)!==candidate.sourceSelectionKey
  ||selectionKey(liveSelection)!==candidate.sourceSelectionKey
  ||JSON.stringify(history(currentOwner))!==JSON.stringify(candidate.sourceHistoryContext)
  ||key(currentOwner.document)!==candidate.sourceDocumentKey){
  fail('source drawing, control selection or history changed before commit');
 }
 const plan=cadDrawingControlFPlan(liveSelection,currentOwner,liveSelection.revision);
 if(JSON.stringify(plan)!==candidate.sourcePlanKey
  ||plan.kind!==candidate.kind||candidate.coreResult.kind!==candidate.kind
  ||candidate.coreResult.result.document!==candidate.document
  ||key(candidate.document)!==candidate.documentKey){
  fail('prepared geometry changed before commit');
 }
 assertPlannedResult(candidate,plan);
 const target=candidate.document.entities.find(entity=>entity.id===candidate.coreResult.result.entityId);
 if(!target||JSON.stringify(target)!==candidate.resultEntitySignature
  ||JSON.stringify(mappedControls(source,candidate.coreResult))!==JSON.stringify(candidate.controlsAfter)){
  fail('prepared result or control maps changed before commit');
 }
 return candidate.coreResult;
}
/** Only the caller's unique commit callback supplies this actual boolean.
 * False/throw/cancel permanently discards the live token and aborts its signal.
 * Immutable pure helpers cannot retroactively invalidate caller-retained old
 * branches; the committed caller owns their irreversible lifecycle. */
export function cadDrawingAcknowledgeControlFCommit(candidate:CadDrawingControlFCandidate,accepted:boolean):CadDrawingControlFCandidate{
 return{...candidate,...cadDrawingAcknowledgeControlCommit(candidate,accepted,'F publication')};
}
/** Observe EVERY committed ACK transition consecutively, never speculative
 * render state. Any rejection permanently invalidates the caller's pending
 * token. Candidate-equivalent clones and split doc/history ACKs are allowed;
 * missing generations and owner/navigation ABA cannot revive old work. */
export function cadDrawingObserveControlFCandidate(candidate:CadDrawingControlFCandidate,actualOwner:CadDrawingCommittedControlOwner):CadDrawingControlFCandidate{
 const observed=cadDrawingObserveControlCommit(candidate,actualOwner,'F publication');
 return observed===candidate?candidate:{...candidate,...observed};
}
/** PUBLISH after actual props expose the ready new history entry and accepted
 * drawing. recordDraftAnnotations validates/clones: canonical full equality and
 * actual kind/signature are mandatory BEFORE explicit reference rebinding. */
export function cadDrawingPublishControlFCandidate(candidate:CadDrawingControlFCandidate,actualOwner:CadDrawingCommittedControlOwner):CadDrawingControlSelection{
 if(selectionKey(candidate.sourceSelection)!==candidate.sourceSelectionKey)fail('prepared source controls changed before publication');
 const plan=cadDrawingControlFPlan(candidate.sourceSelection,candidate.sourceSelection.owner,candidate.sourceSelection.revision);
 if(JSON.stringify(plan)!==candidate.sourcePlanKey)fail('prepared source plan changed before publication');
 assertPlannedResult(candidate,plan);
 const observed=cadDrawingObserveControlFCandidate(candidate,actualOwner),ack=observed.acknowledgement;if(!ack.documentAccepted||ack.targetEntryId===null||ack.owner.historyEntryId!==ack.targetEntryId||ack.owner.committedGeneration<=candidate.sourceSelection.owner.committedGeneration)fail('wait for actual accepted drawing and new history entry');const actualCanonical=cadValidateDrawingDocument(actualOwner.document);if(key(candidate.document)!==candidate.documentKey||JSON.stringify(actualCanonical)!==candidate.documentKey)fail('full candidate and accepted document differ');const actualEntity=actualCanonical.entities.find(e=>e.id===candidate.coreResult.result.entityId);if(!actualEntity||JSON.stringify(actualEntity)!==candidate.resultEntitySignature)fail('actual accepted kind/signature differs');
 const rebound:CadDrawingControlFCandidate['coreResult']=candidate.coreResult.kind==='connect'?{kind:'connect',result:{...candidate.coreResult.result,document:actualOwner.document}}:{kind:'close',result:{...candidate.coreResult.result,document:actualOwner.document}};const mapped=mappedControls(candidate.sourceSelection,rebound);if(JSON.stringify(mapped)!==JSON.stringify(candidate.controlsAfter))fail('candidate control maps changed');return cadDrawingCreateControlSelection(actualOwner,candidate.editEntityIdsAfter,mapped,candidate.sourceSelection.revision+1);
}
