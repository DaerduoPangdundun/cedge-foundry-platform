import { Button, Callout, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import type { PlatformMapLocation } from "#shared/map-geocoding";
import { useState, type FormEvent, type MouseEvent } from "react";
import { useI18n } from "../../../../../i18n/context";
import { objectTypeDisplayName } from "../../../../../shared/foundry-model";
import type { MapFindResult } from "../../../model/data/mapData";
import {
  parseMapCoordinateQuery,
  type MapCoordinateMatch
} from "../../../model/navigation/mapNavigation";
import { useMapGeocodingRuntime } from "../../../runtime/hooks/useMapGeocodingRuntime";

export type MapFindPanelProps = {
  coordinateMatch: MapCoordinateMatch | null;
  error: string | null;
  loading: boolean;
  query: string;
  results: MapFindResult[];
  onCoordinateAnnotate: (match: MapCoordinateMatch) => void;
  onCoordinateFocus: (match: MapCoordinateMatch) => void;
  onObjectFocus: (result: MapFindResult, additive: boolean) => void;
  onQueryChange: (query: string) => void;
};

export function MapFindPanel(props: MapFindPanelProps) {
  const i18n = useI18n();
  const [mode, setMode] = useState<"objects" | "locations">("objects");
  const [locationQuery, setLocationQuery] = useState("");
  const locationCoordinateMatch = parseMapCoordinateQuery(locationQuery);
  const geocoding = useMapGeocodingRuntime(
    mode === "locations",
    locationQuery,
    locationCoordinateMatch
  );
  const coordinateLocation = mode === "locations" ? geocoding.reverseResult : null;
  const modeCoordinateMatch = mode === "locations"
    ? locationCoordinateMatch
    : props.coordinateMatch;
  const coordinateMatch = modeCoordinateMatch && coordinateLocation
    ? { ...modeCoordinateMatch, label: coordinateLocation.address }
    : modeCoordinateMatch;
  const activeQuery = mode === "locations" ? locationQuery : props.query;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (coordinateMatch) {
      props.onCoordinateFocus(coordinateMatch);
      return;
    }
    const firstLocation = geocoding.results[0];
    if (mode === "locations" && firstLocation) {
      props.onCoordinateFocus(mapLocationCoordinateMatch(firstLocation));
      return;
    }
    const firstResult = props.results[0];
    if (mode === "objects" && firstResult) props.onObjectFocus(firstResult, false);
  };

  return (
    <div className="map-application__find-panel">
      <div className="map-application__find-modes" role="tablist">
        <button
          aria-selected={mode === "locations"}
          className={mode === "locations" ? "is-active" : ""}
          onClick={() => setMode("locations")}
          role="tab"
          type="button"
        >
          <Icon icon="map-marker" />
          {i18n.t("map.locations")}
        </button>
        <button
          aria-selected={mode === "objects"}
          className={mode === "objects" ? "is-active" : ""}
          onClick={() => setMode("objects")}
          role="tab"
          type="button"
        >
          <Icon icon="locate" />
          {i18n.t("map.objectsOnMap")}
        </button>
      </div>
      <form onSubmit={handleSubmit}>
        <InputGroup
          leftIcon="search"
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (mode === "locations") setLocationQuery(value);
            else props.onQueryChange(value);
          }}
          placeholder={mode === "objects"
            ? i18n.t("map.findObjectsPlaceholder")
            : i18n.t("map.findLocationsPlaceholder")}
          rightElement={activeQuery ? (
            <Button
              aria-label={i18n.t("common.clearSearch")}
              icon="cross"
              minimal
              onClick={() => {
                if (mode === "locations") setLocationQuery("");
                else props.onQueryChange("");
              }}
              small
            />
          ) : undefined}
          value={activeQuery}
        />
      </form>
      <div className="map-application__find-results">
        {mode === "objects" && props.loading ? (
          <div className="map-application__find-empty">
            <Spinner size={18} />
            {i18n.t("map.loadingObjects")}
          </div>
        ) : null}
        {mode === "objects" && props.error ? (
          <Callout compact icon="warning-sign" intent="danger">
            {i18n.t("map.findFailed")}
          </Callout>
        ) : null}
        {coordinateMatch ? (
          <div className="map-application__coordinate-result">
            <button
              onClick={() => props.onCoordinateFocus(coordinateMatch)}
              type="button"
            >
              <Icon icon="map-marker" />
              <span>
                <strong>{coordinateLocation?.name ?? i18n.t("map.goToCoordinates")}</strong>
                <small>{coordinateMatch.label}</small>
              </span>
            </button>
            <Button
              aria-label={i18n.t("map.showCoordinates")}
              icon="edit"
              minimal
              onClick={() => props.onCoordinateAnnotate(coordinateMatch)}
              small
            />
          </div>
        ) : null}
        {mode === "locations" ? (
          geocoding.status === null ? (
            <div className="map-application__find-empty">
              <Spinner size={18} />
              {i18n.t("map.locationSearchLoading")}
            </div>
          ) : !geocoding.status.configured ? (
            <Callout icon="offline" title={i18n.t("map.locations")}>
              {i18n.t("map.locationSearchUnavailable")}
            </Callout>
          ) : geocoding.error ? (
            <Callout icon="warning-sign" intent="danger" title={i18n.t("map.locations")}>
              {i18n.t("map.locationSearchFailed")}
            </Callout>
          ) : geocoding.loading ? (
            <div className="map-application__find-empty">
              <Spinner size={18} />
              {i18n.t("map.locationSearchLoading")}
            </div>
          ) : locationQuery.trim() && !locationCoordinateMatch && !geocoding.results.length ? (
            <div className="map-application__find-empty">
              {i18n.t("map.noLocationResults")}
            </div>
          ) : (
            geocoding.results.map((result) => {
              const match = mapLocationCoordinateMatch(result);
              return (
                <div className="map-application__coordinate-result" key={result.id}>
                  <button onClick={() => props.onCoordinateFocus(match)} type="button">
                    <Icon icon="map-marker" />
                    <span>
                      <strong>{result.name}</strong>
                      <small>{result.address}</small>
                    </span>
                  </button>
                  <Button
                    aria-label={i18n.t("map.showCoordinates")}
                    icon="edit"
                    minimal
                    onClick={() => props.onCoordinateAnnotate(match)}
                    small
                  />
                </div>
              );
            })
          )
        ) : (
          <>
            {props.query.trim() && !props.coordinateMatch && !props.results.length ? (
              <div className="map-application__find-empty">{i18n.t("map.noObjectsOnMap")}</div>
            ) : null}
            {props.results.map((result) => (
              <button
                key={result.point.id}
                onClick={(event: MouseEvent<HTMLButtonElement>) => (
                  props.onObjectFocus(
                    result,
                    event.ctrlKey || event.metaKey
                  )
                )}
                type="button"
              >
                <Icon icon="map-marker" />
                <span>
                  <strong>{result.point.displayName}</strong>
                  <small>{objectTypeDisplayName(result.objectType, i18n)}</small>
                </span>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function mapLocationCoordinateMatch(location: PlatformMapLocation): MapCoordinateMatch {
  return {
    coordinate: [location.longitude, location.latitude],
    label: location.address
  };
}
