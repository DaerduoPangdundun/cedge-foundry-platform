import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {ModelAuthorityCredentialSnapshot} from "../../identity/credentials/platform_model_authority_credential.js";
import {bindPlatformModelAccessContext,readPlatformModelAccessContext,capturePlatformModelAuthorityCredential,platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
export interface NativeLogicApplicationOrigin {organizationId:string;spaceId:string;projectId:string;applicationResourceId:string;applicationVersion:number;artifactSha256:string;alias:string;bindingSha256:string;planSha256:string;inputsSha256:string}
const ORIGIN=Symbol("logic.native.application.origin"),origins=new WeakMap<object,Readonly<NativeLogicApplicationOrigin>>();
const denied=():never=>{throw Object.assign(new Error("Native application calculation origin is unavailable"),{status:403});};
/** Nonserializable brand and live App fence follow the original private
 * credential capture callback through registry access snapshots. */
export function bindNativeLogicApplicationOrigin(access:PlatformObjectSetAccessRequest,origin:NativeLogicApplicationOrigin,revalidate:()=>Promise<void>){
 const original=readPlatformModelAccessContext(access);if(!original||original.authorizeModel||platformModelAccessHasAdditionalAuthority(access))return denied();
 const token=Object.freeze({});origins.set(token,Object.freeze(structuredClone(origin)));
 return bindPlatformModelAccessContext(structuredClone(access),{...original,resolvePrincipal:async(...args)=>{const principal=await original.resolvePrincipal(...args);if(!principal)return principal;await revalidate();return principal;}},async()=>{
  const credential=await capturePlatformModelAuthorityCredential(access);if(!credential)return denied();await revalidate();Object.defineProperty(credential,ORIGIN,{value:token,enumerable:true});return credential;
 });
}
export function nativeLogicApplicationOrigin(credential:ModelAuthorityCredentialSnapshot):Readonly<NativeLogicApplicationOrigin>|undefined {
 const token=(credential as ModelAuthorityCredentialSnapshot&{[ORIGIN]?:object})[ORIGIN];return token&&origins.get(token);
}
export async function requireNativeLogicApplicationOrigin(access:PlatformObjectSetAccessRequest){const credential=await capturePlatformModelAuthorityCredential(access),origin=credential&&nativeLogicApplicationOrigin(credential);if(!origin||origin.organizationId!==access.organizationId||origin.spaceId!==access.spaceId||origin.projectId!==access.projectId)return denied();return origin;}
