import {cadDigest} from "../cad_source.js";

const progress:Readonly<Record<string,ReadonlySet<string>>>={
  queued:new Set(["queued","running","cancel_requested","canceled","completed","failed","interrupted"]),
  running:new Set(["running","cancel_requested","canceled","completed","failed","interrupted"]),
  cancel_requested:new Set(["cancel_requested","canceled","failed","interrupted"])
};
const fields=new Set(["jobId","status","attempt","revision","createdAt","updatedAt","action","source","canCancel","canRetry","engineStopConfirmed","cancellationRequestedAt","cancellationCompletedAt","finishedAt","failure","result"]);
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
function sameJobSnapshot(previous:unknown,current:unknown):boolean{
  if(!object(previous)||!object(current)||Object.keys(previous).some(key=>!fields.has(key)))return false;
  if(!object(previous.source)||!object(current.source)||!["jobId","attempt","createdAt","action"].every(key=>Object.hasOwn(previous,key)&&Object.hasOwn(current,key)))return false;
  if(!Number.isSafeInteger(previous.revision)||Number(previous.revision)<1||!Number.isSafeInteger(current.revision)||Number(current.revision)<Number(previous.revision))return false;
  for(const key of ["jobId","attempt","createdAt","action","source"])if(cadDigest(previous[key])!==cadDigest(current[key]))return false;
  if(current.revision===previous.revision||!progress[String(previous.status)])return cadDigest(previous)===cadDigest(current);
  if(!progress[String(previous.status)]!.has(String(current.status))||previous.canCancel!==true||previous.canRetry!==false||typeof previous.engineStopConfirmed!=="boolean")return false;
  // Queued jobs have confirmed pre-dispatch stop; running jobs can have confirmed
  // native settlement while storing. This flag is neither monotone nor a result.
  if(["result","failure","finishedAt","cancellationCompletedAt"].some(key=>previous[key]!==undefined))return false;
  const created=Date.parse(String(previous.createdAt)),before=Date.parse(String(previous.updatedAt)),after=Date.parse(String(current.updatedAt));
  return [created,before,after].every(Number.isFinite)&&before>=created&&after>=before;
}
/** Called only after the ordinary native read has revalidated current caller,
 * exact source, project/resource ACL, unit policy and parser pins. It authorizes
 * the already-read progress snapshot, never substitutes a later artifact. */
export function cadJobReadSnapshotMatches(action:"get"|"list",output:Readonly<Record<string,unknown>>,fresh:Readonly<Record<string,unknown>>,jobId?:string):boolean{
  const allowed=action==="get"?["build","catalogSha256"]:["jobs","catalogSha256"];
  if(action==='get'&&Object.hasOwn(fresh,'sceneDelivery')){
    allowed.push('sceneDelivery');
    if(output.sceneDelivery!==fresh.sceneDelivery)return false;
  }
  if(Object.keys(output).length!==allowed.length||Object.keys(output).some(key=>!allowed.includes(key))||typeof output.catalogSha256!=="string"||output.catalogSha256!==fresh.catalogSha256)return false;
  if(action==="get")return object(output.build)&&output.build.jobId===jobId&&sameJobSnapshot(output.build,fresh.build);
  if(!Array.isArray(output.jobs)||!Array.isArray(fresh.jobs))return false;
  const current=new Map<string,unknown>();for(const job of fresh.jobs){if(!object(job)||typeof job.jobId!=="string"||current.has(job.jobId))return false;current.set(job.jobId,job);}
  const seen=new Set<string>();return output.jobs.every(job=>{if(!object(job)||typeof job.jobId!=="string"||seen.has(job.jobId))return false;seen.add(job.jobId);return sameJobSnapshot(job,current.get(job.jobId));});
}
