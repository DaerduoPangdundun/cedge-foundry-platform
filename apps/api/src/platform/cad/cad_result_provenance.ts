import type {PlatformOperationContext} from '../operations/platform_operation_registry.js';
import {bindPlatformLiveOutputProvenance,readPlatformLiveOutputProvenance,isCurrentPlatformLiveOutputInvocation,hasCurrentPlatformLiveOutputInvocation} from '../operations/platform_operation_live_output.js';
import {cadDigest,CadError} from './cad_source.js';
const brand=Symbol('cad.complete-result.verified-window');
const changed=():never=>{throw new CadError('cad_changed','The verified result window or its current authority changed.',409);};
type Request={jobId:string;offset?:number;length?:number};
const requestKey=(r:Request)=>cadDigest({jobId:r.jobId,offset:r.offset??0,length:r.length??192*1024});
const scope=(c:PlatformOperationContext)=>cadDigest({actor:c.actor,organizationId:c.organizationId,spaceId:c.spaceId,operation:c.operation,surface:c.surface,
  projectId:c.access.projectId,resourceId:c.access.resourceId,resourceType:c.access.resourceType,principal:c.access.principal,mode:c.access.mode});
type Proof={[brand]:true;owner:object;request:string;scope:string;output:string;revalidate:(context:PlatformOperationContext)=>Promise<void>};
/** Private owner seam: invoke only after actual complete artifact EOF/SHA and closing authority/revision checks. */
export function sealVerifiedResultWindow<T extends object>(owner:object,output:T,request:Request,context:PlatformOperationContext,revalidate:Proof['revalidate']):T{
  if(hasCurrentPlatformLiveOutputInvocation())bindPlatformLiveOutputProvenance(output,{[brand]:true,owner,request:requestKey(request),scope:scope(context),output:cadDigest(output),revalidate} satisfies Proof);
  return output;
}
/** False means original full-read fallback is required, never a weak stat/hash cache hit. */
export async function authorizeVerifiedResultWindow(owner:object,input:Readonly<Record<string,unknown>>,output:Readonly<Record<string,unknown>>,context:PlatformOperationContext):Promise<boolean>{
  const raw=readPlatformLiveOutputProvenance(output);if(!raw||!(brand in raw))return false;
  const proof=raw as Proof;
  const check=()=>{context.signal?.throwIfAborted();if(proof.owner!==owner||proof.scope!==scope(context)||proof.request!==requestKey({jobId:String(input.jobId),offset:input.offset as number|undefined,length:input.length as number|undefined})||proof.output!==cadDigest(output))return changed();};
  check();if(!isCurrentPlatformLiveOutputInvocation(output))return false;
  const job=output.job as {source:Record<string,unknown>&{engine:{revision:string}}},source=job.source;
  for(const [key,value] of Object.entries({fileId:source.fileId,sourceSha256:source.sourceSha256,expectedCatalogSha256:source.catalogSha256,expectedUnitPolicySha256:source.unitPolicySha256,expectedEngineRevision:source.engine.revision}))if(input[key]!==undefined&&input[key]!==value)return changed();
  await proof.revalidate(context);check();return true;
}
