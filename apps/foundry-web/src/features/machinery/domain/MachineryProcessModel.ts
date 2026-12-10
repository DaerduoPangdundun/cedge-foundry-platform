import type {
  MachineryChangelogEvent,
  MachineryProcessDefinition,
  MachineryProcessLogEvent,
  MachineryProcessObservation,
  MachineryPosition,
  MachineryState,
  MachineryTransition,
  MachineryMiningSettings,
  MachineryRuntimeAnalysisResponse,
  MachineryRuntimeMiningResponse,
} from "#shared/machinery";

export type MachineryValidationIssue = {
  code: string;
  message: string;
  elementId?: string;
};

export type MachineryObservedTransition = {
  id: string;
  processObjectId: string;
  fromState: string;
  toState: string;
  count: number;
  percentage: number;
  status: "defined" | "discovered";
  /** Stable Ontology Action identity when the observed transition came from an Action. */
  actionTypeRid?: string;
};

export type MachineryMiningOverlay = {
  states: Array<{
    id: string;
    processObjectId: string;
    value: string;
    count: number;
    percentage: number;
    status: "defined" | "discovered";
  }>;
  transitions: MachineryObservedTransition[];
  unobservedStateIds: string[];
  unobservedTransitionIds: string[];
};

export type MachineryMiningAcceptanceResult = {
  definition: MachineryProcessDefinition;
  addedStateIds: string[];
  addedTransitionIds: string[];
};

/**
 * Preserve the currently rendered automatic layout before the first freeform
 * edit, then make that layout authoritative. Otherwise the derived auto-layout
 * projection would overwrite the user's coordinates as soon as they release
 * the pointer.
 */
export function manualLayoutMachineryDefinition(
  definition: MachineryProcessDefinition,
): MachineryProcessDefinition {
  const positioned = definition.layout.autoLayout
    ? autoLayoutMachineryDefinition(definition)
    : definition;
  return {
    ...positioned,
    layout: {
      ...positioned.layout,
      autoLayout: false,
    },
  };
}

/**
 * Move a process container as one visual unit while keeping every node's
 * relative position intact. Descendant subprocesses belong to the parent
 * process visually, so moving a parent translates the complete subtree.
 */
export function translateMachineryContainer(
  definition: MachineryProcessDefinition,
  containerId: string,
  delta: MachineryPosition,
): MachineryProcessDefinition {
  if (!definition.containers.some((container) => container.id === containerId)) {
    return definition;
  }

  const containerIds = new Set([containerId]);
  let foundDescendant = true;
  while (foundDescendant) {
    foundDescendant = false;
    for (const container of definition.containers) {
      if (
        container.parentContainerId
        && containerIds.has(container.parentContainerId)
        && !containerIds.has(container.id)
      ) {
        containerIds.add(container.id);
        foundDescendant = true;
      }
    }
  }

  const positions = [
    ...definition.states
      .filter((state) => containerIds.has(state.containerId))
      .map((state) => state.position),
    ...definition.transitions
      .filter((transition) => containerIds.has(transition.containerId))
      .map((transition) => transition.position),
  ];
  if (!positions.length) return definition;

  // Keep the complete group inside the authored canvas without squeezing or
  // reflowing it. These floors preserve 120px horizontal padding and 80px
  // vertical padding at the canvas origin, so no child can move
  // through the process boundary when the group approaches the top-left edge.
  const offset = {
    x: Math.max(delta.x, 120 - Math.min(...positions.map((position) => position.x))),
    y: Math.max(delta.y, 80 - Math.min(...positions.map((position) => position.y))),
  };
  if (offset.x === 0 && offset.y === 0) return definition;

  return {
    ...definition,
    states: definition.states.map((state) => containerIds.has(state.containerId)
      ? {
          ...state,
          position: {
            x: state.position.x + offset.x,
            y: state.position.y + offset.y,
          },
        }
      : state),
    transitions: definition.transitions.map((transition) =>
      containerIds.has(transition.containerId)
        ? {
            ...transition,
            position: {
              x: transition.position.x + offset.x,
              y: transition.position.y + offset.y,
            },
          }
        : transition
    ),
  };
}

/**
 * Accepts the amber results from Process Mining into the authored definition.
 *
 * The platform treats a mined transition as a graph element in its own right,
 * but a transition is not valid until both endpoint states are present.  This
 * is especially important when the user selected "transitions" rather than
 * "states": endpoint states are still materialized as part of accepting the
 * transition.  IDs are deterministic where possible and collision-safe when
 * a user-authored element already uses the mined ID.
 */
export function acceptMachineryMiningOverlay(
  definition: MachineryProcessDefinition,
  mining: MachineryMiningOverlay,
  options: {
    labelForState?: (value: string) => string;
    labelForTransition?: (fromState: string, toState: string) => string;
  } = {},
): MachineryMiningAcceptanceResult {
  const containerByProcessObject = new Map(
    definition.containers.map((container) => [container.processObjectId, container.id]),
  );
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const excluded = new Set(definition.mining.excludedElementIds);
  const states = [...definition.states];
  const transitions = [...definition.transitions];
  const usedStateIds = new Set(states.map((state) => state.id));
  const usedTransitionIds = new Set(transitions.map((transition) => transition.id));
  const stateIdByKey = new Map<string, string>();
  for (const state of states) {
    const processObjectId = processObjectByContainer.get(state.containerId);
    if (processObjectId) stateIdByKey.set(stateKey(processObjectId, state.value), state.id);
  }
  const addedStateIds: string[] = [];
  const addedTransitionIds: string[] = [];
  const stateCandidates = new Map<string, { processObjectId: string; value: string }>();

  for (const state of mining.states) {
    if (state.status !== "discovered" || excluded.has(state.id)) continue;
    stateCandidates.set(stateKey(state.processObjectId, state.value), {
      processObjectId: state.processObjectId,
      value: state.value,
    });
  }
  // A transitions-only mining run intentionally omits state buckets, but the
  // graph still needs both endpoints before the amber transition can be
  // accepted. Add those endpoint values as first-class states.
  for (const transition of mining.transitions) {
    if (transition.status !== "discovered" || excluded.has(transition.id)) continue;
    for (const value of [transition.fromState, transition.toState]) {
      const key = stateKey(transition.processObjectId, value);
      if (!stateIdByKey.has(key)) {
        stateCandidates.set(key, {
          processObjectId: transition.processObjectId,
          value,
        });
      }
    }
  }

  let statePositionIndex = states.length;
  for (const candidate of [...stateCandidates.values()]) {
    const containerId = containerByProcessObject.get(candidate.processObjectId);
    if (!containerId || stateIdByKey.has(stateKey(candidate.processObjectId, candidate.value))) continue;
    const id = uniqueMachineryMiningId(
      `mined-${machineryMiningSlug(candidate.processObjectId)}-${machineryMiningSlug(candidate.value)}`,
      usedStateIds,
    );
    const state = {
      id,
      containerId,
      label: options.labelForState?.(candidate.value) ?? machineryMiningTitle(candidate.value),
      value: candidate.value,
      position: { x: 900 + statePositionIndex * 220, y: 410 },
    } satisfies MachineryState;
    states.push(state);
    usedStateIds.add(id);
    stateIdByKey.set(stateKey(candidate.processObjectId, candidate.value), id);
    addedStateIds.push(id);
    statePositionIndex += 1;
  }

  for (const [index, item] of mining.transitions.entries()) {
    if (item.status !== "discovered" || excluded.has(item.id)) continue;
    const containerId = containerByProcessObject.get(item.processObjectId);
    const input = stateIdByKey.get(stateKey(item.processObjectId, item.fromState));
    const output = stateIdByKey.get(stateKey(item.processObjectId, item.toState));
    if (!containerId || !input || !output) continue;
    const id = uniqueMachineryMiningId(
      item.id || `mined-transition-${machineryMiningSlug(item.processObjectId)}-${machineryMiningSlug(item.fromState)}-${machineryMiningSlug(item.toState)}`,
      usedTransitionIds,
    );
    // A mined external changelog transition is not evidence of an
    // automatically-triggered Automation. Keep it as an unbound Action until
    // the author links a concrete Action Type in the Details panel. This
    // preserves the observed transition without inventing an execution
    // contract that the log did not provide.
    const transition: MachineryTransition = {
      id,
      containerId,
      label: options.labelForTransition?.(item.fromState, item.toState)
        ?? machineryMiningTransitionTitle(item.fromState, item.toState),
      kind: "action",
      ...(item.actionTypeRid ? { actionTypeRid: item.actionTypeRid } : {}),
      inputStateIds: [input],
      outputStateIds: [output],
      position: { x: 900 + index * 220, y: 410 },
    };
    transitions.push(transition);
    usedTransitionIds.add(id);
    addedTransitionIds.push(id);
  }

  return {
    definition: {
      ...definition,
      states,
      transitions,
      mining: {
        ...definition.mining,
        // Exclusions are durable user curation, not a transient mining
        // selection. Keep them when the accepted graph is saved.
        excludedElementIds: [...definition.mining.excludedElementIds],
      },
    },
    addedStateIds,
    addedTransitionIds,
  };
}

export type MachineryMonitorSummary = {
  activeCases: number;
  completedCases: number;
  medianCycleMillis: number | null;
  bottleneck: MachineryObservedTransition | null;
};

export function machineryHasConfiguredData(
  definition: MachineryProcessDefinition,
): boolean {
  const processConfigured = definition.processObjects.length > 0
    && definition.processObjects.every(
      (processObject) => Boolean(
        processObject.objectTypeId.trim() && processObject.statePropertyId.trim(),
      ),
    );
  const logConfigured = definition.logBindings.length > 0
    && definition.logBindings.every((binding) => Boolean(
      binding.logObjectTypeId.trim()
      && binding.fields.logId.trim()
      && binding.fields.processId.trim()
      && binding.fields.oldState.trim()
      && binding.fields.newState.trim()
      && binding.fields.timestamp.trim(),
    ));
  return processConfigured
    && (definition.mining.source === "process" || logConfigured);
}

export function validateMachineryDefinition(definition: MachineryProcessDefinition): MachineryValidationIssue[] {
  const issues: MachineryValidationIssue[] = [];
  const containerIds = new Set(definition.containers.map((container) => container.id));
  const objectIds = new Set(definition.processObjects.map((object) => object.id));
  const stateIds = new Set<string>();
  const stateValues = new Set<string>();
  const rootContainers = definition.containers.filter((container) => !container.parentContainerId);

  if (rootContainers.length === 0) {
    issues.push({
      code: "invalid_root_process",
      message: "Machinery requires at least one root process container.",
    });
  }
  for (const processObject of definition.processObjects) {
    if (!processObject.objectTypeId.trim()) {
      issues.push({ code: "missing_object_type", message: `Process object '${processObject.label}' requires an Object type.`, elementId: processObject.id });
    }
    if (!processObject.statePropertyId.trim()) {
      issues.push({ code: "missing_state_property", message: `Process object '${processObject.label}' requires a state property.`, elementId: processObject.id });
    }
    const containerCount = definition.containers.filter(
      (container) => container.processObjectId === processObject.id,
    ).length;
    if (containerCount !== 1) {
      issues.push({ code: "invalid_process_container_binding", message: `Process object '${processObject.label}' must be bound to exactly one process container.`, elementId: processObject.id });
    }
  }

  for (const container of definition.containers) {
    const runtimeParentLink = (container as {
      parentLink?: { linkTypeId: string; direction: "outgoing" | "incoming" };
    }).parentLink;
    if (!objectIds.has(container.processObjectId)) {
      issues.push({ code: "missing_process_object", message: `Container '${container.label}' has no process object.`, elementId: container.id });
    }
    if (container.parentContainerId && !containerIds.has(container.parentContainerId)) {
      issues.push({ code: "missing_parent_container", message: `Container '${container.label}' has no parent container.`, elementId: container.id });
    }
    if (container.parentContainerId && !runtimeParentLink) {
      issues.push({ code: "missing_parent_link", message: `Subprocess '${container.label}' requires a governed parent Object link.`, elementId: container.id });
    }
    if (container.parentContainerId && !container.implicitTransition) {
      issues.push({ code: "missing_subprocess_boundary", message: `Subprocess '${container.label}' requires parent state boundaries for collapsed display.`, elementId: container.id });
    }
    if (!container.parentContainerId && runtimeParentLink) {
      issues.push({ code: "unexpected_parent_link", message: `Root process '${container.label}' cannot declare a parent Object link.`, elementId: container.id });
    }
    if (runtimeParentLink && !/^[A-Za-z0-9_.:-]{1,160}$/.test(runtimeParentLink.linkTypeId)) {
      issues.push({ code: "invalid_parent_link", message: `Subprocess '${container.label}' has an invalid parent Object link.`, elementId: container.id });
    }
    const ancestors = new Set([container.id]);
    let parentId = container.parentContainerId;
    while (parentId) {
      if (ancestors.has(parentId)) {
        issues.push({ code: "cyclic_process_container", message: `Process container '${container.label}' creates a parent cycle.`, elementId: container.id });
        break;
      }
      ancestors.add(parentId);
      parentId = definition.containers.find((candidate) => candidate.id === parentId)?.parentContainerId;
    }
  }

  for (const state of definition.states) {
    if (stateIds.has(state.id)) issues.push({ code: "duplicate_state_id", message: `State id '${state.id}' is duplicated.`, elementId: state.id });
    stateIds.add(state.id);
    const scopedStateValue = `${state.containerId}\u0000${state.value}`;
    if (stateValues.has(scopedStateValue)) issues.push({ code: "duplicate_state_value", message: `State value '${state.value}' is duplicated in its process container.`, elementId: state.id });
    stateValues.add(scopedStateValue);
    if (!containerIds.has(state.containerId)) issues.push({ code: "missing_container", message: `State '${state.label}' is outside a process container.`, elementId: state.id });
  }

  const stateContainerById = new Map(
    definition.states.map((state) => [state.id, state.containerId]),
  );
  for (const container of definition.containers) {
    if (!container.parentContainerId || !container.implicitTransition) continue;
    if (!container.implicitTransition.inputStateIds.length || !container.implicitTransition.outputStateIds.length) {
      issues.push({ code: "invalid_subprocess_boundary", message: `Subprocess '${container.label}' requires parent input and output states for collapsed display.`, elementId: container.id });
    }
    for (const stateId of [
      ...container.implicitTransition.inputStateIds,
      ...container.implicitTransition.outputStateIds,
    ]) {
      if (stateContainerById.get(stateId) !== container.parentContainerId) {
        issues.push({ code: "invalid_subprocess_boundary", message: `Subprocess '${container.label}' boundary state '${stateId}' must belong to its parent process.`, elementId: container.id });
      }
    }
  }

  for (const transition of definition.transitions) {
    if (!containerIds.has(transition.containerId)) issues.push({ code: "missing_container", message: `Transition '${transition.label}' is outside a process container.`, elementId: transition.id });
    if (!transition.inputStateIds.length) issues.push({ code: "missing_input", message: `Transition '${transition.label}' requires an input state.`, elementId: transition.id });
    if (!transition.outputStateIds.length) issues.push({ code: "missing_output", message: `Transition '${transition.label}' requires an output state.`, elementId: transition.id });
    for (const stateId of [...transition.inputStateIds, ...transition.outputStateIds]) {
      if (!stateIds.has(stateId)) issues.push({ code: "missing_state", message: `Transition '${transition.label}' references missing state '${stateId}'.`, elementId: transition.id });
    }
    if (transition.kind === "action" && transition.automation) {
      issues.push({ code: "unexpected_automation", message: `Action '${transition.label}' cannot carry automation configuration.`, elementId: transition.id });
    }
    if (transition.kind === "automation" && !transition.automation) {
      issues.push({ code: "missing_automation", message: `Automation '${transition.label}' has no trigger.`, elementId: transition.id });
    }
    if (transition.kind === "automation" && transition.automation) {
      const effects = transition.automation.effects ?? [];
      if (!effects.length) {
        issues.push({ code: "missing_automation_effect", message: `Automation '${transition.label}' requires at least one governed effect.`, elementId: transition.id });
      }
      const effectIds = new Set<string>();
      for (const effect of effects) {
        if (effectIds.has(effect.id)) {
          issues.push({ code: "duplicate_automation_effect", message: `Automation '${transition.label}' contains duplicate effect '${effect.id}'.`, elementId: transition.id });
        }
        effectIds.add(effect.id);
        const configured = effect.kind === "action"
          ? effect.actionTypeRid
          : effect.kind === "logic"
            ? effect.logicId
            : effect.kind === "function"
              ? effect.functionId
              : effect.target;
        if (!configured?.trim()) {
          issues.push({ code: "incomplete_automation_effect", message: `Automation effect '${effect.id}' requires a governed ${effect.kind} reference.`, elementId: transition.id });
        }
      }
    }
    if (transition.kind === "automation" && transition.actionTypeRid) {
      issues.push({ code: "unexpected_action_type", message: `Automation '${transition.label}' cannot carry an Action Type RID.`, elementId: transition.id });
    }
  }
  if (definition.mining.source !== "process" && !definition.logBindings.length) {
    issues.push({ code: "missing_log_binding", message: "Log-object mining requires a process-log binding." });
  }
  for (const binding of definition.logBindings) {
    if (!objectIds.has(binding.processObjectId)) {
      issues.push({ code: "missing_log_process_object", message: `Process-log binding '${binding.id}' references a missing process object.`, elementId: binding.id });
    }
  }
  const logObjectTypes = new Set<string>();
  for (const binding of definition.logBindings) {
    if (logObjectTypes.has(binding.logObjectTypeId)) {
      issues.push({ code: "duplicate_log_object_type", message: `Log Object type '${binding.logObjectTypeId}' cannot be bound to multiple processes.`, elementId: binding.id });
    }
    logObjectTypes.add(binding.logObjectTypeId);
  }
  if (definition.mining.source !== "log" && !definition.processObjects.length) {
    issues.push({ code: "missing_process_object", message: "Process-object mining requires a process object binding." });
  }
  if (definition.mining.source === "process" && definition.mining.include !== "states") {
    issues.push({ code: "process_transition_mining", message: "Process objects expose only current states; transition mining requires log objects." });
  }
  if (!Number.isFinite(definition.mining.threshold) || definition.mining.threshold < 0 || definition.mining.threshold > 100) {
    issues.push({ code: "invalid_transition_threshold", message: "Transition coverage must be between 0 and 100 percent." });
  }
  if (!definition.analysis.metricViews.length) {
    issues.push({ code: "missing_metric_view", message: "Analysis requires at least one metric view." });
  }
  const metricViewIds = new Set<string>();
  for (const view of definition.analysis.metricViews) {
    if (metricViewIds.has(view.id)) {
      issues.push({ code: "duplicate_metric_view", message: `Metric view id '${view.id}' is duplicated.`, elementId: view.id });
    }
    metricViewIds.add(view.id);
    if (!view.label.trim()) {
      issues.push({ code: "missing_metric_view_label", message: `Metric view '${view.id}' requires a label.`, elementId: view.id });
    }
    if (view.format && ![0, 1, 2].includes(view.format.decimals)) {
      issues.push({ code: "invalid_metric_format", message: `Metric view '${view.label}' has invalid decimal formatting.`, elementId: view.id });
    }
    const colorRuleIds = new Set<string>();
    for (const rule of view.conditionalColoring ?? []) {
      if (colorRuleIds.has(rule.id)) {
        issues.push({ code: "duplicate_metric_color_rule", message: `Metric view '${view.label}' has duplicate color rule '${rule.id}'.`, elementId: view.id });
      }
      colorRuleIds.add(rule.id);
      if (!Number.isFinite(rule.threshold)) {
        issues.push({ code: "invalid_metric_color_threshold", message: `Metric view '${view.label}' has a non-finite color threshold.`, elementId: view.id });
      }
    }
  }
  if (!metricViewIds.has(definition.analysis.activeMetricViewId)) {
    issues.push({ code: "missing_active_metric_view", message: "The active metric view does not exist." });
  }
  return issues;
}

export function enrichMachineryChangelog(events: readonly MachineryChangelogEvent[]): MachineryProcessLogEvent[] {
  const byProcess = new Map<string, MachineryChangelogEvent[]>();
  for (const event of events) {
    if (event.isDeleted) continue;
    const key = processInstanceKey(event.processObjectId, event.processId);
    const bucket = byProcess.get(key) ?? [];
    bucket.push(event);
    byProcess.set(key, bucket);
  }
  const output: MachineryProcessLogEvent[] = [];
  for (const processEvents of byProcess.values()) {
    processEvents.sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp) || left.eventId.localeCompare(right.eventId));
    const path: string[] = [];
    processEvents.forEach((event, index) => {
      const previousCandidate = processEvents[index - 1];
      const nextCandidate = processEvents[index + 1];
      const previous = previousCandidate?.historySegmentId === event.historySegmentId ? previousCandidate : undefined;
      const next = nextCandidate?.historySegmentId === event.historySegmentId ? nextCandidate : undefined;
      if (!previous) path.length = 0;
      path.push(event.state);
      output.push({
        eventId: event.eventId,
        processObjectId: event.processObjectId,
        processId: event.processId,
        rootProcessId: event.rootProcessId,
        oldState: event.oldState || previous?.state,
        newState: event.state,
        timestamp: event.timestamp,
        latest: event.latest ?? index === processEvents.length - 1,
        ...(event.stateDurationMillis !== undefined ? { stateDurationMillis: event.stateDurationMillis } : next ? {
          stateDurationMillis: next.transitionDurationMillis
            ?? Math.max(0, Date.parse(next.timestamp) - Date.parse(event.timestamp)),
        } : {}),
        ...(event.transitionDurationMillis !== undefined
          ? { transitionDurationMillis: event.transitionDurationMillis }
          : previous
            ? { transitionDurationMillis: Math.max(0, Date.parse(event.timestamp) - Date.parse(previous.timestamp)) }
            : {}),
        path: event.path?.slice() ?? path.slice(),
        ...(event.actionTypeRid ? { actionTypeRid: event.actionTypeRid } : {}),
        ...(event.owningRid ? { owningRid: event.owningRid } : {}),
        ...(event.historyComplete !== undefined ? { historyComplete: event.historyComplete } : {}),
        ...(event.historySegmentId !== undefined ? { historySegmentId: event.historySegmentId } : {})
      });
    });
  }
  return output.sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
}

export function mineMachineryProcess(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  processObservations: readonly MachineryProcessObservation[] = [],
): MachineryMiningOverlay {
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const definedStates = new Map(definition.states.flatMap((state) => {
    const processObjectId = processObjectByContainer.get(state.containerId);
    return processObjectId
      ? [[stateKey(processObjectId, state.value), state] as const]
      : [];
  }));
  const stateCounts = new Map<string, number>();
  const transitionCounts = new Map<string, number>();
  const transitionActionRids = new Map<string, Set<string>>();
  const transitionDefinitions = new Map<string, MachineryTransition>();
  const crossProcessActionByRid = new Map<string, MachineryTransition>();
  const crossProcessActionCounts = new Map<string, number>();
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
          transitionDefinitions.set(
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
  if (definition.mining.source !== "process") {
    for (const event of events) {
      const key = stateKey(event.processObjectId, event.newState);
      stateCounts.set(key, (stateCounts.get(key) ?? 0) + 1);
      if (event.oldState) {
        const pair = transitionKey(event.processObjectId, event.oldState, event.newState);
        transitionCounts.set(pair, (transitionCounts.get(pair) ?? 0) + 1);
        if (event.actionTypeRid) {
          const actionTypeRids = transitionActionRids.get(pair) ?? new Set<string>();
          actionTypeRids.add(event.actionTypeRid);
          transitionActionRids.set(pair, actionTypeRids);
        }
      }
      const crossProcessAction = event.actionTypeRid
        ? crossProcessActionByRid.get(event.actionTypeRid)
        : undefined;
      if (crossProcessAction) {
        crossProcessActionCounts.set(
          crossProcessAction.id,
          (crossProcessActionCounts.get(crossProcessAction.id) ?? 0) + 1,
        );
      }
    }
  }
  if (definition.mining.source !== "log") {
    for (const observation of processObservations) {
      const key = stateKey(observation.processObjectId, observation.state);
      stateCounts.set(key, (stateCounts.get(key) ?? 0) + 1);
    }
  }
  const totalStates = Math.max(1, sum(stateCounts.values()));
  const totalTransitions = Math.max(
    1,
    sum(transitionCounts.values()) + sum(crossProcessActionCounts.values()),
  );
  const allStates = [...stateCounts.entries()].map(([key, count]) => {
    const [processObjectId, value] = splitStateKey(key);
    const defined = definedStates.get(key);
    return {
    id: defined?.id ?? `mined:${processObjectId}:${value}`,
    processObjectId,
    value,
    count,
    percentage: count / totalStates,
    status: defined ? "defined" as const : "discovered" as const
  }; }).sort((left, right) => right.count - left.count || left.value.localeCompare(right.value));
  const pairTransitions = [...transitionCounts.entries()].map(([key, count]) => {
    const [processObjectId, fromState, toState] = splitTransitionKey(key);
    return {
      id: transitionDefinitions.get(key)?.id ?? `mined:${key}`,
      processObjectId,
      fromState,
      toState,
      count,
      percentage: count / totalTransitions,
      status: transitionDefinitions.has(key) ? "defined" as const : "discovered" as const,
      ...(transitionActionRids.get(key)?.size === 1
        ? { actionTypeRid: [...transitionActionRids.get(key)!][0] }
        : {}),
    };
  });
  const crossProcessTransitions = [...crossProcessActionCounts.entries()].flatMap(([transitionId, count]) => {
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
  const excluded = new Set(definition.mining.excludedElementIds);
  const states = definition.mining.include === "transitions"
    ? []
    : allStates.filter((item) => !excluded.has(item.id));
  const transitions = definition.mining.include === "states" ? [] : applyMiningThreshold(
    allTransitions.filter((item) => !excluded.has(item.id)), definition.mining.threshold
  );
  return {
    states,
    transitions,
    unobservedStateIds: definition.states.filter((state) => {
      const processObjectId = processObjectByContainer.get(state.containerId);
      return !processObjectId || !stateCounts.has(stateKey(processObjectId, state.value));
    }).map((state) => state.id),
    unobservedTransitionIds: definition.transitions.filter((transition) => !transitions.some((item) => item.id === transition.id)).map((transition) => transition.id)
  };
}

/**
 * Reconstructs the graph's Mining overlay from the server-side Machinery
 * aggregates. This is the scalable equivalent of mineMachineryProcess: the
 * browser receives bounded buckets, never the full Process Log population.
 */
export function machineryMiningOverlayFromRuntime(
  definition: MachineryProcessDefinition,
  analysis: MachineryRuntimeAnalysisResponse,
  options: { mining?: MachineryMiningSettings } = {},
): MachineryMiningOverlay {
  const mining = options.mining ?? definition.mining;
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const definedStates = new Map(definition.states.flatMap((state) => {
    const processObjectId = processObjectByContainer.get(state.containerId);
    return processObjectId
      ? [[stateKey(processObjectId, state.value), state] as const]
      : [];
  }));
  const definedTransitions = new Map<string, MachineryTransition>();
  const crossProcessActionByRid = new Map<string, MachineryTransition>();
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  for (const transition of definition.transitions) {
    let hasSameProcessPair = false;
    for (const inputId of transition.inputStateIds) {
      for (const outputId of transition.outputStateIds) {
        const input = stateById.get(inputId);
        const output = stateById.get(outputId);
        const processObjectId = input
          ? processObjectByContainer.get(input.containerId)
          : undefined;
        const outputProcessObjectId = output
          ? processObjectByContainer.get(output.containerId)
          : undefined;
        if (input && output && processObjectId && processObjectId === outputProcessObjectId) {
          hasSameProcessPair = true;
          definedTransitions.set(
            transitionKey(processObjectId, input.value, output.value),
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
  for (const metric of analysis.stateMetrics) {
    const count = mining.source === "process"
      ? metric.currentCount
      : mining.source === "log"
        ? metric.historicalCount
        : metric.historicalCount + metric.currentCount;
    if (count > 0) {
      stateCounts.set(stateKey(metric.processObjectId, metric.state), count);
    }
  }
  const transitionCounts = new Map<string, number>();
  if (mining.source !== "process") {
    for (const metric of analysis.transitionMetrics) {
      if (metric.count > 0) {
        transitionCounts.set(
          transitionKey(metric.processObjectId, metric.oldState, metric.newState),
          metric.count,
        );
      }
    }
  }
  const crossProcessActionCounts = new Map<string, number>();
  if (mining.source !== "process") {
    for (const metric of analysis.actionMetrics) {
      const transition = crossProcessActionByRid.get(metric.actionTypeRid);
      if (!transition || metric.count <= 0) continue;
      crossProcessActionCounts.set(
        transition.id,
        (crossProcessActionCounts.get(transition.id) ?? 0) + metric.count,
      );
    }
  }

  const totalStates = Math.max(1, sum(stateCounts.values()));
  const totalTransitions = Math.max(
    1,
    sum(transitionCounts.values()) + sum(crossProcessActionCounts.values()),
  );
  const allStates = [...stateCounts.entries()]
    .map(([key, count]) => {
      const [processObjectId, value] = splitStateKey(key);
      const defined = definedStates.get(key);
      return {
        id: defined?.id ?? `mined:${processObjectId}:${value}`,
        processObjectId,
        value,
        count,
        percentage: count / totalStates,
        status: defined ? "defined" as const : "discovered" as const,
      };
    })
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value));
  const allTransitions = [...transitionCounts.entries()]
    .map(([key, count]) => {
      const [processObjectId, fromState, toState] = splitTransitionKey(key);
      return {
        id: definedTransitions.get(key)?.id ?? `mined:${key}`,
        processObjectId,
        fromState,
        toState,
        count,
        percentage: count / totalTransitions,
        status: definedTransitions.has(key) ? "defined" as const : "discovered" as const,
      };
    });
  const crossProcessTransitions = [...crossProcessActionCounts.entries()].flatMap(([transitionId, count]) => {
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
  const sortedTransitions = [...allTransitions, ...crossProcessTransitions]
    .sort((left, right) => right.count - left.count || left.id.localeCompare(right.id));
  const excluded = new Set(mining.excludedElementIds);
  const states = mining.include === "transitions"
    ? []
    : allStates.filter((item) => !excluded.has(item.id));
  const transitions = mining.include === "states"
    ? []
    : applyMiningThreshold(
        sortedTransitions.filter((item) => !excluded.has(item.id)),
        mining.threshold,
      );
  const observedStateKeys = new Set(stateCounts.keys());
  const observedTransitionKeys = new Set(transitionCounts.keys());
  const observedCrossProcessTransitionIds = new Set(crossProcessActionCounts.keys());
  return {
    states,
    transitions,
    unobservedStateIds: definition.states.filter((state) => {
      const processObjectId = processObjectByContainer.get(state.containerId);
      return !processObjectId || !observedStateKeys.has(stateKey(processObjectId, state.value));
    }).map((state) => state.id),
    unobservedTransitionIds: definition.transitions
      .filter((transition) => {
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
      })
      .map((transition) => transition.id),
  };
}

/** Convert the server's unscoped Mine response to the graph overlay shape. */
export function machineryMiningOverlayFromRuntimeMining(
  response: MachineryRuntimeMiningResponse,
): MachineryMiningOverlay {
  return {
    states: response.states,
    transitions: response.transitions,
    unobservedStateIds: response.unobservedStateIds,
    unobservedTransitionIds: response.unobservedTransitionIds,
  };
}

function applyMiningThreshold<Item extends { count: number; percentage: number }>(
  items: Item[],
  threshold: number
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

export function machineryMonitorSummary(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[]
): MachineryMonitorSummary {
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const terminalValues = new Set(definition.states.flatMap((state) => {
    const processObjectId = processObjectByContainer.get(state.containerId);
    return state.terminal && processObjectId
      ? [stateKey(processObjectId, state.value)]
      : [];
  }));
  const rootProcessObjectIds = new Set(definition.containers.flatMap(
    (container) => !container.parentContainerId ? [container.processObjectId] : [],
  ));
  const grouped = new Map<string, MachineryProcessLogEvent[]>();
  for (const event of events) {
    const key = processInstanceKey(event.processObjectId, event.processId);
    grouped.set(key, [...(grouped.get(key) ?? []), event]);
  }
  const cycleTimes: number[] = [];
  let activeCases = 0;
  let completedCases = 0;
  for (const processEvents of grouped.values()) {
    processEvents.sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
    if (!processEvents[0] || !rootProcessObjectIds.has(processEvents[0].processObjectId)) continue;
    const last = processEvents.at(-1);
    if (last && terminalValues.has(stateKey(last.processObjectId, last.newState))) {
      completedCases += 1;
      const binding = definition.logBindings.find(item => item.processObjectId === last.processObjectId);
      if (processEvents.every(event => binding?.fields.historyComplete ? event.historyComplete === true : event.historyComplete !== false)
        && new Set(processEvents.map(event => event.historySegmentId)).size === 1
        && (!binding?.fields.historySegmentId || processEvents.every(event => Boolean(event.historySegmentId?.trim())))) {
        cycleTimes.push(Math.max(0, Date.parse(last.timestamp) - Date.parse(processEvents[0]!.timestamp)));
      }
    } else {
      activeCases += 1;
    }
  }
  const overlay = mineMachineryProcess(definition, events);
  const durationByTransition = new Map<string, number[]>();
  for (const event of events) {
    if (!event.oldState || event.transitionDurationMillis === undefined) continue;
    const key = transitionKey(event.processObjectId, event.oldState, event.newState);
    durationByTransition.set(key, [...(durationByTransition.get(key) ?? []), event.transitionDurationMillis]);
  }
  const bottleneck = overlay.transitions.slice().sort((left, right) => {
    const leftDuration = average(durationByTransition.get(
      transitionKey(left.processObjectId, left.fromState, left.toState),
    ) ?? []);
    const rightDuration = average(durationByTransition.get(
      transitionKey(right.processObjectId, right.fromState, right.toState),
    ) ?? []);
    return rightDuration - leftDuration;
  })[0] ?? null;
  return { activeCases, completedCases, medianCycleMillis: median(cycleTimes), bottleneck };
}

/**
 * Projects governed runtime state and transition metrics into the compact
 * monitor summary used by the standalone view. The local changelog summary is
 * retained only when a governed runtime field is unavailable (for example a
 * draft or a Process Log without a duration contract).
 */
export function machineryRuntimeMonitorSummary(
  definition: MachineryProcessDefinition,
  runtime: MachineryRuntimeAnalysisResponse,
  fallback: MachineryMonitorSummary,
  focusedProcessObjectId?: string,
): MachineryMonitorSummary {
  const processObjectByContainer = new Map(
    definition.containers.map((container) => [container.id, container.processObjectId]),
  );
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const terminalStateKeys = new Set(definition.states.flatMap((state) => {
    const processObjectId = processObjectByContainer.get(state.containerId);
    return state.terminal && processObjectId
      ? [stateKey(processObjectId, state.value)]
      : [];
  }));
  const rootProcessObjectIds = new Set(definition.containers.flatMap(
    (container) => !container.parentContainerId ? [container.processObjectId] : [],
  ));
  const monitoredProcessObjectIds = focusedProcessObjectId
    ? new Set([focusedProcessObjectId])
    : rootProcessObjectIds;
  let activeCases = 0;
  let completedCases = 0;
  for (const metric of runtime.stateMetrics) {
    if (!monitoredProcessObjectIds.has(metric.processObjectId)) continue;
    const count = Math.max(0, metric.currentCount);
    if (terminalStateKeys.has(stateKey(metric.processObjectId, metric.state))) {
      completedCases += count;
    } else {
      activeCases += count;
    }
  }

  const bottleneckMetric = runtime.transitionMetrics
    .filter((metric) => monitoredProcessObjectIds.has(metric.processObjectId)
      && metric.count > 0
      && metric.medianDurationMillis !== null)
    .sort((left, right) =>
      (right.medianDurationMillis ?? -1) - (left.medianDurationMillis ?? -1),
    )[0];
  const bottleneck = bottleneckMetric
    ? {
        id: `runtime:${bottleneckMetric.processObjectId}:${bottleneckMetric.oldState}:${bottleneckMetric.newState}`,
        processObjectId: bottleneckMetric.processObjectId,
        fromState: bottleneckMetric.oldState,
        toState: bottleneckMetric.newState,
        count: bottleneckMetric.count,
        percentage: 0,
        status: "defined" as const,
      }
    : focusedProcessObjectId ? null : fallback.bottleneck;

  return {
    activeCases,
    completedCases,
    // Runtime cycle time is currently defined over completed root cases. Do
    // not project that value into a focused subprocess until the subprocess
    // has its own cycle-duration aggregation.
    medianCycleMillis: focusedProcessObjectId
      ? null
      : runtime.medianCycleMillis ?? fallback.medianCycleMillis,
    bottleneck,
  };
}

export function autoLayoutMachineryDefinition(definition: MachineryProcessDefinition): MachineryProcessDefinition {
  const horizontalLayerGap = 360;
  const rootRowGap = 160;
  const subprocessRowGap = 140;
  const stateIds = definition.states.map((state) => state.id);
  const stateIdSet = new Set(stateIds);
  const containerIdByStateId = new Map(
    definition.states.map((state) => [state.id, state.containerId]),
  );
  const adjacency = new Map<string, Set<string>>(
    stateIds.map((stateId) => [stateId, new Set<string>()]),
  );
  for (const transition of definition.transitions) {
    for (const inputId of transition.inputStateIds) {
      if (!stateIdSet.has(inputId)) continue;
      for (const outputId of transition.outputStateIds) {
        // Lay out each process inside its own visual container. Cross-process
        // transitions are positioned between their endpoints later, but must
        // not pull subprocess states into the root-process band.
        if (stateIdSet.has(outputId)
          && containerIdByStateId.get(inputId) === containerIdByStateId.get(outputId)) {
          adjacency.get(inputId)!.add(outputId);
        }
      }
    }
  }

  // Collapse strongly connected components before assigning layers. A plain
  // breadth-first walk keeps increasing the level on a loop until it reaches
  // the state-count guard, which makes cyclic processes drift far to the
  // right. Within a cycle, the existing horizontal order is the user's
  // explicit loop anchor: dragging a node left makes it the first node.
  const components = stronglyConnectedComponents(stateIds, adjacency);
  const componentByState = new Map<string, number>();
  components.forEach((component, index) => {
    for (const stateId of component) componentByState.set(stateId, index);
  });
  const componentEdges = new Map<number, Set<number>>(
    components.map((_, index) => [index, new Set<number>()]),
  );
  const componentIncoming = new Map<number, number>(
    components.map((_, index) => [index, 0]),
  );
  for (const [inputId, outputs] of adjacency) {
    const inputComponent = componentByState.get(inputId);
    if (inputComponent === undefined) continue;
    for (const outputId of outputs) {
      const outputComponent = componentByState.get(outputId);
      if (outputComponent === undefined || outputComponent === inputComponent) continue;
      const edges = componentEdges.get(inputComponent)!;
      if (edges.has(outputComponent)) continue;
      edges.add(outputComponent);
      componentIncoming.set(outputComponent, componentIncoming.get(outputComponent)! + 1);
    }
  }
  const stateById = new Map(definition.states.map((state) => [state.id, state]));
  const orderedComponentStates = components.map((component) => [...component].sort((leftId, rightId) => {
    const left = stateById.get(leftId)!;
    const right = stateById.get(rightId)!;
    return finitePosition(left.position.x) - finitePosition(right.position.x)
      || finitePosition(left.position.y) - finitePosition(right.position.y)
      || left.id.localeCompare(right.id);
  }));
  const componentRank = new Map<number, number>();
  const queue = components
    .map((_, index) => index)
    .filter((index) => componentIncoming.get(index) === 0)
    .sort((left, right) => componentOrder(orderedComponentStates, stateById, left, right));
  for (const index of queue) componentRank.set(index, 0);
  while (queue.length) {
    const component = queue.shift()!;
    const baseRank = componentRank.get(component) ?? 0;
    for (const next of componentEdges.get(component) ?? []) {
      const nextRank = baseRank + orderedComponentStates[component]!.length;
      componentRank.set(next, Math.max(componentRank.get(next) ?? 0, nextRank));
      const remaining = componentIncoming.get(next)! - 1;
      componentIncoming.set(next, remaining);
      if (remaining === 0) {
        queue.push(next);
        queue.sort((left, right) => componentOrder(orderedComponentStates, stateById, left, right));
      }
    }
  }
  // The SCC condensation is a DAG, but keep a deterministic fallback for a
  // malformed graph so the canvas can still render a bounded layout.
  components.forEach((_, index) => {
    if (!componentRank.has(index)) componentRank.set(index, 0);
  });
  const levelByState = new Map<string, number>();
  for (const [component, members] of orderedComponentStates.entries()) {
    const rank = componentRank.get(component) ?? 0;
    members.forEach((stateId, index) => levelByState.set(stateId, rank + index));
  }
  const containerById = new Map(definition.containers.map((container) => [container.id, container]));
  const rowByContainerLevel = new Map<string, number>();
  const layoutEntries = definition.states.map((state) => {
    const level = Math.max(0, levelByState.get(state.id) ?? 0);
    const rowKey = `${state.containerId}\u0000${level}`;
    const row = rowByContainerLevel.get(rowKey) ?? 0;
    rowByContainerLevel.set(rowKey, row + 1);
    const isSubprocess = Boolean(containerById.get(state.containerId)?.parentContainerId);
    return { isSubprocess, level, row, state };
  });
  const rowCountByContainer = new Map<string, number>();
  for (const entry of layoutEntries) {
    rowCountByContainer.set(
      entry.state.containerId,
      Math.max(rowCountByContainer.get(entry.state.containerId) ?? 0, entry.row + 1),
    );
  }
  const orderedContainers = [
    ...definition.containers.filter((container) => !container.parentContainerId),
    ...definition.containers.filter((container) => container.parentContainerId),
  ];
  const baseYByContainer = new Map<string, number>();
  let nextContainerBaseY = 150;
  for (const container of orderedContainers) {
    const isSubprocess = Boolean(container.parentContainerId);
    const rowGap = isSubprocess ? subprocessRowGap : rootRowGap;
    const rowCount = Math.max(1, rowCountByContainer.get(container.id) ?? 1);
    baseYByContainer.set(container.id, nextContainerBaseY);
    // Reserve an airy band below every process container. This prevents
    // multiple roots or subprocesses from being rendered on top of each
    // other while retaining a clear process hierarchy from top to bottom.
    nextContainerBaseY += rowCount * rowGap + 90;
  }
  const states = layoutEntries.map(({ isSubprocess, level, row, state }) => {
    return {
      ...state,
      position: {
        // Keep overview labels readable without forcing a very wide canvas.
        // Collision handling places wide transition pills on a separate row.
        x: (isSubprocess ? 650 : 140) + level * horizontalLayerGap,
        y: (baseYByContainer.get(state.containerId) ?? 150)
          + row * (isSubprocess ? subprocessRowGap : rootRowGap),
      },
    };
  });
  const laidOutStates = new Map(states.map((state) => [state.id, state]));
  const placedTransitionPositions: MachineryPosition[] = [];
  const transitions = definition.transitions.map((transition) => {
    const points = [...transition.inputStateIds, ...transition.outputStateIds]
      .map((stateId) => laidOutStates.get(stateId)?.position)
      .filter((position): position is { x: number; y: number } => Boolean(position));
    if (!points.length) return transition;
    const centered = {
      x: points.reduce((total, point) => total + point.x, 0) / points.length,
      y: points.reduce((total, point) => total + point.y, 0) / points.length
        + (points.length > 2 ? 100 : 0),
    };
    const position = avoidMachineryNodeCollision(
      centered,
      states.map((state) => state.position),
      placedTransitionPositions,
    );
    placedTransitionPositions.push(position);
    return {
      ...transition,
      position,
    };
  });
  return { ...definition, states, transitions, revision: definition.revision + 1 };
}

function avoidMachineryNodeCollision(
  centered: MachineryPosition,
  statePositions: readonly MachineryPosition[],
  transitionPositions: readonly MachineryPosition[],
): MachineryPosition {
  const collides = (candidate: MachineryPosition) =>
    statePositions.some((state) =>
      Math.abs(candidate.x - state.x) < 202
      && Math.abs(candidate.y - state.y) < 82
    ) || transitionPositions.some((transition) =>
      Math.abs(candidate.x - transition.x) < 198
      && Math.abs(candidate.y - transition.y) < 68
    );
  if (!collides(centered)) return centered;

  // Prefer the lower lane so long-span and alternate transitions read as a
  // branch without crossing the primary left-to-right state sequence.
  for (const offset of [100, -100, 150, -150, 200, -200]) {
    const candidate = { x: centered.x, y: Math.max(110, centered.y + offset) };
    if (!collides(candidate)) return candidate;
  }
  return centered;
}

function stronglyConnectedComponents(
  stateIds: readonly string[],
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): string[][] {
  let nextIndex = 0;
  const indexByState = new Map<string, number>();
  const lowLinkByState = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  const visit = (stateId: string) => {
    indexByState.set(stateId, nextIndex);
    lowLinkByState.set(stateId, nextIndex);
    nextIndex += 1;
    stack.push(stateId);
    onStack.add(stateId);
    for (const nextStateId of adjacency.get(stateId) ?? []) {
      if (!indexByState.has(nextStateId)) {
        visit(nextStateId);
        lowLinkByState.set(
          stateId,
          Math.min(lowLinkByState.get(stateId)!, lowLinkByState.get(nextStateId)!),
        );
      } else if (onStack.has(nextStateId)) {
        lowLinkByState.set(
          stateId,
          Math.min(lowLinkByState.get(stateId)!, indexByState.get(nextStateId)!),
        );
      }
    }
    if (lowLinkByState.get(stateId) !== indexByState.get(stateId)) return;
    const component: string[] = [];
    let member: string | undefined;
    do {
      member = stack.pop();
      if (member === undefined) break;
      onStack.delete(member);
      component.push(member);
    } while (member !== stateId);
    components.push(component);
  };
  for (const stateId of stateIds) {
    if (!indexByState.has(stateId)) visit(stateId);
  }
  return components;
}

function componentOrder(
  members: readonly string[][],
  stateById: ReadonlyMap<string, MachineryState>,
  leftIndex: number,
  rightIndex: number,
): number {
  const left = stateById.get(members[leftIndex]![0]!);
  const right = stateById.get(members[rightIndex]![0]!);
  return finitePosition(left?.position.x) - finitePosition(right?.position.x)
    || finitePosition(left?.position.y) - finitePosition(right?.position.y)
    || String(left?.id ?? "").localeCompare(String(right?.id ?? ""));
}

function finitePosition(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Returns the portion of a process definition that determines graph layout.
 * Position changes are intentionally excluded so that manual vertical ordering
 * remains stable while auto-layout is enabled.
 */
export function machineryGraphTopologyKey(definition: MachineryProcessDefinition): string {
  return JSON.stringify({
    containers: definition.containers.map((container) => {
      const implicitTransition = "implicitTransition" in container
        ? container.implicitTransition
        : undefined;
      return {
        id: container.id,
        parentContainerId: container.parentContainerId ?? null,
        parentLink: container.parentLink
        ? {
            linkTypeId: container.parentLink.linkTypeId,
            direction: container.parentLink.direction,
          }
        : null,
        processObjectId: container.processObjectId,
        implicitTransition: implicitTransition
          ? {
              inputStateIds: [...implicitTransition.inputStateIds].sort(),
              outputStateIds: [...implicitTransition.outputStateIds].sort(),
            }
          : null,
      };
    }),
    states: definition.states.map((state) => ({
      id: state.id,
      containerId: state.containerId,
    })),
    transitions: definition.transitions.map((transition) => ({
      id: transition.id,
      containerId: transition.containerId,
      inputStateIds: [...transition.inputStateIds].sort(),
      outputStateIds: [...transition.outputStateIds].sort(),
    })),
  });
}

export function nextMachineryElementId(prefix: string, elements: readonly { id: string }[]): string {
  const used = new Set(elements.map((element) => element.id));
  let index = elements.length + 1;
  while (used.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

export function machineryStateById(states: readonly MachineryState[], id: string): MachineryState | undefined {
  return states.find((state) => state.id === id);
}

function uniqueMachineryMiningId(base: string, used: ReadonlySet<string>): string {
  const normalized = base.trim() || "mined-element";
  if (!used.has(normalized)) return normalized;
  let index = 2;
  while (used.has(`${normalized}-${index}`)) index += 1;
  return `${normalized}-${index}`;
}

function machineryMiningSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "") || "value";
}

function machineryMiningTitle(value: string): string {
  return value
    .split(/[_-]/u)
    .map((part) => (part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : ""))
    .join(" ");
}

function machineryMiningTransitionTitle(fromState: string, toState: string): string {
  return `${machineryMiningTitle(fromState)} to ${machineryMiningTitle(toState)}`;
}

function stateKey(processObjectId: string, state: string): string {
  return `${processObjectId}\u0000${state}`;
}

function splitStateKey(key: string): [string, string] {
  const [processObjectId = "", state = ""] = key.split("\u0000");
  return [processObjectId, state];
}

function transitionKey(processObjectId: string, fromState: string, toState: string): string {
  return `${processObjectId}\u0000${fromState}\u0000${toState}`;
}

function splitTransitionKey(key: string): [string, string, string] {
  const [processObjectId = "", fromState = "", toState = ""] = key.split("\u0000");
  return [processObjectId, fromState, toState];
}

function processInstanceKey(processObjectId: string, processId: string): string {
  return `${processObjectId}\u0000${processId}`;
}

function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

function average(values: readonly number[]): number {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = values.slice().sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
