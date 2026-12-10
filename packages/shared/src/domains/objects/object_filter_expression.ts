import type {
  PlatformObjectPropertyFilterFuzziness,
  PlatformObjectPropertyFilterExpression,
  PlatformObjectPropertyFilterOperator,
  PlatformObjectPropertyFilterScalar
} from "./object_property_filters.js";
import {
  spatialBounds,
  spatialFilterGeometry,
  spatialGeometryPositionCount,
  spatialPosition,
  type SpatialBounds,
  type SpatialFilterGeometry,
  type SpatialPosition
} from "../../spatial.js";

export type PlatformObjectFilterGroupOperator = "and" | "or";
export type PlatformObjectLinkFilterOperator = "has" | "not_has";
export type PlatformObjectLinkDirection = "outgoing" | "incoming";

export interface PlatformObjectTimeSeriesValueSelection {
  /** Select the latest published sample at or before this instant. */
  selectedTime: string;
  /** Optional inclusive lower bound for eligible samples. */
  rangeStart?: string;
  /** Optional inclusive upper bound for eligible samples. */
  rangeEnd?: string;
}

export type PlatformObjectPropertyFilterTerm = {
  kind: "property";
  propertyId: string;
  operator: PlatformObjectPropertyFilterOperator;
  value?: PlatformObjectPropertyFilterScalar | PlatformObjectPropertyFilterScalar[];
  fuzziness?: PlatformObjectPropertyFilterFuzziness;
};

export type PlatformObjectTimeSeriesFilterTerm = PlatformObjectTimeSeriesValueSelection & {
  kind: "time_series";
  propertyId: string;
  operator: PlatformObjectPropertyFilterOperator;
  value?: PlatformObjectPropertyFilterScalar | PlatformObjectPropertyFilterScalar[];
  fuzziness?: PlatformObjectPropertyFilterFuzziness;
};

export type PlatformObjectLinkFilterTerm = {
  kind: "link";
  linkTypeId: string;
  direction: PlatformObjectLinkDirection;
  operator: PlatformObjectLinkFilterOperator;
};

export type PlatformObjectLinkedPropertyFilterTerm = {
  kind: "linked_property";
  linkTypeId: string;
  direction: PlatformObjectLinkDirection;
  linkedObjectTypeId: string;
  propertyId: string;
  operator: PlatformObjectPropertyFilterOperator;
  value?: PlatformObjectPropertyFilterScalar | PlatformObjectPropertyFilterScalar[];
  fuzziness?: PlatformObjectPropertyFilterFuzziness;
};

export type PlatformObjectLinkedObjectFilterTerm = {
  kind: "linked_object";
  linkTypeId: string;
  direction: PlatformObjectLinkDirection;
  linkedObjectTypeId: string;
  objectIds: string[];
};

export type PlatformObjectIdentityFilterTerm = {
  kind: "object_ids";
  objectIds: string[];
};

type PlatformObjectSpatialPointFilterBase = {
  kind: "spatial_point";
  longitudePropertyId: string;
  latitudePropertyId: string;
};

export type PlatformObjectSpatialPointFilterTerm =
  | (PlatformObjectSpatialPointFilterBase & {
    operator: "within_distance";
    center: SpatialPosition;
    distanceMeters: number;
  })
  | (PlatformObjectSpatialPointFilterBase & {
    operator: "within_bounds";
    bounds: SpatialBounds;
  })
  | (PlatformObjectSpatialPointFilterBase & {
    operator: "within_polygon";
    polygon: SpatialPosition[];
  })
  | (PlatformObjectSpatialPointFilterBase & {
    operator: "intersects_geometry";
    geometry: SpatialFilterGeometry;
  })
  | (PlatformObjectSpatialPointFilterBase & {
    operator: "within_geometry_distance";
    geometry: SpatialFilterGeometry;
    distanceMeters: number;
  });

type PlatformObjectSpatialShapeFilterBase = {
  kind: "spatial_shape";
  propertyId: string;
  geometry: SpatialFilterGeometry;
};

export type PlatformObjectSpatialShapeFilterTerm =
  | (PlatformObjectSpatialShapeFilterBase & {
    operator: "intersects_geometry";
  })
  | (PlatformObjectSpatialShapeFilterBase & {
    operator: "within_geometry_distance";
    distanceMeters: number;
  });

type PlatformObjectSpatialTrackFilterBase = {
  kind: "spatial_track";
  latitudeTimeSeriesPropertyId: string;
  longitudeTimeSeriesPropertyId: string;
  geometry: SpatialFilterGeometry;
};

export type PlatformObjectSpatialTrackFilterTerm =
  | (PlatformObjectSpatialTrackFilterBase & {
    operator: "intersects_geometry";
  })
  | (PlatformObjectSpatialTrackFilterBase & {
    operator: "within_geometry_distance";
    distanceMeters: number;
  });

export type PlatformObjectFilterGroup = {
  kind: "group";
  operator: PlatformObjectFilterGroupOperator;
  clauses: PlatformObjectFilterExpression[];
};

export type PlatformObjectFilterNot = {
  kind: "not";
  clause: PlatformObjectFilterExpression;
};

export type PlatformObjectFilterExpression =
  | PlatformObjectPropertyFilterTerm
  | PlatformObjectTimeSeriesFilterTerm
  | PlatformObjectLinkFilterTerm
  | PlatformObjectLinkedPropertyFilterTerm
  | PlatformObjectLinkedObjectFilterTerm
  | PlatformObjectIdentityFilterTerm
  | PlatformObjectSpatialPointFilterTerm
  | PlatformObjectSpatialShapeFilterTerm
  | PlatformObjectSpatialTrackFilterTerm
  | PlatformObjectFilterGroup
  | PlatformObjectFilterNot;

const IDENTIFIER_PATTERN = /^[A-Za-z0-9_.:-]{1,160}$/;
const PROPERTY_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_FILTER_DEPTH = 5;
const MAX_FILTER_NODES = 50;
const MAX_LINKED_OBJECT_IDS = 1_000;
const MAX_OBJECT_IDS = 10_000;
const MAX_POLYGON_POSITIONS = 5_000;

export function validatePlatformObjectFilterExpression(expression: unknown): string | null {
  if (expression === undefined || expression === null) return null;
  const state = { nodes: 0 };
  return validateExpression(expression, 1, state);
}

export function isPlatformObjectFilterExpression(
  expression: unknown
): expression is PlatformObjectFilterExpression {
  return validatePlatformObjectFilterExpression(expression) === null && expression !== undefined && expression !== null;
}

function validateExpression(
  expression: unknown,
  depth: number,
  state: { nodes: number }
): string | null {
  if (!isRecord(expression)) return "object filter expression must be an object";
  state.nodes += 1;
  if (state.nodes > MAX_FILTER_NODES) return `object filter expression supports at most ${MAX_FILTER_NODES} nodes`;
  if (depth > MAX_FILTER_DEPTH) return `object filter expression supports at most ${MAX_FILTER_DEPTH} levels`;

  if (expression.kind === "group") {
    if (expression.operator !== "and" && expression.operator !== "or") {
      return 'object filter group operator must be "and" or "or"';
    }
    if (!Array.isArray(expression.clauses) || expression.clauses.length < 1 || expression.clauses.length > 20) {
      return "object filter group must contain between 1 and 20 clauses";
    }
    for (const clause of expression.clauses) {
      const error = validateExpression(clause, depth + 1, state);
      if (error) return error;
    }
    return null;
  }
  if (expression.kind === "not") {
    if (!Object.prototype.hasOwnProperty.call(expression, "clause")) {
      return "object filter not expression requires one clause";
    }
    return validateExpression(expression.clause, depth + 1, state);
  }

  if (expression.kind === "property") {
    return validatePropertyTerm(expression);
  }
  if (expression.kind === "time_series") {
    return validateTimeSeriesTerm(expression);
  }
  if (expression.kind === "object_ids") {
    if (
      !Array.isArray(expression.objectIds)
      || expression.objectIds.length > MAX_OBJECT_IDS
    ) {
      return `object identity filter supports at most ${MAX_OBJECT_IDS} object ids`;
    }
    if (expression.objectIds.some((objectId) => (
      typeof objectId !== "string" || !objectId.trim() || objectId.length > 500
    ))) {
      return "object identity filter contains an invalid object id";
    }
    return null;
  }
  if (expression.kind === "link") {
    return validateLinkBase(expression)
      ?? (expression.operator === "has" || expression.operator === "not_has"
        ? null
        : "object link filter operator must be has or not_has");
  }
  if (expression.kind === "linked_property") {
    return validateLinkBase(expression)
      ?? validateIdentifier(expression.linkedObjectTypeId, "linked object type id")
      ?? validatePropertyTerm(expression);
  }
  if (expression.kind === "linked_object") {
    const baseError = validateLinkBase(expression)
      ?? validateIdentifier(expression.linkedObjectTypeId, "linked object type id");
    if (baseError) return baseError;
    if (!Array.isArray(expression.objectIds) || expression.objectIds.length < 1 || expression.objectIds.length > MAX_LINKED_OBJECT_IDS) {
      return `linked object filter must contain between 1 and ${MAX_LINKED_OBJECT_IDS} object ids`;
    }
    if (expression.objectIds.some((objectId) => typeof objectId !== "string" || !objectId.trim() || objectId.length > 500)) {
      return "linked object filter contains an invalid object id";
    }
    return null;
  }
  if (expression.kind === "spatial_point") {
    return validateSpatialPointTerm(expression);
  }
  if (expression.kind === "spatial_shape") {
    return validateSpatialShapeTerm(expression);
  }
  if (expression.kind === "spatial_track") {
    return validateSpatialTrackTerm(expression);
  }
  return "object filter expression kind is invalid";
}

function validateTimeSeriesTerm(expression: Record<string, unknown>): string | null {
  const propertyError = validatePropertyTerm(expression);
  if (propertyError) return propertyError.replace("object property", "object time-series");
  if (![
    "equals", "not_equals", "in", "lt", "lte", "gt", "gte", "has_property", "not_has_property"
  ].includes(String(expression.operator))) {
    return "object time-series filter operator must be numeric";
  }
  if (expression.operator === "in") {
    if (!Array.isArray(expression.value) || !expression.value.length
      || expression.value.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
      return "object time-series in filter requires finite numeric values";
    }
  } else if (!["has_property", "not_has_property"].includes(String(expression.operator))) {
    if (typeof expression.value !== "number" || !Number.isFinite(expression.value)) {
      return "object time-series filter requires a finite numeric value";
    }
  }
  const selectedTime = validInstant(expression.selectedTime);
  if (selectedTime === null) return "object time-series filter selectedTime must be an ISO timestamp";
  const rangeStart = expression.rangeStart === undefined ? undefined : validInstant(expression.rangeStart);
  const rangeEnd = expression.rangeEnd === undefined ? undefined : validInstant(expression.rangeEnd);
  if (expression.rangeStart !== undefined && rangeStart === null) {
    return "object time-series filter rangeStart must be an ISO timestamp";
  }
  if (expression.rangeEnd !== undefined && rangeEnd === null) {
    return "object time-series filter rangeEnd must be an ISO timestamp";
  }
  if (rangeStart !== undefined && rangeStart !== null
    && rangeEnd !== undefined && rangeEnd !== null && rangeStart > rangeEnd) {
    return "object time-series filter rangeStart must not exceed rangeEnd";
  }
  if (rangeStart !== undefined && rangeStart !== null && selectedTime < rangeStart) {
    return "object time-series filter selectedTime must not precede rangeStart";
  }
  if (rangeEnd !== undefined && rangeEnd !== null && selectedTime > rangeEnd) {
    return "object time-series filter selectedTime must not exceed rangeEnd";
  }
  return null;
}

function validInstant(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validateSpatialPointTerm(expression: Record<string, unknown>): string | null {
  if (
    typeof expression.longitudePropertyId !== "string"
    || !PROPERTY_ID_PATTERN.test(expression.longitudePropertyId)
    || typeof expression.latitudePropertyId !== "string"
    || !PROPERTY_ID_PATTERN.test(expression.latitudePropertyId)
  ) {
    return "object spatial point filter property id is invalid";
  }
  if (expression.operator === "within_distance") {
    if (!validPosition(expression.center)) {
      return "object spatial point distance filter center is invalid";
    }
    return typeof expression.distanceMeters === "number"
      && Number.isFinite(expression.distanceMeters)
      && expression.distanceMeters >= 0
      ? null
      : "object spatial point distance must be a finite non-negative number";
  }
  if (expression.operator === "within_bounds") {
    const bounds = recordBounds(expression.bounds);
    return bounds && spatialBounds(bounds.west, bounds.south, bounds.east, bounds.north)
      ? null
      : "object spatial point bounds are invalid";
  }
  if (expression.operator === "within_polygon") {
    if (
      !Array.isArray(expression.polygon)
      || expression.polygon.length < 4
      || expression.polygon.length > MAX_POLYGON_POSITIONS
      || !expression.polygon.every(validPosition)
    ) {
      return `object spatial point polygon must contain between 4 and ${MAX_POLYGON_POSITIONS} valid positions`;
    }
    const first = expression.polygon[0] as SpatialPosition;
    const last = expression.polygon.at(-1) as SpatialPosition;
    return first[0] === last[0] && first[1] === last[1]
      ? null
      : "object spatial point polygon ring must be closed";
  }
  if (
    expression.operator === "intersects_geometry"
    || expression.operator === "within_geometry_distance"
  ) {
    return validateSpatialGeometryPredicate(expression);
  }
  return "object spatial point filter operator is invalid";
}

function validateSpatialShapeTerm(expression: Record<string, unknown>): string | null {
  if (
    typeof expression.propertyId !== "string"
    || !PROPERTY_ID_PATTERN.test(expression.propertyId)
  ) {
    return "object spatial shape filter property id is invalid";
  }
  if (
    expression.operator !== "intersects_geometry"
    && expression.operator !== "within_geometry_distance"
  ) {
    return "object spatial shape filter operator is invalid";
  }
  return validateSpatialGeometryPredicate(expression);
}

function validateSpatialTrackTerm(expression: Record<string, unknown>): string | null {
  if (
    typeof expression.latitudeTimeSeriesPropertyId !== "string"
    || !PROPERTY_ID_PATTERN.test(expression.latitudeTimeSeriesPropertyId)
    || typeof expression.longitudeTimeSeriesPropertyId !== "string"
    || !PROPERTY_ID_PATTERN.test(expression.longitudeTimeSeriesPropertyId)
  ) {
    return "object spatial track filter time-series property id is invalid";
  }
  if (
    expression.operator !== "intersects_geometry"
    && expression.operator !== "within_geometry_distance"
  ) {
    return "object spatial track filter operator is invalid";
  }
  return validateSpatialGeometryPredicate(expression);
}

function validateSpatialGeometryPredicate(expression: Record<string, unknown>): string | null {
  const geometry = spatialFilterGeometry(expression.geometry);
  if (!geometry || spatialGeometryPositionCount(geometry) > MAX_POLYGON_POSITIONS) {
    return `object spatial filter geometry must contain between 1 and ${MAX_POLYGON_POSITIONS} valid positions`;
  }
  if (expression.operator === "intersects_geometry") {
    return expression.distanceMeters === undefined
      ? null
      : "object spatial intersection filter must not declare distance";
  }
  return typeof expression.distanceMeters === "number"
    && Number.isFinite(expression.distanceMeters)
    && expression.distanceMeters >= 0
    ? null
    : "object spatial geometry distance must be a finite non-negative number";
}

function validatePropertyTerm(expression: Record<string, unknown>): string | null {
  if (typeof expression.propertyId !== "string" || !PROPERTY_ID_PATTERN.test(expression.propertyId)) {
    return "object property filter property id is invalid";
  }
  const propertyFilter: PlatformObjectPropertyFilterExpression = {
    operator: expression.operator as PlatformObjectPropertyFilterOperator,
    value: expression.value as PlatformObjectPropertyFilterExpression["value"],
    fuzziness: expression.fuzziness as PlatformObjectPropertyFilterFuzziness | undefined
  };
  return validatePropertyFilterExpression(propertyFilter);
}

function validatePropertyFilterExpression(expression: PlatformObjectPropertyFilterExpression): string | null {
  if (![
    "equals", "not_equals", "contains", "starts_with",
    "phrase", "phrase_prefix", "prefix_on_last_token",
    "match_any_token", "match_all_tokens",
    "fuzzy_match_any_token", "fuzzy_match_all_tokens", "in",
    "lt", "lte", "gt", "gte", "has_property", "not_has_property"
  ].includes(expression.operator)) {
    return "object property filter operator is invalid";
  }
  const fuzzy = expression.operator === "fuzzy_match_any_token"
    || expression.operator === "fuzzy_match_all_tokens";
  if (
    expression.fuzziness !== undefined
    && (
      !fuzzy
      || !["auto", 0, 1, 2].includes(expression.fuzziness)
    )
  ) {
    return "object property filter fuzziness is invalid";
  }
  if (expression.operator === "has_property" || expression.operator === "not_has_property") {
    return expression.value === undefined && expression.fuzziness === undefined
      ? null
      : "object property presence filter must not declare a value";
  }
  if (expression.operator === "in") {
    if (!Array.isArray(expression.value) || expression.value.length < 1 || expression.value.length > 1_000) {
      return "object property in filter must contain between 1 and 1000 values";
    }
    return expression.value.every(validScalar) ? null : "object property filter contains an invalid value";
  }
  if (!validScalar(expression.value)) return "object property filter value is invalid";
  if (
    [
      "phrase", "phrase_prefix", "prefix_on_last_token",
      "match_any_token", "match_all_tokens",
      "fuzzy_match_any_token", "fuzzy_match_all_tokens"
    ].includes(expression.operator)
    && typeof expression.value !== "string"
  ) {
    return "object token filter value must be a string";
  }
  return null;
}

function validateLinkBase(expression: Record<string, unknown>): string | null {
  return validateIdentifier(expression.linkTypeId, "link type id")
    ?? (expression.direction === "outgoing" || expression.direction === "incoming"
      ? null
      : "object link filter direction must be outgoing or incoming");
}

function validateIdentifier(value: unknown, label: string): string | null {
  return typeof value === "string" && IDENTIFIER_PATTERN.test(value)
    ? null
    : `object filter ${label} is invalid`;
}

function validScalar(value: unknown): value is PlatformObjectPropertyFilterScalar {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return false;
  if (typeof value === "number" && !Number.isFinite(value)) return false;
  return String(value).trim().length > 0 && String(value).length <= 500;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validPosition(value: unknown): value is SpatialPosition {
  return Array.isArray(value)
    && (value.length === 2 || value.length === 3)
    && Boolean(spatialPosition(value[0], value[1], value[2]));
}

function recordBounds(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
