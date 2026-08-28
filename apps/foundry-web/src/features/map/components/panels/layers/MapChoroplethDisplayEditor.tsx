import { Button, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import type { CalculationOperator } from "#shared";
import type { PlatformObjectAggregationMetric } from "#shared/objects";
import { useMemo } from "react";
import { useI18n } from "../../../../../i18n/context";
import {
  objectTypeDisplayName,
  propertyDisplayName
} from "../../../../../shared/foundry-model";
import type { ObjectType } from "../../../../../shared/types";
import type {
  MapChoroplethDisplay,
  MapLayerState
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";

export type MapChoroplethDisplayEditorProps = {
  currentZoom: number;
  display: MapChoroplethDisplay;
  layer: MapLayerState;
  objectTypes: readonly ObjectType[];
  onChange: (patch: Partial<MapChoroplethDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
};

export function MapChoroplethDisplayEditor({
  currentZoom,
  display,
  layer,
  objectTypes,
  onChange,
  onRemove,
  removable
}: MapChoroplethDisplayEditorProps) {
  const i18n = useI18n();
  const regionTypes = useMemo(() => objectTypes.filter((candidate) => (
    (candidate.properties ?? []).length > 0
    && (candidate.spatial?.shapeBindings ?? []).length > 0
  )), [objectTypes]);
  const regionType = regionTypes.find(
    (candidate) => candidate.id === display.regionObjectTypeId
  ) ?? regionTypes[0];
  const metric = primaryChoroplethMetric(display.value);
  const metricProperties = choroplethMetricProperties(
    layer.objectType,
    metric.operation
  );
  const regionMetricProperties = regionType ? numericProperties(regionType) : [];
  const expressionOperator = choroplethExpressionOperator(display.value);
  const expressionValue = display.value.kind === "expression" ? display.value : undefined;

  return (
    <section className="map-application__layer-display">
      <header>
        <Icon icon="heat-grid" />
        <span>
          <strong>{i18n.t("map.display.choropleth")}</strong>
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
      <SelectField
        label={i18n.t("map.choropleth.groupProperty")}
        onChange={(regionPropertyId) => onChange({ regionPropertyId })}
        value={display.regionPropertyId}
        values={(layer.objectType.properties ?? []).map((property) => ({
          id: property.id,
          label: propertyDisplayName(property, i18n)
        }))}
      />
      <SelectField
        label={i18n.t("map.choropleth.regionObjectType")}
        onChange={(regionObjectTypeId) => {
          const selected = regionTypes.find((candidate) => candidate.id === regionObjectTypeId);
          const identity = selected?.properties?.[0];
          const binding = selected?.spatial?.shapeBindings?.[0];
          if (!selected || !identity || !binding) return;
          const expressionRegionPropertyId = numericProperties(selected)[0]?.id;
          if (display.value.kind === "expression" && !expressionRegionPropertyId) return;
          onChange({
            regionObjectTypeId,
            regionIdentityPropertyId: identity.id,
            regionShapeBindingId: binding.bindingId,
            ...(display.value.kind === "expression"
              ? {
                  value: withChoroplethRegionProperty(
                    display.value,
                    expressionRegionPropertyId
                  )
                }
              : {})
          });
        }}
        value={regionType?.id ?? ""}
        values={regionTypes.map((candidate) => ({
          id: candidate.id,
          label: objectTypeDisplayName(candidate, i18n)
        }))}
      />
      <SelectField
        label={i18n.t("map.choropleth.regionIdentity")}
        onChange={(regionIdentityPropertyId) => onChange({ regionIdentityPropertyId })}
        value={display.regionIdentityPropertyId}
        values={(regionType?.properties ?? []).map((property) => ({
          id: property.id,
          label: propertyDisplayName(property, i18n)
        }))}
      />
      <SelectField
        label={i18n.t("map.shapeBinding")}
        onChange={(regionShapeBindingId) => onChange({ regionShapeBindingId })}
        value={display.regionShapeBindingId}
        values={(regionType?.spatial?.shapeBindings ?? []).map((binding) => ({
          id: binding.bindingId,
          label: `${binding.bindingId} · ${binding.propertyId}`
        }))}
      />
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.choropleth.valueMode")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            if (event.currentTarget.value === "standard") {
              onChange({ value: { kind: "standard", metric } });
              return;
            }
            const regionPropertyId = regionMetricProperties[0]?.id;
            if (!regionPropertyId) return;
            onChange({ value: simpleChoroplethExpression(metric, regionPropertyId, "divide") });
          }}
          value={display.value.kind}
        >
          <option value="standard">{i18n.t("map.choropleth.valueMode.standard")}</option>
          <option disabled={!regionMetricProperties.length} value="expression">
            {i18n.t("map.choropleth.valueMode.expression")}
          </option>
        </HTMLSelect>
      </label>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.choropleth.metric")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const operation = event.currentTarget.value as PlatformObjectAggregationMetric["operation"];
            if (operation === "count") {
              onChange({ value: withChoroplethMetric(display.value, { operation }) });
              return;
            }
            const properties = choroplethMetricProperties(layer.objectType, operation);
            const currentPropertyId = metric.propertyId;
            const propertyId = properties.some((property) => property.id === currentPropertyId)
              ? currentPropertyId
              : properties[0]?.id;
            if (propertyId) {
              onChange({
                value: withChoroplethMetric(display.value, { operation, propertyId })
              });
            }
          }}
          value={metric.operation}
        >
          {choroplethMetricOptions.map((option) => (
            <option key={option.operation} value={option.operation}>
              {i18n.t(option.label)}
            </option>
          ))}
        </HTMLSelect>
      </label>
      {metric.operation !== "count" ? (
        <SelectField
          label={i18n.t("map.choropleth.metricProperty")}
          onChange={(propertyId) => onChange({
            value: withChoroplethMetric(display.value, {
              operation: metric.operation,
              propertyId
            })
          })}
          value={metric.propertyId ?? ""}
          values={metricProperties.map((property) => ({
            id: property.id,
            label: propertyDisplayName(property, i18n)
          }))}
        />
      ) : null}
      {expressionValue ? (
        <>
          <SelectField
            label={i18n.t("map.choropleth.regionMetricProperty")}
            onChange={(propertyId) => onChange({
              value: withChoroplethRegionProperty(expressionValue, propertyId)
            })}
            value={expressionValue.regionProperties[0]?.propertyId ?? ""}
            values={regionMetricProperties.map((property) => ({
              id: property.id,
              label: propertyDisplayName(property, i18n)
            }))}
          />
          <label className="map-application__layer-style-label">
            <span>{i18n.t("map.choropleth.expressionOperator")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onChange({
                value: withChoroplethExpressionOperator(
                  expressionValue,
                  event.currentTarget.value as CalculationOperator
                )
              })}
              value={expressionOperator}
            >
              <option value="add">{i18n.t("map.choropleth.operator.add")}</option>
              <option value="subtract">{i18n.t("map.choropleth.operator.subtract")}</option>
              <option value="multiply">{i18n.t("map.choropleth.operator.multiply")}</option>
              <option value="divide">{i18n.t("map.choropleth.operator.divide")}</option>
            </HTMLSelect>
          </label>
        </>
      ) : null}
      <div className="map-application__choropleth-colors">
        {([
          ["startColor", "map.choropleth.startColor"],
          ["endColor", "map.choropleth.endColor"],
          ["noDataColor", "map.choropleth.noDataColor"],
          ["strokeColor", "map.choropleth.strokeColor"]
        ] as const).map(([field, label]) => (
          <label key={field}>
            <span>{i18n.t(label)}</span>
            <input
              onChange={(event) => onChange({ [field]: event.currentTarget.value })}
              type="color"
              value={display[field]}
            />
          </label>
        ))}
      </div>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.lineWidth")}</span>
        <input
          max="20"
          min="1"
          onChange={(event) => onChange({ width: Number(event.currentTarget.value) })}
          step="1"
          type="range"
          value={display.width}
        />
      </label>
      <MapZoomRangeEditor
        currentZoom={currentZoom}
        onChange={(zoom) => onChange({ zoom })}
        value={display.zoom ?? { min: 0, max: 24 }}
      />
    </section>
  );
}

function SelectField(props: {
  label: string;
  value: string;
  values: Array<{ id: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="map-application__layer-style-label">
      <span>{props.label}</span>
      <HTMLSelect
        fill
        onChange={(event) => props.onChange(event.currentTarget.value)}
        value={props.value}
      >
        {props.values.map((value) => (
          <option key={value.id} value={value.id}>{value.label}</option>
        ))}
      </HTMLSelect>
    </label>
  );
}

function numericProperties(objectType: ObjectType) {
  return (objectType.properties ?? []).filter((property) => ontologyPropertyTypeIsNumeric(property.type));
}

export function choroplethMetricProperties(
  objectType: ObjectType,
  operation: PlatformObjectAggregationMetric["operation"]
) {
  return operation === "cardinality"
    ? objectType.properties ?? []
    : numericProperties(objectType);
}

function primaryChoroplethMetric(
  value: MapChoroplethDisplay["value"]
): PlatformObjectAggregationMetric {
  return value.kind === "standard"
    ? value.metric
    : value.aggregations[0]?.metric ?? { operation: "count" };
}

function withChoroplethMetric(
  value: MapChoroplethDisplay["value"],
  metric: PlatformObjectAggregationMetric
): MapChoroplethDisplay["value"] {
  if (value.kind === "standard") return { ...value, metric };
  return {
    ...value,
    aggregations: value.aggregations.map((reference, index) => (
      index === 0 ? { ...reference, metric } : reference
    ))
  };
}

function withChoroplethRegionProperty(
  value: Extract<MapChoroplethDisplay["value"], { kind: "expression" }>,
  propertyId: string | undefined
): MapChoroplethDisplay["value"] {
  if (!propertyId) return value;
  return {
    ...value,
    regionProperties: value.regionProperties.length
      ? value.regionProperties.map((reference, index) => (
          index === 0 ? { ...reference, propertyId } : reference
        ))
      : [{ id: "regionValue", propertyId }]
  };
}

function choroplethExpressionOperator(
  value: MapChoroplethDisplay["value"]
): CalculationOperator {
  if (
    value.kind === "expression"
    && value.expression.kind === "operator"
    && choroplethExpressionOperators.has(value.expression.operator)
  ) return value.expression.operator;
  return "divide";
}

function withChoroplethExpressionOperator(
  value: Extract<MapChoroplethDisplay["value"], { kind: "expression" }>,
  operator: CalculationOperator
): MapChoroplethDisplay["value"] {
  if (!choroplethExpressionOperators.has(operator)) return value;
  const args = value.expression.kind === "operator" && value.expression.args.length === 2
    ? value.expression.args
    : [
        { kind: "input" as const, path: `aggregations.${value.aggregations[0]?.id ?? "aggregate"}` },
        { kind: "input" as const, path: `region.${value.regionProperties[0]?.id ?? "regionValue"}` }
      ];
  return {
    ...value,
    expression: { kind: "operator", operator, args }
  };
}

function simpleChoroplethExpression(
  metric: PlatformObjectAggregationMetric,
  regionPropertyId: string,
  operator: CalculationOperator
): MapChoroplethDisplay["value"] {
  return {
    kind: "expression",
    aggregations: [{ id: "aggregate", metric }],
    regionProperties: [{ id: "regionValue", propertyId: regionPropertyId }],
    expression: {
      kind: "operator",
      operator,
      args: [
        { kind: "input", path: "aggregations.aggregate" },
        { kind: "input", path: "region.regionValue" }
      ]
    }
  };
}

const choroplethExpressionOperators = new Set<CalculationOperator>([
  "add",
  "subtract",
  "multiply",
  "divide"
]);

const choroplethMetricOptions = [
  { operation: "count", label: "map.choropleth.metric.count" },
  { operation: "sum", label: "map.choropleth.metric.sum" },
  { operation: "average", label: "map.choropleth.metric.average" },
  { operation: "min", label: "map.choropleth.metric.min" },
  { operation: "max", label: "map.choropleth.metric.max" },
  { operation: "cardinality", label: "map.choropleth.metric.cardinality" }
] as const;
