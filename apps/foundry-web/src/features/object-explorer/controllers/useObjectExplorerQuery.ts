import type {
  PlatformObjectFilterExpression,
  PlatformObjectRecord,
} from "#shared/objects";
import { useEffect, useRef, useState } from "react";
import {
  loadObjectExplorerRecord,
  queryObjectExplorerObjects
} from "../client/objectExplorerClient";

export type ObjectExplorerQueryState = {
  records: PlatformObjectRecord[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
};

const emptyState: ObjectExplorerQueryState = {
  records: [],
  total: 0,
  hasMore: false,
  loading: false,
  error: null
};

export type ObjectExplorerRecordState = {
  record: PlatformObjectRecord | null;
  loading: boolean;
  error: string | null;
};

const emptyRecordState: ObjectExplorerRecordState = {
  record: null,
  loading: false,
  error: null
};

export function useObjectExplorerQuery(options: {
  objectTypeId: string | null;
  projectId?: string;
  query: string;
  filterExpression?: PlatformObjectFilterExpression;
  limit?: number;
  timeSeriesBuckets?: number;
}): ObjectExplorerQueryState {
  const [state, setState] = useState<ObjectExplorerQueryState>(emptyState);
  const requestIdRef = useRef(0);
  const filterExpressionKey = JSON.stringify(options.filterExpression);

  useEffect(() => {
    if (!options.objectTypeId) {
      setState(emptyState);
      return;
    }
    const requestId = ++requestIdRef.current;
    const timeout = window.setTimeout(() => {
      setState((current) => ({ ...current, loading: true, error: null }));
      queryObjectExplorerObjects(
        {
          objectTypeId: options.objectTypeId,
          limit: options.limit ?? 100,
          ...(options.projectId ? { projectId: options.projectId } : {}),
          ...(options.timeSeriesBuckets === undefined
            ? {}
            : { timeSeriesBuckets: options.timeSeriesBuckets }),
          ...(options.query.trim() ? { query: options.query.trim() } : {}),
          ...(options.filterExpression ? { filterExpression: options.filterExpression } : {})
        },
        options.projectId
      )
        .then((response) => {
          if (requestId !== requestIdRef.current) return;
          if (
            options.timeSeriesBuckets !== undefined
            && response.timeSeriesProjection?.buckets !== options.timeSeriesBuckets
          ) {
            throw new Error("Object time-series projection contract is unavailable");
          }
          setState({
            records: response.items,
            total: response.total ?? response.items.length,
            hasMore: response.page.nextCursor !== null,
            loading: false,
            error: null
          });
        })
        .catch((error: unknown) => {
          if (requestId !== requestIdRef.current) return;
          setState({
            records: [],
            total: 0,
            hasMore: false,
            loading: false,
            error: error instanceof Error ? error.message : String(error)
          });
        });
    }, options.query.trim() ? 180 : 0);

    return () => {
      window.clearTimeout(timeout);
      requestIdRef.current += 1;
    };
  }, [
    filterExpressionKey,
    options.filterExpression,
    options.objectTypeId,
    options.limit,
    options.projectId,
    options.query,
    options.timeSeriesBuckets
  ]);

  return state;
}

export function useObjectExplorerRecord(options: {
  objectTypeId?: string;
  objectId?: string;
  projectId?: string;
}): ObjectExplorerRecordState {
  const [state, setState] = useState<ObjectExplorerRecordState>(emptyRecordState);

  useEffect(() => {
    if (!options.objectTypeId || !options.objectId) {
      setState(emptyRecordState);
      return;
    }
    const controller = new AbortController();
    setState({ record: null, loading: true, error: null });
    void loadObjectExplorerRecord(
      options.objectTypeId,
      options.objectId,
      options.projectId,
      controller.signal
    ).then((response) => {
      if (!controller.signal.aborted) {
        setState({ record: response.record, loading: false, error: null });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setState({
          record: null,
          loading: false,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    });
    return () => controller.abort();
  }, [options.objectId, options.objectTypeId, options.projectId]);

  return state;
}
