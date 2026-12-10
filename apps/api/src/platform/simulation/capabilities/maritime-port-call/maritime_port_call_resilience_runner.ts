import type {
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectStatePatch
} from "#shared/simulation";
import type { SimulationTickRunner } from "../../runtime/simulation_adapters.js";
import {
  maritimePortCallResilienceScenarioSetFromParameters
} from "./maritime_port_call_resilience_input.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST } from "./maritime_port_call_resilience_profile_manifest.js";
import { solveMaritimePortCallScenarioSet, type MaritimePortCallScenarioSetResult } from "./maritime_port_call_scenario_set.js";

const METRIC_PREFIX = "maritime.port_call.resilience.";

export function createMaritimePortCallResilienceTickRunner(): SimulationTickRunner {
  return {
    mode: "inline",
    async advance(input) {
      const scenarioSet = maritimePortCallResilienceScenarioSetFromParameters(input.run.parameters);
      if (!scenarioSet) throw new Error("maritime resilience run has no frozen ScenarioSet");
      const projection = solveMaritimePortCallScenarioSet(scenarioSet);
      return {
        events: projectionEvents(input.run.runId, projection),
        metrics: projectionMetrics(projection),
        statePatches: projectionState(input.run.runId, projection),
        diagnostics: [{
          code: "maritime.port_call.resilience.projection_committed",
          message: `projected ${projection.subjectCount} PortCalls across ${projection.berthCount} berths; ${projection.metrics.affectedPortCalls} affected`,
          source: "rule_pack",
          rulePackId: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.rulePack.id,
          rulePackVersion: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.rulePack.version,
          inputHash: projection.scenarioSetDigest,
          outputHash: projectionDigestIdentity(projection)
        }]
      };
    }
  };
}

function projectionEvents(runId: string, projection: MaritimePortCallScenarioSetResult): SimulationEventInput[] {
  const summary = {
    runId,
    scenarioSetId: projection.scenarioSetId,
    scenarioSetDigest: projection.scenarioSetDigest,
    profileId: projection.profileId,
    subjectCount: projection.subjectCount,
    berthCount: projection.berthCount,
    disruptionCount: projection.disruptionCount,
    metrics: projection.metrics,
    truthBoundary: projection.truthBoundary,
    dataClass: projection.dataClass
  };
  return [{
    eventType: "maritime.port_call.resilience.projection_evaluated",
    ruleId: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.rulePack.id,
    payload: summary
  }, ...(projection.metrics.affectedPortCalls > 0 ? [{
    eventType: "maritime.port_call.resilience.capacity_loss_propagated",
    ruleId: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.rulePack.id,
    payload: summary
  }] : [])];
}

function projectionMetrics(projection: MaritimePortCallScenarioSetResult): SimulationMetricInput[] {
  const dimensions = {
    scenarioFamily: projection.scenarioFamily,
    scenarioSetId: projection.scenarioSetId,
    subjectCount: projection.subjectCount,
    berthCount: projection.berthCount
  };
  return [
    metric("affected_port_calls", projection.metrics.affectedPortCalls, "count", dimensions),
    metric("expected_wait_minutes", projection.metrics.expectedWaitMinutes, "minutes", dimensions),
    metric("p90_wait_minutes", projection.metrics.p90WaitMinutes, "minutes", dimensions),
    metric("maximum_wait_minutes", projection.metrics.maximumWaitMinutes, "minutes", dimensions),
    metric("queue_area_minutes", projection.metrics.queueAreaMinutes, "queue_minutes", dimensions),
    metric("recovery_time_minutes", projection.metrics.recoveryTimeMinutes, "minutes", dimensions),
    metric("plan_stability_score", projection.metrics.planStabilityScore, "score", dimensions)
  ];
}

function metric(
  key: string,
  value: number,
  unit: string,
  dimensions: Record<string, string | number | boolean>
): SimulationMetricInput {
  return { metricKey: `${METRIC_PREFIX}${key}`, metricValue: value, unit, scopeType: "run", dimensions };
}

function projectionState(runId: string, projection: MaritimePortCallScenarioSetResult): SimulationObjectStatePatch[] {
  return [{
    objectId: `maritime-resilience-projection:${runId}`,
    objectTypeId: "MaritimeResilienceProjection",
    state: {
      label: "Maritime resilience projection",
      ...projection,
      authority: "simulation_ledger",
      dataClass: "computed_projection"
    },
    derivedMetrics: { ...projection.metrics }
  }];
}

function projectionDigestIdentity(projection: MaritimePortCallScenarioSetResult): string {
  return projection.scenarioSetDigest;
}
