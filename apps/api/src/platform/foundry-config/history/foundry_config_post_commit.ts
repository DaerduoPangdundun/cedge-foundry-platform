import type { OntologyOverlayRefreshResult } from "#shared/ontology";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { type FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { appendFoundryConfigAuditEvent } from "./foundry_config_audit.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { type PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export function foundryConfigErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function logFoundryConfigPostCommitFailure(
  message: string,
  error: unknown,
): void {
  console.warn(
    `[foundry-config] ${message}: ${foundryConfigErrorMessage(error)}`,
  );
}

export async function refreshFoundryConfigOntologyOverlaysAfterCommit({
  appRoot,
  auditFailureWarning,
  context,
  failureEvent,
  persistence,
  refreshFailureWarning,
  storage,
  successEvent,
  tenant,
}: {
  appRoot: string;
  auditFailureWarning: string;
  context: FoundryConfigValidationContext;
  failureEvent: Record<string, unknown>;
  persistence?: PlatformPersistenceService;
  refreshFailureWarning: string;
  storage: PlatformStorageOptions;
  successEvent: Record<string, unknown>;
  tenant: PlatformTenantScope;
}): Promise<{ refresh?: OntologyOverlayRefreshResult; warnings: string[] }> {
  const warnings: string[] = [];
  let refresh: OntologyOverlayRefreshResult | undefined;
  let refreshError: string | undefined;
  try {
    const overlays = context.ontologyOverlays;
    if (!overlays?.refresh) {
      return { warnings };
    }
    refresh = await overlays.refresh(tenant);
    if (!refresh.ok || refresh.errors.length > 0) {
      refreshError = refresh.errors.join(" | ") || "Ontology overlay refresh reported failure";
    }
  } catch (error) {
    refreshError = foundryConfigErrorMessage(error);
  }

  let event = successEvent;
  if (refreshError !== undefined) {
    warnings.push(refreshFailureWarning);
    logFoundryConfigPostCommitFailure(refreshFailureWarning, refreshError);
    event = { ...failureEvent, error: refreshError };
  }

  const refreshDetails = refresh ? { refresh } : {};
  try {
    await appendFoundryConfigAuditEvent(
      appRoot,
      { ...event, ...refreshDetails },
      storage,
      persistence,
      tenant,
    );
  } catch (error) {
    warnings.push(auditFailureWarning);
    logFoundryConfigPostCommitFailure(auditFailureWarning, error);
  }
  return { ...refreshDetails, warnings };
}
