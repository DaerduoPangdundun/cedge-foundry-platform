import {
  analyzeSimulationResourceNetworkRouteUtilization,
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRouteUtilization
} from "./simulationResourceNetworkRegion";

export type SimulationResourceNetworkRegionalPolicyStatus = "passed" | "failed";
export type SimulationResourceNetworkRegionalPolicySeverity = "warning" | "critical";

export interface SimulationResourceNetworkRegionalPolicy {
  maxRouteUtilizationRate?: number;
  maxUnmetDemandByRegion?: Record<string, number>;
  minFulfillmentRateByRegion?: Record<string, number>;
}

export interface SimulationResourceNetworkRegionalPolicyViolation {
  actual: number;
  id: string;
  limit: number;
  message: string;
  severity: SimulationResourceNetworkRegionalPolicySeverity;
  targetId: string;
  type: "region_fulfillment" | "region_unmet_demand" | "route_utilization";
}

export interface SimulationResourceNetworkRegionalPolicyEvaluation {
  routeUtilization: SimulationResourceNetworkRouteUtilization[];
  status: SimulationResourceNetworkRegionalPolicyStatus;
  violationCount: number;
  violations: SimulationResourceNetworkRegionalPolicyViolation[];
}

export interface SimulationResourceNetworkRegionalPolicySummary {
  criticalCount: number;
  firstViolationId?: string;
  governanceScore: number;
  status: SimulationResourceNetworkRegionalPolicyStatus;
  violationCount: number;
  warningCount: number;
}

export function evaluateSimulationResourceNetworkRegionalPolicy(
  run: SimulationResourceNetworkRegionalRun,
  policy: SimulationResourceNetworkRegionalPolicy
): SimulationResourceNetworkRegionalPolicyEvaluation {
  const routeUtilization = analyzeSimulationResourceNetworkRouteUtilization(run.regionalScenario, run.networkRun);
  const violations = [
    ...regionFulfillmentViolations(run, policy),
    ...regionUnmetDemandViolations(run, policy),
    ...routeUtilizationViolations(routeUtilization, policy)
  ].sort((left, right) =>
    severityRank(right.severity) - severityRank(left.severity)
    || left.id.localeCompare(right.id)
  );
  return {
    routeUtilization,
    status: violations.length > 0 ? "failed" : "passed",
    violationCount: violations.length,
    violations
  };
}

export function summarizeSimulationResourceNetworkRegionalPolicyEvaluation(
  evaluation: SimulationResourceNetworkRegionalPolicyEvaluation
): SimulationResourceNetworkRegionalPolicySummary {
  return {
    criticalCount: evaluation.violations.filter((violation) => violation.severity === "critical").length,
    firstViolationId: evaluation.violations[0]?.id,
    governanceScore: scoreSimulationResourceNetworkRegionalPolicyEvaluation(evaluation),
    status: evaluation.status,
    violationCount: evaluation.violationCount,
    warningCount: evaluation.violations.filter((violation) => violation.severity === "warning").length
  };
}

export function scoreSimulationResourceNetworkRegionalPolicyEvaluation(
  evaluation: SimulationResourceNetworkRegionalPolicyEvaluation
): number {
  return Math.max(0, 100 - evaluation.violations.reduce((penalty, violation) =>
    penalty + (violation.severity === "critical" ? 25 : 10), 0
  ));
}

function regionFulfillmentViolations(
  run: SimulationResourceNetworkRegionalRun,
  policy: SimulationResourceNetworkRegionalPolicy
): SimulationResourceNetworkRegionalPolicyViolation[] {
  return Object.entries(policy.minFulfillmentRateByRegion ?? {}).flatMap(([regionId, limit]) => {
    const region = run.summary.regions.find((item) => item.id === regionId);
    if (!region || region.averageFulfillmentRate >= limit) return [];
    return [{
      actual: region.averageFulfillmentRate,
      id: `region_fulfillment:${regionId}`,
      limit,
      message: `${regionId} fulfillment ${region.averageFulfillmentRate} below ${limit}`,
      severity: region.averageFulfillmentRate < limit * 0.8 ? "critical" as const : "warning" as const,
      targetId: regionId,
      type: "region_fulfillment" as const
    }];
  });
}

function regionUnmetDemandViolations(
  run: SimulationResourceNetworkRegionalRun,
  policy: SimulationResourceNetworkRegionalPolicy
): SimulationResourceNetworkRegionalPolicyViolation[] {
  return Object.entries(policy.maxUnmetDemandByRegion ?? {}).flatMap(([regionId, limit]) => {
    const region = run.summary.regions.find((item) => item.id === regionId);
    if (!region || region.unmetDemand <= limit) return [];
    return [{
      actual: region.unmetDemand,
      id: `region_unmet_demand:${regionId}`,
      limit,
      message: `${regionId} unmet demand ${region.unmetDemand} above ${limit}`,
      severity: region.unmetDemand > limit * 2 ? "critical" as const : "warning" as const,
      targetId: regionId,
      type: "region_unmet_demand" as const
    }];
  });
}

function routeUtilizationViolations(
  routeUtilization: SimulationResourceNetworkRouteUtilization[],
  policy: SimulationResourceNetworkRegionalPolicy
): SimulationResourceNetworkRegionalPolicyViolation[] {
  if (policy.maxRouteUtilizationRate === undefined) return [];
  return routeUtilization.flatMap((route) => {
    if (route.utilizationRate <= policy.maxRouteUtilizationRate!) return [];
    return [{
      actual: route.utilizationRate,
      id: `route_utilization:${route.id}`,
      limit: policy.maxRouteUtilizationRate!,
      message: `${route.id} utilization ${route.utilizationRate} above ${policy.maxRouteUtilizationRate}`,
      severity: route.utilizationRate >= 1 ? "critical" as const : "warning" as const,
      targetId: route.id,
      type: "route_utilization" as const
    }];
  });
}

function severityRank(severity: SimulationResourceNetworkRegionalPolicySeverity): number {
  return severity === "critical" ? 2 : 1;
}
