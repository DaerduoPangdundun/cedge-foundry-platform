import {createHash} from "node:crypto";
import type {ToolResultRecord} from "#shared";
import type {FreeApplicationTaskSummary} from "#shared/applications";
import type {FreeApplicationLegacyQuery,PlatformFreeApplicationHistoryPersistence} from "../../../core/persistence/platform_free_application_history_persistence.js";
import {HttpRouteError} from "../../../http/route_helpers.js";

export const HISTORY_QUERY_MAX_CANDIDATES=2048,HISTORY_QUERY_MAX_METADATA_BYTES=8*1024*1024;
// Preserve every non-sensitive CAD query selector/filter before deciding whether a draft can reproduce it.
export const HISTORY_QUERY_INPUT_KEYS=["actor","agentId","operation","table","sourceScope","sourceResourceId","fileId","drawingId","drawingQuery",
 "offset","blockedOffset","limit","blockedLimit","fieldNames","expectedSnapshotId","metricKind","candidateSource","candidateLabel","quantityUnit",
 "minQuantity","maxQuantity","minQuantityInclusive","maxQuantityInclusive","layer","entityType","containerName","containerType","definitionName",
 "quantityScope","calculation","sourceUnitCode","normalizedUnit","specKind","annotationText","textContains","targetEntityType","fileName","evidenceId",
 "layoutName","layoutKind","viewportNumber","isOn","isClipped","handle","entityIds","annotationHandle","annotationEntityId",
 "expectedSourceSha256","pageNumber","rotation","previewMode"] as const;
// Server execution identity and configuration are never copied into public history summaries.
export const HISTORY_QUERY_CONTEXT_KEYS=["projectId","resourceId","resourceType","organizationId","spaceId","projectBinding","applicationBinding",
 "actorGroups","actorPermissions","actorMarkingIds","principalSource","sessionId","agentSessionId","cadToolConfiguration","toolConfig","configuration","previewFirst"] as const;
export function freeApplicationHistoryRepeatable(record:ToolResultRecord,unknownQueryFields=false):boolean{
 if(unknownQueryFields||record.tool.name!=="agent.cad")return false;
 const input=record.input as Record<string,unknown>,known=new Set<string>([...HISTORY_QUERY_INPUT_KEYS,...HISTORY_QUERY_CONTEXT_KEYS]);
 if(Object.keys(input).some(key=>!known.has(key)))return false;
 const allowed=new Set(["actor","agentId","operation","sourceScope","sourceResourceId","fileId","drawingId","drawingQuery","offset","blockedOffset",
  "limit","blockedLimit","expectedSnapshotId","expectedSourceSha256",...HISTORY_QUERY_CONTEXT_KEYS]);
 if(input.expectedSourceSha256!==undefined&&(typeof input.expectedSourceSha256!=="string"||!/^[a-f0-9]{64}$/u.test(input.expectedSourceSha256)))return false;
 if(input.operation==="boq_candidates"){
  if(input.candidateSource!==undefined&&!["all_supported","takeoff_summary","radial_geometry_candidates","electrical_parts_list","electrical_schematic","electrical_review"].includes(String(input.candidateSource)))return false;
  if(input.quantityUnit!==undefined&&!["m","m²"].includes(String(input.quantityUnit)))return false;
  if(["takeoff_summary","radial_geometry_candidates","electrical_parts_list","electrical_schematic","electrical_review"].includes(String(input.candidateSource))&&input.quantityUnit!==undefined)return false;
  allowed.add("candidateSource");allowed.add("quantityUnit");
 }else if(input.operation==="measure"){
  if(input.metricKind!==undefined&&!["length","area","count"].includes(String(input.metricKind)))return false;
  allowed.add("metricKind");allowed.add("layer");
 }else if(input.operation==="query_evidence"){
  allowed.add("table");allowed.add("layer");
  if(input.table==="entities"&&input.entityType==="MPOLYGON")allowed.add("entityType");
  if(["annotation_specs","texts"].includes(String(input.table)))allowed.add("textContains");
 }else return false;
 return Object.keys(input).every(key=>allowed.has(key)||input[key]===undefined);
}
export function normalizeFreeApplicationHistoryQuery(value:string):string{
 if(typeof value!=="string"||value.length>120)throw new HttpRouteError("invalid task history query",400);
 const normalized=value.normalize("NFKC").trim().toLowerCase();if(normalized.length>120)throw new HttpRouteError("invalid task history query",400);return normalized;
}
type Candidate=Awaited<ReturnType<NonNullable<PlatformFreeApplicationHistoryPersistence["listQueryCandidates"]>>>["candidates"][number];
export async function queryFreeApplicationHistory(options:{store:PlatformFreeApplicationHistoryPersistence;namespace:string;
 scope:FreeApplicationLegacyQuery;query:string;limit:number;cursor?:string;page?:number;binding:unknown;
 authorize:(candidate:Candidate)=>Promise<FreeApplicationTaskSummary|null>}){
 const query=normalizeFreeApplicationHistoryQuery(options.query),count=options.limit;
 if(!Number.isSafeInteger(count)||count<1||count>50)throw new HttpRouteError("invalid task history limit",400);
 if(options.page!==undefined&&(!Number.isSafeInteger(options.page)||options.page<1||!Number.isSafeInteger((options.page-1)*count)
  ||options.cursor!==undefined))throw new HttpRouteError("invalid unified task history page",400);
 if(!options.store.listQueryCandidates)throw new HttpRouteError("authorized task history search is unavailable",503);
 let continuation:{updatedAt:string;key:string}|undefined,seen=new Set<string>(),size=0,totalCandidates=0,pages=0;
 const saved=new Map<string,FreeApplicationTaskSummary>(),legacy=new Map<string,FreeApplicationTaskSummary>(),savedPrimary=new Set<string>();
 do{
  if(++pages>22)throw new HttpRouteError("task history metadata enumeration exceeds limits",413);
  const page=await options.store.listQueryCandidates(options.namespace,{...options.scope,limit:100,metadataCursor:continuation});
  if(page.candidates.length>100)throw new HttpRouteError("task history metadata page exceeds limits",413);
  for(const candidate of page.candidates){
   size+=Buffer.byteLength(JSON.stringify(candidate));if(++totalCandidates>HISTORY_QUERY_MAX_CANDIDATES||size>HISTORY_QUERY_MAX_METADATA_BYTES)
    throw new HttpRouteError("task history exceeds the bounded complete-query limit",413);
   const task=await options.authorize(candidate);if(!task)continue;
   if(candidate.kind==="saved"){saved.set(task.taskId,task);savedPrimary.add(task.primaryResultId);}else legacy.set(task.taskId,task);
  }
  continuation=page.nextCursor;if(continuation){const key=JSON.stringify(continuation);if(seen.has(key)||page.candidates.length===0)throw new HttpRouteError("task history cursor repeated or empty",413);seen.add(key);}
 }while(continuation);
 const all=[...saved.values(),...[...legacy.values()].filter(t=>!savedPrimary.has(t.primaryResultId))]
 .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)||b.taskId.localeCompare(a.taskId));
 const tasks=all.filter(t=>[t.title,t.drawing.name].some(value=>value.normalize("NFKC").toLowerCase().includes(query)));
 const fingerprint=createHash("sha256").update(JSON.stringify([options.namespace,options.scope,options.binding,query,count,all])).digest("hex");
 let offset=options.page===undefined?0:(options.page-1)*count;
 if(options.page!==undefined&&offset>0&&offset>=tasks.length)throw new HttpRouteError("task history page is no longer available; restart from the first page",409);
 if(options.cursor!==undefined){try{
  if(options.cursor.length>1024||! /^[A-Za-z0-9_-]+$/u.test(options.cursor))throw new Error();const token=JSON.parse(Buffer.from(options.cursor,"base64url").toString("utf8"));
  if(Object.keys(token).sort().join(",")!=="fingerprint,offset,version"||token.version!==1||!Number.isSafeInteger(token.offset)||token.offset<0
   ||typeof token.fingerprint!=="string"||! /^[a-f0-9]{64}$/u.test(token.fingerprint))throw new Error();
  if(token.fingerprint!==fingerprint)throw new HttpRouteError("task history changed; restart from the first page",409);offset=token.offset;
  if(offset>tasks.length||offset%count!==0)throw new Error();
 }catch(error){if(error instanceof HttpRouteError)throw error;throw new HttpRouteError("invalid unified task history cursor",400);}}
 const next=offset+count,hasNext=next<tasks.length;
 return {tasks:tasks.slice(offset,next),page:{cursor:hasNext?Buffer.from(JSON.stringify({version:1,offset:next,fingerprint})).toString("base64url"):null,
 legacyCursor:null,mode:"unified" as const,query,limit:count,offset,total:tasks.length,hasNext}};
}
