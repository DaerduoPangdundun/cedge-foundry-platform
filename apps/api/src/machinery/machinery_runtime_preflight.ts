import {
  MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
  MACHINERY_DEFINITION_FILE_NAME,
  isMachineryDefinitionEnvelope,
  machineryProcessOutputPortId,
  type MachineryProcessLogBinding,
  type MachineryProcessDefinition,
  type MachineryRuntimeAnalysisRequest,
  type MachineryRuntimeAnalysisResponse,
  type MachineryRuntimeActionMetric,
  type MachineryConformanceAvailability,
  type MachineryRuntimeMiningRequest,
  type MachineryRuntimeMiningResponse,
  type MachineryRuntimeMiningState,
  type MachineryRuntimeMiningTransition,
  type MachineryRuntimeExploreRequest,
  type MachineryRuntimeExploreResponse,
  type MachineryRuntimePreflightRequest,
  type MachineryRuntimePreflightResponse,
  type MachineryRuntimeProcessOutputRequest,
  type MachineryRuntimeProcessOutputResponse,
  type MachineryRuntimeRootInputSummary,
  type MachineryMiningSettings,
} from "#shared/machinery";
import type {
  PlatformObjectAggregationRequest,
  PlatformObjectAggregationResponse,
  PlatformObjectFilterExpression,
  PlatformObjectSetAccessRequest,
} from "#shared/objects";
import type { PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import type {
  PlatformObjectSavedSetMembershipAggregationRequest,
  PlatformObjectSavedSetMembershipExpression,
  PlatformObjectSavedSetMembershipRetention,
  PlatformObjectSavedSetMembershipScope,
  PlatformObjectSavedSetMembershipTraversal,
} from "../core/runtime/services/platform_runtime_object_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService,
} from "../platform/projects/platform_project_contract.js";
import { machineryRuntimeObjectService } from "./machinery_runtime_object_concurrency.js";
import { cachedMachineryRuntimeRequest } from "./machinery_runtime_request_cache.js";
import { completeMachineryHistoryFilter, incompleteMachineryHistoryMembership, machineryDurationProperty } from "./machinery_history_metrics.js";
import {
  finiteMetricValue,
  mergeActionMetricBuckets,
  mergeCurrentDurationBuckets,
  mergeStateMetricBuckets,
  mergeTransitionMetricBuckets,
  numericBuckets,
  scalarText,
  stateMetricKey,
  transitionKey,
} from "./machinery_runtime_metric_buckets.js";

const MACHINERY_RUNTIME_GROUP_BUCKET_LIMIT = 10_000;
const MACHINERY_RUNTIME_READ_CACHE_TTL_MS = 10_000;

export class MachineryRuntimePreflightError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "MachineryRuntimePreflightError";
    this.status = status;
  }
}

export interface MachineryRuntimePreflightDependencies {
  projects: PlatformProjectService;
  objects: PlatformObjectService;
}

export interface MachineryRuntimePreflightContext {
  projectId: string;
  machineryResourceId: string;
  projectAccess: PlatformProjectAccessOptions;
  objectAccess: PlatformObjectSetAccessRequest;
}

export async function preflightMachineryRuntime(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimePreflightRequest,
): Promise<MachineryRuntimePreflightResponse> {
  const objects = machineryRuntimeObjectService(dependencies.objects);
  const definition = await readMachineryDefinition(dependencies.projects, context);
  const rootInputs = await validateRootInputs(
    objects,
    definition,
    context,
    request,
  );
  const conformance = await conformanceAvailability(
    objects,
    definition,
    rootInputs,
    context,
  );
  return {
    ok: true,
    kind: "machinery_runtime_preflight",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    machineryResourceId: context.machineryResourceId,
    definitionRevision: definition.revision,
    rootInputs,
    conformance,
  };
}

/**
 * Mine a saved Machinery resource directly against the governed Ontology
 * aggregations.  The browser still owns the draft projection, but a saved
 * resource no longer needs to download its entire Process Log just to render
 * the amber mining overlay.  This mirrors the official Mine mode: use the
 * connected Process Objects for current states, the connected Process Logs
 * for temporal states/transitions, and apply the cumulative transition
 * coverage plus durable exclusions from the resource settings.
 */
export async function mineMachineryRuntime(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeMiningRequest = {},
): Promise<MachineryRuntimeMiningResponse> {
  const objects = machineryRuntimeObjectService(dependencies.objects);
  const definition = await readMachineryDefinition(dependencies.projects, context);
  const mining = runtimeMiningSettings(definition.mining, request.mining);
  if (mining.source !== "process" && !definition.logBindings.length) {
    throw new MachineryRuntimePreflightError(
      "Machinery log mining requires at least one process-log binding.",
      409,
    );
  }
  const duplicateBindings = definition.logBindings.filter((binding, index, bindings) =>
    bindings.findIndex((candidate) => candidate.processObjectId === binding.processObjectId) !== index,
  );
  if (duplicateBindings.length) {
    throw new MachineryRuntimePreflightError(
      "Machinery runtime supports exactly one canonical log binding per process Object.",
      409,
    );
  }
  if (!objects.aggregate) {
    throw new MachineryRuntimePreflightError(
      "Server-side Ontology aggregation is required for Machinery process mining.",
      503,
    );
  }

  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const definedStates = new Map<string, string>();
  for (const state of definition.states) {
    const processObjectId = processObjectByContainer.get(state.containerId);
    if (processObjectId) {
      definedStates.set(stateMetricKey(processObjectId, state.value), state.id);
    }
  }
  const definedTransitions = new Map<string, MachineryProcessDefinition["transitions"][number]>();
  const crossProcessActionByRid = new Map<string, MachineryProcessDefinition["transitions"][number]>();
  for (const transition of definition.transitions) {
    let hasSameProcessPair = false;
    for (const inputId of transition.inputStateIds) {
      for (const outputId of transition.outputStateIds) {
        const input = stateById.get(inputId);
        const output = stateById.get(outputId);
        const inputProcessObjectId = input
          ? processObjectByContainer.get(input.containerId)
          : undefined;
        const outputProcessObjectId = output
          ? processObjectByContainer.get(output.containerId)
          : undefined;
        if (input && output && inputProcessObjectId && inputProcessObjectId === outputProcessObjectId) {
          hasSameProcessPair = true;
          definedTransitions.set(
            transitionKey(inputProcessObjectId, input.value, output.value),
            transition,
          );
        }
      }
    }
    if (!hasSameProcessPair && transition.kind === "action" && transition.actionTypeRid) {
      crossProcessActionByRid.set(transition.actionTypeRid, transition);
    }
  }

  const stateCounts = new Map<string, number>();
  const transitionCounts = new Map<string, number>();
  const actionCounts = new Map<string, number>();

  if (mining.source !== "log") {
    await Promise.all(definition.processObjects.map(async (processObject) => {
      const response = await aggregateGlobal(objects, context, {
        objectTypeId: processObject.objectTypeId,
        groupBy: {
          kind: "values",
          propertyId: processObject.statePropertyId,
          selection: "exact",
        },
        metric: { operation: "count" },
        limit: 10_000,
      });
      for (const bucket of response.buckets) {
        const state = scalarText(bucket.key);
        const count = finiteMetricValue(bucket.metricValue);
        if (state !== null && count !== null && count > 0) {
          incrementCount(stateCounts, stateMetricKey(processObject.id, state), count);
        }
      }
    }));
  }

  if (mining.source !== "process") {
    await Promise.all(definition.logBindings.map(async (binding) => {
      const [states, transitions, actions] = await Promise.all([
        aggregateGlobal(objects, context, {
          objectTypeId: binding.logObjectTypeId,
          groupBy: {
            kind: "values",
            propertyId: binding.fields.newState,
            selection: "exact",
          },
          metric: { operation: "count" },
          limit: 10_000,
        }),
        aggregateGlobal(objects, context, {
          objectTypeId: binding.logObjectTypeId,
          groupBy: {
            kind: "values",
            propertyId: binding.fields.oldState,
            selection: "exact",
          },
          segmentBy: {
            kind: "values",
            propertyId: binding.fields.newState,
            selection: "exact",
          },
          metric: { operation: "count" },
          limit: 10_000,
        }),
        binding.fields.actionTypeRid
          ? aggregateGlobal(objects, context, {
              objectTypeId: binding.logObjectTypeId,
              groupBy: {
                kind: "values",
                propertyId: binding.fields.actionTypeRid,
                selection: "exact",
              },
              metric: { operation: "count" },
              limit: 10_000,
            })
          : Promise.resolve(null),
      ]);
      for (const bucket of states.buckets) {
        const state = scalarText(bucket.key);
        const count = finiteMetricValue(bucket.metricValue);
        if (state !== null && count !== null && count > 0) {
          incrementCount(stateCounts, stateMetricKey(binding.processObjectId, state), count);
        }
      }
      for (const bucket of transitions.buckets) {
        const oldState = scalarText(bucket.key);
        if (oldState === null) continue;
        for (const segment of bucket.segments ?? []) {
          const newState = scalarText(segment.key);
          const count = finiteMetricValue(segment.metricValue);
          if (newState === null || count === null || count <= 0) continue;
          incrementCount(
            transitionCounts,
            transitionKey(binding.processObjectId, oldState, newState),
            count,
          );
        }
      }
      for (const bucket of actions?.buckets ?? []) {
        const actionTypeRid = scalarText(bucket.key);
        const count = finiteMetricValue(bucket.metricValue);
        if (actionTypeRid !== null && count !== null && count > 0) {
          incrementCount(
            actionCounts,
            `${binding.processObjectId}\0${actionTypeRid}`,
            count,
          );
        }
      }
    }));
  }

  const crossProcessTransitionCounts = new Map<string, number>();
  for (const [key, count] of actionCounts) {
    const separator = key.indexOf("\0");
    if (separator < 0) continue;
    const actionTypeRid = key.slice(separator + 1);
    const transition = crossProcessActionByRid.get(actionTypeRid);
    if (transition) {
      incrementCount(
        crossProcessTransitionCounts,
        transition.id,
        count,
      );
    }
  }

  const totalStates = Math.max(1, sumCounts(stateCounts));
  const totalTransitions = Math.max(
    1,
    sumCounts(transitionCounts) + sumCounts(crossProcessTransitionCounts),
  );
  const excluded = new Set(mining.excludedElementIds);
  const allStates: MachineryRuntimeMiningState[] = [...stateCounts.entries()]
    .map(([key, count]) => {
      const separator = key.indexOf("\0");
      const processObjectId = separator >= 0 ? key.slice(0, separator) : key;
      const value = separator >= 0 ? key.slice(separator + 1) : "";
      const definedId = definedStates.get(key);
      return {
        id: definedId ?? `mined:${processObjectId}:${value}`,
        processObjectId,
        value,
        count,
        percentage: count / totalStates,
        status: definedId ? "defined" as const : "discovered" as const,
      };
    })
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value));
  const pairTransitions: MachineryRuntimeMiningTransition[] = [...transitionCounts.entries()]
    .map(([key, count]) => {
      const [processObjectId, fromState, toState] = splitTransitionKey(key);
      const defined = definedTransitions.get(key);
      const actionTypeRid = defined?.kind === "action" ? defined.actionTypeRid : undefined;
      return {
        id: defined?.id ?? `mined:${key}`,
        processObjectId,
        fromState,
        toState,
        count,
        percentage: count / totalTransitions,
        status: defined ? "defined" as const : "discovered" as const,
        ...(actionTypeRid ? { actionTypeRid } : {}),
      };
    });
  const crossProcessTransitions: MachineryRuntimeMiningTransition[] = [...crossProcessTransitionCounts.entries()]
    .flatMap(([transitionId, count]) => {
      const transition = definition.transitions.find((candidate) => candidate.id === transitionId);
      const input = transition ? stateById.get(transition.inputStateIds[0] ?? "") : undefined;
      const output = transition ? stateById.get(transition.outputStateIds[0] ?? "") : undefined;
      const processObjectId = input
        ? processObjectByContainer.get(input.containerId)
        : undefined;
      return transition && input && output && processObjectId
        ? [{
            id: transition.id,
            processObjectId,
            fromState: input.value,
            toState: output.value,
            count,
            percentage: count / totalTransitions,
            status: "defined" as const,
          }]
        : [];
    });
  const allTransitions = [...pairTransitions, ...crossProcessTransitions]
    .sort((left, right) => right.count - left.count || left.id.localeCompare(right.id));
  const observedStateKeys = new Set(stateCounts.keys());
  const observedTransitionKeys = new Set(transitionCounts.keys());
  const observedCrossProcessTransitionIds = new Set(crossProcessTransitionCounts.keys());
  return {
    ok: true,
    kind: "machinery_runtime_mining",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    machineryResourceId: context.machineryResourceId,
    definitionRevision: definition.revision,
    mining,
    states: mining.include === "transitions"
      ? []
      : allStates.filter((item) => !excluded.has(item.id)),
    transitions: mining.include === "states"
      ? []
      : applyRuntimeMiningThreshold(
          allTransitions.filter((item) => !excluded.has(item.id)),
          mining.threshold,
        ),
    unobservedStateIds: definition.states.filter((state) => {
      const processObjectId = processObjectByContainer.get(state.containerId);
      return !processObjectId
        || !observedStateKeys.has(stateMetricKey(processObjectId, state.value));
    }).map((state) => state.id),
    unobservedTransitionIds: definition.transitions.filter((transition) => {
      const pairs = transition.inputStateIds.flatMap((inputId) => {
        const input = stateById.get(inputId);
        const processObjectId = input
          ? processObjectByContainer.get(input.containerId)
          : undefined;
        return transition.outputStateIds.flatMap((outputId) => {
          const output = stateById.get(outputId);
          const outputProcessObjectId = output
            ? processObjectByContainer.get(output.containerId)
            : undefined;
          return input && output && processObjectId === outputProcessObjectId && processObjectId
            ? [transitionKey(processObjectId, input.value, output.value)]
            : [];
        });
      });
      return !pairs.some((key) => observedTransitionKeys.has(key))
        && !observedCrossProcessTransitionIds.has(transition.id);
    }).map((transition) => transition.id),
  };
}

export function analyzeMachineryRuntime(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeAnalysisRequest,
): Promise<MachineryRuntimeAnalysisResponse> {
  return cachedMachineryRuntimeRequest(
    dependencies.objects,
    machineryRuntimeRequestKey("analyze", context, request),
    MACHINERY_RUNTIME_READ_CACHE_TTL_MS,
    () => analyzeMachineryRuntimeUncached(dependencies, context, request),
  );
}

async function analyzeMachineryRuntimeUncached(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeAnalysisRequest,
): Promise<MachineryRuntimeAnalysisResponse> {
  const objects = machineryRuntimeObjectService(dependencies.objects);
  const runtimeDependencies = { ...dependencies, objects };
  const preflight = await preflightMachineryRuntime(runtimeDependencies, context, request);
  const definition = await readMachineryDefinition(dependencies.projects, context);
  const duplicateBindings = definition.logBindings.filter((binding, index, bindings) =>
    bindings.findIndex((candidate) => candidate.processObjectId === binding.processObjectId) !== index
  );
  const conformanceFiltering = request.conformanceFiltering
    ?? definition.analysis.conformanceFiltering;
  if (duplicateBindings.length) {
    throw new MachineryRuntimePreflightError(
      "Machinery runtime supports exactly one canonical log binding per process Object.",
      409,
    );
  }
  const currentByProcess = new Map<string, Map<string, number>>();
  await Promise.all(definition.processObjects.map(async (processObject) => {
    const membership = analysisMembershipExpression(
      definition,
      processObject.id,
      preflight.rootInputs,
      preflight.conformance.enabled,
      conformanceFiltering,
    );
    const response = await aggregateScoped(objects, context, membership, {
      objectTypeId: processObject.objectTypeId,
      groupBy: { kind: "values", propertyId: processObject.statePropertyId, selection: "exact" },
      metric: { operation: "count" },
      limit: 10_000,
    }, { kind: "object_id" });
    currentByProcess.set(processObject.id, numericBuckets(response.buckets));
  }));

  const stateMetrics = new Map<string, {
    processObjectId: string;
    state: string;
    historicalCount: number;
    currentCount: number;
    historicalDurationMillis: number | null;
    currentDurationMillis: number | null;
  }>();
  const transitionMetrics = new Map<string, {
    processObjectId: string;
    oldState: string;
    newState: string;
    count: number;
    medianDurationMillis: number | null;
  }>();
  const actionMetrics = new Map<string, MachineryRuntimeActionMetric>();
  for (const processObject of definition.processObjects) {
    const containerIds = new Set(definition.containers
      .filter((container) => container.processObjectId === processObject.id)
      .map((container) => container.id));
    for (const state of definition.states.filter((candidate) => containerIds.has(candidate.containerId))) {
      stateMetrics.set(stateMetricKey(processObject.id, state.value), {
        processObjectId: processObject.id,
        state: state.value,
        historicalCount: 0,
        currentCount: currentByProcess.get(processObject.id)?.get(state.value) ?? 0,
        historicalDurationMillis: null,
        currentDurationMillis: null,
      });
    }
  }

  await Promise.all(definition.logBindings.map(async (binding) => {
    const membership = analysisMembershipExpression(
      definition,
      binding.processObjectId,
      preflight.rootInputs,
      preflight.conformance.enabled,
      conformanceFiltering,
    );
    const base = {
      objectTypeId: binding.logObjectTypeId,
      limit: 10_000,
    } satisfies Pick<PlatformObjectAggregationRequest, "objectTypeId" | "limit">;
    const [historical, durations, currentDurations, transitionCounts, transitionDurations, actionCounts, actionDurations] = await Promise.all([
      aggregateScoped(objects, context, membership, {
        ...base,
        groupBy: { kind: "values", propertyId: binding.fields.newState, selection: "exact" },
        metric: { operation: "cardinality", propertyId: binding.fields.processId },
      }, { kind: "property", propertyId: binding.fields.processId }),
      (binding.fields.stateDurationMillis || binding.fields.durationMillis)
        ? aggregateScoped(objects, context, membership, {
            ...base,
            groupBy: { kind: "values", propertyId: binding.fields.stateDurationMillis ? binding.fields.newState : binding.fields.oldState, selection: "exact" },
            metric: { operation: "average", propertyId: binding.fields.stateDurationMillis ?? binding.fields.durationMillis! },
          }, { kind: "property", propertyId: binding.fields.processId })
        : Promise.resolve(null),
      binding.fields.latest
        ? aggregateScoped(objects, context, membership, {
            ...base,
            groupBy: { kind: "values", propertyId: binding.fields.newState, selection: "exact" },
            metric: {
              operation: "average",
              propertyId: binding.fields.timestamp,
              valueType: "timestamp",
            },
            filterExpression: {
              kind: "property",
              propertyId: binding.fields.latest,
              operator: "equals",
              value: true,
            },
          }, { kind: "property", propertyId: binding.fields.processId })
        : Promise.resolve(null),
      aggregateScoped(objects, context, membership, {
        ...base,
        groupBy: { kind: "values", propertyId: binding.fields.oldState, selection: "exact" },
        segmentBy: { kind: "values", propertyId: binding.fields.newState, selection: "exact" },
        metric: { operation: "count" },
      }, { kind: "property", propertyId: binding.fields.processId }),
      binding.fields.durationMillis
        ? aggregateScoped(objects, context, membership, {
            ...base,
            groupBy: { kind: "values", propertyId: binding.fields.oldState, selection: "exact" },
            segmentBy: { kind: "values", propertyId: binding.fields.newState, selection: "exact" },
            metric: { operation: "median", propertyId: binding.fields.durationMillis },
          }, { kind: "property", propertyId: binding.fields.processId })
        : Promise.resolve(null),
      binding.fields.actionTypeRid
        ? aggregateScoped(objects, context, membership, {
            ...base,
            groupBy: { kind: "values", propertyId: binding.fields.actionTypeRid, selection: "exact" },
            metric: { operation: "count" },
          }, { kind: "property", propertyId: binding.fields.processId })
        : Promise.resolve(null),
      binding.fields.actionTypeRid && binding.fields.durationMillis
        ? aggregateScoped(objects, context, membership, {
            ...base,
            groupBy: { kind: "values", propertyId: binding.fields.actionTypeRid, selection: "exact" },
            metric: { operation: "median", propertyId: binding.fields.durationMillis },
          }, { kind: "property", propertyId: binding.fields.processId })
        : Promise.resolve(null),
    ]);
    mergeStateMetricBuckets(stateMetrics, binding.processObjectId, historical.buckets, "historicalCount");
    if (durations) {
      mergeStateMetricBuckets(
        stateMetrics,
        binding.processObjectId,
        durations.buckets,
        "historicalDurationMillis",
      );
    }
    if (currentDurations) {
      mergeCurrentDurationBuckets(
        stateMetrics,
        binding.processObjectId,
        currentDurations,
      );
    }
    mergeTransitionMetricBuckets(
      transitionMetrics,
      binding.processObjectId,
      transitionCounts.buckets,
      "count",
    );
    if (transitionDurations) {
      mergeTransitionMetricBuckets(
        transitionMetrics,
        binding.processObjectId,
        transitionDurations.buckets,
        "medianDurationMillis",
      );
    }
    if (actionCounts) {
      mergeActionMetricBuckets(
        actionMetrics,
        binding.processObjectId,
        actionCounts.buckets,
        "count",
      );
    }
    if (actionDurations) {
      mergeActionMetricBuckets(
        actionMetrics,
        binding.processObjectId,
        actionDurations.buckets,
        "medianDurationMillis",
      );
    }
  }));

  // Monitor's cycle-time card is a process-level metric, not a local log
  // projection. Derive it from the governed Process Log ObjectSet by taking
  // the first and last event timestamps per root process and retaining only
  // processes whose latest observed state is terminal. This is the canonical
  // event-log definition of case duration and remains correct when the final
  // log row has no transition duration value.
  const medianCycleMillis = await medianRootCycleDuration(
    runtimeDependencies,
    context,
    definition,
    preflight.rootInputs,
    preflight.conformance.enabled,
    conformanceFiltering,
  );

  return {
    ok: true,
    kind: "machinery_runtime_analysis",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    machineryResourceId: context.machineryResourceId,
    definitionRevision: definition.revision,
    rootInputs: preflight.rootInputs,
    conformance: preflight.conformance,
    medianCycleMillis,
    stateMetrics: [...stateMetrics.values()].sort((left, right) =>
      left.processObjectId.localeCompare(right.processObjectId) || left.state.localeCompare(right.state)
    ),
    transitionMetrics: [...transitionMetrics.values()].sort((left, right) =>
      left.processObjectId.localeCompare(right.processObjectId)
      || left.oldState.localeCompare(right.oldState)
      || left.newState.localeCompare(right.newState)
    ),
    actionMetrics: [...actionMetrics.values()].sort((left, right) =>
      left.processObjectId.localeCompare(right.processObjectId)
      || left.actionTypeRid.localeCompare(right.actionTypeRid)
    ),
  };
}

async function medianRootCycleDuration(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  conformanceAvailable: boolean,
  conformanceFiltering: boolean,
): Promise<number | null> {
  if (!dependencies.objects.aggregateBySavedObjectSetMembership) return null;
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const stateByProcess = new Map<string, Set<string>>();
  for (const state of definition.states) {
    if (!state.terminal) continue;
    const processObjectId = processObjectByContainer.get(state.containerId);
    if (!processObjectId) continue;
    const values = stateByProcess.get(processObjectId) ?? new Set<string>();
    values.add(state.value);
    stateByProcess.set(processObjectId, values);
  }
  const rootProcessObjectIds = new Set(definition.containers
    .filter((container) => !container.parentContainerId)
    .map((container) => container.processObjectId));
  const durations: number[] = [];

  await Promise.all(definition.logBindings
    .filter((binding) => rootProcessObjectIds.has(binding.processObjectId))
    .map(async (binding) => {
      const terminalStates = [...(stateByProcess.get(binding.processObjectId) ?? [])];
      if (!binding.fields.latest || !terminalStates.length) return;
      const baseMembership = analysisMembershipExpression(
        definition,
        binding.processObjectId,
        rootInputs,
        conformanceAvailable,
        conformanceFiltering,
      );
      const membership = completeHistoryMembership(definition, rootInputs, binding.processObjectId, binding.processObjectId, baseMembership);
      const processCardinalityPromise = aggregateScoped(dependencies.objects, context, membership, {
        objectTypeId: binding.logObjectTypeId,
        filterExpression: completeMachineryHistoryFilter(binding),
        metric: { operation: "cardinality", propertyId: binding.fields.processId },
        limit: 1,
      }, { kind: "property", propertyId: binding.fields.processId });
      const firstEventPromise = aggregateScoped(dependencies.objects, context, membership, {
        objectTypeId: binding.logObjectTypeId,
        filterExpression: completeMachineryHistoryFilter(binding),
        groupBy: {
          kind: "values",
          propertyId: binding.fields.processId,
          selection: "exact",
        },
        metric: {
          operation: "min",
          propertyId: binding.fields.timestamp,
          valueType: "timestamp",
        },
        limit: MACHINERY_RUNTIME_GROUP_BUCKET_LIMIT,
      }, { kind: "property", propertyId: binding.fields.processId });
      const lastEventPromise = aggregateScoped(dependencies.objects, context, membership, {
        objectTypeId: binding.logObjectTypeId,
        filterExpression: completeMachineryHistoryFilter(binding),
        groupBy: {
          kind: "values",
          propertyId: binding.fields.processId,
          selection: "exact",
        },
        metric: {
          operation: "max",
          propertyId: binding.fields.timestamp,
          valueType: "timestamp",
        },
        limit: MACHINERY_RUNTIME_GROUP_BUCKET_LIMIT,
      }, { kind: "property", propertyId: binding.fields.processId });
      const completedProcessIdsPromise = aggregateScoped(dependencies.objects, context, membership, {
        objectTypeId: binding.logObjectTypeId,
        groupBy: {
          kind: "values",
          propertyId: binding.fields.processId,
          selection: "exact",
        },
        metric: { operation: "count" },
        filterExpression: completeMachineryHistoryFilter(binding, {
          kind: "group",
          operator: "and",
          clauses: [
            {
              kind: "property",
              propertyId: binding.fields.latest,
              operator: "equals",
              value: true,
            },
            {
              kind: "property",
              propertyId: binding.fields.newState,
              operator: "in",
              value: terminalStates,
            },
          ],
        }),
        limit: MACHINERY_RUNTIME_GROUP_BUCKET_LIMIT,
      }, { kind: "property", propertyId: binding.fields.processId });
      const [processCardinality, firstEvents, lastEvents, completedProcessIds] = await Promise.all([
        processCardinalityPromise,
        firstEventPromise,
        lastEventPromise,
        completedProcessIdsPromise,
      ]);
      const processCount = finiteMetricValue(processCardinality.value);
      if (processCount === null || processCount > MACHINERY_RUNTIME_GROUP_BUCKET_LIMIT) return;
      const completed = new Set(completedProcessIds.buckets.flatMap((bucket) => {
        const processId = scalarText(bucket.key);
        return processId ? [processId] : [];
      }));
      const firstEventByProcess = new Map(firstEvents.buckets.flatMap((bucket) => {
        const processId = scalarText(bucket.key);
        const timestamp = timestampMetricValue(bucket.metricValue);
        return processId && timestamp !== null ? [[processId, timestamp] as const] : [];
      }));
      for (const bucket of lastEvents.buckets) {
        const processId = scalarText(bucket.key);
        const firstEvent = processId ? firstEventByProcess.get(processId) : undefined;
        const lastEvent = timestampMetricValue(bucket.metricValue);
        if (processId && completed.has(processId) && firstEvent !== undefined && lastEvent !== null) {
          const duration = lastEvent - firstEvent;
          if (duration >= 0) durations.push(duration);
        }
      }
    }));

  return medianNumber(durations);
}

function medianNumber(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function timestampMetricValue(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function exploreMachineryRuntime(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeExploreRequest,
): Promise<MachineryRuntimeExploreResponse> {
  return cachedMachineryRuntimeRequest(
    dependencies.objects,
    machineryRuntimeRequestKey("explore", context, request),
    MACHINERY_RUNTIME_READ_CACHE_TTL_MS,
    () => exploreMachineryRuntimeUncached(dependencies, context, request),
  );
}

async function exploreMachineryRuntimeUncached(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeExploreRequest,
): Promise<MachineryRuntimeExploreResponse> {
  const objects = machineryRuntimeObjectService(dependencies.objects);
  const runtimeDependencies = { ...dependencies, objects };
  const preflight = await preflightMachineryRuntime(runtimeDependencies, context, request);
  const definition = await readMachineryDefinition(dependencies.projects, context);
  const focusedProcessObjectId = request.focusedProcessObjectId?.trim();
  if (!focusedProcessObjectId || !definition.processObjects.some(
    (processObject) => processObject.id === focusedProcessObjectId
  )) {
    throw new MachineryRuntimePreflightError(
      "Machinery exploration requires a valid focusedProcessObjectId.",
    );
  }
  const binding = singleLogBinding(definition, focusedProcessObjectId);
  const capabilities = machineryRuntimeExploreCapabilities(binding, request.graphSelection);
  const membership = analysisMembershipExpression(
    definition,
    focusedProcessObjectId,
    preflight.rootInputs,
    preflight.conformance.enabled,
    request.conformanceFiltering ?? definition.analysis.conformanceFiltering,
  );
  const baseMembership = analysisMembershipExpression(
    definition,
    focusedProcessObjectId,
    preflight.rootInputs,
    preflight.conformance.enabled,
    false,
  );
  const conformingMembership = analysisMembershipExpression(
    definition,
    focusedProcessObjectId,
    preflight.rootInputs,
    preflight.conformance.enabled,
    true,
  );
  const focusedObjectTypeId = processObjectTypeId(
    definition,
    focusedProcessObjectId,
  );
  const hasHistoryCoverage = definition.logBindings.some(item => item.fields.historyComplete);
  const [baseCount, conformingCountResponse, deviationCountResponse] = await Promise.all([
    aggregateScoped(objects, context, baseMembership, {
      objectTypeId: focusedObjectTypeId,
      metric: { operation: "count" },
    }, { kind: "object_id" }),
    preflight.conformance.enabled
      ? aggregateScoped(objects, context, conformingMembership, {
          objectTypeId: focusedObjectTypeId,
          metric: { operation: "count" },
        }, { kind: "object_id" })
      : Promise.resolve(null),
    preflight.conformance.enabled && hasHistoryCoverage
      ? aggregateScoped(objects, context, conformanceDeviationOutputMembership(
          definition, preflight.rootInputs, focusedProcessObjectId, false,
        ), { objectTypeId: focusedObjectTypeId, metric: { operation: "count" } }, { kind: "object_id" })
      : Promise.resolve(null),
  ]);
  const graphSelectionCountResponse = request.graphSelection
    ? await aggregateScoped(
        objects,
        context,
        (() => {
          const selected = graphSelectionOutputMembership(
            definition,
            preflight.rootInputs,
            focusedProcessObjectId,
            request.graphSelection,
            definition.analysis.nodeSelection,
            definition.analysis.edgeSelection,
          );
          const conformanceFiltering = request.conformanceFiltering
            ?? definition.analysis.conformanceFiltering;
          return conformanceFiltering && preflight.conformance.enabled
            ? {
                kind: "difference",
                base: selected,
                subtract: conformanceDeviationOutputMembership(
                  definition,
                  preflight.rootInputs,
                  focusedProcessObjectId,
                ),
              } satisfies PlatformObjectSavedSetMembershipExpression
            : selected;
        })(),
        {
          objectTypeId: focusedObjectTypeId,
          metric: { operation: "count" },
        },
        { kind: "object_id" },
      )
    : null;
  const bucketCount = Math.max(1, Math.min(20, Math.floor(request.durationBucketCount ?? 6)));
  let paths: MachineryRuntimeExploreResponse["paths"] = [];
  if (capabilities.paths.available && binding?.fields.path && binding.fields.latest) {
    const pathAggregation = await aggregateScoped(
      objects,
      context,
      completeHistoryMembership(definition, preflight.rootInputs, focusedProcessObjectId, focusedProcessObjectId, membership),
      {
        objectTypeId: binding.logObjectTypeId,
        groupBy: { kind: "values", propertyId: binding.fields.path, selection: "exact" },
        metric: { operation: "cardinality", propertyId: binding.fields.processId },
        filterExpression: completeMachineryHistoryFilter(binding, {
          kind: "property",
          propertyId: binding.fields.latest,
          operator: "equals",
          value: true,
        }),
        limit: 10_000,
      },
      { kind: "property", propertyId: binding.fields.processId },
    );
    const pathItems = pathAggregation.buckets.flatMap((bucket) => {
      const states = machineryPathStates(bucket.key);
      const count = finiteMetricValue(bucket.metricValue);
      return states && count !== null && count > 0 ? [{ states, count }] : [];
    });
    const totalPaths = Math.max(1, pathItems.reduce((total, item) => total + item.count, 0));
    paths = pathItems.map((item) => ({
      id: item.states.join("\u0000"),
      states: item.states,
      count: item.count,
      percentage: item.count / totalPaths,
    })).sort((left, right) => right.count - left.count || left.id.localeCompare(right.id));
  }

  let duration: MachineryRuntimeExploreResponse["duration"] = [];
  const durationProperty = binding ? machineryDurationProperty(binding, request.graphSelection) : undefined;
  if (capabilities.duration.available && binding && durationProperty) {
    const durationFilter = durationLogFilterExpression(
      definition,
      focusedProcessObjectId,
      binding,
      request.graphSelection,
    );
    const durationMaximum = await aggregateScoped(
      objects,
      context,
      membership,
      {
        objectTypeId: binding.logObjectTypeId,
        metric: { operation: "max", propertyId: durationProperty },
        ...(durationFilter ? { filterExpression: durationFilter } : {}),
      },
      { kind: "property", propertyId: binding.fields.processId },
    );
    const maximum = finiteMetricValue(durationMaximum.value ?? null);
    if (durationMaximum.totalObjects > 0 && maximum !== null && maximum >= 0) {
      const width = Math.max(1, Math.ceil((maximum + 1) / bucketCount));
      const ranges = Array.from({ length: bucketCount }, (_, index) => ({
        min: index * width,
        max: (index + 1) * width,
        label: `${index * width}:${(index + 1) * width}`,
      }));
      const distribution = await aggregateScoped(
        objects,
        context,
        membership,
        {
          objectTypeId: binding.logObjectTypeId,
          groupBy: {
            kind: "ranges",
            propertyId: durationProperty,
            ranges,
          },
          metric: { operation: "cardinality", propertyId: binding.fields.processId },
          ...(durationFilter ? { filterExpression: durationFilter } : {}),
          limit: bucketCount,
        },
        { kind: "property", propertyId: binding.fields.processId },
      );
      const countByLabel = new Map(distribution.buckets.flatMap((bucket) => {
        const label = aggregationRangeLabel(bucket.key);
        return label
          ? [[label, finiteMetricValue(bucket.metricValue) ?? 0] as const]
          : [];
      }));
      duration = ranges.map((range, index) => ({
        label: index === ranges.length - 1
          ? `${formatDurationHours(range.min)}+`
          : `${formatDurationHours(range.min)}–${formatDurationHours(range.max)}`,
        minMillis: range.min,
        ...(index === ranges.length - 1 ? {} : { maxExclusive: range.max }),
        count: countByLabel.get(range.label) ?? 0,
      }));
    }
  }
  return {
    ok: true,
    kind: "machinery_runtime_explore",
    generatedAt: new Date().toISOString(),
    projectId: context.projectId,
    machineryResourceId: context.machineryResourceId,
    definitionRevision: definition.revision,
    focusedProcessObjectId,
    conformance: preflight.conformance,
    capabilities,
    processCount: baseCount.totalObjects,
    ...(graphSelectionCountResponse ? {
      graphSelectionCount: graphSelectionCountResponse.totalObjects,
    } : {}),
    ...(conformingCountResponse ? {
      conformingCount: conformingCountResponse.totalObjects,
      deviatingCount: deviationCountResponse?.totalObjects ?? Math.max(0, baseCount.totalObjects - conformingCountResponse.totalObjects),
      ...(deviationCountResponse ? { unknownCount: Math.max(0,
        baseCount.totalObjects - conformingCountResponse.totalObjects - deviationCountResponse.totalObjects) } : {}),
    } : {}),
    paths,
    duration,
  };
}

export async function queryMachineryRuntimeProcessOutput(
  dependencies: MachineryRuntimePreflightDependencies,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeProcessOutputRequest,
): Promise<MachineryRuntimeProcessOutputResponse> {
  const objects = machineryRuntimeObjectService(dependencies.objects);
  const definition = await readMachineryDefinition(dependencies.projects, context);
  const rootInputs = await validateRootInputs(
    objects,
    definition,
    context,
    request,
  );
  const processObjectId = request.processObjectId?.trim();
  const processObject = definition.processObjects.find(
    (candidate) => candidate.id === processObjectId,
  );
  if (!processObject) {
    throw new MachineryRuntimePreflightError(
      `Machinery process output '${processObjectId || "unknown"}' is not defined.`,
      404,
    );
  }
  if (!objects.queryBySavedObjectSetMembership) {
    throw new MachineryRuntimePreflightError(
      "Server-side Saved ObjectSet membership queries are required for Machinery outputs.",
      503,
    );
  }
  const nodeSelection = request.nodeSelection ?? definition.analysis.nodeSelection;
  const edgeSelection = request.edgeSelection ?? definition.analysis.edgeSelection;
  if (nodeSelection !== "current" && nodeSelection !== "ever") {
    throw new MachineryRuntimePreflightError(
      "Machinery process output nodeSelection must be current or ever.",
    );
  }
  if (edgeSelection !== "last" && edgeSelection !== "ever") {
    throw new MachineryRuntimePreflightError(
      "Machinery process output edgeSelection must be last or ever.",
    );
  }
  const membership = processMembershipScope(
    definition,
    processObject.id,
    rootInputs,
    `process output '${processObject.id}'`,
  );
  const graphMembership = request.graphSelection
    ? graphSelectionOutputMembership(
        definition,
        rootInputs,
        processObject.id,
        request.graphSelection,
        nodeSelection,
        edgeSelection,
      )
    : null;
  const pathMembership = request.selectedPaths?.length
    ? pathSelectionOutputMembership(
        definition,
        rootInputs,
        processObject.id,
        requiredFocusedProcessObjectId(definition, request),
        request.selectedPaths,
      )
    : null;
  const durationMembership = request.selectedDurationRanges?.length
    ? durationSelectionOutputMembership(
        definition,
        rootInputs,
        processObject.id,
        requiredFocusedProcessObjectId(definition, request),
        request.selectedDurationRanges,
        request.graphSelection,
      )
    : null;
  // Official precedence: selected paths own the output and override graph and
  // duration. Otherwise duration intersects graph selection.
  const selectedMembership = pathMembership
    ?? (graphMembership && durationMembership
      ? { kind: "intersection", operands: [graphMembership, durationMembership] }
      : graphMembership ?? durationMembership)
    ?? ({ kind: "scope", scope: membership } satisfies PlatformObjectSavedSetMembershipExpression);
  const conformanceFiltering = request.conformanceFiltering
    ?? definition.analysis.conformanceFiltering;
  const includeDeviationsInOutput = request.includeDeviationsInOutput
    ?? definition.analysis.includeDeviationsInOutput;
  const conformance = conformanceFiltering && !includeDeviationsInOutput
    ? await conformanceAvailability(
        objects,
        definition,
        rootInputs,
        context,
      )
    : null;
  const deviations = conformance?.enabled
    ? conformanceDeviationOutputMembership(
        definition,
        rootInputs,
        processObject.id,
      )
    : null;
  const membershipExpression: PlatformObjectSavedSetMembershipExpression = deviations
    ? { kind: "difference", base: selectedMembership, subtract: deviations }
    : selectedMembership;
  const page = await objects.queryBySavedObjectSetMembership({
    membership: membershipExpression,
    targetIdentity: { kind: "object_id" },
    query: {
      objectTypeId: processObject.objectTypeId,
      projectId: context.projectId,
      scope: "project",
      limit: Math.max(1, Math.min(request.limit ?? 100, 1_000)),
      ...(request.cursor ? { cursor: request.cursor } : {}),
    },
  }, context.objectAccess, { maximumResponseRecords: 1_000 });
  return {
    ok: true,
    kind: "machinery_runtime_process_output",
    generatedAt: page.generatedAt,
    projectId: context.projectId,
    machineryResourceId: context.machineryResourceId,
    definitionRevision: definition.revision,
    processObjectId: processObject.id,
    outputPortId: machineryProcessOutputPortId(processObject.id),
    objectTypeId: processObject.objectTypeId,
    query: {
      rootInputs: request.rootInputs.map((input) => ({ ...input })),
      processObjectId: processObject.id,
      conformanceFiltering,
      includeDeviationsInOutput,
      nodeSelection,
      edgeSelection,
      ...(request.graphSelection ? { graphSelection: request.graphSelection } : {}),
      ...(request.focusedProcessObjectId
        ? { focusedProcessObjectId: request.focusedProcessObjectId }
        : {}),
      ...(request.selectedPaths?.length
        ? { selectedPaths: request.selectedPaths.map((path) => [...path]) }
        : {}),
      ...(request.selectedDurationRanges?.length
        ? { selectedDurationRanges: request.selectedDurationRanges.map((range) => ({ ...range })) }
        : {}),
    },
    total: page.total,
    totalMode: "exact",
    ...(page.cursor ? { cursor: page.cursor } : {}),
    items: page.items,
    page: { limit: request.limit ?? 100, nextCursor: page.page.nextCursor },
  };
}

async function readMachineryDefinition(
  projects: PlatformProjectService,
  context: MachineryRuntimePreflightContext,
): Promise<MachineryProcessDefinition> {
  const files = await projects.listResourceFiles(
    context.projectId,
    context.machineryResourceId,
    { ...context.projectAccess, limit: 200 },
  );
  const definitionFile = files.items
    .filter((file) => file.fileName === MACHINERY_DEFINITION_FILE_NAME)
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))[0];
  if (!definitionFile) {
    throw new MachineryRuntimePreflightError(
      "Machinery resource has no canonical process definition.",
      409,
    );
  }
  const content = await projects.readResourceFile(
    context.projectId,
    context.machineryResourceId,
    definitionFile.fileId,
    context.projectAccess,
  );
  let value: unknown;
  try {
    value = JSON.parse(content.content.toString("utf8"));
  } catch {
    throw new MachineryRuntimePreflightError(
      "Machinery process definition is not valid JSON.",
      409,
    );
  }
  if (!isMachineryDefinitionEnvelope(value)) {
    throw new MachineryRuntimePreflightError(
      "Machinery process definition does not match the canonical contract.",
      409,
    );
  }
  return value.definition;
}

async function validateRootInputs(
  objects: PlatformObjectService,
  definition: MachineryProcessDefinition,
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimePreflightRequest,
): Promise<MachineryRuntimeRootInputSummary[]> {
  if (!Array.isArray(request.rootInputs)) {
    throw new MachineryRuntimePreflightError("Machinery rootInputs must be an array.");
  }
  const rootProcessObjectIds = definition.containers.flatMap(
    (container) => container.parentContainerId ? [] : [container.processObjectId],
  );
  const expected = new Set(rootProcessObjectIds);
  const provided = new Set<string>();
  for (const input of request.rootInputs) {
    if (!input || typeof input !== "object"
      || typeof input.processObjectId !== "string"
      || !input.processObjectId.trim()
      || typeof input.objectSetId !== "string"
      || !input.objectSetId.trim()) {
      throw new MachineryRuntimePreflightError(
        "Every Machinery root input requires processObjectId and objectSetId.",
      );
    }
    if (provided.has(input.processObjectId)) {
      throw new MachineryRuntimePreflightError(
        `Machinery root input '${input.processObjectId}' is duplicated.`,
      );
    }
    provided.add(input.processObjectId);
  }
  const missing = rootProcessObjectIds.filter((id) => !provided.has(id));
  const unknown = [...provided].filter((id) => !expected.has(id));
  if (missing.length || unknown.length) {
    throw new MachineryRuntimePreflightError(
      `Machinery root ObjectSet inputs do not match the process graph (missing: ${missing.join(", ") || "none"}; unknown: ${unknown.join(", ") || "none"}).`,
    );
  }
  if (!objects.getSavedObjectSet) {
    throw new MachineryRuntimePreflightError(
      "Saved ObjectSet runtime is unavailable for Machinery.",
      503,
    );
  }
  return Promise.all(request.rootInputs.map(async (input) => {
    const processObject = definition.processObjects.find(
      (candidate) => candidate.id === input.processObjectId,
    );
    if (!processObject) {
      throw new MachineryRuntimePreflightError(
        `Machinery root process '${input.processObjectId}' has no Object binding.`,
        409,
      );
    }
    const response = await objects.getSavedObjectSet!(
      input.objectSetId,
      context.objectAccess,
      { objectIdsLimit: 1 },
    );
    if (!response) {
      throw new MachineryRuntimePreflightError(
        `Machinery root ObjectSet '${input.objectSetId}' was not found.`,
        404,
      );
    }
    const objectSet = response.objectSet;
    if (objectSet.projectId && objectSet.projectId !== context.projectId) {
      throw new MachineryRuntimePreflightError(
        `Machinery root ObjectSet '${input.objectSetId}' is outside the project scope.`,
        403,
      );
    }
    if (objectSet.objectTypeId !== processObject.objectTypeId) {
      throw new MachineryRuntimePreflightError(
        `Machinery root ObjectSet '${input.objectSetId}' must contain ${processObject.objectTypeId} objects.`,
        409,
      );
    }
    return {
      processObjectId: input.processObjectId,
      objectSetId: input.objectSetId,
      objectTypeId: processObject.objectTypeId,
      objectCount: objectSet.total,
      membershipVersion: objectSet.membershipVersion,
    };
  }));
}

async function countLogObjects(
  objects: PlatformObjectService,
  definition: MachineryProcessDefinition,
  binding: MachineryProcessLogBinding,
  rootInputs: MachineryRuntimeRootInputSummary[],
  context: MachineryRuntimePreflightContext,
): Promise<number> {
  if (!objects.aggregateBySavedObjectSetMembership) {
    throw new MachineryRuntimePreflightError(
      "Server-side Saved ObjectSet membership aggregation is required for Machinery runtime.",
      503,
    );
  }
  const scope = processMembershipScope(
    definition,
    binding.processObjectId,
    rootInputs,
    `log binding '${binding.id}'`,
  );
  const response = await objects.aggregateBySavedObjectSetMembership({
    membership: { kind: "scope", scope },
    targetIdentity: { kind: "property", propertyId: binding.fields.processId },
    aggregation: {
      objectTypeId: binding.logObjectTypeId,
      metric: { operation: "count" },
      projectId: context.projectId,
      scope: "project",
    },
  }, context.objectAccess);
  if (!Number.isSafeInteger(response.totalObjects) || response.totalObjects < 0) {
    throw new MachineryRuntimePreflightError(
      `Machinery log Object count for '${binding.logObjectTypeId}' is invalid.`,
      502,
    );
  }
  return response.totalObjects;
}

async function conformanceAvailability(
  objects: PlatformObjectService,
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  context: MachineryRuntimePreflightContext,
): Promise<MachineryConformanceAvailability> {
  const bindingCounts = definition.mining.source === "process"
    ? []
    : await Promise.all(definition.logBindings.map(async (binding) => ({
        bindingId: binding.id,
        logObjectTypeId: binding.logObjectTypeId,
        objectCount: await countLogObjects(
          objects,
          definition,
          binding,
          rootInputs,
          context,
        ),
      })));
  const logObjectCount = bindingCounts.reduce(
    (total, binding) => total + binding.objectCount,
    0,
  );
  const enabled = logObjectCount <= MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT;
  return {
    enabled,
    reason: enabled ? "available" : "log_object_limit_exceeded",
    logObjectLimit: MACHINERY_CONFORMANCE_LOG_OBJECT_LIMIT,
    logObjectCount,
    bindingCounts,
  };
}

function processMembershipScope(
  definition: MachineryProcessDefinition,
  processObjectId: string,
  rootInputs: MachineryRuntimeRootInputSummary[],
  subject: string,
): PlatformObjectSavedSetMembershipScope {
  const matchingContainers = definition.containers.filter(
    (container) => container.processObjectId === processObjectId,
  );
  if (matchingContainers.length !== 1) {
    throw new MachineryRuntimePreflightError(
      `Machinery ${subject} must resolve to exactly one process container.`,
      409,
    );
  }
  let container = matchingContainers[0]!;
  const traversal: PlatformObjectSavedSetMembershipTraversal[] = [];
  const visited = new Set<string>();
  while (container.parentContainerId) {
    if (visited.has(container.id)) {
      throw new MachineryRuntimePreflightError(
        `Machinery process container hierarchy contains a cycle at '${container.id}'.`,
        409,
      );
    }
    visited.add(container.id);
    const childProcessObject = definition.processObjects.find(
      (processObject) => processObject.id === container.processObjectId,
    );
    const parentContainer = definition.containers.find(
      (candidate) => candidate.id === container.parentContainerId,
    );
    const parentProcessObject = parentContainer && definition.processObjects.find(
      (processObject) => processObject.id === parentContainer.processObjectId,
    );
    if (!childProcessObject || !parentContainer || !parentProcessObject || !container.parentLink) {
      throw new MachineryRuntimePreflightError(
        `Machinery process container '${container.id}' has an incomplete parent binding.`,
        409,
      );
    }
    traversal.unshift({
      sourceObjectTypeId: parentProcessObject.objectTypeId,
      targetObjectTypeId: childProcessObject.objectTypeId,
      linkTypeId: container.parentLink.linkTypeId,
      direction: container.parentLink.direction,
    });
    container = parentContainer;
  }
  const rootProcessObject = definition.processObjects.find(
    (processObject) => processObject.id === container.processObjectId,
  );
  const rootInput = rootInputs.find(
    (input) => input.processObjectId === container.processObjectId,
  );
  if (!rootProcessObject || !rootInput) {
    throw new MachineryRuntimePreflightError(
      `Machinery ${subject} cannot resolve a root ObjectSet input.`,
      409,
    );
  }
  return {
    sourceObjectSetId: rootInput.objectSetId,
    sourceObjectTypeId: rootProcessObject.objectTypeId,
    traversal,
  };
}

function completeHistoryMembership(
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  outputProcessObjectId: string,
  focusedProcessObjectId: string,
  base: PlatformObjectSavedSetMembershipExpression,
): PlatformObjectSavedSetMembershipExpression {
  const incomplete = incompleteMachineryHistoryMembership({ ...definition,
    logBindings: definition.logBindings.filter(binding => binding.processObjectId === focusedProcessObjectId),
  }, (processId, retention) => selectionScopeToOutput(definition, rootInputs, processId, outputProcessObjectId, retention));
  return incomplete.kind === "empty" ? base : { kind: "difference", base, subtract: incomplete };
}

function conformanceDeviationOutputMembership(
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  outputProcessObjectId: string,
  includeIncomplete = true,
): PlatformObjectSavedSetMembershipExpression {
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const processByContainerId = new Map(definition.containers.map(
    (container) => [container.id, container.processObjectId] as const
  ));
  const operands: PlatformObjectSavedSetMembershipExpression[] = [];
  for (const processObject of definition.processObjects) {
    const containerIds = new Set(definition.containers
      .filter((container) => container.processObjectId === processObject.id)
      .map((container) => container.id));
    const allowedStates = [...new Set(definition.states
      .filter((state) => containerIds.has(state.containerId))
      .map((state) => state.value))];
    if (!allowedStates.length) {
      throw new MachineryRuntimePreflightError(
        `Machinery process Object '${processObject.id}' has no states for conformance evaluation.`,
        409,
      );
    }
    operands.push(selectionScopeToOutput(
      definition,
      rootInputs,
      processObject.id,
      outputProcessObjectId,
      {
        kind: "current_property_not_in",
        afterTraversal: 0,
        objectTypeId: processObject.objectTypeId,
        propertyId: processObject.statePropertyId,
        values: allowedStates,
      },
    ));

    if (definition.mining.source === "process") continue;
    const binding = singleLogBinding(definition, processObject.id);
    if (!binding) continue;
    const allowedTransitions: Array<{ oldState: string; newState: string }> = [];
    const allowedActionTypeRids = new Set<string>();
    for (const transition of definition.transitions) {
      let touchesProcess = processByContainerId.get(transition.containerId) === processObject.id;
      for (const inputStateId of transition.inputStateIds) {
        for (const outputStateId of transition.outputStateIds) {
          const input = stateById.get(inputStateId);
          const output = stateById.get(outputStateId);
          if (!input || !output
            || !containerIds.has(input.containerId)
            || !containerIds.has(output.containerId)) continue;
          allowedTransitions.push({ oldState: input.value, newState: output.value });
          touchesProcess = true;
        }
      }
      if (
        touchesProcess
        && transition.kind === "action"
        && transition.actionTypeRid
        && binding.fields.actionTypeRid
      ) {
        allowedActionTypeRids.add(transition.actionTypeRid);
      }
    }
    operands.push(selectionScopeToOutput(
      definition,
      rootInputs,
      processObject.id,
      outputProcessObjectId,
      {
        kind: "process_conformance",
        afterTraversal: 0,
        processObjectTypeId: processObject.objectTypeId,
        logObjectTypeId: binding.logObjectTypeId,
        fields: {
          processId: binding.fields.processId,
          oldState: binding.fields.oldState,
          newState: binding.fields.newState,
          ...(binding.fields.actionTypeRid
            ? { actionTypeRid: binding.fields.actionTypeRid }
            : {}),
        },
        result: "deviating",
        allowedStates,
        allowedTransitions,
        ...(allowedActionTypeRids.size
          ? { allowedActionTypeRids: [...allowedActionTypeRids] }
          : {}),
      },
    ));
  }
  if (includeIncomplete) {
    const incomplete = incompleteMachineryHistoryMembership(definition, (processId, retention) =>
      selectionScopeToOutput(definition, rootInputs, processId, outputProcessObjectId, retention));
    if (incomplete.kind !== "empty") operands.push(incomplete);
  }
  return operands.length === 1
    ? operands[0]!
    : { kind: "union", operands };
}

function analysisMembershipExpression(
  definition: MachineryProcessDefinition,
  processObjectId: string,
  rootInputs: MachineryRuntimeRootInputSummary[],
  conformanceAvailable: boolean,
  conformanceFiltering = definition.analysis.conformanceFiltering,
): PlatformObjectSavedSetMembershipExpression {
  const base: PlatformObjectSavedSetMembershipExpression = {
    kind: "scope",
    scope: processMembershipScope(
      definition,
      processObjectId,
      rootInputs,
      `process Object '${processObjectId}'`,
    ),
  };
  if (!conformanceFiltering || !conformanceAvailable) return base;
  return {
    kind: "difference",
    base,
    subtract: conformanceDeviationOutputMembership(
      definition,
      rootInputs,
      processObjectId,
    ),
  };
}

function graphSelectionOutputMembership(
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  outputProcessObjectId: string,
  selection: NonNullable<MachineryRuntimeProcessOutputRequest["graphSelection"]>,
  nodeSelection: "current" | "ever",
  edgeSelection: "last" | "ever",
): PlatformObjectSavedSetMembershipExpression {
  if (selection.kind === "container") {
    const processObjectId = definition.containers.find(
      (container) => container.id === selection.id,
    )?.processObjectId;
    return processObjectId
      ? selectionScopeToOutput(definition, rootInputs, processObjectId, outputProcessObjectId)
      : { kind: "empty" };
  }
  if (selection.kind === "state") {
    const state = definition.states.find((candidate) => candidate.id === selection.id);
    const processObjectId = state && definition.containers.find(
      (container) => container.id === state.containerId,
    )?.processObjectId;
    if (!state || !processObjectId) return { kind: "empty" };
    if (nodeSelection === "current") {
      const processObject = definition.processObjects.find((candidate) => candidate.id === processObjectId);
      if (!processObject) return { kind: "empty" };
      return selectionScopeToOutput(definition, rootInputs, processObjectId, outputProcessObjectId, {
        kind: "current_property",
        afterTraversal: 0,
        objectTypeId: processObject.objectTypeId,
        propertyId: processObject.statePropertyId,
        values: [state.value],
      });
    }
    const binding = singleLogBinding(definition, processObjectId);
    if (!binding) return { kind: "empty" };
    return selectionScopeToOutput(definition, rootInputs, processObjectId, outputProcessObjectId, {
      kind: "process_log",
      afterTraversal: 0,
      processObjectTypeId: processObjectTypeId(definition, processObjectId),
      logObjectTypeId: binding.logObjectTypeId,
      fields: {
        processId: binding.fields.processId,
        oldState: binding.fields.oldState,
        newState: binding.fields.newState,
        timestamp: binding.fields.timestamp,
        ...(binding.fields.actionTypeRid ? { actionTypeRid: binding.fields.actionTypeRid } : {}),
      },
      occurrence: "ever",
      states: [state.value],
    });
  }
  const transition = definition.transitions.find((candidate) => candidate.id === selection.id);
  if (!transition) return { kind: "empty" };
  const transitionActionTypeRid = transition.kind === "action"
    ? transition.actionTypeRid
    : undefined;
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const processByStateId = new Map(definition.states.flatMap((state) => {
    const processObjectId = definition.containers.find(
      (container) => container.id === state.containerId,
    )?.processObjectId;
    return processObjectId ? [[state.id, processObjectId] as const] : [];
  }));
  const pairsByProcess = new Map<string, Array<{ oldState: string; newState: string }>>();
  for (const inputStateId of transition.inputStateIds) {
    for (const outputStateId of transition.outputStateIds) {
      const processObjectId = processByStateId.get(inputStateId);
      if (!processObjectId || processObjectId !== processByStateId.get(outputStateId)) continue;
      const oldState = stateById.get(inputStateId)?.value;
      const newState = stateById.get(outputStateId)?.value;
      if (!oldState || !newState) continue;
      pairsByProcess.set(processObjectId, [
        ...(pairsByProcess.get(processObjectId) ?? []),
        { oldState, newState },
      ]);
    }
  }
  const candidateProcessIds = new Set([
    ...pairsByProcess.keys(),
    ...(transitionActionTypeRid
      ? definition.logBindings
          .filter((binding) => binding.fields.actionTypeRid)
          .map((binding) => binding.processObjectId)
      : []),
  ]);
  const operands = [...candidateProcessIds].flatMap((processObjectId) => {
    const binding = singleLogBinding(definition, processObjectId);
    if (!binding) return [];
    return [selectionScopeToOutput(definition, rootInputs, processObjectId, outputProcessObjectId, {
      kind: "process_log",
      afterTraversal: 0,
      processObjectTypeId: processObjectTypeId(definition, processObjectId),
      logObjectTypeId: binding.logObjectTypeId,
      fields: {
        processId: binding.fields.processId,
        oldState: binding.fields.oldState,
        newState: binding.fields.newState,
        timestamp: binding.fields.timestamp,
        ...(binding.fields.actionTypeRid ? { actionTypeRid: binding.fields.actionTypeRid } : {}),
      },
      occurrence: edgeSelection,
      ...(pairsByProcess.get(processObjectId)?.length
        ? { transitions: pairsByProcess.get(processObjectId) }
        : {}),
      ...(transitionActionTypeRid && binding.fields.actionTypeRid
        ? { actionTypeRids: [transitionActionTypeRid] }
        : {}),
    })];
  });
  if (!operands.length) return { kind: "empty" };
  return operands.length === 1 ? operands[0]! : { kind: "union", operands };
}

function pathSelectionOutputMembership(
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  outputProcessObjectId: string,
  focusedProcessObjectId: string,
  paths: string[][],
): PlatformObjectSavedSetMembershipExpression {
  const binding = singleLogBinding(definition, focusedProcessObjectId);
  if (!binding?.fields.path) {
    throw new MachineryRuntimePreflightError(
      `Machinery focused process '${focusedProcessObjectId}' requires a path field binding.`,
      409,
    );
  }
  const normalized = paths.map((path, index) => {
    if (!Array.isArray(path) || !path.length || path.some((state) => typeof state !== "string" || !state.trim())) {
      throw new MachineryRuntimePreflightError(`Machinery selectedPaths[${index}] is invalid.`);
    }
    return path.map((state) => state.trim());
  });
  const selected = selectionScopeToOutput(definition, rootInputs, focusedProcessObjectId, outputProcessObjectId, {
    kind: "process_path",
    afterTraversal: 0,
    processObjectTypeId: processObjectTypeId(definition, focusedProcessObjectId),
    logObjectTypeId: binding.logObjectTypeId,
    fields: {
      processId: binding.fields.processId,
      timestamp: binding.fields.timestamp,
      path: binding.fields.path,
      ...(binding.fields.historyComplete ? { historyComplete: binding.fields.historyComplete } : {}),
    },
    paths: normalized,
  });
  return completeHistoryMembership(definition, rootInputs, outputProcessObjectId, focusedProcessObjectId, selected);
}

function durationSelectionOutputMembership(
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  outputProcessObjectId: string,
  focusedProcessObjectId: string,
  ranges: Array<{ minInclusive: number; maxExclusive?: number }>,
  graphSelection?: NonNullable<MachineryRuntimeProcessOutputRequest["graphSelection"]>,
): PlatformObjectSavedSetMembershipExpression {
  const binding = singleLogBinding(definition, focusedProcessObjectId);
  const durationProperty = binding ? machineryDurationProperty(binding, graphSelection) : undefined;
  if (!binding || !durationProperty) {
    throw new MachineryRuntimePreflightError(
      `Machinery focused process '${focusedProcessObjectId}' requires a duration field binding.`,
      409,
    );
  }
  if (ranges.some((range) => !Number.isFinite(range.minInclusive)
    || range.minInclusive < 0
    || (range.maxExclusive !== undefined && (
      !Number.isFinite(range.maxExclusive) || range.maxExclusive <= range.minInclusive
    )))) {
    throw new MachineryRuntimePreflightError("Machinery duration ranges are invalid.");
  }
  const eventScope = durationEventScope(definition, focusedProcessObjectId, graphSelection);
  return selectionScopeToOutput(definition, rootInputs, focusedProcessObjectId, outputProcessObjectId, {
    kind: "process_duration",
    afterTraversal: 0,
    processObjectTypeId: processObjectTypeId(definition, focusedProcessObjectId),
    logObjectTypeId: binding.logObjectTypeId,
    fields: {
      processId: binding.fields.processId,
      oldState: binding.fields.oldState,
      newState: binding.fields.newState,
      timestamp: binding.fields.timestamp,
      durationMillis: durationProperty,
      ...(binding.fields.actionTypeRid ? { actionTypeRid: binding.fields.actionTypeRid } : {}),
    },
    ranges,
    ...(eventScope?.oldStates?.length ? binding.fields.stateDurationMillis && graphSelection?.kind === "state"
      ? { newStates: eventScope.oldStates } : { oldStates: eventScope.oldStates } : {}),
    ...(eventScope?.transitions?.length ? { transitions: eventScope.transitions } : {}),
    ...(eventScope?.actionTypeRids?.length ? { actionTypeRids: eventScope.actionTypeRids } : {}),
  });
}

function durationEventScope(
  definition: MachineryProcessDefinition,
  focusedProcessObjectId: string,
  selection?: NonNullable<MachineryRuntimeProcessOutputRequest["graphSelection"]>,
): Pick<
  Extract<PlatformObjectSavedSetMembershipRetention, { kind: "process_duration" }>,
  "oldStates" | "transitions" | "actionTypeRids"
> | null {
  if (!selection) return null;
  if (selection.kind === "state") {
    const state = definition.states.find((candidate) => candidate.id === selection.id);
    const processObjectId = state && definition.containers.find(
      (container) => container.id === state.containerId,
    )?.processObjectId;
    return state && processObjectId === focusedProcessObjectId
      ? { oldStates: [state.value] }
      : null;
  }
  if (selection.kind !== "transition") return null;
  const transition = definition.transitions.find((candidate) => candidate.id === selection.id);
  if (!transition) return null;
  const transitionActionTypeRid = transition.kind === "action"
    ? transition.actionTypeRid
    : undefined;
  const states = new Map(definition.states.map((state) => [state.id, state]));
  const focusedContainerIds = new Set(definition.containers
    .filter((container) => container.processObjectId === focusedProcessObjectId)
    .map((container) => container.id));
  const pairs = transition.inputStateIds.flatMap((inputId) =>
    transition.outputStateIds.flatMap((outputId) => {
      const input = states.get(inputId);
      const output = states.get(outputId);
      return input && output
        && focusedContainerIds.has(input.containerId)
        && focusedContainerIds.has(output.containerId)
        ? [{ oldState: input.value, newState: output.value }]
        : [];
    })
  );
  return {
    ...(pairs.length ? { transitions: pairs } : {}),
    ...(transitionActionTypeRid ? { actionTypeRids: [transitionActionTypeRid] } : {}),
  };
}

function durationLogFilterExpression(
  definition: MachineryProcessDefinition,
  focusedProcessObjectId: string,
  binding: MachineryProcessLogBinding,
  selection?: NonNullable<MachineryRuntimeExploreRequest["graphSelection"]>,
): PlatformObjectFilterExpression | undefined {
  const scope = durationEventScope(definition, focusedProcessObjectId, selection);
  if (!scope) return undefined;
  const clauses: PlatformObjectFilterExpression[] = [
    ...(scope.oldStates ?? []).map((value) => ({
      kind: "property" as const,
      propertyId: binding.fields.stateDurationMillis && selection?.kind === "state" ? binding.fields.newState : binding.fields.oldState,
      operator: "equals" as const,
      value,
    })),
    ...(scope.transitions ?? []).map((transition) => ({
      kind: "group" as const,
      operator: "and" as const,
      clauses: [
        {
          kind: "property" as const,
          propertyId: binding.fields.oldState,
          operator: "equals" as const,
          value: transition.oldState,
        },
        {
          kind: "property" as const,
          propertyId: binding.fields.newState,
          operator: "equals" as const,
          value: transition.newState,
        },
      ],
    })),
    ...(binding.fields.actionTypeRid ? (scope.actionTypeRids ?? []).map((value) => ({
      kind: "property" as const,
      propertyId: binding.fields.actionTypeRid!,
      operator: "equals" as const,
      value,
    })) : []),
  ];
  if (!clauses.length) return undefined;
  return clauses.length === 1 ? clauses[0] : {
    kind: "group",
    operator: "or",
    clauses,
  };
}

function machineryPathStates(value: unknown): string[] | null {
  if (Array.isArray(value) && value.length
    && value.every((state) => typeof state === "string" && state.trim())) {
    return value.map((state) => String(state).trim());
  }
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && parsed.length
      && parsed.every((state) => typeof state === "string" && state.trim())
      ? parsed.map((state) => String(state).trim())
      : null;
  } catch {
    return null;
  }
}

function aggregationRangeLabel(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.label === "string" && record.label.trim()) return record.label;
  const min = finiteMetricValue(record.min);
  const max = finiteMetricValue(record.max);
  return min !== null && max !== null ? `${min}:${max}` : null;
}

function formatDurationHours(milliseconds: number): string {
  const hours = milliseconds / 3_600_000;
  return `${hours >= 10 ? Math.round(hours) : Number(hours.toFixed(1))}h`;
}

function requiredFocusedProcessObjectId(
  definition: MachineryProcessDefinition,
  request: MachineryRuntimeProcessOutputRequest,
): string {
  const focused = request.focusedProcessObjectId?.trim();
  if (!focused || !definition.processObjects.some((candidate) => candidate.id === focused)) {
    throw new MachineryRuntimePreflightError(
      "Machinery path and duration selection require a valid focusedProcessObjectId.",
    );
  }
  return focused;
}

function selectionScopeToOutput(
  definition: MachineryProcessDefinition,
  rootInputs: MachineryRuntimeRootInputSummary[],
  selectedProcessObjectId: string,
  outputProcessObjectId: string,
  retention?: PlatformObjectSavedSetMembershipRetention,
): PlatformObjectSavedSetMembershipExpression {
  const selected = processMembershipScope(
    definition,
    selectedProcessObjectId,
    rootInputs,
    `graph selection '${selectedProcessObjectId}'`,
  );
  const output = processMembershipScope(
    definition,
    outputProcessObjectId,
    rootInputs,
    `process output '${outputProcessObjectId}'`,
  );
  if (selected.sourceObjectSetId !== output.sourceObjectSetId
    || selected.sourceObjectTypeId !== output.sourceObjectTypeId) {
    return { kind: "empty" };
  }
  const reverse = [...selected.traversal].reverse().map(reverseMembershipTraversal);
  return {
    kind: "scope",
    scope: {
      sourceObjectSetId: selected.sourceObjectSetId,
      sourceObjectTypeId: selected.sourceObjectTypeId,
      traversal: [...selected.traversal, ...reverse, ...output.traversal],
      ...(retention ? {
        retention: {
          ...retention,
          afterTraversal: selected.traversal.length,
        },
      } : {}),
    },
  };
}

function reverseMembershipTraversal(
  traversal: PlatformObjectSavedSetMembershipTraversal,
): PlatformObjectSavedSetMembershipTraversal {
  return {
    sourceObjectTypeId: traversal.targetObjectTypeId,
    targetObjectTypeId: traversal.sourceObjectTypeId,
    linkTypeId: traversal.linkTypeId,
    direction: traversal.direction === "outgoing" ? "incoming" : "outgoing",
  };
}

function singleLogBinding(
  definition: MachineryProcessDefinition,
  processObjectId: string,
): MachineryProcessLogBinding | null {
  const bindings = definition.logBindings.filter((binding) =>
    binding.processObjectId === processObjectId
  );
  return bindings.length === 1 ? bindings[0]! : null;
}

function machineryRuntimeExploreCapabilities(
  binding: MachineryProcessLogBinding | null,
  selection?: MachineryRuntimeExploreRequest["graphSelection"],
): MachineryRuntimeExploreResponse["capabilities"] {
  if (!binding) {
    return {
      paths: { available: false, reason: "no_log_binding" },
      duration: { available: false, reason: "no_log_binding" },
    };
  }
  return {
    paths: !binding.fields.path
      ? { available: false, reason: "missing_path" }
      : !binding.fields.latest
        ? { available: false, reason: "missing_is_latest" }
        : { available: true },
    duration: machineryDurationProperty(binding, selection)
      ? { available: true }
      : { available: false, reason: "missing_duration" },
  };
}

function processObjectTypeId(
  definition: MachineryProcessDefinition,
  processObjectId: string,
): string {
  const objectTypeId = definition.processObjects.find((candidate) =>
    candidate.id === processObjectId
  )?.objectTypeId;
  if (!objectTypeId) {
    throw new MachineryRuntimePreflightError(
      `Machinery process Object '${processObjectId}' has no Ontology binding.`,
      409,
    );
  }
  return objectTypeId;
}

async function aggregateScoped(
  objects: PlatformObjectService,
  context: MachineryRuntimePreflightContext,
  membership: PlatformObjectSavedSetMembershipExpression,
  aggregation: PlatformObjectAggregationRequest,
  targetIdentity: PlatformObjectSavedSetMembershipAggregationRequest["targetIdentity"],
): Promise<PlatformObjectAggregationResponse> {
  if (!objects.aggregateBySavedObjectSetMembership) {
    throw new MachineryRuntimePreflightError(
      "Server-side Saved ObjectSet membership aggregation is required for Machinery runtime.",
      503,
    );
  }
  return objects.aggregateBySavedObjectSetMembership({
    membership,
    targetIdentity,
    aggregation: {
      ...aggregation,
      projectId: context.projectId,
      scope: "project",
    },
  }, context.objectAccess);
}

async function aggregateGlobal(
  objects: PlatformObjectService,
  context: MachineryRuntimePreflightContext,
  aggregation: PlatformObjectAggregationRequest,
): Promise<PlatformObjectAggregationResponse> {
  if (!objects.aggregate) {
    throw new MachineryRuntimePreflightError(
      "Server-side Ontology aggregation is required for Machinery process mining.",
      503,
    );
  }
  return objects.aggregate({
    ...aggregation,
    projectId: context.projectId,
    scope: "project",
  }, context.objectAccess);
}

function machineryRuntimeRequestKey(
  kind: "analyze" | "explore",
  context: MachineryRuntimePreflightContext,
  request: MachineryRuntimeAnalysisRequest | MachineryRuntimeExploreRequest,
): string {
  return JSON.stringify({
    kind,
    projectId: context.projectId,
    machineryResourceId: context.machineryResourceId,
    organizationId: context.objectAccess.organizationId,
    spaceId: context.objectAccess.spaceId,
    principal: context.objectAccess.principal,
    request,
  });
}

function runtimeMiningSettings(
  definition: MachineryMiningSettings,
  requested?: MachineryMiningSettings,
): MachineryMiningSettings {
  const mining = requested ?? definition;
  if (!mining || !["process", "log", "both"].includes(mining.source)) {
    throw new MachineryRuntimePreflightError("Machinery mining source is invalid.");
  }
  if (!["states", "transitions", "both"].includes(mining.include)) {
    throw new MachineryRuntimePreflightError("Machinery mining element selection is invalid.");
  }
  if (mining.source === "process" && mining.include !== "states") {
    throw new MachineryRuntimePreflightError(
      "Process Objects expose only current states; transition mining requires Process Logs.",
    );
  }
  if (mining.thresholdMode !== "cumulative"
    || !Number.isFinite(mining.threshold)
    || mining.threshold < 0
    || mining.threshold > 100
    || !Array.isArray(mining.excludedElementIds)
    || mining.excludedElementIds.some((id) => typeof id !== "string" || !id.trim())) {
    throw new MachineryRuntimePreflightError("Machinery mining filters are invalid.");
  }
  return {
    source: mining.source,
    include: mining.include,
    thresholdMode: "cumulative",
    threshold: mining.threshold,
    excludedElementIds: [...new Set(mining.excludedElementIds.map((id) => id.trim()))],
  };
}

function applyRuntimeMiningThreshold<Item extends { count: number; percentage: number }>(
  items: Item[],
  threshold: number,
): Item[] {
  const limit = Math.max(0, Math.min(100, threshold)) / 100;
  if (limit <= 0) return [];
  if (limit >= 1) return items;
  let cumulative = 0;
  return items.filter((item) => {
    if (cumulative >= limit) return false;
    cumulative += item.percentage;
    return true;
  });
}

function incrementCount(map: Map<string, number>, key: string, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value);
}

function sumCounts(map: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const value of map.values()) total += value;
  return total;
}

function splitTransitionKey(key: string): [string, string, string] {
  const [processObjectId = "", fromState = "", toState = ""] = key.split("\0");
  return [processObjectId, fromState, toState];
}
