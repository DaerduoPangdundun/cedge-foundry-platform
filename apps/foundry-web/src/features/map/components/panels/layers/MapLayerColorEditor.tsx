import { Callout, HTMLSelect, Icon } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import { useMemo, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { propertyDisplayName } from "../../../../../shared/foundry-model";
import { localizedLogicText } from "../../../../../shared/ontology-function-model";
import {
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../model/functions/mapFunctionStyle";
import {
  defaultMapCategoryPalette,
  mapCategoricalColor,
  mapContinuousColorRenderDomain,
  mapFunctionRenderDomain,
  resolvedMapLayerStyle
} from "../../../model/layers/mapLayerStyle";
import { resolvedMapLayerLegendStyle } from "../../../model/layers/mapLegend";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapPointColorStyle
} from "../../../model/shared/mapTypes";
import {
  mapPropertyDomainKey,
  type MapPropertyDomainResolver,
  type MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";
import type {
  MapFunctionNumericDomainResolver
} from "../../../runtime/hooks/useMapFunctionStyleRuntime";
import { mapTrackTimeSeriesDomain } from "../../../model/tracks/mapTrackStyle";

export type MapLayerColorEditorProps = {
  categoricalCounts?: Readonly<Record<string, number>>;
  layer: MapLayerState;
  expanded: boolean;
  functionDomainResolver: MapFunctionNumericDomainResolver;
  functionStyleCandidates: MapFunctionStyleCandidate[];
  functionStyleErrors?: Readonly<Record<string, string>>;
  functionStyleValues?: MapFunctionValuesBySource;
  propertyDomains: MapPropertyDomains;
  propertyDomainResolver: MapPropertyDomainResolver;
  propertyDomainsLoading: boolean;
  onColorChange: (layerId: string, color: string) => void;
  onExpandedChange: () => void;
  onStyleChange: (layerId: string, style: Partial<MapLayerState["style"]>) => void;
};

const categoricalTypes = new Set([
  "string",
  "boolean",
  "enum"
]);

export function MapLayerColorEditor({
  categoricalCounts,
  layer,
  expanded,
  functionDomainResolver,
  functionStyleCandidates,
  functionStyleErrors,
  functionStyleValues,
  propertyDomains,
  propertyDomainResolver,
  propertyDomainsLoading,
  onColorChange,
  onExpandedChange,
  onStyleChange
}: MapLayerColorEditorProps) {
  const i18n = useI18n();
  const [domainError, setDomainError] = useState<string | null>(null);
  const colorStyle = resolvedMapLayerStyle(layer.style).color;
  const legendStyle = resolvedMapLayerLegendStyle(layer.style.legend);
  const colorIncludedInLegend = !legendStyle.hiddenEntryIds.includes("color");
  const categoricalProperties = useMemo(
    () => layer.objectType.properties.filter((property) => (
      categoricalTypes.has(property.type) || ontologyPropertyTypeIsNumeric(property.type)
    )),
    [layer.objectType.properties]
  );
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
  const compatibleFunctions = useMemo(
    () => functionStyleCandidates.filter(
      (candidate) => candidate.objectInput.objectTypeId === layer.objectType.id
    ),
    [functionStyleCandidates, layer.objectType.id]
  );
  const categoricalValues = useMemo(() => {
    if (colorStyle.mode !== "categorical") return [];
    const values = colorStyle.valueSource.type === "property"
      ? Object.keys(categoricalCounts ?? {})
      : Object.values(
          functionStyleValues?.[mapFunctionValueSourceKey(colorStyle.valueSource)] ?? {}
        ).map(String);
    return [...new Set([
      ...values,
      ...Object.keys(colorStyle.manualColors ?? {})
    ])].sort((left, right) => left.localeCompare(right));
  }, [categoricalCounts, colorStyle, functionStyleValues]);
  const functionStyleError = colorStyle.mode !== "fixed"
    && colorStyle.valueSource.type === "function"
      ? functionStyleErrors?.[mapFunctionValueSourceKey(colorStyle.valueSource)]
      : undefined;

  const setColorStyle = (next: MapPointColorStyle) => {
    if (next.mode === colorStyle.mode) {
      onStyleChange(layer.id, { color: next });
      return;
    }
    const hiddenEntryIds = new Set(legendStyle.hiddenEntryIds);
    if (next.mode === "fixed") hiddenEntryIds.add("color");
    else hiddenEntryIds.delete("color");
    onStyleChange(layer.id, {
      color: next,
      legend: { ...legendStyle, hiddenEntryIds: [...hiddenEntryIds] }
    });
  };
  const setColorIncludedInLegend = (included: boolean) => {
    const hiddenEntryIds = new Set(legendStyle.hiddenEntryIds);
    if (included) hiddenEntryIds.delete("color");
    else hiddenEntryIds.add("color");
    onStyleChange(layer.id, {
      legend: { ...legendStyle, hiddenEntryIds: [...hiddenEntryIds] }
    });
  };
  const propertyDomain = (propertyId: string) => (
    propertyDomains[mapPropertyDomainKey(layer.id, propertyId)]
  );
  const continuousRenderDomain = colorStyle.mode === "continuous"
    ? mapContinuousColorRenderDomain(
        layer.records,
        layer.style,
        functionStyleValues,
        new Set((layer.objectType.timeSeriesProperties ?? []).map(({ propertyId }) => propertyId)),
        colorStyle.valueSource.type === "property"
          ? propertyDomain(colorStyle.valueSource.propertyId)
          : undefined
      )
    : null;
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

  const setTimeSeriesProperty = (propertyId: string) => {
    if (colorStyle.mode !== "continuous") return;
    const domain = mapTrackTimeSeriesDomain(layer.records, propertyId);
    if (!domain) {
      setDomainError("Map time series did not return a numeric domain");
      return;
    }
    setDomainError(null);
    const [min, max] = domain;
    setColorStyle({
      ...colorStyle,
      valueSource: { type: "time-series", propertyId },
      min,
      max
    });
  };

  const setMode = async (mode: MapPointColorStyle["mode"]) => {
    if (mode === "fixed") {
      setColorStyle({ mode: "fixed" });
      return;
    }
    const properties = mode === "continuous"
      ? numericProperties
      : categoricalProperties;
    const property = properties[0];
    if (!property) {
      const candidate = compatibleFunctions[0];
      if (candidate) {
        const valueSource = mapFunctionValueSource(candidate);
        if (mode === "categorical") {
          setColorStyle({ mode, valueSource, mapping: "automatic" });
          return;
        }
        const domain = mapFunctionRenderDomain(
          valueSource,
          functionStyleValues
        ) ?? await resolveCandidateDomain(candidate);
        if (!domain) return;
        const [min, max] = domain;
        setColorStyle({
          mode,
          valueSource,
          domainMode: "automatic",
          min,
          max,
          startColor: layer.color,
          endColor: "#f29d49"
        });
        return;
      }
      const timeSeries = mode === "continuous" ? numericTimeSeriesProperties[0] : undefined;
      if (!timeSeries) return;
      const domain = mapTrackTimeSeriesDomain(layer.records, timeSeries.definition.propertyId);
      if (!domain) return;
      setColorStyle({
        mode: "continuous",
        valueSource: { type: "time-series", propertyId: timeSeries.definition.propertyId },
        domainMode: "automatic",
        min: domain[0],
        max: domain[1],
        startColor: layer.color,
        endColor: "#f29d49"
      });
      return;
    }
    const valueSource = { type: "property" as const, propertyId: property.id };
    if (mode === "categorical") {
      setColorStyle({ mode, valueSource, mapping: "automatic" });
      return;
    }
    const domain = await resolvePropertyDomain(property.id);
    if (!domain) return;
    const [min, max] = domain;
    setColorStyle({
      mode,
      valueSource,
      domainMode: "automatic",
      min,
      max,
      startColor: layer.color,
      endColor: "#f29d49"
    });
  };

  const setFunctionCandidate = async (candidate: MapFunctionStyleCandidate) => {
    if (colorStyle.mode === "fixed") return;
    const valueSource = mapFunctionValueSource(candidate);
    if (colorStyle.mode === "categorical") {
      setColorStyle({ ...colorStyle, valueSource, manualColors: undefined });
      return;
    }
    const domain = mapFunctionRenderDomain(
      valueSource,
      functionStyleValues
    ) ?? await resolveCandidateDomain(candidate);
    if (!domain) return;
    const [min, max] = domain;
    setColorStyle({ ...colorStyle, valueSource, min, max });
  };

  const setValueSourceType = async (type: "property" | "function" | "time-series") => {
    if (colorStyle.mode === "fixed") return;
    if (type === "time-series") {
      const propertyId = numericTimeSeriesProperties[0]?.definition.propertyId;
      if (colorStyle.mode === "continuous" && propertyId) setTimeSeriesProperty(propertyId);
      return;
    }
    if (type === "function") {
      const candidate = compatibleFunctions[0];
      if (candidate) void setFunctionCandidate(candidate);
      return;
    }
    const properties = colorStyle.mode === "continuous"
      ? numericProperties
      : categoricalProperties;
    const property = properties[0];
    if (!property) return;
    const valueSource = { type: "property" as const, propertyId: property.id };
    if (colorStyle.mode === "categorical") {
      setColorStyle({ ...colorStyle, valueSource, manualColors: undefined });
      return;
    }
    const domain = await resolvePropertyDomain(property.id);
    if (!domain) return;
    const [min, max] = domain;
    setColorStyle({ ...colorStyle, valueSource, min, max });
  };

  return (
    <section className="map-application__layer-style-section">
      <button aria-expanded={expanded} onClick={onExpandedChange} type="button">
        <Icon icon={expanded ? "caret-down" : "caret-right"} />
        <span>{i18n.t("map.color")}</span>
        <span className="map-application__layer-color-preview" style={{ background: layer.color }} />
      </button>
      {expanded ? (
        <div className="map-application__layer-color-editor">
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.colorMode")}</span>
            <HTMLSelect
              fill
              onChange={(event) => {
                const mode = event.currentTarget.value as MapPointColorStyle["mode"];
                void setMode(mode);
              }}
              value={colorStyle.mode}
            >
              <option value="fixed">{i18n.t("map.fixedColor")}</option>
              <option
                disabled={!categoricalProperties.length && !compatibleFunctions.length}
                value="categorical"
              >
                {i18n.t("map.categoricalColor")}</option>
              <option
                disabled={
                  !numericProperties.length
                  && !compatibleFunctions.length
                  && !numericTimeSeriesProperties.length
                }
                value="continuous"
              >
                {i18n.t("map.continuousColor")}</option>
            </HTMLSelect>
          </label>

          {colorStyle.mode === "fixed" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.fixedColor")}</span>
              <input
                aria-label={i18n.t("map.layerColor")}
                onChange={(event) => onColorChange(layer.id, event.currentTarget.value)}
                type="color"
                value={layer.color}
              />
            </label>
          ) : (
            <>
              <label className="map-application__layer-style-label">
                <span>{i18n.t("map.valueFrom")}</span>
                <HTMLSelect
                  fill
                  onChange={(event) => void setValueSourceType(
                    event.currentTarget.value as "property" | "function" | "time-series"
                  )}
                  value={colorStyle.valueSource.type}
                >
                  <option value="property">{i18n.t("map.property")}</option>
                  <option disabled={!compatibleFunctions.length} value="function">
                    {i18n.t("map.function")}</option>
                  {colorStyle.mode === "continuous" ? (
                    <option disabled={!numericTimeSeriesProperties.length} value="time-series">
                      {i18n.t("map.timeSeriesValue")}
                    </option>
                  ) : null}
                </HTMLSelect>
              </label>
              {colorStyle.valueSource.type === "function" ? (
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.function")}</span>
                  <HTMLSelect
                    fill
                    onChange={(event) => {
                      const candidate = compatibleFunctions.find(
                        (item) => item.definition.id === event.currentTarget.value
                      );
                      if (candidate) void setFunctionCandidate(candidate);
                    }}
                    value={colorStyle.valueSource.functionId}
                  >
                    {compatibleFunctions.map((candidate) => (
                      <option
                        key={`${candidate.definition.id}@${candidate.definition.version}`}
                        value={candidate.definition.id}
                      >
                        {localizedLogicText(
                          candidate.definition.title,
                          i18n,
                          candidate.definition.id
                        )} · {candidate.definition.version}
                      </option>
                    ))}
                  </HTMLSelect>
                </label>
              ) : null}
              {functionStyleError && colorStyle.valueSource.type === "function" ? (
                <Callout intent="danger">{functionStyleError}</Callout>
              ) : null}
              {domainError ? <Callout intent="danger">{domainError}</Callout> : null}
            </>
          )}

          {colorStyle.mode === "categorical" ? (
            <>
              {colorStyle.valueSource.type === "property" ? (
                <PropertySelect
                  label={i18n.t("map.colorProperty")}
                  onChange={(propertyId) => setColorStyle({
                    ...colorStyle,
                    valueSource: { type: "property", propertyId },
                    manualColors: undefined
                  })}
                  properties={categoricalProperties}
                  value={colorStyle.valueSource.propertyId}
                />
              ) : null}
              <label className="map-application__layer-style-label">
                <span>{i18n.t("map.colorMapping")}</span>
                <HTMLSelect
                  fill
                  onChange={(event) => {
                    const mapping = event.currentTarget.value as "automatic" | "manual" | "none";
                    const automaticStyle = { ...colorStyle, mapping: "automatic" as const };
                    setColorStyle({
                      ...colorStyle,
                      mapping,
                      manualColors: mapping === "manual"
                        ? Object.fromEntries(categoricalValues.map((value) => [
                            value,
                            colorStyle.manualColors?.[value]
                              ?? mapCategoricalColor(value, automaticStyle, layer.color)
                          ]))
                        : undefined
                    });
                  }}
                  value={colorStyle.mapping ?? "automatic"}
                >
                  <option value="manual">{i18n.t("map.colorMappingManual")}</option>
                  <option value="automatic">{i18n.t("map.colorMappingAutomatic")}</option>
                  <option value="none">{i18n.t("map.colorMappingNone")}</option>
                </HTMLSelect>
              </label>
              {(colorStyle.mapping ?? "automatic") === "automatic" ? (
                <div
                  className="map-application__palette-preview"
                  aria-label={i18n.t("map.categoryPalette")}
                >
                  {(colorStyle.palette ?? defaultMapCategoryPalette).map((color) => (
                    <span key={color} style={{ background: color }} />
                  ))}
                </div>
              ) : null}
              {colorStyle.mapping === "manual" ? (
                categoricalValues.length ? (
                  <div className="map-application__manual-color-mapping">
                    {categoricalValues.map((value) => (
                      <label key={value}>
                        <span title={value}>{value}</span>
                        <small>{categoricalCounts?.[value] ?? ""}</small>
                        <input
                          aria-label={i18n.t("map.manualColorForValue", { value })}
                          onChange={(event) => setColorStyle({
                            ...colorStyle,
                            manualColors: {
                              ...colorStyle.manualColors,
                              [value]: event.currentTarget.value
                            }
                          })}
                          type="color"
                          value={colorStyle.manualColors?.[value] ?? layer.color}
                        />
                      </label>
                    ))}
                  </div>
                ) : (
                  <Callout>{i18n.t("map.noCategoricalValues")}</Callout>
                )
              ) : null}
              {colorStyle.mapping === "none" ? (
                <Callout>{i18n.t("map.directColorMappingDescription")}</Callout>
              ) : null}
            </>
          ) : null}

          {colorStyle.mode === "continuous" ? (
            <>
              {propertyDomainsLoading
              && colorStyle.valueSource.type === "property"
              && !propertyDomain(colorStyle.valueSource.propertyId) ? (
                <Callout>{i18n.t("common.loading")}</Callout>
              ) : null}
              {colorStyle.valueSource.type === "property" ? (
                <PropertySelect
                  label={i18n.t("map.colorProperty")}
                  onChange={(propertyId) => void (async () => {
                    const valueSource = { type: "property" as const, propertyId };
                    const domain = await resolvePropertyDomain(propertyId);
                    if (!domain) return;
                    const [min, max] = domain;
                    setColorStyle({ ...colorStyle, valueSource, min, max });
                  })()}
                  properties={numericProperties}
                  value={colorStyle.valueSource.propertyId}
                />
              ) : null}
              {colorStyle.valueSource.type === "time-series" ? (
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.timeSeriesValue")}</span>
                  <HTMLSelect
                    fill
                    onChange={(event) => setTimeSeriesProperty(event.currentTarget.value)}
                    value={colorStyle.valueSource.propertyId}
                  >
                    {numericTimeSeriesProperties.map(({ definition, property }) => (
                      <option key={definition.propertyId} value={definition.propertyId}>
                        {property ? propertyDisplayName(property, i18n) : definition.propertyId}
                      </option>
                    ))}
                  </HTMLSelect>
                </label>
              ) : null}
              <label className="map-application__label-toggle">
                <input
                  checked={colorStyle.domainMode === "automatic"}
                  onChange={(event) => {
                    const domain = continuousRenderDomain
                      ?? [colorStyle.min, colorStyle.max] as const;
                    setColorStyle({
                      ...colorStyle,
                      domainMode: event.currentTarget.checked ? "automatic" : "manual",
                      min: domain[0],
                      max: domain[1]
                    });
                  }}
                  type="checkbox"
                />
                <span aria-hidden="true" />
                <strong>{i18n.t("map.automaticColorRange")}</strong>
              </label>
              <div className="map-application__continuous-color-inputs">
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.minimum")}</span>
                  <input
                    disabled={colorStyle.domainMode === "automatic"}
                    onChange={(event) => setColorStyle({
                      ...colorStyle,
                      min: Math.min(Number(event.currentTarget.value), colorStyle.max - 0.000001)
                    })}
                    type="number"
                    value={continuousRenderDomain?.[0] ?? colorStyle.min}
                  />
                </label>
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.maximum")}</span>
                  <input
                    disabled={colorStyle.domainMode === "automatic"}
                    onChange={(event) => setColorStyle({
                      ...colorStyle,
                      max: Math.max(Number(event.currentTarget.value), colorStyle.min + 0.000001)
                    })}
                    type="number"
                    value={continuousRenderDomain?.[1] ?? colorStyle.max}
                  />
                </label>
                <input
                  aria-label={i18n.t("map.startColor")}
                  onChange={(event) => setColorStyle({
                    ...colorStyle,
                    startColor: event.currentTarget.value
                  })}
                  type="color"
                  value={colorStyle.startColor}
                />
                <input
                  aria-label={i18n.t("map.endColor")}
                  onChange={(event) => setColorStyle({
                    ...colorStyle,
                    endColor: event.currentTarget.value
                  })}
                  type="color"
                  value={colorStyle.endColor}
                />
              </div>
            </>
          ) : null}

          <label className="map-application__label-toggle">
            <input
              checked={colorIncludedInLegend}
              onChange={(event) => setColorIncludedInLegend(event.currentTarget.checked)}
              type="checkbox"
            />
            <span aria-hidden="true" />
            <strong>{i18n.t("map.includeInLegend")}</strong>
          </label>
        </div>
      ) : null}
    </section>
  );
}

function PropertySelect({
  label,
  onChange,
  properties,
  value
}: {
  label: string;
  onChange: (propertyId: string) => void;
  properties: MapLayerState["objectType"]["properties"];
  value: string;
}) {
  const i18n = useI18n();
  return (
    <label className="map-application__layer-style-label">
      <span>{label}</span>
      <HTMLSelect fill onChange={(event) => onChange(event.currentTarget.value)} value={value}>
        {properties.map((property) => (
          <option key={property.id} value={property.id}>
            {propertyDisplayName(property, i18n)}
          </option>
        ))}
      </HTMLSelect>
    </label>
  );
}
