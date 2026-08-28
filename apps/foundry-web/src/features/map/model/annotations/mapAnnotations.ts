import buffer from "@turf/buffer";
import {
  mapDrawingGeometry,
  mapPathDistanceKm,
  validDrawingCoordinates,
  type MapCoordinate,
  type MapDrawing,
  type MapDrawingGeometry,
  type MapDrawingShape
} from "../tools/mapTools";
import type { MapDistanceUnits } from "../settings/mapUserSettings";

export type MapAnnotationShape = "text" | "line" | "polygon" | "rectangle" | "circle";

export type MapAnnotation = {
  id: string;
  shape: MapAnnotationShape;
  coordinates: MapCoordinate[];
  title: string;
  notes: string;
  style?: MapAnnotationStyle;
};

export type MapAnnotationLinearMeasurement = "none" | "segments" | "total";

export type MapAnnotationStyle = {
  visible: boolean;
  color: string;
  fillOpacity: number;
  fillPolygons: boolean;
  lineWidth: number;
  lineDash: "solid" | "dashed";
  lineMeasurement: MapAnnotationLinearMeasurement;
  polygonPerimeterMeasurement: MapAnnotationLinearMeasurement;
  polygonAreaMeasurement: boolean;
  textSize: number;
  textOutlineColor: string;
  textValue: "title" | "title-and-notes";
  showLocationDot: boolean;
  showTooltips: boolean;
};

export const DEFAULT_MAP_ANNOTATION_STYLE: MapAnnotationStyle = {
  visible: true,
  color: "#d9822b",
  fillOpacity: 0.18,
  fillPolygons: true,
  lineWidth: 3,
  lineDash: "solid",
  lineMeasurement: "none",
  polygonPerimeterMeasurement: "none",
  polygonAreaMeasurement: false,
  textSize: 14,
  textOutlineColor: "#ffffff",
  textValue: "title",
  showLocationDot: true,
  showTooltips: true
};

export type MapAnnotationOperationError =
  | "invalid-coordinate"
  | "invalid-distance"
  | "unsupported-shape"
  | "empty-result"
  | "complex-result";

export type MapAnnotationOperationResult =
  | { ok: true; annotation: MapAnnotation }
  | { ok: false; error: MapAnnotationOperationError };

export function mapAnnotationDrawingShape(shape: MapAnnotationShape): MapDrawingShape {
  return shape === "text" ? "point" : shape;
}

export function mapAnnotationGeometry(annotation: MapAnnotation): MapDrawingGeometry {
  return mapDrawingGeometry({
    id: annotation.id,
    shape: mapAnnotationDrawingShape(annotation.shape),
    coordinates: annotation.coordinates
  });
}

export function validMapAnnotation(annotation: MapAnnotation): boolean {
  return Boolean(
    annotation.id.trim()
    && annotation.title.length <= 500
    && annotation.notes.length <= 10_000
    && (!annotation.style || validMapAnnotationStyle(annotation.style))
    && (annotation.shape !== "text" || Boolean(mapAnnotationTextValue(annotation).trim()))
    && validMapAnnotationCoordinates(annotation.shape, annotation.coordinates)
  );
}

export function validMapAnnotationCoordinates(
  shape: MapAnnotationShape,
  coordinates: MapCoordinate[]
): boolean {
  const drawingShape = mapAnnotationDrawingShape(shape);
  if (!validDrawingCoordinates(coordinates, drawingShape)) return false;
  if (shape === "text") return coordinates.length === 1;
  if (shape === "rectangle") {
    const [first, second] = coordinates;
    return coordinates.length === 2
      && first !== undefined
      && second !== undefined
      && first[0] !== second[0]
      && first[1] !== second[1];
  }
  if (shape === "circle") {
    return coordinates.length === 2 && mapPathDistanceKm(coordinates) > 0;
  }
  if (shape === "line") {
    return mapPathDistanceKm(coordinates) > 0;
  }
  return polygonCoordinateArea(coordinates) > 0;
}

export function mapAnnotationsFromDrawings(
  drawings: MapDrawing[],
  defaultTitle: string
): MapAnnotation[] {
  return drawings.map((drawing, index) => ({
    id: drawing.id,
    shape: drawing.shape === "point" ? "text" : drawing.shape,
    coordinates: drawing.coordinates,
    title: drawings.length === 1 ? defaultTitle : `${defaultTitle} ${index + 1}`,
    notes: "",
    style: { ...DEFAULT_MAP_ANNOTATION_STYLE }
  }));
}

export function updateMapAnnotation(
  annotations: MapAnnotation[],
  annotationId: string,
  patch: Pick<MapAnnotation, "title" | "notes">
): MapAnnotation[] {
  return annotations.map((annotation) => (
    annotation.id === annotationId ? { ...annotation, ...patch } : annotation
  ));
}

export function mapAnnotationStyle(annotation: MapAnnotation): MapAnnotationStyle {
  return annotation.style ?? DEFAULT_MAP_ANNOTATION_STYLE;
}

export function mapAnnotationTextValue(annotation: MapAnnotation): string {
  const style = mapAnnotationStyle(annotation);
  if (style.textValue !== "title-and-notes" || !annotation.notes.trim()) {
    return annotation.title;
  }
  return [annotation.title, annotation.notes]
    .map((value) => value.trim())
    .filter(Boolean)
    .join("\n");
}

export function updateMapAnnotationStyle(
  annotations: MapAnnotation[],
  annotationId: string,
  patch: Partial<MapAnnotationStyle>
): MapAnnotation[] {
  return annotations.map((annotation) => {
    if (annotation.id !== annotationId) return annotation;
    const style = { ...mapAnnotationStyle(annotation), ...patch };
    return validMapAnnotationStyle(style) ? { ...annotation, style } : annotation;
  });
}

export type MapAnnotationLayer = {
  shape: MapAnnotationShape;
  count: number;
  style: MapAnnotationStyle;
};

export function mapAnnotationLayers(annotations: readonly MapAnnotation[]): MapAnnotationLayer[] {
  const layers = new Map<MapAnnotationShape, MapAnnotationLayer>();
  for (const annotation of annotations) {
    const current = layers.get(annotation.shape);
    if (current) {
      current.count += 1;
    } else {
      layers.set(annotation.shape, {
        shape: annotation.shape,
        count: 1,
        style: { ...mapAnnotationStyle(annotation) }
      });
    }
  }
  return [...layers.values()];
}

export function normalizeMapAnnotationLayerStyles(
  annotations: readonly MapAnnotation[]
): MapAnnotation[] {
  const styles = new Map<MapAnnotationShape, MapAnnotationStyle>();
  return annotations.map((annotation) => {
    const style = styles.get(annotation.shape) ?? { ...mapAnnotationStyle(annotation) };
    styles.set(annotation.shape, style);
    return { ...annotation, style: { ...style } };
  });
}

export function updateMapAnnotationLayerStyle(
  annotations: readonly MapAnnotation[],
  shape: MapAnnotationShape,
  patch: Partial<MapAnnotationStyle>
): MapAnnotation[] {
  const current = annotations.find((annotation) => annotation.shape === shape);
  if (!current) return [...annotations];
  const style = { ...mapAnnotationStyle(current), ...patch };
  if (!validMapAnnotationStyle(style)) return [...annotations];
  return annotations.map((annotation) => (
    annotation.shape === shape ? { ...annotation, style: { ...style } } : annotation
  ));
}

export function validMapAnnotationStyle(style: MapAnnotationStyle): boolean {
  return typeof style.visible === "boolean"
    && /^#[0-9a-f]{6}$/iu.test(style.color)
    && /^#[0-9a-f]{6}$/iu.test(style.textOutlineColor)
    && Number.isFinite(style.fillOpacity)
    && style.fillOpacity >= 0
    && style.fillOpacity <= 1
    && typeof style.fillPolygons === "boolean"
    && Number.isFinite(style.lineWidth)
    && style.lineWidth >= 1
    && style.lineWidth <= 20
    && (style.lineDash === "solid" || style.lineDash === "dashed")
    && (
      style.lineMeasurement === "none"
      || style.lineMeasurement === "segments"
      || style.lineMeasurement === "total"
    )
    && (
      style.polygonPerimeterMeasurement === "none"
      || style.polygonPerimeterMeasurement === "segments"
      || style.polygonPerimeterMeasurement === "total"
    )
    && typeof style.polygonAreaMeasurement === "boolean"
    && Number.isFinite(style.textSize)
    && style.textSize >= 8
    && style.textSize <= 72
    && (style.textValue === "title" || style.textValue === "title-and-notes")
    && typeof style.showLocationDot === "boolean"
    && typeof style.showTooltips === "boolean";
}

export function mergeMapAnnotationSelection(
  annotations: MapAnnotation[],
  currentIds: Iterable<string>,
  candidateIds: Iterable<string>,
  additive: boolean
): string[] {
  const availableIds = new Set(annotations.map((annotation) => annotation.id));
  const candidates = [...new Set(candidateIds)].filter((id) => availableIds.has(id));
  return additive
    ? [...new Set([...currentIds, ...candidates])].filter((id) => availableIds.has(id))
    : candidates;
}

export function invertMapAnnotationSelection(
  annotations: MapAnnotation[],
  currentIds: Iterable<string>
): string[] {
  const current = new Set(currentIds);
  return annotations
    .filter((annotation) => !current.has(annotation.id))
    .map((annotation) => annotation.id);
}

export function updateMapAnnotationVertex(
  annotation: MapAnnotation,
  index: number,
  coordinate: MapCoordinate
): MapAnnotationOperationResult {
  if (!validCoordinate(coordinate) || !annotation.coordinates[index]) {
    return { ok: false, error: "invalid-coordinate" };
  }
  const coordinates = annotation.coordinates.map((current, coordinateIndex) => (
    coordinateIndex === index ? coordinate : current
  ));
  return replaceMapAnnotationGeometry(annotation, annotation.shape, coordinates);
}

export function translateMapAnnotation(
  annotation: MapAnnotation,
  from: MapCoordinate,
  to: MapCoordinate
): MapAnnotationOperationResult {
  if (!validCoordinate(from) || !validCoordinate(to)) {
    return { ok: false, error: "invalid-coordinate" };
  }
  const longitudeDelta = to[0] - from[0];
  const latitudeDelta = to[1] - from[1];
  const coordinates = annotation.coordinates.map(([longitude, latitude]): MapCoordinate => [
    longitude + longitudeDelta,
    latitude + latitudeDelta
  ]);
  return replaceMapAnnotationGeometry(annotation, annotation.shape, coordinates);
}

export function replaceMapAnnotationGeometry(
  annotation: MapAnnotation,
  shape: MapAnnotationShape,
  coordinates: MapCoordinate[]
): MapAnnotationOperationResult {
  const next = { ...annotation, shape, coordinates };
  return validMapAnnotation(next)
    ? { ok: true, annotation: next }
    : { ok: false, error: "invalid-coordinate" };
}

export function bufferMapAnnotation(
  annotation: MapAnnotation,
  distance: number,
  units: MapDistanceUnits
): MapAnnotationOperationResult {
  if (annotation.shape === "text") return { ok: false, error: "unsupported-shape" };
  if (!Number.isFinite(distance) || distance === 0) {
    return { ok: false, error: "invalid-distance" };
  }
  const distanceKm = distanceToKilometers(distance, units);
  const feature = {
    type: "Feature" as const,
    properties: {},
    geometry: mapAnnotationGeometry(annotation)
  };
  const buffered = buffer(feature, distanceKm, { units: "kilometers", steps: 32 });
  if (!buffered) return { ok: false, error: "empty-result" };
  if (buffered.geometry.type !== "Polygon" || buffered.geometry.coordinates.length !== 1) {
    return { ok: false, error: "complex-result" };
  }
  const ring = buffered.geometry.coordinates[0];
  if (!ring || ring.length < 4) return { ok: false, error: "empty-result" };
  const coordinates = ring.slice(0, -1).map(([longitude, latitude]): MapCoordinate => [
    longitude,
    latitude
  ]);
  return replaceMapAnnotationGeometry(annotation, "polygon", coordinates);
}

export function mapAnnotationAnchor(annotation: MapAnnotation): MapCoordinate {
  const total = annotation.coordinates.reduce(
    (sum, [longitude, latitude]) => [sum[0] + longitude, sum[1] + latitude] as MapCoordinate,
    [0, 0] as MapCoordinate
  );
  return [
    total[0] / annotation.coordinates.length,
    total[1] / annotation.coordinates.length
  ];
}

function distanceToKilometers(distance: number, units: MapDistanceUnits): number {
  if (units === "imperial") return distance / 0.6213711922;
  if (units === "nautical") return distance * 1.852;
  return distance;
}

function validCoordinate([longitude, latitude]: MapCoordinate): boolean {
  return Number.isFinite(longitude)
    && Number.isFinite(latitude)
    && longitude >= -180
    && longitude <= 180
    && latitude >= -90
    && latitude <= 90;
}

function polygonCoordinateArea(coordinates: MapCoordinate[]): number {
  let twiceArea = 0;
  for (let index = 0; index < coordinates.length; index += 1) {
    const current = coordinates[index]!;
    const next = coordinates[(index + 1) % coordinates.length]!;
    twiceArea += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(twiceArea) / 2;
}
