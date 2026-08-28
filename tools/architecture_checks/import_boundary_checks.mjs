function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const generatedSourcePatterns = [
  /^packages\/shared\/src\/.*\.(js|js\.map|d\.ts)$/,
  /^packages\/agent\/src\/.*\.(js|js\.map|d\.ts)$/,
  /^packages\/sdk\/src\/.*\.(js|js\.map|d\.ts)$/
];

const apiSharedContractBridgePattern = /^apps\/api\/src\/shared\/.*_contract\.ts$/;
const appSourceCrossPackageSharedPathPattern = /\.\.\/(?:\.\.\/)*packages\/shared\/(?:src|dist|build)\//;
const apiBusinessLayerRoots = [
  "apps/api/src/actions/",
  "apps/api/src/aip_control/",
  "apps/api/src/asset_graph/",
  "apps/api/src/code/",
  "apps/api/src/control_panel/",
  "apps/api/src/data_connection/",
  "apps/api/src/machinery/",
  "apps/api/src/marketplace/",
  "apps/api/src/memory/",
  "apps/api/src/notepad/",
  "apps/api/src/notepad_ai/",
  "apps/api/src/ontology/",
  "apps/api/src/pipeline/",
  "apps/api/src/platform/",
  "apps/api/src/shared/",
  "apps/api/src/workflow_lineage/",
  "apps/api/src/workshop/"
];
const postgresDataConnectionPersistenceBoundaryFiles = [
  "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts",
  "apps/api/src/core/persistence/postgres/platform_persistence_postgres_domains.ts"
];
const platformCoreRuntimeSystemFile = "apps/api/src/presets/core/platform_core_runtime_system.ts";
const sharedSimulationContractFile = "packages/shared/src/simulation.ts";
const townSpecificSharedSimulationFields = [
  "residentRisk",
  "facilityBottleneck",
  "policyAffordability"
];
const simulationGenericClientRoots = [
  "packages/shared/src/",
  "apps/foundry-web/src/features/simulation/clients/"
];
const futureSimulationProfileModuleNames = [
  "city",
  "factory",
  "supply_chain",
  "supply-chain"
];

export function isWindchillImport(specifier) {
  return specifier === "#windchill" ||
    specifier === "#agent/windchill" ||
    specifier === "#shared/windchill" ||
    specifier === "#sdk/windchill" ||
    specifier.includes("presets/windchill") ||
    specifier.includes("/windchill_") ||
    specifier.startsWith("./windchill_") ||
    specifier.startsWith("../windchill_");
}

function parentDirectory(file) {
  const index = file.lastIndexOf("/");
  return index === -1 ? "" : file.slice(0, index);
}

function resolveRelativeSpecifier(file, specifier) {
  if (!specifier.startsWith(".")) return null;
  const parts = `${parentDirectory(file)}/${specifier}`.split("/");
  const resolved = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      resolved.pop();
      continue;
    }
    resolved.push(part);
  }
  return resolved.join("/");
}

function isWindchillConnectorInternalImport(file, specifier) {
  if (!file.startsWith("apps/api/src/data_connection/connectors/windchill/")) return false;
  return resolveRelativeSpecifier(file, specifier)?.startsWith("apps/api/src/data_connection/connectors/windchill/") === true;
}

function isTestFile(file) {
  return file.includes(".test.") || file.includes(".spec.");
}

function stripSourceExtension(value) {
  return value.replace(/\.(?:[cm]?[jt]sx?|d\.ts)$/, "");
}

function isTownProfileModulePath(path) {
  const normalized = stripSourceExtension(path);
  return normalized.startsWith("apps/api/src/platform/simulation/capabilities/town-resource-network/") ||
    normalized.startsWith("apps/api/src/platform/simulation/town/") ||
    normalized === "apps/api/src/platform/simulation/town_simulation_bootstrap" ||
    normalized.startsWith("apps/api/src/platform/simulation/rule-runners/town_") ||
    normalized.startsWith("apps/api/src/platform/simulation/scenario-factories/town_") ||
    normalized.startsWith("apps/api/src/platform/simulation/snapshot-adapters/town_");
}

function isTownProfileOwnerFile(file) {
  const normalized = stripSourceExtension(file);
  return normalized.startsWith("apps/api/src/platform/simulation/capabilities/town-resource-network/") ||
    normalized.startsWith("apps/api/src/platform/simulation/town/") ||
    normalized === "apps/api/src/platform/simulation/town_simulation_bootstrap" ||
    normalized.startsWith("apps/api/src/platform/simulation/rule-runners/town_") ||
    normalized.startsWith("apps/api/src/platform/simulation/scenario-factories/town_") ||
    normalized.startsWith("apps/api/src/platform/simulation/snapshot-adapters/town_");
}

function simulationCapabilityPackName(path) {
  const normalized = stripSourceExtension(path);
  const match = normalized.match(/^apps\/api\/src\/platform\/simulation\/capabilities\/([^/]+)\//u);
  return match?.[1];
}

function isFutureProfileOwnedSimulationFile(file) {
  const normalized = stripSourceExtension(file);
  return normalized.startsWith("apps/api/src/platform/simulation/city/") ||
    normalized.startsWith("apps/api/src/platform/simulation/factory/") ||
    normalized.startsWith("apps/api/src/platform/simulation/supply-chain/") ||
    normalized.startsWith("apps/api/src/platform/simulation/rule-runners/city_") ||
    normalized.startsWith("apps/api/src/platform/simulation/rule-runners/factory_") ||
    normalized.startsWith("apps/api/src/platform/simulation/rule-runners/supply_chain_") ||
    normalized.startsWith("apps/api/src/platform/simulation/scenario-factories/city_") ||
    normalized.startsWith("apps/api/src/platform/simulation/scenario-factories/factory_") ||
    normalized.startsWith("apps/api/src/platform/simulation/scenario-factories/supply_chain_") ||
    normalized.startsWith("apps/api/src/platform/simulation/snapshot-adapters/city_") ||
    normalized.startsWith("apps/api/src/platform/simulation/snapshot-adapters/factory_") ||
    normalized.startsWith("apps/api/src/platform/simulation/snapshot-adapters/supply_chain_");
}

function simulationModuleBaseName(file) {
  const normalized = stripSourceExtension(file);
  const index = normalized.lastIndexOf("/");
  return index === -1 ? normalized : normalized.slice(index + 1);
}

function futureProfileModuleName(file) {
  const baseName = simulationModuleBaseName(file);
  return futureSimulationProfileModuleNames.find((profile) => baseName === profile || baseName.startsWith(`${profile}_`));
}

function isSimSandboxTownRuntimeModulePath(path) {
  const normalized = stripSourceExtension(path);
  return normalized.startsWith("apps/sim-sandbox-web/src/runtime/town") ||
    normalized === "apps/sim-sandbox-web/src/runtime/simulationApiTownAdapter";
}

function isSimulationGenericClientFile(file) {
  return simulationGenericClientRoots.some((root) => file.startsWith(root));
}

function isProfileOwnedSimulationExport(name) {
  return /^(?:is)?Simulation(?:Town|City|Factory|SupplyChain|Throughput)/u.test(name);
}

function containsProfileSpecificFieldName(name, field) {
  return name.toLowerCase().includes(field.toLowerCase());
}

export function checkGeneratedArtifacts(files, errors) {
  for (const file of files) {
    if (generatedSourcePatterns.some((pattern) => pattern.test(file))) {
      errors.push(`${file}: generated artifact found under source directory`);
    }
  }
}

export function checkApiSharedContractBridgeFiles(files, errors) {
  for (const file of files) {
    if (apiSharedContractBridgePattern.test(file)) {
      errors.push(`${file}: API contract bridge wrappers are not allowed; import the #shared package export directly`);
    }
  }
}

export function checkSimulationFutureProfileModuleLayout(files, errors) {
  for (const file of files) {
    if (!file.startsWith("apps/api/src/platform/simulation/")) continue;
    if (isTestFile(file) || isFutureProfileOwnedSimulationFile(file)) continue;
    const profile = futureProfileModuleName(file);
    if (!profile) continue;
    errors.push(`${file}: future simulation profile module '${profile}' must live under a profile-owned sibling folder or allowed runner/factory/adapter prefix, not generic simulation core`);
  }
}

export function checkAppSourceDoesNotReachSharedPackageInternals(file, text, errors) {
  if (!file.startsWith("apps/api/src/") && !file.startsWith("apps/foundry-web/src/")) return;
  if (appSourceCrossPackageSharedPathPattern.test(text)) {
    errors.push(`${file}: app source must not reach packages/shared internals by deep relative path; use #shared exports or move the assertion to packages/shared`);
  }
}

export function checkSimulationProfileBoundary(file, specifier, errors) {
  if (!file.startsWith("apps/api/src/platform/simulation/")) return;
  if (isTestFile(file)) return;
  const resolved = resolveRelativeSpecifier(file, specifier);
  if (!resolved) return;
  const targetCapability = simulationCapabilityPackName(resolved);
  if (targetCapability) {
    const sourceCapability = simulationCapabilityPackName(file);
    if (sourceCapability === targetCapability) return;
    errors.push(`${file}: simulation core or capability pack '${sourceCapability ?? "core"}' must not import profile capability '${targetCapability}' through '${specifier}'; compose capability packs only from a preset composition root`);
    return;
  }
  if (isTownProfileOwnerFile(file) || !isTownProfileModulePath(resolved)) return;
  errors.push(`${file}: generic simulation core must not import town profile module '${specifier}'; keep profile read-model logic in apps/api/src/platform/simulation/town/* or a profile-owned runner/factory`);
}

export function checkSimulationSharedContractProfileNeutrality(file, text, errors) {
  if (file !== sharedSimulationContractFile) return;
  const source = sourceWithoutComments(text);
  const exportPattern = /\bexport\s+(?:declare\s+)?(?:interface|type|class|enum|const|let|var|function)\s+([A-Za-z_$][\w$]*)/gu;
  for (const match of source.matchAll(exportPattern)) {
    const name = match[1];
    const field = townSpecificSharedSimulationFields.find((candidate) => containsProfileSpecificFieldName(name, candidate));
    if (!field || isProfileOwnedSimulationExport(name)) continue;
    errors.push(`${file}: generic shared simulation export '${name}' contains town-specific field '${field}'; keep profile fields under explicit SimulationTown* contracts or wait for two-profile promotion`);
  }
}

export function checkSimulationGenericClientTownRuntimeBoundary(file, specifier, errors) {
  if (!isSimulationGenericClientFile(file)) return;
  const resolved = specifier.startsWith(".") ? resolveRelativeSpecifier(file, specifier) : specifier;
  if (!resolved || !isSimSandboxTownRuntimeModulePath(resolved)) return;
  errors.push(`${file}: generic simulation/shared clients must not import sim-sandbox town runtime module '${specifier}'; depend on #shared/simulation contracts or profile-owned adapters instead`);
}

export function checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(file, specifier, errors) {
  if (
    !file.startsWith("apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection") &&
    !postgresDataConnectionPersistenceBoundaryFiles.includes(file)
  ) return;
  const resolved = resolveRelativeSpecifier(file, specifier);
  if (
    resolved?.startsWith("apps/api/src/data_connection/storage/") ||
    resolved?.startsWith("apps/api/src/data_connection/scope/")
  ) {
    errors.push(`${file}: Postgres data connection persistence domains must import data connection persistence contracts from platform_persistence_extensions, not '${specifier}'`);
  }
}

export function checkApiCoreDoesNotReachRoutes(file, specifier, errors) {
  if (!file.startsWith("apps/api/src/core/") || isTestFile(file)) return;
  const resolved = resolveRelativeSpecifier(file, specifier);
  if (!resolved?.startsWith("apps/api/src/routes/")) return;
  errors.push(`${file}: core infrastructure must not import route modules '${specifier}'; routes depend on core services, never the reverse`);
}

export function checkApiBusinessLayersDoNotReachRoutes(file, specifier, errors) {
  if (isTestFile(file)) return;
  if (!apiBusinessLayerRoots.some((root) => file.startsWith(root))) return;
  const resolved = resolveRelativeSpecifier(file, specifier);
  if (!resolved?.startsWith("apps/api/src/routes/")) return;
  errors.push(`${file}: business layer module must not import route modules '${specifier}'; routes depend on business layers, never the reverse`);
}

export function checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals(file, specifier, errors) {
  if (file !== platformCoreRuntimeSystemFile) return;
  const resolved = resolveRelativeSpecifier(file, specifier);
  if (
    resolved?.startsWith("apps/api/src/data_connection/storage/") ||
    resolved?.startsWith("apps/api/src/data_connection/scope/")
  ) {
    errors.push(`${file}: platform core runtime system must import Data Connection persistence/scope facade types from platform_persistence_extensions, not '${specifier}'`);
  }
}

export function checkPlatformCore(file, specifier, errors) {
  if (!file.startsWith("apps/api/src/")) return;
  if (file.startsWith("apps/api/src/plugins/")) return;
  if (file.startsWith("apps/api/src/presets/")) return;
  if (isWindchillConnectorInternalImport(file, specifier)) return;
  if (
    file === "apps/api/src/data_connection/connectors/built_in.ts" &&
    (specifier.startsWith("./windchill/") || specifier.startsWith("./codebeamer/"))
  ) {
    errors.push(`${file}: source-neutral built-in connector registry must not import source-specific connector module '${specifier}'`);
    return;
  }
  if (!isWindchillImport(specifier)) return;
  errors.push(`${file}: platform core must not import Windchill preset/source module '${specifier}'`);
}

export function checkPresetIsolation(file, specifier, errors) {
  if (!file.startsWith("apps/api/src/presets/")) return;
  checkPlatformCoreRuntimeSystemDoesNotReachDataConnectionInternals(file, specifier, errors);
  const isWindchillPresetFile = file.includes("/windchill_") || file.endsWith("/presets/index.ts");
  if (isWindchillPresetFile) return;
  if (!isWindchillImport(specifier)) return;
  errors.push(`${file}: non-Windchill preset must not import Windchill module '${specifier}'`);
}

export function checkAgentCore(file, specifier, errors) {
  if (!file.startsWith("packages/agent/src/core/")) return;
  if (!isWindchillImport(specifier)) return;
  errors.push(`${file}: agent core must not import Windchill preset/source module '${specifier}'`);
}

export function checkAgentCompatibilityExport(file, specifier, errors) {
  if (!file.startsWith("packages/agent/src/")) return;
  if (file.startsWith("packages/agent/src/core/")) return;
  if (!specifier.includes("presets/windchill")) return;
  errors.push(`${file}: legacy Windchill compatibility re-export imports are not allowed; import plugin/runtime contracts directly instead of '${specifier}'`);
}
