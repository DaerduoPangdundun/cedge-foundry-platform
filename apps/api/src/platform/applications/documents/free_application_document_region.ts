import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import type {ToolResultRecord} from "#shared";
import type {CadReviewCoordinateFrame} from "#shared/applications";
import type {PlatformProjectAccessOptions,PlatformProjectService} from "../../projects/platform_project_contract.js";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {freeApplicationDocumentPageFrame} from "../capabilities/cad_review_history.js";
import {drawingDocumentRegionFromWorker} from "../capabilities/drawing_document_region_raster.js";
import {withDrawingHeavyWorker} from "../../../presets/core/drawing_heavy_worker_admission.js";
import type {runDrawingDocumentRegionWorkerFromSource,DrawingDocumentRegionWorkerRequest} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";
import {prepareDrawingDocumentSharedRegionWorkerFromSource} from "../../../presets/core/drawing_document_engine_region_adapter.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "../../../presets/core/drawing_document_result_snapshot.js";

const sha=z.string().regex(/^[a-f0-9]{64}$/u),number=z.number().finite().min(0).max(1_000_000);
export const freeApplicationDocumentRegionRequestSchema=z.object({sha256:sha,artifactIndex:z.literal(0),pageFingerprint:sha,
  bounds:z.tuple([number,number,number,number]),pixelsPerPagePoint:z.number().finite().positive().max(4).default(4)}).strict();
export type FreeApplicationDocumentRegionRequest=z.infer<typeof freeApplicationDocumentRegionRequestSchema>;
export type FreeApplicationDocumentRegionAuthority={stored:ToolResultRecord;projects:PlatformProjectService;access:PlatformProjectAccessOptions;authorityIdentity:unknown};
type Authority=FreeApplicationDocumentRegionAuthority;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const digest=(v:Buffer|string)=>createHash("sha256").update(v).digest("hex");
const fail=(message:string):never=>{throw new HttpRouteError(message,409);};

export function sealedFreeApplicationDocumentRegionPage(authority:Authority,request:FreeApplicationDocumentRegionRequest,resultId:string){
  const {stored}=authority,input=object(stored.input),result=object(stored.result),source=object(result.source);
  const frame=freeApplicationDocumentPageFrame(stored),artifacts=result.artifacts;
  if(stored.resultId!==resultId||stored.sha256!==request.sha256||!Array.isArray(artifacts)||artifacts.length!==1
    ||object(artifacts[0]).kind!=="drawing_document_page"||frame.pageFingerprint!==request.pageFingerprint
    ||source.sourceScope!=="project_file"||source.projectId!==stored.projectId||typeof source.resourceId!=="string"||typeof source.fileId!=="string"
    ||source.fileId!==input.fileId||source.sourceSha256!==input.expectedSourceSha256||typeof source.sourceSha256!=="string"
    ||!/^[a-f0-9]{64}$/u.test(source.sourceSha256)||!Number.isSafeInteger(source.sizeBytes)||Number(source.sizeBytes)<1||Number(source.sizeBytes)>32*1024*1024
    ||![0,90,180,270].includes(Number(input.rotation??0)))fail("The document region page/source binding changed.");
  const rawFrame={coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:frame.cropBox};
  const fingerprint=digest(JSON.stringify({schemaVersion:"drawing-document-page-frame.v1",sourceSha256:source.sourceSha256,...rawFrame}));
  if(fingerprint!==frame.pageFingerprint)fail("The document region page fingerprint changed.");
  const [l,b,r,t]=request.bounds;
  if(l>=r||b>=t||r>frame.width||t>frame.height)throw new HttpRouteError("Choose a nonempty region inside the sealed PDF page.",422);
  return {frame,rawFrame,rotation:Number(input.rotation??0) as 0|90|180|270,source:{projectId:String(source.projectId),resourceId:String(source.resourceId),
    fileId:String(source.fileId),sha256:String(source.sourceSha256),sizeBytes:Number(source.sizeBytes)}};
}

export type FreeApplicationDocumentRegionMetadata={schemaVersion:1;kind:"drawing_document_region_preview";resultId:string;resultSha256:string;
  sourceSha256:string;pageFingerprint:string;coordinateFrame:CadReviewCoordinateFrame;bounds:[number,number,number,number];
  renderBounds:[number,number,number,number];pixelWidth:number;pixelHeight:number;sizeBytes:number;pngSha256:string;
  pixelsPerPagePoint:number;imageToPage:[number,number,number,number,number,number];parserVersion:"1.27.2.3"};

/** Ephemeral bounded source rendering. No artifact, export, URL or PDF path is created or accepted. */
export async function renderFreeApplicationDocumentRegion(options:{request:FreeApplicationDocumentRegionRequest;resultId:string;
  authorize:()=>Promise<Authority>;signal?:AbortSignal;renderer?:typeof runDrawingDocumentRegionWorkerFromSource}){
  const request=freeApplicationDocumentRegionRequestSchema.parse(options.request),signal=options.signal,resultId=options.resultId;
  const renderer=options.renderer,authorize=options.authorize.bind(options);
  if(!/^[A-Za-z0-9_-]{1,200}$/u.test(resultId))throw new HttpRouteError("Invalid sealed region result reference.",400);
  signal?.throwIfAborted();const initial=await authorize();signal?.throwIfAborted();
  const page=sealedFreeApplicationDocumentRegionPage(initial,request,resultId),recordSnapshot=snapshotDrawingDocumentResult(initial.stored);
  const identitySnapshot=snapshotDrawingDocumentResult(initial.authorityIdentity);
  const revalidate=async()=>{
    signal?.throwIfAborted();const latest=await authorize();signal?.throwIfAborted();
    if(!sameDrawingDocumentResultSnapshot(latest.stored,recordSnapshot)||!sameDrawingDocumentResultSnapshot(latest.authorityIdentity,identitySnapshot))
      fail("The document region authority or sealed result changed while rendering.");
    if(!isDeepStrictEqual(sealedFreeApplicationDocumentRegionPage(latest,request,resultId),page))fail("The document region frame or source changed while rendering.");
    return latest;
  };
  if(!initial.projects.readResourceFile)throw new HttpRouteError("The original PDF region service is unavailable.",503);
  const loadContent=async()=>{
    const latest=await revalidate();
    const stored=await latest.projects.readResourceFile!(page.source.projectId,page.source.resourceId,page.source.fileId,latest.access);
    signal?.throwIfAborted();
    if(stored.file.projectId!==page.source.projectId||stored.file.resourceId!==page.source.resourceId||stored.file.fileId!==page.source.fileId
      ||stored.file.sha256!==page.source.sha256||stored.file.sizeBytes!==page.source.sizeBytes||stored.content.byteLength!==page.source.sizeBytes
      ||digest(stored.content)!==page.source.sha256)fail("The original PDF bytes changed during the region preview read.");
    await revalidate();return stored.content;
  };
  const sourceBytes=page.source.sizeBytes,workerRequest:DrawingDocumentRegionWorkerRequest={operation:"region",sourceSha256:page.source.sha256,
    pageNumber:page.frame.pageNumber,rotation:page.rotation,expectedFrame:structuredClone(page.rawFrame),roi:[...request.bounds],
    maxEdge:960,maxDpi:600,pixelsPerPagePoint:request.pixelsPerPagePoint};
  // The async wrapper runs preparation synchronously before acquire/await. It
  // keeps preparation errors in the same neutral API error classification.
  const rendered=await (async()=>{
    const execute=renderer?()=>renderer(loadContent,sourceBytes,workerRequest,signal)
      :prepareDrawingDocumentSharedRegionWorkerFromSource(loadContent,sourceBytes,workerRequest,signal);
    return withDrawingHeavyWorker(execute,signal);
  })().catch(error=>{
      if(signal?.aborted||error instanceof HttpRouteError||["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String(object(error).code)))throw error;
      // Keep the resident worker supervisor unchanged. It intentionally drops
      // native failure codes; an unclassified render failure stays neutral.
      throw new HttpRouteError("The bounded original PDF region renderer is unavailable.",503);
    });
  signal?.throwIfAborted();
  if(rendered.metadata.ok!==true){
    const unavailable=["unavailable","renderer_unavailable","requires_capacity"].includes(String(rendered.metadata.code));
    throw new HttpRouteError(unavailable?"The bounded original PDF region renderer is unavailable.":"The original PDF region frame or rendering limits changed.",unavailable?503:409);
  }
  const raster=drawingDocumentRegionFromWorker(rendered.metadata,rendered.image,page.source.sha256,page.frame,request.bounds);
  if(raster.scale>request.pixelsPerPagePoint)fail("The region renderer exceeded the requested preview density.");
  await revalidate();signal?.throwIfAborted();
  const metadata:FreeApplicationDocumentRegionMetadata={schemaVersion:1,kind:"drawing_document_region_preview",resultId,resultSha256:request.sha256,
    sourceSha256:page.source.sha256,pageFingerprint:page.frame.pageFingerprint,coordinateFrame:page.frame,bounds:[...request.bounds],renderBounds:[...raster.pageBounds],
    pixelWidth:raster.pixelWidth,pixelHeight:raster.pixelHeight,sizeBytes:raster.sizeBytes,pngSha256:raster.sha256,pixelsPerPagePoint:raster.scale,
    imageToPage:[...raster.imageToPage],parserVersion:"1.27.2.3"};
  return {image:rendered.image,metadata};
}
