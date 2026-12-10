import type {IncomingMessage,ServerResponse} from "node:http";
import {Server,createMcpHandler,type CallToolResult,type ListToolsResult} from "@modelcontextprotocol/server";
import {toNodeHandler} from "@modelcontextprotocol/node";
import {z} from "zod";
import {buildingModelSchema,buildingModelCapabilities,buildingModelComponentKinds,BuildingModelError} from "./contract.js";
import {compileBuildingModel,probeBuildingModel,inspectBuildingModelStep} from "./compiler.js";
import {buildingModelSourceInputSchema} from "./source.js";
import type {CadTransientSourceHandler} from "../transient_upload.js";
import {CAD_MCP_LIMITS,createCadMcpState,cadMcpRequestKey,type CadMcpCaller} from "./mcp_state.js";
import {cadModelInspectInputSchema,cadModelReviseInputSchema} from "./mcp_design.js";
import {CadMcpInputError,cadMcpError} from "./mcp_errors.js";
const sha=z.string().regex(/^[a-f0-9]{64}$/u),token=z.string().uuid();
const uploadSchema=z.discriminatedUnion("action",[
 z.object({action:z.literal("begin"),fileName:z.string().min(1).max(240),totalBytes:z.number().int().min(1).max(CAD_MCP_LIMITS.sourceBytes),sourceSha256:sha}).strict(),
 z.object({action:z.literal("chunk"),uploadToken:token,offset:z.number().int().min(0).max(CAD_MCP_LIMITS.sourceBytes),contentBase64:z.string().max(Math.ceil(CAD_MCP_LIMITS.uploadChunkBytes/3)*4)}).strict(),
 z.object({action:z.literal("commit"),uploadToken:token}).strict(),z.object({action:z.literal("abort"),uploadToken:token}).strict()]);
const querySchema=z.object({sourceToken:token,sourceSha256:sha,limit:z.number().int().min(1).max(200).optional(),offset:z.number().int().min(0).max(1e9).optional(),expectedSnapshotId:sha.optional(),includeGeometry:z.boolean().optional(),
 filters:z.object({entityId:z.string().min(1).max(256).optional(),handle:z.string().min(1).max(256).optional(),entityType:z.string().regex(/^[A-Z0-9_]{1,64}$/u).optional(),layer:z.string().max(1024).optional()}).strict().optional()}).strict();
const exportSchema=z.object({modelToken:token,format:z.enum(["step","brep","obj","parameters","provenance"]),sha256:sha,offset:z.number().int().nonnegative().optional(),length:z.number().int().min(1).max(CAD_MCP_LIMITS.exportChunkBytes).optional()}).strict();
const inspectSchema=z.object({modelToken:token,stepSha256:sha}).strict(),releaseSchema=z.object({sourceToken:token}).strict(),releaseModelSchema=z.object({modelToken:token}).strict(),empty=z.object({}).strict();
function inputSchema(schema:z.ZodType):ListToolsResult["tools"][number]["inputSchema"]{return {...JSON.parse(JSON.stringify(z.toJSONSchema(schema))),type:"object"};}
const tools:ListToolsResult["tools"]=[
 {name:"cad_model_capabilities",description:"Inspect independent native CAD/OCCT readiness, source scope and MCP budgets.",inputSchema:inputSchema(empty),annotations:{readOnlyHint:true}},
 {name:"cad_source_register",description:"Upload original DWG/DXF bytes without server paths. begin declares SHA/size (max 5 MiB); chunk sends contiguous base64 (max 256 KiB); commit checks EOF/SHA and registers; abort discards temporary state.",inputSchema:inputSchema(uploadSchema),annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:"cad_source_entities",description:"Read bounded native model-space entities, default LINE identities/fingerprints. Optional raw parser geometry. Continuation requires its page snapshot; that is not an exact-entity selection snapshot.",inputSchema:inputSchema(querySchema),annotations:{readOnlyHint:true}},
 {name:"cad_source_release",description:"Release this caller's temporary source/parser cache. Original project files are never changed.",inputSchema:inputSchema(releaseSchema),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true}},
 {name:"cad_model_preview",description:"Compile OCCT solids from explicit metre parameters. Use profile_revolution for [radius, axial] sections, profile_sweep for sections following a world XYZ path, or profile_loft for ordered sections. Workers with profileSweepBezier accept two intermediate XYZ controlPoints per path.beziers edge on open tangent paths. Use cad_model_export to read artifact manifests.",inputSchema:inputSchema(buildingModelSchema),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false}},
 {name:"cad_model_from_source",description:"Temporarily compile wall axes, horizontal CIRCLE cylinders or closed horizontal straight-edged zero-width LWPOLYLINE profiles from this caller's registered original model-space identities/fingerprints, confirmed scale and explicit dimensions. Source files are not changed.",inputSchema:inputSchema(buildingModelSourceInputSchema),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false}},
 {name:"cad_model_inspect",description:"Inspect paged complete metre parameters and real component IDs, editable fields, origin and a stable whole-model parameters SHA. Pin later pages and revisions to that SHA.",inputSchema:inputSchema(cadModelInspectInputSchema),annotations:{readOnlyHint:true}},
 {name:"cad_model_revise",description:"Compile a revision of this caller's exact parent parameters SHA. Manual models accept component update/add/remove commands; source models only height/thickness/baseOffset and revalidate the original source. replaceOriginal:true replaces only the parent temporary slot after success; failures preserve it.",inputSchema:inputSchema(cadModelReviseInputSchema),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:false}},
 {name:"cad_model_export",description:"Read a SHA-bound byte window of a generated artifact. Decode base64, concatenate offsets and verify its full SHA.",inputSchema:inputSchema(exportSchema),annotations:{readOnlyHint:true}},
 {name:"cad_model_release",description:"Release this caller's temporary generated model/artifacts. Original project files are never changed.",inputSchema:inputSchema(releaseModelSchema),annotations:{readOnlyHint:false,destructiveHint:true,idempotentHint:true}},
 {name:"cad_model_inspect_step",description:"Read the exact generated STEP bytes through pinned native OCCT and verify solids, volume and bounds against the accepted model.",inputSchema:inputSchema(inspectSchema),annotations:{readOnlyHint:true}}
];
const string={type:"string"},integer={type:"integer",minimum:0},object={type:"object"},boolean={type:"boolean"};
const success=(required:string[],properties:Record<string,unknown>={})=>({type:"object",required:["ok",...required],properties:{ok:{const:true},...properties},additionalProperties:true});
const errorOutput={type:"object",required:["ok","error"],properties:{ok:{const:false},error:{type:"object",required:["code","status","message","retryable"],properties:{code:string,status:{type:"integer"},message:string,retryable:boolean,issues:{type:"array",items:{type:"object",required:["path","message"],properties:{path:string,message:string},additionalProperties:false}},recovery:{type:"object",required:["action"],properties:{action:string,tool:string},additionalProperties:false}},additionalProperties:false}},additionalProperties:false};
const modelOutput=success(["modelToken","parametersSha256","origin","artifactDelivery","artifacts","kind","representation","backend","geometry","nativeRuntimeSha256","stepInspection"],{modelToken:string,parametersSha256:string,origin:{enum:["manual","source"]},artifactDelivery:{enum:["inline","references"]},artifacts:{type:"array",items:{type:"object",required:["format","sha256","bytes","encoding","readTool"],properties:{format:string,sha256:string,bytes:integer,encoding:{const:"utf8"},readTool:{const:"cad_model_export"}}}},geometry:object,stepInspection:object});
const outputs:Record<string,unknown>={
 cad_model_capabilities:success(["version","readiness","mcpLimits","sourceScope","cancellation"],{version:string,readiness:object,mcpLimits:object,sourceScope:object,cancellation:object}),
 cad_source_register:{anyOf:[success(["uploadToken","nextOffset"],{uploadToken:string,nextOffset:integer}),success(["sourceToken","sourceSha256","sourceBytes","fileName","expiresAt","reused"],{sourceToken:string,sourceSha256:string,sourceBytes:integer,fileName:string,expiresAt:string,reused:boolean}),success(["aborted"],{aborted:{const:true}})]},
 cad_source_entities:success(["source","sourceSha256","fields","rows","rowCount","page","cadNativeMetadata"],{source:object,sourceSha256:string,fields:{type:"array",items:object},rows:{type:"array",items:{type:"array"}},rowCount:integer,page:object,cadNativeMetadata:object}),
 cad_source_release:success(["released"],{released:boolean}),cad_model_release:success(["released"],{released:boolean}),
 cad_model_preview:modelOutput,cad_model_from_source:modelOutput,
 cad_model_inspect:success(["modelToken","parametersSha256","origin","units","components","page","editableFields","hashContract"],{modelToken:string,parametersSha256:string,origin:{enum:["manual","source"]},units:{const:"m"},components:{type:"array",items:JSON.parse(JSON.stringify(z.toJSONSchema(buildingModelSchema.shape.components.element)))},page:object,editableFields:object,hashContract:string}),
 cad_model_revise:{...modelOutput,required:[...modelOutput.required,"revision"],properties:{...modelOutput.properties,revision:object}},
 cad_model_export:success(["modelToken","format","sha256","bytes","offset","returnedBytes","nextOffset","encoding","contentBase64","complete"],{modelToken:string,format:string,sha256:string,bytes:integer,offset:integer,returnedBytes:integer,nextOffset:{type:["integer","null"]},encoding:{const:"base64"},contentBase64:string,complete:boolean}),
 cad_model_inspect_step:success(["verified","modelToken","stepSha256","stepBytes","backend","systemUnits","geometry","nativeRuntimeSha256"],{verified:{const:true},modelToken:string,stepSha256:string,stepBytes:integer,backend:{const:"occt"},systemUnits:{const:"mm"},geometry:object,nativeRuntimeSha256:string})
};
for(const tool of tools)tool.outputSchema=JSON.parse(JSON.stringify({type:"object",anyOf:[outputs[tool.name],errorOutput]}));
const parsed=<T>(schema:z.ZodType<T>,value:unknown):T=>{const result=schema.safeParse(value);if(!result.success)throw new CadMcpInputError(result.error);return result.data;};
const retainedResponseSchema=z.object({ok:z.literal(true),modelToken:token,parametersSha256:sha,origin:z.enum(["manual","source"]),
 artifactDelivery:z.enum(["inline","references"]),artifacts:z.array(z.object({format:z.string(),sha256:sha,bytes:z.number().int().nonnegative(),encoding:z.literal("utf8"),readTool:z.literal("cad_model_export")})),
 kind:z.string(),representation:z.string(),backend:z.record(z.string(),z.unknown()),geometry:z.record(z.string(),z.unknown()),nativeRuntimeSha256:sha,stepInspection:z.record(z.string(),z.unknown()),
 revision:z.object({parentModelToken:token,parentParametersSha256:sha,replacedOriginal:z.boolean()}).optional()}).passthrough();
const json=(status:number,value:unknown)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}});
/** Worker-only MCP; platform OAuth/project authority remains outside the native owner. */
export function createCadModelMcpHandler(options:{enabled:boolean;bearerToken?:string;sources:CadTransientSourceHandler}){
 if(options.enabled&&!options.bearerToken?.trim())throw new Error("CAD MCP requires a connector bearer token.");
 const state=createCadMcpState(options.sources,value=>{if(!retainedResponseSchema.safeParse(value).success)throw new BuildingModelError("cad_model_protocol","The retained model does not satisfy its MCP output schema.",502);});
 const handle=async(request:IncomingMessage,response:ServerResponse):Promise<boolean>=>{
  if(!options.enabled||new URL(request.url??"/","http://cad.invalid").pathname!=="/cad/mcp")return false;
  const host=String(request.headers.host??""),allowed=new Set(["localhost","127.0.0.1","[::1]",...(process.env.CAD_MCP_ALLOWED_HOSTS??"").split(",").map(value=>value.trim()).filter(Boolean)]);
  let hostname="";try{hostname=new URL(`http://${host}`).hostname;}catch{}
  const origin=request.headers.origin;if(!allowed.has(hostname)||origin!==undefined&&origin!==`http://${host}`&&origin!==`https://${host}`){response.writeHead(403,{"content-type":"application/json"});response.end(JSON.stringify({error:"cad_mcp_origin_forbidden"}));return true;}
  if(request.headers.authorization!==`Bearer ${options.bearerToken}`){response.writeHead(401,{"content-type":"application/json"});response.end(JSON.stringify({error:"connector_service_unauthorized"}));return true;}
  const disconnected=new AbortController(),onClose=()=>{if(!response.writableEnded)disconnected.abort();};response.once("close",onClose);
  const servers=new Set<Server>();let caller:CadMcpCaller|undefined,operation:AbortController|undefined,requestKey:string|undefined;
  const mcp=createMcpHandler(async()=>{
   const server=new Server({name:"cad-modeling",version:"2.2.0"},{capabilities:{tools:{listChanged:false}}});servers.add(server);
   server.setRequestHandler("tools/list",async()=>({tools}));
   server.setRequestHandler("tools/call",async(rpc,extra):Promise<CallToolResult>=>{
    const signal=AbortSignal.any([disconnected.signal,extra.mcpReq.signal,...(operation?[operation.signal]:[])]);
    try{
     if(!caller)throw new BuildingModelError("cad_mcp_session_required","Initialize this CAD MCP caller before invoking tools.",400);
     let result:Record<string,unknown>,retainedModel=false;const input=rpc.params.arguments??{},access={ownerId:caller.id};
     switch(rpc.params.name){
      case "cad_model_capabilities":{parsed(empty,input);const readiness=await probeBuildingModel(signal);
       result={ok:true,...buildingModelCapabilities,components:buildingModelComponentKinds(readiness.ready?readiness:undefined),readiness,mcpLimits:CAD_MCP_LIMITS,sourceScope:{formats:["dwg","dxf"],entities:["original_modelspace_LINE","horizontal_modelspace_CIRCLE","closed_horizontal_straight_zero_width_modelspace_LWPOLYLINE"],scale:"explicit_user_confirmation",projectFiles:"Use platform OAuth/project-file operations for larger original drawings."},
       designWorkflow:{manual:["cad_model_preview: explicit units=m components","cad_model_inspect: read component IDs and parametersSha256","cad_model_revise: exact parent token/SHA and component commands","cad_model_export then cad_model_inspect_step: verify the new STEP"],source:["cad_source_register then cad_source_entities: exact source SHA and native identities","cad_model_from_source: confirmed scale and dimensions","cad_model_inspect then cad_model_revise: only height/thickness/baseOffset; source identity/scale remain bound"]},
       designScope:{manualCommands:["update","add","remove"],immutableComponentFields:["id","kind"],sourceChanges:["height","thickness","baseOffset"],baseOffsetSemantics:"metre_offset_added_to_scaled_source_Z",parametersHash:"sha256_canonical_json_sorted_object_keys_array_order_preserved",replaceOriginal:"explicit; atomically replaces only the parent slot after successful native compile",retry:"Exact revisions replay the same retained child within this caller's bounded ledger; a released or replaced child is explicitly expired.",unsupported:["arbitrary STEP feature editing","whole-drawing reconstruction","source coordinate or scale revision","block transforms and tilted source planes","professional engineering validation"]},
       cancellation:{protocol:"notifications/cancelled",callerBinding:"Mcp-Session-Id",disconnect:true}};break;}
      case "cad_source_register":result=await state.upload(caller,parsed(uploadSchema,input),signal);break;
      case "cad_source_entities":result=await options.sources.querySource(parsed(querySchema,input),signal,access);break;
      case "cad_source_release":{const value=parsed(releaseSchema,input);try{result=await options.sources.releaseSource(value.sourceToken,signal,access);}catch(error){if(error instanceof BuildingModelError&&error.status===410)result={ok:true,released:false};else throw error;}break;}
      case "cad_model_preview":{const value=parsed(buildingModelSchema,input),compiled=await compileBuildingModel(value,signal);signal.throwIfAborted();result=state.retain(caller,compiled,{origin:"manual",input:value});retainedModel=true;break;}
      case "cad_model_from_source":{const value=parsed(buildingModelSourceInputSchema,input),compiled=await options.sources.modelFromSource(value,signal,access);signal.throwIfAborted();result=state.retain(caller,compiled,{origin:"source",input:value});retainedModel=true;break;}
      case "cad_model_inspect":signal.throwIfAborted();result=state.inspect(caller,parsed(cadModelInspectInputSchema,input));break;
      case "cad_model_revise":result=await state.revise(caller,parsed(cadModelReviseInputSchema,input),next=>next.origin==="manual"?compileBuildingModel(next.input,signal):options.sources.modelFromSource(next.input,signal,access),signal);retainedModel=true;break;
      case "cad_model_export":signal.throwIfAborted();result=state.exported(caller,parsed(exportSchema,input));break;
      case "cad_model_release":signal.throwIfAborted();result={ok:true,released:state.release(caller,parsed(releaseModelSchema,input).modelToken)};break;
      case "cad_model_inspect_step":{const value=parsed(inspectSchema,input),model=state.model(caller,value.modelToken),step=model.artifacts.get("step");if(!step||step.sha256!==value.stepSha256)throw new BuildingModelError("cad_model_export_changed","STEP SHA does not match this model.",409);
       const checked=await inspectBuildingModelStep(step.bytes.toString("utf8"),signal),expected=model.value.geometry as {solidCount:number;volumeM3:number;boundsMetres:number[]},actual=checked.geometry as typeof expected,same=(a:number,b:number)=>Math.abs(a-b)<=Math.max(1e-7,Math.abs(a)*1e-8);
       if(checked.nativeRuntimeSha256!==model.value.nativeRuntimeSha256||actual.solidCount!==expected.solidCount||!same(actual.volumeM3,expected.volumeM3)||!actual.boundsMetres.every((bound,index)=>same(bound,expected.boundsMetres[index]!)))throw new BuildingModelError("cad_model_step_mismatch","Native STEP read-back differs from its accepted model/runtime.",502);
       result={ok:true,verified:true,modelToken:value.modelToken,stepSha256:step.sha256,stepBytes:step.bytes.length,...checked,engineeringValidated:false};break;}
      default:throw new BuildingModelError("cad_mcp_tool_unknown","Unknown CAD tool.",404);
     }
     if(!retainedModel)signal.throwIfAborted();const output:CallToolResult={content:[{type:"text",text:JSON.stringify(result)}],structuredContent:result};
     if(!retainedModel&&Buffer.byteLength(JSON.stringify(output))>CAD_MCP_LIMITS.toolResultBytes)throw new BuildingModelError("cad_mcp_result_budget","MCP result exceeds its envelope budget; use a smaller entity/export window.",413);
     return output;
    }catch(error){const result=cadMcpError(error,signal.aborted);
     return {isError:true,content:[{type:"text",text:JSON.stringify(result.structuredContent)}],structuredContent:result.structuredContent};}
   });return server;
  },{legacy:"stateless",responseMode:"auto",maxRequestBodySize:CAD_MCP_LIMITS.requestBytes,onerror:()=>{}});
  const wrapped=async(web:Request)=>{let echoId:unknown=null;
   try{
    const sessionId=web.headers.get("mcp-session-id")??undefined;
    if(web.method==="DELETE"){await state.remove(state.take(sessionId));return new Response(null,{status:204});}
    if(web.method!=="POST")return mcp.fetch(web);
    const reader=web.body?.getReader(),chunks:Uint8Array[]=[];let size=0;if(reader)try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>CAD_MCP_LIMITS.requestBytes){await reader.cancel();throw new BuildingModelError("cad_mcp_body_budget","MCP request exceeds one MiB.",413);}chunks.push(next.value);}}finally{reader.releaseLock();}
    let body:Record<string,unknown>;try{body=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return json(400,{jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON."}});}
    if(!body||typeof body!=="object"||Array.isArray(body))return json(400,{jsonrpc:"2.0",id:null,error:{code:-32600,message:"Expected one JSON-RPC message."}});
    if(cadMcpRequestKey(body.id)!==undefined)echoId=body.id;
    if(body.method==="initialize"){caller=await state.open();const result=await mcp.fetch(web,{parsedBody:body});result.headers.set("Mcp-Session-Id",caller.id);return result;}
    caller=state.take(sessionId);
    if(body.method==="notifications/cancelled"){const key=cadMcpRequestKey((body.params as {requestId?:unknown}|undefined)?.requestId);if(key)caller.requests.get(key)?.abort();return new Response(null,{status:202});}
    requestKey=cadMcpRequestKey(body.id);if(requestKey){if(caller.requests.has(requestKey))throw new BuildingModelError("cad_mcp_duplicate_request","This caller already has that request ID in flight.",409);operation=new AbortController();caller.requests.set(requestKey,operation);}
    return mcp.fetch(web,{parsedBody:body});
   }catch(error){const result=cadMcpError(error);return json(result.structuredContent.error.status,{jsonrpc:"2.0",id:echoId,error:{code:-32000,message:result.message,data:{code:result.structuredContent.error.code}}});}
  };
  response.setHeader("Cache-Control","no-store");
  try{await toNodeHandler({fetch:wrapped},{maxRequestBodySize:CAD_MCP_LIMITS.requestBytes,onerror:()=>{}})(request,response);}
  finally{response.off("close",onClose);if(requestKey&&operation&&caller?.requests.get(requestKey)===operation)caller.requests.delete(requestKey);await Promise.allSettled([mcp.close(),...[...servers].map(server=>server.close())]);}
  return true;
 };
 return Object.assign(handle,{close:()=>state.close()});
}
