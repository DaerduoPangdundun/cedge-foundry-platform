import type {
  ActionTypeDefinition,
  ActionTypeRegistryConfigurationRouteResponse,
  ActionTypeRegistryResponse,
  ActionTypeRegistryValidationRouteResponse,
  ActionTypeRouteResponse,
  ActionTypeValidationAuditRecord,
  ActionValidationDetailRouteResponse,
  ActionValidationListRouteResponse
} from "#shared/actions";

export function buildActionTypeRegistryConfigurationRouteResponse(
  registry: ActionTypeRegistryResponse
): ActionTypeRegistryConfigurationRouteResponse {
  return {
    ok: registry.configuration.validation.ok,
    generatedAt: registry.generatedAt,
    version: registry.version,
    configuration: registry.configuration,
    governance: registry.governance,
    gaps: registry.gaps,
    nextActions: registry.nextActions
  };
}

export function buildActionTypeRegistryValidationRouteResponse(
  registry: ActionTypeRegistryResponse
): ActionTypeRegistryValidationRouteResponse {
  return {
    ok: registry.configuration.validation.ok,
    generatedAt: registry.generatedAt,
    version: registry.version,
    validation: registry.configuration.validation,
    configured: registry.configuration.configured,
    mode: registry.configuration.mode,
    files: registry.configuration.files
  };
}

export function buildActionTypeRouteResponse(
  actionType: ActionTypeDefinition,
  generatedAt: string
): ActionTypeRouteResponse {
  return {
    ok: true,
    generatedAt,
    actionType
  };
}

export function buildActionValidationListRouteResponse(
  validations: ActionTypeValidationAuditRecord[]
): ActionValidationListRouteResponse {
  return {
    validations
  };
}

export function buildActionValidationDetailRouteResponse(
  validation: ActionTypeValidationAuditRecord
): ActionValidationDetailRouteResponse {
  return {
    validation
  };
}
