import type { CalculationOperator } from "#shared";
import type { PlatformMapChoroplethValueDefinition } from "#shared/map-choropleth";
import type { PlatformObjectAggregationMetric } from "#shared/objects";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { WorkshopMapGeometryDisplay } from "#shared/workshop";
import { FormGroup, HTMLSelect, InputGroup } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import { objectTypeDisplayName } from "../../../../shared/foundry-model";
import type { ObjectType } from "../../../../shared/types";
import {
  MapBindingSelect,
  MapPropertySelect,
  mapShapeBindingOptions
} from "./WorkshopMapConfigurationControls";

export function WorkshopMapChoroplethConfiguration({
  display,
  factObjectType,
  objectTypes,
  onChange
}: {
  display: WorkshopMapGeometryDisplay;
  factObjectType?: ObjectType;
  objectTypes: readonly ObjectType[];
  onChange: (updates: Partial<WorkshopMapGeometryDisplay>) => void;
}) {
  const i18n = useI18n();
  const regionTypes = objectTypes.filter((candidate) => (
    (candidate.properties ?? []).length > 0
    && (candidate.spatial?.shapeBindings ?? []).length > 0
  ));
  const regionType = regionTypes.find(
    (candidate) => candidate.id === display.regionObjectTypeId
  ) ?? regionTypes[0];
  const metric = primaryMetric(display.value);
  const regionNumericProperties = numericProperties(regionType);
  return <div className="workshop-canonical__map-display-fields">
    <MapPropertySelect
      label={i18n.t("map.choropleth.groupProperty")}
      objectType={factObjectType}
      value={display.regionPropertyId ?? ""}
      onChange={(regionPropertyId) => onChange({ regionPropertyId })}
    />
    <FormGroup label={i18n.t("map.choropleth.regionObjectType")}>
      <HTMLSelect
        disabled={!regionTypes.length}
        fill
        value={regionType?.id ?? ""}
        onChange={(event) => {
          const selected = regionTypes.find((candidate) => candidate.id === event.currentTarget.value);
          const identity = selected?.properties?.[0];
          const shape = selected?.spatial?.shapeBindings?.[0];
          if (!selected || !identity || !shape) return;
          const regionMetricProperty = numericProperties(selected)[0];
          onChange({
            regionObjectTypeId: selected.id,
            regionIdentityPropertyId: identity.id,
            regionShapeBindingId: shape.bindingId,
            ...(display.value?.kind === "expression" && regionMetricProperty
              ? { value: withRegionProperty(display.value, regionMetricProperty.id) }
              : {})
          });
        }}
      >
        {regionTypes.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {objectTypeDisplayName(candidate, i18n)}
          </option>
        ))}
      </HTMLSelect>
    </FormGroup>
    <MapPropertySelect
      label={i18n.t("map.choropleth.regionIdentity")}
      objectType={regionType}
      value={display.regionIdentityPropertyId ?? ""}
      onChange={(regionIdentityPropertyId) => onChange({ regionIdentityPropertyId })}
    />
    <MapBindingSelect
      label={i18n.t("map.shapeBinding")}
      options={mapShapeBindingOptions(regionType)}
      value={display.regionShapeBindingId ?? ""}
      onChange={(regionShapeBindingId) => onChange({ regionShapeBindingId })}
    />
    <FormGroup label={i18n.t("map.choropleth.valueMode")}>
      <HTMLSelect
        fill
        value={display.value?.kind ?? "standard"}
        onChange={(event) => {
          if (event.currentTarget.value === "standard") {
            onChange({ value: { kind: "standard", metric } });
            return;
          }
          const regionProperty = regionNumericProperties[0];
          if (regionProperty) onChange({
            value: simpleExpression(metric, regionProperty.id, "divide")
          });
        }}
      >
        <option value="standard">{i18n.t("map.choropleth.valueMode.standard")}</option>
        <option disabled={!regionNumericProperties.length} value="expression">
          {i18n.t("map.choropleth.valueMode.expression")}
        </option>
      </HTMLSelect>
    </FormGroup>
    <FormGroup label={i18n.t("map.choropleth.metric")}>
      <HTMLSelect
        fill
        value={metric.operation}
        onChange={(event) => {
          const operation = event.currentTarget.value as PlatformObjectAggregationMetric["operation"];
          const nextMetric: PlatformObjectAggregationMetric = operation === "count"
            ? { operation }
            : { operation, propertyId: metricProperties(factObjectType, operation)[0]?.id ?? "" };
          onChange({ value: withMetric(
            display.value ?? { kind: "standard", metric: { operation: "count" } },
            nextMetric
          ) });
        }}
      >
        {METRICS.map(({ operation, label }) => (
          <option key={operation} value={operation}>{i18n.t(label)}</option>
        ))}
      </HTMLSelect>
    </FormGroup>
    {metric.operation !== "count" ? <MapPropertySelect
      label={i18n.t("map.choropleth.metricProperty")}
      numericOnly={metric.operation !== "cardinality"}
      objectType={factObjectType}
      value={metric.propertyId ?? ""}
      onChange={(propertyId) => onChange({ value: withMetric(
        display.value ?? { kind: "standard", metric: { operation: "count" } },
        { operation: metric.operation, propertyId }
      ) })}
    /> : null}
    {display.value?.kind === "expression" ? <>
      <MapPropertySelect
        label={i18n.t("map.choropleth.regionMetricProperty")}
        numericOnly
        objectType={regionType}
        value={display.value.regionProperties[0]?.propertyId ?? ""}
        onChange={(propertyId) => onChange({ value: withRegionProperty(display.value!, propertyId) })}
      />
      <FormGroup label={i18n.t("map.choropleth.expressionOperator")}>
        <HTMLSelect
          fill
          value={expressionOperator(display.value)}
          onChange={(event) => onChange({
            value: withOperator(display.value!, event.currentTarget.value as CalculationOperator)
          })}
        >
          <option value="add">{i18n.t("map.choropleth.operator.add")}</option>
          <option value="subtract">{i18n.t("map.choropleth.operator.subtract")}</option>
          <option value="multiply">{i18n.t("map.choropleth.operator.multiply")}</option>
          <option value="divide">{i18n.t("map.choropleth.operator.divide")}</option>
        </HTMLSelect>
      </FormGroup>
    </> : null}
    {([
      ["startColor", "Start color", "#d6e4ff"],
      ["endColor", "End color", "#0f4c81"],
      ["noDataColor", "No-data color", "#d8e1e8"],
      ["strokeColor", "Stroke color", "#ffffff"]
    ] as const).map(([field, label, fallback]) => (
      <FormGroup key={field} label={label}>
        <InputGroup
          type="color"
          value={display[field] ?? fallback}
          onChange={(event) => onChange({ [field]: event.currentTarget.value })}
        />
      </FormGroup>
    ))}
  </div>;
}

function numericProperties(objectType: ObjectType | undefined) {
  return (objectType?.properties ?? []).filter((property) => ontologyPropertyTypeIsNumeric(property.type));
}

function metricProperties(objectType: ObjectType | undefined, operation: PlatformObjectAggregationMetric["operation"]) {
  return operation === "cardinality" ? objectType?.properties ?? [] : numericProperties(objectType);
}

function primaryMetric(value: PlatformMapChoroplethValueDefinition | undefined): PlatformObjectAggregationMetric {
  return value?.kind === "standard" ? value.metric : value?.aggregations[0]?.metric ?? { operation: "count" };
}

function withMetric(value: PlatformMapChoroplethValueDefinition, metric: PlatformObjectAggregationMetric): PlatformMapChoroplethValueDefinition {
  if (value.kind === "standard") return { ...value, metric };
  return { ...value, aggregations: value.aggregations.map((reference, index) => index === 0 ? { ...reference, metric } : reference) };
}

function withRegionProperty(value: PlatformMapChoroplethValueDefinition, propertyId: string): PlatformMapChoroplethValueDefinition {
  if (value.kind !== "expression") return value;
  return { ...value, regionProperties: value.regionProperties.length
    ? value.regionProperties.map((reference, index) => index === 0 ? { ...reference, propertyId } : reference)
    : [{ id: "regionValue", propertyId }] };
}

function expressionOperator(value: PlatformMapChoroplethValueDefinition): CalculationOperator {
  return value.kind === "expression" && value.expression.kind === "operator"
    && OPERATORS.has(value.expression.operator) ? value.expression.operator : "divide";
}

function withOperator(value: PlatformMapChoroplethValueDefinition, operator: CalculationOperator): PlatformMapChoroplethValueDefinition {
  if (value.kind !== "expression" || !OPERATORS.has(operator)) return value;
  return { ...value, expression: { kind: "operator", operator, args: [
    { kind: "input", path: `aggregations.${value.aggregations[0]?.id ?? "aggregate"}` },
    { kind: "input", path: `region.${value.regionProperties[0]?.id ?? "regionValue"}` }
  ] } };
}

function simpleExpression(metric: PlatformObjectAggregationMetric, regionPropertyId: string, operator: CalculationOperator): PlatformMapChoroplethValueDefinition {
  return { kind: "expression", aggregations: [{ id: "aggregate", metric }], regionProperties: [{ id: "regionValue", propertyId: regionPropertyId }], expression: { kind: "operator", operator, args: [
    { kind: "input", path: "aggregations.aggregate" },
    { kind: "input", path: "region.regionValue" }
  ] } };
}

const OPERATORS = new Set<CalculationOperator>(["add", "subtract", "multiply", "divide"]);
const METRICS = [
  { operation: "count", label: "map.choropleth.metric.count" },
  { operation: "sum", label: "map.choropleth.metric.sum" },
  { operation: "average", label: "map.choropleth.metric.average" },
  { operation: "min", label: "map.choropleth.metric.min" },
  { operation: "max", label: "map.choropleth.metric.max" },
  { operation: "cardinality", label: "map.choropleth.metric.cardinality" }
] as const;
