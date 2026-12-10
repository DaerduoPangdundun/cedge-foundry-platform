import type {ProjectObjectEditJournalEntry} from "../platform/projects/model/platform_project_object_edit_journal.js";
import {projectObjectEditDigest} from "../platform/projects/model/platform_project_object_edit_journal.js";
import type {MachineryObjectStateInterval as MachineryObjectEditProjectionRow, MachineryObjectStateProjection as MachineryObjectEditProjection} from "#shared/machinery";
export type {MachineryObjectStateInterval as MachineryObjectEditProjectionRow, MachineryObjectStateProjection as MachineryObjectEditProjection} from "#shared/machinery";

/**
 * Compile committed Object changes into known state intervals. Sequence establishes
 * order; missing source commits split all active histories. A pre-existing Object
 * never acquires an invented creation time. Deletion closes an interval without
 * inventing a business state. Full-cycle metrics must select historyComplete rows.
 */
export function projectMachineryObjectEdits(input:{
  projectId:string;datasetResourceId:string;objectTypeId:string;identityPropertyId:string;statePropertyId:string;
  headTransactionId:string;entries:readonly ProjectObjectEditJournalEntry[];
  /** Server-owned gate checks the current source row and both historical sides.
   * Denial splits only this Object's evidence before any path/duration is derived. */
  authorizeChange?:(change:ProjectObjectEditJournalEntry["commit"]["changes"][number],entry:ProjectObjectEditJournalEntry)=>boolean;
}):MachineryObjectEditProjection {
  if(Object.entries(input).some(([key,value])=>!["entries","authorizeChange"].includes(key)&&(typeof value!=="string"||!value.trim())))throw new Error("Explicit Object projection scope is required");
  const rows:MachineryObjectEditProjectionRow[]=[];
  type Case = {rows:MachineryObjectEditProjectionRow[];complete:boolean;alive:boolean | null;epoch:number;state:string | null};
  const cases=new Map<string,Case>();
  let epoch=0,gaps=0,previous:string | undefined,sequence=0,outputBytes=0,accessFiltered=false;
  const gap=()=>{epoch++;gaps++;for(const item of cases.values()){item.complete=false;const last=item.rows.at(-1);if(last)last.isLatest=false;}};
  const state=(properties:Record<string,unknown>|null,objectId:string):string|null=>{
    if(properties===null)return null;
    if(String(properties[input.identityPropertyId]??"")!==objectId)throw new Error("Object history identity mapping is inconsistent");
    const value=properties[input.statePropertyId];
    if(typeof value!=="string"||!value.trim())throw new Error("Object history lacks the published state property");
    return value;
  };
  for(const entry of input.entries){
    const commit=entry.commit;
    if(!Number.isSafeInteger(entry.sequence)||entry.sequence<=sequence)throw new Error("Object journal sequence must advance");
    if(commit.projectId!==input.projectId||commit.datasetResourceId!==input.datasetResourceId)throw new Error("Object journal scope mismatch");
    sequence=entry.sequence;
    if(previous!==undefined&&previous!==commit.previousTransactionId)gap();
    previous=commit.transactionId;
    if(commit.objectTypeId!==input.objectTypeId||!commit.historyEnabled||commit.storedProperties!=="all") {gap();continue;}
    if(!Number.isFinite(Date.parse(commit.committedAt)))throw new Error("Object journal timestamp is invalid");
    if(new Set(commit.changes.map(change=>change.objectId)).size!==commit.changes.length)throw new Error("Duplicate Object change in one commit");
    for(const change of commit.changes){
      if(!change.objectId.trim())throw new Error("Object history requires a nonempty identity");
      if(input.authorizeChange && !input.authorizeChange(change,entry)) {
        accessFiltered=true;
        const item=cases.get(change.objectId)??{rows:[],complete:false,alive:null,epoch:-1,state:null};
        item.complete=false;item.alive=null;item.epoch=-1;item.state=null;
        const last=item.rows.at(-1);if(last)last.isLatest=false;
        cases.set(change.objectId,item);
        continue;
      }
      const before=state(change.before,change.objectId),after=state(change.after,change.objectId);
      if(before===null&&after===null)throw new Error("Object journal change has neither before nor after evidence");
      let item=cases.get(change.objectId);
      // An identity reused after deletion is a different lifetime. Its history
      // stays explicitly incomplete until a lifecycle-aware process ID is configured.
      if(!item){item={rows:[],complete:before===null,alive:before!==null,epoch,state:before};cases.set(change.objectId,item);}
      if(item.epoch===epoch&&item.state!==before)throw new Error("Object state continuity contradicts the source journal");
      const last=item.rows.at(-1);
      if(last&&Date.parse(commit.committedAt)<Date.parse(last.timestamp))throw new Error("Object commit time moved backwards; no duration was inferred");
      if(before===null&&item.rows.length){item.complete=false;item.epoch=-1;}
      const contiguous=item.epoch===epoch;
      if(!contiguous)item.complete=false;
      if(before===after){item.state=after;item.alive=after!==null;continue;}
      if(last){last.isLatest=false;if(contiguous)last.durationMillis=Date.parse(commit.committedAt)-Date.parse(last.timestamp);}
      item.alive=after!==null;item.state=after;item.epoch=epoch;
      if(after===null)continue;
      const segmentId=contiguous&&last?last.historySegmentId:projectObjectEditDigest([input.projectId,input.datasetResourceId,commit.transactionId,change.objectId,"segment"]);
      const path=contiguous?item.rows.filter(row=>row.historySegmentId===segmentId).map(row=>row.newState):[];
      const row:MachineryObjectEditProjectionRow={
        logId:`object-process-log-${projectObjectEditDigest([input.projectId,input.datasetResourceId,input.objectTypeId,input.statePropertyId,commit.transactionId,change.objectId])}`,
        processId:change.objectId,oldState:before??"",newState:after,timestamp:commit.committedAt,isLatest:true,durationMillis:null,
        path:JSON.stringify([...path,after]),actionTypeRid:commit.actionTypeId,owningRid:commit.transactionId,
        sourceTransactionId:commit.transactionId,sourceSequence:entry.sequence,sourceActor:commit.actor,
        historyComplete:false,historySegmentId:segmentId};
      outputBytes+=Buffer.byteLength(JSON.stringify(row));
      if(outputBytes>128*1024*1024)throw new Error("Object process-log output exceeds the build memory budget; no truncated output was produced");
      item.rows.push(row);rows.push(row);
    }
  }
  if(input.headTransactionId!==previous)gap();
  for(const item of cases.values())for(const row of item.rows)row.historyComplete=item.complete;
  const observedCases=[...cases.values()].filter(item=>!input.authorizeChange || item.rows.length>0);
  return {rows,coverage:{source:"governed_object_edits",transactionCount:input.entries.length,gapCount:gaps,accessFiltered,
    completeProcessCount:observedCases.filter(item=>item.complete).length,
    incompleteProcessCount:observedCases.filter(item=>!item.complete).length,
    deletedProcessCount:observedCases.filter(item=>item.alive===false).length,
    firstSequence:input.entries[0]?.sequence??null,lastSequence:input.entries.at(-1)?.sequence??null,
    headTransactionId:input.headTransactionId}};
}
