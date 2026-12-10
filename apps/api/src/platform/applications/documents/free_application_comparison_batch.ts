import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import type {DrawingDocumentWorkerResponse} from "@foundry-platform/drawing-document-engine";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {withDrawingHeavyWorker} from "../../../presets/core/drawing_heavy_worker_admission.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "../../../presets/core/drawing_document_result_snapshot.js";
import {captureDrawingDocumentComparisonBatchDisplayRuntime,DrawingDocumentCapacityError,runDrawingDocumentComparisonBatchDisplayWorkerFromSources,
  type DrawingDocumentComparisonBatchDisplayWorkerRequest} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";
import {freeApplicationComparisonRegionRequestSchema,sealedFreeApplicationComparisonRegion,
  type FreeApplicationComparisonRegionAuthority,type FreeApplicationComparisonRegionMetadata,type FreeApplicationComparisonRegionRequest} from "./free_application_comparison_region.js";
import {validateFreeApplicationComparisonBatchDisplay} from "./free_application_comparison_batch_validation.js";

const shaSchema=z.string().regex(/^[a-f0-9]{64}$/u);
const tileSchema=freeApplicationComparisonRegionRequestSchema.pick({bounds:true,pixelsPerPagePoint:true});
export const freeApplicationComparisonBatchRequestSchema=z.object({sha256:shaSchema,comparisonSha256:shaSchema,
  pageFingerprint:shaSchema,tiles:z.array(tileSchema).min(1).max(2)}).strict().superRefine((request,context)=>{
  const first=request.tiles[0];
  if(first&&request.tiles.some(tile=>tile.pixelsPerPagePoint!==first.pixelsPerPagePoint))
    context.addIssue({code:z.ZodIssueCode.custom,path:["tiles"],message:"Comparison batch tiles require one fixed density."});
  if(request.tiles.some((tile,index)=>request.tiles.slice(0,index).some(previous=>isDeepStrictEqual(previous.bounds,tile.bounds))))
    context.addIssue({code:z.ZodIssueCode.custom,path:["tiles"],message:"Comparison batch tile regions must be distinct."});
});
export type FreeApplicationComparisonBatchRequest=z.infer<typeof freeApplicationComparisonBatchRequestSchema>;
export type FreeApplicationComparisonBatchMetadata={schemaVersion:1;kind:"drawing_document_comparison_batch_preview";
  resultId:string;resultSha256:string;comparisonSha256:string;
  tiles:Array<{tileIndex:number;offset:number;sizeBytes:number;metadata:FreeApplicationComparisonRegionMetadata}>;
  sizeBytes:number;contentSha256:string;displayOnly:true;quantityEligible:false;parentStatisticsUnchanged:true};
type BatchRenderer=(request:DrawingDocumentComparisonBatchDisplayWorkerRequest,loadContent:()=>Promise<Buffer>,
  signal?:AbortSignal)=>Promise<DrawingDocumentWorkerResponse>;
const digest=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
const physical=(frame:FreeApplicationComparisonRegionMetadata["primaryFrame"])=>{const{pageFingerprint:_,...value}=frame;return value;};
const fail=(message:string):never=>{throw new HttpRouteError(message,409);};
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};

/** Six fresh authorizations protect the complete atomic batch, never one grant per cached tile. */
export async function renderFreeApplicationComparisonBatch(options:{request:FreeApplicationComparisonBatchRequest;resultId:string;
  authorize:()=>Promise<FreeApplicationComparisonRegionAuthority>;signal?:AbortSignal;renderer?:BatchRenderer}){
  const request=freeApplicationComparisonBatchRequestSchema.parse(options.request),resultId=options.resultId,signal=options.signal;
  const authorize=options.authorize.bind(options),injectedRenderer=options.renderer;
  const displayRuntime=captureDrawingDocumentComparisonBatchDisplayRuntime();
  if(!/^[A-Za-z0-9_-]{1,200}$/u.test(resultId))throw new HttpRouteError("Invalid sealed comparison reference.",400);
  const singleRequest=(tile:FreeApplicationComparisonBatchRequest["tiles"][number]):FreeApplicationComparisonRegionRequest=>({
    sha256:request.sha256,comparisonSha256:request.comparisonSha256,pageFingerprint:request.pageFingerprint,
    bounds:[...tile.bounds],pixelsPerPagePoint:tile.pixelsPerPagePoint});
  signal?.throwIfAborted();const initial=await authorize();signal?.throwIfAborted();
  const parents=request.tiles.map(tile=>sealedFreeApplicationComparisonRegion(initial,singleRequest(tile),resultId)),parent=parents[0]!;
  const recordSnapshot=snapshotDrawingDocumentResult(initial.stored),identitySnapshot=snapshotDrawingDocumentResult(initial.authorityIdentity);
  const {operation:_,bounds:__,pixelsPerPagePoint:___,...common}=parent.worker;
  const expectedWorker:DrawingDocumentComparisonBatchDisplayWorkerRequest={...structuredClone(common),operation:"comparison_region_batch_display",
    tiles:request.tiles.map(tile=>({bounds:[...tile.bounds],pixelsPerPagePoint:tile.pixelsPerPagePoint}))};
  const revalidate=async()=>{
    signal?.throwIfAborted();const latest=await authorize();signal?.throwIfAborted();
    if(!sameDrawingDocumentResultSnapshot(latest.stored,recordSnapshot)||!sameDrawingDocumentResultSnapshot(latest.authorityIdentity,identitySnapshot)
      ||!isDeepStrictEqual(request.tiles.map(tile=>sealedFreeApplicationComparisonRegion(latest,singleRequest(tile),resultId)),parents))
      fail("The comparison authority or sealed source changed during the display batch.");
    return latest;
  };
  if(typeof initial.projects.readResourceFile!=="function")throw new HttpRouteError("The comparison source renderer is unavailable.",503);
  const load=async(side:typeof parent.sources[number])=>{
    const latest=await revalidate();
    if(typeof latest.projects.readResourceFile!=="function")throw new HttpRouteError("The comparison source renderer is unavailable.",503);
    const file=await latest.projects.readResourceFile(side.projectId,side.resourceId,side.fileId,latest.access);signal?.throwIfAborted();
    if(file.file.projectId!==side.projectId||file.file.resourceId!==side.resourceId||file.file.fileId!==side.fileId
      ||file.file.sha256!==side.sha256||file.file.sizeBytes!==side.sizeBytes||file.content.byteLength!==side.sizeBytes||digest(file.content)!==side.sha256)
      fail("An original comparison PDF changed during its batch display read.");
    const content=Buffer.from(file.content);await revalidate();return content;
  };
  const expectedBytes=parent.sources.reduce((total,side)=>total+side.sizeBytes,0);
  const loadContent=async()=>{
    const reads=await Promise.allSettled(parent.sources.map(side=>Promise.resolve().then(()=>load(side))));
    signal?.throwIfAborted();
    for(const read of reads)if(read.status==="rejected")throw read.reason;
    return Buffer.concat(reads.map(read=>{if(read.status!=="fulfilled")throw read.reason;return read.value;}),expectedBytes);
  };
  const rendered=await withDrawingHeavyWorker(async()=>{
    const renderer=injectedRenderer??((worker:DrawingDocumentComparisonBatchDisplayWorkerRequest,read:()=>Promise<Buffer>,s?:AbortSignal)=>
      runDrawingDocumentComparisonBatchDisplayWorkerFromSources(read,expectedBytes,worker,s,displayRuntime));
    return renderer(structuredClone(expectedWorker),loadContent,signal);
  },signal).catch(error=>{
    if(signal?.aborted||error instanceof HttpRouteError||["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String(object(error).code)))throw error;
    throw new HttpRouteError("The bounded comparison batch display renderer is unavailable.",503);
  });
  signal?.throwIfAborted();
  let tiles:ReturnType<typeof validateFreeApplicationComparisonBatchDisplay>;
  try{tiles=validateFreeApplicationComparisonBatchDisplay(rendered,expectedWorker);}
  catch(error){if(error instanceof DrawingDocumentCapacityError)throw error;
    throw new HttpRouteError("The comparison batch renderer returned invalid sealed tile data.",409);}
  const primary=parent.sources[0]!,secondary=parent.sources[1]!;
  const previews=tiles.map(tile=>{
    const expected=request.tiles[tile.tileIndex]!,m=tile.metadata;
    let offset=0;const parts=tile.parts.map(part=>{const entry={role:part.role,offset,sizeBytes:part.sizeBytes,sha256:part.sha256};offset+=part.sizeBytes;return entry;});
    const metadata:FreeApplicationComparisonRegionMetadata={schemaVersion:1,kind:"drawing_document_comparison_region_preview",resultId,
      resultSha256:request.sha256,comparisonSha256:request.comparisonSha256,primarySourceSha256:primary.sha256,secondarySourceSha256:secondary.sha256,
      primaryFrame:structuredClone(primary.frame),secondaryFrame:structuredClone(secondary.frame),requestedBounds:[...expected.bounds],
      renderBounds:[...m.bounds as [number,number,number,number]],pixelWidth:Number(m.pixelWidth),pixelHeight:Number(m.pixelHeight),
      pixelsPerPagePoint:Number(m.pixelsPerPagePoint),requestedPixelsPerPagePoint:expected.pixelsPerPagePoint,
      imageToPage:[...m.imageToPage as [number,number,number,number,number,number]],renderPolicy:structuredClone(parent.policy),parts,
      sizeBytes:tile.sizeBytes,contentSha256:digest(tile.image),displayOnly:true,quantityEligible:false,parentStatisticsUnchanged:true,parserVersion:"1.27.2.3"};
    return {tileIndex:tile.tileIndex,offset:tile.offset,sizeBytes:tile.sizeBytes,metadata};
  });
  const metadata:FreeApplicationComparisonBatchMetadata={schemaVersion:1,kind:"drawing_document_comparison_batch_preview",resultId,
    resultSha256:request.sha256,comparisonSha256:request.comparisonSha256,tiles:previews,sizeBytes:rendered.image.byteLength,
    contentSha256:digest(rendered.image),displayOnly:true,quantityEligible:false,parentStatisticsUnchanged:true};
  const header=JSON.stringify(metadata);
  if(Buffer.byteLength(header)>8192||!/^[\x20-\x7e]+$/u.test(header))
    throw new DrawingDocumentCapacityError("The comparison display batch exceeds its fixed public metadata budget.");
  await revalidate();signal?.throwIfAborted();
  return {image:rendered.image,metadata};
}
