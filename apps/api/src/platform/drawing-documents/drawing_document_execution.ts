import {createHash} from "node:crypto";
import type {DrawingDocumentBlobStore,DrawingDocumentEngine} from "@foundry-platform/drawing-document-engine";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {drawingSource,drawingError} from "./drawing_document_source.js";
import type {DrawingDocumentServiceOptions,DrawingJobBody,DrawingPublicMetadata,DrawingArtifact} from "./drawing_document_contract.js";

export function publicDrawingMetadata(value:Record<string,unknown>):DrawingPublicMetadata {
  const document=record(value.document),page=record(value.page),render=record(value.render),frame=record(page.coordinateFrame);
  const result:DrawingPublicMetadata={quantityEligible:false};
  const finite=(item:unknown):item is number=>typeof item==="number"&&Number.isFinite(item);
  if(finite(document.pageCount))result.pageCount=document.pageCount;
  for(const key of ["pageNumber","width","height","rotation"] as const)if(finite(page[key]))result[key]=page[key];
  if(finite(render.pixelWidth))result.pixelWidth=render.pixelWidth;if(finite(render.pixelHeight))result.pixelHeight=render.pixelHeight;
  // Native page metadata exposes its canonical coordinates directly; regions carry expectedFrame.
  const candidate=Object.keys(frame).length?frame:page;
  if(candidate.coordinateSystem==="page-points-y-up"&&finite(candidate.pageNumber)&&finite(candidate.width)&&finite(candidate.height)
    &&[0,90,180,270].includes(Number(candidate.rotation))&&Array.isArray(candidate.cropBox)&&candidate.cropBox.length===4&&candidate.cropBox.every(finite)) {
    result.coordinateFrame={coordinateSystem:"page-points-y-up",pageNumber:candidate.pageNumber,width:candidate.width,height:candidate.height,
      rotation:Number(candidate.rotation) as 0|90|180|270,cropBox:[candidate.cropBox[0],candidate.cropBox[1],candidate.cropBox[2],candidate.cropBox[3]]};
  }
  return result;
}
function record(value:unknown):Record<string,unknown>{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};}
export function verifiedPng(bytes:Buffer) {
  if(bytes.length<33||bytes.length>6*1024*1024||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString("ascii",12,16)!=="IHDR")return drawingError("Native drawing output is not a bounded PNG.",502);
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(width<1||height<1||width>12800||height>12800||width*height>32_000_000)return drawingError("Native PNG dimensions exceed the display budget.",502);
  return {width,height,sha256:createHash("sha256").update(bytes).digest("hex")};
}
export function drawingBlobPort(blobStore:PlatformBlobStore,authorize:()=>Promise<void>,signal?:AbortSignal):DrawingDocumentBlobStore {
  if(!blobStore.writeStream)return drawingError("Drawing artifacts require atomic streamed publication.",501);
  const writeStream=blobStore.writeStream.bind(blobStore);
  return {stream:blobStore.stream.bind(blobStore),async write(input) {await authorize();signal?.throwIfAborted();const saved=await writeStream({...input,
    content:(async function*(){yield input.content;})(),validateBeforePublish:async()=>{signal?.throwIfAborted();await authorize();}});await authorize();return saved;}};
}
export async function executeDrawing(options:DrawingDocumentServiceOptions,engine:DrawingDocumentEngine,blobStore:PlatformBlobStore,body:DrawingJobBody,
  context:PlatformOperationContext,authorize:()=>Promise<void>,signal:AbortSignal,onNativeClosed?:()=>Promise<void>):Promise<{metadata:DrawingPublicMetadata;artifact:DrawingArtifact}> {
  const source=await drawingSource(options,context,body.request,body.request);
  if(!source.file||!source.seal)return drawingError();
  let closed=false;
  const onWorkerClosed=async()=>{if(closed)return;await onNativeClosed?.();closed=true;};
  const native={sourceSha256:source.file.sha256,sizeBytes:source.file.sizeBytes,authorize,onWorkerClosed,loadContent:async(inner?:AbortSignal)=>{await authorize();return source.loadContent(inner??signal);}};
  const store=drawingBlobPort(blobStore,authorize,signal);
  if(body.request.action==="index") {
    const result=await engine.buildIndex(native,{pageNumber:body.request.pageNumber,blobStore:store,revalidateSource:authorize},signal);
    if(onNativeClosed&&!closed)return drawingError("Native drawing index did not confirm actual worker close.",409);
    await authorize();const summary=result.manifest.summary;
    return {artifact:result.payload,metadata:{quantityEligible:false,pageNumber:body.request.pageNumber,coordinateFrame:result.manifest.coordinateFrame,
      index:{recordCount:summary.recordCount,textCount:summary.textCount,pathCount:summary.pathCount,complete:summary.complete,geometryComplete:summary.geometryComplete,textComplete:summary.textComplete,clippingComplete:summary.clippingComplete}}};
  }
  const result=body.request.action==="page"?await engine.page(native,{pageNumber:body.request.pageNumber,rotation:body.request.rotation},signal)
    :await engine.region(native,{...body.request.region!,pageNumber:body.request.pageNumber,rotation:body.request.rotation},signal);
  if(onNativeClosed&&!closed)return drawingError("Native drawing render did not confirm actual worker close.",409);
  await authorize();const png=verifiedPng(result.image),metadata=publicDrawingMetadata(result.metadata);
  metadata.pixelWidth=png.width;metadata.pixelHeight=png.height;
  if(body.request.action==="region")metadata.coordinateFrame=body.request.region!.expectedFrame;
  const artifact=await store.write({collection:"drawing-document-artifacts",content:result.image,fileName:`${body.request.action}.png`,mediaType:"image/png",
    metadata:{sourceSha256:body.source.sourceSha256,pageNumber:body.request.pageNumber,engineRevision:body.source.engineRevision}});
  return {metadata,artifact:{...artifact,mediaType:"image/png"}};
}
