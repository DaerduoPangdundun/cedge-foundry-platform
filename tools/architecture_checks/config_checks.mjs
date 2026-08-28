import { execFile, execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const gitignoreHygienePatterns = [
  {
    pattern: "/artifacts/",
    reason: "root-local artifact bundles"
  },
  {
    pattern: "/outputs/",
    reason: "one-off generated output bundles"
  },
  {
    pattern: "/backups/",
    reason: "local database backup dumps"
  },
  {
    pattern: "movie/",
    reason: "downloaded videos and extracted frames"
  },
  {
    pattern: "*.inspect.ndjson",
    reason: "document inspection traces"
  },
  {
    pattern: "tmp-*.png",
    reason: "root-level verification screenshots"
  },
  {
    pattern: "docs/**/rendered/",
    reason: "regenerable rendered document previews"
  },
  {
    pattern: "__pycache__/",
    reason: "Python bytecode cache directories"
  },
  {
    pattern: "*.py[cod]",
    reason: "Python bytecode files"
  }
];

const sharedEntrypointDeclarationAllowList = new Set([
  "#shared/models"
]);

const apiRuntimeSharedEntrypointPaths = new Map([
  ["#shared/notepad-ai", "apps/api/src/shared/notepad_ai.ts"]
]);

const sharedEntrypointDeclarationTargets = [
  {
    file: "package.json",
    path: ["imports"]
  },
  {
    file: "tsconfig.json",
    path: ["compilerOptions", "paths"]
  },
  {
    file: "tsconfig.node.json",
    path: ["compilerOptions", "paths"]
  },
  {
    file: "apps/api/package.json",
    path: ["imports"]
  },
  {
    file: "apps/api/tsconfig.json",
    path: ["compilerOptions", "paths"]
  },
  {
    file: "apps/foundry-web/tsconfig.json",
    path: ["compilerOptions", "paths"]
  }
];

const manifestExpectations = [
  {
    file: "package.json",
    path: ["imports"],
    keys: [
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/projects",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic",
      "#agent",
      "#sdk"
    ]
  },
  {
    file: "packages/shared/package.json",
    path: ["exports"],
    keys: [
      ".",
      "./actions",
      "./agents",
      "./applications",
      "./asset-graph",
      "./code",
      "./identity",
      "./foundry-config",
      "./marketplace",
      "./quality",
      "./plm",
      "./ontology",
      "./objects",
      "./projects",
      "./business-capability",
      "./content",
      "./data-connection",
      "./pipeline",
      "./workflow-lineage",
      "./workshop",
      "./workshop-bindings",
      "./evidence",
      "./logic"
    ]
  },
  {
    file: "packages/agent/package.json",
    path: ["imports"],
    keys: [
      "#shared",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/content",
      "#shared/evidence"
    ]
  },
  {
    file: "packages/agent/package.json",
    path: ["exports"],
    keys: [
      "."
    ]
  },
  {
    file: "packages/sdk/package.json",
    path: ["imports"],
    keys: [
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic"
    ]
  },
  {
    file: "apps/api/package.json",
    path: ["imports"],
    keys: [
      "#agent",
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/projects",
      "#shared/business-capability",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic"
    ]
  }
];

const tsconfigPathExpectations = [
  {
    file: "tsconfig.json",
    keys: [
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/projects",
      "#shared/business-capability",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic",
      "#agent",
      "#sdk"
    ]
  },
  {
    file: "tsconfig.node.json",
    keys: [
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/projects",
      "#shared/business-capability",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic",
      "#agent",
      "#sdk"
    ]
  },
  {
    file: "packages/agent/tsconfig.json",
    keys: [
      "#shared",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/content",
      "#shared/evidence"
    ]
  },
  {
    file: "packages/sdk/tsconfig.json",
    keys: [
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic"
    ]
  },
  {
    file: "apps/api/tsconfig.json",
    keys: [
      "#agent",
      "#shared",
      "#shared/actions",
      "#shared/agents",
      "#shared/applications",
      "#shared/asset-graph",
      "#shared/code",
      "#shared/identity",
      "#shared/foundry-config",
      "#shared/marketplace",
      "#shared/quality",
      "#shared/plm",
      "#shared/ontology",
      "#shared/objects",
      "#shared/business-capability",
      "#shared/content",
      "#shared/data-connection",
      "#shared/pipeline",
      "#shared/workflow-lineage",
      "#shared/workshop",
      "#shared/workshop-bindings",
      "#shared/evidence",
      "#shared/logic"
    ]
  }
];

async function readJson(root, file, errors) {
  try {
    return JSON.parse(await readFile(join(root, file), "utf8"));
  } catch (error) {
    errors.push(`${file}: failed to read JSON config (${error.message})`);
    return undefined;
  }
}

async function readText(root, file, errors) {
  try {
    return await readFile(join(root, file), "utf8");
  } catch (error) {
    errors.push(`${file}: failed to read config (${error.message})`);
    return undefined;
  }
}

async function readOptionalText(root, file) {
  try {
    return await readFile(join(root, file), "utf8");
  } catch {
    return undefined;
  }
}

function valueAtPath(value, path) {
  return path.reduce((current, segment) => {
    if (!current || typeof current !== "object") return undefined;
    return current[segment];
  }, value);
}

function gitignoreEntries(source) {
  return new Set(
    source
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"))
  );
}

export function checkGitignoreHygieneConfig(source, errors) {
  const entries = gitignoreEntries(source);
  for (const expectation of gitignoreHygienePatterns) {
    if (!entries.has(expectation.pattern)) {
      errors.push(`.gitignore: missing ${expectation.pattern} for ${expectation.reason}`);
    }
  }
  if (entries.has("artifacts/")) {
    errors.push(".gitignore: use /artifacts/ rather than artifacts/ so docs/artifacts remains trackable");
  }
}

function linesFromOutput(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function gitLsFiles(root, args, errors) {
  try {
    const { stdout } = await execFileAsync("git", ["ls-files", ...args], {
      cwd: root,
      maxBuffer: 16 * 1024 * 1024
    });
    return linesFromOutput(stdout);
  } catch (error) {
    // Some managed Windows environments deny Node's direct CreateProcess call
    // for git.exe while allowing the same command through PowerShell. Keep
    // the hygiene check fail-closed, but use the host shell as a transport
    // fallback so this is not reported as a repository violation.
    if (process.platform === "win32" && (error?.code === "EPERM" || String(error?.message).includes("spawn EPERM"))) {
      try {
        const quotePowerShellArgument = (value) => `'${String(value).replaceAll("'", "''")}'`;
        const command = ["git", "ls-files", ...args].map(quotePowerShellArgument).join(" ");
        const stdout = execFileSync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", `& ${command}`],
          {
            cwd: root,
            maxBuffer: 16 * 1024 * 1024,
            encoding: "utf8"
          }
        );
        return linesFromOutput(stdout);
      } catch (fallbackError) {
        errors.push(`git ls-files ${args.join(" ")}: failed (${fallbackError.message})`);
        return [];
      }
    }
    errors.push(`git ls-files ${args.join(" ")}: failed (${error.message})`);
    return [];
  }
}

function sharedEntrypointFromExportKey(key) {
  if (key === ".") return "#shared";
  if (!key.startsWith("./") || key.includes("*")) return undefined;
  return `#shared/${key.slice(2)}`;
}

function publicSharedEntrypoints(sharedPackage) {
  return Object.keys(sharedPackage?.exports ?? {})
    .map(sharedEntrypointFromExportKey)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right));
}

function sharedDeclarationKeys(target) {
  return Object.keys(target ?? {})
    .filter((key) => key === "#shared" || key.startsWith("#shared/"))
    .sort((left, right) => left.localeCompare(right));
}

function checkSharedDeclarationKeySet(label, keys, publicEntries, errors) {
  const actual = new Set(keys);
  const allowed = new Set([
    ...publicEntries,
    ...sharedEntrypointDeclarationAllowList
  ]);
  for (const key of publicEntries) {
    if (!actual.has(key)) {
      errors.push(`${label}: missing ${key} from packages/shared/package.json exports`);
    }
  }
  for (const key of keys) {
    if (!allowed.has(key)) {
      errors.push(`${label}: ${key} is not exported by packages/shared/package.json and is not in the explicit allow list`);
    }
  }
}

export function checkApiRuntimeSharedEntrypointPaths(paths, errors) {
  for (const [entrypoint, expectedPath] of apiRuntimeSharedEntrypointPaths) {
    const actual = paths?.[entrypoint];
    if (!Array.isArray(actual) || actual.length !== 1 || actual[0] !== expectedPath) {
      errors.push(`apps/api/tsconfig.json: compilerOptions.paths.${entrypoint} must use runtime-safe source bridge ${expectedPath}`);
    }
  }
}

function sharedAliasKeysFromViteConfig(source) {
  const keys = new Set();
  for (const match of source.matchAll(/\bfind:\s*"([^"]+)"/g)) {
    const key = match[1];
    if (key === "#shared" || key.startsWith("#shared/")) {
      keys.add(key);
    }
  }
  if (/\bfind:\s*\/\^#shared\$\//.test(source)) {
    keys.add("#shared");
  }
  return [...keys].sort((left, right) => left.localeCompare(right));
}

function checkMatchingSharedDeclarations(leftLabel, leftKeys, rightLabel, rightKeys, errors) {
  const left = new Set(leftKeys);
  const right = new Set(rightKeys);
  for (const key of leftKeys) {
    if (!right.has(key)) {
      errors.push(`${rightLabel}: missing ${key} present in ${leftLabel}`);
    }
  }
  for (const key of rightKeys) {
    if (!left.has(key)) {
      errors.push(`${leftLabel}: missing ${key} present in ${rightLabel}`);
    }
  }
}

export async function checkSharedEntrypointDeclarations(root, errors) {
  const sharedPackage = await readJson(root, "packages/shared/package.json", errors);
  if (!sharedPackage) return;
  const publicEntries = publicSharedEntrypoints(sharedPackage);
  for (const targetExpectation of sharedEntrypointDeclarationTargets) {
    const json = await readJson(root, targetExpectation.file, errors);
    if (!json) continue;
    const target = valueAtPath(json, targetExpectation.path);
    if (!target || typeof target !== "object") {
      errors.push(`${targetExpectation.file}: missing ${targetExpectation.path.join(".")}`);
      continue;
    }
    checkSharedDeclarationKeySet(
      `${targetExpectation.file}: ${targetExpectation.path.join(".")}`,
      sharedDeclarationKeys(target),
      publicEntries,
      errors
    );
    if (targetExpectation.file === "apps/api/tsconfig.json" && publicEntries.includes("#shared/notepad-ai")) {
      checkApiRuntimeSharedEntrypointPaths(target, errors);
    }
  }

  const webTsconfig = await readJson(root, "apps/foundry-web/tsconfig.json", errors);
  const webPaths = valueAtPath(webTsconfig, ["compilerOptions", "paths"]);
  const webPathKeys = sharedDeclarationKeys(webPaths);
  const viteConfig = await readText(root, "apps/foundry-web/vite.config.ts", errors);
  if (!viteConfig) return;
  const viteAliasKeys = sharedAliasKeysFromViteConfig(viteConfig);
  checkSharedDeclarationKeySet(
    "apps/foundry-web/vite.config.ts: resolve.alias",
    viteAliasKeys,
    publicEntries,
    errors
  );
  checkMatchingSharedDeclarations(
    "apps/foundry-web/tsconfig.json: compilerOptions.paths",
    webPathKeys,
    "apps/foundry-web/vite.config.ts: resolve.alias",
    viteAliasKeys,
    errors
  );
}

export async function checkManifestConfig(root, errors) {
  const aipControlRuntime = await readText(root, "apps/api/src/aip_control/aip_control.ts", errors);
  const modelRegistryModel = await readText(
    root,
    "apps/foundry-web/src/features/control-panel/model-registry/ModelRegistryModel.ts",
    errors
  );
  const officialDemoProject = await readText(
    root,
    "apps/api/src/platform/projects/platform_project_official_demo.ts",
    errors
  );
  const officialDemoLogic = await readText(
    root,
    "apps/api/src/presets/platform/foundry_platform_demo_logic.ts",
    errors
  );
  errors.push(...aipRuntimeBindingContractErrors({
    aipControlRuntime,
    modelRegistryModel,
    officialDemoProject,
    officialDemoLogic
  }));
  const controlPanelRuntime = await readText(
    root,
    "apps/api/src/control_panel/control_panel.ts",
    errors
  );
  const aipTenantConsumers = await Promise.all([
    "apps/api/src/aip_control/aip_media_runtime.ts",
    "apps/api/src/notepad_ai/platform_notepad_ai_orchestration.ts",
    "apps/api/src/notepad_ai/references/platform_notepad_ai_reference_retrieval.ts",
    "apps/api/src/platform/agents/platform_agent_runtime.ts",
    "apps/api/src/platform/agents/platform_agent_voice_mode.ts",
    "apps/api/src/platform/logic/platform_logic_embedding_model.ts",
    "apps/api/src/platform/logic/platform_logic_llm_model.ts",
    "apps/api/src/platform/sql-studio/platform_sql_studio.ts",
    "apps/api/src/workshop/workshop_document_search.ts"
  ].map(async (file) => ({
    file,
    source: await readText(root, file, errors)
  })));
  errors.push(...controlPlaneTenantBindingContractErrors({
    aipControlRuntime,
    controlPanelRuntime,
    aipTenantConsumers
  }));
  const s3ConnectorConfig = await readText(
    root,
    "apps/api/src/data_connection/connectors/s3/s3_connector_config.ts",
    errors
  );
  const builtInConnectors = await readText(
    root,
    "apps/api/src/data_connection/connectors/built_in.ts",
    errors
  );
  errors.push(...s3RuntimeBindingContractErrors({
    s3ConnectorConfig,
    builtInConnectors
  }));
  const sourceTypeConfiguration = await readText(
    root,
    "apps/api/src/data_connection/catalog/source_type_configuration.ts",
    errors
  );
  const windchillConnectorManifest = await readText(
    root,
    "apps/foundry-web/src/features/data-connection/connectors/windchill/manifest.ts",
    errors
  );
  errors.push(...dataConnectionRuntimeBindingContractErrors({
    sourceTypeConfiguration,
    windchillConnectorManifest
  }));
  const vectorStoreRuntime = await readText(
    root,
    "apps/api/src/platform/vector-store/platform_vector_store.ts",
    errors
  );
  const subscriptionRuntime = await readText(
    root,
    "apps/api/src/platform/subscriptions/platform_subscription_service.ts",
    errors
  );
  errors.push(...runtimeInfrastructureBindingContractErrors({
    vectorStoreRuntime,
    subscriptionRuntime
  }));
  const agentPackageConfig = await readText(root, "packages/agent/src/config.ts", errors);
  const agentRuntimeMessages = await readText(
    root,
    "apps/api/src/platform/agents/platform_agent_runtime_messages.ts",
    errors
  );
  const corsRuntime = await readText(root, "apps/api/src/http/cors.ts", errors);
  const authRoutes = await readText(root, "apps/api/src/routes/auth.ts", errors);
  const externalAuthRuntime = await readText(
    root,
    "apps/api/src/platform/identity/platform_auth_service_external_login.ts",
    errors
  );
  errors.push(...runtimeBoundaryHardcodingContractErrors({
    agentPackageConfig,
    agentRuntimeMessages,
    corsRuntime,
    authRoutes,
    externalAuthRuntime
  }));
  const routeAuth = await readText(root, "apps/api/src/http/route_session_auth.ts", errors);
  const tenantBoundRoutes = await Promise.all([
    "apps/api/src/routes/route_project_access.ts",
    "apps/api/src/routes/route_object_set_principal.ts",
    "apps/api/src/routes/resource_management.ts",
    "apps/api/src/routes/projects.ts",
    "apps/api/src/routes/marketplace.ts",
    "apps/api/src/routes/data_connection.ts",
    "apps/api/src/routes/application_restrictions.ts",
    "apps/api/src/routes/agent_job_scheduler.ts",
    "apps/api/src/routes/aip_control.ts",
    "apps/api/src/routes/code.ts",
    "apps/api/src/routes/control_panel.ts",
    "apps/api/src/routes/foundry_code.ts",
    "apps/api/src/routes/governed_tasks.ts",
    "apps/api/src/routes/logic.ts",
    "apps/api/src/routes/mcp.ts",
    "apps/api/src/routes/memory.ts",
    "apps/api/src/routes/model_resources.ts",
    "apps/api/src/routes/ontology.ts",
    "apps/api/src/routes/persistence.ts",
    "apps/api/src/routes/support.ts",
    "apps/api/src/routes/vector_store.ts",
    "apps/api/src/routes/tools.ts",
    "apps/api/src/notepad_ai/sessions/platform_notepad_ai_session_routes.ts",
    "apps/api/src/notepad_ai/platform_notepad_ai_routes.ts",
    "apps/api/src/notepad_ai/jobs/platform_notepad_ai_job_routes.ts",
    "apps/api/src/notepad_ai/audit/platform_notepad_ai_audit_routes.ts",
    "apps/api/src/notepad/documents/platform_notepad_docx_routes.ts",
    "apps/api/src/notepad/collaboration/platform_notepad_collaboration_routes.ts"
  ].map(async (file) => ({
    file,
    source: await readText(root, file, errors)
  })));
  errors.push(...routeTenantBindingContractErrors({ routeAuth, tenantBoundRoutes }));
  const governedWriteProposalService = await readText(
    root,
    "apps/api/src/actions/proposals/write_proposal_service.ts",
    errors
  );
  const governedWriteTenantBindingSources = await Promise.all([
    "apps/api/src/actions/proposals/write_proposal_lifecycle.ts",
    "apps/api/src/actions/proposals/write_proposal_repository.ts",
    "apps/api/src/actions/proposals/write_proposal_builder.ts"
  ].map(async (file) => await readText(root, file, errors)));
  errors.push(...governedWriteTenantBindingContractErrors({
    governedWriteProposalService,
    governedWriteTenantBindingSources
  }));
  const runtimeEnvironment = await readText(root, "apps/api/src/core/runtime/runtime_env.ts", errors);
  const supportRoutes = await readText(root, "apps/api/src/routes/support.ts", errors);
  errors.push(...supportTenantBindingContractErrors({ runtimeEnvironment, supportRoutes }));
  const agentTenantScopeHelper = await readText(
    root,
    "apps/api/src/platform/agents/platform_agent_tenant_scope.ts",
    errors
  );
  const agentTenantBoundModules = await Promise.all([
    "platform_agent_draft_store.ts",
    "platform_agent_harness_execution.ts",
    "platform_agent_harness_store.ts",
    "platform_agent_harness_suite_job_execution.ts",
    "platform_agent_job_execution.ts",
    "platform_agent_job_store.ts",
    "platform_agent_progress_hub.ts",
    "platform_agent_progress_redis.ts",
    "platform_agent_provider_usage_ledger.ts",
    "platform_agent_run_execution.ts",
    "platform_agent_run_job_resume.ts",
    "platform_agent_run_store.ts",
    "platform_agent_runtime.ts",
    "platform_agent_runtime_budget_store.ts",
    "platform_agent_session_file_store.ts",
    "platform_agent_session_store.ts",
    "platform_agent_session_tools.ts",
    "platform_agents.ts"
  ].map(async (name) => ({
    file: name,
    source: await readText(root, `apps/api/src/platform/agents/${name}`, errors)
  })));
  const agentContextCompaction = await readText(
    root,
    "apps/api/src/platform/agents/platform_agent_context_compaction.ts",
    errors
  );
  const agentRuntime = await readText(
    root,
    "apps/api/src/platform/agents/platform_agent_runtime.ts",
    errors
  );
  const agentRunExecution = await readText(
    root,
    "apps/api/src/platform/agents/platform_agent_run_execution.ts",
    errors
  );
  const agentSessionCleanupScheduler = await readText(
    root,
    "apps/api/src/platform/agents/platform_agent_session_cleanup_scheduler.ts",
    errors
  );
  const platformAgents = await readText(
    root,
    "apps/api/src/platform/agents/platform_agents.ts",
    errors
  );
  errors.push(...agentTenantBindingContractErrors({
    agentTenantScopeHelper,
    agentTenantBoundModules,
    agentContextCompaction,
    agentRuntime,
    agentRunExecution,
    agentSessionCleanupScheduler,
    platformAgents
  }));
  const platformBlobStore = await readText(
    root,
    "apps/api/src/core/persistence/platform_blob_store.ts",
    errors
  );
  const platformS3Client = await readText(
    root,
    "apps/api/src/core/persistence/platform_s3_client.ts",
    errors
  );
  const s3ConnectorClient = await readText(
    root,
    "apps/api/src/data_connection/connectors/s3/s3_connector_client.ts",
    errors
  );
  const objectStoreHarnesses = await Promise.all([
    "tools/storage/run_storage_object_store_harness.ts",
    "tools/storage/run_storage_project_resource_object_store_harness.ts",
    "tools/storage/run_storage_object_store_fault_harness.ts"
  ].map((path) => readText(root, path, errors)));
  const boundedDirectS3Clients = await Promise.all([
    "tools/database/platform_postgres_backup_replica_s3.mjs",
    "tools/storage/run_storage_object_store_minio_gate.mjs"
  ].map((path) => readText(root, path, errors)));
  errors.push(...objectBlobRuntimeBindingContractErrors({
    runtimeEnvironment,
    platformBlobStore,
    platformS3Client,
    s3ConnectorClient,
    objectStoreHarnesses,
    boundedDirectS3Clients
  }));
  const platformSdk = await readText(root, "packages/sdk/src/index.ts", errors);
  const osdkGenerator = await readText(root, "packages/osdk-generator/src/index.ts", errors);
  const pythonOsdkGenerator = await readText(root, "packages/osdk-generator/src/python.ts", errors);
  errors.push(...sdkRuntimeBindingContractErrors({
    platformSdk,
    osdkGenerator,
    pythonOsdkGenerator
  }));
  const developerConsole = await readText(
    root,
    "apps/foundry-web/src/features/developer-console/DeveloperConsole.tsx",
    errors
  );
  errors.push(...developerConsoleRuntimeBindingContractErrors(developerConsole));
  const workshopMapRuntime = await readText(
    root,
    "apps/foundry-web/src/features/workshop/model/mapRuntime.ts",
    errors
  );
  errors.push(...workshopMapRuntimeBindingContractErrors(workshopMapRuntime));
  const simulationWorkerProcess = await readText(
    root,
    "apps/api/src/platform/simulation/simulation_worker_process.ts",
    errors
  );
  const simulationFleetSamplerProcess = await readText(
    root,
    "apps/api/src/platform/simulation/simulation_worker_fleet_sampler_process.ts",
    errors
  );
  const simulationCapacityProviderProcess = await readText(
    root,
    "apps/api/src/platform/simulation/simulation_capacity_provider_process.ts",
    errors
  );
  errors.push(...simulationProcessRuntimeBindingContractErrors({
    simulationWorkerProcess,
    simulationFleetSamplerProcess,
    simulationCapacityProviderProcess
  }));
  for (const expectation of manifestExpectations) {
    const json = await readJson(root, expectation.file, errors);
    if (!json) continue;
    const target = valueAtPath(json, expectation.path);
    if (!target || typeof target !== "object") {
      errors.push(`${expectation.file}: missing ${expectation.path.join(".")}`);
      continue;
    }
    for (const key of expectation.keys) {
      if (!(key in target)) {
        errors.push(`${expectation.file}: missing ${expectation.path.join(".")}.${key}`);
      }
    }
  }
  const martinConfig = await readOptionalText(root, "deployment/map-tiles/martin-config.yaml");
  for (const file of ["compose.yaml", "compose.runtime.yaml"]) {
    const compose = await readText(root, file, errors);
    if (compose) {
      checkLocalComposeLoopbackBindings(file, compose, errors);
      checkLocalComposeServiceCredentials(file, compose, errors);
      errors.push(...localComposeApplicationSecretContractErrors(file, compose));
      if (martinConfig) checkMartinPublicationBoundary(file, compose, martinConfig, errors);
    }
  }
  const deploymentComposes = [];
  for (const file of ["compose.yaml", "compose.runtime.yaml"]) {
    const compose = await readText(root, file, errors);
    if (compose) {
      deploymentComposes.push({ file, compose });
      checkComposeMutableImageTags(file, compose, errors);
      checkComposeObjectStorageCredentials(file, compose, errors);
      checkComposeMigrationSecrets(file, compose, errors);
      checkComposeSimulationFleetSampler(file, compose, errors);
      checkComposeSimulationWorker(file, compose, errors);
      if (file.startsWith("deployment/")) {
        checkComposeCloudMapRuntime(file, compose, errors);
        errors.push(...cloudComposeSecretContractErrors(file, compose));
      }
      checkComposeResourceIsolation(file, compose, errors);
      checkComposeLoggingIsolation(file, compose, errors);
      checkComposeReadinessContracts(file, compose, errors);
      checkComposeNetworkIsolation(file, compose, errors);
      checkComposeLeastPrivilegeRuntime(file, compose, errors);
    }
  }
  for (const file of [
    "deployment/amazon/foundry-platform-compose.ec2.yml",
    "deployment/aliyun/foundry-platform-compose.ecs.yml"
  ]) {
    const compose = await readOptionalText(root, file);
    if (!compose) continue;
    deploymentComposes.push({ file, compose });
    checkComposeMutableImageTags(file, compose, errors);
    checkComposeObjectStorageCredentials(file, compose, errors);
    checkComposeMigrationSecrets(file, compose, errors);
    checkComposeSimulationFleetSampler(file, compose, errors);
    checkComposeSimulationWorker(file, compose, errors);
    checkComposeCloudMapRuntime(file, compose, errors);
    errors.push(...cloudComposeSecretContractErrors(file, compose));
    checkComposeResourceIsolation(file, compose, errors);
    checkComposeLoggingIsolation(file, compose, errors);
    checkComposeReadinessContracts(file, compose, errors);
    checkComposeNetworkIsolation(file, compose, errors);
    checkComposeLeastPrivilegeRuntime(file, compose, errors);
  }
  const cloudSecretStager = await readOptionalText(root, "deployment/stage_cloud_compose_secrets.sh");
  if (cloudSecretStager) errors.push(...cloudSecretStagerContractErrors(cloudSecretStager));
  const aliyunRelease = await readOptionalText(root, "deployment/aliyun/release_on_ecs.sh");
  if (aliyunRelease) errors.push(...aliyunReleaseContractErrors(aliyunRelease));
  const composeEnvExample = await readText(root, "compose.env.example", errors);
  if (composeEnvExample) {
    checkComposeResourceLimitDocumentation(deploymentComposes, composeEnvExample, errors);
  }
  const aliyunCompose = deploymentComposes.find(({ file }) =>
    file === "deployment/aliyun/foundry-platform-compose.ecs.yml"
  )?.compose;
  const aliyunAuthVerifier = await readOptionalText(root, "deployment/verify_aliyun_auth_transport.sh");
  if (aliyunCompose || aliyunAuthVerifier) {
    errors.push(...aliyunAuthTransportContractErrors({
      compose: aliyunCompose,
      envExample: composeEnvExample,
      verifier: aliyunAuthVerifier
    }));
  }
  const npmrc = await readText(root, ".npmrc", errors);
  const dockerfile = await readText(root, "Dockerfile", errors);
  const dockerignore = await readText(root, ".dockerignore", errors);
  const packageLock = await readJson(root, "package-lock.json", errors);
  if (npmrc && dockerfile && dockerignore && packageLock) {
    checkPackageRegistryTrust({ npmrc, dockerfile, dockerignore, packageLock }, errors);
  }
  const migrationSecretResolver = await readText(root, "tools/database/foundry_platform_db_secret_config.mjs", errors);
  const migrationTool = await readText(root, "tools/database/apply_foundry_platform_db_schema.mjs", errors);
  errors.push(...migrationSecretResolverContractErrors({
    resolver: migrationSecretResolver,
    migrator: migrationTool,
    dockerfile
  }));
  const backupScript = await readText(root, "tools/database/backup_compose_postgres.ps1", errors);
  const restoreScript = await readText(root, "tools/database/verify_restore_compose_postgres.ps1", errors);
  const packageJson = await readText(root, "package.json", errors);
  const imageSecurityChecker = await readText(root, "tools/deployment/check_container_image_security.ps1", errors);
  errors.push(...containerImageSecurityContractErrors({
    dockerfile,
    packageJson,
    checker: imageSecurityChecker,
    compose: deploymentComposes.find(({ file }) => file === "compose.yaml")?.compose
  }));
  if (backupScript && restoreScript && packageJson) {
    checkBackupEncryptionContract({ backupScript, restoreScript, packageJson }, errors);
  }
  await checkSharedEntrypointDeclarations(root, errors);
}

export function aipRuntimeBindingContractErrors({
  aipControlRuntime,
  modelRegistryModel,
  officialDemoProject,
  officialDemoLogic
}) {
  const errors = [];
  const aipSource = String(aipControlRuntime);
  const registrySource = String(modelRegistryModel);
  const demoSource = String(officialDemoProject);
  const demoLogicSource = String(officialDemoLogic);
  const endpointLiteral = /apiBase\s*:\s*["']https?:\/\//gu;
  const numericHostLiteral = /https?:\/\/(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?/gu;

  if (endpointLiteral.test(registrySource)) {
    errors.push("ModelRegistryModel.ts: model and provider drafts must not bind an infrastructure API base");
  }
  for (const forbidden of [
    "deepseek-v4-pro",
    "mimo-v2.5",
    "gpt-4o",
    "claude-3-5-sonnet-latest",
    "gemini-",
    "text-embedding-",
    'model: "deployment-name"',
    'model: "local-chat-model"',
    'model: "omni-model"',
    'model: "speech-model"',
    'defaultVoice: "alloy"',
    'defaultVoice: "mimo_default"'
  ]) {
    if (registrySource.includes(forbidden)) {
      errors.push(`ModelRegistryModel.ts: model drafts must not fabricate provider resource identity (${forbidden})`);
    }
  }
  for (const token of ['model: ""', 'defaultVoice: ""']) {
    if (!registrySource.includes(token)) {
      errors.push(`ModelRegistryModel.ts: new model drafts must stay unbound (${token})`);
    }
  }
  for (const [file, source] of [
    ["apps/api/src/aip_control/aip_control.ts", aipSource],
    ["apps/foundry-web/src/features/control-panel/model-registry/ModelRegistryModel.ts", registrySource]
  ]) {
    if (numericHostLiteral.test(source)) {
      errors.push(`${file}: model infrastructure must not contain a numeric service host`);
    }
    numericHostLiteral.lastIndex = 0;
  }
  for (const token of [
    'defaultChatModelId: ""',
    'defaultEmbeddingModelId: ""',
    'geoRestriction: process.env.AIP_GEO_RESTRICTION?.trim() ?? ""',
    "providerConnections: []",
    "registeredModels: []"
  ]) {
    if (!aipSource.includes(token)) {
      errors.push(`apps/api/src/aip_control/aip_control.ts: unconfigured AIP defaults are incomplete (${token})`);
    }
  }
  if (!demoSource.includes('modelId: "runtime-default"') || !demoSource.includes('modelName: "runtime-default"')) {
    errors.push("platform_project_official_demo.ts: built-in pipelines must resolve model infrastructure through runtime-default");
  }
  if (!demoLogicSource.includes('model: "runtime-default"') || demoLogicSource.includes("deepseek-v4-pro")) {
    errors.push("foundry_platform_demo_logic.ts: built-in Logic must resolve model infrastructure through runtime-default");
  }
  if (!aipSource.includes('requiredString(raw.defaultVoice, "speech.defaultVoice")')) {
    errors.push("apps/api/src/aip_control/aip_control.ts: speech voice binding must be explicit");
  }
  return errors;
}

export function objectBlobRuntimeBindingContractErrors({
  runtimeEnvironment,
  platformBlobStore,
  platformS3Client = "",
  s3ConnectorClient = "",
  objectStoreHarnesses = [],
  boundedDirectS3Clients = []
}) {
  const errors = [];
  const envSource = String(runtimeEnvironment);
  const storeSource = String(platformBlobStore);
  if (envSource.includes('region: envValue(`${prefix}_REGION`) ?? "us-east-1"')) {
    errors.push("runtime_env.ts: object blob storage region must not use a fixed fallback");
  }
  for (const token of [
    "requires a configured region",
    "platform blob backend oss requires a configured endpoint",
    "requires both access key id and secret access key",
    "createObjectBlobClient"
  ]) {
    if (!storeSource.includes(token)) {
      errors.push(`platform_blob_store.ts: fail-closed object storage configuration is incomplete (${token})`);
    }
  }
  if (storeSource.includes('region: options.config.region ?? "us-east-1"')) {
    errors.push("platform_blob_store.ts: object storage client must not substitute a fixed region");
  }
  const boundedClientSource = String(platformS3Client);
  for (const token of [
    "NodeHttpHandler",
    "connectionTimeout:",
    "requestTimeout:",
    "socketTimeout:",
    "throwOnRequestTimeout: true",
    "maxAttempts:",
    "maxSockets:",
    'retryMode: "standard"'
  ]) {
    if (!boundedClientSource.includes(token)) {
      errors.push(`platform_s3_client.ts: bounded object-store transport is incomplete (${token})`);
    }
  }
  for (const [name, source] of [
    ["platform_blob_store.ts", storeSource],
    ["s3_connector_client.ts", String(s3ConnectorClient)],
    ...objectStoreHarnesses.map((source, index) => [`object-store harness ${index + 1}`, String(source)])
  ]) {
    if (!source.includes("createBoundedPlatformS3Client") || source.includes("new S3Client(")) {
      errors.push(`${name}: object-store calls must use the unified bounded S3 client`);
    }
  }
  for (const [index, sourceValue] of boundedDirectS3Clients.entries()) {
    const source = String(sourceValue);
    for (const token of [
      "new S3Client(",
      "NodeHttpHandler",
      "connectionTimeout:",
      "requestTimeout:",
      "socketTimeout:",
      "throwOnRequestTimeout: true",
      "maxAttempts:",
      "maxSockets:"
    ]) {
      if (!source.includes(token)) {
        errors.push(`bounded direct S3 client ${index + 1}: transport contract is incomplete (${token})`);
      }
    }
  }
  return errors;
}

export function sdkRuntimeBindingContractErrors({
  platformSdk,
  osdkGenerator,
  pythonOsdkGenerator
}) {
  const errors = [];
  const sdkSource = String(platformSdk);
  const generatorSource = String(osdkGenerator);
  const pythonSource = String(pythonOsdkGenerator);
  for (const [file, source] of [
    ["packages/sdk/src/index.ts", sdkSource],
    ["packages/osdk-generator/src/python.ts", pythonSource]
  ]) {
    if (/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/u.test(source)) {
      errors.push(`${file}: generated clients must not contain a loopback platform address`);
    }
  }
  for (const token of [
    "baseUrl: string",
    "PlatformClient baseUrl must be an absolute HTTP(S) URL"
  ]) {
    if (!sdkSource.includes(token)) {
      errors.push(`packages/sdk/src/index.ts: explicit SDK runtime binding is incomplete (${token})`);
    }
  }
  if (!generatorSource.includes("constructor(options: PlatformClientOptions)")) {
    errors.push("packages/osdk-generator/src/index.ts: generated TypeScript OSDK clients must require PlatformClientOptions");
  }
  for (const token of [
    "base_url: str,",
    "base_url must be an absolute HTTP(S) URL"
  ]) {
    if (!pythonSource.includes(token)) {
      errors.push(`packages/osdk-generator/src/python.ts: explicit Python OSDK runtime binding is incomplete (${token})`);
    }
  }
  return errors;
}

export function developerConsoleRuntimeBindingContractErrors(developerConsole) {
  const source = String(developerConsole);
  const errors = [];
  if (/https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/auth\/callback/u.test(source)) {
    errors.push("DeveloperConsole.tsx: OAuth drafts must not autofill a fixed loopback callback");
  }
  if (source.includes("autofillForMe") && source.includes("redirectUris: [")) {
    errors.push("DeveloperConsole.tsx: OAuth redirect URIs must come from explicit application configuration");
  }
  return errors;
}

export function workshopMapRuntimeBindingContractErrors(workshopMapRuntime) {
  const source = String(workshopMapRuntime);
  const errors = [];
  if (source.includes("tile.openstreetmap.org")) {
    errors.push("mapRuntime.ts: default maps must not silently call a fixed external tile host");
  }
  for (const token of [
    'basemap === "osm_default"',
    "workshopPlatformManagedMapStyle(runtimeOrigin)",
    'workshopMapAbsoluteBaseUrl(platformApiPath("/api/map"), runtimeOrigin)'
  ]) {
    if (!source.includes(token)) {
      errors.push(`mapRuntime.ts: same-origin governed default-map binding is incomplete (${token})`);
    }
  }
  return errors;
}

export function simulationProcessRuntimeBindingContractErrors({
  simulationWorkerProcess,
  simulationFleetSamplerProcess,
  simulationCapacityProviderProcess
}) {
  const errors = [];
  const sources = [
    ["simulation_worker_process.ts", String(simulationWorkerProcess)],
    ["simulation_worker_fleet_sampler_process.ts", String(simulationFleetSamplerProcess)],
    ["simulation_capacity_provider_process.ts", String(simulationCapacityProviderProcess)]
  ];
  for (const [file, source] of sources) {
    if (source.includes('?? "http://foundry-platform-app:8790"')) {
      errors.push(`${file}: Simulation process must not substitute a fixed Foundry API address`);
    }
  }
  for (const token of [
    "PLATFORM_SIMULATION_WORKER_API_BASE",
    "PLATFORM_SIMULATION_WORKER_POOL_ID",
    "PLATFORM_SIMULATION_WORKER_VERSION"
  ]) {
    if (!String(simulationWorkerProcess).includes(`required(env.${token}`)) {
      errors.push(`simulation_worker_process.ts: explicit worker runtime binding is incomplete (${token})`);
    }
  }
  if (!String(simulationFleetSamplerProcess).includes("PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE")) {
    errors.push("simulation_worker_fleet_sampler_process.ts: explicit API runtime binding is missing");
  }
  if (!String(simulationCapacityProviderProcess).includes("PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE")) {
    errors.push("simulation_capacity_provider_process.ts: explicit Foundry API runtime binding is missing");
  }
  return errors;
}

export function s3RuntimeBindingContractErrors({ s3ConnectorConfig, builtInConnectors }) {
  const errors = [];
  const configSource = String(s3ConnectorConfig);
  const adapterSource = String(builtInConnectors);
  for (const forbidden of [
    "DEFAULT_ENDPOINT",
    "DEFAULT_BUCKET",
    "DEFAULT_PREFIX",
    '"AWS_ACCESS_KEY_ID"',
    '"AWS_SECRET_ACCESS_KEY"'
  ]) {
    if (configSource.includes(forbidden)) {
      errors.push(`s3_connector_config.ts: S3 source infrastructure must not use fallback ${forbidden}`);
    }
  }
  for (const token of [
    "s3SourceConfigState",
    "S3 source endpoint, region, and bucket require explicit connector configuration",
    "S3 source requires explicit connector access key credentials"
  ]) {
    if (!configSource.includes(token)) {
      errors.push(`s3_connector_config.ts: fail-closed S3 configuration is incomplete (${token})`);
    }
  }
  for (const token of [
    "s3SourceConfigState()",
    'summary: "S3-compatible object storage is not configured."',
    "configuredS3Snapshot"
  ]) {
    if (!adapterSource.includes(token)) {
      errors.push(`built_in.ts: unconfigured S3 adapter behavior is incomplete (${token})`);
    }
  }
  return errors;
}

export function dataConnectionRuntimeBindingContractErrors({
  sourceTypeConfiguration,
  windchillConnectorManifest
}) {
  const errors = [];
  const configurationSource = String(sourceTypeConfiguration);
  const windchillSource = String(windchillConnectorManifest);
  if (/requiredField\(\s*"endpoint"[\s\S]{0,240}"https?:\/\//u.test(configurationSource)) {
    errors.push("source_type_configuration.ts: required connector endpoints must not have a fixed network default");
  }
  if (!configurationSource.includes(
    'requiredField("endpoint", "OCEANS-X base URL", "string", "Exact OCEANS-X API origin configured for this source.")'
  )) {
    errors.push("source_type_configuration.ts: OCEANS-X source endpoints must require an explicit source binding");
  }
  if (/https?:\/\/(?:localhost|127\.0\.0\.1|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?/u.test(windchillSource)) {
    errors.push("windchill/manifest.ts: connector setup metadata must not expose a fixed runtime host");
  }
  return errors;
}

export function runtimeInfrastructureBindingContractErrors({
  vectorStoreRuntime,
  subscriptionRuntime
}) {
  const errors = [];
  const vectorSource = String(vectorStoreRuntime);
  const subscriptionSource = String(subscriptionRuntime);
  for (const forbidden of ["127.0.0.1:19530", "127.0.0.1:9091"]) {
    if (vectorSource.includes(forbidden)) {
      errors.push(`platform_vector_store.ts: vector infrastructure must not fall back to ${forbidden}`);
    }
  }
  for (const token of [
    "Milvus vector store is not configured",
    "MILVUS_ADDRESS and MILVUS_HEALTH_URL are required",
    "vectorStoreConfigured"
  ]) {
    if (!vectorSource.includes(token)) {
      errors.push(`platform_vector_store.ts: fail-closed Milvus configuration is incomplete (${token})`);
    }
  }
  for (const forbidden of [
    '"http://127.0.0.1"',
    '"http://localhost"',
    '"http://127.0.0.1:5174"',
    '"http://localhost:5174"'
  ]) {
    if (subscriptionSource.includes(forbidden)) {
      errors.push(`platform_subscription_service.ts: billing redirects must not fall back to ${forbidden}`);
    }
  }
  for (const token of [
    "PLATFORM_PUBLIC_BASE_URL is required before Stripe checkout can be used",
    "PLATFORM_BILLING_RETURN_ORIGINS",
    "return origin === allowedOrigin"
  ]) {
    if (!subscriptionSource.includes(token)) {
      errors.push(`platform_subscription_service.ts: explicit Stripe return-origin policy is incomplete (${token})`);
    }
  }
  return errors;
}

export function runtimeBoundaryHardcodingContractErrors({
  agentPackageConfig,
  agentRuntimeMessages,
  corsRuntime,
  authRoutes,
  externalAuthRuntime
}) {
  const errors = [];
  const agentConfigSource = String(agentPackageConfig);
  const agentRuntimeSource = String(agentRuntimeMessages);
  const corsSource = String(corsRuntime);
  const authRouteSource = String(authRoutes);
  const externalAuthSource = String(externalAuthRuntime);

  for (const forbidden of ["api.deepseek.com", "deepseek-v4-pro"]) {
    if (agentConfigSource.includes(forbidden)) {
      errors.push(`packages/agent/src/config.ts: Agent defaults must not bind ${forbidden}`);
    }
  }
  for (const token of ['name: "unconfigured"', 'model: ""', 'apiBase: ""']) {
    if (!agentConfigSource.includes(token)) {
      errors.push(`packages/agent/src/config.ts: unbound Agent defaults are incomplete (${token})`);
    }
  }
  if (agentRuntimeSource.includes('apiBase: "http://localhost"')) {
    errors.push("platform_agent_runtime_messages.ts: injected chat configuration must not fabricate a localhost provider");
  }
  if (!agentRuntimeSource.includes('apiBase: ""')) {
    errors.push("platform_agent_runtime_messages.ts: injected chat configuration must remain infrastructure-unbound");
  }
  if (corsSource.includes("DEFAULT_CORS_ALLOW_ORIGINS") || /https?:\/\/(?:localhost|127\.0\.0\.1)/u.test(corsSource)) {
    errors.push("cors.ts: credentialed CORS must not contain a built-in local-origin allow list");
  }
  if (!corsSource.includes('platformCorsAllowOrigins() ?? ""')) {
    errors.push("cors.ts: missing CORS configuration must fail closed");
  }
  if (authRouteSource.includes('?? "127.0.0.1:8790"')) {
    errors.push("auth.ts: external authentication must not fabricate a request host");
  }
  if (!authRouteSource.includes("request host is required for external authentication")) {
    errors.push("auth.ts: missing external-authentication Host handling is not fail closed");
  }
  if (externalAuthSource.includes('return "http://127.0.0.1:8790"')) {
    errors.push("platform_auth_service_external_login.ts: invalid origins must not fall back to loopback");
  }
  if (!externalAuthSource.includes("external authentication origin must be an absolute HTTP(S) origin")) {
    errors.push("platform_auth_service_external_login.ts: invalid origin handling is not fail closed");
  }
  return errors;
}

export function routeTenantBindingContractErrors({ routeAuth, tenantBoundRoutes }) {
  const errors = [];
  const routeAuthSource = String(routeAuth);
  for (const token of [
    "export function routeSessionTenantScope",
    "authenticated tenant context is required",
    "if (!organizationId || !spaceId)"
  ]) {
    if (!routeAuthSource.includes(token)) {
      errors.push(`route_auth.ts: fail-closed authenticated tenant resolution is incomplete (${token})`);
    }
  }
  for (const entry of tenantBoundRoutes ?? []) {
    const file = String(entry?.file ?? "authenticated route");
    const source = String(entry?.source ?? "");
    if (
      source.includes("DEFAULT_PLATFORM_ORGANIZATION_ID")
      || source.includes("DEFAULT_PLATFORM_SPACE_ID")
      || source.includes("session.session?.organizationId")
      || source.includes("session.session?.spaceId")
      || source.includes("identity.session?.organizationId")
      || source.includes("identity.session?.spaceId")
      || source.includes("platformTenantScope(")
    ) {
      errors.push(`${file}: authenticated routes must use the fail-closed routeSessionTenantScope helper`);
    }
  }
  return errors;
}

export function governedWriteTenantBindingContractErrors({ governedWriteProposalService, governedWriteTenantBindingSources = [] }) {
  const errors = [];
  const source = [governedWriteProposalService, ...governedWriteTenantBindingSources].map(String).join("\n");
  for (const token of [
    "function requiredActionWriteTenantScope",
    "governed write tenant context is required",
    "if (!organizationId || !spaceId)",
    "organizationId: tenantScope.organizationId",
    "spaceId: tenantScope.spaceId",
    "const tenantFilters = requiredActionWriteTenantScope(filters)",
    "const tenant = requiredActionWriteTenantScope(scope)"
  ]) {
    if (!source.includes(token)) {
      errors.push(`write_proposal_service.ts: governed-write tenant binding is not fail closed (${token})`);
    }
  }
  if (
    source.includes("platformTenantScope(")
    || source.includes('scope?.organizationId ?? "default"')
    || source.includes('scope?.spaceId ?? "default"')
  ) {
    errors.push("write_proposal_service.ts: governed writes must not collapse missing tenant context into a shared default");
  }
  return errors;
}

export function supportTenantBindingContractErrors({ runtimeEnvironment, supportRoutes }) {
  const errors = [];
  const runtimeSource = String(runtimeEnvironment);
  const routeSource = String(supportRoutes);
  for (const token of [
    "PLATFORM_SUPPORT_ORGANIZATION_ID",
    "PLATFORM_SUPPORT_SPACE_ID",
    "platformSupportTenantScope",
    "return organizationId && spaceId ? { organizationId, spaceId } : undefined"
  ]) {
    if (!runtimeSource.includes(token)) {
      errors.push(`runtime_env.ts: public support tenant binding is incomplete (${token})`);
    }
  }
  for (const token of [
    "routeSessionTenantScope(session)",
    "platformSupportTenantScope()",
    "public administrator contact tenant is not configured"
  ]) {
    if (!routeSource.includes(token)) {
      errors.push(`support.ts: administrator contact tenant binding is not fail closed (${token})`);
    }
  }
  if (routeSource.includes("platformTenantScope(")) {
    errors.push("support.ts: administrator contact requests must not fall back to the shared platform tenant");
  }
  return errors;
}

export function agentTenantBindingContractErrors({
  agentTenantScopeHelper,
  agentTenantBoundModules,
  agentContextCompaction,
  agentRuntime,
  agentRunExecution,
  agentSessionCleanupScheduler,
  platformAgents
}) {
  const errors = [];
  const helperSource = String(agentTenantScopeHelper);
  for (const token of [
    "export function requireAgentTenantScope",
    "agent tenant context is required",
    "if (!organizationId || !spaceId)"
  ]) {
    if (!helperSource.includes(token)) {
      errors.push(`platform_agent_tenant_scope.ts: fail-closed Agent tenant resolution is incomplete (${token})`);
    }
  }

  for (const entry of agentTenantBoundModules ?? []) {
    const file = String(entry?.file ?? "Agent module");
    const source = String(entry?.source ?? "");
    if (/import\s*\{[^}]*\bplatformTenantScope\b[^}]*\}\s*from\s*["']\.\.\/tenancy\/platform_tenant_scope\.js["']/su.test(source)) {
      errors.push(`${file}: Agent persistence and runtime paths must not import the defaulting platformTenantScope helper`);
    }
    if (source.includes("platformTenantScope(") && !source.includes("./platform_agent_tenant_scope.js")) {
      errors.push(`${file}: Agent tenant resolution must use the fail-closed Agent helper`);
    }
  }

  const compactionSource = String(agentContextCompaction);
  for (const token of [
    "extends PlatformTenantScope",
    "tenant: PlatformTenantScope",
    "persistence.loadAgentContextCompaction(namespace, jobId, tenant)"
  ]) {
    if (!compactionSource.includes(token)) {
      errors.push(`platform_agent_context_compaction.ts: tenant-bound compaction storage is incomplete (${token})`);
    }
  }

  const runtimeSource = String(agentRuntime);
  for (const token of [
    "const tenant = requireAgentTenantScope(request)",
    "agent provider usage namespace is required",
    "...tenant,"
  ]) {
    if (!runtimeSource.includes(token)) {
      errors.push(`platform_agent_runtime.ts: provider usage tenant binding is incomplete (${token})`);
    }
  }
  if (
    runtimeSource.includes('storage.namespace ?? "default"')
    || runtimeSource.includes('organizationId: storage.namespace')
  ) {
    errors.push("platform_agent_runtime.ts: provider usage must not fabricate tenant or namespace defaults");
  }

  const runExecutionSource = String(agentRunExecution);
  if (!runExecutionSource.includes("...platformTenantScope(request as PlatformTenantScope)")) {
    errors.push("platform_agent_run_execution.ts: published function runs must forward the verified tenant into runtime");
  }

  const schedulerSource = String(agentSessionCleanupScheduler);
  const serviceSource = String(platformAgents);
  if (
    schedulerSource.includes("DEFAULT_AGENT_SESSION_CLEANUP_ACTOR")
    || serviceSource.includes('stringValue(request.actor, "agent-session-cleanup")')
  ) {
    errors.push("Agent session cleanup must receive an explicit audited actor from its caller");
  }
  for (const token of [
    "requireVerifiedAgentActor(request.actor, \"session cleanup\")",
    "storage: {",
    "namespace"
  ]) {
    if (!serviceSource.includes(token)) {
      errors.push(`platform_agents.ts: Agent runtime boundary is incomplete (${token})`);
    }
  }
  return errors;
}

export function controlPlaneTenantBindingContractErrors({
  aipControlRuntime,
  controlPanelRuntime,
  aipTenantConsumers
}) {
  const errors = [];
  const aipSource = String(aipControlRuntime);
  for (const token of [
    "function requireAipTenantScope",
    "requires explicit organizationId and spaceId",
    "tenant: PlatformTenantScope;",
    "recordId: aipControlNamespace(storage)"
  ]) {
    if (!aipSource.includes(token)) {
      errors.push(`aip_control.ts: fail-closed tenant binding is incomplete (${token})`);
    }
  }
  for (const unsafe of [
    "platformTenantScope(",
    'recordId: storage.namespace ?? "default"',
    "tenant: PlatformTenantScope = {}"
  ]) {
    if (aipSource.includes(unsafe)) {
      errors.push(`aip_control.ts: tenant-sensitive AIP operations must not use a default (${unsafe})`);
    }
  }

  const controlPanelSource = String(controlPanelRuntime);
  for (const token of [
    "function requireControlPanelTenantScope",
    "function requireBoundControlPanelTenant",
    "requires a tenant-bound service",
    "requires explicit organizationId and spaceId"
  ]) {
    if (!controlPanelSource.includes(token)) {
      errors.push(`control_panel.ts: fail-closed tenant binding is incomplete (${token})`);
    }
  }
  for (const unsafe of [
    "platformTenantScope(",
    "tenant: PlatformTenantScope = {}"
  ]) {
    if (controlPanelSource.includes(unsafe)) {
      errors.push(`control_panel.ts: tenant-sensitive operations must not use a default (${unsafe})`);
    }
  }

  for (const entry of aipTenantConsumers ?? []) {
    const file = String(entry?.file ?? "AIP consumer");
    const source = String(entry?.source ?? "");
    if (
      /createAip(?:Llm|Embedding|Speech)ProviderConfig\s*\(/u.test(source)
      && !source.includes("tenant:")
    ) {
      errors.push(`${file}: governed AIP provider resolution must forward an explicit tenant`);
    }
  }
  return errors;
}

export function checkComposeSimulationFleetSampler(file, compose, errors) {
  const source = String(compose);
  for (const token of [
    "simulation-worker-fleet-sampler:",
    'profiles: ["simulation-ops"]',
    "simulation_worker_fleet_sampler_process.js",
    "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY:",
    'PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: ""',
    "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE:",
    "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE_HOST",
    "/run/secrets/simulation-fleet-sampler-api-key",
    "PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE:",
    "PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS:",
    "PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT:",
    "PLATFORM_SIMULATION_FLEET_SAMPLER_MAX_BACKOFF_MS:",
    "PLATFORM_SIMULATION_FLEET_METRICS_ALLOWED_ORIGINS:",
    "http://127.0.0.1:8791/readyz",
    "restart: unless-stopped"
  ]) {
    if (!source.includes(token)) errors.push(`${file}: Simulation Fleet sampler deployment is incomplete (${token})`);
  }
  const samplerStart = source.indexOf("  simulation-worker-fleet-sampler:");
  const samplerTail = samplerStart >= 0 ? source.slice(samplerStart) : "";
  const nextService = samplerTail.slice("  simulation-worker-fleet-sampler:".length).search(/\n\s{2}[a-zA-Z0-9_-]+:/u);
  const sampler = nextService >= 0
    ? samplerTail.slice(0, "  simulation-worker-fleet-sampler:".length + nextService)
    : samplerTail;
  if (/PLATFORM_AUTH_(?:ADMIN|DEV_ADMIN)_(?:USERNAME|PASSWORD)/u.test(sampler)) {
    errors.push(`${file}: Simulation Fleet sampler must use its dedicated service-account API key, not administrator credentials`);
  }
  if (/\b(?:FOUNDRY_DATABASE_URL|DATABASE_URL)\s*:/u.test(sampler)) {
    errors.push(`${file}: Simulation Fleet sampler must coordinate through the governed API, not a Foundry database connection`);
  }
  if (/\benv_file\s*:/u.test(sampler)) {
    errors.push(`${file}: Simulation Fleet sampler must not inherit the application secret environment`);
  }
  if (/\bcontainer_name\s*:/u.test(sampler)) {
    errors.push(`${file}: Simulation Fleet sampler must remain horizontally scalable and must not set container_name`);
  }
}

export function checkComposeSimulationWorker(file, compose, errors) {
  const source = String(compose);
  for (const token of [
    "simulation-worker:",
    'profiles: ["simulation-workers"]',
    "simulation_worker_maritime_process.js",
    "PLATFORM_SIMULATION_WORKER_API_KEY:",
    'PLATFORM_SIMULATION_WORKER_API_KEY: ""',
    "PLATFORM_SIMULATION_WORKER_API_KEY_FILE:",
    "PLATFORM_SIMULATION_WORKER_API_KEY_FILE_HOST",
    "/run/secrets/simulation-worker-api-key",
    "PLATFORM_SIMULATION_WORKER_API_BASE:",
    "PLATFORM_SIMULATION_WORKER_POOL_ID:",
    "PLATFORM_SIMULATION_WORKER_VERSION:",
    "PLATFORM_SIMULATION_WORKER_PROJECT_ID:",
    "PLATFORM_SIMULATION_WORKER_MAX_BACKOFF_MS:",
    "http://127.0.0.1:8792/readyz",
    "restart: unless-stopped"
  ]) {
    if (!source.includes(token)) errors.push(`${file}: standalone Simulation Worker deployment is incomplete (${token})`);
  }
  const start = source.indexOf("  simulation-worker:");
  const tail = start >= 0 ? source.slice(start) : "";
  const nextService = tail.slice("  simulation-worker:".length).search(/\n\s{2}[a-zA-Z0-9_-]+:/u);
  const worker = nextService >= 0 ? tail.slice(0, "  simulation-worker:".length + nextService) : tail;
  if (/PLATFORM_AUTH_(?:ADMIN|DEV_ADMIN)_(?:USERNAME|PASSWORD)/u.test(worker)) {
    errors.push(`${file}: standalone Simulation Worker must use its dedicated service-account API key`);
  }
  if (/\b(?:FOUNDRY_DATABASE_URL|DATABASE_URL)\s*:/u.test(worker)) {
    errors.push(`${file}: standalone Simulation Worker must communicate through the governed API, not a database connection`);
  }
  if (/\benv_file\s*:/u.test(worker)) {
    errors.push(`${file}: standalone Simulation Worker must not inherit the application secret environment`);
  }
  if (/\bcontainer_name\s*:/u.test(worker)) {
    errors.push(`${file}: standalone Simulation Worker must remain horizontally scalable and must not set container_name`);
  }
  if (/PLATFORM_SIMULATION_WORKER_POOL_ID:\s*\$\{[^}]+:-maritime-port-call-resilience\}/u.test(worker)) {
    errors.push(`${file}: standalone Simulation Worker pool binding must not default to a business-specific pool`);
  }
}

export function checkComposeCloudMapRuntime(file, compose, errors) {
  const source = String(compose);
  for (const token of [
    "foundry-platform-map-preflight:",
    "platform_map_runtime_preflight.js",
    "foundry-platform-map-preflight:\n        condition: service_completed_successfully",
    "PLATFORM_MARTIN_BASE_URL: ${PLATFORM_MARTIN_BASE_URL:?",
    'restart: "no"'
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: cloud map runtime binding is incomplete (${token})`);
    }
  }
  const martinBindings = source.match(/PLATFORM_MARTIN_BASE_URL:\s*\$\{PLATFORM_MARTIN_BASE_URL:\?/gu) ?? [];
  if (martinBindings.length !== 2) {
    errors.push(`${file}: cloud map runtime URL must be required independently by preflight and application`);
  }
  if (/PLATFORM_MARTIN_BASE_URL:\s*\$\{PLATFORM_MARTIN_BASE_URL:-/u.test(source)) {
    errors.push(`${file}: cloud map runtime URL must fail closed without a deployment binding`);
  }
}

export function aliyunAuthTransportContractErrors({ compose, envExample, verifier }) {
  const errors = [];
  const composeSource = String(compose);
  if (!composeSource.includes("PLATFORM_AUTH_COOKIE_SECURE: ${PLATFORM_AUTH_COOKIE_SECURE:?")) {
    errors.push("deployment/aliyun/foundry-platform-compose.ecs.yml: authentication cookie transport must be an explicit required deployment binding");
  }
  if (/PLATFORM_AUTH_COOKIE_SECURE:\s*\$\{PLATFORM_AUTH_COOKIE_SECURE:-/u.test(composeSource)) {
    errors.push("deployment/aliyun/foundry-platform-compose.ecs.yml: authentication cookie transport must not use a silent default");
  }

  const exampleMatches = String(envExample).match(/^PLATFORM_AUTH_COOKIE_SECURE=false$/gmu) ?? [];
  if (exampleMatches.length !== 1) {
    errors.push("compose.env.example: PLATFORM_AUTH_COOKIE_SECURE=false must be documented exactly once for the current HTTP deployment");
  }

  for (const token of [
    "http://*) expected_secure=false",
    "https://*) expected_secure=true",
    "PLATFORM_AUTH_COOKIE_SECURE must occur exactly once",
    '"${origin%/}/api/v1/auth/status"',
    '"${origin%/}/api/ready"',
    '"secure"',
    "curl -fsS --connect-timeout 10 --max-time 20"
  ]) {
    if (!String(verifier).includes(token)) {
      errors.push(`deployment/verify_aliyun_auth_transport.sh: authentication transport verification is incomplete (${token})`);
    }
  }

  return errors;
}

export function checkLocalComposeLoopbackBindings(file, compose, errors) {
  for (const [index, line] of String(compose).split(/\r?\n/u).entries()) {
    if (!/^\s*-\s*["']?\$\{[A-Z0-9_]*HOST_PORT(?:[^}]*)\}:/u.test(line)) continue;
    if (!line.includes("${PLATFORM_BIND_HOST:-127.0.0.1}:")) {
      errors.push(`${file}:${index + 1}: published local service ports must default to PLATFORM_BIND_HOST=127.0.0.1`);
    }
  }
}

export function checkComposeMutableImageTags(file, compose, errors) {
  for (const [index, line] of String(compose).split(/\r?\n/u).entries()) {
    const match = line.match(/^\s*image:\s*([^#\s]+)/u);
    if (!match) continue;
    const reference = match[1];
    if (/^foundry-platform-(?:app|model-runtime):local$/u.test(reference)) continue;
    if (/^\$\{PLATFORM_(?:IMAGE|MODEL_RUNTIME_IMAGE|CAD_CONNECTOR_IMAGE):/u.test(reference)) continue;
    if (!/@sha256:[0-9a-f]{64}(?:\}|$)/u.test(reference)) {
      errors.push(`${file}:${index + 1}: third-party container image defaults must use an immutable sha256 digest`);
    }
  }
}

export function checkLocalComposeServiceCredentials(file, compose, errors) {
  const source = String(compose);
  for (const token of [
    'command: ["redis-server", "/run/secrets/platform_redis_config"]',
    "platform_redis_config",
    "platform_redis_password",
    "cat /run/secrets/platform_redis_password",
    "POSTGRES_PASSWORD_FILE: /run/secrets/platform_map_postgres_password",
    "platform_martin_database_url",
    "platform_martin_object_database_url"
  ]) {
    if (!source.includes(token)) errors.push(`${file}: local data services must require generated Redis and map database credentials (${token})`);
  }
  if (/foundry_gotham_gis_change_me|redis:\/\/redis:6379|^\s{6}(?:REDIS_PASSWORD|REDISCLI_AUTH|POSTGRES_PASSWORD|MARTIN_DATABASE_URL):\s*\$\{/mu.test(source)) {
    errors.push(`${file}: local data services must not retain unauthenticated or public default credentials`);
  }
}

function composeServiceBlock(compose, serviceName) {
  const source = String(compose);
  const marker = `  ${serviceName}:`;
  const start = source.indexOf(marker);
  if (start < 0) return "";
  const tail = source.slice(start);
  const next = tail.slice(marker.length).search(/\n\s{2}[a-zA-Z0-9_-]+:/u);
  return next >= 0 ? tail.slice(0, marker.length + next) : tail;
}

export function localComposeApplicationSecretContractErrors(file, compose) {
  const errors = [];
  const source = String(compose);
  const app = composeServiceBlock(source, "foundry-platform-app");
  for (const token of [
    "--env-file=/run/secrets/platform_app_env",
    "--env-file=/run/secrets/platform_app_runtime_env",
    "platform_app_env",
    "platform_app_runtime_env",
    "file: ./.env.docker",
    "file: ./.platform/docker-secrets/platform_app_runtime.env"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: local application secret-env contract is incomplete (${token})`);
    }
  }
  if (/\benv_file\s*:/u.test(app)
    || /^\s{6}(?:FOUNDRY_DATABASE_URL|DATABASE_URL|PLATFORM_REDIS_URL|PLATFORM_NOTEPAD_COLLABORATION_SECRET|DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON):/mu.test(app)) {
    errors.push(`${file}: local application secrets must load from required read-only env files, not Docker Config.Env`);
  }
  return errors;
}

export function checkComposeMigrationSecrets(file, compose, errors) {
  const source = String(compose);
  const migration = composeServiceBlock(source, "foundry-platform-db-migrate");
  const secretSourceDirectory = String(file).startsWith("deployment/")
    ? "./.secrets/platform"
    : "./.platform/docker-secrets";
  for (const token of [
    "PLATFORM_POSTGRES_HOST: postgres",
    "PLATFORM_POSTGRES_PASSWORD_FILE: /run/secrets/platform_postgres_password",
    "PLATFORM_POSTGRES_APP_PASSWORD_FILE: /run/secrets/platform_postgres_app_password",
    `${secretSourceDirectory}/platform_postgres_password`,
    `${secretSourceDirectory}/platform_postgres_app_password`
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: database migration file-secret contract is incomplete (${token})`);
    }
  }
  if (/\benv_file\s*:/u.test(migration)
      || /^\s{6}(?:FOUNDRY_MIGRATION_DATABASE_URL|FOUNDRY_DATABASE_URL|DATABASE_URL|PLATFORM_POSTGRES_PASSWORD|PLATFORM_POSTGRES_APP_PASSWORD):/mu.test(migration)) {
    errors.push(`${file}: database migration credentials must not persist in Docker Config.Env`);
  }
}

export function migrationSecretResolverContractErrors({ resolver, migrator, dockerfile }) {
  const errors = [];
  for (const token of [
    "lstat",
    "isSymbolicLink()",
    "MAX_SECRET_BYTES",
    "FOUNDRY_MIGRATION_DATABASE_URL_FILE",
    "PLATFORM_POSTGRES_PASSWORD_FILE",
    "PLATFORM_POSTGRES_APP_PASSWORD_FILE",
    "mutually exclusive",
    "encodeURIComponent"
  ]) {
    if (!String(resolver).includes(token)) {
      errors.push(`tools/database/foundry_platform_db_secret_config.mjs: migration secret resolver is incomplete (${token})`);
    }
  }
  for (const token of [
    'from "./foundry_platform_db_secret_config.mjs"',
    "resolveMigrationDatabaseConfig(process.env)",
    "runtimePassword"
  ]) {
    if (!String(migrator).includes(token)) {
      errors.push(`tools/database/apply_foundry_platform_db_schema.mjs: migration file-secret integration is incomplete (${token})`);
    }
  }
  if (!String(dockerfile).includes("COPY tools/database/foundry_platform_db_secret_config.mjs ./tools/database/foundry_platform_db_secret_config.mjs")) {
    errors.push("Dockerfile: runtime image must include the migration secret resolver");
  }
  return errors;
}

export function dependencySecurityOverrideErrors({ packageJson, lockJson }) {
  const errors = [];
  const minimumSecureVersion = [3, 4, 13];
  const isSecureDompurifyVersion = (value) => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(String(value ?? ""));
    if (!match) return false;
    const version = match.slice(1).map(Number);
    return version.some((part, index) => part > minimumSecureVersion[index] && version.slice(0, index).every((prior, priorIndex) => prior === minimumSecureVersion[priorIndex]))
      || version.every((part, index) => part === minimumSecureVersion[index]);
  };
  if (!isSecureDompurifyVersion(packageJson?.overrides?.dompurify)) {
    errors.push("package.json: DOMPurify override must be an exact secure version at or above 3.4.13 while Monaco remains on the current release");
  }
  if (!isSecureDompurifyVersion(lockJson?.packages?.["node_modules/dompurify"]?.version)) {
    errors.push("package-lock.json: DOMPurify must resolve to a secure version at or above 3.4.13");
  }
  return errors;
}

export function checkMartinPublicationBoundary(file, compose, martinConfig, errors) {
  const source = String(compose);
  const config = String(martinConfig);
  for (const token of [
    "--config",
    "/config/martin-config.yaml",
    'export MARTIN_DATABASE_URL="$$(cat /run/secrets/platform_martin_database_url)"',
    'export MARTIN_OBJECT_DATABASE_URL="$$(cat /run/secrets/platform_martin_object_database_url)"',
    "platform_martin_database_url",
    "platform_martin_object_database_url",
    "./deployment/map-tiles/martin-config.yaml:/config/martin-config.yaml:ro"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Martin must load the governed read-only source configuration (${token})`);
    }
  }
  for (const token of [
    "connection_string: ${MARTIN_DATABASE_URL}",
    "connection_string: ${MARTIN_OBJECT_DATABASE_URL}",
    "auto_bounds: skip",
    "tables: false",
    "functions:",
    'source_id_format: "{function}"',
    "platform_object_set_points:",
    "schema: public",
    "function: platform_object_set_points",
    "on_invalid: abort"
  ]) {
    if (!config.includes(token)) {
      errors.push(`deployment/map-tiles/martin-config.yaml: governed function-only publication is incomplete (${token})`);
    }
  }
}

export function checkComposeObjectStorageCredentials(file, compose, errors) {
  const source = String(compose);
  const fileSecretMode = source.includes("MINIO_ROOT_USER_FILE:");
  const secretSourceDirectory = String(file).startsWith("deployment/")
    ? "./.secrets/platform"
    : "./.platform/docker-secrets";
  const requiredTokens = fileSecretMode
    ? [
        "MINIO_ROOT_USER_FILE: /run/secrets/milvus_minio_access_key",
        "MINIO_ROOT_PASSWORD_FILE: /run/secrets/milvus_minio_secret_key",
        'export MINIO_ACCESS_KEY_ID="$$(cat /run/secrets/milvus_minio_access_key)"',
        'export MINIO_SECRET_ACCESS_KEY="$$(cat /run/secrets/milvus_minio_secret_key)"',
        `file: ${secretSourceDirectory}/milvus_minio_access_key`,
        `file: ${secretSourceDirectory}/milvus_minio_secret_key`
      ]
    : [
        "MINIO_ROOT_USER: ${MILVUS_MINIO_ACCESS_KEY:?",
        "MINIO_ROOT_PASSWORD: ${MILVUS_MINIO_SECRET_KEY:?",
        "MINIO_ACCESS_KEY_ID: ${MILVUS_MINIO_ACCESS_KEY:?",
        "MINIO_SECRET_ACCESS_KEY: ${MILVUS_MINIO_SECRET_KEY:?"
      ];
  for (const token of requiredTokens) {
    if (!source.includes(token)) {
      errors.push(`${file}: Milvus object storage credentials must be required and shared with MinIO (${token})`);
    }
  }
  if (/minioadmin|MILVUS_MINIO_(?:ACCESS_KEY|SECRET_KEY):-/u.test(source)
    || (fileSecretMode && /^\s{6}(?:MINIO_ROOT_USER|MINIO_ROOT_PASSWORD|MINIO_ACCESS_KEY_ID|MINIO_SECRET_ACCESS_KEY):\s*\$\{/mu.test(source))) {
    errors.push(`${file}: Milvus object storage credentials must not fall back to public defaults`);
  }
}

export function cloudComposeSecretContractErrors(file, compose) {
  const errors = [];
  const source = String(compose);
  for (const token of [
    "POSTGRES_PASSWORD_FILE: /run/secrets/platform_postgres_password",
    "MINIO_ROOT_USER_FILE: /run/secrets/milvus_minio_access_key",
    "MINIO_ROOT_PASSWORD_FILE: /run/secrets/milvus_minio_secret_key",
    'export MINIO_ACCESS_KEY_ID="$$(cat /run/secrets/milvus_minio_access_key)"',
    'export MINIO_SECRET_ACCESS_KEY="$$(cat /run/secrets/milvus_minio_secret_key)"',
    "file: ./.secrets/platform/platform_postgres_password",
    "file: ./.secrets/platform/milvus_minio_access_key",
    "file: ./.secrets/platform/milvus_minio_secret_key"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: cloud infrastructure credential file-secret contract is incomplete (${token})`);
    }
  }
  if (/^\s{6}(?:POSTGRES_PASSWORD|MINIO_ROOT_USER|MINIO_ROOT_PASSWORD|MINIO_ACCESS_KEY_ID|MINIO_SECRET_ACCESS_KEY):\s*\$\{/mu.test(source)) {
    errors.push(`${file}: cloud infrastructure credentials must not persist in container environment variables`);
  }
  const appStart = source.indexOf("  foundry-platform-app:");
  const appTail = appStart >= 0 ? source.slice(appStart) : "";
  const nextService = appTail.slice("  foundry-platform-app:".length).search(/\n\s{2}[a-zA-Z0-9_-]+:/u);
  const app = nextService >= 0
    ? appTail.slice(0, "  foundry-platform-app:".length + nextService)
    : appTail;
  for (const token of [
    "--env-file=/run/secrets/platform_app_env",
    "--env-file=/run/secrets/platform_admin_env",
    "platform_app_env",
    "platform_admin_env",
    "file: ./.env.docker",
    "file: ./.env.admin"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: cloud application secret-env file contract is incomplete (${token})`);
    }
  }
  if (/\benv_file\s*:/u.test(app)
    || /^\s{6}(?:FOUNDRY_DATABASE_URL|DATABASE_URL|PLATFORM_NOTEPAD_COLLABORATION_SECRET):/mu.test(app)) {
    errors.push(`${file}: cloud application secrets must load from required read-only env files, not Docker Config.Env`);
  }
  return errors;
}

export function cloudSecretStagerContractErrors(stager) {
  const errors = [];
  const source = String(stager);
  for (const token of [
    "set -eu",
    "umask 077",
    "Refusing to stage cloud Compose secrets at a filesystem root",
    "must not be a symbolic link",
    "PLATFORM_POSTGRES_PASSWORD",
    "PLATFORM_POSTGRES_APP_PASSWORD",
    "PLATFORM_MAP_POSTGRES_PASSWORD",
    "MILVUS_MINIO_ACCESS_KEY",
    "MILVUS_MINIO_SECRET_KEY",
    "platform_martin_database_url",
    "platform_martin_object_database_url",
    'chmod 700 "$secret_dir"',
    'chmod 600 "$secret_dir/$name"',
    "must occur exactly once with a non-empty single-line value",
    'stat -c %u "$secret_dir/$name"',
    'stat -c %a "$secret_dir/$name"'
  ]) {
    if (!source.includes(token)) {
      errors.push(`deployment/stage_cloud_compose_secrets.sh: fail-closed staging contract is incomplete (${token})`);
    }
  }
  return errors;
}

export function aliyunReleaseContractErrors(release) {
  const errors = [];
  const source = String(release);
  for (const token of [
    "code-only|restore-local|rebuild-empty",
    "REBUILD_EMPTY_DATABASE",
    "DISCARD_ROLLBACK",
    'flock -n 9',
    "expected_master_key_sha256",
    "database_dump_sha256",
    "expected_projects",
    "expected_resources",
    "pg_restore --list",
    "--pull never",
    "MARTIN_OBJECT_DATABASE_URL",
    "foundry-platform-map-preflight",
    "getRandomValues",
    '"bootstrapRequired"',
    '"X-Requested-With": "XMLHttpRequest"',
    "tools/deployment/seed_platform_admin.mjs",
    "tools/database/check_foundry_platform_db_schema.mjs",
    "cleanup_sensitive_files"
  ]) {
    if (!source.includes(token)) {
      errors.push(`deployment/aliyun/release_on_ecs.sh: guarded release contract is incomplete (${token})`);
    }
  }
  return errors;
}

export function cloudSecretRunbookContractErrors(file, runbook) {
  const errors = [];
  const source = String(runbook);
  for (const token of [
    "deployment\\stage_cloud_compose_secrets.sh",
    "chmod 700 stage_cloud_compose_secrets.sh",
    "./stage_cloud_compose_secrets.sh compose.env .secrets/platform",
    'test "$(stat -c %a .secrets/platform)" = 700',
    "chmod 600 compose.env .env.docker .env.admin",
    "--env-file",
    "Docker `Config.Env`",
    "PLATFORM_POSTGRES_PASSWORD",
    "PLATFORM_POSTGRES_APP_PASSWORD",
    "MILVUS_MINIO_ACCESS_KEY",
    "MILVUS_MINIO_SECRET_KEY"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: cloud file-secret deployment procedure is incomplete (${token})`);
    }
  }
  return errors;
}

export function checkComposeResourceIsolation(file, compose, errors) {
  const source = String(compose);
  const longRunningServices = [
    "postgres",
    "redis",
    "map-postgis",
    "martin",
    "foundry-platform-map-preflight",
    "foundry-platform-app",
    "simulation-worker-fleet-sampler",
    "simulation-worker",
    "model-runtime",
    "milvus-etcd",
    "milvus-minio",
    "milvus-standalone"
  ];
  for (const serviceName of longRunningServices) {
    const marker = `  ${serviceName}:`;
    const start = source.indexOf(marker);
    if (start < 0) continue;
    const tail = source.slice(start);
    const nextService = tail.slice(marker.length).search(/\n\s{2}[a-zA-Z0-9_-]+:/u);
    const service = nextService >= 0
      ? tail.slice(0, marker.length + nextService)
      : tail;
    for (const [setting, pattern] of [
      ["mem_limit", /^\s{4}mem_limit:\s*\$\{PLATFORM_[A-Z0-9_]+_MEMORY_LIMIT:-[1-9][0-9]*(?:m|g)\}\s*$/mu],
      ["memswap_limit", /^\s{4}memswap_limit:\s*\$\{PLATFORM_[A-Z0-9_]+_MEMORY_LIMIT:-[1-9][0-9]*(?:m|g)\}\s*$/mu],
      ["cpus", /^\s{4}cpus:\s*\$\{PLATFORM_[A-Z0-9_]+_CPU_LIMIT:-[1-9][0-9]*(?:\.[0-9]+)?\}\s*$/mu],
      ["pids_limit", /^\s{4}pids_limit:\s*\$\{PLATFORM_[A-Z0-9_]+_PIDS_LIMIT:-[1-9][0-9]*\}\s*$/mu]
    ]) {
      if (!pattern.test(service)) {
        errors.push(`${file}: long-running service ${serviceName} must define a positive configurable ${setting}`);
      }
    }
    const memoryLimit = service.match(/^\s{4}mem_limit:\s*(\$\{PLATFORM_[A-Z0-9_]+_MEMORY_LIMIT:-[1-9][0-9]*(?:m|g)\})\s*$/mu)?.[1];
    const memorySwapLimit = service.match(/^\s{4}memswap_limit:\s*(\$\{PLATFORM_[A-Z0-9_]+_MEMORY_LIMIT:-[1-9][0-9]*(?:m|g)\})\s*$/mu)?.[1];
    if (memoryLimit && memorySwapLimit && memoryLimit !== memorySwapLimit) {
      errors.push(`${file}: long-running service ${serviceName} must bind memswap_limit to the same value as mem_limit`);
    }
  }
}

export function checkComposeLoggingIsolation(file, compose, errors) {
  const source = String(compose);
  for (const [setting, pattern] of [
    ["local driver", /^x-platform-logging:\s*&platform-logging\s*$[\s\S]*?^\s{2}driver:\s*local\s*$/mu],
    ["bounded max-size", /^\s{4}max-size:\s*["']\$\{PLATFORM_CONTAINER_LOG_MAX_SIZE:-[1-9][0-9]*(?:k|m|g)\}["']\s*$/mu],
    ["bounded max-file", /^\s{4}max-file:\s*["']\$\{PLATFORM_CONTAINER_LOG_MAX_FILES:-[1-9][0-9]*\}["']\s*$/mu]
  ]) {
    if (!pattern.test(source)) {
      errors.push(`${file}: shared container logging guardrail must define ${setting}`);
    }
  }
  for (const serviceName of [
    "postgres",
    "foundry-platform-db-migrate",
    "redis",
    "map-postgis",
    "martin",
    "foundry-platform-map-preflight",
    "foundry-platform-app",
    "simulation-worker-fleet-sampler",
    "simulation-worker",
    "model-runtime",
    "milvus-etcd-permissions",
    "milvus-etcd",
    "milvus-minio-permissions",
    "milvus-minio",
    "milvus-standalone"
  ]) {
    const marker = `  ${serviceName}:`;
    const start = source.indexOf(marker);
    if (start < 0) continue;
    const tail = source.slice(start);
    const nextService = tail.slice(marker.length).search(/\n\s{2}[a-zA-Z0-9_-]+:/u);
    const service = nextService >= 0 ? tail.slice(0, marker.length + nextService) : tail;
    if (!/^\s{4}logging:\s*\*platform-logging\s*$/mu.test(service)) {
      errors.push(`${file}: service ${serviceName} must use the shared bounded logging guardrail`);
    }
  }
}

export function checkComposeReadinessContracts(file, compose, errors) {
  const source = String(compose);
  const serviceBlock = (serviceName) => {
    const marker = `  ${serviceName}:`;
    const lineStart = source.indexOf(`\n${marker}`);
    const start = lineStart >= 0 ? lineStart + 1 : (source.startsWith(marker) ? 0 : -1);
    if (start < 0) return "";
    const tail = source.slice(start);
    const nextService = tail.slice(marker.length).search(/\n(?= {2}[a-zA-Z0-9_-]+:)/u);
    return nextService >= 0 ? tail.slice(0, marker.length + nextService) : tail;
  };
  for (const [serviceName, probe] of [
    ["foundry-platform-app", "/api/ready"],
    ["model-runtime", "127.0.0.1:8801/health"]
  ]) {
    const service = serviceBlock(serviceName);
    if (!service) continue;
    if (!/^\s{4}healthcheck:\s*$/mu.test(service) || !service.includes(probe)) {
      errors.push(`${file}: service ${serviceName} must define an explicit readiness healthcheck for ${probe}`);
    }
    for (const setting of ["interval", "timeout", "retries", "start_period"]) {
      if (!new RegExp(`^\\s{6}${setting}:\\s*`, "mu").test(service)) {
        errors.push(`${file}: service ${serviceName} healthcheck must define ${setting}`);
      }
    }
  }

  const martin = serviceBlock("martin");
  if (martin && (!/^\s{4}healthcheck:\s*$/mu.test(martin) || !martin.includes("127.0.0.1:3000/health"))) {
    errors.push(`${file}: service martin must define an explicit healthcheck instead of relying on image metadata`);
  }

  for (const workerName of ["simulation-worker-fleet-sampler", "simulation-worker"]) {
    const worker = serviceBlock(workerName);
    if (!worker) continue;
    if (!/^\s{4}depends_on:\s*$[\s\S]*?^\s{6}foundry-platform-app:\s*$[\s\S]*?^\s{8}condition:\s*service_healthy\s*$/mu.test(worker)) {
      errors.push(`${file}: service ${workerName} must wait for foundry-platform-app readiness with service_healthy`);
    }
  }
}

export function checkComposeNetworkIsolation(file, compose, errors) {
  const source = String(compose);
  const serviceBlock = (serviceName) => {
    const marker = `  ${serviceName}:`;
    const lineStart = source.indexOf(`\n${marker}`);
    const start = lineStart >= 0 ? lineStart + 1 : (source.startsWith(marker) ? 0 : -1);
    if (start < 0) return "";
    const tail = source.slice(start);
    const nextService = tail.slice(marker.length).search(/\n(?= {2}[a-zA-Z0-9_-]+:)/u);
    return nextService >= 0 ? tail.slice(0, marker.length + nextService) : tail;
  };

  for (const token of [
    "x-platform-data-networks: &platform-data-networks",
    "x-platform-edge-networks: &platform-edge-networks",
    "  platform-data:",
    "    internal: true",
    "  platform-edge:"
  ]) {
    if (!source.includes(token)) errors.push(`${file}: segmented container network contract is incomplete (${token})`);
  }
  const hasHostAccessNetwork = source.includes("x-platform-data-host-networks: &platform-data-host-networks");
  if (serviceBlock("martin")) {
    for (const token of [
      "x-platform-map-networks: &platform-map-networks",
      "  platform-map:"
    ]) {
      if (!source.includes(token)) errors.push(`${file}: isolated map network contract is incomplete (${token})`);
    }
    if (hasHostAccessNetwork) {
      if (!source.includes("x-platform-map-host-networks: &platform-map-host-networks")) {
        errors.push(`${file}: trusted map runtime network contract is incomplete (x-platform-map-host-networks)`);
      }
    } else {
      for (const token of [
        "x-platform-martin-networks: &platform-martin-networks",
        "  - platform-map",
        "  - platform-data"
      ]) {
        if (!source.includes(token)) errors.push(`${file}: Martin object-data network contract is incomplete (${token})`);
      }
    }
    if (!/  platform-map:\s*\n    driver:\s*bridge\s*\n    internal:\s*true/mu.test(source)) {
      errors.push(`${file}: platform-map must be an internal bridge network`);
    }
  }
  if (hasHostAccessNetwork) {
    for (const token of [
      "x-platform-map-host-networks: &platform-map-host-networks",
      "  platform-host:"
    ]) {
      if (!source.includes(token)) errors.push(`${file}: trusted host-access network contract is incomplete (${token})`);
    }
  }
  if (!/  platform-data:\s*\n    driver:\s*bridge\s*\n    internal:\s*true/mu.test(source)) {
    errors.push(`${file}: platform-data must be an internal bridge network`);
  }
  if (/^\s{4}network_mode:\s*host\s*$/mu.test(source)) {
    errors.push(`${file}: services must not bypass segmentation with host networking`);
  }

  const expected = new Map([
    ["postgres", hasHostAccessNetwork ? "platform-data-host-networks" : "platform-data-networks"],
    ["foundry-platform-db-migrate", "platform-data-networks"],
    ["redis", hasHostAccessNetwork ? "platform-data-host-networks" : "platform-data-networks"],
    ["model-runtime", hasHostAccessNetwork ? "platform-data-host-networks" : "platform-data-networks"],
    ["milvus-etcd", "platform-data-networks"],
    ["milvus-minio", "platform-data-networks"],
    ["milvus-standalone", hasHostAccessNetwork ? "platform-data-host-networks" : "platform-data-networks"],
    ["map-postgis", hasHostAccessNetwork ? "platform-map-host-networks" : "platform-map-networks"],
    ["martin", hasHostAccessNetwork ? "platform-map-host-networks" : "platform-martin-networks"],
    ["simulation-worker-fleet-sampler", "platform-edge-networks"],
    ["simulation-worker", "platform-edge-networks"],
    [
      "foundry-platform-map-preflight",
      source.includes("x-platform-map-preflight-networks: &platform-map-preflight-networks")
        ? "platform-map-preflight-networks"
        : "platform-edge-networks"
    ],
    ["foundry-platform-app", "platform-app-networks"]
  ]);
  for (const [serviceName, anchor] of expected) {
    const service = serviceBlock(serviceName);
    if (!service) continue;
    if (!new RegExp(`^\\s{4}networks:\\s*\\*${anchor}\\s*$`, "mu").test(service)) {
      errors.push(`${file}: service ${serviceName} must use ${anchor}`);
    }
  }
}

export function checkComposeLeastPrivilegeRuntime(file, compose, errors) {
  const source = String(compose);
  const serviceBlock = (serviceName) => {
    const marker = `  ${serviceName}:`;
    const lineStart = source.indexOf(`\n${marker}`);
    const start = lineStart >= 0 ? lineStart + 1 : (source.startsWith(marker) ? 0 : -1);
    if (start < 0) return "";
    const tail = source.slice(start);
    const nextService = tail.slice(marker.length).search(/\n(?= {2}[a-zA-Z0-9_-]+:)/u);
    return nextService >= 0 ? tail.slice(0, marker.length + nextService) : tail;
  };
  const listValues = (service, key) => {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const match = service.match(new RegExp(`^ {4}${escapedKey}:\\s*$\\n((?: {6}-[^\\n]*(?:\\n|$))*)`, "mu"));
    return match
      ? match[1].split(/\r?\n/u).filter(Boolean).map((line) => line.replace(/^ {6}-\s*/u, "").trim())
      : [];
  };
  const application = serviceBlock("foundry-platform-app");
  if (application) {
    for (const [setting, pattern] of [
      ["configurable non-root user", /^\s{4}user:\s*["']\$\{PLATFORM_APP_RUNTIME_USER:-1000:1000\}["']\s*$/mu],
      ["read-only root filesystem", /^\s{4}read_only:\s*true\s*$/mu],
      ["configurable bounded noexec temporary filesystem", /^\s{4}tmpfs:\s*$[\s\S]*?^\s{6}-\s*\/tmp:rw,noexec,nosuid,nodev,size=\$\{PLATFORM_APP_TMPFS_SIZE:-128m\}\s*$/mu],
      ["all Linux capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
      ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu]
    ]) {
      if (!pattern.test(application)) errors.push(`${file}: service foundry-platform-app must enforce ${setting}`);
    }
  }
  for (const [serviceName, userPattern] of [
    ["redis", /^\s{4}user:\s*redis\s*$/mu],
    ["martin", /^\s{4}user:\s*["']?[1-9][0-9]*:[1-9][0-9]*["']?\s*$/mu]
  ]) {
    const service = serviceBlock(serviceName);
    if (!service) continue;
    for (const [setting, pattern] of [
      ["non-root user", userPattern],
      ["read-only root filesystem", /^\s{4}read_only:\s*true\s*$/mu],
      ["all Linux capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
      ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu]
    ]) {
      if (!pattern.test(service)) errors.push(`${file}: service ${serviceName} must enforce ${setting}`);
    }
  }
  for (const serviceName of ["postgres", "map-postgis"]) {
    const service = serviceBlock(serviceName);
    if (!service) continue;
    if (!/^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu.test(service)) {
      errors.push(`${file}: service ${serviceName} must disable privilege escalation after its image entrypoint drops to PostgreSQL`);
    }
  }

  const minioPermissions = serviceBlock("milvus-minio-permissions");
  const minio = serviceBlock("milvus-minio");
  if (minio) {
    if (!minioPermissions) {
      errors.push(`${file}: MinIO non-root runtime requires a volume ownership initializer`);
    } else {
      for (const [setting, pattern] of [
        ["root-only ownership initializer", /^\s{4}user:\s*["']?0:0["']?\s*$/mu],
        ["network isolation", /^\s{4}network_mode:\s*none\s*$/mu],
        ["bounded ownership command", /^\s{4}command:\s*\["chown -R 10001:10001 \/data"\]\s*$/mu],
        ["image-native data volume target", /^\s{6}-\s*foundry_platform_milvus_minio:\/data\s*$/mu],
        ["all capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
        ["bounded ownership capabilities", /^\s{4}cap_add:\s*$[\s\S]*?^\s{6}-\s*CHOWN\s*$[\s\S]*?^\s{6}-\s*DAC_READ_SEARCH\s*$/mu],
        ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu],
        ["one-shot restart policy", /^\s{4}restart:\s*["']no["']\s*$/mu]
      ]) {
        if (!pattern.test(minioPermissions)) errors.push(`${file}: MinIO ownership initializer must enforce ${setting}`);
      }
      if (listValues(minioPermissions, "cap_add").join(",") !== "CHOWN,DAC_READ_SEARCH") {
        errors.push(`${file}: MinIO ownership initializer must restore exactly CHOWN and DAC_READ_SEARCH`);
      }
    }
    for (const [setting, pattern] of [
      ["non-root user", /^\s{4}user:\s*["']?10001:10001["']?\s*$/mu],
      ["image-native data command", /^\s{4}command:\s*minio server \/data --console-address ":9001"\s*$/mu],
      ["single governed data volume", /^\s{4}volumes:\s*$\n\s{6}-\s*foundry_platform_milvus_minio:\/data\s*$/mu],
      ["read-only root filesystem", /^\s{4}read_only:\s*true\s*$/mu],
      ["all Linux capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
      ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu],
      ["successful ownership dependency", /^\s{4}depends_on:\s*$[\s\S]*?^\s{6}milvus-minio-permissions:\s*$[\s\S]*?^\s{8}condition:\s*service_completed_successfully\s*$/mu]
    ]) {
      if (!pattern.test(minio)) errors.push(`${file}: service milvus-minio must enforce ${setting}`);
    }
  }

  const etcdPermissions = serviceBlock("milvus-etcd-permissions");
  const etcd = serviceBlock("milvus-etcd");
  if (etcd) {
    if (!etcdPermissions) {
      errors.push(`${file}: etcd non-root runtime requires a volume ownership initializer`);
    } else {
      for (const [setting, pattern] of [
        ["root-only ownership initializer", /^\s{4}user:\s*["']?0:0["']?\s*$/mu],
        ["network isolation", /^\s{4}network_mode:\s*none\s*$/mu],
        ["bounded ownership command", /^\s{4}command:\s*\["chown -R 10002:10002 \/etcd"\]\s*$/mu],
        ["all capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
        ["bounded ownership capabilities", /^\s{4}cap_add:\s*$[\s\S]*?^\s{6}-\s*CHOWN\s*$[\s\S]*?^\s{6}-\s*DAC_READ_SEARCH\s*$/mu],
        ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu],
        ["one-shot restart policy", /^\s{4}restart:\s*["']no["']\s*$/mu]
      ]) {
        if (!pattern.test(etcdPermissions)) errors.push(`${file}: etcd ownership initializer must enforce ${setting}`);
      }
      if (listValues(etcdPermissions, "cap_add").join(",") !== "CHOWN,DAC_READ_SEARCH") {
        errors.push(`${file}: etcd ownership initializer must restore exactly CHOWN and DAC_READ_SEARCH`);
      }
    }
    for (const [setting, pattern] of [
      ["non-root user", /^\s{4}user:\s*["']?10002:10002["']?\s*$/mu],
      ["read-only root filesystem", /^\s{4}read_only:\s*true\s*$/mu],
      ["all Linux capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
      ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu],
      ["successful ownership dependency", /^\s{4}depends_on:\s*$[\s\S]*?^\s{6}milvus-etcd-permissions:\s*$[\s\S]*?^\s{8}condition:\s*service_completed_successfully\s*$/mu]
    ]) {
      if (!pattern.test(etcd)) errors.push(`${file}: service milvus-etcd must enforce ${setting}`);
    }
  }

  const milvus = serviceBlock("milvus-standalone");
  if (milvus) {
    for (const [setting, pattern] of [
      ["all Linux capabilities dropped", /^\s{4}cap_drop:\s*$[\s\S]*?^\s{6}-\s*ALL\s*$/mu],
      ["official standalone seccomp compatibility", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*seccomp:unconfined\s*$/mu],
      ["privilege escalation disabled", /^\s{4}security_opt:\s*$[\s\S]*?^\s{6}-\s*no-new-privileges:true\s*$/mu]
    ]) {
      if (!pattern.test(milvus)) errors.push(`${file}: service milvus-standalone must enforce ${setting}`);
    }
  }
}

export function checkComposeResourceLimitDocumentation(composeFiles, composeEnvExample, errors) {
  const referencedVariables = new Set();
  for (const { compose } of composeFiles) {
    for (const match of String(compose).matchAll(/\$\{(PLATFORM_(?:[A-Z0-9_]+_(?:MEMORY|CPU|PIDS)_LIMIT|CONTAINER_LOG_(?:MAX_SIZE|MAX_FILES)|APP_(?:RUNTIME_USER|TMPFS_SIZE))):/gu)) {
      referencedVariables.add(match[1]);
    }
  }
  const example = String(composeEnvExample);
  for (const variable of [...referencedVariables].sort()) {
    if (!new RegExp(`^#?\\s*${variable}=`, "mu").test(example)) {
      errors.push(`compose.env.example: missing container resource guardrail ${variable}`);
    }
  }
}

export function checkPackageRegistryTrust({ npmrc, dockerfile, dockerignore, packageLock }, errors) {
  if (!/^registry=https:\/\/registry\.npmjs\.org\/$/mu.test(String(npmrc))) {
    errors.push(".npmrc: the default package registry must be the official npm registry");
  }
  if (!/^omit-lockfile-registry-resolved=true$/mu.test(String(npmrc))) {
    errors.push(".npmrc: generated lock files must omit registry tarball URLs");
  }
  const officialDefault = "ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/";
  if (String(dockerfile).split(officialDefault).length - 1 < 2) {
    errors.push("Dockerfile: build and runtime dependency stages must default to the official npm registry");
  }
  const nodeBaseImages = [...String(dockerfile).matchAll(
    /^FROM node:22-bookworm-slim@sha256:([a-f0-9]{64}) AS (deps|runtime)$/gmu
  )];
  if (nodeBaseImages.length !== 2
    || new Set(nodeBaseImages.map((match) => match[1])).size !== 1
    || new Set(nodeBaseImages.map((match) => match[2])).size !== 2) {
    errors.push("Dockerfile: build and runtime Node base images must use one immutable multi-platform digest");
  }
  const lockPackages = Object.entries(packageLock?.packages ?? {});
  if (lockPackages.some(([, entry]) => typeof entry?.resolved === "string")) {
    errors.push("package-lock.json: registry tarball URLs must be omitted so npm uses the governed registry");
  }
  if (lockPackages.some(([path, entry]) => path && entry?.version && typeof entry?.integrity !== "string")) {
    errors.push("package-lock.json: every installed package must retain an integrity digest");
  }
  for (const token of [".env.*", "compose.env", ".secrets", ".platform"]) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    if (!new RegExp(`^${escaped}$`, "mu").test(String(dockerignore))) {
      errors.push(`.dockerignore: build context must exclude local secret path ${token}`);
    }
  }
}

export function containerImageSecurityContractErrors({ dockerfile, packageJson, checker, compose }) {
  const errors = [];
  for (const token of [
    "rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack",
    "find / -xdev -type f",
    "-exec chmod a-s"
  ]) {
    if (!String(dockerfile).includes(token)) {
      errors.push(`Dockerfile: runtime image attack-surface reduction is incomplete (${token})`);
    }
  }
  for (const token of [
    '"docker:build": "docker build --sbom=true --provenance=mode=max',
    '"docker:image:security": "powershell -NoProfile -ExecutionPolicy Bypass -File tools/deployment/check_container_image_security.ps1"'
  ]) {
    if (!String(packageJson).includes(token)) {
      errors.push(`package.json: governed image evidence command is incomplete (${token})`);
    }
  }
  for (const token of [
    "docker scout sbom --format spdx",
    "docker scout cves --format sarif",
    "--only-fixed --only-severity critical,high --exit-code",
    "local://$Image"
  ]) {
    if (!String(checker).includes(token)) {
      errors.push(`tools/deployment/check_container_image_security.ps1: image security gate is incomplete (${token})`);
    }
  }
  for (const token of ["sbom: true", "provenance: mode=max"]) {
    if (!String(compose).includes(token)) {
      errors.push(`compose.yaml: application image build must emit supply-chain evidence (${token})`);
    }
  }
  return errors;
}

export function checkBackupEncryptionContract({ backupScript, restoreScript, packageJson }, errors) {
  for (const token of [
    "PLATFORM_BACKUP_ENCRYPTION_KEY",
    "$filename = \"$plainFilename.enc\"",
    "platform_backup_crypto.mjs encrypt",
    "Remove-Item -LiteralPath $plainHostPath"
  ]) {
    if (!String(backupScript).includes(token)) errors.push(`tools/database/backup_compose_postgres.ps1: encrypted backup contract is incomplete (${token})`);
  }
  for (const token of [
    "PLATFORM_BACKUP_ENCRYPTION_KEY",
    "platform_backup_crypto.mjs decrypt",
    "Remove-Item -LiteralPath $plainHostPath",
    "\\.dump(?:\\.enc)?"
  ]) {
    if (!String(restoreScript).includes(token)) errors.push(`tools/database/verify_restore_compose_postgres.ps1: encrypted restore contract is incomplete (${token})`);
  }
  if (!String(packageJson).includes('"docker:backup:crypto:test": "node --test tools/database/platform_backup_crypto.test.mjs"')) {
    errors.push("package.json: encrypted backup format must expose its regression test");
  }
  if (!String(packageJson).includes('"docker:backup:contract:test": "node --test tools/database/check_foundry_platform_db_backup_scripts.test.mjs tools/database/platform_backup_crypto.test.mjs tools/database/platform_postgres_backup_continuity.test.mjs"')) {
    errors.push("package.json: PostgreSQL backup lifecycle must expose root-path and encryption contract tests");
  }
  for (const token of [
    '"docker:backup:status": "npx tsx tools/database/check_foundry_platform_postgres_backups.ts"',
    '"docker:backup:status:strict": "npx tsx tools/database/check_foundry_platform_postgres_backups.ts --strict"',
    '"docker:backup:status:test": "npx tsx --test tools/database/check_foundry_platform_postgres_backups.test.ts apps/api/src/platform/governed-tasks/platform_postgres_backup_inventory.test.ts"',
    '"docker:backup:retention": "powershell -NoProfile -ExecutionPolicy Bypass -File tools/database/maintain_postgres_backups.ps1"'
  ]) {
    if (!String(packageJson).includes(token)) errors.push(`package.json: PostgreSQL backup protection command is missing (${token})`);
  }
  for (const [file, source] of [
    ["tools/database/backup_compose_postgres.ps1", backupScript],
    ["tools/database/verify_restore_compose_postgres.ps1", restoreScript]
  ]) {
    if (!String(source).includes('Join-Path $PSScriptRoot "..\\.."')) {
      errors.push(`${file}: backup lifecycle must resolve the repository root from tools/database`);
    }
  }
}

export async function checkRepositoryHygiene(root, errors) {
  const gitignore = await readText(root, ".gitignore", errors);
  if (gitignore) {
    checkGitignoreHygieneConfig(gitignore, errors);
  }

  await readText(root, "docs/artifacts/MANIFEST.md", errors);

  const ignoredTrackedFiles = await gitLsFiles(root, ["-ci", "--exclude-standard"], errors);
  if (ignoredTrackedFiles.length) {
    const shown = ignoredTrackedFiles.slice(0, 20).join(", ");
    const suffix = ignoredTrackedFiles.length > 20 ? ", ..." : "";
    errors.push(`git index: ${ignoredTrackedFiles.length} ignored file(s) are still tracked; remove them with git rm --cached. First entries: ${shown}${suffix}`);
  }
}

export function developmentRuntimeContractErrors({ rootScripts, manager, watchdog, documentation }) {
  const errors = [];
  for (const [script, action] of [
    ["runtime:dev:start", "Start"],
    ["runtime:dev:stop", "Stop"],
    ["runtime:dev:restart", "Restart"],
    ["runtime:dev:status", "Status"]
  ]) {
    const value = String(rootScripts?.[script] ?? "");
    if (!value.includes("tools/deployment/manage_development_runtime.ps1") || !value.includes(`-Action ${action}`)) {
      errors.push(`package.json: ${script} must use the canonical development runtime manager with action ${action}`);
    }
  }
  for (const token of [
    'ValidateSet("Start", "Stop", "Restart", "Status")',
    "stop foundry-platform-app",
    "up -d postgres redis milvus-etcd milvus-minio milvus-standalone",
    "start_foundry_platform_api.mjs",
    '$apiEntrypoint = Join-Path $root "tools\\deployment\\start_foundry_platform_api.mjs"',
    '([regex]::Escape($normalizedRoot) + "/tools/deployment/start_foundry_platform_api\\.mjs")',
    "node_modules\\vite\\bin\\vite.js",
    "Assert-ManagedPortOwner",
    "Assert-NoManagedProcessOrphans",
    "Archive-RuntimeLog",
    "Invoke-WithRuntimeMutationLock",
    "Write-DevelopmentRuntimeState",
    "/api/ready",
    "check_docker_runtime.ps1",
    "state.json"
  ]) {
    if (!manager.includes(token)) {
      errors.push(`tools/deployment/manage_development_runtime.ps1: managed development lifecycle must preserve ${token}`);
    }
  }
  const apiReadyIndex = manager.indexOf("Wait-HttpReady -Url $apiReadyUrl");
  const viteStartIndex = manager.indexOf('Write-RuntimeMessage "starting Vite"');
  if (apiReadyIndex < 0 || viteStartIndex < 0 || apiReadyIndex > viteStartIndex) {
    errors.push("tools/deployment/manage_development_runtime.ps1: API readiness must precede Vite startup so proxied traffic has a live owner");
  }
  if (!watchdog.includes("manage_development_runtime.ps1") || watchdog.includes("build/apps/api/src/server.js")) {
    errors.push("tools/deployment/foundry_platform_watchdog.ps1: watchdog must delegate to the canonical runtime manager without a legacy API build path");
  }
  for (const command of [
    "npm run runtime:dev:start",
    "npm run runtime:dev:status",
    "npm run runtime:dev:restart",
    "npm run runtime:dev:stop"
  ]) {
    if (!documentation.includes(command)) {
      errors.push(`docs/docker.md: managed development lifecycle must document ${command}`);
    }
  }
  return errors;
}

export function localSecretProtectionContractErrors({ rootScripts, initializer, protector }) {
  const errors = [];
  const command = String(rootScripts?.["docker:secrets:protect"] ?? "");
  if (!command.includes("tools/deployment/protect_local_secret_files.ps1") || !command.includes("-RequireAll")) {
    errors.push("package.json: docker:secrets:protect must fail closed through the canonical local secret ACL tool");
  }
  for (const token of [
    "protect_local_secret_files.ps1",
    '-Paths @(".env", ".env.docker", "compose.env")',
    "UTF8Encoding]::new($false)",
    "WriteAllLines",
    "$protectSucceeded = $?",
    "-RequireAll"
  ]) {
    if (!String(initializer).includes(token)) {
      errors.push(`tools/deployment/init_docker_defaults.ps1: generated local secrets must be ACL-protected (${token})`);
    }
  }
  for (const token of [
    "WindowsIdentity]::GetCurrent().Name",
    "$current.AreAccessRulesProtected",
    "$currentRules.Count -eq 1",
    "SetAccessRuleProtection($true, $false)",
    "SetOwner($account)",
    "Refusing to change ACL outside the allowed root",
    "Refusing to use a filesystem root as the secret ACL boundary"
  ]) {
    if (!String(protector).includes(token)) {
      errors.push(`tools/deployment/protect_local_secret_files.ps1: local secret ACL contract is incomplete (${token})`);
    }
  }
  return errors;
}

export function dockerBundleSecretContractErrors(exporter) {
  const errors = [];
  const source = String(exporter);
  for (const token of [
    "[switch]$IncludeSecrets",
    "if ($IncludeSecrets)",
    ".env.docker.example",
    "compose.env.example",
    "stage_docker_secrets.ps1",
    "Expected staged Docker secret file count",
    ".platform\\docker-secrets",
    "protect_local_secret_files.ps1",
    "-AllowedRoot $OutputDir",
    "-RequireAll"
  ]) {
    if (!source.includes(token)) {
      errors.push(`tools/deployment/export_docker_bundle.ps1: deployment bundle secret contract is incomplete (${token})`);
    }
  }
  return errors;
}

export function dockerSecretStagingContractErrors({ rootScripts, initializer, manager, wrapper, stager, runtimeChecker }) {
  const errors = [];
  const command = String(rootScripts?.["docker:secrets:stage"] ?? "");
  if (!command.includes("tools/deployment/stage_docker_secrets.ps1")) {
    errors.push("package.json: docker:secrets:stage must use the canonical staged-file wrapper");
  }
  for (const [file, source] of [
    ["tools/deployment/init_docker_defaults.ps1", initializer],
    ["tools/deployment/manage_development_runtime.ps1", manager]
  ]) {
    if (!String(source).includes("stage_docker_secrets.ps1")) {
      errors.push(`${file}: Docker runtime secrets must be staged before Compose startup`);
    }
  }
  for (const token of [
    "stage_docker_secrets.mjs",
    "platform_postgres_app_password",
    "platform_app_runtime.env",
    "protect_local_secret_files.ps1",
    "$protectSucceeded = $?",
    "-AllowedRoot $resolvedOutputDir",
    "-RequireAll"
  ]) {
    if (!String(wrapper).includes(token)) {
      errors.push(`tools/deployment/stage_docker_secrets.ps1: staged Docker secret wrapper is incomplete (${token})`);
    }
  }
  for (const token of [
    "platform_postgres_password",
    "platform_postgres_app_password",
    "platform_map_postgres_password",
    "platform_redis.conf",
    "milvus_minio_access_key",
    "milvus_minio_secret_key",
    "platform_martin_database_url",
    "platform_martin_object_database_url",
    "platform_app_runtime.env",
    "platform_pgbackrest_s3_key",
    "platform_pgbackrest_s3_key_secret",
    "platform_pgbackrest_cipher_pass",
    "desiredNames",
    "Refusing to stage Docker secrets at a filesystem root",
    "mode: 0o600"
  ]) {
    if (!String(stager).includes(token)) {
      errors.push(`tools/deployment/stage_docker_secrets.mjs: staged Docker secret contract is incomplete (${token})`);
    }
  }
  for (const token of [
    "forbiddenEnv",
    "/run/secrets/platform_postgres_password",
    "/run/secrets/platform_postgres_app_password",
    "/run/secrets/platform_redis_config",
    "/run/secrets/platform_martin_database_url",
    "/run/secrets/platform_martin_object_database_url",
    "/run/secrets/platform_app_env",
    "/run/secrets/platform_app_runtime_env",
    "$rawInspect.Contains($secretValue)",
    "file-secret contract valid"
  ]) {
    if (!String(runtimeChecker).includes(token)) {
      errors.push(`tools/deployment/check_docker_runtime.ps1: live file-secret verification is incomplete (${token})`);
    }
  }
  return errors;
}

export async function checkPackageBuildScripts(root, errors) {
  const rootPackage = await readJson(root, "package.json", errors);
  const packageLock = await readJson(root, "package-lock.json", errors);
  const rootScripts = rootPackage?.scripts ?? {};
  errors.push(...dependencySecurityOverrideErrors({
    packageJson: rootPackage,
    lockJson: packageLock
  }));
  if (!String(rootScripts.build ?? "").includes("packages:build")) {
    errors.push("package.json: root build must build package dist declarations before app/node builds");
  }
  if (
    !String(rootScripts.build ?? "").includes("api:compile")
    || !String(rootScripts["api:compile"] ?? "").includes("npm --prefix apps/api run compile")
  ) {
    errors.push("package.json: root build must compile the canonical apps/api dist consumed by npm start");
  }
  const packagesBuild = String(rootScripts["packages:build"] ?? "");
  for (const token of [
    "packages/shared",
    "packages/agent",
    "packages/sdk"
  ]) {
    if (!packagesBuild.includes(token)) {
      errors.push(`package.json: packages:build must include ${token}`);
    }
  }
  const foundrySmoke = String(rootScripts["foundry:smoke"] ?? "");
  if (!foundrySmoke.includes("playwright test") || !foundrySmoke.includes("playwright.config.ts")) {
    errors.push("package.json: foundry:smoke must run the Playwright Foundry smoke suite");
  }
  if (!rootPackage?.devDependencies?.["@playwright/test"]) {
    errors.push("package.json: Foundry smoke suite requires @playwright/test as a dev dependency");
  }
  const foundryCodeSmoke = String(rootScripts["foundry:code:smoke"] ?? "");
  const foundryCodeSmokeIsolated = String(rootScripts["foundry:code:smoke:isolated"] ?? "");
  if (!foundryCodeSmoke.includes("playwright test") || !foundryCodeSmoke.includes("tests/foundry-code.spec.ts")) {
    errors.push("package.json: foundry:code:smoke must run the dedicated Code lifecycle smoke suite");
  }
  if (!foundryCodeSmokeIsolated.includes("run_foundry_isolated_tests.mjs") || !foundryCodeSmokeIsolated.includes("tests/foundry-code.spec.ts")) {
    errors.push("package.json: foundry:code:smoke:isolated must run the Code lifecycle suite in an isolated runtime");
  }

  const playwrightConfig = await readText(root, "playwright.config.ts", errors);
  if (playwrightConfig) {
    for (const token of [
      "tests",
      "foundry-smoke",
      "foundry-code",
      "webServer",
      "npm run foundry:dev",
      "npm run start",
      "PLAYWRIGHT_BASE_URL",
      "PLAYWRIGHT_API_URL",
      "5174",
      "8790",
      "/",
      "/api/health"
    ]) {
      if (!playwrightConfig.includes(token)) {
        errors.push(`playwright.config.ts: Foundry smoke config must include ${token}`);
      }
    }
  }

  const smokeTest = await readText(root, "tests/foundry-smoke.spec.ts", errors);
  if (smokeTest) {
    for (const token of [
      "home-app-robot-icon",
      "product-rail__item svg",
      "logic-builder-rail-label",
      "agent-studio--home",
      "code-developer-home",
      "expectNoPageOverflow"
    ]) {
      if (!smokeTest.includes(token)) {
        errors.push(`tests/foundry-smoke.spec.ts: Foundry smoke test must cover ${token}`);
      }
    }
  }

  const codeSmokeTest = await readText(root, "tests/foundry-code.spec.ts", errors);
  if (codeSmokeTest) {
    for (const token of [
      "CedgeCo. Foundry",
      "Initialize repository",
      ".monaco-editor",
      ".code-workspace-tabs",
      "Delete repository",
      "Repository name confirmation"
    ]) {
      if (!codeSmokeTest.includes(token)) {
        errors.push(`tests/foundry-code.spec.ts: Code lifecycle smoke must cover ${token}`);
      }
    }
  }

  const apiPackage = await readJson(root, "apps/api/package.json", errors);
  const apiBuild = String(apiPackage?.scripts?.build ?? "");
  const apiCompile = String(apiPackage?.scripts?.compile ?? "");
  const apiDev = String(apiPackage?.scripts?.dev ?? "");
  const apiStart = String(apiPackage?.scripts?.start ?? "");
  if (!apiStart.includes("cd ../..") || !apiStart.includes("tools/deployment/start_foundry_platform_api.mjs")) {
    errors.push("apps/api/package.json: api start must enter the repository root and use the launcher so connector env and root-relative assets initialize correctly");
  }
  for (const token of [
    "../../packages/shared",
    "../../packages/agent",
    "npm run compile"
  ]) {
    if (!apiBuild.includes(token)) {
      errors.push(`apps/api/package.json: api build must refresh dependent package dist before compiling (${token})`);
    }
  }
  if (!apiCompile.includes("rmSync('dist'") || !apiCompile.includes("tsc -p tsconfig.json")) {
    errors.push("apps/api/package.json: api compile must replace and compile the canonical dist output");
  }
  if (!apiDev.includes("npm run build") || !apiDev.includes("npm run start") || apiDev.includes("node:build")) {
    errors.push("apps/api/package.json: api dev must build the canonical dist output before starting it");
  }
  for (const [dependency, expected] of [
    ["@foundry-platform/agent", "file:../../packages/agent"],
    ["@foundry-platform/shared", "file:../../packages/shared"]
  ]) {
    if (apiPackage?.dependencies?.[dependency] !== expected) {
      errors.push(`apps/api/package.json: ${dependency} must resolve from ${expected}`);
    }
  }
  const agentPackage = await readJson(root, "packages/agent/package.json", errors);
  if (agentPackage?.dependencies?.["@foundry-platform/shared"] !== "file:../shared") {
    errors.push("packages/agent/package.json: @foundry-platform/shared must resolve from file:../shared");
  }
  const apiStarter = await readText(root, "tools/deployment/start_foundry_platform_api.mjs", errors);
  if (apiStarter && !apiStarter.includes('import("../../apps/api/dist/server.js")')) {
    errors.push("tools/deployment/start_foundry_platform_api.mjs: root start must run the canonical apps/api package build output");
  }
  if (apiStarter?.includes("../build/apps/api/src/server.js")) {
    errors.push("tools/deployment/start_foundry_platform_api.mjs: root start must not run the duplicate root TypeScript build output");
  }
  const developmentRuntimeManager = await readText(root, "tools/deployment/manage_development_runtime.ps1", errors);
  const watchdog = await readText(root, "tools/deployment/foundry_platform_watchdog.ps1", errors);
  const dockerDocumentation = await readText(root, "docs/docker.md", errors);
  errors.push(...developmentRuntimeContractErrors({
    rootScripts,
    manager: developmentRuntimeManager,
    watchdog,
    documentation: dockerDocumentation
  }));
  const dockerInitializer = await readText(root, "tools/deployment/init_docker_defaults.ps1", errors);
  const localSecretProtector = await readText(root, "tools/deployment/protect_local_secret_files.ps1", errors);
  errors.push(...localSecretProtectionContractErrors({
    rootScripts,
    initializer: dockerInitializer,
    protector: localSecretProtector
  }));
  const dockerBundleExporter = await readText(root, "tools/deployment/export_docker_bundle.ps1", errors);
  errors.push(...dockerBundleSecretContractErrors(dockerBundleExporter));
  const dockerSecretWrapper = await readText(root, "tools/deployment/stage_docker_secrets.ps1", errors);
  const dockerSecretStager = await readText(root, "tools/deployment/stage_docker_secrets.mjs", errors);
  const dockerRuntimeChecker = await readText(root, "tools/deployment/check_docker_runtime.ps1", errors);
  errors.push(...dockerSecretStagingContractErrors({
    rootScripts,
    initializer: dockerInitializer,
    manager: developmentRuntimeManager,
    wrapper: dockerSecretWrapper,
    stager: dockerSecretStager,
    runtimeChecker: dockerRuntimeChecker
  }));
}

export async function checkTsconfigPaths(root, errors) {
  for (const expectation of tsconfigPathExpectations) {
    const json = await readJson(root, expectation.file, errors);
    if (!json) continue;
    const paths = valueAtPath(json, ["compilerOptions", "paths"]);
    if (!paths || typeof paths !== "object") {
      errors.push(`${expectation.file}: missing compilerOptions.paths`);
      continue;
    }
    for (const key of expectation.keys) {
      if (!(key in paths)) {
        errors.push(`${expectation.file}: missing compilerOptions.paths.${key}`);
      }
    }
  }
}
