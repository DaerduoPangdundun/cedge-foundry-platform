import {
  normalizeSimulationScenarioSet,
  simulationScenarioSetDigest,
  type SimulationScenarioSet
} from "../../scenario-set/simulation_scenario_set.js";
import {
  solveDeterministicCapacityQueue,
  type CapacityQueueClosure,
  type CapacityQueueNode,
  type CapacityQueueResult
} from "../../scenario-set/deterministic_capacity_queue.js";

export const MARITIME_PORT_CALL_RESILIENCE_PROFILE = "maritime.port_call_resilience/v1";

export interface MaritimePortCallScenarioSetResult {
  readonly dataClass: "computed_projection";
  readonly scenarioFamily: "berth_capacity_loss";
  readonly scenarioSetId: string;
  readonly scenarioSetDigest: string;
  readonly profileId: typeof MARITIME_PORT_CALL_RESILIENCE_PROFILE;
  readonly frozenAt: string;
  readonly subjectCount: number;
  readonly berthCount: number;
  readonly disruptionCount: number;
  readonly queue: CapacityQueueResult;
  readonly metrics: {
    readonly affectedPortCalls: number;
    readonly expectedWaitMinutes: number;
    readonly p90WaitMinutes: number;
    readonly maximumWaitMinutes: number;
    readonly queueAreaMinutes: number;
    readonly recoveryTimeMinutes: number;
    readonly planStabilityScore: number;
  };
  readonly recoveryProjection: readonly {
    readonly stage: "detect" | "assess" | "contain" | "adapt" | "recover";
    readonly projectedAtMinute: number;
    readonly basis: string;
  }[];
  readonly truthBoundary: {
    readonly baseline: "versioned_object_snapshot";
    readonly disruption: "scenario_assumption";
    readonly output: "computed_projection";
    readonly governance: "offline_or_shadow_no_external_write";
  };
}

export function solveMaritimePortCallScenarioSet(value: unknown): MaritimePortCallScenarioSetResult {
  const scenarioSet = normalizeSimulationScenarioSet(value);
  if (scenarioSet.profileId !== MARITIME_PORT_CALL_RESILIENCE_PROFILE) {
    throw new Error(`Maritime ScenarioSet profile must be ${MARITIME_PORT_CALL_RESILIENCE_PROFILE}`);
  }
  const portCalls = scenarioSet.subjects.filter((subject) => subject.objectTypeId === "PortCall");
  if (portCalls.length < 2) throw new Error("Maritime ScenarioSet requires at least two PortCall subjects");
  if (portCalls.length !== scenarioSet.subjects.length) {
    throw new Error("Maritime ScenarioSet v1 accepts PortCall subjects only; related objects must remain frozen evidence");
  }
  const berthResources = scenarioSet.resources.filter((resource) => resource.resourceKind === "berth");
  if (!berthResources.length) throw new Error("Maritime ScenarioSet requires at least one berth resource");
  if (berthResources.length !== scenarioSet.resources.length) {
    throw new Error("Maritime ScenarioSet v1 accepts berth resources only");
  }
  const disruptions = scenarioSet.perturbations.filter((item) => item.kind === "resource_capacity_loss");
  if (!disruptions.length) throw new Error("Maritime ScenarioSet requires a resource_capacity_loss perturbation");
  const portCallIds = new Set(portCalls.map((subject) => subject.subjectId));
  const predecessorIds = new Map(portCalls.map((subject) => [subject.subjectId, [] as string[]]));
  for (const relationship of scenarioSet.relationships) {
    if (relationship.relationshipTypeId !== "queue_precedes") continue;
    if (!portCallIds.has(relationship.fromSubjectId) || !portCallIds.has(relationship.toSubjectId)) {
      throw new Error(`${relationship.relationshipId} queue relation must connect PortCall subjects`);
    }
    predecessorIds.get(relationship.toSubjectId)!.push(relationship.fromSubjectId);
  }

  const nodes: CapacityQueueNode[] = portCalls.map((subject) => ({
    nodeId: subject.subjectId,
    resourceId: textAttribute(subject.attributes, "berthId", subject.subjectId),
    plannedStartMinute: integerAttribute(subject.attributes, "plannedArrivalMinute", subject.subjectId, 0),
    durationMinutes: integerAttribute(subject.attributes, "serviceDurationMinutes", subject.subjectId, 1),
    priority: integerAttribute(subject.attributes, "priority", subject.subjectId, Number.MIN_SAFE_INTEGER),
    predecessorNodeIds: [...(predecessorIds.get(subject.subjectId) ?? [])].sort()
  }));
  const closuresByResource = new Map<string, CapacityQueueClosure[]>();
  for (const disruption of disruptions) {
    for (const resourceId of disruption.affectedResourceIds) {
      const closures = closuresByResource.get(resourceId) ?? [];
      closures.push({
        closureId: disruption.perturbationId,
        resourceId,
        startMinute: disruption.startsAtMinute,
        endMinute: disruption.startsAtMinute + disruption.durationMinutes
      });
      closuresByResource.set(resourceId, closures);
    }
  }
  const queue = solveDeterministicCapacityQueue({
    horizonMinutes: scenarioSet.horizonMinutes,
    nodes,
    resources: berthResources.map((resource) => ({
      resourceId: resource.resourceId,
      capacity: resource.capacity,
      closures: closuresByResource.get(resource.resourceId) ?? []
    }))
  });
  const firstDisruptionMinute = Math.min(...disruptions.map((item) => item.startsAtMinute));
  const lastDisruptionEnd = Math.max(...disruptions.map((item) => item.startsAtMinute + item.durationMinutes));
  const latestCompletion = Math.max(...queue.nodes.map((node) => node.actualEndMinute));
  const meanWait = queue.nodes.length ? queue.totalDelayMinutes / queue.nodes.length : 0;

  return {
    dataClass: "computed_projection",
    scenarioFamily: "berth_capacity_loss",
    scenarioSetId: scenarioSet.scenarioSetId,
    scenarioSetDigest: simulationScenarioSetDigest(scenarioSet),
    profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE,
    frozenAt: scenarioSet.frozenAt,
    subjectCount: portCalls.length,
    berthCount: berthResources.length,
    disruptionCount: disruptions.length,
    queue,
    metrics: {
      affectedPortCalls: queue.affectedNodeCount,
      expectedWaitMinutes: round(meanWait),
      p90WaitMinutes: queue.p90DelayMinutes,
      maximumWaitMinutes: queue.maximumDelayMinutes,
      queueAreaMinutes: queue.queueAreaMinutes,
      recoveryTimeMinutes: queue.recoveryTimeMinutes,
      planStabilityScore: round(1 - queue.affectedNodeCount / portCalls.length)
    },
    recoveryProjection: [
      { stage: "detect", projectedAtMinute: firstDisruptionMinute, basis: "scenario disruption begins" },
      { stage: "assess", projectedAtMinute: Math.min(firstDisruptionMinute + 15, scenarioSet.horizonMinutes), basis: "bounded assessment budget" },
      { stage: "contain", projectedAtMinute: lastDisruptionEnd, basis: "declared berth capacity loss ends" },
      { stage: "adapt", projectedAtMinute: Math.max(lastDisruptionEnd, queue.nodes[0]?.actualStartMinute ?? lastDisruptionEnd), basis: "first feasible propagated schedule" },
      { stage: "recover", projectedAtMinute: latestCompletion, basis: "last affected PortCall completes in projection" }
    ],
    truthBoundary: {
      baseline: "versioned_object_snapshot",
      disruption: "scenario_assumption",
      output: "computed_projection",
      governance: "offline_or_shadow_no_external_write"
    }
  };
}

function textAttribute(attributes: Readonly<Record<string, unknown>>, key: string, subjectId: string): string {
  const value = attributes[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`${subjectId}.${key} must be a non-empty string`);
  return value.trim();
}

function integerAttribute(
  attributes: Readonly<Record<string, unknown>>,
  key: string,
  subjectId: string,
  minimum: number
): number {
  const value = attributes[key];
  if (!Number.isSafeInteger(value) || (value as number) < minimum) throw new Error(`${subjectId}.${key} must be an integer >= ${minimum}`);
  return value as number;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
