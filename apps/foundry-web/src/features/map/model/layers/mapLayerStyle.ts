import type { PlatformObjectRecord } from "#shared/objects";
import {
  isMapPointDisplay,
  resolvedMapDisplays,
  type MapResolvedDisplay
} from "../displays/mapDisplays";
import type { ObjectType } from "../../../../shared/types";
import {
  type MapDisplayLoadingMethod,
  type MapPointColorStyle,
  type MapPointLabelRow,
  type MapPointLabelStyle,
  type MapPointDisplay,
  type MapLayerStyle,
  type MapLayerLegendStyle,
  type MapNumericStyle,
  type MapOpacityStyle,
  type MapPointMarkerShape,
  type MapFunctionValueSource,
  type MapFunctionValuesBySource,
  type MapStyleValueSource,
  type MapZoomRange
} from "../shared/mapTypes";
import {
  mapFunctionOutputRenderDomain,
  mapFunctionValueSourceKey
} from "../functions/mapFunctionStyle";
import { defaultMapLayerStyle } from "../shared/mapTypes";
import { resolvedMapOpacityStyle } from "../time/mapTimeOpacity";
import { resolvedMapLayerLegendStyle } from "./mapLegend";
import {
  mapLinkedEventCountRowKey,
  type MapLinkedEventCounts
} from "../events/mapEventLabels";
import { mapOntologyGeopointBindings } from "../data/mapOntologyGeopoints";
import { mapTimeSeriesValueAt } from "../time/mapTimeSeries";
import { mapTrackTimeSeriesDomain } from "../tracks/mapTrackStyle";

export const defaultMapCategoryPalette = [
  "#2d72d2",
  "#00a396",
  "#d9822b",
  "#8f398f",
  "#c23030",
  "#5c7080",
  "#6f4bb2",
  "#29a634"
] as const;

export type MapResolvedLayerStyle = {
  radius: number;
  opacity: number;
  opacityStyle: MapOpacityStyle;
  markerShape: MapPointMarkerShape;
  markerLoadingMethod: MapDisplayLoadingMethod;
  displays: MapResolvedDisplay[];
  label: MapPointLabelStyle;
  color: MapPointColorStyle;
  legend: MapLayerLegendStyle;
  markerZoom: MapZoomRange;
};

export type MapCategoricalLegendEntry = {
  value: string;
  color: string;
  count: number;
};

export function defaultMapLayerStyleForObjectType(objectType: ObjectType): MapLayerStyle {
  const shapeBinding = objectType.spatial?.shapeBindings?.[0];
  if (shapeBinding && !objectType.spatial?.pointBindings.length) {
    return {
      opacity: 0.92,
      displays: [{
        id: "geoshape-1",
        type: "geoshape",
        visible: true,
        shapeBindingId: shapeBinding.bindingId,
        width: 2,
        strokeStyle: "solid",
        fill: true,
        zoom: { min: 0, max: 24 },
        loadingMethod: "auto"
      }],
      color: { mode: "fixed" }
    };
  }
  const h3Binding = objectType.spatial?.h3Bindings?.[0];
  if (h3Binding && !objectType.spatial?.pointBindings.length) {
    return {
      opacity: 0.92,
      displays: [{
        id: "h3-hexagon-1",
        type: "h3-hexagon",
        visible: true,
        h3BindingId: h3Binding.bindingId,
        width: 2,
        strokeStyle: "solid",
        fill: true,
        zoom: { min: 0, max: 24 }
      }],
      color: { mode: "fixed" }
    };
  }
  const pointBinding = objectType.spatial?.pointBindings?.[0];
  const ontologyPointBinding = mapOntologyGeopointBindings(objectType)[0];
  const pointBindingId = pointBinding?.bindingId ?? ontologyPointBinding?.bindingId;
  if (pointBindingId) {
    const radiusPropertyId = objectType.spatial?.radiusPropertyId;
    return {
      ...defaultMapLayerStyle,
      displays: defaultMapLayerStyle.displays.map((display) => (
        isMapPointDisplay(display)
          ? {
              ...display,
              geometrySource: {
                type: "geopoint" as const,
                bindingId: pointBindingId
              },
              ...(display.type === "circle" && radiusPropertyId
                ? { radiusStyle: { mode: "ontology-meters" as const, propertyId: radiusPropertyId } }
                : {})
            }
          : display
      ))
    };
  }
  const binding = objectType.spatial?.trackBindings?.[0];
  if (!binding) return defaultMapLayerStyle;
  return {
    opacity: 0.92,
    displays: [
      {
        id: "track-line-1",
        type: "track-line",
        visible: true,
        trackBindingId: binding.bindingId,
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600,
        width: 2,
        radius: 4,
        strokeStyle: "solid",
        color: { mode: "fixed" },
        zoom: { min: 0, max: 24 }
      },
      {
        id: "track-breadcrumb-1",
        type: "track-breadcrumb",
        visible: true,
        trackBindingId: binding.bindingId,
        interpolationMode: "linear",
        maxTimeGapSeconds: 3600,
        width: 2,
        radius: 4,
        strokeStyle: "solid",
        color: { mode: "fixed" },
        zoom: { min: 0, max: 24 }
      },
      {
        id: "icon-1",
        type: "icon",
        visible: true,
        radius: 8,
        radiusStyle: { mode: "fixed" },
        geometrySource: {
          type: "track",
          bindingId: binding.bindingId,
          interpolationMode: "linear",
          maxTimeGapSeconds: 3600
        },
        shape: "none",
        iconSource: { type: "object-default" },
        rotation: { mode: "automatic" },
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
      }
    ],
    color: { mode: "fixed" }
  };
}

export function resolvedMapLayerStyle(style: MapLayerStyle): MapResolvedLayerStyle {
  const displays = resolvedMapDisplays(style);
  const primary = displays.find(isMapPointDisplay);
  return {
    radius: primary?.radius ?? 7,
    opacity: Number.isFinite(style.opacity)
      ? Math.min(1, Math.max(0.1, style.opacity))
      : 0.92,
    opacityStyle: resolvedMapOpacityStyle(style.opacityStyle),
    markerShape: primary?.shape ?? "circle",
    markerLoadingMethod: primary?.loadingMethod ?? "auto",
    markerZoom: primary?.zoom ?? resolvedMapZoomRange(undefined),
    label: primary?.label ?? {
      visibility: "hidden",
      presentation: "minimal",
      rows: [{ type: "display-name" }],
      enableHeader: false,
      showMissingData: false,
      zoom: resolvedMapZoomRange(undefined)
    },
    displays,
    color: resolvedColorStyle(style.color),
    legend: resolvedMapLayerLegendStyle(style.legend)
  };
}

export function resolvedMapDisplayLoadingMethod(
  value: MapDisplayLoadingMethod | undefined
): MapDisplayLoadingMethod {
  return value === "tile" || value === "object" ? value : "auto";
}

export function resolvedMapZoomRange(value: MapZoomRange | undefined): MapZoomRange {
  const fallback = { min: 0, max: 24 };
  if (!value || !Number.isFinite(value.min) || !Number.isFinite(value.max)) return fallback;
  const min = Math.min(23, Math.max(0, Math.round(value.min)));
  const max = Math.min(24, Math.max(1, Math.round(value.max)));
  return min < max ? { min, max } : { min: Math.max(0, max - 1), max };
}

export function mapPointLabel(
  record: PlatformObjectRecord | undefined,
  style: MapLayerStyle,
  displayId?: string,
  linkedEventCounts?: MapLinkedEventCounts,
  selectedTime: number | null = null,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set(),
  functionValuesBySource?: MapFunctionValuesBySource
): string {
  return mapPointLabelContent(
    record,
    style,
    displayId,
    linkedEventCounts,
    selectedTime,
    publishedTimeSeriesPropertyIds,
    functionValuesBySource
  ).text;
}

export type MapPointLabelContent = {
  text: string;
  header: string;
  body: string;
};

export function mapPointLabelContent(
  record: PlatformObjectRecord | undefined,
  style: MapLayerStyle,
  displayId?: string,
  linkedEventCounts?: MapLinkedEventCounts,
  selectedTime: number | null = null,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set(),
  functionValuesBySource?: MapFunctionValuesBySource
): MapPointLabelContent {
  const empty = { text: "", header: "", body: "" };
  if (!record) return empty;
  const resolved = resolvedMapLayerStyle(style);
  const label = displayId
    ? resolved.displays.filter(isMapPointDisplay)
        .find((display) => display.id === displayId)?.label
    : resolved.label;
  if (!label || label.visibility === "hidden") return empty;
  const values = label.rows.flatMap((row) => {
    const value = row.type === "display-name"
      ? record.displayName?.trim() || record.objectId
      : row.type === "property"
        ? displayScalar(record.properties[row.propertyId])
        : row.type === "series" || row.type === "time-series-property"
          ? publishedTimeSeriesPropertyIds.has(row.propertyId)
            ? displayScalar(mapTimeSeriesValueAt(
                record.timeSeries?.properties[row.propertyId] ?? [],
                selectedTime
              )?.value)
            : ""
          : row.type === "function"
            ? displayScalar(mapStyleValue(record, row.valueSource, functionValuesBySource))
            : displayScalar(
              linkedEventCounts?.[mapLinkedEventCountRowKey(row)]?.[record.objectId]
            );
    const displayedValue = value || (label.showMissingData ? "—" : "");
    if (!displayedValue) return [];
    const title = row.showTitle
      ? row.displayName?.trim() || mapPointLabelRowIdentity(row)
      : "";
    return [title ? `${title}: ${displayedValue}` : displayedValue];
  });
  const header = label.enableHeader ? values[0] ?? "" : "";
  const bodyValues = label.enableHeader ? values.slice(1) : values;
  const body = bodyValues.join("\n");
  return {
    text: values.join("\n"),
    header,
    body
  };
}

function mapPointLabelRowIdentity(row: MapPointLabelRow): string {
  if (row.type === "display-name") return "displayName";
  if (row.type === "property" || row.type === "series" || row.type === "time-series-property") {
    return row.propertyId;
  }
  if (row.type === "function") return row.valueSource.functionId;
  return row.linkedObjectTypeId;
}

const mapIconGlyphs: Readonly<Record<string, string>> = {
  "arrow-up": "▲",
  airplane: "✈",
  circle: "●",
  cube: "■",
  diamond: "◆",
  "map-marker": "●",
  ship: "⚓",
  star: "★"
};

export function mapIconGlyph(value: string | undefined): string {
  const icon = value?.trim();
  if (!icon) return mapIconGlyphs.circle;
  if (mapIconGlyphs[icon]) return mapIconGlyphs[icon]!;
  return Array.from(icon).length <= 2 ? icon : mapIconGlyphs.circle;
}

export function mapPointIconGlyph(
  record: PlatformObjectRecord | undefined,
  objectType: Pick<ObjectType, "icon">,
  display: Pick<MapPointDisplay, "iconSource">
): string {
  const source = display.iconSource ?? { type: "object-default" as const };
  if (source.type === "fixed") return mapIconGlyph(source.icon);
  if (source.type === "media") return mapIconGlyph(objectType.icon);
  if (source.type === "property") {
    const value = displayScalar(record?.properties[source.propertyId]);
    return mapIconGlyph(value);
  }
  return mapIconGlyph(objectType.icon);
}

export function mapPointRotation(
  record: PlatformObjectRecord | undefined,
  display: Pick<MapPointDisplay, "rotation">,
  functionValuesBySource?: MapFunctionValuesBySource,
  automaticHeading = 0
): number {
  const rotation = display.rotation ?? { mode: "fixed" as const, degrees: 0 };
  if (rotation.mode === "fixed") return normalizeDegrees(rotation.degrees);
  if (rotation.mode === "automatic") return normalizeDegrees(automaticHeading);
  if (!record) return 0;
  const value = numericScalar(mapStyleValue(
    record,
    rotation.valueSource,
    functionValuesBySource
  ));
  if (value === null) return 0;
  if (rotation.mapping === "none") return normalizeDegrees(value);
  const ratio = Math.min(
    1,
    Math.max(0, (value - rotation.inputMin) / (rotation.inputMax - rotation.inputMin))
  );
  return normalizeDegrees(
    rotation.outputMin + (rotation.outputMax - rotation.outputMin) * ratio
  );
}

export function mapPointColor(
  record: PlatformObjectRecord | undefined,
  style: MapLayerStyle,
  fallbackColor: string,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set(),
  continuousDomain?: readonly [number, number]
): string {
  const colorStyle = resolvedMapLayerStyle(style).color;
  if (colorStyle.mode === "fixed" || !record) return fallbackColor;
  const value = displayScalar(colorStyle.valueSource.type === "time-series"
    ? publishedTimeSeriesPropertyIds.has(colorStyle.valueSource.propertyId)
      ? mapTimeSeriesValueAt(
          record.timeSeries?.properties[colorStyle.valueSource.propertyId] ?? [],
          selectedTime
        )?.value
      : undefined
    : mapStyleValue(record, colorStyle.valueSource, functionValuesBySource));
  if (!value) return fallbackColor;
  if (colorStyle.mode === "categorical") {
    return mapCategoricalColor(value, colorStyle, fallbackColor);
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallbackColor;
  const [min, max] = continuousDomain ?? [colorStyle.min, colorStyle.max];
  const ratio = max === min
    ? 0
    : Math.min(1, Math.max(0, (numeric - min) / (max - min)));
  return interpolateHex(colorStyle.startColor, colorStyle.endColor, ratio);
}

export function mapContinuousColorRenderDomain(
  records: readonly PlatformObjectRecord[],
  style: MapLayerStyle,
  functionValuesBySource?: MapFunctionValuesBySource,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set(),
  propertyDomain?: readonly [number, number]
): readonly [number, number] | null {
  const colorStyle = resolvedMapLayerStyle(style).color;
  if (colorStyle.mode !== "continuous") return null;
  const configuredDomain = [colorStyle.min, colorStyle.max] as const;
  if (colorStyle.domainMode !== "automatic") return configuredDomain;
  if (colorStyle.valueSource.type === "property") {
    const propertyId = colorStyle.valueSource.propertyId;
    return propertyDomain ?? numericRecordDomain(
      records.map((record) => record.properties[propertyId])
    ) ?? configuredDomain;
  }
  if (colorStyle.valueSource.type === "function") {
    return mapFunctionRenderDomain(colorStyle.valueSource, functionValuesBySource)
      ?? configuredDomain;
  }
  if (!publishedTimeSeriesPropertyIds.has(colorStyle.valueSource.propertyId)) {
    return configuredDomain;
  }
  return mapTrackTimeSeriesDomain(records, colorStyle.valueSource.propertyId)
    ?? configuredDomain;
}

function numericRecordDomain(values: readonly unknown[]): readonly [number, number] | null {
  const numeric = values.flatMap((value) => {
    const parsed = numericScalar(value);
    return parsed === null ? [] : [parsed];
  });
  if (!numeric.length) return null;
  const min = Math.min(...numeric);
  const max = Math.max(...numeric);
  return min === max ? [min, min + 1] : [min, max];
}

export function mapPointRadius(
  record: PlatformObjectRecord | undefined,
  display: Pick<MapPointDisplay, "radius" | "radiusStyle">,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set()
): number {
  const style = display.radiusStyle;
  if (!style || style.mode === "fixed" || !record) return display.radius;
  if (style.mode === "ontology-meters") {
    const meters = numericScalar(record.properties[style.propertyId]);
    // Radius properties are governed data, not a styling hint. Missing or
    // invalid values must not be replaced with an invented physical radius.
    return meters !== null && meters >= 0 ? meters : 0;
  }
  return mapNumericStyleValue(
    record,
    display.radius,
    style,
    functionValuesBySource,
    selectedTime,
    publishedTimeSeriesPropertyIds
  );
}

export function mapNumericStyleValue(
  record: PlatformObjectRecord | undefined,
  fallback: number,
  style: MapNumericStyle | undefined,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set()
): number {
  if (!style || style.mode === "fixed" || !record) return fallback;
  const value = numericScalar(style.valueSource.type === "time-series"
    ? publishedTimeSeriesPropertyIds.has(style.valueSource.propertyId)
      ? mapTimeSeriesValueAt(
          record.timeSeries?.properties[style.valueSource.propertyId] ?? [],
          selectedTime
        )?.value
      : undefined
    : mapStyleValue(record, style.valueSource, functionValuesBySource));
  if (value === null || value < 0) return fallback;
  if (style.mapping === "none") return value;
  const ratio = Math.min(
    1,
    Math.max(0, (value - style.inputMin) / (style.inputMax - style.inputMin))
  );
  return style.outputMin + ((style.outputMax - style.outputMin) * ratio);
}

export function mapLineWidth(
  record: PlatformObjectRecord | undefined,
  width: number,
  widthStyle: MapNumericStyle | undefined,
  functionValuesBySource?: MapFunctionValuesBySource,
  selectedTime: number | null = null,
  publishedTimeSeriesPropertyIds: ReadonlySet<string> = new Set()
): number {
  return Math.max(1, Math.min(20, mapNumericStyleValue(
    record,
    width,
    widthStyle,
    functionValuesBySource,
    selectedTime,
    publishedTimeSeriesPropertyIds
  )));
}

export function mapCategoricalLegendEntries(
  records: PlatformObjectRecord[],
  style: MapLayerStyle,
  fallbackColor: string,
  functionValuesBySource?: MapFunctionValuesBySource,
  propertyCounts?: Readonly<Record<string, number>>
): MapCategoricalLegendEntry[] {
  const colorStyle = resolvedMapLayerStyle(style).color;
  if (colorStyle.mode !== "categorical") return [];
  const counts = colorStyle.valueSource.type === "property"
    ? new Map(Object.entries(propertyCounts ?? {}))
    : functionCategoryCounts(records, colorStyle.valueSource, functionValuesBySource);
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([value, count]) => ({
      value,
      count,
      color: mapCategoricalColor(value, colorStyle, fallbackColor)
    }));
}

function functionCategoryCounts(
  records: PlatformObjectRecord[],
  valueSource: MapFunctionValueSource,
  functionValuesBySource?: MapFunctionValuesBySource
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const record of records) {
    const value = displayScalar(mapStyleValue(
      record,
      valueSource,
      functionValuesBySource
    ));
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

export function mapFunctionRenderDomain(
  valueSource: MapFunctionValueSource,
  functionValuesBySource?: MapFunctionValuesBySource
): readonly [number, number] | null {
  const values = functionValuesBySource?.[mapFunctionValueSourceKey(valueSource)];
  return values ? mapFunctionOutputRenderDomain(values) : null;
}

function resolvedColorStyle(value: MapPointColorStyle | undefined): MapPointColorStyle {
  if (!value || value.mode === "fixed") return { mode: "fixed" };
  if (value.mode === "categorical") {
    const valueSource = resolvedMapStyleValueSource(value.valueSource);
    if (!valueSource) return { mode: "fixed" };
    const mapping = value.mapping === "manual" || value.mapping === "none"
      ? value.mapping
      : "automatic";
    const manualColors = Object.fromEntries(
      Object.entries(value.manualColors ?? {}).flatMap(([key, color]) => (
        key.trim() && validHexColor(color) ? [[key, color]] : []
      ))
    );
    return {
      mode: "categorical",
      valueSource,
      mapping,
      palette: resolvedPalette(value.palette),
      ...(Object.keys(manualColors).length ? { manualColors } : {})
    };
  }
  const valueSource = resolvedMapPointColorValueSource(value.valueSource);
  if (!valueSource) return { mode: "fixed" };
  if (
    Number.isFinite(value.min)
    && Number.isFinite(value.max)
    && value.max > value.min
    && validHexColor(value.startColor)
    && validHexColor(value.endColor)
  ) {
    return {
      mode: "continuous",
      valueSource,
      domainMode: value.domainMode === "automatic" ? "automatic" : "manual",
      min: value.min,
      max: value.max,
      startColor: value.startColor,
      endColor: value.endColor
    };
  }
  return { mode: "fixed" };
}

function resolvedMapPointColorValueSource(
  value: Extract<MapPointColorStyle, { mode: "continuous" }>["valueSource"] | undefined
): Extract<MapPointColorStyle, { mode: "continuous" }>["valueSource"] | null {
  if (value?.type === "time-series") {
    const propertyId = cleanPropertyId(value.propertyId);
    return propertyId ? { type: "time-series", propertyId } : null;
  }
  return resolvedMapStyleValueSource(value);
}

function resolvedPalette(value: string[] | undefined): string[] {
  const palette = value?.filter(validHexColor);
  return palette?.length ? palette : [...defaultMapCategoryPalette];
}

function validHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function mapCategoricalColor(
  value: string,
  style: Extract<MapPointColorStyle, { mode: "categorical" }>,
  fallbackColor: string
): string {
  const mapping = style.mapping ?? "automatic";
  if (mapping === "none") return validHexColor(value) ? value : fallbackColor;
  if (mapping === "manual") return style.manualColors?.[value] ?? fallbackColor;
  const palette = resolvedPalette(style.palette);
  return palette[stableHash(value) % palette.length] ?? fallbackColor;
}

function interpolateHex(start: string, end: string, ratio: number): string {
  const startValue = Number.parseInt(start.slice(1), 16);
  const endValue = Number.parseInt(end.slice(1), 16);
  const channel = (shift: number) => Math.round(
    ((startValue >> shift) & 0xff)
    + ((((endValue >> shift) & 0xff) - ((startValue >> shift) & 0xff)) * ratio)
  );
  return `#${[channel(16), channel(8), channel(0)]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

function normalizeDegrees(value: number): number {
  return Number.isFinite(value) ? ((value % 360) + 360) % 360 : 0;
}

function cleanPropertyId(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function resolvedMapStyleValueSource(
  value: MapStyleValueSource | undefined
): MapStyleValueSource | null {
  if (value?.type === "property") {
    const propertyId = cleanPropertyId(value.propertyId);
    return propertyId ? { type: "property", propertyId } : null;
  }
  if (value?.type !== "function") return null;
  const functionId = cleanPropertyId(value.functionId);
  const version = cleanPropertyId(value.version);
  const objectInputId = cleanPropertyId(value.objectInputId);
  const outputId = cleanPropertyId(value.outputId);
  const identityPath = cleanPropertyId(value.identityPath);
  const argumentBindings = Object.fromEntries(Object.entries(value.argumentBindings ?? {}).flatMap(
    ([inputId, variableId]) => {
      const cleanInputId = cleanPropertyId(inputId);
      const cleanVariableId = cleanPropertyId(variableId);
      return cleanInputId && cleanVariableId ? [[cleanInputId, cleanVariableId]] : [];
    }
  ));
  if (!functionId || !version || !objectInputId || !outputId || !identityPath) return null;
  return {
    type: "function",
    functionId,
    version,
    objectInputId,
    outputId,
    identityPath,
    ...(Object.keys(argumentBindings).length ? { argumentBindings } : {})
  };
}

function mapStyleValue(
  record: PlatformObjectRecord,
  source: MapStyleValueSource,
  functionValuesBySource?: MapFunctionValuesBySource
): unknown {
  if (source.type === "property") return record.properties[source.propertyId];
  let identity: unknown = record;
  for (const segment of source.identityPath.split(".")) {
    if (
      !segment
      || !identity
      || typeof identity !== "object"
      || Array.isArray(identity)
      || !Object.hasOwn(identity, segment)
    ) return undefined;
    identity = (identity as Record<string, unknown>)[segment];
  }
  return functionValuesBySource?.[mapFunctionValueSourceKey(source)]?.[String(identity)];
}

function displayScalar(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function numericScalar(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

