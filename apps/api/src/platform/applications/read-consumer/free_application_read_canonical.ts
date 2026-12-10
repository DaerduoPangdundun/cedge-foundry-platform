import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {platformOperationAuthorityDigest} from "../../operations/platform_operation_project_authority.js";
import {capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority,readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
export const hashApplicationRead=platformOperationAuthorityDigest;
const fail=():never=>{throw Object.assign(new Error("Original application read authority changed."),{status:403});};
export function applicationSourceAccess(access:PlatformObjectSetAccessRequest,target:{resourceId:string;resourceType:string}){const result={...access,resourceId:target.resourceId,resourceType:target.resourceType,mode:"read" as const};copyPlatformModelAccessContext(access,result);return result;}
export async function readApplicationCanonical(input:PlatformObjectSetAccessRequest){
 const model=readPlatformModelAccessContext(input);if(!model||model.authorizeModel||platformModelAccessHasAdditionalAuthority(input)||input.principal?.source!=="verified_session"||input.principal.id!==model.actorId)return fail();
 const original=await capturePlatformModelAuthorityCredential(input);if(!original||original.reference.kind!=="session")return fail();
 const current=await model.resolvePrincipal(model.actorId,model);if(!current)return fail();
 const principal=intersectPlatformPrincipal(intersectPlatformPrincipal(current,model.principal),input.principal),reference=hashApplicationRead(original.reference),floor=hashApplicationRead(principal);
 const access={...input,principal};copyPlatformModelAccessContext(input,access);
 async function revalidate(){
  const captured=await capturePlatformModelAuthorityCredential(input),fresh=await model!.resolvePrincipal(model!.actorId,model!);
  if(!captured||!fresh||captured.expiresAt&&Date.parse(captured.expiresAt)<=Date.now()||hashApplicationRead(captured.reference)!==reference||hashApplicationRead(intersectPlatformPrincipal(intersectPlatformPrincipal(fresh,model!.principal),input.principal!))!==floor)return fail();
 }
 await revalidate();return {access,reference,floor,expiresAt:original.expiresAt,revalidate};
}
