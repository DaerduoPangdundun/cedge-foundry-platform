import { isDeepStrictEqual } from "node:util";
import type { AipControlSettings, AipProviderConnection, AipRegisteredModel, AipRegisteredModelKind } from "#shared/aip-control";
import type { PlatformPrincipal } from "#shared/identity";
import type { ResolvedPlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";
import { intersectPlatformPrincipal } from "../platform/identity/access/platform_principal_authority.js";
import { AipControlSettingsError } from "./aip_control_errors.js";

/** Server-only model consumer identity. A secret owner never supplies group membership or credential authority. */
export interface AipModelAccessContext extends ResolvedPlatformTenantScope {
  actorId: string;
  principal: PlatformPrincipal;
  /** In-process identity for ephemeral artifacts; never a credential or durable delegation. */
  resolveCredentialIdentity?(): Promise<{kind: "session" | "mcp_oauth"; id: string; expiresAt?: string}>;
  /** Private admission/delegation fence over the actual registered model, never client JSON. */
  authorizeModel?(input: {modelId: string; kind: AipRegisteredModelKind}): Promise<void>;
  resolvePrincipal(actorId: string, tenant: ResolvedPlatformTenantScope): Promise<PlatformPrincipal | null | undefined>;
}
export interface AipModelDispatchState {
  settings: AipControlSettings;
  model: AipRegisteredModel | null;
  provider?: AipProviderConnection;
  credential?: string;
}
const unavailable = () => new AipControlSettingsError("Verified model consumer authority is unavailable.", 403);

/** Capture the original credential once; later identity changes may reduce its rights, never widen them. */
export function createAipModelAccessAuthority(tenant: ResolvedPlatformTenantScope, context?: AipModelAccessContext) {
  const binding = context ? {actorId: context.actorId, organizationId: context.organizationId, spaceId: context.spaceId,
    principal: structuredClone(context.principal), resolvePrincipal: context.resolvePrincipal, authorizeModel: context.authorizeModel} : undefined;
  const scope = {...tenant};
  async function principal() {
    if (!binding || !binding.actorId || binding.actorId !== binding.principal.id || typeof binding.resolvePrincipal !== "function"
      || binding.organizationId !== scope.organizationId || binding.spaceId !== scope.spaceId
      || !["verified_session", "api_key", "function_runtime", "mcp_oauth", "system"].includes(binding.principal.source ?? "unknown")) throw unavailable();
    const current = await binding.resolvePrincipal(binding.actorId, {...scope});
    if (!current || current.id !== binding.actorId) throw unavailable();
    for (const value of [binding.principal, current]) {
      const attributes = value.attributes;
      if (attributes?.organizationId !== undefined && attributes.organizationId !== scope.organizationId
        || attributes?.spaceId !== undefined && attributes.spaceId !== scope.spaceId) throw unavailable();
    }
    return intersectPlatformPrincipal(current, binding.principal);
  }
  return {
    async validate(state: AipModelDispatchState, requestedModel: string | undefined, kind: AipRegisteredModelKind) {
      const {settings, model, provider} = state;
      if (!settings.aipEnabled) throw new AipControlSettingsError("AIP model access is disabled in the platform control panel.", 503);
      if (!model) throw new AipControlSettingsError(`AIP ${kind} model is not registered: ${requestedModel ?? "runtime-default"}`, 409);
      if (model.status !== "enabled") throw new AipControlSettingsError(`AIP model is disabled: ${model.id}`, 409);
      if (provider?.status === "disabled") throw new AipControlSettingsError(`AIP provider connection is disabled: ${provider.id}`, 409);
      if (settings.registeredModelAccess.mode === "nobody") throw new AipControlSettingsError("Registered model access is disabled in the platform control panel.", 403);
      const effective = binding || settings.registeredModelAccess.mode === "groups" ? await principal() : undefined;
      if (settings.registeredModelAccess.mode === "groups" && !settings.registeredModelAccess.groupIds.some(id => effective?.groups?.includes(id)))
        throw new AipControlSettingsError("Registered model access requires an authorized group.", 403);
      await binding?.authorizeModel?.({modelId: model.id, kind: model.kind});
    }
  };
}

/** All provider kinds recheck policy, identity, selected configuration and credential immediately before dispatch. */
export function createAipModelRequestAuthorization(input: {
  authority: ReturnType<typeof createAipModelAccessAuthority>;
  initial: AipModelDispatchState;
  kind: AipRegisteredModelKind;
  loadCurrent(): Promise<AipModelDispatchState>;
}): () => Promise<void> {
  const model = structuredClone(input.initial.model), provider = structuredClone(input.initial.provider), credential = input.initial.credential;
  return async () => {
    const current = await input.loadCurrent();
    await input.authority.validate(current, model?.id, input.kind);
    if (!isDeepStrictEqual(model, current.model) || !isDeepStrictEqual(provider, current.provider) || credential !== current.credential)
      throw new AipControlSettingsError("Model configuration or credential changed; resolve the current provider again.", 409);
  };
}
