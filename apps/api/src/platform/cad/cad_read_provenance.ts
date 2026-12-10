import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {bindPlatformLiveOutputProvenance,readPlatformLiveOutputProvenance,isCurrentPlatformLiveOutputInvocation,hasCurrentPlatformLiveOutputInvocation} from "../operations/platform_operation_live_output.js";
import {readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import type {CadReadRequest,CadReadResponse,PlatformCadService} from "./cad_contract.js";
import {cadDigest,cadSourceAuthority,CadError,type CadSourceServices} from "./cad_source.js";
const brand=Symbol("cad.liveReadProof");
const changed=():never=>{throw new CadError("cad_changed","Live CAD evidence, original credential or current source authority changed.",409);};
const scope=(context:PlatformOperationContext)=>cadDigest({actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,
 projectId:context.access.projectId,resourceId:context.access.resourceId,resourceType:context.access.resourceType,mode:context.access.mode,
 principal:context.access.principal,operation:context.operation,surface:context.surface});
async function credential(context:PlatformOperationContext):Promise<string|undefined>{
 context.signal?.throwIfAborted();const original=readPlatformModelAccessContext(context.access);
 if(!original?.resolveCredentialIdentity)return undefined;
 const identity=await original.resolveCredentialIdentity();context.signal?.throwIfAborted();
 if(!identity||typeof identity.id!=="string"||!identity.id||identity.id.length>512||!["session","mcp_oauth"].includes(identity.kind)
  ||identity.kind==="session"&&context.access.principal?.source!=="verified_session"||identity.kind==="mcp_oauth"&&context.access.principal?.source!=="mcp_oauth"
  ||identity.expiresAt!==undefined&&(!Number.isFinite(Date.parse(identity.expiresAt))||Date.parse(identity.expiresAt)<=Date.now()))return changed();
 return cadDigest({kind:identity.kind,id:identity.id,actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId});
}
interface Start {request:string;scope:string;credential:string}
interface Proof extends Start {[brand]:true;owner:PlatformCadService["read"];services:CadSourceServices;fingerprint:string;source:string;output:string;access:PlatformOperationContext["access"];lease:Awaited<ReturnType<typeof cadSourceAuthority>>}
export async function beginCadLiveRead(context:PlatformOperationContext,request:CadReadRequest):Promise<Start|undefined>{
 if(!["verified_session","mcp_oauth"].includes(context.access.principal?.source??"")||!hasCurrentPlatformLiveOutputInvocation())return undefined;
 if(request.action==="files"&&context.operation?.apiName!=="platform.cad.files.list.v1")return undefined;
 const start={request:cadDigest(request),scope:scope(context)},identity=await credential(context);return identity?{...start,credential:identity}:undefined;
}
export function sealCadLiveRead(owner:PlatformCadService["read"],services:CadSourceServices,start:Start|undefined,context:PlatformOperationContext,request:CadReadRequest,
 source:Awaited<ReturnType<typeof cadSourceAuthority>>,output:CadReadResponse):CadReadResponse{
 if(start){if(start.request!==cadDigest(request)||start.scope!==scope(context))return changed();
  const proof:Proof={...start,[brand]:true,owner,services,access:context.access,lease:source,fingerprint:source.fingerprint,
   source:cadDigest({pin:source.pin,catalog:source.snapshot.catalogSha256,units:source.units.identity,engine:source.engine}),output:cadDigest(output)};
  bindPlatformLiveOutputProvenance(output,proof);
 }return output;
}
/** A proof certifies computation bytes only. Every invocation reopens all current/original authority. */
export async function authorizeCadLiveRead(owner:PlatformCadService["read"],request:CadReadRequest,output:Readonly<Record<string,unknown>>,context:PlatformOperationContext):Promise<boolean>{
 const candidate=readPlatformLiveOutputProvenance(output);if(!candidate||!(brand in candidate))return false;
 const proof=candidate as Proof;
 const assertBound=()=>{context.signal?.throwIfAborted();if(proof.owner!==owner||proof.request!==cadDigest(request)||proof.scope!==scope(context)||proof.output!==cadDigest(output))return changed();};
 assertBound();if(!isCurrentPlatformLiveOutputInvocation(output))return false;
 if(await credential(context)!==proof.credential)return changed();
 // Exact access identity retains the same immutable sealed model binding.
 // Registry snapshots and independently rebound callers retain full lease construction.
 const source=proof.access===context.access?proof.lease:await cadSourceAuthority(proof.services,context,request,request.action==="files"?undefined:request);
 if(source.fingerprint!==proof.fingerprint||cadDigest({pin:source.pin,catalog:source.snapshot.catalogSha256,units:source.units.identity,engine:source.engine})!==proof.source)return changed();
 if(await credential(context)!==proof.credential)return changed();
 await source.assertCurrent();assertBound();return true;
}
