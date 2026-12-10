// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import type { MapTemplateParameterValues } from "../../map/model/templates/mapTemplateInstantiation";
import { MapApp } from "../../map/app/MapApp";
import { MAP_RESOURCE_TYPE } from "../../map/model/resource/mapResource";
import { MAP_TEMPLATE_RESOURCE_TYPE } from "#shared/projects";
import type { PlatformObjectRecord } from "#shared/objects";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { PlacedWidget, WorkshopMapRuntimeEvent } from "../workshopTypes";
import { useWorkshopMapScenario } from "../runtime/useWorkshopMapScenario";

export function WorkshopMapTemplateWidget({
  actionParameterDefaults,
  parameterValues,
  overrideResourceId,
  objectFilter,
  viewportAutoZoomObjects,
  onEvent,
  onObjectSetChange,
  refreshKey,
  widget
}: {
  actionParameterDefaults: Record<string, Record<string, string>>;
  parameterValues: MapTemplateParameterValues;
  overrideResourceId: string;
  objectFilter?: {
    objectTypeId: string;
    objectIds: readonly string[];
  };
  viewportAutoZoomObjects?: readonly {
    id: string;
    objectTypeId: string;
  }[];
  onEvent: (event: WorkshopMapRuntimeEvent) => void;
  onObjectSetChange: (
    output: "selected" | "visible",
    records: PlatformObjectRecord[]
  ) => void;
  refreshKey: string;
  widget: PlacedWidget;
}) {
  const i18n = useI18n();
  const [actionApplicationRevision, setActionApplicationRevision] = useState(0);
  const scenario = useWorkshopMapScenario({
    projectId: widget.mapTemplateProjectId,
    regenerate: widget.mapRegenerateAfterScenarioChange === true,
    scenarioId: widget.mapScenarioId
  });
  if (!widget.mapTemplateProjectId || !widget.mapTemplateResourceId) {
    return (
      <div className="workshop-map-status is-error" role="status">
        {widget.mapIncompleteInputsMessage || i18n.t("workshop.map.selectTemplateResource")}
      </div>
    );
  }
  if (scenario.status === "loading") {
    return <div className="workshop-map-status is-loading" role="status">{i18n.t("workshop.map.loadingScenario")}</div>;
  }
  if (scenario.status === "error") {
    return <div className="workshop-map-status is-error" role="status">{scenario.error}</div>;
  }
  const objectFilters = [
    ...(objectFilter ? [objectFilter] : []),
    ...(scenario.status === "ready" ? [scenario.filter] : [])
  ];
  const runtimeKey = [
    widget.mapTemplateProjectId,
    widget.mapTemplateResourceId,
    overrideResourceId,
    refreshKey,
    actionApplicationRevision,
    scenario.status === "ready" ? scenario.version : "",
    JSON.stringify(parameterValues)
  ].join(":");
  return (
    <MapApp
      actionParameterDefaults={actionParameterDefaults}
      availableActionIds={widget.mapAvailableActionIds}
      embedded
      embeddedObjectFilters={objectFilters}
      embeddedOptions={{
        showBaseLayerPicker: widget.mapShowBaseLayerPicker,
        enableClipboardExport: widget.mapEnableClipboardExport,
        showHistogram: widget.mapShowHistogram,
        showLayersPanel: widget.mapShowLayersPanel,
        showSeriesPanel: widget.mapShowSeriesPanel,
        saving: {
          enabled: widget.mapSavingEnabled === true,
          defaultResourceName: widget.mapDefaultResourceName,
          defaultFolderId: widget.mapDefaultFolderId,
          showResourceDialog: widget.mapShowResourceDialog
        }
      }}
      incompleteInputsMessage={widget.mapIncompleteInputsMessage}
      onActionApplied={() => {
        setActionApplicationRevision((current) => current + 1);
        onEvent({ trigger: "selected_action_application" });
      }}
      onMapCreated={(resource) => onEvent({
        trigger: "create_new_map",
        savedMapRid: resource.resourceId
      })}
      onSelectedObjectsChange={(records) => {
        onObjectSetChange("selected", records);
        onEvent({ trigger: "selected_objects_change" });
      }}
      onVisibleObjectsChange={(records) => onObjectSetChange("visible", records)}
      viewportAutoZoom={widget.mapViewportAutoZoom}
      viewportAutoZoomObjects={(viewportAutoZoomObjects ?? []).map((record) => ({
        objectId: record.id,
        objectTypeId: record.objectTypeId
      }))}
      viewportAutoZoomOnlyWhenOutside={widget.mapViewportAutoZoomOnlyWhenOutside === true}
      key={runtimeKey}
      resourceBinding={{
        projectId: widget.mapTemplateProjectId,
        resourceId: overrideResourceId || widget.mapTemplateResourceId,
        resourceType: overrideResourceId ? MAP_RESOURCE_TYPE : MAP_TEMPLATE_RESOURCE_TYPE
      }}
      suppliedTemplateParameterValues={parameterValues}
    />
  );
}
