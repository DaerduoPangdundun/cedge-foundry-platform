import type {
  SimulationActionIntent,
  SimulationActionIntentInput,
  SimulationEvent,
  SimulationEventInput,
  SimulationLimits,
  SimulationMetric,
  SimulationMetricInput,
  SimulationObjectState,
  SimulationObjectStatePatch,
  SimulationRun
} from "#shared/simulation";
import { SimulationServiceError } from "./simulation_errors.js";
import type { SimulationStore } from "./simulation_store.js";
import { generatedId } from "./simulation_runtime_helpers.js";
import {
  cleanId,
  metricDimensions,
  optionalNumber,
  optionalRecord,
  optionalString,
  optionalStringList,
  requiredString
} from "./simulation_validation.js";

export function normalizeSimulationEvents(
  run: SimulationRun,
  tickId: string,
  tickIndex: number,
  inputs: SimulationEventInput[],
  createdAt: string
): SimulationEvent[] {
  const source = inputs.length
    ? inputs
    : [{
        eventType: "simulation.tick",
        payload: {
          reason: "manual tick advanced without rule events"
        }
      }];
  return source.map((input, index) => ({
    eventId: cleanId(input.eventId, "eventId") ?? generatedId("simulation-event"),
    runId: run.runId,
    tickId,
    tickIndex,
    eventIndex: index,
    eventType: requiredString(input.eventType, `events[${index}].eventType`),
    ...(optionalString(input.subjectObjectId, `events[${index}].subjectObjectId`) ? { subjectObjectId: optionalString(input.subjectObjectId, `events[${index}].subjectObjectId`) } : {}),
    ...(optionalString(input.subjectObjectTypeId, `events[${index}].subjectObjectTypeId`) ? { subjectObjectTypeId: optionalString(input.subjectObjectTypeId, `events[${index}].subjectObjectTypeId`) } : {}),
    payload: optionalRecord(input.payload, `events[${index}].payload`),
    ...(cleanId(input.causedByActionIntentId, `events[${index}].causedByActionIntentId`) ? { causedByActionIntentId: cleanId(input.causedByActionIntentId, `events[${index}].causedByActionIntentId`) } : {}),
    ...(optionalString(input.ruleId, `events[${index}].ruleId`) ? { ruleId: optionalString(input.ruleId, `events[${index}].ruleId`) } : {}),
    createdAt
  }));
}

export function normalizeSimulationIntents(
  run: SimulationRun,
  tickIndex: number,
  inputs: SimulationActionIntentInput[],
  createdAt: string
): SimulationActionIntent[] {
  return inputs.map((input, index) => ({
    intentId: cleanId(input.intentId, "intentId") ?? generatedId("simulation-intent"),
    runId: run.runId,
    tickIndex,
    actorType: input.actorType ?? "user",
    ...(optionalString(input.actorId, `intents[${index}].actorId`) ? { actorId: optionalString(input.actorId, `intents[${index}].actorId`) } : {}),
    actionTypeId: requiredString(input.actionTypeId, `intents[${index}].actionTypeId`),
    ...(optionalString(input.evidenceEventId, `intents[${index}].evidenceEventId`) ? { evidenceEventId: optionalString(input.evidenceEventId, `intents[${index}].evidenceEventId`) } : {}),
    ...(optionalString(input.evidenceSource, `intents[${index}].evidenceSource`) ? { evidenceSource: optionalString(input.evidenceSource, `intents[${index}].evidenceSource`) } : {}),
    ...(optionalNumber(input.priorityScore, `intents[${index}].priorityScore`) !== undefined ? { priorityScore: clamp01(optionalNumber(input.priorityScore, `intents[${index}].priorityScore`) ?? 0) } : {}),
    ...(cleanId(input.targetObjectSetId, `intents[${index}].targetObjectSetId`) ? { targetObjectSetId: cleanId(input.targetObjectSetId, `intents[${index}].targetObjectSetId`) } : {}),
    targetObjectIds: optionalStringList(input.targetObjectIds, `intents[${index}].targetObjectIds`),
    parameters: optionalRecord(input.parameters, `intents[${index}].parameters`),
    status: "accepted",
    createdAt
  }));
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function normalizeSimulationMetrics(
  run: SimulationRun,
  tickId: string,
  tickIndex: number,
  simTime: string,
  inputs: SimulationMetricInput[],
  events: SimulationEvent[],
  createdAt: string
): SimulationMetric[] {
  const source = inputs.length
    ? inputs
    : [{
        metricKey: "tick.event_count",
        metricValue: events.length,
        scopeType: "run" as const,
        scopeId: run.runId,
        unit: "events"
      }];
  return source.map((input, index) => ({
    metricId: cleanId(input.metricId, "metricId") ?? generatedId("simulation-metric"),
    runId: run.runId,
    tickId,
    tickIndex,
    simTime,
    scopeType: input.scopeType ?? "run",
    ...(optionalString(input.scopeId, `metrics[${index}].scopeId`) ? { scopeId: optionalString(input.scopeId, `metrics[${index}].scopeId`) } : {}),
    metricKey: requiredString(input.metricKey, `metrics[${index}].metricKey`),
    metricValue: optionalNumber(input.metricValue, `metrics[${index}].metricValue`) ?? 0,
    ...(optionalString(input.unit, `metrics[${index}].unit`) ? { unit: optionalString(input.unit, `metrics[${index}].unit`) } : {}),
    dimensions: metricDimensions(input.dimensions),
    createdAt
  }));
}

export async function buildSimulationObjectStates(options: {
  limits: SimulationLimits;
  patches: SimulationObjectStatePatch[];
  run: SimulationRun;
  store: Pick<SimulationStore, "hasState" | "ledgerCounts">;
  tickIndex: number;
  updatedAt: string;
}): Promise<SimulationObjectState[]> {
  const updated: SimulationObjectState[] = [];
  const ledgerCounts = await options.store.ledgerCounts(options.run.runId, options.run);
  let newStateCount = 0;
  const newStateKeys = new Set<string>();
  for (const [index, patch] of options.patches.entries()) {
    const objectId = requiredString(patch.objectId, `statePatches[${index}].objectId`);
    const objectTypeId = requiredString(patch.objectTypeId, `statePatches[${index}].objectTypeId`);
    const key = `${objectTypeId}:${objectId}`;
    const isNewState = !newStateKeys.has(key) && !(await options.store.hasState(options.run.runId, objectTypeId, objectId, options.run));
    if (isNewState) {
      newStateKeys.add(key);
      newStateCount += 1;
    }
    if (ledgerCounts.states + newStateCount > options.limits.maxObjectStatesPerRun) {
      throw new SimulationServiceError("simulation run state limit exceeded", 409);
    }
    updated.push({
      runId: options.run.runId,
      objectId,
      objectTypeId,
      tickIndex: options.tickIndex,
      state: optionalRecord(patch.state, `statePatches[${index}].state`),
      derivedMetrics: Object.fromEntries(Object.entries(patch.derivedMetrics ?? {}).filter(([, value]) => Number.isFinite(value))),
      updatedAt: options.updatedAt
    });
  }
  return updated;
}
