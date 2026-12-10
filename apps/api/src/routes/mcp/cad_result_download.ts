import type {IncomingMessage,ServerResponse} from 'node:http';
import {once} from 'node:events';
import {isDeepStrictEqual} from 'node:util';
import type {PlatformAuthService} from '../../platform/identity/platform_auth.js';
import type {PlatformProjectService} from '../../platform/projects/platform_project_contract.js';
import type {PlatformToolService} from '../../core/runtime/platform_runtime_services.js';
import type {CadCompleteSceneResultMetadata,PlatformCadService} from '../../platform/cad/cad_contract.js';
import {CAD_SCENE_BINARY_DELIVERY,CAD_SOURCE_COPY_EVIDENCE_KIND} from '#shared/agents';
import {cadSourceCopyEvidenceSelectionSchema,projectCadSourceCopyEvidence} from '../../platform/cad/cad_source_copy_evidence.js';
import {readJsonBodyWithLimitAndSchema} from '../../http/route_helpers.js';
import {CAD_TAKEOFF_KIND} from '../../platform/cad/cad_takeoff_delivery_contract.js';
import {contentDispositionFileName} from '../projects/project_route_common.js';
import type {PlatformOperationContext} from '../../platform/operations/platform_operation_registry.js';
import {requireRouteSessionUser,refreshRouteSession,routeSessionTenantScope} from '../../http/route_session_auth.js';
import {routeObjectSetAccessRequest} from '../access/route_object_set_principal.js';
import {requireRouteProjectAccess} from '../access/route_project_access.js';
import {bindToolRouteModelAccess} from '../capabilities/tool_model_access.js';
import {hasMcpOAuthRequest,authorizeMcpOAuthOperation,refreshMcpOAuthNativeCadOperationCredential} from '../mcp_oauth_access.js';
import {isNativeCadCredentialRefreshOperation} from '../../platform/mcp/oauth/platform_mcp_oauth_native_cad.js';
import {platformMcpHttpBoundaryError} from '../../http/platform_mcp_http_security.js';
import {requestHasApplicationToken} from '../../http/application_token_header.js';
import {validateOperationSchema} from '../../platform/operations/platform_operation_schema_validation.js';
const PATH='/api/mcp/cad/result',RESULT='platform.cad.jobs.result.v1';
const fields=['projectId','resourceId','resourceType','jobId','fileId','sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision','revision'];
function refuse(message:string,status=403):never {throw Object.assign(new Error(message),{status});}
export interface CadResultDownloadRouteContext {auth?:PlatformAuthService;projects?:PlatformProjectService;tools?:PlatformToolService;cad?:Pick<PlatformCadService,'downloadTakeoff'|'withCompleteSceneResult'|'withCompleteQuantityResult'>}
/** Scene delivery keeps its original credential fence. Takeoff links use the same account's authorized login. */
export async function handleCadResultDownload(request:IncomingMessage,response:ServerResponse,url:URL,services:CadResultDownloadRouteContext):Promise<boolean> {
 if(url.pathname!==PATH)return false;
 response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');
 const controller=new AbortController(),stop=()=>{if(!response.writableFinished)controller.abort(Error('CAD result caller disconnected'));};
 request.once('aborted',stop);response.once('close',stop);
 const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(120000)]);
 try {
  const representation=url.searchParams.get('representation'),evidence=representation===CAD_SOURCE_COPY_EVIDENCE_KIND;
  if(request.method!==(evidence?'POST':'GET')){response.setHeader('Allow',evidence?'POST':'GET');refuse('method not allowed',405);}
  const boundary=platformMcpHttpBoundaryError(request);if(boundary)refuse(boundary.error,boundary.status);
  if(representation!==null&&representation!==CAD_SCENE_BINARY_DELIVERY&&!evidence)refuse('invalid representation',400);
  const auth=services.auth,registry=services.tools?.operations,cad=services.cad;
  const scene=representation===CAD_SCENE_BINARY_DELIVERY;
  if(!auth||!registry||!(evidence?cad?.withCompleteQuantityResult:scene?cad?.withCompleteSceneResult:cad?.downloadTakeoff))refuse('complete CAD result unavailable',503);
  for(const key of url.searchParams.keys())if(!(fields.includes(key)||key==='representation')||url.searchParams.getAll(key).length!==1)refuse('invalid selector',400);
  for(const key of fields)if(url.searchParams.getAll(key).length!==1||!url.searchParams.get(key))refuse('missing selector',400);
  const q=Object.fromEntries(url.searchParams),revision=Number(q.revision);
  if(!/^[1-9][0-9]*$/.test(q.revision!)||!Number.isSafeInteger(revision)||q.resourceType!=='upload-files'||fields.some(key=>key!=='revision'&&q[key]!.length>256))refuse('invalid selector',400);
  for(const key of ['sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision'])if(!/^[a-f0-9]{64}$/.test(q[key]!))refuse('invalid hash pin',400);
  if(request.headers.range||request.headers['if-none-match']||request.headers['if-modified-since']||request.headers['content-encoding'])refuse('range/cache/content encoding unsupported',400);
  if(requestHasApplicationToken(request))refuse('auxiliary credential unsupported');
  // The outer authentication binder already verified the original token for /api/mcp.
  // It binds this exact path via the reviewed allowlist; never rewrite URL or create a session.
  const session=await requireRouteSessionUser(request,auth),tenant=routeSessionTenantScope(session);
  if(!['verified_session','mcp_oauth'].includes(session.principal?.source??''))refuse('original human credential required');
  if(evidence&&(session.principal?.source!=='verified_session'||request.headers['content-type']?.split(';')[0]?.trim()!=='application/json'))
   refuse('source evidence projection requires a browser session');
  await requireRouteProjectAccess(request,{auth,projects:services.projects,scope:{projectId:q.projectId!,resourceId:q.resourceId!,resourceType:'upload-files'},mode:'read',area:'cad complete result'});
  const access=await routeObjectSetAccessRequest(request,url,'read',{auth});
  const entry=registry.list(access,'mcp').find(value=>value.definition.apiName===RESULT);if(!entry)refuse('result operation unavailable');
  const identity=entry.identity,input=Object.freeze(Object.fromEntries(['jobId','fileId','sourceSha256','expectedCatalogSha256','expectedUnitPolicySha256','expectedEngineRevision'].map(key=>[key,q[key]!])));
  if(!validateOperationSchema(entry.definition.inputSchema,input).valid)refuse('invalid operation input',400);
  const target={kind:'project_resource' as const,resourceId:q.resourceId!,resourceType:'upload-files'};
  const guard=async()=>{
   signal.throwIfAborted();await refreshRouteSession(request,auth);
   const current=registry.list(access,'mcp').find(value=>value.definition.apiName===RESULT);
   if(!current||!isDeepStrictEqual(current.identity,identity))refuse('operation changed',409);
   registry.assertContract(identity,access,'mcp');
   const grant=await registry.resolveSdkGrant(identity,target,undefined,access,'mcp');
   if(Object.entries(grant.requestPins).some(([key,value])=>!isDeepStrictEqual(input[key],value)))refuse('result source grant changed',409);
   if(hasMcpOAuthRequest(request))await authorizeMcpOAuthOperation(request,identity,input,url);
   signal.throwIfAborted();
  };
  // Seed the exact outer authorization before binding inner credential checkpoints,
  // matching runAuthorizedPlatformTool; an inner refresh cannot create this proof.
  if(hasMcpOAuthRequest(request))await authorizeMcpOAuthOperation(request,identity,input,url);
  bindToolRouteModelAccess(request,auth,session,access,async refresh=>{
   await refreshRouteSession(request,auth);
   if(hasMcpOAuthRequest(request)){
    if(isNativeCadCredentialRefreshOperation(entry.definition))return refreshMcpOAuthNativeCadOperationCredential(request,identity,input,url,refresh);
    else await authorizeMcpOAuthOperation(request,identity,input,url);
   }
  });
  await guard();
  const context:PlatformOperationContext={...tenant,actor:session.user.userId,access,surface:'mcp',operation:identity,signal};
  const pins={jobId:q.jobId!,expectedRevision:revision,fileId:q.fileId!,sourceSha256:q.sourceSha256!,expectedCatalogSha256:q.expectedCatalogSha256!,
    expectedUnitPolicySha256:q.expectedUnitPolicySha256!,expectedEngineRevision:q.expectedEngineRevision!};
  if(evidence){
   const selection=await readJsonBodyWithLimitAndSchema(request,3*1024*1024,cadSourceCopyEvidenceSelectionSchema);
   const {parts,artifact}=await cad!.withCompleteQuantityResult!(context,pins,
    (metadata,chunks)=>projectCadSourceCopyEvidence(chunks,metadata.artifact.mediaType,selection,signal));
   await guard();
   const metadata=Buffer.from(JSON.stringify({kind:CAD_SOURCE_COPY_EVIDENCE_KIND,jobId:pins.jobId,revision,action:'quantity_export',artifact,
    source:{fileId:pins.fileId,sourceSha256:pins.sourceSha256,catalogSha256:pins.expectedCatalogSha256,
      unitPolicySha256:pins.expectedUnitPolicySha256,engineRevision:pins.expectedEngineRevision}}));
   response.writeHead(200,{'Content-Type':artifact.mediaType,'Content-Length':String(artifact.sizeBytes),'X-Cad-Result-Metadata':metadata.toString('base64url')});
   for(const part of parts){
    signal.throwIfAborted();
    if(!response.write(part))await once(response,'drain',{signal});
   }
   response.end();return true;
  }
  if(!scene){
   const {bytes,job,workbook}=await cad!.downloadTakeoff!(context,pins);
   registry.assertContract(identity,access,'mcp');signal.throwIfAborted();
   const metadata=Buffer.from(JSON.stringify({kind:CAD_TAKEOFF_KIND,jobId:job.jobId,revision:job.revision,action:job.action,
    artifact:{sha256:workbook.sha256,sizeBytes:workbook.sizeBytes,mediaType:workbook.mediaType},
    source:{fileId:q.fileId,sourceSha256:q.sourceSha256,catalogSha256:q.expectedCatalogSha256,unitPolicySha256:q.expectedUnitPolicySha256,engineRevision:q.expectedEngineRevision}}));
   response.writeHead(200,{'Content-Type':workbook.mediaType,'Content-Length':String(bytes.length),
    'Content-Disposition':contentDispositionFileName(workbook.fileName),'X-Cad-Result-Metadata':metadata.toString('base64url')});
   response.end(bytes);return true;
  }
  const consume=async(metadata:Readonly<CadCompleteSceneResultMetadata>,chunks:AsyncIterable<Buffer>)=>{
   await guard();
   const publicMetadata={kind:metadata.kind,jobId:metadata.jobId,revision:metadata.revision,action:metadata.action,artifact:{...metadata.artifact},
    ...(metadata.action==='scene'?{attempt:metadata.attempt}:{}),
    source:{fileId:metadata.source.fileId,sourceSha256:metadata.source.sourceSha256,catalogSha256:metadata.source.catalogSha256,unitPolicySha256:metadata.source.unitPolicySha256,engineRevision:metadata.source.engine.revision,
      ...(metadata.action==='scene'?{projectId:metadata.source.projectId,resourceId:metadata.source.resourceId,resourceType:metadata.source.resourceType}:{})}};
   const metadataBytes=Buffer.from(JSON.stringify(publicMetadata));if(metadataBytes.length>6144)refuse('result metadata budget',409);
   response.writeHead(200,{'Content-Type':metadata.artifact.mediaType,'Content-Disposition':'attachment; filename="scene.gz"','X-Cad-Result-Metadata':metadataBytes.toString('base64url')});response.flushHeaders();
   for await(const bytes of chunks){
    signal.throwIfAborted();
    // Await the actual write completion; disconnect aborts the owning scope and pending writes.
    await new Promise<void>((resolve,reject)=>{
     const aborted=()=>reject(signal.reason);signal.addEventListener('abort',aborted,{once:true});
     try{response.write(bytes,error=>{signal.removeEventListener('abort',aborted);error?reject(error):resolve();});}
     catch(error){signal.removeEventListener('abort',aborted);reject(error);}
    });
   }
  };
  await cad!.withCompleteSceneResult!(context,pins,consume);
  // Owner's final full source/credential/job/EOF checks returned; transport grant is still fresh.
  await guard();signal.throwIfAborted();response.end();
 }catch(error){
  if(response.headersSent)response.destroy(error instanceof Error?error:undefined);
  else{const status=(error as {status?:unknown}).status;response.statusCode=typeof status==='number'&&status>=400&&status<=599?status:403;response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:false,error:'cad_result_refused'}));}
 }finally{controller.abort(Error('CAD result transport scope closed'));request.off('aborted',stop);response.off('close',stop);}
 return true;
}
