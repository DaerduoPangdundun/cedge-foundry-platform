import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformOperationIdentity} from "#shared/platform-operations";
import type {AipModelAccessContext} from "../../aip_control/aip_model_access.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {bindPlatformModelAccessContext, capturePlatformModelAuthorityCredential, copyPlatformModelAccessContext,
  platformModelAccessHasAdditionalAuthority, readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {NativeOperationCredentialError, type NativeOperationCredentialAdmission, type NativeOperationCredentialAuthority,
  type NativeOperationCredentialBinding} from "./platform_operation_native_credential.js";
import {platformOperationAuthorityDigest as hash} from "./platform_operation_project_authority.js";

export interface NativeApplicationCredentialSelection {
  provider: "platform.free-application.native.v1";
  projectId: string;
  applicationResourceId: string;
  applicationVersion: number;
  artifactSha256: string;
  sourceTransactionId: string;
  alias: string;
  bindingSha256: string;
  operation: Omit<PlatformOperationIdentity, "generation">;
  target: {kind: "project_resource"; resourceId: string; resourceType: "upload-files"};
}
export interface NativeApplicationCredentialBinding extends NativeOperationCredentialBinding {resourceId: string}
export interface NativeApplicationCredentialAdmission {
  version: "native-operation-credential-v2";
  kind: "published-application";
  application: NativeApplicationCredentialSelection;
  primary: NativeOperationCredentialAdmission;
}
export type NativeApplicationCredentialPurpose = "read" | "use";
export interface NativeApplicationCredentialProvider {
  /** Reopen the actual sealed publication and native source under the original principal ceiling. */
  authorize(selection: Readonly<NativeApplicationCredentialSelection>, access: PlatformObjectSetAccessRequest,
    purpose: NativeApplicationCredentialPurpose): Promise<void>;
}
interface Brand {selection: NativeApplicationCredentialSelection; base: PlatformObjectSetAccessRequest}
const APP = Symbol("platform.nativePublishedApplication");
const brands = new WeakMap<object, Brand>();
const fail = (): never => {throw new NativeOperationCredentialError();};
const id = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 512 && v.trim() === v;
const sha = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/u.test(v);
const keys = (v: unknown, expected: readonly string[]): boolean => Boolean(v && typeof v === "object" && !Array.isArray(v)
  && Object.keys(v).sort().join("\0") === [...expected].sort().join("\0"));
function selection(value: NativeApplicationCredentialSelection): NativeApplicationCredentialSelection {
  if (!keys(value, ["provider","projectId","applicationResourceId","applicationVersion","artifactSha256","sourceTransactionId","alias","bindingSha256","operation","target"])
    || value.provider !== "platform.free-application.native.v1" || ![value.projectId,value.applicationResourceId,value.sourceTransactionId].every(id)
    || !Number.isSafeInteger(value.applicationVersion) || value.applicationVersion < 1 || !sha(value.artifactSha256) || !sha(value.bindingSha256)
    || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/u.test(value.alias)
    || !keys(value.target,["kind","resourceId","resourceType"]) || value.target.kind !== "project_resource" || value.target.resourceType !== "upload-files" || !id(value.target.resourceId)
    || !keys(value.operation,["operationId","apiName","version","owner","contractDigest"]) || ![value.operation.operationId,value.operation.apiName,value.operation.version].every(id)
    || !sha(value.operation.contractDigest) || !keys(value.operation.owner,["kind","id","version"]) || value.operation.owner.kind !== "platform"
    || ![value.operation.owner.id,value.operation.owner.version].every(id)) fail();
  return structuredClone(value);
}
function assertBinding(app: NativeApplicationCredentialSelection, binding: Pick<NativeApplicationCredentialBinding,"projectId"|"resourceId"|"operation">) {
  if (app.projectId !== binding.projectId || app.target.resourceId !== binding.resourceId || app.operation.apiName !== binding.operation) fail();
}
function originalBinding(app: NativeApplicationCredentialSelection, binding: NativeApplicationCredentialBinding): NativeOperationCredentialBinding {
  assertBinding(app,binding);
  return {domain:binding.domain,operation:binding.operation,projectId:binding.projectId,
    request:{purpose:"platform-native-published-application-v1",application:app,native:{resourceId:binding.resourceId,request:binding.request}}};
}
function readBrand(access: PlatformObjectSetAccessRequest): Brand {
  const model = readPlatformModelAccessContext(access);
  const token = (model as (AipModelAccessContext & {[APP]?: object}) | undefined)?.[APP];
  const brand = token && brands.get(token);
  if (!brand || !model || access.projectId !== brand.selection.projectId || access.resourceId !== brand.selection.target.resourceId
    || access.resourceType !== brand.selection.target.resourceType || access.principal?.id !== brand.base.principal?.id
    || access.organizationId !== brand.base.organizationId || access.spaceId !== brand.base.spaceId) return fail();
  return brand;
}

/** Closed App delegation. The original primary-only v1 authority remains unchanged. */
export function createNativeApplicationCredentialAuthority(options: {
  credentials: NativeOperationCredentialAuthority;
  applications(): NativeApplicationCredentialProvider | undefined;
}) {
  const provider = () => options.applications() ?? fail();
  async function authorize(app: NativeApplicationCredentialSelection, base: PlatformObjectSetAccessRequest, purpose: NativeApplicationCredentialPurpose) {
    const model = readPlatformModelAccessContext(base);
    if (!model || platformModelAccessHasAdditionalAuthority(base) || !base.principal
      || !["verified_session","api_key"].includes(base.principal.source ?? "") || purpose === "use" && base.mode !== "use") return fail();
    const current = await model.resolvePrincipal(model.actorId,model);
    if (!current || current.id !== model.actorId) return fail();
    const effective = {...base,principal:intersectPlatformPrincipal(model.principal,current)};
    copyPlatformModelAccessContext(base,effective);
    await provider().authorize(structuredClone(app),effective,purpose);
    // An App/source lookup may have outlived the actual transport credential.
    const after = await model.resolvePrincipal(model.actorId,model);
    if (!after || after.id !== model.actorId) return fail();
    return intersectPlatformPrincipal(effective.principal,after);
  }
  function brand(base: PlatformObjectSetAccessRequest, app: NativeApplicationCredentialSelection, purpose: NativeApplicationCredentialPurpose) {
    const primary = readPlatformModelAccessContext(base); if (!primary) return fail();
    const token = Object.freeze({});
    brands.set(token,{base,selection:structuredClone(app)});
    const constrained: AipModelAccessContext & {[APP]: object} = {...primary,[APP]:token,
      resolvePrincipal:async(actor,tenant) => {
        const current = await primary.resolvePrincipal(actor,tenant);
        if (!current) return current;
        const authorized = await authorize(app,base,purpose);
        return intersectPlatformPrincipal(intersectPlatformPrincipal(current,primary.principal),authorized);
      },
      // A PDF application grant never authorizes an unrelated registered model.
      authorizeModel:async() => fail()};
    return bindPlatformModelAccessContext({...base,organizationId:primary.organizationId,spaceId:primary.spaceId,
      principal:{...structuredClone(primary.principal),id:primary.actorId}},constrained,
      async() => {const snapshot = await capturePlatformModelAuthorityCredential(base);return snapshot ?? fail();},{additionalAuthority:true});
  }
  function admission(value: NativeApplicationCredentialAdmission) {
    if (!keys(value,["version","kind","application","primary"]) || value.version !== "native-operation-credential-v2"
      || value.kind !== "published-application" || value.primary?.version !== "native-operation-credential-v1") return fail();
    return selection(value.application);
  }
  return {
    async bind(primary: PlatformObjectSetAccessRequest, input: NativeApplicationCredentialSelection, purpose: NativeApplicationCredentialPurpose = "use") {
      const app = selection(input);
      if (primary.projectId !== app.projectId || primary.resourceId !== app.applicationResourceId || primary.resourceType !== "runtime-free-application"
        || primary.mode !== "read" && primary.mode !== "use" || purpose === "use" && primary.mode !== "use"
        || !readPlatformModelAccessContext(primary) || platformModelAccessHasAdditionalAuthority(primary)) fail();
      const base = {...primary,resourceId:app.target.resourceId,resourceType:app.target.resourceType};
      copyPlatformModelAccessContext(primary,base);
      if (!await capturePlatformModelAuthorityCredential(base)) fail();
      await authorize(app,base,purpose);
      return brand(base,app,purpose);
    },
    async partition(access: PlatformObjectSetAccessRequest, binding: Pick<NativeApplicationCredentialBinding,"operation"|"projectId"|"resourceId">) {
      const b = readBrand(access);assertBinding(b.selection,binding);
      await authorize(b.selection,b.base,"read");
      if (!await capturePlatformModelAuthorityCredential(b.base)) fail();
      // Excluding the credential keeps same-key/new-login replays on the old row, where assertCaller rejects them.
      return hash({purpose:"platform-native-app-partition-v1",organizationId:access.organizationId,spaceId:access.spaceId,actor:access.principal!.id,application:b.selection});
    },
    async capture(access: PlatformObjectSetAccessRequest, binding: NativeApplicationCredentialBinding): Promise<NativeApplicationCredentialAdmission> {
      const b = readBrand(access);assertBinding(b.selection,binding);
      if (access.mode !== "use" || b.base.mode !== "use") fail();
      await authorize(b.selection,b.base,"use");
      const primary = await options.credentials.capture(b.base,originalBinding(b.selection,binding));
      await authorize(b.selection,b.base,"use");
      // Resolve verifies the signed original expiry after the last asynchronous domain guard.
      await options.credentials.resolve(primary,originalBinding(b.selection,binding));
      return {version:"native-operation-credential-v2",kind:"published-application",application:structuredClone(b.selection),primary};
    },
    async restore(value: NativeApplicationCredentialAdmission, binding: NativeApplicationCredentialBinding, purpose: NativeApplicationCredentialPurpose = "use") {
      const app = admission(value), native = originalBinding(app,binding);
      const original = await options.credentials.resolve(value.primary,native);
      const base = bindPlatformModelAccessContext({organizationId:original.organizationId,spaceId:original.spaceId,projectId:app.projectId,
        resourceId:app.target.resourceId,resourceType:app.target.resourceType,mode:purpose === "use" ? "use" as const : "read" as const,principal:original.principal},original,
      async() => {
        const current = await options.credentials.resolve(value.primary,native);
        return {reference:structuredClone(value.primary.credential),principal:current.principal,expiresAt:new Date(value.primary.expiresAt).toISOString()};
      });
      await authorize(app,base,purpose);
      await options.credentials.resolve(value.primary,native);
      return brand(base,app,purpose);
    },
    async assertCaller(access: PlatformObjectSetAccessRequest, value: NativeApplicationCredentialAdmission,
      binding: NativeApplicationCredentialBinding, purpose: NativeApplicationCredentialPurpose = "read") {
      const app = admission(value), b = readBrand(access);assertBinding(app,binding);
      if (purpose === "use" && (access.mode !== "use" || b.base.mode !== "use")) fail();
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
export type NativeApplicationCredentialAuthority = ReturnType<typeof createNativeApplicationCredentialAuthority>;
