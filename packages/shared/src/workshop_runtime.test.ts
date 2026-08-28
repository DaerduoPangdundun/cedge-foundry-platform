import { describe, expect, it } from "vitest";
import { compileWorkshopModule } from "./workshop_compiler.js";
import type { WorkshopModule } from "./workshop_module.js";
import {
  createWorkshopRuntimeState,
  executeWorkshopEventPlan,
  workshopDemandedVariablesForPage,
  workshopEventIdsForTrigger
} from "./workshop_runtime.js";

describe("Workshop runtime", () => {
  it("copies variable values immediately while only invalidating downstream computations", () => {
    const module = runtimeModule();
    const compiled = compileWorkshopModule(module);
    const initial = createWorkshopRuntimeState(module);

    const result = executeWorkshopEventPlan(compiled, initial, "submit-search");

    expect(result.state.variables.query?.value).toBe("delay");
    expect(result.state.variables.results?.status).toBe("stale");
    expect(result.commands).toEqual([{
      kind: "execute_action",
      actionTypeId: "searchFlights",
      parameters: { query: "delay" }
    }]);
    expect(initial.variables.query?.value).toBe("");
  });

  it("emits explicit recompute commands without eagerly evaluating dependent variables", () => {
    const module = runtimeModule();
    const compiled = compileWorkshopModule(module);
    const initial = createWorkshopRuntimeState(module);

    const result = executeWorkshopEventPlan(compiled, initial, "recompute-results");

    expect(result.state.variables.results?.status).toBe("stale");
    expect(result.commands).toEqual([{ kind: "recompute_variable", variableId: "results" }]);
  });

  it("plans visible page demand and respects event-only recompute policy", () => {
    const module = runtimeModule();
    module.variables.find((variable) => variable.id === "results")!.settings = { recompute: "event_only" };
    const compiled = compileWorkshopModule(module);

    expect(workshopDemandedVariablesForPage(compiled, "search")).toEqual(["draft-query", "query"]);
  });

  it("matches generic triggers without widget-specific runtime branches", () => {
    const module = runtimeModule();

    expect(workshopEventIdsForTrigger(module, {
      kind: "widget",
      widgetId: "query-input",
      eventId: "submit"
    })).toEqual(["submit-search", "recompute-results"]);
  });
});

function runtimeModule(): WorkshopModule {
  return {
    id: "search",
    name: "Search",
    variables: [
      {
        id: "draft-query",
        name: "Draft query",
        type: { kind: "string" },
        definition: { kind: "static", value: "delay" }
      },
      {
        id: "query",
        name: "Query",
        type: { kind: "string" },
        definition: { kind: "static", value: "" }
      },
      {
        id: "results",
        name: "Results",
        type: { kind: "object_set", objectTypeIds: ["Flight"] },
        definition: {
          kind: "ontology_object_set",
          objectTypeIds: ["Flight"],
          filters: [{ propertyId: "description", operator: "contains", valueVariableId: "query" }]
        }
      }
    ],
    widgets: [{
      id: "query-input",
      kind: "text_input",
      name: "Query",
      inputs: { value: { variableId: "draft-query" } },
      outputs: {},
      configuration: {}
    }, {
      id: "results-table",
      kind: "object_table",
      name: "Results",
      inputs: { objects: { variableId: "results" } },
      outputs: {},
      configuration: {}
    }],
    layout: {
      pages: [{
        id: "search",
        title: "Search",
        root: {
          id: "search-root",
          kind: "container",
          direction: "rows",
          children: [
            { id: "query-slot", kind: "widget", widgetId: "query-input" },
            { id: "results-slot", kind: "widget", widgetId: "results-table" }
          ]
        }
      }],
      overlays: []
    },
    events: [{
      id: "submit-search",
      trigger: { kind: "widget", widgetId: "query-input", eventId: "submit" },
      effects: [
        { kind: "set_variable", targetVariableId: "query", sourceVariableId: "draft-query" },
        { kind: "execute_action", actionTypeId: "searchFlights", parameterBindings: { query: "query" } }
      ]
    }, {
      id: "recompute-results",
      trigger: { kind: "widget", widgetId: "query-input", eventId: "submit" },
      effects: [{ kind: "recompute_variable", variableId: "results" }]
    }],
    settings: {
      defaultPageId: "search",
      routing: { enabled: false, preservePage: false },
      stateSaving: { enabled: false, preservePage: false }
    }
  };
}
