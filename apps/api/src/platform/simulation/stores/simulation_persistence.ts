import type { SimulationScenario } from "#shared/simulation";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface SimulationScenarioUpsertOperation extends PlatformTenantScope {
  kind: "simulation-scenario.upsert";
  namespace: string;
  scenario: SimulationScenario;
}

export interface SimulationScenarioDeleteOperation extends PlatformTenantScope {
  kind: "simulation-scenario.delete";
  namespace: string;
  scenarioId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
}
