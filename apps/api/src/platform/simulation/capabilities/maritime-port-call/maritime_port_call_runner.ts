import type {
  SimulationEventInput,
  SimulationMetricInput,
  SimulationObjectStatePatch
} from "#shared/simulation";
import { SIMULATION_DECISION_OPTION_RECOMMENDATION_EVENT_TYPE } from "#shared/simulation";
import type { SimulationTickRunner } from "../../runtime/simulation_adapters.js";
import {
  maritimePortCallScenarioFromParameters,
  type MaritimePortCallDecisionScenario
} from "./maritime_port_call_input.js";
import {
  solveMaritimePortCallDecision,
  type MaritimeDecisionOptionResult
} from "./maritime_port_call_solver.js";
import {
  MARITIME_PORT_CALL_PROFILE_MANIFEST,
  MARITIME_PORT_CALL_RECOMMENDATION_ACTION_TYPE_ID
} from "./maritime_port_call_profile_manifest.js";

const MARITIME_PORT_CALL_RULE_PACK_ID = MARITIME_PORT_CALL_PROFILE_MANIFEST.rulePack.id;
const MARITIME_PORT_CALL_RULE_PACK_VERSION = MARITIME_PORT_CALL_PROFILE_MANIFEST.rulePack.version;
const MARITIME_PORT_CALL_PREDICTION_MODEL_ID = MARITIME_PORT_CALL_PROFILE_MANIFEST.predictionModel!.id;
const MARITIME_PORT_CALL_PREDICTION_MODEL_VERSION = MARITIME_PORT_CALL_PROFILE_MANIFEST.predictionModel!.version;
const MARITIME_PORT_CALL_SOLVER_ID = MARITIME_PORT_CALL_PROFILE_MANIFEST.solver!.id;
const MARITIME_PORT_CALL_SOLVER_VERSION = MARITIME_PORT_CALL_PROFILE_MANIFEST.solver!.version;

export function createMaritimePortCallTickRunner(): SimulationTickRunner {
  return {
    mode: "inline",
    async advance(input) {
      const scenario = maritimePortCallScenarioFromParameters(input.run.parameters);
      if (!scenario) {
        return {
          events: [],
          metrics: [],
          statePatches: [],
          diagnostics: [{
            code: "maritime.port_call.input_missing",
            message: "maritime port call scenario input is unavailable",
            source: "rule_pack"
          }]
        };
      }
      const options = solveMaritimePortCallDecision(scenario);
      const feasibleCount = options.filter((option) => option.feasible).length;
      const paretoCount = options.filter((option) => option.pareto).length;
      return {
        diagnostics: [{
          code: "maritime.port_call.pareto.inline_baseline",
          message: `evaluated ${options.length} maritime options; ${feasibleCount} feasible; ${paretoCount} on Pareto frontier`,
          rulePackId: MARITIME_PORT_CALL_RULE_PACK_ID,
          rulePackVersion: MARITIME_PORT_CALL_RULE_PACK_VERSION,
          source: "rule_pack"
        }],
        events: buildEvents(input.run.runId, scenario, options),
        metrics: options.flatMap(optionMetrics),
        statePatches: buildStatePatches(input.run.runId, scenario, options)
      };
    }
  };
}

function buildEvents(
  runId: string,
  scenario: MaritimePortCallDecisionScenario,
  options: readonly MaritimeDecisionOptionResult[]
): SimulationEventInput[] {
  const portCallId = scenario.baseline.portCallId;
  const observations = observationEvidenceSummary(scenario);
  const events: SimulationEventInput[] = [{
    eventType: "maritime.port_call.decision_case_evaluated",
    subjectObjectTypeId: "PortCall",
    subjectObjectId: portCallId,
    ruleId: MARITIME_PORT_CALL_RULE_PACK_ID,
    payload: {
      runId,
      candidateCount: options.length,
      feasibleCount: options.filter((option) => option.feasible).length,
      paretoCount: options.filter((option) => option.pareto).length,
      predictionModelId: MARITIME_PORT_CALL_PREDICTION_MODEL_ID,
      predictionModelVersion: MARITIME_PORT_CALL_PREDICTION_MODEL_VERSION,
      solverId: MARITIME_PORT_CALL_SOLVER_ID,
      solverVersion: MARITIME_PORT_CALL_SOLVER_VERSION,
      observationEvidenceDigest: scenario.governance.observationEvidenceDigest,
      observedContext: observations,
      dataClass: "synthetic_scenario"
    }
  }];
  for (const option of options) {
    if (!option.feasible) {
      events.push({
        eventType: "maritime.port_call.option_infeasible",
        subjectObjectTypeId: "DecisionOption",
        subjectObjectId: optionStateId(runId, option.optionId),
        ruleId: MARITIME_PORT_CALL_RULE_PACK_ID,
        payload: {
          optionId: option.optionId,
          strategy: option.strategy,
          infeasibleReasons: option.infeasibleReasons,
          dataClass: "synthetic_scenario"
        }
      });
    }
    if (option.feasible && option.pareto) {
      events.push({
        eventType: SIMULATION_DECISION_OPTION_RECOMMENDATION_EVENT_TYPE,
        subjectObjectTypeId: "DecisionOption",
        subjectObjectId: optionStateId(runId, option.optionId),
        ruleId: MARITIME_PORT_CALL_RULE_PACK_ID,
        payload: {
          actionTypeId: MARITIME_PORT_CALL_RECOMMENDATION_ACTION_TYPE_ID,
          optionId: option.optionId,
          strategy: option.strategy,
          title: option.label,
          targetObjectIds: [portCallId],
          parameters: {
            portCall: portCallId,
            decisionOptionId: optionStateId(runId, option.optionId),
            simulationRunId: runId,
            strategy: option.strategy,
            rationale: `${option.label} is non-dominated across the governed maritime decision metrics.`
          },
          rationale: `${option.label} is non-dominated across the governed maritime decision metrics.`,
          confidence: option.metrics.dataConfidenceScore,
          metrics: option.metrics,
          dataClass: "synthetic_scenario"
        }
      });
    }
  }
  return events;
}

function optionMetrics(option: MaritimeDecisionOptionResult): SimulationMetricInput[] {
  const dimensions = {
    feasible: option.feasible,
    optionId: option.optionId,
    pareto: option.pareto,
    strategy: option.strategy
  };
  return [
    metric(option, "predicted_wait_minutes", option.metrics.predictedWaitMinutes, "minutes", dimensions),
    metric(option, "predicted_wait_minutes_p90", option.metrics.predictedWaitMinutesP90, "minutes", dimensions),
    metric(option, "total_delay_minutes", option.metrics.totalDelayMinutes, "minutes", dimensions),
    metric(option, "estimated_delay_cost_sgd", option.metrics.estimatedDelayCostSgd, "SGD", dimensions),
    metric(option, "estimated_fuel_tonnes", option.metrics.estimatedFuelTonnes, "tonnes", dimensions),
    metric(option, "estimated_co2e_tonnes", option.metrics.estimatedCo2eTonnes, "tonnes_co2e", dimensions),
    metric(option, "resource_conflict_count", option.metrics.resourceConflictCount, "count", dimensions),
    metric(option, "downstream_calls_impacted", option.metrics.downstreamCallsImpacted, "count", dimensions),
    metric(option, "safety_margin_score", option.metrics.safetyMarginScore, "score", dimensions),
    metric(option, "data_confidence_score", option.metrics.dataConfidenceScore, "score", dimensions)
  ];
}

function metric(
  option: MaritimeDecisionOptionResult,
  key: string,
  value: number,
  unit: string,
  dimensions: Record<string, string | number | boolean>
): SimulationMetricInput {
  return {
    metricKey: `maritime.port_call.option.${key}`,
    metricValue: value,
    scopeType: "object",
    scopeId: option.optionId,
    unit,
    dimensions
  };
}

function buildStatePatches(
  runId: string,
  scenario: MaritimePortCallDecisionScenario,
  options: readonly MaritimeDecisionOptionResult[]
): SimulationObjectStatePatch[] {
  const portCallId = scenario.baseline.portCallId;
  return [{
    objectId: `decision-case:${runId}`,
    objectTypeId: "DecisionCase",
    state: {
      runId,
      portCallId,
      status: options.some((option) => option.feasible) ? "options_ready" : "blocked",
      candidateOptionIds: options.map((option) => optionStateId(runId, option.optionId)),
      observationEvidenceDigest: scenario.governance.observationEvidenceDigest,
      observedContext: observationEvidenceSummary(scenario),
      dataClass: "synthetic_scenario"
    },
    derivedMetrics: {
      candidateCount: options.length,
      feasibleCount: options.filter((option) => option.feasible).length,
      paretoCount: options.filter((option) => option.pareto).length
    }
  }, ...options.map((option): SimulationObjectStatePatch => ({
    objectId: optionStateId(runId, option.optionId),
    objectTypeId: "DecisionOption",
    state: {
      runId,
      portCallId,
      optionId: option.optionId,
      label: option.label,
      strategy: option.strategy,
      berthId: option.berthId,
      entryMinute: option.entryMinute,
      feasible: option.feasible,
      pareto: option.pareto,
      infeasibleReasons: option.infeasibleReasons,
      assumptions: option.assumptions,
      metrics: option.metrics,
      dataClass: "synthetic_scenario"
    },
    derivedMetrics: {
      predictedWaitMinutes: option.metrics.predictedWaitMinutes,
      estimatedDelayCostSgd: option.metrics.estimatedDelayCostSgd,
      estimatedFuelTonnes: option.metrics.estimatedFuelTonnes,
      estimatedCo2eTonnes: option.metrics.estimatedCo2eTonnes,
      safetyMarginScore: option.metrics.safetyMarginScore,
      dataConfidenceScore: option.metrics.dataConfidenceScore
    }
  }))];
}

function optionStateId(runId: string, optionId: string): string {
  return `decision-option:${runId}:${optionId}`;
}

function observationEvidenceSummary(scenario: MaritimePortCallDecisionScenario) {
  const evidence = scenario.observedContext ?? [];
  return {
    total: evidence.length,
    fresh: evidence.filter((entry) => entry.freshness === "fresh").length,
    stale: evidence.filter((entry) => entry.freshness === "stale").length,
    future: evidence.filter((entry) => entry.freshness === "future").length,
    bindingIds: evidence.map((entry) => entry.bindingId)
  };
}
