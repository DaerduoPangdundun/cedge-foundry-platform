import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionConnectorManifest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "./adapter.js";
import {
  DATA_CONNECTION_ADAPTER_CATALOG_CONCURRENCY,
  createDataConnectionRegistryFromConnectors,
  sourceTypesWithRuntimeEvidence
} from "./registry_builder.js";
import { platformDataConnectionConfig } from "../config/config_types.js";
import {
  createPlatformSourceTypeCatalogConnectorAdapter,
  createPostgresConnectorAdapter
} from "./built_in.js";

describe("data connection connector registry builder", () => {
  it("materializes registry data directly from connector adapters", async () => {
    const registry = await createDataConnectionRegistryFromConnectors({
      adapters: [adapter()],
      loadedConfig: platformDataConnectionConfig(),
      version: "connector-registry-test"
    });

    assert.equal(registry.version, "connector-registry-test");
    assert.equal(registry.sourceTypes?.[0]?.id, "dassault-3dexperience");
    assert.equal(registry.sourceTypes?.[0]?.runtimeAvailability, "executable");
    assert.equal(registry.sourceTypes?.[0]?.creationAvailability, "preconfigured");
    assert.deepEqual(registry.sourceTypes?.[0]?.effectiveOperations, [
      "testConnection",
      "discoverSources",
      "inspectSchema"
    ]);
    assert.deepEqual(registry.sourceTypes?.[0]?.effectiveCapabilities, [
      "test_connection",
      "source_exploration",
      "inspect_schema"
    ]);
    assert.deepEqual(registry.sourceTypes?.[0]?.declaredCapabilities, [
      "Exploration",
      "Schema snapshot"
    ]);
    assert.equal(registry.sources[0]?.id, "source-dassault-demo");
    assert.equal(registry.syncs[0]?.sourceId, "source-dassault-demo");
    assert.equal(registry.gaps.includes("Migrate remaining legacy Data Connection connectors to native connector adapters."), false);
    assert.equal(registry.nextActions.includes("Migrate remaining legacy Data Connection connectors to native connector adapters."), true);
  });

  it("keeps the registry available when a connector catalog hangs", async () => {
    const registry = await createDataConnectionRegistryFromConnectors({
      adapters: [adapter(), hangingAdapter()],
      adapterCatalogTimeoutMs: 5,
      loadedConfig: platformDataConnectionConfig(),
      version: "connector-registry-timeout-test"
    });

    assert.equal(registry.version, "connector-registry-timeout-test");
    assert.equal(registry.sources.some((source) => source.id === "source-dassault-demo"), true);
    assert.equal(
      registry.gaps.some((gap) => gap.includes("platform.hanging") && gap.includes("timed out")),
      true
    );
  });

  it("keeps the registry available when a connector catalog fails", async () => {
    const registry = await createDataConnectionRegistryFromConnectors({
      adapters: [adapter(), failingAdapter()],
      loadedConfig: platformDataConnectionConfig(),
      version: "connector-registry-failure-test"
    });

    assert.equal(registry.version, "connector-registry-failure-test");
    assert.equal(registry.sources.some((source) => source.id === "source-dassault-demo"), true);
    assert.equal(
      registry.gaps.some((gap) => gap.includes("platform.failing") && gap.includes("catalog failed")),
      true
    );
  });

  it("bounds adapter catalog loading while preserving the complete registry refresh", async () => {
    let active = 0;
    let peak = 0;
    const completed: string[] = [];
    const adapters = Array.from(
      { length: DATA_CONNECTION_ADAPTER_CATALOG_CONCURRENCY * 3 },
      (_, index): DataConnectionConnectorAdapter => ({
        manifest: {
          ...manifest(),
          id: `platform.catalog-${index}`,
          sourceTypeId: `catalog-source-${index}`
        },
        catalog: async () => {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise<void>((resolve) => setImmediate(resolve));
          active -= 1;
          completed.push(`platform.catalog-${index}`);
          return emptyCatalog();
        }
      })
    );

    await createDataConnectionRegistryFromConnectors({
      adapters,
      loadedConfig: platformDataConnectionConfig(),
      version: "connector-registry-concurrency-test"
    });

    assert.equal(peak, DATA_CONNECTION_ADAPTER_CATALOG_CONCURRENCY);
    assert.equal(completed.length, adapters.length);
  });

  it("aborts a connector catalog when its registry load times out", async () => {
    let aborted = false;
    const timedOutAdapter: DataConnectionConnectorAdapter = {
      manifest: {
        ...manifest(),
        id: "platform.abort-aware",
        sourceTypeId: "abort-aware-source"
      },
      catalog: (_generatedAt, options) => new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("catalog aborted"));
        }, { once: true });
      })
    };

    const registry = await createDataConnectionRegistryFromConnectors({
      adapters: [timedOutAdapter],
      adapterCatalogTimeoutMs: 5,
      loadedConfig: platformDataConnectionConfig(),
      version: "connector-registry-abort-test"
    });

    assert.equal(aborted, true);
    assert.equal(
      registry.gaps.some((gap) => gap.includes("platform.abort-aware") && gap.includes("timed out")),
      true
    );
  });

  it("fails closed when catalog configuration has no loaded runtime adapter", () => {
    const [sourceType] = sourceTypesWithRuntimeEvidence([{
      id: "catalog-only",
      name: "Catalog only",
      family: "Test",
      status: "generally_available",
      description: "Declared without runtime evidence.",
      icon: "database",
      capabilities: ["Batch sync"],
      workerSupport: ["foundry_worker"],
      setupRequirements: [],
      configuration: {
        version: "1",
        connectionModes: ["direct"],
        defaultConnectionMode: "direct",
        fields: [],
        credentialModes: []
      }
    }], []);

    assert.equal(sourceType?.declaredStatus, "generally_available");
    assert.equal(sourceType?.status, "planned");
    assert.equal(sourceType?.runtimeAvailability, "configuration_only");
    assert.equal(sourceType?.creationAvailability, "unavailable");
    assert.deepEqual(sourceType?.effectiveCapabilities, []);
    assert.deepEqual(sourceType?.runtimeAdapterIds, []);
    assert.deepEqual(sourceType?.capabilityContracts, []);
  });

  it("publishes snapshot-only PostgreSQL mirrors and keeps CDC planned until an immutable append log exists", async () => {
    const registry = await createDataConnectionRegistryFromConnectors({
      adapters: [
        createPlatformSourceTypeCatalogConnectorAdapter(),
        createPostgresConnectorAdapter()
      ],
      loadedConfig: platformDataConnectionConfig()
    });
    const postgres = registry.sourceTypes?.find((sourceType) => sourceType.id === "postgresql");
    const batch = postgres?.capabilityContracts?.find((contract) => contract.kind === "batch_sync");
    const cdc = postgres?.capabilityContracts?.find((contract) => contract.kind === "cdc_sync");

    assert.equal(batch?.availability, "available");
    assert.deepEqual(batch?.targetKinds, ["connector_snapshot", "mirror_dataset", "dataset"]);
    assert.deepEqual(batch?.transactionTypes, ["snapshot"]);
    assert.equal(batch?.prerequisites?.some((prerequisite) => prerequisite.includes("project-scoped")), true);
    assert.equal(cdc?.availability, "planned");
    assert.deepEqual(cdc?.targetKinds, ["stream"]);
    assert.deepEqual(cdc?.transactionTypes, ["append"]);
    assert.equal(cdc?.limitations?.some((limitation) => limitation.includes("append-log")), true);
    assert.equal(cdc?.prerequisites?.some((prerequisite) => prerequisite.includes("logical decoding slot")), true);
    assert.equal(cdc?.continuousExecution?.deliverySemantics, "at_least_once");
    assert.equal(cdc?.continuousExecution?.checkpointKind, "postgres_lsn");
    assert.equal(cdc?.continuousExecution?.acknowledgment, "after_atomic_materialization_commit");
    assert.equal(cdc?.continuousExecution?.lease.singleActiveConsumer, true);
    assert.equal(cdc?.continuousExecution?.retry.preservesCheckpoint, true);
  });

  it("does not relabel a streaming-only runtime as batch and fails closed for incomplete stream evidence", () => {
    const [sourceType] = sourceTypesWithRuntimeEvidence([streamingSourceType()], [
      streamingAdapter(false)
    ]);
    const streaming = sourceType?.capabilityContracts?.find((contract) => contract.kind === "streaming_sync");

    assert.equal(streaming?.availability, "planned");
    assert.equal(streaming?.limitations?.some((item) => item.includes("core streaming")), true);
    assert.equal(sourceType?.capabilityContracts?.some((contract) => contract.kind === "batch_sync"), false);
    assert.equal(sourceType?.effectiveCapabilities?.includes("batch_sync"), false);
    assert.equal(sourceType?.effectiveCapabilities?.includes("streaming_sync"), false);
  });

  it("publishes streaming capability only with stream, schema, throughput, storage, and checkpoint evidence", () => {
    const [sourceType] = sourceTypesWithRuntimeEvidence([streamingSourceType()], [
      streamingAdapter(true)
    ]);
    const streaming = sourceType?.capabilityContracts?.find((contract) => contract.kind === "streaming_sync");

    assert.equal(streaming?.availability, "conditional");
    assert.deepEqual(streaming?.targetKinds, ["stream"]);
    assert.equal(streaming?.continuousExecution?.checkpointKind, "kafka_offset");
    assert.equal(streaming?.streamingExecution?.destination.projectScoped, true);
    assert.equal(streaming?.streamingExecution?.storage.hotBuffer, true);
    assert.equal(streaming?.streamingExecution?.storage.coldStorageArchive, true);
    assert.equal(sourceType?.effectiveCapabilities?.includes("streaming_sync"), true);
    assert.equal(sourceType?.effectiveCapabilities?.includes("batch_sync"), false);
  });
});

function streamingSourceType() {
  return {
    id: "kafka-test",
    name: "Kafka test",
    family: "Streaming data",
    status: "experimental" as const,
    description: "Streaming-only test source.",
    icon: "stream",
    capabilities: ["Streaming syncs"],
    workerSupport: ["foundry_worker" as const],
    setupRequirements: []
  };
}

function streamingAdapter(complete: boolean): DataConnectionConnectorAdapter {
  return {
    manifest: {
      ...manifest(),
      id: "platform.kafka-test",
      sourceTypeId: "kafka-test",
      operations: [],
      capabilities: []
    },
    configuredSourceRuntime: {
      sourceTypeIds: ["kafka-test"],
      operations: ["planSync", "runSync"],
      capabilityContracts: [{
        kind: "streaming_sync",
        availability: "conditional",
        operations: ["planSync", "runSync"],
        workerTypes: ["foundry_worker"],
        targetKinds: ["stream"],
        continuousExecution: {
          deliverySemantics: "at_least_once",
          checkpointKind: "kafka_offset",
          acknowledgment: "after_atomic_materialization_commit",
          lease: { singleActiveConsumer: true, defaultDurationMs: 300_000 },
          retry: { strategy: "exponential_backoff", preservesCheckpoint: true },
          cancellation: {
            cooperative: true,
            checkpointPreserved: true,
            pausePreventsDispatch: true
          }
        },
        ...(complete
          ? {
              streamingExecution: {
                destination: { kind: "stream", projectScoped: true },
                schema: {
                  required: true,
                  inferFromSource: true,
                  explicitOverride: true,
                  rejectIncompatibleRecords: true
                },
                throughput: {
                  partitioned: true,
                  approximateMegabytesPerSecondPerPartition: 5,
                  compressionSupported: true
                },
                storage: {
                  hotBuffer: true,
                  coldStorageArchive: true,
                  hybridReads: true,
                  rowTransactionBoundary: true
                }
              }
            }
          : {})
      }]
    },
    catalog: () => ({
      sourceTypes: [],
      sources: [],
      syncs: [],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: ["streaming contract test"]
      }
    })
  };
}

function adapter(): DataConnectionConnectorAdapter {
  return {
    manifest: manifest(),
    configuredSourceRuntime: {
      sourceTypeIds: ["dassault-3dexperience"],
      operations: ["testConnection", "discoverSources", "inspectSchema"]
    },
    catalog: () => ({
      sourceTypes: [{
        id: "dassault-3dexperience",
        name: "Dassault 3DEXPERIENCE",
        family: "PLM and manufacturing",
        protocol: "REST",
        status: "experimental",
        description: "Connector catalog entry for Dassault PLM data.",
        icon: "cube",
        capabilities: ["Exploration", "Schema snapshot"],
        workerSupport: ["local_runtime"],
        setupRequirements: ["Service account", "Network policy"]
      }],
      sources: [{
        id: "source-dassault-demo",
        name: "Dassault demo source",
        kind: "dassault-3dexperience",
        status: "planned",
        runtime: "external_http",
        system: "Dassault 3DEXPERIENCE",
        description: "Planned heavy connector source.",
        owner: "platform",
        authMode: "planned",
        ontologyDataSources: [],
        capabilities: ["schema snapshot"],
        syncIds: ["sync-dassault-demo"],
        agentIds: [],
        webhookIds: [],
        health: {
          configured: false,
          diagnostics: ["Connector runtime is not configured."]
        }
      }],
      syncs: [{
        id: "sync-dassault-demo",
        sourceId: "source-dassault-demo",
        name: "Dassault demo sync",
        mode: "batch",
        status: "planned",
        target: "Data Connection registry",
        description: "Planned sync.",
        schedule: "On demand",
        tools: ["dassault.plan"],
        blockers: ["Connector runtime is not configured."]
      }],
      agents: [],
      webhooks: [],
      governance: {
        credentialStorage: "test",
        writebackPolicy: "read-only",
        audit: ["connector registry builder test"]
      }
    })
  };
}

function manifest(): DataConnectionConnectorManifest {
  return {
    id: "platform.dassault",
    sourceTypeId: "dassault-3dexperience",
    name: "Dassault 3DEXPERIENCE",
    vendor: "Dassault",
    family: "PLM and manufacturing",
    protocol: "REST",
    version: "0.1.0",
    status: "experimental",
    capabilities: ["test_connection", "discover_sources", "inspect_schema"],
    operations: ["testConnection", "discoverSources", "inspectSchema"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: []
    },
    runtime: {
      placement: "connector_service",
      adapterId: "platform.dassault",
      serviceName: "dassault-connector-service"
    },
    tags: ["plm"],
    governance: {
      dataClassification: ["engineering"],
      networkPolicy: "approved connector network",
      writebackPolicy: "read-only",
      auditEvents: ["connector.inspectSchema"]
    }
  };
}

function emptyCatalog() {
  return {
    sourceTypes: [],
    sources: [],
    syncs: [],
    agents: [],
    webhooks: [],
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    }
  };
}

function hangingAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: {
      ...manifest(),
      id: "platform.hanging",
      sourceTypeId: "hanging-source"
    },
    catalog: () => new Promise(() => {
      // Intentionally unresolved to prove one adapter cannot block the registry.
    })
  };
}

function failingAdapter(): DataConnectionConnectorAdapter {
  return {
    manifest: {
      ...manifest(),
      id: "platform.failing",
      sourceTypeId: "failing-source"
    },
    catalog: () => {
      throw new Error("fixture catalog failure");
    }
  };
}
