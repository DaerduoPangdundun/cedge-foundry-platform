import type { PlatformObjectRecord } from "#shared/objects";
import {
  normalizeWorkshopMapOverlayLayers,
  type WorkshopDraftPayload,
  type WorkshopWidgetInstance
} from "#shared/workshop";
import type {
  PlacedWidget,
  WorkshopRuntimeObject,
  WorkshopRuntimeObjectSets,
} from "../workshopTypes";
import { workshopPlatformRecordFromRuntimeObject } from "../model/workshopObjectRuntime";
import {
  canonicalWorkshopMapLayers,
  workshopTemporalArray,
  workshopTemporalRuntimeUpdate,
  workshopTemporalValue
} from "../model/workshopCanonicalMapRuntime";
import { WorkshopMapWidget } from "./WorkshopMapWidget";
import { workshopMapViewport } from "../model/mapRuntime";
import { workshopFullMapState } from "../model/workshopMapTransition";
import { workshopMapEmbeddedObjectFilters } from "../model/workshopMapFilterRuntime";
import { persistMapResource } from "../../map/app/persistMapResource";
import { savedMapResourceUrl } from "../../map/model/resource/mapResource";
import { WorkshopCanonicalMapTemplatePreview } from "./WorkshopCanonicalMapTemplatePreview";
import { workshopApplyHydratedTileSelectionOutputs } from "../model/workshopTileSelection";
import { useMemo } from "react";

const EMPTY_WORKSHOP_RUNTIME_OBJECTS: WorkshopRuntimeObject[] = [];

export function WorkshopCanonicalMapPreview({
  module,
  onLayerObjectOutput,
  onLayerVariableOutput,
  onObjectOutput,
  onEvent,
  onMapCreatedAction,
  onValueOutput,
  projectId,
  runtimeObjectSets,
  runtimeValues,
  widget
}: {
  module: WorkshopDraftPayload;
  onLayerObjectOutput: (portId: string, layerId: string, records: WorkshopRuntimeObject[]) => void;
  onLayerVariableOutput?: (variableId: string, records: PlatformObjectRecord[]) => void;
  onObjectOutput: (portId: string, records: PlatformObjectRecord[]) => void;
  /** Dispatches a canonical widget event into the Workshop event graph. */
  onEvent?: (eventId: string) => void;
  onMapCreatedAction?: (resourceId: string) => void | Promise<void>;
  onValueOutput: (portId: string, value: unknown) => void;
  projectId: string;
  runtimeObjectSets: WorkshopRuntimeObjectSets;
  runtimeValues: Record<string, unknown>;
  widget: WorkshopWidgetInstance;
}) {
  if (widget.configuration.mapLayerConfigurationMode === "template") {
    return <WorkshopCanonicalMapTemplatePreview
      module={module}
      onObjectOutput={onObjectOutput}
      onEvent={onEvent}
      onMapCreatedAction={onMapCreatedAction}
      onValueOutput={onValueOutput}
      projectId={projectId}
      runtimeObjectSets={runtimeObjectSets}
      runtimeValues={runtimeValues}
      widget={widget}
    />;
  }
  const inputVariableId = widget.inputs.objects?.variableId;
  const records = inputVariableId
    ? runtimeObjectSets[inputVariableId]?.records ?? EMPTY_WORKSHOP_RUNTIME_OBJECTS
    : EMPTY_WORKSHOP_RUNTIME_OBJECTS;
  const configuration = widget.configuration;
  const filterVariableId = widget.inputs.filter?.variableId
    ?? (typeof configuration.mapObjectSetFilterVariableId === "string"
      ? configuration.mapObjectSetFilterVariableId
      : undefined);
  const inputVariable = inputVariableId
    ? module.variables.find((variable) => variable.id === inputVariableId)
    : undefined;
  const filterObjectTypeIds = inputVariable?.type.kind === "object_set"
    ? inputVariable.type.objectTypeIds
    : [];
  const objectFilters = useMemo(() => workshopMapEmbeddedObjectFilters({
    fallbackObjectTypeIds: filterObjectTypeIds,
    module,
    runtimeObjectSets,
    runtimeValues,
    variableId: filterVariableId
  }), [filterObjectTypeIds, filterVariableId, module, runtimeObjectSets, runtimeValues]);
  const selectedObjectsVariableId = widget.outputs.selected_objects?.variableId;
  const visibleObjectsVariableId = widget.outputs.visible_objects?.variableId;
  const projectedWidget = useMemo(() => ({
    ...(configuration as Partial<PlacedWidget>),
    id: widget.id,
    canonicalName: widget.name,
    kind: "map" as const,
    sectionId: "canonical-preview",
    ...(inputVariableId ? { variableId: inputVariableId } : {}),
    ...(selectedObjectsVariableId
      ? { mapSelectedObjectsVariableId: selectedObjectsVariableId }
      : {}),
    ...(visibleObjectsVariableId
      ? { mapVisibleObjectsVariableId: visibleObjectsVariableId }
      : {})
  } satisfies PlacedWidget), [
    configuration,
    inputVariableId,
    selectedObjectsVariableId,
    visibleObjectsVariableId,
    widget.id,
    widget.name
  ]);
  const localLayers = useMemo(() => canonicalWorkshopMapLayers(
    module,
    widget,
    records,
    Object.fromEntries(Object.entries(runtimeObjectSets).map(([variableId, objectSet]) => [
      variableId,
      objectSet.records,
    ])),
    runtimeValues
  ), [module, records, runtimeObjectSets, runtimeValues, widget]);
  const selectedTime = workshopTemporalValue(
    runtimeValues[widget.inputs.selected_time?.variableId ?? ""]
  );
  const windowStart = workshopTemporalValue(
    runtimeValues[widget.inputs.time_window_start?.variableId ?? ""]
  );
  const windowEnd = workshopTemporalValue(
    runtimeValues[widget.inputs.time_window_end?.variableId ?? ""]
  );
  const timeWindow = windowStart !== null && windowEnd !== null && windowStart <= windowEnd
    ? { start: windowStart, end: windowEnd }
    : null;
  const autoPauseAt = workshopTemporalArray(
    runtimeValues[widget.inputs.auto_pause_at?.variableId ?? ""]
  );
  const viewportFollowObjects = runtimeObjectSets[
    widget.inputs.viewport_follow_objects?.variableId ?? ""
  ]?.records ?? [];
  const viewportAutoZoomObjects = runtimeObjectSets[
    typeof configuration.mapViewportAutoZoomObjectSetVariableId === "string"
      ? configuration.mapViewportAutoZoomObjectSetVariableId
      : ""
  ]?.records ?? [];
  const drawnShapes = workshopMapBindingValue(
    runtimeValues[widget.inputs.drawn_shapes?.variableId ?? ""]
  );
  const selectedShapes = workshopMapBindingValue(
    runtimeValues[widget.inputs.selected_shapes?.variableId ?? ""]
  );
  const viewportBounds = workshopMapBindingValue(
    runtimeValues[widget.inputs.viewport_bounds?.variableId ?? ""]
  );
  const publishSelectedObject = (objectId: string, objectTypeId: string) => {
    const record = records.find((candidate) => (
      candidate.id === objectId && candidate.objectTypeId === objectTypeId
    ));
    if (record) onObjectOutput("selected_objects", [workshopPlatformRecordFromRuntimeObject(record)]);
  };
  const publishLayerSelectedObjects = (layerId: string, records: WorkshopRuntimeObject[]) => {
    const variableId = localLayers.find((layer) => layer.id === layerId)?.selectedObjectsVariableId;
    if (!variableId) return;
    onLayerVariableOutput?.(
      variableId,
      records.map(workshopPlatformRecordFromRuntimeObject)
    );
  };
  return <WorkshopMapWidget
    functionStyleRuntimeValues={runtimeValues}
    localLayers={localLayers}
    objectFilters={objectFilters}
    objectTypeLabels={Object.fromEntries(module.variables.flatMap((variable) => (
      variable.type.kind === "object_set"
        ? variable.type.objectTypeIds.map((objectTypeId) => [objectTypeId, objectTypeId])
        : []
    )))}
    onLayerObjectSelect={(layerId, objectId, objectTypeId, additive) => {
      publishSelectedObject(objectId, objectTypeId);
      const layer = localLayers.find((candidate) => candidate.id === layerId);
      const selected = layer?.records.find((record) => (
        record.id === objectId && record.objectTypeId === objectTypeId
      ));
      if (layer && selected && layer.selectedObjectsVariableId) {
        const next = additive
          ? layer.selectedObjectIds.has(objectId)
            ? layer.records.filter((record) => (
              layer.selectedObjectIds.has(record.id) && record.id !== objectId
            ))
            : layer.records.filter((record) => (
              layer.selectedObjectIds.has(record.id) || record.id === objectId
            ))
          : [selected];
        publishLayerSelectedObjects(layerId, next);
      }
      onEvent?.("selection_change");
    }}
    onLayerHydratedObjectSelections={(layerId, outputs) => {
      const layer = localLayers.find((candidate) => candidate.id === layerId);
      if (!layer?.selectedObjectsVariableId) return;
      publishLayerSelectedObjects(
        layerId,
        workshopApplyHydratedTileSelectionOutputs(layer.records, layer.selectedObjectIds, outputs)
      );
      onEvent?.("selection_change");
    }}
    onLayerObjectsSelect={(layerId, selectedRecords) => {
      publishLayerSelectedObjects(layerId, selectedRecords);
      onEvent?.("selection_change");
    }}
    onActionApplied={() => onEvent?.("action_applied")}
    onLayerVisibleObjectsChange={(layerId, visibleRecords) => {
      const variableId = localLayers.find((layer) => layer.id === layerId)?.visibleObjectsVariableId;
      if (variableId) {
        onLayerVariableOutput?.(
          variableId,
          visibleRecords.map(workshopPlatformRecordFromRuntimeObject)
        );
      }
      if (widget.outputs.visible_objects) {
        onLayerObjectOutput("visible_objects", layerId, visibleRecords);
      }
    }}
    onObjectSelect={(objectId, objectTypeId) => {
      publishSelectedObject(objectId, objectTypeId);
      onEvent?.("selection_change");
    }}
    onObjectsSelect={(selectedRecords) => {
      onObjectOutput(
        "selected_objects",
        selectedRecords.map(workshopPlatformRecordFromRuntimeObject)
      );
      onEvent?.("selection_change");
    }}
    onPlatformObjectSelect={(record) => {
      onObjectOutput("selected_objects", [record]);
      onEvent?.("selection_change");
    }}
    drawingShapesOutput={drawnShapes}
    drawingSelectedShapeOutput={selectedShapes}
    viewportBoundsOutput={viewportBounds}
    onDrawingShapesOutputChange={(value) => onValueOutput("drawn_shapes", value)}
    onDrawingSelectedShapeOutputChange={(value) => {
      onValueOutput("selected_shapes", value);
      onEvent?.("selected_shapes_change");
    }}
    onViewportBoundsOutputChange={(value) => {
      onValueOutput("viewport_bounds", value);
      onEvent?.("viewport_bounds_change");
    }}
    onDrawnShapeChange={() => onEvent?.("drawn_shapes_change")}
    runtimeObjects={records}
    sourceLineageProjectId={projectId}
    onTransitionToFullMap={configuration.mapTransitionToFullMapEnabled === true && projectId
      ? async ({ functionStyleValuesByLayerId, selectedTime: transitionSelectedTime }) => {
          const response = await persistMapResource({
            currentResource: null,
            name: typeof configuration.mapDefaultResourceName === "string"
              && configuration.mapDefaultResourceName.trim()
              ? configuration.mapDefaultResourceName.trim()
              : `${widget.name} Map`,
            projectId,
            state: workshopFullMapState(
              workshopMapViewport(projectedWidget),
              localLayers,
              normalizeWorkshopMapOverlayLayers(configuration.mapOverlayLayers) ?? [],
              projectId,
              functionStyleValuesByLayerId,
              transitionSelectedTime
            )
          });
          window.location.assign(savedMapResourceUrl(window.location.href, response.resource));
        }
      : undefined}
    viewportFollowObjects={viewportFollowObjects}
    viewportAutoZoomObjects={viewportAutoZoomObjects}
    timeline={{
      enabled: configuration.timelineEnabled === true,
      openByDefault: configuration.openTimelineByDefault !== false,
      ...(selectedTime !== null ? { selectedTime } : {}),
      ...(timeWindow ? { timeWindow } : {}),
      ...(typeof runtimeValues[widget.inputs.playback_state?.variableId ?? ""] === "boolean"
        ? { playing: runtimeValues[widget.inputs.playback_state?.variableId ?? ""] as boolean }
        : {}),
      ...(autoPauseAt.length ? { autoPauseAt } : {}),
      allowSelectedTimeChange: configuration.allowSelectedTimeChange !== false,
      allowLiveModeToggle: configuration.allowLiveModeToggle !== false,
      timeSettings: {
        timeZone: configuration.timeZone === "utc" ? "utc" : "local",
        timeFormat: configuration.timeFormat === "12-hour" || configuration.timeFormat === "24-hour"
          ? configuration.timeFormat
          : "local"
      },
      onSelectedTimeChange: (timestamp) => {
        onValueOutput("selected_time", workshopTemporalRuntimeUpdate(timestamp));
        onEvent?.("selected_time_change");
      },
      onTimeWindowChange: (window) => {
        if (!window) {
          onValueOutput("time_window_start", null);
          onValueOutput("time_window_end", null);
          onEvent?.("time_window_change");
          return;
        }
        onValueOutput("time_window_start", workshopTemporalRuntimeUpdate(window.start));
        onValueOutput("time_window_end", workshopTemporalRuntimeUpdate(window.end));
        onEvent?.("time_window_change");
      },
      onPlayingChange: (playing) => {
        onValueOutput("playback_state", playing);
        onEvent?.("playback_state_change");
      },
      onPlaybackPositionChange: (timestamp) => onValueOutput("playback_position", timestamp)
    }}
    widget={projectedWidget}
  />;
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
