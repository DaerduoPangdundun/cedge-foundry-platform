import { describe, expect, it } from "vitest";
import {
  isMachineryDefinitionEnvelope,
  isMachineryProcessDefinition,
  isMachineryWidgetSettings,
  machineryProcessObjectIdFromRootInputPort,
  machineryProcessObjectIdsFromOutputPorts,
  machineryRootProcessIdentity,
  machineryRootProcessInputPortId,
} from "./machinery.js";
import { createSingaporePortCallMachineryDefinition } from "./machinery_maritime.js";

describe("Machinery widget settings", () => {
  it("accepts only the complete canonical Machinery definition shape", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    expect(isMachineryProcessDefinition(definition)).toBe(true);
    expect(isMachineryDefinitionEnvelope({
      kind: "machinery_process_definition",
      savedAt: "2026-08-13T00:00:00.000Z",
      definition,
    })).toBe(true);
    expect(isMachineryProcessDefinition({ ...definition, containers: null })).toBe(false);
    expect(isMachineryDefinitionEnvelope({
      kind: "machinery_process_definition",
      savedAt: "2026-08-13T00:00:00.000Z",
      definition: { ...definition, logBindings: [{ id: "broken" }] },
    })).toBe(false);
  });

  it("accepts the complete official analysis contract and rejects partial settings", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    expect(isMachineryWidgetSettings({
      ...definition.analysis,
      analysisPanel: "paths",
    })).toBe(true);
    expect(isMachineryWidgetSettings({
      activeMetricViewId: "historical-count",
      metricViews: definition.analysis.metricViews,
    })).toBe(false);
  });

  it("rejects mixed Action and Automation transition contracts", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const action = definition.transitions.find((transition) => transition.kind === "action");
    const automation = definition.transitions.find((transition) => transition.kind === "automation");
    if (!action || !automation) throw new Error("Singapore fixture must contain both transition kinds.");

    expect(isMachineryProcessDefinition({
      ...definition,
      transitions: definition.transitions.map((transition) => transition.id === action.id
        ? { ...transition, automation: { trigger: "object-change" as const } }
        : transition),
    })).toBe(false);
    expect(isMachineryProcessDefinition({
      ...definition,
      transitions: definition.transitions.map((transition) => transition.id === automation.id
        ? { ...transition, actionTypeRid: "stale.action-rid" }
        : transition),
    })).toBe(false);
  });

  it("validates governed Automation effects as distinct platform references", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const automation = definition.transitions.find((transition) => transition.kind === "automation");
    if (!automation) throw new Error("Singapore fixture must contain an automation transition.");
    expect(automation.automation?.effects).toEqual([
      expect.objectContaining({ kind: "notification" }),
    ]);
    expect(isMachineryProcessDefinition(definition)).toBe(true);
    expect(isMachineryProcessDefinition({
      ...definition,
      transitions: definition.transitions.map((transition) => transition.id === automation.id
        ? {
            ...transition,
            automation: {
              ...transition.automation,
              effects: [{ id: "broken-logic", kind: "logic", functionId: "wrong-field" }],
            },
          }
        : transition),
    })).toBe(false);
    expect(isMachineryProcessDefinition({
      ...definition,
      transitions: definition.transitions.map((transition) => transition.id === automation.id
        ? {
            ...transition,
            automation: {
              ...transition.automation,
              effects: [
                { id: "notify", kind: "notification", target: "ops" },
                { id: "notify", kind: "notification", target: "safety" },
              ],
            },
          }
        : transition),
    })).toBe(false);
  });

  it("uses exact typed root input ports and collision-safe root identities", () => {
    expect(machineryRootProcessInputPortId("port-call-object")).toBe("root:port-call-object");
    expect(machineryProcessObjectIdFromRootInputPort("root:port-call-object")).toBe("port-call-object");
    expect(machineryProcessObjectIdFromRootInputPort("process:port-call-object")).toBeNull();
    expect(machineryRootProcessIdentity("port-call-object", "42"))
      .not.toBe(machineryRootProcessIdentity("vessel-visit-object", "42"));
  });

  it("only returns explicitly bound process outputs once", () => {
    expect(machineryProcessObjectIdsFromOutputPorts([
      "process:port-call-object",
      "process:decision-case-object",
      "process:port-call-object",
      "root:port-call-object",
      "other",
    ])).toEqual([
      "port-call-object",
      "decision-case-object",
    ]);
  });

  it("rejects duplicate metric view identifiers", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    expect(isMachineryWidgetSettings({
      ...definition.analysis,
      metricViews: [definition.analysis.metricViews[0]!, definition.analysis.metricViews[0]!],
      analysisPanel: "paths",
    })).toBe(false);
  });

  it("fails closed for malformed nested metric settings", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    expect(isMachineryWidgetSettings({
      ...definition.analysis,
      metricViews: [{
        ...definition.analysis.metricViews[0]!,
        format: null,
        conditionalColoring: [null],
      }],
      analysisPanel: "paths",
    })).toBe(false);
  });

  it("rejects duplicate conditional color rule identifiers", () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const view = definition.analysis.metricViews[0]!;
    const rule = { id: "threshold", operator: "gte" as const, threshold: 1, color: "red" as const };
    expect(isMachineryWidgetSettings({
      ...definition.analysis,
      metricViews: [{ ...view, conditionalColoring: [rule, rule] }],
      analysisPanel: "paths",
    })).toBe(false);
  });
});
