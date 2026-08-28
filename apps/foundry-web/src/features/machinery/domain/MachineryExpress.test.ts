import { describe, expect, it } from "vitest";
import {
  WORKSHOP_WIDGET_MANIFESTS,
  validateAndCompileWorkshopModule,
} from "#shared/workshop";
import { createMachinerySampleProcess } from "./MachinerySampleProcess";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import {
  bindMachineryExpressObjectSets,
  buildMachineryExpressDraft,
} from "./MachineryExpress";

describe("Machinery Express module", () => {
  it("creates a canonical Workshop module with one root input per root process", () => {
    const definition = createMachinerySampleProcess();
    const draft = buildMachineryExpressDraft(definition, "sg-port-call-lifecycle");

    expect(draft.widgets).toHaveLength(1);
    expect(draft.widgets[0]).toMatchObject({
      kind: "machineryOverview",
      configuration: {
        machineryResourceId: "sg-port-call-lifecycle",
        machineryRootProcessObjectIds: ["port-call-object"],
      },
      inputs: {
        "root:port-call-object": { variableId: "machinery-root-port-call-object" },
      },
      outputs: {
        "process:port-call-object": { variableId: "machinery-output-port-call-object" },
      },
    });
    expect(draft.variables[0]).toMatchObject({
      id: "machinery-root-port-call-object",
      type: { kind: "object_set", objectTypeIds: ["PortCall"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["PortCall"] },
    });
    expect(draft.variables[1]).toMatchObject({
      id: "machinery-output-port-call-object",
      type: { kind: "object_set", objectTypeIds: ["PortCall"] },
      definition: {
        kind: "widget_output",
        widgetId: "machinery-overview",
        outputId: "process:port-call-object",
      },
    });
    expect(validateAndCompileWorkshopModule(draft, WORKSHOP_WIDGET_MANIFESTS).ok).toBe(true);
  });

  it("adds saved ObjectSet bindings without changing the Machinery contract", () => {
    const draft = buildMachineryExpressDraft(createMachinerySampleProcess(), "machinery");
    const bound = bindMachineryExpressObjectSets(draft, {
      "machinery-root-port-call-object": "saved-port-calls",
    });

    expect(bound.variables[0]?.definition).toMatchObject({
      kind: "ontology_object_set",
      savedObjectSetId: "saved-port-calls",
    });
    expect(bound.variables[1]?.definition).toMatchObject({
      kind: "widget_output",
      outputId: "process:port-call-object",
    });
    expect(bound.widgets[0]?.configuration).toMatchObject({
      machineryResourceId: "machinery",
    });
  });

  it("creates a dynamic output for every Singapore process, including the nested readiness process", () => {
    const draft = buildMachineryExpressDraft(
      createSingaporePortCallMachineryDefinition(),
      "sg-port-call-lifecycle",
    );
    const widget = draft.widgets[0]!;

    expect(Object.keys(widget.outputs)).toEqual([
      "process:port-call-object",
      "process:readiness-decision-object",
    ]);
    expect(draft.variables.filter((variable) => variable.definition.kind === "widget_output"))
      .toHaveLength(2);
    expect(validateAndCompileWorkshopModule(draft, WORKSHOP_WIDGET_MANIFESTS).ok).toBe(true);
  });
});
