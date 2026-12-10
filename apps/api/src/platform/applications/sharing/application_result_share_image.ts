import {HttpRouteError} from "../../../http/route_helpers.js";

export const APPLICATION_RESULT_SHARE_IMAGE_LIMITS={perImageBytes:6*1024*1024,concurrent:2,reservedBytes:12*1024*1024,maxDimension:8192,maxPixels:24_000_000} as const;
export interface ApplicationResultShareImage {content:Buffer;mediaType:"image/png";sha256:string;sizeBytes:number}
export interface ApplicationResultShareImageReservation {ioFinished():void;responseFinished():void}

/** Keep a reservation through both artifact IO and HTTP completion, including early disconnects. */
export function createApplicationResultShareImageGate(limits:{concurrent?:number;reservedBytes?:number}={}){
  const maxConcurrent=limits.concurrent??APPLICATION_RESULT_SHARE_IMAGE_LIMITS.concurrent,maxBytes=limits.reservedBytes??APPLICATION_RESULT_SHARE_IMAGE_LIMITS.reservedBytes;
  if(!Number.isSafeInteger(maxConcurrent)||maxConcurrent<1||maxConcurrent>APPLICATION_RESULT_SHARE_IMAGE_LIMITS.concurrent
    ||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>APPLICATION_RESULT_SHARE_IMAGE_LIMITS.reservedBytes)throw new Error("Invalid result share image limits.");
  let running=0,reserved=0;
  return function reserve(bytes:number=APPLICATION_RESULT_SHARE_IMAGE_LIMITS.perImageBytes):ApplicationResultShareImageReservation{
    if(!Number.isSafeInteger(bytes)||bytes<1||bytes>APPLICATION_RESULT_SHARE_IMAGE_LIMITS.perImageBytes)throw new HttpRouteError("Invalid result share image size.",422);
    if(running>=maxConcurrent||reserved+bytes>maxBytes)throw new HttpRouteError("Result share image service is busy. Try again shortly.",429);
    running++;reserved+=bytes;
    let ioDone=false,responseDone=false,released=false;
    function release(){if(!released&&ioDone&&responseDone){released=true;running--;reserved-=bytes;}}
    return {ioFinished(){ioDone=true;release();},responseFinished(){responseDone=true;release();}};
  };
}
