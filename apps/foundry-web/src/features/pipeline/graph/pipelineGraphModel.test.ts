import { describe, expect, it } from "vitest";
import {
  foundryTutorialImageTableUploadRecords,
  foundryTutorialUploadRecords
} from "../integrations/pipelineFoundryTutorialData";
import {
  buildPipelineGraphModel,
  displayNodesWithReadableLineageSpacing,
  minimumConnectedNodeGapPct
} from "./pipelineGraphModel";
import type {
  JoinTransform,
  PipelineEdge,
  PipelineLocalFilePreview,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineLocalUploadRecord,
  PipelineNode
} from "../core/pipelineTypes";

function preview(datasetName = "Orders"): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: `${datasetName}.csv`,
    sizeBytes: 128,
    columns: [{ key: "id", label: "ID", type: "String" }],
    rows: [["A-1"]],
    rowCount: 1,
    datasetName
  };
}

function node(id: string, kind: PipelineNode["kind"] = "source"): PipelineNode {
  return {
    id,
    kind,
    label: id,
    subtitle: "ready",
    status: "ready",
    x: kind === "output" ? 70 : 20,
    y: 30,
    payload: {} as PipelineNode["payload"],
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

function edge(id: string, from: string, to: string): PipelineEdge {
  return {
    id,
    from,
    to,
    status: "ready",
    relationType: "transform_reads_input",
    provenance: {
      sourceContract: "test",
      confidence: "derived"
    }
  };
}

describe("pipelineGraphModel", () => {
  it("keeps every connected lineage step at the minimum readable distance", () => {
    const source = { ...node("source"), x: 6 };
    const sync = { ...node("sync", "sync"), x: 28 };
    const output = { ...node("output", "output"), x: 50 };
    const positioned = displayNodesWithReadableLineageSpacing(
      [source, sync, output],
      [
        edge("source->sync", "source", "sync"),
        edge("sync->output", "sync", "output")
      ]
    );
    const byId = new Map(positioned.map((candidate) => [candidate.id, candidate]));

    expect(byId.get("sync")!.x - source.x - 18.5).toBe(minimumConnectedNodeGapPct);
    expect(byId.get("output")!.x - byId.get("sync")!.x - 18.5).toBe(minimumConnectedNodeGapPct);
  });

  it("projects remote graph nodes with persisted positions and only visible edges", () => {
    const remoteNodes = [node("source-1"), node("output-1", "output")];
    const remoteEdges: PipelineEdge[] = [
      edge("source-1->output-1", "source-1", "output-1"),
      edge("source-2->output-1", "source-2", "output-1")
    ];

    const model = buildPipelineGraphModel({
      remoteNodes,
      remoteEdges,
      localUploads: [],
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {
        "source-1": { x: 42, y: 44 }
      },
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: null,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphEdges.map((edge) => edge.id)).toEqual(["source-1->output-1"]);
    expect(model.displayNodes.find((candidate) => candidate.id === "source-1")).toMatchObject({
      x: 42,
      y: 44
    });
    expect(model.nodeById.get("output-1")?.kind).toBe("output");
    expect(model.outputNodes.map((candidate) => candidate.id)).toEqual(["output-1"]);
  });

  it("never overwrites an explicit position with automatic lineage spacing", () => {
    const model = buildPipelineGraphModel({
      remoteNodes: [
        { ...node("source-1"), x: 8 },
        { ...node("output-1", "output"), x: 70 }
      ],
      remoteEdges: [edge("source-1->output-1", "source-1", "output-1")],
      localUploads: [],
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {
        "output-1": { x: 24, y: 58 }
      },
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: null,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.displayNodes.find((candidate) => candidate.id === "output-1")).toMatchObject({
      x: 24,
      y: 58
    });
  });

  it("moves overlapping join display nodes below output nodes so clicks do not hit the wrong card", () => {
    const remoteNodes = [
      { ...node("output-documents", "output"), x: 72, y: 44 },
      { ...node("join-documents", "join"), x: 63, y: 48 }
    ];

    const model = buildPipelineGraphModel({
      remoteNodes,
      remoteEdges: [],
      localUploads: [],
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: null,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.find((candidate) => candidate.id === "join-documents")).toMatchObject({
      x: 63,
      y: 48
    });
    expect(model.displayNodes.find((candidate) => candidate.id === "join-documents")).toMatchObject({
      x: 63,
      y: 53.5
    });
    expect(model.nodeById.get("join-documents")).toMatchObject({
      kind: "join",
      y: 53.5
    });
  });

  it("builds local upload mode graph with output edges and effective deployment status", () => {
    const localUploads: PipelineLocalUploadRecord[] = [{
      resourceId: "upload-resource",
      resourceName: "Pipeline uploads",
      uploadedAt: "2026-06-02T00:00:00.000Z",
      files: [preview("Orders")]
    }];
    const localOutputs: PipelineLocalOutputRecord[] = [{
      id: "local-output:local-upload:upload-resource:0",
      sourceNodeId: "local-upload:upload-resource:0",
      targetName: "Clean Orders",
      createdAt: "2026-06-02T00:01:00.000Z",
      preview: preview("Clean Orders")
    }];

    const model = buildPipelineGraphModel({
      remoteNodes: [node("remote-source")],
      remoteEdges: [],
      localUploads,
      localTransforms: [],
      localOutputs,
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: "uploadLocal",
      localDeploymentStatus: "running",
      deploymentRunningStage: "building"
    });

    expect(model.localOutputDeploymentStatus).toBe("succeeded");
    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual([
      "local-upload:upload-resource:0",
      "local-output:local-upload:upload-resource:0"
    ]);
    expect(model.graphEdges.map((edge) => [edge.from, edge.to])).toEqual([
      ["local-upload:upload-resource:0", "local-output:local-upload:upload-resource:0"]
    ]);
    expect(model.nodeById.get("local-output:local-upload:upload-resource:0")).toMatchObject({
      kind: "output",
      status: "ready",
      subtitle: "Deployed and built"
    });
  });

  it("uses tutorial Foundry dataset nodes instead of the remote registry graph in foundryData mode", () => {
    const model = buildPipelineGraphModel({
      remoteNodes: [node("remote-source")],
      remoteEdges: [],
      localUploads: foundryTutorialUploadRecords(),
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Ontologize Public-33fd9b/[Gena] Palantir Learning Project/Deep Dive: Building Your First Pipeline",
      pipelineStarted: true,
      pipelineStartMode: "foundryData",
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.label)).toEqual([
      "transactions",
      "products",
      "customers"
    ]);
    expect(model.graphNodes.some((candidate) => candidate.id === "remote-source")).toBe(false);
    expect(model.nodeById.get("local-upload:deep-dive-products:0")?.localPreview?.columns).toHaveLength(5);
    expect(model.nodeById.get("local-upload:deep-dive-customers:0")?.localPreview?.columns).toHaveLength(6);
  });

  it("keeps the remote graph visible when an empty local start mode leaks into a remote pipeline", () => {
    const remoteNodes = [node("remote-source"), node("remote-output", "output")];
    const remoteEdges = [edge("remote-source->remote-output", "remote-source", "remote-output")];

    const model = buildPipelineGraphModel({
      remoteNodes,
      remoteEdges,
      localUploads: [],
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: "foundryData",
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual(["remote-source", "remote-output"]);
    expect(model.graphEdges.map((candidate) => candidate.id)).toEqual(["remote-source->remote-output"]);
    expect(model.nodeById.get("remote-output")?.kind).toBe("output");
  });

  it("keeps a persisted local upload canvas visible after resource hydration clears its start mode", () => {
    const model = buildPipelineGraphModel({
      remoteNodes: [node("project-catalog-source")],
      remoteEdges: [],
      localUploads: [{
        resourceId: "maritime-upload",
        resourceName: "Maritime uploads",
        uploadedAt: "2026-07-20T00:00:00.000Z",
        files: [preview("sg_demo_vessels")]
      }],
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Singapore/Maritime",
      pipelineStarted: true,
      pipelineStartMode: null,
      resourceWorkspaceActive: true,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.label)).toEqual(["sg_demo_vessels"]);
    expect(model.graphNodes.some((candidate) => candidate.id === "project-catalog-source")).toBe(false);
  });

  it("does not project the project connection catalog into an empty resource pipeline", () => {
    const model = buildPipelineGraphModel({
      remoteNodes: [node("redis"), node("windchill")],
      remoteEdges: [edge("redis->windchill", "redis", "windchill")],
      localUploads: [],
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Singapore/Maritime",
      pipelineStarted: true,
      pipelineStartMode: null,
      resourceWorkspaceActive: true,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes).toEqual([]);
    expect(model.graphEdges).toEqual([]);
  });

  it("keeps only the connected remote component explicitly referenced by a resource pipeline", () => {
    const remoteNodes = [
      node("maritime-source"),
      node("maritime-output", "output"),
      node("windchill-source"),
      node("windchill-output", "output")
    ];
    const model = buildPipelineGraphModel({
      remoteNodes,
      remoteEdges: [
        edge("maritime", "maritime-source", "maritime-output"),
        edge("windchill", "windchill-source", "windchill-output")
      ],
      localUploads: [],
      localTransforms: [{
        id: "local-transform:maritime-output",
        sourceNodeId: "maritime-output",
        label: "clean maritime output",
        createdAt: "2026-07-20T00:00:00.000Z",
        steps: [{ id: "select-id", kind: "selectColumns", columnKey: "id", dropColumnKeys: ["id"] }],
        preview: preview("clean maritime output")
      }],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Singapore/Maritime",
      pipelineStarted: true,
      pipelineStartMode: null,
      resourceWorkspaceActive: true,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual([
      "maritime-source",
      "maritime-output",
      "local-transform:maritime-output"
    ]);
    expect(model.graphEdges.map((candidate) => candidate.id)).toContain("maritime");
    expect(model.graphNodes.some((candidate) => candidate.id.startsWith("windchill"))).toBe(false);
  });

  it("does not cross a shared output hub into sibling syncs and narrows the output contract", () => {
    const sourceA = node("source-a");
    const sourceB = node("source-b");
    const syncA = { ...node("sync-a", "sync"), syncId: "sync-a", sourceId: "source-a" };
    const syncB = { ...node("sync-b", "sync"), syncId: "sync-b", sourceId: "source-b" };
    const sharedOutput = {
      ...node("output:rest-records", "output"),
      subtitle: "6150 active mirror rows | 2 sync contracts",
      payload: {
        target: "rest:records",
        syncs: [
          { id: "sync-a", sourceId: "source-a" },
          { id: "sync-b", sourceId: "source-b" }
        ],
        activeRowCount: 6150,
        latestUpdatedAt: "2026-07-21T00:00:00.000Z",
        mirrorIds: ["mirror-a", "mirror-b"]
      } as PipelineNode["payload"]
    };
    const model = buildPipelineGraphModel({
      remoteNodes: [sourceA, sourceB, syncA, syncB, sharedOutput],
      remoteEdges: [
        edge("source-a->sync-a", "source-a", "sync-a"),
        edge("sync-a->output", "sync-a", "output:rest-records"),
        edge("source-b->sync-b", "source-b", "sync-b"),
        edge("sync-b->output", "sync-b", "output:rest-records")
      ],
      localUploads: [],
      localTransforms: [{
        id: "local-transform:sync-a",
        sourceNodeId: "sync-a",
        label: "clean departures",
        createdAt: "2026-07-21T00:00:00.000Z",
        steps: [{ id: "select-id", kind: "selectColumns", columnKey: "id", dropColumnKeys: ["id"] }],
        preview: preview("clean departures")
      }],
      localOutputs: [{
        id: "local-output:sync-a",
        sourceNodeId: "local-transform:sync-a",
        targetName: "clean departures output",
        createdAt: "2026-07-21T00:00:00.000Z",
        preview: preview("clean departures output")
      }],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Singapore/Maritime",
      pipelineStarted: true,
      pipelineStartMode: null,
      resourceWorkspaceActive: true,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual([
      "source-a",
      "sync-a",
      "output:rest-records",
      "local-transform:sync-a",
      "local-output:sync-a"
    ]);
    const output = model.graphNodes.find((candidate) => candidate.id === "output:rest-records");
    expect(output?.subtitle).toBe("1 sync contract");
    expect(output?.payload).toMatchObject({ syncs: [{ id: "sync-a" }] });
    expect(output?.payload).not.toHaveProperty("activeRowCount");
    expect(output?.payload).not.toHaveProperty("latestUpdatedAt");
    expect(output?.payload).not.toHaveProperty("mirrorIds");
    expect(model.outputNodes.map((candidate) => candidate.id)).toEqual(["local-output:sync-a"]);
  });

  it("keeps a backend join on the remote canvas when a stale local start mode is present", () => {
    const remoteNodes = [
      node("remote-left", "output"),
      node("remote-right", "output"),
      node("join:remote", "join")
    ];
    const joinTransforms: JoinTransform[] = [{
      id: "join:remote",
      label: "Remote join",
      leftNodeId: "remote-left",
      rightNodeId: "remote-right",
      joinType: "full",
      leftKey: "_source_primary_key",
      rightKey: "_source_primary_key",
      x: 50,
      y: 50
    }];

    const model = buildPipelineGraphModel({
      remoteNodes,
      remoteEdges: [
        edge("left->join", "remote-left", "join:remote"),
        edge("right->join", "remote-right", "join:remote")
      ],
      localUploads: [],
      localTransforms: [],
      localOutputs: [],
      joinTransforms,
      nodePositions: {},
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: "foundryData",
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual([
      "remote-left",
      "remote-right",
      "join:remote"
    ]);
    expect(model.graphEdges.map((candidate) => candidate.id)).toEqual(["left->join", "right->join"]);
  });

  it("keeps local transforms visible when they are derived from remote Data Connection nodes", () => {
    const remoteNodes = [node("source:windchill"), node("output:windchill-parts", "output")];
    const localTransforms: PipelineLocalTransformRecord[] = [{
      id: "local-transform:output:windchill-parts",
      sourceNodeId: "output:windchill-parts",
      label: "clean Windchill Parts",
      createdAt: "2026-06-02T00:00:00.000Z",
      steps: [{ id: "select-number", kind: "selectColumns", columnKey: "id", dropColumnKeys: ["id"] }],
      preview: preview("clean Windchill Parts")
    }];

    const model = buildPipelineGraphModel({
      remoteNodes,
      remoteEdges: [edge("source:windchill->output:windchill-parts", "source:windchill", "output:windchill-parts")],
      localUploads: [],
      localTransforms,
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Project/Pipeline",
      pipelineStarted: true,
      pipelineStartMode: null,
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual([
      "source:windchill",
      "output:windchill-parts",
      "local-transform:output:windchill-parts"
    ]);
    expect(model.graphEdges.map((candidate) => [candidate.from, candidate.to])).toContainEqual([
      "output:windchill-parts",
      "local-transform:output:windchill-parts"
    ]);
    expect(model.nodeById.get("local-transform:output:windchill-parts")).toMatchObject({
      kind: "sync",
      label: "clean Windchill Parts",
      localTransform: {
        sourceNodeId: "output:windchill-parts"
      }
    });
  });

  it("starts the image table tutorial with an image source node", () => {
    const model = buildPipelineGraphModel({
      remoteNodes: [node("remote-source")],
      remoteEdges: [],
      localUploads: foundryTutorialImageTableUploadRecords(),
      localTransforms: [],
      localOutputs: [],
      joinTransforms: [],
      nodePositions: {},
      pipelinePathPrefix: "/Ontologize Public-33fd9b/[Gena] Palantir Learning Project/Extracting a Table from an Image",
      pipelineStarted: true,
      pipelineStartMode: "imageTable",
      localDeploymentStatus: "idle",
      deploymentRunningStage: "initializing"
    });

    expect(model.graphNodes.map((candidate) => candidate.id)).toEqual(["local-upload:image-table-scientific-data:0"]);
    expect(model.nodeById.get("local-upload:image-table-scientific-data:0")).toMatchObject({
      kind: "source",
      label: "scientific_data_table_image",
      subtitle: "making-scientific-data-tables.png",
      localPreview: {
        kind: "unstructured",
        mimeType: "image/png",
        datasetName: "scientific_data_table_image"
      }
    });
    expect(model.graphNodes.some((candidate) => candidate.id === "remote-source")).toBe(false);
  });
});
