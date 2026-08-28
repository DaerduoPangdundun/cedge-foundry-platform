import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type {
  WorkshopMapLineWidthStyle,
  WorkshopMapStyleValueSource,
  WorkshopVariable
} from "#shared/workshop";
import { Callout, FormGroup, HTMLSelect, NumericInput } from "@blueprintjs/core";
import type { ObjectType } from "../../../../shared/types";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import { workshopMapFunctionValueSource } from "../../model/workshopMapFunctionStyle";
import { WorkshopMapValueSourceEditor } from "./WorkshopMapValueSourceEditor";

export function WorkshopMapLineWidthConfiguration({
  fixedWidth,
  style,
  objectType,
  variables,
  functionCandidates,
  onFixedWidthChange,
  onStyleChange
}: {
  fixedWidth: number;
  style?: WorkshopMapLineWidthStyle;
  objectType?: ObjectType;
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onFixedWidthChange: (width: number) => void;
  onStyleChange: (style: WorkshopMapLineWidthStyle | undefined) => void;
}) {
  const source = style?.mode === "value"
    ? style.valueSource
    : defaultNumericSource(objectType, functionCandidates);
  const valueCandidates = functionCandidates.filter((candidate) => (
    candidate.objectInput.objectTypeId === objectType?.id
    && candidate.output.mapValueType !== "string"
  ));
  return <>
    <FormGroup label="Stroke width from">
      <HTMLSelect fill value={style?.mode === "value" ? "value" : "fixed"} onChange={(event) => {
        if (event.currentTarget.value === "fixed") return onStyleChange(undefined);
        if (source) onStyleChange({
          mode: "value",
          valueSource: source,
          mapping: "scaled",
          domainMode: "automatic",
          outputMin: 1,
          outputMax: 10
        });
      }}>
        <option value="fixed">Fixed</option>
        <option disabled={!source} value="value">Property, Function, or Measure</option>
      </HTMLSelect>
    </FormGroup>
    {style?.mode === "value" && source ? <>
      <WorkshopMapValueSourceEditor
        allowTimeSeries
        functionCandidates={valueCandidates}
        label="Stroke width value"
        numericOnly
        objectType={objectType}
        onChange={(valueSource) => onStyleChange({ ...style, valueSource })}
        value={source}
        variables={variables}
      />
      <FormGroup label="Numeric mapping">
        <HTMLSelect fill value={style.mapping ?? "scaled"} onChange={(event) => onStyleChange({
          ...style,
          mapping: event.currentTarget.value as "scaled" | "none"
        })}>
          <option value="scaled">Scaled</option>
          <option value="none">None</option>
        </HTMLSelect>
      </FormGroup>
      {style.mapping !== "none" ? <>
        <FormGroup label="Input range">
          <HTMLSelect fill value={style.domainMode ?? "automatic"} onChange={(event) => onStyleChange({
            ...style,
            domainMode: event.currentTarget.value as "automatic" | "manual"
          })}>
            <option value="automatic">Automatic</option>
            <option value="manual">Manual</option>
          </HTMLSelect>
        </FormGroup>
        {style.domainMode === "manual" ? <div className="workshop-canonical__map-zoom-range">
          <NumberField label="Input minimum" value={style.inputMin ?? 0} onChange={(inputMin) => onStyleChange({ ...style, inputMin })} />
          <NumberField label="Input maximum" value={style.inputMax ?? 100} onChange={(inputMax) => onStyleChange({ ...style, inputMax })} />
        </div> : null}
        <div className="workshop-canonical__map-zoom-range">
          <NumberField label="Width minimum" max={20} min={1} value={style.outputMin ?? 1} onChange={(outputMin) => onStyleChange({ ...style, outputMin })} />
          <NumberField label="Width maximum" max={20} min={1} value={style.outputMax ?? 10} onChange={(outputMax) => onStyleChange({ ...style, outputMax })} />
        </div>
      </> : null}
    </> : <NumberField
      label="Stroke width"
      max={20}
      min={1}
      value={fixedWidth}
      onChange={onFixedWidthChange}
    />}
    {style?.mode === "value" && !source ? <Callout intent="warning">
      Publish a numeric property, Function, or time-series Measure to style stroke width.
    </Callout> : null}
  </>;
}

function defaultNumericSource(
  objectType: ObjectType | undefined,
  functionCandidates: readonly MapFunctionStyleCandidate[]
): WorkshopMapStyleValueSource | undefined {
  const property = objectType?.properties?.find((candidate) => (
    ontologyPropertyTypeIsNumeric(candidate.type)
  ));
  if (property) return { type: "property", propertyId: property.id };
  const measure = objectType?.timeSeriesProperties?.[0];
  if (measure) return { type: "time-series", propertyId: measure.propertyId };
  const candidate = functionCandidates.find((item) => (
    item.objectInput.objectTypeId === objectType?.id && item.output.mapValueType !== "string"
  ));
  return candidate ? workshopMapFunctionValueSource(candidate) : undefined;
}

function NumberField({ label, value, min, max, onChange }: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  return <FormGroup label={label}><NumericInput
    fill
    max={max}
    min={min}
    value={value}
    onValueChange={(next) => Number.isFinite(next) && onChange(next)}
  /></FormGroup>;
}
