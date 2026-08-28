import { describe, expect, it } from "vitest";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import { syncMachineryStateEnumValues } from "./MachineryStateSync";

describe("syncMachineryStateEnumValues", () => {
  it("adds ontology enum values to the bound process container", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const synced = syncMachineryStateEnumValues(definition, new Map([
      ["port-call-object", [
        "planned",
        "approaching",
        "at_anchor",
        "readiness_hold",
        "berthed",
        "cargo_operations",
        "departed",
        "completed",
        "cancelled",
      ]],
    ]));

    expect(synced).not.toBe(definition);
    expect(synced.states.filter((state) => state.containerId === "port-call-process").map((state) => state.value)).toContain("readiness_hold");
    expect(syncMachineryStateEnumValues(synced, new Map([
      ["port-call-object", ["planned", "approaching", "at_anchor", "readiness_hold", "berthed", "cargo_operations", "departed", "completed", "cancelled"]],
    ]))).toBe(synced);
  });

  it("removes stale states and dangling graph references", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const withStaleState = {
      ...definition,
      states: [
        ...definition.states,
        {
          id: "obsolete-state",
          containerId: "port-call-process",
          label: "Obsolete",
          value: "obsolete",
          position: { x: 10, y: 10 },
        },
      ],
      transitions: [
        ...definition.transitions,
        {
          id: "obsolete-transition",
          containerId: "port-call-process",
          label: "Obsolete transition",
          kind: "automation" as const,
          inputStateIds: ["obsolete-state"],
          outputStateIds: ["planned"],
          position: { x: 20, y: 20 },
          automation: { trigger: "schedule" as const },
        },
      ],
    };
    const synced = syncMachineryStateEnumValues(withStaleState, new Map([
      ["port-call-object", ["planned", "approaching", "at_anchor", "berthed", "cargo_operations", "departed", "completed", "cancelled"]],
    ]));

    expect(synced.states.some((state) => state.id === "obsolete-state")).toBe(false);
    expect(synced.transitions.some((transition) => transition.id === "obsolete-transition")).toBe(false);
  });

  it("keeps a subprocess boundary valid when a parent enum removes its anchor", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const synced = syncMachineryStateEnumValues(definition, new Map([
      ["port-call-object", ["planned", "approaching", "berthed", "cargo_operations", "departed", "completed", "cancelled"]],
    ]));
    const readiness = synced.containers.find((container) => container.id === "readiness-decision-process");
    expect(readiness && "implicitTransition" in readiness ? readiness.implicitTransition : undefined).toEqual({
      inputStateIds: ["planned"],
      outputStateIds: ["berthed"],
    });
  });

  it("does not alter process objects without an enum contract", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    expect(syncMachineryStateEnumValues(definition, new Map([
      ["unknown-process", ["new-state"]],
    ]))).toBe(definition);
  });
});
