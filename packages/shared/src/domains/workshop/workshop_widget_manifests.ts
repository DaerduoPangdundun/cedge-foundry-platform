import type { WorkshopWidgetManifest } from "./workshop_module.js";
import {
  MACHINERY_PROCESS_OUTPUT_PORT_PREFIX,
  MACHINERY_ROOT_PROCESS_INPUT_PORT_PREFIX,
} from "../../machinery.js";

export const WORKSHOP_WIDGET_KINDS = [
  "objectTable",
  "objectList",
  "metricCard",
  "buttonGroup",
  "filterList",
  "vegaChart",
  "pdfViewer",
  "objectDetail",
  "actionForm",
  "relationshipGraph",
  "chartXY",
  "functionObservability",
  "actionLogTimeline",
  "textInput",
  "documentSearch",
  "map",
  "vertexGraph",
  "machineryOverview"
] as const;

export type WorkshopWidgetKind = (typeof WORKSHOP_WIDGET_KINDS)[number];

const objectSetInput = { id: "objects", acceptedTypes: ["object_set"] as const, required: true };
const selectedObjectsOutput = { id: "selected_objects", acceptedTypes: ["object_set"] as const };
const activeObjectOutput = { id: "active_object", acceptedTypes: ["object_set"] as const };

export const WORKSHOP_WIDGET_MANIFESTS = [
  {
    kind: "objectTable",
    displayName: "Object Table",
    inputs: [objectSetInput, { id: "filter", acceptedTypes: ["object_set_filter"] }],
    outputs: [selectedObjectsOutput, activeObjectOutput],
    events: ["selection_change", "active_object_change", "row_click", "row_double_click"],
    configurationSchema: {
      pageSize: "number",
      propertyKeys: "array",
      emptyMessage: "string"
    }
  },
  {
    kind: "objectList",
    displayName: "Object List",
    inputs: [objectSetInput, { id: "filter", acceptedTypes: ["object_set_filter"] }],
    outputs: [selectedObjectsOutput, activeObjectOutput],
    events: ["selection_change", "active_object_change", "row_click"],
    configurationSchema: {
      pageSize: "number",
      propertyKeys: "array",
      emptyMessage: "string"
    }
  },
  {
    kind: "metricCard",
    displayName: "Metric Card",
    inputs: [{
      id: "value",
      acceptedTypes: ["numeric", "string", "boolean", "date", "timestamp", "object_set"],
      required: true
    }],
    outputs: [],
    events: ["click"],
    configurationSchema: {
      label: "string",
      prefix: "string",
      suffix: "string",
      precision: "number"
    }
  },
  {
    kind: "buttonGroup",
    displayName: "Button Group",
    inputs: [{ id: "objects", acceptedTypes: ["object_set"] }],
    outputs: [{ id: "affected_objects", acceptedTypes: ["object_set"] }],
    events: ["click", "action_success", "action_error"],
    configurationSchema: {
      actionTypeId: "string",
      submitLabel: "string"
    }
  },
  {
    kind: "filterList",
    displayName: "Filter List",
    inputs: [objectSetInput],
    outputs: [{ id: "filter", acceptedTypes: ["object_set_filter"], required: true }],
    events: ["filter_change"],
    configurationSchema: {
      filterMode: ["presence", "values"],
      propertyKeys: "array",
      emptyMessage: "string"
    }
  },
  {
    kind: "vegaChart",
    displayName: "Vega Chart",
    inputs: [objectSetInput],
    outputs: [{ id: "filter", acceptedTypes: ["object_set_filter"] }, selectedObjectsOutput],
    events: ["selection_change", "filter_change"],
    configurationSchema: {
      valueProperty: "string",
      maxBars: "number",
      emptyMessage: "string"
    }
  },
  {
    kind: "pdfViewer",
    displayName: "PDF Viewer",
    inputs: [objectSetInput, { id: "search", acceptedTypes: ["string"] }],
    outputs: [{ id: "page", acceptedTypes: ["numeric"] }],
    events: ["page_change", "selection_change"],
    configurationSchema: {
      mediaProperty: "string",
      initialPage: "number",
      emptyMessage: "string"
    }
  },
  {
    kind: "objectDetail",
    displayName: "Object Detail",
    inputs: [{ id: "object", acceptedTypes: ["object_set"], required: true }],
    outputs: [],
    events: ["link_click"],
    configurationSchema: {
      propertyKeys: "array",
      emptyMessage: "string"
    }
  },
  {
    kind: "actionForm",
    displayName: "Action Form",
    inputs: [{ id: "objects", acceptedTypes: ["object_set"] }],
    outputs: [{ id: "affected_objects", acceptedTypes: ["object_set"] }],
    events: ["submit", "success", "error"],
    configurationSchema: {
      actionTypeId: "string",
      submitLabel: "string",
      layout: ["form", "table"],
      hideHeader: "boolean"
    }
  },
  {
    kind: "relationshipGraph",
    displayName: "Relationship Graph",
    inputs: [objectSetInput],
    outputs: [selectedObjectsOutput, activeObjectOutput],
    events: ["selection_change", "active_object_change"],
    configurationSchema: {
      maxNodes: "number",
      emptyMessage: "string"
    }
  },
  {
    kind: "chartXY",
    displayName: "XY Chart",
    inputs: [objectSetInput],
    outputs: [{ id: "filter", acceptedTypes: ["object_set_filter"] }, selectedObjectsOutput],
    events: ["selection_change", "filter_change"],
    configurationSchema: {
      valueProperty: "string",
      maxBars: "number",
      emptyMessage: "string"
    }
  },
  {
    kind: "functionObservability",
    displayName: "Function Observability",
    inputs: [{ id: "value", acceptedTypes: ["struct", "array", "numeric", "string"] }],
    outputs: [],
    events: ["refresh"],
    configurationSchema: {
      functionId: "string",
      windowDays: "number"
    }
  },
  {
    kind: "actionLogTimeline",
    displayName: "Action Log Timeline",
    inputs: [objectSetInput],
    outputs: [activeObjectOutput],
    events: ["active_object_change"],
    configurationSchema: {
      titleProperty: "string",
      timestampProperty: "string",
      maxItems: "number",
      emptyMessage: "string"
    }
  },
  {
    kind: "textInput",
    displayName: "Text Input",
    inputs: [{ id: "value", acceptedTypes: ["string"] }],
    outputs: [{ id: "value", acceptedTypes: ["string"], required: true }],
    events: ["change", "submit"],
    configurationSchema: {
      placeholder: "string",
      multiline: "boolean",
      submitOnEnter: "boolean"
    }
  },
  {
    kind: "documentSearch",
    displayName: "Document Search",
    inputs: [
      { id: "query", acceptedTypes: ["string"], required: true },
      { id: "documents", acceptedTypes: ["object_set"] }
    ],
    outputs: [{ id: "results", acceptedTypes: ["object_set"] }],
    events: ["submit", "result_select"],
    configurationSchema: {
      defaultQuery: "string",
      datasetId: "string",
      indexId: "string",
      limit: "number"
    }
  },
  {
    kind: "map",
    displayName: "Map",
    inputs: [
      { id: "objects", acceptedTypes: ["object_set"] },
      { id: "filter", acceptedTypes: ["object_set_filter"] },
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
    ],
    outputs: [
      selectedObjectsOutput,
      { id: "visible_objects", acceptedTypes: ["object_set"] },
      { id: "drawn_shapes", acceptedTypes: ["array", "geo_shape", "string"] },
      { id: "selected_shapes", acceptedTypes: ["array", "geo_shape", "string"] },
      { id: "viewport_bounds", acceptedTypes: ["string", "struct"] },
      { id: "selected_time", acceptedTypes: ["date", "timestamp"] },
      { id: "time_window_start", acceptedTypes: ["date", "timestamp"] },
      { id: "time_window_end", acceptedTypes: ["date", "timestamp"] },
      { id: "playback_position", acceptedTypes: ["numeric"] },
      { id: "saved_map_rid", acceptedTypes: ["string"] }
    ],
    events: [
      "selection_change",
      "action_applied",
      "map_created",
      "drawn_shapes_change",
      "selected_shapes_change",
      "viewport_bounds_change",
      "selected_time_change",
      "time_window_change",
      "playback_state_change"
    ],
    configurationSchema: {
      mapBasemap: ["osm_default", "custom_raster", "custom_vector", "none"],
      mapTileUrlTemplate: "string",
      mapAttribution: "string",
      mapLongitudePropertyId: "string",
      mapLatitudePropertyId: "string",
      mapLabelPropertyId: "string",
      mapInitialLongitude: "number",
      mapInitialLatitude: "number",
      mapInitialZoom: "number",
      mapViewportAutoZoom: ["disabled", "objectSet", "allObjects"],
      mapViewportAutoZoomOnlyWhenOutside: "boolean",
      mapViewportAutoZoomObjectSetVariableId: "string",
      mapViewportBoundsBinding: "string",
      mapObjectLayers: "array",
      mapDrawing: "object",
      mapLayerConfigurationMode: ["local", "template"],
      mapTemplateResourceId: "string",
      mapTemplateProjectId: "string",
      mapTemplateParameterBindings: "object",
      mapTemplateRefreshVariableId: "string",
      mapOverrideResourceVariableId: "string",
      mapShowTemplateLayersPanel: "boolean",
      mapShowBaseLayerPicker: "boolean",
      mapLegendCollapsed: "boolean",
      mapLegendPanelSize: ["compact", "full"],
      mapShowLayersPanel: "boolean",
      mapShowHistogram: "boolean",
      mapShowTimelinePanel: "boolean",
      mapShowSeriesPanel: "boolean",
      mapEnableClipboardExport: "boolean",
      mapIncompleteInputsMessage: "string",
      mapSavingEnabled: "boolean",
      mapDefaultResourceName: "string",
      mapDefaultFolderId: "string",
      mapShowResourceDialog: "boolean",
      mapOverlayLayers: "array",
      mapObjectSetFilterVariableId: "string",
      mapScenarioId: "string",
      mapRegenerateAfterScenarioChange: "boolean",
      mapEventBindings: "array",
      mapCreatedActionId: "string",
      mapCreatedActionSavedMapRidParameterId: "string",
      mapSelectedObjectsVariableId: "string",
      mapVisibleObjectsVariableId: "string",
      mapAvailableActionIds: "array",
      mapActionParameterBindings: "object",
      mapSearchAroundEnabled: "boolean",
      mapAdvancedSelectionEnabled: "boolean",
      mapShowSelectionPanel: "boolean",
      mapExperimentalLabels: "boolean",
      mapTransitionToFullMapEnabled: "boolean",
      timelineEnabled: "boolean",
      allowSelectedTimeChange: "boolean",
      allowLiveModeToggle: "boolean",
      openTimelineByDefault: "boolean",
      timeZone: ["local", "utc"],
      timeFormat: ["12-hour", "24-hour", "local"]
    }
  },
  {
    kind: "vertexGraph",
    displayName: "Vertex Graph",
    inputs: [objectSetInput, { id: "scenario", acceptedTypes: ["string", "struct"] }],
    outputs: [selectedObjectsOutput, { id: "visible_objects", acceptedTypes: ["object_set"] }],
    events: ["selection_change", "scenario_change", "transition"],
    configurationSchema: {
      maxNodes: "number",
      emptyMessage: "string"
    }
  },
  {
    kind: "machineryOverview",
    displayName: "Machinery Overview",
    inputs: [],
    dynamicInputs: [{
      idPrefix: MACHINERY_ROOT_PROCESS_INPUT_PORT_PREFIX,
      acceptedTypes: ["object_set"]
    }],
    outputs: [],
    dynamicOutputs: [{
      idPrefix: MACHINERY_PROCESS_OUTPUT_PORT_PREFIX,
      acceptedTypes: ["object_set"]
    }],
    events: ["selection_change", "path_change"],
    configurationSchema: {}
  }
] as const satisfies readonly WorkshopWidgetManifest[];

export function workshopWidgetManifest(kind: string): WorkshopWidgetManifest | undefined {
  return WORKSHOP_WIDGET_MANIFESTS.find((manifest) => manifest.kind === kind);
}
