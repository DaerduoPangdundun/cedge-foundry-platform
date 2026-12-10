import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord,
  PlatformObjectTotalMode,
} from "#shared/objects";
import type { OntologyResourceBinding } from "#shared/ontology";
import { useCallback, useEffect, useState } from "react";
import {
  loadObjectExplorerRecord,
  queryObjectExplorerObjects
} from "../client/objectExplorerClient";

type ObjectExplorerQueryResult = {
  records: PlatformObjectRecord[];
  total: number | null;
  totalMode?: PlatformObjectTotalMode;
  queryMode?: "search" | "sql";
  supportsTextAggregation?: true;
  hasMore: boolean;
  error: string | null;
};

export type ObjectExplorerQueryState = ObjectExplorerQueryResult & {
  loading: boolean;
  retry: () => void;
};

const emptyQueryResult: ObjectExplorerQueryResult = {
  records: [],
  total: null,
  hasMore: false,
  error: null
};

type ObjectExplorerRecordResult = {
  record: PlatformObjectRecord | null;
  error: string | null;
};

export type ObjectExplorerRecordState = ObjectExplorerRecordResult & {
  loading: boolean;
  retry: () => void;
};

const emptyRecordResult: ObjectExplorerRecordResult = {
  record: null,
  error: null
};

export function useObjectExplorerQuery(options: {
  objectTypeId: string | null;
  projectId?: string;
  query: string;
  filterExpression?: PlatformObjectFilterExpression;
  limit?: number;
  timeSeriesBuckets?: number;
} & OntologyResourceBinding): ObjectExplorerQueryState {
  const { objectTypeId, projectId, resourceId, resourceType, limit = 100, filterExpression, timeSeriesBuckets } = options;
  const query = options.query.trim();
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);
  const [response, setResponse] = useState<{ key: string; result: ObjectExplorerQueryResult } | null>(null);
  const key = JSON.stringify([projectId, resourceId, resourceType, objectTypeId, limit, query, filterExpression, timeSeriesBuckets, attempt]);

  useEffect(() => {
    setResponse(null);
    if (!objectTypeId) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      void queryObjectExplorerObjects(
        {
          objectTypeId,
          limit,
          projectId,
          resourceId,
          resourceType,
          ...(timeSeriesBuckets === undefined ? {} : { timeSeriesBuckets }),
          ...(query ? { query } : {}),
          ...(filterExpression ? { filterExpression } : {})
        },
        controller.signal
      )
        .then((data) => {
          if (controller.signal.aborted) return;
          if (timeSeriesBuckets !== undefined && data.timeSeriesProjection?.buckets !== timeSeriesBuckets) {
            throw new Error("Object time-series projection contract is unavailable");
          }
          const hasMore = Boolean(data.page.nextCursor);
          setResponse({
            key,
            result: {
              records: data.items,
              total: data.total ?? data.items.length,
              totalMode: data.totalMode ?? (hasMore ? "lower_bound" : "exact"),
              queryMode: data.queryMode,
              supportsTextAggregation: data.supportsTextAggregation,
              hasMore,
              error: null
            }
          });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setResponse({
            key,
            result: { ...emptyQueryResult, error: error instanceof Error ? error.message : String(error) }
          });
        });
    }, query ? 180 : 0);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [filterExpression, key, limit, objectTypeId, projectId, query, resourceId, resourceType, timeSeriesBuckets]);

  const current = response?.key === key ? response.result : null;
  return { ...(current ?? emptyQueryResult), loading: Boolean(objectTypeId && !current), retry };
}

export function useObjectExplorerRecord(options: {
  objectTypeId?: string;
  objectId?: string;
  projectId?: string;
} & OntologyResourceBinding): ObjectExplorerRecordState {
  const { objectTypeId, objectId, projectId, resourceId, resourceType } = options;
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);
  const [response, setResponse] = useState<{ key: string; result: ObjectExplorerRecordResult } | null>(null);
  const key = JSON.stringify([projectId, resourceId, resourceType, objectTypeId, objectId, attempt]);

  useEffect(() => {
    setResponse(null);
    if (!objectTypeId || !objectId) return;
    const controller = new AbortController();
    void loadObjectExplorerRecord(
      objectTypeId,
      objectId,
      projectId,
      controller.signal,
      { resourceId, resourceType }
    ).then((data) => {
      if (!controller.signal.aborted) {
        setResponse({ key, result: { record: data.record, error: null } });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setResponse({
          key,
          result: { record: null, error: error instanceof Error ? error.message : String(error) }
        });
      }
    });
    return () => controller.abort();
  }, [key, objectId, objectTypeId, projectId, resourceId, resourceType]);

  const current = response?.key === key ? response.result : null;
  return { ...(current ?? emptyRecordResult), loading: Boolean(objectTypeId && objectId && !current), retry };
}
