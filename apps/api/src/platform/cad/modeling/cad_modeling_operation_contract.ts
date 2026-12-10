import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_FUSED_COMPONENT_LIMIT} from "#shared/cad-model-preview";
import {z} from "zod";
import {modelingAuthoringJsonSchema,modelingJsonSchema,modelingRevisionJsonSchema} from "./cad_modeling_public_schema.js";
import {cadPreviewImageSchema} from "../cad_preview_image.js";
import {CAD_MODELING_PREVIEW_BYTES,cadModelingPreviewOperationSchema,cadModelingSourceSchema,cadModelingFromSourceOperationSchema,cadModelingInspectSchema,cadModelingManualReviseSchema,cadModelingSourceReviseSchema,cadModelingLiveOpenSchema,cadModelingCameraPathSampleSchema} from "./cad_modeling_contract.js";
import {COMPONENT_VIEWPORT_MAX_BYTES,COMPONENT_VIEWPORT_MAX_TRIANGLES,COMPONENT_VIEWPORT_MAX_VERTICES,STEP_VIEWPORT_COMPRESSED_BYTES,STEP_VIEWPORT_DELTA_ENCODING,STEP_VIEWPORT_PAGE_BYTES} from "../../mcp/platform_mcp_step_viewport.js";

export const CAD_MODELING_OPERATIONS={
  capabilities:"platform.cad.modeling.capabilities.v1",entities:"platform.cad.modeling.source.entities.v1",
  preview:"platform.cad.modeling.preview.v1",fromSource:"platform.cad.modeling.from-source.v1",
  result:"platform.cad.modeling.result.read.v1",sourceResult:"platform.cad.modeling.source.result.read.v1",
  release:"platform.cad.modeling.result.release.v1",sourceRelease:"platform.cad.modeling.source.result.release.v1",
  inspect:"platform.cad.modeling.result.inspect.v1",sourceInspect:"platform.cad.modeling.source.result.inspect.v1",
  revise:"platform.cad.modeling.result.revise.v1",sourceRevise:"platform.cad.modeling.source.result.revise.v1",
  liveOpen:"platform.cad.modeling.live.open.v1",sourceLiveOpen:"platform.cad.modeling.source.live.open.v1",
  cameraPathSample:"platform.cad.modeling.camera-path.sample.v1",
} as const;
export type CadModelingOperation=keyof typeof CAD_MODELING_OPERATIONS;
export const CAD_MODELING_AUTHORITY_PROVIDER="platform.cad.modeling.authority.v1";
export const CAD_MODELING_CHUNK_BYTES=48*1024;
export const CAD_MODELING_INPUT_BYTES=64*1024;
export const CAD_MODELING_RESULT_TTL_MS=10*60*1000;
export const CAD_MODELING_EXPORT_FORMATS=["step","brep","obj","parameters","mesh","provenance"] as const;
export type CadModelingExportFormat=typeof CAD_MODELING_EXPORT_FORMATS[number];
export const CAD_MODELING_READ_FORMATS=[...CAD_MODELING_EXPORT_FORMATS,"bundle","png","viewport"] as const;
export const CAD_MODELING_BUNDLE_SCHEMA="cad-modeling-export-bundle.v1";
export const CAD_MODELING_CACHED_MODEL_BYTES=CAD_MODELING_PREVIEW_BYTES;
export const CAD_MODELING_BUNDLE_MAGIC="CEDGE-CAD-BUNDLE-V1\n";
export const CAD_MODELING_BUNDLE_HEADER_BYTES=8192;
export const CAD_MODELING_BUNDLE_PREFIX_BYTES=CAD_MODELING_BUNDLE_MAGIC.length+4;
export const CAD_MODELING_BUNDLE_MAX_UNCOMPRESSED_BYTES=CAD_MODELING_CACHED_MODEL_BYTES+CAD_MODELING_BUNDLE_PREFIX_BYTES+CAD_MODELING_BUNDLE_HEADER_BYTES;
const sha={type:"string",pattern:"^[a-f0-9]{64}$"};
const id={type:"string",minLength:1,maxLength:320};
const componentId={type:"string",pattern:"^[A-Za-z0-9_-]{1,64}$"};
const viewportPoint={type:"array",minItems:3,maxItems:3,items:{type:"number"}};
const viewportByteSize={type:"integer",minimum:1,maximum:COMPONENT_VIEWPORT_MAX_BYTES};
const viewportPage={type:"string",maxLength:4*Math.ceil(STEP_VIEWPORT_PAGE_BYTES/3)};
const viewportPins={modelId:id,format:{const:"viewport"},meshSha256:sha,requestDigest:sha};
const sourceDimensions={height:{type:"number",minimum:0.001,maximum:100000},thickness:{type:"number",minimum:0.001,maximum:100000},
  baseOffset:{type:"number",minimum:-100000,maximum:100000}};
const viewportRequired=["kind",...Object.keys(viewportPins)];
export const modelingRelease=(action:CadModelingOperation)=>action==="release"||action==="sourceRelease";
export const modelingLiveOpen=(action:CadModelingOperation)=>action==="liveOpen"||action==="sourceLiveOpen";
export const modelingRevise=(action:CadModelingOperation)=>action==="revise"||action==="sourceRevise";
export const modelingInspect=(action:CadModelingOperation)=>action==="inspect"||action==="sourceInspect";
export const modelingCompute=(action:CadModelingOperation)=>action==="preview"||action==="fromSource"||modelingRelease(action)||modelingRevise(action)||modelingLiveOpen(action);
export const modelingSource=(action:CadModelingOperation)=>["entities","fromSource","sourceResult","sourceRelease","sourceInspect","sourceRevise","sourceLiveOpen"].includes(action);
export const modelingReadResult=(action:CadModelingOperation)=>action==="result"||action==="sourceResult";
export const modelingPinMapping=(action:CadModelingOperation):Record<string,string>=>action==="capabilities"||action==="cameraPathSample"?{}:{...(!modelingRelease(action)&&!modelingLiveOpen(action)?{expectedModelingRuntimeSha256:"nativeRuntimeSha256"}:{}),
  ...(modelingSource(action)?{expectedCatalogSha256:"catalogSha256",expectedUnitPolicySha256:"unitPolicySha256",expectedEngineRevision:"engineRevision"}:{})};
export function modelingInputSchema(action:CadModelingOperation):Record<string,unknown>{
  const pins=Object.fromEntries(Object.keys(modelingPinMapping(action)).map(name=>[name,sha]));
  if(modelingRelease(action))return {type:"object",additionalProperties:false,required:["modelId"],properties:{...pins,modelId:id}};
  if(modelingReadResult(action))return {type:"object",additionalProperties:false,required:["modelId","format","expectedArtifactSha256"],properties:{...pins,
    modelId:id,format:{enum:[...CAD_MODELING_READ_FORMATS],description:"PNG and viewport use the mesh export SHA and omit offset and limit. Additional viewport pages require viewportSha256 and an aligned offset."},expectedArtifactSha256:sha,
    offset:{type:"integer",minimum:0,maximum:CAD_MODELING_CACHED_MODEL_BYTES},limit:{type:"integer",minimum:1,maximum:CAD_MODELING_CHUNK_BYTES},viewportSha256:sha,
    viewportEncoding:{type:"string",enum:["base64",STEP_VIEWPORT_DELTA_ENCODING],description:"Optional compressed delivery of the complete viewport on the initial viewport read."}}};
  const schema=action==="cameraPathSample"?cadModelingCameraPathSampleSchema:modelingLiveOpen(action)?cadModelingLiveOpenSchema:modelingInspect(action)?cadModelingInspectSchema:action==="revise"?cadModelingManualReviseSchema:action==="sourceRevise"?cadModelingSourceReviseSchema
    :action==="preview"?cadModelingPreviewOperationSchema:action==="entities"?cadModelingSourceSchema:action==="fromSource"?cadModelingFromSourceOperationSchema:z.strictObject({});
  const json=action==="revise"?modelingRevisionJsonSchema(schema):action==="preview"?modelingAuthoringJsonSchema(schema):modelingJsonSchema(schema);
  return {...json,properties:{...json.properties as Record<string,unknown>,...pins},
    ...(action==='preview'?{if:{required:['composition'],properties:{composition:{const:'assembly'}}},
      else:{properties:{components:{maxItems:CAD_FUSED_COMPONENT_LIMIT}}}}:{}),
    ...(action==='revise'?{if:{properties:{commands:{maxItems:0}}},then:{required:['features']}}:{}),
    ...(modelingInspect(action)?{if:{required:['componentId']},then:{not:{required:['partId']},properties:{offset:{const:0}}}}:{})};
}
export const modelingOutputSchema=(action:CadModelingOperation):Record<string,unknown>=>{
  if (action === "cameraPathSample") return {type:"object",additionalProperties:false,required:["kind","durationSeconds","timeSeconds","camera"],
    properties:{kind:{const:"cad_camera_path_sample"},durationSeconds:{type:"number",minimum:0},timeSeconds:{type:"number",minimum:0},
      camera:{type:"object",additionalProperties:false,required:["projection","position","orientation"],properties:{
        projection:{enum:["perspective","orthographic"]},position:viewportPoint,
        orientation:{type:"array",minItems:4,maxItems:4,items:{type:"number"}},fov:{type:"number"},frameHeight:{type:"number"},
      }}}};
  if(modelingLiveOpen(action))return {type:"object",required:["kind","liveSessionId","projectId","title","status","sequence","expiresAt","viewerPath"],properties:{
    kind:{const:"cad_modeling_live_receipt"},liveSessionId:{type:"string",format:"uuid"},projectId:id,title:{type:"string",maxLength:120},status:{const:"waiting"},sequence:{const:1},
    expiresAt:{type:"string",format:"date-time"},viewerPath:{type:"string",pattern:"^/foundry/\\?"},viewerUrl:{type:"string",format:"uri"},resourceId:id,resourceType:{const:"upload-files"}}};
  if(modelingRelease(action))return {type:"object",additionalProperties:false,required:["kind","modelId","released"],properties:{kind:{const:"cad_modeling_release_receipt"},modelId:id,released:{const:true}}};
  if(action==="capabilities")return {type:"object",required:["ready","capabilities","limits"],properties:{ready:{type:"boolean"},capabilities:{type:"object"},limits:{type:"object"}}};
  if(action==="entities"){
    const point={type:'array',minItems:3,maxItems:3,items:{type:'number'}};
    return {type:'object',required:['ok','source','entities','page','runtime'],properties:{
      ok:{const:true},source:{type:'object'},page:{type:'object'},runtime:{type:'object'},
      readScope:{type:'object',additionalProperties:false,properties:{layer:{type:'string',minLength:1,maxLength:256},handle:{type:'string',pattern:'^[0-9A-F]{1,32}$'}}},
      entities:{type:'array',maxItems:200,items:{type:'object',required:['entityId','handle','fingerprint','entityType','layer','containerType','containerName'],properties:{
        entityId:id,handle:id,fingerprint:sha,entityType:{enum:['LINE','LWPOLYLINE','CIRCLE']},layer:{type:'string',maxLength:1024},containerType:{const:'layout'},containerName:{const:'Model'},
        sourceGeometry:{oneOf:[
          {type:'object',additionalProperties:false,required:['type','coordinateSpace','start','end'],properties:{type:{const:'LINE'},coordinateSpace:{const:'source_xyz'},start:point,end:point}},
          {type:'object',additionalProperties:false,required:['type','coordinateSpace','points','closed','elevation','extrusion'],properties:{type:{const:'LWPOLYLINE'},coordinateSpace:{const:'source_ocs'},points:{type:'array',minItems:2,maxItems:257,items:{type:'array',minItems:2,maxItems:2,items:{type:'number'}}},closed:{type:'boolean'},elevation:{type:'number'},extrusion:point}},
          {type:'object',additionalProperties:false,required:['type','coordinateSpace','center','radius','extrusion'],properties:{type:{const:'CIRCLE'},coordinateSpace:{const:'source_ocs'},center:point,radius:{type:'number',exclusiveMinimum:0},extrusion:point}}
        ]},
        sourceProfile:{type:'object',additionalProperties:false,required:['closed','vertexCount','curved','hasWidth','horizontal'],properties:{closed:{type:'boolean'},vertexCount:{type:'integer',minimum:0},curved:{type:'boolean'},hasWidth:{type:'boolean'},horizontal:{type:'boolean'}}},
        sourceCircle:{type:'object',additionalProperties:false,required:['horizontal'],properties:{horizontal:{type:'boolean'}}},
      }}},
    }};
  }
  if(modelingInspect(action))return {type:"object",required:["kind","modelId","requestDigest","parametersSha256","origin","units","expiresAt","editableFields","components","page","inspect","revise"],properties:{
    kind:{const:"cad_modeling_inspection"},modelId:id,requestDigest:sha,parentRequestDigest:sha,parent:{type:"object"},parametersSha256:sha,origin:{enum:["manual","source"]},units:{const:"m"},
    expiresAt:{type:"string",format:"date-time"},editableFields:{type:"array",items:{type:"string"}},source:{type:"object"},inspect:{type:"object"},revise:{type:"object"},
    componentId,partId:componentId,
    components:{type:"array",maxItems:50,items:{type:"object",required:["componentId","kind","parameters","editableFields"],properties:{
      componentId:id,kind:{enum:["wall","slab","profile_extrusion","profile_revolution","profile_sweep","profile_loft","primitive"]},parameters:{type:"object"},editableFields:{type:"array",items:{type:"string"}},
      assemblyFeature:{type:"object",required:["index","toolIndex","op","target"],properties:{index:{type:"integer",minimum:0},toolIndex:{type:"integer",minimum:0},op:{enum:["join","cut","imprint"]},target:componentId}},
      sourceEntity:{type:"object",required:["entityId","handle","fingerprint"],properties:{entityId:id,handle:id,fingerprint:sha}},
      sourceDimensions:{type:"object",required:["height","baseOffset"],properties:sourceDimensions}}}},
    page:{type:"object",required:["offset","returnedComponents","totalComponents","nextOffset"],properties:{offset:{type:"integer",minimum:0},returnedComponents:{type:"integer",minimum:0,maximum:50},
      totalComponents:{type:"integer",minimum:1,maximum:CAD_ASSEMBLY_COMPONENT_LIMIT},nextOffset:{type:["integer","null"],minimum:0,maximum:CAD_ASSEMBLY_COMPONENT_LIMIT}}}}};
  if(modelingReadResult(action))return {type:"object",oneOf:[{type:"object",additionalProperties:false,required:["kind","modelId","format","mediaType","sha256","chunkSha256","encoding","content","offset","returnedBytes","totalBytes","nextOffset","eof","expiresAt"],properties:{
    kind:{const:"cad_modeling_export_chunk"},modelId:id,format:{enum:[...CAD_MODELING_EXPORT_FORMATS,"bundle"]},mediaType:{type:"string",maxLength:128},sha256:sha,
    chunkSha256:sha,encoding:{const:"base64"},content:{type:"string",maxLength:4*Math.ceil(CAD_MODELING_CHUNK_BYTES/3)},offset:{type:"integer",minimum:0},returnedBytes:{type:"integer",minimum:0,maximum:CAD_MODELING_CHUNK_BYTES},
    totalBytes:{type:"integer",minimum:1,maximum:CAD_MODELING_CACHED_MODEL_BYTES},nextOffset:{type:["integer","null"],minimum:0},eof:{type:"boolean"},expiresAt:{type:"string",format:"date-time"}}},
    {type:"object",additionalProperties:false,required:["kind","modelId","format","view","meshSha256","requestDigest","image"],properties:{
      kind:{const:"cad_modeling_image"},modelId:id,format:{const:"png"},view:{const:"isometric"},meshSha256:sha,requestDigest:sha,image:cadPreviewImageSchema}},
    {type:"object",additionalProperties:false,required:[...viewportRequired,"componentIds","pageBytes"],properties:{
      kind:{const:"cad_modeling_viewport"},...viewportPins,pageBytes:{const:STEP_VIEWPORT_PAGE_BYTES},
      componentIds:{type:"array",minItems:1,maxItems:CAD_ASSEMBLY_COMPONENT_LIMIT,items:componentId},content:{type:"string",maxLength:4*Math.ceil(STEP_VIEWPORT_COMPRESSED_BYTES/3)},
      sourceComponents:{type:"array",minItems:1,maxItems:100,items:{type:"object",additionalProperties:false,required:["componentId","handle","height","baseOffset"],
        properties:{componentId,handle:{type:"string",minLength:1,maxLength:256},...sourceDimensions}}},
      compressed:{type:"object",additionalProperties:false,required:["encoding","sizeBytes"],properties:{
        encoding:{const:STEP_VIEWPORT_DELTA_ENCODING},sizeBytes:{type:"integer",minimum:18,maximum:STEP_VIEWPORT_COMPRESSED_BYTES}}},
      mesh:{type:"object",required:["format","sha256","sizeBytes","vertexCount","radiusMetres","indexBytes","groups"],properties:{
        format:{const:"indexed-components-v1"},sha256:sha,sizeBytes:viewportByteSize,vertexCount:{type:"integer",minimum:3,maximum:COMPONENT_VIEWPORT_MAX_VERTICES},
        radiusMetres:{type:"number",exclusiveMinimum:0},indexBytes:{enum:[2,4]},
        groups:{type:"array",minItems:1,maxItems:CAD_ASSEMBLY_COMPONENT_LIMIT,items:{type:"object",required:["id","indexCount","center","radius"],properties:{
          id:componentId,indexCount:{type:"integer",minimum:3,maximum:COMPONENT_VIEWPORT_MAX_TRIANGLES*3},center:viewportPoint,
          surfaceColor:{type:"array",minItems:3,maxItems:3,items:{type:"number",minimum:0,maximum:1}},
          radius:{type:"number",exclusiveMinimum:0}}}}}}}},
    {type:"object",additionalProperties:false,required:[...viewportRequired,"viewportSha256","sizeBytes","offset"],properties:{
      kind:{const:"cad_modeling_viewport_chunk"},...viewportPins,viewportSha256:sha,sizeBytes:viewportByteSize,
      offset:{type:"integer",minimum:0,maximum:COMPONENT_VIEWPORT_MAX_BYTES-1},content:viewportPage}}]};
  return {type:"object",required:["kind","modelId","expiresAt","requestDigest","parametersSha256","runtime","geometry","parameters","exports","stepInspection","engineeringValidated","inspect","revise"],properties:{
    kind:{const:"cad_modeling_preview_receipt"},modelId:id,expiresAt:{type:"string",format:"date-time"},requestDigest:sha,runtime:{type:"object"},geometry:{type:"object"},parameters:{type:"object"},
    parametersSha256:sha,parent:{type:"object"},replacedModelId:id,inspect:{type:"object"},revise:{type:"object"},liveSessionId:{type:"string",format:"uuid"},viewerPath:{type:"string"},viewerUrl:{type:"string",format:"uri"},
    exports:{type:"array",minItems:6,maxItems:6,items:{type:"object",required:["format","mediaType","sha256","sizeBytes","operation","arguments"],properties:{
      format:{enum:[...CAD_MODELING_EXPORT_FORMATS]},mediaType:{type:"string"},sha256:sha,sizeBytes:{type:"integer",minimum:1,maximum:CAD_MODELING_CACHED_MODEL_BYTES},operation:{type:"string"},arguments:{type:"object"}}}},
    bundle:{type:"object",additionalProperties:false,required:["format","schema","encoding","mediaType","sha256","sizeBytes","uncompressedSha256","uncompressedBytes","operation","arguments"],properties:{
      format:{const:"bundle"},schema:{const:CAD_MODELING_BUNDLE_SCHEMA},encoding:{const:"gzip"},mediaType:{const:"application/gzip"},sha256:sha,
      sizeBytes:{type:"integer",minimum:1,maximum:CAD_MODELING_CACHED_MODEL_BYTES},uncompressedSha256:sha,uncompressedBytes:{type:"integer",minimum:CAD_MODELING_BUNDLE_PREFIX_BYTES,maximum:CAD_MODELING_BUNDLE_MAX_UNCOMPRESSED_BYTES},
      operation:{type:"string"},arguments:{type:"object"}}},
    previewSimplified:{const:true},previewImage:{type:"object",required:["operation","arguments"],properties:{operation:{type:"string"},arguments:{type:"object"}}},
    componentViewport:{type:"object",required:["operation","arguments"],properties:{operation:{type:"string"},arguments:{type:"object"},focusComponentId:componentId,sourceEditable:{const:true}}},
    source:{type:"object"},sourceParameters:{type:"object"},stepInspection:{type:"object"},engineeringValidated:{const:false}}};
};
