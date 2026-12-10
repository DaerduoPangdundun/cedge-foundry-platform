import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {AipModelAccessContext} from "../../aip_control/aip_model_access.js";
import type {ModelAuthorityCredentialSnapshot} from "../identity/credentials/platform_model_authority_credential.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";

const MODEL_ACCESS = Symbol("platform.originalModelAccess");
interface Binding {modelAccess: AipModelAccessContext; captureCredential?: () => Promise<ModelAuthorityCredentialSnapshot>; additionalAuthority?: boolean}

/** Private in-process capability: object spreads retain it, JSON and worker payloads cannot supply it. */
export function bindPlatformModelAccessContext<T extends PlatformObjectSetAccessRequest>(access: T,
  modelAccess: AipModelAccessContext, captureCredential?: Binding["captureCredential"], options: {additionalAuthority?: boolean} = {}): T {
  if (!access.principal || modelAccess.principal.id !== modelAccess.actorId || modelAccess.actorId !== access.principal.id || modelAccess.organizationId !== access.organizationId
    || modelAccess.spaceId !== access.spaceId) throw new Error("Original model credential does not match the operation access scope");
  const captured = {...modelAccess, principal: structuredClone(modelAccess.principal)};
  Object.defineProperty(access, MODEL_ACCESS, {enumerable: true, configurable: false, writable: false,
    value: {modelAccess: captured, ...(captureCredential ? {captureCredential} : {}), ...(options.additionalAuthority ? {additionalAuthority:true} : {})} satisfies Binding});
  return access;
}

export function readPlatformModelAccessContext(access: PlatformObjectSetAccessRequest): AipModelAccessContext | undefined {
  const source = (access as {[MODEL_ACCESS]?: Binding})[MODEL_ACCESS]?.modelAccess;
  if (!source || !access.principal || access.principal.id !== source.actorId || source.organizationId !== access.organizationId
    || source.spaceId !== access.spaceId) return undefined;
  const ceiling = intersectPlatformPrincipal(access.principal, source.principal);
  return {...source, principal: ceiling, resolvePrincipal: async (actor, tenant) => {
    const current = await source.resolvePrincipal(actor, tenant);
    return current ? intersectPlatformPrincipal(current, ceiling) : current;
  }};
}

export async function capturePlatformModelAuthorityCredential(access: PlatformObjectSetAccessRequest): Promise<ModelAuthorityCredentialSnapshot | undefined> {
  const modelAccess = readPlatformModelAccessContext(access);
  if (!modelAccess) return undefined;
  const captured = await (access as {[MODEL_ACCESS]?: Binding})[MODEL_ACCESS]?.captureCredential?.();
  if (captured && (captured.reference.actor !== access.principal?.id || captured.reference.organizationId !== access.organizationId
    || captured.reference.spaceId !== access.spaceId)) throw new Error("Canonical model credential does not match the operation access scope");
  return captured ? {...captured, principal: intersectPlatformPrincipal(captured.principal, modelAccess.principal)} : undefined;
}

/** A primary-credential-only native queue cannot discard opaque SDK/model fences. */
export function platformModelAccessHasAdditionalAuthority(access: PlatformObjectSetAccessRequest): boolean {
  const binding = (access as {[MODEL_ACCESS]?: Binding})[MODEL_ACCESS];
  return binding?.additionalAuthority === true || typeof binding?.modelAccess.authorizeModel === "function";
}

/** The registry deliberately snapshots public access data; transfer this private capability separately. */
export function copyPlatformModelAccessContext(source: PlatformObjectSetAccessRequest, target: PlatformObjectSetAccessRequest): void {
  const binding = (source as {[MODEL_ACCESS]?: Binding})[MODEL_ACCESS];
  const modelAccess = readPlatformModelAccessContext(source);
  if (binding && modelAccess) bindPlatformModelAccessContext(target, modelAccess, binding.captureCredential, {additionalAuthority:binding.additionalAuthority});
}
