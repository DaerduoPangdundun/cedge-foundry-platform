// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { describe, expect, it } from "vitest";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import { enrichMachineryChangelog } from "../../machinery/domain/MachineryProcessModel";
import { machinerySelectionProcessIds } from "./machineryOverviewRuntime";

const definition = createSingaporePortCallMachineryDefinition();
const events = enrichMachineryChangelog([
  {
    eventId: "a-1",
    processId: "a",
    state: "at_anchor",
    timestamp: "2026-08-01T00:00:00Z",
  },
  {
    eventId: "a-2",
    processId: "a",
    state: "berthed",
    timestamp: "2026-08-01T01:00:00Z",
  },
  {
    eventId: "b-1",
    processId: "b",
    state: "at_anchor",
    timestamp: "2026-08-01T02:00:00Z",
  },
]);

describe("Machinery Overview dynamic ObjectSet output", () => {
  it("uses current state semantics for node selections", () => {
    const state = definition.states.find(
      (candidate) => candidate.value === "at_anchor",
    )!;
    expect(
      machinerySelectionProcessIds(definition, events, {
        kind: "state",
        id: state.id,
      }),
    ).toEqual(["b"]);
  });

  it("uses the configured edge semantics for transition selections", () => {
    const transition = definition.transitions.find((candidate) => {
      const input = definition.states.find(
        (state) => state.id === candidate.inputStateIds[0],
      );
      const output = definition.states.find(
        (state) => state.id === candidate.outputStateIds[0],
      );
      return input?.value === "at_anchor" && output?.value === "berthed";
    })!;
    expect(
      machinerySelectionProcessIds(definition, events, {
        kind: "transition",
        id: transition.id,
      }),
    ).toEqual(["a"]);
  });
});
