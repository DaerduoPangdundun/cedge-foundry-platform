import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import type {ResolvedPlatformTenantScope} from "../../tenancy/platform_tenant_scope.js";
import {configurePlatformAuthSessionSecret} from "../../identity/sessions/platform_auth_session_model.js";

const PURPOSE="foundry-application-result-share-v1";
export type ApplicationResultShareLocator=ResolvedPlatformTenantScope&{namespace:string;shareId:string};
const secret=()=>configurePlatformAuthSessionSecret();
const signature=(payload:string,key:string)=>createHmac("sha256",key).update(`${PURPOSE}\0${payload}`).digest("base64url");
const equal=(a:string,b:string)=>{const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb);};
export const applicationResultShareTokenHash=(token:string)=>createHash("sha256").update(`${PURPOSE}\0${token}`).digest("hex");

/** The signed locator establishes the tenant before lookup. The random secret is returned only at creation. */
export function createApplicationResultShareToken(locator:ApplicationResultShareLocator,key=secret()):string {
  const payload=Buffer.from(JSON.stringify([locator.organizationId,locator.spaceId,locator.namespace,locator.shareId,randomBytes(32).toString("base64url")])).toString("base64url");
  return `frs1.${payload}.${signature(payload,key)}`;
}
export function verifyApplicationResultShareToken(token:string,shareId:string,key=secret()):ApplicationResultShareLocator|null {
  if(token.length>2_048||!/^frs1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u.test(token))return null;
  const [,payload,sig]=token.split(".");if(!payload||!sig||!equal(sig,signature(payload,key)))return null;
  try {const decoded:unknown=JSON.parse(Buffer.from(payload,"base64url").toString("utf8"));
    if(!Array.isArray(decoded)||decoded.length!==5||decoded.slice(0,4).some(value=>typeof value!=="string"||!value||value.length>200||value.trim()!==value)
      ||decoded[3]!==shareId||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(shareId)||typeof decoded[4]!=="string"||!/^[A-Za-z0-9_-]{43}$/u.test(decoded[4]))return null;
    return {organizationId:decoded[0] as string,spaceId:decoded[1] as string,namespace:decoded[2] as string,shareId};
  }catch{return null;}
}
export function applicationResultShareTokenMatches(token:string,hash:string):boolean{return equal(applicationResultShareTokenHash(token),hash);}

/** Fail fast instead of queuing unbounded scrypt memory work from anonymous visitors. */
export function createApplicationResultShareSecretGate(maxConcurrent=2){
  let running=0;
  return async function bounded<T>(operation:()=>Promise<T>):Promise<T>{
    if(running>=maxConcurrent){const error=new Error("Result share password verification is busy. Try again shortly.");Object.assign(error,{status:429});throw error;}
    running++;try{return await operation();}finally{running--;}
  };
}
