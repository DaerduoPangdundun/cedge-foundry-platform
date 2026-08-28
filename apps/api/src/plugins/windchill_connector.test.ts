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
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import { loadPlatformPluginRegistry } from "../core/plugins/platform_plugin_registry.js";
import { sourcePluginManifest } from "../core/plugins/platform_plugin_registry.test_support.js";
import { createDataConnectionConnectorRegistry } from "../data_connection/connectors/registry.js";
import { createEmptyFoundryOntologyRegistry } from "../presets/platform/foundry_platform_ontology.js";
import { windchillConnectorPlugin } from "./windchill_connector.js";

describe("Windchill connector plugin", () => {
  it("keeps governed-write service ownership in the source-neutral platform core", async () => {
    const genericService = await readFile(
      join(process.cwd(), "apps/api/src/actions/proposals/write_proposal_service.ts"),
      "utf8"
    );
    const coreServices = await readFile(
      join(process.cwd(), "apps/api/src/presets/core/platform_core_runtime_services.ts"),
      "utf8"
    );
    const connectorPlugin = await readFile(
      join(process.cwd(), "apps/api/src/plugins/windchill_connector.ts"),
      "utf8"
    );

    assert.doesNotMatch(genericService, /windchill/i);
    assert.match(coreServices, /createPlatformWriteProposalServices/);
    assert.match(connectorPlugin, /governedWriteExecutorContributions/);
    assert.doesNotMatch(connectorPlugin, /\bservices\s*:/);
  });

  it("loads through the plugin registry and contributes connector, ontology, object projection, and providers", async () => {
    const registry = await loadPlatformPluginRegistry({
      appRoot: process.cwd(),
      manifest: sourcePluginManifest(await loadDocumentedWindchillPluginManifest())
    });

    assert.deepEqual(registry.diagnostics.filter((diagnostic) => diagnostic.level === "error"), []);
    const plugin = registry.plugins[0];
    assert.equal(plugin?.id, "windchill-connector");

    const runtime = runtimeStub();
    const adapters = plugin?.dataConnectionConnectorAdapters?.(runtime) ?? [];
    const connectorRegistry = createDataConnectionConnectorRegistry({ adapters });
    assert.equal(connectorRegistry.manifests[0]?.id, "platform.windchill");

    const actionTypes = plugin?.actionContributions?.(runtime) ?? [];
    assert.deepEqual(actionTypes.map((action) => action.id).sort(), [
      "create_part",
      "update_bom",
      "update_document"
    ]);
    assert.equal(actionTypes.every((action) => action.executionMode === "executor_v0"), true);
    assert.equal(actionTypes.every((action) => action.executor?.supported === true), true);
    assert.equal(actionTypes.every((action) => action.approvalRequired), true);
    assert.equal(actionTypes.find((action) => action.id === "create_part")?.objectTypes.includes("WindchillPart"), true);
    assert.equal(plugin?.services, undefined);
    const executorBindings = plugin?.governedWriteExecutorContributions?.(runtime) ?? [];
    assert.equal(executorBindings.length, 1);
    assert.deepEqual(executorBindings[0]?.actionTypeIds, ["create_part", "update_document", "update_bom"]);
    assert.equal(executorBindings[0]?.executor.name, "windchill-governed-write-executor-v0");

    const ontology = plugin?.ontologyContributions?.(runtime)[0];
    assert.ok(ontology);
    assert.equal(ontology?.dataSources[0]?.id, "ontology/windchill");
    assert.equal(ontology?.objectTypes.some((objectType) => objectType.id === "WindchillPart"), true);
    assert.equal(ontology?.links.some((link) => link.id === "windchill-bom-child-part"), true);

    const extension = plugin?.dataConnectionObjectRecordExtensions?.(runtime)[0];
    const ontologyRegistry: OntologyRegistryResponse = ontologyFromContribution(ontology);
    const records = await extension?.({
      ontology: ontologyRegistry,
      dataConnection: {
        listSyncSnapshots: async (): Promise<DataConnectionSyncSnapshotsResponse> => ({
    ok: true,
    kind: "data_connection_sync_snapshots",
    generatedAt: "2026-06-13T00:00:00.000Z",
    root: "test",
    total: 1,
    items: [snapshot()],
    page: { limit: 1, nextCursor: null }
})
      } as never
    });
    assert.equal(records?.find((record) => record.objectTypeId === "WindchillPart")?.objectId, "P-1000");

    const providerRegistry = plugin?.objectProviderRegistryExtensions?.(runtime)[0]?.(ontologyRegistry);
    assert.equal(
      providerRegistry?.providers.find((provider) => provider.objectTypeId === "WindchillPart")?.id,
      "data-connection.windchill.artifact.WindchillPart"
    );
  });

  it("merges reviewed ontology contributions into the platform runtime registry", () => {
    const contributions = windchillConnectorPlugin.ontologyContributions?.(runtimeStub()) ?? [];
    const registry = createEmptyFoundryOntologyRegistry("foundry-platform-test", contributions);

    assert.equal(registry.dataSources.some((source) => source.id === "ontology/windchill"), true);
    assert.equal(registry.objectTypes.some((objectType) => objectType.id === "WindchillPart"), true);
    assert.equal(registry.links.some((link) => link.id === "windchill-bom-child-part"), true);
    for (const link of registry.links.filter((candidate) => candidate.id.startsWith("windchill-"))) {
      assert.equal(link.fromSide?.objectTypeId, link.from, link.id);
      assert.equal(link.toSide?.objectTypeId, link.to, link.id);
      assert.ok(link.fromSide?.pluralDisplayName, link.id);
      assert.ok(link.fromSide?.apiName, link.id);
      assert.ok(link.toSide?.apiName, link.id);
    }
    assert.equal(registry.summary.nodeTypes, registry.objectTypes.length);
    assert.equal(registry.summary.linkTypes, registry.links.length);
  });
});

async function loadDocumentedWindchillPluginManifest(): Promise<unknown> {
  return JSON.parse(await readFile(
    join(process.cwd(), "docs/connectors/windchill/platform-plugin-registry.example.json"),
    "utf8"
  )) as unknown;
}

function ontologyFromContribution(
  contribution: Pick<OntologyRegistryResponse, "dataSources" | "objectTypes" | "links" | "queryPatterns">
): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: contribution.objectTypes.length,
      linkTypes: contribution.links.length,
      dataSources: contribution.dataSources.length,
      queryPatterns: contribution.queryPatterns.length,
      implementedLinks: contribution.links.filter((link) => link.implemented).length,
      sampleNodes: 0
    },
    ...contribution,
    sourceMappings: [],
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

function snapshot(): DataConnectionSyncSnapshot {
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
    rows: 1,
    startedAt: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
    ontologyDataSources: ["ontology/windchill"],
    toolNames: ["windchill.connector_service"],
    blockers: [],
    artifacts: [artifact()],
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

function artifact(): DataConnectionSyncArtifact {
  return {
    artifactId: "artifact-parts",
    kind: "sample_table",
    name: "parts",
    entityRef: "entityset:ProdMgmt/Parts",
    fields: ["Number", "Name", "State"].map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill WRS/OData",
      linked: 4
    })),
    rows: [["P-1000", "Brake Assembly", "Released"]],
    rowCount: 1,
    truncated: false,
    generatedAt: "2026-06-13T00:00:01.000Z"
  };
}

function runtimeStub(): PlatformRuntime {
  return {
    id: "test-runtime",
    title: "Test Runtime",
    dataLabel: "test",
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
      id: "test-runtime",
      title: { default: "Test Runtime" },
      dataLabel: "test",
      capabilities: [],
      capabilityDescriptors: [],
      businessCapabilities: [],
      preset: { id: "test-runtime", title: { default: "Test Runtime" } },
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
