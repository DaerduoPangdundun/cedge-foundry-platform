import type {
  DataConnectionConnectorAdapter
} from "./adapter.js";
import {
  connectorDiscoverSourcesResponse,
  connectorInspectSchemaResponse,
  connectorManifest,
  connectorPlanSyncResponse,
  connectorPreviewRecordsResponse,
  connectorTestConnectionResponse,
  sourceCapabilities,
  sourceCapabilitiesWithSyncPlanning,
  sourceOperations,
  sourceOperationsWithSyncPlanning
} from "./connector_adapter_helpers.js";
import { postgresHealth } from "./postgres/postgres_connector_client.js";
import { postgresDataConnectionConnectorCatalog } from "./postgres/postgres_connector_catalog.js";
import {
  POSTGRES_SOURCE_ID,
  postgresSourceConfig
} from "./postgres/postgres_connector_config.js";
import {
  postgresSourcePreviewSnapshot,
  postgresSourceSchemaSnapshot
} from "./postgres/postgres_connector_snapshots.js";
import { redisHealth } from "./redis/redis_connector_client.js";
import { redisDataConnectionConnectorCatalog } from "./redis/redis_connector_catalog.js";
import {
  REDIS_SOURCE_ID,
  redisSourceConfig
} from "./redis/redis_connector_config.js";
import {
  redisSourcePreviewSnapshot,
  redisSourceSchemaSnapshot
} from "./redis/redis_connector_snapshots.js";
import { s3Health } from "./s3/s3_connector_client.js";
import {createDataConnectionSourceConfigurationWitness} from "../scope/source_configuration_witness.js";
import {getCACertificates,DEFAULT_MIN_VERSION,DEFAULT_MAX_VERSION,DEFAULT_CIPHERS} from "node:tls";
import {resolvePlatformS3TransportPolicy} from "../../core/persistence/platform_s3_client.js";
import { s3DataConnectionConnectorCatalog } from "./s3/s3_connector_catalog.js";
import {
  S3_SOURCE_ID,
  s3SourceConfig,
  s3SourceConfigState
} from "./s3/s3_connector_config.js";
import {
  s3SourcePreviewSnapshot,
  s3SourceSchemaSnapshot
} from "./s3/s3_connector_snapshots.js";
import { createCreoConnectorAdapter } from "./creo/adapter.js";
import { createFemConnectorAdapter } from "./gmsh_elmer/adapter.js";
import { createMatlabConnectorAdapter } from "./matlab/adapter.js";
import { createWebKnowledgeConnectorAdapter } from "./web_knowledge/adapter.js";
import { platformDataConnectionSourceTypes } from "../catalog/source_type_catalog.js";
import { CONFIGURED_SOURCE_RUNTIME_PROFILES } from "./configured_source_runtime.js";

export interface BuiltInDataConnectionConnectorOptions {
  appRoot: string;
  namespace?: string;
}

export function builtInDataConnectionConnectorAdapters(
  options: BuiltInDataConnectionConnectorOptions
): DataConnectionConnectorAdapter[] {
  return [
    createPlatformSourceTypeCatalogConnectorAdapter(),
    createPostgresConnectorAdapter(),
    createRedisConnectorAdapter(),
    createS3ConnectorAdapter(options.namespace?{appRoot:options.appRoot,namespace:options.namespace}:undefined),
    createRestApiConnectorAdapter(),
    createWebKnowledgeConnectorAdapter(),
    createCreoConnectorAdapter(),
    createMatlabConnectorAdapter(),
    { ...createFemConnectorAdapter(), configuredSourceRuntime: configuredSourceRuntimeProfile("gmsh-elmer") }
  ];
}

export function createPlatformSourceTypeCatalogConnectorAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: connectorManifest({
      id: "platform.source-type-catalog",
      sourceTypeId: "platform-source-type-catalog",
      name: "Platform source type catalog",
      vendor: "Foundry Platform",
      family: "Control plane",
      protocol: "registry",
      status: "generally_available",
      authMode: "none",
      tags: ["catalog", "control-plane"],
      networkPolicy: "No external network access.",
      writebackPolicy: "Catalog metadata only."
    }),
    catalog: (generatedAt) => ({
      sourceTypes: platformDataConnectionSourceTypes(),
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "none",
        writebackPolicy: "Source type catalog only; platform metadata is not exposed as a customer data source.",
        audit: [`Generated connector source type catalog at ${generatedAt}.`]
      }
    }),
    testConnection: (request) => connectorTestConnectionResponse(
      request,
      "ready",
      "Platform source type catalog is available locally.",
      []
    )
  };
}

export function createPostgresConnectorAdapter(): DataConnectionConnectorAdapter {
  const configuredSourceRuntime = configuredSourceRuntimeProfile("postgresql");
  return {
    manifest: connectorManifest({
      id: "platform.postgresql",
      sourceTypeId: "postgresql",
      name: "PostgreSQL",
      vendor: "PostgreSQL",
      family: "JDBC databases",
      protocol: "SQL",
      status: "beta",
      authMode: "basic",
      tags: ["database", "sql", "preview"],
      networkPolicy: "Runtime must reach the configured PostgreSQL endpoint.",
      writebackPolicy: "Read-only; mutating SQL is not exposed by Data Connection.",
      operations: sourceOperationsWithSyncPlanning(),
      capabilities: sourceCapabilitiesWithSyncPlanning(),
      runtime: postgresFoundryWorkerRuntime("platform.postgresql")
    }),
    configuredSourceRuntime,
    catalog: (generatedAt) => {
      const config = postgresSourceConfig();
      return postgresDataConnectionConnectorCatalog(generatedAt, config, connectorRegistryConfigurationHealth({
        configured: Boolean(config.url && config.schema && config.table),
        connectorName: "PostgreSQL"
      }));
    },
    discoverSources: async (request) => {
      const config = postgresSourceConfig();
      return connectorDiscoverSourcesResponse(
        request,
        (await postgresDataConnectionConnectorCatalog(new Date().toISOString(), config, await postgresHealth(config))).sources
      );
    },
    testConnection: async (request) => {
      const health = await postgresHealth(postgresSourceConfig());
      return connectorTestConnectionResponse(request, health.status, health.summary, health.diagnostics);
    },
    sourceSchema: (sourceId) => sourceId === POSTGRES_SOURCE_ID
      ? postgresSourceSchemaSnapshot(new Date().toISOString(), postgresSourceConfig())
      : null,
    sourcePreview: (sourceId, request = {}) => sourceId === POSTGRES_SOURCE_ID
      ? postgresSourcePreviewSnapshot(new Date().toISOString(), postgresSourceConfig(), request)
      : null,
    inspectSchema: async (request) => connectorInspectSchemaResponse(
      request,
      request.objectRef === POSTGRES_SOURCE_ID ? await postgresSourceSchemaSnapshot(new Date().toISOString(), postgresSourceConfig()) : null
    ),
    previewRecords: async (request) => connectorPreviewRecordsResponse(
      request,
      request.objectRef === POSTGRES_SOURCE_ID ? await postgresSourcePreviewSnapshot(new Date().toISOString(), postgresSourceConfig(), request) : null
    ),
    sync: {
      plan: async (request) => {
        const config = postgresSourceConfig();
        const catalog = await postgresDataConnectionConnectorCatalog(new Date().toISOString(), config, await postgresHealth(config));
        return connectorPlanSyncResponse(request, catalog.sources, catalog.syncs);
      }
    }
  };
}

function postgresFoundryWorkerRuntime(adapterId: string): DataConnectionConnectorAdapter["manifest"]["runtime"] {
  return {
    placement: "api_adapter",
    adapterId,
    worker: {
      type: "foundry_worker",
      isolation: "shared_process"
    },
    network: {
      egress: ["direct_egress", "agent_proxy"],
      defaultEgress: "direct_egress",
      agentProxyRole: "network_only"
    }
  };
}

export function createRedisConnectorAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: connectorManifest({
      id: "platform.redis",
      sourceTypeId: "redis",
      name: "Redis",
      vendor: "Redis",
      family: "NoSQL databases",
      protocol: "Redis",
      status: "experimental",
      authMode: "basic",
      tags: ["cache", "key-value", "preview"],
      networkPolicy: "Runtime must reach the configured Redis endpoint.",
      writebackPolicy: "Read-only keyspace/schema/preview snapshots.",
      operations: sourceOperationsWithSyncPlanning(),
      capabilities: sourceCapabilitiesWithSyncPlanning()
    }),
    catalog: (generatedAt) => {
      const config = redisSourceConfig();
      return redisDataConnectionConnectorCatalog(generatedAt, config, connectorRegistryConfigurationHealth({
        configured: Boolean(config.url),
        connectorName: "Redis",
        notConfiguredDiagnostic: "Set PLATFORM_REDIS_SOURCE_URL or REDIS_URL to enable the Redis connector."
      }));
    },
    discoverSources: async (request) => {
      const config = redisSourceConfig();
      return connectorDiscoverSourcesResponse(
        request,
        (await redisDataConnectionConnectorCatalog(new Date().toISOString(), config, await redisHealth(config))).sources
      );
    },
    testConnection: async (request) => {
      const health = await redisHealth(redisSourceConfig());
      return connectorTestConnectionResponse(request, health.status, health.summary, health.diagnostics);
    },
    sourceSchema: async (sourceId) => sourceId === REDIS_SOURCE_ID
      ? redisSourceSchemaSnapshot(new Date().toISOString(), await redisHealth(redisSourceConfig()))
      : null,
    sourcePreview: (sourceId, request = {}) => sourceId === REDIS_SOURCE_ID
      ? redisSourcePreviewSnapshot(new Date().toISOString(), redisSourceConfig(), request)
      : null,
    inspectSchema: async (request) => connectorInspectSchemaResponse(
      request,
      request.objectRef === REDIS_SOURCE_ID ? redisSourceSchemaSnapshot(new Date().toISOString(), await redisHealth(redisSourceConfig())) : null
    ),
    previewRecords: async (request) => connectorPreviewRecordsResponse(
      request,
      request.objectRef === REDIS_SOURCE_ID ? await redisSourcePreviewSnapshot(new Date().toISOString(), redisSourceConfig(), request) : null
    ),
    sync: {
      plan: async (request) => {
        const config = redisSourceConfig();
        const catalog = await redisDataConnectionConnectorCatalog(new Date().toISOString(), config, await redisHealth(config));
        return connectorPlanSyncResponse(request, catalog.sources, catalog.syncs);
      }
    }
  };
}

export function createS3ConnectorAdapter(options?:{appRoot:string;namespace:string}): DataConnectionConnectorAdapter {
  const sign=options?createDataConnectionSourceConfigurationWitness(options):undefined;
  const witness=(config:ReturnType<typeof s3SourceConfig>)=>sign?.({connector:"platform.s3",configuration:config,transport:{...resolvePlatformS3TransportPolicy({}),retryMode:"standard"},
    networkEnvironment:Object.fromEntries(["NODE_USE_ENV_PROXY","HTTP_PROXY","HTTPS_PROXY","NO_PROXY","http_proxy","https_proxy","no_proxy"].map(key=>[key,process.env[key]])),
    tls:{rejectUnauthorized:process.env.NODE_TLS_REJECT_UNAUTHORIZED!=="0",minVersion:DEFAULT_MIN_VERSION,maxVersion:DEFAULT_MAX_VERSION,ciphers:DEFAULT_CIPHERS,defaultCaCertificates:getCACertificates("default")}});
  return {
    manifest: connectorManifest({
      id: "platform.s3",
      sourceTypeId: "amazon-s3",
      name: "Amazon S3",
      vendor: "Amazon",
      family: "Filesystems and blob stores",
      protocol: "S3",
      status: "beta",
      authMode: "basic",
      tags: ["object-storage", "files", "preview"],
      networkPolicy: "Runtime must reach the configured S3-compatible endpoint.",
      writebackPolicy: "Inventory and preview are read-only; governed Pipeline Virtual Table publication may write Parquet snapshots when exports are enabled.",
      operations: sourceOperations(),
      capabilities: sourceCapabilities()
    }),
    capabilityContracts: [{
      kind: "virtual_table",
      availability: "available",
      operations: [],
      workerTypes: ["foundry_worker"],
      targetKinds: ["virtual_table"],
      transactionTypes: ["snapshot"],
      prerequisites: [
        "The S3 source must use direct Foundry-worker egress.",
        "Source exports and Pipeline imports must be enabled."
      ],
      limitations: [
        "Pipeline Builder writes Parquet Virtual Table outputs only.",
        "Append-only and streaming builds are not yet installed.",
        "Agent-worker connections are unsupported."
      ]
    }],
    catalog: (generatedAt) => {
      const state = s3SourceConfigState();
      const config = state.config;
      const catalog=s3DataConnectionConnectorCatalog(generatedAt, config, connectorRegistryConfigurationHealth({
        configured: state.configured,
        connectorName: "S3-compatible object storage",
        notConfiguredDiagnostic: state.diagnostic
      }));
      return {...catalog,sources:catalog.sources.map(source=>({...source,health:{...source.health,configurationWitness:witness(config)??"unavailable"}}))};
    },
    discoverSources: async (request) => {
      const state = s3SourceConfigState();
      if (!state.configured) {
        return connectorDiscoverSourcesResponse(
          request,
          s3DataConnectionConnectorCatalog(new Date().toISOString(), state.config, {
            status: "blocked",
            configured: false,
            summary: "S3-compatible object storage is not configured.",
            diagnostics: [state.diagnostic ?? "Configure the S3 connector before discovery."]
          }).sources
        );
      }
      const config = state.config;
      return connectorDiscoverSourcesResponse(
        request,
        (await s3DataConnectionConnectorCatalog(new Date().toISOString(), config, await s3Health(config))).sources
      );
    },
    testConnection: async (request) => {
      const state = s3SourceConfigState();
      const configurationWitness=witness(state.config);
      const health = state.configured
        ? await s3Health(state.config)
        : {
            status: "blocked" as const,
            configured: false,
            summary: "S3-compatible object storage is not configured.",
            diagnostics: [state.diagnostic ?? "Configure the S3 connector before testing."]
          };
      if(configurationWitness!==witness(s3SourceConfigState().config))return connectorTestConnectionResponse(request,"blocked","S3 Source configuration changed while the connection was checked.",["Recheck the current native Source configuration."]);
      const response=connectorTestConnectionResponse(request, health.status, health.summary, health.diagnostics);
      return {...response,...(configurationWitness?{healthEvidence:{configurationWitness,checkedAt:response.generatedAt,sourceTypeId:request.sourceTypeId,connectorSourceId:request.sourceId??S3_SOURCE_ID,
        source:{status:health.status,configured:state.configured,summary:health.summary,diagnostics:[...health.diagnostics]},syncs:[],agents:[]}}:{})};
    },
    sourceSchema: (sourceId) => sourceId === S3_SOURCE_ID
      ? configuredS3Snapshot((config) => s3SourceSchemaSnapshot(new Date().toISOString(), config))
      : null,
    sourcePreview: (sourceId, request = {}) => sourceId === S3_SOURCE_ID
      ? configuredS3Snapshot((config) => s3SourcePreviewSnapshot(new Date().toISOString(), config, request))
      : null,
    inspectSchema: async (request) => connectorInspectSchemaResponse(
      request,
      request.objectRef === S3_SOURCE_ID
        ? await configuredS3Snapshot((config) => s3SourceSchemaSnapshot(new Date().toISOString(), config))
        : null
    ),
    previewRecords: async (request) => connectorPreviewRecordsResponse(
      request,
      request.objectRef === S3_SOURCE_ID
        ? await configuredS3Snapshot((config) => s3SourcePreviewSnapshot(new Date().toISOString(), config, request))
        : null
    )
  };
}

function configuredS3Snapshot<T>(create: (config: ReturnType<typeof s3SourceConfig>) => T): T | null {
  const state = s3SourceConfigState();
  return state.configured ? create(state.config) : null;
}

export function createRestApiConnectorAdapter(): DataConnectionConnectorAdapter {
  const configuredSourceRuntime = configuredSourceRuntimeProfile("rest-api");
  return {
    manifest: connectorManifest({
      id: "platform.rest-api",
      sourceTypeId: "rest-api",
      name: "REST API",
      vendor: "Generic",
      family: "APIs and web services",
      protocol: "REST",
      status: "beta",
      authMode: "none",
      tags: ["api", "http", "json", "read-only"],
      networkPolicy: "Project instances are restricted to an exact endpoint allowlist and reject redirects.",
      writebackPolicy: "Read-only; generic REST mutations and webhooks are not exposed.",
      operations: [],
      capabilities: []
    }),
    configuredSourceRuntime,
    catalog: () => ({
      sourceTypes: [],
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "Optional API keys use project-scoped platform secret references.",
        writebackPolicy: "Generic REST API runtime is snapshot-only and read-only.",
        audit: ["Project-scoped REST API runtime operations are audited by Data Connection."]
      }
    })
  };
}

function configuredSourceRuntimeProfile(
  sourceTypeId: string
): NonNullable<DataConnectionConnectorAdapter["configuredSourceRuntime"]> {
  const profile = CONFIGURED_SOURCE_RUNTIME_PROFILES.find((candidate) =>
    candidate.sourceTypeIds.includes(sourceTypeId)
  );
  if (!profile) {
    throw new Error(`missing configured source runtime profile: ${sourceTypeId}`);
  }
  return {
    sourceTypeIds: [...profile.sourceTypeIds],
    operations: [...profile.operations],
    capabilityContracts: profile.capabilityContracts?.map((contract) => ({
      ...contract,
      operations: [...contract.operations],
      workerTypes: [...contract.workerTypes],
      targetKinds: [...contract.targetKinds],
      ...(contract.transactionTypes ? { transactionTypes: [...contract.transactionTypes] } : {}),
      ...(contract.continuousExecution
        ? {
            continuousExecution: {
              ...contract.continuousExecution,
              lease: { ...contract.continuousExecution.lease },
              retry: { ...contract.continuousExecution.retry },
              cancellation: { ...contract.continuousExecution.cancellation }
            }
          }
        : {}),
      ...(contract.prerequisites ? { prerequisites: [...contract.prerequisites] } : {}),
      ...(contract.limitations ? { limitations: [...contract.limitations] } : {})
    }))
  };
}

function connectorRegistryConfigurationHealth({
  configured,
  connectorName,
  notConfiguredDiagnostic
}: {
  configured: boolean;
  connectorName: string;
  notConfiguredDiagnostic?: string;
}) {
  return configured
    ? {
        status: "partial" as const,
        configured: true,
        connectivityDeferred: true,
        summary: `${connectorName} is configured; connectivity is checked when the source is opened or tested.`,
        diagnostics: ["Platform registry materialization does not perform external connectivity checks."]
      }
    : {
        status: "blocked" as const,
        configured: false,
        summary: `${connectorName} is not configured.`,
        diagnostics: [notConfiguredDiagnostic ?? `Configure ${connectorName} before opening or testing the source.`]
      };
}
