import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAuthService} from "../identity/platform_auth.js";
import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {PlatformOperationRegistry,PlatformOperationContext} from "../operations/platform_operation_registry.js";
import type {NativeWorkflowOperationProvider,NativeWorkflowDefinitionBinding,NativeWorkflowOutputSelection,NativeWorkflowOutputReadSession} from "../operations/platform_operation_native_workflow_provider.js";
import type {NativeWorkflowCredentialAuthority} from "../operations/platform_operation_native_workflow_credential.js";
import type {PlatformOperationTaskBinding,PlatformOperationTaskSnapshot} from "../operations/platform_operation_completion_contract.js";
import {platformOperationAuthorityDigest as hash,resolvePlatformOperationProjectAuthority} from "../operations/platform_operation_project_authority.js";
import {copyPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {validateOperationSchema} from "../operations/platform_operation_schema_validation.js";
import {drawingError} from "./drawing_document_error.js";
import {DRAWING_WORKFLOW_EXECUTE_OPERATION,type DrawingJobRequest,type DrawingTaskRequestPin,type DrawingTaskBinding,type DrawingTaskResultWindow,type DrawingTaskIndexProjection} from "./drawing_document_contract.js";
import {projectDrawingTaskCompletion} from "./drawing_document_task_completion.js";
import {drawingExecuteInputSchema} from "./operations/drawing_document_execute_contract.js";
import {drawingWorkflowProjectionSchema,drawingWorkflowTaskCompletionSchema,WORKFLOW_NATIVE_READ_OPERATION} from "./operations/drawing_document_workflow_contract.js";
import type {DrawingDocumentOperationServices} from "./operations/drawing_document_operations.js";
export interface DrawingWorkflowProviderServices extends DrawingDocumentOperationServices {auth():PlatformAuthService|undefined;projects():PlatformProjectService|undefined;operations():PlatformOperationRegistry|undefined;workflowCredentials():NativeWorkflowCredentialAuthority|undefined}
export function createDrawingDocumentWorkflowProvider(services:DrawingWorkflowProviderServices):NativeWorkflowOperationProvider {
 const native=()=>services.drawingDocuments()??drawingError("Workflow PDF owner is unavailable.",503),registry=()=>services.operations()??drawingError("Workflow operation registry is unavailable.",503),credentials=()=>services.workflowCredentials()??drawingError("Workflow delegated authority is unavailable.",503);
 async function authoring(parent:PlatformObjectSetAccessRequest,resourceId:string):Promise<PlatformOperationContext>{
  if(!parent.principal?.id||!parent.projectId||parent.resourceId||parent.resourceType)return drawingError();
  const access={...parent,resourceId,resourceType:"upload-files",mode:"use" as const};copyPlatformModelAccessContext(parent,access);
  const context={organizationId:parent.organizationId!,spaceId:parent.spaceId!,actor:parent.principal.id,access,surface:"workflow" as const};
  await native().authorize(context);return context;
 }
 async function bound(context:PlatformOperationContext,binding:Readonly<PlatformOperationTaskBinding>){
  if(binding.target.kind!=="project_resource"||binding.target.resourceId!==context.access.resourceId||binding.target.resourceType!=="upload-files"||binding.job.provider!=="platform.drawing-documents.v1")return drawingError();
  const value=await native().taskBinding(context,binding.job,binding.value as unknown as DrawingTaskRequestPin);if(value.authorityExpiresAt!==binding.authorityExpiresAt)return drawingError();return value;
 }
 async function bindAdmission(context:PlatformOperationContext,input:Readonly<Record<string,unknown>>,build:Awaited<ReturnType<ReturnType<typeof native>["submit"]>>){
  const actual=await native().taskBinding(context,build.job,input as unknown as DrawingJobRequest);
  return {job:actual.build.job,target:{kind:"project_resource" as const,resourceId:context.access.resourceId!,resourceType:"upload-files"},authorityExpiresAt:actual.authorityExpiresAt,value:actual.request as unknown as Readonly<Record<string,unknown>>};
 }
 async function snapshot(context:PlatformOperationContext,value:DrawingTaskBinding,projection:NativeWorkflowOutputSelection,reader:{resultWindow(window:{offset:number;limit:number}):Promise<DrawingTaskResultWindow>;indexProjection(window:NativeWorkflowOutputSelection&{kind:"native_index"}):Promise<DrawingTaskIndexProjection>}):Promise<PlatformOperationTaskSnapshot>{
  const job=value.build.job;
  if(job.status==="canceled"){if(!value.build.engineStopConfirmed)return drawingError();return {job,status:"cancelled"};}
  if(["queued","running","cancel_requested"].includes(job.status))return {job,status:"working"};
  let data:ReturnType<typeof projectDrawingTaskCompletion>;
  if(job.status==="completed"){
   const receipt=projection.kind==="native_index"?await reader.indexProjection(projection):await reader.resultWindow({offset:projection.offset??0,limit:projection.limit??131072});
   data=projectDrawingTaskCompletion(value.build,receipt);
   const selection=credentials().selection(context.access),result=(data as unknown as {result:{continuation:unknown}}).result;
   if(projection.kind==="png_window"){const window=receipt as DrawingTaskResultWindow;result.continuation=window.eof?null:{operation:WORKFLOW_NATIVE_READ_OPERATION,arguments:{runId:selection.runId,nodeId:selection.nodeId,projection:{kind:"png_window",offset:window.nextOffset,limit:131072}}};}
   else {const p=(receipt as DrawingTaskIndexProjection).projection;result.continuation=p.scanComplete===true?null:{operation:WORKFLOW_NATIVE_READ_OPERATION,arguments:{runId:selection.runId,nodeId:selection.nodeId,projection:{...projection,startOrdinal:p.nextOrdinal,limit:projection.limit??100}}};}
  }else if(job.status==="failed"||job.status==="interrupted")data=projectDrawingTaskCompletion(value.build);else return drawingError();
  if(Buffer.byteLength(JSON.stringify(data))>256000||!validateOperationSchema(drawingWorkflowTaskCompletionSchema,data).valid)return drawingError("Workflow native output exceeds its exact contract.",413);
  return {job,status:"completed",data,isError:job.status!=="completed"};
 }
 type ReadState={closed:boolean;fingerprint:string;binding:PlatformOperationTaskBinding;cache:Map<string,PlatformOperationTaskSnapshot>;pending:Map<string,Promise<PlatformOperationTaskSnapshot>>;value:DrawingTaskBinding;reader:{resultWindow(window:{offset:number;limit:number}):Promise<DrawingTaskResultWindow>;indexProjection(window:NativeWorkflowOutputSelection&{kind:"native_index"}):Promise<DrawingTaskIndexProjection>};refresh():Promise<void>;dispose():void};
 const sessions=new WeakMap<NativeWorkflowOutputReadSession,ReadState>();
 const contextFingerprint=(context:PlatformOperationContext)=>hash({organizationId:context.organizationId,spaceId:context.spaceId,actor:context.actor,surface:context.surface,operation:context.operation,access:context.access,selection:credentials().selection(context.access)});
 const outputKey=(p:NativeWorkflowOutputSelection)=>hash(p.kind==="png_window"?{kind:p.kind,offset:p.offset??0,limit:p.limit??131072}:{kind:p.kind,startOrdinal:p.startOrdinal??0,limit:p.limit??100,...(p.kinds?{kinds:p.kinds}:{}),...(p.text!==undefined?{text:p.text}:{})});
 const provider:NativeWorkflowOperationProvider={apiName:DRAWING_WORKFLOW_EXECUTE_OPERATION,
  async openOutputRead(context,binding){
   if(binding.target.kind!=="project_resource"||binding.target.resourceId!==context.access.resourceId||binding.target.resourceType!=="upload-files"||binding.job.provider!=="platform.drawing-documents.v1")return drawingError();
   const owned=structuredClone(binding),fingerprint=contextFingerprint(context),owner=native();
   const actual=owner.openWorkflowTaskRead?await owner.openWorkflowTaskRead(context,owned.job,owned.value as unknown as DrawingTaskRequestPin):undefined;
   const value=actual?.binding??await bound(context,owned);
   if(value.authorityExpiresAt!==owned.authorityExpiresAt){actual?.close();return drawingError();}
   const state:ReadState={closed:false,fingerprint,binding:owned,cache:new Map(),pending:new Map(),value,
    reader:actual?{resultWindow:w=>actual.resultWindow(w),indexProjection:w=>actual.indexProjection({startOrdinal:w.startOrdinal,limit:w.limit??100,...(w.kinds?{kinds:w.kinds}:{}),...(w.text!==undefined?{text:w.text}:{})})}:{resultWindow:w=>owner.taskResultWindow(context,value.build.job,value.request,w),indexProjection:w=>owner.taskIndexProjection(context,value.build.job,value.request,{startOrdinal:w.startOrdinal,limit:w.limit??100,...(w.kinds?{kinds:w.kinds}:{}),...(w.text!==undefined?{text:w.text}:{})})},
    async refresh(){if(actual)await actual.revalidate();else{const current=await bound(context,owned);if(hash(current)!==hash(value))return drawingError("Native Workflow result changed.",409);}},
    dispose(){actual?.close();}};
   function current(session:NativeWorkflowOutputReadSession){const s=sessions.get(session);if(!s||s.closed)return drawingError("Native Workflow read call is closed.",409);try{context.signal?.throwIfAborted();if(native()!==owner||hash(binding)!==hash(s.binding)||contextFingerprint(context)!==s.fingerprint)return drawingError("Native Workflow read scope changed.",409);}catch(error){s.closed=true;s.cache.clear();s.pending.clear();s.dispose();throw error;}return s;}
   function close(session:NativeWorkflowOutputReadSession){const s=sessions.get(session);if(s){s.closed=true;s.cache.clear();s.pending.clear();s.dispose();}}
   const session:NativeWorkflowOutputReadSession={
    async read(projection){
     const s=current(this);
     try{
      if(!validateOperationSchema(drawingWorkflowProjectionSchema,projection).valid)return drawingError("Invalid bounded native output selection.",422);
      const key=outputKey(projection),cached=s.cache.get(key);
      if(cached){await s.refresh();current(this);return structuredClone(cached);}
      let pending=s.pending.get(key);
      if(!pending){
       if(new Set([...s.cache.keys(),...s.pending.keys()]).size>=2)return drawingError("Native read call exceeds its projection count.",413);
       pending=(async()=>{if(s.value.build.job.status!=="completed")await s.refresh();const result=await snapshot(context,s.value,structuredClone(projection),s.reader);current(this);s.cache.set(key,structuredClone(result));return result;})();
       s.pending.set(key,pending);
      }
      try{const result=await pending;current(this);return structuredClone(result);}finally{s.pending.delete(key);}
     }catch(error){close(this);throw error;}
    },
    async authorizeOutput(output,projection){try{const result=await this.read(projection);if(result.status!=="completed"||hash(result.data)!==hash(output))return drawingError("Native Workflow output or source changed.",409);}catch(error){close(this);throw error;}},
    async revalidate(){const s=current(this);try{await s.refresh();current(this);}catch(error){close(this);throw error;}},
    close(){close(this);}
   };
   sessions.set(session,state);return Object.freeze(session);
  },
  async context(parent,selection,purpose,signal){const access=await credentials().bind(parent,selection,purpose),operation=registry().resolveResultOriginIdentity(selection.operation,access,"workflow");if(!access.principal?.id)return drawingError();return {organizationId:access.organizationId!,spaceId:access.spaceId!,actor:access.principal.id,access,operation,surface:"workflow",signal};},
  async catalog(parent,query={}){
   if(!native().workflowDelegationAvailable())return {items:[]};if(!parent.projectId||!parent.principal?.id||parent.resourceId||parent.resourceType)return drawingError();
   const context={organizationId:parent.organizationId!,spaceId:parent.spaceId!,actor:parent.principal.id,access:parent};
   const authority=await resolvePlatformOperationProjectAuthority({auth:services.auth,projects:services.projects},context,{mode:"write",allowedPrincipalSources:["verified_session"]});
   const projects=services.projects()??drawingError();let resources:Array<{resourceId:string;resourceType:string;name:string}>=[];
   if(query.resourceId){const value=await projects.getResource!(parent.projectId,query.resourceId,authority.projectAccess);if(value.resource?.resourceType!=="upload-files"||value.resource.status!=="active")return drawingError();resources=[value.resource];}
   else {let cursor:string|undefined;const seen=new Set<string>();for(let page=0;page<10;page++){const value=await projects.listResources(parent.projectId,{...authority.projectAccess,status:"active",limit:100,cursor});resources.push(...value.items.filter(x=>x.resourceType==="upload-files"));cursor=value.page.nextCursor??undefined;if(!cursor)break;if(seen.has(cursor)||page===9)return drawingError("Workflow source directory exceeds its bounded page budget.",413);seen.add(cursor);}}
   if(resources.length>25)return drawingError("Select a source resource to narrow the Workflow catalog.",413);
   const businessInputSchema=structuredClone(drawingExecuteInputSchema),serverPins=["expectedCatalogSha256","engineRevision","branchName","transactionId","idempotencyKey"];
   for(const key of serverPins)delete(businessInputSchema.properties as Record<string,unknown>)[key];
   businessInputSchema.required=businessInputSchema.required.filter(key=>!serverPins.includes(key));
   const items=[];for(const source of resources){const scoped=await authoring(parent,source.resourceId),entry=registry().list(scoped.access,"workflow").find(x=>x.identity.apiName===DRAWING_WORKFLOW_EXECUTE_OPERATION);if(!entry)continue;
    const pins=await native().resolvePins(scoped,query.branchName),files=await native().read(scoped,{action:"files",...pins}) as {files:Array<{fileId:string;fileName:string;sha256:string}>};
    const {generation,...operation}=entry.identity;items.push({title:source.name,operation,target:{kind:"project_resource" as const,resourceId:source.resourceId,resourceType:"upload-files" as const},requestPins:{...pins},businessInputSchema:structuredClone(businessInputSchema),files:files.files.map(file=>({fileId:file.fileId,name:file.fileName,sourceSha256:file.sha256}))});}
   return {items};
  },
  async validateBinding(parent,binding:NativeWorkflowDefinitionBinding){
   if(Object.hasOwn(binding.requestPins,"idempotencyKey"))return drawingError("The native Workflow key is server-derived.",422);
   if(binding.operation.apiName!==DRAWING_WORKFLOW_EXECUTE_OPERATION||binding.target.kind!=="project_resource"||binding.target.resourceType!=="upload-files")return drawingError();
   const context=await authoring(parent,binding.target.resourceId);registry().resolveResultOriginIdentity(binding.operation,context.access,"workflow");
   const pins=await native().resolvePins(context,typeof binding.requestPins.branchName==="string"?binding.requestPins.branchName:undefined);
   for(const [key,value] of Object.entries(binding.requestPins)){const schema=(drawingExecuteInputSchema.properties as Record<string,unknown>)[key];if(!schema||!validateOperationSchema(schema as Record<string,unknown>,value).valid)return drawingError("Invalid Workflow native input pin.",422);if(key in pins&&value!==pins[key as keyof typeof pins])return drawingError("Workflow source pin changed.",409);}
   for(const [key,value] of Object.entries(pins))if(binding.requestPins[key]!==value)return drawingError("Workflow source pins must be complete and current.",409);
   if(binding.requestPins.fileId!==undefined||binding.requestPins.sourceSha256!==undefined){
    const files=await native().read(context,{action:"files",...pins}) as {files:Array<{fileId:string;sha256:string}>};
    if(typeof binding.requestPins.fileId!=="string"||typeof binding.requestPins.sourceSha256!=="string"||!files.files.some(file=>file.fileId===binding.requestPins.fileId&&file.sha256===binding.requestPins.sourceSha256))return drawingError("Workflow PDF file pin is not in the current authorized source.",409);
   }
  },
  async validateNode(context,input){if(!validateOperationSchema(drawingExecuteInputSchema,input).valid)return drawingError("Invalid Workflow PDF input.",422);await native().authorize(context,true);const pins=await native().resolvePins(context,String(input.branchName));for(const [key,value] of Object.entries(pins))if(input[key]!==value)return drawingError("Workflow source pin changed.",409);},
  async admit(context,input){await provider.validateNode(context,input);const build=await native().submit(context,input as unknown as DrawingJobRequest);return {admission:{phase:"admitted",job:build.job,build},binding:await bindAdmission(context,input,build)};},
  async recover(context,input){const recovered=await native().recoverTaskAdmission(context,input as unknown as DrawingJobRequest);if(!recovered)return null;return {admission:recovered.admission,binding:await bindAdmission(context,input,recovered.admission.build),access:recovered.authorityContext.access};},
  async read(context,binding,projection){
   if(!validateOperationSchema(drawingWorkflowProjectionSchema,projection).valid)return drawingError("Invalid bounded native output selection.",422);
   const value=await bound(context,binding),job=value.build.job;if(job.status==="canceled"){if(!value.build.engineStopConfirmed)return drawingError();return {job,status:"cancelled"};}
   if(["queued","running","cancel_requested"].includes(job.status))return {job,status:"working"};
   let data:ReturnType<typeof projectDrawingTaskCompletion>;
   if(job.status==="completed"){
    const receipt=projection.kind==="native_index"?await native().taskIndexProjection(context,job,value.request,{startOrdinal:projection.startOrdinal,limit:projection.limit??100,...(projection.kinds?{kinds:projection.kinds}:{}),...(projection.text!==undefined?{text:projection.text}:{})}):await native().taskResultWindow(context,job,value.request,{offset:projection.offset??0,limit:projection.limit??131072});
    data=projectDrawingTaskCompletion(value.build,receipt);
    const selection=credentials().selection(context.access),result=(data as unknown as {result:{continuation:unknown}}).result;
    if(projection.kind==="png_window"){const window=receipt as Awaited<ReturnType<ReturnType<typeof native>["taskResultWindow"]>>;result.continuation=window.eof?null:{operation:WORKFLOW_NATIVE_READ_OPERATION,arguments:{runId:selection.runId,nodeId:selection.nodeId,projection:{kind:"png_window",offset:window.nextOffset,limit:131072}}};}
    else {const p=(receipt as Awaited<ReturnType<ReturnType<typeof native>["taskIndexProjection"]>>).projection;result.continuation=p.scanComplete===true?null:{operation:WORKFLOW_NATIVE_READ_OPERATION,arguments:{runId:selection.runId,nodeId:selection.nodeId,projection:{...projection,startOrdinal:p.nextOrdinal,limit:projection.limit??100}}};}
   }else if(job.status==="failed"||job.status==="interrupted")data=projectDrawingTaskCompletion(value.build);else return drawingError();
   if(Buffer.byteLength(JSON.stringify(data))>256000||!validateOperationSchema(drawingWorkflowTaskCompletionSchema,data).valid)return drawingError("Workflow native output exceeds its exact contract.",413);
   await bound(context,binding);return {job,status:"completed",data,isError:job.status!=="completed"};
  },
  async cancel(context,binding){const value=await bound(context,binding);if(!["queued","running","cancel_requested"].includes(value.build.job.status))return;const source=value.build.source;await native().cancel(context,{jobId:value.build.job.jobId,expectedRevision:value.build.revision,...source});},
  async authorizeOutput(context,binding,output,projection){const current=await provider.read(context,binding,projection);if(current.status!=="completed"||hash(current.data)!==hash(output))return drawingError("Native Workflow output or source changed.",409);}
 };
 return provider;
}
