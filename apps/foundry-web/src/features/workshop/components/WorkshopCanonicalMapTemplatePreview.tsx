import type { PlatformObjectRecord } from "#shared/objects";
import { MAP_TEMPLATE_RESOURCE_TYPE } from "#shared/projects";
import type {
  WorkshopDraftPayload,
  WorkshopWidgetInstance
} from "#shared/workshop";
import { Callout, Spinner } from "@blueprintjs/core";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { MapAppProps } from "../../map/app/mapAppShell";
import type { MapTimeExtent, MapViewportBounds } from "../../map/model/time/mapTime";
import { mapDrawingGeometry, type MapDrawing } from "../../map/model/tools/mapTools";
import { MAP_RESOURCE_TYPE } from "../../map/model/resource/mapResource";
import {
  savedMapTemplateState,
  type SavedMapTemplateState
} from "../../map/model/templates/mapTemplate";
import { loadMapResource } from "../../map/runtime/services/mapResourceService";
import {
  canonicalWorkshopMapOverrideResourceId,
  canonicalWorkshopMapTemplateParameterValues,
  canonicalWorkshopMapTemplateRefreshKey
} from "../model/workshopCanonicalMapTemplateRuntime";
import { workshopMapEmbeddedObjectFilters } from "../model/workshopMapFilterRuntime";
import { workshopTemporalArray } from "../model/workshopCanonicalMapRuntime";
import type { WorkshopRuntimeObjectSets } from "../workshopTypes";
import { useWorkshopMapScenario } from "../runtime/useWorkshopMapScenario";
import { useI18n } from "../../../i18n/context";

const LazyMapApp = lazy(async () => {
  const module = await import("../../map/app/MapApp");
  return { default: module.MapApp };
});

export function WorkshopCanonicalMapTemplatePreview({
  module,
  onDrawingChange,
  onEvent,
  onMapCreatedAction,
  onObjectOutput,
  onValueOutput,
  projectId,
  runtimeObjectSets,
  runtimeValues,
  widget
}: {
  module: WorkshopDraftPayload;
  onDrawingChange?: (drawing: MapDrawing) => void;
  onEvent?: (eventId: string) => void;
  onMapCreatedAction?: (resourceId: string) => void | Promise<void>;
  onObjectOutput: (portId: string, records: PlatformObjectRecord[]) => void;
  onValueOutput: (portId: string, value: unknown) => void;
  projectId: string;
  runtimeObjectSets: WorkshopRuntimeObjectSets;
  runtimeValues: Record<string, unknown>;
  widget: WorkshopWidgetInstance;
}) {
  const i18n = useI18n();
  const resourceId = cleanText(widget.configuration.mapTemplateResourceId);
  const configuredProjectId = cleanText(widget.configuration.mapTemplateProjectId) ?? projectId;
  const [state, setState] = useState<TemplateLoadState>({ status: "idle" });
  useEffect(() => {
    if (!configuredProjectId || !resourceId || configuredProjectId !== projectId) {
      setState({ status: "idle" });
      return undefined;
    }
    const controller = new AbortController();
    setState({ status: "loading" });
    void loadMapResource(configuredProjectId, resourceId, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        const resource = response.resource;
        const template = resource.projectId === configuredProjectId
          && resource.resourceType === MAP_TEMPLATE_RESOURCE_TYPE
          && resource.status === "active"
          ? savedMapTemplateState(resource.metadata)
          : null;
        setState(template
          ? { status: "ready", template }
          : { status: "error", message: i18n.t("workshop.map.invalidTemplateContract") });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            status: "error",
            message: cause instanceof Error ? cause.message : String(cause)
          });
        }
      });
    return () => controller.abort();
  }, [configuredProjectId, i18n, projectId, resourceId]);
  if (!configuredProjectId || !resourceId) {
    return <Callout intent="warning">{cleanText(widget.configuration.mapIncompleteInputsMessage) ?? i18n.t("workshop.map.selectTemplateResource")}</Callout>;
  }
  if (configuredProjectId !== projectId) {
    return <Callout intent="danger">{i18n.t("workshop.map.templateProjectOnly")}</Callout>;
  }
  if (state.status === "idle" || state.status === "loading") {
    return <Callout icon={<Spinner size={16} />}>{i18n.t("workshop.map.loadingTemplate")}</Callout>;
  }
  if (state.status === "error") return <Callout intent="danger">{state.message}</Callout>;
  return <ReadyTemplatePreview
    module={module}
    onDrawingChange={onDrawingChange}
    onEvent={onEvent}
    onMapCreatedAction={onMapCreatedAction}
    onObjectOutput={onObjectOutput}
    onValueOutput={onValueOutput}
    projectId={projectId}
    runtimeObjectSets={runtimeObjectSets}
    runtimeValues={runtimeValues}
    template={state.template}
    widget={widget}
  />;
}

function ReadyTemplatePreview({
  module,
  onDrawingChange,
  onEvent,
  onMapCreatedAction,
  onObjectOutput,
  onValueOutput,
  projectId,
  runtimeObjectSets,
  runtimeValues,
  template,
  widget
}: {
  module: WorkshopDraftPayload;
  onDrawingChange?: (drawing: MapDrawing) => void;
  onEvent?: (eventId: string) => void;
  onMapCreatedAction?: (resourceId: string) => void | Promise<void>;
  onObjectOutput: (portId: string, records: PlatformObjectRecord[]) => void;
  onValueOutput: (portId: string, value: unknown) => void;
  projectId: string;
  runtimeObjectSets: WorkshopRuntimeObjectSets;
  runtimeValues: Record<string, unknown>;
  template: SavedMapTemplateState;
  widget: WorkshopWidgetInstance;
}) {
  const i18n = useI18n();
  const parameterValues = useMemo(() => canonicalWorkshopMapTemplateParameterValues({
    runtimeObjectSets,
    runtimeValues,
    template,
    variables: module.variables,
    widget
  }), [module.variables, runtimeObjectSets, runtimeValues, template, widget]);
  const overrideResourceId = canonicalWorkshopMapOverrideResourceId(widget, runtimeValues);
  const refreshKey = canonicalWorkshopMapTemplateRefreshKey(widget, runtimeObjectSets, runtimeValues);
  const configuration = widget.configuration;
  const scenario = useWorkshopMapScenario({
    projectId,
    regenerate: configuration.mapRegenerateAfterScenarioChange === true,
    scenarioId: cleanText(configuration.mapScenarioId)
  });
  if (scenario.status === "loading") {
    return <Callout icon={<Spinner size={16} />}>{i18n.t("workshop.map.loadingScenario")}</Callout>;
  }
  if (scenario.status === "error") {
    return <Callout intent="danger">{scenario.error}</Callout>;
  }
  const drawingShapesInput = workshopMapBindingValue(
    runtimeValues[widget.inputs.drawn_shapes?.variableId ?? ""]
  );
  const selectedDrawingInput = workshopMapBindingValue(
    runtimeValues[widget.inputs.selected_shapes?.variableId ?? ""]
  );
  const viewportBoundsInput = templateViewportBounds(
    runtimeValues[widget.inputs.viewport_bounds?.variableId ?? ""]
  );
  const selectedTimeInput = templateTimestamp(
    runtimeValues[widget.inputs.selected_time?.variableId ?? ""]
  );
  const timeWindowInput = templateTimeWindow(
    runtimeValues[widget.inputs.time_window_start?.variableId ?? ""],
    runtimeValues[widget.inputs.time_window_end?.variableId ?? ""]
  );
  const playbackStateInput = typeof runtimeValues[widget.inputs.playback_state?.variableId ?? ""] === "boolean"
    ? runtimeValues[widget.inputs.playback_state?.variableId ?? ""] as boolean
    : undefined;
  const viewportAutoZoom = configuration.mapViewportAutoZoom === "objectSet"
    || configuration.mapViewportAutoZoom === "allObjects"
    ? configuration.mapViewportAutoZoom
    : "disabled" as const;
  const autoPauseAt = workshopTemporalArray(
    runtimeValues[widget.inputs.auto_pause_at?.variableId ?? ""]
  );
  const viewportFollowObjects = (runtimeObjectSets[
    widget.inputs.viewport_follow_objects?.variableId ?? ""
  ]?.records ?? []).map((record) => ({
    objectId: record.id,
    objectTypeId: record.objectTypeId
  }));
  const viewportAutoZoomObjects = (runtimeObjectSets[
    cleanText(configuration.mapViewportAutoZoomObjectSetVariableId) ?? ""
  ]?.records ?? []).map((record) => ({
    objectId: record.id,
    objectTypeId: record.objectTypeId
  }));
  const configuredObjectFilters = workshopMapEmbeddedObjectFilters({
    module,
    runtimeObjectSets,
    runtimeValues,
    template,
    variableId: widget.inputs.filter?.variableId
  });
  const embeddedObjectFilters = [
    ...(configuredObjectFilters ?? []),
    ...(scenario.status === "ready" ? [scenario.filter] : [])
  ];
  const actionParameterDefaults = canonicalActionParameterDefaults(
    configuration.mapActionParameterBindings,
    runtimeValues
  );
  const embeddedOptions: NonNullable<MapAppProps["embeddedOptions"]> = {
    showBaseLayerPicker: configuration.mapShowBaseLayerPicker === true,
    showHistogram: configuration.mapShowHistogram === true,
    showLegendPanel: configuration.mapShowLayersPanel !== false,
    legendCollapsed: configuration.mapLegendCollapsed === true,
    legendPanelSize: configuration.mapLegendPanelSize === "full" ? "full" : "compact",
    showLayersPanel: configuration.mapShowTemplateLayersPanel === true,
    showTimelinePanel: configuration.mapShowTimelinePanel === true
      || (configuration.mapShowTimelinePanel === undefined && configuration.mapShowSeriesPanel === true),
    enableClipboardExport: configuration.mapEnableClipboardExport === true,
    saving: {
      enabled: configuration.mapSavingEnabled === true,
      defaultResourceName: cleanText(configuration.mapDefaultResourceName),
      defaultFolderId: cleanText(configuration.mapDefaultFolderId),
      showResourceDialog: configuration.mapShowResourceDialog !== false
    }
  };
  const runtimeKey = [
    projectId,
    widget.configuration.mapTemplateResourceId,
    overrideResourceId,
    refreshKey,
    scenario.status === "ready" ? scenario.version : ""
  ].join(":");
  return <Suspense fallback={<Callout icon={<Spinner size={16} />}>{i18n.t("workshop.map.loadingEmbeddedRuntime")}</Callout>}>
    <LazyMapApp
      actionParameterDefaults={actionParameterDefaults}
      availableActionIds={stringArray(configuration.mapAvailableActionIds)}
      embedded
      embeddedObjectFilters={embeddedObjectFilters}
      embeddedOptions={embeddedOptions}
      incompleteInputsMessage={cleanText(configuration.mapIncompleteInputsMessage)}
      key={runtimeKey}
      drawingShapesInput={drawingShapesInput}
      onActionApplied={() => onEvent?.("action_applied")}
      onDrawingsChange={(drawings) => onValueOutput("drawn_shapes", templateDrawingOutput(drawings))}
      onMapCreated={(resource) => {
        onValueOutput("saved_map_rid", resource.resourceId);
        onEvent?.("map_created");
        if (cleanText(configuration.mapCreatedActionId)) {
          void Promise.resolve(onMapCreatedAction?.(resource.resourceId)).catch(() => undefined);
        }
      }}
      onDrawingChange={(drawing) => {
        onDrawingChange?.(drawing);
        onEvent?.("drawn_shapes_change");
      }}
      onViewportBoundsChange={(bounds) => {
        onValueOutput("viewport_bounds", JSON.stringify(bounds));
        onEvent?.("viewport_bounds_change");
      }}
      onSelectedTimeChange={(timestamp) => {
        onValueOutput("selected_time", {
          __workshopTemporalTimestamp: true,
          timestamp
        });
        onEvent?.("selected_time_change");
      }}
      onTimeWindowChange={(range) => {
        onValueOutput("time_window_start", {
          __workshopTemporalTimestamp: true,
          timestamp: range.start
        });
        onValueOutput("time_window_end", {
          __workshopTemporalTimestamp: true,
          timestamp: range.end
        });
        onEvent?.("time_window_change");
      }}
      onSelectedObjectsChange={(records) => {
        onObjectOutput("selected_objects", records);
        onEvent?.("selection_change");
      }}
      onSelectedDrawingChange={(drawing) => {
        onValueOutput("selected_shapes", templateDrawingOutput(drawing));
        onEvent?.("selected_shapes_change");
      }}
      onPlaybackStateChange={() => onEvent?.("playback_state_change")}
      onPlaybackPositionChange={(timestamp) => onValueOutput("playback_position", timestamp)}
      onVisibleObjectsChange={(records) => onObjectOutput("visible_objects", records)}
      autoPauseAt={autoPauseAt}
      viewportFollowObjects={viewportFollowObjects}
      viewportAutoZoom={viewportAutoZoom}
      viewportAutoZoomObjects={viewportAutoZoomObjects}
      viewportAutoZoomOnlyWhenOutside={configuration.mapViewportAutoZoomOnlyWhenOutside === true}
      preferredProjectId={projectId}
      resourceBinding={{
        projectId,
        resourceId: overrideResourceId || cleanText(widget.configuration.mapTemplateResourceId)!,
        resourceType: overrideResourceId ? MAP_RESOURCE_TYPE : MAP_TEMPLATE_RESOURCE_TYPE
      }}
      suppliedTemplateParameterValues={parameterValues}
      selectedDrawingInput={selectedDrawingInput}
      selectedTimeInput={selectedTimeInput}
      timeWindowInput={timeWindowInput}
      playbackStateInput={playbackStateInput}
      viewportBoundsInput={viewportBoundsInput}
    />
  </Suspense>;
}

type TemplateLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; template: SavedMapTemplateState }
  | { status: "error"; message: string };

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const values = [...new Set(value.flatMap((candidate) => {
    const parsed = cleanText(candidate);
    return parsed ? [parsed] : [];
  }))];
  return values.length ? values : undefined;
}

function workshopMapBindingValue(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() ? value : undefined;
  if (value === undefined || value === null) return undefined;
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

function templateDrawingOutput(drawing: MapDrawing | readonly MapDrawing[] | null): string {
  const drawings = Array.isArray(drawing) ? drawing : drawing ? [drawing] : [];
  return JSON.stringify({
    type: "FeatureCollection",
    features: drawings.map((candidate) => ({
      type: "Feature",
      geometry: mapDrawingGeometry(candidate),
      properties: { id: candidate.id }
    }))
  });
}

function templateTimestamp(value: unknown): number | null | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const timestamp = (value as { __workshopTemporalTimestamp?: unknown; timestamp?: unknown }).timestamp;
    if ((value as { __workshopTemporalTimestamp?: unknown }).__workshopTemporalTimestamp === true
      && typeof timestamp === "number" && Number.isFinite(timestamp)) return timestamp;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value === null) return null;
  return undefined;
}

function templateTimeWindow(start: unknown, end: unknown): MapTimeExtent | null | undefined {
  const startTimestamp = templateTimestamp(start);
  const endTimestamp = templateTimestamp(end);
  if (startTimestamp === null || endTimestamp === null) return null;
  if (startTimestamp === undefined || endTimestamp === undefined || startTimestamp > endTimestamp) return undefined;
  return { start: startTimestamp, end: endTimestamp };
}

function templateViewportBounds(value: unknown): MapViewportBounds | null | undefined {
  const parsed = typeof value === "string"
    ? parseJson(value)
    : value;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const bounds = parsed as Partial<MapViewportBounds>;
  if (![bounds.west, bounds.south, bounds.east, bounds.north].every((candidate) => typeof candidate === "number" && Number.isFinite(candidate))) return undefined;
  if (bounds.west! >= bounds.east! || bounds.south! >= bounds.north!) return undefined;
  return { west: bounds.west!, south: bounds.south!, east: bounds.east!, north: bounds.north! };
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function canonicalActionParameterDefaults(
  value: unknown,
  runtimeValues: Record<string, unknown>
): Record<string, Record<string, string>> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const defaults = Object.fromEntries(Object.entries(value).flatMap(([actionId, bindings]) => {
    if (!bindings || typeof bindings !== "object" || Array.isArray(bindings)) return [];
    const parameters = Object.fromEntries(Object.entries(bindings).flatMap(([parameterId, variableId]) => {
      if (typeof variableId !== "string" || !variableId.trim()) return [];
      const text = canonicalActionValue(runtimeValues[variableId]);
      return text === undefined ? [] : [[parameterId, text] as const];
    }));
    return Object.keys(parameters).length ? [[actionId, parameters] as const] : [];
  }));
  return Object.keys(defaults).length ? defaults : undefined;
}

function canonicalActionValue(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const timestamp = (value as { __workshopTemporalTimestamp?: unknown; timestamp?: unknown }).timestamp;
    if ((value as { __workshopTemporalTimestamp?: unknown }).__workshopTemporalTimestamp === true
      && typeof timestamp === "number" && Number.isFinite(timestamp)) return String(timestamp);
  }
  return undefined;
}
