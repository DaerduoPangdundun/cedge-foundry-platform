import type { PlatformObjectRecord } from "#shared/objects";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformMapObjectTileProvider } from "#shared/map-object-tiles";
import type { PlatformMapChoroplethValueDefinition } from "#shared/map-choropleth";
import type { ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import type { MapFindResult, MapObjectPoint, MapRelatedLink } from "../data/mapData";
import type { MapMergedSearchAroundRelationship } from "../data/mapLinkMerge";
import type { MapLinkMergeEventMarker } from "../data/mapLinkMergeDisplay";

export type MapLoadState = "loading" | "ready" | "degraded";

export type MapCatalogState =
  | { status: "loading"; catalog: null; message?: undefined }
  | { status: "ready"; catalog: OntologyCatalogResponse; message?: undefined }
  | { status: "error"; catalog: null; message: string };

export type MapLayerState = {
  id: string;
  name: string;
  objectType: ObjectType;
  records: PlatformObjectRecord[];
  points: MapObjectPoint[];
  excludedObjectIds: string[];
  unloadedObjectIds?: string[];
  membershipMode?: "explicit" | "all";
  status: "loading" | "ready" | "error";
  visible: boolean;
  locked: boolean;
  color: string;
  style: MapLayerStyle;
  message?: string;
  objectRecordsStatus?: "idle" | "loading" | "ready" | "deferred" | "error";
  objectTileProvider?: PlatformMapObjectTileProvider;
  objectTileProviderStatus?: "loading" | "ready" | "error";
  objectTileProviderError?: string;
  objectTileAutoThreshold?: number;
  objectTileProviderRequestKey?: string;
  previewMode?: "validated_draft";
};

export type MapLayerStyle = {
  opacity: number;
  opacityStyle?: MapOpacityStyle;
  displays: MapDisplay[];
  color?: MapPointColorStyle;
  computedFields?: MapComputedField[];
  legend?: MapLayerLegendStyle;
};

export type MapLayerStyleUpdate =
  | Partial<MapLayerStyle>
  | ((current: MapLayerStyle) => Partial<MapLayerStyle>);

export type MapOpacityStyle =
  | { mode: "fixed" }
  | {
      mode: "time";
      activeOpacity: number;
      inactiveOpacity: number;
      activeBufferSeconds: number;
      fadeDurationSeconds: number;
      hideUntilOccurred: boolean;
    };

export type MapLayerLegendStyle = {
  visible: boolean;
  hiddenEntryIds: string[];
};

export type MapPointMarkerShape = "circle" | "pin" | "none";
export type MapPointIconName =
  | "arrow-up"
  | "circle"
  | "diamond"
  | "map-marker"
  | "ship"
  | "star";
export type MapPointIconSource =
  | { type: "object-default" }
  | {
      type: "media";
      mediaSourceRid: string;
      mediaId: string;
      fileName?: string;
      contentType?: string;
    }
  | { type: "fixed"; icon: MapPointIconName }
  | { type: "property"; propertyId: string };
export type MapPointGeometrySource =
  | { type: "geopoint"; bindingId: string }
  | {
      type: "track";
      bindingId: string;
      interpolationMode: MapTrackInterpolationMode;
      maxTimeGapSeconds: number;
    };
export type MapPointRotationStyle =
  | { mode: "fixed"; degrees: number }
  | { mode: "automatic" }
  | {
      mode: "value";
      valueSource: MapStyleValueSource;
      mapping: "none";
    }
  | {
      mode: "value";
      valueSource: MapStyleValueSource;
      mapping: "scaled";
      inputMin: number;
      inputMax: number;
      outputMin: number;
      outputMax: number;
    };
export type MapDisplayLoadingMethod = "auto" | "tile" | "object";
export type MapDisplayType =
  | "circle"
  | "icon"
  | "heatmap"
  | "line-segment"
  | "geoshape"
  | "h3-hexagon"
  | "georectified-image"
  | "choropleth"
  | "timeline-event"
  | "track-line"
  | "track-breadcrumb";
export type MapPointDisplayType = Extract<MapDisplayType, "circle" | "icon">;

export type MapPointDisplay = {
  id: string;
  type: MapPointDisplayType;
  visible: boolean;
  radius: number;
  radiusStyle?: MapPointRadiusStyle;
  geometrySource?: MapPointGeometrySource;
  shape?: MapPointMarkerShape;
  iconSource?: MapPointIconSource;
  rotation?: MapPointRotationStyle;
  zoom?: MapZoomRange;
  loadingMethod?: MapDisplayLoadingMethod;
  label?: MapPointLabelStyle;
  cluster?: MapPointClusterStyle;
};

export type MapHeatmapDisplay = {
  id: string;
  type: "heatmap";
  visible: boolean;
  intensity: number;
  radius: number;
  geometrySource?: MapPointGeometrySource;
  weightPropertyId?: string;
  zoom?: MapZoomRange;
};

export type MapPointRadiusStyle =
  | { mode: "fixed" }
  | { mode: "ontology-meters"; propertyId: string }
  | {
      mode: "value";
      valueSource: MapNumericStyleValueSource;
      mapping: "none";
    }
  | {
      mode: "value";
      valueSource: MapNumericStyleValueSource;
      mapping: "scaled";
      inputMin: number;
      inputMax: number;
      outputMin: number;
      outputMax: number;
    };

export type MapNumericStyle =
  | { mode: "fixed" }
  | {
      mode: "value";
      valueSource: MapNumericStyleValueSource;
      mapping: "none";
    }
  | {
      mode: "value";
      valueSource: MapNumericStyleValueSource;
      mapping: "scaled";
      inputMin: number;
      inputMax: number;
      outputMin: number;
      outputMax: number;
    };

export type MapPointClusterStyle = {
  enabled: boolean;
  radius: number;
  maxZoom: number;
  aggregation: "count" | "sum" | "average";
  propertyId?: string;
  colorByValue: boolean;
  radiusByValue: boolean;
};

export type MapLineStrokeStyle = "solid" | "dashed" | "dotted";
export type MapTrackInterpolationMode = "linear" | "last-known";
export type MapTrackColorStyle =
  | { mode: "fixed" }
  | {
      mode: "time-series";
      propertyId: string;
      min: number;
      max: number;
      startColor: string;
      endColor: string;
    };

export type MapLineSegmentDisplay = {
  id: string;
  type: "line-segment";
  visible: boolean;
  sourceBindingId: string;
  targetBindingId: string;
  width: number;
  widthStyle?: MapNumericStyle;
  strokeStyle: MapLineStrokeStyle;
  arrows: boolean;
  zoom?: MapZoomRange;
};

export type MapGeoshapeDisplay = {
  id: string;
  type: "geoshape";
  visible: boolean;
  shapeBindingId: string;
  width: number;
  widthStyle?: MapNumericStyle;
  strokeStyle: MapLineStrokeStyle;
  fill: boolean;
  zoom?: MapZoomRange;
  loadingMethod?: MapDisplayLoadingMethod;
};

export type MapH3HexagonDisplay = {
  id: string;
  type: "h3-hexagon";
  visible: boolean;
  h3BindingId: string;
  width: number;
  widthStyle?: MapNumericStyle;
  strokeStyle: MapLineStrokeStyle;
  fill: boolean;
  zoom?: MapZoomRange;
};

export type MapGeorectifiedImageDisplay = {
  id: string;
  type: "georectified-image";
  visible: boolean;
  imageUrlPropertyId: string;
  boundsPropertyId: string;
  shapeBindingId: string;
  zoom?: MapZoomRange;
};

export type MapChoroplethDisplay = {
  id: string;
  type: "choropleth";
  visible: boolean;
  regionPropertyId: string;
  regionObjectTypeId: string;
  regionIdentityPropertyId: string;
  regionShapeBindingId: string;
  value: PlatformMapChoroplethValueDefinition;
  startColor: string;
  endColor: string;
  noDataColor: string;
  strokeColor: string;
  width: number;
  zoom?: MapZoomRange;
};

export type MapTimelineEventShape = "diamond" | "bar";

export type MapTimelineEventColorStyle =
  | { mode: "fixed" }
  | {
      mode: "categorical";
      propertyId: string;
      palette?: string[];
    }
  | {
      mode: "continuous";
      propertyId: string;
      min: number;
      max: number;
      startColor: string;
      endColor: string;
    };

type MapTimelineEventDisplayBase = {
  id: string;
  type: "timeline-event";
  visible: boolean;
  color?: MapTimelineEventColorStyle;
};

export type MapTimelineEventDisplay =
  | (MapTimelineEventDisplayBase & {
      shape: "diamond";
      timePropertyId: string;
    })
  | (MapTimelineEventDisplayBase & {
      shape: "bar";
      startPropertyId: string;
      endPropertyId: string;
    });

export type MapTrackDisplay = {
  id: string;
  type: "track-line" | "track-breadcrumb";
  visible: boolean;
  trackBindingId: string;
  interpolationMode: MapTrackInterpolationMode;
  maxTimeGapSeconds: number;
  width: number;
  radius: number;
  strokeStyle?: MapLineStrokeStyle;
  color?: MapTrackColorStyle;
  zoom?: MapZoomRange;
};

export type MapDisplay =
  | MapPointDisplay
  | MapHeatmapDisplay
  | MapLineSegmentDisplay
  | MapGeoshapeDisplay
  | MapH3HexagonDisplay
  | MapGeorectifiedImageDisplay
  | MapChoroplethDisplay
  | MapTimelineEventDisplay
  | MapTrackDisplay;

export type MapZoomRange = {
  min: number;
  max: number;
};

export type MapPointLabelVisibility = "always" | "hover" | "hidden";
export type MapPointLabelPresentation = "card" | "minimal";

export type MapPointLabelRowPresentation = {
  displayName?: string;
  showTitle?: boolean;
};

export type MapPointLabelRow = (
  | { type: "display-name" }
  | { type: "property"; propertyId: string }
  | { type: "series"; propertyId: string }
  /** @deprecated Use series. */
  | { type: "time-series-property"; propertyId: string }
  | { type: "function"; valueSource: MapFunctionValueSource }
  | {
      type: "linked-object-count";
      linkTypeId: string;
      linkedObjectTypeId: string;
      direction: "outgoing" | "incoming";
    }
  | {
      type: "active-linked-event-count";
      linkTypeId: string;
      linkedObjectTypeId: string;
      direction: "outgoing" | "incoming";
    }
) & MapPointLabelRowPresentation;

export type MapPointLabelStyle = {
  visibility: MapPointLabelVisibility;
  presentation: MapPointLabelPresentation;
  rows: MapPointLabelRow[];
  enableHeader: boolean;
  showMissingData: boolean;
  zoom?: MapZoomRange;
};

export type MapFunctionValueSource = {
  type: "function";
  functionId: string;
  version: string;
  objectInputId: string;
  outputId: string;
  identityPath: string;
  /** Workshop-only variable bindings; absent for full Map Function styles. */
  argumentBindings?: Record<string, string>;
};

export type MapComputedField = {
  id: string;
  valueSource: MapFunctionValueSource;
};

export type MapFunctionValueMap = Readonly<Record<string, string | number>>;
export type MapFunctionValuesBySource = Readonly<Record<string, MapFunctionValueMap>>;

export type MapStyleValueSource =
  | { type: "property"; propertyId: string }
  | MapFunctionValueSource;

export type MapTimeSeriesValueSource = {
  type: "time-series";
  propertyId: string;
};

export type MapNumericStyleValueSource = MapStyleValueSource | MapTimeSeriesValueSource;

export type MapPointColorStyle =
  | { mode: "fixed" }
  | {
      mode: "categorical";
      valueSource: MapStyleValueSource;
      mapping?: "automatic" | "manual" | "none";
      palette?: string[];
      manualColors?: Record<string, string>;
    }
  | {
      mode: "continuous";
      valueSource: MapNumericStyleValueSource;
      domainMode?: "automatic" | "manual";
      min: number;
      max: number;
      startColor: string;
      endColor: string;
    };

export type MapSelection = {
  objectTypeId: string;
  objectId: string;
  displayName: string;
  bindingId: string;
  layerId?: string;
  point: MapObjectPoint;
  renderSource?: "object" | "tile" | "choropleth";
  record?: PlatformObjectRecord;
};

export type MapSearchAroundOverlay =
  | {
      kind: "link";
      related: MapRelatedLink;
      origin: MapObjectPoint;
      results: MapFindResult[];
    }
  | {
      kind: "merged-link";
      relationship: MapMergedSearchAroundRelationship;
      drawingIds: string[];
      eventMarkers: MapLinkMergeEventMarker[];
      results: MapFindResult[];
    }
  | {
      kind: "function";
      title: string;
      drawingIds: string[];
      results: MapFindResult[];
    };

export type MapSelectedPropertyRow = {
  propertyId: string;
  label: string;
  value: string;
};

export type MapResourceState = {
  resource: PlatformProjectResourceRecord | null;
  title: string;
};

export const mapLayerColors = [
  "#2d72d2",
  "#00a396",
  "#d9822b",
  "#8f398f",
  "#c23030",
  "#5c7080"
] as const;

export const defaultMapLayerStyle: MapLayerStyle = {
  opacity: 0.92,
  opacityStyle: { mode: "fixed" },
  displays: [{
    id: "circle-1",
    type: "circle",
    visible: true,
    radius: 7,
    radiusStyle: { mode: "fixed" },
    shape: "circle",
    zoom: { min: 0, max: 24 },
    loadingMethod: "auto",
    label: {
      visibility: "hidden",
      presentation: "minimal",
      rows: [{ type: "display-name" }],
      enableHeader: false,
      showMissingData: false,
      zoom: { min: 0, max: 24 }
    },
    cluster: {
      enabled: false,
      radius: 50,
      maxZoom: 14,
      aggregation: "count",
      colorByValue: false,
      radiusByValue: true
    }
  }],
  color: { mode: "fixed" },
  legend: {
    visible: true,
    hiddenEntryIds: ["color"]
  }
};
