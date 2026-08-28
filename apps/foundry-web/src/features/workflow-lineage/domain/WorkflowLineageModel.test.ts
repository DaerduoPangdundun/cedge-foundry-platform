import { describe, expect, it } from "vitest";
import type { SqlStudioTable } from "#shared/sql-studio";
import type { WorkflowLineageGraphState } from "#shared/workflow-lineage";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import {
  canvasBoundsForNodes,
  codeLineageDataSourcesFromRegistry,
  codeLineageSeedFromSelection,
  dataConnectionLineagePreviewTableForRoute,
  dataConnectionMirrorLineageGraphFromRegistry,
  layoutPositionsForNodes,
  edgePath,
  workflowLineageAvailableResourceResults,
  workflowLineageDependencyNodeIds,
  workflowLineageDirectionalSelectionNodeIds,
  workflowLineageHiddenNodeIdsForGraph,
  workflowLineageUniqueEdges,
  workflowLineageUniqueNodes
} from "./WorkflowLineageModel";

function registry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-08T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      kind: "windchill-wrs",
      status: "ready",
      runtime: "live_wrs_client",
      system: "windchill",
      description: "Windchill REST Services connector",
      owner: "platform",
      authMode: "basic",
      endpoint: "http://192.168.200.50/Windchill/servlet/odata",
      ontologyDataSources: ["ontology/windchill"],
      capabilities: [],
      syncIds: ["sync-windchill-parts-bom"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        lastCheckedAt: "2026-07-08T00:00:00.000Z",
        summary: "WRS entity probe succeeded.",
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-windchill-parts-bom",
      sourceId: "source-windchill-wrs-core",
      name: "Windchill parts and BOM",
      mode: "incremental",
      transactionType: "append",
      status: "partial",
      target: "WTPart, part usage, and product structure snapshots",
      description: "Read-only WTPart and PartUses samples for object and BOM materialization.",
      schedule: "On demand",
      rows: 25,
      tools: ["windchill.parts"],
      blockers: [],
      objectRefs: [
        "entityset:ProdMgmt/Parts",
        "entityset:ProdMgmt/PartUses"
      ]
    }],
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
      credentialStorage: "env",
      writebackPolicy: "disabled",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

describe("dataConnectionMirrorLineageGraphFromRegistry", () => {
  it("builds source-to-sync-to-dataset lineage for a mirrored SQL table", () => {
    const graph = dataConnectionMirrorLineageGraphFromRegistry(
      registry(),
      "windchill_wrs_core_entityset_prodmgmt_parts"
    );

    expect(graph?.seed.tableName).toBe("Windchill Parts");
    expect(graph?.nodes.map((node) => [node.kind, node.label])).toEqual([
      ["source", "Windchill WRS/OData"],
      ["sync", "Windchill parts and BOM"],
      ["output", "Windchill Parts"]
    ]);
    expect(graph?.nodes.find((node) => node.kind === "output")?.payload).toMatchObject({
      datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
      tableId: "windchill_wrs_core_entityset_prodmgmt_parts"
    });
    expect(graph?.edges.map((edge) => [edge.relationType, edge.from, edge.to])).toEqual([
      ["data_connection_source_sync", "data-connection-source-source-windchill-wrs-core", "data-connection-sync-sync-windchill-parts-bom"],
      ["data_connection_mirror_output", "data-connection-sync-sync-windchill-parts-bom", "data-connection-dataset-windchill_wrs_core_entityset_prodmgmt_parts"]
    ]);
    expect(graph?.stats.partial).toBe(2);
  });

  it("does not fabricate lineage for an unrelated SQL table", () => {
    expect(dataConnectionMirrorLineageGraphFromRegistry(registry(), "orders")).toBeNull();
  });
});

describe("codeLineageDataSourcesFromRegistry", () => {
  it("projects the project-scoped Data Connection registry without tutorial placeholders", () => {
    const sources = codeLineageDataSourcesFromRegistry(registry(), {
      resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
      projectId: "project-one",
      name: "Windchill Parts",
      kind: "file",
      resourceType: "dataset",
      status: "active",
      icon: "database",
      createdAt: "2026-07-08T00:00:00.000Z",
      createdBy: "platform",
      updatedAt: "2026-07-08T00:00:00.000Z",
      updatedBy: "platform",
      tags: [],
      metadata: {
        dataConnectionSourceId: "source-windchill-wrs-core"
      }
    }, "Windchill Parts");

    expect(sources).toEqual([expect.objectContaining({
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      owner: "platform",
      outputName: "Windchill Parts",
      primary: true,
      endpoint: "http://192.168.200.50/Windchill/servlet/odata"
    })]);
  });
});

describe("dataConnectionLineagePreviewTableForRoute", () => {
  it("recovers preview rows for a routed Data Connection mirror table", () => {
    const graph = dataConnectionMirrorLineageGraphFromRegistry(
      registry(),
      "windchill_wrs_core_entityset_prodmgmt_parts"
    );
    const preview = dataConnectionLineagePreviewTableForRoute({
      graph,
      routeTarget: "windchill_wrs_core_entityset_prodmgmt_parts",
      selectedSeed: null,
      workspace: {
        folders: [{
          id: "raw_data",
          name: "raw_data",
          path: "/demo/raw_data",
          tables: [windchillPartsTable()]
        }]
      }
    });

    expect(preview?.totalRows).toBe(25);
    expect(preview?.columns.map((column) => column.id)).toEqual(["number", "state"]);
    expect(preview?.rows[0]).toEqual({ number: "WCAI-001", state: "RELEASED" });
  });

  it("keeps the selected Dataset Preview rows ahead of the routed workspace table", () => {
    const graph = dataConnectionMirrorLineageGraphFromRegistry(
      registry(),
      "windchill_wrs_core_entityset_prodmgmt_parts"
    );
    const preview = dataConnectionLineagePreviewTableForRoute({
      graph,
      routeTarget: "windchill_wrs_core_entityset_prodmgmt_parts",
      selectedSeed: {
        datasetName: "Windchill Parts",
        resource: {
          projectId: "project-demo-3149a44b",
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          kind: "file",
          resourceType: "pipeline-output",
          status: "active",
          icon: "panel-table",
          createdAt: "2026-07-08T00:00:00.000Z",
          createdBy: "SQL Studio",
          updatedAt: "2026-07-08T00:00:00.000Z",
          updatedBy: "SQL Studio",
          tags: [],
          section: "datasetPreview",
          fileCount: 1,
          fileNames: ["parts.csv"],
          metadata: {}
        },
        previewTable: {
          columns: [{ id: "number", label: "number", type: "string" }],
          rows: [{ number: "INLINE-001" }],
          totalRows: 1
        }
      },
      workspace: {
        folders: [{
          id: "raw_data",
          name: "raw_data",
          path: "/demo/raw_data",
          tables: [windchillPartsTable()]
        }]
      }
    });

    expect(preview?.totalRows).toBe(1);
    expect(preview?.rows[0]).toEqual({ number: "INLINE-001" });
  });
});

describe("codeLineageSeedFromSelection", () => {
  it("preserves a dataset preview table carried from Dataset Preview", () => {
    const seed = codeLineageSeedFromSelection({
      type: "codeLineageDataset",
      id: "windchill-parts",
      payload: {
        resource: {
          projectId: "project-demo-3149a44b",
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          resourceType: "pipeline-output"
        },
        previewTable: {
          columns: [
            { id: "number", label: "number", type: "string" },
            { id: "state", label: "state", type: "string" }
          ],
          rows: [
            { number: "WCAI-001", state: "RELEASED" }
          ],
          totalRows: 25
        }
      }
    } as any);

    expect(seed?.resource.resourceId).toBe("windchill_wrs_core_entityset_prodmgmt_parts");
    expect(seed?.previewTable?.totalRows).toBe(25);
    expect(seed?.previewTable?.rows[0]).toEqual({ number: "WCAI-001", state: "RELEASED" });
  });
});

describe("workflowLineageDependencyNodeIds", () => {
  const nodes = ["a", "b", "c", "d"].map((id) => ({ id })) as any;
  const edges = [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
    { from: "c", to: "d" }
  ] as any;

  it("keeps direct scope to the selected node and one-hop neighbors", () => {
    expect([...workflowLineageDependencyNodeIds(nodes, edges, ["b"], "direct")].sort()).toEqual(["a", "b", "c"]);
  });

  it("walks all ancestors and descendants without widening the opposite direction", () => {
    expect([...workflowLineageDependencyNodeIds(nodes, edges, ["b"], "upstream")].sort()).toEqual(["a", "b"]);
    expect([...workflowLineageDependencyNodeIds(nodes, edges, ["b"], "downstream")].sort()).toEqual(["b", "c", "d"]);
  });
});

describe("workflowLineageUniqueNodes", () => {
  it("preserves the first resource and removes duplicate node and edge ids", () => {
    const nodes = [
      { id: "ontology-HarvestPlan", label: "Harvest plan" },
      { id: "ontology-HarvestPlan", label: "Duplicate harvest plan" },
      { id: "action-review", label: "Review" }
    ] as any;
    const edges = [
      { id: "edge-review", from: "ontology-HarvestPlan", to: "action-review" },
      { id: "edge-review", from: "ontology-HarvestPlan", to: "action-review" },
      { id: "edge-unused", from: "missing", to: "action-review" }
    ] as any;

    expect(workflowLineageUniqueNodes(nodes)).toEqual([
      nodes[0],
      nodes[2]
    ]);
    expect(workflowLineageUniqueEdges(edges)).toEqual([
      edges[0],
      edges[2]
    ]);
  });
});

describe("workflowLineageHiddenNodeIdsForGraph", () => {
  const availableNodes = ["existing", "new-catalog"].map((id) => ({ id })) as any;
  const graphDefaults: Omit<WorkflowLineageGraphState, "version"> = {
    colorMode: "nodeType",
    dependencyScope: "direct",
    filter: "all",
    leftCollapsed: false,
    nodePositions: {},
    previewCollapsed: false,
    rightCollapsed: false,
    selectedNodeIds: [],
    viewport: { x: 0, y: 0, zoom: 1 }
  };

  it("uses explicit v4 membership so newly cataloged resources do not leak into a saved graph", () => {
    expect(workflowLineageHiddenNodeIdsForGraph({
      ...graphDefaults,
      version: 4,
      memberNodeIds: ["existing"],
      hiddenNodeIds: []
    }, availableNodes)).toEqual(["new-catalog"]);
  });

  it("keeps legacy v3 hidden-node behavior until the graph is saved as v4", () => {
    expect(workflowLineageHiddenNodeIdsForGraph({
      ...graphDefaults,
      version: 3,
      hiddenNodeIds: ["existing", "removed-catalog"]
    }, availableNodes)).toEqual(["existing"]);
  });
});

describe("workflow lineage keyboard graph operations", () => {
  const nodes = ["a", "b", "c", "d"].map((id, index) => ({
    id,
    kind: index === 0 ? "source" : index === 3 ? "output" : "action",
    label: id.toUpperCase(),
    status: index === 2 ? "blocked" : "ready",
    x: index * 100,
    y: index * 50
  })) as any;
  const edges = [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
    { from: "c", to: "d" }
  ] as any;

  it("selects one-hop or recursive upstream and downstream nodes", () => {
    expect([...workflowLineageDirectionalSelectionNodeIds(nodes, edges, ["b"], "downstream", false)].sort()).toEqual(["b", "c"]);
    expect([...workflowLineageDirectionalSelectionNodeIds(nodes, edges, ["b"], "downstream", true)].sort()).toEqual(["b", "c", "d"]);
    expect([...workflowLineageDirectionalSelectionNodeIds(nodes, edges, ["c"], "upstream", false)].sort()).toEqual(["b", "c"]);
    expect([...workflowLineageDirectionalSelectionNodeIds(nodes, edges, ["c"], "upstream", true)].sort()).toEqual(["a", "b", "c"]);
  });

  it("produces distinct deterministic grid, horizontal, vertical, and hierarchy layouts", () => {
    const grid = layoutPositionsForNodes(nodes, "grid");
    const horizontal = layoutPositionsForNodes(nodes, "horizontal");
    const vertical = layoutPositionsForNodes(nodes, "vertical");
    const hierarchy = layoutPositionsForNodes(nodes, "hierarchy");
    expect(new Set(Object.values(grid).map((position) => position.x)).size).toBeGreaterThan(1);
    expect(new Set(Object.values(horizontal).map((position) => position.y))).toEqual(new Set([220]));
    expect(new Set(Object.values(vertical).map((position) => position.x))).toEqual(new Set([520]));
    expect(hierarchy.a?.x).not.toBe(hierarchy.d?.x);
  });

  it("routes lineage edges through a shared rounded magnetic channel", () => {
    const from = { ...nodes[0]!, x: 54, y: 126 };
    const firstTarget = { ...nodes[1]!, x: 374, y: 108 };
    const secondTarget = { ...nodes[2]!, x: 374, y: 250 };
    const firstPath = edgePath(from, firstTarget);
    const secondPath = edgePath(from, secondTarget);
    expect(firstPath).toContain("Q 312 164");
    expect(secondPath).toContain("Q 312 164");
    expect(firstPath).not.toContain(" C ");
    expect(secondPath).not.toContain(" C ");
  });

  it("keeps text annotations inside the canvas bounds without treating them as layout nodes", () => {
    const resourceOnly = canvasBoundsForNodes(nodes);
    const withTextNode = canvasBoundsForNodes(nodes, [{ x: 2_400, y: 1_700, width: 420, height: 260 }]);
    expect(withTextNode.width).toBeGreaterThan(resourceOnly.width);
    expect(withTextNode.height).toBeGreaterThan(resourceOnly.height);
    expect(layoutPositionsForNodes(nodes, "grid")).toEqual(layoutPositionsForNodes(nodes, "grid"));
  });
});

describe("workflow lineage available resource search", () => {
  const resources = Array.from({ length: 55 }, (_, index) => ({
    id: `resource-${index}`,
    kind: "source",
    label: `Resource ${index}`,
    status: "ready",
    x: index * 10,
    y: index * 10
  })) as any;

  it("requires an explicit query instead of rendering the entire resource catalog", () => {
    expect(workflowLineageAvailableResourceResults(resources, "")).toMatchObject({
      items: [],
      requiresQuery: true,
      total: 55,
      truncated: false
    });
  });

  it("caps broad searches and reports when the user should refine the query", () => {
    const result = workflowLineageAvailableResourceResults(resources, "resource");

    expect(result.items).toHaveLength(40);
    expect(result.requiresQuery).toBe(false);
    expect(result.total).toBe(55);
    expect(result.truncated).toBe(true);
  });
});

function windchillPartsTable(): SqlStudioTable {
  return {
    id: "windchill_wrs_core_entityset_prodmgmt_parts",
    name: "Windchill Parts",
    path: "/demo/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
    folder: "raw_data",
    rid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
    rowCount: 25,
    sizeLabel: "25 rows",
    createdAt: "2026-07-08T00:00:00.000Z",
    updatedAt: "2026-07-08T00:00:00.000Z",
    columns: [
      { id: "number", label: "number", type: "string" },
      { id: "state", label: "state", type: "string" }
    ],
    rows: [
      { number: "WCAI-001", state: "RELEASED" }
    ]
  };
}
