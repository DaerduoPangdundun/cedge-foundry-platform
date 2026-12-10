import {isSupportedCadReleaseIdentity} from "./platform_cad_release_version.js";
import {createBoundedHttpResponseReader} from "#shared/http-response";
import {cadConnectorSettings} from "./platform_cad_connection.js";
import {createCadRuntimeProbe} from "./platform_cad_runtime_probe.js";
import {cadTimingSpan} from "../cad_timing.js";
const reader=createBoundedHttpResponseReader();
const identityProbe=createCadRuntimeProbe<{provider:string;revision:string}>();
const sha=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
export class CadEngineIdentityError extends Error {
  readonly status=503;
  constructor(options?:ErrorOptions){super("The native CAD provider requires a verified, ready pinned release.",options);this.name='CadEngineIdentityError';}
}
/** Identity is supplied by the actual provider's loaded-file and native executable probe, never a client version label. */
export async function readCadEngineIdentity(signal?:AbortSignal) {
  return readCadEngineIdentityForConnection(cadConnectorSettings(),signal);
}
/** Internal selected-provider gate: the checked connection must also be used for dispatch. */
export async function readCadEngineIdentityForConnection(connection:{endpoint:string;headers:Record<string,string>},signal?:AbortSignal,fetchImpl?:typeof fetch) {
  return cadTimingSpan("transport.identity.logical",async()=>{
  signal?.throwIfAborted(); const {endpoint,headers}=connection;
  const read=async(requestSignal:AbortSignal)=>cadTimingSpan("transport.identity.http",async()=>{
  const response=await (fetchImpl??fetch)(new URL("health",endpoint.replace(/\/+$/u,"")+"/"),{headers,redirect:"error",signal:requestSignal});
  const body=record(await reader.json(response,1024*1024,"CAD provider identity",{signal:requestSignal})),probe=record(body?.probe),identity=record(probe?.releaseIdentity);
  if(!response.ok||body?.ok!==true||body.kind!=="connector_service_health"||body.connectorId!=="platform.cad-takeoff-open-source"
    ||body.sourceTypeId!=="cad-drawing-open-source"||body.status!=="ready"||probe?.ok!==true||identity?.required!==true||identity.verified!==true
    ||identity.state!=="verified_pinned_release"||![identity.buildId,identity.manifestSha256,identity.kernelSha256,identity.packageJsonSha256].every(sha)
    ||typeof identity.nodeVersion!=="string"||!identity.nodeVersion.trim())throw new CadEngineIdentityError();
  if(!isSupportedCadReleaseIdentity(identity))throw new CadEngineIdentityError();
  return {provider:"cad-native-release",revision:identity.buildId as string};
  });
  try{
    if(fetchImpl){const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(20_000)]):AbortSignal.timeout(20_000);
      const value=await read(requestSignal);signal?.throwIfAborted();return value;}
    return await identityProbe(JSON.stringify([endpoint,headers]),read,signal);
  }catch(error){
    // Preserve the caller's exact abort reason; a provider deadline or socket
    // failure is a distinct, bounded availability error, never an ACL decision.
    if(signal?.aborted)throw signal.reason;
    if(error instanceof CadEngineIdentityError)throw error;
    throw new CadEngineIdentityError({cause:error});
  }
  });
}
