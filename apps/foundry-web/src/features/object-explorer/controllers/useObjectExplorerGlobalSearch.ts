import {
  parsePlatformObjectSearch,
  type PlatformObjectRecord
} from "#shared/objects";
import { useEffect, useRef, useState } from "react";
import type { PlatformSearchResponse } from "../../../shared/types";
import {
  searchObjectExplorerObjects,
  searchObjectExplorerPlatform
} from "../client/objectExplorerClient";

export type ObjectExplorerGlobalSearchState = {
  objectRecords: PlatformObjectRecord[];
  objectTotal: number;
  platformResults: PlatformSearchResponse["results"];
  loading: boolean;
  errors: string[];
  syntaxError: string | null;
};

const emptyState: ObjectExplorerGlobalSearchState = {
  objectRecords: [],
  objectTotal: 0,
  platformResults: [],
  loading: false,
  errors: [],
  syntaxError: null
};

export function useObjectExplorerGlobalSearch(options: {
  projectId?: string;
  query: string;
}): ObjectExplorerGlobalSearchState {
  const [state, setState] = useState(emptyState);
  const requestIdRef = useRef(0);

  useEffect(() => {
    const query = options.query.trim();
    if (!query) {
      setState(emptyState);
      return;
    }
    const parsed = parsePlatformObjectSearch(query);
    if (!parsed.ok) {
      requestIdRef.current += 1;
      setState({ ...emptyState, syntaxError: parsed.message });
      return;
    }
    const requestId = ++requestIdRef.current;
    setState((current) => ({ ...current, loading: true, errors: [], syntaxError: null }));
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query, limit: "60" });
      if (options.projectId) params.set("projectId", options.projectId);
      Promise.allSettled([
        searchObjectExplorerPlatform(params),
        searchObjectExplorerObjects(params)
      ]).then(([platformSearch, objectSearch]) => {
        if (requestId !== requestIdRef.current) return;
        const errors = [platformSearch, objectSearch]
          .filter((result): result is PromiseRejectedResult => result.status === "rejected")
          .map((result) => result.reason instanceof Error ? result.reason.message : String(result.reason));
        setState({
          objectRecords: objectSearch.status === "fulfilled" ? objectSearch.value.items : [],
          objectTotal: objectSearch.status === "fulfilled"
            ? objectSearch.value.total ?? objectSearch.value.items.length
            : 0,
          platformResults: platformSearch.status === "fulfilled" ? platformSearch.value.results ?? [] : [],
          loading: false,
          errors,
          syntaxError: null
        });
      });
    }, 180);

    return () => {
      window.clearTimeout(timeout);
      requestIdRef.current += 1;
    };
  }, [options.projectId, options.query]);

  return state;
}
