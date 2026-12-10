import type { PlatformObjectRecord } from "#shared/objects";
import type { WriteProposalRecord } from "#shared/actions";
import type { MapResourceBinding } from "../model/resource/mapResource";
import type { MapTemplateParameterValues } from "../model/templates/mapTemplateInstantiation";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformApplicationsResponse } from "#shared/applications";
import type { MapTimeExtent, MapViewportBounds } from "../model/time/mapTime";
import type { MapDrawing } from "../model/tools/mapTools";
import type { MapViewportFollowObject } from "../model/view/mapViewportFollow";
import type { MapEmbeddedObjectFilter } from "../model/embedded/mapEmbeddedOutputs";
import type { MapViewportAutoZoomMode } from "../model/view/mapViewportAutoZoom";
import type {MapPresentationImage} from "../model/embedded/mapPresentationImages";

export type MapAppProps = {
  actionParameterDefaults?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  applicationRegistry?: PlatformApplicationsResponse | null;
  embedded?: boolean;
  embeddedObjectFilters?: readonly MapEmbeddedObjectFilter[];
  embeddedOptions?: {
    showBaseLayerPicker?: boolean;
    showHistogram?: boolean;
    showLegendPanel?: boolean;
    legendCollapsed?: boolean;
    legendPanelSize?: "compact" | "full";
    showLayersPanel?: boolean;
    showTimelinePanel?: boolean;
    /** @deprecated Use showTimelinePanel. */
    showSeriesPanel?: boolean;
    enableClipboardExport?: boolean;
    saving?: {
      enabled: boolean;
      defaultResourceName?: string;
      defaultFolderId?: string;
      showResourceDialog?: boolean;
    };
  };
  incompleteInputsMessage?: string;
  availableActionIds?: readonly string[];
  onSelectedObjectsChange?: (records: PlatformObjectRecord[]) => void;
  onDrawingsChange?: (drawings: MapDrawing[]) => void;
  onSelectedDrawingChange?: (drawing: MapDrawing | null) => void;
  onVisibleObjectsChange?: (records: PlatformObjectRecord[]) => void;
  onViewportBoundsChange?: (bounds: MapViewportBounds) => void;
  onSelectedTimeChange?: (timestamp: number) => void;
  onTimeWindowChange?: (range: MapTimeExtent) => void;
  onPlaybackStateChange?: (playing: boolean) => void;
  onPlaybackPositionChange?: (timestamp: number) => void;
  onDrawingChange?: (drawing: MapDrawing) => void;
  autoPauseAt?: readonly number[];
  viewportFollowObjects?: readonly MapViewportFollowObject[];
  viewportAutoZoom?: MapViewportAutoZoomMode;
  viewportAutoZoomObjects?: readonly MapViewportFollowObject[];
  viewportAutoZoomOnlyWhenOutside?: boolean;
  drawingShapesInput?: string;
  /** Temporary host-authorized image sources; never included in saved Map resources. */
  presentationImages?:readonly MapPresentationImage[];
  selectedDrawingInput?: string;
  /** Select an exact loaded drawing when multiple records share the same geometry. */
  selectedDrawingIdInput?: string | null;
  viewportBoundsInput?: MapViewportBounds | null;
  selectedTimeInput?: number | null;
  timeWindowInput?: MapTimeExtent | null;
  playbackStateInput?: boolean;
  onActionApplied?: (proposal: WriteProposalRecord) => void;
  onMapCreated?: (resource: PlatformProjectResourceRecord) => void;
  preferredProjectId?: string;
  resourceBinding?: MapResourceBinding;
  suppliedTemplateParameterValues?: MapTemplateParameterValues;
};

export function mapAppRootClass({
  embedded,
  embeddedOptions,
  theme
}: Pick<MapAppProps, "embedded" | "embeddedOptions"> & { theme: string }): string {
  return [
    "map-application",
    `map-application--${theme}`,
    theme === "dark" ? "bp5-dark" : "",
    embedded ? "map-application--embedded" : "",
    embeddedOptions?.showBaseLayerPicker ? "map-application--embedded-basemap" : "",
    embeddedOptions?.showLegendPanel ? "map-application--embedded-legend" : "",
    embeddedOptions?.showLayersPanel ? "map-application--embedded-layers" : "",
    embeddedOptions?.showHistogram ? "map-application--embedded-histogram" : "",
    embeddedOptions?.showTimelinePanel || embeddedOptions?.showSeriesPanel
      ? "map-application--embedded-timeline"
      : ""
  ].filter(Boolean).join(" ");
}

export function mapAppSavingPolicy({
  embedded,
  embeddedOptions
}: Pick<MapAppProps, "embedded" | "embeddedOptions">) {
  const saving = embeddedOptions?.saving;
  const defaultResourceName = saving?.defaultResourceName?.trim() ?? "";
  const defaultFolderId = saving?.defaultFolderId?.trim() ?? "";
  return {
    enabled: !embedded || saving?.enabled === true,
    defaultResourceName,
    defaultFolderId,
    saveWithoutDialog: Boolean(
      embedded
      && saving?.enabled
      && saving.showResourceDialog === false
      && defaultResourceName
    )
  };
}

export function mapBasemapPickerVisible({
  embedded,
  embeddedOptions
}: Pick<MapAppProps, "embedded" | "embeddedOptions">): boolean {
  return !embedded || embeddedOptions?.showBaseLayerPicker === true;
}
