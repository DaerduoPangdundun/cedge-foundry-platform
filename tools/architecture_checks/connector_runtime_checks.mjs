export function checkConnectorRuntimeImportBoundary(file, specifier, errors) {
  if (!file.startsWith("packages/connectors/src/") && !file.startsWith("apps/connectors/src/")) {
    return;
  }

  const forbidden = [
    "apps/api",
    "apps/foundry-web",
    "../../api",
    "../api",
    "../../foundry-web",
    "../foundry-web",
    "react",
    "@blueprintjs"
  ];

  for (const value of forbidden) {
    if (specifier === value || specifier.startsWith(`${value}/`) || specifier.includes(value)) {
      errors.push(`${file} must not import ${specifier}; connector runtimes must stay independent of API and frontend code.`);
    }
  }
}

export function checkConnectorRuntimeTextBoundary(file, text, errors) {
  if (file === "apps/api/schema/baseline/99_data_connection_connector_agent_dispatch_convergence.sql") {
    for (const token of [
      "connector_ids text[] not null default '{}'",
      "lease_expires_at timestamptz",
      "dispatch_egress_decision text",
      "using gin (connector_ids)",
      "platform_dc_connector_agents_dispatch_idx",
      "where status = 'ready'",
      "and dispatch_egress_decision = 'allowed'"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent dispatch columns and indexes must remain normalized and queryable (${token})`);
      }
    }
    return;
  }
  if (
    file.startsWith("apps/connectors/src/")
    && file.endsWith(".ts")
    && !file.endsWith(".test.ts")
    && file !== "apps/connectors/src/bounded_http_response.ts"
  ) {
    for (const pattern of [
      /\.(?:json|text|arrayBuffer|blob)\(\)/gu,
      /transformToByteArray\(\)/gu
    ]) {
      if (pattern.test(text)) {
        errors.push(`${file}: connector HTTP responses must use the shared byte-bounded reader; whole-response readers are retired`);
      }
    }
  }
  if (file === "apps/connectors/src/bounded_http_response.ts") {
    for (const token of [
      'response.headers.get("content-length")',
      "response.body.getReader()",
      "totalBytes > maxBytes",
      "await reader.cancel()"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: shared connector response reads must preserve declared and streamed byte limits with cancellation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/operation_executor.ts") {
    for (const pattern of [/response\.(?:json|text|arrayBuffer|blob)\(\)/gu, /transformToByteArray\(\)/gu]) {
      if (pattern.test(text)) {
        errors.push(`${file}: Function and Webhook responses must remain byte-bounded and must not restore whole-response readers`);
      }
    }
    for (const token of ["readBoundedDataConnectionResponseText", "DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES"] ) {
      if (!text.includes(token)) {
        errors.push(`${file}: Function and Webhook responses must use the shared bounded Data Connection reader (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/bounded_http_response.ts") {
    for (const token of [
      'response.headers.get("content-length")',
      "response.body.getReader()",
      "receivedBytes > maxBytes",
      "await reader.cancel()"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: shared Data Connection response reads must preserve declared and streamed byte limits with cancellation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/rest/rest_connector_client.ts") {
    if (/response\.(?:json|text|arrayBuffer|blob)\(\)/u.test(text)) {
      errors.push(`${file}: REST data and OAuth responses must not restore whole-response readers`);
    }
    for (const token of ["readBoundedDataConnectionResponseJson", "DATA_CONNECTION_CONTROL_RESPONSE_MAX_BYTES"]) {
      if (!text.includes(token)) {
        errors.push(`${file}: REST OAuth token responses must use the shared bounded Data Connection reader (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    if (text.includes("operations.push(...page.operations)")) {
      errors.push(`${file}: connector health history must not be accumulated as whole operation records`);
    }
    for (const token of ["createLatestConnectorHealthEvidenceAccumulator", "evidence.add(page.operations)"]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector health history must reduce cursor pages to latest-per-source state (${token})`);
      }
    }
  }
  if (file === "apps/connectors/src/vendors/codebeamer/service_operations.ts") {
    if (text.includes("JSON.stringify(items.map(")) {
      errors.push(`${file}: Codebeamer pagination must not retain serialized page bodies for loop detection`);
    }
    for (const token of ["createHash(\"sha256\")", "recentPageSignatures.length > 32"]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Codebeamer pagination loop detection must use bounded digest state (${token})`);
      }
    }
  }
  if (file === "apps/connectors/src/vendors/school_knowledge/service.ts") {
    for (const token of [
      "streamSchoolKnowledgeTextChunks",
      "boundedResponseBytes",
      "SCHOOL_KNOWLEDGE_RESPONSE_CHUNK_MAX_BYTES",
      "completionMetadata: () => documentCompletionMetadata",
      'extractionMode: "bounded_stream_v2"'
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: School Knowledge ingestion must remain byte-bounded, incrementally parsed, and completion-evidenced (${token})`);
      }
    }
    for (const token of ["response.arrayBuffer()", "JSON.parse(raw)", "fetchBytes(", "knowledgeRows(document, content", '"json" |']) {
      if (text.includes(token)) {
        errors.push(`${file}: School Knowledge ingestion must not restore whole-document memory extraction (${token})`);
      }
    }
  }
  if (file === "apps/connectors/src/vendors/school_knowledge/school_knowledge_stream.ts") {
    for (const token of ["HTML_TOKEN_MAX_CHARS", "BoundedKnowledgeChunkAssembler", "decodedUtf8Chunks", "TextDecoder(\"utf-8\", { fatal: true })"]) {
      if (!text.includes(token)) {
        errors.push(`${file}: School Knowledge text parsing must preserve bounded incremental UTF-8 and markup state (${token})`);
      }
    }
    for (const token of ["Array.from(", ".join(\"\")", ".join('')"]) {
      if (text.includes(token)) {
        errors.push(`${file}: School Knowledge stream parser must not collect the source document (${token})`);
      }
    }
  }
  const agentProxyContractTokens = {
    "packages/shared/src/data_connection_agent_proxy.ts": [
      "DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION",
      "DataConnectionAgentProxyOpenTunnel",
      "DataConnectionAgentProxyTunnelData",
      "DataConnectionAgentProxyCloseTunnel",
      "tcp_tunnel"
    ],
    "apps/api/src/data_connection/egress/agent_proxy_hub.ts": [
      "authenticatedAgentId",
      "assertDataConnectionNetworkEgress",
      "policy.agentIds",
      "expectedSequence",
      "maxChannelsPerAgent"
    ],
    "apps/api/src/data_connection/egress/agent_proxy_websocket_server.ts": [
      "DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON",
      "authenticatedAgent",
      "timingSafeEqual",
      "/api/v1/data-connection/agent-proxy/tunnel"
    ],
    "apps/connectors/src/agent_proxy.ts": [
      "assertDataConnectionNetworkEgress",
      "localAllowlist",
      "incomingSequence",
      "connectTcp",
      "tcp_tunnel"
    ],
    "apps/api/src/data_connection/egress/source_network_fetch.ts": [
      "assertRequestMatchesRoute",
      "redirect: \"manual\"",
      "requestThroughTunnel",
      "maxResponseBytes"
    ],
    "apps/api/src/data_connection/egress/source_network_route.ts": [
      "createDataConnectionAgentProxySocket",
      "LazyAgentProxySocket",
      "assertDataConnectionNetworkEgress"
    ]
  };
  for (const token of agentProxyContractTokens[file] ?? []) {
    if (!text.includes(token)) {
      errors.push(`${file}: byte-level Agent proxy contract is incomplete (${token})`);
    }
  }

  if ([
    "packages/shared/src/data_connection_connectors.ts",
    "apps/connectors/src/agent_platform_client.ts",
    "apps/connectors/src/agent_supervisor.ts",
    "apps/api/src/data_connection/agents/connector_agent_registry.ts",
    "apps/api/src/data_connection/storage/connector_agent_registry_store.ts",
    "apps/api/src/data_connection/connectors/connector_agent_dispatch.ts"
  ].includes(file)) {
    for (const token of [
      "DataConnectionConnectorAgentRelay",
      "dispatchRelay",
      "pollRelay",
      "completeRelay",
      "/api/data-connection/agents/relay/"
    ]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector execution relay is removed; private-network access must use the byte-level Agent proxy (${token})`);
      }
    }
  }

  if (file === "apps/api/src/data_connection/connectors/built_in.ts") {
    for (const token of ["source-rest-api-training", "restApiSourceConfig", "restApiSourceSchemaSnapshot", "restApiSourcePreviewSnapshot"]) {
      if (text.includes(token)) {
        errors.push(`${file}: planned REST API connector must not publish training runtime resources (${token})`);
      }
    }
    for (const token of [
      "postgresDataConnectionConnectorCatalog(generatedAt, config, await postgresHealth(config))",
      "redisDataConnectionConnectorCatalog(generatedAt, config, await redisHealth(config))",
      "s3DataConnectionConnectorCatalog(generatedAt, config, await s3Health(config))"
    ]) {
      if (text.includes(token)) {
        errors.push(`${file}: platform registry catalogs must not perform external connectivity checks (${token})`);
      }
    }
    if (!text.includes("Platform registry materialization does not perform external connectivity checks.")) {
      errors.push(`${file}: configured connector catalogs must declare deferred instance connectivity validation`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/adapter.ts") {
    for (const pattern of [
      /catalog:\s*async[^}]{0,500}await\s+catalogHealth/u,
      /catalog:\s*async[^}]{0,500}await\s+windchillHealth/u,
      /catalog:\s*\([^)]*\)\s*=>[^}]{0,500}await\s+catalogHealth/u
    ]) {
      if (pattern.test(text)) {
        errors.push(`${file}: Windchill registry catalog must not perform live WRS connectivity checks`);
      }
    }
    if (!text.includes("windchillRegistryConfigurationHealth(config)")) {
      errors.push(`${file}: Windchill registry catalog must materialize from configuration state only`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/postgres/postgres_connector_config.ts") {
    for (const token of ["FOUNDRY_DATABASE_URL", "DATABASE_URL", "DEFAULT_SCHEMA", "DEFAULT_TABLE", "foundry_platform_connector_demo", "usingControlPlaneFallback"]) {
      if (text.includes(token)) {
        errors.push(`${file}: PostgreSQL data-plane configuration must not fall back to control-plane credentials or default table scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/postgres/postgres_connector_catalog.ts") {
    for (const token of ["Data Connection Training", "Configured at runtime", 'host: endpoint ?? "not configured"']) {
      if (text.includes(token)) {
        errors.push(`${file}: PostgreSQL catalog must publish only explicitly configured runtime resources (${token})`);
      }
    }
    if (!text.includes("if (!config.url || !config.publicEndpoint || !config.schema || !config.table)")) {
      errors.push(`${file}: PostgreSQL catalog must require URL, public endpoint, schema, and table before publishing resources`);
    }
  }
  if (file === "apps/api/src/data_connection/catalog/source_type_definitions.ts") {
    const restApiDefinition = text.match(/id:\s*"rest-api"[\s\S]*?\n\s*\}/u)?.[0] ?? "";
    for (const token of [
      'status: "beta"',
      '"Connection test"',
      '"JSON schema inference"',
      '"Record preview"',
      '"Snapshot syncs"',
      "recommended: false"
    ]) {
      if (!restApiDefinition.includes(token)) {
        errors.push(`${file}: REST API Source Type catalog must match its configured beta runtime (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/configured_source_runtime.ts") {
    for (const token of [
      "CONFIGURED_SOURCE_RUNTIME_PROFILES",
      "metadata.sourceTypeId !== source.kind",
      "createRestApiInstanceConnectorAdapter",
      'source.kind === "rest-api" || source.kind === "oceans-x-weather" || source.kind === "oceans-x-vessel"',
      "sourceType?.vendor"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: configured REST API sources require a source-scoped runtime adapter (${token})`);
      }
    }
    if (text.includes("if (!sourceType?.vendor) return null")) {
      errors.push(
        `${file}: configured Source syncs must not require the optional registry SourceType catalog to recover Source-scoped credentials`
      );
    }
    if (!text.includes("}), platformTenantScope(options.scope))")) {
      errors.push(`${file}: configured source runtime credentials must be read inside the Data Connection tenant scope`);
    }
  }
  if (file === "apps/api/src/data_connection/credentials/source_credentials.ts") {
    if (
      !text.includes("store.deleteSecret(ref, platformTenantScope(scope))")
      || (text.match(/platformTenantScope\(scope\)/g)?.length ?? 0) < 3
    ) {
      errors.push(`${file}: source credential writes, listings, and deletes must share the Data Connection tenant scope`);
    }
  }
  if (file === "packages/shared/src/data_connection_connectors.ts") {
    for (const token of [
      "DataConnectionConnectorAgentRegistrationRequest",
      "DataConnectionConnectorAgentRegistrationResponse",
      "DataConnectionConnectorAgentHeartbeatRequest",
      "DataConnectionConnectorAgentHeartbeatResponse",
      "DataConnectionConnectorAgentLease",
      "DataConnectionConnectorAgentRecord",
      "DataConnectionConnectorAgentsResponse",
      "DataConnectionConnectorAgentTopologyMode",
      "DataConnectionConnectorAgentDispatchEgress",
      "DataConnectionConnectorAgentDispatchEgressDecision",
      "claimToken",
      "claimFingerprint",
      "local_agent",
      "lan_service",
      "reverse_tunnel",
      "platform_calls_agent",
      "agent_calls_platform"
      ,
      "DataConnectionSaveDiscoveredSourceResponse",
      "projectedSource: DataConnectionSource"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: shared data connection contract must include connector agent registration, lease, heartbeat, and topology DTOs (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_source_egress.ts") {
    for (const token of [
      "DataConnectionSourceEgressApproval",
      "DataConnectionSourceEgressDecision",
      "dataConnectionSourceEgressApprovalFromUrl",
      "evaluateDataConnectionSourceEgress",
      "assertDataConnectionSourceEgress",
      "exact_approved_destination",
      "destination_not_approved"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: shared source egress contract must preserve exact destination approval and fail-closed evaluation (${token})`);
      }
    }
  }
  if (file === "packages/connectors/src/windchill_incremental.ts") {
    for (const token of [
      'const CURSOR_PREFIX = "windchill-wrs-v1:"',
      "windchillIncrementalCapabilityFromMetadata",
      "decodeWindchillIncrementalCursor",
      "windchillIncrementalRecordsPath",
      "Edm.DateTimeOffset",
      "exactly one metadata entity key",
      "$orderby=",
      "$filter="
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Windchill incremental helper must preserve metadata proof, scoped composite cursors, and keyset queries (${token})`);
      }
    }
    for (const token of ["$skip=", "changeOperations", "deleteCapture: \"captured\""]) {
      if (text.includes(token)) {
        errors.push(`${file}: Windchill modified-field polling must not claim offset paging or CDC delete semantics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/postgres/postgres_connector_config.ts") {
    for (const token of [
      "dataConnectionSourceNetworkRoute",
      "dataConnectionNetworkEgressPolicyById",
      "runtime_environment",
      'allowedProtocols: ["postgres", "postgresql"]'
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: PostgreSQL source configuration must materialize an explicit TCP destination approval (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/postgres/postgres_connector_client.ts") {
    for (const token of [
      "assertDataConnectionNetworkEgress",
      "config.networkRoute",
      "createDataConnectionAgentProxySocket",
      "new Pool"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: PostgreSQL must validate approved source egress before opening its TCP pool (${token})`);
      }
    }
    if (text.indexOf("assertDataConnectionNetworkEgress") > text.indexOf("new Pool")) {
      errors.push(`${file}: PostgreSQL network egress policy must be evaluated before Pool construction`);
    }
  }

  if (file === "docs/backend/data-connection-heavy-connectors.md") {
    for (const token of [
      "## Legacy Agent Worker Topology",
      "local_agent",
      "lan_service",
      "explicitly declared legacy Agent worker",
      "Direct cloud-to-native-client access",
      "is not an allowed mode",
      "apps/connectors/src/agent_topology.ts",
      "## Agent Registration Contract",
      "DataConnectionConnectorAgentRegistrationRequest",
      "DataConnectionConnectorAgentLease",
      "DataConnectionConnectorAgentHeartbeatRequest",
      "claimToken",
      "claimFingerprint",
      "DATA_CONNECTION_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256",
      "PLATFORM_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256",
      "SHA-256 digest",
      "raw token must not be written",
      "apps/connectors/src/agent_registration.ts",
      "apps/connectors/src/agent_platform_client.ts",
      "apps/connectors/src/agent_supervisor.ts",
      "apps/connectors/src/agent_deployment.ts",
      "apps/api/src/data_connection/connectors/connector_agent_dispatch.ts",
      "/api/v1/data-connection/agents/register",
      "/api/v1/data-connection/agents/heartbeat",
      "apps/api/src/data_connection/agents/connector_agent_registry.ts",
      "apps/api/src/data_connection/agents/connector_agent_dispatch_egress.ts",
      "apps/api/src/data_connection/storage/connector_agent_registry_store.ts",
      "createPersistentConnectorAgentRegistryStore",
      "Production multi-process or remote-agent deployments must not rely on process-local memory",
      "direct_http",
      "/manifest",
      "/dispatch",
      "non-expired",
      "`http` or `https` endpoint",
      "## Agent Proxy Transport",
      "packages/shared/src/data_connection_agent_proxy.ts",
      "apps/api/src/data_connection/egress/agent_proxy_hub.ts",
      "/api/v1/data-connection/agent-proxy/tunnel",
      "exact source binding",
      "ordered byte sequences",
      "HTTPS/TLS, and PostgreSQL clients"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: heavy connector architecture must document explicit native workers and the network-only Agent proxy (${token})`);
      }
    }
    for (const token of [
      "/api/data-connection/agents/relay/poll",
      "/api/data-connection/agents/relay/result",
      "platform_data_connection_agent_relay_jobs"
    ]) {
      if (text.includes(token)) {
        errors.push(`${file}: removed connector job relay must not remain in the active architecture (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/connector_runtime.ts") {
    for (const token of [
      "../../../packages/connectors/src/index.js"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector service package must bridge runtime contracts through a local source-to-dist relative module (${token})`);
      }
    }
    for (const token of ["#connectors", "apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector runtime bridge must not use package-private imports or API/frontend internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/agent_topology.ts") {
    for (const token of [
      "ConnectorAgentTopologyMode",
      "local_agent",
      "lan_service",
      "reverse_tunnel",
      "platform_calls_agent",
      "agent_calls_platform",
      "tunnel_registration",
      "supportsNativeClients"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent topology must model local, LAN, and reverse-tunnel access for heavy native clients (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService", "fetch(", "createServer"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent topology model must stay pure and independent from API/frontend/network implementation (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/agent_registration.ts") {
    for (const token of [
      "buildConnectorAgentRegistrationRequest",
      "connectorAgentLeaseFromRegistration",
      "DataConnectionConnectorAgentRegistrationRequest",
      "DataConnectionConnectorAgentLease",
      "connectorAgentTopology",
      "claimToken",
      "reverse_tunnel",
      "direct_http"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent registration model must build registration requests and leases for direct and reverse dispatch (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "fetch(", "createServer", "IncomingMessage", "ServerResponse"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent registration model must stay pure and avoid API/frontend/network implementation (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/agent_platform_client.ts") {
    for (const token of [
      "createConnectorAgentPlatformClient",
      "ConnectorAgentPlatformClient",
      "connectorAgentPlatformUrl",
      "/api/v1/data-connection/agents/register",
      "/api/v1/data-connection/agents/heartbeat",
      "DataConnectionConnectorAgentRegistrationRequest",
      "DataConnectionConnectorAgentHeartbeatRequest",
      "DataConnectionConnectorAgentsResponse",
      "fetchImpl",
      "connector.agent.platform.request_failed"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent platform client must call the remote Data Connection agent control-plane contract (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService", "IncomingMessage", "ServerResponse", "createServer"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent platform client must not import API/frontend/runtime/server internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/agent_supervisor.ts") {
    for (const token of [
      "startConnectorAgentSupervisor",
      "ConnectorAgentSupervisorOptions",
      "StartedConnectorAgentSupervisor",
      "startConnectorServiceServer",
      "createConnectorServiceRuntime",
      "buildConnectorAgentRegistrationRequest",
      "platformClient.registerAgent",
      "platformClient.recordHeartbeat",
      "automaticHeartbeats",
      "heartbeatScheduler",
      "registerAgain",
      "setInterval",
      "clearInterval",
      "claimToken",
      "reverse_tunnel"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent supervisor must compose local service startup with platform registration and heartbeat (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService", "IncomingMessage", "ServerResponse"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent supervisor must not import API/frontend/runtime/server internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/agent_deployment.ts") {
    for (const token of [
      "startConnectorAgentDeployment",
      "StartedConnectorAgentDeployment",
      "CONNECTOR_AGENT_PLATFORM_URL",
      "CONNECTOR_AGENT_PLATFORM_PROJECT_ID",
      "CONNECTOR_AGENT_PLATFORM_BEARER_TOKEN",
      "CONNECTOR_AGENT_TOPOLOGY",
      "CONNECTOR_AGENT_CLAIM_TOKEN",
      "createConnectorAgentPlatformClient",
      "startConnectorAgentSupervisor",
      "registration failed"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent deployment must own standalone-vs-registered startup and fail closed without a platform lease (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent deployment must stay independent from API/frontend/runtime internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/api/src/data_connection/agents/connector_agent_registry.ts") {
    for (const token of [
      "createInMemoryConnectorAgentRegistry",
      "createInMemoryConnectorAgentRegistryStore",
      "ConnectorAgentRegistryStore",
      "ConnectorAgentRegistryService",
      "DataConnectionConnectorAgentRegistrationRequest",
      "DataConnectionConnectorAgentRegistrationResponse",
      "DataConnectionConnectorAgentHeartbeatRequest",
      "DataConnectionConnectorAgentHeartbeatResponse",
      "DataConnectionConnectorAgentsResponse",
      "store.list",
      "store.get",
      "store.upsert",
      "claimTokenHash",
      "claimTokenMatches",
      "claimTokenFingerprint",
      "createHash",
      "connector.agent.claim_token_invalid",
      "connector.agent.lease_not_found",
      "connector.agent.tunnel_required",
      "connector.agent.endpoint_required",
      "dispatchEgressPolicy",
      "evaluateConnectorAgentDispatchEgress",
      "connector.agent.manifest_required",
      "connector.agent.connector_scope_mismatch"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: API connector agent registry must own registration, lease, heartbeat, and diagnostics control-plane behavior (${token})`);
      }
    }
    for (const token of ["apps/connectors", "vendors/dassault", "fetch(", "createServer", "IncomingMessage", "ServerResponse"]) {
      if (text.includes(token)) {
        errors.push(`${file}: API connector agent registry must stay pure and independent from connector service runtime/network implementation (${token})`);
      }
    }
    return;
  }

  if (file === "apps/api/src/data_connection/agents/connector_agent_dispatch_egress.ts") {
    for (const token of [
      "ConnectorAgentDispatchEgressPolicy",
      "connectorAgentDispatchEgressPolicyFromEnvironment",
      "evaluateConnectorAgentDispatchEgress",
      "PLATFORM_CONNECTOR_AGENT_ALLOWED_HOSTS",
      "PLATFORM_CONNECTOR_AGENT_ALLOW_INSECURE_HTTP",
      "local_loopback",
      "allowlisted_host",
      "host_not_allowlisted",
      "insecure_http_blocked",
      "topology_mismatch"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent direct dispatch must use an executable fail-closed egress policy (${token})`);
      }
    }
    for (const token of ["fetch(", "createServer", "apps/connectors", "apps/foundry-web"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent egress policy must remain a pure API policy model (${token})`);
      }
    }
    return;
  }

  if (file === "apps/api/src/data_connection/storage/data_connection_connector_agent_persistence.ts") {
    for (const token of ["listConnectorAgentsPage(", "findDispatchableConnectorAgent("]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent persistence must expose bounded management pages and direct dispatch selection (${token})`);
      }
    }
    if (/\blistConnectorAgents\s*\(/.test(text)) {
      errors.push(`${file}: connector agent persistence must not expose a full or fixed-window registry list`);
    }
    return;
  }

  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts") {
    for (const token of [
      "async findDispatchableConnectorAgent(",
      "connector_ids @> array[$4]::text[]",
      "lease_expires_at > $5::timestamptz",
      "dispatch_egress_decision = 'allowed'",
      "limit 1"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: PostgreSQL connector agent dispatch must select one indexed, lease-valid candidate directly (${token})`);
      }
    }
    if (/async\s+listConnectorAgents\s*\(/.test(text)) {
      errors.push(`${file}: PostgreSQL connector agent persistence must not restore a registry-wide list method`);
    }
    return;
  }

  if (file === "apps/api/src/data_connection/storage/connector_agent_registry_store.ts") {
    for (const token of [
      "createPersistentConnectorAgentRegistryStore",
      "ConnectorAgentRegistryStore",
      "PlatformPersistenceService",
      "requireConnectorAgentPersistence",
      "connectorAgents.listConnectorAgentsPage",
      "connectorAgents.findDispatchableConnectorAgent",
      "connectorAgents.getConnectorAgent",
      "data-connection.connector-agent.upsert",
      "persistenceNamespace",
      "rethrowConfiguredPersistenceError"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector agent registry store must persist remote agent registrations through the platform persistence boundary (${token})`);
      }
    }
    for (const token of ["apps/connectors", "vendors/dassault", "fetch(", "createServer", "IncomingMessage", "ServerResponse"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent registry store must stay pure and independent from connector service runtime/network implementation (${token})`);
      }
    }
    if (text.includes("listAllConnectorAgents") || text.includes("connectorAgents.listConnectorAgents(")) {
      errors.push(`${file}: connector agent registry store must expose bounded pages and exact dispatch selection instead of full-registry reads`);
    }
    return;
  }

  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of [
      "createPersistentConnectorAgentRegistryStore",
      "createLegacyAgentWorkerDispatchAdapters",
      "options.persistence",
      "connectorServiceFetch",
      "connectorAgentClaimTokenHash",
      "connectorAgentDispatchEgressPolicy",
      "connectorAgentDispatchEgressPolicyFromEnvironment",
      "DATA_CONNECTION_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256",
      "PLATFORM_CONNECTOR_AGENT_CLAIM_TOKEN_SHA256",
      "storage",
      "createInMemoryConnectorAgentRegistry"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector-backed Data Connection service must use persistent connector agent registry storage when platform persistence is configured (${token})`);
      }
    }
  }

  if (file === "apps/api/src/data_connection/storage/operation_store.ts") {
    for (const token of [
      "write(operation: DataConnectionOperationRecord, scope?: DataConnectionProjectScope)",
      "writeDataConnectionOperation(options.appRoot, operation, scope",
      "scope.organizationId",
      "scope.spaceId"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Data Connection operation persistence must write into the calling tenant (${token})`);
      }
    }
    if ((text.match(/\.\.\.tenant/g) ?? []).length < 2) {
      errors.push(`${file}: Data Connection operation records and their audit events must share the calling tenant`);
    }
  }

  if (file === "apps/api/src/data_connection/operations/operations.ts"
    && !text.includes("await store.write(operation, request)")) {
    errors.push(`${file}: Data Connection operation execution must pass its trusted tenant scope to persistence`);
  }

  if (file === "apps/api/src/data_connection/writeback/writeback.ts") {
    for (const token of [
      "await operationStore.write(operation, request)",
      "await operationStore.write(operation, writeBackRequest)"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Data Connection writeback operation history must preserve its tenant scope (${token})`);
      }
    }
  }

  if (file === "apps/api/src/data_connection/storage/sync_run_store.ts") {
    for (const token of [
      "scope?: DataConnectionProjectScope",
      "scope.organizationId",
      "scope.spaceId"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Data Connection sync runs and snapshots must persist in the calling tenant (${token})`);
      }
    }
    if ((text.match(/\.\.\.tenant/g) ?? []).length < 4) {
      errors.push(`${file}: Data Connection sync run, snapshot, and audit event writes must share one tenant`);
    }
  }

  if (file === "apps/api/src/data_connection/sync/runs.ts"
    && !text.includes("store.prepareWrite(registry, run, request)")) {
    errors.push(`${file}: Data Connection sync execution must pass its trusted tenant scope into atomic persistence`);
  }

  if (file === "apps/api/src/data_connection/connectors/sync_executor.ts") {
    for (const token of [
      "blockersForIncompleteArtifacts",
      "artifact.truncated === true",
      "artifact.rowDataReference?.rowCount ?? artifact.rows?.length ?? 0",
      "artifact.rowCount !== materializedRowCount",
      "incomplete (truncated or rowCount inconsistent)",
      "Previous governed mirror state was retained."
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: live connector syncs must fail closed on truncated artifacts and retain the previous governed mirror (${token})`);
      }
    }
    if (!text.includes('artifact.kind === "snapshot_table" || artifact.kind === "change_events"')
      && !text.includes('artifact.kind !== "snapshot_table" && artifact.kind !== "change_events"')) {
      errors.push(`${file}: live connector syncs must fail closed on truncated artifacts and retain the previous governed mirror (artifact kind guard)`);
    }
  }

  if (file === "apps/api/src/data_connection/sync/mirror_projection.ts") {
    for (const token of [
      "const hasIncompleteArtifact",
      "function artifactIsIncomplete(",
      "artifact.truncated === true",
      "artifact.rowCount !== (artifact.rows?.length ?? 0)",
      "!hasIncompleteArtifact"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: mirror projection must reject truncated connector artifacts before inferring deletes (${token})`);
      }
    }
  }

  if (file === "apps/api/src/data_connection/storage/source_mirror_store.ts") {
    for (const token of [
      "scope?: DataConnectionProjectScope",
      "writeCheckpoint(",
      "scope.organizationId",
      "scope.spaceId"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Data Connection source mirror state must persist in the calling tenant (${token})`);
      }
    }
    if ((text.match(/\.\.\.tenant/g) ?? []).length < 7) {
      errors.push(`${file}: Data Connection source mirror state, history, checkpoint, schema, review, and event writes must share one tenant`);
    }
  }

  if (file === "apps/api/src/data_connection/sync/source_mirror_worker.ts"
    && (!text.includes("await sourceMirrorStore.writeCheckpoint({") || !text.includes("}, filters);"))) {
    errors.push(`${file}: source mirror workers must persist checkpoint transitions in their drain tenant`);
  }

  if (file === "apps/api/src/data_connection/connectors/service.ts"
    && !text.includes("sourceMirrorStore.writeRun(trustedSourceMirrorRun(request, filters), filters)")) {
    errors.push(`${file}: worker-owned source mirror runs must pass their trusted tenant scope to persistence`);
  }

  if (file === "apps/api/src/data_connection/writeback/writeback_proposal_store.ts") {
    for (const token of [
      "filters?: DataConnectionProjectScope",
      "audit.getWriteBackProposal(namespace, proposalId, filters)"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Data Connection writeback execution updates must read the proposal in the calling tenant (${token})`);
      }
    }
    if ((text.match(/event:\s*\{\s*namespace,\s*\.\.\.proposalTenantScope/g) ?? []).length < 4) {
      errors.push(`${file}: Data Connection writeback proposal lifecycle events must share the proposal tenant`);
    }
  }

  if (file === "apps/api/src/data_connection/writeback/writeback.ts"
    && !/recordExecution\([\s\S]*?\}, proposal\);/.test(text)) {
    errors.push(`${file}: approved writeback execution must pass its loaded proposal scope to the execution audit update`);
  }

  if (file === "apps/api/src/data_connection/connectors/operation_executor.ts") {
    for (const token of [
      "requireDataConnectionTenantScope(request)",
      "tenant.organizationId",
      "tenant.spaceId",
      'request.projectId ?? "global-project"',
      "webhook.id"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: governed webhook rate limits must isolate tenant and project resource identities (${token})`);
      }
    }
    for (const forbidden of [
      'request.organizationId ?? "platform"',
      'request.spaceId ?? "platform-default"'
    ]) {
      if (text.includes(forbidden)) {
        errors.push(`${file}: governed webhook rate limits must fail closed instead of assigning a default tenant (${forbidden})`);
      }
    }
  }

  if (file === "apps/api/src/data_connection/connectors/s3/s3_connector_client.ts") {
    for (const token of [
      "export interface S3ObjectListPage",
      "truncated: boolean",
      "nextContinuationToken",
      "sampledObjectCount",
      "Object listing is truncated after"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: S3 object listings must expose sample truncation instead of treating bounded listings as complete counts (${token})`);
      }
    }
    if (/rowCount:\s*objects\.length/.test(text) || /Connected to \$\{publicEndpoint\}; \$\{objects\.length\} objects/.test(text)) {
      errors.push(`${file}: S3 health must not present a bounded object sample as a full object count`);
    }
    return;
  }

  if (file === "apps/api/src/data_connection/connectors/s3/s3_connector_snapshots.ts") {
    for (const token of [
      "listing.truncated ? {} : { rowCount: listing.objects.length }",
      "Object schema snapshot sampled first",
      "Preview rows are truncated after"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: S3 schema and preview snapshots must label bounded object listings as samples (${token})`);
      }
    }
    if (/rowCount:\s*objects\.length/.test(text)) {
      errors.push(`${file}: S3 schema snapshots must not present a bounded object sample as a full rowCount`);
    }
    return;
  }

  if (file === "apps/api/src/data_connection/connectors/connector_agent_dispatch.ts") {
    for (const token of [
      "createLegacyAgentWorkerDispatchAdapters",
      "ConnectorAgentRegistryService",
      "createConnectorServiceHttpDispatch",
      "dataConnectionConnectorUsesLegacyAgentWorker",
      "findDispatchableAgent",
      "agent.endpoint",
      "direct_http",
      "platform_calls_agent",
      "reverse_tunnel",
      "Date.parse",
      "evaluateConnectorAgentDispatchEgress",
      "dispatchEgressPolicy",
      "agent.status !== \"ready\"",
      "expectedManifest",
      "fetchImpl"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: explicit legacy Agent worker adapters must dispatch only through registered Agent runtimes (${token})`);
      }
    }
    if (text.includes("connectorAgentRegistry.listAgents")) {
      errors.push(`${file}: connector agent dispatch must not rebuild registry pages before dispatch`);
    }
    for (const token of ["apps/connectors", "vendors/dassault", "createServer", "IncomingMessage", "ServerResponse", "PlatformRuntime"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector agent dispatch bridge must stay API control-plane only and avoid connector runtime/vendor/server internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/index.ts") {
    for (const token of [
      "CONNECTOR_AGENT_TOPOLOGIES",
      "connectorAgentTopology",
      "isConnectorAgentTopologyMode",
      "ConnectorAgentTopology",
      "ConnectorAgentTopologyMode",
      "buildConnectorAgentRegistrationRequest",
      "connectorAgentLeaseFromRegistration",
      "ConnectorAgentRegistrationDraft",
      "connectorAgentPlatformUrl",
      "createConnectorAgentPlatformClient",
      "ConnectorAgentPlatformClient",
      "ConnectorAgentPlatformClientOptions",
      "startConnectorAgentSupervisor",
      "ConnectorAgentSupervisorOptions",
      "StartedConnectorAgentSupervisor",
      "startConnectorAgentDeployment",
      "ConnectorAgentDeploymentOptions",
      "StartedConnectorAgentDeployment"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector service package must export the agent topology model for local/LAN/reverse deployments (${token})`);
      }
    }
  }

  if (file === "apps/connectors/src/service_server.ts") {
    for (const token of [
      "startConnectorServiceServer",
      "ConnectorServiceRuntime",
      "handleConnectorServiceHttpRequest",
      "createServer",
      "ConnectorServiceServerOptions",
      "StartedConnectorServiceServer",
      "closeServer"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector service server must own process listen/close lifecycle for connector runtimes (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService", "DataConnectionService"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector service server must not depend on API/frontend/runtime internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/vendors/dassault/server.ts") {
    for (const token of [
      "startDassaultConnectorService",
      "createDassaultConnectorServiceRuntime",
      "createConnectorServiceRuntime",
      "startConnectorServiceServer",
      "DASSAULT_CONNECTOR_SERVICE_HOST",
      "DASSAULT_CONNECTOR_SERVICE_PORT"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: Dassault connector service entrypoint must compose the vendor runtime behind the generic service server (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "PlatformRuntime", "PlatformPersistenceService", "readJsonBody"]) {
      if (text.includes(token)) {
        errors.push(`${file}: Dassault connector service entrypoint must not depend on API/frontend/runtime internals (${token})`);
      }
    }
    return;
  }

  if (file === "apps/connectors/src/service_http.ts") {
    for (const token of [
      "handleConnectorServiceHttpRequest",
      "ConnectorServiceRuntime",
      "POST",
      "/dispatch",
      "/health",
      "/manifest",
      "readRequestBody",
      "sendJson",
      "MAX_CONNECTOR_REQUEST_BYTES"
    ]) {
      if (!text.includes(token)) {
        errors.push(`${file}: connector service HTTP boundary must expose only the shared dispatch endpoint (${token})`);
      }
    }
    for (const token of ["apps/api", "apps/foundry-web", "readJsonBody", "PlatformRuntime", "PlatformPersistenceService"]) {
      if (text.includes(token)) {
        errors.push(`${file}: connector service HTTP boundary must not depend on API/frontend/runtime internals (${token})`);
      }
    }
    return;
  }

  if (!file.startsWith("apps/api/src/data_connection/connectors/")) return;

  const forbiddenRuntimeHints = [
    "from \"react\"",
    "from '@blueprintjs",
    "from \"@blueprintjs",
    "from \"../../routes",
    "from \"../routes"
  ];

  for (const hint of forbiddenRuntimeHints) {
    if (text.includes(hint)) {
      errors.push(`${file} contains ${hint}; API connector adapters must remain thin control-plane code.`);
    }
  }
}
