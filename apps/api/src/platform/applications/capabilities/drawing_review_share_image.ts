import {createHash} from "node:crypto";
import type {ToolResultRecord} from "#shared";
import type {CadReviewCoordinateFrame,CadReviewDocument} from "#shared/applications";
import {HttpRouteError} from "../../../http/route_helpers.js";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";
import {APPLICATION_RESULT_SHARE_IMAGE_LIMITS,type ApplicationResultShareImage} from "../sharing/application_result_share_image.js";
import {freeApplicationDocumentPageFrame} from "./cad_review_history.js";

export interface DrawingReviewShareImageMetadata {payloadSha256:string;sizeBytes:number;mediaType:"image/png";width:number;height:number;pixelWidth:number;pixelHeight:number}
export interface DrawingReviewShareImageReference extends DrawingReviewShareImageMetadata {resultId:string;artifactIndex:number;sourceSha256:string;coordinateFrame:CadReviewCoordinateFrame}
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const unavailable=()=>new HttpRouteError("A sealed PDF page background is unavailable for this review.",409);
const validPixels=(width:unknown,height:unknown):boolean=>Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&Number(width)>0&&Number(height)>0
  &&Number(width)<=APPLICATION_RESULT_SHARE_IMAGE_LIMITS.maxDimension&&Number(height)<=APPLICATION_RESULT_SHARE_IMAGE_LIMITS.maxDimension&&Number(width)*Number(height)<=APPLICATION_RESULT_SHARE_IMAGE_LIMITS.maxPixels;

/** Called only after the adapter has validated the saved primary result and current owner/source authority. */
export function drawingReviewShareImageReference(primary:ToolResultRecord,document:CadReviewDocument):DrawingReviewShareImageReference{
  if(primary.tool.name!=="agent.inspect_drawing_document"||!document.coordinateFrame)throw unavailable();
  const frame=freeApplicationDocumentPageFrame(primary),result=object(primary.result),source=object(result.source);
  if(source.sourceSha256!==document.sourceSha256||canonicalApplicationJson(frame)!==canonicalApplicationJson(document.coordinateFrame))throw unavailable();
  const artifacts=Array.isArray(result.artifacts)?result.artifacts:[],matches=artifacts.flatMap((value,index)=>object(value).kind==="drawing_document_page"?[{artifact:object(value),index}]:[]);
  if(matches.length!==1)throw unavailable();const {artifact,index}=matches[0]!,payload=object(artifact.payload);
  if(payload.kind!=="tool_result_artifact"||payload.mediaType!=="image/png"||typeof payload.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(payload.sha256)
    ||typeof payload.blobRef!=="string"||!payload.blobRef.endsWith(payload.sha256)||!Number.isSafeInteger(payload.sizeBytes)||Number(payload.sizeBytes)<33
    ||Number(payload.sizeBytes)>APPLICATION_RESULT_SHARE_IMAGE_LIMITS.perImageBytes||!validPixels(artifact.pixelWidth,artifact.pixelHeight))throw unavailable();
  return {resultId:primary.resultId,artifactIndex:index,sourceSha256:document.sourceSha256,coordinateFrame:frame,payloadSha256:payload.sha256,
    sizeBytes:Number(payload.sizeBytes),mediaType:"image/png",width:frame.width,height:frame.height,pixelWidth:Number(artifact.pixelWidth),pixelHeight:Number(artifact.pixelHeight)};
}

/** Public metadata has no artifact locator, original URL or source file identity. */
export function drawingReviewShareImageMetadata(reference:DrawingReviewShareImageReference):DrawingReviewShareImageMetadata{
  const {payloadSha256,sizeBytes,mediaType,width,height,pixelWidth,pixelHeight}=reference;return {payloadSha256,sizeBytes,mediaType,width,height,pixelWidth,pixelHeight};
}

/** The artifact service supplies bytes; independently enforce the pinned PNG seal before any anonymous response. */
export function validateDrawingReviewShareImageBytes(reference:DrawingReviewShareImageReference,value:{content:Buffer;mediaType:string;sha256:string;sizeBytes:number}|null):ApplicationResultShareImage{
  if(!value||!Buffer.isBuffer(value.content)||value.mediaType!=="image/png"||value.sha256!==reference.payloadSha256||value.sizeBytes!==reference.sizeBytes
    ||value.content.byteLength!==reference.sizeBytes||value.content.byteLength<33||value.content.byteLength>APPLICATION_RESULT_SHARE_IMAGE_LIMITS.perImageBytes)throw unavailable();
  const bytes=value.content;
  if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(8)!==13||bytes.toString("ascii",12,16)!=="IHDR"
    ||!validPixels(bytes.readUInt32BE(16),bytes.readUInt32BE(20))||bytes.readUInt32BE(16)!==reference.pixelWidth||bytes.readUInt32BE(20)!==reference.pixelHeight
    ||createHash("sha256").update(bytes).digest("hex")!==reference.payloadSha256)throw unavailable();
  return {content:bytes,mediaType:"image/png",sha256:reference.payloadSha256,sizeBytes:reference.sizeBytes};
}
