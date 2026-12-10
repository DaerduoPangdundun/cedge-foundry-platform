import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority} from "../../operations/platform_operation_project_authority.js";
import {readPlatformModelAccessContext,copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {cadSourceAuthority,cadDigest,type CadSourceServices} from "../cad_source.js";
import type {CadReadPins} from "../cad_contract.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {cadTimingSpan} from "../cad_timing.js";

export interface CadModelingRuntime {nativeRuntimeSha256:string;nativeCompilerSha256:string;backend:{name:"occt";version:"8.0.1"}}
export interface CadModelingRuntimeStatus {status:number;body:Record<string,unknown>}
export interface CadModelingAuthorityServices extends CadSourceServices {runtime(signal?:AbortSignal):Promise<CadModelingRuntimeStatus>}
const fail=(message:string,status=403):never=>{throw new PlatformOperationError("cad_modeling_authority_unavailable",message,status);};
export async function readModelingRuntime(services:CadModelingAuthorityServices,signal?:AbortSignal):Promise<CadModelingRuntime>{
  const {body,status}=await cadTimingSpan("modeling.runtime",()=>services.runtime(signal)),backend=body.backend as Record<string,unknown>|undefined;
  if(status!==200||body.ready!==true||body.ok!==true||backend?.name!=="occt"||backend.version!=="8.0.1"
    ||![body.nativeRuntimeSha256,body.nativeCompilerSha256].every(value=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value)))
    return fail("The verified OCCT modeling runtime is unavailable.",503);
  return {nativeRuntimeSha256:body.nativeRuntimeSha256 as string,nativeCompilerSha256:body.nativeCompilerSha256 as string,backend:{name:"occt",version:"8.0.1"}};
}
export async function modelingCredentialIdentity(context:PlatformOperationContext){
  const original=readPlatformModelAccessContext(context.access);
  if(!original?.resolveCredentialIdentity)return fail("The original modeling credential identity is unavailable.",503);
  // This server-only port refreshes the original credential and its delegated
  // operation fence itself. Calling resolvePrincipal first repeats that entire
  // OAuth -> SDK grant -> domain authority chain.
  const identity=await cadTimingSpan("credential.identity",()=>original.resolveCredentialIdentity!());
  if(!identity||!["session","mcp_oauth"].includes(identity.kind)||typeof identity.id!=="string"||!identity.id||identity.id.length>512
    ||identity.kind==="session"&&context.access.principal?.source!=="verified_session"
    ||identity.kind==="mcp_oauth"&&context.access.principal?.source!=="mcp_oauth"
    ||identity.expiresAt!==undefined&&(!Number.isFinite(Date.parse(identity.expiresAt))||Date.parse(identity.expiresAt)<=Date.now()))
    return fail("The original modeling credential identity is unavailable.");
  return {digest:cadDigest({kind:identity.kind,id:identity.id,actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId}),expiresAt:identity.expiresAt};
}
type ModelingAuthorityOptions={write:boolean;source:boolean};
async function modelingProjectAuthority(services:CadModelingAuthorityServices,context:PlatformOperationContext,options:ModelingAuthorityOptions,checkSignal=true){
  const original=readPlatformModelAccessContext(context.access);
  if(!original||original.actorId!==context.actor||original.organizationId!==context.organizationId||original.spaceId!==context.spaceId)
    return fail("Modeling requires the original verified platform credential.");
  if(!options.source&&(context.access.resourceId||context.access.resourceType))return fail("Parameter modeling requires the exact project-only scope.");
  const allowed=options.write?["verified_session","mcp_oauth"] as const:["verified_session","api_key","mcp_oauth"] as const;
  if(checkSignal)context.signal?.throwIfAborted();const current=await cadTimingSpan("credential.principal",()=>original.resolvePrincipal(context.actor,context));if(!current||!context.access.principal)return fail("The modeling credential is unavailable.");
  const principal=intersectPlatformPrincipal(current,context.access.principal);
  const access={...context.access,principal};copyPlatformModelAccessContext(context.access,access);
  const currentContext={...context,access,...(!checkSignal?{signal:undefined}:{})};
  const project=await cadTimingSpan("modeling.projectAcl",()=>resolvePlatformOperationProjectAuthority(services,currentContext,{mode:options.write?"write":"read",requireResource:options.source,
    requireActiveResource:true,...(options.source?{resourceTypes:["upload-files"]}:{}),allowedPrincipalSources:allowed}));
  if(checkSignal)context.signal?.throwIfAborted();
  return {project,context:currentContext};
}
/** Target admission checks its actual ACL; the subsequent SDK resolver owns
 * native runtime/source pins. Do not run that expensive resolver twice. */
export async function authorizeModelingTarget(services:CadModelingAuthorityServices,context:PlatformOperationContext,options:ModelingAuthorityOptions){
  await modelingProjectAuthority(services,context,options);
}
export async function modelingAuthority(services:CadModelingAuthorityServices,context:PlatformOperationContext,options:ModelingAuthorityOptions,
  pins:CadReadPins&{expectedModelingRuntimeSha256?:string}={},runtime?:CadModelingRuntime){
  const resolve=async(checkSignal=true)=>{
    if(options.source){
      // The source resolver owns both project/file ACL fences around its IO.
      // Require write authority there instead of resolving it once more before
      // entering an otherwise read-only source resolver.
      const currentContext=checkSignal?context:{...context,signal:undefined};
      const source=await cadSourceAuthority(services,currentContext,pins,undefined,{mode:options.write?"write":"read",
        allowedPrincipalSources:options.write?["verified_session","mcp_oauth"]:["verified_session","api_key","mcp_oauth"]});
      return {project:source.authority,source,fingerprint:cadDigest({project:source.authority.fingerprint,source:source.fingerprint})};
    }
    const {project}=await modelingProjectAuthority(services,context,options,checkSignal);
    return {project,source:undefined,fingerprint:cadDigest({project:project.fingerprint})};
  };
  const initial=await cadTimingSpan("modeling.authority",()=>resolve()),modelingRuntime=runtime;
  if(pins.expectedModelingRuntimeSha256!==undefined&&(!modelingRuntime||pins.expectedModelingRuntimeSha256!==modelingRuntime.nativeRuntimeSha256))
    return fail("The selected modeling runtime changed; refresh its exact authority.",409);
  const assertCurrent=async()=>{const fresh=await cadTimingSpan("modeling.authority",()=>resolve());if(fresh.fingerprint!==initial.fingerprint)return fail("Modeling source or current authority changed.",409);context.signal?.throwIfAborted();};
  const assertOriginal=async()=>{const fresh=await cadTimingSpan("modeling.authority",()=>resolve(false));if(fresh.fingerprint!==initial.fingerprint)return fail("Original modeling source or authority changed.",409);};
  return {...initial,runtime:modelingRuntime,assertCurrent,assertOriginal};
}
