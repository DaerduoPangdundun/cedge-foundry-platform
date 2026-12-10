import type { PlatformObjectFilterExpression } from "#shared/objects";
import type {
  WorkshopCanvasSection,
  WorkshopCanvasSectionId,
  WorkshopDraftPayload,
  WorkshopDraftListResponse,
  WorkshopDraftLoadResponse,
  WorkshopDraftPublishResponse,
  WorkshopDraftRecord,
  WorkshopDraftSaveResponse,
  WorkshopDataSourceBinding,
  WorkshopLayoutDirection,
  WorkshopPage,
  WorkshopObjectSetVariable,
  WorkshopPlacedWidget,
  WorkshopProjectBinding,
  WorkshopResourceType,
  WorkshopPublishValidationResult,
  WorkshopWidgetKind,
} from "#shared/workshop";
import type {
  PlatformObjectTotalMode,
  PlatformSavedObjectSetResponse,
} from "#shared/objects";
import type { MessageKey } from "../../i18n";
import type { ToolboxResponse } from "../../shared/types";
import type { MachineryRuntimeProcessOutputRequest } from "#shared/machinery";

export type Toolbox = NonNullable<ToolboxResponse["toolboxes"]>[number];
export type WorkshopPanel =
  | "apps"
  | "overview"
  | "pages"
  | "dataSources"
  | "layers"
  | "objects"
  | "settings";
export type LayoutDirection = WorkshopLayoutDirection;
export type WidgetKind = WorkshopWidgetKind;
export type CanvasSectionId = WorkshopCanvasSectionId;
export type ObjectSetVariable = WorkshopObjectSetVariable;
export type WorkshopDataSource = WorkshopDataSourceBinding;
export type PlacedWidget = WorkshopPlacedWidget;
export type CanvasSection = WorkshopCanvasSection;
export type Page = WorkshopPage;

export type WorkshopMapWidgetConfiguration = Pick<
  PlacedWidget,
  | "mapBasemap"
  | "mapTileUrlTemplate"
  | "mapAttribution"
  | "mapLongitudePropertyId"
  | "mapLatitudePropertyId"
  | "mapLabelPropertyId"
  | "mapInitialLongitude"
  | "mapInitialLatitude"
  | "mapInitialZoom"
  | "mapViewportAutoZoom"
  | "mapViewportAutoZoomOnlyWhenOutside"
  | "mapViewportAutoZoomObjectSetVariableId"
  | "mapViewportBoundsBinding"
  | "mapObjectLayers"
  | "mapOverlayLayers"
  | "mapSearchAroundEnabled"
  | "mapAdvancedSelectionEnabled"
  | "mapShowSelectionPanel"
  | "mapExperimentalLabels"
  | "mapDrawing"
  | "mapTransitionToFullMapEnabled"
  | "mapSourceMode"
  | "mapTemplateProjectId"
  | "mapTemplateResourceId"
  | "mapTemplateParameterBindings"
  | "mapTemplateRefreshBinding"
  | "mapOverrideResourceBinding"
  | "mapObjectSetFilterVariableId"
  | "mapScenarioId"
  | "mapRegenerateAfterScenarioChange"
  | "mapEventBindings"
  | "mapCreatedActionId"
  | "mapCreatedActionSavedMapRidParameterId"
  | "mapSelectedObjectsVariableId"
  | "mapVisibleObjectsVariableId"
  | "mapAvailableActionIds"
  | "mapActionParameterBindings"
  | "mapSavingEnabled"
  | "mapDefaultResourceName"
  | "mapDefaultFolderId"
  | "mapShowResourceDialog"
  | "mapEnableClipboardExport"
  | "mapIncompleteInputsMessage"
  | "mapShowLayersPanel"
  | "mapLegendCollapsed"
  | "mapLegendPanelSize"
  | "mapShowBaseLayerPicker"
  | "mapShowHistogram"
  | "mapShowTimelinePanel"
  | "mapShowSeriesPanel"
  | "timelineEnabled"
  | "openTimelineByDefault"
  | "allowSelectedTimeChange"
  | "allowLiveModeToggle"
  | "timeZone"
  | "timeFormat"
>;

export type WorkshopVertexGraphWidgetConfiguration = Pick<
  PlacedWidget,
  | "vertexSourceMode"
  | "vertexProjectId"
  | "vertexResourceId"
  | "vertexResourceBinding"
  | "vertexTemplateParameterBindings"
  | "vertexOverrideResourceBinding"
  | "vertexRefreshBinding"
  | "vertexScenarioId"
  | "vertexRegenerateAfterScenarioChange"
  | "vertexSelectedObjectsVariableId"
  | "vertexVisibleObjectsVariableId"
  | "vertexAvailableActionIds"
  | "vertexReadOnly"
  | "vertexEnableTransition"
  | "vertexEnablePngExport"
  | "vertexSavingEnabled"
  | "vertexDefaultResourceName"
  | "vertexShowResourceDialog"
  | "vertexShowLegendPanel"
  | "vertexShowSeriesPanel"
  | "vertexShowTimeSelection"
  | "vertexEnableTimeline"
  | "vertexTimelineOpen"
  | "vertexShowLayersPanel"
  | "vertexShowSelectionPanel"
  | "vertexShowHistogramPanel"
  | "vertexShowInfoPanel"
  | "vertexShowVersionHistory"
  | "vertexEnableAddObject"
  | "vertexIncompleteInputsMessage"
>;

export type WorkshopMachineryWidgetConfiguration = Pick<
  PlacedWidget,
  | "machineryResourceId"
  | "machinerySettings"
  | "machineryRootProcessObjectIds"
  | "machineryRootProcessVariableIds"
>;

export type WorkshopActionFormValues = Record<string, Record<string, string>>;

export type WorkshopActionSubmitStatus =
  "idle" | "submitting" | "submitted" | "error";

export type WorkshopMapRuntimeEvent = {
  trigger: import("#shared/workshop").WorkshopMapEventTrigger;
  savedMapRid?: string;
};

export type WorkshopActionObjectContext = {
  objectId: string;
  objectTypeId: string;
};

export type WorkshopRuntimeObject = {
  id: string;
  objectTypeId: string;
  title: string;
  properties: Record<string, string>;
  timeSeries?: import("#shared/objects").PlatformObjectTimeSeriesProjection;
  links?: Record<string, string[]>;
  createdAt: string;
  actionId?: string;
  widgetId?: string;
  runId?: string;
  runStatus?: string;
  spatialCluster?: {
    count: number;
    cell: { column: number; row: number; columns: number; rows: number };
  };
};

export type WorkshopOutputObjectSets = Record<string, WorkshopRuntimeObject[]>;

export type WorkshopRuntimeObjectSet = {
  objectTypeId: string;
  records: WorkshopRuntimeObject[];
  total: number;
  totalMode: PlatformObjectTotalMode;
  hasMore: boolean;
  nextCursor?: string;
  source:
    | {
        kind: "saved_object_set";
        objectSetId: string;
        membershipVersion: string;
      }
    | { kind: "widget_materialized" }
    | { kind: "live_ontology"; projectId: string; objectTypeId: string; filterExpression?: PlatformObjectFilterExpression }
    | {
        kind: "machinery_process_output";
        projectId: string;
        machineryResourceId: string;
        query: Omit<MachineryRuntimeProcessOutputRequest, "limit" | "cursor">;
      };
};

export type WorkshopRuntimeObjectSets = Record<string, WorkshopRuntimeObjectSet>;

export type WorkshopRuntimeObjectSetMetadataEntry =
  | { state: "loading" }
  | {
      state: "ready";
      returned: number;
      total: number;
      totalMode: PlatformObjectTotalMode;
      membershipVersion: string;
      savedAt: string;
    }
  | { state: "error"; error: string };

export type WorkshopRuntimeObjectSetMetadata = Record<
  string,
  WorkshopRuntimeObjectSetMetadataEntry
>;

export type {
  WorkshopDraftPayload,
  WorkshopDraftListResponse,
  WorkshopDraftLoadResponse,
  WorkshopDraftPublishResponse,
  WorkshopDraftRecord,
  WorkshopDraftSaveResponse,
};

export type ObjectSetSaveResponse = PlatformSavedObjectSetResponse;

export type WorkshopSaveStatus =
  | "local"
  | "server"
  | "saving"
  | "requestingApproval"
  | "approvalRequested"
  | "publishing"
  | "published"
  | "failed"
  | "approvalFailed"
  | "publishFailed";

export type WorkshopWidgetCategoryId =
  "all" | "properties" | "visualize" | "filter" | "writeback" | "foundryApps";

export type WorkshopWidgetCategory = {
  id: WorkshopWidgetCategoryId;
  icon: string;
  labelKey: MessageKey;
};

export type WorkshopWidgetDefinition = {
  id: WidgetKind;
  category: Exclude<WorkshopWidgetCategoryId, "all">;
  descriptionKey: MessageKey;
  icon: string;
  labelKey: MessageKey;
  searchAliases?: string[];
  suggested?: boolean;
  thumbnail:
    | "table"
    | "list"
    | "metric"
    | "buttonGroup"
    | "filterList"
    | "bars"
    | "vega"
    | "pdfViewer"
    | "timeline"
    | "detail"
    | "form"
    | "graph"
    | "map"
    | "textInput"
    | "documentSearch";
};

export type WorkshopTemplateId =
  | "details"
  | "grid"
  | "inbox"
  | "overview"
  | "map"
  | "metrics"
  | "settings"
  | "documentSearch";

export type WorkshopTemplateOption = {
  id: WorkshopTemplateId;
  icon: string;
  labelKey: MessageKey;
};

export type WorkshopPanelItem = {
  id: WorkshopPanel;
  icon: string;
  label: string;
};
