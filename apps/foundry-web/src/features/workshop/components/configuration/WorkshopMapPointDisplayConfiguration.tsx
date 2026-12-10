import type {
  WorkshopMapGeometryDisplay,
  WorkshopMapPointIconName,
  WorkshopMapPointMarkerShape,
  WorkshopMapStyleValueSource,
  WorkshopVariable
} from "#shared/workshop";
import { Callout, FormGroup, HTMLSelect, NumericInput, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import { workshopMapFunctionValueSource } from "../../model/workshopMapFunctionStyle";
import { MapPropertySelect } from "./WorkshopMapConfigurationControls";
import { WorkshopMapValueSourceEditor } from "./WorkshopMapValueSourceEditor";

export function WorkshopMapPointDisplayConfiguration({
  display,
  objectType,
  variables,
  functionCandidates,
  onChange
}: {
  display: WorkshopMapGeometryDisplay;
  objectType?: ObjectType;
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onChange: (updates: Partial<WorkshopMapGeometryDisplay>) => void;
}) {
  const i18n = useI18n();
  const firstPropertyId = objectType?.properties?.[0]?.id ?? "";
  const firstNumericPropertyId = objectType?.properties?.find((property) => (
    ["byte", "short", "integer", "long", "float", "double", "decimal", "numeric"].includes(property.type)
  ))?.id ?? "";
  const firstNumericTimeSeries = objectType?.timeSeriesProperties?.[0]?.propertyId;
  const firstNumericFunction = functionCandidates.find((candidate) => (
    candidate.objectInput.objectTypeId === objectType?.id
    && candidate.output.mapValueType !== "string"
  ));
  const numericValueSource: WorkshopMapStyleValueSource | undefined = firstNumericPropertyId
    ? { type: "property", propertyId: firstNumericPropertyId }
    : firstNumericTimeSeries
      ? { type: "time-series", propertyId: firstNumericTimeSeries }
      : firstNumericFunction ? workshopMapFunctionValueSource(firstNumericFunction) : undefined;
  const rotationValueSource = firstNumericPropertyId
    ? { type: "property", propertyId: firstNumericPropertyId } as const
    : firstNumericFunction ? workshopMapFunctionValueSource(firstNumericFunction) : undefined;
  const sizeStyle = display.sizeStyle ?? { mode: "fixed" };
  const rotation = display.rotation ?? { mode: "automatic" };
  const configuredSizeSource = sizeStyle.mode === "property"
    ? sizeStyle.valueSource
      ?? (sizeStyle.propertyId ? { type: "property", propertyId: sizeStyle.propertyId } as const : undefined)
      ?? numericValueSource
    : numericValueSource;
  return <>
    <FormGroup label={i18n.t("map.markerShape")}>
      <HTMLSelect fill value={display.markerShape ?? "pin"} onChange={(event) => onChange({
        markerShape: event.currentTarget.value as WorkshopMapPointMarkerShape
      })}>
        <option value="pin">{i18n.t("map.markerPin")}</option>
        <option value="circle">{i18n.t("map.markerCircle")}</option>
        <option value="icon">{i18n.t("map.iconDisplay")}</option>
      </HTMLSelect>
    </FormGroup>
    {display.markerShape === "icon" ? <>
      <FormGroup label={i18n.t("workshop.map.pointDisplay.iconSource")}>
        <HTMLSelect fill value={display.iconSource?.type ?? "object-default"} onChange={(event) => {
          const type = event.currentTarget.value;
          onChange({ iconSource: type === "fixed"
            ? { type, icon: "map-marker" }
            : type === "property" && firstPropertyId
              ? { type, propertyId: firstPropertyId }
              : { type: "object-default" } });
        }}>
          <option value="object-default">{i18n.t("workshop.map.pointDisplay.objectTypeIcon")}</option>
          <option value="fixed">{i18n.t("workshop.map.pointDisplay.fixedIcon")}</option>
          <option disabled={!firstPropertyId} value="property">{i18n.t("workshop.map.pointDisplay.iconProperty")}</option>
        </HTMLSelect>
      </FormGroup>
      {display.iconSource?.type === "fixed" ? <FormGroup label={i18n.t("workshop.map.pointDisplay.icon")}>
        <HTMLSelect fill value={display.iconSource.icon} onChange={(event) => onChange({
          iconSource: { type: "fixed", icon: event.currentTarget.value as WorkshopMapPointIconName }
        })}>
          {POINT_ICONS.map((icon) => <option key={icon} value={icon}>{icon}</option>)}
        </HTMLSelect>
      </FormGroup> : null}
      {display.iconSource?.type === "property" ? <MapPropertySelect
        label={i18n.t("workshop.map.pointDisplay.iconProperty")}
        objectType={objectType}
        value={display.iconSource.propertyId}
        onChange={(propertyId) => onChange({ iconSource: { type: "property", propertyId } })}
      /> : null}
    </> : null}
    <FormGroup label={i18n.t("workshop.map.pointDisplay.sizeMode")}>
      <HTMLSelect fill value={sizeStyle.mode} onChange={(event) => onChange({
        sizeStyle: event.currentTarget.value === "property" && numericValueSource
          ? {
              mode: "property",
              ...(numericValueSource.type === "property" ? { propertyId: numericValueSource.propertyId } : {}),
              valueSource: numericValueSource,
              mapping: "scaled",
              domainMode: "automatic",
              outputMin: 8,
              outputMax: 32
            }
          : { mode: "fixed" }
      })}>
        <option value="fixed">{i18n.t("workshop.map.pointDisplay.fixed")}</option>
        <option disabled={!numericValueSource} value="property">{i18n.t("workshop.map.pointDisplay.numericValue")}</option>
      </HTMLSelect>
    </FormGroup>
    {sizeStyle.mode === "fixed" ? <NumberField label={i18n.t("workshop.map.markerSize")} max={48} min={6} value={display.size ?? 18} onChange={(size) => onChange({ size })} /> : <>
      {configuredSizeSource ? <WorkshopMapValueSourceEditor
        allowTimeSeries
        functionCandidates={functionCandidates}
        label={i18n.t("workshop.map.pointDisplay.sizeValue")}
        numericOnly
        objectType={objectType}
        value={configuredSizeSource}
        variables={variables}
        onChange={(valueSource) => onChange({ sizeStyle: {
          ...sizeStyle,
          propertyId: valueSource.type === "property" ? valueSource.propertyId : undefined,
          valueSource
        } })}
      /> : <Callout intent="warning">{i18n.t("workshop.map.pointDisplay.noNumericSource")}</Callout>}
      <FormGroup label={i18n.t("workshop.map.pointDisplay.sizeMapping")}>
        <HTMLSelect fill value={sizeStyle.mapping ?? "scaled"} onChange={(event) => onChange({ sizeStyle: {
          ...sizeStyle,
          mapping: event.currentTarget.value as "scaled" | "none"
        } })}>
          <option value="scaled">{i18n.t("workshop.map.pointDisplay.scaled")}</option>
          <option value="none">{i18n.t("workshop.map.pointDisplay.useValueDirectly")}</option>
        </HTMLSelect>
      </FormGroup>
      {sizeStyle.mapping !== "none" ? <div className="workshop-canonical__map-style-range">
        <NumberField label={i18n.t("workshop.map.pointDisplay.minimumSize")} max={48} min={2} value={sizeStyle.outputMin ?? 8} onChange={(outputMin) => onChange({ sizeStyle: { ...sizeStyle, outputMin } })} />
        <NumberField label={i18n.t("workshop.map.pointDisplay.maximumSize")} max={96} min={4} value={sizeStyle.outputMax ?? 32} onChange={(outputMax) => onChange({ sizeStyle: { ...sizeStyle, outputMax } })} />
      </div> : null}
    </>}
    <FormGroup label={i18n.t("workshop.map.pointDisplay.rotationMode")}>
      <HTMLSelect fill value={rotation.mode} onChange={(event) => {
        const mode = event.currentTarget.value;
        onChange({ rotation: mode === "fixed"
          ? { mode, degrees: 0 }
          : mode === "value" && rotationValueSource
            ? { mode, valueSource: rotationValueSource, mapping: "none" }
            : { mode: "automatic" } });
      }}>
        <option value="automatic">{i18n.t("workshop.map.pointDisplay.automatic")}</option>
        <option value="fixed">{i18n.t("workshop.map.pointDisplay.fixedAngle")}</option>
        <option disabled={!rotationValueSource} value="value">{i18n.t("workshop.map.pointDisplay.numericValue")}</option>
      </HTMLSelect>
    </FormGroup>
    {rotation.mode === "fixed" ? <NumberField label={i18n.t("workshop.map.pointDisplay.degrees")} max={360} min={-360} value={rotation.degrees} onChange={(degrees) => onChange({ rotation: { ...rotation, degrees } })} /> : null}
    {rotation.mode === "value" ? <WorkshopMapValueSourceEditor
      functionCandidates={functionCandidates}
      label={i18n.t("workshop.map.pointDisplay.rotationValue")}
      numericOnly
      objectType={objectType}
      value={rotation.valueSource}
      variables={variables}
      onChange={(valueSource) => valueSource.type !== "time-series" && onChange({ rotation: {
        ...rotation,
        valueSource
      } })}
    /> : null}
    <Switch checked={display.cluster?.enabled === true} label={i18n.t("workshop.map.pointDisplay.clusterNearby")} onChange={(event) => onChange({
      cluster: event.currentTarget.checked
        ? { enabled: true, radius: 50, maxZoom: 14, aggregation: "count" }
        : { enabled: false }
    })} />
    {display.cluster?.enabled ? <>
      <div className="workshop-canonical__map-style-range">
        <NumberField label={i18n.t("workshop.map.pointDisplay.clusterRadius")} max={160} min={10} value={display.cluster.radius ?? 50} onChange={(radius) => onChange({ cluster: { ...display.cluster!, radius } })} />
        <NumberField label={i18n.t("workshop.map.pointDisplay.maximumZoom")} max={24} min={0} value={display.cluster.maxZoom ?? 14} onChange={(maxZoom) => onChange({ cluster: { ...display.cluster!, maxZoom } })} />
      </div>
      <FormGroup label={i18n.t("workshop.map.pointDisplay.clusterAggregation")}>
        <HTMLSelect fill value={display.cluster.aggregation ?? "count"} onChange={(event) => onChange({ cluster: {
          ...display.cluster!,
          aggregation: event.currentTarget.value as "count" | "sum" | "average"
        } })}>
          <option value="count">{i18n.t("workshop.map.pointDisplay.count")}</option>
          <option value="sum">{i18n.t("workshop.map.pointDisplay.sum")}</option>
          <option value="average">{i18n.t("workshop.map.pointDisplay.average")}</option>
        </HTMLSelect>
      </FormGroup>
      {display.cluster.aggregation !== "count" ? <MapPropertySelect
        label={i18n.t("workshop.map.pointDisplay.clusterProperty")}
        numericOnly
        objectType={objectType}
        value={display.cluster.propertyId ?? ""}
        onChange={(propertyId) => onChange({ cluster: { ...display.cluster!, propertyId } })}
      /> : null}
    </> : null}
  </>;
}

function NumberField({ label, max, min, value, onChange }: { label: string; max: number; min: number; value: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill max={max} min={min} value={value} onValueChange={(next) => Number.isFinite(next) && onChange(Math.max(min, Math.min(max, next)))} /></FormGroup>;
}

const POINT_ICONS: WorkshopMapPointIconName[] = [
  "arrow-up",
  "circle",
  "diamond",
  "map-marker",
  "ship",
  "star"
];
