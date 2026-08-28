import { describe, expect, it } from "vitest";
import {
  assertCanonicalWorkshopModuleInput,
  compileWorkshopModule,
  validateAndCompileWorkshopModule,
  WorkshopCompilationError
} from "./workshop_compiler.js";
import type {
  WorkshopModule,
  WorkshopVariable,
  WorkshopWidgetManifest
} from "./workshop_module.js";

describe("Workshop module compiler", () => {
  it("compiles a lazy variable dependency graph from visible widget demand", () => {
    const compiled = compileWorkshopModule(moduleFixture(), manifests());

    expect(compiled.variableOrder.indexOf("status-filter")).toBeLessThan(compiled.variableOrder.indexOf("flights"));
    expect(compiled.variableOrder.indexOf("flights")).toBeLessThan(compiled.variableOrder.indexOf("flight-count"));
    expect(compiled.variableDependencies).toMatchObject({
      flights: ["status-filter"],
      "flight-count": ["flights"]
    });
    expect(new Set(compiled.pageDemand.inbox)).toEqual(new Set(["status-filter", "flights", "flight-count"]));
  });

  it("preserves declared event effect order", () => {
    const compiled = compileWorkshopModule(moduleFixture(), manifests());

    expect(compiled.eventPlans["open-details"]?.effects.map((effect) => effect.kind)).toEqual([
      "set_variable",
      "recompute_variable",
      "navigate_page"
    ]);
  });

  it("rejects cycles in variable definitions", () => {
    const module = moduleFixture();
    module.variables = [
      transformation("first", ["second"]),
      transformation("second", ["first"])
    ];

    const result = validateAndCompileWorkshopModule(module);

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "variable.dependency_cycle" })
    ]));
  });

  it("requires stable external IDs for interface, routing, and saved state", () => {
    const module = moduleFixture();
    module.variables[0] = {
      ...module.variables[0],
      settings: { routing: true }
    } as WorkshopVariable;

    const result = validateAndCompileWorkshopModule(module, manifests());

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "variable.external_id_required" })
    ]));
  });

  it("validates widget ports and layout variable types from manifests", () => {
    const module = moduleFixture();
    module.layout.pages[0]!.root.visibilityVariableId = "status-filter";
    module.widgets[0]!.inputs.missing = { variableId: "flight-count" };

    const result = validateAndCompileWorkshopModule(module, manifests());

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "layout.variable_type" }),
      expect.objectContaining({ code: "widget.port_missing" })
    ]));
  });

  it("requires typed inputs per root and outputs only in the process namespace", () => {
    const module = moduleFixture();
    module.widgets[0] = {
      ...module.widgets[0]!,
      kind: "machineryOverview",
      inputs: { "root:flight-process": { variableId: "flights" } },
      outputs: { "process:flight-process": { variableId: "selected-flight" } },
      configuration: {
        machineryResourceId: "machinery-flight",
        machineryRootProcessObjectIds: ["flight-process"],
        machinerySettings: {
          metricViews: [{ id: "count", label: "Count", nodeMetric: "historical-count" }],
          activeMetricViewId: "count",
          conformanceFiltering: true,
          showTransitionNodes: true,
          showSubprocesses: true,
          showDeviations: false,
          includeDeviationsInOutput: false,
          nodeSelection: "current",
          edgeSelection: "ever",
          analysisPanel: "paths",
        },
      },
    };
    module.variables[3] = {
      ...module.variables[3]!,
      definition: {
        kind: "widget_output",
        widgetId: "flight-table",
        outputId: "process:flight-process",
      },
    };
    const typedManifests = [
      {
        kind: "machineryOverview",
        displayName: "Machinery Overview",
        inputs: [],
        dynamicInputs: [{ idPrefix: "root:", acceptedTypes: ["object_set"] }],
        outputs: [],
        dynamicOutputs: [{ idPrefix: "process:", acceptedTypes: ["object_set"] }],
        events: ["selection_change"],
        configurationSchema: {},
      },
      manifests()[1]!,
    ] satisfies WorkshopWidgetManifest[];

    expect(validateAndCompileWorkshopModule(module, typedManifests).ok).toBe(true);
    module.widgets[0]!.inputs = {};
    expect(validateAndCompileWorkshopModule(module, typedManifests).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "widget.port_required" })]),
    );
    module.widgets[0]!.inputs = { "root:flight-process": { variableId: "flights" } };
    module.widgets[0]!.outputs = { "process:": { variableId: "selected-flight" } };
    expect(validateAndCompileWorkshopModule(module, typedManifests).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "widget.port_missing" })]),
    );
  });

  it("validates array element types for typed widget ports", () => {
    const module = moduleFixture();
    module.variables.push({
      id: "pause-labels",
      name: "Pause labels",
      type: { kind: "array", elementType: "string" },
      definition: { kind: "static", value: [] }
    });
    module.widgets[0]!.inputs.pause_at = { variableId: "pause-labels" };
    const typedManifests = manifests().map((manifest, index) => index === 0 ? {
      ...manifest,
      inputs: [...manifest.inputs, {
        id: "pause_at",
        acceptedTypes: ["array"],
        acceptedArrayElementTypes: ["date", "timestamp"]
      }]
    } satisfies WorkshopWidgetManifest : manifest);

    const result = validateAndCompileWorkshopModule(module, typedManifests);

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "widget.port_type", path: "widgets[0].inputs.pause_at" })
    ]));
  });

  it("validates manifest-declared widget configuration fields", () => {
    const module = moduleFixture();
    module.widgets[0]!.configuration = {
      timelineEnabled: "yes",
      timeZone: "mars"
    };
    const configuredManifests = manifests().map((manifest, index) => index === 0 ? {
      ...manifest,
      configurationSchema: {
        timelineEnabled: "boolean",
        timeZone: ["local", "utc"]
      }
    } satisfies WorkshopWidgetManifest : manifest);

    const result = validateAndCompileWorkshopModule(module, configuredManifests);

    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "widget.configuration_type",
        path: "widgets[0].configuration.timelineEnabled"
      }),
      expect.objectContaining({
        code: "widget.configuration_type",
        path: "widgets[0].configuration.timeZone"
      })
    ]));
  });

  it("refuses legacy builder fields in the main contract", () => {
    expect(() => assertCanonicalWorkshopModuleInput({
      ...moduleFixture(),
      objectVariables: []
    })).toThrowError(WorkshopCompilationError);

    const result = validateAndCompileWorkshopModule({
      ...moduleFixture(),
      dataSources: []
    } as WorkshopModule);
    expect(result.ok).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "module.legacy_field", path: "module.dataSources" })
    ]));
  });
});

function moduleFixture(): WorkshopModule {
  return {
    id: "flight-inbox",
    name: "Flight inbox",
    variables: [
      {
        id: "status-filter",
        name: "Status filter",
        type: { kind: "string" },
        definition: { kind: "static", value: "UNRESOLVED" },
        settings: { externalId: "status", routing: true, stateSaving: true }
      },
      {
        id: "flights",
        name: "Flights",
        type: { kind: "object_set", objectTypeIds: ["Flight"] },
        definition: {
          kind: "ontology_object_set",
          objectTypeIds: ["Flight"],
          filters: [{ propertyId: "status", operator: "equals", valueVariableId: "status-filter" }]
        }
      },
      {
        id: "flight-count",
        name: "Flight count",
        type: { kind: "numeric" },
        definition: { kind: "aggregation", inputVariableId: "flights", operation: "count" }
      },
      {
        id: "selected-flight",
        name: "Selected flight",
        type: { kind: "object_set", objectTypeIds: ["Flight"] },
        definition: { kind: "widget_output", widgetId: "flight-table", outputId: "selected_objects" }
      }
    ],
    widgets: [
      {
        id: "flight-table",
        kind: "object_table",
        name: "Flight table",
        inputs: { objects: { variableId: "flights" } },
        outputs: { selected_objects: { variableId: "selected-flight" } },
        configuration: {}
      },
      {
        id: "flight-count-card",
        kind: "metric_card",
        name: "Flight count",
        inputs: { value: { variableId: "flight-count" } },
        outputs: {},
        configuration: {}
      }
    ],
    layout: {
      pages: [
        {
          id: "inbox",
          externalId: "inbox",
          title: "Inbox",
          root: {
            id: "inbox-root",
            kind: "container",
            direction: "columns",
            children: [
              { id: "flight-table-slot", kind: "widget", widgetId: "flight-table" },
              { id: "flight-count-slot", kind: "widget", widgetId: "flight-count-card" }
            ]
          }
        },
        {
          id: "details",
          externalId: "details",
          title: "Details",
          root: { id: "details-root", kind: "container", direction: "rows", children: [] }
        }
      ],
      overlays: []
    },
    events: [
      {
        id: "open-details",
        trigger: { kind: "widget", widgetId: "flight-table", eventId: "selection_change" },
        effects: [
          { kind: "set_variable", targetVariableId: "selected-flight", sourceVariableId: "selected-flight" },
          { kind: "recompute_variable", variableId: "flight-count" },
          { kind: "navigate_page", pageId: "details" }
        ]
      }
    ],
    settings: {
      defaultPageId: "inbox",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: true, preservePage: true }
    }
  };
}

function manifests(): WorkshopWidgetManifest[] {
  return [
    {
      kind: "object_table",
      displayName: "Object table",
      inputs: [{ id: "objects", acceptedTypes: ["object_set"], required: true }],
      outputs: [{ id: "selected_objects", acceptedTypes: ["object_set"], required: true }],
      events: ["selection_change"],
      configurationSchema: {}
    },
    {
      kind: "metric_card",
      displayName: "Metric card",
      inputs: [{ id: "value", acceptedTypes: ["numeric"], required: true }],
      outputs: [],
      events: [],
      configurationSchema: {}
    }
  ];
}

function transformation(id: string, inputVariableIds: string[]): WorkshopVariable {
  return {
    id,
    name: id,
    type: { kind: "string" },
    definition: { kind: "transformation", operation: "concatenate", inputVariableIds }
  };
}
