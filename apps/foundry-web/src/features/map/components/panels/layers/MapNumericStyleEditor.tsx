import { Button, Callout, HTMLSelect } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import { useMemo, useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { propertyDisplayName } from "../../../../../shared/foundry-model";
import {
  mapFunctionRenderDomain
} from "../../../model/layers/mapLayerStyle";
import {
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../model/functions/mapFunctionStyle";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapNumericStyle,
  MapNumericStyleValueSource
} from "../../../model/shared/mapTypes";
import { mapTrackTimeSeriesDomain } from "../../../model/tracks/mapTrackStyle";
import type { MapFunctionNumericDomainResolver } from "../../../runtime/hooks/useMapFunctionStyleRuntime";
import {
  mapPropertyDomainKey,
  type MapPropertyDomainResolver,
  type MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";

export type MapNumericStyleEditorProps = {
  fixedValue: number;
  functionDomainResolver: MapFunctionNumericDomainResolver;
  functionStyleCandidates: readonly MapFunctionStyleCandidate[];
  functionStyleErrors?: Readonly<Record<string, string>>;
  functionStyleValues?: MapFunctionValuesBySource;
  layer: MapLayerState;
  label: string;
  onChange: (style: MapNumericStyle) => void;
  onFixedValueChange: (value: number) => void;
  propertyDomains: MapPropertyDomains;
  propertyDomainResolver: MapPropertyDomainResolver;
  style?: MapNumericStyle;
};

export function MapNumericStyleEditor({
  fixedValue,
  functionDomainResolver,
  functionStyleCandidates,
  functionStyleErrors,
  functionStyleValues,
  layer,
  label,
  onChange,
  onFixedValueChange,
  propertyDomains,
  propertyDomainResolver,
  style = { mode: "fixed" }
}: MapNumericStyleEditorProps) {
  const i18n = useI18n();
  const [domainError, setDomainError] = useState<string | null>(null);
  const numericProperties = useMemo(() => layer.objectType.properties.filter(
    (property) => ontologyPropertyTypeIsNumeric(property.type)
  ), [layer.objectType.properties]);
  const measures = useMemo(() => (layer.objectType.timeSeriesProperties ?? []).filter(
    ({ valueType }) => ontologyPropertyTypeIsNumeric(valueType)
  ), [layer.objectType.timeSeriesProperties]);
  const functions = useMemo(() => functionStyleCandidates.filter(
    (candidate) => candidate.objectInput.objectTypeId === layer.objectType.id
  ), [functionStyleCandidates, layer.objectType.id]);
  const source = style.mode === "value" ? style.valueSource : undefined;
  const functionError = source?.type === "function"
    ? functionStyleErrors?.[mapFunctionValueSourceKey(source)]
    : undefined;

  const inferDomain = async (
    valueSource: MapNumericStyleValueSource,
    candidate?: MapFunctionStyleCandidate
  ) => {
    try {
      setDomainError(null);
      const domain = valueSource.type === "property"
        ? propertyDomains[mapPropertyDomainKey(layer.id, valueSource.propertyId)]
          ?? await propertyDomainResolver(layer.id, valueSource.propertyId)
        : valueSource.type === "time-series"
          ? mapTrackTimeSeriesDomain(layer.records, valueSource.propertyId)
          : mapFunctionRenderDomain(valueSource, functionStyleValues)
            ?? (candidate ? await functionDomainResolver(candidate, layer.records) : null);
      if (!domain) setDomainError(i18n.t("map.numericDomainUnavailable"));
      return domain;
    } catch (error) {
      setDomainError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };
  const setValueSource = async (
    valueSource: MapNumericStyleValueSource,
    candidate?: MapFunctionStyleCandidate
  ) => {
    if (style.mode !== "value") return;
    if (style.mapping === "none") {
      onChange({ mode: "value", valueSource, mapping: "none" });
      return;
    }
    const domain = await inferDomain(valueSource, candidate);
    if (!domain) return;
    onChange({ ...style, valueSource, inputMin: domain[0], inputMax: domain[1] });
  };
  const firstSource = () => numericProperties[0]
    ? { source: { type: "property" as const, propertyId: numericProperties[0].id } }
    : functions[0]
      ? { source: mapFunctionValueSource(functions[0]), candidate: functions[0] }
      : measures[0]
        ? { source: { type: "time-series" as const, propertyId: measures[0].propertyId } }
        : null;
  const setMode = async (mode: "fixed" | "scaled" | "none") => {
    if (mode === "fixed") return onChange({ mode: "fixed" });
    const initial = source ? { source } : firstSource();
    if (!initial) return;
    if (mode === "none") {
      onChange({ mode: "value", valueSource: initial.source, mapping: "none" });
      return;
    }
    const domain = await inferDomain(
      initial.source,
      "candidate" in initial ? initial.candidate : undefined
    );
    if (!domain) return;
    onChange({
      mode: "value",
      valueSource: initial.source,
      mapping: "scaled",
      inputMin: domain[0],
      inputMax: domain[1],
      outputMin: 1,
      outputMax: 10
    });
  };

  return (
    <div className="map-application__numeric-style-editor">
      <label className="map-application__layer-style-label">
        <span>{label}</span>
        <HTMLSelect
          fill
          onChange={(event) => void setMode(event.currentTarget.value as "fixed" | "scaled" | "none")}
          value={style.mode === "fixed" ? "fixed" : style.mapping}
        >
          <option value="fixed">{i18n.t("map.fixedValue")}</option>
          <option disabled={!firstSource()} value="scaled">{i18n.t("map.scaledValue")}</option>
          <option disabled={!firstSource()} value="none">{i18n.t("map.directValue")}</option>
        </HTMLSelect>
      </label>
      {style.mode === "fixed" ? (
        <input
          aria-label={label}
          max="20"
          min="1"
          onChange={(event) => onFixedValueChange(Number(event.currentTarget.value))}
          step="1"
          type="range"
          value={fixedValue}
        />
      ) : (
        <>
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.valueFrom")}</span>
            <HTMLSelect
              fill
              onChange={(event) => {
                const type = event.currentTarget.value;
                if (type === "function" && functions[0]) {
                  void setValueSource(mapFunctionValueSource(functions[0]), functions[0]);
                } else if (type === "time-series" && measures[0]) {
                  void setValueSource({ type: "time-series", propertyId: measures[0].propertyId });
                } else if (numericProperties[0]) {
                  void setValueSource({ type: "property", propertyId: numericProperties[0].id });
                }
              }}
              value={style.valueSource.type}
            >
              <option disabled={!numericProperties.length} value="property">{i18n.t("map.property")}</option>
              <option disabled={!functions.length} value="function">{i18n.t("map.function")}</option>
              <option disabled={!measures.length} value="time-series">{i18n.t("map.styleMeasure")}</option>
            </HTMLSelect>
          </label>
          <MapNumericSourceSelect
            functions={functions}
            layer={layer}
            measures={measures}
            numericProperties={numericProperties}
            onSelect={setValueSource}
            source={style.valueSource}
          />
          {style.mapping === "scaled" ? (
            <>
              <div className="map-application__continuous-color-inputs">
                <NumberField label={i18n.t("map.inputMinimum")} onChange={(inputMin) => onChange({ ...style, inputMin: Math.min(inputMin, style.inputMax - Number.EPSILON) })} value={style.inputMin} />
                <NumberField label={i18n.t("map.inputMaximum")} onChange={(inputMax) => onChange({ ...style, inputMax: Math.max(inputMax, style.inputMin + Number.EPSILON) })} value={style.inputMax} />
                <NumberField label={i18n.t("map.widthMinimum")} max={20} min={1} onChange={(outputMin) => onChange({ ...style, outputMin: Math.max(1, Math.min(outputMin, style.outputMax - Number.EPSILON)) })} value={style.outputMin} />
                <NumberField label={i18n.t("map.widthMaximum")} max={20} min={1} onChange={(outputMax) => onChange({ ...style, outputMax: Math.min(20, Math.max(outputMax, style.outputMin + Number.EPSILON)) })} value={style.outputMax} />
              </div>
              <Button icon="refresh" minimal onClick={() => void (async () => {
                const valueSource = style.valueSource;
                const candidate = valueSource.type === "function"
                  ? functions.find((item) => item.definition.id === valueSource.functionId)
                  : undefined;
                const domain = await inferDomain(valueSource, candidate);
                if (domain) onChange({ ...style, inputMin: domain[0], inputMax: domain[1] });
              })()}>{i18n.t("map.inferNumericRange")}</Button>
            </>
          ) : <small>{i18n.t("map.directWidthDescription")}</small>}
          {functionError ? <Callout intent="danger">{functionError}</Callout> : null}
          {domainError ? <Callout intent="danger">{domainError}</Callout> : null}
        </>
      )}
    </div>
  );
}

function MapNumericSourceSelect({ functions, layer, measures, numericProperties, onSelect, source }: {
  functions: readonly MapFunctionStyleCandidate[];
  layer: MapLayerState;
  measures: readonly NonNullable<MapLayerState["objectType"]["timeSeriesProperties"]>[number][];
  numericProperties: MapLayerState["objectType"]["properties"];
  onSelect: (source: MapNumericStyleValueSource, candidate?: MapFunctionStyleCandidate) => void;
  source: MapNumericStyleValueSource;
}) {
  const i18n = useI18n();
  if (source.type === "function") return <label className="map-application__layer-style-label"><span>{i18n.t("map.function")}</span><HTMLSelect fill value={source.functionId} onChange={(event) => {
    const candidate = functions.find((item) => item.definition.id === event.currentTarget.value);
    if (candidate) void onSelect(mapFunctionValueSource(candidate), candidate);
  }}>{functions.map((candidate) => <option key={`${candidate.definition.id}@${candidate.definition.version}`} value={candidate.definition.id}>{candidate.definition.id} · {candidate.definition.version}</option>)}</HTMLSelect></label>;
  const options = source.type === "property"
    ? numericProperties.map((property) => property.id)
    : measures.map((measure) => measure.propertyId);
  return <label className="map-application__layer-style-label"><span>{source.type === "property" ? i18n.t("map.numericProperty") : i18n.t("map.styleMeasure")}</span><HTMLSelect fill value={source.propertyId} onChange={(event) => void onSelect({ type: source.type, propertyId: event.currentTarget.value })}>{options.map((propertyId) => {
    const property = layer.objectType.properties.find((candidate) => candidate.id === propertyId);
    return <option key={propertyId} value={propertyId}>{property ? propertyDisplayName(property, i18n) : propertyId}</option>;
  })}</HTMLSelect></label>;
}

function NumberField({ label, max, min, onChange, value }: { label: string; max?: number; min?: number; onChange: (value: number) => void; value: number }) {
  return <label><span>{label}</span><input max={max} min={min} onChange={(event) => onChange(Number(event.currentTarget.value))} step="any" type="number" value={value} /></label>;
}
