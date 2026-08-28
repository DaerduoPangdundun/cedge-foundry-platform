import type { SimulationCapabilitiesResponse } from "#shared/simulation";

export function readySimulationCapabilities(overrides: {
  replayEvidenceStatus?: SimulationCapabilitiesResponse["surfaces"]["replayEvidence"]["status"];
  runtimeStatus?: SimulationCapabilitiesResponse["readiness"]["runtime"]["status"];
  storeStatus?: SimulationCapabilitiesResponse["readiness"]["store"]["status"];
  workersStatus?: SimulationCapabilitiesResponse["surfaces"]["workers"]["status"];
} = {}): SimulationCapabilitiesResponse {
  return {
    adapters: {
      metricStore: "memory",
      persistence: "memory",
      proposalBridge: "none",
      ruleEngine: "none",
      snapshotMaterializer: "none",
      spatial: "semantic"
    },
    capabilityId: "core.simulation",
    generatedAt: "2026-06-26T00:00:00.000Z",
    isolation: {
      externalWrites: "proposal_only",
      mode: "detached",
      snapshotPolicy: "manual"
    },
    kind: "simulation_capabilities",
    limits: {
      defaultListLimit: 50,
      maxEventsPerRun: 1000,
      maxEventsPerTick: 100,
      maxListLimit: 200,
      maxMetricsPerRun: 1000,
      maxMetricsPerTick: 100,
      maxObjectStatesPerRun: 1000,
      maxRunnerDiagnosticMessageLength: 1000,
      maxRunnerDiagnosticsPerTick: 50,
      maxRunsPerScenario: 50,
      maxStatePatchesPerTick: 100
    },
    ok: true,
    readiness: {
      migrations: simulationReadinessSignal("ready", "memory"),
      runtime: simulationReadinessSignal(overrides.runtimeStatus ?? "ready", "detached"),
      schema: simulationReadinessSignal("ready", "memory"),
      store: simulationReadinessSignal(overrides.storeStatus ?? "ready", "memory")
    },
    surfaces: {
      proposals: simulationReadinessSignal("ready", "read_only_evidence_bundle"),
      replayEvidence: simulationReadinessSignal(overrides.replayEvidenceStatus ?? "ready", "memory"),
      rollups: simulationReadinessSignal("ready", "memory"),
      spatial: simulationReadinessSignal("ready", "semantic"),
      workers: simulationReadinessSignal(overrides.workersStatus ?? "ready", "memory")
    },
    warnings: []
  };
}

export function simulationReadinessSignal(
  status: SimulationCapabilitiesResponse["readiness"]["runtime"]["status"],
  mode: string
): SimulationCapabilitiesResponse["readiness"]["runtime"] {
  return {
    details: `${mode} ${status}`,
    mode,
    status
  };
}
