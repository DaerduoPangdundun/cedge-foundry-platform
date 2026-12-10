import type { PlatformObjectFilterExpression } from "../objects/object_filter_expression.js";
import type {
  PlatformObjectAggregationGroupBy,
  PlatformObjectAggregationMetric,
} from "../../objects.js";
import type { OntologySqlFunctionSource } from "../ontology/ontology_sql_function.js";

export interface LogicObjectSearchAroundConfiguration {
  /** Object or ObjectSet input/prior-block output used as the traversal source. */
  sourceRef: string;
  /** Governed Ontology link type imported by the Function. */
  linkTypeId: string;
  direction: "outgoing" | "incoming";
  /** Maximum number of source objects that may be traversed in one execution. */
  sourceLimit: number;
}

export interface LogicObjectQueryConfiguration {
  /**
   * When configured, the query starts from system objects and traverses an
   * imported Ontology link instead of starting from the target object type.
   */
  searchAround?: LogicObjectSearchAroundConfiguration;
  objectTypeId: string;
  /**
   * Read-only Ontology SQL authored in SQL Studio. The query retains typed
   * placeholders and is bound to Function inputs as literals at execution.
   */
  ontologySql?: OntologySqlFunctionSource;
  /** Indexed group-by aggregation executed by the Object service. */
  aggregation?: {
    /** Omit groupBy for a scalar ObjectSet metric. */
    groupBy?: PlatformObjectAggregationGroupBy;
    segmentBy?: PlatformObjectAggregationGroupBy;
    metric: PlatformObjectAggregationMetric;
  };
  filterExpression?: PlatformObjectFilterExpression;
  orderBy?: Array<{
    propertyPath: string;
    direction: "ascending" | "descending";
    nulls?: "first" | "last";
  }>;
  limit: number;
  scanLimit?: number;
  resultMode: "records" | "first" | "aggregation";
}
