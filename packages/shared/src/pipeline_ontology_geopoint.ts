export type OntologyGeoPoint = {
  latitude: number;
  longitude: number;
};

export function parseOntologyGeoPoint(value: unknown): OntologyGeoPoint | null {
  if (typeof value !== "string") return null;
  const coordinates = value.split(",").map((coordinate) => coordinate.trim());
  if (coordinates.length !== 2 || coordinates.some((coordinate) => coordinate === "")) return null;
  const latitude = Number(coordinates[0]);
  const longitude = Number(coordinates[1]);
  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || latitude < -90
    || latitude > 90
    || longitude < -180
    || longitude > 180
  ) return null;
  return { latitude, longitude };
}

export function ontologyGeoPointText(latitudeValue: unknown, longitudeValue: unknown): string | null {
  const latitudeText = typeof latitudeValue === "number" ? String(latitudeValue) : typeof latitudeValue === "string" ? latitudeValue.trim() : "";
  const longitudeText = typeof longitudeValue === "number" ? String(longitudeValue) : typeof longitudeValue === "string" ? longitudeValue.trim() : "";
  if (!latitudeText || !longitudeText) return null;
  const latitude = Number(latitudeText);
  const longitude = Number(longitudeText);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const text = `${latitude},${longitude}`;
  return parseOntologyGeoPoint(text) ? text : null;
}
