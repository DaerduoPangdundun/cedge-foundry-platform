import proj4 from "proj4";
import type { OntologyCoordinateTransformDefinition } from "#shared/ontology";

const WGS84 = "EPSG:4326";
const MAX_PROJ4_DEFINITION_LENGTH = 2_048;

export function ontologyCoordinateTransformValidationIssues(
  transforms: readonly OntologyCoordinateTransformDefinition[]
): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  const targets = new Set<string>();
  for (const transform of transforms) {
    const id = transform.id?.trim();
    if (!id || id.length > 256) {
      issues.push("Coordinate transform id must be between 1 and 256 characters.");
      continue;
    }
    if (ids.has(id)) issues.push(`Coordinate transform ${id} is duplicated.`);
    ids.add(id);
    if (transform.kind !== "projected_point") {
      issues.push(`Coordinate transform ${id} has unsupported kind.`);
      continue;
    }
    if (!Number.isInteger(transform.source.srid) || transform.source.srid <= 0) {
      issues.push(`Coordinate transform ${id} requires a positive source SRID.`);
    }
    if (transform.source.axisOrder !== "easting_northing") {
      issues.push(`Coordinate transform ${id} source axis order must be easting_northing.`);
    }
    if (transform.target.srid !== 4326 || transform.target.axisOrder !== "longitude_latitude") {
      issues.push(`Coordinate transform ${id} target must be WGS84 longitude_latitude.`);
    }
    const definition = transform.source.proj4Definition?.trim();
    if (!definition || definition.length > MAX_PROJ4_DEFINITION_LENGTH || !definition.startsWith("+proj=")) {
      issues.push(`Coordinate transform ${id} requires a bounded proj4 source definition.`);
    } else if (/\+init\s*=|[\r\n]/iu.test(definition)) {
      issues.push(`Coordinate transform ${id} proj4 definition contains a disallowed directive.`);
    } else {
      try {
        proj4(definition, WGS84);
      } catch {
        issues.push(`Coordinate transform ${id} proj4 definition is invalid.`);
      }
    }
    for (const [label, propertyId] of [
      ["easting", transform.source.eastingPropertyId],
      ["northing", transform.source.northingPropertyId],
      ["longitude", transform.target.longitudePropertyId],
      ["latitude", transform.target.latitudePropertyId]
    ] as const) {
      if (!propertyId?.trim() || propertyId.trim().length > 256) {
        issues.push(`Coordinate transform ${id} requires a valid ${label} property id.`);
      }
    }
    const targetKey = `${transform.target.longitudePropertyId}\u0000${transform.target.latitudePropertyId}`;
    if (targets.has(targetKey)) issues.push(`Coordinate transform ${id} duplicates a target property pair.`);
    targets.add(targetKey);
  }
  return issues;
}

export function projectOntologyCoordinateTransforms(
  properties: Readonly<Record<string, unknown>>,
  transforms: readonly OntologyCoordinateTransformDefinition[]
): Record<string, unknown> {
  if (!transforms.length) return { ...properties };
  const validationIssues = ontologyCoordinateTransformValidationIssues(transforms);
  if (validationIssues.length) {
    throw new Error(`Invalid published Ontology coordinate transforms: ${validationIssues.join(" ")}`);
  }
  const projected = { ...properties };
  for (const transform of transforms) {
    const easting = finiteCoordinate(properties[transform.source.eastingPropertyId]);
    const northing = finiteCoordinate(properties[transform.source.northingPropertyId]);
    if (easting === undefined || northing === undefined) continue;
    const [longitude, latitude] = proj4(
      transform.source.proj4Definition,
      WGS84,
      [easting, northing]
    );
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)
      || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) continue;
    projected[transform.target.longitudePropertyId] = longitude;
    projected[transform.target.latitudePropertyId] = latitude;
  }
  return projected;
}

function finiteCoordinate(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}
