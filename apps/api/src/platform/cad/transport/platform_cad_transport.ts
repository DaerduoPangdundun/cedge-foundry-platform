import {createHash} from "node:crypto";
import {cadTimingSpan} from "../cad_timing.js";
import {extname} from "node:path";
import type {DataConnectionSourcePreviewRequest} from "#shared/data-connection";
import type {CadProjectUnitPolicy} from "#shared/projects";
import {discardCadSceneResponse,readCadSceneResponse,type BinaryCadSceneArtifact} from './platform_cad_scene_response.js';
export type {BinaryCadSceneArtifact} from './platform_cad_scene_response.js';
import {createBoundedHttpResponseReader} from "#shared/http-response";
import {admitCadTransport} from "./platform_cad_transport_admission.js";
import {cadConnectorSettings} from "./platform_cad_connection.js";
import {readCadEngineIdentityForConnection} from "./platform_cad_engine_identity.js";
import {cadCurrentSourceSession,cadSourceSessionConnection,type RegisteredCadSource} from "./platform_cad_source_session.js";
export {cadConnectorSettings} from "./platform_cad_connection.js";
import {assertCadModelingPreviewResponse,cadModelingPreviewHeaders,readCadModelingPreviewHttp,withCadModelingTransport} from "./platform_cad_modeling_transport.js";
import {CadModelingGatewayError,type CadModelingSourceParameters} from "../modeling/cad_modeling_contract.js";
const responseReader=createBoundedHttpResponseReader();
export class CadSourceSnapshotChangedError extends Error {
  readonly status=409;
  constructor(){super("The selected native CAD snapshot changed; refresh the source selection.");this.name="CadSourceSnapshotChangedError";}
}
export class CadSourceBusyError extends Error {
  readonly status=429;
  readonly publicMessage="CAD parsing is busy; retry after current work completes.";
  constructor(){super("CAD parsing is busy; retry after current work completes.");this.name='CadSourceBusyError';}
}
export class CadSourceTableInventoryError extends Error {
  readonly status=422;
  constructor(){super("The native CAD reader could not verify the DWG table inventory.");this.name="CadSourceTableInventoryError";}
}
export class CadSourceCapacityError extends Error {
  readonly status=429;
  readonly code="cad_source_capacity";
  readonly publicMessage="The CAD service has reached its temporary drawing storage limit. Retry after sources expire.";
  constructor(){super("The CAD service has reached its temporary drawing storage limit.");this.name="CadSourceCapacityError";}
}
export type CadSourceScope = "session_file" | "project_file";

const registeredSources = new Map<string, Promise<RegisteredCadSource>>();
const sourceRegistrations=()=>cadCurrentSourceSession()?.registrations??registeredSources;
const registeredSourceKey=(fileName:string,sha256:string,sourceScope:CadSourceScope,endpoint:string)=>
  `${endpoint}\n${sourceScope}\n${sha256}\n${extname(fileName).toLowerCase()}`;

async function registerCadSource(input: { fileName: string; content: Buffer }, sourceScope: CadSourceScope,connection:ReturnType<typeof cadConnectorSettings>): Promise<RegisteredCadSource> {
  const expectedSha256 = createHash("sha256").update(input.content).digest("hex");
  const { endpoint, headers } = connection;
  const cacheKey = registeredSourceKey(input.fileName,expectedSha256,sourceScope,endpoint);
  const session=cadCurrentSourceSession(),registrations=sourceRegistrations();
  if(session?.closed)throw Error("CAD source session is closed");
  const existing = registrations.get(cacheKey);
  if (existing) return existing;
  const registration = (async () => {
    const form = new FormData();
    form.append("file", new Blob([Uint8Array.from(input.content)]), input.fileName);
    const registrationSignal=AbortSignal.timeout(180_000);
    const response = await cadTimingSpan("transport.register.headers",()=>fetch(new URL(sourceScope === "project_file" ? "cad/project-file-sources" : "cad/transient-sources", endpoint), {
      method: "POST", headers, body: form, redirect: "error", signal: registrationSignal
    }));
    const result = await cadTimingSpan("transport.source.body",()=>responseReader.json(response,1024*1024,"CAD registration",{signal:registrationSignal})) as RegisteredCadSource & { ok?: boolean; error?: string; message?: unknown };
    if(response.status===429&&result.ok===false&&result.error==="cad_source_capacity")throw new CadSourceCapacityError();
    if(response.status===503&&result.ok===false&&result.error==="cad_scratch_busy")throw new CadSourceBusyError();
    if (!response.ok || !result.ok || !result.sourceToken) {
      const safeReason = response.status === 507 && result.error === "cad_scratch_capacity" && typeof result.message === "string"
        ? new Map([
          ["CAD scratch admission scan depth exceeds its bounded budget.", "scan_depth_limit"],
          ["CAD scratch admission scan exceeds its bounded budget.", "scan_entry_limit"],
          ["CAD scratch disk capacity is insufficient; release unused sources or provide governed disk capacity.", "capacity_insufficient"],
          ["CAD scratch disk capacity is insufficient.", "write_capacity_insufficient"],
        ]).get(result.message) : undefined;
      throw new Error(`CAD source registration failed (HTTP ${response.status}): ${result.error ?? "unknown connector error"}${safeReason ? ` [reason=${safeReason}]` : ""}`);
    }
    if (result.sourceSha256 !== expectedSha256) throw new Error("CAD source identity verification failed");
    return { sourceToken: result.sourceToken, sourceSha256: result.sourceSha256 };
  })();
  if(registrations.size>=256)registrations.delete(registrations.keys().next().value!);
  registrations.set(cacheKey, registration);
  session?.pendingUploads.add(registration);
  try { return await registration; }
  catch (error) { if(registrations.get(cacheKey)===registration)registrations.delete(cacheKey); throw error; }
  finally{session?.pendingUploads.delete(registration);}
}

function forgetRegisteredSource(input: { fileName: string; content: Buffer }, sourceScope: CadSourceScope,connection:ReturnType<typeof cadConnectorSettings>) {
  const expectedSha256 = createHash("sha256").update(input.content).digest("hex");
  const { endpoint } = connection;
  sourceRegistrations().delete(registeredSourceKey(input.fileName,expectedSha256,sourceScope,endpoint));
}

async function readCadQueryResponse<T extends {ok?:boolean;sourceSha256?:string}>(response:Response,
  query:DataConnectionSourcePreviewRequest & {table:string}|undefined,expectedSha256:string,signal:AbortSignal):Promise<T>{
  const result=await cadTimingSpan("transport.source.body",()=>responseReader.json(response,16*1024*1024,"CAD table",{signal})) as T & {diagnostics?:Array<{code?:string;message:string}>;error?:string};
  if(query?.expectedSnapshotId&&response.status===422&&result.ok===false&&result.sourceSha256===expectedSha256
    &&result.diagnostics?.length===1&&result.diagnostics[0]?.code==="cad.preview.failed"
    &&["CAD page snapshot changed; restart from offset 0","CAD page source changed during query; restart from offset 0"].includes(result.diagnostics[0].message))throw new CadSourceSnapshotChangedError();
  const isolatedFailure=Boolean(query&&response.status===422&&result.ok===false&&result.diagnostics?.some(item=>item.code==="cad.table_projection_failed"));
  if(response.status===422&&result.ok===false&&result.sourceSha256===expectedSha256&&result.diagnostics?.length===1
    &&result.diagnostics[0]?.code==='cad.preview.failed'&&result.diagnostics[0].message==='CAD execution queue is full; retry later.')throw new CadSourceBusyError();
  if(response.status===422&&result.ok===false&&(result.sourceSha256===undefined||result.sourceSha256===expectedSha256)
    &&result.diagnostics?.length===1&&result.diagnostics[0]?.code==="cad.preview.failed"
    &&/^LibreDWG source catalog is invalid: LibreDWG ACAD_TABLE source inventory mismatch: expected \d+, observed \d+$/u.test(result.diagnostics[0].message))
    throw new CadSourceTableInventoryError();
  if((!response.ok||!result.ok)&&!isolatedFailure)throw new Error(`CAD parsing failed (HTTP ${response.status}): ${result.diagnostics?.map(item=>item.message).join("; ")??result.error??"unknown parser error"}`);
  if(result.sourceSha256!==expectedSha256)throw new Error("CAD source identity verification failed");
  return result;
}

/** Complete-export transport lease: one selected connection and admission span the entire consumer. */
export async function withRegisteredCadProjectSource<T>(input:{fileName:string;content:Buffer},signal:AbortSignal,
  authorize:()=>Promise<void>,consume:(source:RegisteredCadSource,connection:ReturnType<typeof cadConnectorSettings>,
    verifyCurrent:()=>Promise<void>,refreshExpiredSource:()=>Promise<RegisteredCadSource>)=>Promise<T>):Promise<T>{
  signal.throwIfAborted();
  const sourceInput={fileName:input.fileName,content:input.content};
  const release=await admitCadTransport(sourceInput.content.length,signal);
  let active=true;
  try {
    await authorize();signal.throwIfAborted();
    const unscoped=cadConnectorSettings();
    const identity=await readCadEngineIdentityForConnection(unscoped,signal);
    const connection=await cadSourceSessionConnection(unscoped);
    signal.throwIfAborted();
    // Registration belongs to the shared source cache, not to this caller's lease.
    const waitForRegistration=(registration:Promise<RegisteredCadSource>)=>new Promise<RegisteredCadSource>((resolve,reject)=>{
      const cleanup=()=>signal.removeEventListener('abort',abort);
      const abort=()=>{cleanup();reject(signal.reason);};
      signal.addEventListener('abort',abort,{once:true});
      // Keep both handlers attached even after abort so late producer failures
      // are observed without cancelling work another caller can still reuse.
      registration.then(value=>{cleanup();resolve(value);},error=>{cleanup();reject(error);});
      if(signal.aborted)abort();
    });
    const source=await waitForRegistration(registerCadSource(sourceInput,'project_file',connection));
    const verifyCurrent=async()=>{
      if(!active)throw new Error('CAD registered export scope is closed');
      signal.throwIfAborted();await authorize();
      const current=await readCadEngineIdentityForConnection(connection,signal);
      if(current.provider!==identity.provider||current.revision!==identity.revision)
        throw new CadSourceSnapshotChangedError();
      await authorize();signal.throwIfAborted();
      if(!active)throw new Error('CAD registered export scope is closed');
    };
    let refreshed=false;
    // Private opt-in recovery, bound to this admission and the originally selected
    // connection. Existing consumers never call it and retain their old behavior.
    const refreshExpiredSource=async():Promise<RegisteredCadSource>=>{
      if(refreshed)throw new Error('CAD registered source refresh was already attempted');
      refreshed=true;await verifyCurrent();
      if(createHash('sha256').update(sourceInput.content).digest('hex')!==source.sourceSha256)throw new CadSourceSnapshotChangedError();
      const key=registeredSourceKey(sourceInput.fileName,source.sourceSha256,'project_file',connection.endpoint);
      const registrations=sourceRegistrations(),cached=registrations.get(key);
      if(cached){
        const current=await waitForRegistration(cached);await verifyCurrent();
        // Another lease may already have replaced the expired registration.
        // Never evict its promise or a different, newly registered token.
        if(registrations.get(key)===cached&&current.sourceToken===source.sourceToken&&current.sourceSha256===source.sourceSha256)registrations.delete(key);
      }
      // Cache observation and authority verification await; recheck immediately
      // before registration too, not only at entry to this refresh attempt.
      if(createHash('sha256').update(sourceInput.content).digest('hex')!==source.sourceSha256)throw new CadSourceSnapshotChangedError();
      const fresh=await waitForRegistration(registerCadSource(sourceInput,'project_file',connection));
      await verifyCurrent();return {...fresh};
    };
    await verifyCurrent();
    const result=await consume(source,connection,verifyCurrent,refreshExpiredSource);
    await verifyCurrent();return result;
  }finally{active=false;release();}
}

/** Source tokens remain inside this server transport; native modeling consumes only registered immutable project bytes. */
export async function requestCadSourceModel(input:{fileName:string;content:Buffer},parameters:CadModelingSourceParameters,
  signal?:AbortSignal,authorize?:()=>Promise<void>):Promise<Record<string,unknown>>{
  return withCadModelingTransport(async()=>{
    signal?.throwIfAborted();
    const release=await admitCadTransport(input.content.length,signal);
    try{
      await authorize?.();
      const unscoped=cadConnectorSettings();
      await readCadEngineIdentityForConnection(unscoped,signal);
      signal?.throwIfAborted();await authorize?.();
      const expectedSha256=createHash("sha256").update(input.content).digest("hex");
      if(parameters.sourceSha256!==expectedSha256)throw new CadModelingGatewayError("cad_model_source_changed","The selected CAD source bytes changed.",409);
      const connection=await cadSourceSessionConnection(unscoped);
      signal?.throwIfAborted();await authorize?.();
      const {endpoint,headers}=connection;
      for(let attempt=0;attempt<2;attempt++){
        const source=await cadTimingSpan("transport.source.register",()=>registerCadSource(input,"project_file",connection));
        signal?.throwIfAborted();await authorize?.();
        const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(180_000)]):AbortSignal.timeout(180_000);
        const response=await cadTimingSpan("transport.sourceModel.headers",()=>fetch(new URL("cad/transient-model",endpoint),{method:"POST",headers:{...headers,...cadModelingPreviewHeaders},
          body:JSON.stringify({...parameters,sourceToken:source.sourceToken}),redirect:"error",signal:requestSignal}));
        if(response.status===410&&attempt===0){try{await response.body?.cancel();}catch{}forgetRegisteredSource(input,"project_file",connection);continue;}
        const body=await cadTimingSpan("transport.source.body",()=>readCadModelingPreviewHttp(response,requestSignal));
        assertCadModelingPreviewResponse(body);
        const provenance=body.source as Record<string,unknown>|undefined;
        if(!provenance||provenance.sourceSha256!==expectedSha256||provenance.scaleToMeters!==parameters.confirmedScaleToMeters
          ||provenance.scaleAuthority!=="explicit_user_confirmation"||provenance.automaticUnitCalibration!==false||provenance.engineeringValidated!==false
          ||typeof provenance.sourceBindingDigest!=="string"||!/^[a-f0-9]{64}$/u.test(provenance.sourceBindingDigest)
          ||!Array.isArray(provenance.snapshots)
          ||provenance.snapshots.length!==parameters.selections.length)
          throw new CadModelingGatewayError("cad_model_source_changed","CAD model source identity does not match the selected project file.",409);
        for(const selected of parameters.selections){
          const snapshot=provenance.snapshots.find((value:unknown)=>value&&typeof value==="object"
            &&(value as Record<string,unknown>).entityId===selected.entityId) as Record<string,unknown>|undefined;
          if(!snapshot||snapshot.handle!==selected.handle||snapshot.fingerprint!==selected.fingerprint
            ||typeof snapshot.snapshotId!=="string"||!/^[a-f0-9]{64}$/u.test(snapshot.snapshotId)
            ||selected.expectedSnapshotId!==undefined&&snapshot.snapshotId!==selected.expectedSnapshotId)
            throw new CadModelingGatewayError("cad_model_source_changed","CAD model entity provenance changed.",409);
        }
        await authorize?.();signal?.throwIfAborted();return body;
      }
      throw new CadModelingGatewayError("cad_model_source_expired","The CAD source reference expired; retry the request.",410);
    }catch(error){
      if(error instanceof CadModelingGatewayError||typeof(error as {status?:unknown})?.status==="number")throw error;
      signal?.throwIfAborted();throw new CadModelingGatewayError("cad_model_service_unavailable","The CAD modeling service is unavailable.",503);
    }finally{release();}
  });
}

/** Register CAD bytes once, then reuse an opaque server-side source reference for every table query. */
export async function requestCadSource<T extends { ok?: boolean; sourceSha256?: string }>(
  input: { fileName: string; content: Buffer },
  query?: DataConnectionSourcePreviewRequest & { table: string },
  signal?: AbortSignal,
  projectUnitPolicy: CadProjectUnitPolicy | null = null,
  sourceScope: CadSourceScope = "session_file",
  options: {authorize?:()=>Promise<void>} = {}
): Promise<T> {
  signal?.throwIfAborted();
  const release = await admitCadTransport(input.content.length,signal);
  try {
    signal?.throwIfAborted();
    // Observe public provider health, then preserve the owner's denial priority.
    const checkedConnection=await (async()=>{
      const connection=cadConnectorSettings();
      await readCadEngineIdentityForConnection(connection,signal);
      return connection;
    })().then(connection=>({ok:true as const,connection}),error=>({ok:false as const,error}));
    signal?.throwIfAborted();
    const expectedSha256 = createHash("sha256").update(input.content).digest("hex");
    for (let attempt = 0; attempt < 2; attempt += 1) {
      signal?.throwIfAborted();await options.authorize?.();
      if(!checkedConnection.ok)throw checkedConnection.error;
      const connection=await cadSourceSessionConnection(checkedConnection.connection);
      signal?.throwIfAborted();if(connection!==checkedConnection.connection)await options.authorize?.();
      const {endpoint,headers}=connection;
      const source = await cadTimingSpan("transport.source.register",()=>registerCadSource(input, sourceScope,connection));
      signal?.throwIfAborted();
      await options.authorize?.();
      const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(180_000)]):AbortSignal.timeout(180_000);
      const response = await cadTimingSpan("transport.query.headers",()=>fetch(new URL("cad/transient-preview", endpoint), {
        method: "POST", headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ sourceToken: source.sourceToken, projectUnitPolicy, ...(query ? { query } : {}) }),
        redirect: "error", signal: requestSignal
      }));
      if (response.status === 410 && attempt === 0) {try{await response.body?.cancel();}catch{} forgetRegisteredSource(input, sourceScope,connection); continue; }
      const result=await readCadQueryResponse<T>(response,query,expectedSha256,requestSignal);
      await options.authorize?.();
      signal?.throwIfAborted();
      return result;
    }
    throw new Error("CAD source reference expired twice; retry the request");
  } finally {
    release();
  }
}

/** One immutable source and admission lease; two HTTP reads, one closing fence.
 * Never return or release the buffer while the other read is still using it. */
export async function requestCadSourceBatch<T extends {ok?:boolean;sourceSha256?:string}>(
  input:{fileName:string;content:Buffer;wallSnapshot?:true},queries:readonly [DataConnectionSourcePreviewRequest & {table:string},DataConnectionSourcePreviewRequest & {table:string}],
  signal:AbortSignal|undefined,projectUnitPolicy:CadProjectUnitPolicy|null,authorize:()=>Promise<void>):Promise<[T,T]>{
  if(!Array.isArray(queries)||queries.length!==2||queries.some(query=>!query||typeof query.table!=="string"))throw new Error("CAD source batch requires exactly two queries");
  signal?.throwIfAborted();const release=await admitCadTransport(input.content.length,signal,"available");
  const expired=Symbol("expired source");
  try{
    signal?.throwIfAborted();await authorize();
    const unscoped=cadConnectorSettings();await readCadEngineIdentityForConnection(unscoped,signal);
    const connection=await cadSourceSessionConnection(unscoped);
    const expectedSha256=createHash("sha256").update(input.content).digest("hex");
    for(let attempt=0;attempt<2;attempt++){
      signal?.throwIfAborted();await authorize();signal?.throwIfAborted();
      const source=await cadTimingSpan("transport.source.register",()=>registerCadSource(input,"project_file",connection));
      signal?.throwIfAborted();await authorize();signal?.throwIfAborted();
      const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(180_000)]):AbortSignal.timeout(180_000);
      const dispatch=async(query:typeof queries[number])=>{
        const response=await cadTimingSpan("transport.query.headers",()=>fetch(new URL("cad/transient-preview",connection.endpoint),{
          method:"POST",headers:{"content-type":"application/json",...connection.headers},
          body:JSON.stringify({sourceToken:source.sourceToken,projectUnitPolicy,query,...(input.wallSnapshot?{wallSnapshot:true}:{})}),redirect:"error",signal:requestSignal}));
        if(response.status===410){try{await response.body?.cancel();}catch{}return expired;}
        return readCadQueryResponse<T>(response,query,expectedSha256,requestSignal);
      };
      let outcomes:PromiseSettledResult<T|typeof expired>[];
      if(release.slots===2)outcomes=await Promise.allSettled(queries.map(dispatch));
      else{
        // A streaming export may already occupy the other slot. Keep making
        // progress with sequential reads instead of waiting for that stream's EOF.
        const first=await dispatch(queries[0]);
        if(first===expired)outcomes=[{status:"fulfilled",value:expired},{status:"fulfilled",value:expired}];
        else{
          signal?.throwIfAborted();await authorize();signal?.throwIfAborted();
          const second=await dispatch(queries[1]);
          outcomes=[{status:"fulfilled",value:first},{status:"fulfilled",value:second}];
        }
      }
      signal?.throwIfAborted();
      for(const outcome of outcomes)if(outcome.status==="rejected")throw outcome.reason;
      const values=outcomes.map(outcome=>(outcome as PromiseFulfilledResult<T|typeof expired>).value);
      if(values.includes(expired)){
        forgetRegisteredSource(input,"project_file",connection);
        if(attempt===0)continue;
        throw new Error("CAD source reference expired twice; retry the request");
      }
      await authorize();signal?.throwIfAborted();
      return [values[0] as T,values[1] as T];
    }
    throw new Error("CAD source batch did not complete");
  }finally{release();}
}

/** Fetch a source-bound scene; incomplete geometry requires explicit display-only opt-in. */
export async function requestCadSourceScene(
  input: { fileName: string; content: Buffer },
  signal?: AbortSignal,
  projectUnitPolicy: CadProjectUnitPolicy | null = null,
  sourceScope: CadSourceScope = "session_file",
  options: { allowPartialDisplay?: boolean; authorize?:()=>Promise<void>;
    /** Called immediately before this attempt's HTTP send, not during admission/registration. */
    onDispatch?:()=>Promise<void>;
    /** Source/hash/receipt validated; this is not authority or a generic remote-stop receipt. */
    onValidatedScene?:()=>Promise<void> } = {}
): Promise<BinaryCadSceneArtifact> {
  signal?.throwIfAborted();
  const release = await admitCadTransport(input.content.length,signal);
  try {
    await options.authorize?.();
    const unscoped=cadConnectorSettings();
    await readCadEngineIdentityForConnection(unscoped,signal);
    signal?.throwIfAborted();await options.authorize?.();
    const connection=await cadSourceSessionConnection(unscoped);
    signal?.throwIfAborted();if(connection!==unscoped)await options.authorize?.();
    const { endpoint, headers } = connection;
    const expectedSha256 = createHash("sha256").update(input.content).digest("hex");
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const source = await cadTimingSpan("transport.source.register",()=>registerCadSource(input, sourceScope,connection));
      signal?.throwIfAborted();
      await options.authorize?.();
      const requestSignal=signal?AbortSignal.any([signal,AbortSignal.timeout(180_000)]):AbortSignal.timeout(180_000);
      await options.onDispatch?.();
      requestSignal.throwIfAborted();
      const response = await cadTimingSpan("transport.scene.headers",()=>fetch(new URL("cad/transient-scene", endpoint), {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ sourceToken: source.sourceToken, projectUnitPolicy,
          ...(options.allowPartialDisplay === true ? { allowPartialDisplay: true, sceneDelivery: "cad-scene-payload.v1" } : {}) }),
        redirect: "error", signal: requestSignal
      }));
      if (response.status === 410 && attempt === 0) {discardCadSceneResponse(response);forgetRegisteredSource(input, sourceScope,connection);continue;}
      const artifact=await readCadSceneResponse(response,{fileName:input.fileName,expectedSourceSha256:expectedSha256,allowPartialDisplay:options.allowPartialDisplay,signal:requestSignal});
      await options.onValidatedScene?.();
      await options.authorize?.();
      signal?.throwIfAborted();
      return artifact;
    }
    throw new Error("CAD source reference expired twice; retry the request");
  } finally {
    release();
  }
}
