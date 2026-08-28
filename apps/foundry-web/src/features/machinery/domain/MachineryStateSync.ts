import type {
  MachineryProcessDefinition,
  MachineryState,
} from "#shared/machinery";
import { nextMachineryElementId } from "./MachineryProcessModel";

/**
 * The canonical state values exposed by an Ontology enum-backed property.
 *
 * Machinery treats those values as the source of truth for the states in a
 * process container. Keeping this input as a map makes the synchronizer pure
 * and keeps catalog/API concerns out of the graph domain.
 */
export type MachineryStateEnumValues = ReadonlyMap<string, readonly string[]>;

/**
 * Synchronize graph states with the enum values of their bound state
 * properties. Existing state ids, labels, flags, positions, and transition
 * ids are retained whenever their value still exists in the enum. New enum
 * values receive deterministic state ids; stale values and dangling graph
 * references are removed so the returned definition remains renderable.
 *
 * The original object is returned when no enum-backed process has changed.
 * Callers can therefore use reference equality to avoid marking a resource
 * dirty on every render.
 */
export function syncMachineryStateEnumValues(
  definition: MachineryProcessDefinition,
  enumValuesByProcessObjectId: MachineryStateEnumValues,
): MachineryProcessDefinition {
  if (!enumValuesByProcessObjectId.size || !definition.processObjects.length) {
    return definition;
  }

  const containerByProcessObjectId = new Map(
    definition.containers.map((container) => [container.processObjectId, container]),
  );
  const states = [...definition.states];
  const staleStateIds = new Set<string>();
  let changed = false;

  for (const processObject of definition.processObjects) {
    const enumValues = normalizedEnumValues(
      enumValuesByProcessObjectId.get(processObject.id),
    );
    if (!enumValues.length) continue;
    const container = containerByProcessObjectId.get(processObject.id);
    if (!container) continue;

    const containerStates = states.filter((state) => state.containerId === container.id);
    const stateByValue = new Map(containerStates.map((state) => [state.value, state]));
    for (const state of containerStates) {
      if (!enumValues.includes(state.value)) staleStateIds.add(state.id);
    }

    for (const value of enumValues) {
      if (stateByValue.has(value)) continue;
      const state: MachineryState = {
        id: nextMachineryElementId("state", states),
        containerId: container.id,
        label: value,
        value,
        position: nextStatePosition(containerStates),
      };
      states.push(state);
      containerStates.push(state);
      stateByValue.set(value, state);
      changed = true;
    }
  }

  if (!staleStateIds.size && !changed) return definition;

  const remainingStates = states.filter((state) => !staleStateIds.has(state.id));
  if (remainingStates.length !== definition.states.length) changed = true;
  const remainingStateIds = new Set(remainingStates.map((state) => state.id));

  const transitions = definition.transitions
    .map((transition) => {
      const inputStateIds = transition.inputStateIds.filter((id) => remainingStateIds.has(id));
      const outputStateIds = transition.outputStateIds.filter((id) => remainingStateIds.has(id));
      if (
        inputStateIds.length === transition.inputStateIds.length
        && outputStateIds.length === transition.outputStateIds.length
      ) {
        return transition;
      }
      changed = true;
      return { ...transition, inputStateIds, outputStateIds };
    })
    .filter((transition) => transition.inputStateIds.length > 0 && transition.outputStateIds.length > 0);

  const containers = definition.containers.map((container) => {
    const implicitTransition = "implicitTransition" in container
      ? container.implicitTransition
      : undefined;
    if (!implicitTransition) return container;
    const inputStateIds = implicitTransition.inputStateIds.filter((id: string) => remainingStateIds.has(id));
    const outputStateIds = implicitTransition.outputStateIds.filter((id: string) => remainingStateIds.has(id));
    if (
      inputStateIds.length === implicitTransition.inputStateIds.length
      && outputStateIds.length === implicitTransition.outputStateIds.length
    ) {
      return container;
    }
    changed = true;
    if (!inputStateIds.length || !outputStateIds.length) {
      // Keep a subprocess boundary valid when an enum removes one of its
      // parent boundary states. Prefer the remaining initial/terminal states;
      // this mirrors the official graph's state-property synchronization
      // without leaving a dangling reference in the saved definition.
      const parentStates = container.parentContainerId
        ? remainingStates.filter((state) => state.containerId === container.parentContainerId)
        : [];
      const fallbackInput = inputStateIds[0]
        ?? parentStates.find((state) => state.initial)?.id
        ?? parentStates[0]?.id;
      const fallbackOutput = outputStateIds[0]
        ?? parentStates.find((state) => state.terminal)?.id
        ?? parentStates[parentStates.length - 1]?.id;
      if (fallbackInput && fallbackOutput) {
        return {
          ...container,
          implicitTransition: {
            inputStateIds: [fallbackInput],
            outputStateIds: [fallbackOutput],
          },
        };
      }
      if (container.parentContainerId) {
        const { implicitTransition: _implicitTransition, ...withoutBoundary } = container;
        return withoutBoundary;
      }
      return container;
    }
    return {
      ...container,
      implicitTransition: { inputStateIds, outputStateIds },
    };
  });

  return changed
    ? { ...definition, states: remainingStates, transitions, containers }
    : definition;
}

function normalizedEnumValues(values: readonly string[] | undefined): string[] {
  if (!values?.length) return [];
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function nextStatePosition(
  containerStates: readonly MachineryState[],
): { x: number; y: number } {
  const rightMost = containerStates.reduce(
    (max, state) => Math.max(max, Number.isFinite(state.position.x) ? state.position.x : 0),
    0,
  );
  const y = 150 + (containerStates.length % 6) * 150;
  // Keep a new state visible before the caller applies the official
  // left-to-right auto-layout.
  return { x: rightMost + 380, y };
}
