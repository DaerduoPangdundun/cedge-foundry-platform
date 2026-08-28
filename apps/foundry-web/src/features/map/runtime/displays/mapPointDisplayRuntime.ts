import { mapLayerRuntimeId } from "../../model/data/mapData";
import type { ExpressionSpecification } from "maplibre-gl";

export type MapPointDisplayRuntimeIds = {
  circle: string;
  pin: string;
  icon: string;
  label: string;
};

export function mapPointDisplayRuntimeIds(
  layerId: string,
  displayId: string
): MapPointDisplayRuntimeIds {
  const safeDisplayId = displayId.replace(/[^a-zA-Z0-9_-]+/g, "-");
  const prefix = `${mapLayerRuntimeId(layerId, "source")}-display-${safeDisplayId}`;
  return {
    circle: `${prefix}-circle`,
    pin: `${prefix}-pin`,
    icon: `${prefix}-icon`,
    label: `${prefix}-label`
  };
}

export function mapPointDisplayLabelProperty(displayId: string): string {
  return `displayLabel_${displayId.replace(/[^a-zA-Z0-9_]+/g, "_")}`;
}

export function mapPointDisplayRadiusProperty(displayId: string): string {
  return `displayRadius_${displayId.replace(/[^a-zA-Z0-9_]+/g, "_")}`;
}

export function mapPointDisplayIconProperty(displayId: string): string {
  return `displayIcon_${displayId.replace(/[^a-zA-Z0-9_]+/g, "_")}`;
}

export function mapPointDisplayImageProperty(displayId: string): string {
  return `displayImage_${displayId.replace(/[^a-zA-Z0-9_]+/g, "_")}`;
}

export function mapPointDisplayRotationProperty(displayId: string): string {
  return `displayRotation_${displayId.replace(/[^a-zA-Z0-9_]+/g, "_")}`;
}

export function mapPointDisplayRadiusExpression(
  displayId: string,
  unit: "meters" | "pixels" = "pixels"
): ExpressionSpecification {
  const radius = ["to-number", ["get", mapPointDisplayRadiusProperty(displayId)], 0] as ExpressionSpecification;
  if (unit === "meters") {
    return mapMetersToPixelsExpression(radius, ["get", "latitude"] as ExpressionSpecification);
  }
  return [
    "+",
    radius,
    ["case", ["boolean", ["get", "selected"], false], 2, 0]
  ];
}

export function mapMetersToPixelsExpression(
  meters: ExpressionSpecification,
  latitude: ExpressionSpecification | number,
  selected: ExpressionSpecification = ["boolean", ["get", "selected"], false] as ExpressionSpecification
): ExpressionSpecification {
  const safeMeters = ["max", 0, meters] as ExpressionSpecification;
  const safeLatitude = ["max", -85.051129, ["min", 85.051129, latitude]] as ExpressionSpecification;
  const cosine = ["max", 0.000001, ["cos", ["*", safeLatitude, 0.017453292519943295]]] as ExpressionSpecification;
  const pixelsAtZoomZero = ["/", safeMeters, ["*", 156543.03392804097, cosine]] as ExpressionSpecification;
  const selectedPixels = ["case", selected, 2, 0] as ExpressionSpecification;
  return [
    "interpolate",
    ["exponential", 2],
    ["zoom"],
    0,
    ["+", pixelsAtZoomZero, selectedPixels],
    24,
    ["+", ["*", pixelsAtZoomZero, 16777216], selectedPixels]
  ] as ExpressionSpecification;
}

export function mapPointDisplayTextSizeExpression(displayId: string): ExpressionSpecification {
  return ["*", ["get", mapPointDisplayRadiusProperty(displayId)], 2.8];
}

export function mapFeatureOpacityExpression(): ExpressionSpecification {
  return [
    "case",
    ["boolean", ["get", "filtered"], false],
    ["min", ["get", "timeOpacity"], 0.14],
    ["get", "timeOpacity"]
  ];
}

export function mapPointDisplayLayerPrefix(layerId: string): string {
  return `${mapLayerRuntimeId(layerId, "source")}-display-`;
}
