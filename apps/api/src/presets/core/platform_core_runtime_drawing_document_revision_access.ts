import {isDeepStrictEqual} from "node:util";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "./drawing_document_result_snapshot.js";
import type {DrawingDocumentRevisionIndexReference,DrawingDocumentRevisionSource} from "#shared/applications";
import type {DrawingDocumentIndexToolDependencies} from "./platform_core_runtime_drawing_document_index_tool.js";
import {agentIdFromAgentInput,agentRuntimeFiltersFromAgentInput,projectAccessFromAgentInput,projectIdFromAgentInput,recordValue} from "./platform_core_runtime_tool_helpers.js";
import {readDrawingDocumentIndexManifest,pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {openFoundryDrawingDocumentStoredIndex,closeFoundryDrawingDocumentStoredIndex,
 type FoundryDrawingDocumentStoredIndex} from "./drawing_document_stored_index_adapter.js";
import {DRAWING_DOCUMENT_MAX_BYTES} from "./platform_core_runtime_drawing_document_worker.js";
import type {DrawingDocumentRevisionIndex,DrawingDocumentStoredRevisionIndex} from "./platform_core_runtime_drawing_document_revision_engine.js";
import {drawingDocumentRevisionIndexReferenceSchema} from "./platform_core_runtime_drawing_document_revision_contract.js";

export interface DrawingDocumentRevisionDependencies extends DrawingDocumentIndexToolDependencies {
 /** Server-owned storage namespace; never accepted from the caller comparison. */
 blobNamespace?:string;
}
export interface AuthorizedDrawingDocumentRevisionIndex extends DrawingDocumentRevisionIndex {revalidate:()=>Promise<void>;}
export interface AuthorizedDrawingDocumentStoredRevisionIndex extends DrawingDocumentStoredRevisionIndex {revalidate:()=>Promise<void>;close:()=>Promise<void>;}
/** Both independent sources must pass this exact guard; the secondary is not a cached annotation. */
export interface AuthorizedDrawingDocumentVisualIndex {source:DrawingDocumentRevisionSource;
 manifest:FoundryDrawingDocumentStoredIndex["manifest"];revalidate:()=>Promise<void>;}

async function openAuthorizedDrawingDocumentIndex(input:unknown,reference:DrawingDocumentRevisionIndexReference,
 dependencies:DrawingDocumentRevisionDependencies,signal:AbortSignal|undefined,visualOnly:boolean,retainReader=false):Promise<AuthorizedDrawingDocumentVisualIndex&{storedIndex?:FoundryDrawingDocumentStoredIndex}> {
 signal?.throwIfAborted();const projectId=projectIdFromAgentInput(input),access=projectAccessFromAgentInput(input),agentId=agentIdFromAgentInput(input);
 const filters={...agentRuntimeFiltersFromAgentInput(input),organizationId:access.organizationId,spaceId:access.spaceId};
 const projects=dependencies.projects?.();
 if(!projectId||!agentId||!filters.resourceId||!filters.resourceType||!projects||!dependencies.getResult)throw new Error("PDF revision comparison requires its verified project, actor, Agent/runtime binding and sealed result service.");
 const selected=await dependencies.locateFile(projects,projectId,reference.fileId,access,reference.sourceResourceId);
 const current=(file:typeof selected.file,resourceId:string)=>file.projectId===projectId&&resourceId===reference.sourceResourceId&&file.resourceId===reference.sourceResourceId&&file.fileId===reference.fileId&&file.sha256===reference.expectedSourceSha256&&file.sizeBytes>0&&file.sizeBytes<=DRAWING_DOCUMENT_MAX_BYTES&&(/\.pdf$/iu.test(file.fileName)||file.mimeType==="application/pdf");
 if(!current(selected.file,selected.resourceId))throw new Error("A PDF revision source changed, was removed or is outside this authorized project.");
 const expectedBytes=selected.file.sizeBytes;
 let sealedSnapshot:unknown;
 const immutableOrigin=(record:NonNullable<Awaited<ReturnType<NonNullable<DrawingDocumentRevisionDependencies["getResult"]>>>>)=>({resultId:record.resultId,sha256:record.sha256,projectId:record.projectId,resourceId:record.resourceId,resourceType:record.resourceType,toolName:record.tool.name,input:record.input,result:record.result});
 const revalidate=async()=>{signal?.throwIfAborted();const latest=await dependencies.locateFile(projects,projectId,reference.fileId,access,reference.sourceResourceId);
  if(!current(latest.file,latest.resourceId)||latest.file.sizeBytes!==expectedBytes)throw new Error("A PDF revision source changed, was removed or revoked during comparison.");
  const sealedCurrent=await dependencies.getResult!(reference.indexResultId,filters),currentInput=recordValue(sealedCurrent?.input),currentResult=recordValue(sealedCurrent?.result),currentSource=recordValue(currentResult.source);
  if(!sealedCurrent||sealedCurrent.resultId!==reference.indexResultId||sealedCurrent.sha256!==reference.indexResultSha256||sealedCurrent.projectId!==projectId||sealedCurrent.resourceId!==filters.resourceId||sealedCurrent.resourceType!==filters.resourceType
   ||currentInput.actor!==access.actor||currentInput.agentId!==agentId||currentResult.operation!=="index"||currentSource.resourceId!==reference.sourceResourceId||currentSource.fileId!==reference.fileId||currentSource.sourceSha256!==reference.expectedSourceSha256
   ||sealedSnapshot!==undefined&&!sameDrawingDocumentResultSnapshot(immutableOrigin(sealedCurrent),sealedSnapshot))
   throw new Error("A sealed PDF revision index was changed, removed or revoked during comparison.");};
 const origin=await dependencies.getResult(reference.indexResultId,filters),originInput=recordValue(origin?.input),result=recordValue(origin?.result),source=recordValue(result.source);
 const originPage=retainReader?(originInput.pageNumber===undefined?1:originInput.pageNumber):Number(originInput.pageNumber??1);
 const originResource=retainReader?(typeof originInput.sourceResourceId==="string"&&originInput.sourceResourceId.trim()?originInput.sourceResourceId.trim():undefined):originInput.sourceResourceId;
 if(!origin||origin.resultId!==reference.indexResultId||origin.sha256!==reference.indexResultSha256||origin.projectId!==projectId||origin.resourceId!==filters.resourceId||origin.resourceType!==filters.resourceType
  ||origin.tool.name!=="agent.inspect_drawing_document"||result.ok!==true||result.kind!=="drawing_document"||result.operation!=="index"||originInput.operation!=="index"||originInput.actor!==access.actor||originInput.agentId!==agentId
  ||originInput.fileId!==reference.fileId||originInput.expectedSourceSha256!==reference.expectedSourceSha256||originPage!==reference.pageNumber
  ||originResource!==undefined&&originResource!==reference.sourceResourceId
  ||source.sourceScope!=="project_file"||source.projectId!==projectId||source.resourceId!==reference.sourceResourceId||source.fileId!==reference.fileId||source.sourceSha256!==reference.expectedSourceSha256||source.sizeBytes!==expectedBytes)
  throw new Error("A sealed PDF revision index is outside its current source, actor, project or Agent/runtime scope.");
 sealedSnapshot=snapshotDrawingDocumentResult(immutableOrigin(origin));
 const index=recordValue(result.index),artifacts=Array.isArray(result.artifacts)?result.artifacts:[];
 if(index.artifactIndex!==0||artifacts.length!==1)throw new Error("A PDF revision index is missing its single sealed native manifest.");
 const artifact=recordValue(artifacts[0]),payload=recordValue(artifact.payload),namespace=dependencies.blobNamespace??process.env.PLATFORM_PRESET_ID??"foundry-platform";
 if(!/^[A-Za-z0-9_.-]+$/u.test(namespace))throw new Error("The server PDF revision blob namespace is invalid.");
 const inCollection=(value:Record<string,unknown>,collection:string)=>typeof value.blobRef==="string"&&["local","s3","oss"].some(scheme=>value.blobRef===`${scheme}://platform-blobs/${namespace}/${collection}/${value.sha256}`);
 if(artifact.kind!=="drawing_document_index"||artifact.sourceSha256!==reference.expectedSourceSha256||artifact.pageNumber!==reference.pageNumber||payload.sha256!==index.manifestSha256||!inCollection(payload,"tool-result-artifacts"))
  throw new Error("A PDF revision manifest seal, source, page or namespace differs from its authorized index.");
 let stored:FoundryDrawingDocumentStoredIndex|undefined,manifest:AuthorizedDrawingDocumentVisualIndex["manifest"];
 try {
  if(visualOnly)stored=await openFoundryDrawingDocumentStoredIndex({store:dependencies.blobStore,payload,
   sourceSha256:reference.expectedSourceSha256,pageNumber:reference.pageNumber,blobNamespace:namespace,signal});
  manifest=stored?stored.manifest:await readDrawingDocumentIndexManifest(dependencies.blobStore,payload,reference.expectedSourceSha256,reference.pageNumber,signal);
  // Historical native v1 comparisons did not require an outer marker. Keep
  // that omission compatible only for v1; an explicit marker must be exact,
  // and every pooled result must independently declare its real container.
  const legacyNativeMarkerAbsent=retainReader&&manifest.schemaVersion==="drawing-document-index.v1"&&index.schemaVersion===undefined;
  if(visualOnly&&!legacyNativeMarkerAbsent&&index.schemaVersion!==manifest.schemaVersion)throw new Error("A visual PDF index storage marker differs from its sealed manifest.");
  if(index.parserProfile!==manifest.header.parserProfile||!isDeepStrictEqual(artifact.coordinateFrame,manifest.coordinateFrame)||artifact.pageFingerprint!==manifest.coordinateFrame.pageFingerprint
   ||!isDeepStrictEqual(recordValue(result.page).coordinateFrame,manifest.coordinateFrame))throw new Error("A PDF revision index frame or parser profile differs from its sealed manifest.");
  if(manifest.schemaVersion==="drawing-document-index.v1") {
   const collection=`pdf-index-${reference.expectedSourceSha256.slice(0,16)}-${reference.pageNumber}-${pdfIndexSha(manifest.header.parserProfile).slice(0,12)}`;
   for(const chunk of manifest.chunks)if(!inCollection(chunk.payload as unknown as Record<string,unknown>,collection))throw new Error("A PDF revision chunk is outside the sealed source/page/profile collection.");
  }
 } catch(error) {if(stored&&retainReader)await closeFoundryDrawingDocumentStoredIndex(stored);throw error;}
 finally {if(stored&&!retainReader)await closeFoundryDrawingDocumentStoredIndex(stored);}
 const binding:DrawingDocumentRevisionSource={sourceResourceId:reference.sourceResourceId,fileId:reference.fileId,expectedSourceSha256:reference.expectedSourceSha256,
  pageNumber:reference.pageNumber,indexResultId:reference.indexResultId,indexResultSha256:reference.indexResultSha256,
  sourceScope:"project_file",projectId,resourceId:reference.sourceResourceId,sourceSha256:reference.expectedSourceSha256,
  sizeBytes:expectedBytes,fileName:selected.file.fileName,indexManifestSha256:String(payload.sha256),parserProfile:manifest.header.parserProfile,coordinateFrame:manifest.coordinateFrame};
 try {await revalidate();return {source:binding,manifest,revalidate,...(retainReader?{storedIndex:stored}:{})};}
 catch(error) {if(stored&&retainReader)await closeFoundryDrawingDocumentStoredIndex(stored);throw error;}
}

/** Native revision retains the original v1-only manifest and chunk contract. */
export async function openAuthorizedDrawingDocumentRevisionIndex(input:unknown,reference:DrawingDocumentRevisionIndexReference,
 dependencies:DrawingDocumentRevisionDependencies,signal?:AbortSignal):Promise<AuthorizedDrawingDocumentRevisionIndex> {
 const opened=await openAuthorizedDrawingDocumentIndex(input,reference,dependencies,signal,false);
 if(opened.manifest.schemaVersion!=="drawing-document-index.v1")throw new Error("Native PDF revision requires its original sealed v1 index.");
 return {...opened,manifest:opened.manifest};
}
/** Visual comparison uses sealed page metadata only; the request-local stored
 * reader closes before the last current source/result fence and before return. */
export async function openAuthorizedDrawingDocumentVisualIndex(input:unknown,reference:DrawingDocumentRevisionIndexReference,
 dependencies:DrawingDocumentRevisionDependencies,signal?:AbortSignal):Promise<AuthorizedDrawingDocumentVisualIndex> {
 signal?.throwIfAborted();
 const ownedReference=Object.freeze(drawingDocumentRevisionIndexReferenceSchema.parse(reference)),owner=dependencies;
 const projectsPort=owner.projects,locateFilePort=owner.locateFile,getResultPort=owner.getResult,blobStore=owner.blobStore,streamPort=blobStore?.stream;
 const namespace=owner.blobNamespace??process.env.PLATFORM_PRESET_ID??"foundry-platform",projects=projectsPort?.call(owner);
 if(typeof locateFilePort!=="function"||typeof streamPort!=="function")throw new Error("A visual PDF comparison requires its authorized metadata ports.");
 const denied=async():Promise<never>=>{throw new Error("A visual PDF metadata reader cannot access source bytes or mutate storage.");};
 const capturedStore:DrawingDocumentRevisionDependencies["blobStore"]=Object.freeze({read:denied,write:denied,delete:denied,list:denied,
  stream:streamPort.bind(blobStore)});
 const captured:DrawingDocumentRevisionDependencies={projects:()=>projects!,blobStore:capturedStore,blobNamespace:namespace,
  locateFile:locateFilePort.bind(owner),...(getResultPort?{getResult:getResultPort.bind(owner)}:{})};
 return openAuthorizedDrawingDocumentIndex(input,ownedReference,captured,signal,true);
}

/** Native compare owns the full reader until both logical scans have drained.
 * This is independent of visual metadata and does not qualify path/OCR/measure. */
export async function openAuthorizedDrawingDocumentStoredRevisionIndex(input:unknown,reference:DrawingDocumentRevisionIndexReference,
 dependencies:DrawingDocumentRevisionDependencies,signal?:AbortSignal):Promise<AuthorizedDrawingDocumentStoredRevisionIndex> {
 signal?.throwIfAborted();
 const ownedReference=Object.freeze(drawingDocumentRevisionIndexReferenceSchema.parse(reference)),owner=dependencies;
 const projectsPort=owner.projects,locateFilePort=owner.locateFile,getResultPort=owner.getResult,blobStore=owner.blobStore,streamPort=blobStore?.stream;
 const namespace=owner.blobNamespace??process.env.PLATFORM_PRESET_ID??"foundry-platform",projects=projectsPort?.call(owner);
 if(typeof locateFilePort!=="function"||typeof streamPort!=="function"||typeof getResultPort!=="function")
  throw new Error("A native PDF comparison requires current authorized source/index ports.");
 const denied=async():Promise<never>=>{throw new Error("A native comparison index reader cannot read source bytes or mutate storage.");};
 const captured:DrawingDocumentRevisionDependencies={projects:()=>projects!,blobNamespace:namespace,
  blobStore:Object.freeze({read:denied,write:denied,delete:denied,list:denied,stream:streamPort.bind(blobStore)}),
  locateFile:locateFilePort.bind(owner),getResult:getResultPort.bind(owner)};
 const opened=await openAuthorizedDrawingDocumentIndex(input,ownedReference,captured,signal,true,true),storedIndex=opened.storedIndex;
 if(!storedIndex)throw new Error("The authorized native comparison reader was not opened.");
 return Object.freeze({source:snapshotDrawingDocumentResult(opened.source),storedIndex,revalidate:opened.revalidate,close:()=>closeFoundryDrawingDocumentStoredIndex(storedIndex)});
}
