import { describe, expect, it } from "vitest";
import {
  WORKSHOP_WIDGET_KINDS,
  WORKSHOP_WIDGET_MANIFESTS,
  workshopWidgetManifest
} from "./workshop_widget_manifests.js";

describe("Workshop widget manifests", () => {
  it("makes the manifest registry authoritative for every Workshop widget kind", () => {
    expect(WORKSHOP_WIDGET_MANIFESTS.map((manifest) => manifest.kind)).toEqual(WORKSHOP_WIDGET_KINDS);
    expect(new Set(WORKSHOP_WIDGET_KINDS).size).toBe(WORKSHOP_WIDGET_KINDS.length);
  });

  it("declares typed ports and generic events for interactive widgets", () => {
    expect(workshopWidgetManifest("objectTable")).toMatchObject({
      inputs: expect.arrayContaining([expect.objectContaining({ id: "objects", acceptedTypes: ["object_set"] })]),
      outputs: expect.arrayContaining([expect.objectContaining({ id: "selected_objects" })]),
      events: expect.arrayContaining(["selection_change"])
    });
    expect(workshopWidgetManifest("map")?.events).toEqual(expect.arrayContaining([
      "selection_change",
      "drawn_shapes_change",
      "selected_shapes_change",
      "viewport_bounds_change",
      "selected_time_change",
      "time_window_change",
      "playback_state_change"
    ]));
    expect(workshopWidgetManifest("map")).toMatchObject({
      inputs: expect.arrayContaining([
        { id: "viewport_bounds", acceptedTypes: ["string", "struct"] },
        { id: "drawn_shapes", acceptedTypes: ["array", "geo_shape", "string"] },
        { id: "selected_shapes", acceptedTypes: ["array", "geo_shape", "string"] },
        { id: "selected_time", acceptedTypes: ["date", "timestamp"] },
        { id: "time_window_start", acceptedTypes: ["date", "timestamp"] },
        { id: "time_window_end", acceptedTypes: ["date", "timestamp"] },
        { id: "playback_state", acceptedTypes: ["boolean"] },
        { id: "viewport_follow_objects", acceptedTypes: ["object_set"] },
        {
          id: "auto_pause_at",
          acceptedTypes: ["array"],
          acceptedArrayElementTypes: ["date", "timestamp"]
        }
      ]),
      outputs: expect.arrayContaining([
        { id: "viewport_bounds", acceptedTypes: ["string", "struct"] },
        { id: "drawn_shapes", acceptedTypes: ["array", "geo_shape", "string"] },
        { id: "selected_shapes", acceptedTypes: ["array", "geo_shape", "string"] },
        { id: "saved_map_rid", acceptedTypes: ["string"] },
        { id: "selected_time", acceptedTypes: ["date", "timestamp"] },
        { id: "time_window_start", acceptedTypes: ["date", "timestamp"] },
        { id: "time_window_end", acceptedTypes: ["date", "timestamp"] },
        { id: "playback_position", acceptedTypes: ["numeric"] }
      ])
    });
  });

  it("does not register source-specific widgets", () => {
    expect(WORKSHOP_WIDGET_KINDS.some((kind) => /postgres|rest|dataset|s3/i.test(kind))).toBe(false);
  });

  it("types the native display configuration for restored core widgets", () => {
    expect(workshopWidgetManifest("metricCard")?.configurationSchema).toEqual({
      label: "string",
      prefix: "string",
      suffix: "string",
      precision: "number"
    });
    expect(workshopWidgetManifest("objectTable")?.configurationSchema).toEqual({
      pageSize: "number",
      propertyKeys: "array",
      emptyMessage: "string"
    });
    expect(workshopWidgetManifest("objectDetail")?.configurationSchema).toEqual({
      propertyKeys: "array",
      emptyMessage: "string"
    });
    expect(workshopWidgetManifest("relationshipGraph")?.configurationSchema).toEqual({
      maxNodes: "number",
      emptyMessage: "string"
    });
  });

  it("declares the official Map viewport and interface configuration contract", () => {
    expect(workshopWidgetManifest("map")?.configurationSchema).toMatchObject({
      mapViewportAutoZoom: ["disabled", "objectSet", "allObjects"],
      mapViewportAutoZoomObjectSetVariableId: "string",
      mapShowBaseLayerPicker: "boolean",
      mapLegendCollapsed: "boolean",
      mapLegendPanelSize: ["compact", "full"],
      mapDrawing: "object",
      mapObjectLayers: "array",
      mapOverlayLayers: "array"
    });
  });

  it("declares typed dynamic namespaces for Machinery roots and process outputs", () => {
    expect(workshopWidgetManifest("machineryOverview")).toMatchObject({
      inputs: [],
      dynamicInputs: [{ idPrefix: "root:", acceptedTypes: ["object_set"] }],
      outputs: [],
      dynamicOutputs: [{ idPrefix: "process:", acceptedTypes: ["object_set"] }]
    });
  });
});
