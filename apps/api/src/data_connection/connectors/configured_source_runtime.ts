import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformSecretStore } from "../../platform/secrets/platform_secret_store.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { sourceCredentialRef } from "../credentials/source_credentials.js";
import {
  dataConnectionConfiguredSourceResourceMetadata,
  dataConnectionSourceResourceMetadata
} from "../resources/project_source_resources.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import {
  postgresProjectCredential,
  postgresSourceConfigFromProject
} from "./postgres/postgres_connector_config.js";
import { createPostgresInstanceConnectorAdapter } from "./postgres/postgres_instance_adapter.js";
import { dataConnectionNetworkEgressPolicyById } from "../egress/network_egress_policy_registry.js";
import {
  restApiProjectCredential,
  restApiSourceConfigFromProject
} from "./rest/rest_connector_config.js";
import { createRestApiInstanceConnectorAdapter } from "./rest/rest_instance_adapter.js";
import { createOpenApplyConnectorAdapter } from "./openapply/adapter.js";
import { createMicrosoftGraphEducationConnectorAdapter } from "./microsoft_graph_education/adapter.js";
import { createGmailPersonalConnectorAdapter } from "./gmail_personal/adapter.js";
import { createSchoolKnowledgeConnectorAdapter } from "./school_knowledge/adapter.js";
import { createWebKnowledgeConnectorAdapter } from "./web_knowledge/adapter.js";
import { createFemConnectorAdapter } from "./gmsh_elmer/adapter.js";
import { createCadTakeoffConnectorAdapter } from "./cad_takeoff/adapter.js";
import { withConnectorTransactionCapabilities } from "./transaction_capability.js";

export const CONFIGURED_SOURCE_RUNTIME_PROFILES: ReadonlyArray<{
  sourceTypeIds: string[];
  operations: NonNullable<DataConnectionConnectorAdapter["configuredSourceRuntime"]>["operations"];
  capabilityContracts: NonNullable<DataConnectionConnectorAdapter["configuredSourceRuntime"]>["capabilityContracts"];
}> = [
  {
    sourceTypeIds: ["gmsh-elmer"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    capabilityContracts: [{
      kind: "batch_sync", availability: "conditional", operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"], targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"], prerequisites: ["Pinned project study and authenticated Gmsh / Elmer worker"],
      limitations: ["Full snapshot of independent conductors at 1 mV. Ideal contacts. No temperature or AC model."]
    }, {
      kind: "source_exploration", availability: "available", operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["foundry_worker"], targetKinds: []
    }]
  },
  {
    sourceTypeIds: ["public-web-knowledge"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    capabilityContracts: [{kind:"batch_sync",availability:"available",operations:["planSync","runSync"],workerTypes:["foundry_worker"],
      targetKinds:["connector_snapshot","mirror_dataset","dataset"],transactionTypes:["snapshot"],
      prerequisites:["An approved project source and independent web connector service are required."],limitations:["Bounded public HTML/text collection; no browser rendering or private-site login."]}]
  },
  {
    sourceTypeIds: ["cad-drawing-open-source"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    capabilityContracts: [{
      kind: "batch_sync",
      availability: "available",
      operations: ["planSync", "runSync"],
      workerTypes: ["local_runtime"],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"],
      prerequisites: ["A project-scoped CAD source, approved root, and reachable connector endpoint are required."],
      limitations: ["Read-only extraction; source drawings are never overwritten."]
    }, {
      kind: "source_exploration",
      availability: "available",
      operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["local_runtime"],
      targetKinds: []
    }]
  },
  {
    sourceTypeIds: ["postgresql"],
    operations: [
      "testConnection",
      "discoverSources",
      "inspectSchema",
      "previewRecords",
      "planSync",
      "runSync"
    ],
    capabilityContracts: [{
      kind: "batch_sync",
      availability: "available",
      operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"],
      prerequisites: ["A project-scoped run is required to publish a first-class Dataset resource."],
      limitations: [
        "Runs without project scope remain connector snapshots or internal mirrored datasets.",
        "Immutable mirror generations accept full snapshots only; incremental changes require a dedicated immutable append log."
      ]
    }, {
      kind: "cdc_sync",
      availability: "planned",
      operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["stream"],
      transactionTypes: ["append"],
      continuousExecution: {
        deliverySemantics: "at_least_once",
        checkpointKind: "postgres_lsn",
        acknowledgment: "after_atomic_materialization_commit",
        lease: {
          singleActiveConsumer: true,
          defaultDurationMs: 300_000
        },
        retry: {
          strategy: "exponential_backoff",
          preservesCheckpoint: true
        },
        cancellation: {
          cooperative: true,
          checkpointPreserved: true,
          pausePreventsDispatch: true
        }
      },
      prerequisites: [
        "A project-scoped run is required to publish a first-class Dataset resource.",
        "Configure a dedicated logical decoding slot.",
        "PostgreSQL wal_level must be logical.",
        "Select the single table bound to the configured slot."
      ],
      limitations: [
        "The immutable append-log destination and atomic replay path are not implemented; CDC dispatch is unavailable.",
        "Delivery is at-least-once; consumers must use stable row identity for idempotent replay.",
        "Cancellation is cooperative: pausing prevents new dispatch while an already committed materialization advances its checkpoint."
      ]
    }, {
      kind: "source_exploration",
      availability: "available",
      operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: []
    }]
  },
  {
    sourceTypeIds: ["rest-api", "oceans-x-weather", "oceans-x-vessel"],
    operations: [
      "testConnection",
      "discoverSources",
      "inspectSchema",
      "previewRecords",
      "planSync",
      "runSync"
    ],
    capabilityContracts: [{
      kind: "batch_sync",
      availability: "available",
      operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"],
      prerequisites: ["A project-scoped run is required to publish a first-class Dataset resource."],
      limitations: ["Runs without project scope remain connector snapshots or internal mirrored datasets."]
    }, {
      kind: "source_exploration",
      availability: "available",
      operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: []
    }]
  },
  {
    sourceTypeIds: ["openapply-public-api"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    capabilityContracts: [{
      kind: "batch_sync",
      availability: "available",
      operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"],
      prerequisites: ["A project-scoped OpenApply source, credential, and approved resource contract are required."],
      limitations: ["Live writeback remains separately approval-gated and disabled by default."]
    }, {
      kind: "source_exploration",
      availability: "available",
      operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: []
    }, {
      kind: "governed_writeback",
      availability: "conditional",
      operations: ["writeBackRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: [],
      prerequisites: ["Approved Action proposal, writable-field allowlist, optimistic revision, and connector-service live-write gate."],
      limitations: ["Update only; dry-run by default."]
    }]
  },
  {
    sourceTypeIds: ["microsoft-graph-education", "school-knowledge-documents"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync"],
    capabilityContracts: [{
      kind: "batch_sync",
      availability: "available",
      operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"],
      prerequisites: ["A project-scoped source and approved scope or document manifest are required."],
      limitations: ["Read-only ingestion; no source mutation operations are exposed."]
    }, {
      kind: "source_exploration",
      availability: "available",
      operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: []
    }]
  },
  {
    sourceTypeIds: ["gmail-personal"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    capabilityContracts: [{
      kind: "batch_sync",
      availability: "available",
      operations: ["planSync", "runSync"],
      workerTypes: ["foundry_worker"],
      targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
      transactionTypes: ["snapshot"],
      prerequisites: ["A project-scoped Gmail source, account-owner OAuth consent, an explicit approved-label or all-mail scope, and an evidence policy are required."],
      limitations: [
        "History checkpoints are mailbox-scope- and user-scoped; expired checkpoints require a reviewed full snapshot.",
        "Incremental mailbox updates require a dedicated immutable append or stream path and are not dispatched as mirror updates."
      ]
    }, {
      kind: "source_exploration",
      availability: "available",
      operations: ["discoverSources", "inspectSchema", "previewRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: []
    }, {
      kind: "governed_writeback",
      availability: "conditional",
      operations: ["writeBackRecords"],
      workerTypes: ["foundry_worker"],
      targetKinds: [],
      prerequisites: ["A persisted Foundry proposal, explicit human approval and justification, sufficient OAuth scope, and the operation-specific connector-service gate."],
      limitations: ["Dry-run is the default. Draft, send, mutation, and permanent-delete gates are independent; permanent delete requires exact record confirmation."]
    }]
  }
];

export interface ConfiguredSourceRuntimeAdapterOptions {
  sourceId: string;
  scope: DataConnectionProjectScope;
  registry: DataConnectionRegistryResponse;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  secrets?: PlatformSecretStore;
  connectorServiceFetch?: typeof fetch;
}

export type ConfiguredSourceRuntimeAdapterResolver = (
  options: ConfiguredSourceRuntimeAdapterOptions
) => Promise<DataConnectionConnectorAdapter | null>;

export const CONFIGURED_SOURCE_RUNTIME_LOOKUP_CONCURRENCY = 8;

export async function configuredSourceRuntimeAdapters(
  options: Omit<ConfiguredSourceRuntimeAdapterOptions, "sourceId"> & { sourceIds: readonly string[] },
  resolve: ConfiguredSourceRuntimeAdapterResolver = configuredSourceRuntimeAdapter
): Promise<DataConnectionConnectorAdapter[]> {
  const { sourceIds, ...sharedOptions } = options;
  const resolved = await mapWithConcurrency(
    sourceIds,
    CONFIGURED_SOURCE_RUNTIME_LOOKUP_CONCURRENCY,
    async (sourceId) => resolve({ ...sharedOptions, sourceId })
  );
  return resolved.filter((adapter): adapter is DataConnectionConnectorAdapter => Boolean(adapter));
}

export async function configuredSourceRuntimeAdapter(
  options: ConfiguredSourceRuntimeAdapterOptions
): Promise<DataConnectionConnectorAdapter | null> {
  const source = options.registry.sources.find((candidate) => candidate.id === options.sourceId);
  const binding = source?.projectBindings?.find((candidate) =>
    candidate.origin === "configured_source" && (!options.scope.projectId || candidate.projectId === options.scope.projectId)
  );
  const runtimeProfile = source
    ? CONFIGURED_SOURCE_RUNTIME_PROFILES.find((profile) => profile.sourceTypeIds.includes(source.kind))
    : undefined;
  if (!source || !binding || !runtimeProfile) return null;
  const projectResources = options.persistence?.projectResources;
  if (!projectResources?.getResource) return null;
  const resource = await projectResources.getResource(
    persistenceNamespace(options.storage?.namespace),
    binding.projectId,
    binding.resourceId ?? source.id,
    platformTenantScope(options.scope)
  );
  if (!resource || resource.projectId !== binding.projectId || resource.resourceId !== (binding.resourceId ?? source.id)
    || resource.status !== "active") return null;
  let metadata = dataConnectionConfiguredSourceResourceMetadata(resource);
  if (!metadata && source.kind === "cad-drawing-open-source") {
    const discovered = dataConnectionSourceResourceMetadata(resource);
    if (!discovered || discovered.sourceTypeId !== source.kind || discovered.sourceId === source.id || resource.status !== "active") return null;
    const parent = await projectResources.getResource(
      persistenceNamespace(options.storage?.namespace), binding.projectId, discovered.sourceId, platformTenantScope(options.scope)
    );
    if (!parent || parent.projectId !== binding.projectId || parent.resourceId !== discovered.sourceId || parent.status !== "active") return null;
    metadata = dataConnectionConfiguredSourceResourceMetadata(parent);
  }
  if (!metadata || metadata.sourceTypeId !== source.kind) return null;
  if (source.kind === "gmsh-elmer") {
    if (metadata.credentialMode !== "none" || metadata.connectionMode !== "direct") return null;
    return withConfiguredSourceCapabilityContracts(createFemConnectorAdapter({
      binding: {sourceId: source.id, projectId: binding.projectId, studySha256: metadata.configuration.studySha256},
      fetchImpl: options.connectorServiceFetch
    }), runtimeProfile);
  }
  const secret = metadata.credentialMode === "none" || !options.secrets
    ? null
    : await options.secrets.getSecret(sourceCredentialRef(source, {
        // Connector credentials are owned by the configured source inside the
        // project. A Pipeline run may add its own resourceId to the request
        // scope, but that must not redirect credential lookup to a
        // pipeline-resource-specific secret that the source UI never writes.
        projectId: binding.projectId
      }), platformTenantScope(options.scope));
  if (source.kind === "rest-api" || source.kind === "oceans-x-weather" || source.kind === "oceans-x-vessel") {
    const sourceType = options.registry.sourceTypes?.find((candidate) => candidate.id === source.kind);
    return withConfiguredSourceCapabilityContracts(createRestApiInstanceConnectorAdapter({
      sourceId: source.id,
      sourceName: source.name,
      sourceTypeId: source.kind,
      ...(source.kind === "rest-api" ? {} : { vendor: sourceType?.vendor }),
      config: restApiSourceConfigFromProject(
        metadata.configuration,
        restApiProjectCredential(secret),
        {
          sourceId: source.id,
          sourceName: source.name,
          credentialMode: metadata.credentialMode,
          egressPolicyId: metadata.egressPolicyId,
          connectionMode: metadata.connectionMode,
          policy: dataConnectionNetworkEgressPolicyById(metadata.egressPolicyId),
          attachedBy: "project_source_configuration"
        }
      )
    }), runtimeProfile);
  }
  if (source.kind === "openapply-public-api") {
    const token = openApplyProjectToken(secret);
    return withConfiguredSourceCapabilityContracts(createOpenApplyConnectorAdapter({
      endpoint: process.env.OPENAPPLY_CONNECTOR_SERVICE_URL
        ?? process.env.PLATFORM_OPENAPPLY_CONNECTOR_SERVICE_URL,
      runtime: {
        sourceId: source.id,
        configuration: metadata.configuration,
        token
      },
      fetchImpl: options.connectorServiceFetch
    }), runtimeProfile);
  }
  if (source.kind === "microsoft-graph-education") {
    return withConfiguredSourceCapabilityContracts(createMicrosoftGraphEducationConnectorAdapter({
      endpoint: process.env.MICROSOFT_GRAPH_CONNECTOR_SERVICE_URL
        ?? process.env.PLATFORM_MICROSOFT_GRAPH_CONNECTOR_SERVICE_URL,
      runtime: {
        sourceId: source.id,
        configuration: metadata.configuration,
        clientSecret: jsonCredentialField(secret, "clientSecret")
      },
      fetchImpl: options.connectorServiceFetch
    }), runtimeProfile);
  }
  if (source.kind === "gmail-personal") {
    return withConfiguredSourceCapabilityContracts(createGmailPersonalConnectorAdapter({
      endpoint: process.env.GMAIL_CONNECTOR_SERVICE_URL
        ?? process.env.PLATFORM_GMAIL_CONNECTOR_SERVICE_URL,
      runtime: {
        sourceId: source.id,
        configuration: metadata.configuration,
        clientSecret: jsonCredentialField(secret, "clientSecret"),
        refreshToken: jsonCredentialField(secret, "refreshToken")
      },
      fetchImpl: options.connectorServiceFetch
    }), runtimeProfile);
  }
  if (source.kind === "public-web-knowledge") {
    return withConfiguredSourceCapabilityContracts(createWebKnowledgeConnectorAdapter({endpoint:metadata.configuration.endpoint,
      runtime:{sourceId:source.id,configuration:metadata.configuration},fetchImpl:options.connectorServiceFetch}),runtimeProfile);
  }
  if (source.kind === "school-knowledge-documents") {
    return withConfiguredSourceCapabilityContracts(createSchoolKnowledgeConnectorAdapter({
      endpoint: process.env.SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_URL
        ?? process.env.PLATFORM_SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_URL,
      runtime: {
        sourceId: source.id,
        configuration: metadata.configuration,
        authToken: jsonCredentialField(secret, "authToken")
      },
      fetchImpl: options.connectorServiceFetch
    }), runtimeProfile);
  }
  if (source.kind === "cad-drawing-open-source") {
    return withConfiguredSourceCapabilityContracts(createCadTakeoffConnectorAdapter({
      endpoint: metadata.configuration.endpoint,
      runtime: {
        sourceId: source.id,
        configuration: metadata.configuration
      },
      fetchImpl: options.connectorServiceFetch
    }), runtimeProfile);
  }
  if (!options.secrets) return null;
  const credential = postgresProjectCredential(secret);
  return withConfiguredSourceCapabilityContracts(createPostgresInstanceConnectorAdapter({
    sourceId: source.id,
    sourceName: source.name,
    config: postgresSourceConfigFromProject(metadata.configuration, credential, {
      sourceId: source.id,
      policy: dataConnectionNetworkEgressPolicyById(metadata.egressPolicyId),
      attachedBy: "project_source_configuration"
    })
  }), runtimeProfile);
}

function withConfiguredSourceCapabilityContracts(
  adapter: DataConnectionConnectorAdapter,
  runtimeProfile: (typeof CONFIGURED_SOURCE_RUNTIME_PROFILES)[number]
): DataConnectionConnectorAdapter {
  return withConnectorTransactionCapabilities({
    ...adapter,
    capabilityContracts: runtimeProfile.capabilityContracts
  }, runtimeProfile.capabilityContracts);
}

function openApplyProjectToken(value: string | null): string {
  return jsonCredentialField(value, "token");
}

function jsonCredentialField(value: string | null, field: string): string {
  if (!value) return "";
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return typeof parsed[field] === "string" ? parsed[field].trim() : "";
  } catch {
    return "";
  }
}
