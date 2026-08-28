import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionRegistryResponse
} from "#shared/data-connection";
import type { ModelStudioWorkspaceResponse } from "#shared";
import type { PipelineGraphOutputPayload } from "#shared/pipeline";
import type {
  PlatformDataConnectionService,
  PlatformModelStudioService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import { scopeDataConnectionRegistry } from "../../data_connection/scope/scope.js";
import { buildPipelineGraph } from "./graph.js";

describe("pipeline graph project resource scope", () => {
  it("builds only the Data Connection inputs declared by the UI request", async () => {
    const graph = await buildPipelineGraph(dataConnectionService(), {
      dataConnectionInputs: [{
        sourceId: "other-source",
        syncIds: ["other-sync"]
      }]
    });

    assert.deepEqual(
      graph.nodes.filter((node) => node.kind === "source").map((node) => node.sourceId),
      ["other-source"]
    );
    assert.deepEqual(
      graph.nodes.filter((node) => node.kind === "sync").map((node) => node.syncId),
      ["other-sync"]
    );
    assert.ok(graph.provenance.diagnostics.some((item) =>
      item.includes("1 declared Data Connection input binding")
    ));
  });

  it("builds the graph from the scoped Data Connection registry", async () => {
    const graph = await buildPipelineGraph(dataConnectionService(), {}, {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    });

    assert.equal(graph.summary.sources, 1);
    assert.deepEqual(graph.nodes.filter((node) => node.kind === "source").map((node) => node.sourceId), ["sales-source"]);
    assert.ok(graph.provenance.diagnostics.some((item) => item.includes("project project-one")));
  });

  it("adds trained model transforms from published Model Studio versions", async () => {
    const graph = await buildPipelineGraph(dataConnectionService(), {
      trainedModels: [{
        sourceNodeId: "source:sales-source",
        model: {
          modelId: "model-sales-score",
          modelName: "Sales score",
          modelVersionId: "v1"
        }
      }]
    }, {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    }, modelStudioService());

    const modelNode = graph.nodes.find((node) => node.kind === "trainedModel");
    assert.equal(graph.summary.trainedModels, 1);
    assert.equal(modelNode?.sourceId, "sales-source");
    assert.equal(modelNode?.previewRequest?.nodeKind, "trainedModel");
    assert.equal(modelNode?.previewRequest?.trainedModel?.model.artifactUri, "model-artifacts://model-sales-score/v1");
    assert.deepEqual(graph.edges.filter((edge) => edge.relationType === "model_scores_input").map((edge) => edge.from), ["source:sales-source"]);
    assert.ok(graph.provenance.providers.includes("modelStudio"));
  });

  it("carries transform input preview requests into join preview nodes", async () => {
    const graph = await buildPipelineGraph(dataConnectionService(), {
      joins: [{
        id: "join-preview",
        leftNodeId: "sync:sales-sync",
        rightNodeId: "sync:sales-sync",
        joinType: "left",
        leftKey: "id",
        rightKey: "id"
      }]
    }, {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    });

    const joinNode = graph.nodes.find((node) => node.id === "join-preview");

    assert.equal(joinNode?.previewRequest?.nodeKind, "join");
    assert.deepEqual(joinNode?.previewRequest?.join?.leftInput, {
      nodeKind: "sync",
      syncId: "sales-sync"
    });
    assert.deepEqual(joinNode?.previewRequest?.join?.rightInput, {
      nodeKind: "sync",
      syncId: "sales-sync"
    });
  });

  it("carries materialized output preview requests into join preview nodes", async () => {
    const graph = await buildPipelineGraph(dataConnectionService(), {
      joins: [{
        id: "join-output-preview",
        leftNodeId: "output:object-store",
        rightNodeId: "output:object-store",
        joinType: "left",
        leftKey: "id",
        rightKey: "id"
      }]
    }, {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    });

    const joinNode = graph.nodes.find((node) => node.id === "join-output-preview");

    assert.equal(joinNode?.status, "ready");
    assert.deepEqual(joinNode?.previewRequest?.join?.leftInput, {
      nodeKind: "output",
      syncId: "sales-sync",
      target: "object-store"
    });
    assert.equal(joinNode?.previewRequest?.join?.leftSourceId, "sales-source");
  });

  it("resolves output nodes from the scoped mirror active view", async () => {
    const graph = await buildPipelineGraph(dataConnectionService(), {}, {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    }, undefined, {
      mirrorDataset: mirrorDatasetPersistence([
        mirroredRow(),
        mirroredRow({
          rowId: "other-project-row",
          projectId: "project-two",
          sourcePrimaryKey: "sales:sales-sync:order-202",
          payload: { "Order ID": "order-202" }
        })
      ]),
      namespace: "test"
    });

    const outputNode = graph.nodes.find((node) => node.kind === "output");
    const payload = outputNode?.payload as PipelineGraphOutputPayload | undefined;

    assert.equal(outputNode?.label, "objectType:SalesOrder");
    assert.equal(outputNode?.subtitle, "1 active mirror row | 1 sync contract");
    assert.equal(outputNode?.target, "object-store");
    assert.deepEqual(outputNode?.previewRequest, {
      nodeKind: "output",
      target: "object-store",
      syncId: "sales-sync",
      limit: 500
    });
    assert.equal(payload?.target, "object-store");
    assert.equal(payload?.targetDatasetId, "dataset:sales-orders");
    assert.equal(payload?.targetObjectTypeId, "objectType:SalesOrder");
    assert.equal(payload?.resourceId, "resource-sales-output");
    assert.equal(payload?.resourceType, "dataset");
    assert.equal(payload?.activeRowCount, 1);
    assert.deepEqual(payload?.mirrorIds, ["source-mirror:project-one:dataset:sales-orders:sales-source:sales-sync"]);
    assert.ok(graph.provenance.diagnostics.some((item) =>
      item.includes("Graph resolved 1 output node(s) from Data Connection mirror active view.")
    ));
  });

  it("collapses an unmaterialized projected sync alias in favor of its active mirror output", async () => {
    const aliasRegistry = registry();
    aliasRegistry.sources = [
      source("canonical-source", "dataset:project-one:canonical"),
      source("projected-child-source", "dataset:project-one:projected-child")
    ];
    aliasRegistry.syncs = [
      {
        ...sync("canonical-sync", "canonical-source"),
        connectorSyncId: "sync-data-admin",
        connectorSourceId: "connector-source",
        target: "canonical-output",
        objectRefs: ["entityset:DataAdmin/Containers"]
      },
      {
        ...sync("projected-child-sync", "projected-child-source"),
        connectorSyncId: "sync-data-admin",
        connectorSourceId: "canonical-source",
        target: "projected-child-output",
        objectRefs: ["entityset:DataAdmin/Containers"]
      }
    ];
    const graph = await buildPipelineGraph(dataConnectionService(aliasRegistry), {}, {
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    }, undefined, {
      mirrorDataset: mirrorDatasetPersistence([mirroredRow({
        sourceId: "canonical-source",
        sourceInstanceId: "source-instance:canonical-source",
        mirrorId: "source-mirror:project-one:dataset:data-admin:canonical-source:canonical-sync",
        sourcePrimaryKey: "canonical-sync:container-1",
        targetDatasetId: "dataset:data-admin",
        targetObjectTypeId: "entityset:DataAdmin/Containers"
      })]),
      namespace: "test"
    });

    const outputNodes = graph.nodes.filter((node) => node.kind === "output");
    assert.equal(graph.summary.syncs, 1);
    assert.equal(graph.summary.outputs, 1);
    assert.equal(outputNodes[0]?.target, "canonical-output");
    assert.equal(outputNodes[0]?.label, "entityset:DataAdmin/Containers");
    assert.ok(graph.provenance.diagnostics.some((item) =>
      item.includes("collapsed 1 unmaterialized connector sync alias")
    ));
  });

  it("resolves child-source mirror rows for a bound configured-source sync", async () => {
    const aliasRegistry = registry();
    aliasRegistry.sources = [
      source("configured-source", "dataset:project-one:configured"),
      source("saved-parts-source", "dataset:project-one:saved-parts")
    ];
    aliasRegistry.syncs = [
      {
        ...sync("configured-parts-sync", "configured-source"),
        connectorSyncId: "sync-parts",
        connectorSourceId: "connector-template",
        target: "parts-output",
        objectRefs: ["entityset:ProdMgmt/Parts"]
      },
      {
        ...sync("saved-parts-sync", "saved-parts-source"),
        connectorSyncId: "sync-parts",
        connectorSourceId: "configured-source",
        target: "parts-output / raw/parts",
        objectRefs: ["entityset:ProdMgmt/Parts"]
      }
    ];
    const graph = await buildPipelineGraph(dataConnectionService(aliasRegistry), {
      dataConnectionInputs: [{
        sourceId: "configured-source",
        syncIds: ["configured-parts-sync"]
      }]
    }, {
      projectId: "project-one"
    }, undefined, {
      mirrorDataset: mirrorDatasetPersistence([mirroredRow({
        rowId: "part-1",
        sourceId: "saved-parts-source",
        sourceInstanceId: "source-instance:saved-parts-source",
        mirrorId: "source-mirror:project-one:dataset:parts:saved-parts-source:saved-parts-sync",
        sourcePrimaryKey: "saved-parts-sync:part-1",
        targetDatasetId: "dataset:parts",
        targetObjectTypeId: "entityset:ProdMgmt/Parts"
      })]),
      namespace: "test"
    });

    const outputNode = graph.nodes.find((node) => node.kind === "output");
    assert.equal(graph.summary.sources, 1);
    assert.equal(graph.summary.syncs, 1);
    assert.equal(outputNode?.target, "parts-output");
    assert.equal(outputNode?.subtitle, "1 active mirror row | 1 sync contract");
    assert.equal(outputNode?.operationalState?.kind, "materialized_output");
    assert.equal(outputNode?.operationalState?.activeRowCount, 1);
  });
});

function dataConnectionService(value: DataConnectionRegistryResponse = registry()): PlatformDataConnectionService {
  return {
    registry: async (filters: PlatformProjectContextFilters = {}) =>
      scopeDataConnectionRegistry(value, filters),
    sourceSchema: async () => null,
    sourcePreview: async () => null,
    listRuns: async () => ({
    ok: true,
    kind: "data_connection_sync_runs",
    generatedAt: "2026-06-01T00:00:00.000Z",
    root: "",
    items: [],
    page: { limit: 30, nextCursor: null }
}),
    runSyncs: async () => ({
      ok: true,
      kind: "data_connection_sync_run",
      generatedAt: "2026-06-01T00:00:00.000Z",
      root: "",
      runs: [],
      summary: {
        requested: 0,
        completed: 0,
        blocked: 0,
        queued: 0,
        rows: 0
      }
    })
  };
}

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-01T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 2,
      syncs: 2,
      agents: 0,
      webhooks: 0,
      ready: 4,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [
      source("sales-source", "dataset:project-one:resource-sales"),
      source("other-source", "dataset:project-two:resource-sales")
    ],
    sourceInstances: [],
    syncs: [
      sync("sales-sync", "sales-source"),
      sync("other-sync", "other-source")
    ],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function source(id: string, dataSourceId: string): DataConnectionRegistryResponse["sources"][number] {
  return {
    id,
    name: id,
    kind: "local_store",
    status: "ready",
    runtime: "local_store",
    system: "test",
    description: id,
    owner: "test",
    authMode: "none",
    ontologyDataSources: [dataSourceId],
    capabilities: [],
    syncIds: [`${id}-sync`],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      diagnostics: []
    }
  };
}

function sync(id: string, sourceId: string): DataConnectionRegistryResponse["syncs"][number] {
  return {
    id,
    sourceId,
    name: id,
    mode: "manual",
    status: "ready",
    target: "object-store",
    description: id,
    schedule: "manual",
    tools: [],
    blockers: []
  };
}

function modelStudioService(): PlatformModelStudioService {
  return {
    workspace: async () => modelWorkspace(),
    runtime: async () => ({
      status: "configured",
      endpoint: "http://model-runtime",
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn"],
      artifactRoot: "model-artifacts://",
      diagnostics: []
    }),
    createTrainingJob: async () => {
      throw new Error("not implemented");
    },
    promoteModelVersion: async () => {
      throw new Error("not implemented");
    }
  };
}

function modelWorkspace(): ModelStudioWorkspaceResponse {
  const now = "2026-06-01T00:00:00.000Z";
  return {
    ok: true,
    kind: "model_studio_workspace",
    generatedAt: now,
    runtime: {
      status: "configured",
      endpoint: "http://model-runtime",
      isolation: "external_worker",
      executionMode: "training_worker",
      trainingExecutionSupported: true,
      defaultFrameworks: ["sklearn"],
      artifactRoot: "model-artifacts://",
      diagnostics: []
    },
    summary: {
      models: 1,
      publishedModels: 1,
      trainingJobs: 0,
      runningJobs: 0,
      failedJobs: 0
    },
    models: [{
      modelId: "model-sales-score",
      name: "Sales score",
      status: "published",
      taskType: "regression",
      createdAt: now,
      updatedAt: now,
      createdBy: "tester",
      projectBinding: {
        projectId: "project-one",
        resourceId: "model-sales-score",
        resourceType: "model",
        resourceName: "Sales score"
      },
      latestVersionId: "v1",
      versions: [{
        versionId: "v1",
        modelId: "model-sales-score",
        status: "published",
        framework: "sklearn",
        createdAt: now,
        createdBy: "tester",
        artifactUri: "model-artifacts://model-sales-score/v1",
        adapter: {
          kind: "sklearn",
          entrypoint: "model/predict.py"
        },
        inputSchema: [
          { id: "id", label: "id", type: "string", required: true }
        ],
        outputSchema: [
          { id: "score", label: "score", type: "double", required: true }
        ],
        metrics: []
      }],
      consumers: []
    }],
    trainingJobs: [],
    nextActions: []
  };
}

function mirrorDatasetPersistence(rows: DataConnectionMirroredDatasetRowRecord[]): DataConnectionMirrorDatasetPersistence {
  return {
    listRows: async (_namespace, limit = rows.length, filters = {}) =>
      filterMirrorRows(rows, filters).slice(0, limit),
    listRowsPage: async (_namespace, options = {}) => {
      const filtered = filterMirrorRows(rows, options.filters ?? {});
      const matching = options.activeOnly ? filtered.filter((row) => row.active) : filtered;
      const limit = options.limit ?? matching.length;
      return {
        rows: matching.slice(0, limit),
        limit,
        summary: {
          total: matching.length,
          active: matching.filter((row) => row.active).length,
          deleted: matching.filter((row) => !row.active).length
        }
      };
    },
    listRowEvents: async () => []
  };
}

function filterMirrorRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  filters: Parameters<DataConnectionMirrorDatasetPersistence["listRows"]>[2] = {}
): DataConnectionMirroredDatasetRowRecord[] {
  return rows.filter((row) =>
    (!filters.projectId || row.projectId === filters.projectId)
    && (!filters.resourceId || row.resourceId === filters.resourceId)
    && (!filters.resourceType || row.resourceType === filters.resourceType)
    && (!filters.sourceId || row.sourceId === filters.sourceId)
    && (!filters.targetDatasetId || row.targetDatasetId === filters.targetDatasetId)
    && (!filters.targetObjectTypeId || row.targetObjectTypeId === filters.targetObjectTypeId)
    && (filters.active === undefined || row.active === filters.active)
  );
}

function mirroredRow(overrides: Partial<DataConnectionMirroredDatasetRowRecord> = {}): DataConnectionMirroredDatasetRowRecord {
  const now = "2026-06-03T00:00:00.000Z";
  return {
    rowId: "mirrored-row-order-101",
    mirrorId: "source-mirror:project-one:dataset:sales-orders:sales-source:sales-sync",
    projectId: "project-one",
    resourceId: "resource-sales-output",
    resourceType: "dataset",
    sourceId: "sales-source",
    sourceInstanceId: "source-instance:sales-source",
    sourcePrimaryKey: "sales:sales-sync:order-101",
    targetDatasetId: "dataset:sales-orders",
    targetObjectTypeId: "objectType:SalesOrder",
    schemaVersion: "v1",
    schemaDigest: "schema-sales",
    contentDigest: "content-sales-order-101",
    payload: {
      "Order ID": "order-101",
      Amount: 99.5
    },
    latestEventId: "event-order-101",
    lastRunId: "run-order-101",
    active: true,
    firstSeenAt: now,
    updatedAt: now,
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      sourceSystem: "Sales"
    },
    ...overrides
  };
}
