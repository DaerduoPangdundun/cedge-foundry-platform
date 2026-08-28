import { describe, expect, it } from "vitest";

import { buildTownLayerTopology, townLayerTopologySignal, type TownLayerTopologyInput } from "./townLayerTopology";

describe("buildTownLayerTopology", () => {
  it("keeps the draft sandbox detached from ontology and real layers", () => {
    const topology = buildTownLayerTopology(input({
      connection: {
        label: "Draft",
        mode: "draft"
      },
      recommendationCount: 0,
      source: {
        mode: "draft"
      }
    }));

    expect(topology).toMatchObject({
      label: "Layer contract partial",
      openEdges: 0,
      tone: "standby"
    });
    expect(topology.layers.map((layer) => [layer.id, layer.state, layer.contract])).toEqual([
      ["ontology", "detached", "draft scenario contract"],
      ["simulation", "detached", "local draft kernel"],
      ["real", "detached", "real-layer boundary"]
    ]);
    expect(topology.nextAction).toEqual({
      detail: "Town sandbox is still using local draft facts before a run ledger exists.",
      label: "Keep Ontology detached",
      layerId: "ontology",
      tone: "standby"
    });
    expect(townLayerTopologySignal(topology)).toEqual({
      label: "Layer contract",
      tone: "neutral",
      value: "0/3 partial"
    });
  });

  it("reports live contract edges for an API-backed run", () => {
    const topology = buildTownLayerTopology(input());

    expect(topology).toMatchObject({
      label: "Layer contract live",
      openEdges: 3,
      tone: "ready"
    });
    expect(topology.layers.map((layer) => [layer.id, layer.state])).toEqual([
      ["ontology", "active"],
      ["simulation", "active"],
      ["real", "active"]
    ]);
    expect(topology.nextAction).toEqual({
      detail: "No layer intervention is needed before automated simulation.",
      label: "Ready for automation",
      tone: "ready"
    });
    expect(topology.layers.find((layer) => layer.id === "real")?.detail).toContain("2026-06-27T08:00:00.000Z");
    expect(townLayerTopologySignal(topology)).toEqual({
      label: "Layer contract",
      tone: "good",
      value: "3/3 live"
    });
  });

  it("holds the simulation edge while the audit drain queue is open", () => {
    const topology = buildTownLayerTopology(input({
      auditQueueOpenItems: 2
    }));

    expect(topology).toMatchObject({
      label: "Layer contract waiting",
      openEdges: 2,
      tone: "waiting"
    });
    expect(topology.layers.find((layer) => layer.id === "simulation")).toMatchObject({
      contract: "audit-gated tick runner",
      detail: "2 audit items must be drained before automated execution resumes.",
      state: "waiting",
      tone: "waiting"
    });
    expect(topology.nextAction).toEqual({
      detail: "2 audit items must be drained before automated execution resumes.",
      label: "Wait for Simulation",
      layerId: "simulation",
      tone: "waiting"
    });
    expect(townLayerTopologySignal(topology)).toEqual({
      label: "Layer contract",
      tone: "neutral",
      value: "2/3 waiting"
    });
  });

  it("isolates real-layer reads when the API is unavailable", () => {
    const topology = buildTownLayerTopology(input({
      connection: {
        detail: "ECONNREFUSED",
        label: "Fallback",
        mode: "error",
        runId: "run-town"
      },
      source: {
        detail: "ECONNREFUSED",
        mode: "error",
        runId: "run-town"
      }
    }));

    expect(topology).toMatchObject({
      label: "Layer contract blocked",
      tone: "blocked"
    });
    expect(topology.layers.map((layer) => [layer.id, layer.state])).toEqual([
      ["ontology", "blocked"],
      ["simulation", "active"],
      ["real", "blocked"]
    ]);
    expect(topology.nextAction).toEqual({
      detail: "ECONNREFUSED",
      label: "Review Ontology",
      layerId: "ontology",
      tone: "blocked"
    });
    expect(townLayerTopologySignal(topology)).toEqual({
      label: "Layer contract",
      tone: "warn",
      value: "1/3 blocked"
    });
  });
});

function input(overrides: Partial<TownLayerTopologyInput> = {}): TownLayerTopologyInput {
  return {
    branchCount: 3,
    connection: {
      detail: "5 states, 4 metrics",
      label: "Simulation API",
      mode: "api",
      runId: "run-town"
    },
    isAdvancing: false,
    isBootstrapping: false,
    recommendationCount: 2,
    source: {
      detail: "5 states, 4 metrics, 3 events",
      loadedAt: "2026-06-27T08:00:00.000Z",
      mode: "api",
      runId: "run-town"
    },
    ...overrides
  };
}
