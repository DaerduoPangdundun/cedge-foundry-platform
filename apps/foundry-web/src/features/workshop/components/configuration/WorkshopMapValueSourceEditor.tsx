import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type {
  WorkshopMapStyleValueSource,
  WorkshopVariable
} from "#shared/workshop";
import { Callout, FormGroup, HTMLSelect } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import { localizedLogicText } from "../../../../shared/ontology-function-model";
import type { ObjectType } from "../../../../shared/types";
import {
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../map/model/functions/mapFunctionStyle";
import {
  workshopMapFunctionCandidateForSource,
  workshopMapFunctionInputAcceptsVariable,
  workshopMapFunctionValueSource
} from "../../model/workshopMapFunctionStyle";

export function WorkshopMapValueSourceEditor({
  label,
  value,
  numericOnly,
  allowTimeSeries = false,
  objectType,
  variables,
  functionCandidates,
  onChange
}: {
  label: string;
  value: WorkshopMapStyleValueSource;
  numericOnly?: boolean;
  allowTimeSeries?: boolean;
  objectType?: ObjectType;
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onChange: (value: WorkshopMapStyleValueSource) => void;
}) {
  const i18n = useI18n();
  const properties = (objectType?.properties ?? []).filter((property) => (
    !numericOnly || ontologyPropertyTypeIsNumeric(property.type)
  ));
  const timeSeriesProperties = (objectType?.timeSeriesProperties ?? []).filter((property) => (
    !numericOnly || NUMERIC_VALUE_TYPES.has(property.valueType)
  ));
  const candidates = functionCandidates.filter((candidate) => (
    candidate.objectInput.objectTypeId === objectType?.id
    && (!numericOnly || candidate.output.mapValueType !== "string")
  ));
  const selectedCandidate = value.type === "function"
    ? workshopMapFunctionCandidateForSource(candidates, value, objectType?.id ?? "")
    : null;
  const selectedValue = value.type === "function"
    ? selectedCandidate ? functionCandidateSelectValue(selectedCandidate) : "unavailable-function"
    : sourceSelectValue(value);
  return <>
    <FormGroup label={label}>
      <HTMLSelect fill value={selectedValue} onChange={(event) => {
        const selected = event.currentTarget.value;
        const property = selected.match(/^property:(.+)$/)?.[1];
        if (property) return onChange({ type: "property", propertyId: property });
        const timeSeries = selected.match(/^time-series:(.+)$/)?.[1];
        if (timeSeries) return onChange({ type: "time-series", propertyId: timeSeries });
        const candidate = candidates.find((item) => (
          functionCandidateSelectValue(item) === selected
        ));
        if (candidate) onChange(workshopMapFunctionValueSource(candidate));
      }}>
        {selectedValue === "unavailable-function"
          ? <option disabled value="unavailable-function">{i18n.t("workshop.map.valueSource.unavailableFunction")}</option>
          : null}
        <optgroup label={i18n.t("workshop.map.valueSource.properties")}>
          {properties.map((property) => <option key={property.id} value={`property:${property.id}`}>
            {property.name || property.apiName || property.id}
          </option>)}
        </optgroup>
        {allowTimeSeries && timeSeriesProperties.length ? <optgroup label={i18n.t("workshop.map.valueSource.series")}>
          {timeSeriesProperties.map((property) => <option key={property.propertyId} value={`time-series:${property.propertyId}`}>
            {property.propertyId} · latest at selected map time
          </option>)}
        </optgroup> : null}
        {candidates.length ? <optgroup label={i18n.t("workshop.map.valueSource.functions")}>
          {candidates.map((candidate) => {
            const source = workshopMapFunctionValueSource(candidate);
            return <option
              key={mapFunctionValueSourceKey(source)}
              value={functionCandidateSelectValue(candidate)}
            >
              {localizedLogicText(candidate.definition.title, i18n, candidate.definition.id)} · {candidate.definition.version}
            </option>;
          })}
        </optgroup> : null}
      </HTMLSelect>
    </FormGroup>
    {value.type === "function" && !selectedCandidate ? <Callout intent="warning">
      {i18n.t("workshop.map.valueSource.functionUnavailableHelp")}
    </Callout> : null}
    {value.type === "function" && selectedCandidate?.additionalInputs.map((input) => {
      const compatibleVariables = variables.filter((variable) => (
        workshopMapFunctionInputAcceptsVariable(input, variable)
      ));
      const binding = value.argumentBindings?.[input.id] ?? "";
      return <FormGroup
        helperText={input.required && !binding ? i18n.t("workshop.map.valueSource.requiredFunctionInput") : undefined}
        intent={input.required && !binding ? "danger" : "none"}
        key={input.id}
        label={localizedLogicText(input.label, i18n, input.id)}
      >
        <HTMLSelect fill value={binding} onChange={(event) => {
          const argumentBindings = { ...(value.argumentBindings ?? {}) };
          if (event.currentTarget.value) argumentBindings[input.id] = event.currentTarget.value;
          else delete argumentBindings[input.id];
          onChange({ ...value, argumentBindings });
        }}>
          <option value="">{i18n.t("workshop.map.valueSource.unbound")}</option>
          {compatibleVariables.map((variable) => <option key={variable.id} value={variable.id}>
            {variable.name}
          </option>)}
        </HTMLSelect>
      </FormGroup>;
    })}
  </>;
}

function sourceSelectValue(source: WorkshopMapStyleValueSource): string {
  if (source.type === "property") return `property:${source.propertyId}`;
  if (source.type === "time-series") return `time-series:${source.propertyId}`;
  return `function:${mapFunctionValueSourceKey(source)}`;
}

function functionCandidateSelectValue(candidate: MapFunctionStyleCandidate): string {
  return `function:${mapFunctionValueSourceKey(workshopMapFunctionValueSource(candidate))}`;
}

const NUMERIC_VALUE_TYPES = new Set([
  "byte", "short", "integer", "long", "float", "double", "decimal", "numeric", "number"
]);
