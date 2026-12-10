import type {PlatformOperationOwner} from "#shared/platform-operations";
import {PLATFORM_FREE_APPLICATION_RESOURCE_TYPE} from "#shared/applications";
import type {FreeApplicationContext} from "../runtime/free_application_context.js";
import type {PlatformFreeApplicationNativeConsumer,FreeApplicationNativeScope} from "../native-consumer/free_application_native_consumer.js";
import {DRAWING_JOB_PROVIDER} from "../../drawing-documents/drawing_document_contract.js";
import {drawingJobReferenceSchema,drawingJobSchema,drawingOperationOutput,drawingPinsSchema} from "../../drawing-documents/operations/drawing_document_operation_contract.js";
import {drawingExecuteInputSchema} from "../../drawing-documents/operations/drawing_document_execute_contract.js";
import {copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../../model-resources/platform_model_access_context.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";

export const FREE_APPLICATION_NATIVE_OPERATIONS={
  catalog:"application.free-app.native.catalog.v1",call:"application.free-app.native.call.v1",status:"application.free-app.native.status.v1",
  cancel:"application.free-app.native.cancel.v1",window:"application.free-app.native.read-window.v1",index:"application.free-app.native.query-index.v1"
} as const;
type Action=keyof typeof FREE_APPLICATION_NATIVE_OPERATIONS;
const id={type:"string",minLength:1,maxLength:256},sha={type:"string",pattern:"^[a-f0-9]{64}$"},time={type:"string",format:"date-time"};
const handle={type:"string",pattern:"^app-native-[a-f0-9]{64}$"};
const pins={expectedApplicationVersion:{type:"integer",minimum:1},expectedArtifactSha256:sha};
const closed=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:"object",additionalProperties:false,properties,required});
const job=structuredClone(drawingJobReferenceSchema);
const kinds={type:"array",maxItems:5,items:{enum:["vector","text","image","clip","context"]}},text={type:"string",minLength:1,maxLength:128};
const stableOperation=closed({operationId:id,apiName:id,version:id,contractDigest:sha,owner:closed({kind:{const:"platform"},id,version:id})});
const target=closed({kind:{const:"project_resource"},resourceId:id,resourceType:{const:"upload-files"}});
function input(action:Action) {
  if(action==="catalog")return {...closed({sourceResourceId:id,branchName:id,...pins},[]),oneOf:[
    {required:["sourceResourceId"],not:{anyOf:Object.keys(pins).map(key=>({required:[key]}))}},
    {required:Object.keys(pins),not:{anyOf:[{required:["sourceResourceId"]},{required:["branchName"]}]}}
  ]};
  if(action==="call")return closed({...pins,alias:{type:"string",pattern:"^[a-zA-Z][a-zA-Z0-9_-]{0,63}$"},input:{type:"object",additionalProperties:true},idempotencyKey:{type:"string",minLength:1,maxLength:128}});
  const selectors=action==="window"?{offset:{type:"integer",minimum:0},limit:{type:"integer",minimum:1,maximum:196608}}
    :action==="index"?{startOrdinal:{type:"integer",minimum:0,maximum:1e6},limit:{type:"integer",minimum:1,maximum:100},kinds,text}:{};
  return closed({...pins,handle,...selectors},[...Object.keys(pins),"handle"]);
}
function output(action:Action):Record<string,unknown> {
  if(action==="call")return closed({phase:{const:"admitted"},handle,job,expiresAt:time});
  if(action==="catalog")return {type:"object",oneOf:[closed({items:{type:"array",maxItems:16,items:closed({title:{type:"string",maxLength:4096},
    operation:stableOperation,target,branchName:id,requestPins:closed(drawingPinsSchema),
    authoritySnapshot:closed({provider:{const:"platform.free-application.native.pdf.v1"},revision:sha,values:closed(drawingPinsSchema)})})}}),
    closed({applicationResourceId:id,applicationVersion:{type:"integer",minimum:1},artifactSha256:sha,
      aliases:{type:"array",maxItems:16,items:closed({alias:{type:"string",maxLength:64},operation:stableOperation,target,
        requestPins:closed(drawingPinsSchema),businessInputSchema:{type:"object"}})}})]};
  if(action==="status")return closed({handle,build:structuredClone(drawingJobSchema),expiresAt:time});
  if(action==="cancel")return closed({handle,job,build:structuredClone(drawingJobSchema)});
  if(action==="index")return closed({handle,job,projection:drawingOperationOutput("query")});
  return closed({handle,job,artifact:drawingOperationOutput("artifact"),offset:{type:"integer",minimum:0,maximum:6*1024*1024},
    returnedBytes:{type:"integer",minimum:0,maximum:196608},totalBytes:{type:"integer",minimum:0,maximum:6*1024*1024},
    contentBase64:{type:"string",maxLength:262144},eof:{type:"boolean"},nextOffset:{type:["integer","null"],minimum:0,maximum:6*1024*1024}});
}

/** MCP/HTTP ingress reuses the same published-App consumer and native execution; it creates no queue. */
export function freeApplicationNativeOperationContributions(context:FreeApplicationContext,owner:PlatformOperationOwner,
  consumer:()=>PlatformFreeApplicationNativeConsumer|undefined=()=>context.nativeConsumer):PlatformOperationContribution[] {
  const service=()=>{const value=consumer();if(!value)throw new PlatformOperationError("application_native_unavailable","Published native application operations are unavailable.",503);return value;};
  function scope(value:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext):FreeApplicationNativeScope {
    if(!invocation.access.projectId||!invocation.access.resourceId||invocation.access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)
      throw new PlatformOperationError("invalid_scope","An actual application resource is required.",403);
    return {projectId:invocation.access.projectId,applicationResourceId:invocation.access.resourceId,version:value.expectedApplicationVersion as number,
      artifactSha256:value.expectedArtifactSha256 as string,access:invocation.access,signal:invocation.signal};
  }
  async function admit(value:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext) {
    return {phase:"admitted" as const,...await service().call(scope(value,invocation),{alias:value.alias as string,input:value.input as Record<string,unknown>,idempotencyKey:value.idempotencyKey as string})};
  }
  async function catalog(value:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext) {
    const native=service();
    if(value.sourceResourceId!==undefined)return native.catalog(invocation.access,{sourceResourceId:value.sourceResourceId as string,branchName:value.branchName as string|undefined});
    const actual=scope(value,invocation),resolved=await native.resolvePublication(actual.access,actual),aliases=[];
    for(const binding of resolved.publication.bridge.nativeOperationBindings??[]) {
      const selection={provider:"platform.free-application.native.v1" as const,projectId:actual.projectId,applicationResourceId:actual.applicationResourceId,
        applicationVersion:actual.version,artifactSha256:actual.artifactSha256,sourceTransactionId:resolved.identity.sourceTransactionId,
        alias:binding.alias,bindingSha256:binding.bindingSha256,operation:binding.operation,target:binding.target};
      const access={...actual.access,resourceId:binding.target.resourceId,resourceType:binding.target.resourceType};
      copyPlatformModelAccessContext(actual.access,access);await native.authorize(selection,access,"read");
      const businessInputSchema=structuredClone(drawingExecuteInputSchema),serverPins=[...Object.keys(drawingPinsSchema),"idempotencyKey"];
      for(const key of serverPins)delete(businessInputSchema.properties as Record<string,unknown>)[key];
      businessInputSchema.required=businessInputSchema.required.filter(key=>!serverPins.includes(key));
      aliases.push({alias:binding.alias,operation:binding.operation,target:binding.target,requestPins:binding.requestPins,businessInputSchema});
    }
    return {applicationResourceId:actual.applicationResourceId,applicationVersion:actual.version,artifactSha256:actual.artifactSha256,aliases};
  }
  async function run(action:Action,value:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext) {
    const native=service();
    if(action==="catalog")return catalog(value,invocation);
    const actual=scope(value,invocation);
    if(action==="call")return admit(value,invocation);
    if(action==="status")return native.status(actual,value.handle as string);
    if(action==="cancel"){const canceled=await native.cancel(actual,value.handle as string);return {...canceled,job:canceled.build.job};}
    if(action==="window")return native.window(actual,value.handle as string,{offset:value.offset as number|undefined,limit:value.limit as number|undefined});
    return native.index(actual,value.handle as string,{startOrdinal:value.startOrdinal as number|undefined,limit:value.limit as number|undefined,
      kinds:value.kinds as Array<"vector"|"text"|"image"|"clip"|"context">|undefined,text:value.text as string|undefined});
  }
  return (Object.keys(FREE_APPLICATION_NATIVE_OPERATIONS) as Action[]).map(action=>{
    const mutation=action==="call"||action==="cancel",name=FREE_APPLICATION_NATIVE_OPERATIONS[action];
    return {definition:{operationId:name.replace(/\.v1$/u,""),apiName:name,version:"1.0.0",owner,title:titles[action],description:titles[action]+" through the actual sealed publication and existing native PDF owner.",
      scope:"project",resourceRequired:true,resourceTypes:[PLATFORM_FREE_APPLICATION_RESOURCE_TYPE],projectAccess:mutation?"write":"read",resultAccess:"custom",
      requiredPermissions:[],allowedPrincipalSources:["verified_session"],surfaces:["http","mcp"],effect:action==="call"?"compute":action==="cancel"?"cancel":"read",execution:action==="call"?"job":"sync",
      ...(mutation?{job:{provider:DRAWING_JOB_PROVIDER,action:action==="call"?"submit" as const:"cancel" as const}}:{}),inputSchema:input(action),outputSchema:output(action)},
      isReady:()=>Boolean(consumer()&&context.auth?.resolveModelAuthorityCredential&&context.auth.resolveObjectSecurityPrincipal),
      authorize:async(_value,invocation)=>{
        if(platformModelAccessHasAdditionalAuthority(invocation.access))throw new PlatformOperationError("application_native_delegation_unsupported","Native application ingress does not support additional SDK or model authority.",403);
        if(!invocation.access.projectId||!invocation.access.resourceId||invocation.access.resourceType!==PLATFORM_FREE_APPLICATION_RESOURCE_TYPE)
          throw new PlatformOperationError("invalid_scope","An actual application resource is required.",403);
      },
      ...(action==="call"?{admit}
        :{execute:(value:Readonly<Record<string,unknown>>,invocation:PlatformOperationContext)=>run(action,value,invocation)}),
      authorizeResult:async(value,data,invocation)=>{
        if(action==="call"||action==="cancel"){
          const saved=data as {handle?:string;job?:{jobId:string;attempt:number};build?:{job?:{jobId:string;attempt:number}};expiresAt?:string}|null;
          if(!saved?.handle)throw new PlatformOperationError("application_native_receipt_unavailable","Native application receipt is unavailable.",403);
          const current=await service().status(scope(value,invocation),saved.handle),reference=saved.job??saved.build?.job;
          if(!reference||current.build.job.jobId!==reference.jobId||current.build.job.attempt!==reference.attempt
            ||action==="call"&&current.expiresAt!==saved.expiresAt)throw new PlatformOperationError("application_native_receipt_changed","Native application receipt changed.",409);
        }else if(hash(await run(action,value,invocation))!==hash(data))throw new PlatformOperationError("application_native_result_changed","Native application result changed.",409);
      }} satisfies PlatformOperationContribution;
  });
}
const titles:Record<Action,string>={catalog:"Discover native application capabilities",call:"Run a published application native operation",status:"Read my application native job",
  cancel:"Cancel my application native job",window:"Read a verified application PNG window",index:"Query my application native PDF index"};
