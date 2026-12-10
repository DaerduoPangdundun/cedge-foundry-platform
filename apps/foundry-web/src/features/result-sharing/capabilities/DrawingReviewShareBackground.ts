import type {CadReviewCoordinateFrame} from "#shared/applications";
import {PUBLIC_RESULT_SHARE_IMAGE_BYTES} from "../publicResultShareImage";

export type DrawingReviewShareBackground={payloadSha256:string;sizeBytes:number;mediaType:"image/png";width:number;height:number;pixelWidth:number;pixelHeight:number};
/** Only the sealed page's public metadata is accepted; artifact/source URLs are never read from a public payload. */
export function drawingReviewShareBackground(payload:Record<string,unknown>,frame?:CadReviewCoordinateFrame):DrawingReviewShareBackground|null{
  if(payload.backgroundIncluded===false&&payload.background===undefined)return null;
  const value=payload.background;
  if(payload.backgroundIncluded!==true||!frame||!value||typeof value!=="object"||Array.isArray(value))throw new Error("Invalid shared page background.");
  const image=value as Record<string,unknown>;
  if(Object.keys(image).some(key=>!["payloadSha256","sizeBytes","mediaType","width","height","pixelWidth","pixelHeight"].includes(key))
    ||typeof image.payloadSha256!=="string"||!/^[a-f0-9]{64}$/u.test(image.payloadSha256)||image.mediaType!=="image/png"
    ||!Number.isSafeInteger(image.sizeBytes)||Number(image.sizeBytes)<33||Number(image.sizeBytes)>PUBLIC_RESULT_SHARE_IMAGE_BYTES
    ||image.width!==frame.width||image.height!==frame.height||!Number.isSafeInteger(image.pixelWidth)||!Number.isSafeInteger(image.pixelHeight)
    ||Number(image.pixelWidth)<1||Number(image.pixelHeight)<1||Number(image.pixelWidth)>8192||Number(image.pixelHeight)>8192||Number(image.pixelWidth)*Number(image.pixelHeight)>24_000_000)
    throw new Error("Invalid shared page background.");
  return {payloadSha256:image.payloadSha256,sizeBytes:Number(image.sizeBytes),mediaType:"image/png",width:frame.width,height:frame.height,pixelWidth:Number(image.pixelWidth),pixelHeight:Number(image.pixelHeight)};
}
