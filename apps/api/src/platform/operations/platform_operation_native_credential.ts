import {createHash, createHmac, randomBytes, timingSafeEqual} from "node:crypto";
import {closeSync, openSync, writeFileSync} from "node:fs";
import type {PlatformPrincipal} from "#shared/identity";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {AipModelAccessContext} from "../../aip_control/aip_model_access.js";
import type {PlatformAuthService} from "../identity/platform_auth.js";
import {validModelAuthorityCredentialReference, type ModelAuthorityCredentialReference} from "../identity/credentials/platform_model_authority_credential.js";
import {resolveExternalModelCredential} from '../identity/credentials/platform_external_model_credential.js';
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {capturePlatformModelAuthorityCredential, readPlatformModelAccessContext, platformModelAccessHasAdditionalAuthority} from "../model-resources/platform_model_access_context.js";
import {platformRuntimeSecretPath, readPlatformRuntimeSecretFile} from "../../core/runtime/security/platform_runtime_secret_file.js";

export interface NativeOperationCredentialBinding {domain: string; operation: string; projectId: string; request: unknown}
/** Private native queue record, never an HTTP credential or a public operation result. */
export interface NativeOperationCredentialAdmission {
  version: "native-operation-credential-v1";
  namespace: string;
  domain: string;
  operation: string;
  requestSha256: string;
  authorityFingerprint: string;
  organizationId: string;
  spaceId: string;
  actor: string;
  projectId: string;
  accessMode: "use";
  credential: ModelAuthorityCredentialReference;
  ceiling: PlatformPrincipal;
  issuedAt: number;
  expiresAt: number;
  signature: string;
}
export interface NativeOperationCredentialAuthorityOptions {
  appRoot: string;
  namespace: string;
  auth(): Pick<PlatformAuthService, "resolveModelAuthorityCredential"> | undefined;
  now?(): number;
  maxLifetimeMs?: number;
}
export class NativeOperationCredentialError extends Error {
  constructor(readonly status = 403) {super("Native job original credential is unavailable, expired or changed.");}
}
const fail = (status = 403): never => {throw new NativeOperationCredentialError(status);};
const identifier = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512 && value === value.trim();
const canonical = (value: unknown): unknown => {
  if (value === undefined) return undefined;
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null))
    return Object.fromEntries(Object.entries(value).filter(([,item]) => item !== undefined).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([key,item]) => [key,canonical(item)]));
  return fail();
};
function digest(value: unknown): string {
  let text: string | undefined;
  try {text = JSON.stringify(canonical(value));} catch {return fail();}
  if (!text || Buffer.byteLength(text) > 256 * 1024) return fail();
  return createHash("sha256").update(text).digest("hex");
}
function validBinding(binding: NativeOperationCredentialBinding): void {
  if (!/^[a-z][a-z0-9-]{0,63}$/u.test(binding.domain) || !identifier(binding.operation) || !identifier(binding.projectId)) fail();
}

/** Canonical transport authority for native workers. Domain source/model/installation checks remain mandatory. */
export function createNativeOperationCredentialAuthority(options: NativeOperationCredentialAuthorityOptions) {
  const now = options.now ?? Date.now, lifetime = options.maxLifetimeMs ?? 24 * 60 * 60 * 1000;
  if (!identifier(options.namespace) || !Number.isSafeInteger(lifetime) || lifetime < 1 || lifetime > 24 * 60 * 60 * 1000) fail(503);
  function secret(create: boolean): string {
    const path = platformRuntimeSecretPath(options.appRoot, "native-operation-credential-key");
    const existing = readPlatformRuntimeSecretFile(path);
    if (existing) return /^[A-Za-z0-9_-]{43}$/u.test(existing) ? existing : fail(503);
    if (!create) return fail(503);
    const value = randomBytes(32).toString("base64url");
    try {const fd = openSync(path, "wx", 0o600); try {writeFileSync(fd, `${value}\n`, "utf8");} finally {closeSync(fd);} return value;}
    catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const current = readPlatformRuntimeSecretFile(path); return current && /^[A-Za-z0-9_-]{43}$/u.test(current) ? current : fail(503);}
  }
  const sign = (value: Omit<NativeOperationCredentialAdmission,"signature">, create = false) => createHmac("sha256", secret(create)).update(`platform-native-operation-credential-v1\0${digest(value)}`).digest("hex");
  async function current(reference: ModelAuthorityCredentialReference) {
    const auth = options.auth(); if (!auth?.resolveModelAuthorityCredential) return fail(503);
    let result;
    try {result = reference.kind === 'mcp_oauth' ? await resolveExternalModelCredential(auth,reference) : await auth.resolveModelAuthorityCredential(reference);} catch {return fail();}
    if (!result || digest(result.reference) !== digest(reference) || result.principal.id !== reference.actor
      || result.principal.source !== (reference.kind === "session" ? "verified_session" : reference.kind === 'mcp_oauth' ? 'mcp_oauth' : "api_key")) return fail();
    return result;
  }
  function verify(value: NativeOperationCredentialAdmission, binding: NativeOperationCredentialBinding) {
    validBinding(binding);
    if (!value || value.version !== "native-operation-credential-v1" || value.namespace !== options.namespace || value.domain !== binding.domain || value.operation !== binding.operation
      || value.requestSha256 !== digest(binding.request) || value.projectId !== binding.projectId || value.accessMode !== "use" || ![value.organizationId,value.spaceId,value.actor].every(identifier)
      || !/^[a-f0-9]{64}$/u.test(value.authorityFingerprint) || !validModelAuthorityCredentialReference(value.credential)
      || value.credential.actor !== value.actor || value.credential.organizationId !== value.organizationId || value.credential.spaceId !== value.spaceId
      || value.ceiling?.id !== value.actor || value.ceiling.source !== (value.credential.kind === "session" ? "verified_session" : value.credential.kind === 'mcp_oauth' ? 'mcp_oauth' : "api_key")
      || !Number.isSafeInteger(value.issuedAt) || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= value.issuedAt
      || value.expiresAt - value.issuedAt > lifetime || value.issuedAt > now() || value.expiresAt <= now() || !/^[a-f0-9]{64}$/u.test(value.signature)) fail();
    const {signature,...body} = value;
    if (!timingSafeEqual(Buffer.from(signature),Buffer.from(sign(body)))) fail();
  }
  return {
    async capture(access: PlatformObjectSetAccessRequest, binding: NativeOperationCredentialBinding): Promise<NativeOperationCredentialAdmission> {
      validBinding(binding);
      const consumer = readPlatformModelAccessContext(access);
      if (!consumer || platformModelAccessHasAdditionalAuthority(access) || !access.principal || !["verified_session","api_key","mcp_oauth"].includes(access.principal.source ?? "")
        || ![access.organizationId,access.spaceId,consumer.actorId].every(identifier) || access.projectId !== binding.projectId || access.mode !== "use") return fail();
      const captured = await capturePlatformModelAuthorityCredential(access); if (!captured) return fail();
      const capturedSource=captured.reference.kind === 'session' ? 'verified_session' : captured.reference.kind === 'mcp_oauth' ? 'mcp_oauth' : 'api_key';
      if(capturedSource!==access.principal.source || captured.principal.source!==capturedSource || consumer.principal.source!==capturedSource)return fail();
      const fresh = await current(captured.reference), principal = await consumer.resolvePrincipal(consumer.actorId,{organizationId:consumer.organizationId,spaceId:consumer.spaceId});
      if (!principal || principal.id !== consumer.actorId || captured.reference.actor !== consumer.actorId) return fail();
      const ceiling = intersectPlatformPrincipal(intersectPlatformPrincipal(captured.principal,consumer.principal),intersectPlatformPrincipal(fresh.principal,principal));
      const issuedAt = now(), credentialExpiry = captured.expiresAt ? Date.parse(captured.expiresAt) : Infinity;
      const expiresAt = Math.min(issuedAt + lifetime,credentialExpiry);
      if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) || expiresAt <= issuedAt) return fail();
      const authority = {namespace:options.namespace,domain:binding.domain,operation:binding.operation,organizationId:access.organizationId!,spaceId:access.spaceId!,
        actor:consumer.actorId,projectId:binding.projectId,accessMode:"use" as const,credential:structuredClone(captured.reference),ceiling:structuredClone(ceiling)};
      const body = {version:"native-operation-credential-v1" as const,...authority,requestSha256:digest(binding.request),authorityFingerprint:digest(authority),issuedAt,expiresAt};
      return {...body,signature:sign(body,true)};
    },
    async resolve(admission: NativeOperationCredentialAdmission, binding: NativeOperationCredentialBinding): Promise<AipModelAccessContext> {
      verify(admission,binding);
      const fresh = await current(admission.credential);
      verify(admission,binding);
      const ceiling = structuredClone(admission.ceiling);
      return {actorId:admission.actor,organizationId:admission.organizationId,spaceId:admission.spaceId,
        principal:intersectPlatformPrincipal(fresh.principal,ceiling), resolvePrincipal:async (actor,tenant) => {
          verify(admission,binding);
          if (actor !== admission.actor || tenant.organizationId !== admission.organizationId || tenant.spaceId !== admission.spaceId) return fail();
          const principal = (await current(admission.credential)).principal;
          verify(admission,binding);
          return intersectPlatformPrincipal(principal,ceiling);
        }};
    }
  };
}
export type NativeOperationCredentialAuthority = ReturnType<typeof createNativeOperationCredentialAuthority>;
