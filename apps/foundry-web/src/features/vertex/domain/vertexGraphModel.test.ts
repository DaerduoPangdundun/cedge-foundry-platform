import { describe, expect, it } from "vitest";
import { createVertexGraphDocument } from "#shared/vertex";
import { buildVertexEdges, layoutVertexNodes, recordMatchesVertexFilters, vertexGraphRenderSummary, vertexRecordValueAtTime } from "./vertexGraphModel";

describe("vertexGraphModel", () => {
  it("lays out governed records and keeps a restricted structural placeholder", () => {
    const graph = createVertexGraphDocument("g").graph;
    graph.layers = [{ id: "ports", name: "Ports", objectTypeId: "Port", savedObjectSetId: "set", display: "node", colorMode: "object-type", color: "#2d72d2", badgePropertyIds: [] }];
    const nodes = layoutVertexNodes(graph, new Map(), 900, 600);
    expect(nodes).toHaveLength(1);
    expect(nodes[0]?.record).toBeNull();
    expect(nodes[0]?.x).toBeGreaterThan(0);
  });

  it("supports include and exclude histogram filters", () => {
    const record = { objectTypeId: "Port", objectId: "1", properties: { status: "Open" } };
    expect(recordMatchesVertexFilters(record, [{ id: "f", layerId: "l", propertyId: "status", operator: "include", values: ["Open"] }])).toBe(true);
    expect(recordMatchesVertexFilters(record, [{ id: "f", layerId: "l", propertyId: "status", operator: "exclude", values: ["Open"] }])).toBe(false);
  });

  it("resolves governed time-series values at the selected Vertex cursor", () => {
    const record = {
      objectTypeId: "Machine",
      objectId: "m1",
      properties: { temperature: 99 },
      timeSeries: { properties: { temperature: [
        { timestamp: "2026-08-13T01:00:00.000Z", value: 10 },
        { timestamp: "2026-08-13T02:00:00.000Z", value: 20 }
      ] } }
    };
    expect(vertexRecordValueAtTime(record, "temperature", "2026-08-13T01:30:00.000Z")).toBe(10);
    expect(vertexRecordValueAtTime(record, "temperature", "2026-08-13T02:30:00.000Z")).toBe(20);
  });

  it("uses indexed historical link state when a live traversal result is absent", () => {
    const graph = createVertexGraphDocument("g").graph;
    graph.layers = [
      { id: "source", name: "Source", objectTypeId: "A", savedObjectSetId: "set-a", display: "node", colorMode: "object-type", color: "#2d72d2", badgePropertyIds: [] },
      { id: "target", name: "Target", objectTypeId: "B", savedObjectSetId: "set-b", display: "node", colorMode: "object-type", color: "#238551", badgePropertyIds: [] }
    ];
    graph.relationships = [{ id: "r", sourceLayerId: "source", targetLayerId: "target", linkTypeId: "ab", direction: "outgoing", lineShape: "straight", color: "#738091", labelVisible: true }];
    const nodes = layoutVertexNodes(graph, new Map([
      ["source", [{ objectTypeId: "A", objectId: "a1", properties: {}, links: { ab: ["b1"] } }]],
      ["target", [{ objectTypeId: "B", objectId: "b1", properties: {} }]]
    ]), 900, 600);
    expect(buildVertexEdges(graph, nodes, new Map())).toHaveLength(1);
  });

  it("bounds large layers with an explicit aggregation node instead of silent truncation", () => {
    const graph = createVertexGraphDocument("g").graph;
    graph.layers = [{ id: "assets", name: "Assets", objectTypeId: "Asset", savedObjectSetId: "set", display: "node", colorMode: "object-type", color: "#2d72d2", badgePropertyIds: [] }];
    const records = Array.from({ length: 100 }, (_, index) => ({
      objectTypeId: "Asset",
      objectId: `asset-${index + 1}`,
      properties: {}
    }));
    const nodes = layoutVertexNodes(graph, new Map([["assets", records]]), 1200, 720);
    expect(nodes).toHaveLength(80);
    expect(nodes.at(-1)?.aggregate).toEqual({ hiddenCount: 21, totalCount: 100 });
    expect(vertexGraphRenderSummary(nodes)).toEqual({ renderedObjects: 79, hiddenObjects: 21, aggregateNodes: 1 });
  });
});
