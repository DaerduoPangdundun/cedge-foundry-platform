import {createHash} from "node:crypto";
import {z} from "zod";
import type {ToolResultRecord} from "#shared";
import type {FreeApplicationHistoryScope,FreeApplicationDrawingDocumentIndexQuery,FreeApplicationDrawingDocumentIndexCandidates} from "../../../core/persistence/platform_free_application_history_persistence.js";
import {HttpRouteError,routeErrorStatus} from "../../../http/route_helpers.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "../../../presets/core/drawing_document_result_snapshot.js";

const id=z.string().min(1).max(200),sha=z.string().regex(/^[a-f0-9]{64}$/u);
const uuid=z.string().uuid(),time=z.string().datetime({precision:null});
export const freeApplicationDrawingDocumentIndexRequestSchema=z.object({sourceResourceId:id,fileId:id,expectedSourceSha256:sha,
  pageNumber:z.number().int().min(1).max(500),limit:z.number().int().min(1).max(8).default(8),cursor:z.string().min(1).max(2048).optional()}).strict();
type Request=z.infer<typeof freeApplicationDrawingDocumentIndexRequestSchema>;
const refSchema=z.object({resultId:uuid,sha256:sha,createdAt:time}).strict();
const cursorSchema=z.object({v:z.literal(1),bindingSha256:sha,revisionSha256:sha,after:z.object({createdAt:time,resultId:uuid}).strict()}).strict();
const itemSchema=z.object({resultId:uuid,sha256:sha,createdAt:time,parserProfile:z.string().min(1).max(256),parserVersion:z.string().min(1).max(64),
  recordCount:z.number().int().min(0).max(1000000),complete:z.boolean(),geometryComplete:z.boolean(),textComplete:z.boolean(),clippingComplete:z.boolean()}).strict()
  .refine(x=>!x.complete||x.geometryComplete&&x.textComplete);
export type DrawingDocumentCatalogAuthority={scope:FreeApplicationHistoryScope;sourceSizeBytes:number;identity:unknown};
type Dependencies={
  authorize:()=>Promise<DrawingDocumentCatalogAuthority>;
  query:(q:FreeApplicationDrawingDocumentIndexQuery)=>Promise<FreeApplicationDrawingDocumentIndexCandidates>;
  open:(ref:{resultId:string;sha256:string})=>Promise<ToolResultRecord>;
  reread:(resultId:string,scope:FreeApplicationHistoryScope)=>Promise<ToolResultRecord|null>;
  signal?:AbortSignal;now?:()=>number;
};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const producerResourceId=(v:unknown):string|undefined=>typeof v==="string"&&v.trim()?v.trim():undefined;
const hash=(v:unknown)=>createHash("sha256").update(canonicalApplicationJson(v)).digest("hex");
const changed=()=>new HttpRouteError("The drawing index catalog or its authority changed; refresh the first page.",409);
function cursor(value:string|undefined){
  if(value===undefined)return undefined;
  try{if(!/^[A-Za-z0-9_-]+$/u.test(value)||value.length>2048)throw new Error();
    const bytes=Buffer.from(value,"base64url");if(bytes.toString("base64url")!==value)throw new Error();
    return cursorSchema.parse(JSON.parse(bytes.toString("utf8")));
  }catch{throw new HttpRouteError("Invalid drawing index catalog cursor.",400);}
}
function candidate(record:ToolResultRecord,ref:z.infer<typeof refSchema>,q:FreeApplicationDrawingDocumentIndexQuery,sourceSizeBytes:number){
  const input=object(record.input),result=object(record.result),source=object(result.source),index=object(result.index),summary=object(index.summary),document=object(result.document);
  if(record.resultId!==ref.resultId||record.sha256!==ref.sha256||Date.parse(record.createdAt)!==Date.parse(ref.createdAt)
    ||record.projectId!==q.projectId||record.resourceId!==q.agentResourceId||record.resourceType!=="runtime-agent"
    ||record.tool.name!=="agent.inspect_drawing_document"||input.actor!==q.actor||input.agentId!==q.agentId
    ||object(input.applicationBinding).resourceId!==undefined&&object(input.applicationBinding).resourceId!==q.applicationResourceId
    ||input.operation!=="index"||result.operation!=="index"||result.kind!=="drawing_document"||result.ok!==true||result.quantityEligible!==false
    ||input.fileId!==q.fileId||input.expectedSourceSha256!==q.expectedSourceSha256||(input.pageNumber===undefined?1:input.pageNumber)!==q.pageNumber
    ||producerResourceId(input.sourceResourceId)!==undefined&&producerResourceId(input.sourceResourceId)!==q.sourceResourceId
    ||source.sourceScope!=="project_file"||source.projectId!==q.projectId||source.resourceId!==q.sourceResourceId||source.fileId!==q.fileId
    ||source.sourceSha256!==q.expectedSourceSha256||source.sizeBytes!==sourceSizeBytes||object(result.page).pageNumber!==q.pageNumber
    ||!["drawing-document-index.v1","drawing-document-index.v2"].includes(String(index.schemaVersion))||!sha.safeParse(index.manifestSha256).success||index.artifactIndex!==0)return null;
  // Listing discloses metadata only. The explicit use flow independently opens and hashes this manifest.
  const artifacts=result.artifacts;if(!Array.isArray(artifacts)||artifacts.length!==1)return null;
  const artifact=object(artifacts[0]),payload=object(artifact.payload);
  if(artifact.kind!=="drawing_document_index"||artifact.sourceSha256!==q.expectedSourceSha256||artifact.pageNumber!==q.pageNumber
    ||payload.kind!=="tool_result_artifact"||payload.sha256!==index.manifestSha256||payload.mediaType!=="application/json"
    ||!Number.isSafeInteger(payload.sizeBytes)||Number(payload.sizeBytes)<1||Number(payload.sizeBytes)>2*1024*1024)return null;
  const parsed=itemSchema.safeParse({resultId:record.resultId,sha256:record.sha256,createdAt:record.createdAt,
    parserProfile:index.parserProfile,parserVersion:document.parserVersion,recordCount:summary.recordCount,
    complete:summary.complete,geometryComplete:summary.geometryComplete,textComplete:summary.textComplete,clippingComplete:summary.clippingComplete});
  return parsed.success?{...parsed.data,...(index.schemaVersion==="drawing-document-index.v2"?{storageSchemaVersion:"drawing-document-index.v2" as const}:{})}:null;
}

/** References are candidates, never manifest/geometry qualifications or quantity authority. */
export async function listFreeApplicationDrawingDocumentIndices(body:Request,deps:Dependencies){
  const now=deps.now??Date.now,deadline=now()+10000;
  const check=()=>{deps.signal?.throwIfAborted();if(now()>deadline)throw new HttpRouteError("The bounded drawing index catalog deadline elapsed.",503);};
  const after=cursor(body.cursor);check();const authority=snapshotDrawingDocumentResult(await deps.authorize());check();
  const bindingSha256=hash({authority:authority.identity,scope:authority.scope,sourceSizeBytes:authority.sourceSizeBytes,
    source:{resourceId:body.sourceResourceId,fileId:body.fileId,sourceSha256:body.expectedSourceSha256,pageNumber:body.pageNumber},limit:body.limit});
  if(after&&after.bindingSha256!==bindingSha256)throw changed();
  const q:FreeApplicationDrawingDocumentIndexQuery={...authority.scope,sourceResourceId:body.sourceResourceId,fileId:body.fileId,
    expectedSourceSha256:body.expectedSourceSha256,pageNumber:body.pageNumber,limit:body.limit,...(after?{cursor:after.after}:{})};
  const validate=(value:FreeApplicationDrawingDocumentIndexCandidates)=>{
    if(!sha.safeParse(value.revisionSha256).success||!Number.isInteger(value.scopedCount)||value.scopedCount<0||typeof value.cursorPresent!=="boolean"
      ||!Array.isArray(value.references)||value.references.length>body.limit+1||value.references.length>value.scopedCount)throw new HttpRouteError("Invalid bounded drawing index catalog metadata.",500);
    if(value.scopedCount>4096)throw new HttpRouteError("The source/page index catalog exceeds 4096 metadata references.",413);
    const refs=value.references.map(x=>refSchema.parse(x));if(new Set(refs.map(x=>x.resultId)).size!==refs.length)throw new HttpRouteError("The drawing index catalog repeated a reference.",409);
    for(let i=1;i<refs.length;i++){const a=refs[i-1]!,b=refs[i]!;
      if(a.createdAt<b.createdAt||a.createdAt===b.createdAt&&a.resultId<=b.resultId)throw new HttpRouteError("The drawing index catalog order changed.",409);}
    return {...value,references:refs};
  };
  check();const catalog=validate(await deps.query(q));check();
  if(after&&(after.revisionSha256!==catalog.revisionSha256||!catalog.cursorPresent))throw changed();
  const scanned=catalog.references.slice(0,body.limit),hasNext=catalog.references.length>body.limit;
  const accepted:Array<{snapshot:ToolResultRecord;item:NonNullable<ReturnType<typeof candidate>>}>=[];
  for(const ref of scanned){
    check();let record:ToolResultRecord;
    try{record=await deps.open(ref);}catch(error){check();if([404,422].includes(routeErrorStatus(error)))continue;throw error;}
    check();const snapshot=snapshotDrawingDocumentResult(record),item=candidate(snapshot,ref,q,authority.sourceSizeBytes);
    if(item)accepted.push({snapshot,item});
  }
  for(const row of accepted){check();const fresh=await deps.reread(row.item.resultId,authority.scope);check();
    if(!fresh||!sameDrawingDocumentResultSnapshot(fresh,row.snapshot))throw changed();}
  const finalCatalog=validate(await deps.query(q));check();
  if(hash(finalCatalog)!==hash(catalog))throw changed();
  const finalAuthority=await deps.authorize();check();
  if(hash(finalAuthority)!==hash(authority))throw changed();
  const last=scanned.at(-1),nextCursor=hasNext&&last?Buffer.from(JSON.stringify({v:1,bindingSha256,revisionSha256:catalog.revisionSha256,
    after:{createdAt:last.createdAt,resultId:last.resultId}})).toString("base64url"):null;
  return {schemaVersion:"free-application-drawing-document-index-catalog.v1" as const,
    source:{resourceId:body.sourceResourceId,fileId:body.fileId,sourceSha256:body.expectedSourceSha256,pageNumber:body.pageNumber},
    items:accepted.map(x=>x.item),page:{nextCursor,limit:body.limit,scannedCount:scanned.length,hasNext},
    catalogRevisionSha256:catalog.revisionSha256,quantityEligible:false as const};
}
