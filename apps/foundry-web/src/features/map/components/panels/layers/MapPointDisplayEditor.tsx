import { Button, Callout, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { propertyDisplayName } from "../../../../../shared/foundry-model";
import { mapFunctionRenderDomain } from "../../../model/layers/mapLayerStyle";
import {
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../model/functions/mapFunctionStyle";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapPointDisplay,
  MapPointIconName,
  MapPointMarkerShape
} from "../../../model/shared/mapTypes";
import {
  mapPropertyDomainKey,
  type MapPropertyDomainResolver,
  type MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";
import type {
  MapFunctionNumericDomainResolver
} from "../../../runtime/hooks/useMapFunctionStyleRuntime";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";
import { MapLoadingMethodEditor } from "./MapLoadingMethodEditor";
import { mapLoadingMethodCapability } from "../../../model/layers/mapLoadingMethod";
import { MapPointLabelEditor } from "./MapPointLabelEditor";
import type { MapRelatedLink } from "../../../model/data/mapData";
import {
  loadMapMediaItems,
  type MapMediaItemReference
} from "../../../runtime/services/mapMediaService";
import { mapTrackTimeSeriesDomain } from "../../../model/tracks/mapTrackStyle";

export type MapPointDisplayEditorProps = {
  currentZoom: number;
  display: MapPointDisplay;
  functionDomainResolver: MapFunctionNumericDomainResolver;
  functionStyleCandidates: MapFunctionStyleCandidate[];
  functionStyleErrors?: Readonly<Record<string, string>>;
  functionStyleValues?: MapFunctionValuesBySource;
  layer: MapLayerState;
  propertyDomains: MapPropertyDomains;
  propertyDomainResolver: MapPropertyDomainResolver;
  propertyDomainsLoading: boolean;
  projectId?: string;
  relatedLinks?: readonly MapRelatedLink[];
  onChange: (patch: Partial<MapPointDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
};

export function MapPointDisplayEditor({
  currentZoom,
  display,
  functionDomainResolver,
  functionStyleCandidates,
  functionStyleErrors,
  functionStyleValues,
  layer,
  propertyDomains,
  propertyDomainResolver,
  propertyDomainsLoading,
  projectId,
  relatedLinks = [],
  onChange,
  onRemove,
  removable
}: MapPointDisplayEditorProps) {
  const i18n = useI18n();
  const [domainError, setDomainError] = useState<string | null>(null);
  const [mediaItems, setMediaItems] = useState<MapMediaItemReference[]>([]);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const labelProperties = useMemo(
    () => layer.objectType.properties.filter((property) => (
      property.type === "string"
      || ontologyPropertyTypeIsNumeric(property.type)
      || property.type === "boolean"
      || property.type === "date"
      || property.type === "datetime"
      || property.type === "timestamp"
    )),
    [layer.objectType.properties]
  );
  const label = display.label ?? {
    visibility: "hidden" as const,
    presentation: "minimal" as const,
    rows: [{ type: "display-name" as const }],
    enableHeader: false,
    showMissingData: false,
    zoom: { min: 0, max: 24 }
  };
  const numericProperties = useMemo(
    () => layer.objectType.properties.filter((property) => ontologyPropertyTypeIsNumeric(property.type)),
    [layer.objectType.properties]
  );
  const numericTimeSeriesProperties = useMemo(
    () => (layer.objectType.timeSeriesProperties ?? []).map((definition) => ({
      definition,
      property: layer.objectType.properties.find(
        (candidate) => candidate.id === definition.propertyId
      )
    })),
    [layer.objectType.properties, layer.objectType.timeSeriesProperties]
  );
  const iconProperties = useMemo(
    () => layer.objectType.properties.filter((property) => (
      property.type === "string"
      || property.type === "enum"
      || property.type === "media_reference"
    )),
    [layer.objectType.properties]
  );
  const mediaSourceRids = useMemo(() => [
    ...new Set(layer.objectType.properties.flatMap((property) => (
      property.type === "media_reference" && property.mediaSourceRid
        ? [property.mediaSourceRid]
        : []
    )))
  ], [layer.objectType.properties]);
  useEffect(() => {
    if (!projectId || display.type !== "icon" || !mediaSourceRids.length) {
      setMediaItems([]);
      setMediaError(null);
      return;
    }
    const controller = new AbortController();
    setMediaError(null);
    void Promise.all(mediaSourceRids.map(
      (mediaSourceRid) => loadMapMediaItems(mediaSourceRid, projectId, controller.signal)
    )).then((items) => {
      if (!controller.signal.aborted) setMediaItems(items.flat());
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setMediaItems([]);
        setMediaError(error instanceof Error ? error.message : String(error));
      }
    });
    return () => controller.abort();
  }, [display.type, mediaSourceRids, projectId]);
  const compatibleFunctions = useMemo(
    () => functionStyleCandidates.filter(
      (candidate) => candidate.objectInput.objectTypeId === layer.objectType.id
    ),
    [functionStyleCandidates, layer.objectType.id]
  );
  const cluster = display.cluster ?? {
    enabled: false,
    radius: 50,
    maxZoom: 14,
    aggregation: "count" as const,
    colorByValue: false,
    radiusByValue: true
  };
  const radiusStyle = display.radiusStyle ?? { mode: "fixed" as const };
  const ontologyRadiusPropertyId = layer.objectType.spatial?.radiusPropertyId;
  const pointBindings = layer.objectType.spatial?.pointBindings ?? [];
  const trackBindings = layer.objectType.spatial?.trackBindings ?? [];
  const geometrySource = display.geometrySource
    ?? (pointBindings[0]
      ? { type: "geopoint" as const, bindingId: pointBindings[0].bindingId }
      : trackBindings[0]
        ? {
            type: "track" as const,
            bindingId: trackBindings[0].bindingId,
            interpolationMode: "linear" as const,
            maxTimeGapSeconds: 3600
          }
        : undefined);
  const iconSource = display.iconSource ?? { type: "object-default" as const };
  const usesMediaIcon = iconSource.type === "media"
    || (
      iconSource.type === "property"
      && layer.objectType.properties.find(
        (property) => property.id === iconSource.propertyId
      )?.type === "media_reference"
    );
  const rotation = display.rotation ?? { mode: "fixed" as const, degrees: 0 };
  const zoom = display.zoom ?? { min: 0, max: 24 };
  const radiusMode = radiusStyle.mode === "fixed"
    ? "fixed"
    : radiusStyle.mode === "ontology-meters" ? "ontology-meters" : radiusStyle.mapping;
  const rotationMode = rotation.mode === "value" ? rotation.mapping : rotation.mode;
  const functionStyleError = radiusStyle.mode === "value"
    && radiusStyle.valueSource.type === "function"
      ? functionStyleErrors?.[mapFunctionValueSourceKey(radiusStyle.valueSource)]
      : undefined;
  const rotationFunctionStyleError = rotation.mode === "value"
    && rotation.valueSource.type === "function"
      ? functionStyleErrors?.[mapFunctionValueSourceKey(rotation.valueSource)]
      : undefined;
  const propertyDomain = (propertyId: string) => (
    propertyDomains[mapPropertyDomainKey(layer.id, propertyId)]
  );
  const resolvePropertyDomain = async (propertyId: string) => {
    try {
      setDomainError(null);
      const domain = propertyDomain(propertyId)
        ?? await propertyDomainResolver(layer.id, propertyId);
      if (!domain) setDomainError("Map property did not return a numeric domain");
      return domain;
    } catch (error) {
      setDomainError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };
  const resolveCandidateDomain = async (candidate: MapFunctionStyleCandidate) => {
    try {
      setDomainError(null);
      const domain = await functionDomainResolver(candidate, layer.records);
      if (!domain) {
        setDomainError("Map Function did not return numeric values");
      }
      return domain;
    } catch (error) {
      setDomainError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };
  const setRadiusMode = async (mode: "fixed" | "ontology-meters" | "scaled" | "none") => {
    if (mode === "fixed") {
      onChange({ radiusStyle: { mode: "fixed" } });
      return;
    }
    if (mode === "ontology-meters") {
      if (ontologyRadiusPropertyId) {
        onChange({ radiusStyle: { mode: "ontology-meters", propertyId: ontologyRadiusPropertyId } });
      }
      return;
    }
    const propertyId = numericProperties[0]?.id;
    const candidate = propertyId ? undefined : compatibleFunctions[0];
    const timeSeriesPropertyId = propertyId || candidate
      ? undefined
      : numericTimeSeriesProperties[0]?.definition.propertyId;
    const valueSource = propertyId
      ? { type: "property" as const, propertyId }
      : candidate
        ? mapFunctionValueSource(candidate)
        : timeSeriesPropertyId
          ? { type: "time-series" as const, propertyId: timeSeriesPropertyId }
          : null;
    if (!valueSource) return;
    if (mode === "none") {
      onChange({ radiusStyle: { mode: "value", valueSource, mapping: "none" } });
      return;
    }
    const domain = valueSource.type === "property"
      ? await resolvePropertyDomain(valueSource.propertyId)
      : valueSource.type === "time-series"
        ? mapTrackTimeSeriesDomain(layer.records, valueSource.propertyId)
        : mapFunctionRenderDomain(valueSource, functionStyleValues)
          ?? (candidate ? await resolveCandidateDomain(candidate) : null);
    if (!domain) return;
    const [inputMin, inputMax] = domain;
    onChange({
      radiusStyle: {
        mode: "value",
        valueSource,
        mapping: "scaled",
        inputMin,
        inputMax,
        outputMin: 3,
        outputMax: 18
      }
    });
  };
  const setFunctionCandidate = async (candidate: MapFunctionStyleCandidate) => {
    if (radiusStyle.mode !== "value") return;
    const valueSource = mapFunctionValueSource(candidate);
    if (radiusStyle.mapping === "none") {
      onChange({ radiusStyle: { ...radiusStyle, valueSource } });
      return;
    }
    const domain = mapFunctionRenderDomain(valueSource, functionStyleValues)
      ?? await resolveCandidateDomain(candidate);
    if (!domain) return;
    const [inputMin, inputMax] = domain;
    onChange({
      radiusStyle: { ...radiusStyle, valueSource, inputMin, inputMax }
    });
  };
  const setRadiusTimeSeriesProperty = (propertyId: string) => {
    if (radiusStyle.mode !== "value") return;
    const valueSource = { type: "time-series" as const, propertyId };
    if (radiusStyle.mapping === "none") {
      onChange({ radiusStyle: { ...radiusStyle, valueSource } });
      return;
    }
    const domain = mapTrackTimeSeriesDomain(layer.records, propertyId);
    if (!domain) {
      setDomainError("Map time series did not return a numeric domain");
      return;
    }
    setDomainError(null);
    onChange({
      radiusStyle: {
        ...radiusStyle,
        valueSource,
        inputMin: domain[0],
        inputMax: domain[1]
      }
    });
  };
  const setRotationFunctionCandidate = async (candidate: MapFunctionStyleCandidate) => {
    if (rotation.mode !== "value") return;
    const valueSource = mapFunctionValueSource(candidate);
    if (rotation.mapping === "none") {
      onChange({ rotation: { ...rotation, valueSource } });
      return;
    }
    const domain = mapFunctionRenderDomain(valueSource, functionStyleValues)
      ?? await resolveCandidateDomain(candidate);
    if (!domain) return;
    onChange({
      rotation: {
        ...rotation,
        valueSource,
        inputMin: domain[0],
        inputMax: domain[1]
      }
    });
  };
  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon={display.type === "circle" ? "full-circle" : "map-marker"} />
        <span>
          <strong>
            {display.type === "circle"
              ? i18n.t("map.circleDisplay")
              : i18n.t("map.iconDisplay")}
          </strong>
          <small>{display.id}</small>
        </span>
        <Switch
          aria-label={i18n.t("map.toggleDisplay")}
          checked={display.visible}
          onChange={(event) => onChange({ visible: event.currentTarget.checked })}
        />
        <Button
          aria-label={i18n.t("map.removeDisplay")}
          disabled={!removable}
          icon="trash"
          minimal
          onClick={onRemove}
        />
      </header>

      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.geometrySource")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const [type, ...bindingParts] = event.currentTarget.value.split(":");
            const bindingId = bindingParts.join(":");
            if (!bindingId) return;
            if (type === "track") {
              onChange({
                geometrySource: {
                  type: "track",
                  bindingId,
                  interpolationMode: "linear",
                  maxTimeGapSeconds: 3600
                },
                ...(display.type === "icon" ? { rotation: { mode: "automatic" } } : {}),
                cluster: { ...cluster, enabled: false }
              });
              return;
            }
            onChange({
              geometrySource: { type: "geopoint", bindingId },
              ...(rotation.mode === "automatic"
                ? { rotation: { mode: "fixed", degrees: 0 } }
                : {})
            });
          }}
          value={geometrySource ? `${geometrySource.type}:${geometrySource.bindingId}` : ""}
        >
          {pointBindings.map((binding) => (
            <option key={`geopoint:${binding.bindingId}`} value={`geopoint:${binding.bindingId}`}>
              {i18n.t("map.geometrySource.geopoint")}: {binding.bindingId}
            </option>
          ))}
          {trackBindings.map((binding) => (
            <option key={`track:${binding.bindingId}`} value={`track:${binding.bindingId}`}>
              {i18n.t("map.geometrySource.track")}: {binding.bindingId}
            </option>
          ))}
        </HTMLSelect>
      </label>
      {geometrySource?.type === "track" ? (
        <>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.trackInterpolation")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onChange({
                geometrySource: {
                  ...geometrySource,
                  interpolationMode: event.currentTarget.value === "last-known"
                    ? "last-known"
                    : "linear"
                }
              })}
              value={geometrySource.interpolationMode}
            >
              <option value="linear">{i18n.t("map.trackInterpolation.linear")}</option>
              <option value="last-known">{i18n.t("map.trackInterpolation.lastKnown")}</option>
            </HTMLSelect>
          </label>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.trackMaxTimeGap")}</span>
            <input
              min="1"
              onChange={(event) => onChange({
                geometrySource: {
                  ...geometrySource,
                  maxTimeGapSeconds: Math.max(1, Number(event.currentTarget.value))
                }
              })}
              step="1"
              type="number"
              value={geometrySource.maxTimeGapSeconds}
            />
          </label>
        </>
      ) : null}

      {display.type === "icon" ? (
        <>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.iconSource")}</span>
            <HTMLSelect
              fill
              onChange={(event) => {
                const type = event.currentTarget.value;
                onChange({
                  iconSource: type === "fixed"
                    ? { type, icon: "map-marker" }
                    : type === "media" && mediaItems[0]
                      ? {
                          type,
                          mediaSourceRid: mediaItems[0].mediaSourceRid,
                          mediaId: mediaItems[0].mediaId,
                          fileName: mediaItems[0].fileName,
                          contentType: mediaItems[0].contentType
                        }
                    : type === "property" && iconProperties[0]
                      ? { type, propertyId: iconProperties[0].id }
                      : { type: "object-default" }
                });
              }}
              value={iconSource.type}
            >
              <option value="object-default">{i18n.t("map.iconSource.objectDefault")}</option>
              <option disabled={!mediaItems.length} value="media">
                {i18n.t("map.iconSource.media")}
              </option>
              <option value="fixed">{i18n.t("map.iconSource.fixed")}</option>
              <option disabled={!iconProperties.length} value="property">
                {i18n.t("map.iconSource.property")}
              </option>
            </HTMLSelect>
          </label>
          {iconSource.type === "fixed" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.fixedIcon")}</span>
              <HTMLSelect
                fill
                onChange={(event) => onChange({
                  iconSource: {
                    type: "fixed",
                    icon: event.currentTarget.value as MapPointIconName
                  }
                })}
                value={iconSource.icon}
              >
                {([
                  "map-marker",
                  "ship",
                  "arrow-up",
                  "circle",
                  "diamond",
                  "star"
                ] as MapPointIconName[]).map((icon) => (
                  <option key={icon} value={icon}>{i18n.t(`map.icon.${icon}`)}</option>
                ))}
              </HTMLSelect>
            </label>
          ) : null}
          {iconSource.type === "media" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.mediaImage")}</span>
              <HTMLSelect
                fill
                onChange={(event) => {
                  const item = mediaItems.find(
                    (candidate) => candidate.mediaId === event.currentTarget.value
                  );
                  if (!item) return;
                  onChange({
                    iconSource: {
                      type: "media",
                      mediaSourceRid: item.mediaSourceRid,
                      mediaId: item.mediaId,
                      fileName: item.fileName,
                      contentType: item.contentType
                    }
                  });
                }}
                value={iconSource.mediaId}
              >
                {mediaItems.map((item) => (
                  <option key={`${item.mediaSourceRid}:${item.mediaId}`} value={item.mediaId}>
                    {item.fileName}
                  </option>
                ))}
              </HTMLSelect>
            </label>
          ) : null}
          {iconSource.type === "property" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.iconProperty")}</span>
              <HTMLSelect
                fill
                onChange={(event) => onChange({
                  iconSource: { type: "property", propertyId: event.currentTarget.value }
                })}
                value={iconSource.propertyId}
              >
                {iconProperties.map((property) => (
                  <option key={property.id} value={property.id}>
                    {propertyDisplayName(property, i18n)}
                  </option>
                ))}
              </HTMLSelect>
            </label>
          ) : null}
          {mediaError ? <Callout intent="danger">{mediaError}</Callout> : null}
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.markerShape")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onChange({
                shape: event.currentTarget.value as MapPointMarkerShape
              })}
              value={display.shape ?? "circle"}
            >
              <option value="circle">{i18n.t("map.markerCircle")}</option>
              <option value="pin">{i18n.t("map.markerPin")}</option>
              <option value="none">{i18n.t("map.markerNone")}</option>
            </HTMLSelect>
          </label>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.rotationValueFrom")}</span>
            <HTMLSelect
              fill
              onChange={(event) => void (async () => {
                const mode = event.currentTarget.value as
                  | "automatic"
                  | "fixed"
                  | "scaled"
                  | "none";
                if (mode === "automatic") {
                  if (geometrySource?.type === "track") {
                    onChange({ rotation: { mode: "automatic" } });
                  }
                  return;
                }
                if (mode === "fixed") {
                  onChange({ rotation: { mode, degrees: 0 } });
                  return;
                }
                const property = numericProperties[0];
                const candidate = property ? undefined : compatibleFunctions[0];
                const valueSource = property
                  ? { type: "property" as const, propertyId: property.id }
                  : candidate
                    ? mapFunctionValueSource(candidate)
                    : null;
                if (!valueSource) return;
                if (mode === "none") {
                  onChange({ rotation: { mode: "value", valueSource, mapping: "none" } });
                  return;
                }
                const domain = valueSource.type === "property"
                  ? await resolvePropertyDomain(valueSource.propertyId)
                  : mapFunctionRenderDomain(valueSource, functionStyleValues)
                    ?? (candidate ? await resolveCandidateDomain(candidate) : null);
                if (!domain) return;
                onChange({
                  rotation: {
                    mode: "value",
                    valueSource,
                    mapping: "scaled",
                    inputMin: domain[0],
                    inputMax: domain[1],
                    outputMin: 0,
                    outputMax: 360
                  }
                });
              })()}
              value={rotationMode}
            >
              <option disabled={geometrySource?.type !== "track"} value="automatic">
                {i18n.t("map.rotationAutomatic")}
              </option>
              <option value="fixed">{i18n.t("map.fixedValue")}</option>
              <option
                disabled={!numericProperties.length && !compatibleFunctions.length}
                value="scaled"
              >
                {i18n.t("map.scaledProperty")}
              </option>
              <option
                disabled={!numericProperties.length && !compatibleFunctions.length}
                value="none"
              >
                {i18n.t("map.directProperty")}
              </option>
            </HTMLSelect>
          </label>
          {rotation.mode === "fixed" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.rotationDegrees")}</span>
              <input
                max="359"
                min="0"
                onChange={(event) => onChange({
                  rotation: { mode: "fixed", degrees: Number(event.currentTarget.value) }
                })}
                step="1"
                type="number"
                value={rotation.degrees}
              />
            </label>
          ) : null}
          {rotation.mode === "value" ? (
            <>
              <label className="map-application__layer-style-label">
                <span>{i18n.t("map.valueFrom")}</span>
                <HTMLSelect
                  fill
                  onChange={(event) => void (async () => {
                    if (event.currentTarget.value === "function") {
                      const candidate = compatibleFunctions[0];
                      if (candidate) await setRotationFunctionCandidate(candidate);
                      return;
                    }
                    const property = numericProperties[0];
                    if (!property) return;
                    const valueSource = {
                      type: "property" as const,
                      propertyId: property.id
                    };
                    if (rotation.mapping === "none") {
                      onChange({ rotation: { ...rotation, valueSource } });
                      return;
                    }
                    const domain = await resolvePropertyDomain(property.id);
                    if (!domain) return;
                    onChange({
                      rotation: {
                        ...rotation,
                        valueSource,
                        inputMin: domain[0],
                        inputMax: domain[1]
                      }
                    });
                  })()}
                  value={rotation.valueSource.type}
                >
                  <option disabled={!numericProperties.length} value="property">
                    {i18n.t("map.property")}
                  </option>
                  <option disabled={!compatibleFunctions.length} value="function">
                    {i18n.t("map.function")}
                  </option>
                </HTMLSelect>
              </label>
              {rotation.valueSource.type === "property" ? (
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.numericProperty")}</span>
                  <HTMLSelect
                    fill
                    onChange={(event) => onChange({
                      rotation: {
                        ...rotation,
                        valueSource: {
                          type: "property",
                          propertyId: event.currentTarget.value
                        }
                      }
                    })}
                    value={rotation.valueSource.propertyId}
                  >
                    {numericProperties.map((property) => (
                      <option key={property.id} value={property.id}>
                        {propertyDisplayName(property, i18n)}
                      </option>
                    ))}
                  </HTMLSelect>
                </label>
              ) : (
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.function")}</span>
                  <HTMLSelect
                    fill
                    onChange={(event) => {
                      const candidate = compatibleFunctions.find(
                        (item) => item.definition.id === event.currentTarget.value
                      );
                      if (candidate) void setRotationFunctionCandidate(candidate);
                    }}
                    value={rotation.valueSource.functionId}
                  >
                    {compatibleFunctions.map((candidate) => (
                      <option
                        key={`${candidate.definition.id}@${candidate.definition.version}`}
                        value={candidate.definition.id}
                      >
                        {candidate.definition.id} · {candidate.definition.version}
                      </option>
                    ))}
                  </HTMLSelect>
                </label>
              )}
              {rotationFunctionStyleError ? (
                <Callout intent="danger">{rotationFunctionStyleError}</Callout>
              ) : null}
              {rotation.mapping === "scaled" ? (
                <div className="map-application__continuous-color-inputs">
                  <NumericInput
                    label={i18n.t("map.inputMinimum")}
                    onChange={(inputMin) => onChange({
                      rotation: {
                        ...rotation,
                        inputMin: Math.min(inputMin, rotation.inputMax - Number.EPSILON)
                      }
                    })}
                    value={rotation.inputMin}
                  />
                  <NumericInput
                    label={i18n.t("map.inputMaximum")}
                    onChange={(inputMax) => onChange({
                      rotation: {
                        ...rotation,
                        inputMax: Math.max(inputMax, rotation.inputMin + Number.EPSILON)
                      }
                    })}
                    value={rotation.inputMax}
                  />
                  <NumericInput
                    label={i18n.t("map.outputMinimum")}
                    onChange={(outputMin) => onChange({
                      rotation: {
                        ...rotation,
                        outputMin: Math.min(outputMin, rotation.outputMax - Number.EPSILON)
                      }
                    })}
                    value={rotation.outputMin}
                  />
                  <NumericInput
                    label={i18n.t("map.outputMaximum")}
                    onChange={(outputMax) => onChange({
                      rotation: {
                        ...rotation,
                        outputMax: Math.max(outputMax, rotation.outputMin + Number.EPSILON)
                      }
                    })}
                    value={rotation.outputMax}
                  />
                </div>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}

      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.pointRadiusValueFrom")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const mode = event.currentTarget.value as "fixed" | "ontology-meters" | "scaled" | "none";
            void setRadiusMode(mode);
          }}
          value={radiusMode}
        >
          <option value="fixed">{i18n.t("map.fixedValue")}</option>
          <option disabled={!ontologyRadiusPropertyId || display.type !== "circle"} value="ontology-meters">
            {i18n.t("map.ontologyRadiusMeters")}
          </option>
          <option
            disabled={
              !numericProperties.length
              && !compatibleFunctions.length
              && !numericTimeSeriesProperties.length
            }
            value="scaled"
          >
            {i18n.t("map.scaledProperty")}
          </option>
          <option
            disabled={
              !numericProperties.length
              && !compatibleFunctions.length
              && !numericTimeSeriesProperties.length
            }
            value="none"
          >
            {i18n.t("map.directProperty")}
          </option>
        </HTMLSelect>
      </label>
      {radiusStyle.mode === "fixed" ? (
        <label className="map-application__layer-style-label">
          <span>{i18n.t("map.pointRadius")}</span>
          <input
            max="24"
            min="2"
            onChange={(event) => onChange({ radius: Number(event.currentTarget.value) })}
            step="1"
            type="range"
            value={display.radius}
          />
        </label>
      ) : radiusStyle.mode === "ontology-meters" ? (
        <Callout icon="map-marker">
          {i18n.t("map.ontologyRadiusMetersDescription", { property: radiusStyle.propertyId })}
        </Callout>
      ) : (
        <>
          {propertyDomainsLoading
          && radiusStyle.mapping === "scaled"
          && radiusStyle.valueSource.type === "property"
          && !propertyDomain(radiusStyle.valueSource.propertyId) ? (
            <Callout>{i18n.t("common.loading")}</Callout>
          ) : null}
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.valueFrom")}</span>
            <HTMLSelect
              fill
              onChange={(event) => void (async () => {
                const type = event.currentTarget.value;
                if (type === "function") {
                  const candidate = compatibleFunctions[0];
                  if (!candidate) return;
                  void setFunctionCandidate(candidate);
                  return;
                }
                if (type === "time-series") {
                  const propertyId = numericTimeSeriesProperties[0]?.definition.propertyId;
                  if (propertyId) setRadiusTimeSeriesProperty(propertyId);
                  return;
                }
                const propertyId = (
                  numericProperties
                )[0]?.id;
                if (!propertyId) return;
                const valueSource = { type: "property" as const, propertyId };
                if (radiusStyle.mapping === "none") {
                  onChange({ radiusStyle: { ...radiusStyle, valueSource } });
                  return;
                }
                const domain = await resolvePropertyDomain(propertyId);
                if (!domain) return;
                const [inputMin, inputMax] = domain;
                onChange({
                  radiusStyle: { ...radiusStyle, valueSource, inputMin, inputMax }
                });
              })()}
              value={radiusStyle.valueSource.type}
            >
              <option value="property">{i18n.t("map.property")}</option>
              <option disabled={!compatibleFunctions.length} value="function">
                {i18n.t("map.function")}
              </option>
              <option disabled={!numericTimeSeriesProperties.length} value="time-series">
                {i18n.t("map.timeSeriesValue")}
              </option>
            </HTMLSelect>
          </label>
          {radiusStyle.valueSource.type === "function" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.function")}</span>
              <HTMLSelect
                fill
                onChange={(event) => {
                  const candidate = compatibleFunctions.find(
                    (item) => item.definition.id === event.currentTarget.value
                  );
                  if (!candidate) return;
                  void setFunctionCandidate(candidate);
                }}
                value={radiusStyle.valueSource.functionId}
              >
                {compatibleFunctions.map((candidate) => (
                  <option
                    key={`${candidate.definition.id}@${candidate.definition.version}`}
                    value={candidate.definition.id}
                  >
                    {candidate.definition.id} · {candidate.definition.version}
                  </option>
                ))}
              </HTMLSelect>
            </label>
          ) : null}
          {functionStyleError ? (
            <Callout intent="danger">{functionStyleError}</Callout>
          ) : null}
          {domainError ? <Callout intent="danger">{domainError}</Callout> : null}
          {radiusStyle.valueSource.type === "property" ? (
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.numericProperty")}</span>
            <HTMLSelect
              fill
              onChange={(event) => void (async () => {
                const propertyId = event.currentTarget.value;
                const valueSource = { type: "property" as const, propertyId };
                if (radiusStyle.mapping === "none") {
                  onChange({ radiusStyle: { ...radiusStyle, valueSource } });
                  return;
                }
                const domain = await resolvePropertyDomain(propertyId);
                if (!domain) return;
                const [inputMin, inputMax] = domain;
                onChange({
                  radiusStyle: { ...radiusStyle, valueSource, inputMin, inputMax }
                });
              })()}
              value={radiusStyle.valueSource.propertyId}
            >
              {numericProperties.map((property) => (
                <option key={property.id} value={property.id}>
                  {propertyDisplayName(property, i18n)}
                </option>
              ))}
            </HTMLSelect>
          </label>
          ) : null}
          {radiusStyle.valueSource.type === "time-series" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.timeSeriesValue")}</span>
              <HTMLSelect
                fill
                onChange={(event) => setRadiusTimeSeriesProperty(event.currentTarget.value)}
                value={radiusStyle.valueSource.propertyId}
              >
                {numericTimeSeriesProperties.map(({ definition, property }) => (
                  <option key={definition.propertyId} value={definition.propertyId}>
                    {property ? propertyDisplayName(property, i18n) : definition.propertyId}
                  </option>
                ))}
              </HTMLSelect>
            </label>
          ) : null}
          {radiusStyle.mapping === "scaled" ? (
            <div className="map-application__continuous-color-inputs">
              <NumericInput
                label={i18n.t("map.inputMinimum")}
                onChange={(inputMin) => onChange({
                  radiusStyle: {
                    ...radiusStyle,
                    inputMin: Math.min(inputMin, radiusStyle.inputMax - Number.EPSILON)
                  }
                })}
                value={radiusStyle.inputMin}
              />
              <NumericInput
                label={i18n.t("map.inputMaximum")}
                onChange={(inputMax) => onChange({
                  radiusStyle: {
                    ...radiusStyle,
                    inputMax: Math.max(inputMax, radiusStyle.inputMin + Number.EPSILON)
                  }
                })}
                value={radiusStyle.inputMax}
              />
              <NumericInput
                label={i18n.t("map.outputMinimum")}
                min={0}
                onChange={(outputMin) => onChange({
                  radiusStyle: {
                    ...radiusStyle,
                    outputMin: Math.max(
                      0,
                      Math.min(outputMin, radiusStyle.outputMax - Number.EPSILON)
                    )
                  }
                })}
                value={radiusStyle.outputMin}
              />
              <NumericInput
                label={i18n.t("map.outputMaximum")}
                min={0}
                onChange={(outputMax) => onChange({
                  radiusStyle: {
                    ...radiusStyle,
                    outputMax: Math.max(
                      outputMax,
                      radiusStyle.outputMin + Number.EPSILON
                    )
                  }
                })}
                value={radiusStyle.outputMax}
              />
            </div>
          ) : (
            <small>{i18n.t("map.directPropertyDescription")}</small>
          )}
        </>
      )}
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(nextZoom) => onChange({ zoom: nextZoom })}
        value={zoom}
      />
      {geometrySource?.type === "geopoint" && !usesMediaIcon ? (
        <MapLoadingMethodEditor
          capability={mapLoadingMethodCapability(layer, display.loadingMethod ?? "auto", display)}
          tileCapability={mapLoadingMethodCapability(layer, "tile", display)}
          onChange={(loadingMethod) => onChange({ loadingMethod })}
          value={display.loadingMethod ?? "auto"}
        />
      ) : null}

      {display.type === "circle" && geometrySource?.type !== "track" ? (
        <>
          <Switch
            checked={cluster.enabled}
            label={i18n.t("map.clusterNearbyPoints")}
            onChange={(event) => onChange({
              cluster: { ...cluster, enabled: event.currentTarget.checked }
            })}
          />
          {cluster.enabled ? (
            <>
              <label className="map-application__layer-style-label">
                <span>{i18n.t("map.clusterAggregation")}</span>
                <HTMLSelect
                  fill
                  onChange={(event) => {
                    const aggregation = event.currentTarget.value as typeof cluster.aggregation;
                    onChange({
                      cluster: {
                        ...cluster,
                        aggregation,
                        ...(aggregation === "count"
                          ? { propertyId: undefined }
                          : { propertyId: cluster.propertyId ?? numericProperties[0]?.id })
                      }
                    });
                  }}
                  value={cluster.aggregation}
                >
                  <option value="count">{i18n.t("map.clusterAggregationCount")}</option>
                  <option disabled={!numericProperties.length} value="sum">
                    {i18n.t("map.clusterAggregationSum")}
                  </option>
                  <option disabled={!numericProperties.length} value="average">
                    {i18n.t("map.clusterAggregationAverage")}
                  </option>
                </HTMLSelect>
              </label>
              {cluster.aggregation !== "count" ? (
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.clusterAggregationProperty")}</span>
                  <HTMLSelect
                    fill
                    onChange={(event) => onChange({
                      cluster: { ...cluster, propertyId: event.currentTarget.value }
                    })}
                    value={cluster.propertyId ?? numericProperties[0]?.id ?? ""}
                  >
                    {numericProperties.map((property) => (
                      <option key={property.id} value={property.id}>
                        {propertyDisplayName(property, i18n)}
                      </option>
                    ))}
                  </HTMLSelect>
                </label>
              ) : null}
              <Switch
                checked={cluster.radiusByValue}
                label={i18n.t("map.clusterRadiusByValue")}
                onChange={(event) => onChange({
                  cluster: { ...cluster, radiusByValue: event.currentTarget.checked }
                })}
              />
              <Switch
                checked={cluster.colorByValue}
                label={i18n.t("map.clusterColorByValue")}
                onChange={(event) => onChange({
                  cluster: { ...cluster, colorByValue: event.currentTarget.checked }
                })}
              />
              <label className="map-application__layer-style-label">
                <span>{i18n.t("map.clusterRadius")}</span>
                <input
                  max="100"
                  min="10"
                  onChange={(event) => onChange({
                    cluster: { ...cluster, radius: Number(event.currentTarget.value) }
                  })}
                  step="5"
                  type="range"
                  value={cluster.radius}
                />
              </label>
              <label className="map-application__layer-style-label">
                <span>{i18n.t("map.clusterMaxZoom")}</span>
                <input
                  max="22"
                  min="0"
                  onChange={(event) => onChange({
                    cluster: { ...cluster, maxZoom: Number(event.currentTarget.value) }
                  })}
                  step="1"
                  type="range"
                  value={cluster.maxZoom}
                />
              </label>
            </>
          ) : null}
        </>
      ) : null}

      <MapPointLabelEditor
        currentZoom={currentZoom}
        label={label}
        onChange={(nextLabel) => onChange({ label: nextLabel })}
        properties={labelProperties}
        timeSeriesProperties={layer.objectType.timeSeriesProperties ?? []}
        functionStyleCandidates={compatibleFunctions}
        functionStyleErrors={functionStyleErrors}
        relatedLinks={relatedLinks}
      />
    </section>
  );
}

function NumericInput({
  label,
  min,
  onChange,
  value
}: {
  label: string;
  min?: number;
  onChange: (value: number) => void;
  value: number;
}) {
  return (
    <label className="map-application__layer-style-label">
      <span>{label}</span>
      <input
        {...(min === undefined ? {} : { min })}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step="any"
        type="number"
        value={value}
      />
    </label>
  );
}
