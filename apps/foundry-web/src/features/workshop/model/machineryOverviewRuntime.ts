// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import type {
  MachineryProcessDefinition,
  MachineryProcessLogEvent,
} from "#shared/machinery";
import type { MachineryGraphSelection } from "../../machinery/components/MachineryGraphCanvas";

export function machinerySelectionProcessIds(
  definition: MachineryProcessDefinition,
  events: readonly MachineryProcessLogEvent[],
  selection: MachineryGraphSelection,
): string[] {
  if (!selection) return [];
  if (selection.kind === "container") {
    return unique(events.map((event) => event.processId));
  }
  if (selection.kind === "state") {
    const stateValue = definition.states.find(
      (state) => state.id === selection.id,
    )?.value;
    if (!stateValue) return [];
    if (definition.analysis.nodeSelection === "ever") {
      return unique(
        events
          .filter((event) => event.newState === stateValue)
          .map((event) => event.processId),
      );
    }
    return unique(
      [...groupByProcess(events)].flatMap(([processId, processEvents]) =>
        ordered(processEvents).at(-1)?.newState === stateValue
          ? [processId]
          : [],
      ),
    );
  }
  const transition = definition.transitions.find(
    (candidate) => candidate.id === selection.id,
  );
  if (!transition) return [];
  const stateById = new Map(
    definition.states.map((state) => [state.id, state.value]),
  );
  const pairs = new Set(
    transition.inputStateIds.flatMap((inputId) =>
      transition.outputStateIds.map(
        (outputId) =>
          `${stateById.get(inputId) ?? ""}\u0000${stateById.get(outputId) ?? ""}`,
      ),
    ),
  );
  if (definition.analysis.edgeSelection === "ever") {
    return unique(
      events
        .filter(
          (event) =>
            Boolean(event.oldState) &&
            pairs.has(`${event.oldState}\u0000${event.newState}`),
        )
        .map((event) => event.processId),
    );
  }
  return unique(
    [...groupByProcess(events)].flatMap(([processId, processEvents]) => {
      const transitions = ordered(processEvents).filter(
        (event) => event.oldState,
      );
      const last = transitions.at(-1);
      return last && pairs.has(`${last.oldState}\u0000${last.newState}`)
        ? [processId]
        : [];
    }),
  );
}

function groupByProcess(
  events: readonly MachineryProcessLogEvent[],
): Map<string, MachineryProcessLogEvent[]> {
  const grouped = new Map<string, MachineryProcessLogEvent[]>();
  for (const event of events)
    grouped.set(event.processId, [
      ...(grouped.get(event.processId) ?? []),
      event,
    ]);
  return grouped;
}

function ordered(
  events: readonly MachineryProcessLogEvent[],
): MachineryProcessLogEvent[] {
  return [...events].sort(
    (left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp),
  );
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
