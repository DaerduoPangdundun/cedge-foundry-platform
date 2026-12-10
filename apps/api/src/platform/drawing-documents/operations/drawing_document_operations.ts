import type {PlatformOperationSdkAuthoritySnapshot,PlatformOperationTarget} from "#shared/platform-operations";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError,type PlatformOperationContext,type PlatformOperationContribution,type PlatformOperationOwnerContribution} from "../../operations/platform_operation_registry.js";
import {DRAWING_JOB_PROVIDER,type PlatformDrawingDocumentService,type DrawingJobRequest,type DrawingJobInput,type DrawingJobCancel,type DrawingIndexQuery,type DrawingReadPins} from "../drawing_document_contract.js";
import {DRAWING_OPERATIONS,drawingOperationInput,drawingOperationOutput,type DrawingOperationAction} from "./drawing_document_operation_contract.js";
import {drawingDocumentExecuteOperation} from "./drawing_document_execute_operation.js";
export {DRAWING_OPERATIONS} from "./drawing_document_operation_contract.js";
export {DRAWING_EXECUTE_OPERATION} from "./drawing_document_execute_contract.js";
export interface DrawingDocumentOperationServices {drawingDocuments():PlatformDrawingDocumentService|undefined;auth?():{resolveObjectSecurityPrincipal?:unknown}|undefined}
const provider="platform.drawing-documents.source.v1";
export function drawingDocumentOperationContributions(services:DrawingDocumentOperationServices):PlatformOperationOwnerContribution {
  const owner={kind:"platform" as const,id:"drawing-documents",version:"1.0.0"};
  const native=()=>{const service=services.drawingDocuments();if(!service)throw new PlatformOperationError("drawing_document_unavailable","Drawing document service is unavailable.",503);return service;};
  const task=(action:DrawingOperationAction)=>["page","region","index"].includes(action);
  async function run(action:DrawingOperationAction,input:Readonly<Record<string,unknown>>,context:PlatformOperationContext):Promise<unknown> {
    const service=native();
    if(action==="files"||action==="inspect")return service.read(context,{...input,action} as DrawingReadPins&{action:"files"|"inspect"});
    if(task(action))return service.submit(context,{...input,action} as unknown as DrawingJobRequest);
    if(action==="status")return service.getJob(context,input as unknown as DrawingJobInput);
    if(action==="cancel")return service.cancel(context,input as unknown as DrawingJobCancel);
    if(action==="artifact")return service.artifact(context,input as unknown as DrawingJobInput);
    if(action==="chunk")return service.result(context,input as unknown as DrawingJobInput&{offset?:number;limit?:number});
    return service.indexQuery(context,{...input,...(action==="text"?{kinds:["text"]}: {})} as unknown as DrawingIndexQuery);
  }
  async function grant(target:Readonly<PlatformOperationTarget>,requested:Readonly<PlatformOperationSdkAuthoritySnapshot>|undefined,context:PlatformOperationContext) {
    if(target.kind!=="project_resource"||target.resourceType!=="upload-files"||target.resourceId!==context.access.resourceId||context.access.resourceType!=="upload-files")throw new PlatformOperationError("drawing_target_unavailable","The actual drawing upload resource is required.",403);
    const pins=await native().resolvePins(context,typeof requested?.values.branchName==="string"?requested.values.branchName:undefined);
    const value={provider,revision:hash(pins),values:{...pins}};
    if(requested&&hash(requested)!==hash(value))throw new PlatformOperationError("drawing_source_changed","Drawing SDK source or engine changed; issue a current grant.",409);
    return value;
  }
  const operations=(Object.keys(DRAWING_OPERATIONS) as DrawingOperationAction[]).map((action):PlatformOperationContribution=>{
    const admission=task(action),mutation=admission||action==="cancel",apiName=DRAWING_OPERATIONS[action];
    return {definition:{operationId:apiName.replace(/\.v1$/,""),apiName,version:"1.0.0",owner,title:titles[action],description:titles[action]+" using exact project file snapshots and the sealed native PDF engine; quantities remain candidates.",scope:"project",resourceRequired:true,resourceTypes:["upload-files"],
      projectAccess:mutation?"write":"read",resultAccess:"custom",requiredPermissions:[],surfaces:["http","mcp"],allowedPrincipalSources:mutation?["verified_session"]:["verified_session","api_key","mcp_oauth"],
      effect:admission?"compute":action==="cancel"?"cancel":"read",execution:admission?"job":"sync",
      ...(mutation?{job:{provider:DRAWING_JOB_PROVIDER,action:admission?"submit" as const:"cancel" as const}}:{}),
      ...(!mutation?{sdk:{target:"project_resource" as const,authority:{provider},requestPins:{expectedCatalogSha256:"expectedCatalogSha256",engineRevision:"engineRevision",branchName:"branchName",transactionId:"transactionId"}}}:{}),
      inputSchema:drawingOperationInput(action),outputSchema:drawingOperationOutput(action)},isReady:()=>Boolean(services.drawingDocuments()&&services.auth?.()?.resolveObjectSecurityPrincipal),
      authorize:async(_input,context)=>native().authorize(context,mutation),
      ...(!mutation?{authorizeTarget:async(target,context)=>{await grant(target,undefined,context);},resolveSdkGrant:(target,requested,context)=>grant(target,requested,context)}:{}),
      ...(admission?{admit:async(input,context)=>native().submit(context,{...input,action} as unknown as DrawingJobRequest)}:{execute:(input,context)=>run(action,input,context)}),
      authorizeResult:async(input,data,context)=>{
        if(!data||typeof data!=="object")throw new PlatformOperationError("drawing_result_unavailable","Drawing result is unavailable.",403);
        if(mutation){const old=data as Awaited<ReturnType<PlatformDrawingDocumentService["getJob"]>>;await native().getJob(context,{...input,jobId:old.job.jobId} as unknown as DrawingJobInput);}
        else if(hash(await run(action,input,context))!==hash(data))throw new PlatformOperationError("drawing_result_changed","Drawing source or its current authority changed.",409);
      }};
  });
  operations.push(drawingDocumentExecuteOperation(services,owner));
  return {owner,operations};
}
const titles:Record<DrawingOperationAction,string>={files:"List PDF drawing files",inspect:"Inspect a native PDF",page:"Queue PDF page rendering",region:"Queue PDF region rendering",index:"Queue a sealed PDF index",status:"Read my PDF task",cancel:"Cancel my PDF task",artifact:"Inspect my PDF artifact",chunk:"Read a verified PDF raster byte chunk",query:"Query a sealed native PDF index",text:"Search original native PDF text"};
