import { describe, expect, it } from "vitest";
import {
  VERTEX_GRAPH_CONTENT_KIND,
  appendVertexGraphRevision,
  createVertexGraphDocument,
  parseVertexGraphDocumentEnvelope,
  vertexGraphScenarioParameterValue
} from "./vertex.js";

describe("Vertex graph contract", () => {
  it("persists governed references without accepting copied object data", () => {
    const document = createVertexGraphDocument("graph-one", "Port network");
    const next = appendVertexGraphRevision(document, {
      ...document.graph,
      layers: [{
        id: "ports",
        name: "Ports",
        objectTypeId: "Port",
        savedObjectSetId: "set-ports",
        display: "node",
        colorMode: "object-type",
        color: "#2d72d2",
        badgePropertyIds: []
      }]
    }, { savedAt: "2026-08-13T00:00:00.000Z", savedBy: "user-one" });

    expect(next.revisions).toHaveLength(1);
    expect(JSON.stringify(next)).not.toContain("properties");
    expect(parseVertexGraphDocumentEnvelope(next)?.kind).toBe(VERTEX_GRAPH_CONTENT_KIND);
  });

  it("fails closed for invalid relationship targets", () => {
    const parsed = parseVertexGraphDocumentEnvelope({
      ...createVertexGraphDocument("graph-one"),
      graph: {
        ...createVertexGraphDocument("graph-one").graph,
        relationships: [{
          id: "bad",
          sourceLayerId: "missing",
          targetLayerId: "also-missing",
          linkTypeId: "related-to"
        }]
      }
    });
    expect(parsed?.graph.relationships).toEqual([]);
  });

  it("persists bounded multi-step traversals, time comparisons, and scenario overrides", () => {
    const document = createVertexGraphDocument("graph-two");
    const parsed = parseVertexGraphDocumentEnvelope({
      ...document,
      graph: {
        ...document.graph,
        layers: [{ id: "ports", name: "Ports", objectTypeId: "Port", savedObjectSetId: "set-ports", display: "node", colorMode: "object-type", color: "#2d72d2", badgePropertyIds: [] }],
        traversals: [{
          id: "path-one",
          name: "Port to owner",
          sourceLayerId: "ports",
          steps: [
            { id: "step-one", linkTypeId: "has-vessel", direction: "outgoing", sourceObjectTypeId: "Port", targetObjectTypeId: "Vessel" },
            { id: "step-two", linkTypeId: "owned-by", direction: "outgoing", sourceObjectTypeId: "Vessel", targetObjectTypeId: "Owner" }
          ]
        }],
        timeSelection: {
          enabled: true,
          from: "2026-08-12T00:00:00Z",
          to: "2026-08-13T00:00:00Z",
          cursor: "2026-08-12T12:00:00Z",
          playbackSpeed: 5,
          comparisons: [{ id: "window-two", label: "Earlier", from: "2026-08-11T00:00:00Z", to: "2026-08-12T00:00:00Z" }]
        },
        scenario: {
          scenarioId: "port-delay",
          comparisonRunIds: ["run-a", "run-b"],
          parameters: { berthCapacity: 12, applyWeatherDelay: true },
          metricKeys: ["throughput"],
          actionSteps: [{
            id: "action-one",
            actionTypeId: "port.rebalance",
            label: "Rebalance berths",
            targetLayerId: "ports",
            parameters: { capacity: 12 },
            dependsOnStepIds: []
          }],
          objectives: [{ id: "throughput-objective", metricKey: "throughput", direction: "maximize", weight: 2 }],
          candidates: [{
            id: "candidate-a",
            label: "Higher capacity",
            runId: "run-a",
            createdAt: "2026-08-13T00:00:00Z",
            parameters: { berthCapacity: 12 },
            actionStepIds: ["action-one"]
          }]
        }
      }
    });
    expect(parsed?.graph.traversals[0]?.steps).toHaveLength(2);
    expect(parsed?.graph.timeSelection.comparisons).toHaveLength(1);
    expect(parsed?.graph.scenario?.parameters.berthCapacity).toBe(12);
    expect(parsed?.graph.scenario?.actionSteps[0]?.targetLayerId).toBe("ports");
    expect(parsed?.graph.scenario?.objectives[0]?.weight).toBe(2);
    expect(parsed?.graph.scenario?.candidates[0]?.runId).toBe("run-a");
  });

  it("accepts bounded JSON Action parameters and rejects unsafe depth or non-finite values", () => {
    expect(vertexGraphScenarioParameterValue({
      object: { objectTypeId: "Port", objectId: "port-1" },
      route: [{ latitude: 1.2, longitude: 103.8 }],
      approved: true
    })).toEqual({
      object: { objectTypeId: "Port", objectId: "port-1" },
      route: [{ latitude: 1.2, longitude: 103.8 }],
      approved: true
    });
    expect(vertexGraphScenarioParameterValue(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(vertexGraphScenarioParameterValue({ a: { b: { c: { d: { e: { f: { g: "too deep" } } } } } } })).toBeUndefined();
  });
});
