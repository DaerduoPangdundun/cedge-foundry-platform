import { describe, expect, it } from "vitest";
import type { WorkshopDraftPayload, WorkshopVariable, WorkshopWidgetInstance } from "#shared/workshop";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import {
  canonicalWorkshopMapLayers,
  isWorkshopTemporalRuntimeUpdate,
  workshopTemporalArray,
  workshopTemporalOutputValue,
  workshopTemporalRuntimeUpdate,
  workshopTemporalValue
} from "./workshopCanonicalMapRuntime";

describe("canonical Workshop Map runtime", () => {
  it("reuses the empty projection for a newly added unbound Map", () => {
    const module = moduleFixture();
    module.variables = [];
    const widget = widgetFixture();
    widget.inputs = {};
    const first = canonicalWorkshopMapLayers(module, widget, [], {}, {});
    const second = canonicalWorkshopMapLayers(module, widget, [], {}, {});

    expect(first).toEqual([]);
    expect(second).toBe(first);
  });

  it("projects canonical ObjectSet inputs into object-type-safe default Map layers", () => {
    const records = [record("vessel", "Vessel"), record("port", "Port")];
    const layers = canonicalWorkshopMapLayers(
      moduleFixture(),
      widgetFixture(),
      records,
      { objects: records },
      {}
    );

    expect(layers).toHaveLength(2);
    expect(layers.map((layer) => layer.objectTypeId)).toEqual(["Vessel", "Port"]);
    expect(layers.every((layer) => layer.records.every(
      (candidate) => candidate.objectTypeId === layer.objectTypeId
    ))).toBe(true);
    expect(layers[0]?.displays.map((display) => display.kind)).toEqual([
      "point",
      "track-line",
      "track-breadcrumb"
    ]);
  });

  it("honors configured visibility and selected-object bindings", () => {
    const selected = record("vessel", "Vessel");
    const widget = widgetFixture();
    widget.configuration.mapObjectLayers = [{
      id: "vessels",
      inputObjectSetVariableId: "objects",
      selectedObjectsVariableId: "selected",
      visibilityBinding: "show-vessels",
      opacity: 0.55,
      colorStyle: {
        mode: "categorical",
        propertyId: "status",
        mapping: "automatic"
      },
      tooltipPropertyIds: ["name", "status"],
      displays: [{ id: "track", kind: "track-line", legendVisible: false }]
    }];
    const layers = canonicalWorkshopMapLayers(
      moduleFixture(),
      widget,
      [selected],
      { objects: [selected], selected: [selected] },
      { "show-vessels": false }
    );

    expect(layers[0]).toMatchObject({
      visible: false,
      opacity: 0.55,
      colorStyle: {
        mode: "categorical",
        propertyId: "status",
        mapping: "automatic"
      },
      tooltipPropertyIds: ["name", "status"],
      displays: [{ kind: "track-line", legendVisible: false }]
    });
    expect(layers[0]?.selectedObjectIds).toEqual(new Set(["vessel"]));
  });

  it("binds the default layer to the canonical selected_objects output", () => {
    const selected = record("vessel", "Vessel");
    const widget = widgetFixture();
    widget.outputs.selected_objects = { variableId: "selected" };
    const layers = canonicalWorkshopMapLayers(
      moduleFixture(),
      widget,
      [selected],
      { objects: [selected], selected: [selected] },
      {}
    );

    expect(layers.find((layer) => layer.objectTypeId === "Vessel")?.selectedObjectIds)
      .toEqual(new Set(["vessel"]));
  });

  it("normalizes Date, Timestamp, and auto-pause runtime values", () => {
    const timestamp = Date.parse("2026-01-02T03:04:05.000Z");
    expect(workshopTemporalValue("2026-01-02T03:04:05.000Z")).toBe(timestamp);
    expect(workshopTemporalArray([
      "2026-01-02T03:04:05.000Z",
      "invalid",
      "2026-01-02T03:04:05.000Z"
    ])).toEqual([timestamp]);
    expect(workshopTemporalOutputValue(variable("date"), timestamp)).toBe("2026-01-02");
    expect(workshopTemporalOutputValue(variable("timestamp"), timestamp)).toBe("2026-01-02T03:04:05.000Z");
    expect(isWorkshopTemporalRuntimeUpdate(workshopTemporalRuntimeUpdate(timestamp))).toBe(true);
  });
});

function moduleFixture(): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "module",
    name: "Module",
    variables: [{
      id: "objects",
      name: "Objects",
      type: { kind: "object_set", objectTypeIds: ["Vessel", "Port"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Vessel", "Port"] }
    }],
    widgets: [],
    layout: { pages: [], overlays: [] },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: false, preservePage: false },
      stateSaving: { enabled: false, preservePage: false }
    }
  };
}

function widgetFixture(): WorkshopWidgetInstance {
  return {
    id: "map",
    kind: "map",
    name: "Map",
    inputs: { objects: { variableId: "objects" } },
    outputs: {},
    configuration: {}
  };
}

function record(id: string, objectTypeId: string): WorkshopRuntimeObject {
  return {
    id,
    objectTypeId,
    title: id,
    properties: {},
    createdAt: "2026-01-01T00:00:00.000Z"
  };
}

function variable(kind: "date" | "timestamp"): WorkshopVariable {
  return {
    id: kind,
    name: kind,
    type: { kind },
    definition: { kind: "static", value: "" }
  };
}
