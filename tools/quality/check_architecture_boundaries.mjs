import { execFile as execFileCallback } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { join } from "node:path";
import {
  checkApiRouterServiceDispatch,
  checkBoundedRouteQueryParameters,
  checkMcpProtocolBatchBoundary,
  checkHighRiskRouteErrorBoundary,
  checkMaritimeSimulationBindingBoundary,
  checkPlatformAuthBypassDisabled,
  checkRuntimeLifecycleObservabilityBoundary,
  checkPluginRegistryBoundary,
  checkRouteHandlersDoNotBindAppRoot,
  checkRouteHandlersDoNotOwnPostgres,
  checkJsonObjectBodyBoundary,
  checkNotepadRouteErrorBoundary,
  checkRouteSessionSnapshotBoundary,
  checkAuthAccountSecurityRouteBoundary,
  checkAgentHarnessRouteBoundary,
  checkAgentJobRouteBoundary,
  checkAgentRunRouteBoundary,
  checkSimulationRunRouteBoundary,
  checkSimulationTownRouteBoundary,
  checkSimulationWorkerLifecycleRouteBoundary,
  checkDataConnectionSourceRouteBoundary,
  checkDataConnectionCatalogRouteBoundary,
  checkDataConnectionSourceMirrorRouteBoundary,
  checkDataConnectionSyncRouteBoundary,
  checkDataConnectionMirrorWritebackRouteBoundary,
  checkActionMediaRouteBoundary,
  checkMultipartUploadBoundary,
  checkActionScheduleRouteBoundary,
  checkActionTrainingLabelRouteBoundary,
  checkActionRegistryRouteBoundary,
  checkObjectSetGovernanceRouteBoundary,
  checkObjectLinkRouteBoundary,
  checkObjectSetRouteBoundary,
  checkDeveloperApplicationAuthorizationClientRouteBoundary,
  checkOperationalApplicationRouteBoundary,
  checkProjectGeneratedJoinTableRouteBoundary,
  checkProjectResourceReleaseRouteBoundary,
  checkWorkshopPublishRouteBoundary,
  checkCodeBuildDebugRouteBoundary,
  checkCodeProposalRouteBoundary,
  checkCodeRepositoryFileRouteBoundary,
  checkMarketplaceInstallationRouteBoundary,
  checkMemoryGovernanceRouteBoundary,
  checkMemoryLongTurnRouteBoundary,
  checkGovernedWriteOutcomeRouteBoundary,
  checkProjectLogicRouteBoundary,
  checkProjectResourceFileRouteBoundary,
  checkGovernedWriteOutboxRouteBoundary,
  checkPersistenceDatasetKernelRouteBoundary,
  checkPersistenceMaterializationRouteBoundary,
  checkLogicRunHistoryRouteBoundary,
  checkLogicDraftRouteBoundary,
  checkSimulationWorkerObservabilityBoundary,
  checkRuntimeBusinessCapabilityValidationBoundary,
  checkRuntimeRouteBusinessValidationBoundary
} from "../architecture_checks/api_runtime_checks.mjs";
import {
  checkManifestConfig,
  checkPackageBuildScripts,
  checkRepositoryHygiene,
  checkTsconfigPaths
} from "../architecture_checks/config_checks.mjs";
import { checkProductionSourceFileSize } from "../architecture_checks/source_size_checks.mjs";
import {
  checkApiSharedContractBridgeFiles,
  checkApiBusinessLayersDoNotReachRoutes,
  checkApiCoreDoesNotReachRoutes,
  checkAppSourceDoesNotReachSharedPackageInternals,
  checkAgentCompatibilityExport,
  checkAgentCore,
  checkGeneratedArtifacts,
  checkPlatformCore,
  checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals,
  checkPresetIsolation,
  checkSimulationFutureProfileModuleLayout,
  checkSimulationGenericClientTownRuntimeBoundary,
  checkSimulationProfileBoundary,
  checkSimulationSharedContractProfileNeutrality
} from "../architecture_checks/import_boundary_checks.mjs";
import {
  checkActionTargetBoundary,
  checkAnalysisBoundary,
  checkApplicationRegistryBoundary,
  checkCodeRouteProjectScopeBoundary,
  checkMarketplaceBoundary,
  checkModelStudioBoundary,
  checkOfficialDemoProjectBoundary,
  checkProjectServiceBoundary,
  checkScenarioRunTargetBoundary,
  checkSqlStudioBoundary
} from "../architecture_checks/platform_feature_checks.mjs";
import {
  checkAgentStudioBackendBoundary
} from "../architecture_checks/platform_feature_agent_checks.mjs";
import {
  checkOntologyCreationBoundary,
  checkOntologyFrontendModelBoundary,
  checkOntologyOverlayPromotionFrontendBoundary
} from "../architecture_checks/platform_feature_ontology_checks.mjs";
import {
  checkPipelinePreviewBoundary
} from "../architecture_checks/platform_feature_pipeline_checks.mjs";
import {
  checkObjectExplorerBoundary
} from "../architecture_checks/platform_feature_object_explorer_checks.mjs";
import {
  checkWorkflowLineageBoundary,
  checkWorkshopBindingsBoundary
} from "../architecture_checks/platform_feature_workflow_checks.mjs";
import {
  checkDataConnectionSchemaPreviewBoundary
} from "../architecture_checks/platform_feature_data_connection_checks.mjs";
import {
  checkNotepadBackendBoundary
} from "../architecture_checks/platform_feature_notepad_checks.mjs";
import {
  checkPlatformRuntimeSplitContractImports,
  checkSharedCompatibilityContractImports,
  checkSharedCore
} from "../architecture_checks/shared_contract_checks.mjs";
import {
  checkPersistenceArchitectureModuleSize,
  checkStorageTestModuleSize,
  checkDeveloperApplicationAtomicLifecycle,
  checkDedicatedPersistenceBaseline,
  checkPersistenceFallbackBoundary,
  checkPostgresDataConnectionWriteModuleSize,
  checkPostgresDomainTransactionGuards,
  checkPostgresLogicDraftDomainModuleSize,
  checkPostgresObjectIndexDomainModuleSize,
  checkPostgresProjectResourceFileDomainModuleSize,
  checkPostgresPersistenceDocs,
  checkPostgresPersistenceDirectoryLayout,
  checkPostgresSchemaTool
} from "../architecture_checks/persistence_checks.mjs";
import {
  checkFoundryPlatformFrontendContract
} from "../architecture_checks/frontend_contract_checks.mjs";
import {
  checkFoundryControlPlaneBoundary
} from "../architecture_checks/foundry_control_plane_checks.mjs";
import {
  checkObjectServiceBoundary
} from "../architecture_checks/object_service_checks.mjs";
import {
  checkPlatformRuntimeContractSplit,
  checkPlatformRuntimeHasNoPresetRoutes,
  checkPresetRegistryIncludesSourceNeutralPreset,
  checkSharedRuntimeApiContract
} from "../architecture_checks/platform_runtime_checks.mjs";
import { checkPublicPaginationContract } from "../architecture_checks/pagination_contract_checks.mjs";
import {
  checkGovernedWriteBoundary,
  checkQualityPluginBoundary,
  checkSdkSourceNeutrality,
  checkSystemServiceSourceNeutrality
} from "../architecture_checks/domain_extension_checks.mjs";
import {
  checkConnectorRuntimeImportBoundary,
  checkConnectorRuntimeTextBoundary
} from "../architecture_checks/connector_runtime_checks.mjs";
import {
  checkAuthAdministrationPermissionBoundary,
  checkAuthServiceAccountRouteBoundary
} from "../architecture_checks/auth_administration_checks.mjs";
import {
  checkControlPanelRouteBoundary
} from "../architecture_checks/control_panel_route_checks.mjs";
import {
  checkOfficialProductSurfaceBoundary
} from "../architecture_checks/official_product_surface_checks.mjs";

const root = process.cwd();
const errors = [];
const warnings = [];
const execFile = promisify(execFileCallback);
let trackedPathCache;

const sourceRoots = [
  "apps/foundry-web/src",
  "apps/api/src",
  "apps/connectors/src",
  "packages/connectors/src",
  "packages/notepad-runtime/src",
  "packages/agent/src",
  "packages/shared/src",
  "packages/sdk/src"
];

const generatedSourcePatterns = [
  /^packages\/shared\/src\/.*\.(js|js\.map|d\.ts)$/,
  /^packages\/agent\/src\/.*\.(js|js\.map|d\.ts)$/,
  /^packages\/sdk\/src\/.*\.(js|js\.map|d\.ts)$/
];

const architectureTextFiles = [
  "docs/backend/data-connection-heavy-connectors.md",
  "apps/api/schema/baseline/50_base_database_governance.sql"
];

function normalizePath(value) {
  return value.replace(/\\/g, "/");
}

function isTsSource(path) {
  return path.endsWith(".ts") || path.endsWith(".tsx");
}

function isFrontendStyleSource(path) {
  return path.startsWith("apps/foundry-web/src/") && (path.endsWith(".css") || path.endsWith(".scss"));
}

function isAuthAdministrationStyleSource(path) {
  return path.startsWith("apps/foundry-web/src/features/control-panel/") && path.endsWith(".css");
}

async function trackedSourcePaths() {
  if (trackedPathCache !== undefined) {
    return trackedPathCache;
  }
  try {
    const { stdout } = await execFile("git", ["ls-files", "-z", "--", ...sourceRoots, ...architectureTextFiles], {
      cwd: root,
      maxBuffer: 16 * 1024 * 1024
    });
    trackedPathCache = stdout
      .split("\0")
      .filter(Boolean)
      .map(normalizePath);
  } catch {
    trackedPathCache = null;
  }
  return trackedPathCache;
}

async function hasTrackedPathBelow(dir) {
  const trackedPaths = await trackedSourcePaths();
  if (trackedPaths === null) {
    return true;
  }
  const normalized = normalizePath(dir).replace(/\/+$/u, "");
  return trackedPaths.some((path) => path === normalized || path.startsWith(`${normalized}/`));
}

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(join(root, dir), { withFileTypes: true });
  } catch (error) {
    if (!await hasTrackedPathBelow(dir)) {
      return [];
    }
    warnings.push(`${normalizePath(dir)}: source directory is not readable and was skipped (${error.code ?? error.message})`);
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === "dist" || entry.name === "build" || entry.name === "node_modules") {
        continue;
      }
      files.push(...await walk(path));
      continue;
    }
    files.push(path);
  }
  return files;
}

async function existingFiles() {
  const files = [];
  for (const dir of sourceRoots) {
    try {
      await stat(join(root, dir));
      files.push(...await walk(dir));
    } catch (error) {
      if (error.code === "ENOENT") {
        continue;
      }
      errors.push(`${normalizePath(dir)}: source root cannot be inspected (${error.code ?? error.message})`);
    }
  }
  return files.map(normalizePath);
}

function importsFrom(text) {
  const imports = [];
  const source = sourceWithoutComments(text);
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      imports.push(match[1]);
    }
  }
  return imports;
}

function sourceWithoutComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

async function main() {
  const files = await existingFiles();
  checkGeneratedArtifacts(files, errors);
  checkApiSharedContractBridgeFiles(files, errors);
  checkSimulationFutureProfileModuleLayout(files, errors);
  await checkManifestConfig(root, errors);
  await checkRepositoryHygiene(root, errors);
  await checkPackageBuildScripts(root, errors);
  await checkTsconfigPaths(root, errors);
  await checkPostgresSchemaTool(root, errors);
  await checkDedicatedPersistenceBaseline(root, errors);
  await checkPostgresPersistenceDocs(root, errors);
  checkPostgresPersistenceDirectoryLayout(files, errors);

  for (const file of files.filter(isTsSource)) {
    const text = await readFile(join(root, file), "utf8");
    checkSharedCore(file, text, errors);
    checkPublicPaginationContract(file, text, errors);
    checkProductionSourceFileSize(file, text, errors);
    checkSharedCompatibilityContractImports(file, text, errors);
    checkPlatformRuntimeSplitContractImports(file, text, errors);
    checkAppSourceDoesNotReachSharedPackageInternals(file, text, errors);
    checkSimulationSharedContractProfileNeutrality(file, text, errors);
    checkApiRouterServiceDispatch(file, text, errors);
    checkBoundedRouteQueryParameters(file, text, errors);
    checkMcpProtocolBatchBoundary(file, text, errors);
    checkMaritimeSimulationBindingBoundary(file, text, errors);
    checkPlatformAuthBypassDisabled(file, text, errors);
    checkRuntimeLifecycleObservabilityBoundary(file, text, errors);
    checkHighRiskRouteErrorBoundary(file, text, errors);
    checkRouteHandlersDoNotBindAppRoot(file, text, errors);
    checkRouteHandlersDoNotOwnPostgres(file, text, errors);
    checkJsonObjectBodyBoundary(file, text, errors);
    checkNotepadRouteErrorBoundary(file, text, errors);
    checkRouteSessionSnapshotBoundary(file, text, errors);
    checkAuthAccountSecurityRouteBoundary(file, text, errors);
    checkSimulationWorkerObservabilityBoundary(file, text, errors);
    checkAgentHarnessRouteBoundary(file, text, errors);
    checkAgentJobRouteBoundary(file, text, errors);
    checkAgentRunRouteBoundary(file, text, errors);
    checkSimulationRunRouteBoundary(file, text, errors);
    checkSimulationTownRouteBoundary(file, text, errors);
    checkSimulationWorkerLifecycleRouteBoundary(file, text, errors);
    checkDataConnectionSourceRouteBoundary(file, text, errors);
    checkDataConnectionCatalogRouteBoundary(file, text, errors);
    checkDataConnectionSourceMirrorRouteBoundary(file, text, errors);
    checkDataConnectionSyncRouteBoundary(file, text, errors);
    checkDataConnectionMirrorWritebackRouteBoundary(file, text, errors);
    checkActionMediaRouteBoundary(file, text, errors);
    checkMultipartUploadBoundary(file, text, errors);
    checkActionScheduleRouteBoundary(file, text, errors);
    checkActionTrainingLabelRouteBoundary(file, text, errors);
    checkActionRegistryRouteBoundary(file, text, errors);
    checkObjectSetGovernanceRouteBoundary(file, text, errors);
    checkObjectLinkRouteBoundary(file, text, errors);
    checkObjectSetRouteBoundary(file, text, errors);
    checkDeveloperApplicationAuthorizationClientRouteBoundary(file, text, errors);
    checkOperationalApplicationRouteBoundary(file, text, errors);
    checkProjectGeneratedJoinTableRouteBoundary(file, text, errors);
    checkProjectResourceReleaseRouteBoundary(file, text, errors);
    checkWorkshopPublishRouteBoundary(file, text, errors);
    checkCodeBuildDebugRouteBoundary(file, text, errors);
    checkCodeProposalRouteBoundary(file, text, errors);
    checkCodeRepositoryFileRouteBoundary(file, text, errors);
    checkMarketplaceInstallationRouteBoundary(file, text, errors);
    checkMemoryGovernanceRouteBoundary(file, text, errors);
    checkMemoryLongTurnRouteBoundary(file, text, errors);
    checkGovernedWriteOutcomeRouteBoundary(file, text, errors);
    checkProjectLogicRouteBoundary(file, text, errors);
    checkProjectResourceFileRouteBoundary(file, text, errors);
    checkGovernedWriteOutboxRouteBoundary(file, text, errors);
    checkPersistenceDatasetKernelRouteBoundary(file, text, errors);
    checkPersistenceMaterializationRouteBoundary(file, text, errors);
    checkLogicRunHistoryRouteBoundary(file, text, errors);
    checkLogicDraftRouteBoundary(file, text, errors);
    checkRuntimeRouteBusinessValidationBoundary(file, text, errors);
    checkRuntimeBusinessCapabilityValidationBoundary(file, text, errors);
    checkDataConnectionSchemaPreviewBoundary(file, text, errors);
    checkNotepadBackendBoundary(file, text, errors);
    checkOfficialDemoProjectBoundary(file, text, errors);
    checkMarketplaceBoundary(file, text, errors);
    checkPipelinePreviewBoundary(file, text, errors);
    checkObjectExplorerBoundary(file, text, errors);
    checkSqlStudioBoundary(file, text, errors);
    checkModelStudioBoundary(file, text, errors);
    checkAnalysisBoundary(file, text, errors);
    checkApplicationRegistryBoundary(file, text, errors);
    checkAgentStudioBackendBoundary(file, text, errors);
    checkCodeRouteProjectScopeBoundary(file, text, errors);
    checkOntologyCreationBoundary(file, text, errors);
    checkOntologyFrontendModelBoundary(file, text, errors);
    checkOntologyOverlayPromotionFrontendBoundary(file, text, errors);
    checkWorkflowLineageBoundary(file, text, errors);
    checkWorkshopBindingsBoundary(file, text, errors);
    checkProjectServiceBoundary(file, text, errors);
    checkScenarioRunTargetBoundary(file, text, errors);
    checkActionTargetBoundary(file, text, errors);
    checkPlatformRuntimeContractSplit(file, text, errors);
    checkPlatformRuntimeHasNoPresetRoutes(file, text, errors);
    checkSharedRuntimeApiContract(file, text, errors);
    checkPresetRegistryIncludesSourceNeutralPreset(file, text, errors);
    checkFoundryControlPlaneBoundary(file, text, errors);
    checkPluginRegistryBoundary(file, text, errors);
    checkObjectServiceBoundary(file, text, errors);
    checkAuthAdministrationPermissionBoundary(file, text, errors);
    checkAuthServiceAccountRouteBoundary(file, text, errors);
    checkControlPanelRouteBoundary(file, text, errors);
    checkOfficialProductSurfaceBoundary(file, text, errors);
    checkFoundryPlatformFrontendContract(file, text, errors);
    checkConnectorRuntimeTextBoundary(file, text, errors);
    checkPersistenceFallbackBoundary(file, text, errors);
    checkDeveloperApplicationAtomicLifecycle(file, text, errors);
    checkPostgresDataConnectionWriteModuleSize(file, text, errors);
    checkPostgresDomainTransactionGuards(file, text, errors);
    checkPostgresLogicDraftDomainModuleSize(file, text, errors);
    checkPostgresObjectIndexDomainModuleSize(file, text, errors);
    checkPostgresProjectResourceFileDomainModuleSize(file, text, errors);
    checkPersistenceArchitectureModuleSize(file, text, errors);
    checkStorageTestModuleSize(file, text, errors);
    checkSystemServiceSourceNeutrality(file, text, errors);
    checkQualityPluginBoundary(file, text, errors);
    checkGovernedWriteBoundary(file, text, errors);
    checkSdkSourceNeutrality(file, text, errors);
    for (const specifier of importsFrom(text)) {
      checkPlatformCore(file, specifier, errors);
      checkPresetIsolation(file, specifier, errors);
      checkAgentCore(file, specifier, errors);
      checkAgentCompatibilityExport(file, specifier, errors);
      checkConnectorRuntimeImportBoundary(file, specifier, errors);
      checkPostgresDataConnectionDomainDoesNotReachDataConnectionInternals(file, specifier, errors);
      checkSimulationGenericClientTownRuntimeBoundary(file, specifier, errors);
      checkSimulationProfileBoundary(file, specifier, errors);
      checkApiCoreDoesNotReachRoutes(file, specifier, errors);
      checkApiBusinessLayersDoNotReachRoutes(file, specifier, errors);
    }
  }

  for (const file of files.filter(isFrontendStyleSource)) {
    const text = await readFile(join(root, file), "utf8");
    checkFoundryPlatformFrontendContract(file, text, errors);
    checkAuthAdministrationPermissionBoundary(file, text, errors);
  }

  for (const file of files.filter(isAuthAdministrationStyleSource)) {
    const text = await readFile(join(root, file), "utf8");
    checkAuthAdministrationPermissionBoundary(file, text, errors);
  }

  for (const file of architectureTextFiles) {
    try {
      const text = await readFile(join(root, file), "utf8");
      checkConnectorRuntimeTextBoundary(file, text, errors);
    } catch {
      errors.push(`${file}: required architecture text file is missing`);
    }
  }

  if (warnings.length) {
    console.log("Architecture boundary warnings:");
    for (const warning of warnings) {
      console.log(`- ${warning}`);
    }
  }

  if (errors.length) {
    console.error("Architecture boundary errors:");
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exit(1);
  }

  console.log(`Architecture boundary check passed (${files.filter(isTsSource).length} TypeScript source files scanned).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
