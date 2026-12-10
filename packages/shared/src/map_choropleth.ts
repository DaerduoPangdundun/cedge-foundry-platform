import type {
  PlatformObjectAggregationMetric,
  PlatformObjectQueryScope
} from "./objects.js";
import type { CalculationExpression } from "./calculation.js";
import type { PlatformObjectFilterExpression } from "./domains/objects/object_filter_expression.js";
import type { PlatformObjectPropertyFilterScalar } from "./domains/objects/object_property_filters.js";
import type { SpatialGeometry } from "./spatial.js";

export const PLATFORM_MAP_CHOROPLETH_MAX_REGIONS = 100;
export const PLATFORM_MAP_CHOROPLETH_MAX_REFERENCES = 8;

export type PlatformMapChoroplethGeometry = Exclude<
  SpatialGeometry,
  { type: "Point" | "LineString" | "MultiLineString" }
>;

export interface PlatformMapChoroplethAggregationReference {
  id: string;
  metric: PlatformObjectAggregationMetric;
}

export interface PlatformMapChoroplethRegionPropertyReference {
  id: string;
  propertyId: string;
}

export type PlatformMapChoroplethValueDefinition =
  | {
      kind: "standard";
      metric: PlatformObjectAggregationMetric;
    }
  | {
      kind: "expression";
      aggregations: PlatformMapChoroplethAggregationReference[];
      regionProperties: PlatformMapChoroplethRegionPropertyReference[];
      expression: CalculationExpression;
    };

/**
 * A governed region aggregation. Fact objects provide the metric and grouping
 * key; region objects provide the published Ontology geometry.
 */
export interface PlatformMapChoroplethRequest {
  factObjectTypeId: string;
  factFilterExpression?: PlatformObjectFilterExpression;
  regionPropertyId: string;
  regionObjectTypeId: string;
  regionIdentityPropertyId: string;
  regionShapeBindingId: string;
  value: PlatformMapChoroplethValueDefinition;
  limit?: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  scope?: PlatformObjectQueryScope;
}

export interface PlatformMapChoroplethRegion {
  key: PlatformObjectPropertyFilterScalar;
  objectCount: number;
  metricValue: number | null;
  regionObjectTypeId: string;
  regionObjectId: string;
  displayName: string;
  geometry: PlatformMapChoroplethGeometry;
}

export interface PlatformMapChoroplethResponse {
  ok: true;
  kind: "map_choropleth";
  generatedAt: string;
  factObjectTypeId: string;
  regionPropertyId: string;
  regionObjectTypeId: string;
  regionIdentityPropertyId: string;
  regionShapeBindingId: string;
  value: PlatformMapChoroplethValueDefinition;
  totalObjects: number;
  metricDomain: {
    min: number;
    max: number;
  } | null;
  regions: PlatformMapChoroplethRegion[];
  unmatchedRegionKeys: PlatformObjectPropertyFilterScalar[];
}
