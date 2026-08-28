import type { TownDecisionSignal, TownSimulationSource, TownSimulationSourceMode } from "./townSimulationTypes";

export type TownLayerId = "ontology" | "real" | "simulation";
export type TownLayerState = "active" | "blocked" | "detached" | "waiting";
export type TownLayerTone = "blocked" | "ready" | "standby" | "waiting";

export interface TownLayerStatus {
  readonly contract: string;
  readonly detail: string;
  readonly id: TownLayerId;
  readonly label: string;
  readonly state: TownLayerState;
  readonly tone: TownLayerTone;
}

export interface TownLayerTopologySummary {
  readonly detail: string;
  readonly label: string;
  readonly layers: readonly TownLayerStatus[];
  readonly nextAction: TownLayerTopologyNextAction;
  readonly openEdges: number;
  readonly tone: TownLayerTone;
}

export interface TownLayerTopologyNextAction {
  readonly detail: string;
  readonly label: string;
  readonly layerId?: TownLayerId;
  readonly tone: TownLayerTone;
}

export interface TownLayerTopologyInput {
  readonly auditQueueOpenItems?: number;
  readonly branchCount: number;
  readonly connection: {
    readonly detail?: string;
    readonly label: string;
    readonly mode: TownSimulationSourceMode;
    readonly runId?: string;
  };
  readonly isAdvancing: boolean;
  readonly isBootstrapping: boolean;
  readonly recommendationCount: number;
  readonly source: Pick<TownSimulationSource, "detail" | "loadedAt" | "mode" | "runId">;
}

export function buildTownLayerTopology(input: TownLayerTopologyInput): TownLayerTopologySummary {
  const layers = [
    ontologyLayerStatus(input),
    simulationLayerStatus(input),
    realLayerStatus(input)
  ];
  const blocked = layers.filter((layer) => layer.state === "blocked").length;
  const waiting = layers.filter((layer) => layer.state === "waiting").length;
  const detached = layers.filter((layer) => layer.state === "detached").length;
  const openEdges = layers.filter((layer) => layer.state === "active").length;

  return {
    detail: topologyDetail({ blocked, detached, openEdges, waiting }, input),
    label: blocked > 0
      ? "Layer contract blocked"
      : waiting > 0
        ? "Layer contract waiting"
        : detached > 0
          ? "Layer contract partial"
          : "Layer contract live",
    layers,
    nextAction: topologyNextAction(layers),
    openEdges,
    tone: blocked > 0 ? "blocked" : waiting > 0 ? "waiting" : detached > 0 ? "standby" : "ready"
  };
}

export function townLayerTopologySignal(
  topology: Pick<TownLayerTopologySummary, "label" | "openEdges" | "tone">
): TownDecisionSignal {
  return {
    label: "Layer contract",
    tone: topology.tone === "ready" ? "good" : topology.tone === "blocked" ? "warn" : "neutral",
    value: `${topology.openEdges}/3 ${topology.label.replace("Layer contract ", "")}`
  };
}

function ontologyLayerStatus(input: TownLayerTopologyInput): TownLayerStatus {
  if (input.connection.mode === "error" || input.source.mode === "error") {
    return {
      contract: "ontology snapshot adapter",
      detail: input.connection.detail ?? input.source.detail ?? "Ontology-backed snapshot input is unavailable.",
      id: "ontology",
      label: "Ontology",
      state: "blocked",
      tone: "blocked"
    };
  }
  if (!runId(input)) {
    return {
      contract: "draft scenario contract",
      detail: "Town sandbox is still using local draft facts before a run ledger exists.",
      id: "ontology",
      label: "Ontology",
      state: "detached",
      tone: "standby"
    };
  }
  if (input.connection.mode !== "api") {
    return {
      contract: "ontology snapshot adapter",
      detail: input.connection.detail ?? "Waiting for ledger-backed ontology facts.",
      id: "ontology",
      label: "Ontology",
      state: "waiting",
      tone: "waiting"
    };
  }
  return {
    contract: "ontology snapshot adapter",
    detail: input.source.detail ?? input.connection.detail ?? "Ledger facts are projected through the town snapshot adapter.",
    id: "ontology",
    label: "Ontology",
    state: "active",
    tone: "ready"
  };
}

function simulationLayerStatus(input: TownLayerTopologyInput): TownLayerStatus {
  if (input.isBootstrapping) {
    return {
      contract: "simulation ledger",
      detail: "Creating the run ledger before the town kernel can advance.",
      id: "simulation",
      label: "Simulation",
      state: "waiting",
      tone: "waiting"
    };
  }
  if (input.isAdvancing) {
    return {
      contract: "tick runner",
      detail: "Tick runner is advancing and will publish a refreshed ledger snapshot.",
      id: "simulation",
      label: "Simulation",
      state: "active",
      tone: "ready"
    };
  }
  if (!runId(input)) {
    return {
      contract: "local draft kernel",
      detail: "Only the client draft kernel is active; create a run to persist ticks.",
      id: "simulation",
      label: "Simulation",
      state: "detached",
      tone: "standby"
    };
  }
  if (input.auditQueueOpenItems && input.auditQueueOpenItems > 0) {
    return {
      contract: "audit-gated tick runner",
      detail: `${input.auditQueueOpenItems} audit item${input.auditQueueOpenItems === 1 ? "" : "s"} must be drained before automated execution resumes.`,
      id: "simulation",
      label: "Simulation",
      state: "waiting",
      tone: "waiting"
    };
  }
  return {
    contract: "simulation ledger",
    detail: `${input.branchCount} branch${input.branchCount === 1 ? "" : "es"} recorded, ${input.recommendationCount} recommendation${input.recommendationCount === 1 ? "" : "s"} available.`,
    id: "simulation",
    label: "Simulation",
    state: "active",
    tone: "ready"
  };
}

function realLayerStatus(input: TownLayerTopologyInput): TownLayerStatus {
  if (input.connection.mode === "error" || input.source.mode === "error") {
    return {
      contract: "real-layer boundary",
      detail: "Real-layer reads remain isolated while the simulation uses fallback state.",
      id: "real",
      label: "Real layer",
      state: "blocked",
      tone: "blocked"
    };
  }
  if (input.source.mode !== "api") {
    return {
      contract: "real-layer boundary",
      detail: "Real-world services are not coupled to the local draft sandbox.",
      id: "real",
      label: "Real layer",
      state: "detached",
      tone: "standby"
    };
  }
  return {
    contract: "materialized snapshot boundary",
    detail: input.source.loadedAt
      ? `Latest ledger snapshot loaded at ${input.source.loadedAt}.`
      : "Simulation reads a materialized ledger boundary, not direct real-world services.",
    id: "real",
    label: "Real layer",
    state: "active",
    tone: "ready"
  };
}

function topologyDetail(
  counts: { readonly blocked: number; readonly detached: number; readonly openEdges: number; readonly waiting: number },
  input: TownLayerTopologyInput
): string {
  if (counts.blocked > 0) return `${counts.blocked} layer edge blocked; keep fallback isolated.`;
  if (counts.waiting > 0) return `${counts.waiting} layer edge waiting; do not couple directly into real services.`;
  if (counts.detached > 0) return `${counts.openEdges} active / ${counts.detached} detached; draft path is still cleanly separated.`;
  return `All ${counts.openEdges} layer edges are live through contracts for run ${runId(input) ?? "draft"}.`;
}

function topologyNextAction(layers: readonly TownLayerStatus[]): TownLayerTopologyNextAction {
  const target = layers.find((layer) => layer.state === "blocked") ??
    layers.find((layer) => layer.state === "waiting") ??
    layers.find((layer) => layer.state === "detached");
  if (!target) {
    return {
      detail: "No layer intervention is needed before automated simulation.",
      label: "Ready for automation",
      tone: "ready"
    };
  }
  if (target.state === "blocked") {
    return {
      detail: target.detail,
      label: `Review ${target.label}`,
      layerId: target.id,
      tone: "blocked"
    };
  }
  if (target.state === "waiting") {
    return {
      detail: target.detail,
      label: `Wait for ${target.label}`,
      layerId: target.id,
      tone: "waiting"
    };
  }
  return {
    detail: target.detail,
    label: `Keep ${target.label} detached`,
    layerId: target.id,
    tone: "standby"
  };
}

function runId(input: TownLayerTopologyInput): string | undefined {
  return input.connection.runId ?? input.source.runId;
}
