import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  DataConnectionSyncArtifact,
  DataConnectionSyncSnapshot,
  DataConnectionSyncSnapshotsResponse
} from "#shared/data-connection";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformOntologyRegistryProvider } from "../../ontology/registry/platform_ontology_registry.js";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformModelResourceRegistryService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformRuntime } from "../../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../../core/plugins/platform_plugin_registry.js";
import { sourcePluginManifest } from "../../core/plugins/platform_plugin_registry.test_support.js";
import {
  createIndexedObjectService,
  createStaticObjectService
} from "../../platform/objects/platform_object_service.js";
import {
  createPlatformCoreObjectProviderRegistrySource,
  createPlatformCoreObjectRecordSource
} from "./platform_core_runtime_objects.js";
import { createEmptyFoundryOntologyRegistry } from "../platform/foundry_platform_ontology.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";

describe("platform core runtime object records", () => {
  it("reads projected model resources in the object access tenant", async () => {
    let observedTenant: unknown;
    const modelResources = {
      registry: async () => { throw new Error("unused"); },
      objectRecords: async (tenant) => {
        observedTenant = tenant;
        return [];
      }
    } satisfies PlatformModelResourceRegistryService;
    await createPlatformCoreObjectRecordSource(
      ontologyProvider(),
      coreOptions(),
      undefined,
      modelResources
    )({ organizationId: "org-objects", spaceId: "space-objects", projectId: "project-one" });

    assert.deepEqual(observedTenant, {
      organizationId: "org-objects",
      spaceId: "space-objects",
      projectId: "project-one"
    });
  });

  it("scans mirrored Data Connection rows in the object access tenant", async () => {
    let observedOptions: unknown;
    const persistence = createMemoryPlatformPersistence();
    const source = createPlatformCoreObjectRecordSource(
      ontologyProvider(),
      coreOptions(),
      undefined,
      undefined,
      undefined,
      { namespace: "foundry-test" },
      {
        ...persistence,
        dataConnectionMirrorDataset: {
          ...persistence.dataConnectionMirrorDataset!,
          listRowsPage: async (_namespace, options = {}) => {
            observedOptions = options;
            return { rows: [], limit: options.limit ?? 500 };
          }
        }
      }
    );

    await source({
      organizationId: "org-objects",
      spaceId: "space-objects",
      projectId: "project-one"
    });

    assert.deepEqual(observedOptions, {
      activeOnly: true,
      filters: {
        projectId: "project-one",
        organizationId: "org-objects",
        spaceId: "space-objects"
      },
      limit: 500
    });
  });

  it("includes object records projected by Data Connection extension hooks", async () => {
    const records = await createPlatformCoreObjectRecordSource(
      ontologyProvider(),
      {
        ...coreOptions(),
        dataConnectionObjectRecordExtensions: [
          async ({ access }) => [{
            objectTypeId: "PluginRecord",
            objectId: access?.projectId ?? "global",
            displayName: "Projected plugin record",
            properties: { projected: true }
          }]
        ]
      },
      undefined,
      undefined,
      undefined
    )({ projectId: "project-one" });

    const projected = records.find((record) => record.objectTypeId === "PluginRecord");
    assert.equal(projected?.objectId, "project-one");
    assert.equal(projected?.properties.projected, true);
  });


  it("merges object provider registries contributed by extensions", () => {
    const registry = createPlatformCoreObjectProviderRegistrySource(ontologyProvider(), {
      ...coreOptions(),
      objectProviderRegistryExtensions: [
        () => pluginProviderRegistry()
      ]
    });
    if (typeof registry !== "function") throw new Error("Expected provider registry source function.");

    const response = registry();
    const provider = response.providers.find((item) => item.objectTypeId === "PluginRecord");
    const mirroredProvider = response.providers.find((item) => item.objectTypeId === "DataConnectionMirroredRow");

    assert.equal(provider?.id, "plugin.provider.PluginRecord");
    assert.equal(provider?.dataSourceId, "plugin-source");
    assert.equal(mirroredProvider, undefined);
    assert.equal(response.summary.objectTypes >= 1, true);
  });

  it("deduplicates identical object provider registry entries before persistence", () => {
    const registry = createPlatformCoreObjectProviderRegistrySource(ontologyProvider(), {
      ...coreOptions(),
      objectProviderRegistryExtensions: [
        () => pluginProviderRegistry(),
        () => pluginProviderRegistry()
      ]
    });
    if (typeof registry !== "function") throw new Error("Expected provider registry source function.");

    const response = registry();
    assert.equal(
      response.providers.filter((provider) => provider.id === "plugin.provider.PluginRecord").length,
      1
    );
    assert.equal(response.summary.providers, response.providers.length);
  });

  it("rejects conflicting object provider registry entries with the same id", () => {
    const conflictingRegistry = pluginProviderRegistry();
    conflictingRegistry.providers[0] = {
      ...conflictingRegistry.providers[0],
      dataSourceId: "conflicting-source"
    };
    const registry = createPlatformCoreObjectProviderRegistrySource(ontologyProvider(), {
      ...coreOptions(),
      objectProviderRegistryExtensions: [
        () => pluginProviderRegistry(),
        () => conflictingRegistry
      ]
    });
    if (typeof registry !== "function") throw new Error("Expected provider registry source function.");

    assert.throws(
      () => registry(),
      /Conflicting object provider registry entries for id: plugin\.provider\.PluginRecord/
    );
  });

  it("exposes Windchill plugin sync artifacts through the core object query and provider surfaces", async () => {
    const pluginRegistry = await loadPlatformPluginRegistry({
      appRoot: process.cwd(),
      manifest: sourcePluginManifest(await loadDocumentedWindchillPluginManifest())
    });
    const runtime = runtimeStub();
    const ontology = createEmptyFoundryOntologyRegistry(
      "foundry-platform-test",
      pluginRegistry.plugins.flatMap((plugin) => plugin.ontologyContributions?.(runtime) ?? [])
    );
    const provider = ontologyProvider(ontology);
    const recordSource = createPlatformCoreObjectRecordSource(
      provider,
      {
        ...coreOptions(),
        dataConnectionObjectRecordExtensions: pluginRegistry.plugins.flatMap((plugin) =>
          plugin.dataConnectionObjectRecordExtensions?.(runtime) ?? []
        ),
        objectProviderRegistryExtensions: pluginRegistry.plugins.flatMap((plugin) =>
          plugin.objectProviderRegistryExtensions?.(runtime) ?? []
        )
      },
      undefined,
      undefined,
      {
        listSyncSnapshots: async (): Promise<DataConnectionSyncSnapshotsResponse> => ({
    ok: true,
    kind: "data_connection_sync_snapshots",
    generatedAt: "2026-06-13T00:00:00.000Z",
    root: "test",
    total: 1,
    items: [windchillSnapshot()],
    page: { limit: 1, nextCursor: null }
})
      } as never
    );
    const providerSource = createPlatformCoreObjectProviderRegistrySource(provider, {
      ...coreOptions(),
      objectProviderRegistryExtensions: pluginRegistry.plugins.flatMap((plugin) =>
        plugin.objectProviderRegistryExtensions?.(runtime) ?? []
      )
    });
    const objectService = createStaticObjectService(recordSource, providerSource);

    const objects = await objectService.query({ objectTypeId: "WindchillPart", limit: 10 });
    const documents = await objectService.query({ objectTypeId: "WindchillDocument", limit: 10 });
    const cadDocuments = await objectService.query({ objectTypeId: "WindchillCadDocument", limit: 10 });
    const changes = await objectService.query({ objectTypeId: "WindchillChangeItem", limit: 10 });
    const providers = await objectService.providers?.();
    const part = objects.items.find((record) => record.objectId === "WCAI-ROB-OT-ACTUATOR");
    const document = documents.items.find((record) => record.objectId === "0000000085");
    const cad = cadDocuments.items.find((record) => record.objectId === "ECAD-CONTENT-DEFINITION_TEMPLATE");
    const change = changes.items.find((record) => record.objectId === "CR-WCAI-001");

    assert.equal(part?.displayName, "WCAI OpenTorque Actuator BOM Root");
    assert.equal(part?.properties.state, "In Work");
    assert.equal(part?.properties.version, "A.5");
    assert.equal(part?.properties.artifactId, "artifact-parts");
    assert.equal(part?.source?.latestSyncSnapshotId, "snapshot-windchill");
    assert.equal(document?.displayName, "WCAI-CREO-SW-MICRO - sw_micro_");
    assert.equal(document?.properties.documentType, "General");
    assert.equal(cad?.properties.cadType, "ECAD Definition");
    assert.equal(cad?.properties.authoringApplication, "ECAD Neutral");
    assert.equal(change?.properties.category, "Problem");
    assert.equal(change?.properties.affectedCount, 2);
    assert.equal(
      providers?.providers.some((item) => item.id === "data-connection.windchill.artifact.WindchillPart"),
      true
    );
  });
});

function ontologyProvider(registry: OntologyRegistryResponse = ontologyRegistry()): PlatformOntologyRegistryProvider {
  return {
    registry: () => registry
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    version: "test",
    summary: { nodeTypes: 0, linkTypes: 0, dataSources: 0, queryPatterns: 0, implementedLinks: 0, sampleNodes: 0 },
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function pluginProviderRegistry(): PlatformObjectProviderRegistryResponse {
  return {
    ok: true,
    kind: "object_provider_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    summary: {
      providers: 1,
      objectTypes: 1,
      dataSources: 1,
      links: 0,
      modes: { derived: 1 }
    },
    providers: [{
      id: "plugin.provider.PluginRecord",
      objectTypeId: "PluginRecord",
      dataSourceId: "plugin-source",
      mode: "derived",
      primaryKey: "objectId",
      displayField: "displayName",
      links: []
    }]
  };
}

function coreOptions() {
  return {
    runtimeId: "test",
    sourceConnector: "none",
    sourceSystem: "test",
    presetEnvHint: "test",
    logicVersion: "test",
    objectRecords: [] as PlatformObjectRecord[]
  };
}

async function loadDocumentedWindchillPluginManifest(): Promise<unknown> {
  return JSON.parse(await readFile(
    join(process.cwd(), "docs/connectors/windchill/platform-plugin-registry.example.json"),
    "utf8"
  )) as unknown;
}

function runtimeStub(): PlatformRuntime {
  return {
    id: "foundry-platform-test",
    title: "Foundry Platform Test",
    dataLabel: "source-neutral Foundry platform",
    services: {
      system: {}
    },
    capabilities: {
      list: () => []
    },
    metadata: async () => ({
      ok: true,
      kind: "platform_runtime",
      generatedAt: "2026-06-13T00:00:00.000Z",
      id: "foundry-platform-test",
      title: { default: "Foundry Platform Test" },
      dataLabel: "source-neutral Foundry platform",
      capabilities: [],
      capabilityDescriptors: [],
      businessCapabilities: [],
      preset: { id: "foundry-platform-test", title: { default: "Foundry Platform Test" } },
      shell: {
        workspaceName: { default: "Test workspace" },
        searchPlaceholder: { default: "Search" },
        assistName: { default: "Assist" }
      },
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: []
    }),
    rebuildIndexes: async () => undefined
  } as unknown as PlatformRuntime;
}

function windchillSnapshot(): DataConnectionSyncSnapshot {
  return {
    snapshotId: "snapshot-windchill",
    runId: "run-windchill",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-instance:source-windchill-wrs-core",
    status: "completed",
    mode: "batch",
    target: "Windchill",
    dryRun: true,
    rows: 4,
    startedAt: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
    ontologyDataSources: ["ontology/windchill"],
    toolNames: ["windchill.connector_service"],
    blockers: [],
    artifacts: [
      windchillArtifact("parts", "entityset:ProdMgmt/Parts", ["Object ID", "Number", "Name", "State", "Version", "Default Unit", "Source", "End Item"], [
        ["OR:wt.part.WTPart:116713", "WCAI-ROB-OT-ACTUATOR", "WCAI OpenTorque Actuator BOM Root", "In Work", "A.5", "each", "Make", "true"]
      ]),
      windchillArtifact("documents", "entityset:DocMgmt/Documents", ["Object ID", "Number", "Name", "State", "Version", "Document Type", "Folder", "Life Cycle", "Modified At", "Raw Type"], [
        ["OR:wt.doc.WTDocument:100956", "0000000085", "WCAI-CREO-SW-MICRO - sw_micro_", "In Work", "A.1", "General", "/WCAI Creo Native Engineering", "Basic", "2026-05-02T22:21:10+08:00", "#PTC.DocMgmt.General"]
      ]),
      windchillArtifact("cad", "entityset:CADDocumentMgmt/CADDocuments", ["Object ID", "Number", "Name", "State", "Version", "CAD Type", "Authoring Application", "File Name", "Related Part", "Modified At", "Raw Type"], [
        ["OR:wt.epm.EPMDocument:56811", "ECAD-CONTENT-DEFINITION_TEMPLATE", "ECAD - Content Definition", "In Work", "A.1", "ECAD Definition", "ECAD Neutral", "ECAD - Content Definition", "", "2018-12-15T12:41:04+08:00", "#PTC.CADDocumentMgmt.ECADDefinition"]
      ]),
      windchillArtifact("change", "entityset:ChangeMgmt/ChangeRequests", ["Object ID", "Number", "Name", "State", "Version", "Category", "Priority", "Affected Count", "Resulting Count", "Raw Type"], [
        ["OR:wt.change2.WTChangeRequest2:9001", "CR-WCAI-001", "WCAI sample change", "Open", "A.1", "Problem", "High", "2", "1", "#PTC.ChangeMgmt.ChangeRequest"]
      ])
    ],
    schemaDigest: "schema",
    contentDigest: "content",
    providerVersion: "windchill:test",
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-instance:source-windchill-wrs-core"
    }
  };
}

function windchillArtifact(
  id: string,
  entityRef: string,
  fieldNames: string[],
  rows: string[][]
): DataConnectionSyncArtifact {
  return {
    artifactId: `artifact-${id}`,
    kind: "sample_table",
    name: id,
    entityRef,
    fields: fieldNames.map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill WRS/OData",
      linked: 4
    })),
    rows,
    rowCount: rows.length,
    truncated: false,
    generatedAt: "2026-06-13T00:00:01.000Z"
  };
}
