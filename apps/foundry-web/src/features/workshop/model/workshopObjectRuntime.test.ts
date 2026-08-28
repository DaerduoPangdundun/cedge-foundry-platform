import { describe, expect, it } from "vitest";
import type { PlatformObjectRecord } from "#shared/objects";
import type { PlacedWidget, WorkshopOutputObjectSets } from "../workshopTypes";
import {
  workshopMapObjectSetOutputs,
  workshopObjectSelectionOutputs,
  workshopRuntimeObjectFromPlatformRecord,
  workshopVertexObjectSetOutputs
} from "./workshopObjectRuntime";

describe("Workshop ObjectSet runtime", () => {
  it("projects governed platform objects into display-safe Workshop records", () => {
    const record: PlatformObjectRecord = {
      objectTypeId: "Asset",
      objectId: "asset-1",
      displayName: "Asset Alpha",
      properties: {
        latitude: 1.25,
        longitude: 103.8,
        active: true,
        tags: ["critical", "review"]
      },
      updatedAt: "2026-07-15T00:00:00.000Z"
    };

    expect(workshopRuntimeObjectFromPlatformRecord(record)).toEqual({
      id: "asset-1",
      objectTypeId: "Asset",
      title: "Asset Alpha",
      properties: {
        latitude: "1.25",
        longitude: "103.8",
        active: "true",
        tags: "[\"critical\",\"review\"]"
      },
      createdAt: "2026-07-15T00:00:00.000Z"
    });
  });

  it("writes a map or list selection into its governed active-object variable", () => {
    const selected = workshopRuntimeObjectFromPlatformRecord({
      objectTypeId: "Asset",
      objectId: "asset-1",
      displayName: "Asset Alpha",
      properties: {}
    });
    const widget: PlacedWidget = {
      id: "asset-map",
      kind: "map",
      sectionId: "map",
      variableId: "asset-set",
      activeVariableId: "active-asset"
    };
    const current: WorkshopOutputObjectSets = { "asset-set": [selected] };

    expect(workshopObjectSelectionOutputs({
      current,
      objectId: "asset-1",
      sourceObjects: current["asset-set"],
      widget
    })).toEqual({
      "asset-set": [selected],
      "active-asset": [selected]
    });
  });

  it("clears stale active-object output when the selected id is outside the loaded ObjectSet page", () => {
    const widget: PlacedWidget = {
      id: "asset-map",
      kind: "map",
      sectionId: "map",
      activeVariableId: "active-asset"
    };
    const current: WorkshopOutputObjectSets = {
      "active-asset": [{
        id: "asset-old",
        objectTypeId: "Asset",
        title: "Old asset",
        properties: {},
        createdAt: ""
      }]
    };

    expect(workshopObjectSelectionOutputs({
      current,
      objectId: "asset-missing",
      sourceObjects: [],
      widget
    })["active-asset"]).toEqual([]);
  });

  it("writes typed template Map outputs without leaking objects from other types", () => {
    const widget: PlacedWidget = {
      id: "template-map",
      kind: "map",
      sectionId: "map",
      mapSelectedObjectsVariableId: "selected-vessels",
      mapVisibleObjectsVariableId: "visible-ports"
    };
    const vessel = {
      objectTypeId: "Vessel",
      objectId: "vessel-1",
      displayName: "Vessel 1",
      properties: {}
    } satisfies PlatformObjectRecord;
    const port = {
      objectTypeId: "Port",
      objectId: "port-1",
      displayName: "Port 1",
      properties: {}
    } satisfies PlatformObjectRecord;
    const variables = [
      { id: "selected-vessels", objectTypeId: "Vessel" },
      { id: "visible-ports", objectTypeId: "Port" }
    ];

    const selected = workshopMapObjectSetOutputs({
      current: {},
      objectVariables: variables,
      output: "selected",
      records: [port, vessel],
      widget
    });
    const visible = workshopMapObjectSetOutputs({
      current: selected,
      objectVariables: variables,
      output: "visible",
      records: [vessel, port],
      widget
    });

    expect(visible["selected-vessels"]?.map((record) => record.id)).toEqual(["vessel-1"]);
    expect(visible["visible-ports"]?.map((record) => record.id)).toEqual(["port-1"]);
  });

  it("writes typed native Vertex outputs without treating the widget as a Map", () => {
    const widget: PlacedWidget = {
      id: "system-graph",
      kind: "vertexGraph",
      sectionId: "graph",
      vertexSelectedObjectsVariableId: "selected-vessels",
      vertexVisibleObjectsVariableId: "visible-ports"
    };
    const vessel = { objectTypeId: "Vessel", objectId: "vessel-1", properties: {} } satisfies PlatformObjectRecord;
    const port = { objectTypeId: "Port", objectId: "port-1", properties: {} } satisfies PlatformObjectRecord;
    const variables = [
      { id: "selected-vessels", objectTypeId: "Vessel" },
      { id: "visible-ports", objectTypeId: "Port" }
    ];
    const selected = workshopVertexObjectSetOutputs({
      current: {}, objectVariables: variables, output: "selected", records: [port, vessel], widget
    });
    const visible = workshopVertexObjectSetOutputs({
      current: selected, objectVariables: variables, output: "visible", records: [vessel, port], widget
    });
    expect(visible["selected-vessels"]?.map((record) => record.id)).toEqual(["vessel-1"]);
    expect(visible["visible-ports"]?.map((record) => record.id)).toEqual(["port-1"]);
  });
});
