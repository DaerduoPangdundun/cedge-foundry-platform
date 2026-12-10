import type {McpCallToolResult,McpToolDefinition} from "#shared/mcp-protocol";
import {cadDigest} from "../cad/cad_source.js";
import {cadStepBodyFingerprint,parseCadSavedRevision,type CadSavedRevision} from "../cad/cad_saved_revision.js";
import {drawingFileKindForName} from "../cad/cad_drawing_repair_contract.js";
import {CAD_DRAFTING_CREATE} from "../cad/drafting/cad_drafting_contract.js";
import {CAD_MODELING_OPERATIONS} from "../cad/modeling/cad_modeling_operation_contract.js";
import {CAD_DELIVERY_META,CAD_DELIVERY_URI,CAD_SAVE_META,cadDeliveryUnavailable,parseCadDelivery,projectCadDelivery,readCadDeliveryBytes,readModelCadExport,
  type CadDeliveryAccess,type CadDeliveryLink,type CadExportReference} from "./platform_mcp_cad_delivery.js";
import {validateMcpSchema} from "./platform_mcp_schema_validation.js";
import {McpCadQueueBusyError} from "./platform_mcp_cad_queue.js";
import {callImportedDrawing} from "./platform_mcp_cad_imported_drawing.js";
import {callImportedStep} from "./platform_mcp_cad_imported_step.js";
import {STEP_VIEWPORT_DELTA_ENCODING} from "./platform_mcp_step_viewport.js";

export const CAD_REOPEN_TOOL="cedge_open_saved_cad";
export const CAD_SAVED_ORIGIN_META="cedge/cadSavedOrigin";
export const cadReopenToolDefinition:McpToolDefinition={name:CAD_REOPEN_TOOL,title:"Continue editing a saved CAD revision",
  description:"Resume a saved CAD revision from its project file URI. Edited DXF and DWG return continuation.targets. Repaired STEP can return continuation.bodyId when the last changed solid is verified, or continuation.bodySplit with all verified pieces after a solid split. Saved STEP face edits can also return continuation.faceIds and a supported continuation.faceOffsetMode. A closed-profile split can add continuation.regionFaceId for the inside patch. A cylindrical split marks its band faces with continuation.cylinderSplit. Edge finish removal can return continuation.edgeIds for restored sharp edges. Resized fillets and chamfers can return continuation.edgeFinishKind with their face IDs and continuation.edgeFinishSetbacks for independent chamfer distances. Use the returned STEP URI and hashes to inspect those faces or edges before editing. An authored assembly returns continuation.componentId when the last edited part is verified. For saved STEP files set defer to true, then pass the returned jobId with the same URI when pending. Authored CAD revisions restore their modeling or drafting recipes.",
  inputSchema:{type:"object",required:["uri"],additionalProperties:false,properties:{uri:{type:"string",maxLength:8192,pattern:"^foundry://cad-downloads/v1/"},
    presentation:{type:"string",enum:["app-viewport"]},viewportEncoding:{type:"string",enum:[STEP_VIEWPORT_DELTA_ENCODING]},
    defer:{const:true},jobId:{type:"string",pattern:"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$"}}},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
  _meta:{ui:{resourceUri:CAD_DELIVERY_URI,visibility:["model","app"]},"openai/outputTemplate":CAD_DELIVERY_URI,"openai/widgetAccessible":true}};

export const cadSavedEdit=(link:CadDeliveryLink,kind?:CadSavedRevision["kind"])=>({operation:CAD_REOPEN_TOOL,arguments:{uri:link.uri},
  ...(kind==="step-repair"?{background:true as const}:{})});

const record=(value:unknown):Record<string,unknown>=>value && typeof value==="object" && !Array.isArray(value)?value as Record<string,unknown>:{};

function pinNativeSourceRecipe(proof:Record<string,unknown>) {
  const recipe=record(proof.sourceParameters), source=record(proof.source);
  if (recipe.fileId!==source.fileId || recipe.sourceSha256!==source.sourceSha256 || !Array.isArray(recipe.selections)
      || !Array.isArray(source.snapshots) || source.snapshots.length!==recipe.selections.length) throw cadDeliveryUnavailable();
  const snapshots=new Map(source.snapshots.map(item=>{const snapshot=record(item);return [snapshot.entityId,snapshot];}));
  const selections=recipe.selections.map(item=>{
    const selected=record(item), snapshot=snapshots.get(selected.entityId);
    if (!snapshot || typeof snapshot.snapshotId!=="string" || !/^[a-f0-9]{64}$/u.test(snapshot.snapshotId)
        || snapshot.handle!==selected.handle || snapshot.fingerprint!==selected.fingerprint
        || (selected.expectedSnapshotId!==undefined && selected.expectedSnapshotId!==snapshot.snapshotId)) throw cadDeliveryUnavailable();
    return {...selected,expectedSnapshotId:snapshot.snapshotId};
  });
  return {...recipe,selections};
}

/** Read the semantic source from the same authorized native output as the exported drawing or model. */
export async function captureCadSavedRevision(reference:CadExportReference,access:CadDeliveryAccess,signal?:AbortSignal) {
  const common={version:1,fileSha256:reference.sha256};
  if (reference.kind==="step-repair") {
    if (!access.repairedStepRevision) return undefined;
    const revision=parseCadSavedRevision(await access.repairedStepRevision(reference,signal),reference.sha256);
    if (revision?.kind!=="step-repair") throw cadDeliveryUnavailable();
    return revision;
  }
  if (reference.kind==="drawing-repair") {
    if (!access.repairedDrawingRevision) return undefined;
    const revision=parseCadSavedRevision(await access.repairedDrawingRevision(reference,signal),reference.sha256);
    if (revision?.kind!=="drawing-repair") throw cadDeliveryUnavailable();
    return revision;
  }
  if (reference.kind==="draft-export") {
    if (!access.draftRecipe) return undefined;
    const recipe=await access.draftRecipe(reference,signal);
    const saved=parseCadSavedRevision({...common,kind:"draft",recipe},reference.sha256);
    if (!saved) throw cadDeliveryUnavailable();
    return saved;
  }
  if (!reference.checkpoint) return undefined;
  const {expectedModelingRuntimeSha256,expectedCatalogSha256,expectedUnitPolicySha256,expectedEngineRevision}=reference.input;
  const proof=record(JSON.parse((await readModelCadExport(reference,access,"provenance",signal)).toString("utf8")));
  if (record(proof.stepInspection).stepSha256!==reference.sha256 || record(proof.runtime).nativeRuntimeSha256!==expectedModelingRuntimeSha256) {
    throw cadDeliveryUnavailable();
  }
  const {resourceId,resourceType}=reference.scope;
  const saved=resourceId && resourceType
    ? parseCadSavedRevision({...common,kind:"source-model",resourceId,resourceType,recipe:pinNativeSourceRecipe(proof),parametersSha256:proof.parametersSha256,
      pins:{expectedModelingRuntimeSha256,expectedCatalogSha256,expectedUnitPolicySha256,expectedEngineRevision}},reference.sha256)
    : parseCadSavedRevision({...common,kind:"model",recipe:JSON.parse((await readModelCadExport(reference,access,"parameters",signal)).toString("utf8")),
      parametersSha256:proof.parametersSha256,focusComponentId:proof.focusComponentId,pins:{expectedModelingRuntimeSha256}},reference.sha256);
  if (!saved || (saved.kind==="source-model")!==(reference.operation===CAD_MODELING_OPERATIONS.sourceResult)) throw cadDeliveryUnavailable();
  return saved;
}

type CadEditScope={projectId:string;resourceId?:string;resourceType?:string};
const failed=(text:string):McpCallToolResult=>({isError:true,content:[{type:"text",text}],structuredContent:{kind:"foundry_cad_reopen_failed",ok:false}});

function restoreSavedRecipe(revision:Exclude<CadSavedRevision,{kind:"drawing-repair"|"step-repair"}>,projectId:string) {
  // The saved runtime identities are provenance. A new authorized invocation
  // resolves the current runtime and verifies the immutable recipe again.
  if(revision.kind==="draft") {
    const {expectedEngineRevision:_engine,...input}=revision.recipe;
    return {operation:CAD_DRAFTING_CREATE,scope:{projectId},input};
  }
  if(revision.kind==="model")return {operation:CAD_MODELING_OPERATIONS.preview,scope:{projectId},input:revision.recipe};
  const {expectedCatalogSha256,expectedUnitPolicySha256}=revision.pins;
  const selections=revision.recipe.selections.map(({expectedSnapshotId:_snapshot,...entity})=>entity);
  return {operation:CAD_MODELING_OPERATIONS.fromSource,scope:{projectId,resourceId:revision.resourceId,resourceType:revision.resourceType},
    input:{...revision.recipe,selections,expectedCatalogSha256,expectedUnitPolicySha256}};
}

export async function reopenSavedCad(value:unknown,access:CadDeliveryAccess,
  build:(name:string,scope:CadEditScope,input:Record<string,unknown>,signal?:AbortSignal)=>Promise<McpCallToolResult>,signal?:AbortSignal):Promise<McpCallToolResult> {
  if (!access.savedRevision || !validateMcpSchema(cadReopenToolDefinition.inputSchema,value).valid) return failed("请选择要继续修改的项目 CAD 文件。");
  const {uri,presentation,viewportEncoding,defer,jobId}=value as {uri:string;presentation?:"app-viewport";
    viewportEncoding?:typeof STEP_VIEWPORT_DELTA_ENCODING;defer?:true;jobId?:string};
  if(defer&&jobId)return failed("请使用原任务编号查询恢复进度。");
  try {
    const reference=parseCadDelivery(uri);
    if (reference.kind!=="project-file") return failed("请选择项目中已保存的 CAD 文件。");
    const revision=await access.savedRevision(reference,signal,"before-native-import");
    if (!revision) return failed("此 CAD 文件没有可恢复的编辑记录，或当前连接无权访问该版本。");
    const original=projectCadDelivery({fileId:reference.fileId,fileName:reference.name,sha256:reference.sha256,sizeBytes:reference.sizeBytes,
      mimeType:reference.mimeType},reference.scope);
    if (!original || original.uri!==uri) throw cadDeliveryUnavailable();
    const origin={file:original,edit:cadSavedEdit(original,revision.kind),scope:reference.scope,fileId:reference.fileId,sourceSha256:reference.sha256};
    const revisionSha256=cadDigest(revision);
    const current=async(checkSignal?:AbortSignal)=>cadDigest(await access.savedRevision!(reference,checkSignal)??null)===revisionSha256;
    if((defer||jobId)&&original.mimeType!=="model/step")return failed("请选择已保存的 STEP 版本恢复后台任务。");
    if (revision.kind==="step-repair") {
      const result=await callImportedStep({uri,...(presentation?{presentation,viewportEncoding}:{}),defer,jobId},access,signal);
      if (result.isError) return result;
      const data=record(result.structuredContent);
      if(data.uri===uri&&data.kind==="foundry_cad_step_open_pending")return {...result,
        structuredContent:{...data,reopen:true},_meta:{...result._meta,[CAD_SAVED_ORIGIN_META]:origin}};
      if (data.uri!==uri || data.stepSha256!==reference.sha256 || !await current(signal)) throw cadDeliveryUnavailable();
      const {target,operation,parentSourceSha256}=revision;
      const sameRuntime=data.nativeRuntimeSha256===revision.runtimeSha256;
      const bodies=Array.isArray(data.bodies)?data.bodies.map(record):[];
      const body=target&&bodies.find(body=>body.id===target.bodyId);
      const hit=target&&body&&sameRuntime&&cadStepBodyFingerprint(body.geometry)===target.geometrySha256;
      const savedSplit=operation==="split-body-plane"&&sameRuntime&&data.stepBodySplitEdits===true?revision.bodySplit:undefined;
      const bodySplit=savedSplit&&savedSplit.pieces.every(piece=>{
        const matches=bodies.filter(body=>body.id===piece.bodyId);
        return matches.length===1&&cadStepBodyFingerprint(matches[0]!.geometry)===piece.geometrySha256;
      })?{...savedSplit,pieces:savedSplit.pieces.map(({geometrySha256:_fingerprint,...piece})=>piece)}:undefined;
      const supportsFaces=operation==="offset-face"&&data.stepFaceOffsetEdits===true
        ||operation==="offset-faces"&&data.stepMultiFaceOffsetEdits===true
        ||operation==="edit-surface"&&data.stepSurfaceEdits===true
        ||operation==="replace-face"&&data.stepFaceReplaceEdits===true
        ||operation==="extrude-directional"&&data.stepDirectionalExtrusionEdits===true
          &&(!target?.extrusionToPlane||data.stepExtrusionToPlaneEdits===true)
          &&(!target?.extrusionToInclinedPlane||data.stepExtrusionToInclinedPlaneEdits===true)
        ||operation==="merge-faces"&&data.stepFaceMergeEdits===true
        ||operation==="align-body-to-face"&&data.stepFaceAlignmentEdits===true
        ||operation==="resize-edge-finish"&&data.stepEdgeFinishResizeEdits===true
          &&(!target?.edgeFinishSetbacks||data.stepChamferSetbackEdits===true)
        ||operation==="split-face"&&data.stepFaceSplitEdits===true&&(!target?.regionFaceId||data.stepFaceSplitProfileEdits===true)
          &&(!target?.cylinderSplit||data.stepFaceSplitCylinderEdits===true)
        ||operation==="resize-cylinder"&&data.stepDiameterEdits===true&&data.stepCylinderRangeEdits===true;
      // The saved topology IDs identify these exact bytes on this runtime. The client can select them through pinned inspection.
      const faceIds=hit&&supportsFaces?target.faceIds:undefined;
      const edgeIds=hit&&operation==="remove-edge-finish"&&data.stepEdgeFinishRemovalEdits===true?target.edgeIds:undefined;
      const regionFaceId=faceIds?target?.regionFaceId:undefined;
      const cylinderSplit=faceIds?target?.cylinderSplit:undefined;
      const edgeFinishKind=faceIds?target?.edgeFinishKind:undefined;
      const edgeFinishSetbacks=faceIds?target?.edgeFinishSetbacks:undefined;
      const savedAlignment=faceIds&&operation==="align-body-to-face"?target?.alignmentTarget:undefined;
      const alignmentTarget=savedAlignment&&bodies.some(body=>body.id===savedAlignment.bodyId&&
        cadStepBodyFingerprint(body.geometry)===savedAlignment.geometrySha256)?{bodyId:savedAlignment.bodyId,faceId:savedAlignment.faceId}:undefined;
      const mode=faceIds&&operation==="offset-face"?target?.faceOffsetMode:undefined;
      const supportsMode=mode==="fillets"&&data.stepFaceOffsetFilletEdits===true||mode==="facets"&&data.stepFaceOffsetFacetEdits===true;
      const continuation={operation,parentSourceSha256,...(bodySplit?{bodySplit}:hit?{bodyId:target.bodyId}:{selectionRequired:true}),
        ...(faceIds?{faceIds}:{}),...(edgeIds?{edgeIds}:{}),...(regionFaceId?{regionFaceId}:{}),
        ...(cylinderSplit?{cylinderSplit}:{}),...(edgeFinishKind?{edgeFinishKind}:{}),...(edgeFinishSetbacks?{edgeFinishSetbacks}:{}),
        ...(supportsMode?{faceOffsetMode:mode}:{}),...(alignmentTarget?{alignmentTarget}:{})};
      return {...result,structuredContent:{...data,continuation},
        _meta:{...result._meta,[CAD_SAVED_ORIGIN_META]:origin}};
    }
    if (revision.kind==="drawing-repair") {
      if (!drawingFileKindForName(reference.name)) throw cadDeliveryUnavailable();
      const target=revision.targets[0];
      const result=await callImportedDrawing({operation:"inspect",uri,sourceSha256:reference.sha256,deferPreview:true,
        ...(target?{handle:target.handle}:{})},access,signal);
      if (result.isError) return result;
      const data=record(result.structuredContent);
      const entities=Array.isArray(data.entities)?data.entities:[];
      const verified=!target||entities.some(value=>{
        const entity=record(value);
        return entity.handle===target.handle&&entity.fingerprint===target.fingerprint
          && (target.vertexIndex===undefined||typeof entity.vertexCount==="number"&&target.vertexIndex<entity.vertexCount);
      });
      if (data.uri!==uri||data.sourceSha256!==reference.sha256||!verified||!await current(signal))
        return failed("保存版本的图元已无法核对，请重新打开图纸选择修改位置。");
      return {...result,structuredContent:{...data,continuation:{parentSourceSha256:revision.parentSourceSha256,targets:revision.targets,
        ...(revision.selectionRegion?{selectionRegion:revision.selectionRegion}:{})}},
        _meta:{...result._meta,[CAD_SAVED_ORIGIN_META]:origin}};
    }
    const restore=async(buildSignal?:AbortSignal):Promise<McpCallToolResult>=>{
      if(access.verifyProjectFile)await access.verifyProjectFile(reference,buildSignal);
      else await readCadDeliveryBytes(reference,access,buildSignal);
      const {operation,scope,input}=restoreSavedRecipe(revision,reference.scope.projectId);
      const result=await build(operation,scope,input,buildSignal);
      if(result.isError)return result;
      const envelope=record(result.structuredContent?.result),data=record(envelope.data);
      const ready=revision.kind==="draft"?record(data.artifact).sha256===reference.sha256:data.parametersSha256===revision.parametersSha256;
      const opened=record(result._meta?.[CAD_DELIVERY_META]).uri;
      if(!ready||typeof opened!=="string"||!await current(buildSignal))
        return failed("项目文件或原始设计不再匹配。请重新选择要修改的版本。");
      const componentId=revision.kind==="model"?revision.focusComponentId:undefined;
      const viewport=record(data.componentViewport);
      const restoredData=revision.kind==="source-model"?{...data,sourceParameters:pinNativeSourceRecipe(data)}
        :componentId?{...data,continuation:{componentId},
          ...(typeof viewport.operation==="string"?{componentViewport:{...viewport,focusComponentId:componentId}}:{})}:data;
      const structuredContent=restoredData===data?result.structuredContent:{...result.structuredContent,result:{...envelope,data:restoredData}};
      const {[CAD_SAVE_META]:_save,...meta}=result._meta??{};
      return {...result,structuredContent,content:result.content.filter(item=>item.type!=="resource_link"||item.uri!==opened).concat(original),
        _meta:{...meta,[CAD_SAVED_ORIGIN_META]:origin}};
    };
    if(defer||jobId){
      if(!access.savedModelReopen||revision.kind==="draft")return failed("当前连接无法在后台恢复该模型。");
      const state=jobId?await access.savedModelReopen.read(reference,revisionSha256,jobId,signal)
        :await access.savedModelReopen.start(reference,revisionSha256,restore,signal);
      if(!state)return failed("恢复任务已失效。请重新打开模型。");
      if("content" in state)return state;
      return {content:[{type:"text",text:"正在恢复模型，可以用任务编号查询进度。"}],
        structuredContent:{kind:"foundry_cad_saved_model_open_pending",ok:true,uri,jobId:state.jobId,retryAfterMs:2000},
        _meta:{[CAD_SAVED_ORIGIN_META]:origin}};
    }
    return await restore(signal);
  } catch(error) {
    signal?.throwIfAborted();
    if(error instanceof McpCadQueueBusyError)throw error;
    return failed("暂时无法恢复此 CAD 版本。请检查项目权限或重试。");
  }
}
