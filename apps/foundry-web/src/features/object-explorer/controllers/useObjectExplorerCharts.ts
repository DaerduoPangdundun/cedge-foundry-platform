import type {
  PlatformObjectFilterExpression,
} from "#shared/objects";
import type { OntologyResourceBinding } from "#shared/ontology";
import { useEffect, useState } from "react";
import { mapWithConcurrency } from "../../../shared/mapWithConcurrency";
import { aggregateObjectExplorerObjects } from "../client/objectExplorerClient";
import {
  objectExplorerChartData,
  type ObjectExplorerChartDatum
} from "../domain/objectExplorerChartModel";

export type ObjectExplorerChartState = {
  data: ObjectExplorerChartDatum[];
  loading: boolean;
  error: string | null;
};

export const OBJECT_EXPLORER_CHART_QUERY_CONCURRENCY = 4;

export function useObjectExplorerCharts(options: {
  objectTypeId: string;
  propertyIds: string[];
  projectId?: string;
  query: string;
  filterExpression?: PlatformObjectFilterExpression;
} & OntologyResourceBinding): Record<string, ObjectExplorerChartState> {
  const [states, setStates] = useState<Record<string, ObjectExplorerChartState>>({});
  const propertyIdsKey = options.propertyIds.join("\u0000");
  const filterExpressionKey = JSON.stringify(options.filterExpression);
  const query = options.query.trim();

  useEffect(() => {
    const controller = new AbortController();
    setStates(Object.fromEntries(options.propertyIds.map((propertyId) => [
      propertyId,
      { data: [], loading: true, error: null }
    ])));
    void mapWithConcurrency(
      options.propertyIds,
      OBJECT_EXPLORER_CHART_QUERY_CONCURRENCY,
      async (propertyId) => {
        if (controller.signal.aborted) return;
        try {
          const response = await aggregateObjectExplorerObjects(
            {
              objectTypeId: options.objectTypeId,
              groupBy: { kind: "values", propertyId, selection: "top" },
              metric: { operation: "count" },
              limit: 20,
              projectId: options.projectId,
              resourceId: options.resourceId,
              resourceType: options.resourceType,
              ...(query ? { query } : {}),
              ...(options.filterExpression ? { filterExpression: options.filterExpression } : {})
            },
            controller.signal
          );
          if (controller.signal.aborted) return;
          setStates((current) => ({
            ...current,
            [propertyId]: { data: objectExplorerChartData(response), loading: false, error: null }
          }));
        } catch (error) {
          if (controller.signal.aborted) return;
          setStates((current) => ({
            ...current,
            [propertyId]: {
              data: [],
              loading: false,
              error: error instanceof Error ? error.message : String(error)
            }
          }));
        }
      }
    );
    return () => controller.abort();
  }, [
    filterExpressionKey,
    options.filterExpression,
    options.objectTypeId,
    options.projectId,
    options.resourceId,
    options.resourceType,
    propertyIdsKey,
    query
  ]);

  return states;
}
