import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import type {
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorSyncPlan,
  DataConnectionSchemaField,
  DataConnectionSync,
  DataConnectionSyncArtifact,
  DataConnectionSourcePreviewRequest,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";
import type {
  DataConnectionConnectorAdapter,
  DataConnectionConnectorCatalog,
  DataConnectionConnectorExecutionOptions
} from "../adapter.js";
import type { DataConnectionConnectorArtifactStore } from "../connector_artifact_store.js";
import { createDataConnectionSourceFetch } from "../../egress/source_network_fetch.js";
import {
  connectorDiscoverObjectRefsResponse,
  connectorInspectSchemaResponse,
  connectorManifest,
  connectorPreviewRecordsResponse,
  connectorTestConnectionResponse,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution,
} from "../connector_adapter_helpers.js";
import {
  type WindchillEntitySetAvailability,
  type WindchillHealthProbe,
  windchillHealth
} from "./windchill_connector_client.js";
import { windchillDataConnectionConnectorCatalog } from "./windchill_connector_catalog.js";
import {
  WINDCHILL_CAD_SYNC_ID,
  WINDCHILL_CHANGE_SYNC_ID,
  WINDCHILL_DATA_ADMIN_SYNC_ID,
  WINDCHILL_DOCUMENTS_SYNC_ID,
  WINDCHILL_ONTOLOGY_DATA_SOURCES,
  WINDCHILL_PARTS_SYNC_ID,
  WINDCHILL_PRINCIPAL_SYNC_ID,
  WINDCHILL_SOURCE_ID,
  WINDCHILL_SYNC_ID,
  windchillCredentialsConfigured,
  type WindchillSourceConfig,
  windchillSourceConfig
} from "./windchill_connector_config.js";
import {
  windchillSourcePreviewSnapshot,
  windchillSourceSchemaSnapshot
} from "./windchill_connector_snapshots.js";
import {
  windchillIncrementalCapabilityFromMetadata,
  type WindchillIncrementalCapability
} from "./windchill_incremental.js";

export const WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
export const WINDCHILL_METADATA_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const WINDCHILL_EXTERNAL_READ_CONCURRENCY = 4;
const WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE =
  "Windchill mirror ingestion accepts SNAPSHOT transactions only; incremental changes require the dedicated immutable append log, which is not available yet.";

const WINDCHILL_CAPABILITY_CONTRACTS = [{
  kind: "batch_sync",
  availability: "available",
  operations: ["planSync", "runSync"],
  workerTypes: ["foundry_worker"],
  targetKinds: ["connector_snapshot", "mirror_dataset", "dataset"],
  transactionTypes: ["snapshot"],
  prerequisites: ["A project-scoped run is required to publish a first-class Dataset resource."],
  limitations: [
    "Windchill WRS incremental reads are not published until a dedicated immutable append-log destination is available.",
    "Windchill WRS does not expose a governed UPDATE transaction runtime."
  ]
}] satisfies NonNullable<DataConnectionConnectorAdapter["capabilityContracts"]>;

export function createWindchillConnectorAdapter(): DataConnectionConnectorAdapter {
  assertRetiredWindchillConnectorServiceIsNotConfigured();
  const catalogHealth = createWindchillCatalogHealthResolver();
  return {
    manifest: windchillApiAdapterManifest(),
    capabilityContracts: WINDCHILL_CAPABILITY_CONTRACTS,
    catalog: (generatedAt) => {
      const config = windchillSourceConfig();
      return windchillDataConnectionConnectorCatalog(
        generatedAt,
        config,
        catalogHealth.current(config) ?? windchillRegistryConfigurationHealth(config)
      );
    },
    discoverSources: async (request, executionOptions) => {
      const config = windchillSourceConfig();
      return connectorDiscoverObjectRefsResponse(
        request,
        await windchillConnectorObjectRefs(config, executionOptions)
      );
    },
    testConnection: async (request, executionOptions) => {
      const config = windchillSourceConfig();
      const health = await catalogHealth(config, { ...executionOptions, force: true });
      const checkedAt = requiredHealthCheckedAt(health);
      const catalog = windchillDataConnectionConnectorCatalog(new Date().toISOString(), config, health);
      const diagnostics = uniqueStrings([
        ...health.diagnostics,
        ...(health.entitySetAvailability?.diagnostics ?? [])
      ]);
      return {
        ...connectorTestConnectionResponse(
          request,
          health.status,
          health.summary,
          diagnostics
        ),
        healthEvidence: {
          checkedAt,
          sourceTypeId: "windchill-wrs",
          connectorSourceId: WINDCHILL_SOURCE_ID,
          source: {
            status: health.status,
            configured: health.configured,
            summary: health.summary,
            diagnostics
          },
          syncs: catalog.syncs.map((sync) => ({
            syncId: sync.id,
            status: sync.status,
            objectRefs: [...(sync.objectRefs ?? [])],
            blockers: [...sync.blockers],
            ...(sync.readiness ? { readiness: { ...sync.readiness } } : {})
          })),
          agents: catalog.agents.map((agent) => ({
            agentId: agent.id,
            status: agent.status,
            diagnostics: [...agent.diagnostics]
          }))
        }
      };
    },
    sourceSchema: async (sourceId) => sourceId === WINDCHILL_SOURCE_ID
      ? windchillSourceSchemaSnapshot(new Date().toISOString(), windchillSourceConfig(), await windchillHealth(windchillSourceConfig()))
      : null,
    sourcePreview: async (sourceId, request = {}) => {
      if (sourceId !== WINDCHILL_SOURCE_ID) return null;
      const config = windchillSourceConfig();
      return windchillSourcePreviewSnapshot(
        new Date().toISOString(),
        config,
        await catalogHealth(config),
        request
      );
    },
    inspectSchema: async (request, executionOptions) => connectorInspectSchemaResponse(
      request,
      request.objectRef === WINDCHILL_SOURCE_ID
        ? windchillSourceSchemaSnapshot(
          new Date().toISOString(),
          windchillSourceConfig(),
          await windchillHealth(windchillSourceConfig(), executionOptions)
        )
        : windchillObjectRefSchemaSnapshot(request.objectRef, windchillSourceConfig())
    ),
    previewRecords: async (request, executionOptions) => connectorPreviewRecordsResponse(
      request,
      request.objectRef === WINDCHILL_SOURCE_ID
        ? windchillSourcePreviewSnapshot(
          new Date().toISOString(),
          windchillSourceConfig(),
          await catalogHealth(windchillSourceConfig(), executionOptions),
          request
        )
        : await windchillObjectRefPreviewSnapshot(request.objectRef, windchillSourceConfig(), request, executionOptions)
    ),
    sync: {
      plan: async (request, executionOptions) => {
        const config = windchillSourceConfig();
        const generatedAt = new Date().toISOString();
        if ((request.transactionType ?? "snapshot") !== "snapshot") {
          return windchillDirectPlanSyncResponse(
            request,
            windchillDataConnectionConnectorCatalog(generatedAt, config, windchillRegistryConfigurationHealth(config)),
            windchillRegistryConfigurationHealth(config)
          );
        }
        const health = await catalogHealth(config, { ...executionOptions, force: true });
        const catalog = windchillDataConnectionConnectorCatalog(
          generatedAt,
          config,
          health
        );
        return windchillDirectPlanSyncResponse(request, catalog, health);
      },
      run: async (request, executionOptions) =>
        windchillDirectRunSyncResponse(request, windchillSourceConfig(), executionOptions)
    }
  };
}

function assertRetiredWindchillConnectorServiceIsNotConfigured(): void {
  const endpoint = process.env.WINDCHILL_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_WINDCHILL_CONNECTOR_SERVICE_URL;
  if (endpoint?.trim()) {
    throw new Error(
      "WINDCHILL_CONNECTOR_SERVICE_URL is retired because its inline artifact protocol is not bounded. Configure the governed Windchill source endpoint and streaming artifact store instead."
    );
  }
}

// Registry materialization owns a 3s adapter budget. Windchill must return an
// explicit blocked catalog before that boundary instead of disappearing from it.
const WINDCHILL_CATALOG_HEALTH_TIMEOUT_MS = 2_000;
const WINDCHILL_CATALOG_HEALTH_SNAPSHOT_TTL_MS = 30_000;

function windchillRegistryConfigurationHealth(config: WindchillSourceConfig): WindchillHealthProbe {
  if (!config.baseUrl) {
    return {
      status: "blocked",
      configured: false,
      rowCount: config.domains.length,
      summary: "Windchill base URL is not configured.",
      diagnostics: ["Set WINDCHILL_BASE_URL plus WINDCHILL_USERNAME and WINDCHILL_PASSWORD to enable the WRS connector."]
    };
  }
  if (!windchillCredentialsConfigured(config)) {
    return {
      status: "blocked",
      configured: false,
      rowCount: config.domains.length,
      summary: `Windchill endpoint is configured at ${config.publicEndpoint}, but credentials are missing.`,
      diagnostics: ["Set WINDCHILL_USERNAME and WINDCHILL_PASSWORD before live WRS syncs can run."]
    };
  }
  return {
    status: "partial",
    configured: true,
    rowCount: config.domains.length,
    summary: "Windchill WRS is configured; connectivity is checked when the source is opened or tested.",
    diagnostics: ["Platform registry materialization does not perform external connectivity checks."],
    entitySetAvailability: {
      availableObjectRefs: [],
      unknownDomains: [...config.domains],
      diagnostics: ["WRS metadata coverage has not been checked for this source interaction."]
    }
  };
}

function requiredHealthCheckedAt(health: WindchillHealthProbe): string {
  const checkedAt = health.checkedAt?.trim();
  if (!checkedAt || Number.isNaN(Date.parse(checkedAt))) {
    throw new Error("Windchill health probe did not report a valid checkedAt timestamp.");
  }
  return checkedAt;
}

interface WindchillCatalogHealthResolver {
  (
    config: WindchillSourceConfig,
    options?: { signal?: AbortSignal; force?: boolean }
  ): Promise<WindchillHealthProbe>;
  current(config: WindchillSourceConfig): WindchillHealthProbe | undefined;
}

function createWindchillCatalogHealthResolver(): WindchillCatalogHealthResolver {
  let inFlight: { key: string; promise: Promise<WindchillHealthProbe> } | null = null;
  let cached: { key: string; health: WindchillHealthProbe; expiresAt: number } | null = null;
  let latestEvidence: { key: string; health: WindchillHealthProbe } | null = null;
  const resolve = async (config: WindchillSourceConfig, options: { signal?: AbortSignal; force?: boolean } = {}) => {
    const key = windchillCatalogHealthCacheKey(config);
    if (!options.force && cached?.key === key && cached.expiresAt > Date.now()) return cached.health;
    if (inFlight?.key === key) return inFlight.promise;

    const promise = windchillCatalogHealth(config, options)
      .then((health) => {
        cached = { key, health, expiresAt: Date.now() + WINDCHILL_CATALOG_HEALTH_SNAPSHOT_TTL_MS };
        latestEvidence = { key, health };
        return health;
      })
      .finally(() => {
        if (inFlight?.key === key) inFlight = null;
      });
    inFlight = { key, promise };
    return promise;
  };
  resolve.current = (config: WindchillSourceConfig) => {
    const key = windchillCatalogHealthCacheKey(config);
    return latestEvidence?.key === key ? latestEvidence.health : undefined;
  };
  return resolve;
}

function windchillCatalogHealthCacheKey(config: WindchillSourceConfig): string {
  return [config.baseUrl, config.apiRoot, config.username, ...config.domains].join("|");
}

async function windchillCatalogHealth(
  config: WindchillSourceConfig,
  options: { signal?: AbortSignal } = {}
): Promise<WindchillHealthProbe> {
  if (!config.baseUrl || !windchillCredentialsConfigured(config)) return windchillHealth(config, options);
  const timeoutMs = Math.max(1, Math.min(config.timeoutMs, WINDCHILL_CATALOG_HEALTH_TIMEOUT_MS));
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let didTimeout = false;
  const timeout = new Promise<"timeout">((resolve) => {
    timeoutId = setTimeout(() => {
      didTimeout = true;
      controller.abort();
      resolve("timeout");
    }, timeoutMs);
  });
  try {
    const health = await Promise.race([
      windchillCatalogProbe(config, controller.signal),
      timeout
    ]);
    if (health !== "timeout" && !didTimeout) return health;
    return {
      status: "blocked",
      configured: true,
      rowCount: config.domains.length,
      summary: `Windchill live catalog health timed out for ${config.publicEndpoint}.`,
      diagnostics: [
        `Catalog health probe timed out after ${timeoutMs}ms.`,
        "Canonical Windchill health and metadata coverage were not verified."
      ],
      checkedAt: new Date().toISOString(),
      entitySetAvailability: {
        availableObjectRefs: [],
        unknownDomains: [...config.domains],
        diagnostics: [`WRS metadata coverage did not complete within ${timeoutMs}ms.`]
      }
    };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

async function windchillCatalogProbe(
  config: WindchillSourceConfig,
  signal: AbortSignal
): Promise<WindchillHealthProbe> {
  const health = await windchillHealth(config, { signal });
  if (health.status !== "ready") return health;
  const entitySetAvailability = await windchillCatalogEntitySetAvailability(config, signal);
  if (entitySetAvailability.unknownDomains.length) {
    return {
      ...health,
      status: "partial",
      summary: `Connected to ${config.publicEndpoint}; WRS metadata coverage is incomplete for ${entitySetAvailability.unknownDomains.join(", ")}.`,
      diagnostics: [...health.diagnostics, ...entitySetAvailability.diagnostics],
      entitySetAvailability
    };
  }
  return {
    ...health,
    summary: `Connected to ${config.publicEndpoint}; WRS metadata coverage verified for ${config.domains.length} domains.`,
    entitySetAvailability
  };
}

async function windchillCatalogEntitySetAvailability(
  config: WindchillSourceConfig,
  signal: AbortSignal
): Promise<WindchillEntitySetAvailability> {
  const results = await mapWithConcurrency(config.domains, WINDCHILL_EXTERNAL_READ_CONCURRENCY, async (domain) => {
    try {
      const metadata = await fetchMetadataDocument(config, domain, { signal });
      const entitySets = parseEntitySets(domain, metadata);
      if (!entitySets.length) {
        return {
          domain,
          objectRefs: [] as string[],
          incrementalCapabilities: {} as Record<string, WindchillIncrementalCapability>,
          diagnostic: `${domain}/$metadata did not list any entity sets.`
        };
      }
      return {
        domain,
        objectRefs: [
          ...entitySets.map((entitySet) => `entityset:${entitySet.domain}/${entitySet.name}`),
          ...parseNavigationProperties(domain, metadata)
        ],
        incrementalCapabilities: Object.fromEntries(entitySets.map((entitySet) => {
          const capability = windchillIncrementalCapabilityFromMetadata(
            entitySet.domain,
            entitySet.name,
            metadata,
            {
              modifiedField: config.incrementalModifiedField,
              ...(config.incrementalKeyField ? { keyField: config.incrementalKeyField } : {})
            }
          );
          return [capability.objectRef, capability];
        })),
        diagnostic: undefined
      };
    } catch (error) {
      return {
        domain,
        objectRefs: [] as string[],
        incrementalCapabilities: {} as Record<string, WindchillIncrementalCapability>,
        diagnostic: error instanceof Error ? error.message : String(error)
      };
    }
  });
  return {
    availableObjectRefs: Array.from(new Set(results.flatMap((result) => result.objectRefs))).sort(),
    unknownDomains: results.filter((result) => Boolean(result.diagnostic)).map((result) => result.domain).sort(),
    diagnostics: results.flatMap((result) => result.diagnostic
      ? [`${result.domain}: ${result.diagnostic}`]
      : []),
    incrementalCapabilities: Object.assign({}, ...results.map((result) => result.incrementalCapabilities ?? {}))
  };
}

interface WindchillEntitySet {
  domain: string;
  name: string;
}

const WINDCHILL_GENERIC_OBJECT_FIELDS: DataConnectionSchemaField[] = [
  { name: "Object ID", type: "CHAR", origin: "Windchill WRS/OData", linked: 4, sourceField: "id" },
  { name: "Number", type: "CHAR", origin: "Windchill WRS/OData", linked: 4, nullable: true, sourceField: "Number" },
  { name: "Name", type: "TEXT", origin: "Windchill WRS/OData", linked: 4, nullable: true, sourceField: "Name" },
  { name: "State", type: "CHAR", origin: "Windchill WRS/OData", linked: 2, nullable: true, sourceField: "State" },
  { name: "Version", type: "CHAR", origin: "Windchill WRS/OData", linked: 2, nullable: true, sourceField: "Version" },
  { name: "Modified At", type: "DATETIME", origin: "Windchill WRS/OData", linked: 1, nullable: true, sourceField: "LastModified" },
  { name: "Raw Type", type: "CHAR", origin: "Windchill WRS/OData", linked: 1, nullable: true, sourceField: "@odata.type" }
];

const WINDCHILL_METADATA_FIELDS: DataConnectionSchemaField[] = [
  { name: "Domain", type: "CHAR", origin: "Windchill WRS/OData", linked: 4, sourceField: "domain" },
  { name: "Entity Set", type: "CHAR", origin: "Windchill WRS/OData", linked: 4, sourceField: "entitySet" },
  { name: "Object Ref", type: "CHAR", origin: "Windchill WRS/OData", linked: 3, sourceField: "objectRef" },
  { name: "Endpoint", type: "URI", origin: "Windchill WRS/OData", linked: 2, sourceField: "endpoint" },
  { name: "Capability", type: "TEXT", origin: "Windchill WRS/OData", linked: 2, sourceField: "capability" },
  { name: "Notes", type: "TEXT", origin: "Windchill WRS/OData", linked: 1, nullable: true, sourceField: "notes" }
];

async function windchillConnectorObjectRefs(
  config: WindchillSourceConfig,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<DataConnectionConnectorObjectRef[]> {
  const domainObjectRefs = await mapWithConcurrency(config.domains, WINDCHILL_EXTERNAL_READ_CONCURRENCY, async (domain) => {
    const entitySets = await discoverEntitySetsForDomain(config, domain, executionOptions);
    return [
      windchillDomainObjectRef(config, domain, entitySets.length),
      ...entitySets.slice(0, 50).map((entitySet) =>
      windchillEntitySetObjectRef(config, entitySet)
      )
    ];
  });
  return [windchillRootObjectRef(config), ...domainObjectRefs.flat()];
}

function windchillRootObjectRef(config: WindchillSourceConfig): DataConnectionConnectorObjectRef {
  return {
    objectRef: WINDCHILL_SOURCE_ID,
    syncId: WINDCHILL_SYNC_ID,
    name: "Windchill WRS/OData",
    type: "windchill_wrs",
    path: config.publicEndpoint ?? config.apiRoot,
    description: "Configured Windchill WRS connector root.",
    childCount: config.domains.length,
    metadata: {
      domains: config.domains.join(", ")
    }
  };
}

function windchillDomainObjectRef(
  config: WindchillSourceConfig,
  domain: string,
  entitySetCount: number,
): DataConnectionConnectorObjectRef {
  return {
    objectRef: `domain:${domain}`,
    syncId: windchillDomainSyncId(domain),
    name: `${domain} domain`,
    type: "windchill_wrs_domain",
    path: `${config.apiRoot}/${domain}`,
    description: "Windchill WRS domain metadata surface.",
    childCount: entitySetCount,
    metadata: { domain, entitySetCount: String(entitySetCount), discovery: "metadata" }
  };
}

function windchillEntitySetObjectRef(
  config: WindchillSourceConfig,
  entitySet: WindchillEntitySet
): DataConnectionConnectorObjectRef {
  return {
    objectRef: `entityset:${entitySet.domain}/${entitySet.name}`,
    syncId: windchillDomainSyncId(entitySet.domain),
    name: entitySet.name,
    type: "windchill_wrs_entity_set",
    path: `${config.apiRoot}/${entitySet.domain}/${entitySet.name}`,
    description: `Windchill ${entitySet.domain} entity set.`,
    metadata: {
      domain: entitySet.domain,
      entitySet: entitySet.name,
      discovery: "metadata"
    }
  };
}

function windchillDomainSyncId(domain: string): string {
  switch (domain) {
    case "DataAdmin": return WINDCHILL_DATA_ADMIN_SYNC_ID;
    case "ProdMgmt": return WINDCHILL_PARTS_SYNC_ID;
    case "DocMgmt": return WINDCHILL_DOCUMENTS_SYNC_ID;
    case "CADDocumentMgmt": return WINDCHILL_CAD_SYNC_ID;
    case "ChangeMgmt": return WINDCHILL_CHANGE_SYNC_ID;
    case "PrincipalMgmt": return WINDCHILL_PRINCIPAL_SYNC_ID;
    default: throw new Error(`Windchill domain ${domain} does not declare an executable sync contract.`);
  }
}

async function discoverEntitySetsForDomain(
  config: WindchillSourceConfig,
  domain: string,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<WindchillEntitySet[]> {
  const entitySets = await fetchMetadataEntitySets(config, domain, executionOptions);
  if (!entitySets.length) {
    throw new Error(`Windchill WRS metadata did not expose any entity sets for ${domain}.`);
  }
  return entitySets;
}

async function fetchMetadataEntitySets(
  config: WindchillSourceConfig,
  domain: string,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<WindchillEntitySet[]> {
  return parseEntitySets(domain, await fetchMetadataDocument(config, domain, executionOptions));
}

async function fetchMetadataDocument(
  config: WindchillSourceConfig,
  domain: string,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<string> {
  if (!config.baseUrl || !config.username || !config.password) throw new Error("Windchill WRS credentials are not configured.");
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(executionOptions.signal?.reason);
  if (executionOptions.signal?.aborted) controller.abort(executionOptions.signal.reason);
  executionOptions.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await windchillSourceFetch(config)(windchillUrl(config, `${domain}/$metadata`), {
      headers: {
        accept: "application/xml, application/json;q=0.8",
        authorization: windchillBasicAuth(config)
      },
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Windchill WRS returned HTTP ${response.status} for ${domain}/$metadata.`);
    return (await readBoundedWindchillResponse(
      response,
      WINDCHILL_METADATA_MAX_RESPONSE_BYTES,
      "metadata"
    )).toString("utf8");
  } finally {
    clearTimeout(timeout);
    executionOptions.signal?.removeEventListener("abort", abortFromCaller);
  }
}

function parseEntitySets(domain: string, metadata: string): WindchillEntitySet[] {
  const names = new Set<string>();
  const regex = /<EntitySet\b[^>]*\bName=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(metadata)) !== null) {
    if (match[1]) names.add(match[1]);
  }
  return Array.from(names).map((name) => ({ domain, name }));
}

function parseNavigationProperties(domain: string, metadata: string): string[] {
  const names = new Set<string>();
  const regex = /<NavigationProperty\b[^>]*\bName=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(metadata)) !== null) {
    if (match[1]) names.add(match[1]);
  }
  return Array.from(names).map((name) => `navigation:${domain}/${name}`);
}

function windchillObjectRefSchemaSnapshot(objectRef: string, config: WindchillSourceConfig): DataConnectionSourceSchemaResponse | null {
  const entitySet = entitySetFromObjectRef(objectRef);
  if (!entitySet && !domainFromObjectRef(objectRef)) return null;
  const generatedAt = new Date().toISOString();
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: objectRef,
    sourceName: entitySet ? entitySet.name : `${domainFromObjectRef(objectRef)} domain`,
    sampledAt: generatedAt,
    fields: entitySet ? WINDCHILL_GENERIC_OBJECT_FIELDS : WINDCHILL_METADATA_FIELDS,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: `${objectRef}:schema:${generatedAt}`,
      syncIds: syncIdsForObjectRef(objectRef),
      ontologyDataSources: WINDCHILL_ONTOLOGY_DATA_SOURCES
    }
  };
}

async function windchillObjectRefPreviewSnapshot(
  objectRef: string,
  config: WindchillSourceConfig,
  request: DataConnectionSourcePreviewRequest = {},
  executionOptions: { signal?: AbortSignal } = {}
): Promise<DataConnectionSourcePreviewResponse | null> {
  const entitySet = entitySetFromObjectRef(objectRef);
  const domain = domainFromObjectRef(objectRef);
  if (!entitySet && !domain) return null;
  const generatedAt = new Date().toISOString();
  const fields = selectedFields(entitySet ? WINDCHILL_GENERIC_OBJECT_FIELDS : WINDCHILL_METADATA_FIELDS, request.fieldNames);
  const rows = entitySet
    ? await previewEntitySetRows(config, entitySet, fields, request, executionOptions)
    : await previewDomainRows(config, domain ?? config.domains[0] ?? "DataAdmin", fields, executionOptions);
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: objectRef,
    sourceName: entitySet ? entitySet.name : `${domain} domain`,
    sampledAt: generatedAt,
    fields,
    rows,
    rowCount: rows.length,
    masked: true,
    provenance: {
      provider: "connector_snapshot",
      actionable: true,
      actionability: "actionable_snapshot",
      snapshotId: `${objectRef}:preview:${generatedAt}`,
      syncIds: syncIdsForObjectRef(objectRef),
      ontologyDataSources: WINDCHILL_ONTOLOGY_DATA_SOURCES
    }
  };
}

function windchillDirectPlanSyncResponse(
  request: DataConnectionConnectorPlanSyncRequest,
  catalog: DataConnectionConnectorCatalog,
  health: WindchillHealthProbe
): DataConnectionConnectorPlanSyncResponse {
  const requestedRefs = uniqueStrings(request.objectRefs);
  const transactionType = request.transactionType ?? "snapshot";
  const incrementalBlockers = transactionType === "snapshot"
    ? []
    : [WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE];
  const requestedSyncIds = new Set<string>();
  const source = catalog.sources.find((candidate) => candidate.id === (request.sourceId ?? WINDCHILL_SOURCE_ID))
    ?? catalog.sources.find((candidate) => candidate.id === WINDCHILL_SOURCE_ID);
  for (const ref of requestedRefs) {
    if (catalog.syncs.some((sync) => sync.id === ref)) requestedSyncIds.add(ref);
    for (const syncId of windchillSyncIdsForPlanObjectRef(ref)) requestedSyncIds.add(syncId);
  }
  const plans = catalog.syncs
    .filter((sync) =>
      !requestedRefs.length
        || requestedSyncIds.has(sync.id)
        || requestedRefs.includes(sync.sourceId)
    )
    .map((sync): DataConnectionConnectorSyncPlan => {
      const requestedSyncObjectRefs = requestedRefs.filter((ref) =>
        windchillSyncIdsForPlanObjectRef(ref).includes(sync.id)
      );
      const scopedPlan = windchillScopedSyncPlan(sync, requestedSyncObjectRefs);
      return {
        syncId: sync.id,
        sourceId: sync.sourceId,
        name: sync.name,
        mode: request.mode ?? sync.mode,
        transactionType: request.transactionType ?? sync.transactionType ?? "snapshot",
        target: request.targetFolder ?? sync.target,
        objectRefs: scopedPlan.objectRefs,
        blockers: uniqueStrings([
          ...scopedPlan.blockers,
          ...incrementalBlockers,
          ...(source?.status === "blocked" ? source.health.diagnostics : [])
        ])
      };
    });
  return {
    ok: plans.length > 0 && plans.every((plan) => plan.blockers.length === 0),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "planSync",
    diagnostics: plans.length
      ? []
      : [{
          severity: "error",
          code: "connector.sync.not_found",
          message: `No Windchill sync plan is available for ${requestedRefs.join(", ") || request.sourceId || request.sourceTypeId}.`
        }],
    plans
  };
}

function windchillScopedSyncPlan(
  sync: DataConnectionSync,
  requestedObjectRefs: string[]
): { objectRefs: string[]; blockers: string[] } {
  if (!requestedObjectRefs.length) {
    return {
      objectRefs: sync.objectRefs?.length ? [...sync.objectRefs] : [],
      blockers: uniqueStrings([
        ...sync.blockers,
        ...(!sync.objectRefs?.length ? [`Sync ${sync.id} does not declare an executable object scope.`] : [])
      ])
    };
  }

  const readiness = sync.readiness;
  if (!readiness) {
    return {
      objectRefs: [],
      blockers: [`Sync ${sync.id} does not publish readiness evidence for requested object scope ${requestedObjectRefs.join(", ")}.`]
    };
  }
  const unavailable = requestedObjectRefs.filter((ref) => !readiness.availableObjectRefs.includes(ref));
  const unknownDomains = new Set(readiness.unknownDomains.map((domain) => domain.toLowerCase()));
  const unverified = requestedObjectRefs.filter((ref) => {
    const domain = domainFromObjectRef(ref)?.toLowerCase();
    return Boolean(domain && unknownDomains.has(domain));
  });
  const blockers = uniqueStrings([
    ...(unavailable.length ? [`Requested Windchill WRS object scope is unavailable: ${unavailable.join(", ")}.`] : []),
    ...(unverified.length ? [`Requested Windchill WRS object scope is unverified: ${unverified.join(", ")}.`] : [])
  ]);
  return {
    objectRefs: blockers.length ? [] : uniqueStrings(requestedObjectRefs),
    blockers
  };
}

async function windchillDirectRunSyncResponse(
  request: DataConnectionConnectorRunSyncRequest,
  config: WindchillSourceConfig,
  executionOptions: DataConnectionConnectorExecutionOptions = {}
): Promise<DataConnectionConnectorRunSyncResponse> {
  const generatedAt = new Date().toISOString();
  const syncId = request.syncIds?.[0] ?? WINDCHILL_SYNC_ID;
  const transactionType = request.transactionType ?? "snapshot";
  if (transactionType !== "snapshot") {
    return windchillUnsupportedTransactionRun(request, generatedAt, syncId);
  }
  const requestObjectRefs: string[] = Array.isArray(request.objectRefs) ? request.objectRefs : [];
  const objectRefs: string[] = requestObjectRefs.length ? requestObjectRefs : [WINDCHILL_SOURCE_ID];
  const coverageHealth = objectRefs.includes(WINDCHILL_SOURCE_ID)
    ? await windchillCatalogProbe(config, executionOptions.signal ?? new AbortController().signal)
    : undefined;
  const unavailableCoverageDomains = coverageHealth?.entitySetAvailability?.unknownDomains ?? [];
  if (coverageHealth && (
    coverageHealth.status !== "ready"
    || !coverageHealth.entitySetAvailability
    || unavailableCoverageDomains.length > 0
  )) {
    const blockers = uniqueStrings([
      coverageHealth.summary,
      ...coverageHealth.diagnostics,
      ...unavailableCoverageDomains.map((domain) => `Live WRS metadata is unavailable for ${domain}.`)
    ]);
    const runId = randomUUID();
    return {
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt,
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "runSync",
      diagnostics: blockers.map((message) => ({
        severity: "error" as const,
        code: "windchill.wrs.coverage_unavailable",
        message,
        target: WINDCHILL_SOURCE_ID
      })),
      runs: [{
        runId,
        syncId,
        syncName: windchillSyncName(syncId),
        sourceId: WINDCHILL_SOURCE_ID,
        sourceName: "Windchill WRS/OData",
        status: "blocked",
        mode: "batch",
        transactionType,
        target: windchillSyncTarget(syncId),
        dryRun: request.dryRun ?? true,
        rows: 0,
        startedAt: generatedAt,
        finishedAt: generatedAt,
        detail: "Windchill WRS coverage sync was blocked because live metadata coverage could not be verified.",
        blockers,
        toolNames: ["windchill.wrs.metadata", "windchill.direct_adapter"],
        artifacts: []
      }]
    };
  }
  const artifacts = (await mapWithConcurrency(objectRefs, WINDCHILL_EXTERNAL_READ_CONCURRENCY, (objectRef) =>
    windchillSyncArtifactForObjectRef(
      objectRef,
      config,
      generatedAt,
      executionOptions,
      coverageHealth
    )
  )).filter((artifact): artifact is DataConnectionSyncArtifact => Boolean(artifact));
  const rows = artifacts.reduce((total, artifact) => total + (artifact.rowCount ?? artifact.rows?.length ?? 0), 0);
  const runId = randomUUID();
  const checkpointAfter = generatedAt;
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt,
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "runSync",
    diagnostics: [],
    runs: [{
      runId,
      syncId,
      syncName: windchillSyncName(syncId),
      sourceId: WINDCHILL_SOURCE_ID,
      sourceName: "Windchill WRS/OData",
      status: "completed",
      mode: "batch",
      transactionType,
      checkpointAfter,
      sourceCursor: checkpointAfter,
      target: windchillSyncTarget(syncId),
      dryRun: request.dryRun ?? true,
      rows,
      startedAt: generatedAt,
      finishedAt: generatedAt,
      detail: windchillRunSyncDetail(rows),
      blockers: [],
      toolNames: ["windchill.wrs.metadata", "windchill.wrs.preview", "windchill.direct_adapter"],
      artifacts
    }]
  };
}

function windchillUnsupportedTransactionRun(
  request: DataConnectionConnectorRunSyncRequest,
  generatedAt: string,
  syncId: string
): DataConnectionConnectorRunSyncResponse {
  const transactionType = request.transactionType ?? "snapshot";
  return {
    ok: false,
    kind: "data_connection_connector_response",
    generatedAt,
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "runSync",
    diagnostics: [{
      severity: "error",
      code: "windchill.wrs.incremental_unavailable",
      message: WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE,
      target: syncId
    }],
    runs: [{
      runId: randomUUID(),
      syncId,
      syncName: windchillSyncName(syncId),
      sourceId: WINDCHILL_SOURCE_ID,
      sourceName: "Windchill WRS/OData",
      status: "blocked",
      mode: "batch",
      transactionType,
      ...(request.checkpointBefore ? { checkpointBefore: request.checkpointBefore } : {}),
      target: windchillSyncTarget(syncId),
      dryRun: request.dryRun ?? true,
      rows: 0,
      startedAt: generatedAt,
      finishedAt: generatedAt,
      detail: WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE,
      blockers: [WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE],
      toolNames: ["windchill.snapshot"],
      artifacts: []
    }]
  };
}
function windchillRunSyncDetail(rows: number): string {
  if (rows > 0) {
    return `Windchill WRS sync materialized ${rows} row${rows === 1 ? "" : "s"} into governed mirror artifacts.`;
  }
  return "Windchill WRS sync completed; no rows were returned for the selected object references.";
}

async function windchillSyncArtifactForObjectRef(
  objectRef: string,
  config: WindchillSourceConfig,
  generatedAt: string,
  executionOptions: DataConnectionConnectorExecutionOptions = {},
  coverageHealth?: WindchillHealthProbe
): Promise<DataConnectionSyncArtifact | null> {
  const entitySet = entitySetFromObjectRef(objectRef);
  const domain = domainFromObjectRef(objectRef);
  if (!entitySet && !domain && objectRef !== WINDCHILL_SOURCE_ID) return null;
  const artifactRef = entitySet ? `entityset:${entitySet.domain}/${entitySet.name}` : objectRef;
  if (objectRef === WINDCHILL_SOURCE_ID) {
    if (!coverageHealth) return null;
    const coverage = windchillSourcePreviewSnapshot(generatedAt, config, coverageHealth, { limit: config.previewLimit });
    return {
      artifactId: `windchill:${WINDCHILL_SYNC_ID}:${artifactRef}:coverage`,
      kind: "profile_summary",
      name: "Windchill WRS live metadata coverage",
      entityRef: artifactRef,
      fields: coverage.fields,
      rows: coverage.rows,
      rowCount: coverage.rows.length,
      truncated: false,
      generatedAt,
      metadata: {
        sourceTypeId: "windchill-wrs",
        objectRef: artifactRef
      }
    };
  }
  if (!entitySet) return null;
  const fields = WINDCHILL_GENERIC_OBJECT_FIELDS;
  const artifactId = `windchill:${syncIdsForObjectRef(artifactRef)[0] ?? WINDCHILL_SYNC_ID}:${artifactRef}:snapshot`;
  const rowDataReference = await requiredWindchillArtifactStore(executionOptions.artifactStore).writeRows({
    artifactId,
    rows: streamEntitySetArtifactRows(config, entitySet, fields, executionOptions),
    signal: executionOptions.signal
  });
  return {
    artifactId,
    kind: "snapshot_table",
    name: `Windchill ${entitySet.name} snapshot`,
    entityRef: artifactRef,
    fields,
    rowDataReference,
    rowCount: rowDataReference.rowCount,
    truncated: false,
    generatedAt,
    metadata: {
      sourceTypeId: "windchill-wrs",
      objectRef: artifactRef,
      storage: "platform_blob_ndjson_rows",
      digestAlgorithm: "sha256"
    }
  };
}

function windchillSyncName(syncId: string): string {
  if (syncId === WINDCHILL_DATA_ADMIN_SYNC_ID) return "Windchill data administration metadata";
  if (syncId === WINDCHILL_PARTS_SYNC_ID) return "Windchill parts and BOM";
  if (syncId === WINDCHILL_DOCUMENTS_SYNC_ID) return "Windchill documents and content readiness";
  if (syncId === WINDCHILL_CAD_SYNC_ID) return "Windchill CAD relationships";
  if (syncId === WINDCHILL_CHANGE_SYNC_ID) return "Windchill change traceability";
  if (syncId === WINDCHILL_PRINCIPAL_SYNC_ID) return "Windchill principal directory";
  return "Windchill WRS coverage preview";
}

function windchillSyncTarget(syncId: string): string {
  if (syncId === WINDCHILL_DATA_ADMIN_SYNC_ID) return "Containers, folders, lifecycle, and type-definition metadata";
  if (syncId === WINDCHILL_PARTS_SYNC_ID) return "WTPart, part usage, and product structure snapshots";
  if (syncId === WINDCHILL_DOCUMENTS_SYNC_ID) return "WTDocument metadata and primary-content readiness";
  if (syncId === WINDCHILL_CAD_SYNC_ID) return "CAD document and CAD-to-part relationship snapshots";
  if (syncId === WINDCHILL_CHANGE_SYNC_ID) return "Change requests, notices, tasks, and affected object traceability";
  if (syncId === WINDCHILL_PRINCIPAL_SYNC_ID) return "Users, groups, license groups, and principals";
  return "Windchill WRS metadata and relationship coverage";
}

async function previewDomainRows(
  config: WindchillSourceConfig,
  domain: string,
  fields: DataConnectionSchemaField[],
  executionOptions: { signal?: AbortSignal } = {}
): Promise<string[][]> {
  return (await fetchMetadataEntitySets(config, domain, executionOptions))
    .map((entitySet) => {
      const name = entitySet.name;
      return {
        Domain: domain,
        "Entity Set": name,
        "Object Ref": `entityset:${domain}/${name}`,
        Endpoint: windchillUrl(config, `${domain}/${name}`),
        Capability: capabilityForEntitySet(name),
        Notes: "Read-only WRS metadata surface."
      };
    })
    .map((row) => fields.map((field) => String(row[field.name as keyof typeof row] ?? "")));
}

async function previewEntitySetRows(
  config: WindchillSourceConfig,
  entitySet: WindchillEntitySet,
  fields: DataConnectionSchemaField[],
  request: DataConnectionSourcePreviewRequest,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<string[][]> {
  const records = await fetchEntitySetRecords(config, entitySet, boundedPreviewLimit(config, request), executionOptions);
  return records.map((record) => fields.map((field) => valueFrom(record, field.sourceField ?? field.name)));
}

async function fetchEntitySetRecords(
  config: WindchillSourceConfig,
  entitySet: WindchillEntitySet,
  limit: number,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<Array<Record<string, unknown>>> {
  return fetchEntitySetRecordsPage(config, windchillEntitySetRecordsPath(entitySet, limit), executionOptions);
}

class WindchillObjectSurfaceError extends Error {
  readonly details: { code: "WINDCHILL_OBJECT_SURFACE_UNAVAILABLE"; upstreamStatus: number };
  readonly publicMessage: string;
  readonly status: number;

  constructor(readonly objectPath: string, readonly upstreamStatus: number) {
    super(`Windchill WRS returned HTTP ${upstreamStatus} for ${objectPath}.`);
    this.details = { code: "WINDCHILL_OBJECT_SURFACE_UNAVAILABLE", upstreamStatus };
    this.publicMessage = this.message;
    this.status = upstreamStatus === 404 ? 404 : upstreamStatus === 429 ? 429 : 502;
  }
}

async function* streamEntitySetArtifactRows(
  config: WindchillSourceConfig,
  entitySet: WindchillEntitySet,
  fields: DataConnectionSchemaField[],
  executionOptions: DataConnectionConnectorExecutionOptions = {}
) {
  const pageSize = config.syncPageSize;
  let rowCount = 0;
  let requestPath = windchillEntitySetRecordsPath(entitySet, pageSize);
  const seenContinuations = new Set<string>();
  while (rowCount < config.syncMaxRows) {
    const page = await fetchEntitySetRecordsPageEnvelope(config, requestPath, executionOptions);
    for (const record of page.records) {
      rowCount += 1;
      if (rowCount > config.syncMaxRows) {
        throw new Error(`Windchill WRS sync exceeded the ${config.syncMaxRows}-row safety limit for ${entitySet.domain}/${entitySet.name}.`);
      }
      yield {
        row: fields.map((field) => valueFrom(record, field.sourceField ?? field.name)),
        rowKey: windchillSnapshotRowKey(entitySet, record, rowCount)
      };
    }
    if (page.nextLink) {
      if (seenContinuations.has(page.nextLink)) {
        throw new Error(`Windchill WRS snapshot continuation did not advance for ${entitySet.domain}/${entitySet.name}.`);
      }
      seenContinuations.add(page.nextLink);
      requestPath = page.nextLink;
      continue;
    }
    if (page.records.length < pageSize) return;
    throw new Error(
      `Windchill WRS returned a full ${pageSize}-row page for ${entitySet.domain}/${entitySet.name} without an @odata.nextLink; offset fallback is retired because it cannot prove a stable snapshot.`
    );
  }
  throw new Error(`Windchill WRS sync reached the ${config.syncMaxRows}-row safety limit for ${entitySet.domain}/${entitySet.name}; no partial snapshot was published.`);
}

function windchillSnapshotRowKey(
  entitySet: WindchillEntitySet,
  record: Record<string, unknown>,
  rowNumber: number
): string {
  for (const field of ["ID", "Oid", "oid", "id", "Number", "number"]) {
    const value = valueFrom(record, field).trim();
    if (value) return `${entitySet.domain}/${entitySet.name}:${field}=${value}`;
  }
  throw new Error(
    `Windchill WRS snapshot row ${rowNumber} for ${entitySet.domain}/${entitySet.name} has no stable ID, Oid, or Number identity.`
  );
}

function requiredWindchillArtifactStore(
  artifactStore: DataConnectionConnectorArtifactStore | undefined
): DataConnectionConnectorArtifactStore {
  if (!artifactStore) {
    throw new Error("Windchill live sync requires the platform streaming artifact store; inline row artifacts are retired.");
  }
  return artifactStore;
}

async function fetchEntitySetRecordsPage(
  config: WindchillSourceConfig,
  path: string,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<Array<Record<string, unknown>>> {
  return (await fetchEntitySetRecordsPageEnvelope(config, path, executionOptions)).records;
}

async function fetchEntitySetRecordsPageEnvelope(
  config: WindchillSourceConfig,
  path: string,
  executionOptions: { signal?: AbortSignal } = {}
): Promise<{ records: Array<Record<string, unknown>>; nextLink?: string }> {
  if (!config.baseUrl || !config.username || !config.password) throw new Error("Windchill WRS credentials are not configured.");
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(executionOptions.signal?.reason);
  if (executionOptions.signal?.aborted) controller.abort(executionOptions.signal.reason);
  executionOptions.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await windchillSourceFetch(config)(windchillPageUrl(config, path), {
      headers: {
        accept: "application/json",
        authorization: windchillBasicAuth(config)
      },
      signal: controller.signal
    });
    if (!response.ok) throw new WindchillObjectSurfaceError(path, response.status);
    const parsed = await readBoundedEntityPageJson(response);
    const collection = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.value)
      ? parsed.value
      : [];
    const nextLink = isRecord(parsed)
      ? boundedWindchillNextLink(parsed["@odata.nextLink"] ?? parsed["odata.nextLink"])
      : undefined;
    return {
      records: collection.filter(isRecord),
      ...(nextLink ? { nextLink } : {})
    };
  } finally {
    clearTimeout(timeout);
    executionOptions.signal?.removeEventListener("abort", abortFromCaller);
  }
}

function boundedWindchillNextLink(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || value.length > 4_096) {
    throw new Error("Windchill WRS @odata.nextLink must be a bounded string URL.");
  }
  return value;
}

async function readBoundedEntityPageJson(response: Response): Promise<unknown> {
  const content = await readBoundedWindchillResponse(
    response,
    WINDCHILL_ENTITY_PAGE_MAX_RESPONSE_BYTES,
    "entity"
  );
  try {
    return JSON.parse(content.toString("utf8")) as unknown;
  } catch {
    throw new Error("Windchill WRS entity response is not valid JSON.");
  }
}

async function readBoundedWindchillResponse(
  response: Response,
  maxBytes: number,
  label: string
): Promise<Buffer> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Windchill WRS ${label} response exceeded ${maxBytes} bytes.`);
  }
  if (!response.body) throw new Error(`Windchill WRS ${label} response was empty.`);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Windchill WRS ${label} response exceeded ${maxBytes} bytes.`);
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalBytes);
}

function windchillEntitySetRecordsPath(
  entitySet: WindchillEntitySet,
  limit: number,
  skip = 0
): string {
  return `${entitySet.domain}/${entitySet.name}?$top=${limit}${skip ? `&$skip=${skip}` : ""}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function selectedFields(fields: DataConnectionSchemaField[], fieldNames: string[] | undefined): DataConnectionSchemaField[] {
  const requested = new Set((fieldNames ?? []).map((field) => field.trim()).filter(Boolean));
  return fields.filter((field) => !requested.size || requested.has(field.name)).slice(0, 25);
}

function boundedPreviewLimit(config: WindchillSourceConfig, request: DataConnectionSourcePreviewRequest): number {
  const requested = typeof request.limit === "number" && Number.isFinite(request.limit)
    ? request.limit
    : config.previewLimit;
  return Math.max(1, Math.min(50, requested));
}

function domainFromObjectRef(objectRef: string): string | undefined {
  return /^domain:([^:\s]+)$/i.exec(objectRef)?.[1] ?? entitySetFromObjectRef(objectRef)?.domain;
}

function entitySetFromObjectRef(objectRef: string): WindchillEntitySet | undefined {
  const match = /^entityset:([^/]+)\/([^/]+)$/i.exec(objectRef.trim());
  return match?.[1] && match[2] ? { domain: match[1], name: match[2] } : undefined;
}

function syncIdsForObjectRef(objectRef: string): string[] {
  const entitySet = entitySetFromObjectRef(objectRef);
  const domain = domainFromObjectRef(objectRef);
  if (!entitySet) {
    if (domain?.toLowerCase() === "dataadmin") return [WINDCHILL_DATA_ADMIN_SYNC_ID];
    if (domain?.toLowerCase() === "prodmgmt") return [WINDCHILL_PARTS_SYNC_ID];
    if (domain?.toLowerCase() === "docmgmt") return [WINDCHILL_DOCUMENTS_SYNC_ID];
    if (domain?.toLowerCase() === "caddocumentmgmt") return [WINDCHILL_CAD_SYNC_ID];
    if (domain?.toLowerCase() === "changemgmt") return [WINDCHILL_CHANGE_SYNC_ID];
    if (domain?.toLowerCase() === "principalmgmt") return [WINDCHILL_PRINCIPAL_SYNC_ID];
    return [WINDCHILL_SYNC_ID];
  }
  const key = `${entitySet.domain.toLowerCase()}/${entitySet.name.toLowerCase()}`;
  if ([
    "dataadmin/containers",
    "dataadmin/folders",
    "dataadmin/lifecyclestates",
    "dataadmin/typedefinitions"
  ].includes(key)) return [WINDCHILL_DATA_ADMIN_SYNC_ID];
  if ([
    "prodmgmt/parts",
    "prodmgmt/partuses",
    "prodmgmt/partalternates",
    "prodmgmt/partrepresentations",
    "prodmgmt/vendorparts",
    "prodmgmt/manufacturerparts",
    "prodmgmt/supplierparts"
  ].includes(key)) return [WINDCHILL_PARTS_SYNC_ID];
  if (["docmgmt/documents", "docmgmt/documentcontents", "docmgmt/documentuses"].includes(key)) return [WINDCHILL_DOCUMENTS_SYNC_ID];
  if (["caddocumentmgmt/caddocuments", "caddocumentmgmt/caddocumentuses", "caddocumentmgmt/buildrules"].includes(key)) return [WINDCHILL_CAD_SYNC_ID];
  if ([
    "changemgmt/changeorders",
    "changemgmt/changenotices",
    "changemgmt/changeables",
    "changemgmt/remotechangeitems",
    "changemgmt/changetasks",
    "changemgmt/genericchangerequests",
    "changemgmt/changerequests",
    "changemgmt/problemreports",
    "changemgmt/variances",
    "changemgmt/changeissues"
  ].includes(key)) return [WINDCHILL_CHANGE_SYNC_ID];
  if ([
    "principalmgmt/groups",
    "principalmgmt/users",
    "principalmgmt/licensegroups",
    "principalmgmt/principals",
    "principalmgmt/organizations"
  ].includes(key)) return [WINDCHILL_PRINCIPAL_SYNC_ID];
  return [WINDCHILL_SYNC_ID];
}

function windchillSyncIdsForPlanObjectRef(objectRef: string): string[] {
  if (objectRef === WINDCHILL_SOURCE_ID) return [WINDCHILL_SYNC_ID];
  if (!domainFromObjectRef(objectRef) && !entitySetFromObjectRef(objectRef)) return [];
  return syncIdsForObjectRef(objectRef);
}

function uniqueStrings(values: string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const value of values.map((item) => String(item ?? "").trim()).filter(Boolean)) {
    if (seen.has(value)) continue;
    seen.add(value);
    unique.push(value);
  }
  return unique;
}

function capabilityForEntitySet(entitySet: string): string {
  const normalized = entitySet.toLowerCase();
  if (normalized.includes("part")) return "part and BOM read";
  if (normalized.includes("document")) return "document metadata and content readiness";
  if (normalized.includes("cad")) return "CAD relationship read";
  if (normalized.includes("change")) return "change traceability";
  if (normalized.includes("user") || normalized.includes("group") || normalized.includes("organization")) return "principal enrichment";
  return "metadata discovery";
}

function windchillUrl(config: WindchillSourceConfig, path: string): string {
  const relativePath = path.replace(/^\//, "");
  if (!config.baseUrl) return `${config.apiRoot}/${relativePath}`;
  return `${config.baseUrl}${config.apiRoot}/${relativePath}`;
}

function windchillPageUrl(config: WindchillSourceConfig, path: string): string {
  if (/^https?:\/\//iu.test(path)) return assertWindchillPageUrlOnConfiguredOrigin(config, path);
  return windchillUrl(config, path);
}

function assertWindchillPageUrlOnConfiguredOrigin(config: WindchillSourceConfig, candidate: string): string {
  const target = new URL(candidate);
  const configured = new URL(`${config.baseUrl ?? ""}${config.apiRoot}`);
  if (target.origin !== configured.origin) {
    throw new Error("Windchill WRS page endpoint must remain on the configured origin.");
  }
  if (target.username || target.password) {
    throw new Error("Windchill WRS page endpoint must not contain URL credentials.");
  }
  return candidate;
}

function windchillSourceFetch(config: WindchillSourceConfig): typeof fetch {
  if (!config.networkRoute) throw new Error("Windchill source requires an attached active network egress policy.");
  return createDataConnectionSourceFetch({
    connectorId: "platform.windchill",
    route: config.networkRoute
  });
}

function windchillBasicAuth(config: WindchillSourceConfig): string {
  return `Basic ${Buffer.from(`${config.username ?? ""}:${config.password ?? ""}`).toString("base64")}`;
}

function valueFrom(record: Record<string, unknown>, path: string): string {
  const value = path.split(".").reduce<unknown>((current, key) =>
    isRecord(current) ? recordValue(current, key) : undefined, record);
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (isRecord(value)) {
    for (const key of ["Display", "Value", "Name", "Number", "ID", "id"]) {
      const nested = recordValue(value, key);
      if (typeof nested === "string" || typeof nested === "number" || typeof nested === "boolean") return String(nested);
    }
  }
  return JSON.stringify(value);
}

function recordValue(record: Record<string, unknown>, key: string): unknown {
  if (Object.hasOwn(record, key)) return record[key];
  const lowerKey = key.toLowerCase();
  const match = Object.keys(record).find((candidate) => candidate.toLowerCase() === lowerKey);
  return match ? record[match] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function windchillApiAdapterManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: "platform.windchill",
    sourceTypeId: "windchill-wrs",
    name: "PTC Windchill WRS/OData",
    vendor: "PTC",
    family: "PLM and manufacturing",
    protocol: "REST/OData",
    status: "beta",
    authMode: "basic",
    tags: ["plm", "wrs", "odata"],
    dataClassification: ["operational", "engineering", "plm"],
    networkPolicy: "Runtime must reach Windchill WRS endpoints from an approved network.",
    writebackPolicy: "Data Connection is read-only; writes require governed Windchill action proposals.",
    operations: sourceOperationsWithSyncExecution(),
    capabilities: sourceCapabilitiesWithSyncExecution(),
    runtime: windchillFoundryWorkerRuntime("api_adapter")
  });
}

function windchillFoundryWorkerRuntime(
  placement: "api_adapter"
): DataConnectionConnectorManifest["runtime"] {
  return {
    placement,
    adapterId: "platform.windchill",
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
