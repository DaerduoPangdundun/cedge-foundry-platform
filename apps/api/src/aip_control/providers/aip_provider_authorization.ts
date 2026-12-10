import type { AipControlSettings, AipRegisteredModelKind, AipRegisteredModel } from "#shared/aip-control";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { createPlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import type { PlatformTenantScope, ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { AipControlSettingsError } from "../aip_control_errors.js";
import { createAipModelAccessAuthority, createAipModelRequestAuthorization } from "../aip_model_access.js";
import type { AipCredentialActor, AipLlmProviderConfigOptions } from "../contracts/aip_control_contracts.js";
import { selectAipModelCredentialRef, providerConnectionForModel } from "../credentials/aip_credential_policy.js";
import { requireAipTenantScope } from "../access/aip_control_tenant.js";
import { readAipControlSettings } from "../settings/aip_control_settings.js";
import { selectAipRegisteredModel } from "../models/aip_model_selection.js";

export async function resolveAipModelSecretApiKey(
  appRoot: string,
  settings: AipControlSettings,
  selectedModel: AipRegisteredModel | null,
  actor: AipCredentialActor | null | undefined,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  tenantScope?: PlatformTenantScope
): Promise<string | undefined> {
  const credentialRef = selectAipModelCredentialRef(settings, selectedModel, actor);
  if (!credentialRef) return undefined;
  try {
    return await createPlatformSecretStore(appRoot, storage, persistence)
      .getSecret(
        credentialRef,
        requireAipTenantScope(tenantScope, "Read AIP model credential")
      ) ?? undefined;
  } catch (error) {
    const status = error && typeof error === "object" && "status" in error
      ? Number((error as { status?: unknown }).status)
      : 503;
    throw new AipControlSettingsError(
      error instanceof Error ? error.message : "Failed to resolve AIP model credential",
      Number.isFinite(status) ? status : 503
    );
  }
}

export function aipProviderRequestAuthorization(options: AipLlmProviderConfigOptions, tenant: ResolvedPlatformTenantScope,
  authority: ReturnType<typeof createAipModelAccessAuthority>, settings: AipControlSettings, model: AipRegisteredModel,
  kind: AipRegisteredModelKind, credential: string | undefined): (() => Promise<void>) | undefined {
  if (options.enforceAccess === false) return undefined;
  const override = options.settingsOverride ? structuredClone(options.settingsOverride) : undefined;
  const actor = options.actor ? structuredClone(options.actor) : options.actor;
  return createAipModelRequestAuthorization({authority, initial: {settings, model, provider: providerConnectionForModel(settings, model), credential}, kind,
    loadCurrent: async () => {
      const latest = await readAipControlSettings(options.appRoot, options.storage, options.persistence, options.modelResources, tenant);
      const current = override ? {...override, aipEnabled: latest.aipEnabled, registeredModelAccess: latest.registeredModelAccess} : latest;
      const selected = selectAipRegisteredModel(current, model.id, kind);
      return {settings: current, model: selected, provider: providerConnectionForModel(current, selected),
        credential: selected ? await resolveAipModelSecretApiKey(options.appRoot, current, selected, actor, options.storage, options.persistence, tenant) : undefined};
    }});
}
