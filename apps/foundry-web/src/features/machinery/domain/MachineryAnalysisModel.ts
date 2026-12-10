import type {
  MachineryGraphSelection,
  MachineryMetricView,
  MachineryProcessDefinition,
  MachineryProcessLogEvent,
  MachineryProcessObservation,
} from "#shared/machinery";

export type MachineryPathSummary = {
  id: string;
  states: string[];
  count: number;
  percentage: number;
  processIds: string[];
};

export type MachineryDurationBucket = {
  label: string;
  minMillis: number;
  maxMillis: number;
  count: number;
  processIds: string[];
};

export type MachineryConformanceSummary = {
  conforming: number;
  deviating: number;
  deviatingProcessIds: string[];
  unknown?: number;
  unknownProcessIds?: string[];
};

export type MachineryAnalysisPopulation = {
  conformance: MachineryConformanceSummary;
  metricEvents: MachineryProcessLogEvent[];
  metricProcessObservations: MachineryProcessObservation[];
  visibleEvents: MachineryProcessLogEvent[];
  visibleProcessObservations: MachineryProcessObservation[];
  outputBaselineProcessIds: string[];
};

const MACHINERY_METRIC_COLORS = {
  blue: "#2d72d2",
  green: "#238551",
  orange: "#c87619",
  red: "#cd4246",
  violet: "#7961db",
} as const;

export function machineryPathSummaries(events: readonly MachineryProcessLogEvent[]): MachineryPathSummary[] {
  const grouped = groupByProcess(events);
  const paths = new Map<string, { states: string[]; processIds: string[] }>();
  let eligibleProcesses = 0;
  for (const [processId, processEvents] of grouped) {
    if (processEvents.some(event => event.historyComplete === false)
      || new Set(processEvents.map(event => event.historySegmentId)).size !== 1) continue;
    eligibleProcesses += 1;
    const states = ordered(processEvents).map((event) => event.newState);
    const key = states.join("\u0000");
    const current = paths.get(key) ?? { states, processIds: [] };
    const rootProcessId = processEvents[0]?.rootProcessId;
    if (rootProcessId) current.processIds.push(rootProcessId);
    paths.set(key, current);
  }
  const total = Math.max(1, eligibleProcesses);
  return [...paths.entries()].map(([id, item]) => ({
    id,
    states: item.states,
    count: item.processIds.length,
    percentage: item.processIds.length / total,
    processIds: unique(item.processIds)
  })).sort((left, right) => right.count - left.count || left.id.localeCompare(right.id));
}

export function machineryDurationDistribution(
  events: readonly MachineryProcessLogEvent[],
  buckets = 6,
  options: {
    definition?: MachineryProcessDefinition;
    selection?: MachineryGraphSelection;
  } = {},
): MachineryDurationBucket[] {
  const samples = durationSamples(events, options);
  if (!samples.length) return [];
  const maximum = Math.max(...samples.map((item) => item.duration), 1);
  const width = Math.max(1, Math.ceil(maximum / buckets));
  return Array.from({ length: buckets }, (_, index) => {
    const minMillis = index * width;
    const maxMillis = index === buckets - 1 ? Number.POSITIVE_INFINITY : (index + 1) * width;
    const members = new Set(
      samples
        .filter((item) => item.duration >= minMillis && item.duration < maxMillis)
        .map((item) => item.processId),
    );
    return {
      label: index === buckets - 1
        ? `${formatHours(minMillis)}+`
        : `${formatHours(minMillis)}–${formatHours(maxMillis)}`,
      minMillis,
      maxMillis,
      count: members.size,
      processIds: [...members]
    };
  });
}

type MachineryDurationSample = {
  processId: string;
  duration: number;
};

/**
 * Mirrors the Machinery runtime duration contract: every log row contributes
 * duration configured by the project. State interval bindings use newState;
 * incoming transition durations use oldState. A selected transition requires
 * a transition duration binding and matches its state pair or action RID. Process ids are
 * de-duplicated per bucket, matching the server's cardinality aggregation.
 */
function durationSamples(
  events: readonly MachineryProcessLogEvent[],
  options: {
    definition?: MachineryProcessDefinition;
    selection?: MachineryGraphSelection;
  },
): MachineryDurationSample[] {
  const stateSelection = options.selection?.kind === "state" && options.definition
    ? selectedStateDuration(options.definition, options.selection.id)
    : null;
  const transitionSelection = options.selection?.kind === "transition" && options.definition
    ? selectedTransitionDuration(options.definition, options.selection.id)
    : null;
  if (options.selection?.kind === "state" && !stateSelection) return [];
  if (options.selection?.kind === "transition" && !transitionSelection) return [];
  const samples: MachineryDurationSample[] = [];
  for (const processEvents of groupByProcess(events).values()) {
    const values = ordered(processEvents);
    values.forEach((event, index) => {
      const candidate = values[index - 1];
      const previous = candidate?.historySegmentId === event.historySegmentId ? candidate : undefined;
      const transitionDuration = finiteDuration(event.transitionDurationMillis)
        ?? inferredDuration(event.timestamp, previous?.timestamp);
      const stateInterval = !transitionSelection && options.definition?.logBindings.some(binding =>
        binding.processObjectId === event.processObjectId && Boolean(binding.fields.stateDurationMillis));
      if (!event.rootProcessId) return;
      if (stateSelection && (!stateSelection.processObjectId
        || event.processObjectId !== stateSelection.processObjectId
        || (stateInterval ? event.newState : event.oldState) !== stateSelection.stateValue)) return;
      if (transitionSelection && transitionSelection.processObjectId
        && event.processObjectId !== transitionSelection.processObjectId) return;
      if (transitionSelection && !transitionSelection.matches(event)) return;
      if (transitionSelection && options.definition?.logBindings.some(binding =>
        binding.processObjectId === event.processObjectId && binding.fields.stateDurationMillis && !binding.fields.durationMillis)) return;
      const duration = stateInterval ? finiteDuration(event.stateDurationMillis) : transitionDuration;
      if (duration === undefined) return;
      samples.push({ processId: event.rootProcessId, duration });
    });
  }
  return samples;
}

function selectedStateDuration(
  definition: MachineryProcessDefinition,
  stateId: string,
): { processObjectId?: string; stateValue: string } | null {
  const state = definition.states.find((candidate) => candidate.id === stateId);
  if (!state) return null;
  return {
    processObjectId: definition.containers.find(
      (container) => container.id === state.containerId,
    )?.processObjectId,
    stateValue: state.value,
  };
}

function selectedTransitionDuration(
  definition: MachineryProcessDefinition,
  transitionId: string,
): {
  processObjectId?: string;
  matches: (event: MachineryProcessLogEvent) => boolean;
} | null {
  const transition = definition.transitions.find((candidate) => candidate.id === transitionId);
  if (!transition) return null;
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const processObjectId = processObjectByContainer.get(transition.containerId);
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const pairs = new Set(
    transition.inputStateIds.flatMap((inputId) => transition.outputStateIds.flatMap((outputId) => {
      const input = stateById.get(inputId);
      const output = stateById.get(outputId);
      return input && output && processObjectByContainer.get(input.containerId) === processObjectByContainer.get(output.containerId)
        ? [`${input.value}\u0000${output.value}`]
        : [];
    })),
  );
  return {
    processObjectId,
    matches: (event) => (
      (transition.kind === "action" && Boolean(transition.actionTypeRid)
        && event.actionTypeRid === transition.actionTypeRid)
      || (Boolean(event.oldState) && pairs.has(`${event.oldState}\u0000${event.newState}`))
    ),
  };
}

function finiteDuration(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function inferredDuration(endTimestamp: string | undefined, startTimestamp: string | undefined): number | undefined {
  if (!endTimestamp || !startTimestamp) return undefined;
  const duration = Date.parse(endTimestamp) - Date.parse(startTimestamp);
  return Number.isFinite(duration) && duration >= 0 ? duration : undefined;
}

export function machineryStateMetric(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  stateValue: string,
  processObservations: readonly MachineryProcessObservation[] = [],
): number {
  return machineryStateMetricMatrix(
    definition,
    events,
    processObservations,
  ).get(definition.analysis.activeMetricViewId)?.get(
    definition.states.find((state) => state.value === stateValue)?.id ?? stateValue,
  ) ?? 0;
}

/** Aggregates every configured node metric in one bounded pass over process data. */
export function machineryStateMetricMatrix(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  processObservations: readonly MachineryProcessObservation[] = [],
): Map<string, Map<string, number>> {
  const stateIdByProcessValue = machineryStateIdByProcessValue(definition);
  const historicalProcesses = new Map<string, Set<string>>();
  const historicalDurations = new Map<string, { count: number; total: number }>();
  for (const event of events) {
    const stateId = stateIdByProcessValue.get(stateKey(event.processObjectId, event.newState));
    if (!stateId) continue;
    const processIds = historicalProcesses.get(stateId) ?? new Set<string>();
    processIds.add(processInstanceKey(event.processObjectId, event.processId));
    historicalProcesses.set(stateId, processIds);
    if (event.stateDurationMillis !== undefined) {
      const duration = historicalDurations.get(stateId) ?? { count: 0, total: 0 };
      duration.count += 1;
      duration.total += event.stateDurationMillis;
      historicalDurations.set(stateId, duration);
    }
  }
  const currentCounts = countByValue(
    [...currentProcessStates(definition, events, processObservations).values()].flatMap((current) => {
      const stateId = stateIdByProcessValue.get(stateKey(current.processObjectId, current.state));
      return stateId ? [stateId] : [];
    }),
  );
  const currentDurations = new Map<string, { count: number; total: number }>();
  let now = 0;
  for (const event of events) {
    const timestamp = Date.parse(event.timestamp);
    if (Number.isFinite(timestamp)) now = Math.max(now, timestamp);
  }
  for (const processEvents of groupByProcess(events).values()) {
    const current = ordered(processEvents).at(-1);
    if (!current) continue;
    const stateId = stateIdByProcessValue.get(stateKey(current.processObjectId, current.newState));
    if (!stateId) continue;
    const currentTimestamp = Date.parse(current.timestamp);
    if (!Number.isFinite(currentTimestamp)) continue;
    const duration = currentDurations.get(stateId) ?? { count: 0, total: 0 };
    duration.count += 1;
    duration.total += Math.max(0, now - currentTimestamp);
    currentDurations.set(stateId, duration);
  }
  const stateIds = new Set([
    ...definition.states.map((state) => state.id),
    ...historicalProcesses.keys(),
    ...currentCounts.keys(),
  ]);
  return new Map(definition.analysis.metricViews.map((view) => {
    const values = new Map<string, number>();
    for (const stateId of stateIds) {
      if (view.nodeMetric === "historical-count") {
        values.set(stateId, historicalProcesses.get(stateId)?.size ?? 0);
      } else if (view.nodeMetric === "current-count") {
        values.set(stateId, currentCounts.get(stateId) ?? 0);
      } else if (view.nodeMetric === "historical-duration") {
        values.set(stateId, averageAggregate(historicalDurations.get(stateId)));
      } else {
        values.set(stateId, averageAggregate(currentDurations.get(stateId)));
      }
    }
    return [view.id, values];
  }));
}

export function machineryTransitionMetric(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  transitionId: string,
): number | null {
  const view = definition.analysis.metricViews.find(
    (candidate) => candidate.id === definition.analysis.activeMetricViewId,
  );
  if (!view?.edgeMetric) return null;
  const matching = matchingTransitionOccurrences(definition, events, transitionId);
  if (!matching) return null;
  if (view.edgeMetric === "transition-count") return matching.length;
  const durations = matching.map((occurrence) => occurrence.transitionDurationMillis);
  if (!durations.length) return 0;
  const sorted = [...durations].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function machineryTransitionFrequency(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  transitionId: string,
): number {
  return matchingTransitionOccurrences(definition, events, transitionId)?.length ?? 0;
}

export function machineryMetricConditionalColor(
  view: MachineryMetricView,
  value: number,
): string | undefined {
  const rule = view.conditionalColoring?.find((candidate) => {
    if (candidate.operator === "gt") return value > candidate.threshold;
    if (candidate.operator === "gte") return value >= candidate.threshold;
    if (candidate.operator === "lt") return value < candidate.threshold;
    if (candidate.operator === "lte") return value <= candidate.threshold;
    return value === candidate.threshold;
  });
  return rule ? MACHINERY_METRIC_COLORS[rule.color] : undefined;
}

export function formatMachineryMetricValue(
  view: MachineryMetricView,
  value: number,
  target: "node" | "edge" = "node",
): string {
  const metric = target === "node" ? view.nodeMetric : view.edgeMetric;
  const style = view.format?.style === "automatic" || !view.format
    ? metric?.includes("duration") ? "duration" : "number"
    : view.format.style;
  const decimals = view.format?.decimals ?? (style === "duration" ? 1 : 0);
  if (style === "duration") {
    const hours = value / 3_600_000;
    return Math.abs(hours) >= 24
      ? `${(hours / 24).toFixed(decimals)}d`
      : `${hours.toFixed(decimals)}h`;
  }
  return new Intl.NumberFormat("en", {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
    notation: view.format?.compact ? "compact" : "standard",
  }).format(value);
}

export function machineryConformance(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  processObservations: readonly MachineryProcessObservation[] = [],
): MachineryConformanceSummary {
  const stateIdByProcessValue = machineryStateIdByProcessValue(definition);
  const transitions = new Set<string>();
  const actionTypeRidsByProcessObject = new Map<string, Set<string>>();
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  for (const transition of definition.transitions) for (const input of transition.inputStateIds) for (const output of transition.outputStateIds) {
    const inputState = stateById.get(input);
    const outputState = stateById.get(output);
    const processObjectId = processObjectByContainer.get(transition.containerId);
    if (inputState && outputState && processObjectId) {
      transitions.add(transitionKey(processObjectId, inputState.value, outputState.value));
    }
    if (transition.kind === "action" && transition.actionTypeRid) {
      const touchedProcessObjectIds = new Set<string>([
        ...(processObjectId ? [processObjectId] : []),
        ...(inputState
          ? [processObjectByContainer.get(inputState.containerId)]
          : []),
        ...(outputState
          ? [processObjectByContainer.get(outputState.containerId)]
          : []),
      ].filter((processObjectId): processObjectId is string => Boolean(processObjectId)));
      for (const touchedProcessObjectId of touchedProcessObjectIds) {
        const actionTypeRids = actionTypeRidsByProcessObject.get(touchedProcessObjectId)
          ?? new Set<string>();
        actionTypeRids.add(transition.actionTypeRid);
        actionTypeRidsByProcessObject.set(touchedProcessObjectId, actionTypeRids);
      }
    }
  }
  const deviatingProcessIds = new Set([...groupByProcess(events)].flatMap(([, items]) => {
    const deviates = ordered(items).some((event) =>
      !stateIdByProcessValue.has(stateKey(event.processObjectId, event.newState))
      || Boolean(
        event.oldState
        && !transitions.has(transitionKey(event.processObjectId, event.oldState, event.newState))
        && !(event.actionTypeRid
          && actionTypeRidsByProcessObject.get(event.processObjectId)?.has(event.actionTypeRid)),
      ),
    );
    return deviates && items[0]?.rootProcessId ? [items[0].rootProcessId] : [];
  }));
  for (const observation of processObservations) {
    if (!stateIdByProcessValue.has(stateKey(observation.processObjectId, observation.state))) {
      deviatingProcessIds.add(observation.rootProcessId);
    }
  }
  const allProcessIds = unique([
    ...events.map((event) => event.rootProcessId),
    ...processObservations.map((observation) => observation.rootProcessId),
  ]);
  const unknownProcessIds = new Set<string>();
  if (definition.mining.source !== "process") {
    const histories = groupByProcess(events);
    const historyProcessKeys = new Set(events.map(event => processInstanceKey(event.processObjectId, event.processId)));
    for (const items of histories.values()) {
      const binding = definition.logBindings.find(item => item.processObjectId === items[0]?.processObjectId);
      if (items.some(event => binding?.fields.historyComplete ? event.historyComplete !== true : event.historyComplete === false)
        || new Set(items.map(event => event.historySegmentId)).size !== 1
        || (binding?.fields.historySegmentId && items.some(event => !event.historySegmentId?.trim()))) {
        if (items[0]?.rootProcessId) unknownProcessIds.add(items[0].rootProcessId);
      }
    }
    for (const observation of processObservations) {
      if (definition.logBindings.some(binding => binding.processObjectId === observation.processObjectId && binding.fields.historyComplete)
        && !historyProcessKeys.has(processInstanceKey(observation.processObjectId, observation.processId))) {
        unknownProcessIds.add(observation.rootProcessId);
      }
    }
  }
  for (const processId of deviatingProcessIds) unknownProcessIds.delete(processId);
  return {
    conforming: allProcessIds.length - deviatingProcessIds.size - unknownProcessIds.size,
    deviating: deviatingProcessIds.size,
    deviatingProcessIds: [...deviatingProcessIds],
    unknown: unknownProcessIds.size,
    unknownProcessIds: [...unknownProcessIds],
  };
}

/**
 * Applies Machinery's conformance contract once for metrics, graph visibility,
 * and ObjectSet output. Deviation visibility never silently changes metrics or
 * output membership.
 */
export function machineryAnalysisPopulation(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  processObservations: readonly MachineryProcessObservation[] = [],
): MachineryAnalysisPopulation {
  const conformance = machineryConformance(definition, events, processObservations);
  const excluded = new Set([...conformance.deviatingProcessIds, ...(conformance.unknownProcessIds ?? [])]);
  const conformingEvents = events.filter((event) => !excluded.has(event.rootProcessId));
  const conformingProcessObservations = processObservations.filter(
    (observation) => !excluded.has(observation.rootProcessId),
  );
  const metricEvents = definition.analysis.conformanceFiltering
    ? conformingEvents
    : [...events];
  const metricProcessObservations = definition.analysis.conformanceFiltering
    ? conformingProcessObservations
    : [...processObservations];
  const visibleEvents = definition.analysis.showDeviations
    ? [...events]
    : metricEvents;
  const visibleProcessObservations = definition.analysis.showDeviations
    ? [...processObservations]
    : metricProcessObservations;
  const outputBaselineProcessIds = unique(
    (definition.analysis.conformanceFiltering
      && !definition.analysis.includeDeviationsInOutput
      ? [
          ...conformingEvents.map((event) => event.rootProcessId),
          ...conformingProcessObservations.map((observation) => observation.rootProcessId),
        ]
      : [
          ...events.map((event) => event.rootProcessId),
          ...processObservations.map((observation) => observation.rootProcessId),
        ]
    ),
  );
  return {
    conformance,
    metricEvents,
    metricProcessObservations,
    visibleEvents,
    visibleProcessObservations,
    outputBaselineProcessIds,
  };
}

/** Projects the configured graph for root-process focus and subprocess toggles. */
export function machineryDisplayDefinition(
  definition: MachineryProcessDefinition,
): MachineryProcessDefinition {
  const focusedContainerId = definition.layout.focusedContainerId;
  if (!focusedContainerId && definition.analysis.showSubprocesses) {
    return definition;
  }
  const includedContainerIds = focusedContainerId
    ? definition.analysis.showSubprocesses
      ? descendantContainerIds(definition, focusedContainerId)
      : new Set([focusedContainerId])
    : new Set(
        definition.containers
          .filter((container) => !container.parentContainerId)
          .map((container) => container.id),
      );
  const containers = definition.containers.filter((container) =>
    includedContainerIds.has(container.id),
  );
  const states = definition.states.filter((state) =>
    includedContainerIds.has(state.containerId),
  );
  const stateIds = new Set(states.map((state) => state.id));
  const transitions = definition.transitions.filter(
    (transition) =>
      includedContainerIds.has(transition.containerId)
      && transition.inputStateIds.every((id) => stateIds.has(id))
      && transition.outputStateIds.every((id) => stateIds.has(id)),
  );
  const stateById = new Map(states.map((state) => [state.id, state]));
  const implicitSubprocessTransitions = definition.containers.flatMap((container) => {
    if (
      includedContainerIds.has(container.id)
      || !container.parentContainerId
      || !includedContainerIds.has(container.parentContainerId)
      || !container.implicitTransition
    ) return [];
    const inputStates = container.implicitTransition.inputStateIds
      .map((id) => stateById.get(id))
      .filter((state) => Boolean(state));
    const outputStates = container.implicitTransition.outputStateIds
      .map((id) => stateById.get(id))
      .filter((state) => Boolean(state));
    if (!inputStates.length || !outputStates.length) return [];
    const points = [...inputStates, ...outputStates];
    return [{
      id: `implicit-subprocess:${container.id}`,
      containerId: container.parentContainerId,
      label: container.label,
      kind: "automation" as const,
      inputStateIds: container.implicitTransition.inputStateIds,
      outputStateIds: container.implicitTransition.outputStateIds,
      position: {
        x: points.reduce((total, state) => total + state!.position.x, 0) / points.length,
        y: points.reduce((total, state) => total + state!.position.y, 0) / points.length,
      },
      automation: { trigger: "object-change" as const },
      implicitSubprocessContainerId: container.id,
    }];
  });
  return {
    ...definition,
    containers,
    states,
    transitions: [...transitions, ...implicitSubprocessTransitions],
  };
}

export function machinerySelectionProcessIds(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  selection: MachineryGraphSelection,
  processObservations: readonly MachineryProcessObservation[] = [],
): string[] {
  if (!selection) return [];
  if (selection.kind === "container") {
    const selectedProcessObjectId = definition.containers.find(
      (container) => container.id === selection.id,
    )?.processObjectId;
    if (!selectedProcessObjectId) return [];
    return unique([
      ...events.filter((event) => event.processObjectId === selectedProcessObjectId).map((event) => event.rootProcessId),
      ...processObservations.filter((observation) => observation.processObjectId === selectedProcessObjectId).map((observation) => observation.rootProcessId),
    ]);
  }
  if (selection.kind === "state") {
    const state = definition.states.find(
      (state) => state.id === selection.id,
    );
    if (!state) return [];
    const processObjectId = definition.containers.find(
      (container) => container.id === state.containerId,
    )?.processObjectId;
    if (!processObjectId) return [];
    if (definition.analysis.nodeSelection === "ever") {
      return unique(
        events
          .filter((event) => event.processObjectId === processObjectId && event.newState === state.value)
          .map((event) => event.rootProcessId),
      );
    }
    return [...currentProcessStates(definition, events, processObservations)]
      .flatMap(([, current]) =>
        current.processObjectId === processObjectId && current.state === state.value
          ? [current.rootProcessId]
          : [],
      );
  }
  const transition = definition.transitions.find((candidate) => candidate.id === selection.id);
  if (!transition) return [];
  const pairs = machineryTransitionPairs(definition, selection.id) ?? new Set<string>();
  const matchesTransition = (event: MachineryProcessLogEvent) => (
    (transition.kind === "action"
      && Boolean(transition.actionTypeRid)
      && event.actionTypeRid === transition.actionTypeRid)
    || (Boolean(event.oldState)
      && pairs.has(transitionKey(event.processObjectId, event.oldState!, event.newState)))
  );
  if (definition.analysis.edgeSelection === "ever") {
    return unique(
      events
        .filter(matchesTransition)
        .map((event) => event.rootProcessId),
    );
  }
  return unique(
    [...groupByProcess(events)].flatMap(([, processEvents]) => {
      const transitions = ordered(processEvents).filter(
        (event) => event.oldState || event.actionTypeRid,
      );
      const last = transitions.at(-1);
      return last && matchesTransition(last)
        ? [last.rootProcessId]
        : [];
    }),
  );
}

export function machineryAnalysisOutputProcessIds({
  allProcessIds,
  durationProcessIdGroups = [],
  graphProcessIds,
  pathProcessIdGroups = [],
}: {
  allProcessIds: readonly string[];
  durationProcessIdGroups?: ReadonlyArray<readonly string[]>;
  graphProcessIds?: readonly string[] | null;
  pathProcessIdGroups?: ReadonlyArray<readonly string[]>;
}): string[] {
  const orderedIds = unique(allProcessIds);
  if (pathProcessIdGroups.length) {
    const pathIds = union(pathProcessIdGroups);
    return orderedIds.filter((processId) => pathIds.has(processId));
  }
  const graphIds = graphProcessIds === null || graphProcessIds === undefined
    ? null
    : new Set(graphProcessIds);
  const durationIds = durationProcessIdGroups.length
    ? union(durationProcessIdGroups)
    : null;
  return orderedIds.filter((processId) =>
    (graphIds === null || graphIds.has(processId))
    && (durationIds === null || durationIds.has(processId))
  );
}

function groupByProcess(events: readonly MachineryProcessLogEvent[]): Map<string, MachineryProcessLogEvent[]> {
  const grouped = new Map<string, MachineryProcessLogEvent[]>();
  for (const event of events) {
    const key = processInstanceKey(event.processObjectId, event.processId);
    grouped.set(key, [...(grouped.get(key) ?? []), event]);
  }
  return grouped;
}

function ordered(events: readonly MachineryProcessLogEvent[]): MachineryProcessLogEvent[] {
  return [...events].sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
}

function formatHours(value: number): string {
  return `${Math.round(value / 3_600_000)}h`;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function union(groups: ReadonlyArray<readonly string[]>): Set<string> {
  return new Set(groups.flatMap((group) => [...group]));
}

function countByValue(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

function averageAggregate(
  aggregate: { count: number; total: number } | undefined,
): number {
  return aggregate?.count ? aggregate.total / aggregate.count : 0;
}

function currentProcessStates(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  processObservations: readonly MachineryProcessObservation[],
): Map<string, {
  processObjectId: string;
  processId: string;
  rootProcessId: string;
  state: string;
}> {
  const current = new Map<string, {
    processObjectId: string;
    processId: string;
    rootProcessId: string;
    state: string;
  }>();
  if (definition.mining.source !== "process") {
    for (const [key, processEvents] of groupByProcess(events)) {
      const latest = ordered(processEvents).at(-1);
      if (latest) current.set(key, {
        processObjectId: latest.processObjectId,
        processId: latest.processId,
        rootProcessId: latest.rootProcessId,
        state: latest.newState,
      });
    }
  }
  if (definition.mining.source !== "log") {
    for (const observation of processObservations) {
      current.set(
        processInstanceKey(observation.processObjectId, observation.processId),
        {
          processObjectId: observation.processObjectId,
          processId: observation.processId,
          rootProcessId: observation.rootProcessId,
          state: observation.state,
        },
      );
    }
  }
  return current;
}

function descendantContainerIds(
  definition: MachineryProcessDefinition,
  rootContainerId: string,
): Set<string> {
  const included = new Set([rootContainerId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const container of definition.containers) {
      if (
        container.parentContainerId
        && included.has(container.parentContainerId)
        && !included.has(container.id)
      ) {
        included.add(container.id);
        changed = true;
      }
    }
  }
  return included;
}

function machineryTransitionPairs(
  definition: MachineryProcessDefinition,
  transitionId: string,
): Set<string> | null {
  const transition = definition.transitions.find(
    (candidate) => candidate.id === transitionId,
  );
  if (!transition) return null;
  const stateById = new Map(
    definition.states.map((state) => [state.id, state]),
  );
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  return new Set(
    transition.inputStateIds.flatMap((inputId) =>
      transition.outputStateIds.flatMap((outputId) => {
        const input = stateById.get(inputId);
        const output = stateById.get(outputId);
        const inputProcessObjectId = input
          ? processObjectByContainer.get(input.containerId)
          : undefined;
        const outputProcessObjectId = output
          ? processObjectByContainer.get(output.containerId)
          : undefined;
        return input && output && inputProcessObjectId && inputProcessObjectId === outputProcessObjectId
          ? [transitionKey(inputProcessObjectId, input.value, output.value)]
          : [];
      }),
    ),
  );
}

function matchingTransitionOccurrences(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  transitionId: string,
): Array<{ event: MachineryProcessLogEvent; transitionDurationMillis: number }> | null {
  const transition = definition.transitions.find((candidate) => candidate.id === transitionId);
  if (!transition) return null;
  const pairs = machineryTransitionPairs(definition, transitionId) ?? new Set<string>();
  return [...groupByProcess(events)].flatMap(([, processEvents]) => {
    const values = ordered(processEvents);
    return values.flatMap((event, index) => {
      const previous = values[index - 1];
      const pair = transitionKey(
        event.processObjectId,
        event.oldState ?? previous?.newState ?? "",
        event.newState,
      );
      const matches = (
        (transition.kind === "action"
          && Boolean(transition.actionTypeRid)
          && event.actionTypeRid === transition.actionTypeRid)
        || pairs.has(pair)
      );
      return matches
        ? [{
            event,
            transitionDurationMillis: event.transitionDurationMillis ?? (previous
              ? Math.max(0, Date.parse(event.timestamp) - Date.parse(previous.timestamp))
              : 0),
          }]
        : [];
    });
  });
}

function machineryStateIdByProcessValue(
  definition: MachineryProcessDefinition,
): Map<string, string> {
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  return new Map(definition.states.flatMap((state) => {
    const processObjectId = processObjectByContainer.get(state.containerId);
    return processObjectId
      ? [[stateKey(processObjectId, state.value), state.id] as const]
      : [];
  }));
}

function processInstanceKey(processObjectId: string, processId: string): string {
  return `${processObjectId}\u0000${processId}`;
}

function stateKey(processObjectId: string, state: string): string {
  return `${processObjectId}\u0000${state}`;
}

function transitionKey(
  processObjectId: string,
  fromState: string,
  toState: string,
): string {
  return `${processObjectId}\u0000${fromState}\u0000${toState}`;
}
