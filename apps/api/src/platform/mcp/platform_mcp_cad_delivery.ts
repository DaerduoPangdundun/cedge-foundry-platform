import {createHash, randomUUID} from "node:crypto";
import {CAD_DWG_REPAIR_MAX_BYTES} from "#shared/cad-drawing-repair-limits";
import type {CadImportedStepFacePage,CadImportedStepAllFacePage,CadImportedStepFaceQuery,CadImportedStepEdgePage,CadImportedStepEdgeQuery} from "#shared/cad-model-preview";
import type {CadStepChamferSetbackInspection,CadStepChamferSetbackQuery,CadStepFaceDistanceQuery,CadStepFaceDistanceResult,CadStepFindFacesNearPointQuery,CadStepFindFacesNearPointResult,
  CadStepFindEdgesNearPointQuery,CadStepFindEdgesNearPointResult} from "#shared/cad-profile";
import type {McpCallToolResult} from "#shared/mcp-protocol";
import {z} from "zod";
import {cadDigest} from "../cad/cad_source.js";
import {CAD_DRAFTING_LIMITS,cadDraftingCreateSchema,type CadDraftingCreateInput} from "../cad/drafting/cad_drafting_contract.js";
import type {renderCadSceneImage} from "../cad/cad_drawing_image.js";
import type {CadPreviewRegion} from "../cad/cad_preview_svg.js";
import type {CadSavedRevision} from "../cad/cad_saved_revision.js";
import type {CadImportedStepEdit,CadImportedStepImage,CadImportedStepPending,CadImportedStepReceipt,ImportedStepSpecialist} from "./platform_mcp_cad_imported_step.js";
import type {StepViewportAsset,StepViewportIdentity} from "./platform_mcp_step_viewport.js";
import type {CadDrawingMutation,CadDrawingRepairAction,CadDrawingRepairFormat} from "../cad/cad_drawing_repair_contract.js";
import type {CadImportedDrawingPending,CadImportedDrawingPreviewStatus,CadImportedDrawingReceipt} from "./platform_mcp_cad_imported_drawing.js";
import {CAD_IMPORTED_STEP_MAX_BYTES} from "../cad/modeling/cad_modeling_contract.js";
import {CAD_MODELING_CHUNK_BYTES} from "../cad/modeling/cad_modeling_operation_contract.js";

export const CAD_DELIVERY_MAX_BYTES = 8 * 1024 * 1024;
const CAD_DELIVERY_VERSION = 72;
export const CAD_DELIVERY_URI = `ui://cedge/cad-file-v${CAD_DELIVERY_VERSION}.html`;
export const CAD_DELIVERY_LEGACY_URIS = Array.from({length:CAD_DELIVERY_VERSION-1},
  (_,index)=>`ui://cedge/cad-file-v${index+1}.html`);
export const CAD_DELIVERY_META = "cedge/cadFile";
export const CAD_SAVE_META = "cedge/cadSave";
export const CAD_MODEL_REVISION_META = "cedge/cadModelRevision";
export const CAD_MODEL_PREVIEW_META = "cedge/cadModelPreview";
export const CAD_MODEL_VIEWPORT_META = "cedge/cadModelViewport";
export const CAD_MODEL_VIEWPORT_PAGE_META = "cedge/cadModelViewportPage";

const id = z.string().min(1).max(512);
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
const fileName = z.string().min(1).max(255).regex(/^[^/\\\u0000-\u001f\u007f]+\.(dwg|dxf|step|stp)$/iu);
const modelRead = z.enum(["platform.cad.modeling.result.read.v1", "platform.cad.modeling.source.result.read.v1"]);
const projectScope = z.object({projectId:id,resourceId:id.optional(),resourceType:id.optional()}).strict()
  .refine(scope=>Boolean(scope.resourceId)===Boolean(scope.resourceType));
const fileFields = {
  name:fileName,sha256:sha,sizeBytes:z.number().int().min(1).max(CAD_DELIVERY_MAX_BYTES),
  mimeType:z.string().min(1).max(150).regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/iu),
};
const draftReferenceSchema = z.object({...fileFields,kind:z.literal("draft-export"),scope:z.object({projectId:id}).strict(),draftId:z.uuid()}).strict();
const modelExportIdentity=z.strictObject({sha256:sha,sizeBytes:fileFields.sizeBytes});
const modelCheckpoint=z.strictObject({parameters:modelExportIdentity,provenance:modelExportIdentity});
const importedStepSize=z.number().int().min(1).max(CAD_IMPORTED_STEP_MAX_BYTES);
const drawingDeliverySize=z.number().int().min(1).max(CAD_DWG_REPAIR_MAX_BYTES);
const isDwg=(file:{name:string;mimeType:string})=>/\.dwg$/iu.test(file.name)&&file.mimeType==="image/vnd.dwg";
const referenceSchema = z.union([
  z.object({...fileFields,sizeBytes:drawingDeliverySize,kind:z.literal("project-file"),scope:z.object({projectId:id,resourceId:id,resourceType:z.literal("upload-files")}).strict(),
    fileId:id}).strict().refine(file=>file.sizeBytes<=CAD_DELIVERY_MAX_BYTES||isDwg(file)||
      file.sizeBytes<=CAD_IMPORTED_STEP_MAX_BYTES&&/\.(step|stp)$/iu.test(file.name)&&file.mimeType==="model/step"),
  z.object({...fileFields,kind:z.literal("step-export"),scope:projectScope,operation:modelRead,
    input:z.record(z.string(),z.union([z.string().max(512),z.number().finite()])),checkpoint:modelCheckpoint.optional()}).strict(),
  draftReferenceSchema,
  z.strictObject({...fileFields,sizeBytes:importedStepSize,kind:z.literal("step-repair"),mimeType:z.literal("model/step"),scope:z.strictObject({projectId:id}),repairId:z.uuid()}),
  z.strictObject({...fileFields,sizeBytes:drawingDeliverySize,name:fileName.regex(/\.(dwg|dxf)$/iu),kind:z.literal("drawing-repair"),
    mimeType:z.enum(["image/vnd.dxf","image/vnd.dwg"]),scope:z.strictObject({projectId:id}),repairId:z.uuid()})
    .refine(file=>cadFileMime(file.name,undefined)===file.mimeType&&(file.sizeBytes<=CAD_DELIVERY_MAX_BYTES||isDwg(file))),
]);
export type CadDeliveryReference = z.infer<typeof referenceSchema>;
export type CadProjectFile = Extract<CadDeliveryReference,{kind:"project-file"}>;
export type CadStepExport = Extract<CadDeliveryReference,{kind:"step-export"}>;
export type CadDraftExport = Extract<CadDeliveryReference,{kind:"draft-export"}>;
export type CadStepRepair = Extract<CadDeliveryReference,{kind:"step-repair"}>;
export type CadDrawingRepair = Extract<CadDeliveryReference,{kind:"drawing-repair"}>;
export type CadExportReference = CadStepExport | CadDraftExport | CadStepRepair | CadDrawingRepair;
export type CadDeliveryLink = {type:"resource_link";uri:string;name:string;mimeType:string;size:number};
const prefix = "foundry://cad-downloads/v1/";
const object = (value:unknown):Record<string,unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string,unknown> : {};

export function cadDeliveryUnavailable() {
  return Object.assign(new Error("This CAD file or its current download authority is unavailable."), {code:-32002});
}

function link(reference:CadDeliveryReference):CadDeliveryLink {
  const key = Buffer.from(JSON.stringify(reference), "utf8").toString("base64url");
  return {type:"resource_link",uri:`${prefix}${key}/${encodeURIComponent(reference.name)}`,
    name:reference.name,mimeType:reference.mimeType,size:reference.sizeBytes};
}

export function repairCadDelivery(reference:CadStepRepair|CadDrawingRepair):CadDeliveryLink {
  return link(referenceSchema.parse(reference));
}

export function cadRepairFileName(source:Pick<CadProjectFile,"name"|"sha256">,sha256:string,extension:"step"|"dwg"|"dxf") {
  const stem=source.name.replace(/\.(?:step|stp|dwg|dxf)$/iu,"");
  const previous=`-repair-${source.sha256.slice(0,12)}`;
  // The suffix must match the current file before treating it as a saved revision name.
  const base=stem.endsWith(previous)?stem.slice(0,-previous.length).replace(/(?:-repair-[a-f0-9]{12})+$/u,""):stem;
  return Array.from(base||stem).slice(0,112).join("")+`-repair-${sha256.slice(0,12)}.${extension}`;
}

function cadFileMime(name:unknown, mime:unknown) {
  if (typeof name !== "string") return undefined;
  if (/\.(stp|step)$/iu.test(name)) return "model/step";
  if (/\.dwg$/iu.test(name)) return "image/vnd.dwg";
  if (/\.dxf$/iu.test(name)) return "image/vnd.dxf";
  return mime;
}

export function projectCadDelivery(file:Record<string,unknown>,scope:Record<string,unknown>) {
  const reference = referenceSchema.safeParse({kind:"project-file",
    scope:{projectId:scope.projectId,resourceId:scope.resourceId,resourceType:scope.resourceType},
    fileId:file.fileId,name:file.fileName,sha256:file.sha256,sizeBytes:file.sizeBytes,mimeType:cadFileMime(file.fileName,file.mimeType)});
  return reference.success ? link(reference.data) : undefined;
}

const modelNames = new Set([
  "platform.cad.modeling.preview.v1",
  "platform.cad.modeling.from-source.v1",
  "platform.cad.modeling.result.revise.v1",
  "platform.cad.modeling.source.result.revise.v1",
]);
export function isCadDeliveryModelOperation(name:string) {return modelNames.has(name);}

/** The exact scope and read/compute descriptors survive host remounts and later turns. */
export function modelCadRevision(data:unknown, scope:unknown) {
  const receipt=object(data), inspect=object(receipt.inspect), revise=object(receipt.revise);
  const parsedScope=projectScope.safeParse(scope);
  if (!parsedScope.success || typeof receipt.modelId!=="string" || !sha.safeParse(receipt.requestDigest).success) return undefined;
  const source=Boolean(parsedScope.data.resourceId);
  if (inspect.operation!==(source?"platform.cad.modeling.source.result.inspect.v1":"platform.cad.modeling.result.inspect.v1")
      || revise.operation!==(source?"platform.cad.modeling.source.result.revise.v1":"platform.cad.modeling.result.revise.v1")) return undefined;
  const pins={modelId:receipt.modelId,expectedRequestDigest:receipt.requestDigest};
  if (![inspect,revise].every(descriptor => {
    const args=object(descriptor.arguments);
    return args.modelId===pins.modelId && args.expectedRequestDigest===pins.expectedRequestDigest;
  })) return undefined;
  return {...pins,scope:parsedScope.data,inspect:{operation:inspect.operation,arguments:object(inspect.arguments)},
    revise:{operation:revise.operation,arguments:{...object(revise.arguments),replaceOriginal:false}}};
}

export function modelCadDelivery(data:unknown,scope:unknown) {
  const receipt = object(data);
  if (receipt.kind!=="cad_modeling_preview_receipt") return undefined;
  const exports=(Array.isArray(receipt.exports) ? receipt.exports : []).map(object);
  const step=exports.find(item=>item.format==="step");
  if (!step) return undefined;
  const {offset:_offset,limit:_limit,...input} = object(step.arguments);
  if (input.modelId!==receipt.modelId || input.format!=="step" || input.expectedArtifactSha256!==step.sha256) return undefined;
  const {projectId,resourceId,resourceType}=object(scope);
  const name=typeof step.sha256==="string"?`model-${step.sha256.slice(0,8)}.step`:"model.step";
  const artifact=(format:string)=>{
    const found=exports.find(item=>item.format===format && item.operation===step.operation);
    const args=object(found?.arguments);
    return found && args.modelId===input.modelId && args.format===format && args.expectedArtifactSha256===found.sha256
      ? {sha256:found.sha256,sizeBytes:found.sizeBytes}:undefined;
  };
  const checkpoint=modelCheckpoint.safeParse({parameters:artifact("parameters"),provenance:artifact("provenance")});
  const reference = referenceSchema.safeParse({kind:"step-export",scope:{projectId,resourceId,resourceType},name,sha256:step.sha256,mimeType:"model/step",
    sizeBytes:step.sizeBytes,operation:step.operation,input,...(checkpoint.success?{checkpoint:checkpoint.data}:{})});
  return reference.success ? link(reference.data) : undefined;
}

export function isCadDeliveryUri(uri:unknown):uri is string {return typeof uri === "string" && uri.startsWith(prefix);}

export function parseCadDelivery(uri:string):CadDeliveryReference {
  if (uri.length>8192) throw cadDeliveryUnavailable();
  try {
    const parts = uri.slice(prefix.length).split("/");
    if (parts.length!==2 || !/^[A-Za-z0-9_-]+$/u.test(parts[0]!)) throw cadDeliveryUnavailable();
    const reference = referenceSchema.parse(JSON.parse(Buffer.from(parts[0]!, "base64url").toString("utf8")));
    if (link(reference).uri!==uri) throw cadDeliveryUnavailable();
    return reference;
  } catch {throw cadDeliveryUnavailable();}
}

export interface CadDeliveryAccess {
  projectFile(reference:CadProjectFile,signal?:AbortSignal):Promise<Buffer>;
  verifyProjectFile?(reference:CadProjectFile,signal?:AbortSignal):Promise<void>;
  stepWindow(reference:CadStepExport,offset:number,signal?:AbortSignal):Promise<unknown>;
  fixedStepWindows?:true;
  canReadProjectFile?(reference:CadProjectFile,signal?:AbortSignal):Promise<boolean>;
  registerDraft?(receipt:unknown,input:unknown,signal?:AbortSignal):Promise<CadDeliveryLink|undefined>;
  draftFile?(reference:CadDraftExport,signal?:AbortSignal):Promise<Buffer>;
  draftRecipe?(reference:CadDraftExport,signal?:AbortSignal):Promise<CadDraftingCreateInput>;
  savedRevision?(reference:CadProjectFile,signal?:AbortSignal,phase?:"before-native-import"):Promise<CadSavedRevision|undefined>;
  savedModelReopen?:{
    start(reference:CadProjectFile,revisionSha256:string,build:(signal:AbortSignal)=>Promise<McpCallToolResult>,signal?:AbortSignal):Promise<{jobId:string}>;
    read(reference:CadProjectFile,revisionSha256:string,jobId:string,signal?:AbortSignal):Promise<{jobId:string}|McpCallToolResult|undefined>;
  };
  draftPreview?(reference:CadDraftExport,signal?:AbortSignal):Promise<Awaited<ReturnType<typeof renderCadSceneImage>> & {sceneSha256:string}>;
  importedStepAvailable?(projectId:string,signal?:AbortSignal):Promise<boolean>;
  importedStep?(reference:CadProjectFile|CadStepRepair,edit:CadImportedStepEdit|undefined,signal?:AbortSignal,presentation?:"app-viewport"):Promise<CadImportedStepReceipt>;
  importedStepFaces?(reference:CadProjectFile|CadStepRepair,query:CadImportedStepFaceQuery,signal?:AbortSignal):Promise<CadImportedStepFacePage|CadImportedStepAllFacePage>;
  importedStepFindFacesNearPoint?(reference:CadProjectFile|CadStepRepair,query:CadStepFindFacesNearPointQuery,signal?:AbortSignal):
    Promise<CadStepFindFacesNearPointResult&{nativeRuntimeSha256:string}>;
  importedStepFindEdgesNearPoint?(reference:CadProjectFile|CadStepRepair,query:CadStepFindEdgesNearPointQuery,signal?:AbortSignal):
    Promise<CadStepFindEdgesNearPointResult&{nativeRuntimeSha256:string}>;
  importedStepFaceDistance?(reference:CadProjectFile|CadStepRepair,query:CadStepFaceDistanceQuery,signal?:AbortSignal):
    Promise<CadStepFaceDistanceResult&{nativeRuntimeSha256:string}>;
  importedStepEdges?(reference:CadProjectFile|CadStepRepair,query:CadImportedStepEdgeQuery,signal?:AbortSignal):Promise<CadImportedStepEdgePage>;
  importedStepChamferSetbacks?(reference:CadProjectFile|CadStepRepair,query:CadStepChamferSetbackQuery,signal?:AbortSignal)
    :Promise<CadStepChamferSetbackInspection&{nativeRuntimeSha256:string}>;
  startImportedStepJob?(reference:CadProjectFile|CadStepRepair,edit:CadImportedStepEdit|undefined,signal?:AbortSignal,presentation?:"app-viewport"):Promise<CadImportedStepPending>;
  readImportedStepJob?(reference:CadProjectFile|CadStepRepair,jobId:string,signal?:AbortSignal,presentation?:"app-viewport",specialist?:ImportedStepSpecialist):Promise<CadImportedStepPending|CadImportedStepReceipt|undefined>;
  importedStepViewport?(reference:CadProjectFile|CadStepRepair,target:StepViewportIdentity,signal?:AbortSignal):Promise<StepViewportAsset|undefined>;
  importedStepImage?(reference:CadProjectFile|CadStepRepair,target:StepViewportIdentity,signal?:AbortSignal):Promise<CadImportedStepImage|undefined>;
  repairedStepFile?(reference:CadStepRepair,signal?:AbortSignal):Promise<Buffer>;
  repairedStepRevision?(reference:CadStepRepair,signal?:AbortSignal):Promise<Extract<CadSavedRevision,{kind:"step-repair"}>>;
  importedDrawingFormats?(projectId:string,signal?:AbortSignal):Promise<CadDrawingRepairFormat[]>;
  importedDrawing?(reference:CadProjectFile|CadDrawingRepair,action:CadDrawingRepairAction,signal?:AbortSignal,presentation?:"app-vector",deferPreview?:true):Promise<CadImportedDrawingReceipt>;
  startImportedDrawingJob?(reference:CadProjectFile|CadDrawingRepair,action:CadDrawingMutation,signal?:AbortSignal,presentation?:"app-vector"):Promise<CadImportedDrawingPending>;
  readImportedDrawingJob?(reference:CadProjectFile|CadDrawingRepair,jobId:string,signal?:AbortSignal):Promise<CadImportedDrawingPending|CadImportedDrawingReceipt>;
  importedDrawingPreview?(reference:CadProjectFile|CadDrawingRepair,signal?:AbortSignal,presentation?:"app-vector",retry?:true,
    region?:CadPreviewRegion):Promise<CadImportedDrawingPreviewStatus>;
  repairedDrawingFile?(reference:CadDrawingRepair,signal?:AbortSignal):Promise<Buffer>;
  repairedDrawingRevision?(reference:CadDrawingRepair,signal?:AbortSignal):Promise<Extract<CadSavedRevision,{kind:"drawing-repair"}>>;
}

export async function readModelCadExport(reference:CadStepExport,access:CadDeliveryAccess,format:"step"|"parameters"|"provenance",signal?:AbortSignal) {
  signal?.throwIfAborted();
  const artifact=format==="step"?reference:reference.checkpoint?.[format];
  if (!artifact) throw cadDeliveryUnavailable();
  const artifactSha256=artifact.sha256;
  const read={...reference,input:{...reference.input,format,expectedArtifactSha256:artifactSha256}};
  const content=Buffer.allocUnsafe(artifact.sizeBytes);
  async function copyWindow(offset:number,expectedEnd?:number) {
    signal?.throwIfAborted();
    const window=object(await access.stepWindow(read,offset,signal));
    signal?.throwIfAborted();
    if (window.kind!=="cad_modeling_export_chunk" || window.modelId!==reference.input.modelId || window.format!==format ||
        window.encoding!=="base64" || window.sha256!==artifactSha256 || window.totalBytes!==content.length ||
        window.offset!==offset || typeof window.content!=="string" || window.content.length>65536) throw cadDeliveryUnavailable();
    const part=Buffer.from(window.content,"base64"), end=offset+part.length;
    if (part.length===0 || part.length!==window.returnedBytes || end>content.length ||
        (expectedEnd!==undefined && end!==expectedEnd) ||
        window.nextOffset!==(end===content.length?null:end) || window.eof!==(end===content.length)) throw cadDeliveryUnavailable();
    part.copy(content,offset);
    return end;
  }
  if(access.fixedStepWindows) {
    const width=CAD_MODELING_CHUNK_BYTES, concurrency=4;
    for(let start=0;start<content.length;start+=width*concurrency) {
      const count=Math.min(concurrency,Math.ceil((content.length-start)/width));
      // Each window still crosses its own operation and authority checks.
      await Promise.all(Array.from({length:count},(_,index)=>{
        const offset=start+index*width;
        return copyWindow(offset,Math.min(offset+width,content.length));
      }));
    }
  } else {
    for(let offset=0;offset<content.length;) offset=await copyWindow(offset);
  }
  signal?.throwIfAborted();
  if (createHash("sha256").update(content).digest("hex")!==artifactSha256) throw cadDeliveryUnavailable();
  return content;
}

/** Both download and project save consume the same verified native export bytes. */
export async function readCadDeliveryBytes(reference:CadDeliveryReference,access:CadDeliveryAccess,signal?:AbortSignal) {
  signal?.throwIfAborted();
  let content:Buffer;
  if (reference.kind==="project-file") content = await access.projectFile(reference,signal);
  else if (reference.kind==="draft-export") {
    if (!access.draftFile) throw cadDeliveryUnavailable();
    content=await access.draftFile(reference,signal);
  }
  else if (reference.kind==="step-repair") {
    if (!access.repairedStepFile) throw cadDeliveryUnavailable();
    content=await access.repairedStepFile(reference,signal);
  } else if (reference.kind==="drawing-repair") {
    if (!access.repairedDrawingFile) throw cadDeliveryUnavailable();
    content=await access.repairedDrawingFile(reference,signal);
  } else return readModelCadExport(reference,access,"step",signal);
  signal?.throwIfAborted();
  if (content.length!==reference.sizeBytes || createHash("sha256").update(content).digest("hex")!==reference.sha256)
    throw cadDeliveryUnavailable();
  return content;
}

/** A resource link identifies a file. Only the native readers supply its bytes or current authority. */
export async function readCadDelivery(uri:string,access:CadDeliveryAccess,signal?:AbortSignal) {
  const reference=parseCadDelivery(uri);
  const content=await readCadDeliveryBytes(reference,access,signal);
  return {contents:[{uri,mimeType:reference.mimeType,blob:content.toString("base64")}]};
}

const DRAFT_DELIVERY_TTL_MS=10*60_000, DRAFT_DELIVERY_MAX_FILES=48;
type DraftDeliveryEntry={reference:CadDraftExport;bytes:Buffer;owner:string;expiresAt:number;recipe:CadDraftingCreateInput;recipeDigest:string;
  idsByHandle:ReadonlyMap<string,string>};

/** Small draft exports live briefly on the server. The reference never contains native drawing bytes or authority. */
export function createCadDraftDeliveryStore(now=Date.now) {
  const entries=new Map<string,DraftDeliveryEntry>();
  function owned(reference:CadDraftExport,owner:string) {
    const draft=entries.get(reference.draftId);
    if (!draft || draft.owner!==owner || draft.expiresAt<=now() || link(draft.reference).uri!==link(reference).uri) throw cadDeliveryUnavailable();
    return draft;
  }
  return {
    register(receipt:unknown,input:unknown,projectId:string,owner:string,credentialExpiresAt:number) {
      const data=object(receipt), artifact=object(data.artifact), native=object(data.nativeValidation);
      const maxBytes=CAD_DRAFTING_LIMITS.artifactBytes;
      if (data.kind!=="cad_drafting_creation_receipt" || native.status!=="validated" || native.sourceSha256!==artifact.sha256
          || artifact.encoding!=="utf8" || typeof artifact.content!=="string" || typeof artifact.sizeBytes!=="number"
          || artifact.sizeBytes<1 || artifact.sizeBytes>maxBytes || artifact.content.length>maxBytes) return undefined;
      const hash=sha.safeParse(artifact.sha256);
      const engine=sha.safeParse(object(native.engine).revision);
      const parsedRecipe=cadDraftingCreateSchema.safeParse(input);
      if (!hash.success || !engine.success || !parsedRecipe.success) return undefined;
      if (Buffer.byteLength(JSON.stringify(parsedRecipe.data),"utf8")>CAD_DRAFTING_LIMITS.inputBytes) return undefined;
      const {units,layers,entities,expectedEngineRevision}=parsedRecipe.data;
      if ((expectedEngineRevision && expectedEngineRevision!==engine.data)
          || cadDigest({units,layers,entities})!==data.requestSha256) return undefined;
      const recipe={units,layers,entities,expectedEngineRevision:engine.data};
      const recipeDigest=cadDigest(recipe);
      const bytes=Buffer.from(artifact.content,"utf8");
      if (bytes.length!==artifact.sizeBytes || createHash("sha256").update(bytes).digest("hex")!==hash.data) return undefined;
      const time=now(), expiresAt=Math.min(time+DRAFT_DELIVERY_TTL_MS,credentialExpiresAt);
      if (!owner || !Number.isFinite(expiresAt) || expiresAt<=time) return undefined;
      for (const [key,value] of entries) {
        if (value.expiresAt<=time) entries.delete(key);
        else if (value.owner===owner && value.reference.scope.projectId===projectId && value.reference.sha256===hash.data
            && value.recipeDigest===recipeDigest) return link(value.reference);
      }
      if (entries.size>=DRAFT_DELIVERY_MAX_FILES) return undefined;
      const parsed=draftReferenceSchema.safeParse({kind:"draft-export",scope:{projectId},draftId:randomUUID(),
        name:`drawing-${hash.data.slice(0,8)}.dxf`,mimeType:"image/vnd.dxf",sha256:hash.data,sizeBytes:bytes.length});
      if (!parsed.success) return undefined;
      const idsByHandle=new Map<string,string>(),expected=new Map(entities.map(entity=>[entity.id,entity.layer]));
      if (Array.isArray(native.entities) && native.entities.length===entities.length) {
        const assigned=new Set<string>();
        for (const item of native.entities) {
          const row=object(item),nativeHandle=row.rootHandle??row.handle;
          const handle=typeof nativeHandle==="string"?nativeHandle.toUpperCase():"";
          if(typeof row.id!=="string" || assigned.has(row.id) || !expected.has(row.id) || expected.get(row.id)!==row.layer
            || !/^[0-9A-F]{1,32}$/u.test(handle) || idsByHandle.has(handle)) {
            idsByHandle.clear();
            break;
          }
          assigned.add(row.id);idsByHandle.set(handle,row.id);
        }
      }
      const reference=parsed.data;
      entries.set(reference.draftId,{reference,bytes,owner,expiresAt,recipe,recipeDigest,idsByHandle});
      return link(reference);
    },
    read(reference:CadDraftExport,owner:string) {
      return Buffer.from(owned(reference,owner).bytes);
    },
    recipe(reference:CadDraftExport,owner:string) {
      return structuredClone(owned(reference,owner).recipe);
    },
    selection(reference:CadDraftExport,owner:string) {
      return owned(reference,owner).idsByHandle;
    }
  };
}
