import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {z} from "zod";
import {splitDrawingDocumentVisualParts,validateDrawingDocumentVisualMetadata,
  type PdfVisualComparisonOptions,type DrawingDocumentWorkerResponse} from "@foundry-platform/drawing-document-engine";
import type {ToolResultRecord} from "#shared";
import type {CadReviewCoordinateFrame} from "#shared/applications";
import type {PlatformProjectAccessOptions,PlatformProjectService} from "../../projects/platform_project_contract.js";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {withDrawingHeavyWorker} from "../../../presets/core/drawing_heavy_worker_admission.js";
import {drawingDocumentVisualComparisonSchema} from "../../../presets/core/platform_core_runtime_drawing_document_visual_contract.js";
import {snapshotDrawingDocumentResult,sameDrawingDocumentResultSnapshot} from "../../../presets/core/drawing_document_result_snapshot.js";
import {captureDrawingDocumentComparisonDisplayRuntime,runDrawingDocumentComparisonDisplayWorkerFromSources} from "../../../presets/core/platform_core_runtime_drawing_document_worker.js";
import {COMPARISON_DISPLAY_DENSITY_LIMIT,validateFreeApplicationComparisonDisplay} from "./free_application_comparison_display_validation.js";

type Bounds=[number,number,number,number];
type Matrix=[number,number,number,number,number,number];
type Authority={stored:ToolResultRecord;projects:PlatformProjectService;access:PlatformProjectAccessOptions;authorityIdentity:unknown};
type Renderer=(options:PdfVisualComparisonOptions,signal?:AbortSignal)=>Promise<DrawingDocumentWorkerResponse>;
const shaSchema=z.string().regex(/^[a-f0-9]{64}$/u),coord=z.number().finite().min(0).max(1_000_000);
const frameSchema=z.object({coordinateSystem:z.literal("page-points-y-up"),pageNumber:z.number().int().min(1).max(500),
  width:z.number().finite().positive().max(1_000_000),height:z.number().finite().positive().max(1_000_000),
  rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),cropBox:z.tuple([z.number().finite(),z.number().finite(),z.number().finite(),z.number().finite()]),pageFingerprint:shaSchema}).strict();
export const freeApplicationComparisonRegionRequestSchema=z.object({sha256:shaSchema,comparisonSha256:shaSchema,pageFingerprint:shaSchema,
  bounds:z.tuple([coord,coord,coord,coord]),pixelsPerPagePoint:z.number().finite().positive().max(COMPARISON_DISPLAY_DENSITY_LIMIT)}).strict();
export type FreeApplicationComparisonRegionRequest=z.infer<typeof freeApplicationComparisonRegionRequestSchema>;
type Policy={matrix:Matrix;excludedBounds:Bounds[];pixelTolerance:number;registrationTolerancePixels:number;minRegionPixels:number};
export type FreeApplicationComparisonRegionMetadata={schemaVersion:1;kind:"drawing_document_comparison_region_preview";
  resultId:string;resultSha256:string;comparisonSha256:string;primarySourceSha256:string;secondarySourceSha256:string;
  primaryFrame:CadReviewCoordinateFrame;secondaryFrame:CadReviewCoordinateFrame;requestedBounds:Bounds;renderBounds:Bounds;
  pixelWidth:number;pixelHeight:number;pixelsPerPagePoint:number;requestedPixelsPerPagePoint:number;imageToPage:Matrix;renderPolicy:Policy;
  parts:Array<{role:"primary"|"secondary_aligned"|"difference";offset:number;sizeBytes:number;sha256:string}>;
  sizeBytes:number;contentSha256:string;displayOnly:true;quantityEligible:false;parentStatisticsUnchanged:true;parserVersion:"1.27.2.3"};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const digest=(v:Buffer|string)=>createHash("sha256").update(v).digest("hex");
const fail=(message:string):never=>{throw new HttpRouteError(message,409);};
const physical=(f:CadReviewCoordinateFrame)=>{const{pageFingerprint:_,...raw}=f;return raw;};
function boundsWithin(b:readonly number[],domain:readonly number[]):boolean{return b.length===4&&b.every(Number.isFinite)&&b[0]!<b[2]!&&b[1]!<b[3]!&&b[0]!>=domain[0]!&&b[1]!>=domain[1]!&&b[2]!<=domain[2]!&&b[3]!<=domain[3]!;}

/** Geometry and comparison policy are derived only from the authorized sealed parent. */
function sealedComparison(a:Authority,r:FreeApplicationComparisonRegionRequest,id:string){
  const stored=a.stored,input=object(stored.input),result=object(stored.result),comparison=object(result.comparison);
  if(typeof stored.projectId!=="string"||!stored.projectId||stored.resultId!==id||stored.sha256!==r.sha256||input.operation!=="compare_visual"||result.operation!=="compare_visual"
    ||result.kind!=="drawing_document"||result.ok!==true||result.projectId!==stored.projectId||result.quantityEligible!==false
    ||result.requiresHumanReview!==true||result.engineeringChangeProven!==false||comparison.comparisonSha256!==r.comparisonSha256)
    fail("The comparison region requires the current sealed visual comparison.");
  const options=drawingDocumentVisualComparisonSchema.parse(input.comparison);
  const alignment=options.alignment;
  if(options.sheetPairing.confirmed!==true||alignment.mode!=="manual_affine"||alignment.confirmed!==true)
    throw new HttpRouteError("The comparison region has no sealed sheet pairing and alignment.",409);
  const sources=[result.source,result.secondarySource].map((value,index)=>{
    const s=object(value),reference=index===0?input:object(options.secondary),frame=frameSchema.parse(s.coordinateFrame);
    if(s.sourceScope!=="project_file"||s.projectId!==stored.projectId||typeof s.resourceId!=="string"||!s.resourceId||typeof s.fileId!=="string"||!s.fileId
      ||!shaSchema.safeParse(s.sourceSha256).success||!Number.isSafeInteger(s.sizeBytes)||Number(s.sizeBytes)<1||Number(s.sizeBytes)>32*1024*1024
      ||s.fileId!==reference.fileId||s.sourceSha256!==reference.expectedSourceSha256||s.pageNumber!==reference.pageNumber||s.pageNumber!==frame.pageNumber
      ||s.indexResultId!==reference.indexResultId||s.indexResultSha256!==reference.indexResultSha256
      ||reference.sourceResourceId!==undefined&&s.resourceId!==reference.sourceResourceId)
      fail("The comparison region's source reference changed.");
    if(digest(JSON.stringify({schemaVersion:"drawing-document-page-frame.v1",sourceSha256:s.sourceSha256,...physical(frame)}))!==frame.pageFingerprint)
      fail("The comparison region's source frame changed.");
    return {projectId:String(s.projectId),resourceId:String(s.resourceId),fileId:String(s.fileId),sha256:String(s.sourceSha256),sizeBytes:Number(s.sizeBytes),frame};
  });
  const primary=sources[0]!,secondary=sources[1]!;
  if(primary.frame.pageFingerprint!==r.pageFingerprint||primary.sizeBytes+secondary.sizeBytes>32*1024*1024)
    fail("The comparison region differs from its source page or input budget.");
  const parentBounds=options.bounds??[0,0,primary.frame.width,primary.frame.height] as Bounds;
  if(!boundsWithin(parentBounds,[0,0,primary.frame.width,primary.frame.height])||!boundsWithin(r.bounds,parentBounds))
    throw new HttpRouteError("Choose a display tile inside the sealed comparison extent.",422);
  if(comparison.schemaVersion!=="drawing-document-visual-comparison.v1"||comparison.quantityEligible!==false||comparison.requiresHumanReview!==true
    ||comparison.completeAtRenderResolution!==true||!isDeepStrictEqual(comparison.frames,sources.map(s=>physical(s.frame)))
    ||!isDeepStrictEqual(comparison.matrix,alignment.matrix)||!isDeepStrictEqual(comparison.alignment,alignment)
    ||!isDeepStrictEqual(comparison.sheetPairing,options.sheetPairing)||!isDeepStrictEqual(comparison.excludedBounds,options.excludedBounds)
    ||!isDeepStrictEqual(comparison.requestedBounds,parentBounds)||comparison.pixelTolerance!==options.pixelTolerance
    ||comparison.registrationTolerancePixels!==options.registrationTolerancePixels)
    fail("The comparison region's sealed display policy changed.");
  const policy:Policy={matrix:[...alignment.matrix] as Matrix,excludedBounds:options.excludedBounds.map(b=>[...b]),pixelTolerance:options.pixelTolerance,
    registrationTolerancePixels:options.registrationTolerancePixels,minRegionPixels:options.minRegionPixels};
  const {comparisonSha256:_seal,sheetPairing:_pairing,alignment:_alignment,excludedBounds:_excluded,limitations:_limitations,...rawParent}=comparison;
  const originalWorker={operation:"compare_visual" as const,pairingConfirmed:true as const,matrix:policy.matrix,
    sources:sources.map(s=>({sourceSha256:s.sha256,sizeBytes:s.sizeBytes,pageNumber:s.frame.pageNumber,expectedFrame:physical(s.frame)})),
    ...(options.bounds?{bounds:[...options.bounds] as Bounds}:{}),excludedBounds:policy.excludedBounds,pixelTolerance:policy.pixelTolerance,
    registrationTolerancePixels:policy.registrationTolerancePixels,minRegionPixels:policy.minRegionPixels,
    ...(options.pixelsPerPagePoint!==undefined?{pixelsPerPagePoint:options.pixelsPerPagePoint}:{})};
  validateDrawingDocumentVisualMetadata(rawParent,originalWorker);
  const worker={operation:"comparison_region_display" as const,pairingConfirmed:true as const,matrix:policy.matrix,
    sources:sources.map(s=>({sourceSha256:s.sha256,sizeBytes:s.sizeBytes,pageNumber:s.frame.pageNumber,expectedFrame:physical(s.frame)})),
    bounds:[...r.bounds] as Bounds,excludedBounds:policy.excludedBounds,pixelTolerance:policy.pixelTolerance,
    registrationTolerancePixels:policy.registrationTolerancePixels,minRegionPixels:policy.minRegionPixels,pixelsPerPagePoint:r.pixelsPerPagePoint};
  return {sources,policy,worker};
}

/** Display only: no blob store, ToolResult, job, saved comparison or quantity output exists on this port. */
export async function renderFreeApplicationComparisonRegion(options:{request:FreeApplicationComparisonRegionRequest;resultId:string;
  authorize:()=>Promise<Authority>;signal?:AbortSignal;renderer?:Renderer}){
  const request=freeApplicationComparisonRegionRequestSchema.parse(options.request),resultId=options.resultId,signal=options.signal;
  const authorize=options.authorize.bind(options),injectedRenderer=options.renderer;
  const displayRuntime=captureDrawingDocumentComparisonDisplayRuntime();
  if(!/^[A-Za-z0-9_-]{1,200}$/u.test(resultId))throw new HttpRouteError("Invalid sealed comparison reference.",400);
  signal?.throwIfAborted();const initial=await authorize();signal?.throwIfAborted();
  const parent=sealedComparison(initial,request,resultId),recordSnapshot=snapshotDrawingDocumentResult(initial.stored),identitySnapshot=snapshotDrawingDocumentResult(initial.authorityIdentity);
  const expectedWorker=structuredClone(parent.worker);
  const revalidate=async()=>{signal?.throwIfAborted();const latest=await authorize();signal?.throwIfAborted();
    if(!sameDrawingDocumentResultSnapshot(latest.stored,recordSnapshot)||!sameDrawingDocumentResultSnapshot(latest.authorityIdentity,identitySnapshot)
      ||!isDeepStrictEqual(sealedComparison(latest,request,resultId),parent))fail("The comparison authority or sealed source changed during the display render.");return latest;};
  if(!initial.projects.readResourceFile)throw new HttpRouteError("The comparison source renderer is unavailable.",503);
  const load=(side:typeof parent.sources[number])=>async()=>{const latest=await revalidate();
    const file=await latest.projects.readResourceFile!(side.projectId,side.resourceId,side.fileId,latest.access);signal?.throwIfAborted();
    if(file.file.projectId!==side.projectId||file.file.resourceId!==side.resourceId||file.file.fileId!==side.fileId||file.file.sha256!==side.sha256
      ||file.file.sizeBytes!==side.sizeBytes||file.content.byteLength!==side.sizeBytes||digest(file.content)!==side.sha256)
      fail("An original comparison PDF changed during its display read.");
    const content=Buffer.from(file.content);await revalidate();return content;};
  const [primary,secondary]=parent.sources;
  const renderOptions:PdfVisualComparisonOptions={primary:{source:{sourceSha256:primary!.sha256,sizeBytes:primary!.sizeBytes,loadContent:load(primary!)},pageNumber:primary!.frame.pageNumber,expectedFrame:physical(primary!.frame)},
    secondary:{source:{sourceSha256:secondary!.sha256,sizeBytes:secondary!.sizeBytes,loadContent:load(secondary!)},pageNumber:secondary!.frame.pageNumber,expectedFrame:physical(secondary!.frame)},
    pairingConfirmed:true,matrix:[...parent.policy.matrix],bounds:[...request.bounds],excludedBounds:parent.policy.excludedBounds.map(b=>[...b]),
    pixelTolerance:parent.policy.pixelTolerance,registrationTolerancePixels:parent.policy.registrationTolerancePixels,minRegionPixels:parent.policy.minRegionPixels,pixelsPerPagePoint:request.pixelsPerPagePoint};
  const rendered=await withDrawingHeavyWorker(async()=>{
    const renderer=injectedRenderer??((o:PdfVisualComparisonOptions,s?:AbortSignal)=>runDrawingDocumentComparisonDisplayWorkerFromSources(async()=>{
      // Independent source reads retain both fresh before/after fences. The
      // shared heavy lease stays owned until every started load has settled.
      const [a,b]=await Promise.allSettled([Promise.resolve().then(()=>o.primary.source.loadContent(s)),
        Promise.resolve().then(()=>o.secondary.source.loadContent(s))]);
      s?.throwIfAborted();if(a.status==="rejected")throw a.reason;if(b.status==="rejected")throw b.reason;
      return Buffer.concat([a.value,b.value],primary!.sizeBytes+secondary!.sizeBytes);
    },primary!.sizeBytes+secondary!.sizeBytes,expectedWorker,s,displayRuntime));
    return renderer(renderOptions,signal);
  },signal).catch(error=>{if(signal?.aborted||error instanceof HttpRouteError||["drawing_worker_busy","renderer_busy","requires_capacity"].includes(String(object(error).code)))throw error;
    throw new HttpRouteError("The bounded comparison display renderer is unavailable.",503);});
  signal?.throwIfAborted();
  if(rendered.metadata.ok!==true||rendered.metadata.schemaVersion!=="drawing-document-comparison-display.v1"
    ||!isDeepStrictEqual(rendered.metadata.frames,expectedWorker.sources.map(s=>s.expectedFrame))||!isDeepStrictEqual(rendered.metadata.matrix,expectedWorker.matrix))
    fail("The comparison display renderer returned a different source or alignment.");
  validateFreeApplicationComparisonDisplay(rendered.metadata,expectedWorker);
  const parts=splitDrawingDocumentVisualParts(rendered);if(rendered.image.length>6*1024*1024||parts.length!==3)fail("The comparison display PNG budget changed.");
  let offset=0;const directory=parts.map(p=>{const entry={role:p.role,offset,sizeBytes:p.image.length,sha256:digest(p.image)};offset+=p.image.length;return entry;});
  if(offset!==rendered.image.length)fail("The comparison display PNG directory has trailing bytes.");
  await revalidate();signal?.throwIfAborted();
  const m=rendered.metadata,metadata:FreeApplicationComparisonRegionMetadata={schemaVersion:1,kind:"drawing_document_comparison_region_preview",resultId,resultSha256:request.sha256,
    comparisonSha256:request.comparisonSha256,primarySourceSha256:primary!.sha256,secondarySourceSha256:secondary!.sha256,primaryFrame:structuredClone(primary!.frame),secondaryFrame:structuredClone(secondary!.frame),
    requestedBounds:[...request.bounds],renderBounds:[...m.bounds as Bounds],pixelWidth:Number(m.pixelWidth),pixelHeight:Number(m.pixelHeight),pixelsPerPagePoint:Number(m.pixelsPerPagePoint),
    requestedPixelsPerPagePoint:request.pixelsPerPagePoint,imageToPage:[...m.imageToPage as Matrix],renderPolicy:structuredClone(parent.policy),parts:directory,sizeBytes:rendered.image.length,
    contentSha256:digest(rendered.image),displayOnly:true,quantityEligible:false,parentStatisticsUnchanged:true,parserVersion:"1.27.2.3"};
  return {image:rendered.image,metadata};
}

// The batch display lane reuses this exact sealed-parent validator. The single
// tile implementation above and its authorization sequence remain unchanged.
export {sealedComparison as sealedFreeApplicationComparisonRegion};
export type {Authority as FreeApplicationComparisonRegionAuthority};
