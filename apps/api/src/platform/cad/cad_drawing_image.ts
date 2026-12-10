import {createHash} from "node:crypto";
import {promisify} from "node:util";
import {gunzip,gzip} from "node:zlib";
import {CAD_SCENE_BINARY_MAX_BYTES,type CadSpatialScene} from "#shared/agents";
import {PlatformOperationError,type PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {CadJobSummary,PlatformCadService} from "./cad_contract.js";
import {cadDigest,cadStreamNext} from "./cad_source.js";
import {bindCadPreviewImage,renderCadPreviewImage} from "./cad_preview_image.js";
import {cadDrawingPreviewSvg,type CadPreviewFrame,type CadPreviewRegion,type CadPreviewSelection} from "./cad_preview_svg.js";
import {cadTimingSpan,cadTimingSyncSpan} from "./cad_timing.js";

const gunzipBuffer = promisify(gunzip);
const gzipBuffer = promisify(gzip);
const maxDecodedSceneBytes = 64 * 1024 * 1024;
const maxPreviewVectorBytes = 4 * 1024 * 1024;
const maxGzipPreviewVectorBytes = 224 * 1024;
const maxCachedPreviews = 16;
type PreviewImage = Readonly<Awaited<ReturnType<typeof renderCadSceneImage>>>;
export type CadDrawingVector = {encoding:"gzip+base64";data:string;sha256:string;rawBytes:number};
export type CadDrawingPreview = PreviewImage | {vector:CadDrawingVector;frame?:CadPreviewFrame};
type PendingPreview = {controller: AbortController; image: Promise<PreviewImage>; callers: number};
const imageCache = new Map<string, PreviewImage>();
const pendingPreviews = new Map<string, PendingPreview>();

async function previewOnce(key: string, signal: AbortSignal | undefined, render: (signal: AbortSignal) => Promise<PreviewImage>): Promise<PreviewImage> {
  signal?.throwIfAborted();
  let pending = pendingPreviews.get(key);
  if (!pending) {
    const controller = new AbortController();
    pending = {controller, image: Promise.resolve().then(() => render(controller.signal)), callers: 0};
    pendingPreviews.set(key, pending);
  }
  const {image, controller} = pending;
  pending.callers++;
  try {
    const result = await cadStreamNext({next: async () => ({done: true as const, value: await image})}, signal);
    return result.value;
  } finally {
    if (--pending.callers === 0) {
      pendingPreviews.delete(key);
      controller.abort();
    }
  }
}
export function cadDrawingImageSource(build: CadJobSummary) {
  return {jobId:build.jobId, revision:build.revision, attempt:build.attempt,
    source:build.source, artifact:build.result};
}

type ScenePreviewReceipt={version:string;uncompressedBytes:number;layerCount:number;modelEntityCount:number;blockCount:number};

async function scenePreviewDocument(compressed:Buffer,scene:ScenePreviewReceipt,sourceSha256:string,signal?:AbortSignal) {
  if (scene.version!=="cad-scene.v2" || compressed.length>CAD_SCENE_BINARY_MAX_BYTES ||
      !Number.isSafeInteger(scene.uncompressedBytes) || scene.uncompressedBytes<1 || scene.uncompressedBytes>maxDecodedSceneBytes) {
    throw new PlatformOperationError("cad_image_limit","The drawing exceeds the size limit for an inline CAD image.",413);
  }
  const decoded=await cadTimingSpan("preview.sceneDecode",()=>gunzipBuffer(compressed,{maxOutputLength:scene.uncompressedBytes}));
  signal?.throwIfAborted();
  const document=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(decoded)) as CadSpatialScene & {sha256?:unknown};
  if (decoded.length!==scene.uncompressedBytes || document.version!==scene.version || document.sha256!==sourceSha256
      || document.layers?.length!==scene.layerCount || document.model?.length!==scene.modelEntityCount || document.blocks?.length!==scene.blockCount) {
    throw new PlatformOperationError("cad_image_changed","The CAD scene differs from its verified drawing receipt.",409);
  }
  return document;
}

export async function renderCadSceneImage(compressed:Buffer,scene:ScenePreviewReceipt,sourceSha256:string,signal?:AbortSignal,compact=false,
  idsByHandle?:ReadonlyMap<string,string>,region?:CadPreviewRegion) {
  const document=await scenePreviewDocument(compressed,scene,sourceSha256,signal);
  let frame:CadPreviewFrame|undefined,selection:CadPreviewSelection|undefined;
  const sink=idsByHandle?.size?{idsByHandle,report(value:CadPreviewSelection){selection=value;}}:undefined;
  const image=await renderCadPreviewImage(()=>cadDrawingPreviewSvg(document,value=>{frame=value;},sink,region),signal,compact?"compact-svg":"svg");
  return {image,frame,...(selection?{selection}:{})};
}

/** The app can paint the same projected paths itself. Keep larger drawings within the inline PNG budget. */
export async function renderCadDrawingVector(compressed:Buffer,scene:ScenePreviewReceipt,sourceSha256:string,signal?:AbortSignal,
  region?:CadPreviewRegion):Promise<CadDrawingPreview> {
  const document=await scenePreviewDocument(compressed,scene,sourceSha256,signal);
  let frame:CadPreviewFrame|undefined;
  const svg=cadTimingSyncSpan("preview.project",()=>cadDrawingPreviewSvg(document,value=>{frame=value;},undefined,region));
  const rawBytes=Buffer.byteLength(svg);
  signal?.throwIfAborted();
  if(rawBytes<=maxPreviewVectorBytes){
    const bytes=await gzipBuffer(svg,{level:1});
    signal?.throwIfAborted();
    if(bytes.length<=maxGzipPreviewVectorBytes){
      return {frame,vector:{encoding:"gzip+base64",data:bytes.toString("base64"),sha256:createHash("sha256").update(bytes).digest("hex"),rawBytes}};
    }
  }
  return {frame,image:await renderCadPreviewImage(()=>svg,signal,"compact-svg")};
}

export async function readCadDrawingImage(service:PlatformCadService, context:PlatformOperationContext, build:CadJobSummary) {
  if (build.action !== "scene" || build.status !== "completed" || !build.engineStopConfirmed)
    throw new PlatformOperationError("cad_scene_pending", "Open the drawing and wait for its scene job to complete.", 409);
  const result=build.result;
  const scene=result?.scene;
  if (!service.withCompleteSceneResult || !result || scene?.version !== "cad-scene.v2")
    throw new PlatformOperationError("cad_image_unavailable", "A current native CAD scene is required for the drawing image.", 422);
  if (result.sizeBytes > CAD_SCENE_BINARY_MAX_BYTES || scene.uncompressedBytes > maxDecodedSceneBytes)
    throw new PlatformOperationError("cad_image_limit", "The drawing exceeds the size limit for an inline CAD image.", 413);
  const source=build.source;
  const sourceIdentity = cadDrawingImageSource(build);
  const key = cadDigest(sourceIdentity);
  const cached = imageCache.get(key);
  const output=await service.withCompleteSceneResult(context,{
    jobId:build.jobId,expectedRevision:build.revision,fileId:source.fileId,sourceSha256:source.sourceSha256,
    expectedCatalogSha256:source.catalogSha256,expectedUnitPolicySha256:source.unitPolicySha256,expectedEngineRevision:source.engine.revision,
  },async (metadata,chunks)=>{
    if (metadata.artifact.sha256!==result.sha256 || metadata.artifact.sizeBytes!==result.sizeBytes)
      throw new PlatformOperationError("cad_image_changed", "The CAD artifact differs from its verified drawing receipt.", 409);
    // The complete-result port still verifies authority, revision and bytes through EOF on a cache hit.
    const parts:Buffer[]=[];
    for await(const chunk of chunks) if (!cached) parts.push(chunk);
    let image=cached??imageCache.get(key);
    if (!image) {
      // Each caller drains and authorizes its own result. Only raster work is shared.
      image=await previewOnce(key,context.signal,async signal=>{
        const compressed=parts.length===1?parts[0]!:Buffer.concat(parts,metadata.artifact.sizeBytes);
        return Object.freeze(await renderCadSceneImage(compressed,scene,source.sourceSha256,signal));
      });
    }
    return {kind:"cad_drawing_image",jobId:build.jobId,fileName:source.fileName,sourceSha256:source.sourceSha256,
      sceneSha256:metadata.artifact.sha256,revision:metadata.revision,view:"top",complete:scene.complete,quantityEligible:false,
      image:image.image,...(image.frame?{frame:image.frame}:{})};
  });
  imageCache.delete(key);
  imageCache.set(key,{image:output.image,frame:output.frame});
  if (imageCache.size>maxCachedPreviews) {
    const oldest=imageCache.keys().next().value;
    if (oldest!==undefined) imageCache.delete(oldest);
  }
  return bindCadPreviewImage(output,sourceIdentity);
}
