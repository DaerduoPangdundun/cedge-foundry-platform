import { FormGroup, HTMLSelect } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { ObjectType } from "../../../../shared/types";
import { useI18n } from "../../../../i18n/context";
import { propertyDisplayName } from "../../../../shared/foundry-model";

export function MapPropertySelect({
  label,
  numericOnly = false,
  objectType,
  value,
  onChange
}: {
  label: string;
  numericOnly?: boolean;
  objectType?: ObjectType;
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  const properties = (objectType?.properties ?? []).filter((property) => (
    !numericOnly || ontologyPropertyTypeIsNumeric(property.type)
  ));
  return <FormGroup label={label}>
    <HTMLSelect
      disabled={!properties.length}
      fill
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">{i18n.t("workshop.map.selectProperty")}</option>
      {properties.map((property) => (
        <option key={property.id} value={property.id}>
          {propertyDisplayName(property, i18n)}
        </option>
      ))}
    </HTMLSelect>
  </FormGroup>;
}

export function MapBindingSelect({
  disabled = false,
  label,
  options,
  value,
  onChange
}: {
  disabled?: boolean;
  label: string;
  options: Array<{ id: string; label: string; disabled?: boolean }>;
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return <FormGroup label={label}>
    <HTMLSelect
      disabled={disabled || !options.length}
      fill
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    >
      <option value="">{i18n.t("workshop.map.selectBinding")}</option>
      {options.map((option) => (
        <option disabled={option.disabled} key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </HTMLSelect>
  </FormGroup>;
}

export function mapPointBindingOptions(objectType: ObjectType | undefined) {
  return (objectType?.spatial?.pointBindings ?? []).map((binding) => ({
    id: binding.bindingId,
    label: `${binding.bindingId} (${binding.longitudePropertyId} / ${binding.latitudePropertyId})`
  }));
}

export function mapShapeBindingOptions(objectType: ObjectType | undefined) {
  return (objectType?.spatial?.shapeBindings ?? []).map((binding) => ({
    id: binding.bindingId,
    label: `${binding.bindingId} (${binding.propertyId})`
  }));
}

export function mapTrackBindingOptions(objectType: ObjectType | undefined) {
  return (objectType?.spatial?.trackBindings ?? []).map((binding) => ({
    id: binding.bindingId,
    label: `${binding.bindingId} (${binding.longitudeTimeSeriesPropertyId} / ${binding.latitudeTimeSeriesPropertyId})`
  }));
}

export function mapH3BindingOptions(objectType: ObjectType | undefined) {
  return (objectType?.spatial?.h3Bindings ?? []).map((binding) => ({
    id: binding.bindingId,
    label: `${binding.bindingId} (${binding.propertyId})`
  }));
}
