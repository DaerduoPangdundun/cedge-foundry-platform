import {openFoundryDrawingDocumentStoredIndex,readFoundryDrawingDocumentStoredIndexChunk,closeFoundryDrawingDocumentStoredIndex,type FoundryDrawingDocumentStoredIndex} from "./drawing_document_stored_index_adapter.js";
import {createHash} from "node:crypto";
import type {ToolResultRecord} from "#shared";
import type {DrawingDocumentIndexManifest,DrawingDocumentIndexRecord,DrawingDocumentTextRecord,CadReviewCoordinateFrame} from "#shared/applications";
import type {DrawingDocumentIndexToolDependencies} from "./platform_core_runtime_drawing_document_index_tool.js";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import {createDrawingDocumentIndexToolRun} from "./platform_core_runtime_drawing_document_index_tool.js";
import {projectAccessFromAgentInput,projectIdFromAgentInput,agentIdFromAgentInput,agentRuntimeFiltersFromAgentInput,recordValue} from "./platform_core_runtime_tool_helpers.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "./drawing_document_result_snapshot.js";
import {pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import {DrawingDocumentTextMatchError as Failure,PDF_TEXT_MATCH_LIMITS as LIMITS,type DrawingDocumentTextMatchRequest,
  type DrawingDocumentTextMatchBinding,type DrawingDocumentTextProfileQualification,type DrawingDocumentCompleteNativeTextLine} from "./platform_core_runtime_drawing_document_text_contract.js";
import {drawingDocumentTextValueSha256,drawingDocumentTextWellFormed} from "./platform_core_runtime_drawing_document_text_projection.js";

import {resolveDrawingDocumentNativeTextDirectory,validateDrawingDocumentNativeTextDirectoryDescriptor,PDF_NATIVE_TEXT_DIRECTORY_MODE,DrawingDocumentTextDirectoryError,type DrawingDocumentAuthorizedNativeTextDirectory} from "./platform_core_runtime_drawing_document_text_directory.js";
/** Current published App authority is obtained from existing server publication/bridge guards, never request JSON. */
export interface DrawingDocumentTextApplicationAuthority {
  resourceId:string;version:number;artifactSha256:string;agentId:string;agentResourceId:string;agentVersion:number;sourceResourceIds:string[];
}
export interface DrawingDocumentTextMatchDependencies extends DrawingDocumentIndexToolDependencies {
  profileQualifications:readonly DrawingDocumentTextProfileQualification[];
  resolveApplicationAuthority?:(input:unknown)=>Promise<DrawingDocumentTextApplicationAuthority|null>;
}
export interface DrawingDocumentTextSource {
  readonly source:{sourceScope:"project_file";projectId:string;resourceId:string;fileId:string;fileName:string;sourceSha256:string;sizeBytes:number};
  readonly binding:DrawingDocumentTextMatchBinding;readonly coordinateFrame:CadReviewCoordinateFrame;
  readonly qualification:DrawingDocumentTextProfileQualification;readonly recordCount:number;
}
interface SourceState {input:unknown;dependencies:DrawingDocumentTextMatchDependencies;request:DrawingDocumentTextMatchRequest;
  manifest:FoundryDrawingDocumentStoredIndex["manifest"];chunks:FoundryDrawingDocumentStoredIndex["chunks"];storedIndex:FoundryDrawingDocumentStoredIndex;origin:ToolResultRecord;revalidate:()=>Promise<void>;legacyGuard:()=>Promise<void>;
  directory?:DrawingDocumentAuthorizedNativeTextDirectory;authorityBinding:Record<string,unknown>;signal?:AbortSignal;now:()=>number;scanDeadline:number;dispose:()=>Promise<void>}
const states=new WeakMap<DrawingDocumentTextSource,SourceState>();
export function requireDrawingDocumentTextSource(source:DrawingDocumentTextSource):SourceState {
  const state=states.get(source);if(!state)throw new Failure("source_authority","Native text requires a server-opened sealed source handle.");return state;
}
const validSha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);
const isPositive=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>0;

/** One absolute operation deadline, including authorization and actual artifact I/O. No shared never-settled race Promise. */
class DrawingDocumentTextOperationBudget {
  private readonly controller=new AbortController();readonly signal:AbortSignal;readonly hardDeadline:number;readonly scanDeadline:number;
  constructor(readonly now:()=>number,parentSignal?:AbortSignal){
    this.hardDeadline=now()+LIMITS.timeoutMs;this.scanDeadline=this.hardDeadline-1000;
    this.signal=parentSignal?AbortSignal.any([parentSignal,this.controller.signal]):this.controller.signal;
  }
  private expire():never {
    const error=new DrawingDocumentTextReadWindowError("deadline","The complete native text operation exceeded its fixed authorization/read deadline.");
    this.controller.abort(error);throw error;
  }
  async run<T>(work:()=>T|PromiseLike<T>):Promise<T>{
    this.signal.throwIfAborted();if(this.now()>=this.hardDeadline)this.expire();
    const remaining=Math.max(1,this.hardDeadline-this.now());
    return await new Promise<T>((resolve,reject)=>{
      let settled=false,timer:ReturnType<typeof setTimeout>|undefined;
      const finish=(error:unknown,value?:T)=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);this.signal.removeEventListener("abort",onAbort);
        if(error!==undefined)reject(error);else resolve(value as T);};
      const onAbort=()=>finish(this.signal.reason);
      this.signal.addEventListener("abort",onAbort,{once:true});
      timer=setTimeout(()=>{try {this.expire();}catch(error){finish(error);}},remaining);
      let pending:Promise<T>;
      try {pending=Promise.resolve(work());}catch(error){finish(error);return;}
      // An asynchronous service can synchronously consume the remaining budget.
      // Observe its eventual settlement but never continue source work after stop.
      pending.then(value=>{if(settled)return;if(this.now()>=this.hardDeadline){try {this.expire();}catch(error){finish(error);}}else finish(undefined,value);},error=>finish(error));
      if(this.signal.aborted)onAbort();else if(this.now()>=this.hardDeadline){try {this.expire();}catch(error){finish(error);}}
    });
  }
  store(original:PlatformBlobStore):PlatformBlobStore {
    const budget=this;
    return Object.assign(Object.create(original) as PlatformBlobStore,{async *stream(ref:string){
      budget.signal.throwIfAborted();const iterator=original.stream(ref)[Symbol.asyncIterator]();let ended=false;
      try {for(;;){const step=await budget.run(()=>iterator.next());if(step.done){ended=true;break;}yield step.value;}}
      finally {if(!ended&&iterator.return){
        // The store interface has no abort parameter. Request iterator cleanup
        // immediately; a blocked upstream next may defer return until its own
        // transport timeout. No late bytes reach a match or artifact commit.
        try {void Promise.resolve(iterator.return()).catch(()=>{});}catch {/* already failed upstream */}
      }}
    }});
  }
  dispose(){if(!this.controller.signal.aborted)this.controller.abort(new Failure("source_closed","The server-opened native text operation is closed."));}
}
const propagateStop=(error:unknown)=>{if(error instanceof DrawingDocumentTextReadWindowError)throw error;};
function qualification(manifest:FoundryDrawingDocumentStoredIndex["manifest"],values:readonly DrawingDocumentTextProfileQualification[]):DrawingDocumentTextProfileQualification {
  // Pooled v2 changes storage only; its native header and record IDs remain v1.
  const q=values.find(value=>value.parserProfile===manifest.header.parserProfile);
  if(!q||q.parserVersion!==manifest.header.parserVersion||q.indexSchema!==manifest.header.schemaVersion||q.textFlags!==195||q.sort!==false
    ||q.glyphsPerPart!==128||q.textOrder!=="native-rawdict-line-span-part-order"||q.coordinatePolicy!=="original-page-rotation-y-up-round6"
    ||!validSha(q.qualificationReceiptSha256)||!q.scope||q.scope.length>1024)
    throw new Failure("unsupported_parser_profile","This exact immutable native parser profile has no server-owned text-extraction compatibility qualification.");
  return structuredClone(q);
}
const fileFence=(file:{projectId:string;resourceId:string;fileId:string;fileName:string;sha256:string;sizeBytes:number;mimeType?:string})=>({
  projectId:file.projectId,resourceId:file.resourceId,fileId:file.fileId,fileName:file.fileName,sha256:file.sha256,sizeBytes:file.sizeBytes,mimeType:file.mimeType??null});

/** Metadata authority and actual manifest bytes first; no original PDF reread and no native chunk before cursor validation. */
export async function openSealedDrawingDocumentTextSearchSource(input:unknown,request:DrawingDocumentTextMatchRequest,
  dependencies:DrawingDocumentTextMatchDependencies,options:{signal?:AbortSignal;now?:()=>number}={}):Promise<DrawingDocumentTextSource> {
  const budget=new DrawingDocumentTextOperationBudget(options.now??Date.now,options.signal),signal=budget.signal;
  const baseDependencies=dependencies;
  dependencies={...baseDependencies,blobStore:budget.store(baseDependencies.blobStore),
    locateFile:(...args)=>budget.run(()=>baseDependencies.locateFile(...args)),
    ...(baseDependencies.getResult?{getResult:(...args:Parameters<NonNullable<DrawingDocumentTextMatchDependencies["getResult"]>>)=>budget.run(()=>baseDependencies.getResult!(...args))}:{}),
    ...(baseDependencies.resolveApplicationAuthority?{resolveApplicationAuthority:(value:unknown)=>budget.run(()=>baseDependencies.resolveApplicationAuthority!(value))}:{})};
  let storedIndex:FoundryDrawingDocumentStoredIndex|undefined;
  try {
  signal.throwIfAborted();const raw=recordValue(input);
  let access;
  try {access=projectAccessFromAgentInput(input);}catch {throw new Failure("source_authority","Native text search requires server-verified project authorization.");}
  const projectId=projectIdFromAgentInput(input),agentId=agentIdFromAgentInput(input),runtime=agentRuntimeFiltersFromAgentInput(input);
  const projects=dependencies.projects?.();
  if(!projectId||!agentId||!projects||!dependencies.getResult||raw.actor!==access.actor)
    throw new Failure("source_authority","The authenticated project, actor, Agent and source services are unavailable.");
  const filters={...runtime,organizationId:access.organizationId,spaceId:access.spaceId};
  const appInput=recordValue(raw.applicationBinding),usesApp=raw.applicationBinding!==undefined;
  const resolveApp=async():Promise<DrawingDocumentTextApplicationAuthority|null>=>{
    signal?.throwIfAborted();if(!usesApp)return null;
    if(!dependencies.resolveApplicationAuthority)throw new Failure("application_authority","Current published App authority is required for native matches.");
    let current:DrawingDocumentTextApplicationAuthority|null;
    try {current=await dependencies.resolveApplicationAuthority(input);}catch(error){signal.throwIfAborted();propagateStop(error);throw new Failure("application_authority","The current App publication or source capability is unavailable.");}
    if(!current||current.resourceId!==appInput.resourceId||current.version!==appInput.version||!validSha(current.artifactSha256)
      ||!isPositive(current.version)||!isPositive(current.agentVersion)||current.agentId!==agentId||current.agentResourceId!==runtime.resourceId
      ||!Array.isArray(current.sourceResourceIds)||current.sourceResourceIds.length>100||!current.sourceResourceIds.every(v=>typeof v==="string"&&v.length>0&&v.length<=200))
      throw new Failure("application_authority","Native matches are outside the exact current published App/Agent scope.");
    return snapshotDrawingDocumentResult(current);
  };
  const application=await resolveApp();
  const locate=async()=>{
    signal?.throwIfAborted();let selected;
    try {selected=await dependencies.locateFile(projects,projectId,request.fileId,access,request.sourceResourceId);}catch(error){signal.throwIfAborted();propagateStop(error);throw new Failure("source_authority","The current original PDF metadata or source permission is unavailable.");}
    const file=selected.file;
    if(file.projectId!==projectId||file.resourceId!==selected.resourceId||file.fileId!==request.fileId
      ||file.sha256!==request.expectedSourceSha256||!isPositive(file.sizeBytes)||file.sizeBytes>32*1024*1024
      ||!(/\.pdf$/iu.test(file.fileName)||file.mimeType==="application/pdf")
      ||request.sourceResourceId!==undefined&&request.sourceResourceId!==selected.resourceId
      ||application&&!application.sourceResourceIds.includes(selected.resourceId))
      throw new Failure("source_changed","The current original PDF identity or declared App source capability changed.");
    return selected;
  };
  const selected=await locate(),initialFile=fileFence(selected.file);
  const getOrigin=async():Promise<ToolResultRecord>=>{
    signal?.throwIfAborted();let origin;
    try {origin=await dependencies.getResult!(request.indexResultId,filters);}catch(error){signal.throwIfAborted();propagateStop(error);throw new Failure("source_authority","The scoped sealed native index origin is unavailable.");}
    const original=recordValue(origin?.input),result=recordValue(origin?.result),source=recordValue(result.source),originalApp=recordValue(original.applicationBinding);
    if(!origin||origin.resultId!==request.indexResultId||origin.sha256!==request.indexResultSha256||origin.projectId!==projectId
      ||origin.tool.name!==TOOL.name||runtime.resourceId&&origin.resourceId!==runtime.resourceId||runtime.resourceType&&origin.resourceType!==runtime.resourceType
      ||result.ok!==true||result.kind!=="drawing_document"||result.operation!=="index"||original.operation!=="index"
      ||original.actor!==access.actor||original.agentId!==agentId||source.sourceScope!=="project_file"
      ||source.projectId!==projectId||source.resourceId!==selected.resourceId||source.fileId!==request.fileId
      ||source.sourceSha256!==request.expectedSourceSha256||source.sizeBytes!==selected.file.sizeBytes
      ||original.fileId!==undefined&&original.fileId!==request.fileId||original.expectedSourceSha256!==undefined&&original.expectedSourceSha256!==request.expectedSourceSha256
      ||original.pageNumber!==undefined&&original.pageNumber!==request.pageNumber
      ||original.sourceResourceId!==undefined&&original.sourceResourceId!==selected.resourceId
      ||application&&originalApp.resourceId!==undefined&&originalApp.resourceId!==application.resourceId)
      throw new Failure("source_authority","The immutable index is outside the exact source, actor, project, App or Agent origin scope.");
    try {
      const wire=JSON.stringify(origin);if(typeof wire!=="string"||Buffer.byteLength(wire)>LIMITS.originBytes)throw new Error("Origin wire byte cap");
      return snapshotDrawingDocumentResult(origin);
    }catch {throw new Failure("requires_capacity","The immutable native index origin exceeds its explicit 512 KiB JSON-wire metadata budget.");}
  };
  const origin=await getOrigin(),result=recordValue(origin.result),index=recordValue(result.index),artifacts=Array.isArray(result.artifacts)?result.artifacts:[];
  const artifact=recordValue(artifacts[Number(index.artifactIndex)]),payload=recordValue(artifact.payload);
  if(artifacts.length!==1||index.artifactIndex!==0
    ||artifact.kind!=="drawing_document_index"||artifact.sourceSha256!==request.expectedSourceSha256||artifact.pageNumber!==request.pageNumber
    ||payload.sha256!==index.manifestSha256)
    throw new Failure("index_integrity","The sealed origin has no consistent immutable native manifest reference.");
  const manifestRef=typeof payload.blobRef==="string"
    ?/^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/tool-result-artifacts\/([a-f0-9]{64})$/u.exec(payload.blobRef):null;
  if(!manifestRef||[".",".."].includes(manifestRef[2]!)||manifestRef[3]!==payload.sha256)
    throw new Failure("index_namespace","The independently authorized origin manifest has no exact valid storage namespace.");
  let manifest:FoundryDrawingDocumentStoredIndex["manifest"];
  try {storedIndex=await openFoundryDrawingDocumentStoredIndex({store:dependencies.blobStore,payload,sourceSha256:request.expectedSourceSha256,pageNumber:request.pageNumber,blobNamespace:dependencies.blobNamespace??manifestRef[2]!,signal});manifest=storedIndex.manifest;}
  catch(error){signal.throwIfAborted();propagateStop(error);throw new Failure("index_integrity","The native manifest failed its actual byte seal, namespace or directory/footer validation.");}
  if(!sameDrawingDocumentResultSnapshot(artifact.coordinateFrame,manifest.coordinateFrame)
    ||artifact.pageFingerprint!==undefined&&artifact.pageFingerprint!==manifest.coordinateFrame.pageFingerprint
    ||recordValue(result.page).coordinateFrame!==undefined&&!sameDrawingDocumentResultSnapshot(recordValue(result.page).coordinateFrame,manifest.coordinateFrame)
    ||request.expectedPageFingerprint!==undefined&&request.expectedPageFingerprint!==manifest.coordinateFrame.pageFingerprint
    ||index.parserProfile!==undefined&&index.parserProfile!==manifest.header.parserProfile
    ||index.summary!==undefined&&!sameDrawingDocumentResultSnapshot(index.summary,manifest.summary))
    throw new Failure("frame_mismatch","The immutable native index frame, profile or footer differs from its sealed origin.");
  if(!manifest.summary.complete||!manifest.summary.textComplete)
    throw new Failure("incomplete_native_index","Exact native matches require the complete declared native text index, never a page sample.");
  if(manifest.summary.recordCount!==manifest.summary.segmentCount+manifest.summary.clipCount+manifest.summary.contextCount
    +manifest.summary.textCount+manifest.summary.imageCount||manifest.summary.textCount>manifest.summary.recordCount
    ||manifest.summary.textCharacters<manifest.summary.textCount)
    throw new Failure("index_footer_mismatch","The sealed native footer has inconsistent kind or decoded-text counts.");
  const qualified=qualification(manifest,dependencies.profileQualifications),collection=`pdf-index-${request.expectedSourceSha256.slice(0,16)}-${request.pageNumber}-${pdfIndexSha(manifest.header.parserProfile).slice(0,12)}`;
  // Same exact rule as the existing result-access guard: namespace derives only
  // from the independently scoped and byte-verified sealed origin manifest.
  if(manifest.schemaVersion==="drawing-document-index.v1"&&manifest.chunks.some(chunk=>!["local","s3","oss"].some(scheme=>chunk.payload.blobRef===`${scheme}://platform-blobs/${manifestRef[2]}/${collection}/${chunk.payload.sha256}`)))
    throw new Failure("index_namespace","A native text chunk is outside the exact source/page/profile storage namespace.");
  const sourceValue={sourceScope:"project_file" as const,projectId,resourceId:selected.resourceId,fileId:request.fileId,
    fileName:selected.file.fileName,sourceSha256:request.expectedSourceSha256,sizeBytes:selected.file.sizeBytes};
  const binding={sourceSha256:request.expectedSourceSha256,pageNumber:request.pageNumber,parserProfile:manifest.header.parserProfile,
    pageFingerprint:manifest.coordinateFrame.pageFingerprint,indexResultId:request.indexResultId,indexResultSha256:request.indexResultSha256,
    indexManifestSha256:String(payload.sha256)};
  const revalidate=async()=>{
    signal?.throwIfAborted();
    if(!sameDrawingDocumentResultSnapshot(fileFence((await locate()).file),initialFile))throw new Failure("source_changed","Original PDF metadata changed during native search.");
    if(!sameDrawingDocumentResultSnapshot(await resolveApp(),application))throw new Failure("application_authority","The current App/Agent publication or grants changed during native search.");
    if(!sameDrawingDocumentResultSnapshot(await getOrigin(),origin))throw new Failure("index_origin_changed","The exact scoped JSON-wire index origin changed during native search.");
  };
  let directory:DrawingDocumentAuthorizedNativeTextDirectory|undefined;
  const legacyManifest=manifest.schemaVersion==="drawing-document-index.v1"?manifest:undefined;
  if(!legacyManifest&&index.nativeTextDirectory!==undefined)throw new Failure("index_integrity","A pooled native stream cannot inherit a legacy text-directory descriptor.");
  if(legacyManifest&&(legacyManifest.nativeTextDirectory!==undefined||index.nativeTextDirectory!==undefined)){
    try {validateDrawingDocumentNativeTextDirectoryDescriptor(legacyManifest,index.nativeTextDirectory,dependencies.textDirectoryProducerQualifications??[]);}
    catch(error){if(error instanceof DrawingDocumentTextDirectoryError)throw new Failure(error.code,error.message);throw error;}
  }
  if(request.searchMode===PDF_NATIVE_TEXT_DIRECTORY_MODE){
    if(!legacyManifest?.nativeTextDirectory)throw new Failure("text_directory_unavailable","This sealed index has no qualified producer-native text directory. Choose the unchanged legacy protocol before a new request.");
    try {directory=await resolveDrawingDocumentNativeTextDirectory({store:dependencies.blobStore,manifest:legacyManifest,originDescriptor:index.nativeTextDirectory,qualifications:dependencies.textDirectoryProducerQualifications??[],namespace:manifestRef[2]!,signal});}
    catch(error){if(error instanceof DrawingDocumentTextDirectoryError)throw new Failure(error.code,error.message);throw error;}
  }
  const legacyGuard=async()=>{
    const probe:Record<string,unknown>={...raw,operation:"query",fileId:request.fileId,expectedSourceSha256:request.expectedSourceSha256,
      pageNumber:request.pageNumber,indexResultId:request.indexResultId,indexResultSha256:request.indexResultSha256,sourceResourceId:selected.resourceId,rotation:0,limit:1};
    for(const field of ["bounds","layer","text","kinds","cursor","scanRecords","expectedPageFingerprint","searchMode"])delete probe[field];
    const guarded=recordValue((await budget.run(()=>createDrawingDocumentIndexToolRun(probe,dependencies,{signal}))).result),query=recordValue(guarded.query);
    if(guarded.ok!==true||query.indexManifestSha256!==binding.indexManifestSha256
      ||!sameDrawingDocumentResultSnapshot(query.coordinateFrame,manifest.coordinateFrame))
      throw new Failure("source_authority","The existing governed index origin guard rejected the exact native source.");
    await revalidate();
  };
  const handle:DrawingDocumentTextSource=Object.freeze({source:Object.freeze(sourceValue),binding:Object.freeze(binding),
    coordinateFrame:Object.freeze(structuredClone(manifest.coordinateFrame)),qualification:Object.freeze(qualified),recordCount:manifest.summary.recordCount});
  const capturedIndex=storedIndex;
  states.set(handle,{input,dependencies,request,manifest,chunks:capturedIndex.chunks,storedIndex:capturedIndex,origin,revalidate,legacyGuard,...(directory?{directory}:{}),authorityBinding:{projectId,actor:access.actor,
    organizationId:access.organizationId,spaceId:access.spaceId,agentId,runtime,application,source:sourceValue,binding,
    canonicalFrame:manifest.coordinateFrame,qualification:qualified},signal,now:budget.now,scanDeadline:budget.scanDeadline,dispose:async()=>{budget.dispose();await closeFoundryDrawingDocumentStoredIndex(capturedIndex); }});
  await revalidate();return handle;
  }catch(error){budget.dispose();if(storedIndex)await closeFoundryDrawingDocumentStoredIndex(storedIndex);throw error;}
}
export async function closeDrawingDocumentTextSearchSource(source:DrawingDocumentTextSource):Promise<void> {await requireDrawingDocumentTextSource(source).dispose();}

/** Per-window sealed reader retains at most two decoded chunks plus one explicitly bounded complete line. */
export class DrawingDocumentSealedTextReader {
  private readonly state:SourceState;private readonly cache=new Map<number,DrawingDocumentIndexRecord[]>();
  private readonly bookends=new WeakMap<DrawingDocumentCompleteNativeTextLine,{before:DrawingDocumentIndexRecord|null;after:DrawingDocumentIndexRecord|null}>();
  private chunks=0;private decoded=0;private readonly deadline:number;
  constructor(source:DrawingDocumentTextSource){this.state=requireDrawingDocumentTextSource(source);this.deadline=this.state.scanDeadline;}
  stats(){return {readChunks:this.chunks,decodedBytes:this.decoded};}
  expired(){return this.state.now()>this.deadline;}
  canReadOrdinal(ordinal:number):boolean {
    if(ordinal<0||ordinal>=this.state.manifest.summary.recordCount)return true;
    const chunk=this.find(ordinal);return this.cache.has(chunk)||this.chunks<LIMITS.readChunks&&this.decoded+this.state.chunks[chunk]!.decodedBytes<=LIMITS.decodedBytes;
  }
  private find(ordinal:number):number {
    let low=0,high=this.state.chunks.length-1;
    while(low<=high){const mid=(low+high)>>>1,c=this.state.chunks[mid]!;
      if(ordinal<c.firstRecord)high=mid-1;else if(ordinal>=c.firstRecord+c.recordCount)low=mid+1;else return mid;}
    throw new Failure("index_integrity","A native ordinal is outside the sealed complete chunk directory.");
  }
  async row(ordinal:number):Promise<DrawingDocumentIndexRecord|null>{
    this.state.signal?.throwIfAborted();if(ordinal<0||ordinal>=this.state.manifest.summary.recordCount)return null;
    if(this.expired())throw new DrawingDocumentTextReadWindowError("deadline","The fixed native text read deadline expired.");
    const number=this.find(ordinal),chunk=this.state.chunks[number]!;let records=this.cache.get(number);
    if(!records){
      if(!this.canReadOrdinal(ordinal))throw new DrawingDocumentTextReadWindowError("read_window","The full native line/bookends exceed the bounded sealed chunk-read window.");
      this.chunks++;this.decoded+=chunk.decodedBytes;
      try {const read=await readFoundryDrawingDocumentStoredIndexChunk(this.state.storedIndex,number,undefined,this.state.signal);
        if(read.slots.some(row=>row===null))throw new Error("Native text reads require every original logical slot.");records=read.slots as DrawingDocumentIndexRecord[];}
      catch(error){if(this.state.signal?.aborted)throw error;throw new Failure("index_integrity","A native text chunk failed its compressed/decoded seal or exact row ordering.");}
      this.state.signal?.throwIfAborted();if(this.expired())throw new DrawingDocumentTextReadWindowError("deadline","The sealed native chunk exceeded its bounded deadline.");
      this.cache.set(number,records);if(this.cache.size>2)this.cache.delete(this.cache.keys().next().value!);
    }else {this.cache.delete(number);this.cache.set(number,records);}
    const row=records[ordinal-chunk.firstRecord];if(!row||row.ordinal!==ordinal)throw new Failure("index_integrity","The sealed native row does not match its exact ordinal.");return row;
  }
  async line(startOrdinal:number):Promise<DrawingDocumentCompleteNativeTextLine>{
    const first=await this.row(startOrdinal);if(!first||first.kind!=="text")throw new Failure("native_line_mismatch","A native match continuation must start at a real text line.");
    const key:[number,number,number]=[first.blockNumber,first.lineNumber,first.writingMode];
    const same=(row:DrawingDocumentIndexRecord|null)=>row?.kind==="text"&&row.blockNumber===key[0]&&row.lineNumber===key[1];
    const before=await this.row(startOrdinal-1);
    if(same(before))throw new Failure("incomplete_native_line","The native line prefix/bookend is missing.");
    if(before?.kind==="text"&&(before.blockNumber>key[0]||before.blockNumber===key[0]&&before.lineNumber>=key[1]))
      throw new Failure("native_order_mismatch","Native block/line source order does not advance at the sealed bookend.");
    const records:DrawingDocumentTextRecord[]=[],ids=new Set<string>();let next=startOrdinal,glyphCount=0,utf16Count=0,bytes=0,previous:DrawingDocumentTextRecord|undefined,after:DrawingDocumentIndexRecord|null=null;
    for(;;){const row=await this.row(next);if(!same(row)){
        if(row?.kind==="text"&&(row.blockNumber<key[0]||row.blockNumber===key[0]&&row.lineNumber<=key[1]))
          throw new Failure("native_order_mismatch","The sealed next native block/line does not advance.");
        after=row;break;
      }const text=row as DrawingDocumentTextRecord;
      if(text.writingMode!==key[2])throw new Failure("native_order_mismatch","Writing mode differs inside one native block/line; it cannot manufacture a line boundary.");
      if(records.length>=LIMITS.lineRecords)throw new Failure("requires_capacity","The complete native line exceeds its fixed record budget; no fallback is authorized.");
      const expectedId="pdf-text:"+createHash("sha256").update(JSON.stringify(["drawing-document-index.v1",this.state.request.expectedSourceSha256,
        this.state.request.pageNumber,this.state.manifest.header.parserProfile,"text",text.blockNumber,text.lineNumber,text.spanNumber,text.partNumber])).digest("hex");
      if(text.id!==expectedId||ids.has(text.id))throw new Failure("native_record_identity","A native text ID differs from its exact immutable source/page/profile lineage.");
      if(!text.glyphs?.length||text.glyphs.length>128||!drawingDocumentTextWellFormed(text.text)
        ||text.glyphs.some(g=>!drawingDocumentTextWellFormed(g.unicode)||[...g.unicode].length!==1)||text.glyphs.map(g=>g.unicode).join("")!==text.text)
        throw new Failure("native_text_glyph_mismatch","Exact native glyph Unicode and decoded text are unavailable or inconsistent.");
      if(previous&&(text.ordinal!==previous.ordinal+1||text.spanNumber<previous.spanNumber))throw new Failure("native_order_mismatch","Native span/part source order changed.");
      if(!previous||previous.spanNumber!==text.spanNumber){if(text.partNumber!==0)throw new Failure("incomplete_span_prefix","Complete native span UTF-16 offsets require the source prefix.");}
      else if(text.partNumber!==previous.partNumber+1||previous.glyphs!.length!==128
        ||!["font","fontSize","flags","color"].every(field=>(text as unknown as Record<string,unknown>)[field]===(previous as unknown as Record<string,unknown>)[field]))
        throw new Failure("incomplete_span_parts","The qualified native part sequence or font/style values are inconsistent.");
      if(!sameDrawingDocumentResultSnapshot(text.direction,first.direction))throw new Failure("native_order_mismatch","The native line direction differs between its sealed spans.");
      glyphCount+=text.glyphs.length;utf16Count+=text.text.length;bytes+=Buffer.byteLength(JSON.stringify(text));
      if(glyphCount>LIMITS.lineGlyphs||utf16Count>LIMITS.lineUtf16||bytes>LIMITS.lineBytes)
        throw new Failure("requires_capacity","The full native line exceeds its explicit glyph/text/byte budget; no OCR/VLM is authorized.");
      ids.add(text.id);records.push(text);previous=text;next++;
    }
    const line={records,lineKey:key,startOrdinal,nextOrdinal:next,valueSha256:drawingDocumentTextValueSha256(records),glyphCount,utf16Count};
    this.bookends.set(line,{before,after});return line;
  }
  lineBookends(line:DrawingDocumentCompleteNativeTextLine){const value=this.bookends.get(line);if(!value)throw new Failure("native_line_mismatch","The line bookends were not read and validated by this exact bounded reader.");return value;}
}
/** Internal soft window boundary; never skip or return a partially proven line. */
export class DrawingDocumentTextReadWindowError extends Failure {
  constructor(readonly windowKind:"read_window"|"deadline",message:string){super("requires_capacity",message);}
}
