import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformPrincipal} from "#shared/identity";
import type {PlatformOperationIdentity} from "#shared/platform-operations";
import type {AipModelAccessContext} from "../../aip_control/aip_model_access.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {bindPlatformModelAccessContext, capturePlatformModelAuthorityCredential, copyPlatformModelAccessContext,
  platformModelAccessHasAdditionalAuthority, readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {NativeOperationCredentialError, type NativeOperationCredentialAdmission, type NativeOperationCredentialAuthority,
  type NativeOperationCredentialBinding} from "./platform_operation_native_credential.js";
import {platformOperationAuthorityDigest as hash} from "./platform_operation_project_authority.js";

export interface NativeWorkflowCredentialSelection {
 provider:"platform.workflow.native.v1";projectId:string;workflowId:string;workflowVersion:number;definitionDigest:string;
 runId:string;nodeId:string;invocationId:string;nodeAttempt:number;runAttempt:number;parentAuthorityFingerprint:string;parentExpiresAt:string;
 requestSha256:string;intentSha256:string;operation:Omit<PlatformOperationIdentity,"generation">;
 target:{kind:"project_resource";resourceId:string;resourceType:"upload-files"};
}
export interface NativeWorkflowCredentialBinding extends NativeOperationCredentialBinding {resourceId:string;requestSha256:string}
export interface NativeWorkflowCredentialAdmission {
  version: "native-operation-workflow-credential-v1";
  kind: "workflow-invocation";
  workflow: NativeWorkflowCredentialSelection;
  primary: NativeOperationCredentialAdmission;
}
export type NativeWorkflowCredentialPurpose = "read" | "use" | "control";
export interface NativeWorkflowCredentialProvider {
  /** Reopen the actual sealed publication and native source under the original principal ceiling. */
  authorize(selection: Readonly<NativeWorkflowCredentialSelection>, access: PlatformObjectSetAccessRequest,
    purpose: NativeWorkflowCredentialPurpose): Promise<PlatformPrincipal>;
}
interface Brand {selection:NativeWorkflowCredentialSelection;base:PlatformObjectSetAccessRequest;purpose:NativeWorkflowCredentialPurpose}
const WORKFLOW = Symbol("platform.nativeWorkflowInvocation");
const brands = new WeakMap<object, Brand>();
const fail = (): never => {throw new NativeOperationCredentialError();};
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 512 && v.trim() === v;
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/u.test(v);
const keys = (v: unknown, expected: readonly string[]): boolean => Boolean(v && typeof v === "object" && !Array.isArray(v)
  && Object.keys(v).sort().join("\0") === [...expected].sort().join("\0"));
function selection(value:NativeWorkflowCredentialSelection):NativeWorkflowCredentialSelection {
 if(!keys(value,["provider","projectId","workflowId","workflowVersion","definitionDigest","runId","nodeId","invocationId","nodeAttempt","runAttempt","parentAuthorityFingerprint","parentExpiresAt","requestSha256","intentSha256","operation","target"])
  ||value.provider!=="platform.workflow.native.v1"||![value.projectId,value.workflowId,value.runId,value.nodeId,value.invocationId].every(id)
  ||![value.workflowVersion,value.nodeAttempt,value.runAttempt].every(n=>Number.isSafeInteger(n)&&n>=1)
  ||![value.definitionDigest,value.parentAuthorityFingerprint,value.requestSha256,value.intentSha256].every(sha)
  ||typeof value.parentExpiresAt!=="string"||!Number.isFinite(Date.parse(value.parentExpiresAt))||new Date(value.parentExpiresAt).toISOString()!==value.parentExpiresAt
  ||!keys(value.target,["kind","resourceId","resourceType"])||value.target.kind!=="project_resource"||value.target.resourceType!=="upload-files"||!id(value.target.resourceId)
  ||!keys(value.operation,["operationId","apiName","version","owner","contractDigest"])||![value.operation.operationId,value.operation.apiName,value.operation.version].every(id)||!sha(value.operation.contractDigest)
  ||!keys(value.operation.owner,["kind","id","version"])||value.operation.owner.kind!=="platform"||![value.operation.owner.id,value.operation.owner.version].every(id))fail();
 return structuredClone(value);
}
function assertBinding(app: NativeWorkflowCredentialSelection, binding: Pick<NativeWorkflowCredentialBinding,"projectId"|"resourceId"|"operation">) {
  if (app.projectId !== binding.projectId || app.target.resourceId !== binding.resourceId || app.operation.apiName !== binding.operation) fail();
}
function originalBinding(app: NativeWorkflowCredentialSelection, binding: NativeWorkflowCredentialBinding): NativeOperationCredentialBinding {
  assertBinding(app,binding);
  if(binding.requestSha256!==app.requestSha256)fail();
  return {domain:binding.domain,operation:binding.operation,projectId:binding.projectId,
    request:{purpose:"platform-native-workflow-invocation-v1",workflow:app,native:{resourceId:binding.resourceId,requestSha256:binding.requestSha256,request:binding.request}}};
}
function readBrand(access: PlatformObjectSetAccessRequest): Brand {
  const model = readPlatformModelAccessContext(access);
  const token = (model as (AipModelAccessContext & {[WORKFLOW]?: object}) | undefined)?.[WORKFLOW];
  const brand = token && brands.get(token);
  if (!brand || !model || access.projectId !== brand.selection.projectId || access.resourceId !== brand.selection.target.resourceId
    || access.resourceType !== brand.selection.target.resourceType || access.principal?.id !== brand.base.principal?.id
    || access.organizationId !== brand.base.organizationId || access.spaceId !== brand.base.spaceId) return fail();
  return brand;
}

/** Closed committed Workflow-invocation delegation. The original primary-only v1 authority remains unchanged. */
export function createNativeWorkflowCredentialAuthority(options: {
  credentials: NativeOperationCredentialAuthority;
  workflows(): NativeWorkflowCredentialProvider | undefined;
}) {
  const provider = () => options.workflows() ?? fail();
  async function authorize(app: NativeWorkflowCredentialSelection, base: PlatformObjectSetAccessRequest, purpose: NativeWorkflowCredentialPurpose) {
    if(!["read","use","control"].includes(purpose)||Date.parse(app.parentExpiresAt)<=Date.now())return fail();
    const model = readPlatformModelAccessContext(base);
    if (!model || platformModelAccessHasAdditionalAuthority(base) || !base.principal
      || !["verified_session","api_key"].includes(base.principal.source ?? "") || purpose !== "read" && base.mode !== "use") return fail();
    const current = await model.resolvePrincipal(model.actorId,model);
    if (!current || current.id !== model.actorId) return fail();
    const effective = {...base,principal:intersectPlatformPrincipal(model.principal,current)};
    copyPlatformModelAccessContext(base,effective);
    const parentPrincipal=await provider().authorize(structuredClone(app),effective,purpose);
    if(!parentPrincipal||parentPrincipal.id!==model.actorId)return fail();
    // A parent/source lookup may have outlived the actual transport credential.
    const after = await model.resolvePrincipal(model.actorId,model);
    if (!after || after.id !== model.actorId) return fail();
    if(Date.parse(app.parentExpiresAt)<=Date.now())return fail();
    return intersectPlatformPrincipal(intersectPlatformPrincipal(effective.principal,after),parentPrincipal);
  }
  function brand(base: PlatformObjectSetAccessRequest, app: NativeWorkflowCredentialSelection, purpose: NativeWorkflowCredentialPurpose) {
    const primary = readPlatformModelAccessContext(base); if (!primary) return fail();
    const token = Object.freeze({});
    brands.set(token,{base,selection:structuredClone(app),purpose});
    const constrained: AipModelAccessContext & {[WORKFLOW]: object} = {...primary,[WORKFLOW]:token,
      resolvePrincipal:async(actor,tenant) => {
        const current = await primary.resolvePrincipal(actor,tenant);
        if (!current) return current;
        const authorized = await authorize(app,base,purpose);
        return intersectPlatformPrincipal(intersectPlatformPrincipal(current,primary.principal),authorized);
      },
      // A PDF Workflow grant never authorizes an unrelated registered model.
      authorizeModel:async() => fail()};
    return bindPlatformModelAccessContext({...base,organizationId:primary.organizationId,spaceId:primary.spaceId,
      principal:{...structuredClone(primary.principal),id:primary.actorId}},constrained,
      async() => {const snapshot = await capturePlatformModelAuthorityCredential(base);return snapshot ?? fail();},{additionalAuthority:true});
  }
  function admission(value: NativeWorkflowCredentialAdmission) {
    if (!keys(value,["version","kind","workflow","primary"]) || value.version !== "native-operation-workflow-credential-v1"
      || value.kind !== "workflow-invocation" || value.primary?.version !== "native-operation-credential-v1") return fail();
    const selected=selection(value.workflow);if(value.primary.expiresAt>Date.parse(selected.parentExpiresAt))return fail();
    return selected;
  }
  return {
    /** Canonical-only final floor fence after the owner has checked source and native head.
     * This does not authorize the parent and cannot replace assertCaller/authorize. */
    async readPrimaryPrincipal(access:PlatformObjectSetAccessRequest,value:NativeWorkflowCredentialAdmission,binding:NativeWorkflowCredentialBinding):Promise<PlatformPrincipal>{
      const app=admission(value),b=readBrand(access);assertBinding(app,binding);
      if(b.purpose!=="read"||hash(app)!==hash(b.selection))return fail();
      const original=await options.credentials.resolve(value.primary,originalBinding(app,binding));
      const presented=await capturePlatformModelAuthorityCredential(b.base),model=readPlatformModelAccessContext(b.base);
      if(!presented||!model||hash(presented.reference)!==hash(value.primary.credential)||original.actorId!==access.principal?.id
        ||original.organizationId!==access.organizationId||original.spaceId!==access.spaceId)return fail();
      // This resolver rechecks the signed native expiry both before and after
      // canonical IO, even when the parent/session has a longer lifetime.
      const current=await original.resolvePrincipal(original.actorId,original);
      if(!current||current.id!==original.actorId||Date.parse(app.parentExpiresAt)<=Date.now())return fail();
      return intersectPlatformPrincipal(intersectPlatformPrincipal(original.principal,current),b.base.principal!);
    },
    selection(access:PlatformObjectSetAccessRequest){return structuredClone(readBrand(access).selection);},
    assertUse(access:PlatformObjectSetAccessRequest){const b=readBrand(access);if(b.purpose!=="use"||access.mode!=="use")fail();},
    async bind(primary: PlatformObjectSetAccessRequest, input: NativeWorkflowCredentialSelection, purpose: NativeWorkflowCredentialPurpose = "use") {
      const app = selection(input);
      if (primary.projectId !== app.projectId || primary.resourceId || primary.resourceType
        || primary.mode !== "read" && primary.mode !== "use" || purpose !== "read" && primary.mode !== "use"
        || !readPlatformModelAccessContext(primary) || platformModelAccessHasAdditionalAuthority(primary)) fail();
      const model=readPlatformModelAccessContext(primary)!;
      const base=bindPlatformModelAccessContext({...primary,resourceId:app.target.resourceId,resourceType:app.target.resourceType},model,async()=>{
        const captured=await capturePlatformModelAuthorityCredential(primary);if(!captured)return fail();
        const expiresAt=Math.min(Date.parse(app.parentExpiresAt),captured.expiresAt?Date.parse(captured.expiresAt):Infinity);
        if(!Number.isFinite(expiresAt)||expiresAt<=Date.now())return fail();
        return {...captured,expiresAt:new Date(expiresAt).toISOString()};
      });
      if (!await capturePlatformModelAuthorityCredential(base)) fail();
      const principal=await authorize(app,base,purpose);
      const bounded={...base,principal};copyPlatformModelAccessContext(base,bounded);
      return brand(bounded,app,purpose);
    },
    async partition(access: PlatformObjectSetAccessRequest, binding: Pick<NativeWorkflowCredentialBinding,"operation"|"projectId"|"resourceId">) {
      const b = readBrand(access);assertBinding(b.selection,binding);
      await authorize(b.selection,b.base,"read");
      if (!await capturePlatformModelAuthorityCredential(b.base)) fail();
      // The immutable parent invocation partitions lookup; canonical identity remains in the signed proof.
      return hash({purpose:"platform-native-workflow-partition-v1",organizationId:access.organizationId,spaceId:access.spaceId,actor:access.principal!.id,workflow:b.selection});
    },
    async capture(access: PlatformObjectSetAccessRequest, binding: NativeWorkflowCredentialBinding): Promise<NativeWorkflowCredentialAdmission> {
      const b = readBrand(access);assertBinding(b.selection,binding);
      if (access.mode !== "use" || b.base.mode !== "use" || b.purpose!=="use") fail();
      await authorize(b.selection,b.base,"use");
      const primary = await options.credentials.capture(b.base,originalBinding(b.selection,binding));
      await authorize(b.selection,b.base,"use");
      // Resolve verifies the signed original expiry after the last asynchronous domain guard.
      await options.credentials.resolve(primary,originalBinding(b.selection,binding));
      return {version:"native-operation-workflow-credential-v1",kind:"workflow-invocation",workflow:structuredClone(b.selection),primary};
    },
    async restore(value: NativeWorkflowCredentialAdmission, binding: NativeWorkflowCredentialBinding, purpose: NativeWorkflowCredentialPurpose = "use") {
      const app = admission(value), native = originalBinding(app,binding);
      if(value.primary.expiresAt>Date.parse(app.parentExpiresAt))fail();
      const original = await options.credentials.resolve(value.primary,native);
      const base = bindPlatformModelAccessContext({organizationId:original.organizationId,spaceId:original.spaceId,projectId:app.projectId,
        resourceId:app.target.resourceId,resourceType:app.target.resourceType,mode:purpose === "read" ? "read" as const : "use" as const,principal:original.principal},original,
      async() => {
        const current = await options.credentials.resolve(value.primary,native);
        return {reference:structuredClone(value.primary.credential),principal:current.principal,expiresAt:new Date(value.primary.expiresAt).toISOString()};
      });
      const principal=await authorize(app,base,purpose);
      await options.credentials.resolve(value.primary,native);
      const bounded={...base,principal};copyPlatformModelAccessContext(base,bounded);
      return brand(bounded,app,purpose);
    },
    async assertCaller(access: PlatformObjectSetAccessRequest, value: NativeWorkflowCredentialAdmission,
      binding: NativeWorkflowCredentialBinding, purpose: NativeWorkflowCredentialPurpose = "read") {
      const app = admission(value), b = readBrand(access);assertBinding(app,binding);
      if (purpose !== "read" && (access.mode !== "use" || b.base.mode !== "use" || b.purpose!==purpose)) fail();
      if (hash(app) !== hash(b.selection)) fail();
      const original = await options.credentials.resolve(value.primary,originalBinding(app,binding));
      const presented = await capturePlatformModelAuthorityCredential(b.base);
      if (!presented || hash(presented.reference) !== hash(value.primary.credential) || original.actorId !== access.principal?.id
        || original.organizationId !== access.organizationId || original.spaceId !== access.spaceId) fail();
      const base = {...b.base,principal:intersectPlatformPrincipal(original.principal,readPlatformModelAccessContext(access)!.principal)};
      copyPlatformModelAccessContext(b.base,base);
      await authorize(app,base,purpose);
      await options.credentials.resolve(value.primary,originalBinding(app,binding));
    }
  };
}
export type NativeWorkflowCredentialAuthority = ReturnType<typeof createNativeWorkflowCredentialAuthority>;
