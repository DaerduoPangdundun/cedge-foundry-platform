import type { BusinessCapabilityValidationResult } from "#shared/business-capability";
import type { MarketplaceProduct } from "#shared/marketplace";
import { validateBusinessCapabilities } from "./business_capability_validation.js";
import type { PlatformRuntime, PlatformRuntimeMetadata } from "../platform_runtime_core.js";
import type { PlatformProjectContextFilters } from "../../../platform/projects/access/project_context_filtering.js";
import type { PlatformProjectAccessOptions } from "../../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";

export async function validateRuntimeBusinessCapabilities(
  runtime: PlatformRuntime,
  metadata?: PlatformRuntimeMetadata,
  scope: PlatformProjectContextFilters & PlatformProjectAccessOptions & PlatformTenantScope = {}
): Promise<BusinessCapabilityValidationResult> {
  const runtimeMetadata = metadata ?? await runtime.metadata();
  const scenarios = runtime.services.ai
    ? await runtime.services.ai.scenarios()
    : undefined;
  const marketplaceProducts = runtime.services.marketplace
    ? await runtime.services.marketplace.products()
    : [];
  const dataConnection = runtime.services.dataConnection
    ? await runtime.services.dataConnection.registry(scope)
    : undefined;
  const ontology = runtime.services.ontology?.registry(scope);
  const actionRegistry = runtime.services.actions?.registryForScope
    ? runtime.services.actions.registryForScope(scope)
    : runtime.services.actions?.registry();
  const objectValidation = ontology && runtime.services.objects?.validateOntologyProviders
    ? await runtime.services.objects.validateOntologyProviders(ontology, scope)
    : undefined;
  const actionValidation = runtime.services.actions?.validateRegistryForScope
    ? runtime.services.actions.validateRegistryForScope(scope)
    : runtime.services.actions?.validateRegistry();

  return validateBusinessCapabilities({
    metadata: runtimeMetadata,
    ontology,
    actions: actionRegistry,
    dataConnection,
    marketplaceProducts,
    tools: runtime.services.tools,
    scenarioIds: scenarios?.scenarios.map((scenario) => scenario.id) ?? [],
    objectValidation,
    actionValidation
  });
}
