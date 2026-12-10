import {createHash} from "node:crypto";
import {compileCadCameraPath} from "#shared/cad-camera-path";
import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_ASSEMBLY_INPUT_LIMIT,cadModelPartComponents} from "#shared/cad-model-preview";
import {cadTimingRoot,cadTimingSpan,cadModelingTimingRoot} from "../cad_timing.js";
import type {PlatformOperationOwner,PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from "#shared/platform-operations";
import type {PlatformProjectService} from "../../projects/platform_project_contract.js";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import type {PlatformOperationContext,PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {registerPlatformOperationFinalizer,readPlatformOperationFinalizerScope} from "../../operations/platform_operation_finalizers.js";
import type {CadEnginePort} from "../cad_contract.js";
import {cadDigest,CadError} from "../cad_source.js";
import {createConfiguredCadEngine,cadTransportConfigured} from "../transport/platform_cad_engine.js";
import {createCadModelingGateway} from "./cad_modeling_gateway.js";
import {CAD_MODELING_PREVIEW_BYTES,cadModelingPreviewSchema,cadModelingSourceSchema,cadModelingFromSourceSchema,cadModelingManualReviseSchema,cadModelingSourceReviseSchema,cadModelingLiveOpenSchema,cadModelingCameraPathSampleSchema,CadModelingGatewayError,
  type CadModelingPreviewRequest,type CadModelingFromSourceRequest} from "./cad_modeling_contract.js";
import {reviseManualModel,reviseSourceModel} from "./cad_modeling_revision.js";
import {CAD_MODELING_OPERATIONS,CAD_MODELING_AUTHORITY_PROVIDER,CAD_MODELING_CHUNK_BYTES,CAD_MODELING_INPUT_BYTES,CAD_MODELING_RESULT_TTL_MS,
  modelingCompute,modelingSource,modelingReadResult,modelingRelease,modelingInspect,modelingRevise,modelingLiveOpen,modelingInputSchema,modelingOutputSchema,modelingPinMapping,type CadModelingOperation} from "./cad_modeling_operation_contract.js";
import {readModelingRuntime,modelingAuthority,authorizeModelingTarget,modelingCredentialIdentity,type CadModelingRuntime} from "./cad_modeling_authority.js";
import {createCadModelingResultStore} from "./cad_modeling_result_store.js";
import {cadModelingLiveStore,createCadModelingLiveStore,CAD_MODELING_LIVE_LIMITS,type CadModelingLiveScope} from "./cad_modeling_live.js";

export interface CadModelingOperationServices {
  projects():PlatformProjectService|undefined;auth():PlatformAuthService|undefined;engine?:CadEnginePort;
  /** Trusted composition/test port; no client selects a provider, executable or transport credential. */
  gateway?:ReturnType<typeof createCadModelingGateway>;
  now?:()=>number;
  /** The actual native CAD service owner survives service-bag clones and catalog reattachment. */
  ownerKey?:object;
}
const resultStores=new WeakMap<object,ReturnType<typeof createCadModelingResultStore>>();
const pins=(input:Readonly<Record<string,unknown>>)=>({
  ...(typeof input.expectedModelingRuntimeSha256==="string"?{expectedModelingRuntimeSha256:input.expectedModelingRuntimeSha256}:{}),
  ...(typeof input.expectedCatalogSha256==="string"?{expectedCatalogSha256:input.expectedCatalogSha256}:{}),
  ...(typeof input.expectedUnitPolicySha256==="string"?{expectedUnitPolicySha256:input.expectedUnitPolicySha256}:{}),
  ...(typeof input.expectedEngineRevision==="string"?{expectedEngineRevision:input.expectedEngineRevision}:{})});
const business=(input:Readonly<Record<string,unknown>>)=>Object.fromEntries(Object.entries(input).filter(([key])=>!Object.hasOwn(pins(input),key)));
const title:Record<CadModelingOperation,string>={capabilities:"Inspect the independent OCCT modeling runtime",entities:"Select original CAD modeling source entities",
  preview:"Build a bounded OCCT parameter preview",fromSource:"Build a bounded OCCT preview from selected source axes or closed boundaries",result:"Read my parameter model export",sourceResult:"Read my source model export",
  release:"Release my parameter model preview",sourceRelease:"Release my source model preview",inspect:"Inspect my editable model components",sourceInspect:"Inspect my source model dimensions",
  revise:"Revise my explicit model components",sourceRevise:"Revise my source model height, thickness or base offset",
  liveOpen:"Open my live CAD modeling viewer",sourceLiveOpen:"Open my live source CAD modeling viewer",
  cameraPathSample:"Evaluate a CAD camera path at a time"};
const limits={inputBytes:CAD_MODELING_INPUT_BYTES,nativeOutputBytes:CAD_MODELING_PREVIEW_BYTES,chunkBytes:CAD_MODELING_CHUNK_BYTES,
  components:100,sourceEntities:100,profileVertices:256,concurrentNativeProcesses:2,nativeTimeoutMs:10000,maxCachedPreviews:8,maxCachedExportBytes:64*1024*1024,resultTtlMs:CAD_MODELING_RESULT_TTL_MS};
const fail=(message:string,status=403):never=>{throw new PlatformOperationError("cad_modeling_unavailable",message,status);};
async function safe<T>(work:()=>Promise<T>):Promise<T>{try{return await work();}catch(error){
  if(error instanceof PlatformOperationError)throw error;
  if(error instanceof CadError||error instanceof CadModelingGatewayError)throw new PlatformOperationError(error.code,error.publicMessage,error.status);
  const status=(error as {status?:unknown})?.status;
  throw new PlatformOperationError("cad_modeling_unavailable","Modeling source, runtime or original credential is unavailable.",typeof status==="number"&&status>=400&&status<=599?status:503);
}}

/** Domain-owned operations relay the existing independent CAD worker. They never enter the browser-session-only HTTP route. */
export function cadModelingOperations(services:CadModelingOperationServices,owner:PlatformOperationOwner):PlatformOperationContribution[]{
  const engine=services.engine??createConfiguredCadEngine(),gateway=services.gateway??createCadModelingGateway({...services,engine});
  const authority={...services,engine,runtime:gateway.capabilities};
  let store=services.ownerKey?resultStores.get(services.ownerKey):undefined;
  if(!store){store=createCadModelingResultStore({now:services.now});if(services.ownerKey)resultStores.set(services.ownerKey,store);}
  const results=store;
  const lives=services.ownerKey?cadModelingLiveStore(services.ownerKey):createCadModelingLiveStore({now:services.now});
  const pendingPublishers=new WeakMap<object,()=>Promise<void>>();
  const source=(action:CadModelingOperation)=>modelingSource(action);
  const policy=(action:CadModelingOperation)=>({write:modelingCompute(action),source:source(action)});
  const needsRuntime=(action:CadModelingOperation)=>action!=="capabilities"&&action!=="cameraPathSample"&&!modelingRelease(action)&&!modelingLiveOpen(action);
  type Lease=Awaited<ReturnType<typeof modelingAuthority>>;
  const prepared=new WeakMap<PlatformOperationContext,{action:CadModelingOperation;digest:string;lease:Lease;runtime?:CadModelingRuntime}>();
  async function prepare(action:CadModelingOperation,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext){
    const previous=prepared.get(context),digest=cadDigest(input);
    if(previous?.action===action&&previous.digest===digest){await previous.lease.assertCurrent();return previous;}
    const runtime=needsRuntime(action)?await readModelingRuntime(authority,context.signal):undefined;
    const lease=await modelingAuthority(authority,context,policy(action),pins(input),runtime),result={action,digest,lease,runtime};
    prepared.set(context,result);return result;
  }
  function assertTarget(action:CadModelingOperation,target:Readonly<PlatformOperationTarget>,context:PlatformOperationContext){
    if(source(action)?target.kind!=="project_resource"||target.resourceType!=="upload-files"||target.resourceId!==context.access.resourceId
      :target.kind!=="project"||context.access.resourceId||context.access.resourceType)return fail("Modeling requires its exact native project/file target.");
  }
  async function grant(action:CadModelingOperation,target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext){
    assertTarget(action,target,context);
    const runtime=needsRuntime(action)?await readModelingRuntime(authority,context.signal):undefined;
    const lease=await modelingAuthority(authority,context,policy(action),{},runtime);
    const values={actorId:context.actor,projectId:context.access.projectId!,authorityFingerprint:lease.fingerprint,
      ...(runtime?{nativeRuntimeSha256:runtime.nativeRuntimeSha256,nativeCompilerSha256:runtime.nativeCompilerSha256}:{}),
      ...(lease.source?{resourceId:context.access.resourceId!,catalogSha256:lease.source.snapshot.catalogSha256,
        unitPolicySha256:lease.source.units.identity,engineRevision:lease.source.engine.revision}:{})};
    const snapshot={provider:CAD_MODELING_AUTHORITY_PROVIDER,revision:cadDigest(values),values};
    if(requested&&cadDigest(requested)!==cadDigest(snapshot))return fail("Modeling authority or runtime changed; refresh the exact consent pins.",409);
    await lease.assertCurrent();return snapshot;
  }
  async function execute(action:CadModelingOperation,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext){
    const state=await prepare(action,input,context);
    if (action === "cameraPathSample") {
      const parsed = cadModelingCameraPathSampleSchema.safeParse(input);
      if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid camera path.",400);
      const path = compileCadCameraPath(parsed.data.cameraPath);
      const timeSeconds = Math.min(parsed.data.timeSeconds,path.durationSeconds);
      await state.lease.assertCurrent();
      return {kind:"cad_camera_path_sample",timeSeconds,durationSeconds:path.durationSeconds,camera:path.sample(timeSeconds)};
    }
    if(action==="capabilities"){
      const capability=await gateway.capabilities(context.signal);await state.lease.assertCurrent();
      return {ready:capability.body.ready===true,capabilities:capability.body,limits:{...limits,
        ...(capability.body.assemblyComponentLimit===CAD_ASSEMBLY_COMPONENT_LIMIT?{assemblyComponents:CAD_ASSEMBLY_COMPONENT_LIMIT,assemblyInputBytes:CAD_ASSEMBLY_INPUT_LIMIT}:{}),live:CAD_MODELING_LIVE_LIMITS}};
    }
    if(action==="entities"){
      const parsed=cadModelingSourceSchema.safeParse(business(input));if(!parsed.success)return fail("Invalid source entity selection.",400);
      const value=await gateway.source(context,parsed.data,state.lease.assertCurrent);await state.lease.assertCurrent();return {...value,runtime:state.runtime};
    }
    const credential=await modelingCredentialIdentity(context);
    const finalizerScope=modelingCompute(action)?readPlatformOperationFinalizerScope(context.access):undefined;
    if(modelingCompute(action)&&!finalizerScope)return fail("A bounded original operation transaction is required for CAD computation.",503);
    const scope:CadModelingLiveScope={actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,projectId:context.access.projectId!,
      ...(context.access.resourceId?{resourceId:context.access.resourceId,resourceType:context.access.resourceType}:{})};
    const publisherIdentity={...scope,credential:credential.digest},originalContext={...context,signal:undefined};
    const assertOrigin=async()=>{const fresh=await modelingCredentialIdentity(originalContext);if(fresh.digest!==credential.digest)return fail("The original modeling credential changed.");await state.lease.assertOriginal();};
    if(modelingLiveOpen(action)){
      const parsed=cadModelingLiveOpenSchema.safeParse(business(input));if(!parsed.success)return fail(parsed.error.issues[0]?.message??"Invalid CAD live viewer.",400);
      const transaction=lives.stageOpen({scope,credential:credential.digest,credentialExpiresAt:credential.expiresAt,title:parsed.data.title,
        cameraPath:parsed.data.cameraPath,assertOriginal:assertOrigin},finalizerScope!);
      try{registerPlatformOperationFinalizer(context.access,{commit:transaction.commit,abort:transaction.abort});return transaction.receipt;}
      catch(error){transaction.abort();throw error;}
    }
    if(modelingReadResult(action)){
      if(input.format==="png")return results.readImage(input,context,credential.digest,source(action));
      if(input.format==="viewport")return results.readViewport(input,context,credential.digest,source(action));
      return results.read(input,context,credential.digest,source(action));
    }
    if(modelingRelease(action)){
      const transaction=await results.stageRelease(String(input.modelId),context,credential.digest,source(action),finalizerScope!);
      try{registerPlatformOperationFinalizer(context.access,{commit:transaction.commit,abort:transaction.abort});return transaction.receipt;}
      catch(error){transaction.abort();throw error;}
    }
    if(modelingInspect(action))return results.inspect(input,context,credential.digest,source(action));
    const revision=modelingRevise(action);
    const manualRevision=action==="revise"?cadModelingManualReviseSchema.safeParse(business(input)):undefined;
    const sourceRevision=action==="sourceRevise"?cadModelingSourceReviseSchema.safeParse(business(input)):undefined;
    if(manualRevision&&!manualRevision.success||sourceRevision&&!sourceRevision.success)return fail("Invalid explicit model revision commands or source dimensions.",400);
    let parent:Awaited<ReturnType<typeof results.beginRevision>>|undefined;
    if(revision){
      const replay=await results.replayRevision(input,context,credential.digest,source(action));if(replay)return replay;
      try{parent=await results.beginRevision(input,context,credential.digest,source(action));}
      catch(error){
        const committed=await results.replayRevision(input,context,credential.digest,source(action));if(committed)return committed;
        throw error;
      }
    }
    const reservation=parent?.reservation??results.reserve();let staged=false,publisher:Awaited<ReturnType<typeof lives.begin>>|undefined;
    try{
      if(parent&&cadDigest(parent.runtime)!==cadDigest(state.runtime))return fail("The parent model runtime changed; build a new explicitly pinned preview.",409);
      const requestedLive=typeof input.liveSessionId==="string"?input.liveSessionId:undefined;
      if(parent?.live&&requestedLive&&requestedLive!==parent.live.liveSessionId)return fail("A revision must retain its parent's original live viewer.",409);
      const liveId=requestedLive??parent?.live?.liveSessionId;if(liveId)publisher=await lives.begin(liveId,publisherIdentity);
      let parameters:CadModelingPreviewRequest|CadModelingFromSourceRequest;
      if(manualRevision?.success)parameters=reviseManualModel(parent!.parameters,manualRevision.data);
      else if(sourceRevision?.success){
        if(!parent?.sourceParameters)return fail("The parent has no trusted original source request.",409);
        parameters=reviseSourceModel(parent.sourceParameters,sourceRevision.data,parent.parameters);
      }else{
        const nativeInput=Object.fromEntries(Object.entries(business(input)).filter(([key])=>key!=="liveSessionId"));
        if(action==='preview'&&nativeInput.composition!=='assembly'&&Buffer.byteLength(JSON.stringify(input))>CAD_MODELING_INPUT_BYTES)
          return fail('Fused models exceed the input byte budget.',413);
        const parsed=action==="preview"?cadModelingPreviewSchema.safeParse(nativeInput):cadModelingFromSourceSchema.safeParse(nativeInput);
        if(!parsed.success)return fail("Invalid explicit modeling parameters or source selection.",400);parameters=parsed.data;
      }
      const assertBuildCurrent=async()=>{await state.lease.assertCurrent();await parent?.assertCurrent();await publisher?.assertCurrent();};
      await publisher?.building();
      const model=await cadTimingSpan("modeling.build",()=>!source(action)?gateway.preview(parameters as CadModelingPreviewRequest,context.signal,assertBuildCurrent)
        :gateway.fromSource(context,parameters as CadModelingFromSourceRequest,assertBuildCurrent));
      const backend=model.backend as Record<string,unknown>|undefined,geometry=model.geometry as Record<string,unknown>|undefined;
      if(model.ok!==true||model.nativeRuntimeSha256!==state.runtime!.nativeRuntimeSha256||model.nativeCompilerSha256!==state.runtime!.nativeCompilerSha256
        ||backend?.name!=="occt"||backend.version!=="8.0.1"||geometry?.valid!==true||typeof geometry.volumeM3!=="number"||!Number.isFinite(geometry.volumeM3)||geometry.volumeM3<=0
        ||!Number.isSafeInteger(geometry.solidCount)||Number(geometry.solidCount)<1
        ||model.engineeringValidated!==false)return fail("OCCT returned an invalid or changed model runtime identity.",502);
      if("composition" in parameters&&parameters.composition==="assembly"){
        const partCount=cadModelPartComponents(parameters).length;
        if(model.verifiedAssemblyPartCount!==partCount||geometry.solidCount!==partCount||cadDigest(model.parameters)!==cadDigest(parameters))
          return fail("The exported STEP did not preserve the selected assembly parts.",502);
      }
      const inspection=model.stepInspection as Record<string,unknown>|undefined,inspectedGeometry=inspection?.geometry as Record<string,unknown>|undefined;
      if(typeof model.step!=="string"||inspection?.kind!=="cad_model_step_inspection"||inspection.backend!=="occt"||inspection.systemUnits!=="mm"
        ||inspection.stepSha256!==createHash("sha256").update(model.step).digest("hex")||inspection.nativeRuntimeSha256!==state.runtime!.nativeRuntimeSha256
        ||inspection.nativeCompilerSha256!==state.runtime!.nativeCompilerSha256||inspectedGeometry?.valid!==true
        ||inspectedGeometry.solidCount!==geometry.solidCount||typeof inspectedGeometry.volumeM3!=="number"
        ||Math.abs(inspectedGeometry.volumeM3-geometry.volumeM3)>Math.max(1e-8,geometry.volumeM3*1e-7)
        ||!Array.isArray(inspectedGeometry.boundsMetres)||!Array.isArray(geometry.boundsMetres)
        ||inspectedGeometry.boundsMetres.length!==6||geometry.boundsMetres.length!==6||geometry.boundsMetres.some(value=>typeof value!=="number"||!Number.isFinite(value))
        ||inspectedGeometry.boundsMetres.some((value,index)=>typeof value!=="number"||!Number.isFinite(value)||Math.abs(value-Number((geometry.boundsMetres as unknown[])[index]))>1e-6))
        return fail("The CAD worker did not verify this exact STEP export under the same native runtime.",502);
      await assertBuildCurrent();const finalCredential=await modelingCredentialIdentity(context);
      if(finalCredential.digest!==credential.digest)return fail("The original modeling credential changed during computation.",409);
      const readPins={expectedModelingRuntimeSha256:state.runtime!.nativeRuntimeSha256,...(state.lease.source?{
        expectedCatalogSha256:state.lease.source.snapshot.catalogSha256,expectedUnitPolicySha256:state.lease.source.units.identity,expectedEngineRevision:state.lease.source.engine.revision}:{})};
      const expiresAt=publisher?new Date(Math.min(Date.parse(publisher.expiresAt),finalCredential.expiresAt?Date.parse(finalCredential.expiresAt):Infinity)).toISOString():finalCredential.expiresAt;
      const commands=manualRevision?.success?manualRevision.data.commands:undefined;
      const changedComponent=commands?.length===1?commands[0]:undefined;
      const changedId=changedComponent?.op==="update"?changedComponent.componentId
        :changedComponent?.op==="add"?changedComponent.component.id:sourceRevision?.success?sourceRevision.data.componentId:undefined;
      const focusComponentId=changedId&&"components" in parameters
        ?parameters.features?.find(feature=>feature.tools.includes(changedId))?.target??changedId:changedId;
      const commitInput={context,credential:credential.digest,credentialExpiresAt:expiresAt,source:source(action),model,
        runtime:state.runtime!,requestDigest:cadDigest(input),readPins,focusComponentId,...(source(action)?{sourceParameters:parameters as CadModelingFromSourceRequest}:{}),
        ...(publisher?{live:publisher.link}:{}),
        ...(parent?{originAuthority:parent.originAuthority}:{}),
        assertOriginal:async()=>{await assertOrigin();await parent?.originAuthority();}};
      const transaction=reservation.stage(commitInput,finalizerScope);
      try{
        const liveTransaction=await publisher?.stage(model,String(transaction.receipt.modelId),{expiresAt:String(transaction.receipt.expiresAt),assertOriginal:async()=>{
          await commitInput.assertOriginal();const currentRuntime=await readModelingRuntime(authority);
          if(cadDigest(currentRuntime)!==cadDigest(state.runtime))return fail("The current live model's native runtime changed.",409);
          await state.lease.assertOriginal();
        }});
        if(liveTransaction)pendingPublishers.set(finalizerScope!,liveTransaction.assertCurrent);
        const abort=()=>{transaction.abort();liveTransaction?.abort();publisher?.abort();pendingPublishers.delete(finalizerScope!);};
        const commit=()=>{const commitModel=transaction.prepareCommit(),commitLive=liveTransaction?.prepareCommit();commitModel();commitLive?.();pendingPublishers.delete(finalizerScope!);};
        try{registerPlatformOperationFinalizer(context.access,{commit,abort});staged=true;return transaction.receipt;}
        catch(error){abort();throw error;}
      }catch(error){transaction.abort();throw error;}
    }catch(error){publisher?.abort();throw error;}finally{if(!staged)reservation.release();}
  }
  return (Object.keys(CAD_MODELING_OPERATIONS) as CadModelingOperation[]).map(action=>{
    const compute=modelingCompute(action),apiName=CAD_MODELING_OPERATIONS[action];
    return {definition:{operationId:apiName.replace(/\.v1$/u,""),apiName,version:"1.0.0",owner,title:title[action],
      description:action==="cameraPathSample"?"Evaluate the position, camera-to-world orientation and lens of a Cedge camera route at a time in seconds. Use the same cameraPath with live.open for interactive playback."
        :modelingLiveOpen(action)?"Open a live browser viewer before modeling. Optionally define cameraPath to play timed camera poses in the viewer. Return its clickable viewerUrl to the user immediately, then pass liveSessionId to preview/from-source to publish the model. The viewer requires the same human's verified browser session and current original authority."
        :modelingRelease(action)?"Explicitly release this exact original session or OAuth grant's ephemeral model preview and reclaim its bounded cache capacity. No source file is changed."
        :modelingRevise(action)?(source(action)?"Revise height, wall thickness or baseOffset in metres on my exact source model. If the user picked a part, inspect its actual componentId and include it to revise that entity only. Omit componentId only for a whole-group change. Original file SHA, entity fingerprints and confirmed scale stay bound. baseOffset adds to the source Z. Requires expectedRequestDigest."
          :"Revise my model with one update/add/remove command per component ID. For an assembly, optionally replace the ordered features list. Omitted features leave the program intact, and an empty list removes it. Tools removed from the program and no longer referenced are removed from the recipe. Use commands [] for a feature-only revision. Inspect current IDs and expectedRequestDigest first.")
          +" Honor any replaceOriginal choice supplied by the user. Save a version to the project when the user wants to keep that version. Exact retries reuse the same child."
        :modelingInspect(action)?"Read a model recipe and its revision links. Supply componentId to read one exact component, or partId to page one visible part with its ordered join, cut and imprint tools. Omit both to page the entire recipe. Each tool records its zero-based feature index and toolIndex within that feature. Continue at nextOffset when present. Dimensions and offsets use metres."
        :action==="preview"?"Build a 3D OCCT preview. Profiles close implicitly and use 2D metre points, holes and arcs (zero-based edge and through point). profile_revolution takes [radius, axial] and defaults to 360 degrees about world Z. profile_sweep follows XYZ path.points with optional arcs, closure, miter corners and cubic beziers when available. profile_loft connects ordered profiles or tips, matching holes by order. Coaxial polygon lofts can use radial-faceted when supported. Use assembly for separate parts. With assemblyFeatures, ordered features join, cut or imprint targets using named tool components in the target's untransformed frame. Tool components stay editable in the recipe. Imprint partitions a cylinder or cone with the stencil without cutting material. With assemblyComponentColors, colorRgb sets part sRGB in the viewport and STEP. Use the revision link to update component recipes."
        :compute?"Run the independently hosted OCCT worker with bounded CPU and explicit units. For live viewing, call live.open first, show its viewerUrl to the user, then pass liveSessionId here. Returns an ephemeral credential-bound model receipt; use its bounded export read operation before expiry. No source drawing is changed."
        :modelingReadResult(action)?"Read a verified export window, the model's inline PNG, or the selectable component viewport pinned by the receipt."
          :"Read actual native CAD modeling capability or source identities under the exact current project/file authority. Modeling dimensions and source scale require explicit confirmation.",
      scope:"project",projectAccess:compute?"write":"read",resultAccess:"custom",resultRetention:"ephemeral",externalInteraction:false,
      allowedPrincipalSources:compute||modelingReadResult(action)||modelingInspect(action)?["verified_session","mcp_oauth"]:["verified_session","api_key","mcp_oauth"],
      ...(source(action)?{resourceRequired:true,resourceTypes:["upload-files"]}:{}),effect:compute?"compute":"read",execution:"sync",requiredPermissions:[],surfaces:["http","mcp"],
      sdk:{target:source(action)?"project_resource":"project",authority:{provider:CAD_MODELING_AUTHORITY_PROVIDER},requestPins:modelingPinMapping(action)},
      inputSchema:modelingInputSchema(action),outputSchema:modelingOutputSchema(action),
      ...(action==='preview'?{inputByteLimit:CAD_ASSEMBLY_INPUT_LIMIT}:{})},
      isReady:()=>Boolean(services.projects()&&services.auth()?.resolveObjectSecurityPrincipal&&(action==="cameraPathSample"||services.gateway||cadTransportConfigured())),
      authorize:(input,context)=>cadTimingRoot(cadModelingTimingRoot(action,"authorize"),()=>safe(async()=>{await prepare(action,input,context);if(compute||modelingReadResult(action)||modelingInspect(action))await modelingCredentialIdentity(context);})),
      authorizeTarget:(target,context)=>safe(async()=>{assertTarget(action,target,context);await authorizeModelingTarget(authority,context,policy(action));}),
      resolveSdkGrant:(target,requested,context)=>cadTimingRoot(cadModelingTimingRoot(action,"grant"),()=>safe(()=>grant(action,target,requested,context))),
      execute:(input,context)=>cadTimingRoot(cadModelingTimingRoot(action,"execute"),()=>safe(()=>execute(action,input,context))),
      authorizeResult:(input,data,context)=>cadTimingRoot(cadModelingTimingRoot(action,"authorizeResult"),()=>safe(async()=>{
        const previous=prepared.get(context),state=await prepare(action,input,context);
        // A matching prepared revision just refreshed this lease. Its separate
        // credential, parent receipt and live publication fences still follow.
        // Newly created leases and other actions retain their extra final check.
        if(!modelingRevise(action)||state!==previous)await state.lease.assertCurrent();
        if(modelingLiveOpen(action)){const identity=await modelingCredentialIdentity(context);await lives.authorizeOpen(data as Readonly<Record<string,unknown>>,{actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,
          projectId:context.access.projectId!,...(context.access.resourceId?{resourceId:context.access.resourceId,resourceType:context.access.resourceType}:{}),credential:identity.digest},readPlatformOperationFinalizerScope(context.access));}
        else if(modelingRelease(action)){const identity=await modelingCredentialIdentity(context);await results.authorizeRelease(data as Readonly<Record<string,unknown>>,context,identity.digest,source(action),readPlatformOperationFinalizerScope(context.access));}
        else if(compute){const identity=await modelingCredentialIdentity(context),opaque=readPlatformOperationFinalizerScope(context.access);
          await results.authorizeReceipt(data as Readonly<Record<string,unknown>>,context,identity.digest,source(action),opaque);if(opaque)await pendingPublishers.get(opaque)?.();}
        else if(modelingInspect(action)){const identity=await modelingCredentialIdentity(context),current=await results.inspect(input,context,identity.digest,source(action));
          if(cadDigest(current)!==cadDigest(data))return fail("The modeling inspection window changed.",409);}
        else if(modelingReadResult(action)){const identity=await modelingCredentialIdentity(context);
          if(input.format==="png"){await results.authorizeImage(input,data,context,identity.digest,source(action));return;}
          const current=input.format==="viewport"?await results.readViewport(input,context,identity.digest,source(action))
            :await results.read(input,context,identity.digest,source(action));
          if(cadDigest(current)!==cadDigest(data))return fail("The modeling export window changed.",409);}
      }))};
  });
}
