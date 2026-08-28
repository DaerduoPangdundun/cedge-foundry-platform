import assert from "node:assert/strict";
import test from "node:test";
import {
  checkApiBusinessLayersDoNotReachRoutes,
  checkApiCoreDoesNotReachRoutes,
  checkApiSharedContractBridgeFiles,
  checkAppSourceDoesNotReachSharedPackageInternals,
  checkAgentCompatibilityExport,
  checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals,
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals,
  checkSimulationFutureProfileModuleLayout,
  checkSimulationGenericClientTownRuntimeBoundary,
  checkSimulationProfileBoundary,
  checkSimulationSharedContractProfileNeutrality
} from "./import_boundary_checks.mjs";

test("checkApiSharedContractBridgeFiles rejects API shared contract wrappers", () => {
  const errors = [];
  checkApiSharedContractBridgeFiles([
    "apps/api/src/shared/projects_contract.ts",
    "apps/api/src/routes/projects.ts"
  ], errors);

  assert.deepEqual(errors, [
    "apps/api/src/shared/projects_contract.ts: API contract bridge wrappers are not allowed; import the #shared package export directly"
  ]);
});

test("checkApiSharedContractBridgeFiles allows non-API shared files", () => {
  const errors = [];
  checkApiSharedContractBridgeFiles([
    "packages/shared/src/projects.ts",
    "apps/foundry-web/src/shared/api.ts"
  ], errors);

  assert.deepEqual(errors, []);
});

test("checkAppSourceDoesNotReachSharedPackageInternals rejects deep shared package paths from app source", () => {
  const errors = [];
  checkAppSourceDoesNotReachSharedPackageInternals(
    "apps/api/src/core/example.test.ts",
    'readFileSync(new URL("../../../../packages/shared/src/agents_runtime.ts", import.meta.url), "utf8");',
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/core/example.test.ts: app source must not reach packages/shared internals by deep relative path; use #shared exports or move the assertion to packages/shared"
  ]);
});

test("checkAppSourceDoesNotReachSharedPackageInternals allows shared package self-tests", () => {
  const errors = [];
  checkAppSourceDoesNotReachSharedPackageInternals(
    "packages/shared/src/agents_runtime_architecture.test.ts",
    'readFileSync(join(process.cwd(), "packages", "shared", "src", "agents_runtime.ts"), "utf8");',
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals rejects storage imports", () => {
  const errors = [];
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts",
    "../../../../data_connection/storage/data_connection_audit_persistence.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts: Postgres data connection persistence domains must import data connection persistence contracts from platform_persistence_extensions, not '../../../../data_connection/storage/data_connection_audit_persistence.js'"
  ]);
});

test("checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals rejects connector agent internals imports", () => {
  const errors = [];
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts",
    "../../../../data_connection/storage/data_connection_persistence.js",
    errors
  );
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts",
    "../../../../data_connection/scope/project_scope.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts: Postgres data connection persistence domains must import data connection persistence contracts from platform_persistence_extensions, not '../../../../data_connection/storage/data_connection_persistence.js'",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts: Postgres data connection persistence domains must import data connection persistence contracts from platform_persistence_extensions, not '../../../../data_connection/scope/project_scope.js'"
  ]);
});

test("checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals rejects postgres domain aggregator internals imports", () => {
  const errors = [];
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts",
    "../../../data_connection/storage/data_connection_persistence.js",
    errors
  );
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts",
    "../../../data_connection/scope/project_scope.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts: Postgres data connection persistence domains must import data connection persistence contracts from platform_persistence_extensions, not '../../../data_connection/storage/data_connection_persistence.js'",
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts: Postgres data connection persistence domains must import data connection persistence contracts from platform_persistence_extensions, not '../../../data_connection/scope/project_scope.js'"
  ]);
});

test("checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals allows extension facade imports", () => {
  const errors = [];
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts",
    "../../platform_persistence_extensions.js",
    errors
  );
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts",
    "../../platform_persistence_extensions.js",
    errors
  );
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts",
    "../platform_persistence_extensions.js",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals rejects Data Connection storage and scope internals", () => {
  const errors = [];
  checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    "../../data_connection/storage/data_connection_mirror_dataset_persistence.js",
    errors
  );
  checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    "../../data_connection/scope/project_scope.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/presets/core/platform_core_runtime_system.ts: platform core runtime system must import Data Connection persistence/scope facade types from platform_persistence_extensions, not '../../data_connection/storage/data_connection_mirror_dataset_persistence.js'",
    "apps/api/src/presets/core/platform_core_runtime_system.ts: platform core runtime system must import Data Connection persistence/scope facade types from platform_persistence_extensions, not '../../data_connection/scope/project_scope.js'"
  ]);
});

test("checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals allows persistence facade imports", () => {
  const errors = [];
  checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    "../../core/persistence/platform_persistence_extensions.js",
    errors
  );
  checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals(
    "apps/api/src/presets/core/platform_core_runtime_objects.ts",
    "../../data_connection/storage/data_connection_mirror_dataset_persistence.js",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkAgentCompatibilityExport rejects legacy Windchill compatibility re-export imports", () => {
  const errors = [];
  checkAgentCompatibilityExport(
    "packages/agent/src/windchill.ts",
    "../../apps/api/src/presets/windchill_runtime.js",
    errors
  );

  assert.deepEqual(errors, [
    "packages/agent/src/windchill.ts: legacy Windchill compatibility re-export imports are not allowed; import plugin/runtime contracts directly instead of '../../apps/api/src/presets/windchill_runtime.js'"
  ]);
});

test("checkSimulationProfileBoundary rejects town profile imports from generic simulation core", () => {
  const errors = [];
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/platform_simulation.ts",
    "./town/town_snapshot_service.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/platform/simulation/platform_simulation.ts: generic simulation core must not import town profile module './town/town_snapshot_service.js'; keep profile read-model logic in apps/api/src/platform/simulation/town/* or a profile-owned runner/factory"
  ]);
});

test("checkSimulationProfileBoundary allows town profile owners and tests", () => {
  const errors = [];
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/town_simulation_bootstrap.ts",
    "./town/town_snapshot_service.js",
    errors
  );
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/rule-runners/town_resource_network_tick_runner.ts",
    "../scenario-factories/town_resource_network_scenario_factory.js",
    errors
  );
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/simulation_tick_runner.test.ts",
    "./rule-runners/town_resource_network_tick_runner.js",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkSimulationProfileBoundary ignores route registration outside simulation core", () => {
  const errors = [];
  checkSimulationProfileBoundary(
    "apps/api/src/routes/simulation.ts",
    "../platform/simulation/town/town_world_service.js",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkSimulationProfileBoundary keeps capability packs isolated behind preset composition", () => {
  const coreErrors = [];
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/platform_simulation.ts",
    "./capabilities/maritime-port-call/maritime_port_call_profile.js",
    coreErrors
  );
  assert.deepEqual(coreErrors, [
    "apps/api/src/platform/simulation/platform_simulation.ts: simulation core or capability pack 'core' must not import profile capability 'maritime-port-call' through './capabilities/maritime-port-call/maritime_port_call_profile.js'; compose capability packs only from a preset composition root"
  ]);

  const crossPackErrors = [];
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/capabilities/town-resource-network/runner.ts",
    "../maritime-port-call/maritime_port_call_solver.js",
    crossPackErrors
  );
  assert.deepEqual(crossPackErrors, [
    "apps/api/src/platform/simulation/capabilities/town-resource-network/runner.ts: simulation core or capability pack 'town-resource-network' must not import profile capability 'maritime-port-call' through '../maritime-port-call/maritime_port_call_solver.js'; compose capability packs only from a preset composition root"
  ]);

  const ownPackErrors = [];
  checkSimulationProfileBoundary(
    "apps/api/src/platform/simulation/capabilities/maritime-port-call/runner.ts",
    "./maritime_port_call_solver.js",
    ownPackErrors
  );
  assert.deepEqual(ownPackErrors, []);
});

test("checkSimulationSharedContractProfileNeutrality rejects town fields in generic shared exports", () => {
  const errors = [];
  checkSimulationSharedContractProfileNeutrality(
    "packages/shared/src/simulation.ts",
    `
      export interface SimulationProfileResidentRiskReport {}
      export function isSimulationFacilityBottleneckResponse(value: unknown): boolean { return true; }
      export type SimulationPolicyAffordabilitySummary = {};
    `,
    errors
  );

  assert.deepEqual(errors, [
    "packages/shared/src/simulation.ts: generic shared simulation export 'SimulationProfileResidentRiskReport' contains town-specific field 'residentRisk'; keep profile fields under explicit SimulationTown* contracts or wait for two-profile promotion",
    "packages/shared/src/simulation.ts: generic shared simulation export 'isSimulationFacilityBottleneckResponse' contains town-specific field 'facilityBottleneck'; keep profile fields under explicit SimulationTown* contracts or wait for two-profile promotion",
    "packages/shared/src/simulation.ts: generic shared simulation export 'SimulationPolicyAffordabilitySummary' contains town-specific field 'policyAffordability'; keep profile fields under explicit SimulationTown* contracts or wait for two-profile promotion"
  ]);
});

test("checkSimulationSharedContractProfileNeutrality allows explicit profile-owned shared exports", () => {
  const errors = [];
  checkSimulationSharedContractProfileNeutrality(
    "packages/shared/src/simulation.ts",
    `
      export interface SimulationTownStatusResidentRiskSummary {}
      export function isSimulationTownFacilityBottleneckResponse(value: unknown): boolean { return true; }
      export type SimulationTownPolicyAffordabilitySummary = {};
    `,
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkSimulationGenericClientTownRuntimeBoundary rejects generic client imports from sim-sandbox town runtime", () => {
  const errors = [];
  checkSimulationGenericClientTownRuntimeBoundary(
    "apps/foundry-web/src/features/simulation/clients/simulationLedgerClient.ts",
    "../../../../../sim-sandbox-web/src/runtime/townRunStatus.js",
    errors
  );
  checkSimulationGenericClientTownRuntimeBoundary(
    "packages/shared/src/simulation.ts",
    "../../../apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/foundry-web/src/features/simulation/clients/simulationLedgerClient.ts: generic simulation/shared clients must not import sim-sandbox town runtime module '../../../../../sim-sandbox-web/src/runtime/townRunStatus.js'; depend on #shared/simulation contracts or profile-owned adapters instead",
    "packages/shared/src/simulation.ts: generic simulation/shared clients must not import sim-sandbox town runtime module '../../../apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.js'; depend on #shared/simulation contracts or profile-owned adapters instead"
  ]);
});

test("checkSimulationGenericClientTownRuntimeBoundary allows sandbox town runtime ownership", () => {
  const errors = [];
  checkSimulationGenericClientTownRuntimeBoundary(
    "apps/sim-sandbox-web/src/runtime/useTownSimulation.ts",
    "./townRunStatus.js",
    errors
  );
  checkSimulationGenericClientTownRuntimeBoundary(
    "apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter.ts",
    "./townResidentProfile.js",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkSimulationFutureProfileModuleLayout rejects future profile modules in generic simulation core", () => {
  const errors = [];
  checkSimulationFutureProfileModuleLayout([
    "apps/api/src/platform/simulation/city_world_service.ts",
    "apps/api/src/platform/simulation/factory_layout_service.ts",
    "apps/api/src/platform/simulation/supply_chain_readiness.ts",
    "apps/api/src/platform/simulation/platform_simulation.ts"
  ], errors);

  assert.deepEqual(errors, [
    "apps/api/src/platform/simulation/city_world_service.ts: future simulation profile module 'city' must live under a profile-owned sibling folder or allowed runner/factory/adapter prefix, not generic simulation core",
    "apps/api/src/platform/simulation/factory_layout_service.ts: future simulation profile module 'factory' must live under a profile-owned sibling folder or allowed runner/factory/adapter prefix, not generic simulation core",
    "apps/api/src/platform/simulation/supply_chain_readiness.ts: future simulation profile module 'supply_chain' must live under a profile-owned sibling folder or allowed runner/factory/adapter prefix, not generic simulation core"
  ]);
});

test("checkSimulationFutureProfileModuleLayout allows profile-owned sibling folders and runner/factory/adapter prefixes", () => {
  const errors = [];
  checkSimulationFutureProfileModuleLayout([
    "apps/api/src/platform/simulation/city/city_world_service.ts",
    "apps/api/src/platform/simulation/factory/factory_layout_service.ts",
    "apps/api/src/platform/simulation/supply-chain/supply_chain_readiness.ts",
    "apps/api/src/platform/simulation/rule-runners/city_mobility_tick_runner.ts",
    "apps/api/src/platform/simulation/scenario-factories/factory_station_scenario_factory.ts",
    "apps/api/src/platform/simulation/snapshot-adapters/supply_chain_ontology_snapshot_adapter.ts",
    "apps/api/src/platform/simulation/city_world_service.test.ts"
  ], errors);

  assert.deepEqual(errors, []);
});

test("checkApiCoreDoesNotReachRoutes rejects core infrastructure importing route modules", () => {
  const errors = [];
  checkApiCoreDoesNotReachRoutes(
    "apps/api/src/core/runtime/platform_runtime.ts",
    "../../routes/governed_write_route_common.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/core/runtime/platform_runtime.ts: core infrastructure must not import route modules '../../routes/governed_write_route_common.js'; routes depend on core services, never the reverse"
  ]);
});

test("checkApiCoreDoesNotReachRoutes allows core tests and unrelated imports", () => {
  const errors = [];
  checkApiCoreDoesNotReachRoutes(
    "apps/api/src/core/persistence/platform_persistence_service.test.ts",
    "../../routes/governed_write_route_common.js",
    errors
  );
  checkApiCoreDoesNotReachRoutes(
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_tenant.ts",
    "../../platform/tenancy/platform_tenant_scope.js",
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkApiBusinessLayersDoNotReachRoutes rejects business domains importing route modules", () => {
  const errors = [];
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/api/src/platform/logic/platform_logic_execution.ts",
    "../../routes/route_auth.js",
    errors
  );
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/api/src/notepad/collaboration/routes.ts",
    "../../routes/route_auth.js",
    errors
  );

  assert.deepEqual(errors, [
    "apps/api/src/platform/logic/platform_logic_execution.ts: business layer module must not import route modules '../../routes/route_auth.js'; routes depend on business layers, never the reverse",
    "apps/api/src/notepad/collaboration/routes.ts: business layer module must not import route modules '../../routes/route_auth.js'; routes depend on business layers, never the reverse"
  ]);
});

test("checkApiBusinessLayersDoNotReachRoutes allows route, http, preset, and test consumers", () => {
  const errors = [];
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/api/src/routes/projects.ts",
    "./route_auth.js",
    errors
  );
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/api/src/http/platform_core_route_contributions.ts",
    "../routes/simulation.js",
    errors
  );
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/api/src/presets/core/platform_core_runtime_services.ts",
    "../../routes/agents.js",
    errors
  );
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/api/src/platform/logic/platform_logic.test.ts",
    "../../routes/route_auth.js",
    errors
  );
  checkApiBusinessLayersDoNotReachRoutes(
    "apps/foundry-web/src/features/projects/api.ts",
    "../../routes/route_auth.js",
    errors
  );

  assert.deepEqual(errors, []);
});
