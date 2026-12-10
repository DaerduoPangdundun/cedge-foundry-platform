import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {isDeepStrictEqual} from "node:util";
import type {PlatformOperationIdentity,PlatformOperationResult,PlatformOperationScopeAuthority,PlatformOperationSurface} from "#shared/platform-operations";
import {platformOperationTargetResourceScope} from "#shared/platform-operations";
import type {PlatformOperationContext,PlatformOperationContribution} from "./platform_operation_registry.js";
import type {PlatformOperationTaskBinding,PlatformOperationTaskSnapshot,PlatformOperationTaskRecovery} from "./platform_operation_completion_contract.js";
import {capturePlatformModelAuthorityCredential,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {isPlatformOperationJobAdmission} from "./platform_operation_job_contract.js";
import {samePlatformOperationScopeAuthority,isPlatformOperationScopeAuthority} from "./platform_operation_scope_authority.js";
import {validateOperationSchema} from "./platform_operation_schema_validation.js";

type Identity=Omit<PlatformOperationIdentity,"generation">;
type Entry=PlatformOperationContribution&{identity:PlatformOperationIdentity};
export interface PlatformOperationTaskInvocation {surface:PlatformOperationSurface;signal?:AbortSignal}
interface Host {
  entry(identity:Identity,access:PlatformObjectSetAccessRequest,surface:PlatformOperationSurface):Entry;
  context(access:PlatformObjectSetAccessRequest,signal?:AbortSignal):PlatformOperationContext;
  current(entry:Entry,context:PlatformOperationContext):void;
  scope(entry:Entry,context:PlatformOperationContext):Promise<PlatformOperationScopeAuthority|undefined>;
  input(entry:Entry,value:unknown):Readonly<Record<string,unknown>>;
  json(value:unknown,maximum:number):unknown;
  freeze<T>(value:T):T;
  fail(code:string,message:string,status?:number):never;
}
const timestamp=(value:unknown):value is string=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
const text=(value:unknown):value is string=>typeof value==="string"&&value.length>0&&value.length<=256&&value===value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value);

/** Native completion callbacks remain behind the actual registry, installation witness and current transport authority. */
export function createPlatformOperationCompletionRegistry(host:Host) {
  const deny=(message="Native task completion is unavailable."):never=>host.fail("operation_task_unavailable",message,404);
  function resolve(identity:Identity,access:PlatformObjectSetAccessRequest,invocation:PlatformOperationTaskInvocation) {
    invocation.signal?.throwIfAborted();
    const context=host.context(access,invocation.signal),entry=host.entry(identity,context.access,invocation.surface);
    if(!entry.definition.job?.completion||!entry.completion)return deny();
    return {entry,context:Object.freeze({...context,operation:entry.identity,surface:invocation.surface})};
  }
  function binding(value:unknown,entry:Entry,context:PlatformOperationContext):Readonly<PlatformOperationTaskBinding> {
    const result=host.json(value,64*1024) as PlatformOperationTaskBinding;
    if(!result||typeof result!=="object"||Array.isArray(result)
      ||Object.keys(result).some(key=>!["job","target","authorityExpiresAt","value","scopeAuthority"].includes(key))
      ||!isPlatformOperationJobAdmission(result,entry.definition.job!.provider)||!timestamp(result.authorityExpiresAt)
      ||!result.value||typeof result.value!=="object"||Array.isArray(result.value))return deny();
    const target=result.target;
    if(!target||typeof target!=="object"||!context.access.projectId)return deny();
    const keys=Object.keys(target);
    if(target.kind==="project") {if(keys.some(key=>key!=="kind"))return deny();}
    else if(target.kind==="ontology_resource") {
      if(keys.some(key=>!["kind","resourceId","resourceKind"].includes(key))||!text(target.resourceId)
        ||!["object_type","link_type","interface","action_type"].includes(target.resourceKind))return deny();
    } else if(target.kind==="project_resource") {
      if(keys.some(key=>!["kind","resourceId","resourceType"].includes(key))||!text(target.resourceId)||!text(target.resourceType))return deny();
    } else if(target.kind==="data_connection_source") {
      if(keys.some(key=>!["kind","resourceId","resourceType","sourceId"].includes(key))||!text(target.resourceId)||!text(target.sourceId)||target.resourceType!=="data-connection-source")return deny();
    } else return deny();
    const resource=platformOperationTargetResourceScope(target);
    if(resource.resourceId!==context.access.resourceId||resource.resourceType!==context.access.resourceType)return deny();
    if(entry.definition.scopeAuthority ? !isPlatformOperationScopeAuthority(result.scopeAuthority)||result.scopeAuthority.provider!==entry.definition.scopeAuthority.provider : result.scopeAuthority!==undefined)return deny();
    return host.freeze(result);
  }
  async function fence(entry:Entry,context:PlatformOperationContext,expected:PlatformOperationScopeAuthority|undefined) {
    context.signal?.throwIfAborted();
    const current=await host.scope(entry,context);
    if(!samePlatformOperationScopeAuthority(current,expected))return host.fail("operation_scope_changed","Native task installation authorization changed.",409);
    host.current(entry,context);context.signal?.throwIfAborted();
  }
  function sameJob(actual:PlatformOperationTaskBinding["job"],expected:PlatformOperationTaskBinding["job"]) {
    return actual.provider===expected.provider&&actual.jobId===expected.jobId&&actual.attempt===expected.attempt&&actual.createdAt===expected.createdAt;
  }
  async function recoveryContext(value:PlatformObjectSetAccessRequest,context:PlatformOperationContext) {
    if(!value||typeof value!=="object"||value.mode!=="use"||!value.principal||!["verified_session","api_key","mcp_oauth"].includes(value.principal?.source??"")
      ||value.principal.id!==context.actor||platformModelAccessHasAdditionalAuthority(value)||platformModelAccessHasAdditionalAuthority(context.access)
      ||["organizationId","spaceId","projectId","resourceId","resourceType","scope"].some(key=>value[key as keyof PlatformObjectSetAccessRequest]!==context.access[key as keyof PlatformObjectSetAccessRequest]))return deny();
    const [presented,recovered]=await Promise.all([capturePlatformModelAuthorityCredential(context.access),capturePlatformModelAuthorityCredential(value)]);
    if(!presented||!recovered||!isDeepStrictEqual(presented.reference,recovered.reference))return deny();
    const principal=intersectPlatformPrincipal(intersectPlatformPrincipal(intersectPlatformPrincipal(value.principal,context.access.principal!),presented.principal),recovered.principal);
    const access={...value,principal};copyPlatformModelAccessContext(value,access);
    return host.context(access,context.signal);
  }
  return {
    assertTaskContract(identity:Identity,access:PlatformObjectSetAccessRequest,surface:PlatformOperationSurface):void {
      const {entry,context}=resolve(identity,access,{surface});host.current(entry,context);
    },
    async authorizeTaskScope(identity:Identity,access:PlatformObjectSetAccessRequest,invocation:PlatformOperationTaskInvocation):Promise<void> {
      const {entry,context}=resolve(identity,access,invocation),witness=await host.scope(entry,context);
      await fence(entry,context,witness);
    },
    async recoverTaskAdmission(identity:Identity,input:unknown,access:PlatformObjectSetAccessRequest,invocation:PlatformOperationTaskInvocation):Promise<PlatformOperationTaskRecovery|null> {
      const {entry,context}=resolve(identity,access,invocation);
      if(context.access.mode!=="use"||!["verified_session","api_key","mcp_oauth"].includes(context.access.principal?.source??"")||platformModelAccessHasAdditionalAuthority(context.access))return deny();
      const args=host.input(entry,input),witness=await host.scope(entry,context);
      await fence(entry,context,witness);
      if(!entry.completion!.recoverAdmission)return null;
      const native=await entry.completion!.recoverAdmission(args,context);
      await fence(entry,context,witness);
      if(native===null)return null;
      if(!native||typeof native!=="object"||Array.isArray(native)||Object.keys(native).some(key=>!["admission","access","scopeAuthority"].includes(key)))return deny();
      const originalWitness=native.scopeAuthority;
      if(entry.definition.scopeAuthority ? !isPlatformOperationScopeAuthority(originalWitness)||!samePlatformOperationScopeAuthority(originalWitness,witness) : originalWitness!==undefined)return deny();
      let narrowed=await recoveryContext(native.access,context);
      const bounded=Object.freeze({...narrowed,operation:entry.identity,surface:invocation.surface});
      await fence(entry,bounded,witness);
      const data=host.freeze(host.json(native.admission,512*1024));
      if(!isPlatformOperationJobAdmission(data,entry.definition.job!.provider)||!validateOperationSchema(entry.definition.outputSchema,data).valid)return deny();
      const execution:PlatformOperationResult["execution"]={actor:context.actor,organizationId:context.organizationId,spaceId:context.spaceId,
        ...(context.access.projectId?{projectId:context.access.projectId}:{}),...(context.access.resourceId?{resourceId:context.access.resourceId,resourceType:context.access.resourceType}:{}),
        ...(originalWitness?{scopeAuthority:host.freeze(host.json(originalWitness,4096)) as PlatformOperationScopeAuthority}:{})};
      const admission:PlatformOperationResult={kind:"platform_operation_result",operation:structuredClone(entry.identity),execution,ok:true,data};
      const saved=await this.bindTask(identity,args,admission,narrowed.access,invocation);
      narrowed=await recoveryContext(narrowed.access,context);
      await fence(entry,Object.freeze({...narrowed,operation:entry.identity,surface:invocation.surface}),witness);
      return {admission:host.freeze(admission),access:narrowed.access,binding:saved};
    },
    async bindTask(identity:Identity,input:unknown,admission:PlatformOperationResult,access:PlatformObjectSetAccessRequest,invocation:PlatformOperationTaskInvocation):Promise<PlatformOperationTaskBinding> {
      const {entry,context}=resolve(identity,access,invocation);
      if(context.access.mode!=="use"||!admission.ok||admission.kind!=="platform_operation_result"
        ||admission.operation.operationId!==identity.operationId||admission.operation.apiName!==identity.apiName||admission.operation.version!==identity.version
        ||admission.operation.contractDigest!==identity.contractDigest||admission.operation.owner.kind!==identity.owner.kind||admission.operation.owner.id!==identity.owner.id||admission.operation.owner.version!==identity.owner.version
        ||admission.execution.actor!==context.actor||admission.execution.organizationId!==context.organizationId||admission.execution.spaceId!==context.spaceId
        ||admission.execution.projectId!==context.access.projectId||admission.execution.resourceId!==context.access.resourceId||admission.execution.resourceType!==context.access.resourceType
        ||!isPlatformOperationJobAdmission(admission.data,entry.definition.job!.provider)||!validateOperationSchema(entry.definition.outputSchema,admission.data).valid)return deny();
      const witness=admission.execution.scopeAuthority;
      await fence(entry,context,witness);
      const args=host.input(entry,input),native=await entry.completion!.bind(args,host.freeze(host.json(admission.data,512*1024)) as import("#shared/platform-operations").PlatformOperationJobAdmission,context);
      if(!native||typeof native!=="object"||Array.isArray(native))return deny();
      const {scopeAuthority:_providerWitness,...nativeHandle}=native;
      const saved=binding({...nativeHandle,...(witness?{scopeAuthority:witness}:{})},entry,context);
      if(!sameJob(saved.job,admission.data.job))return deny();
      await fence(entry,context,witness);return saved;
    },
    async readTask(identity:Identity,value:PlatformOperationTaskBinding,access:PlatformObjectSetAccessRequest,invocation:PlatformOperationTaskInvocation):Promise<PlatformOperationTaskSnapshot> {
      const {entry,context}=resolve(identity,access,invocation),saved=binding(value,entry,context);
      await fence(entry,context,saved.scopeAuthority);
      const result=host.json(await entry.completion!.read(saved,context),512*1024) as PlatformOperationTaskSnapshot;
      if(!result||typeof result!=="object"||Array.isArray(result)||Object.keys(result).some(key=>!["job","status","data","isError"].includes(key))
        ||!isPlatformOperationJobAdmission(result,entry.definition.job!.provider)||!sameJob(result.job,saved.job)||!["working","completed","cancelled"].includes(result.status)
        ||result.isError!==undefined&&typeof result.isError!=="boolean")return deny();
      if(result.status==="completed") {
        if(!["completed","failed","interrupted","rejected"].includes(result.job.status)
          ||(result.job.status!=="completed")!==(result.isError===true)
          ||!validateOperationSchema(entry.definition.job!.completion!.outputSchema,result.data).valid
          ||!validateOperationSchema(entry.definition.outputSchema,result.data).valid)return deny();
      } else if(result.data!==undefined||result.isError!==undefined
        ||result.status==="cancelled"&&result.job.status!=="canceled"
        ||result.status==="working"&&!["queued","running","waiting","retry_wait","cancel_requested"].includes(result.job.status))return deny();
      await fence(entry,context,saved.scopeAuthority);return host.freeze(result);
    },
    async cancelTask(identity:Identity,value:PlatformOperationTaskBinding,access:PlatformObjectSetAccessRequest,invocation:PlatformOperationTaskInvocation):Promise<void> {
      const {entry,context}=resolve(identity,access,invocation),saved=binding(value,entry,context);
      await fence(entry,context,saved.scopeAuthority);await entry.completion!.cancel(saved,context);await fence(entry,context,saved.scopeAuthority);
    }
  };
}
