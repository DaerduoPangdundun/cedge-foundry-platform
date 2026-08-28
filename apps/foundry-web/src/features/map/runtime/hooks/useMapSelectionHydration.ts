import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ApiError } from "../../../../shared/api";
import type { MapSelection } from "../../model/shared/mapTypes";
import {
  loadMapObjectRecord,
  type MapProjectScope
} from "../services/mapObjectRecordService";
import { settleMapRuntimeQueries } from "../services/mapRuntimeQueryScheduler";

export function useMapSelectionHydration(options: {
  scope: MapProjectScope;
  selections: MapSelection[];
  setSelections: Dispatch<SetStateAction<MapSelection[]>>;
}): { error: string | null; loading: boolean } {
  const missingKey = options.selections
    .filter((selection) => !selection.record)
    .map(selectionKey)
    .sort()
    .join("\0");
  const retryStateRef = useRef({ key: "", attempts: 0 });
  const [retryRevision, setRetryRevision] = useState(0);
  const [state, setState] = useState<{ error: string | null; loading: boolean }>({
    error: null,
    loading: false
  });

  useEffect(() => {
    if (!missingKey) {
      retryStateRef.current = { key: "", attempts: 0 };
      setState({ error: null, loading: false });
      return;
    }
    if (retryStateRef.current.key !== missingKey) {
      retryStateRef.current = { key: missingKey, attempts: 0 };
    }
    const controller = new AbortController();
    let retryTimer: number | undefined;
    const missing = options.selections.filter((selection) => !selection.record);
    setState((current) => ({ ...current, error: null, loading: true }));
    void settleMapRuntimeQueries(missing, async (selection) => {
      try {
        const { record } = await loadMapObjectRecord(
          selection.objectTypeId,
          selection.objectId,
          options.scope,
          controller.signal
        );
        return { record, selection };
      } catch (error) {
        throw { error, selection } satisfies SelectionHydrationFailure;
      }
    }).then((results) => {
      if (controller.signal.aborted) return;
      const hydrated = results.flatMap((result) => (
        result.status === "fulfilled" ? [result.value] : []
      ));
      if (hydrated.length) {
        const records = new Map(hydrated.map(({ record, selection }) => [
          selectionKey(selection),
          record
        ]));
        options.setSelections((current) => current.map((candidate) => {
          const record = records.get(selectionKey(candidate));
          return record
            ? {
                ...candidate,
                displayName: record.displayName ?? candidate.displayName,
                record
              }
            : candidate;
        }));
      }
      const failures = results.flatMap((result) => (
        result.status === "rejected" ? [hydrationFailure(result.reason)] : []
      ));
      const staleSelectionKeys = new Set(failures.flatMap((failure) => (
        failure.error instanceof ApiError && failure.error.status === 404
          ? [selectionKey(failure.selection)]
          : []
      )));
      if (staleSelectionKeys.size) {
        options.setSelections((current) => current.filter(
          (candidate) => !staleSelectionKeys.has(selectionKey(candidate))
        ));
      }
      const retryableFailures = failures.filter(
        (failure) => !staleSelectionKeys.has(selectionKey(failure.selection))
      );
      if (!retryableFailures.length) {
        setState({ error: null, loading: false });
        return;
      }
      retryStateRef.current.attempts += 1;
      if (retryStateRef.current.attempts <= 2) {
        retryTimer = window.setTimeout(
          () => setRetryRevision((current) => current + 1),
          400 * 2 ** (retryStateRef.current.attempts - 1)
        );
        return;
      }
      setState({
        error: retryableFailures.map((failure) => errorMessage(failure.error)).filter(
          (message, index, messages) => messages.indexOf(message) === index
        ).join("; "),
        loading: false
      });
    });
    return () => {
      controller.abort();
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [missingKey, options.scope.projectId, options.setSelections, retryRevision]);

  return state;
}

type SelectionHydrationFailure = {
  error: unknown;
  selection: MapSelection;
};

function hydrationFailure(value: unknown): SelectionHydrationFailure {
  if (
    value
    && typeof value === "object"
    && "selection" in value
    && "error" in value
  ) {
    return value as SelectionHydrationFailure;
  }
  throw value;
}

function selectionKey(selection: Pick<MapSelection, "objectTypeId" | "objectId" | "bindingId">): string {
  return `${selection.objectTypeId}\0${selection.objectId}\0${selection.bindingId}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
