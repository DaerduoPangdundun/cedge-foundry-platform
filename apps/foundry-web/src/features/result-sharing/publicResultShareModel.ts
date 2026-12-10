export type PublicResultShareRoute={shareId:string;token:string};
export type PublicResultShareEnvelope={share:{shareId:string;title:string;createdAt:string;expiresAt:string;passwordProtected:boolean};view:{kind:string;payload:Record<string,unknown>}};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
export function isPublicResultShareRoute(href:string):boolean {try{const url=new URL(href,"http://localhost");return url.pathname.replace(/\/+$/u,"")==="/foundry"&&url.searchParams.has("resultShare");}catch{return false;}}
export function publicResultShareRoute(href:string):PublicResultShareRoute|null {
  try{const url=new URL(href,"http://localhost"),shareId=url.searchParams.get("resultShare"),token=new URLSearchParams(url.hash.slice(1)).get("token");
    // Capability secrets are accepted only in the fragment. Query-string credentials are never used.
    if(!isPublicResultShareRoute(href)||url.searchParams.has("token")||!shareId||!uuid.test(shareId)||!token||token.length>2_048||!/^frs1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u.test(token))return null;
    return {shareId,token};
  }catch{return null;}
}
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
export async function openPublicResultShare(route:PublicResultShareRoute,password?:string,signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<{kind:"password"}|{kind:"view";envelope:PublicResultShareEnvelope}>{
  const response=await fetcher(`/api/public/result-shares/${encodeURIComponent(route.shareId)}/open`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:route.token,...(password?{password}:{})}),
    credentials:"omit",cache:"no-store",mode:"same-origin",redirect:"error",referrerPolicy:"no-referrer",signal});
  if(Number(response.headers.get("Content-Length"))>132*1_024)throw new Error("Shared result exceeds its display limit.");
  const reader=response.body?.getReader();if(!reader)throw new Error("Shared result is unavailable.");
  const parts:Uint8Array[]=[];let size=0;try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>132*1_024)throw new Error("Shared result exceeds its display limit.");parts.push(part.value);}}catch(error){await reader.cancel();throw error;}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
  const body=object(JSON.parse(new TextDecoder().decode(bytes)));
  if(response.status===401&&body.kind==="result_share_password"&&body.passwordRequired===true)return {kind:"password"};
  const share=object(body.share),view=object(body.view);
  if(!response.ok||body.ok!==true||body.kind!=="application_result_share"||share.shareId!==route.shareId||typeof share.title!=="string"||share.title.length>120
    ||typeof share.createdAt!=="string"||!Number.isFinite(Date.parse(share.createdAt))||typeof share.expiresAt!=="string"||!Number.isFinite(Date.parse(share.expiresAt))||typeof share.passwordProtected!=="boolean"
    ||typeof view.kind!=="string"||! /^[a-z][a-z0-9-]{0,79}$/u.test(view.kind)||!view.payload||typeof view.payload!=="object"||Array.isArray(view.payload))throw new Error("Shared result is unavailable.");
  return {kind:"view",envelope:{share:share as PublicResultShareEnvelope["share"],view:view as PublicResultShareEnvelope["view"]}};
}
