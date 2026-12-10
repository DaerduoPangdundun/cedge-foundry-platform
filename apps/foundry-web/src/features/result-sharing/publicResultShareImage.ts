import type {PublicResultShareRoute} from "./publicResultShareModel";

export const PUBLIC_RESULT_SHARE_IMAGE_BYTES=6*1024*1024;
export function publicResultShareImagePath(route:PublicResultShareRoute):string{
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(route.shareId))throw new Error("Shared page background is unavailable.");
  return `/api/public/result-shares/${route.shareId}/image`;
}
/** This controlled reader never fetches source URLs or sends browser login cookies. */
export async function readPublicResultShareImage(route:PublicResultShareRoute,password?:string,signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<Response>{
  const response=await fetcher(publicResultShareImagePath(route),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:route.token,...(password?{password}:{})}),
    credentials:"omit",cache:"no-store",mode:"same-origin",redirect:"error",referrerPolicy:"no-referrer",signal});
  const size=Number(response.headers.get("content-length"));
  if(!response.ok||response.headers.get("content-type")?.toLowerCase()!=="image/png"||!Number.isSafeInteger(size)||size<33||size>PUBLIC_RESULT_SHARE_IMAGE_BYTES){
    try{await response.body?.cancel();}catch{/* An aborted body already releases its transport. */}
    throw new Error("Shared page background is unavailable.");
  }
  return response;
}
