import type {
  PlatformMapGeocodingStatus,
  PlatformMapLocation
} from "#shared/map-geocoding";
import { useEffect, useMemo, useState } from "react";
import type { MapCoordinateMatch } from "../../model/navigation/mapNavigation";
import {
  loadMapGeocodingStatus,
  reverseMapLocation,
  searchMapLocations
} from "../services/mapPlatformService";

export type MapGeocodingRuntimeState = {
  status: PlatformMapGeocodingStatus | null;
  results: PlatformMapLocation[];
  reverseResult: PlatformMapLocation | null;
  loading: boolean;
  error: string | null;
};

export type MapGeocodingOperation =
  | { kind: "idle" }
  | { kind: "search"; query: string }
  | { kind: "reverse"; coordinate: readonly [number, number] };

export function useMapGeocodingRuntime(
  active: boolean,
  query: string,
  coordinateMatch: MapCoordinateMatch | null
): MapGeocodingRuntimeState {
  const [status, setStatus] = useState<PlatformMapGeocodingStatus | null>(null);
  const [state, setState] = useState<Omit<MapGeocodingRuntimeState, "status">>({
    results: [],
    reverseResult: null,
    loading: false,
    error: null
  });
  const operation = useMemo(
    () => mapGeocodingOperation(active, query, coordinateMatch),
    [active, coordinateMatch, query]
  );
  const operationKey = JSON.stringify(operation);

  useEffect(() => {
    if (!active || status) return;
    const controller = new AbortController();
    void loadMapGeocodingStatus(controller.signal)
      .then(setStatus)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStatus({ configured: false });
        setState((current) => ({
          ...current,
          error: error instanceof Error ? error.message : String(error)
        }));
      });
    return () => controller.abort();
  }, [active, status]);

  useEffect(() => {
    if (!active || !status?.configured || operation.kind === "idle") {
      setState({
        results: [],
        reverseResult: null,
        loading: false,
        error: null
      });
      return;
    }
    const controller = new AbortController();
    let activeRequest = true;
    const timeout = window.setTimeout(() => {
      setState((current) => ({ ...current, loading: true, error: null }));
      const request = operation.kind === "reverse"
        ? reverseMapLocation(operation.coordinate, controller.signal)
            .then((response) => ({
              results: [],
              reverseResult: response.result
            }))
        : searchMapLocations(operation.query, undefined, controller.signal)
            .then((response) => ({
              results: response.results,
              reverseResult: null
            }));
      void request.then((result) => {
        if (!activeRequest) return;
        setState({ ...result, loading: false, error: null });
      }).catch((error: unknown) => {
        if (!activeRequest || controller.signal.aborted) return;
        setState({
          results: [],
          reverseResult: null,
          loading: false,
          error: error instanceof Error ? error.message : String(error)
        });
      });
    }, operation.kind === "reverse" ? 150 : 300);
    return () => {
      activeRequest = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [active, operationKey, status?.configured]);

  return { status, ...state };
}

export function mapGeocodingOperation(
  active: boolean,
  query: string,
  coordinateMatch: MapCoordinateMatch | null
): MapGeocodingOperation {
  if (!active) return { kind: "idle" };
  if (coordinateMatch) {
    return {
      kind: "reverse",
      coordinate: coordinateMatch.coordinate
    };
  }
  const normalizedQuery = query.replace(/\s+/gu, " ").trim();
  return normalizedQuery
    ? { kind: "search", query: normalizedQuery }
    : { kind: "idle" };
}
