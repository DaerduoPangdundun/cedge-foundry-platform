import {createFreeApplicationNativeOperationBridge,FREE_APPLICATION_NATIVE_METHODS} from "../runtime/freeApplicationNativeOperations";
import {createFreeApplicationDrawingUnitsBridge} from "../drawing/freeApplicationDrawingUnitsBridge";
import type {FreeApplicationDrawingUnitsSource} from "../drawing/freeApplicationDrawingUnits";
import type { ToolResultResponse, ToolRunResponse } from "#shared";
import type {
  PlatformApplicationLaunchResponse,
  PlatformFreeApplicationArtifactResponse,
  DrawingDocumentNativeTextPreviewAvailability,
  FreeApplicationOpenedTask,
  DrawingDocumentStoredIndexManifest
} from "#shared/applications";
import { apiBlob, apiFetch, apiGet, apiPost } from "../../../shared/api";
import {createFreeApplicationLogicHost} from "../runtime/freeApplicationLogicHost";
import { createFreeApplicationGovernedActionBridge } from "../runtime/freeApplicationGovernedActions";
import { FreeApplicationOperationError, withFreeApplicationPhase } from "./freeApplicationErrors";
import { cadPreviewArtifact, type CadPreviewArtifact } from "../../agent-studio/editor/AgentRunToolResultModel";
import { runtimeAgentRequestScope } from "../../agent-studio/model/resourceBinding";
import { freeApplicationPreviewViewport, freeApplicationViewportId, freeApplicationViewportRect,
  type FreeApplicationPreviewViewport, type FreeApplicationViewportRect } from "../preview/freeApplicationPreviewViewport";
import { createFreeApplicationTextExporter, type FreeApplicationPendingTextDownload } from "../downloads/freeApplicationTextDownload";
import { freeApplicationCadAnnotations,assertCadReviewSourceSeals } from "../drawing/freeApplicationCadAnnotations";
import type { CadEvidencePreview, CadPreviewPresentation } from "../../agent-studio/editor/CadAnnotationGeometry";
import {parseCadReviewDocument,cadReviewMeasurements, type CadReviewDocument} from "#shared/applications";
import {DRAWING_DOCUMENT_INDEX_SCHEMA,DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA,type DrawingDocumentIndexQuery} from "#shared/applications";
import {assertDrawingDocumentSource,drawingDocumentCoordinateFrame,drawingDocumentNativeReference,drawingDocumentPagePreview,assertDrawingDocumentNativePathCapability} from "../documents/freeApplicationDrawingDocument";
import {DRAWING_DOCUMENT_INDEX_HOST_LIMITS,readDrawingDocumentIndexManifest,readDrawingDocumentIndexQueryPage,readDrawingDocumentStoredIndexManifest,readDrawingDocumentStoredIndexQueryPage,drawingDocumentStoredIndexScene,type DrawingDocumentIndexScene} from "../documents/freeApplicationDrawingDocumentIndex";
import {readDrawingDocumentNativePathEvidence,drawingDocumentNativePathEvidenceUnionView,type DrawingDocumentNativePathEvidence} from "../documents/freeApplicationDrawingDocumentNativePath";
import {createDrawingDocumentStoredNativeSelection} from "../documents/freeApplicationDrawingDocumentSelection";
import {drawingDocumentNativeTextPreviewReference} from "../documents/freeApplicationDrawingDocumentTextReference";
import {drawingDocumentNativeTextFocus} from "../documents/freeApplicationDrawingDocumentTextFocus";
import {drawingDocumentNativeRevisionPreviewReference} from "../documents/freeApplicationDrawingDocumentRevisionReference";
import {drawingDocumentNativeRevisionFocus} from "../documents/freeApplicationDrawingDocumentRevisionFocus";
import {createCadPreviewDocumentRegion,createCadPreviewDocumentNativeQueryRegion,createCadPreviewDocumentNativeQueryBoundsRegion,createCadPreviewDocumentPageDisplay,type CadPreviewDocumentPageDisplay,type CadLegacyPreviewDocumentRegion} from "../../agent-studio/editor/CadPreviewDocumentRegion";
import {createCadPreviewVisualComparison,type CadPreviewVisualComparison,type CadVisualComparisonMode} from "../../agent-studio/editor/CadPreviewVisualComparison";
import {freeApplicationComparisonBatchRequest} from "../documents/freeApplicationComparisonBatch";
import {readDrawingDocumentVisualComparison} from "../documents/freeApplicationDrawingDocumentVisualComparison";
import {readDrawingDocumentRevisionToolResult} from "../documents/freeApplicationDrawingDocumentRevisionContract";
import {assertDrawingDocumentComparisonStorageCapability} from "../documents/freeApplicationDrawingDocumentDerived";
import type {DrawingDocumentRevisionRequest,DrawingDocumentRevisionSource} from "#shared/applications";
import {drawingDocumentTextMatchById, readDrawingDocumentTextMatchesResult, type DrawingDocumentTextMatchHostRequest,type DrawingDocumentTextMatchHostExpectation,drawingDocumentTextMatchHostRequest} from "../documents/freeApplicationDrawingDocumentTextMatches";
import {readDrawingDocumentTextDirectoryDescriptor,type DrawingDocumentTextDirectoryHostDescriptor,DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE,readPdfNativeTextProfileQualifications,resolvePdfNativeTextProfileQualification,pdfNativeTextExtractionReceipt} from '../documents/freeApplicationDrawingDocumentTextDirectory';
import {drawingDocumentOcrEvidence} from "../drawing/freeApplicationDrawingOcr";
import {loadDrawingGeoreferenceMapPreview,type FreeApplicationMapPreview} from "../drawing/freeApplicationDrawingGeoreference";
import {loadFunctionMapPreview,functionMapPreviewReference} from '../preview/freeApplicationFunctionMap';
import {cadReviewWorkbookRequest,cadReviewWorkbook,cadReviewDownload} from "../../agent-studio/editor/CadReviewExport";
import {createFreeApplicationToolCapabilities} from "../runtime/freeApplicationToolCapabilities";
import {assertFreeApplicationStateKey,assertFreeApplicationStateValue,freeApplicationTextDownload} from "#shared/applications";
import {freeApplicationDocumentRegionRequest,freeApplicationDocumentRegionPage,readFreeApplicationDocumentRegion,freeApplicationPageDisplayRequest,readFreeApplicationPageDisplay} from "../documents/freeApplicationDocumentRegion";

export type FreeApplicationHttp = {apiGet:typeof apiGet;apiPost:typeof apiPost;apiBlob:typeof apiBlob;apiFetch:typeof apiFetch};
export interface FreeApplicationPublicAccess {http:FreeApplicationHttp;frameUrl:string;artifactUrl:(path:string)=>string}

export const FREE_APPLICATION_CHANNEL = "foundry.free-application/v1";
export const FREE_APPLICATION_SANDBOX = "allow-scripts allow-downloads";

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function sameReviewFrame(left:CadReviewDocument["coordinateFrame"],right:CadReviewDocument["coordinateFrame"]){
  if(!left||!right)return left===right;
  return left.coordinateSystem===right.coordinateSystem&&left.pageNumber===right.pageNumber&&left.pageFingerprint===right.pageFingerprint&&left.width===right.width&&left.height===right.height&&left.rotation===right.rotation&&left.cropBox.every((value,index)=>value===right.cropBox[index]);
}
function sameStoredMetadata(left:unknown,right:unknown):boolean{
  if(left===right)return true;
  if(Array.isArray(left)&&Array.isArray(right))return left.length===right.length&&left.every((value,index)=>sameStoredMetadata(value,right[index]));
  if(!left||!right||typeof left!=="object"||typeof right!=="object"||Array.isArray(left)||Array.isArray(right))return false;
  const l=left as Record<string,unknown>,r=right as Record<string,unknown>;
  return Object.keys(l).length===Object.keys(r).length&&Object.keys(l).every(key=>Object.hasOwn(r,key)&&sameStoredMetadata(l[key],r[key]));
}

export async function loadFreeApplication(slug: string) {
  try {
    const launch = await apiGet<PlatformApplicationLaunchResponse>(`/api/apps/directory/${encodeURIComponent(slug)}/launch`, { retry: false, dedupe: false });
    const artifact = await apiGet<PlatformFreeApplicationArtifactResponse>(launch.artifact.loadPath, { retry: false, dedupe: false });
    if (artifact.version !== launch.binding.applicationVersion || artifact.sha256 !== launch.artifact.sha256
      || await sha256(new TextEncoder().encode(artifact.html)) !== artifact.sha256) {
      throw new FreeApplicationOperationError("PUBLICATION_CHANGED", "load_application", 409);
    }
    return { launch, artifact };
  } catch (error) { throw withFreeApplicationPhase(error, "load_application"); }
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

const RESERVED_INPUT = new Set([
  "projectId", "resourceId", "resourceType", "projectBinding", "applicationBinding", "agentId", "cadToolConfiguration",
  "toolConfiguration", "toolConfigurations", "toolConfig", "toolBinding", "credentialActor", "principal", "actor", "actorGroups", "actorPermissions", "actorMarkingIds", "organizationId", "spaceId",
  "unrestricted", "elevation", "sessionSourceAccess", "sourceResourceId", "sourceId", "sourceTypeId"
]);

/** Each frame receives a bounded capability set; it never receives an HTTP proxy or credentials. */
export function createFreeApplicationBridge(
  launch: PlatformApplicationLaunchResponse,
  options: { locale: string; publicAccess?:FreeApplicationPublicAccess;
    onPreview: (preview: CadPreviewArtifact | CadEvidencePreview, focusHandle?: string, viewport?: FreeApplicationPreviewViewport, presentation?: CadPreviewPresentation) => void;
    onMapPreview?: (preview: FreeApplicationMapPreview, viewport?: FreeApplicationPreviewViewport) => void;
    onViewportUpdate?: (id: string, rect: FreeApplicationViewportRect | null) => void;
    onViewportClear?: (id: string) => void;
    onTextDownloadChange?: (download: FreeApplicationPendingTextDownload | null) => void;
    onCadApplicationTools?: (payload: {taskId:string;resultId:string;sourceSha256:string}) => void;
    onReviewChange?: (payload: {taskId: string; resultId: string; document: CadReviewDocument}) => void;
    onApplicationShareControl?: (inline: boolean) => void;
    onApplicationShareOpen?: () => void;
    onDrawingUnits?: (source: FreeApplicationDrawingUnitsSource) => void;
  }
) {
  const http=options.publicAccess?.http??{apiGet,apiPost,apiBlob,apiFetch};
  const logicHost=createFreeApplicationLogicHost(launch,{post:(path,body,signal)=>http.apiPost(path,body,{retry:false,signal}),assertCurrent,assertActive,publicAccess:Boolean(options.publicAccess)});
  const results = new Map<string, Record<string, unknown>>();
  const resultSeals=new Map<string,string>();
  const savedCadResultRefs=new Map<string,{taskId:string;sha256:string}>();
  const toolCapabilities = createFreeApplicationToolCapabilities(launch);
  const evidenceScenes = new Map<string, CadEvidencePreview["scene"]>();
  const pendingIndexCatalogControllers=new Set<AbortController>();
  const documentManifests=new Map<string,Awaited<ReturnType<typeof readDrawingDocumentStoredIndexManifest>>>();
  const textExporter = createFreeApplicationTextExporter({ projectId: launch.binding.projectId,
    resourceId: launch.binding.resourceId, version: launch.binding.applicationVersion }, options.onTextDownloadChange);
  const allowedResources = new Set(launch.bridge.resourceIds);
  const drawingUnitsBridge = createFreeApplicationDrawingUnitsBridge(launch, {publicAccess: Boolean(options.publicAccess),
    get: (path, signal) => http.apiGet(path, {signal, retry:false, dedupe:false}),
    post: (path, body, signal) => http.apiPost(path, body, {signal, retry:false}),
    assertCurrent, assertActive, retained: ref => results.has(ref.resultId) && resultSeals.get(ref.resultId) === ref.sha256,
    onOpen: options.onDrawingUnits});
  const nativeBridge=createFreeApplicationNativeOperationBridge(launch,{http:{get:(path,signal)=>http.apiGet(path,{signal,retry:false,dedupe:false}),post:(path,body,signal)=>http.apiPost(path,body,{signal})},assertCurrent,assertActive});
  let disposed = false, previewSequence = 0;
  let activeViewportId: string | null = null, pendingViewportId: string | null = null;
  let viewportRevision = 0, activeViewportRect: FreeApplicationViewportRect | null = null;
  let activeReviewSource:{sourceSha256:string;coordinateFrame?:CadReviewDocument["coordinateFrame"]}|null=null;
  let activeMapPreview:FreeApplicationMapPreview|null=null,pendingMapController:AbortController|null=null;
  let pendingDocumentController:AbortController|null=null;
  const pendingRegionControllers=new Set<AbortController>();
  const pendingNativeTextControllers=new Set<AbortController>();
  const pendingCadToolControllers=new Set<AbortController>();
  const pendingPreviewRegionControllers=new Set<AbortController>();
  let activeVisualComparisonKey:string|null=null,activeVisualComparisonRequestKey:string|null=null;
  const pendingVisualComparisonReads=new Map<AbortSignal,{controller:AbortController;cancel:()=>void}>();
  let displayPostTail:Promise<void>=Promise.resolve();
  function reserveDisplayPost(){
    const previous=displayPostTail;let release!:()=>void;const settled=new Promise<void>(done=>{release=done;});displayPostTail=previous.then(()=>settled);
    return{release,async run(signal:AbortSignal,read:()=>Promise<Response>):Promise<Response>{try{await previous;signal.throwIfAborted();return await read();}finally{release();}}};
  }
  function finishVisualComparisonRead(signal:AbortSignal){const entry=pendingVisualComparisonReads.get(signal);if(entry){signal.removeEventListener("abort",entry.cancel);pendingVisualComparisonReads.delete(signal);}}
  function abortVisualComparison(){activeVisualComparisonKey=null;activeVisualComparisonRequestKey=null;for(const [signal,entry] of pendingVisualComparisonReads){entry.controller.abort();signal.removeEventListener("abort",entry.cancel);}pendingVisualComparisonReads.clear();}
  let activeDocumentRegionKey:string|null=null;
  let activePageDisplayKey:string|null=null,activePageDisplayRequestKey:string|null=null;const pendingPageDisplayControllers=new Set<AbortController>();
  function abortPageDisplay(){activePageDisplayKey=null;activePageDisplayRequestKey=null;for(const controller of pendingPageDisplayControllers)controller.abort();}
  function abortPreviewDocumentRegions(){activeDocumentRegionKey=null;for(const controller of pendingPreviewRegionControllers)controller.abort();pendingPreviewRegionControllers.clear();}
  function clearMap(){activeMapPreview?.dispose();activeMapPreview=null;}
  let binaryDownload:{url:string;timer:number}|null=null;
  function clearBinary(){if(binaryDownload){URL.revokeObjectURL(binaryDownload.url);window.clearTimeout(binaryDownload.timer);binaryDownload=null;options.onTextDownloadChange?.(null);}}
  function retainResults(entries: Array<{resultId: string; result: Record<string, unknown>;sha256?:string}>) {
    for (const entry of entries){results.set(entry.resultId, entry.result);if(typeof entry.sha256==="string"&&/^[a-f0-9]{64}$/u.test(entry.sha256))resultSeals.set(entry.resultId,entry.sha256);}
    while (results.size > 384){const key=results.keys().next().value!;results.delete(key);resultSeals.delete(key);savedCadResultRefs.delete(key);}
  }
  function assertActive() { if (disposed) throw new FreeApplicationOperationError("FRAME_CLOSED", "frame"); }

  async function assertCurrent(signal?:AbortSignal) {
    try {
      signal?.throwIfAborted();
      const current = await http.apiGet<PlatformApplicationLaunchResponse>(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/launch?${new URLSearchParams({projectId:launch.binding.projectId})}`, { retry: false, dedupe: false, ...(signal?{signal}:{}) });
      signal?.throwIfAborted();
      if (current.binding.projectId !== launch.binding.projectId || current.binding.resourceId !== launch.binding.resourceId) {
        throw new FreeApplicationOperationError("BINDING_CHANGED", "check_publication", 409);
      }
      if (current.binding.applicationVersion !== launch.binding.applicationVersion || current.artifact.sha256 !== launch.artifact.sha256 || current.application.slug !== launch.application.slug) {
        throw new FreeApplicationOperationError("PUBLICATION_CHANGED", "check_publication", 409);
      }
    } catch (error) { throw withFreeApplicationPhase(error, "check_publication"); }
  }

  function agentScope() {
    if (!launch.bridge.agent) throw new Error("This application has no published tool binding.");
    const binding = { projectId: launch.binding.projectId, resourceId: launch.bridge.agent.resourceId, resourceType: "runtime-agent" as const };
    return { binding, scope: runtimeAgentRequestScope(binding), query: new URLSearchParams(binding).toString() };
  }

  function resultArtifact(payload: Record<string, unknown>) {
    if (typeof payload.resultId !== "string" || !Number.isSafeInteger(payload.artifactIndex)
      || Number(payload.artifactIndex) < 0) throw new Error("Invalid application artifact.");
    const result = results.get(payload.resultId);
    const artifacts = result?.artifacts;
    if (!result || !Array.isArray(artifacts) || Number(payload.artifactIndex) >= artifacts.length) {
      throw new Error("Artifact is outside this application's results.");
    }
    const artifact = record(artifacts[Number(payload.artifactIndex)]);
    const { query } = agentScope();
    const saved=options.publicAccess?undefined:savedCadResultRefs.get(payload.resultId);
    const url=saved&&resultSeals.get(payload.resultId)===saved.sha256&&record(result.drawing).sourceScope==="project_file"&&["cad_scene","cad_partial_scene"].includes(String(artifact.kind))
      ? `/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/tasks/${encodeURIComponent(saved.taskId)}/results/${encodeURIComponent(payload.resultId)}/artifacts/${Number(payload.artifactIndex)}?${new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion),sha256:saved.sha256})}`
      : `/api/tool-results/${encodeURIComponent(payload.resultId)}/artifacts/${Number(payload.artifactIndex)}?${query}`;
    return { result, artifact, url: options.publicAccess?.artifactUrl(url) ?? url };
  }
  async function sealedDocumentResult(resultId:string,seal:string,signal:AbortSignal){
    const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
    const opened=await http.apiPost<{resultId:string;sha256:string;result:Record<string,unknown>;drawingDocumentTextRequest?:DrawingDocumentTextMatchHostRequest;drawingDocumentRevisionRequest?:DrawingDocumentRevisionRequest}>(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(resultId)}/open?${query}`,{sha256:seal},{signal});
    assertActive();signal.throwIfAborted();
    if(opened.resultId!==resultId||opened.sha256!==seal)throw new FreeApplicationOperationError("RESULT_CHANGED","scene_load",409);
    if(opened.drawingDocumentRevisionRequest)assertDrawingDocumentComparisonStorageCapability(opened.drawingDocumentRevisionRequest as unknown as Record<string,unknown>,launch.bridge.publicConfiguration);
    assertDrawingDocumentSource(opened.result,launch.binding.projectId,launch.bridge.resourceIds);retainResults([opened]);return opened;
  }
  async function sealedStoredDocumentManifest(opened:Awaited<ReturnType<typeof sealedDocumentResult>>,signal:AbortSignal){
    if(opened.result.operation!=="index")throw new Error("Native PDF evidence requires its independently sealed index.");
    const index=record(opened.result.index),source=assertDrawingDocumentSource(opened.result,launch.binding.projectId,launch.bridge.resourceIds);
    if(index.artifactIndex!==0||!Array.isArray(opened.result.artifacts)||opened.result.artifacts.length!==1)throw new Error("Native PDF evidence requires exactly its one sealed manifest artifact.");
    const stored=resultArtifact({resultId:opened.resultId,artifactIndex:index.artifactIndex}),artifact=record(stored.artifact),binary=record(artifact.payload);
    const indexFrame=drawingDocumentCoordinateFrame(record(opened.result.page).coordinateFrame);
    if(index.schemaVersion!==DRAWING_DOCUMENT_INDEX_SCHEMA&&index.schemaVersion!==DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA||artifact.kind!=="drawing_document_index"||artifact.sourceSha256!==source.sourceSha256||artifact.pageNumber!==indexFrame.pageNumber
      ||artifact.pageFingerprint!==indexFrame.pageFingerprint||!sameReviewFrame(drawingDocumentCoordinateFrame(artifact.coordinateFrame),indexFrame)
      ||binary.kind!=="tool_result_artifact"||binary.mediaType!=="application/json"||typeof binary.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(binary.sha256)||binary.sha256!==index.manifestSha256
      ||!Number.isSafeInteger(binary.sizeBytes)||Number(binary.sizeBytes)<1||Number(binary.sizeBytes)>DRAWING_DOCUMENT_INDEX_HOST_LIMITS.manifestBytes)throw new Error("The sealed native PDF manifest changed.");
    toolCapabilities.get("agent.inspect_drawing_document")!.filterResult({operation:"index",fileId:source.fileId,expectedSourceSha256:source.sourceSha256,pageNumber:indexFrame.pageNumber},opened.result);
    const key=JSON.stringify([opened.resultId,opened.sha256,binary.sha256,source.sourceSha256,indexFrame]);
    let manifest=documentManifests.get(key);
    if(!manifest){const blob=await http.apiBlob(stored.url,{signal});assertActive();signal.throwIfAborted();
      if(blob.size!==binary.sizeBytes)throw new Error("The native PDF manifest artifact size changed.");
      const content=new Uint8Array(await blob.arrayBuffer());signal.throwIfAborted();
      if(content.byteLength!==binary.sizeBytes||await sha256(content)!==binary.sha256)throw new Error("The native PDF manifest artifact integrity check failed.");
      const namespace=index.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA?typeof binary.blobRef==="string"?/^(?:local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/[A-Za-z0-9_.-]+\/[a-f0-9]{64}$/u.exec(binary.blobRef)?.[1]:undefined:undefined;
      if(index.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA&&!namespace)throw new Error("The pooled index's sealed artifact namespace changed.");
      manifest=await readDrawingDocumentStoredIndexManifest(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(content)),{sourceSha256:source.sourceSha256,pageNumber:indexFrame.pageNumber,coordinateFrame:indexFrame,...(namespace?{blobNamespace:namespace}:{})});
      assertActive();signal.throwIfAborted();
      if(manifest.schemaVersion!==index.schemaVersion)throw new Error("The index result and independently sealed storage schema differ.");
      documentManifests.set(key,manifest);while(documentManifests.size>4)documentManifests.delete(documentManifests.keys().next().value!);
    }
    if(manifest.schemaVersion!==index.schemaVersion)throw new Error("The index storage schema changed.");
    if(manifest.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA&&(index.parserProfile!==manifest.header.parserProfile
      ||!sameStoredMetadata(index.summary,manifest.summary)||index.nativeTextDirectory!==undefined))throw new Error("The pooled index result differs from its sealed native metadata.");
    const directory=manifest.schemaVersion===DRAWING_DOCUMENT_INDEX_SCHEMA?manifest.nativeTextDirectory:undefined;
    if(directory===undefined?index.nativeTextDirectory!==undefined:index.nativeTextDirectory===undefined
      ||JSON.stringify(readDrawingDocumentTextDirectoryDescriptor(index.nativeTextDirectory,manifest.summary))!==JSON.stringify(directory))throw new Error("The native PDF directory differs from its independently sealed index origin.");
    return {manifest,indexFrame,indexManifestSha256:binary.sha256,source};
  }
  /** Existing proof and native revision grants remain strictly v1. Pixel comparison and text matching use independently sealed stored metadata. */
  async function sealedDocumentManifest(opened:Awaited<ReturnType<typeof sealedDocumentResult>>,signal:AbortSignal){
    const sealed=await sealedStoredDocumentManifest(opened,signal);
    if(sealed.manifest.schemaVersion!==DRAWING_DOCUMENT_INDEX_SCHEMA)throw new Error("This evidence operation is not qualified for pooled PDF index storage.");
    return {...sealed,manifest:sealed.manifest};
  }

  /** A publication selects exact qualified tuples; result JSON never supplies its own qualification. */
  function nativeTextProfileExpectation(manifest:DrawingDocumentStoredIndexManifest,request:DrawingDocumentTextMatchHostRequest){
    const configuration=record(launch.bridge.publicConfiguration),hasQualifications=Object.hasOwn(configuration,"pdfNativeTextProfileQualifications");
    const qualifications=hasQualifications?readPdfNativeTextProfileQualifications(configuration.pdfNativeTextProfileQualifications):undefined;
    const parserProfile=manifest.header.parserProfile,extractionReceipt=pdfNativeTextExtractionReceipt(parserProfile,qualifications);
    if(!extractionReceipt||manifest.header.parserVersion!=="1.27.2.3")throw new Error("This sealed native text profile is outside the application's qualified publication.");
    const qualified=qualifications===undefined?undefined:resolvePdfNativeTextProfileQualification(parserProfile,qualifications);
    const directory=manifest.schemaVersion===DRAWING_DOCUMENT_INDEX_SCHEMA?manifest.nativeTextDirectory as DrawingDocumentTextDirectoryHostDescriptor|undefined:undefined;
    if(directory&&hasQualifications&&!qualified)throw new Error("The sealed native directory profile is absent from this publication.");
    const fast=request.searchMode===DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE;
    let directoryReceipt:string|undefined;
    if(fast||directory&&qualified){
      directoryReceipt=qualified?.directoryProducerReceiptSha256??(typeof configuration.pdfNativeTextDirectoryProducerReceiptSha256==="string"?configuration.pdfNativeTextDirectoryProducerReceiptSha256:undefined);
      const producer=qualified?.directoryProducerProfile??"native-text-directory-producer.v1:complete-line-bookends-exact-footer";
      if(!directory||!directoryReceipt||directory.producerProfile!==producer)throw new Error("Native text matching requires its exact independently qualified directory producer.");
      readDrawingDocumentTextDirectoryDescriptor(directory,manifest.summary,directoryReceipt);
    }
    return {expectedQualificationReceiptSha256:extractionReceipt,...(directoryReceipt?{expectedDirectoryQualificationReceiptSha256:directoryReceipt}:{})};
  }
  async function qualifiedNativeTextExpectation(value:DrawingDocumentTextMatchHostRequest,signal:AbortSignal):Promise<DrawingDocumentTextMatchHostExpectation>{
    const request=drawingDocumentTextMatchHostRequest(value);
    const opened=await sealedDocumentResult(request.indexResultId,request.indexResultSha256,signal);
    const {manifest,indexFrame,indexManifestSha256,source}=await sealedStoredDocumentManifest(opened,signal);
    if(source.fileId!==request.fileId||source.sourceSha256!==request.expectedSourceSha256||indexFrame.pageNumber!==request.pageNumber
      ||request.sourceResourceId!==undefined&&request.sourceResourceId!==source.resourceId
      ||request.expectedPageFingerprint!==undefined&&request.expectedPageFingerprint!==indexFrame.pageFingerprint)
      throw new Error("The native text request and independently authorized index source differ.");
    const receipts=nativeTextProfileExpectation(manifest,request),base=manifest.header.coordinateFrame;
    const swaps=request.rotation===90||request.rotation===270;
    const physical={...base,width:swaps?base.height:base.width,height:swaps?base.width:base.height,rotation:((base.rotation+request.rotation!)%360) as typeof base.rotation};
    // A derived view frame binds the verified physical page and explicit extra rotation;
    // it does not claim that a PNG preview or visible-ink proof has been produced.
    const currentCoordinateFrame=request.rotation===0?indexFrame:{...physical,pageFingerprint:await sha256(new TextEncoder().encode(JSON.stringify({schemaVersion:"drawing-document-page-frame.v1",sourceSha256:source.sourceSha256,...physical})))};
    assertActive();signal.throwIfAborted();
    return {request,source:{sourceScope:"project_file",...source},projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds,
      indexResult:{resultId:opened.resultId,sha256:opened.sha256},indexManifestSha256,manifest,currentCoordinateFrame,...receipts};
  }

  async function loadDocumentRegion(value:unknown,requestOptions:{signal?:AbortSignal;preview?:boolean;guard?:()=>void}={}){
    assertActive();requestOptions.signal?.throwIfAborted();requestOptions.guard?.();
    if(!launch.bridge.tools.includes("agent.inspect_drawing_document"))throw new Error("The original PDF preview is outside this application's capabilities.");
    const request=freeApplicationDocumentRegionRequest(value);
    if(resultSeals.get(request.resultId)!==request.sha256)throw new Error("The document region requires this application's retained sealed page.");
    const retained=freeApplicationDocumentRegionPage(results.get(request.resultId)!,request,launch.binding.projectId,launch.bridge.resourceIds);
    if(pendingRegionControllers.size>=2)throw new FreeApplicationOperationError("REQUEST_BUSY","scene_load",429);
    const controller=new AbortController();pendingRegionControllers.add(controller);
    if(requestOptions.preview)pendingPreviewRegionControllers.add(controller);
    const abort=()=>controller.abort(requestOptions.signal?.reason);requestOptions.signal?.addEventListener("abort",abort,{once:true});if(requestOptions.signal?.aborted)abort();
    try{
      await assertCurrent();assertActive();controller.signal.throwIfAborted();requestOptions.guard?.();
      const opened=await sealedDocumentResult(request.resultId,request.sha256,controller.signal);
      const expected=freeApplicationDocumentRegionPage(opened.result,request,launch.binding.projectId,launch.bridge.resourceIds);
      if(JSON.stringify(expected.source)!==JSON.stringify(retained.source)||!sameReviewFrame(expected.frame,retained.frame))
        throw new FreeApplicationOperationError("RESULT_CHANGED","scene_load",409);
      const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});

      const response=await http.apiFetch(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(request.resultId)}/region-preview?${query}`,
        {method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json",Accept:"image/png"},body:JSON.stringify({sha256:request.sha256,
          artifactIndex:0,pageFingerprint:expected.frame.pageFingerprint,bounds:request.bounds,pixelsPerPagePoint:request.pixelsPerPagePoint})});
      const rendered=await readFreeApplicationDocumentRegion(response,{request,...expected},controller.signal);
      await assertCurrent();assertActive();controller.signal.throwIfAborted();requestOptions.guard?.();return rendered;
    }finally{requestOptions.signal?.removeEventListener("abort",abort);pendingRegionControllers.delete(controller);pendingPreviewRegionControllers.delete(controller);}
  }

  async function execute(operation: string, value: unknown): Promise<unknown> {
    assertActive();
    if(FREE_APPLICATION_NATIVE_METHODS.has(operation)){
      if(options.publicAccess)throw new FreeApplicationOperationError("REQUEST_INVALID","bridge",403);
      return nativeBridge.execute(operation,value);
    }
    if (["loadGovernedAction","checkGovernedActionEvidence","createGovernedActionProposal","loadGovernedActionProposal","findGovernedActionProposal"].includes(operation)) {
      return createFreeApplicationGovernedActionBridge(launch, {
        get: path => http.apiGet(path, {retry:false,dedupe:false}),
        post: (path,body) => http.apiPost(path, body, {retry:false}),
        assertCurrent, assertActive
      })(operation,value);
    }
    const payload = record(value);
    if (operation === "openCadDrawingUnits") return drawingUnitsBridge.open(value);
    if (operation === "setApplicationShareControl" || operation === "openApplicationShare") {
      if (options.publicAccess) throw new FreeApplicationOperationError("REQUEST_INVALID", "bridge", 403);
      if (operation === "setApplicationShareControl") {
        if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(payload).length !== 1 || typeof payload.inline !== "boolean")
          throw new Error("Invalid application sharing control.");
      } else if (value !== undefined && (value === null || typeof value !== "object" || Array.isArray(value) || Object.keys(payload).length)) {
        throw new Error("Unexpected application sharing fields.");
      }
      if (!options.onApplicationShareControl || !options.onApplicationShareOpen) return {available: false};
      if (operation === "setApplicationShareControl") options.onApplicationShareControl(payload.inline as boolean);
      else { await assertCurrent(); assertActive(); options.onApplicationShareOpen(); }
      return {available: true};
    }
    if (operation === "runReadonlyFunction") {
      return logicHost.run(value);
    }
    if(operation==="renderDocumentRegion")return loadDocumentRegion(value);
    if(["createResultShare","listResultShares","revokeResultShare"].includes(operation)){
      await assertCurrent();assertActive();
      const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)}),path=`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/result-shares`;
      if(operation==="listResultShares"){if(value!==undefined&&Object.keys(payload).length)throw new Error("Unexpected result share query fields.");return http.apiGet(`${path}?${query}`,{retry:false,dedupe:false});}
      if(operation==="revokeResultShare"){
        if(Object.keys(payload).some(key=>key!=="shareId")||typeof payload.shareId!=="string"||!/^[a-f0-9-]{36}$/iu.test(payload.shareId))throw new Error("Invalid result share reference.");
        return http.apiPost(`${path}/${encodeURIComponent(payload.shareId)}/revoke?${query}`,{});
      }
      if(Object.keys(payload).some(key=>!["capability","reference","title","expiresAt","password"].includes(key))||typeof payload.capability!=="string"||!/^[a-z][a-z0-9-]{0,79}$/u.test(payload.capability)||!payload.reference||typeof payload.reference!=="object"||Array.isArray(payload.reference)||JSON.stringify(payload).length>16*1024||typeof payload.title!=="string"||!payload.title.trim()||payload.title.length>120||typeof payload.expiresAt!=="string"||!Number.isFinite(Date.parse(payload.expiresAt))||payload.password!==undefined&&(typeof payload.password!=="string"||payload.password.length<12||payload.password.length>256))throw new Error("Invalid result share request.");
      const created=await http.apiPost<{share:Record<string,unknown>;url:string}>(`${path}?${query}`,payload);assertActive();
      if(typeof created.url!=="string"||!created.url.startsWith("/")||created.url.startsWith("//"))throw new Error("Invalid result share link.");
      const link=new URL(created.url,window.location.origin);if(link.origin!==window.location.origin||link.username||link.password||!["http:","https:"].includes(link.protocol))throw new Error("Result share link is outside the platform.");
      return {...created,url:link.href};
    }
    if(operation==="deriveCadReviewMeasurements"){
      await assertCurrent();assertActive();
      if(Object.keys(payload).some(key=>key!=="document")||!activeReviewSource)throw new Error("A reviewed measurement requires this application's active source preview.");
      const document=parseCadReviewDocument(payload.document,activeReviewSource.sourceSha256);
      if(!sameReviewFrame(document.coordinateFrame,activeReviewSource.coordinateFrame))throw new Error("The reviewed page coordinate frame changed.");
      assertCadReviewSourceSeals(document,results,resultSeals);return cadReviewMeasurements(document);
    }
    if(operation==="openApplicationResult"){
      await assertCurrent();assertActive();
      if(Object.keys(payload).some(key=>!["resultId","sha256"].includes(key))||typeof payload.resultId!=="string"||!payload.resultId||payload.resultId.length>200||typeof payload.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(payload.sha256))throw new Error("Invalid application result reference.");
      const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
      const opened=await http.apiPost<{resultId:string;sha256:string;result:Record<string,unknown>;drawingDocumentRevisionRequest?:DrawingDocumentRevisionRequest;drawingDocumentTextRequest?:DrawingDocumentTextMatchHostRequest}>(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(payload.resultId)}/open?${query}`,{sha256:payload.sha256});assertActive();if(opened.resultId!==payload.resultId||opened.sha256!==payload.sha256)throw new FreeApplicationOperationError("RESULT_CHANGED","scene_load",409);if(opened.drawingDocumentRevisionRequest)assertDrawingDocumentComparisonStorageCapability(opened.drawingDocumentRevisionRequest as unknown as Record<string,unknown>,launch.bridge.publicConfiguration);if(opened.result.operation==="search_matches"){
        if(!opened.drawingDocumentTextRequest)throw new Error("The sealed native match has no authorized original execution request.");
        const controller=new AbortController();pendingNativeTextControllers.add(controller);
        try{const expectation=await qualifiedNativeTextExpectation(opened.drawingDocumentTextRequest,controller.signal);toolCapabilities.get("agent.inspect_drawing_document")!.validate(opened.drawingDocumentTextRequest as unknown as Record<string,unknown>);toolCapabilities.get("agent.inspect_drawing_document")!.filterResult(opened.drawingDocumentTextRequest as unknown as Record<string,unknown>,opened.result);readDrawingDocumentTextMatchesResult(opened.result,expectation);await assertCurrent();assertActive();controller.signal.throwIfAborted();}
        finally{pendingNativeTextControllers.delete(controller);controller.abort();}
      }retainResults([opened]);return opened;
    }
    if(["loadApplicationState","saveApplicationState"].includes(operation)){
      await assertCurrent();assertActive();
      const write=operation==="saveApplicationState",fields=write?["key","expectedRevision","value"]:["key"];
      if(Object.keys(payload).some(key=>!fields.includes(key)))throw new Error("Application state scope cannot be overridden.");
      assertFreeApplicationStateKey(payload.key);
      const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
      const path=`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/state/${encodeURIComponent(payload.key)}?${query}`;
      if(!write)return http.apiGet(path,{retry:false,dedupe:false});
      if(!Number.isSafeInteger(payload.expectedRevision)||Number(payload.expectedRevision)<0)throw new Error("Invalid application state revision.");
      assertFreeApplicationStateValue(payload.value);return http.apiPost(path,{expectedRevision:payload.expectedRevision,value:payload.value});
    }
    if (["enqueueTask","listTaskJobs","retryTaskJob","cancelTaskJob","openTaskJob"].includes(operation)) {
      await assertCurrent();assertActive();
      const path=`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/task-jobs`;
      const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
      if(operation==="listTaskJobs"){
        if(value!==undefined&&Object.keys(payload).length)throw new Error("Unexpected application task query fields.");
        return http.apiGet(`${path}?${query}`,{retry:false,dedupe:false});
      }
      if(operation==="enqueueTask"){
        if(Object.keys(payload).some(key=>!["title","steps","sources","metadata","idempotencyKey"].includes(key))||typeof payload.title!=="string"||!Array.isArray(payload.steps)||!payload.steps.length||payload.steps.length>8||JSON.stringify(payload).length>16384)throw new Error("Invalid application task.");
        for(const value of payload.steps){const step=record(value);if(typeof step.tool!=="string"||!launch.bridge.tools.includes(step.tool))throw new Error("Tool is outside this application's capabilities.");
          for(const input of [step.input,step.fallbackInput].filter(Boolean))if(Object.keys(record(input)).some(key=>RESERVED_INPUT.has(key)))throw new Error("Application resource scope cannot be overridden.");}
        return http.apiPost(`${path}?${query}`,payload);
      }
      if(Object.keys(payload).some(key=>key!=="jobId")||typeof payload.jobId!=="string"||!/^[a-f0-9-]{36}$/iu.test(payload.jobId))throw new Error("Invalid application task reference.");
      const opened=await http.apiPost<{results:Array<{resultId:string;result:Record<string,unknown>;sha256:string}>}>(`${path}/${encodeURIComponent(payload.jobId)}/${operation==="retryTaskJob"?"retry":operation==="openTaskJob"?"open":"cancel"}?${query}`,{});
      if(operation==="openTaskJob"){assertActive();retainResults(opened.results);}return opened;
    }
    if (operation === "downloadText") {
      clearBinary();
      if(options.publicAccess){await assertCurrent();assertActive();const {request,bytes}=freeApplicationTextDownload(value);
        const download=cadReviewDownload(new Uint8Array(bytes),request.fileName,request.mimeType);binaryDownload={url:download.url,timer:window.setTimeout(clearBinary,120000)};
        options.onTextDownloadChange?.({...download,bytes:bytes.byteLength,dismiss:clearBinary});return {started:true,fileName:request.fileName,bytes:bytes.byteLength};}
      return textExporter.download(value);
    }
    if (operation === "downloadTable") {
      await assertCurrent();assertActive();
      const {fileName,sheets,exportProfile}=cadReviewWorkbookRequest(value);
      const bytes=cadReviewWorkbook(sheets,exportProfile);textExporter.clear();clearBinary();
      const download=cadReviewDownload(bytes,fileName,"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      binaryDownload={url:download.url,timer:window.setTimeout(clearBinary,120000)};
      options.onTextDownloadChange?.({...download,bytes:bytes.byteLength,dismiss:clearBinary});return {started:true,fileName:fileName,bytes:bytes.byteLength};
    }
    if (operation === "getContext") return {
      title: launch.application.title, version: launch.binding.applicationVersion,
      locale: options.locale, publicConfiguration: launch.bridge.publicConfiguration ?? {},
      bindings:{projectId:launch.binding.projectId,applicationResourceId:launch.binding.resourceId,resourceIds:[...launch.bridge.resourceIds],uploadResourceId:launch.bridge.uploadResourceId,tools:[...launch.bridge.tools]}
    };
    if (operation === "updatePreviewViewport") {
      const id = freeApplicationViewportId(payload.id);
      const rect = payload.rect === null ? null : freeApplicationViewportRect(payload.rect);
      if (id !== activeViewportId || !options.onViewportUpdate) throw new Error("Preview viewport is outside this application's active preview.");
      activeViewportRect = rect; viewportRevision += 1;
      options.onViewportUpdate(id, rect);
      return { updated: true };
    }
    if (operation === "clearPreviewViewport") {
      const id = freeApplicationViewportId(payload.id);
      if (pendingViewportId === id) { abortVisualComparison();previewSequence += 1; pendingViewportId = null;abortPreviewDocumentRegions();pendingMapController?.abort();pendingMapController=null;pendingDocumentController?.abort();pendingDocumentController=null; }
      if (activeViewportId !== id) return { cleared: false };
      abortVisualComparison();abortPageDisplay();abortPreviewDocumentRegions();
      activeViewportId = null; activeViewportRect = null;
      activeReviewSource=null;
      clearMap();
      options.onViewportClear?.(id);
      return { cleared: true };
    }
    // Fail before aborting or replacing an existing viewport. Only the Host derives nativePath requests.
    if(operation==="previewDocument"&&record(payload.nativeIndex).pathReview!==undefined){drawingDocumentNativeReference(payload.nativeIndex);assertDrawingDocumentNativePathCapability(launch.bridge.publicConfiguration);
      if(!launch.bridge.tools.includes("agent.inspect_drawing_document"))throw new Error("Native path review requires the application's drawing-document tool.");}
    if(operation==='previewFunctionMap'){if(!options.onMapPreview)throw new Error('This application has no Function map preview capability.');functionMapPreviewReference(launch,value);}
    const isPreview=operation==="previewCad"||operation==="previewDocument"||operation==="previewMap"||operation==='previewFunctionMap';
    const requestedViewport = isPreview && payload.viewport !== undefined ? freeApplicationPreviewViewport(payload.viewport) : undefined;
    const visualHint=operation==="previewDocument"&&payload.visualComparison!==undefined?record(payload.visualComparison):undefined;
    const hasComparisonFocusRevision=!!visualHint&&Object.hasOwn(visualHint,'focusRevision'),comparisonFocusRevision=hasComparisonFocusRevision?visualHint!.focusRevision:undefined;
    if(visualHint){
      if(!requestedViewport||Object.keys(payload).some(key=>!["resultId","artifactIndex","viewport","preserveCamera","visualComparison"].includes(key))
        ||Object.keys(visualHint).some(key=>!["resultId","sha256","mode","opacity","focusRegionId","focusRevision"].includes(key))
        ||typeof visualHint.resultId!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(visualHint.resultId)
        ||typeof visualHint.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(visualHint.sha256)||!["primary","secondary","overlay","difference"].includes(String(visualHint.mode))
        ||typeof visualHint.opacity!=="number"||!Number.isFinite(visualHint.opacity)||visualHint.opacity<0||visualHint.opacity>1
        ||visualHint.focusRegionId!==undefined&&(typeof visualHint.focusRegionId!=="string"||!visualHint.focusRegionId||visualHint.focusRegionId.length>200)
        ||hasComparisonFocusRevision&&(typeof comparisonFocusRevision!=="number"||!Number.isSafeInteger(comparisonFocusRevision)||comparisonFocusRevision<0)
        ||!launch.bridge.tools.includes("agent.inspect_drawing_document"))throw new Error("A read-only visual comparison requires the existing drawing viewport and exact sealed references.");
    }
    const pageDisplayRequestKey=operation==="previewDocument"&&!visualHint&&requestedViewport?JSON.stringify([payload.resultId,resultSeals.get(String(payload.resultId)),requestedViewport.id]):null;
    if(isPreview&&pageDisplayRequestKey!==activePageDisplayRequestKey)abortPageDisplay();
    const visualRequestKey=visualHint?JSON.stringify([payload.resultId,resultSeals.get(String(payload.resultId)),visualHint.resultId,visualHint.sha256,requestedViewport!.id]):null;
    if(isPreview&&visualRequestKey!==activeVisualComparisonRequestKey)abortVisualComparison();
    const previewRequest = isPreview ? ++previewSequence : 0;
    const requestedViewportRevision = viewportRevision;
    if (isPreview) {abortPreviewDocumentRegions();pendingViewportId = requestedViewport?.id ?? null;pendingMapController?.abort();pendingMapController=null;pendingDocumentController?.abort();pendingDocumentController=null;}
    const cadController=operation==="runTool"&&payload.name==="agent.cad"?new AbortController():undefined;
    if(cadController)pendingCadToolControllers.add(cadController);
    try{
    await assertCurrent(cadController?.signal);
    assertActive();cadController?.signal.throwIfAborted();
    if(operation==='previewFunctionMap'){
      if(!options.onMapPreview)throw new Error('This application has no Function map preview capability.');
      const controller=new AbortController();pendingMapController=controller;
      let preview:FreeApplicationMapPreview|undefined;
      try{
        preview=await loadFunctionMapPreview(launch,value,controller.signal,(runId,signal)=>logicHost.read(runId,signal));await assertCurrent();assertActive();
        if(previewRequest!==previewSequence){preview.dispose();return {opened:false,reason:'superseded'};}
        const preserve=requestedViewport&&activeViewportId===requestedViewport.id&&viewportRevision!==requestedViewportRevision,currentRect=activeViewportRect;
        clearMap();activeMapPreview=preview;activeReviewSource=null;pendingViewportId=null;activeViewportId=requestedViewport?.id??null;activeViewportRect=preserve?currentRect:requestedViewport??null;
        options.onMapPreview(preview,requestedViewport);if(preserve)options.onViewportUpdate?.(requestedViewport.id,currentRect);
        return {opened:true,kind:preview.kind,mode:requestedViewport?'inline':'dialog',runId:preview.resultId,resultVersion:'sha256:'+preview.resultSha256};
      }catch(error){preview?.dispose();if(activeMapPreview===preview)activeMapPreview=null;throw error;}
      finally{if(pendingMapController===controller)pendingMapController=null;}
    }
    if(operation==="previewMap"){
      if(!options.onMapPreview||!launch.bridge.tools.includes("agent.georeference_drawing"))throw new Error("This application has no published map preview capability.");
      if(Object.keys(payload).some(key=>!["resultId","expectedResultSha256","viewport"].includes(key))||typeof payload.resultId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(payload.resultId)||typeof payload.expectedResultSha256!=="string"||!/^[a-f0-9]{64}$/u.test(payload.expectedResultSha256))throw new Error("Map preview requires an exact sealed application result reference.");
      if(previewRequest!==previewSequence)return {opened:false,reason:"superseded"};
      const controller=new AbortController();pendingMapController=controller;
      let preview:FreeApplicationMapPreview|undefined;
      try{
        preview=await loadDrawingGeoreferenceMapPreview({launch,resultId:payload.resultId,expectedResultSha256:payload.expectedResultSha256,signal:controller.signal,request:http.apiFetch});
        assertActive();
        if(previewRequest!==previewSequence){preview.dispose();return {opened:false,reason:"superseded"};}
        const preserveViewport=requestedViewport&&activeViewportId===requestedViewport.id&&viewportRevision!==requestedViewportRevision,currentRect=activeViewportRect;
        clearMap();activeMapPreview=preview;activeReviewSource=null;pendingViewportId=null;activeViewportId=requestedViewport?.id??null;
        activeViewportRect=preserveViewport?currentRect:requestedViewport??null;
        options.onMapPreview(preview,requestedViewport);
        if(preserveViewport)options.onViewportUpdate?.(requestedViewport.id,currentRect);
        // Functions, blob URLs and image bytes remain exclusively in the host.
        return {opened:true,kind:"map_presentation",mode:requestedViewport?"inline":"dialog",resultId:preview.resultId,sha256:preview.resultSha256};
      }catch(error){preview?.dispose();if(activeMapPreview===preview)activeMapPreview=null;throw error;}
      finally{if(pendingMapController===controller)pendingMapController=null;}
    }
    if(operation==="listDrawingDocumentIndices"){
      const config=record(launch.bridge.publicConfiguration),modes=config.pdfNativeIndexReuseModes;
      if(!launch.bridge.tools.includes("agent.inspect_drawing_document")||!Array.isArray(modes)||modes.length>8||modes.some(v=>typeof v!=="string")||new Set(modes).size!==modes.length||!modes.includes("sealed_index_catalog_v1")
        ||typeof config.pdfNativeOperationsReceiptSha256!=="string"||!/^[a-f0-9]{64}$/u.test(config.pdfNativeOperationsReceiptSha256))throw new Error("This application does not provide an authorized native index catalog.");
      if(Object.keys(payload).some(k=>!["sourceResourceId","fileId","expectedSourceSha256","pageNumber","limit","cursor"].includes(k))
        ||typeof payload.sourceResourceId!=="string"||!allowedResources.has(payload.sourceResourceId)||typeof payload.fileId!=="string"||!payload.fileId||payload.fileId.length>200||payload.fileId.trim()!==payload.fileId
        ||typeof payload.expectedSourceSha256!=="string"||!/^[a-f0-9]{64}$/u.test(payload.expectedSourceSha256)||!Number.isSafeInteger(payload.pageNumber)||Number(payload.pageNumber)<1||Number(payload.pageNumber)>500
        ||payload.limit!==undefined&&(!Number.isSafeInteger(payload.limit)||Number(payload.limit)<1||Number(payload.limit)>8)
        ||payload.cursor!==undefined&&(typeof payload.cursor!=="string"||!payload.cursor||payload.cursor.length>2048)||new TextEncoder().encode(JSON.stringify(payload)).byteLength>16*1024)throw new Error("Choose a current authorized PDF source and bounded index catalog page.");
      const request={sourceResourceId:payload.sourceResourceId,fileId:payload.fileId,expectedSourceSha256:payload.expectedSourceSha256,pageNumber:Number(payload.pageNumber),limit:Number(payload.limit??8),...(payload.cursor!==undefined?{cursor:payload.cursor}:{})};
      const controller=new AbortController();pendingIndexCatalogControllers.add(controller);
      try{
        await assertCurrent();assertActive();controller.signal.throwIfAborted();
        const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)}),value=await http.apiPost<unknown>("/api/free-apps/"+encodeURIComponent(launch.binding.resourceId)+"/drawing-document-indices?"+query,request,{signal:controller.signal});
        const result=record(value),source=record(result.source),page=record(result.page),exact=(r:Record<string,unknown>,keys:string[])=>Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
        if(new TextEncoder().encode(JSON.stringify(value)).byteLength>64*1024||!exact(result,["schemaVersion","source","items","page","catalogRevisionSha256","quantityEligible"])||result.schemaVersion!=="free-application-drawing-document-index-catalog.v1"||result.quantityEligible!==false
          ||typeof result.catalogRevisionSha256!=="string"||!/^[a-f0-9]{64}$/u.test(result.catalogRevisionSha256)||!exact(source,["resourceId","fileId","sourceSha256","pageNumber"])
          ||source.resourceId!==request.sourceResourceId||source.fileId!==request.fileId||source.sourceSha256!==request.expectedSourceSha256||source.pageNumber!==request.pageNumber
          ||!Array.isArray(result.items)||result.items.length>request.limit||!exact(page,["nextCursor","limit","scannedCount","hasNext"])||page.limit!==request.limit||typeof page.hasNext!=="boolean"||page.hasNext!==(page.nextCursor!==null)
          ||page.nextCursor!==null&&(typeof page.nextCursor!=="string"||!page.nextCursor||page.nextCursor.length>2048||page.nextCursor===request.cursor)
          ||!Number.isSafeInteger(page.scannedCount)||Number(page.scannedCount)<result.items.length||Number(page.scannedCount)>request.limit||page.hasNext&&Number(page.scannedCount)===0)throw new Error("The authorized native index catalog changed.");
        const ids=new Set<string>();for(const item of result.items){const row=record(item);if(!exact(row,["resultId","sha256","createdAt","parserProfile","parserVersion","recordCount","complete","geometryComplete","textComplete","clippingComplete",...(Object.hasOwn(row,"storageSchemaVersion")?["storageSchemaVersion"]:[])])
          ||Object.hasOwn(row,"storageSchemaVersion")&&row.storageSchemaVersion!==DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA
          ||typeof row.resultId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(row.resultId)||ids.has(row.resultId)||typeof row.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(row.sha256)
          ||typeof row.createdAt!=="string"||!Number.isFinite(Date.parse(row.createdAt))||new Date(row.createdAt).toISOString()!==row.createdAt||typeof row.parserProfile!=="string"||!row.parserProfile||row.parserProfile.length>256||typeof row.parserVersion!=="string"||!row.parserVersion||row.parserVersion.length>64
          ||!Number.isSafeInteger(row.recordCount)||Number(row.recordCount)<0||Number(row.recordCount)>1_000_000||["complete","geometryComplete","textComplete","clippingComplete"].some(k=>typeof row[k]!=="boolean")||row.complete===true&&(row.geometryComplete!==true||row.textComplete!==true))throw new Error("The authorized native index catalog metadata changed.");ids.add(row.resultId);}
        await assertCurrent();assertActive();controller.signal.throwIfAborted();return result;
      }finally{pendingIndexCatalogControllers.delete(controller);controller.abort();}
    }
    if(operation==="listFiles"){
      if(Object.keys(payload).some(key=>!["resourceId","cursor","limit"].includes(key)))throw new Error("Invalid application file query.");
      const target=typeof payload.resourceId==="string"?payload.resourceId:launch.bridge.uploadResourceId;
      if(!target||!allowedResources.has(target))throw new Error("File resource is outside this application's bindings.");
      const query=new URLSearchParams();if(payload.limit!==undefined){if(!Number.isSafeInteger(payload.limit)||Number(payload.limit)<1||Number(payload.limit)>200)throw new Error("Invalid file page size.");query.set("limit",String(payload.limit));}
      if(payload.cursor!==undefined){if(typeof payload.cursor!=="string"||payload.cursor.length>1024)throw new Error("Invalid file cursor.");query.set("cursor",payload.cursor);}
      const directory=await http.apiGet<Record<string,unknown>>(`/api/projects/${encodeURIComponent(launch.binding.projectId)}/resources/${encodeURIComponent(target)}/files?${query}`,{retry:false,dedupe:false});assertActive();const entries=directory.items??directory.files;
      for(const capability of toolCapabilities.values())capability.registerFiles?.(target,Array.isArray(entries)?entries.map(record):[],payload.cursor===undefined);return directory;
    }
    if (["listTasks", "saveTask", "openTask"].includes(operation)) {
      const query = new URLSearchParams({projectId: launch.binding.projectId, version: String(launch.binding.applicationVersion)});
      const path = `/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/tasks`;
      if (operation === "listTasks") {
        if (Object.keys(payload).some(key => !["cursor", "legacyCursor", "limit", "query", "page", "savedOnly"].includes(key))) throw new Error("Invalid task history query.");
        if(payload.savedOnly!==undefined&&(payload.savedOnly!==true||payload.query===undefined))throw new Error("Invalid task history discovery mode.");
        if(payload.query!==undefined&&(typeof payload.query!=="string"||payload.query.length>120||payload.legacyCursor!==undefined
          ||payload.cursor!==undefined&&(typeof payload.cursor!=="string"||!payload.cursor||payload.cursor.length>1024)
          ||payload.limit!==undefined&&(!Number.isSafeInteger(payload.limit)||Number(payload.limit)<1||Number(payload.limit)>50)))throw new Error("Invalid task history query.");
        if(payload.page!==undefined&&(payload.query===undefined||!Number.isSafeInteger(payload.page)||Number(payload.page)<1
          ||!Number.isSafeInteger((Number(payload.page)-1)*Number(payload.limit??10))||payload.cursor!==undefined))throw new Error("Invalid task history query.");
        for (const key of ["cursor", "legacyCursor", "limit", "query", "page", "savedOnly"]) if (payload[key] !== undefined) query.set(key, String(payload[key]));
        return http.apiGet(`${path}?${query}`, {retry: false, dedupe: false});
      }
      if (operation === "saveTask") return http.apiPost(`${path}?${query}`, payload);
      if (typeof payload.taskId !== "string" || !payload.taskId || payload.taskId.length > 200) throw new Error("Invalid task history reference.");
      const opened = await http.apiPost<FreeApplicationOpenedTask>(`${path}/${encodeURIComponent(payload.taskId)}/open?${query}`, {});
      assertActive();
      // Only references freshly authorized by the server enter the existing preview/artifact capability map.
      const refs=opened.task?.resultRefs;
      if(refs!==undefined){
        if(opened.task.taskId!==payload.taskId||!Array.isArray(refs)||!refs.length||refs.length>128
          ||refs.some(ref=>typeof ref.resultId!=="string"||!ref.resultId||typeof ref.sha256!=="string"||ref.sha256.length!==64||!/^[a-f0-9]{64}$/u.test(ref.sha256))
          ||new Set(refs.map(ref=>ref.resultId)).size!==refs.length
          ||opened.results.some(entry=>refs.filter(ref=>ref.resultId===entry.resultId&&ref.sha256===entry.sha256).length!==1))
          throw new Error("Invalid saved task sealed references.");
      }
      retainResults(opened.results);
      if(refs!==undefined)for(const entry of opened.results)savedCadResultRefs.set(entry.resultId,{taskId:opened.task.taskId,sha256:entry.sha256});
      return opened;
    }
    if (operation === "runTool") {
      const name = payload.name;
      if (typeof name !== "string" || !launch.bridge.tools.includes(name)) throw new Error("Tool is outside this application's capabilities.");
      let input = record(payload.input);
      if (Object.keys(input).some(key => RESERVED_INPUT.has(key))) throw new Error("Application resource scope cannot be overridden.");
      if(name==="agent.inspect_drawing_document"&&Object.hasOwn(input,"nativePath"))throw new Error("Native path review is available only through the shared preview selection.");
      if (JSON.stringify(input).length > 256_000) throw new Error("Application tool input is too large.");
      if(name==="agent.inspect_drawing_document"&&input.operation==="compare"){
        const config=launch.bridge.publicConfiguration;
        if(!Array.isArray(config?.pdfNativeOperations)||!config.pdfNativeOperations.includes("compare")
          ||typeof config.pdfNativeOperationsReceiptSha256!=="string"||!/^[a-f0-9]{64}$/u.test(config.pdfNativeOperationsReceiptSha256))
          throw new Error("Native revision comparison requires this application's qualified operation.");
        assertDrawingDocumentComparisonStorageCapability(input,config);
        const controller=new AbortController(),secondary=record(record(input.comparison).secondary);
        const sourceFor=async(ref:Record<string,unknown>)=>{
          if(typeof ref.indexResultId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(ref.indexResultId)
            ||typeof ref.indexResultSha256!=="string"||!/^[a-f0-9]{64}$/u.test(ref.indexResultSha256))
            throw new Error("Native revision comparison requires exact independently sealed indices.");
          const opened=await sealedDocumentResult(ref.indexResultId,ref.indexResultSha256,controller.signal);
          const source=assertDrawingDocumentSource(opened.result,launch.binding.projectId,launch.bridge.resourceIds);
          if(opened.result.operation!=="index"||source.fileId!==ref.fileId||source.sourceSha256!==ref.expectedSourceSha256
            ||drawingDocumentCoordinateFrame(record(opened.result.page).coordinateFrame).pageNumber!==ref.pageNumber
            ||ref.sourceResourceId!==undefined&&ref.sourceResourceId!==source.resourceId)
            throw new Error("The native comparison request and authorized index source differ.");
          toolCapabilities.get(name)!.filterResult({operation:"index",fileId:source.fileId,expectedSourceSha256:source.sourceSha256,pageNumber:ref.pageNumber},opened.result);
          return source;
        };
        const primarySource=await sourceFor(input);
        await sourceFor(secondary);
        input={...input,sourceResourceId:primarySource.resourceId};
        await assertCurrent();assertActive();
      }
      toolCapabilities.get(name)?.validate(input);
      const checkNativeText=name==="agent.inspect_drawing_document"&&input.operation==="search_matches";
      const textController=checkNativeText?new AbortController():undefined;let textExpectation:DrawingDocumentTextMatchHostExpectation|undefined;
      const toolController=cadController??textController;
      if(textController)pendingNativeTextControllers.add(textController);
      try{
      if(textController){textExpectation=await qualifiedNativeTextExpectation(input as unknown as DrawingDocumentTextMatchHostRequest,textController.signal);input={...textExpectation.request,sourceResourceId:textExpectation.source.resourceId};textExpectation={...textExpectation,request:input as unknown as DrawingDocumentTextMatchHostRequest};await assertCurrent();assertActive();textController.signal.throwIfAborted();}
      const { scope, query } = agentScope();
      const config = launch.bridge.toolConfigurations?.[name];
      const response = await http.apiPost<ToolRunResponse>(`/api/tools/run?${query}`, {
        name, input: { ...input, ...scope, agentId: launch.bridge.agent!.agentId,
          applicationBinding:{resourceId:launch.binding.resourceId,version:launch.binding.applicationVersion},
          ...(config ? { toolConfig: config } : {}) }
      },toolController?{signal:toolController.signal}:undefined);
      // A closed frame must not begin a result read after a slow parser reply.
      assertActive();toolController?.signal.throwIfAborted();
      if (!response.ok || !response.resultRef?.resultId) {
        throw toolCapabilities.get(name)?.classifyFailure?.(input,record(response))
          ?? new Error(response.error ?? "The application tool failed.");
      }
      const resultId = response.resultRef.resultId;
      const stored = await http.apiGet<ToolResultResponse>(`/api/tool-results/${encodeURIComponent(resultId)}?${query}`,toolController?{signal:toolController.signal,retry:false,dedupe:false}:undefined);
      assertActive();toolController?.signal.throwIfAborted();
      let result = { ...record(stored.record?.result) };
      if (result.ok === false) {
        throw toolCapabilities.get(name)?.classifyFailure?.(input,result)
          ?? new Error(typeof result.error === "string" ? result.error : "The application tool failed.");
      }
      result=toolCapabilities.get(name)?.filterResult(input,result)??result;
      if(textExpectation){if(stored.record?.resultId!==resultId||stored.record?.sha256!==response.resultRef.sha256)throw new FreeApplicationOperationError("RESULT_CHANGED","tool",409);readDrawingDocumentTextMatchesResult(result,textExpectation);await assertCurrent();assertActive();textController!.signal.throwIfAborted();}
      retainResults([{resultId, result,sha256:stored.record?.sha256}]);
      return { resultId, result,...(stored.record?.sha256?{sha256:stored.record.sha256}:{}) };
      }finally{
        if(textController){pendingNativeTextControllers.delete(textController);textController.abort();}
      }
    }
    if (operation === "uploadFile") {
      const target = launch.bridge.uploadResourceId;
      if (!target || !allowedResources.has(target)) throw new Error("This application does not allow file uploads.");
      const file = payload.file;
      // File objects are cloned across the opaque iframe boundary; use structural checks rather than realm instanceof.
      if (!file || typeof file !== "object" || !("arrayBuffer" in file) || typeof file.arrayBuffer !== "function"
        || !("name" in file) || typeof file.name !== "string" || !/^[^/\\\u0000-\u001f]{1,255}$/u.test(file.name)
        || !("size" in file) || typeof file.size !== "number" || file.size <= 0 || file.size > 200 * 1024 * 1024) {
        throw new Error("Choose a valid file of up to 200 MB.");
      }
      const form = new FormData();
      form.append("file", file as File, file.name);
      // Multipart transport preserves large drawing uploads without putting base64 in JSON.

      const response = await http.apiFetch(`/api/projects/${encodeURIComponent(launch.binding.projectId)}/resources/${encodeURIComponent(target)}/files`, { method: "POST", body: form });
      if (!response.ok) throw new Error("The application file upload failed.");
      await response.json();
      return { uploaded: true };
    }
    if (operation === "readBinary") {
      const { artifact, url } = resultArtifact(payload);
      if (record(artifact.payload).kind !== "tool_result_artifact") throw new Error("This artifact has no stored binary payload.");
      const bytes = new Uint8Array(await (await http.apiBlob(url)).arrayBuffer());
      const expected = record(artifact.payload).sha256;
      if (typeof expected === "string" && await sha256(bytes) !== expected) throw new Error("Application artifact integrity check failed.");
      return bytes;
    }
    if (isPreview) {
      let preview: CadPreviewArtifact | CadEvidencePreview;
      let presentation: CadPreviewPresentation | undefined;
      let annotationSummary: Record<string, number> | undefined;
      let nativeSummary:(DrawingDocumentIndexScene["capabilities"]&{layers:DrawingDocumentIndexScene["layers"];indexResultId:string;queryResultId:string;focusUnavailableIds:string[];focusQueryBounds?:true;pathReview?:Record<string,unknown>})|undefined;
      let nativeRecordIds:Set<string>|undefined;
      let nativeTextAvailability:DrawingDocumentNativeTextPreviewAvailability|undefined;
      let nativeRevisionAvailability:Record<string,unknown>|undefined;
      let visualComparisonAvailability:Record<string,unknown>|undefined;
      if(operation==="previewDocument"){
        if(payload.nativeRevision!==undefined){
          const config=launch.bridge.publicConfiguration;
          if(!launch.bridge.tools.includes("agent.inspect_drawing_document")||!Array.isArray(config?.pdfNativeOperations)||!config.pdfNativeOperations.includes("compare")
            ||typeof config.pdfNativeOperationsReceiptSha256!=="string"||!/^[a-f0-9]{64}$/u.test(config.pdfNativeOperationsReceiptSha256)
            ||["nativeIndex","nativeTextMatches","ocr","annotations","evidence"].some(key=>payload[key]!==undefined))
            throw new Error("Native revision focus requires this application's qualified independent comparison and original page.");
        }
        if(visualHint){
          if(typeof payload.resultId!=="string"||!resultSeals.has(payload.resultId))throw new Error("Visual comparison requires this application's exact current original page.");
          const controller=new AbortController();pendingDocumentController=controller;
          try{
            const pageOpened=await sealedDocumentResult(payload.resultId,resultSeals.get(payload.resultId)!,controller.signal);
            const compared=await sealedDocumentResult(visualHint.resultId as string,visualHint.sha256 as string,controller.signal);
            const {query}=agentScope(),original=await http.apiGet<ToolResultResponse>("/api/tool-results/"+encodeURIComponent(compared.resultId)+"?"+query,{signal:controller.signal,retry:false,dedupe:false});
            if(original.record?.resultId!==compared.resultId||original.record?.sha256!==compared.sha256||record(original.record.tool).name!=="agent.inspect_drawing_document"
              ||record(original.record.toolCall).name!=="agent.inspect_drawing_document")throw new Error("The visual comparison original execution identity changed.");
            const input=record(original.record.input),request:Record<string,unknown>={};
            for(const key of ["operation","sourceResourceId","fileId","expectedSourceSha256","pageNumber","indexResultId","indexResultSha256","rotation","comparison"])if(Object.hasOwn(input,key))request[key]=structuredClone(input[key]);
            if(request.operation!=="compare_visual")throw new Error("The selected result is not an independent visual comparison.");
            const capability=toolCapabilities.get("agent.inspect_drawing_document")!;capability.validate(request);capability.filterResult(request,compared.result);
            const secondary=record(record(request.comparison).secondary);
            const primaryIndex=await sealedDocumentResult(String(request.indexResultId),String(request.indexResultSha256),controller.signal);
            const secondaryIndex=await sealedDocumentResult(String(secondary.indexResultId),String(secondary.indexResultSha256),controller.signal);
            const primary=await sealedStoredDocumentManifest(primaryIndex,controller.signal),other=await sealedStoredDocumentManifest(secondaryIndex,controller.signal);
            const visualExpectation={request,projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds,
              primary:{source:primary.source,indexResultId:primaryIndex.resultId,indexResultSha256:primaryIndex.sha256,indexManifestSha256:primary.indexManifestSha256,manifest:primary.manifest},
              secondary:{source:other.source,indexResultId:secondaryIndex.resultId,indexResultSha256:secondaryIndex.sha256,indexManifestSha256:other.indexManifestSha256,manifest:other.manifest}};
            const checked=readDrawingDocumentVisualComparison(compared.result,visualExpectation);
            const pageSource=assertDrawingDocumentSource(pageOpened.result,launch.binding.projectId,launch.bridge.resourceIds);
            if(["fileId","resourceId","sourceSha256","sizeBytes"].some(key=>pageSource[key as keyof typeof pageSource]!==primary.source[key as keyof typeof primary.source]))throw new Error("The current original page is not this comparison's primary source.");
            const stored=resultArtifact(payload);preview=drawingDocumentPagePreview({result:pageOpened.result,artifactIndex:Number(payload.artifactIndex),payloadUrl:stored.url,projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds});
            if(!preview.documentPage)throw new Error("Visual comparison requires the exact current original page frame.");
            let comparison:CadPreviewVisualComparison;
            const guard=(signal:AbortSignal)=>{assertActive();signal.throwIfAborted();if(activeVisualComparisonKey!==comparison.key||activeVisualComparisonRequestKey!==visualRequestKey||activeViewportId!==requestedViewport!.id)throw new DOMException("The read-only comparison was replaced or closed.","AbortError");};
            const revalidate=async(signal:AbortSignal)=>{try{guard(signal);await assertCurrent(signal);guard(signal);
              const reopened=await Promise.allSettled([Promise.resolve().then(()=>sealedDocumentResult(compared.resultId,compared.sha256,signal)),
                Promise.resolve().then(()=>sealedDocumentResult(pageOpened.resultId,pageOpened.sha256,signal))]);
              if(reopened[0].status==="rejected")throw reopened[0].reason;if(reopened[1].status==="rejected")throw reopened[1].reason;
              const fresh=reopened[0].value,freshPage=reopened[1].value;
              const freshSource=assertDrawingDocumentSource(freshPage.result,launch.binding.projectId,launch.bridge.resourceIds);
              if(["fileId","resourceId","sourceSha256","sizeBytes"].some(key=>freshSource[key as keyof typeof freshSource]!==pageSource[key as keyof typeof pageSource])
                ||!sameReviewFrame(drawingDocumentCoordinateFrame(record(freshPage.result.page).coordinateFrame),preview.kind==="cad_evidence_scene"?preview.documentPage:undefined)
                ||JSON.stringify(readDrawingDocumentVisualComparison(fresh.result,visualExpectation))!==JSON.stringify(checked))throw new Error("The comparison's current source, original page or sealed image metadata changed.");guard(signal);
            }finally{finishVisualComparisonRead(signal);}};
            comparison=createCadPreviewVisualComparison({pageResultId:pageOpened.resultId,pageResultSha256:pageOpened.sha256,sourceSha256:pageSource.sourceSha256,frame:preview.documentPage,
              comparisonResultId:compared.resultId,comparisonResultSha256:compared.sha256,comparisonSha256:checked.comparisonSha256,canonicalFrame:checked.primaryFrame},checked,
              {mode:visualHint.mode as CadVisualComparisonMode,opacity:visualHint.opacity as number,...(typeof visualHint.focusRegionId==="string"?{focusRegionId:visualHint.focusRegionId}:{}),...(hasComparisonFocusRevision?{focusRevision:comparisonFocusRevision as number}:{})},
              async(index,signal)=>{guard(signal);const child=new AbortController(),cancel=()=>child.abort();signal.addEventListener("abort",cancel,{once:true});pendingVisualComparisonReads.set(signal,{controller:child,cancel});
                try{await assertCurrent();guard(signal);await sealedDocumentResult(compared.resultId,compared.sha256,child.signal);guard(signal);
                  const image=resultArtifact({resultId:compared.resultId,artifactIndex:index});return await http.apiFetch(image.url,{signal:child.signal});
                }catch(error){finishVisualComparisonRead(signal);throw error;}},revalidate,{binding:{resultId:compared.resultId,resultSha256:compared.sha256,comparisonSha256:checked.comparisonSha256,primarySourceSha256:primary.source.sourceSha256,secondarySourceSha256:other.source.sourceSha256,primaryFrame:checked.primaryFrame,secondaryFrame:checked.secondaryFrame,parentBounds:(record(request.comparison).bounds??[0,0,checked.primaryFrame.width,checked.primaryFrame.height]) as [number,number,number,number],renderPolicy:{matrix:record(record(request.comparison).alignment).matrix as [number,number,number,number,number,number],excludedBounds:(record(request.comparison).excludedBounds??[]) as [number,number,number,number][],pixelTolerance:Number(record(request.comparison).pixelTolerance??16),registrationTolerancePixels:Number(record(request.comparison).registrationTolerancePixels??1),minRegionPixels:Number(record(request.comparison).minRegionPixels??4)},parserVersion:'1.27.2.3'},
               async read(request,signal){
                guard(signal);const child=new AbortController(),cancel=()=>{child.abort();finishVisualComparisonRead(signal);};signal.addEventListener('abort',cancel,{once:true});pendingVisualComparisonReads.set(signal,{controller:child,cancel});if(signal.aborted)cancel();
                const post=reserveDisplayPost();
                try{
                 await revalidate(child.signal);guard(signal);child.signal.throwIfAborted();
                 const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
                 return await post.run(child.signal,()=>http.apiFetch('/api/free-apps/'+encodeURIComponent(launch.binding.resourceId)+'/results/'+encodeURIComponent(compared.resultId)+'/comparison-region-preview?'+query,{method:'POST',signal:child.signal,headers:{'Content-Type':'application/json',Accept:'application/octet-stream'},body:JSON.stringify(request)}));
                }catch(error){finishVisualComparisonRead(signal);throw error;}finally{post.release();}
               },async readBatch(request,signal){
                const captured=freeApplicationComparisonBatchRequest(request);guard(signal);const child=new AbortController(),cancel=()=>{child.abort();finishVisualComparisonRead(signal);};signal.addEventListener("abort",cancel,{once:true});pendingVisualComparisonReads.set(signal,{controller:child,cancel});if(signal.aborted)cancel();
                const post=reserveDisplayPost();try{await revalidate(child.signal);guard(signal);child.signal.throwIfAborted();
                  const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
                  return await post.run(child.signal,()=>http.apiFetch("/api/free-apps/"+encodeURIComponent(launch.binding.resourceId)+"/results/"+encodeURIComponent(compared.resultId)+"/comparison-region-batch-preview?"+query,{method:"POST",signal:child.signal,headers:{"Content-Type":"application/json",Accept:"application/octet-stream"},body:JSON.stringify(captured)}));
                }catch(error){finishVisualComparisonRead(signal);throw error;}finally{post.release();}
              },finish:finishVisualComparisonRead});
            presentation={visualComparison:comparison,preserveCamera:true};
            visualComparisonAvailability={resultId:compared.resultId,sha256:compared.sha256,comparisonSha256:checked.comparisonSha256,mode:comparison.mode,opacity:comparison.opacity,
              ...(comparison.focusRegionId?{focusRegionId:comparison.focusRegionId}:{}),...(hasComparisonFocusRevision?{focusRevision:comparison.focusRevision}:{}),readOnly:true,quantityEligible:false};
            await assertCurrent();assertActive();controller.signal.throwIfAborted();
          }finally{if(pendingDocumentController===controller)pendingDocumentController=null;}
        }else if(payload.nativeIndex!==undefined){
          const native=drawingDocumentNativeReference(payload.nativeIndex);
          if(native.focusQueryBounds&&(!requestedViewport||[payload.nativeTextMatches,payload.ocr,payload.focusReviewMarkId,payload.focusHandle,payload.focusHandles].some(value=>value!==undefined)))throw new Error("Native PDF regional focus requires one existing viewport and its sealed query only.");
          if(!launch.bridge.tools.includes("agent.inspect_drawing_document")||typeof payload.resultId!=="string"||!resultSeals.has(payload.resultId))throw new Error("Native PDF preview requires this application's sealed page.");
          if(previewRequest!==previewSequence)return {opened:false,reason:"superseded"};
          const controller=new AbortController();pendingDocumentController=controller;
          try{
            const pageOpened=await sealedDocumentResult(payload.resultId,resultSeals.get(payload.resultId)!,controller.signal);
            const indexOpened=await sealedDocumentResult(native.indexResultId,native.indexResultSha256,controller.signal);
            const queryOpened=await sealedDocumentResult(native.queryResultId,native.queryResultSha256,controller.signal);
            if(indexOpened.result.operation!=="index"||!["query","search"].includes(String(queryOpened.result.operation)))throw new Error("Native PDF preview requires an index and its native query.");
            const stored=resultArtifact(payload);preview=drawingDocumentPagePreview({result:pageOpened.result,artifactIndex:Number(payload.artifactIndex),payloadUrl:stored.url,projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds});
            const {manifest,indexFrame,indexManifestSha256,source}=await sealedStoredDocumentManifest(indexOpened,controller.signal);
            const pageSource=assertDrawingDocumentSource(pageOpened.result,launch.binding.projectId,launch.bridge.resourceIds),querySource=assertDrawingDocumentSource(queryOpened.result,launch.binding.projectId,launch.bridge.resourceIds);
            if([pageSource,querySource].some(other=>other.fileId!==source.fileId||other.resourceId!==source.resourceId||other.sourceSha256!==source.sourceSha256||other.sizeBytes!==source.sizeBytes))throw new Error("The native PDF query and page source differ.");
            const queryPage=record(queryOpened.result.query),filters=record(queryPage.filters);
            if(queryPage.filters===undefined||Object.keys(filters).some(key=>!["rotation","kinds","bounds","layer","text"].includes(key)))throw new Error("Native PDF preview requires its sealed query filters.");
            const request={indexResultId:native.indexResultId,indexResultSha256:native.indexResultSha256,fileId:source.fileId,expectedSourceSha256:source.sourceSha256,pageNumber:indexFrame.pageNumber,...filters} as DrawingDocumentIndexQuery;
            const capability=toolCapabilities.get("agent.inspect_drawing_document")!;capability.validate({...request,operation:queryOpened.result.operation});capability.filterResult({...request,operation:queryOpened.result.operation},queryOpened.result);
            const validated=await readDrawingDocumentStoredIndexQueryPage(queryPage,{request,indexResult:{resultId:native.indexResultId,sha256:native.indexResultSha256},indexManifestSha256,
              manifest,sourceResult:indexOpened.result,projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds,expectedCoordinateFrame:preview.documentPage});
            let pathEvidence:DrawingDocumentNativePathEvidence|undefined,pathReview:Record<string,unknown>|undefined,displayQuery=validated;
            if(native.pathReview){
              if(manifest.schemaVersion!==DRAWING_DOCUMENT_INDEX_SCHEMA)throw new Error("Native path review is not qualified for pooled PDF index storage.");
              const legacyValidated={...validated,manifest};
              assertDrawingDocumentNativePathCapability(launch.bridge.publicConfiguration);
              const transportProfiles=record(launch.bridge.publicConfiguration).pdfNativePathTransportProfiles;
              if(transportProfiles!==undefined&&(!Array.isArray(transportProfiles)||transportProfiles.length>8||transportProfiles.some(v=>typeof v!=="string")||new Set(transportProfiles).size!==transportProfiles.length))throw new Error("The native path transport capability changed.");
              const transportProfile=Array.isArray(transportProfiles)&&transportProfiles.includes("compact_path_records_v1")?"compact_path_records_v1" as const:undefined;
              const seed=validated.page.records.find(row=>row.id===native.pathReview!.seedRecordId);
              if(!seed||seed.kind!=="vector")throw new Error("Native path review requires a vector from the freshly opened current query.");
              const pathRequest={operation:"query",indexResultId:native.indexResultId,indexResultSha256:native.indexResultSha256,fileId:source.fileId,expectedSourceSha256:source.sourceSha256,pageNumber:indexFrame.pageNumber,rotation:0 as const,limit:1,nativePath:{seed:{id:seed.id,ordinal:seed.ordinal},...(transportProfile?{transportProfile}:{})}};
              capability.validate(pathRequest);await assertCurrent();assertActive();controller.signal.throwIfAborted();
              const {scope,query}=agentScope(),config=launch.bridge.toolConfigurations?.["agent.inspect_drawing_document"];
              const submitted=await http.apiPost<ToolRunResponse>("/api/tools/run?"+query,{name:"agent.inspect_drawing_document",input:{...pathRequest,...scope,agentId:launch.bridge.agent!.agentId,
                applicationBinding:{resourceId:launch.binding.resourceId,version:launch.binding.applicationVersion},...(config?{toolConfig:config}:{})}},{signal:controller.signal});
              assertActive();controller.signal.throwIfAborted();
              if(submitted.ok!==true||typeof submitted.resultRef?.resultId!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(submitted.resultRef.resultId)
                ||typeof submitted.resultRef.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(submitted.resultRef.sha256))throw new Error("The bounded native path query could not be completed.");
              const proofResult={resultId:submitted.resultRef.resultId,sha256:submitted.resultRef.sha256},storedPath=await http.apiGet<ToolResultResponse>("/api/tool-results/"+encodeURIComponent(proofResult.resultId)+"?"+query,{signal:controller.signal,retry:false,dedupe:false});
              assertActive();controller.signal.throwIfAborted();
              if(storedPath.record?.resultId!==proofResult.resultId||storedPath.record?.sha256!==proofResult.sha256)throw new FreeApplicationOperationError("RESULT_CHANGED","scene_load",409);
              const originalInput=record(storedPath.record.input),storedHint=record(originalInput.nativePath),storedSeed=record(storedHint.seed);
              if(record(storedPath.record.tool).name!=="agent.inspect_drawing_document"||record(storedPath.record.toolCall).name!=="agent.inspect_drawing_document"||["kinds","bounds","layer","text","cursor"].some(key=>Object.hasOwn(originalInput,key))
                ||Object.keys(storedHint).length!==(transportProfile?2:1)||(transportProfile?storedHint.transportProfile!==transportProfile:Object.hasOwn(storedHint,"transportProfile"))||Object.keys(storedSeed).length!==2||storedSeed.id!==seed.id||storedSeed.ordinal!==seed.ordinal)
                throw new Error("The stored native path query differs from its Host-derived request.");
              for(const [key,value] of Object.entries(pathRequest))if(key!=="nativePath"&&originalInput[key]!==value)throw new Error("The stored native path query differs from its Host-derived request.");
              const pathResult=record(storedPath.record.result),pathSource=assertDrawingDocumentSource(pathResult,launch.binding.projectId,launch.bridge.resourceIds);
              if(pathResult.ok!==true||pathResult.operation!=="query"||pathResult.quantityEligible!==false||!Array.isArray(pathResult.artifacts)||pathResult.artifacts.length!==0
                ||pathSource.fileId!==source.fileId||pathSource.resourceId!==source.resourceId||pathSource.sourceSha256!==source.sourceSha256||pathSource.sizeBytes!==source.sizeBytes)throw new Error("The bounded native path query source changed.");
              capability.filterResult(pathRequest,pathResult);
              readDrawingDocumentIndexQueryPage(pathResult.query,{request:pathRequest,indexResult:{resultId:native.indexResultId,sha256:native.indexResultSha256},indexManifestSha256,manifest,sourceResult:indexOpened.result,projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds,expectedCoordinateFrame:indexFrame});
              const verified=await readDrawingDocumentNativePathEvidence(pathResult.nativePath,{currentQuery:legacyValidated,seedRecordId:seed.id,proofResult,...(transportProfile?{transportProfile}:{})});
              await assertCurrent();assertActive();controller.signal.throwIfAborted();
              const binding={indexResultId:native.indexResultId,indexResultSha256:native.indexResultSha256,indexManifestSha256,fileId:source.fileId,sourceResourceId:source.resourceId,sourceSha256:source.sourceSha256,pageNumber:indexFrame.pageNumber,pageFingerprint:indexFrame.pageFingerprint,
                parserProfile:manifest.header.parserProfile,extractionReceiptSha256:record(record(pathResult.nativePath).binding).extractionReceiptSha256,coordinateFrame:manifest.coordinateFrame,queryResultId:native.queryResultId,queryResultSha256:native.queryResultSha256,viewCoordinateFrame:validated.page.coordinateFrame};
              pathReview={schemaVersion:"drawing-document-native-path-preview.v1",mode:"sealed_index_path_v1",binding,seed:{id:seed.id,ordinal:seed.ordinal},proofResult,status:verified.status,loadedPageComplete:false,sourceClosureProved:false,quantityEligible:false,
                ...(verified.status==="complete"?{primaryPathId:verified.primaryPathId,pathRecordCount:verified.pathRecordCount,dependencyRecordCount:verified.dependencyRecordCount,proofRecordCount:verified.proofRecordCount,verifiedPathCount:verified.verifiedPathCount}:{code:verified.code})};
              if(verified.status==="complete"){pathEvidence=verified;displayQuery=drawingDocumentNativePathEvidenceUnionView(verified,legacyValidated);}
              retainResults([{...proofResult,result:pathResult}]);
            }
            const mapped=drawingDocumentStoredIndexScene(displayQuery),originalMapped=displayQuery===validated?mapped:drawingDocumentStoredIndexScene(validated),drawn=new Set(mapped.scene.model.map(entity=>entity[0]));nativeRecordIds=new Set(displayQuery.page.records.map(row=>row.id));
            const focus=native.focusRecordIds??[];
            if(focus.some(id=>!nativeRecordIds!.has(id)))throw new Error("The native PDF focus selection is outside its sealed query.");
            preview={...preview,scene:mapped.scene,reachableEntityCount:mapped.scene.model.length,layerCount:mapped.scene.layers.length};
            nativeSummary={...originalMapped.capabilities,displayedRecordCount:mapped.capabilities.displayedRecordCount,...(pathReview?{loadedPageComplete:false,pathReview}:{}),layers:mapped.layers,indexResultId:native.indexResultId,queryResultId:native.queryResultId,focusUnavailableIds:focus.filter(id=>!drawn.has(id))};
            if(focus.some(id=>drawn.has(id)))presentation={focusHandles:focus.filter(id=>drawn.has(id))};
            const selectionModel=createDrawingDocumentStoredNativeSelection([validated],pathEvidence?{nativePaths:[pathEvidence]}:{});
            presentation={...presentation,nativeSelection:{model:selectionModel,binding:selectionModel.binding,
              viewFrame:validated.page.coordinateFrame,extraRotation:validated.request.rotation??0,
              queryResultId:native.queryResultId,queryResultSha256:native.queryResultSha256,sourceRefs:mapped.sourceRefs,scene:mapped.scene}};
            // A user-selected text record keeps its exact view-space bbox. Only
            // the Host derives a bounded original-page neighbourhood for display.
            const focusedText=focus.length===1&&[payload.nativeTextMatches,payload.ocr,payload.focusReviewMarkId,payload.focusHandle,payload.focusHandles].every(value=>value===undefined)
              ?validated.page.records.find(row=>row.id===focus[0]&&row.kind==="text"):undefined;
            const viewFrame=validated.page.coordinateFrame;
            if(focusedText&&focusedText.bounds[0]<=viewFrame.width&&focusedText.bounds[2]>=0&&focusedText.bounds[1]<=viewFrame.height&&focusedText.bounds[3]>=0){
              const region:CadLegacyPreviewDocumentRegion=createCadPreviewDocumentNativeQueryRegion({kind:"native-index-text",pageResultId:pageOpened.resultId,pageResultSha256:pageOpened.sha256,
                sourceSha256:source.sourceSha256,sourceResourceId:source.resourceId,fileId:source.fileId,frame:viewFrame,
                indexResultId:native.indexResultId,indexResultSha256:native.indexResultSha256,indexManifestSha256,parserProfile:manifest.header.parserProfile,
                canonicalPageFingerprint:manifest.coordinateFrame.pageFingerprint,queryResultId:native.queryResultId,queryResultSha256:native.queryResultSha256,
                recordId:focusedText.id,ordinal:focusedText.ordinal,focusBounds:[...focusedText.bounds]},async signal=>{
                const guard=()=>{assertActive();signal.throwIfAborted();if(previewRequest!==previewSequence||activeDocumentRegionKey!==region.key)throw new DOMException("The original-page focus was closed or replaced.","AbortError");};
                guard();const rendered=await loadDocumentRegion({resultId:region.binding.pageResultId,sha256:region.binding.pageResultSha256,artifactIndex:0,bounds:region.bounds,pixelsPerPagePoint:4},{signal,preview:true,guard});
                guard();return rendered;
              });
              presentation={...presentation,documentRegion:region};
            }else if(native.focusQueryBounds){
              if(!validated.request.bounds)throw new Error("Native PDF regional focus requires bounds from its sealed query.");
              const region:CadLegacyPreviewDocumentRegion=createCadPreviewDocumentNativeQueryBoundsRegion({kind:"native-index-query-bounds",pageResultId:pageOpened.resultId,pageResultSha256:pageOpened.sha256,
                sourceSha256:source.sourceSha256,sourceResourceId:source.resourceId,fileId:source.fileId,frame:viewFrame,
                indexResultId:native.indexResultId,indexResultSha256:native.indexResultSha256,indexManifestSha256,parserProfile:manifest.header.parserProfile,
                canonicalPageFingerprint:manifest.coordinateFrame.pageFingerprint,queryResultId:native.queryResultId,queryResultSha256:native.queryResultSha256,
                focusBounds:[...validated.request.bounds]},async signal=>{
                const guard=()=>{assertActive();signal.throwIfAborted();if(previewRequest!==previewSequence||activeDocumentRegionKey!==region.key)throw new DOMException("The original-page focus was closed or replaced.","AbortError");};
                guard();const rendered=await loadDocumentRegion({resultId:region.binding.pageResultId,sha256:region.binding.pageResultSha256,artifactIndex:0,bounds:region.bounds,pixelsPerPagePoint:4},{signal,preview:true,guard});
                guard();return rendered;
              });
              presentation={...presentation,documentRegion:region};nativeSummary={...nativeSummary!,focusQueryBounds:true};
            }
            await assertCurrent();assertActive();controller.signal.throwIfAborted();
          }finally{if(pendingDocumentController===controller)pendingDocumentController=null;}
        }else{const stored=resultArtifact(payload);preview=drawingDocumentPagePreview({result:stored.result,artifactIndex:Number(payload.artifactIndex),payloadUrl:stored.url,projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds});}
        const native=payload.nativeIndex===undefined?undefined:drawingDocumentNativeReference(payload.nativeIndex);
        const pageSceneKey=JSON.stringify(["drawing-document",payload.resultId,resultSeals.get(String(payload.resultId)),preview.drawingSourceSha256,preview.documentPage,native?.indexResultId,native?.indexResultSha256,native?.queryResultId,native?.queryResultSha256,nativeSummary?.pathReview?.status==="complete"?nativeSummary.pathReview.proofResult:undefined]);
        const pageScene=evidenceScenes.get(pageSceneKey)??preview.scene;
        evidenceScenes.set(pageSceneKey,pageScene);
        while(evidenceScenes.size>4)evidenceScenes.delete(evidenceScenes.keys().next().value!);
        preview={...preview,scene:pageScene};
        if(payload.ocr!==undefined){
          const stored=resultArtifact(payload);
          const reference=record(payload.ocr),pageId=payload.resultId;
          if(!launch.bridge.tools.includes("agent.ocr_drawing_page")||typeof pageId!=="string"||typeof reference.resultId!=="string"
            ||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(reference.resultId)
            ||typeof reference.expectedResultSha256!=="string"||!/^[a-f0-9]{64}$/u.test(reference.expectedResultSha256)
            ||Object.keys(reference).some(key=>!["resultId","expectedResultSha256","showBoxes","focusRowId"].includes(key))
            ||reference.showBoxes!==undefined&&typeof reference.showBoxes!=="boolean"||reference.focusRowId!==undefined&&typeof reference.focusRowId!=="string"
            ||!results.has(reference.resultId)||resultSeals.get(reference.resultId)!==reference.expectedResultSha256||!resultSeals.has(pageId))
            throw new Error("OCR preview requires this application's exact sealed page and text references.");
          const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
          const opened=await http.apiPost<{resultId:string;sha256:string;result:Record<string,unknown>}>(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(reference.resultId)}/open?${query}`,{sha256:reference.expectedResultSha256});
          assertActive();if(opened.resultId!==reference.resultId||opened.sha256!==reference.expectedResultSha256)throw new FreeApplicationOperationError("RESULT_CHANGED","scene_load",409);
          retainResults([opened]);
          const selected=drawingDocumentOcrEvidence({ocr:opened,page:{resultId:pageId,sha256:resultSeals.get(pageId)!,result:stored.result},projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds,
            ...(reference.showBoxes!==undefined?{showBoxes:reference.showBoxes as boolean}:{}),...(typeof reference.focusRowId==="string"?{focusRowId:reference.focusRowId}:{})});
          if(selected.evidence)presentation={...presentation,evidence:selected.evidence};
          await assertCurrent();assertActive();
        }
        if(payload.nativeRevision!==undefined){
          const reference=drawingDocumentNativeRevisionPreviewReference(payload.nativeRevision);
          if(typeof payload.resultId!=="string"||!resultSeals.has(payload.resultId))throw new Error("Native revision focus requires this application's exact sealed page.");
          if(previewRequest!==previewSequence)return {opened:false,reason:"superseded"};
          const controller=new AbortController();pendingDocumentController=controller;
          try{
            const compared=await sealedDocumentResult(reference.comparisonResultId,reference.comparisonResultSha256,controller.signal);
            const request=compared.drawingDocumentRevisionRequest;
            if(!request||request.operation!=="compare")throw new Error("The native comparison has no independently authorized original execution request.");
            const capability=toolCapabilities.get("agent.inspect_drawing_document")!;
            capability.validate(request as unknown as Record<string,unknown>);
            capability.filterResult(request as unknown as Record<string,unknown>,compared.result);
            const primaryIndex=await sealedDocumentResult(request.indexResultId,request.indexResultSha256,controller.signal);
            const secondaryRef=request.comparison.secondary;
            const secondaryIndex=await sealedDocumentResult(secondaryRef.indexResultId,secondaryRef.indexResultSha256,controller.signal);
            const primaryManifest=await sealedStoredDocumentManifest(primaryIndex,controller.signal);
            const secondaryManifest=await sealedStoredDocumentManifest(secondaryIndex,controller.signal);
            const currentSource=(opened:typeof primaryIndex,loaded:typeof primaryManifest):DrawingDocumentRevisionSource=>({
              sourceScope:"project_file",...loaded.source,sourceResourceId:loaded.source.resourceId,expectedSourceSha256:loaded.source.sourceSha256,
              pageNumber:loaded.indexFrame.pageNumber,indexResultId:opened.resultId,indexResultSha256:opened.sha256,
              indexManifestSha256:loaded.indexManifestSha256,parserProfile:loaded.manifest.header.parserProfile,coordinateFrame:loaded.indexFrame
            });
            const primary=currentSource(primaryIndex,primaryManifest),secondary=currentSource(secondaryIndex,secondaryManifest);
            const validated=readDrawingDocumentRevisionToolResult(compared.result,{request,
              primary:{source:primary,summary:primaryManifest.manifest.summary},secondary:{source:secondary,summary:secondaryManifest.manifest.summary}});
            const row=validated.comparison.records.find(row=>row.id===reference.focusRowId),record=row?.[reference.side];
            if(!row||!record)throw new Error("The selected native comparison row has no evidence on this source side.");
            const selected=reference.side==="primary"?primary:secondary;
            const pageOpened=await sealedDocumentResult(payload.resultId,resultSeals.get(payload.resultId)!,controller.signal),stored=resultArtifact(payload);
            const freshPage=drawingDocumentPagePreview({result:pageOpened.result,artifactIndex:Number(payload.artifactIndex),payloadUrl:stored.url,
              projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds});
            const pageSource=assertDrawingDocumentSource(pageOpened.result,launch.binding.projectId,launch.bridge.resourceIds);
            if(["fileId","resourceId","sourceSha256","sizeBytes"].some(key=>pageSource[key as keyof typeof pageSource]!==selected[key as keyof typeof selected])
              ||freshPage.documentPage?.pageNumber!==selected.pageNumber||!("documentPage" in preview)||!sameReviewFrame(preview.documentPage,freshPage.documentPage)
              ||!freshPage.documentPage)throw new Error("The native comparison side and current original page differ.");
            const focus=drawingDocumentNativeRevisionFocus({sourceSha256:selected.sourceSha256,canonicalFrame:selected.coordinateFrame,
              viewFrame:freshPage.documentPage,rowId:row.id,side:reference.side,status:row.status,sourceBounds:record.sourceBounds});
            preview=freshPage;presentation={...presentation,...(focus.evidence?{nativeRevisionEvidence:focus.evidence}:{})};
            if(record.kind==="text"&&focus.available&&focus.displayBounds&&focus.evidence){
              const region:CadLegacyPreviewDocumentRegion=createCadPreviewDocumentRegion({pageResultId:pageOpened.resultId,pageResultSha256:pageOpened.sha256,sourceSha256:selected.sourceSha256,frame:freshPage.documentPage!,
                comparisonResultId:reference.comparisonResultId,comparisonResultSha256:reference.comparisonResultSha256,rowId:row.id,side:reference.side,focusBounds:focus.displayBounds},async signal=>{
                const guard=()=>{assertActive();signal.throwIfAborted();if(previewRequest!==previewSequence||activeDocumentRegionKey!==region.key)throw new DOMException("The original-page focus was closed or replaced.","AbortError");};
                guard();const rendered=await loadDocumentRegion({resultId:region.binding.pageResultId,sha256:region.binding.pageResultSha256,artifactIndex:0,bounds:region.bounds,pixelsPerPagePoint:4},{signal,preview:true,guard});
                guard();return rendered;
              });
              presentation={...presentation,documentRegion:region};
            }
            nativeRevisionAvailability={comparisonResultId:reference.comparisonResultId,comparisonResultSha256:reference.comparisonResultSha256,
              focusRowId:row.id,side:reference.side,focusAvailable:focus.available,...(focus.reason?{focusUnavailableReason:focus.reason}:{}),
              geometryKind:"native_record_axis_aligned_bounds",quadAvailable:false,sourceBounds:focus.sourceBounds,viewBounds:focus.viewBounds,
              ...(focus.displayBounds?{displayBounds:focus.displayBounds}:{}),displayPadding:focus.displayPadding,clippedToPage:focus.clippedToPage};
            await assertCurrent();assertActive();controller.signal.throwIfAborted();
          }finally{if(pendingDocumentController===controller)pendingDocumentController=null;}
        }
        if(payload.nativeTextMatches!==undefined){
          const reference=drawingDocumentNativeTextPreviewReference(payload.nativeTextMatches);
          if(!launch.bridge.tools.includes("agent.inspect_drawing_document")||typeof payload.resultId!=="string"||!resultSeals.has(payload.resultId))
            throw new Error("Native text focus requires this application's exact sealed page.");
          const native=payload.nativeIndex===undefined?undefined:drawingDocumentNativeReference(payload.nativeIndex);
          if(native&&(native.indexResultId!==reference.indexResultId||native.indexResultSha256!==reference.indexResultSha256))
            throw new Error("The native scene and text match use different sealed indices.");
          if(previewRequest!==previewSequence)return {opened:false,reason:"superseded"};
          const controller=new AbortController();pendingDocumentController=controller;
          try{
            const pageOpened=await sealedDocumentResult(payload.resultId,resultSeals.get(payload.resultId)!,controller.signal);
            const indexOpened=await sealedDocumentResult(reference.indexResultId,reference.indexResultSha256,controller.signal);
            const matched=await sealedDocumentResult(reference.matchResultId,reference.matchResultSha256,controller.signal);
            const stored=resultArtifact(payload),freshPage=drawingDocumentPagePreview({result:pageOpened.result,artifactIndex:Number(payload.artifactIndex),payloadUrl:stored.url,
              projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds});
            const {manifest,indexFrame,indexManifestSha256,source}=await sealedStoredDocumentManifest(indexOpened,controller.signal);
            const pageSource=assertDrawingDocumentSource(pageOpened.result,launch.binding.projectId,launch.bridge.resourceIds);
            if(source.fileId!==reference.fileId||source.resourceId!==reference.sourceResourceId||source.sourceSha256!==reference.expectedSourceSha256
              ||indexFrame.pageNumber!==reference.pageNumber||indexFrame.pageFingerprint!==reference.expectedPageFingerprint
              ||["fileId","resourceId","sourceSha256","sizeBytes"].some(key=>pageSource[key as keyof typeof pageSource]!==source[key as keyof typeof source])
              ||preview.drawingSourceSha256!==source.sourceSha256
              ||!("documentPage" in preview)||!sameReviewFrame(preview.documentPage,freshPage.documentPage)||!freshPage.documentPage)
              throw new Error("The original native match, index and current page source differ.");
            // App-open supplies only the independently authorized original public
            // request DTO. Result filters never manufacture their own expectation.
            if(!matched.drawingDocumentTextRequest)throw new Error("The sealed native match has no authorized original execution request.");
            const capability=toolCapabilities.get("agent.inspect_drawing_document")!;
            capability.validate(matched.drawingDocumentTextRequest as unknown as Record<string,unknown>);
            capability.filterResult(matched.drawingDocumentTextRequest as unknown as Record<string,unknown>,matched.result);
            const validated=readDrawingDocumentTextMatchesResult(matched.result,{request:matched.drawingDocumentTextRequest,
              source:{sourceScope:"project_file",...source},projectId:launch.binding.projectId,resourceIds:launch.bridge.resourceIds,
              indexResult:{resultId:reference.indexResultId,sha256:reference.indexResultSha256},indexManifestSha256,manifest,currentCoordinateFrame:freshPage.documentPage,
              ...nativeTextProfileExpectation(manifest,matched.drawingDocumentTextRequest)});
            const hit=drawingDocumentTextMatchById(validated,reference.focusMatchId);
            if(!hit)throw new Error("The selected native match is outside its sealed result page.");
            const focus=drawingDocumentNativeTextFocus({sourceSha256:source.sourceSha256,canonicalFrame:validated.textMatches.canonicalFrame,
              viewFrame:freshPage.documentPage,matchId:hit.id,canonicalBounds:hit.geometry.canonicalBounds,sourceDecodedText:hit.sourceDecodedText});
            presentation={...presentation,nativeTextEvidence:focus.evidence};
            if(preview.kind==="cad_evidence_scene")preview={...freshPage,scene:preview.scene,
              reachableEntityCount:preview.reachableEntityCount,layerCount:preview.layerCount};
            nativeTextAvailability={matchResultId:reference.matchResultId,indexResultId:reference.indexResultId,focusMatchId:hit.id,focusAvailable:focus.available,
              ...(focus.reason?{focusUnavailableReason:focus.reason}:{}),geometryKind:"native_glyph_axis_aligned_bounds",quadAvailable:false};
            await assertCurrent();assertActive();controller.signal.throwIfAborted();
          }finally{if(pendingDocumentController===controller)pendingDocumentController=null;}
        }
      }else if (payload.evidenceOnly === true) {
        const inspection = typeof payload.resultId === "string" ? results.get(payload.resultId) : undefined;
        if (inspection?.ok !== true || inspection.kind !== "agent_cad" || inspection.operation !== "inspect") throw new Error("CAD source selection requires this application's drawing inspection.");
        const sha = record(inspection.drawing).sourceSha256;
        if (typeof sha !== "string") throw new Error("CAD source selection is missing its drawing identity.");
        const selected = freeApplicationCadAnnotations(payload.annotations, results, sha,resultSeals);
        if (!selected.scene.model.length || typeof payload.caption !== "string" || !payload.caption.trim() || payload.caption.length > 200) throw new Error("A supported CAD source selection and its partial-view label are required.");
        const name = String(record(inspection.drawing).name ?? "");
        const key = JSON.stringify([selected.sourceSha256, record(payload.annotations).resultIds, record(payload.annotations).geometryResultIds]);
        const scene = evidenceScenes.get(key) ?? selected.scene;
        evidenceScenes.set(key, scene);
        while (evidenceScenes.size > 4) evidenceScenes.delete(evidenceScenes.keys().next().value!);
        preview = { kind: "cad_evidence_scene", scene, fileName: name, relativePath: name,
          drawingSourceSha256: selected.sourceSha256, reachableEntityCount: selected.scene.model.length,
          layerCount: selected.scene.layers.length, caption: payload.caption };
        presentation = { annotations: selected.annotations };
        annotationSummary = { groups: selected.groupCount, records: selected.recordCount, blocked: selected.blockedCount, unavailable: selected.unavailableCount };
      } else {
        const { artifact, result, url } = resultArtifact(payload);
        const normalized = cadPreviewArtifact(artifact);
        if (!normalized) throw new Error("A verified CAD drawing preview is unavailable.");
        const name = record(result.drawing).name;
        preview = { ...normalized, ...(normalized.payloadUrl ? { payloadUrl: url } : {}),
          ...(typeof name === "string" ? { fileName: name, relativePath: name } : {}) };
        if (payload.annotations !== undefined) {
          const selected = freeApplicationCadAnnotations(payload.annotations, results, preview.drawingSourceSha256,resultSeals);
          presentation = { annotations: selected.annotations };
          annotationSummary = { groups: selected.groupCount, records: selected.recordCount, blocked: selected.blockedCount, unavailable: selected.unavailableCount };
        }
      }
      if (payload.focusHandles !== undefined) {
        if (!Array.isArray(payload.focusHandles) || payload.focusHandles.length > 512
          || payload.focusHandles.some(h => typeof h !== "string" || (nativeRecordIds ? !nativeRecordIds.has(h) : !/^[a-f0-9]{1,16}$/iu.test(h)))) throw new Error("Invalid CAD source selection.");
        presentation = { ...presentation, focusHandles: [...new Set(payload.focusHandles.map(h => h.toUpperCase()))] };
      }
      if(nativeRecordIds&&payload.focusHandle!==undefined&&(typeof payload.focusHandle!=="string"||!nativeRecordIds.has(payload.focusHandle)))throw new Error("The native PDF focus selection is outside its sealed query.");
      if(payload.applicationTools!==undefined){const tools=record(payload.applicationTools);if(options.publicAccess||!requestedViewport||payload.reviewDrawing===undefined||presentation?.visualComparison||typeof tools.label!=="string"||!tools.label.trim()||tools.label.length>80)throw Error("Application drawing tools require a current private review.");}
      if(payload.startReviewEditing!==undefined&&(payload.startReviewEditing!==true||options.publicAccess||payload.reviewDrawing===undefined||presentation?.visualComparison))
        throw new Error("Only a private editable drawing review may start editing.");
      if (payload.reviewDrawing !== undefined) {
        if (!requestedViewport || typeof payload.reviewTaskId !== "string" || !payload.reviewTaskId || payload.reviewTaskId.length > 200
          || typeof payload.resultId !== "string" || typeof preview.drawingSourceSha256 !== "string") throw new Error("A review drawing requires its scoped task, source and viewport.");
        const document = parseCadReviewDocument(payload.reviewDrawing, preview.drawingSourceSha256);
        const frame="documentPage" in preview?preview.documentPage:undefined;
        if(!sameReviewFrame(document.coordinateFrame,frame))throw new Error("The reviewed page coordinate frame changed.");
        assertCadReviewSourceSeals(document,results,resultSeals);
        if(payload.focusReviewMarkId!==undefined&&(typeof payload.focusReviewMarkId!=="string"||!document.current.marks.some(mark=>mark.id===payload.focusReviewMarkId)))throw new Error("Review selection is outside this application's document.");
        const taskId = payload.reviewTaskId, resultId = payload.resultId, viewportId = requestedViewport.id;
        presentation = {...presentation, review: {document,bindingKey:JSON.stringify([taskId,resultId,viewportId]),...(payload.applicationTools?{applicationTools:{label:String(record(payload.applicationTools).label),onOpen:()=>{assertActive();if(previewSequence!==previewRequest||activeViewportId!==viewportId)return;options.onCadApplicationTools?.({taskId,resultId,sourceSha256:document.sourceSha256});}}}:{}),...(payload.startReviewEditing===true?{editingRequest:previewRequest}:{}),...(typeof payload.focusReviewMarkId==="string"?{focusMarkId:payload.focusReviewMarkId}:{}),onChange: next => {
          assertActive();
          if (previewSequence !== previewRequest || activeViewportId !== viewportId) return;
          const updated=parseCadReviewDocument(next, document.sourceSha256);
          if(!sameReviewFrame(updated.coordinateFrame,document.coordinateFrame))throw new Error("The reviewed page coordinate frame changed.");
          assertCadReviewSourceSeals(updated,results,resultSeals);
          options.onReviewChange?.({taskId, resultId, document: updated});
        }}};
      }
      // Only the Host's final, independently reopened original page may issue display pixels. No App geometry or URLs become capabilities.
      if(operation==="previewDocument"&&requestedViewport&&!presentation?.visualComparison&&preview.kind==="cad_evidence_scene"&&preview.documentPage&&preview.raster){
        if(typeof payload.resultId!=="string"||!resultSeals.has(payload.resultId)||!launch.bridge.tools.includes("agent.inspect_drawing_document"))throw new Error("The page display requires its retained sealed original.");
        const controller=new AbortController();pendingDocumentController=controller;
        try{
          await assertCurrent();const pageId=payload.resultId,pageSha=resultSeals.get(pageId)!,opened=await sealedDocumentResult(pageId,pageSha,controller.signal),frame=structuredClone(preview.documentPage);
          const retained=freeApplicationDocumentRegionPage(opened.result,{resultId:pageId,sha256:pageSha,artifactIndex:0,bounds:[0,0,frame.width,frame.height]},launch.binding.projectId,launch.bridge.resourceIds);
          if(retained.sourceSha256!==preview.drawingSourceSha256||!sameReviewFrame(retained.frame,frame))throw new Error("The final original-page display source or frame changed.");
          let pageDisplay:CadPreviewDocumentPageDisplay;
          const guard=(signal:AbortSignal)=>{assertActive();signal.throwIfAborted();if(activePageDisplayKey!==pageDisplay.key||activePageDisplayRequestKey!==pageDisplayRequestKey||activeViewportId!==requestedViewport.id)throw new DOMException("The original-page display was replaced or closed.","AbortError");};
          const revalidate=async(signal:AbortSignal)=>{guard(signal);await assertCurrent(signal);guard(signal);const fresh=await sealedDocumentResult(pageId,pageSha,signal),checked=freeApplicationDocumentRegionPage(fresh.result,{resultId:pageId,sha256:pageSha,artifactIndex:0,bounds:[0,0,frame.width,frame.height]},launch.binding.projectId,launch.bridge.resourceIds);
            if(!sameStoredMetadata(checked.source,retained.source)||!sameReviewFrame(checked.frame,frame))throw new Error("The original-page display source or frame changed.");guard(signal);};
          pageDisplay=createCadPreviewDocumentPageDisplay({pageResultId:pageId,pageResultSha256:pageSha,sourceSha256:retained.sourceSha256,frame},{revalidate,
            read:async(value,signal)=>{guard(signal);const request=freeApplicationPageDisplayRequest(value);
              if(request.resultId!==pageId||request.sha256!==pageSha||request.pageFingerprint!==frame.pageFingerprint||request.bounds[2]>frame.width||request.bounds[3]>frame.height)throw new Error("The display tile is outside its retained page.");
              if(pendingRegionControllers.size>=2)throw new FreeApplicationOperationError("REQUEST_BUSY","scene_load",429);
              const readController=new AbortController();pendingRegionControllers.add(readController);pendingPageDisplayControllers.add(readController);const abort=()=>readController.abort(signal.reason);signal.addEventListener("abort",abort,{once:true});if(signal.aborted)abort();const post=reserveDisplayPost();
              try{await revalidate(readController.signal);const query=new URLSearchParams({projectId:launch.binding.projectId,version:String(launch.binding.applicationVersion)});
                const response=await post.run(readController.signal,()=>http.apiFetch(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(pageId)}/page-display-preview?${query}`,{method:"POST",signal:readController.signal,headers:{"Content-Type":"application/json",Accept:"image/png"},body:JSON.stringify({sha256:pageSha,artifactIndex:0,pageFingerprint:frame.pageFingerprint,bounds:request.bounds,pixelsPerPagePoint:request.pixelsPerPagePoint})}));
                const rendered=await readFreeApplicationPageDisplay(response,{request,sourceSha256:retained.sourceSha256,frame},readController.signal);await revalidate(readController.signal);return rendered;
              }finally{post.release();signal.removeEventListener("abort",abort);pendingRegionControllers.delete(readController);pendingPageDisplayControllers.delete(readController);}
            }},presentation?.documentRegion);
          presentation={...presentation,documentRegion:pageDisplay};controller.signal.throwIfAborted();
        }finally{if(pendingDocumentController===controller)pendingDocumentController=null;}
      }
      if (payload.preserveCamera === true) presentation = {...presentation, preserveCamera: true};
      if (previewRequest !== previewSequence) return { opened: false, reason: "superseded" };
      pendingViewportId = null;
      clearMap();
      const preserveViewport = requestedViewport && activeViewportId === requestedViewport.id && viewportRevision !== requestedViewportRevision;
      const currentRect = activeViewportRect;
      activeViewportId = requestedViewport?.id ?? null;
      activeReviewSource=typeof preview.drawingSourceSha256==="string"?{sourceSha256:preview.drawingSourceSha256,...("documentPage" in preview&&preview.documentPage?{coordinateFrame:preview.documentPage}:{})}:null;
      activeViewportRect = preserveViewport ? currentRect : requestedViewport ?? null;
      const focus = typeof payload.focusHandle === "string" ? payload.focusHandle.slice(0, 120) : undefined;
      activeVisualComparisonKey=presentation?.visualComparison?.key??null;activeVisualComparisonRequestKey=presentation?.visualComparison?visualRequestKey:null;
      activePageDisplayKey=presentation?.documentRegion&&'kind' in presentation.documentRegion?presentation.documentRegion.key:null;activePageDisplayRequestKey=activePageDisplayKey?pageDisplayRequestKey:null;
      activeDocumentRegionKey=presentation?.documentRegion?.key??null;
      if (presentation) options.onPreview(preview, focus, requestedViewport, presentation);
      else options.onPreview(preview, focus, requestedViewport);
      // A resize or temporary hide during authorization takes precedence over a stale focus request's rectangle.
      if (preserveViewport) options.onViewportUpdate?.(requestedViewport.id, currentRect);
      return { opened: true, mode: requestedViewport ? "inline" : "dialog",...(payload.startReviewEditing===true&&presentation?.review?.editingRequest!==undefined?{reviewEditingRequested:true}:{}), ...(annotationSummary ? { annotationSummary } : {}),...(nativeSummary?{nativeSummary}:{}),
        ...(nativeTextAvailability?{nativeTextMatches:nativeTextAvailability}:{}),...(nativeRevisionAvailability?{nativeRevision:nativeRevisionAvailability}:{}),...(visualComparisonAvailability?{visualComparison:visualComparisonAvailability}:{}) };
    }
    throw new Error("Unknown application operation.");
    }finally{if(cadController){pendingCadToolControllers.delete(cadController);cadController.abort();}}
  }
  return Object.assign(execute, { dispose() {
    drawingUnitsBridge.dispose();
    nativeBridge.dispose();
    logicHost.dispose();
    disposed = true;abortPageDisplay();abortVisualComparison();abortPageDisplay();abortPreviewDocumentRegions(); previewSequence += 1; pendingViewportId = null; activeViewportId = null; activeViewportRect = null;
    pendingMapController?.abort();pendingMapController=null;pendingDocumentController?.abort();pendingDocumentController=null;clearMap();
    for(const controller of pendingRegionControllers)controller.abort();pendingRegionControllers.clear();
    for(const controller of pendingNativeTextControllers)controller.abort();pendingNativeTextControllers.clear();
    for(const controller of pendingCadToolControllers)controller.abort();pendingCadToolControllers.clear();
    for(const controller of pendingIndexCatalogControllers)controller.abort();pendingIndexCatalogControllers.clear();
    results.clear();resultSeals.clear();savedCadResultRefs.clear();activeReviewSource=null; for(const capability of toolCapabilities.values())capability.dispose(); evidenceScenes.clear();documentManifests.clear();
    textExporter.dispose();
    clearBinary();
  } });
}
