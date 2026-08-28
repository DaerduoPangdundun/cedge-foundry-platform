import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAssetGraphStorageKernelMetadata,
  PlatformAssetGraphStorageReadSurfaceSource
} from "#shared/asset-graph";
import { PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION } from "#shared/platform-storage-kernel";
import {
  buildPlatformAssetGraph,
  PLATFORM_ASSET_GRAPH_RESOURCE_SCOPE_CONCURRENCY
} from "./platform_asset_graph.js";
import { PlatformAssetGraphBuilder } from "./platform_asset_graph_builder.js";
import type { PlatformRuntime } from "../core/runtime/platform_runtime_core.js";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import {
  analyzePlatformAssetImpact,
  tracePlatformAssetGraphLineage
} from "../platform/assets/platform_asset_graph_lineage.js";
import { queryPlatformAssetGraph } from "../platform/assets/platform_asset_graph_query.js";

describe("platform asset graph dataset kernel projection", () => {
  it("bounds ontology data-source resource scope resolution", async () => {
    const runtime = runtimeWithObjectProvider();
    const sourceIds = Array.from({ length: 24 }, (_, index) =>
      `dataset:project-${index}:resource-${index}`
    );
    const ontologyService = runtime.services.ontology as NonNullable<typeof runtime.services.ontology>;
    const baseRegistry = ontologyService.registry();
    ontologyService.registry = () => ({
      ...baseRegistry!,
      dataSources: sourceIds.map((sourceId) => ({
        id: sourceId,
        label: sourceId,
        description: sourceId,
        kind: "dataset" as const,
        status: "ready" as const,
        evidence: []
      }))
    });
    let activeLookups = 0;
    let peakLookups = 0;
    let lookupCount = 0;
    const projectService = runtime.services.projects as NonNullable<typeof runtime.services.projects>;
    projectService.getResource = async (projectId, resourceId) => {
      lookupCount += 1;
      activeLookups += 1;
      peakLookups = Math.max(peakLookups, activeLookups);
      await Promise.resolve();
      activeLookups -= 1;
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-08-13T00:00:00.000Z",
        resource: {
          resourceId,
          projectId,
          name: resourceId,
          kind: "link",
          resourceType: "dataset",
          status: "active",
          icon: "database",
          createdAt: "2026-08-13T00:00:00.000Z",
          createdBy: "operator",
          updatedAt: "2026-08-13T00:00:00.000Z",
          updatedBy: "operator",
          tags: []
        }
      };
    };

    const graph = await buildPlatformAssetGraph(runtime, { limit: 1_000 });

    assert.equal(lookupCount, sourceIds.length);
    assert.equal(peakLookups, PLATFORM_ASSET_GRAPH_RESOURCE_SCOPE_CONCURRENCY);
    assert.equal(graph.nodes.filter((node) =>
      node.kind === "ontology_data_source" && sourceIds.includes(node.sourceId)
    ).length, sourceIds.length);
  });

  it("lets a materialized registry node replace an edge placeholder API route", () => {
    const builder = new PlatformAssetGraphBuilder("en-US");
    builder.ensureNode("data_connection_source_instance", "instance-one", "data-connection.registry");
    builder.addNode({
      kind: "data_connection_source_instance",
      sourceId: "instance-one",
      label: "Instance one",
      route: "/foundry/?section=dataConnection&sourceId=source-one&sourceTab=overview",
      source: "data-connection.registry"
    });
    const node = builder.response("runtime-one", []).nodes.find((candidate) => candidate.sourceId === "instance-one");
    assert.equal(node?.route, "/foundry/?section=dataConnection&sourceId=source-one&sourceTab=overview");
  });

  it("carries object provider lineage as dataset kernel metadata", async () => {
    const graph = await buildPlatformAssetGraph(runtimeWithObjectProvider(), { limit: 20 });
    const providerNode = graph.nodes.find((node) => node.id === "object_provider:provider-support-request");
    const objectTypeNode = graph.nodes.find((node) => node.id === "ontology_object_type:SupportRequest");
    const dataSourceNode = graph.nodes.find((node) => node.id === "ontology_data_source:dataset:project-one:pipeline-support");
    const sourceInstanceNode = graph.nodes.find((node) => node.id === "data_connection_source_instance:source-postgres-demo:instance");
    const applicationNode = graph.nodes.find((node) => node.id === "platform_application:workshop:support-operations");

    assert.ok(providerNode);
    assert.equal(providerNode.route, "/foundry/?section=pipeline&projectId=project-one&resourceId=pipeline-support&resourceType=data-pipeline&resourceName=Support+pipeline");
    assert.equal(objectTypeNode?.route, "/foundry/?section=ontology&projectId=project-one&resourceId=pipeline-support&resourceType=data-pipeline&resourceName=Support+pipeline&objectTypeId=SupportRequest");
    assert.equal(dataSourceNode?.route, providerNode.route);
    assert.equal(sourceInstanceNode?.route, providerNode.route);
    assert.equal(applicationNode?.route, "/foundry/?section=workshop&projectId=project-one&resourceId=support-workshop&resourceType=runtime-workshop&workshopAppId=support-operations&workshopView=published");
    assert.equal(providerNode.kernel?.contractVersion, "2026-06-22");
    assert.equal(providerNode.kernel?.adapters?.[0]?.provider, "object_index");
    assert.deepEqual(providerNode.kernel?.lineage?.downstream.map((ref) => ref.datasetId), [
      "dataset:project-one:pipeline-support"
    ]);
    assert.deepEqual(providerNode.kernel?.lineage?.downstream.map((ref) => ref.objectTypeId), [
      "SupportRequest"
    ]);
    assert.deepEqual(providerNode.kernel?.lineage?.upstream.map((ref) => ref.sourceId), [
      "source-postgres-demo",
      "sync-support-requests"
    ]);
    assert.deepEqual(providerNode.kernel?.lineage?.evidence, [
      "object-provider:provider-support-request",
      "data-connection-source:source-postgres-demo",
      "data-connection-source-instance:source-postgres-demo:instance",
      "data-connection-sync:sync-support-requests",
      "data-connection-sync-snapshot:event-upsert",
      "object-provider-version:data-connection-mirror-v1",
      "plugin:data-connection-mirror"
    ]);
    assert.equal(graph.kernel?.contractVersion, "2026-06-22");
    assert.equal(graph.kernel?.adapters?.[0]?.provider, "asset_graph");
    assert.ok(graph.kernel?.adapters?.[0]?.capabilities.includes("read_model"));
    assert.deepEqual(graph.kernel?.lineage.downstream.map((ref) => ref.datasetId), [
      "dataset:project-one:pipeline-support"
    ]);
    assert.deepEqual(graph.kernel?.lineage.upstream.map((ref) => ref.sourceId), [
      "source-postgres-demo",
      "sync-support-requests"
    ]);
    assertAssetGraphReadSurface(graph.storage, {
      source: "asset_graph_materialized_graph",
      surfaceId: "asset-graph.graph",
      readerId: "platform-asset-graph.materialize"
    });
    const kernelRead: NonNullable<PlatformAssetGraphStorageKernelMetadata["kernelRead"]> = {
      kind: "platform_asset_graph_dataset_kernel_read_diagnostic",
      datasetId: "asset-graph:runtime-asset-graph-kernel-test",
      planId: "asset-graph-read-plan",
      status: "ready",
      recommendedAction: "serve_current_view",
      activeViewTransactionId: "asset-graph-active-view"
    };
    graph.storage = {
      ...graph.storage,
      kernelRead
    } as PlatformAssetGraphStorageKernelMetadata;

    const query = queryPlatformAssetGraph(graph, {
      nodeKinds: ["object_provider"],
      includeNeighbors: false
    });
    assert.equal(query.kernel?.adapters?.[0]?.provider, "asset_graph");
    assert.deepEqual(query.kernel?.lineage.downstream.map((ref) => ref.datasetId), [
      "dataset:project-one:pipeline-support"
    ]);
    assertAssetGraphReadSurface(query.storage, {
      source: "asset_graph_query",
      surfaceId: "asset-graph.query",
      readerId: "platform-asset-graph.query"
    });
    assert.deepEqual(query.storage?.kernelRead, kernelRead);

    const lineage = tracePlatformAssetGraphLineage(graph, {
      nodeId: "object_provider:provider-support-request",
      direction: "both"
    });
    assertAssetGraphReadSurface(lineage.storage, {
      source: "asset_graph_lineage",
      surfaceId: "asset-graph.lineage",
      readerId: "platform-asset-graph.lineage"
    });
    assert.deepEqual(lineage.storage?.kernelRead, kernelRead);

    const impact = analyzePlatformAssetImpact(graph, {
      nodeId: "object_provider:provider-support-request"
    });
    assertAssetGraphReadSurface(impact.storage, {
      source: "asset_graph_impact",
      surfaceId: "asset-graph.impact",
      readerId: "platform-asset-graph.impact"
    });
    assert.deepEqual(impact.storage?.kernelRead, kernelRead);
    assert.equal(graph.validation?.ok, true);
  });

  it("projects project-scoped Saved ObjectSet lineage with the verified caller scope", async () => {
    const accesses: Array<PlatformObjectSetAccessRequest | undefined> = [];
    const graph = await buildPlatformAssetGraph(runtimeWithSavedObjectSet(accesses), {
      limit: 20,
      projectScope: { projectId: "project-maritime", organizationId: "org-one", spaceId: "space-one" },
      objectSetAccess: {
        mode: "read",
        projectId: "project-maritime",
        organizationId: "org-one",
        spaceId: "space-one",
        principal: { id: "operator", roles: ["admin"], source: "verified_session" }
      }
    });

    assert.equal(accesses.length, 1);
    assert.equal(accesses[0]?.projectId, "project-maritime");
    assert.equal(accesses[0]?.principal?.id, "operator");
    const saved = graph.nodes.find((node) => node.id === "saved_object_set:set-vessels");
    assert.equal(saved?.metadata?.membershipVersion, "membership-v1");
    assert.ok(graph.edges.some((edge) => edge.from === saved?.id && edge.to === "ontology_object_type:Vessel" && edge.kind === "binds"));
    assert.ok(graph.edges.some((edge) => edge.from === saved?.id && edge.to === "object_provider:provider-vessels" && edge.kind === "depends_on"));
    assert.ok(graph.edges.some((edge) => edge.from === saved?.id && edge.to === "data_connection_sync_snapshot:snapshot-vessels"));
  });
});

function assertAssetGraphReadSurface(
  storage: PlatformAssetGraphStorageKernelMetadata | undefined,
  expected: {
    source: PlatformAssetGraphStorageReadSurfaceSource;
    surfaceId: string;
    readerId: string;
  }
): void {
  assert.equal(storage?.readSurface.kind, "platform_storage_kernel_read_surface_contract");
  assert.equal(storage?.readSurface.source, expected.source);
  assert.equal(storage?.readSurface.surfaceId, expected.surfaceId);
  assert.equal(storage?.readSurface.readerId, expected.readerId);
  assert.equal(storage?.readSurface.contractVersion, PLATFORM_STORAGE_KERNEL_READ_SURFACE_CONTRACT_VERSION);
  assert.equal(storage?.readSurface.proofChainInternalsExposed, false);
}

function runtimeWithObjectProvider(): PlatformRuntime {
  return {
    id: "runtime-asset-graph-kernel-test",
    title: "Runtime asset graph kernel test",
    services: {
      applications: {
        list: async () => ({
          ok: true,
          kind: "platform_applications",
          generatedAt: "2026-06-22T00:00:00.000Z",
          total: 1,
          apps: [{
            applicationId: "workshop:support-operations",
            producer: "workshop",
            producerAppId: "support-operations",
            selectionType: "platformApplication",
            title: "Support operations",
            description: "Support operations application",
            projectId: "project-one",
            resourceId: "support-workshop",
            resourceType: "runtime-workshop",
            projectBinding: {
              projectId: "project-one",
              resourceId: "support-workshop",
              resourceType: "runtime-workshop"
            },
            status: "published",
            publishedAt: "2026-06-22T00:00:00.000Z",
            publishedBy: "operator",
            version: 1,
            references: { ontologyObjectTypes: [], savedObjectSets: [], actionTypes: [], tools: [] },
            assetReferences: [],
            counts: { objectTypes: 0, savedObjectSets: 0, actionTypes: 0, tools: 0, variables: 0, widgets: 0 },
            source: {
              kind: "workshop_published_app",
              route: "/api/workshop/apps/support-operations",
              capabilityId: "core.workshop"
            }
          }],
          summary: { apps: 1, workshop: 1, agents: 0, workbench: 0, objectTypes: 0, savedObjectSets: 0, actionTypes: 0, tools: 0 },
          provenance: { source: "platform.application-registry", producers: ["workshop"], diagnostics: [] }
        })
      },
      ontology: {
        registry: () => ({
          ok: true,
          generatedAt: "2026-06-22T00:00:00.000Z",
          version: "test",
          dataSources: [{
            id: "dataset:project-one:pipeline-support",
            label: "Support pipeline output",
            description: "Governed support pipeline output",
            kind: "dataset",
            status: "ready",
            evidence: ["project pipeline pipeline-support"]
          }],
          objectTypes: [{
            id: "SupportRequest",
            label: "Support request",
            description: "Support request",
            category: "operations",
            primaryKey: "sourcePrimaryKey",
            displayField: "displayName",
            dataSources: ["dataset:project-one:pipeline-support"],
            properties: [],
            tools: [],
            projectBinding: {
              projectId: "project-one",
              resourceId: "pipeline-support",
              resourceType: "data-pipeline",
              resourceName: "Support pipeline"
            }
          }],
          links: [],
          queryPatterns: []
        })
      },
      objects: {
        providers: async () => ({
          ok: true,
          kind: "object_provider_registry",
          generatedAt: "2026-06-22T00:00:00.000Z",
          summary: {
            providers: 1,
            objectTypes: 1,
            dataSources: 1,
            links: 0,
            modes: { dataset: 1 }
          },
          providers: [{
            id: "provider-support-request",
            objectTypeId: "SupportRequest",
            dataSourceId: "dataset:project-one:pipeline-support",
            mode: "dataset",
            primaryKey: "sourcePrimaryKey",
            displayField: "displayName",
            links: [],
            lineage: {
              dataConnectionSourceId: "source-postgres-demo",
              sourceInstanceId: "source-postgres-demo:instance",
              syncIds: ["sync-support-requests"],
              latestSyncSnapshotId: "event-upsert",
              providerVersion: "data-connection-mirror-v1",
              pluginId: "data-connection-mirror"
            }
          }]
        })
      },
      projects: {
        getResource: async () => ({
          ok: true,
          kind: "platform_project_resource",
          generatedAt: "2026-06-22T00:00:00.000Z",
          resource: {
            resourceId: "pipeline-support",
            projectId: "project-one",
            name: "Support pipeline",
            kind: "pipeline",
            resourceType: "data-pipeline",
            status: "active",
            icon: "git-branch",
            createdAt: "2026-06-22T00:00:00.000Z",
            createdBy: "operator",
            updatedAt: "2026-06-22T00:00:00.000Z",
            updatedBy: "operator",
            tags: []
          }
        })
      }
    },
    capabilities: {
      list: () => [],
      has: () => false,
      getDescriptor: () => undefined,
      getService: () => undefined
    },
    async metadata() {
      return {
        sections: [],
        scenarioAssets: [],
        businessCapabilities: [],
        marketplaceProducts: []
      };
    },
    async rebuildIndexes() {
      throw new Error("not used");
    }
  } as unknown as PlatformRuntime;
}

function runtimeWithSavedObjectSet(accesses: Array<PlatformObjectSetAccessRequest | undefined>): PlatformRuntime {
  return {
    id: "runtime-asset-graph-saved-set-test",
    title: "Runtime asset graph Saved ObjectSet test",
    services: {
      objects: {
        listSavedObjectSets: async (_limit: number, access?: PlatformObjectSetAccessRequest) => {
          accesses.push(access);
          return {
            ok: true,
            kind: "saved_object_sets",
            generatedAt: "2026-07-21T00:00:00.000Z",
            total: 1,
            objectSets: [{
              objectSetId: "set-vessels",
              sourceObjectSetId: "object-set-vessels",
              name: "Vessels",
              projectId: "project-maritime",
              query: { objectTypeId: "Vessel", projectId: "project-maritime" },
              objectTypeId: "Vessel",
              total: 1,
              objectIds: ["vessel-one"],
              membershipVersion: "membership-v1",
              lineageVersion: "lineage-v1",
              lineage: {
                providerIds: ["provider-vessels"],
                dataSourceIds: ["source-vessels"],
                dataConnectionSourceIds: ["connection-vessels"],
                sourceInstanceIds: ["instance-vessels"],
                syncIds: ["sync-vessels"],
                syncSnapshotIds: ["snapshot-vessels"],
                sourceSystems: ["governed-feed"],
                providerVersions: ["provider-v1"],
                recordCount: 1
              },
              savedAt: "2026-07-21T00:00:00.000Z",
              updatedAt: "2026-07-21T00:00:00.000Z"
            }]
          };
        }
      }
    },
    capabilities: {
      list: () => [],
      has: () => false,
      getDescriptor: () => undefined,
      getService: () => undefined
    },
    async metadata() {
      return { sections: [], scenarioAssets: [], businessCapabilities: [], marketplaceProducts: [] };
    },
    async rebuildIndexes() {
      throw new Error("not used");
    }
  } as unknown as PlatformRuntime;
}
