import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type {
  WorkshopMapLayerColorStyle,
  WorkshopMapObjectLayer,
  WorkshopMapStyleValueSource,
  WorkshopVariable
} from "#shared/workshop";
import {
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput
} from "@blueprintjs/core";
import type { ObjectType } from "../../../../shared/types";
import type { MapRelatedLink } from "../../../map/model/data/mapData";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import { workshopMapFunctionValueSource } from "../../model/workshopMapFunctionStyle";
import { WorkshopMapOpacityConfiguration } from "./WorkshopMapOpacityConfiguration";
import { WorkshopMapTooltipConfiguration } from "./WorkshopMapTooltipConfiguration";
import { WorkshopMapValueSourceEditor } from "./WorkshopMapValueSourceEditor";

export function WorkshopMapSharedStyleEditor({
  layer,
  objectType,
  relatedLinks,
  variables,
  functionCandidates,
  onChange
}: {
  layer: WorkshopMapObjectLayer;
  objectType?: ObjectType;
  relatedLinks: readonly MapRelatedLink[];
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onChange: (updates: Partial<WorkshopMapObjectLayer>) => void;
}) {
  const style = layer.colorStyle ?? { mode: "fixed" };
  const firstPropertyId = objectType?.properties?.[0]?.id;
  const firstNumericPropertyId = objectType?.properties?.find((property) => (
    ontologyPropertyTypeIsNumeric(property.type)
  ))?.id;
  const firstFunction = functionCandidates.find((candidate) => (
    candidate.objectInput.objectTypeId === objectType?.id
  ));
  const firstNumericFunction = functionCandidates.find((candidate) => (
    candidate.objectInput.objectTypeId === objectType?.id
    && candidate.output.mapValueType !== "string"
  ));
  const firstNumericTimeSeries = objectType?.timeSeriesProperties?.[0]?.propertyId;
  const categoricalDefault = firstPropertyId
    ? { type: "property", propertyId: firstPropertyId } as const
    : firstFunction ? workshopMapFunctionValueSource(firstFunction) : undefined;
  const continuousDefault = firstNumericPropertyId
    ? { type: "property", propertyId: firstNumericPropertyId } as const
    : firstNumericTimeSeries
      ? { type: "time-series", propertyId: firstNumericTimeSeries } as const
      : firstNumericFunction ? workshopMapFunctionValueSource(firstNumericFunction) : undefined;
  const categoricalSource = style.mode === "categorical"
    ? style.valueSource
      ?? (style.propertyId ? { type: "property", propertyId: style.propertyId } as const : undefined)
      ?? categoricalDefault
    : categoricalDefault;
  const continuousSource = style.mode === "continuous"
    ? style.valueSource
      ?? (style.propertyId ? { type: "property", propertyId: style.propertyId } as const : undefined)
      ?? continuousDefault
    : continuousDefault;
  return <>
    <WorkshopMapOpacityConfiguration layer={layer} objectType={objectType} onChange={onChange} />
    <FormGroup label="Color mode">
      <HTMLSelect
        fill
        value={style.mode}
        onChange={(event) => onChange({
          colorStyle: colorStyleForMode(
            event.currentTarget.value,
            categoricalDefault,
            continuousDefault
          )
        })}
      >
        <option value="fixed">Fixed by geometry</option>
        <option disabled={!categoricalDefault} value="categorical">Categorical value</option>
        <option disabled={!continuousDefault} value="continuous">Continuous value</option>
      </HTMLSelect>
    </FormGroup>
    {style.mode === "categorical" ? <>
      {categoricalSource ? <WorkshopMapValueSourceEditor
        functionCandidates={functionCandidates}
        label="Color value"
        objectType={objectType}
        value={categoricalSource}
        variables={variables}
        onChange={(valueSource) => onChange({
          colorStyle: {
            ...style,
            propertyId: valueSource.type === "property" ? valueSource.propertyId : undefined,
            valueSource
          }
        })}
      /> : <Callout intent="warning">No compatible categorical value source is available.</Callout>}
      <FormGroup label="Value mapping">
        <HTMLSelect
          fill
          value={style.mapping ?? "automatic"}
          onChange={(event) => onChange({
            colorStyle: {
              ...style,
              mapping: event.currentTarget.value as "automatic" | "manual" | "none"
            }
          })}
        >
          <option value="automatic">Automatic palette</option>
          <option value="manual">Manual palette</option>
          <option value="none">No mapping</option>
        </HTMLSelect>
      </FormGroup>
      {style.mapping === "manual" ? <FormGroup
        helperText="Comma-separated hexadecimal colors, assigned in value order."
        label="Palette"
      >
        <InputGroup
          value={(style.palette ?? []).join(", ")}
          onChange={(event) => onChange({
            colorStyle: { ...style, palette: parsePalette(event.currentTarget.value) }
          })}
        />
      </FormGroup> : null}
    </> : null}
    {style.mode === "continuous" ? <>
      {continuousSource ? <WorkshopMapValueSourceEditor
        allowTimeSeries
        functionCandidates={functionCandidates}
        label="Color value"
        numericOnly
        objectType={objectType}
        value={continuousSource}
        variables={variables}
        onChange={(valueSource) => onChange({
          colorStyle: {
            ...style,
            propertyId: valueSource.type === "property" ? valueSource.propertyId : undefined,
            valueSource
          }
        })}
      /> : <Callout intent="warning">No compatible numeric value source is available.</Callout>}
      <FormGroup label="Domain">
        <HTMLSelect
          fill
          value={style.domainMode ?? "automatic"}
          onChange={(event) => {
            const domainMode = event.currentTarget.value as "automatic" | "manual";
            onChange({ colorStyle: {
              ...style,
              domainMode,
              ...(domainMode === "manual" ? { min: style.min ?? 0, max: style.max ?? 100 } : {})
            } });
          }}
        >
          <option value="automatic">Automatic</option>
          <option value="manual">Manual</option>
        </HTMLSelect>
      </FormGroup>
      {style.domainMode === "manual" ? <div className="workshop-canonical__map-style-range">
        <NumberInput label="Minimum" value={style.min ?? 0} onChange={(min) => onChange({ colorStyle: { ...style, min } })} />
        <NumberInput label="Maximum" value={style.max ?? 100} onChange={(max) => onChange({ colorStyle: { ...style, max } })} />
      </div> : null}
      <div className="workshop-canonical__map-style-range">
        <ColorInput label="Low color" value={style.startColor} onChange={(startColor) => onChange({ colorStyle: { ...style, startColor } })} />
        <ColorInput label="High color" value={style.endColor} onChange={(endColor) => onChange({ colorStyle: { ...style, endColor } })} />
      </div>
    </> : null}
    <WorkshopMapTooltipConfiguration
      functionCandidates={functionCandidates}
      layer={layer}
      objectType={objectType}
      relatedLinks={relatedLinks}
      variables={variables}
      onChange={onChange}
    />
  </>;
}

function colorStyleForMode(
  mode: string,
  categoricalDefault: WorkshopMapStyleValueSource | undefined,
  continuousDefault: WorkshopMapStyleValueSource | undefined
): WorkshopMapLayerColorStyle {
  if (mode === "categorical" && categoricalDefault) return {
    mode,
    ...(categoricalDefault.type === "property" ? { propertyId: categoricalDefault.propertyId } : {}),
    valueSource: categoricalDefault,
    mapping: "automatic"
  };
  if (mode === "continuous" && continuousDefault) return {
    mode,
    ...(continuousDefault.type === "property" ? { propertyId: continuousDefault.propertyId } : {}),
    valueSource: continuousDefault,
    domainMode: "automatic",
    startColor: "#2d72d2",
    endColor: "#c23030"
  };
  return { mode: "fixed" };
}

function parsePalette(value: string) {
  return value.split(",").map((candidate) => candidate.trim()).filter((candidate) => (
    /^#[0-9a-f]{6}$/i.test(candidate)
  ));
}

function NumberInput({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill value={value} onValueChange={(next) => Number.isFinite(next) && onChange(next)} /></FormGroup>;
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <FormGroup label={label}><InputGroup type="color" value={value} onChange={(event) => onChange(event.currentTarget.value)} /></FormGroup>;
}
