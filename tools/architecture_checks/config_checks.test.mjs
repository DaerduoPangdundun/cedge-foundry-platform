import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import {
  aipRuntimeBindingContractErrors,
  checkApiRuntimeSharedEntrypointPaths,
  checkGitignoreHygieneConfig,
  checkComposeMutableImageTags,
  checkComposeObjectStorageCredentials,
  checkComposeLoggingIsolation,
  checkComposeReadinessContracts,
  checkComposeNetworkIsolation,
  checkComposeLeastPrivilegeRuntime,
  checkComposeResourceLimitDocumentation,
  checkComposeResourceIsolation,
  checkComposeSimulationFleetSampler,
  checkComposeSimulationWorker,
  checkComposeCloudMapRuntime,
  aliyunAuthTransportContractErrors,
  aliyunReleaseContractErrors,
  checkPackageRegistryTrust,
  containerImageSecurityContractErrors,
  checkBackupEncryptionContract,
  checkLocalComposeLoopbackBindings,
  checkLocalComposeServiceCredentials,
  localComposeApplicationSecretContractErrors,
  checkComposeMigrationSecrets,
  checkMartinPublicationBoundary,
  checkSharedEntrypointDeclarations,
  dataConnectionRuntimeBindingContractErrors,
  developmentRuntimeContractErrors,
  localSecretProtectionContractErrors,
  objectBlobRuntimeBindingContractErrors,
  runtimeInfrastructureBindingContractErrors,
  runtimeBoundaryHardcodingContractErrors,
  sdkRuntimeBindingContractErrors,
  routeTenantBindingContractErrors,
  governedWriteTenantBindingContractErrors,
  supportTenantBindingContractErrors,
  agentTenantBindingContractErrors,
  controlPlaneTenantBindingContractErrors,
  simulationProcessRuntimeBindingContractErrors,
  s3RuntimeBindingContractErrors,
  workshopMapRuntimeBindingContractErrors,
  dockerBundleSecretContractErrors,
  dockerSecretStagingContractErrors,
  cloudComposeSecretContractErrors,
  cloudSecretStagerContractErrors,
  cloudSecretRunbookContractErrors,
  developerConsoleRuntimeBindingContractErrors,
  migrationSecretResolverContractErrors,
  dependencySecurityOverrideErrors
} from "./config_checks.mjs";

test("AIP model infrastructure stays unbound until governed configuration exists", () => {
  const clean = aipRuntimeBindingContractErrors({
    aipControlRuntime: [
      'defaultChatModelId: ""',
      'defaultEmbeddingModelId: ""',
      'geoRestriction: process.env.AIP_GEO_RESTRICTION?.trim() ?? ""',
      "providerConnections: []",
      "registeredModels: []",
      'requiredString(raw.defaultVoice, "speech.defaultVoice")'
    ].join("\n"),
    modelRegistryModel: 'const defaults = { capabilities: ["chat"], model: "", defaultVoice: "" };',
    officialDemoProject: 'return { modelId: "runtime-default", modelName: "runtime-default" };',
    officialDemoLogic: 'return { model: "runtime-default" };'
  });
  assert.deepEqual(clean, []);

  const unsafe = aipRuntimeBindingContractErrors({
    aipControlRuntime: 'const endpoint = "http://203.0.113.10:8200";',
    modelRegistryModel: 'apiBase: "https://api.vendor.example/v1"; model: "gpt-4o";',
    officialDemoProject: 'return { modelId: "fixed-model", modelName: "fixed-model" };',
    officialDemoLogic: 'return { model: "deepseek-v4-pro" };'
  });
  assert(unsafe.some((error) => error.includes("numeric service host")));
  assert(unsafe.some((error) => error.includes("must not bind an infrastructure API base")));
  assert(unsafe.some((error) => error.includes("unconfigured AIP defaults")));
  assert(unsafe.some((error) => error.includes("provider resource identity")));
  assert(unsafe.some((error) => error.includes("new model drafts must stay unbound")));
  assert(unsafe.some((error) => error.includes("runtime-default")));
  assert(unsafe.some((error) => error.includes("speech voice binding must be explicit")));
});

test("S3 source infrastructure requires connector-specific explicit bindings", () => {
  const clean = s3RuntimeBindingContractErrors({
    s3ConnectorConfig: [
      "s3SourceConfigState",
      "S3 source endpoint, region, and bucket require explicit connector configuration",
      "S3 source requires explicit connector access key credentials"
    ].join("\n"),
    builtInConnectors: [
      "s3SourceConfigState()",
      'summary: "S3-compatible object storage is not configured."',
      "configuredS3Snapshot"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = s3RuntimeBindingContractErrors({
    s3ConnectorConfig: [
      'const DEFAULT_ENDPOINT = "http://127.0.0.1:9000";',
      'const DEFAULT_BUCKET = "demo";',
      'envValue("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY")'
    ].join("\n"),
    builtInConnectors: "s3SourceConfig()"
  });
  assert(unsafe.some((error) => error.includes("DEFAULT_ENDPOINT")));
  assert(unsafe.some((error) => error.includes("AWS_ACCESS_KEY_ID")));
  assert(unsafe.some((error) => error.includes("fail-closed S3 configuration")));
  assert(unsafe.some((error) => error.includes("unconfigured S3 adapter behavior")));
});

test("data connection drafts require explicit endpoint bindings", () => {
  const clean = dataConnectionRuntimeBindingContractErrors({
    sourceTypeConfiguration:
      'requiredField("endpoint", "OCEANS-X base URL", "string", "Exact OCEANS-X API origin configured for this source.")',
    windchillConnectorManifest: 'help: "Enter the exact Windchill origin reachable by the selected worker."'
  });
  assert.deepEqual(clean, []);

  const unsafe = dataConnectionRuntimeBindingContractErrors({
    sourceTypeConfiguration:
      'requiredField("endpoint", "OCEANS-X base URL", "string", "Official API origin.", "https://vendor.example")',
    windchillConnectorManifest: 'help: "Example: http://192.168.200.50"'
  });
  assert(unsafe.some((error) => error.includes("fixed network default")));
  assert(unsafe.some((error) => error.includes("explicit source binding")));
  assert(unsafe.some((error) => error.includes("fixed runtime host")));
});

test("object blob storage requires an explicit region and complete backend credentials", () => {
  const clean = objectBlobRuntimeBindingContractErrors({
    runtimeEnvironment: 'region: envValue(`${prefix}_REGION`)',
    platformBlobStore: [
      "createObjectBlobClient",
      "createBoundedPlatformS3Client",
      "requires a configured region",
      "platform blob backend oss requires a configured endpoint",
      "requires both access key id and secret access key"
    ].join("\n"),
    platformS3Client: [
      "NodeHttpHandler",
      "connectionTimeout:",
      "requestTimeout:",
      "socketTimeout:",
      "throwOnRequestTimeout: true",
      "maxAttempts:",
      "maxSockets:",
      'retryMode: "standard"'
    ].join("\n"),
    s3ConnectorClient: "createBoundedPlatformS3Client",
    objectStoreHarnesses: [
      "createBoundedPlatformS3Client",
      "createBoundedPlatformS3Client",
      "createBoundedPlatformS3Client"
    ],
    boundedDirectS3Clients: [
      "new S3Client( NodeHttpHandler connectionTimeout: requestTimeout: socketTimeout: throwOnRequestTimeout: true maxAttempts: maxSockets:"
    ]
  });
  assert.deepEqual(clean, []);

  const unsafe = objectBlobRuntimeBindingContractErrors({
    runtimeEnvironment: 'region: envValue(`${prefix}_REGION`) ?? "us-east-1"',
    platformBlobStore: 'region: options.config.region ?? "us-east-1"; new S3Client({})',
    platformS3Client: "NodeHttpHandler",
    s3ConnectorClient: "new S3Client({})",
    objectStoreHarnesses: ["new S3Client({})"],
    boundedDirectS3Clients: ["new S3Client({})"]
  });
  assert(unsafe.some((error) => error.includes("fixed fallback")));
  assert(unsafe.some((error) => error.includes("fail-closed object storage")));
  assert(unsafe.some((error) => error.includes("must not substitute a fixed region")));
  assert(unsafe.some((error) => error.includes("bounded object-store transport is incomplete")));
  assert(unsafe.some((error) => error.includes("unified bounded S3 client")));
  assert(unsafe.some((error) => error.includes("bounded direct S3 client")));
});

test("TypeScript and Python SDK clients require an explicit platform address", () => {
  const clean = sdkRuntimeBindingContractErrors({
    platformSdk: [
      "baseUrl: string",
      "PlatformClient baseUrl must be an absolute HTTP(S) URL"
    ].join("\n"),
    osdkGenerator: "constructor(options: PlatformClientOptions)",
    pythonOsdkGenerator: [
      "base_url: str,",
      "base_url must be an absolute HTTP(S) URL"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = sdkRuntimeBindingContractErrors({
    platformSdk: 'const baseUrl = "http://127.0.0.1:8790";',
    osdkGenerator: "constructor(options = {})",
    pythonOsdkGenerator: 'base_url: str = "http://localhost:3001"'
  });
  assert(unsafe.some((error) => error.includes("loopback platform address")));
  assert(unsafe.some((error) => error.includes("explicit SDK runtime binding")));
  assert(unsafe.some((error) => error.includes("must require PlatformClientOptions")));
  assert(unsafe.some((error) => error.includes("explicit Python OSDK runtime binding")));
});

test("Developer Console never autofills a fixed OAuth callback", () => {
  assert.deepEqual(
    developerConsoleRuntimeBindingContractErrors(
      '<InputGroup placeholder="https://app.example.com/auth/callback" />'
    ),
    []
  );
  const unsafe = developerConsoleRuntimeBindingContractErrors(
    '<Button text={i18n.t("developerConsole.autofillForMe")} onClick={() => setDraft({ redirectUris: ["http://localhost:8080/auth/callback"] })} />'
  );
  assert(unsafe.some((error) => error.includes("fixed loopback callback")));
  assert(unsafe.some((error) => error.includes("explicit application configuration")));
});

test("default Workshop maps resolve through the governed same-origin map runtime", () => {
  const clean = workshopMapRuntimeBindingContractErrors([
    'if (basemap === "osm_default")',
    "return workshopPlatformManagedMapStyle(runtimeOrigin)",
    'workshopMapAbsoluteBaseUrl(platformApiPath("/api/map"), runtimeOrigin)'
  ].join("\n"));
  assert.deepEqual(clean, []);

  const unsafe = workshopMapRuntimeBindingContractErrors(
    'const tiles = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";'
  );
  assert(unsafe.some((error) => error.includes("fixed external tile host")));
  assert(unsafe.some((error) => error.includes("same-origin governed default-map binding")));
});

test("standalone Simulation processes require explicit API and worker identity bindings", () => {
  const clean = simulationProcessRuntimeBindingContractErrors({
    simulationWorkerProcess: [
      "required(env.PLATFORM_SIMULATION_WORKER_API_BASE",
      "required(env.PLATFORM_SIMULATION_WORKER_POOL_ID",
      "required(env.PLATFORM_SIMULATION_WORKER_VERSION"
    ].join("\n"),
    simulationFleetSamplerProcess: "required(env.PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE",
    simulationCapacityProviderProcess: "required(env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE"
  });
  assert.deepEqual(clean, []);

  const unsafe = simulationProcessRuntimeBindingContractErrors({
    simulationWorkerProcess: 'env.PLATFORM_SIMULATION_WORKER_API_BASE ?? "http://foundry-platform-app:8790"',
    simulationFleetSamplerProcess: 'env.PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE ?? "http://foundry-platform-app:8790"',
    simulationCapacityProviderProcess: 'env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE ?? "http://foundry-platform-app:8790"'
  });
  assert(unsafe.some((error) => error.includes("fixed Foundry API address")));
  assert(unsafe.some((error) => error.includes("explicit worker runtime binding")));
});

test("vector and billing infrastructure require explicit runtime bindings", () => {
  const clean = runtimeInfrastructureBindingContractErrors({
    vectorStoreRuntime: [
      "vectorStoreConfigured",
      "Milvus vector store is not configured",
      "MILVUS_ADDRESS and MILVUS_HEALTH_URL are required"
    ].join("\n"),
    subscriptionRuntime: [
      "PLATFORM_PUBLIC_BASE_URL is required before Stripe checkout can be used",
      "PLATFORM_BILLING_RETURN_ORIGINS",
      "return origin === allowedOrigin"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = runtimeInfrastructureBindingContractErrors({
    vectorStoreRuntime: 'const address = "127.0.0.1:19530";',
    subscriptionRuntime: 'const returnUrl = "http://localhost:5174";'
  });
  assert(unsafe.some((error) => error.includes("127.0.0.1:19530")));
  assert(unsafe.some((error) => error.includes("fail-closed Milvus configuration")));
  assert(unsafe.some((error) => error.includes("http://localhost:5174")));
  assert(unsafe.some((error) => error.includes("explicit Stripe return-origin policy")));
});

test("Agent, CORS, and external authentication boundaries do not fabricate local infrastructure", () => {
  const clean = runtimeBoundaryHardcodingContractErrors({
    agentPackageConfig: ['name: "unconfigured"', 'model: ""', 'apiBase: ""'].join("\n"),
    agentRuntimeMessages: 'apiBase: ""',
    corsRuntime: 'return (platformCorsAllowOrigins() ?? "").split(",");',
    authRoutes: 'throw new Error("request host is required for external authentication");',
    externalAuthRuntime: 'throw new Error("external authentication origin must be an absolute HTTP(S) origin");'
  });
  assert.deepEqual(clean, []);

  const unsafe = runtimeBoundaryHardcodingContractErrors({
    agentPackageConfig: 'model: "deepseek-v4-pro", apiBase: "https://api.deepseek.com"',
    agentRuntimeMessages: 'apiBase: "http://localhost"',
    corsRuntime: 'const DEFAULT_CORS_ALLOW_ORIGINS = ["http://127.0.0.1"];',
    authRoutes: 'const host = request.host ?? "127.0.0.1:8790";',
    externalAuthRuntime: 'return "http://127.0.0.1:8790";'
  });
  assert(unsafe.some((error) => error.includes("Agent defaults must not bind")));
  assert(unsafe.some((error) => error.includes("fabricate a localhost provider")));
  assert(unsafe.some((error) => error.includes("built-in local-origin allow list")));
  assert(unsafe.some((error) => error.includes("must not fabricate a request host")));
  assert(unsafe.some((error) => error.includes("must not fall back to loopback")));
});

test("authenticated routes reject missing tenant context instead of using the platform tenant", () => {
  const clean = routeTenantBindingContractErrors({
    routeAuth: [
      "export function routeSessionTenantScope",
      "authenticated tenant context is required",
      "if (!organizationId || !spaceId)"
    ].join("\n"),
    tenantBoundRoutes: [{
      file: "routes/example.ts",
      source: "const tenant = routeSessionTenantScope(session);"
    }]
  });
  assert.deepEqual(clean, []);

  const unsafe = routeTenantBindingContractErrors({
    routeAuth: "export function routeSessionTenantScope() {}",
    tenantBoundRoutes: [{
      file: "routes/example.ts",
      source: "organizationId: session.session?.organizationId ?? DEFAULT_PLATFORM_ORGANIZATION_ID"
    }]
  });
  assert(unsafe.some((error) => error.includes("fail-closed authenticated tenant resolution")));
  assert(unsafe.some((error) => error.includes("routeSessionTenantScope helper")));
});

test("governed writes reject missing tenant context instead of sharing a default cache and lock scope", () => {
  const clean = governedWriteTenantBindingContractErrors({
    governedWriteProposalService: [
      "function requiredActionWriteTenantScope() {}",
      'throw new HttpRouteError("governed write tenant context is required", 400);',
      "if (!organizationId || !spaceId) {}",
      "organizationId: tenantScope.organizationId",
      "spaceId: tenantScope.spaceId",
      "const tenantFilters = requiredActionWriteTenantScope(filters)",
      "const tenant = requiredActionWriteTenantScope(scope)"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = governedWriteTenantBindingContractErrors({
    governedWriteProposalService: [
      "const tenant = platformTenantScope(scope ?? {});",
      'const organizationId = scope?.organizationId ?? "default";'
    ].join("\n")
  });
  assert(unsafe.some((error) => error.includes("not fail closed")));
  assert(unsafe.some((error) => error.includes("shared default")));
});

test("public administrator contact requests require an explicit deployment tenant", () => {
  const clean = supportTenantBindingContractErrors({
    runtimeEnvironment: [
      "PLATFORM_SUPPORT_ORGANIZATION_ID",
      "PLATFORM_SUPPORT_SPACE_ID",
      "function platformSupportTenantScope() {}",
      "return organizationId && spaceId ? { organizationId, spaceId } : undefined"
    ].join("\n"),
    supportRoutes: [
      "routeSessionTenantScope(session)",
      "platformSupportTenantScope()",
      "public administrator contact tenant is not configured"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = supportTenantBindingContractErrors({
    runtimeEnvironment: "",
    supportRoutes: "platformTenantScope({})"
  });
  assert(unsafe.some((error) => error.includes("binding is incomplete")));
  assert(unsafe.some((error) => error.includes("shared platform tenant")));
});

test("Agent persistence, runtime accounting, and cleanup stay tenant-bound and fail closed", () => {
  const clean = agentTenantBindingContractErrors({
    agentTenantScopeHelper: [
      "export function requireAgentTenantScope() {}",
      "agent tenant context is required",
      "if (!organizationId || !spaceId) {}"
    ].join("\n"),
    agentTenantBoundModules: [{
      file: "platform_agent_store.ts",
      source: 'import { requireAgentTenantScope as platformTenantScope } from "./platform_agent_tenant_scope.js"; platformTenantScope(scope);'
    }],
    agentContextCompaction: [
      "interface Record extends PlatformTenantScope {}",
      "tenant: PlatformTenantScope",
      "persistence.loadAgentContextCompaction(namespace, jobId, tenant)"
    ].join("\n"),
    agentRuntime: [
      "const tenant = requireAgentTenantScope(request)",
      "agent provider usage namespace is required",
      "...tenant,"
    ].join("\n"),
    agentRunExecution: "...platformTenantScope(request as PlatformTenantScope)",
    agentSessionCleanupScheduler: "options.agents.cleanupSessions(request)",
    platformAgents: [
      'requireVerifiedAgentActor(request.actor, "session cleanup")',
      "storage: {",
      "namespace"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = agentTenantBindingContractErrors({
    agentTenantScopeHelper: "",
    agentTenantBoundModules: [{
      file: "platform_agent_store.ts",
      source: 'import { platformTenantScope } from "../tenancy/platform_tenant_scope.js"; platformTenantScope(scope);'
    }],
    agentContextCompaction: "loadCompaction(namespace, jobId)",
    agentRuntime: 'organizationId: storage.namespace ?? "default"',
    agentRunExecution: "runAgentWithToolRuntime(request)",
    agentSessionCleanupScheduler: 'const DEFAULT_AGENT_SESSION_CLEANUP_ACTOR = "agent-session-cleanup-scheduler";',
    platformAgents: 'stringValue(request.actor, "agent-session-cleanup")'
  });
  assert(unsafe.some((error) => error.includes("fail-closed Agent tenant resolution")));
  assert(unsafe.some((error) => error.includes("must not import the defaulting")));
  assert(unsafe.some((error) => error.includes("tenant-bound compaction storage")));
  assert(unsafe.some((error) => error.includes("must not fabricate tenant")));
  assert(unsafe.some((error) => error.includes("published function runs must forward")));
  assert(unsafe.some((error) => error.includes("explicit audited actor")));
});

test("AIP and Control Panel tenant-sensitive operations fail closed", () => {
  const clean = controlPlaneTenantBindingContractErrors({
    aipControlRuntime: [
      "function requireAipTenantScope() {}",
      "requires explicit organizationId and spaceId",
      "tenant: PlatformTenantScope;",
      "recordId: aipControlNamespace(storage)"
    ].join("\n"),
    controlPanelRuntime: [
      "function requireControlPanelTenantScope() {}",
      "function requireBoundControlPanelTenant() {}",
      "requires a tenant-bound service",
      "requires explicit organizationId and spaceId"
    ].join("\n"),
    aipTenantConsumers: [{
      file: "consumer.ts",
      source: "createAipLlmProviderConfig({ tenant: request })"
    }]
  });
  assert.deepEqual(clean, []);

  const unsafe = controlPlaneTenantBindingContractErrors({
    aipControlRuntime: [
      "platformTenantScope({})",
      'recordId: storage.namespace ?? "default"',
      "tenant: PlatformTenantScope = {}"
    ].join("\n"),
    controlPanelRuntime: "platformTenantScope({})",
    aipTenantConsumers: [{
      file: "consumer.ts",
      source: "createAipEmbeddingProviderConfig({ actor })"
    }]
  });
  assert(unsafe.some((error) => error.includes("aip_control.ts: fail-closed")));
  assert(unsafe.some((error) => error.includes("must not use a default")));
  assert(unsafe.some((error) => error.includes("control_panel.ts: fail-closed")));
  assert(unsafe.some((error) => error.includes("must forward an explicit tenant")));
});

test("Aliyun authentication cookies must match the public transport", () => {
  const clean = aliyunAuthTransportContractErrors({
    compose: [
      "services:",
      "  foundry-platform-app:",
      "    environment:",
      "      PLATFORM_AUTH_COOKIE_SECURE: ${PLATFORM_AUTH_COOKIE_SECURE:?required}"
    ].join("\n"),
    envExample: "PLATFORM_AUTH_COOKIE_SECURE=false\n",
    verifier: [
      "case \"$origin\" in",
      "  http://*) expected_secure=false ;;",
      "  https://*) expected_secure=true ;;",
      "esac",
      "echo 'PLATFORM_AUTH_COOKIE_SECURE must occur exactly once'",
      "status_url=\"${origin%/}/api/v1/auth/status\"",
      "ready_url=\"${origin%/}/api/ready\"",
      "grep '\"secure\"'",
      "curl -fsS --connect-timeout 10 --max-time 20"
    ].join("\n")
  });
  assert.deepEqual(clean, []);

  const unsafe = aliyunAuthTransportContractErrors({
    compose: "PLATFORM_AUTH_COOKIE_SECURE: ${PLATFORM_AUTH_COOKIE_SECURE:-false}",
    envExample: "",
    verifier: ""
  });
  assert(unsafe.some((error) => error.includes("explicit required deployment binding")));
  assert(unsafe.some((error) => error.includes("must not use a silent default")));
  assert(unsafe.some((error) => error.includes("must be documented exactly once")));
  assert(unsafe.some((error) => error.includes("verification is incomplete")));
});

test("cloud infrastructure credentials require staged file secrets", () => {
  const compose = [
    "services:",
    "  postgres:",
    "    environment:",
    "      POSTGRES_PASSWORD_FILE: /run/secrets/platform_postgres_password",
    "  milvus-minio:",
    "    environment:",
    "      MINIO_ROOT_USER_FILE: /run/secrets/milvus_minio_access_key",
    "      MINIO_ROOT_PASSWORD_FILE: /run/secrets/milvus_minio_secret_key",
    "  milvus-standalone:",
    "    command:",
    '      - export MINIO_ACCESS_KEY_ID=\"$$(cat /run/secrets/milvus_minio_access_key)\"; export MINIO_SECRET_ACCESS_KEY=\"$$(cat /run/secrets/milvus_minio_secret_key)\"; exec milvus run standalone',
    "  foundry-platform-app:",
    "    command: [\"node\", \"--env-file=/run/secrets/platform_app_env\", \"--env-file=/run/secrets/platform_admin_env\", \"build/apps/api/src/server.js\"]",
    "    secrets:",
    "      - platform_app_env",
    "      - platform_admin_env",
    "secrets:",
    "  platform_app_env:",
    "    file: ./.env.docker",
    "  platform_admin_env:",
    "    file: ./.env.admin",
    "  platform_postgres_password:",
    "    file: ./.secrets/platform/platform_postgres_password",
    "  milvus_minio_access_key:",
    "    file: ./.secrets/platform/milvus_minio_access_key",
    "  milvus_minio_secret_key:",
    "    file: ./.secrets/platform/milvus_minio_secret_key"
  ].join("\n");
  assert.deepEqual(cloudComposeSecretContractErrors("deployment/cloud.yml", compose), []);

  const unsafe = cloudComposeSecretContractErrors(
    "deployment/cloud.yml",
    "      POSTGRES_PASSWORD: ${PLATFORM_POSTGRES_PASSWORD:?required}"
  );
  assert(unsafe.some((error) => error.includes("file-secret contract is incomplete")));
  assert(unsafe.some((error) => error.includes("must not persist")));
  assert(unsafe.some((error) => error.includes("secret-env file contract is incomplete")));
});

test("database migration containers use two minimal password files", () => {
  const compose = [
    "services:",
    "  foundry-platform-db-migrate:",
    "    environment:",
    "      PLATFORM_POSTGRES_HOST: postgres",
    "      PLATFORM_POSTGRES_PASSWORD_FILE: /run/secrets/platform_postgres_password",
    "      PLATFORM_POSTGRES_APP_PASSWORD_FILE: /run/secrets/platform_postgres_app_password",
    "secrets:",
    "  platform_postgres_password:",
    "    file: ./.secrets/platform/platform_postgres_password",
    "  platform_postgres_app_password:",
    "    file: ./.secrets/platform/platform_postgres_app_password"
  ].join("\n");
  const errors = [];
  checkComposeMigrationSecrets("deployment/cloud.yml", compose, errors);
  assert.deepEqual(errors, []);

  const unsafe = [];
  checkComposeMigrationSecrets(
    "deployment/cloud.yml",
    [
      "services:",
      "  foundry-platform-db-migrate:",
      "    environment:",
      "      FOUNDRY_MIGRATION_DATABASE_URL: postgresql://plain-text",
      "secrets:",
      "  platform_postgres_password:",
      "    file: ./.secrets/platform/platform_postgres_password",
      "  platform_postgres_app_password:",
      "    file: ./.secrets/platform/platform_postgres_app_password"
    ].join("\n"),
    unsafe
  );
  assert(unsafe.some((error) => error.includes("must not persist")));
});

test("local application secrets load from required files instead of Docker Config.Env", () => {
  const compose = [
    "services:",
    "  foundry-platform-app:",
    "    command:",
    "      - node",
    "      - --env-file=/run/secrets/platform_app_env",
    "      - --env-file=/run/secrets/platform_app_runtime_env",
    "      - build/apps/api/src/server.js",
    "    secrets:",
    "      - platform_app_env",
    "      - platform_app_runtime_env",
    "secrets:",
    "  platform_app_env:",
    "    file: ./.env.docker",
    "  platform_app_runtime_env:",
    "    file: ./.platform/docker-secrets/platform_app_runtime.env"
  ].join("\n");
  assert.deepEqual(localComposeApplicationSecretContractErrors("compose.yaml", compose), []);

  const unsafe = compose.replace(
    "    secrets:",
    "    environment:\n      FOUNDRY_DATABASE_URL: postgresql://secret\n    secrets:"
  );
  assert(localComposeApplicationSecretContractErrors("compose.yaml", unsafe)
    .some((error) => error.includes("not Docker Config.Env")));
});

test("migration secret resolver remains bounded, unambiguous, and included in the runtime image", () => {
  const errors = migrationSecretResolverContractErrors({
    resolver: [
      "lstat",
      "isSymbolicLink()",
      "MAX_SECRET_BYTES",
      "FOUNDRY_MIGRATION_DATABASE_URL_FILE",
      "PLATFORM_POSTGRES_PASSWORD_FILE",
      "PLATFORM_POSTGRES_APP_PASSWORD_FILE",
      "mutually exclusive",
      "encodeURIComponent"
    ].join("\n"),
    migrator: [
      'from "./foundry_platform_db_secret_config.mjs"',
      "resolveMigrationDatabaseConfig(process.env)",
      "runtimePassword"
    ].join("\n"),
    dockerfile: "COPY tools/database/foundry_platform_db_secret_config.mjs ./tools/database/foundry_platform_db_secret_config.mjs"
  });
  assert.deepEqual(errors, []);
  assert(migrationSecretResolverContractErrors({ resolver: "", migrator: "", dockerfile: "" }).length > 0);
});

test("dependency security override keeps Monaco on its current version while replacing vulnerable DOMPurify", () => {
  assert.deepEqual(dependencySecurityOverrideErrors({
    packageJson: { overrides: { dompurify: "3.4.14" } },
    lockJson: { packages: { "node_modules/dompurify": { version: "3.4.14" } } }
  }), []);
  assert.deepEqual(dependencySecurityOverrideErrors({
    packageJson: { overrides: { dompurify: "3.5.0" } },
    lockJson: { packages: { "node_modules/dompurify": { version: "3.5.0" } } }
  }), []);
  assert.equal(dependencySecurityOverrideErrors({
    packageJson: { overrides: { dompurify: "3.4.12" } },
    lockJson: { packages: { "node_modules/dompurify": { version: "3.4.12" } } }
  }).length, 2);
});

test("container image security contract requires attestations, SBOM, fixable-CVE gating, and runtime reduction", () => {
  const valid = {
    dockerfile: [
      "rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack",
      "find / -xdev -type f",
      "-exec chmod a-s"
    ].join("\n"),
    packageJson: [
      '"docker:build": "docker build --sbom=true --provenance=mode=max',
      '"docker:image:security": "powershell -NoProfile -ExecutionPolicy Bypass -File tools/deployment/check_container_image_security.ps1"'
    ].join("\n"),
    checker: [
      "docker scout sbom --format spdx",
      "docker scout cves --format sarif",
      "--only-fixed --only-severity critical,high --exit-code",
      "local://$Image"
    ].join("\n"),
    compose: "sbom: true\nprovenance: mode=max"
  };
  assert.deepEqual(containerImageSecurityContractErrors(valid), []);
  assert(containerImageSecurityContractErrors({
    dockerfile: "",
    packageJson: "",
    checker: "",
    compose: ""
  }).length >= 9);
});

test("cloud secret staging requires private ownership, modes, and strict env keys", () => {
  const valid = [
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
    'chmod 700 \"$secret_dir\"',
    'chmod 600 \"$secret_dir/$name\"',
    "must occur exactly once with a non-empty single-line value",
    'stat -c %u \"$secret_dir/$name\"',
    'stat -c %a \"$secret_dir/$name\"'
  ].join("\n");
  assert.deepEqual(cloudSecretStagerContractErrors(valid), []);
  assert(cloudSecretStagerContractErrors("set -eu").length > 0);
});

test("Aliyun releases keep destructive database modes and runtime verification fail closed", () => {
  const valid = [
    "code-only|restore-local|rebuild-empty",
    "REBUILD_EMPTY_DATABASE",
    "DISCARD_ROLLBACK",
    "flock -n 9",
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
  ].join("\n");
  assert.deepEqual(aliyunReleaseContractErrors(valid), []);
  assert(aliyunReleaseContractErrors("code-only").length > 0);
});

test("cloud runbooks upload, stage, and verify file secrets before startup", () => {
  const valid = [
    "deployment\\stage_cloud_compose_secrets.sh",
    "chmod 700 stage_cloud_compose_secrets.sh",
    "./stage_cloud_compose_secrets.sh compose.env .secrets/platform",
    'test \"$(stat -c %a .secrets/platform)\" = 700',
    "chmod 600 compose.env .env.docker .env.admin",
    "--env-file",
    "Docker `Config.Env`",
    "PLATFORM_POSTGRES_PASSWORD",
    "PLATFORM_POSTGRES_APP_PASSWORD",
    "MILVUS_MINIO_ACCESS_KEY",
    "MILVUS_MINIO_SECRET_KEY"
  ].join("\n");
  assert.deepEqual(cloudSecretRunbookContractErrors("DEPLOY_FOR_CLOUD.md", valid), []);
  assert(cloudSecretRunbookContractErrors("DEPLOY_FOR_CLOUD.md", "docker compose up").length > 0);
});

test("cloud map runtime requires a catalog-complete preflight binding", () => {
  const errors = [];
  checkComposeCloudMapRuntime("deployment/cloud.yml", [
    "services:",
    "  foundry-platform-map-preflight:",
    "    command: [platform_map_runtime_preflight.js]",
    "    environment:",
    "      PLATFORM_MARTIN_BASE_URL: ${PLATFORM_MARTIN_BASE_URL:?required}",
    '    restart: "no"',
    "  foundry-platform-app:",
    "    depends_on:",
    "      foundry-platform-map-preflight:",
    "        condition: service_completed_successfully",
    "    environment:",
    "      PLATFORM_MARTIN_BASE_URL: ${PLATFORM_MARTIN_BASE_URL:?required}"
  ].join("\n"), errors);
  assert.deepEqual(errors, []);

  const unsafe = [];
  checkComposeCloudMapRuntime("deployment/cloud.yml", [
    "services:",
    "  foundry-platform-app:",
    "    environment:",
    "      PLATFORM_MARTIN_BASE_URL: ${PLATFORM_MARTIN_BASE_URL:-http://127.0.0.1:3001}"
  ].join("\n"), unsafe);
  assert(unsafe.some((error) => error.includes("binding is incomplete")));
  assert(unsafe.some((error) => error.includes("fail closed")));
});

test("standalone Simulation Worker deployment requires least-privilege API isolation and supervision", () => {
  const errors = [];
  checkComposeSimulationWorker("compose.yaml", [
    "services:",
    "  simulation-worker:",
    '    profiles: ["simulation-workers"]',
    "    command: simulation_worker_maritime_process.js",
    '    PLATFORM_SIMULATION_WORKER_API_KEY: ""',
    "    PLATFORM_SIMULATION_WORKER_API_KEY_FILE: /run/secrets/simulation-worker-api-key",
    "    source: ${PLATFORM_SIMULATION_WORKER_API_KEY_FILE_HOST:-secret}",
    "    PLATFORM_SIMULATION_WORKER_API_BASE:",
    "    PLATFORM_SIMULATION_WORKER_POOL_ID:",
    "    PLATFORM_SIMULATION_WORKER_VERSION:",
    "    PLATFORM_SIMULATION_WORKER_PROJECT_ID:",
    "    PLATFORM_SIMULATION_WORKER_MAX_BACKOFF_MS:",
    "    healthcheck: http://127.0.0.1:8792/readyz",
    "    restart: unless-stopped"
  ].join("\n"), errors);
  assert.deepEqual(errors, []);

  const unsafe = [];
  checkComposeSimulationWorker("compose.yaml", "  simulation-worker:\n    env_file: .env.docker\n    PLATFORM_AUTH_DEV_ADMIN_PASSWORD: unsafe\n    DATABASE_URL: postgres://internal", unsafe);
  assert.equal(unsafe.some((error) => error.includes("dedicated service-account")), true);
  assert.equal(unsafe.some((error) => error.includes("not a database connection")), true);
  assert.equal(unsafe.some((error) => error.includes("must not inherit")), true);

  const fixedName = [];
  checkComposeSimulationWorker("compose.yaml", [
    "  simulation-worker:",
    "    container_name: singleton-worker"
  ].join("\n"), fixedName);
  assert.equal(fixedName.some((error) => error.includes("horizontally scalable")), true);
});

test("fleet sampler deployment requires a supervised least-privilege profile", () => {
  const errors = [];
  checkComposeSimulationFleetSampler("compose.yaml", [
    "services:",
    "  simulation-worker-fleet-sampler:",
    '    profiles: ["simulation-ops"]',
    "    command: simulation_worker_fleet_sampler_process.js",
    '    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY: ""',
    "    PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE: /run/secrets/simulation-fleet-sampler-api-key",
    "    source: ${PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE_HOST:-secret}",
    "    PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE:",
    "    PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS:",
    "    PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT:",
    "    PLATFORM_SIMULATION_FLEET_SAMPLER_MAX_BACKOFF_MS:",
    "    PLATFORM_SIMULATION_FLEET_METRICS_ALLOWED_ORIGINS:",
    "    healthcheck: http://127.0.0.1:8791/readyz",
    "    restart: unless-stopped"
  ].join("\n"), errors);
  assert.deepEqual(errors, []);

  const unsafe = [];
  checkComposeSimulationFleetSampler("compose.yaml", [
    "  simulation-worker-fleet-sampler:",
    "    env_file: .env.docker",
    "    PLATFORM_AUTH_DEV_ADMIN_PASSWORD: unsafe"
  ].join("\n"), unsafe);
  assert.equal(unsafe.some((error) => error.includes("dedicated service-account")), true);
  assert.equal(unsafe.some((error) => error.includes("deployment is incomplete")), true);
  assert.equal(unsafe.some((error) => error.includes("must not inherit")), true);

  const databaseCoupled = [];
  checkComposeSimulationFleetSampler("compose.yaml", [
    "  simulation-worker-fleet-sampler:",
    "    FOUNDRY_DATABASE_URL: postgresql://internal"
  ].join("\n"), databaseCoupled);
  assert.equal(databaseCoupled.some((error) => error.includes("governed API")), true);

  const fixedName = [];
  checkComposeSimulationFleetSampler("compose.yaml", [
    "  simulation-worker-fleet-sampler:",
    "    container_name: singleton-sampler"
  ].join("\n"), fixedName);
  assert.equal(fixedName.some((error) => error.includes("horizontally scalable")), true);
});

test("local compose ports default to loopback bindings", () => {
  const errors = [];
  checkLocalComposeLoopbackBindings("compose.yaml", [
    "    ports:",
    '      - "${PLATFORM_BIND_HOST:-127.0.0.1}:${PLATFORM_POSTGRES_HOST_PORT:-5432}:5432"',
    '      - "${PLATFORM_REDIS_HOST_PORT:-6379}:6379"'
  ].join("\n"), errors);

  assert.deepEqual(errors, [
    "compose.yaml:3: published local service ports must default to PLATFORM_BIND_HOST=127.0.0.1"
  ]);
});

test("compose manifests require immutable digests for third-party image defaults", () => {
  const errors = [];
  checkComposeMutableImageTags("compose.yaml", [
    "services:",
    "  pinned:",
    `    image: ghcr.io/example/service:1.2.3@sha256:${"a".repeat(64)}`,
    "  mutable-latest:",
    "    image: ghcr.io/example/service:latest",
    "  mutable-version:",
    "    image: ghcr.io/example/service:1.2.3",
    "  required-release-image:",
    "    image: ${PLATFORM_IMAGE:?PLATFORM_IMAGE is required}",
    "  first-party-cad-release-image:",
    "    image: ${PLATFORM_CAD_CONNECTOR_IMAGE:-foundry-platform-cad-connector:latest}"
  ].join("\n"), errors);
  assert.deepEqual(errors, [
    "compose.yaml:5: third-party container image defaults must use an immutable sha256 digest",
    "compose.yaml:7: third-party container image defaults must use an immutable sha256 digest"
  ]);
});

test("local compose data services require generated credentials", () => {
  const errors = [];
  checkLocalComposeServiceCredentials("compose.yaml", [
    "command: [redis-server]",
    "POSTGRES_PASSWORD: ${PLATFORM_MAP_POSTGRES_PASSWORD:-foundry_gotham_gis_change_me}",
    "PLATFORM_REDIS_URL: redis://redis:6379/0"
  ].join("\n"), errors);
  assert.equal(errors.length, 8);

  const cleanErrors = [];
  checkLocalComposeServiceCredentials("compose.yaml", [
    'command: ["redis-server", "/run/secrets/platform_redis_config"]',
    "platform_redis_config",
    "platform_redis_password",
    "cat /run/secrets/platform_redis_password",
    "POSTGRES_PASSWORD_FILE: /run/secrets/platform_map_postgres_password",
    "platform_martin_database_url",
    "platform_martin_object_database_url"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("Martin publishes only governed functions without raw-table bounds scans", () => {
  const errors = [];
  checkMartinPublicationBoundary("compose.yaml", "  martin:\n    command: [postgresql://raw]", "auto_bounds: quick\ntables: true", errors);
  assert(errors.some((error) => error.includes("governed read-only source configuration")));
  assert(errors.some((error) => error.includes("auto_bounds: skip")));
  assert(errors.some((error) => error.includes("tables: false")));

  const cleanErrors = [];
  checkMartinPublicationBoundary("compose.yaml", [
    "  martin:",
    '    command: ["/usr/local/bin/martin", "--config", "/config/martin-config.yaml"]',
    '    export MARTIN_DATABASE_URL="$$(cat /run/secrets/platform_martin_database_url)"',
    '    export MARTIN_OBJECT_DATABASE_URL="$$(cat /run/secrets/platform_martin_object_database_url)"',
    "    secrets: [platform_martin_database_url, platform_martin_object_database_url]",
    "    volumes:",
    "      - ./deployment/map-tiles/martin-config.yaml:/config/martin-config.yaml:ro"
  ].join("\n"), [
    "on_invalid: abort",
    "postgres:",
    "  connection_string: ${MARTIN_DATABASE_URL}",
    "  connection_string: ${MARTIN_OBJECT_DATABASE_URL}",
    "  auto_bounds: skip",
    "  auto_publish:",
    "    tables: false",
    "    functions:",
    '      source_id_format: "{function}"',
    "  platform_object_set_points:",
    "    schema: public",
    "    function: platform_object_set_points"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("compose manifests require non-default Milvus object storage credentials", () => {
  const errors = [];
  checkComposeObjectStorageCredentials("compose.yaml", [
    "MINIO_ROOT_USER: ${MILVUS_MINIO_ACCESS_KEY:-minioadmin}",
    "MINIO_ROOT_PASSWORD: ${MILVUS_MINIO_SECRET_KEY:-minioadmin}",
    "MINIO_ADDRESS: milvus-minio:9000"
  ].join("\n"), errors);
  assert.equal(errors.length, 5);
  assert.match(errors.at(-1), /must not fall back to public defaults/u);

  const cleanErrors = [];
  checkComposeObjectStorageCredentials("compose.yaml", [
    "MINIO_ROOT_USER_FILE: /run/secrets/milvus_minio_access_key",
    "MINIO_ROOT_PASSWORD_FILE: /run/secrets/milvus_minio_secret_key",
    'export MINIO_ACCESS_KEY_ID="$$(cat /run/secrets/milvus_minio_access_key)"',
    'export MINIO_SECRET_ACCESS_KEY="$$(cat /run/secrets/milvus_minio_secret_key)"',
    "file: ./.platform/docker-secrets/milvus_minio_access_key",
    "file: ./.platform/docker-secrets/milvus_minio_secret_key"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("compose long-running services require bounded configurable resources", () => {
  const errors = [];
  checkComposeResourceIsolation("compose.yaml", [
    "services:",
    "  postgres:",
    "    image: postgres",
    "    restart: unless-stopped",
    "  foundry-platform-db-migrate:",
    "    image: app",
    "    restart: \"no\"",
    "  milvus-standalone:",
    "    mem_limit: 0",
    "    cpus: ${PLATFORM_MILVUS_CPU_LIMIT:-0}",
    "    pids_limit: ${PLATFORM_MILVUS_PIDS_LIMIT:-0}"
  ].join("\n"), errors);
  assert.deepEqual(errors, [
    "compose.yaml: long-running service postgres must define a positive configurable mem_limit",
    "compose.yaml: long-running service postgres must define a positive configurable memswap_limit",
    "compose.yaml: long-running service postgres must define a positive configurable cpus",
    "compose.yaml: long-running service postgres must define a positive configurable pids_limit",
    "compose.yaml: long-running service milvus-standalone must define a positive configurable mem_limit",
    "compose.yaml: long-running service milvus-standalone must define a positive configurable memswap_limit",
    "compose.yaml: long-running service milvus-standalone must define a positive configurable cpus",
    "compose.yaml: long-running service milvus-standalone must define a positive configurable pids_limit"
  ]);

  const cleanErrors = [];
  checkComposeResourceIsolation("compose.yaml", [
    "services:",
    "  postgres:",
    "    mem_limit: ${PLATFORM_POSTGRES_MEMORY_LIMIT:-4g}",
    "    memswap_limit: ${PLATFORM_POSTGRES_MEMORY_LIMIT:-4g}",
    "    cpus: ${PLATFORM_POSTGRES_CPU_LIMIT:-4.0}",
    "    pids_limit: ${PLATFORM_POSTGRES_PIDS_LIMIT:-256}",
    "  foundry-platform-db-migrate:",
    "    image: app",
    "    restart: \"no\""
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("compose resource guardrails remain documented in the environment example", () => {
  const composeFiles = [{
    file: "compose.yaml",
    compose: [
      "mem_limit: ${PLATFORM_POSTGRES_MEMORY_LIMIT:-4g}",
      "cpus: ${PLATFORM_POSTGRES_CPU_LIMIT:-4.0}",
      "pids_limit: ${PLATFORM_POSTGRES_PIDS_LIMIT:-256}"
    ].join("\n")
  }];
  const errors = [];
  checkComposeResourceLimitDocumentation(composeFiles, [
    "PLATFORM_POSTGRES_MEMORY_LIMIT=4g",
    "# PLATFORM_POSTGRES_CPU_LIMIT=4.0"
  ].join("\n"), errors);
  assert.deepEqual(errors, [
    "compose.env.example: missing container resource guardrail PLATFORM_POSTGRES_PIDS_LIMIT"
  ]);

  const cleanErrors = [];
  checkComposeResourceLimitDocumentation(composeFiles, [
    "PLATFORM_POSTGRES_MEMORY_LIMIT=4g",
    "PLATFORM_POSTGRES_CPU_LIMIT=4.0",
    "PLATFORM_POSTGRES_PIDS_LIMIT=256"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("compose services use bounded local log rotation", () => {
  const errors = [];
  checkComposeLoggingIsolation("compose.yaml", [
    "services:",
    "  postgres:",
    "    image: postgres",
    "  foundry-platform-db-migrate:",
    "    logging: *other"
  ].join("\n"), errors);
  assert.deepEqual(errors, [
    "compose.yaml: shared container logging guardrail must define local driver",
    "compose.yaml: shared container logging guardrail must define bounded max-size",
    "compose.yaml: shared container logging guardrail must define bounded max-file",
    "compose.yaml: service postgres must use the shared bounded logging guardrail",
    "compose.yaml: service foundry-platform-db-migrate must use the shared bounded logging guardrail"
  ]);

  const cleanErrors = [];
  checkComposeLoggingIsolation("compose.yaml", [
    "x-platform-logging: &platform-logging",
    "  driver: local",
    "  options:",
    '    max-size: "${PLATFORM_CONTAINER_LOG_MAX_SIZE:-10m}"',
    '    max-file: "${PLATFORM_CONTAINER_LOG_MAX_FILES:-5}"',
    "services:",
    "  postgres:",
    "    logging: *platform-logging"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("compose services expose explicit readiness and workers wait for the ready API", () => {
  const errors = [];
  checkComposeReadinessContracts("compose.yaml", [
    "services:",
    "  foundry-platform-app:",
    "    healthcheck:",
    "      test: /api/health",
    "      interval: 15s",
    "      timeout: 5s",
    "      retries: 4",
    "  simulation-worker:",
    "    depends_on:",
    "      foundry-platform-app:",
    "        condition: service_started",
    "  model-runtime:",
    "    image: runtime"
  ].join("\n"), errors);
  assert(errors.some((error) => error.includes("foundry-platform-app must define an explicit readiness")));
  assert(errors.some((error) => error.includes("foundry-platform-app healthcheck must define start_period")));
  assert(errors.some((error) => error.includes("simulation-worker must wait")));
  assert(errors.some((error) => error.includes("model-runtime must define an explicit readiness")));

  const cleanErrors = [];
  checkComposeReadinessContracts("compose.yaml", [
    "services:",
    "  foundry-platform-app:",
    "    healthcheck:",
    "      test: /api/ready",
    "      interval: 15s",
    "      timeout: 5s",
    "      retries: 4",
    "      start_period: 30s",
    "  simulation-worker:",
    "    depends_on:",
    "      foundry-platform-app:",
    "        condition: service_healthy",
    "  model-runtime:",
    "    healthcheck:",
    "      test: 127.0.0.1:8801/health",
    "      interval: 15s",
    "      timeout: 5s",
    "      retries: 4",
    "      start_period: 10s"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("compose networks isolate workers from the data and map planes", () => {
  const errors = [];
  checkComposeNetworkIsolation("compose.yaml", [
    "services:",
    "  postgres:",
    "    networks: default",
    "  simulation-worker:",
    "    networks: *platform-data-networks",
    "  foundry-platform-app:",
    "    network_mode: host"
  ].join("\n"), errors);
  assert(errors.some((error) => error.includes("segmented container network contract")));
  assert(errors.some((error) => error.includes("postgres must use platform-data-networks")));
  assert(errors.some((error) => error.includes("simulation-worker must use platform-edge-networks")));
  assert(errors.some((error) => error.includes("host networking")));

  const cleanErrors = [];
  checkComposeNetworkIsolation("compose.yaml", [
    "x-platform-data-networks: &platform-data-networks",
    "  - platform-data",
    "x-platform-edge-networks: &platform-edge-networks",
    "  - platform-edge",
    "x-platform-app-networks: &platform-app-networks",
    "  - platform-edge",
    "  - platform-data",
    "services:",
    "  postgres:",
    "    networks: *platform-data-networks",
    "  simulation-worker:",
    "    networks: *platform-edge-networks",
    "  foundry-platform-app:",
    "    networks: *platform-app-networks",
    "networks:",
    "  platform-edge:",
    "    driver: bridge",
    "  platform-data:",
    "    driver: bridge",
    "    internal: true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("safe local infrastructure services run without root or ambient capabilities", () => {
  const errors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  redis:",
    "    user: root",
    "  martin:",
    "    read_only: false"
  ].join("\n"), errors);
  assert.equal(errors.length, 8);

  const cleanErrors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  redis:",
    "    user: redis",
    "    read_only: true",
    "    cap_drop:",
    "      - ALL",
    "    security_opt:",
    "      - no-new-privileges:true",
    "  martin:",
    '    user: "10001:10001"',
    "    read_only: true",
    "    cap_drop:",
    "      - ALL",
    "    security_opt:",
    "      - no-new-privileges:true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("application containers enforce a non-root immutable runtime boundary", () => {
  const errors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  foundry-platform-app:",
    "    user: root",
    "    read_only: false"
  ].join("\n"), errors);
  assert.equal(errors.length, 5);

  const cleanErrors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  foundry-platform-app:",
    '    user: "${PLATFORM_APP_RUNTIME_USER:-1000:1000}"',
    "    read_only: true",
    "    tmpfs:",
    "      - /tmp:rw,noexec,nosuid,nodev,size=${PLATFORM_APP_TMPFS_SIZE:-128m}",
    "    cap_drop:",
    "      - ALL",
    "    security_opt:",
    "      - no-new-privileges:true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("PostgreSQL entrypoint services disable privilege escalation after dropping to their runtime user", () => {
  const errors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  postgres:",
    "    image: postgis/postgis",
    "  map-postgis:",
    "    image: postgis/postgis"
  ].join("\n"), errors);
  assert(errors.some((error) => error.includes("service postgres must disable privilege escalation")));
  assert(errors.some((error) => error.includes("service map-postgis must disable privilege escalation")));

  const cleanErrors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  postgres:",
    "    security_opt:",
    "      - no-new-privileges:true",
    "  map-postgis:",
    "    security_opt:",
    "      - no-new-privileges:true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("MinIO uses a networkless bounded ownership initializer before non-root startup", () => {
  const errors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  milvus-minio:",
    "    user: root"
  ].join("\n"), errors);
  assert(errors.some((error) => error.includes("requires a volume ownership initializer")));
  assert(errors.some((error) => error.includes("service milvus-minio must enforce non-root user")));

  const cleanErrors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  milvus-minio-permissions:",
    '    user: "0:0"',
    '    command: ["chown -R 10001:10001 /data"]',
    "    volumes:",
    "      - foundry_platform_milvus_minio:/data",
    "    network_mode: none",
    "    read_only: true",
    "    cap_drop:",
    "      - ALL",
    "    cap_add:",
    "      - CHOWN",
    "      - DAC_READ_SEARCH",
    "    security_opt:",
    "      - no-new-privileges:true",
    '    restart: "no"',
    "  milvus-minio:",
    '    user: "10001:10001"',
    '    command: minio server /data --console-address ":9001"',
    "    volumes:",
    "      - foundry_platform_milvus_minio:/data",
    "    depends_on:",
    "      milvus-minio-permissions:",
    "        condition: service_completed_successfully",
    "    read_only: true",
    "    cap_drop:",
    "      - ALL",
    "    security_opt:",
    "      - no-new-privileges:true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("etcd uses a networkless bounded ownership initializer before non-root startup", () => {
  const errors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  milvus-etcd:",
    "    user: root"
  ].join("\n"), errors);
  assert(errors.some((error) => error.includes("etcd non-root runtime requires a volume ownership initializer")));
  assert(errors.some((error) => error.includes("service milvus-etcd must enforce non-root user")));

  const cleanErrors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  milvus-etcd-permissions:",
    '    user: "0:0"',
    '    command: ["chown -R 10002:10002 /etcd"]',
    "    network_mode: none",
    "    read_only: true",
    "    cap_drop:",
    "      - ALL",
    "    cap_add:",
    "      - CHOWN",
    "      - DAC_READ_SEARCH",
    "    security_opt:",
    "      - no-new-privileges:true",
    '    restart: "no"',
    "  milvus-etcd:",
    '    user: "10002:10002"',
    "    depends_on:",
    "      milvus-etcd-permissions:",
    "        condition: service_completed_successfully",
    "    read_only: true",
    "    cap_drop:",
    "      - ALL",
    "    security_opt:",
    "      - no-new-privileges:true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("Milvus preserves its official seccomp compatibility while dropping ambient capabilities", () => {
  const errors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  milvus-standalone:",
    '    command: ["milvus", "run", "standalone"]',
    "    security_opt:",
    "      - seccomp:unconfined"
  ].join("\n"), errors);
  assert(errors.some((error) => error.includes("all Linux capabilities dropped")));
  assert(errors.some((error) => error.includes("privilege escalation disabled")));

  const cleanErrors = [];
  checkComposeLeastPrivilegeRuntime("compose.yaml", [
    "services:",
    "  milvus-standalone:",
    '    command: ["milvus", "run", "standalone"]',
    "    cap_drop:",
    "      - ALL",
    "    security_opt:",
    "      - seccomp:unconfined",
    "      - no-new-privileges:true"
  ].join("\n"), cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("package installs default to the official npm registry", () => {
  const errors = [];
  checkPackageRegistryTrust({
    npmrc: "registry=https://registry.npmmirror.com\n",
    dockerfile: "FROM node:22-bookworm-slim AS runtime\nARG NPM_CONFIG_REGISTRY=https://registry.npmmirror.com",
    dockerignore: "node_modules\n",
    packageLock: {
      packages: {
        "node_modules/example": {
          version: "1.0.0",
          resolved: "https://registry.npmmirror.com/example/-/example-1.0.0.tgz"
        }
      }
    }
  }, errors);
  assert(errors.some((error) => error.includes("official npm registry")));
  assert(errors.some((error) => error.includes("omit registry tarball URLs")));
  assert(errors.some((error) => error.includes("immutable multi-platform digest")));
  assert(errors.some((error) => error.includes("registry tarball URLs must be omitted")));
  assert(errors.some((error) => error.includes("integrity digest")));
  assert(errors.some((error) => error.includes("build context must exclude")));

  const cleanErrors = [];
  const digest = "a".repeat(64);
  checkPackageRegistryTrust({
    npmrc: "registry=https://registry.npmjs.org/\nomit-lockfile-registry-resolved=true\n",
    dockerfile: [
      `FROM node:22-bookworm-slim@sha256:${digest} AS deps`,
      "ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/",
      `FROM node:22-bookworm-slim@sha256:${digest} AS runtime`,
      "ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/"
    ].join("\n"),
    dockerignore: [".env.*", "compose.env", ".secrets", ".platform"].join("\n"),
    packageLock: {
      packages: {
        "": { name: "root" },
        "node_modules/example": { version: "1.0.0", integrity: "sha512-example" }
      }
    }
  }, cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("PostgreSQL backups require authenticated encryption and cleanup", () => {
  const errors = [];
  checkBackupEncryptionContract({ backupScript: "pg_dump", restoreScript: "pg_restore", packageJson: "{}" }, errors);
  assert.ok(errors.some((error) => error.includes("encrypted backup contract is incomplete")));
  assert.ok(errors.some((error) => error.includes("encrypted restore contract is incomplete")));
  assert.ok(errors.some((error) => error.includes("backup lifecycle must resolve the repository root")));
  assert.ok(errors.some((error) => error.includes("backup protection command is missing")));

  const cleanErrors = [];
  checkBackupEncryptionContract({
    backupScript: [
      "PLATFORM_BACKUP_ENCRYPTION_KEY",
      '$filename = "$plainFilename.enc"',
      "platform_backup_crypto.mjs encrypt",
      "Remove-Item -LiteralPath $plainHostPath",
      'Join-Path $PSScriptRoot "..\\.."'
    ].join("\n"),
    restoreScript: [
      "PLATFORM_BACKUP_ENCRYPTION_KEY",
      "platform_backup_crypto.mjs decrypt",
      "Remove-Item -LiteralPath $plainHostPath",
      "\\.dump(?:\\.enc)?",
      'Join-Path $PSScriptRoot "..\\.."'
    ].join("\n"),
    packageJson: [
      '"docker:backup:crypto:test": "node --test tools/database/platform_backup_crypto.test.mjs"',
      '"docker:backup:contract:test": "node --test tools/database/check_foundry_platform_db_backup_scripts.test.mjs tools/database/platform_backup_crypto.test.mjs tools/database/platform_postgres_backup_continuity.test.mjs"',
      '"docker:backup:status": "npx tsx tools/database/check_foundry_platform_postgres_backups.ts"',
      '"docker:backup:status:strict": "npx tsx tools/database/check_foundry_platform_postgres_backups.ts --strict"',
      '"docker:backup:status:test": "npx tsx --test tools/database/check_foundry_platform_postgres_backups.test.ts apps/api/src/platform/governed-tasks/platform_postgres_backup_inventory.test.ts"',
      '"docker:backup:retention": "powershell -NoProfile -ExecutionPolicy Bypass -File tools/database/maintain_postgres_backups.ps1"'
    ].join("\n")
  }, cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("API runtime shared entrypoints require executable source bridges", () => {
  const errors = [];
  checkApiRuntimeSharedEntrypointPaths({
    "#shared/notepad-ai": ["packages/shared/dist/notepad_ai.d.ts"]
  }, errors);
  assert.deepEqual(errors, [
    "apps/api/tsconfig.json: compilerOptions.paths.#shared/notepad-ai must use runtime-safe source bridge apps/api/src/shared/notepad_ai.ts"
  ]);

  const cleanErrors = [];
  checkApiRuntimeSharedEntrypointPaths({
    "#shared/notepad-ai": ["apps/api/src/shared/notepad_ai.ts"]
  }, cleanErrors);
  assert.deepEqual(cleanErrors, []);
});

test("development runtime contracts require one canonical managed lifecycle", () => {
  const rootScripts = Object.fromEntries(["Start", "Stop", "Restart", "Status"].map((action) => [
    `runtime:dev:${action.toLowerCase()}`,
    `powershell -File tools/deployment/manage_development_runtime.ps1 -Action ${action}`
  ]));
  const manager = [
    'ValidateSet("Start", "Stop", "Restart", "Status")',
    "docker compose stop foundry-platform-app",
    "docker compose up -d postgres redis milvus-etcd milvus-minio milvus-standalone",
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
    "state.json",
    "Wait-HttpReady -Url $apiReadyUrl",
    'Write-RuntimeMessage "starting Vite"'
  ].join("\n");
  const documentation = ["start", "status", "restart", "stop"]
    .map((action) => `npm run runtime:dev:${action}`)
    .join("\n");
  assert.deepEqual(developmentRuntimeContractErrors({
    rootScripts,
    manager,
    watchdog: "manage_development_runtime.ps1",
    documentation
  }), []);
});

test("development runtime contracts require serialized mutations and status state reconciliation", () => {
  const errors = developmentRuntimeContractErrors({
    rootScripts: Object.fromEntries(["Start", "Stop", "Restart", "Status"].map((action) => [
      `runtime:dev:${action.toLowerCase()}`,
      `powershell -File tools/deployment/manage_development_runtime.ps1 -Action ${action}`
    ])),
    manager: [
      'ValidateSet("Start", "Stop", "Restart", "Status")',
      "docker compose stop foundry-platform-app",
      "docker compose up -d postgres redis milvus-etcd milvus-minio milvus-standalone",
      "start_foundry_platform_api.mjs",
    '$apiEntrypoint = Join-Path $root "tools\\deployment\\start_foundry_platform_api.mjs"',
    '([regex]::Escape($normalizedRoot) + "/tools/deployment/start_foundry_platform_api\\.mjs")',
      "node_modules\\vite\\bin\\vite.js",
      "Assert-ManagedPortOwner",
      "Assert-NoManagedProcessOrphans",
      "Archive-RuntimeLog",
      "/api/ready",
      "check_docker_runtime.ps1",
      "state.json",
      "Wait-HttpReady -Url $apiReadyUrl",
      'Write-RuntimeMessage "starting Vite"'
    ].join("\n"),
    watchdog: "manage_development_runtime.ps1",
    documentation: ["start", "status", "restart", "stop"].map((action) => `npm run runtime:dev:${action}`).join("\n")
  });
  assert(errors.some((error) => error.includes("Invoke-WithRuntimeMutationLock")));
  assert(errors.some((error) => error.includes("Write-DevelopmentRuntimeState")));
});

test("development runtime starts Vite only after API readiness", () => {
  const errors = developmentRuntimeContractErrors({
    rootScripts: Object.fromEntries(["Start", "Stop", "Restart", "Status"].map((action) => [
      `runtime:dev:${action.toLowerCase()}`,
      `powershell -File tools/deployment/manage_development_runtime.ps1 -Action ${action}`
    ])),
    manager: [
      'ValidateSet("Start", "Stop", "Restart", "Status")',
      "docker compose stop foundry-platform-app",
      "docker compose up -d postgres redis milvus-etcd milvus-minio milvus-standalone",
      "start_foundry_platform_api.mjs",
      "node_modules\\vite\\bin\\vite.js",
      "Assert-ManagedPortOwner",
      "Archive-RuntimeLog",
      "/api/ready",
      "check_docker_runtime.ps1",
      "state.json",
      'Write-RuntimeMessage "starting Vite"',
      "Wait-HttpReady -Url $apiReadyUrl"
    ].join("\n"),
    watchdog: "manage_development_runtime.ps1",
    documentation: ["start", "status", "restart", "stop"].map((action) => `npm run runtime:dev:${action}`).join("\n")
  });
  assert(errors.includes("tools/deployment/manage_development_runtime.ps1: API readiness must precede Vite startup so proxied traffic has a live owner"));
});

test("development runtime binds API identity to the workspace and audits orphan processes", () => {
  const errors = developmentRuntimeContractErrors({
    rootScripts: Object.fromEntries(["Start", "Stop", "Restart", "Status"].map((action) => [
      `runtime:dev:${action.toLowerCase()}`,
      `powershell -File tools/deployment/manage_development_runtime.ps1 -Action ${action}`
    ])),
    manager: [
      'ValidateSet("Start", "Stop", "Restart", "Status")',
      "docker compose stop foundry-platform-app",
      "docker compose up -d postgres redis milvus-etcd milvus-minio milvus-standalone",
      "start_foundry_platform_api.mjs",
      "node_modules\\vite\\bin\\vite.js",
      "Assert-ManagedPortOwner",
      "Archive-RuntimeLog",
      "/api/ready",
      "check_docker_runtime.ps1",
      "state.json",
      'Write-RuntimeMessage "starting Vite"',
      "Wait-HttpReady -Url $apiReadyUrl"
    ].join("\n"),
    watchdog: "manage_development_runtime.ps1",
    documentation: ["start", "status", "restart", "stop"].map((action) => `npm run runtime:dev:${action}`).join("\n")
  });

  assert(errors.some((error) => error.includes("$apiEntrypoint")));
  assert(errors.some((error) => error.includes("$normalizedRoot")));
  assert(errors.some((error) => error.includes("Assert-NoManagedProcessOrphans")));
});

test("development runtime preserves the previous process logs before restart", () => {
  const errors = developmentRuntimeContractErrors({
    rootScripts: Object.fromEntries(["Start", "Stop", "Restart", "Status"].map((action) => [
      `runtime:dev:${action.toLowerCase()}`,
      `powershell -File tools/deployment/manage_development_runtime.ps1 -Action ${action}`
    ])),
    manager: [
      'ValidateSet("Start", "Stop", "Restart", "Status")',
      "docker compose stop foundry-platform-app",
      "docker compose up -d postgres redis milvus-etcd milvus-minio milvus-standalone",
      "start_foundry_platform_api.mjs",
      "node_modules\\vite\\bin\\vite.js",
      "Assert-ManagedPortOwner",
      "/api/ready",
      "check_docker_runtime.ps1",
      "state.json",
      "Wait-HttpReady -Url $apiReadyUrl",
      'Write-RuntimeMessage "starting Vite"'
    ].join("\n"),
    watchdog: "manage_development_runtime.ps1",
    documentation: ["start", "status", "restart", "stop"].map((action) => `npm run runtime:dev:${action}`).join("\n")
  });
  assert(errors.includes("tools/deployment/manage_development_runtime.ps1: managed development lifecycle must preserve Archive-RuntimeLog"));
});

test("development runtime contracts reject legacy or incomplete launchers", () => {
  const errors = developmentRuntimeContractErrors({
    rootScripts: {},
    manager: "",
    watchdog: "node build/apps/api/src/server.js",
    documentation: ""
  });
  assert(errors.some((error) => error.includes("runtime:dev:start")));
  assert(errors.some((error) => error.includes("legacy API build path")));
  assert(errors.some((error) => error.includes("runtime:dev:restart")));
});

test("local generated secret files use a fail-closed current-user ACL", () => {
  const cleanErrors = localSecretProtectionContractErrors({
    rootScripts: {
      "docker:secrets:protect": "powershell -File tools/deployment/protect_local_secret_files.ps1 -RequireAll"
    },
    initializer: [
      '& (Join-Path $PSScriptRoot "protect_local_secret_files.ps1") -Paths @(".env", ".env.docker", "compose.env") -RequireAll',
      "[System.Text.UTF8Encoding]::new($false)",
      "[System.IO.File]::WriteAllLines",
      "$protectSucceeded = $?"
    ].join("\n"),
    protector: [
      "$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name",
      "$current.AreAccessRulesProtected",
      "$currentRules.Count -eq 1",
      "$security.SetAccessRuleProtection($true, $false)",
      "$security.SetOwner($account)",
      'throw "Refusing to change ACL outside the allowed root"',
      'throw "Refusing to use a filesystem root as the secret ACL boundary"'
    ].join("\n")
  });
  assert.deepEqual(cleanErrors, []);

  const errors = localSecretProtectionContractErrors({
    rootScripts: {},
    initializer: "",
    protector: ""
  });
  assert(errors.some((error) => error.includes("docker:secrets:protect")));
  assert(errors.some((error) => error.includes("generated local secrets")));
  assert(errors.some((error) => error.includes("ACL contract is incomplete")));
});

test("Docker bundles default to redacted env files and protect explicit secret exports", () => {
  const cleanErrors = dockerBundleSecretContractErrors([
    "param([switch]$IncludeSecrets)",
    "if ($IncludeSecrets) {",
    "  stage_docker_secrets.ps1",
    "  Expected staged Docker secret file count",
    "  .platform\\docker-secrets",
    "  protect_local_secret_files.ps1 -AllowedRoot $OutputDir -RequireAll",
    "} else {",
    "  Copy-Item .env.docker.example",
    "  Copy-Item compose.env.example",
    "}"
  ].join("\n"));
  assert.deepEqual(cleanErrors, []);

  const errors = dockerBundleSecretContractErrors("Copy-Item compose.env");
  assert(errors.some((error) => error.includes("deployment bundle secret contract is incomplete")));
});

test("Docker secret files are staged and ACL-protected before Compose startup", () => {
  const cleanErrors = dockerSecretStagingContractErrors({
    rootScripts: { "docker:secrets:stage": "powershell -File tools/deployment/stage_docker_secrets.ps1" },
    initializer: "stage_docker_secrets.ps1",
    manager: "stage_docker_secrets.ps1",
    wrapper: "stage_docker_secrets.mjs\nplatform_postgres_app_password\nplatform_app_runtime.env\nprotect_local_secret_files.ps1\n$protectSucceeded = $?\n-AllowedRoot $resolvedOutputDir\n-RequireAll",
    stager: [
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
    ].join("\n"),
    runtimeChecker: [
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
    ].join("\n")
  });
  assert.deepEqual(cleanErrors, []);

  const errors = dockerSecretStagingContractErrors({
    rootScripts: {},
    initializer: "",
    manager: "",
    wrapper: "",
    stager: "",
    runtimeChecker: ""
  });
  assert(errors.some((error) => error.includes("docker:secrets:stage")));
  assert(errors.some((error) => error.includes("before Compose startup")));
  assert(errors.some((error) => error.includes("staged Docker secret contract is incomplete")));
  assert(errors.some((error) => error.includes("live file-secret verification is incomplete")));
});

async function writeJson(root, file, value) {
  await writeFile(join(root, file), `${JSON.stringify(value, null, 2)}\n`);
}

async function writeFixture(overrides = {}) {
  const root = await mkdtemp(join(tmpdir(), "foundry-config-check-"));
  await mkdir(join(root, "packages/shared"), { recursive: true });
  await mkdir(join(root, "apps/api"), { recursive: true });
  await mkdir(join(root, "apps/foundry-web"), { recursive: true });

  const sharedPaths = {
    "#shared": ["packages/shared/src/index.ts"],
    "#shared/ai": ["packages/shared/src/ai.ts"]
  };
  const apiPaths = {
    "#shared": ["packages/shared/dist/index.d.ts"],
    "#shared/ai": ["packages/shared/dist/ai.d.ts"]
  };
  const packageImports = {
    "#shared": {
      types: "@foundry-platform/shared",
      default: "@foundry-platform/shared"
    },
    "#shared/ai": {
      types: "@foundry-platform/shared/ai",
      default: "@foundry-platform/shared/ai"
    }
  };

  await writeJson(root, "packages/shared/package.json", {
    exports: {
      ".": {
        types: "./dist/index.d.ts",
        default: "./dist/index.js"
      },
      "./ai": {
        types: "./dist/ai.d.ts",
        default: "./dist/ai.js"
      }
    }
  });
  await writeJson(root, "package.json", {
    imports: {
      ...packageImports,
      "#shared/models": {
        types: "./packages/shared/src/models.ts",
        default: "./build/packages/shared/src/models.js"
      },
      ...overrides.rootImports
    }
  });
  await writeJson(root, "tsconfig.json", {
    compilerOptions: {
      paths: {
        ...sharedPaths,
        "#shared/models": ["packages/shared/src/models.ts"],
        ...overrides.rootPaths
      }
    }
  });
  await writeJson(root, "tsconfig.node.json", {
    compilerOptions: {
      paths: {
        ...sharedPaths,
        "#shared/models": ["packages/shared/src/models.ts"],
        ...overrides.nodePaths
      }
    }
  });
  await writeJson(root, "apps/api/package.json", {
    imports: {
      ...packageImports,
      ...overrides.apiImports
    }
  });
  await writeJson(root, "apps/api/tsconfig.json", {
    compilerOptions: {
      paths: {
        ...apiPaths,
        ...overrides.apiPaths
      }
    }
  });
  await writeJson(root, "apps/foundry-web/tsconfig.json", {
    compilerOptions: {
      paths: {
        ...sharedPaths,
        ...overrides.webPaths
      }
    }
  });
  await writeFile(
    join(root, "apps/foundry-web/vite.config.ts"),
    overrides.viteConfig ?? [
      "export default {",
      "  resolve: {",
      "    alias: [",
      "      { find: \"#shared/ai\", replacement: \"packages/shared/src/ai.ts\" },",
      "      { find: /^#shared$/, replacement: \"packages/shared/src/index.ts\" }",
      "    ]",
      "  }",
      "};",
      ""
    ].join("\n")
  );
  return root;
}

test("checkSharedEntrypointDeclarations accepts public shared exports plus explicit allow list entries", async () => {
  const root = await writeFixture();
  try {
    const errors = [];
    await checkSharedEntrypointDeclarations(root, errors);
    assert.deepEqual(errors, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("checkSharedEntrypointDeclarations reports missing exports, unallowed extras, and web alias drift", async () => {
  const root = await writeFixture({
    apiImports: {
      "#shared/ai": undefined
    },
    webPaths: {
      "#shared/private": ["packages/shared/src/private.ts"]
    },
    viteConfig: [
      "export default {",
      "  resolve: {",
      "    alias: [",
      "      { find: /^#shared$/, replacement: \"packages/shared/src/index.ts\" }",
      "    ]",
      "  }",
      "};",
      ""
    ].join("\n")
  });
  try {
    const errors = [];
    await checkSharedEntrypointDeclarations(root, errors);
    assert(errors.some((error) => error === "apps/api/package.json: imports: missing #shared/ai from packages/shared/package.json exports"));
    assert(errors.some((error) => error === "apps/foundry-web/tsconfig.json: compilerOptions.paths: #shared/private is not exported by packages/shared/package.json and is not in the explicit allow list"));
    assert(errors.some((error) => error === "apps/foundry-web/vite.config.ts: resolve.alias: missing #shared/ai from packages/shared/package.json exports"));
    assert(errors.some((error) => error === "apps/foundry-web/vite.config.ts: resolve.alias: missing #shared/private present in apps/foundry-web/tsconfig.json: compilerOptions.paths"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("checkGitignoreHygieneConfig protects generated artifact rules without hiding docs artifacts", () => {
  const errors = [];
  checkGitignoreHygieneConfig([
    "artifacts/",
    "movie/",
    "*.inspect.ndjson",
    "tmp-*.png",
    "docs/**/rendered/",
    "__pycache__/",
    "*.py[cod]",
    ""
  ].join("\n"), errors);

  assert(errors.some((error) => error === ".gitignore: missing /artifacts/ for root-local artifact bundles"));
  assert(errors.some((error) => error === ".gitignore: missing /outputs/ for one-off generated output bundles"));
  assert(errors.some((error) => error === ".gitignore: missing /backups/ for local database backup dumps"));
  assert(errors.some((error) => error === ".gitignore: use /artifacts/ rather than artifacts/ so docs/artifacts remains trackable"));

  const cleanErrors = [];
  checkGitignoreHygieneConfig([
    "/artifacts/",
    "/outputs/",
    "/backups/",
    "movie/",
    "*.inspect.ndjson",
    "tmp-*.png",
    "docs/**/rendered/",
    "__pycache__/",
    "*.py[cod]",
    ""
  ].join("\n"), cleanErrors);

  assert.deepEqual(cleanErrors, []);
});
