import { Button, FormGroup, HTMLSelect, InputGroup, NumericInput, Switch, TextArea } from "@blueprintjs/core";
import "../../../../../styles/vendor/blueprint-deferred-forms.scss";
import { type ChangeEvent, useEffect, useState } from "react";
import type {
  PlatformObjectAggregationGroupBy,
  PlatformObjectAggregationMetric
} from "#shared/objects";
import type { LogicBlockDefinition, LogicParameterDefinition } from "../../../../../shared/types";
import type { OntologyRegistryResponse } from "../../../../../shared/types";
import { useI18n } from "../../../../../i18n/context";

export function QueryObjectsConfigurationEditor({
  block,
  disabled,
  ontology,
  onUpdate
}: {
  block: LogicBlockDefinition;
  disabled: boolean;
  ontology?: OntologyRegistryResponse | null;
  onUpdate: (
    blockId: string,
    blockPatch: Partial<LogicBlockDefinition>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => void;
}) {
  const i18n = useI18n();
  const query = block.objectQuery;
  const [filterDraft, setFilterDraft] = useState(() =>
    query?.filterExpression ? JSON.stringify(query.filterExpression, null, 2) : "");
  const [filterError, setFilterError] = useState("");
  useEffect(() => {
    setFilterDraft(query?.filterExpression ? JSON.stringify(query.filterExpression, null, 2) : "");
    setFilterError("");
  }, [query?.filterExpression]);
  if (!query) return null;
  const objectType = ontology?.objectTypes.find((candidate) => candidate.id === query.objectTypeId);
  const propertyOptions = objectType?.properties ?? [];
  const linkOptions = (ontology?.links ?? []).filter((link) =>
    link.implemented && (
      query.searchAround?.direction === "incoming"
        ? link.from === query.objectTypeId
        : link.to === query.objectTypeId
    )
  );
  const aggregation = query.aggregation ?? {
    groupBy: { kind: "values" as const, propertyId: "", selection: "top" as const },
    metric: { operation: "count" as const }
  };
  const groupBy = aggregation.groupBy;
  const valueGroupBy = groupBy?.kind === "values" ? groupBy : undefined;
  const rangeGroupBy = groupBy?.kind === "ranges" ? groupBy : undefined;

  const update = (
    patch: Partial<typeof query>,
    outputPatch?: Partial<LogicParameterDefinition>
  ) => onUpdate(block.id, { objectQuery: { ...query, ...patch } }, outputPatch);
  const updateOrder = (
    index: number,
    patch: Partial<NonNullable<typeof query.orderBy>[number]>
  ) => update({
    orderBy: (query.orderBy ?? []).map((order, orderIndex) =>
      orderIndex === index ? { ...order, ...patch } : order
    )
  });
  const commitFilter = () => {
    if (!filterDraft.trim()) {
      setFilterError("");
      update({ filterExpression: undefined });
      return;
    }
    try {
      const parsed = JSON.parse(filterDraft) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setFilterError(i18n.t("logic.queryObjectsConfig.filterMustBeObject"));
        return;
      }
      setFilterError("");
      update({ filterExpression: parsed as typeof query.filterExpression });
    } catch (error) {
      setFilterError(error instanceof Error ? error.message : i18n.t("logic.queryObjectsConfig.invalidFilter"));
    }
  };

  return (
    <div className="logic-builder-query-objects-configuration">
      <FormGroup label={i18n.t("logic.queryObjectsConfig.objectType")}>
        <HTMLSelect
          aria-label={i18n.t("logic.queryObjectsConfig.objectType")}
          disabled={disabled}
          fill
          value={query.objectTypeId}
          onChange={(event) => update(
            { objectTypeId: event.currentTarget.value, searchAround: undefined, orderBy: undefined, filterExpression: undefined },
            { objectTypeId: event.currentTarget.value }
          )}
        >
          <option value="">{i18n.t("logic.queryObjectsConfig.selectObjectType")}</option>
          {unknownOption(query.objectTypeId, ontology?.objectTypes.map((candidate) => candidate.id) ?? [], i18n.t("logic.queryObjectsConfig.unavailable"))}
          {(ontology?.objectTypes ?? []).map((candidate) => (
            <option key={candidate.id} value={candidate.id}>{ontologyLabel(candidate.label, candidate.id)}</option>
          ))}
        </HTMLSelect>
      </FormGroup>
      {query.resultMode !== "aggregation" ? (
        <Switch
          checked={Boolean(query.searchAround)}
          disabled={disabled}
          label={i18n.t("logic.queryObjectsConfig.searchAround")}
          onChange={(event) => update({
            searchAround: event.currentTarget.checked
              ? {
                  sourceRef: "",
                  linkTypeId: "",
                  direction: "outgoing",
                  sourceLimit: 25
                }
              : undefined
          })}
        />
      ) : null}
      {query.searchAround ? (
        <div className="logic-builder-query-objects-search-around">
          <FormGroup label={i18n.t("logic.queryObjectsConfig.sourceObjectSet")}>
            <InputGroup
          aria-label={i18n.t("logic.queryObjectsConfig.sourceObjectSet")}
              disabled={disabled}
              placeholder={i18n.t("logic.queryObjectsConfig.sourcePlaceholder")}
              value={query.searchAround.sourceRef}
              onChange={(event) => update({
                searchAround: {
                  ...query.searchAround!,
                  sourceRef: event.currentTarget.value
                }
              })}
            />
          </FormGroup>
          <FormGroup label={i18n.t("logic.queryObjectsConfig.linkType")}>
            <HTMLSelect
              aria-label={i18n.t("logic.queryObjectsConfig.linkType")}
              disabled={disabled}
              fill
              value={query.searchAround.linkTypeId}
              onChange={(event) => update({
                searchAround: {
                  ...query.searchAround!,
                  linkTypeId: event.currentTarget.value
                }
              })}
            >
              <option value="">{i18n.t("logic.queryObjectsConfig.selectLink")}</option>
              {unknownOption(query.searchAround.linkTypeId, linkOptions.map((link) => link.id), i18n.t("logic.queryObjectsConfig.unavailable"))}
              {linkOptions.map((link) => (
                <option key={link.id} value={link.id}>{ontologyLabel(link.label, link.id)}</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("logic.queryObjectsConfig.direction")}>
            <HTMLSelect
              aria-label={i18n.t("logic.queryObjectsConfig.direction")}
              disabled={disabled}
              fill
              value={query.searchAround.direction}
              onChange={(event) => update({
                searchAround: {
                  ...query.searchAround!,
                  direction: event.currentTarget.value as "outgoing" | "incoming"
                }
              })}
            >
              <option value="outgoing">{i18n.t("logic.queryObjectsConfig.outgoing")}</option>
              <option value="incoming">{i18n.t("logic.queryObjectsConfig.incoming")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup helperText={i18n.t("logic.queryObjectsConfig.sourceLimitHelp")} label={i18n.t("logic.queryObjectsConfig.sourceLimit")}>
            <NumericInput
              aria-label={i18n.t("logic.queryObjectsConfig.sourceLimit")}
              disabled={disabled}
              fill
              min={1}
              max={100}
              value={query.searchAround.sourceLimit}
              onValueChange={(sourceLimit) => update({
                searchAround: { ...query.searchAround!, sourceLimit }
              })}
            />
          </FormGroup>
        </div>
      ) : null}
      <FormGroup label={i18n.t("logic.queryObjectsConfig.result")}>
        <HTMLSelect
          aria-label={i18n.t("logic.queryObjectsConfig.result")}
          disabled={disabled}
          fill
          value={query.resultMode}
          onChange={(event) => {
            const resultMode = event.currentTarget.value as typeof query.resultMode;
            update({
              resultMode,
              aggregation: resultMode === "aggregation"
                ? aggregation
                : undefined,
              ...(resultMode === "aggregation" ? { searchAround: undefined, orderBy: undefined } : {})
            }, { type: resultMode === "records" ? "object_set" : "object" });
          }}
        >
          <option value="records">{i18n.t("logic.queryObjectsConfig.resultRecords")}</option>
          <option value="first">{i18n.t("logic.queryObjectsConfig.resultFirst")}</option>
          <option value="aggregation">{i18n.t("logic.queryObjectsConfig.resultAggregation")}</option>
        </HTMLSelect>
      </FormGroup>
      {query.resultMode === "aggregation" ? (
        <div className="logic-builder-query-objects-aggregation">
          <FormGroup label={i18n.t("logic.queryObjectsConfig.groupMode")}>
            <HTMLSelect
              aria-label={i18n.t("logic.queryObjectsConfig.groupMode")}
              disabled={disabled}
              fill
              value={groupBy?.kind ?? "scalar"}
              onChange={(event) => {
                const mode = event.currentTarget.value;
                update({
                  aggregation: mode === "scalar"
                    ? { ...aggregation, groupBy: undefined, segmentBy: undefined }
                    : {
                        ...aggregation,
                        groupBy: defaultObjectAggregationGrouping(
                          mode,
                          groupBy?.propertyId ?? "",
                          valueGroupBy?.selection
                        )
                      }
                }, {
                  type: mode === "scalar"
                    ? objectAggregationScalarOutputType(aggregation.metric)
                    : "object"
                });
              }}
            >
              <option value="scalar">{i18n.t("logic.queryObjectsConfig.scalarMetric")}</option>
              <option value="values">{i18n.t("logic.queryObjectsConfig.values")}</option>
              <option value="ranges">{i18n.t("logic.queryObjectsConfig.numericRanges")}</option>
              <option value="fixed_width">{i18n.t("logic.queryObjectsConfig.numericFixedWidth")}</option>
              <option value="temporal">{i18n.t("logic.queryObjectsConfig.dateOrTimestamp")}</option>
            </HTMLSelect>
          </FormGroup>
          {groupBy ? (
            <FormGroup helperText={i18n.t("logic.queryObjectsConfig.groupPropertyHelp")} label={i18n.t("logic.queryObjectsConfig.groupProperty")}>
              <OntologyPropertySelect
                aria-label={i18n.t("logic.queryObjectsConfig.groupProperty")}
                disabled={disabled}
                properties={propertyOptions}
                value={groupBy.propertyId}
                onChange={(event) => update({
                  aggregation: {
                    ...aggregation,
                    groupBy: { ...groupBy, propertyId: event.currentTarget.value }
                  }
                })}
              />
            </FormGroup>
          ) : null}
          {valueGroupBy ? (
            <FormGroup
              helperText={i18n.t("logic.queryObjectsConfig.valueSelectionHelp")}
              label={i18n.t("logic.queryObjectsConfig.valueSelection")}
            >
              <HTMLSelect
                aria-label={i18n.t("logic.queryObjectsConfig.valueSelection")}
                disabled={disabled}
                fill
                value={valueGroupBy.selection}
                onChange={(event) => update({
                  aggregation: {
                    ...aggregation,
                    groupBy: {
                      ...valueGroupBy,
                      selection: event.currentTarget.value as "top" | "exact"
                    }
                  }
                })}
              >
                <option value="top">{i18n.t("logic.queryObjectsConfig.topValues")}</option>
                <option value="exact">{i18n.t("logic.queryObjectsConfig.exactValues")}</option>
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {rangeGroupBy ? (
            <FormGroup helperText={i18n.t("logic.queryObjectsConfig.rangesHelp")} label={i18n.t("logic.queryObjectsConfig.ranges")}>
              <div className="logic-builder-query-objects-ranges">
                {rangeGroupBy.ranges.map((range, index) => (
                  <div className="logic-builder-query-objects-range-row" key={index}>
                    <NumericInput
                      aria-label={i18n.t("logic.queryObjectsConfig.rangeMinimum", { index: index + 1 })}
                      disabled={disabled}
                      fill
                      value={range.min}
                      onValueChange={(min) => update({
                        aggregation: {
                          ...aggregation,
                          groupBy: {
                            ...rangeGroupBy,
                            ranges: rangeGroupBy.ranges.map((candidate, rangeIndex) =>
                              rangeIndex === index ? { ...candidate, min } : candidate)
                          }
                        }
                      })}
                    />
                    <NumericInput
                      aria-label={i18n.t("logic.queryObjectsConfig.rangeMaximum", { index: index + 1 })}
                      disabled={disabled}
                      fill
                      value={range.max}
                      onValueChange={(max) => update({
                        aggregation: {
                          ...aggregation,
                          groupBy: {
                            ...rangeGroupBy,
                            ranges: rangeGroupBy.ranges.map((candidate, rangeIndex) =>
                              rangeIndex === index ? { ...candidate, max } : candidate)
                          }
                        }
                      })}
                    />
                    <InputGroup
                      aria-label={i18n.t("logic.queryObjectsConfig.rangeLabel", { index: index + 1 })}
                      disabled={disabled}
                      placeholder={i18n.t("logic.queryObjectsConfig.optionalLabel")}
                      value={range.label ?? ""}
                      onChange={(event) => update({
                        aggregation: {
                          ...aggregation,
                          groupBy: {
                            ...rangeGroupBy,
                            ranges: rangeGroupBy.ranges.map((candidate, rangeIndex) =>
                              rangeIndex === index
                                ? { ...candidate, label: event.currentTarget.value || undefined }
                                : candidate)
                          }
                        }
                      })}
                    />
                    <Button
                      aria-label={i18n.t("logic.queryObjectsConfig.removeRange", { index: index + 1 })}
                      disabled={disabled || rangeGroupBy.ranges.length === 1}
                      icon="trash"
                      minimal
                      onClick={() => update({
                        aggregation: {
                          ...aggregation,
                          groupBy: {
                            ...rangeGroupBy,
                            ranges: rangeGroupBy.ranges.filter((_, rangeIndex) => rangeIndex !== index)
                          }
                        }
                      })}
                    />
                  </div>
                ))}
                <Button
                  disabled={disabled || rangeGroupBy.ranges.length >= 100}
                  icon="add"
                  minimal
                  text={i18n.t("logic.queryObjectsConfig.addRange")}
                  onClick={() => {
                    const last = rangeGroupBy.ranges.at(-1);
                    const min = last?.max ?? 0;
                    update({
                      aggregation: {
                        ...aggregation,
                        groupBy: {
                          ...rangeGroupBy,
                          ranges: [...rangeGroupBy.ranges, { min, max: min + 1 }]
                        }
                      }
                    });
                  }}
                />
              </div>
            </FormGroup>
          ) : null}
          {groupBy?.kind === "fixed_width" || groupBy?.kind === "temporal" ? (
            <ComputedAggregationGroupingFields
              disabled={disabled}
              grouping={groupBy}
              labelPrefix="Group"
              onChange={(nextGroupBy) => update({
                aggregation: { ...aggregation, groupBy: nextGroupBy }
              })}
            />
          ) : null}
          <FormGroup label={i18n.t("logic.queryObjectsConfig.metric")}>
            <HTMLSelect
              aria-label={i18n.t("logic.queryObjectsConfig.metric")}
              disabled={disabled}
              fill
              value={aggregation.metric.operation}
              onChange={(event) => {
                const operation = event.currentTarget.value as typeof aggregation.metric.operation;
                const metric = operation === "count"
                  ? { operation }
                  : operation === "cardinality"
                    ? { operation, propertyId: aggregation.metric.propertyId ?? "" }
                    : operation === "sum"
                      ? {
                          operation,
                          propertyId: aggregation.metric.propertyId ?? "",
                          valueType: "number" as const
                        }
                      : {
                          operation,
                          propertyId: aggregation.metric.propertyId ?? "",
                          valueType: aggregation.metric.valueType ?? "number"
                        };
                update({
                  aggregation: {
                    ...aggregation,
                    metric
                  }
                }, groupBy ? undefined : { type: objectAggregationScalarOutputType(metric) });
              }}
            >
              <option value="count">{i18n.t("logic.queryObjectsConfig.count")}</option>
              <option value="sum">{i18n.t("logic.queryObjectsConfig.sum")}</option>
              <option value="average">{i18n.t("logic.queryObjectsConfig.average")}</option>
              <option value="min">{i18n.t("logic.queryObjectsConfig.minimum")}</option>
              <option value="max">{i18n.t("logic.queryObjectsConfig.maximum")}</option>
              <option value="cardinality">{i18n.t("logic.queryObjectsConfig.cardinality")}</option>
            </HTMLSelect>
          </FormGroup>
          {aggregation.metric.operation !== "count" ? (
            <FormGroup label={i18n.t("logic.queryObjectsConfig.metricProperty")}>
              <OntologyPropertySelect
                aria-label={i18n.t("logic.queryObjectsConfig.metricProperty")}
                disabled={disabled}
                properties={propertyOptions}
                value={aggregation.metric.propertyId ?? ""}
                onChange={(event) => update({
                  aggregation: {
                    ...aggregation,
                    metric: { ...aggregation.metric, propertyId: event.currentTarget.value }
                  }
                })}
              />
            </FormGroup>
          ) : null}
          {["average", "min", "max"].includes(aggregation.metric.operation) ? (
            <FormGroup
              helperText={i18n.t("logic.queryObjectsConfig.metricValueTypeHelp")}
              label={i18n.t("logic.queryObjectsConfig.metricValueType")}
            >
              <HTMLSelect
                aria-label={i18n.t("logic.queryObjectsConfig.metricValueType")}
                disabled={disabled}
                fill
                value={aggregation.metric.valueType ?? "number"}
                onChange={(event) => {
                  const valueType = event.currentTarget.value as "number" | "date" | "timestamp";
                  const metric = { ...aggregation.metric, valueType };
                  update({
                    aggregation: { ...aggregation, metric }
                  }, groupBy ? undefined : { type: objectAggregationScalarOutputType(metric) });
                }}
              >
                <option value="number">{i18n.t("logic.queryObjectsConfig.number")}</option>
                <option value="date">{i18n.t("logic.queryObjectsConfig.date")}</option>
                <option value="timestamp">{i18n.t("logic.queryObjectsConfig.timestamp")}</option>
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {groupBy ? (
            <>
              <Switch
                checked={Boolean(aggregation.segmentBy)}
                disabled={disabled}
                label={i18n.t("logic.queryObjectsConfig.segmentBySecondProperty")}
                onChange={(event) => update({
                  aggregation: {
                    ...aggregation,
                    segmentBy: event.currentTarget.checked
                      ? { kind: "values", propertyId: "", selection: "top" }
                      : undefined
                  }
                })}
              />
              {aggregation.segmentBy ? (
                <AggregationSegmentEditor
                  disabled={disabled}
                  grouping={aggregation.segmentBy}
                  properties={propertyOptions}
                  onChange={(segmentBy) => update({
                    aggregation: { ...aggregation, segmentBy }
                  })}
                />
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      {query.resultMode !== "aggregation" || groupBy ? (
        <FormGroup label={i18n.t(query.resultMode === "aggregation" ? "logic.queryObjectsConfig.bucketLimit" : "logic.queryObjectsConfig.resultLimit")}>
          <NumericInput
            aria-label={i18n.t(query.resultMode === "aggregation" ? "logic.queryObjectsConfig.bucketLimit" : "logic.queryObjectsConfig.resultLimit")}
            disabled={disabled}
            fill
            min={query.resultMode === "aggregation" ? 0 : 1}
            max={10_000}
            value={query.limit}
            onValueChange={(limit) => update({ limit })}
          />
        </FormGroup>
      ) : null}
      {query.resultMode !== "aggregation" ? (
        <FormGroup label={i18n.t("logic.queryObjectsConfig.scanLimit")}>
          <NumericInput
            aria-label={i18n.t("logic.queryObjectsConfig.scanLimit")}
            disabled={disabled}
            fill
            min={query.limit}
            max={10_000}
            value={query.scanLimit ?? query.limit}
            onValueChange={(scanLimit) => update({ scanLimit })}
          />
        </FormGroup>
      ) : null}
      {query.resultMode !== "aggregation" ? (
        <FormGroup helperText={i18n.t("logic.queryObjectsConfig.orderHelp")} label={i18n.t("logic.queryObjectsConfig.orderBy")}>
        <div className="logic-builder-query-objects-order">
          {(query.orderBy ?? []).map((order, index) => (
            <div className="logic-builder-query-objects-order-row" key={`${index}-${order.propertyPath}`}>
              <OntologyPropertySelect
                aria-label={i18n.t("logic.queryObjectsConfig.orderProperty", { index: index + 1 })}
                disabled={disabled}
                includeRecordFields
                properties={propertyOptions}
                value={order.propertyPath}
                onChange={(event) => updateOrder(index, { propertyPath: event.currentTarget.value })}
              />
              <HTMLSelect
                aria-label={i18n.t("logic.queryObjectsConfig.orderDirection", { index: index + 1 })}
                disabled={disabled}
                value={order.direction}
                onChange={(event) => updateOrder(index, {
                  direction: event.currentTarget.value as "ascending" | "descending"
                })}
              >
                <option value="ascending">{i18n.t("logic.queryObjectsConfig.ascending")}</option>
                <option value="descending">{i18n.t("logic.queryObjectsConfig.descending")}</option>
              </HTMLSelect>
              <HTMLSelect
                aria-label={i18n.t("logic.queryObjectsConfig.orderNulls", { index: index + 1 })}
                disabled={disabled}
                value={order.nulls ?? "last"}
                onChange={(event) => updateOrder(index, {
                  nulls: event.currentTarget.value as "first" | "last"
                })}
              >
                <option value="first">{i18n.t("logic.queryObjectsConfig.nullsFirst")}</option>
                <option value="last">{i18n.t("logic.queryObjectsConfig.nullsLast")}</option>
              </HTMLSelect>
              <Button
                aria-label={i18n.t("logic.queryObjectsConfig.removeOrder", { index: index + 1 })}
                disabled={disabled}
                icon="trash"
                minimal
                onClick={() => update({
                  orderBy: (query.orderBy ?? []).filter((_, orderIndex) => orderIndex !== index)
                })}
              />
            </div>
          ))}
          <Button
            disabled={disabled || (query.orderBy?.length ?? 0) >= 4}
            icon="add"
            minimal
            onClick={() => update({
              orderBy: [
                ...(query.orderBy ?? []),
                { propertyPath: "", direction: "ascending", nulls: "last" }
              ]
            })}
            text={i18n.t("logic.queryObjectsConfig.addOrder")}
          />
        </div>
        </FormGroup>
      ) : null}
      <FormGroup
        helperText={filterError || i18n.t("logic.queryObjectsConfig.filterHelp")}
        intent={filterError ? "danger" : "none"}
        label={i18n.t("logic.queryObjectsConfig.filterExpression")}
      >
        <TextArea
          aria-label={i18n.t("logic.queryObjectsConfig.filterExpression")}
          className="logic-builder-query-objects-filter-expression"
          disabled={disabled}
          fill
          placeholder={'{"kind":"property","propertyId":"status","operator":"equals","value":"active"}'}
          value={filterDraft}
          onBlur={commitFilter}
          onChange={(event) => setFilterDraft(event.currentTarget.value)}
        />
      </FormGroup>
    </div>
  );
}

function objectAggregationScalarOutputType(
  metric: PlatformObjectAggregationMetric
): "number" | "date" | "timestamp" {
  return ["average", "min", "max"].includes(metric.operation)
    ? metric.valueType ?? "number"
    : "number";
}

function AggregationSegmentEditor({
  disabled,
  grouping,
  properties,
  onChange
}: {
  disabled: boolean;
  grouping: PlatformObjectAggregationGroupBy;
  properties: OntologyRegistryResponse["objectTypes"][number]["properties"];
  onChange: (grouping: PlatformObjectAggregationGroupBy) => void;
}) {
  const i18n = useI18n();
  const valueGrouping = grouping.kind === "values" ? grouping : undefined;
  const rangeGrouping = grouping.kind === "ranges" ? grouping : undefined;
  const ranges = rangeGrouping?.ranges;
  return (
    <div className="logic-builder-query-objects-segment">
      <FormGroup label={i18n.t("logic.queryObjectsConfig.segmentMode")}>
        <HTMLSelect
          aria-label={i18n.t("logic.queryObjectsConfig.segmentMode")}
          disabled={disabled}
          fill
          value={grouping.kind}
          onChange={(event) => onChange(defaultObjectAggregationGrouping(
            event.currentTarget.value,
            grouping.propertyId,
            grouping.kind === "values" ? grouping.selection : undefined
          ))}
        >
          <option value="values">{i18n.t("logic.queryObjectsConfig.values")}</option>
          <option value="ranges">{i18n.t("logic.queryObjectsConfig.numericRanges")}</option>
          <option value="fixed_width">{i18n.t("logic.queryObjectsConfig.numericFixedWidth")}</option>
          <option value="temporal">{i18n.t("logic.queryObjectsConfig.dateOrTimestamp")}</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={i18n.t("logic.queryObjectsConfig.segmentProperty")}>
        <OntologyPropertySelect
          aria-label={i18n.t("logic.queryObjectsConfig.segmentProperty")}
          disabled={disabled}
          properties={properties}
          value={grouping.propertyId}
          onChange={(event) => onChange({ ...grouping, propertyId: event.currentTarget.value })}
        />
      </FormGroup>
      {valueGrouping ? (
        <FormGroup label={i18n.t("logic.queryObjectsConfig.segmentValueSelection")}>
          <HTMLSelect
            aria-label={i18n.t("logic.queryObjectsConfig.segmentValueSelection")}
            disabled={disabled}
            fill
            value={valueGrouping.selection}
            onChange={(event) => onChange({
              ...valueGrouping,
              selection: event.currentTarget.value as "top" | "exact"
            })}
          >
            <option value="top">{i18n.t("logic.queryObjectsConfig.topValues")}</option>
            <option value="exact">{i18n.t("logic.queryObjectsConfig.exactValues")}</option>
          </HTMLSelect>
        </FormGroup>
      ) : null}
      {ranges ? (
        <FormGroup label={i18n.t("logic.queryObjectsConfig.segmentRanges")}>
          <div className="logic-builder-query-objects-ranges">
            {ranges.map((range, index) => (
              <div className="logic-builder-query-objects-range-row" key={index}>
                <NumericInput
                  aria-label={i18n.t("logic.queryObjectsConfig.segmentRangeMinimum", { index: index + 1 })}
                  disabled={disabled}
                  fill
                  value={range.min}
                  onValueChange={(min) => onChange({
                    ...rangeGrouping!,
                    ranges: ranges.map((candidate, rangeIndex) =>
                      rangeIndex === index ? { ...candidate, min } : candidate)
                  })}
                />
                <NumericInput
                  aria-label={i18n.t("logic.queryObjectsConfig.segmentRangeMaximum", { index: index + 1 })}
                  disabled={disabled}
                  fill
                  value={range.max}
                  onValueChange={(max) => onChange({
                    ...rangeGrouping!,
                    ranges: ranges.map((candidate, rangeIndex) =>
                      rangeIndex === index ? { ...candidate, max } : candidate)
                  })}
                />
                <InputGroup
                  aria-label={i18n.t("logic.queryObjectsConfig.segmentRangeLabel", { index: index + 1 })}
                  disabled={disabled}
                  placeholder={i18n.t("logic.queryObjectsConfig.optionalLabel")}
                  value={range.label ?? ""}
                  onChange={(event) => onChange({
                    ...rangeGrouping!,
                    ranges: ranges.map((candidate, rangeIndex) =>
                      rangeIndex === index
                        ? { ...candidate, label: event.currentTarget.value || undefined }
                        : candidate)
                  })}
                />
                <Button
                  aria-label={i18n.t("logic.queryObjectsConfig.removeSegmentRange", { index: index + 1 })}
                  disabled={disabled || ranges.length === 1}
                  icon="trash"
                  minimal
                  onClick={() => onChange({
                    ...rangeGrouping!,
                    ranges: ranges.filter((_, rangeIndex) => rangeIndex !== index)
                  })}
                />
              </div>
            ))}
            <Button
              disabled={disabled || ranges.length >= 100}
              icon="add"
              minimal
              text={i18n.t("logic.queryObjectsConfig.addSegmentRange")}
              onClick={() => {
                const min = ranges.at(-1)?.max ?? 0;
                onChange({ ...rangeGrouping!, ranges: [...ranges, { min, max: min + 1 }] });
              }}
            />
          </div>
        </FormGroup>
      ) : null}
      {grouping.kind === "fixed_width" || grouping.kind === "temporal" ? (
        <ComputedAggregationGroupingFields
          disabled={disabled}
          grouping={grouping}
          labelPrefix="Segment"
          onChange={onChange}
        />
      ) : null}
    </div>
  );
}

function OntologyPropertySelect({
  "aria-label": ariaLabel,
  disabled,
  includeRecordFields = false,
  properties,
  value,
  onChange
}: {
  "aria-label": string;
  disabled: boolean;
  includeRecordFields?: boolean;
  properties: OntologyRegistryResponse["objectTypes"][number]["properties"];
  value: string;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
}) {
  const i18n = useI18n();
  const values = [
    ...(includeRecordFields ? ["objectId", "displayName", "updatedAt"] : []),
    ...properties.map((property) => property.id)
  ];
  return (
    <HTMLSelect aria-label={ariaLabel} disabled={disabled} fill value={value} onChange={onChange}>
      <option value="">{i18n.t("logic.queryObjectsConfig.selectProperty")}</option>
      {unknownOption(value, values, i18n.t("logic.queryObjectsConfig.unavailable"))}
      {includeRecordFields ? (
        <optgroup label={i18n.t("logic.queryObjectsConfig.recordFields")}>
          <option value="objectId">{i18n.t("logic.queryObjectsConfig.objectId")}</option>
          <option value="displayName">{i18n.t("logic.queryObjectsConfig.displayName")}</option>
          <option value="updatedAt">{i18n.t("logic.queryObjectsConfig.updatedAt")}</option>
        </optgroup>
      ) : null}
      <optgroup label={i18n.t("logic.queryObjectsConfig.ontologyProperties")}>
        {properties.map((property) => (
          <option key={property.id} value={property.id}>{ontologyLabel(property.label, property.id)}</option>
        ))}
      </optgroup>
    </HTMLSelect>
  );
}

function unknownOption(value: string, available: readonly string[], unavailable: string) {
  return value && !available.includes(value)
    ? <option value={value}>{value} ({unavailable})</option>
    : null;
}

function ontologyLabel(
  label: string | { default: string; translations?: Record<string, string> },
  fallback: string
): string {
  if (typeof label === "string") return label || fallback;
  return label.default || label.translations?.en || label.translations?.zh || fallback;
}

function defaultObjectAggregationGrouping(
  mode: string,
  propertyId: string,
  selection: "top" | "exact" = "top"
): PlatformObjectAggregationGroupBy {
  if (mode === "ranges") {
    return { kind: "ranges", propertyId, ranges: [{ min: 0, max: 1 }] };
  }
  if (mode === "fixed_width") {
    return { kind: "fixed_width", propertyId, width: 1 };
  }
  if (mode === "temporal") {
    return { kind: "temporal", propertyId, valueType: "timestamp", unit: "day" };
  }
  return { kind: "values", propertyId, selection };
}

function ComputedAggregationGroupingFields({
  disabled,
  grouping,
  labelPrefix,
  onChange
}: {
  disabled: boolean;
  grouping: Extract<PlatformObjectAggregationGroupBy, { kind: "fixed_width" | "temporal" }>;
  labelPrefix: "Group" | "Segment";
  onChange: (grouping: PlatformObjectAggregationGroupBy) => void;
}) {
  const i18n = useI18n();
  if (grouping.kind === "fixed_width") {
    return (
      <FormGroup
        helperText={i18n.t("logic.queryObjectsConfig.widthHelp")}
        label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupWidth" : "logic.queryObjectsConfig.segmentWidth")}
      >
        <NumericInput
          aria-label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupWidth" : "logic.queryObjectsConfig.segmentWidth")}
          disabled={disabled}
          fill
          min={Number.EPSILON}
          value={grouping.width}
          onValueChange={(width) => onChange({ ...grouping, width })}
        />
      </FormGroup>
    );
  }
  const units = grouping.valueType === "date"
    ? ["year", "quarter", "month", "week", "day"] as const
    : ["year", "quarter", "month", "week", "day", "hour", "minute", "second"] as const;
  const supportsSize = ["day", "hour", "minute", "second"].includes(grouping.unit);
  return (
    <>
      <FormGroup label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupTemporalType" : "logic.queryObjectsConfig.segmentTemporalType")}>
        <HTMLSelect
          aria-label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupTemporalType" : "logic.queryObjectsConfig.segmentTemporalType")}
          disabled={disabled}
          fill
          value={grouping.valueType}
          onChange={(event) => {
            const valueType = event.currentTarget.value as "date" | "timestamp";
            const unit = valueType === "date"
              && ["hour", "minute", "second"].includes(grouping.unit)
              ? "day"
              : grouping.unit;
            onChange({ ...grouping, valueType, unit });
          }}
        >
          <option value="date">{i18n.t("logic.queryObjectsConfig.date")}</option>
          <option value="timestamp">{i18n.t("logic.queryObjectsConfig.timestamp")}</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupTemporalUnit" : "logic.queryObjectsConfig.segmentTemporalUnit")}>
        <HTMLSelect
          aria-label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupTemporalUnit" : "logic.queryObjectsConfig.segmentTemporalUnit")}
          disabled={disabled}
          fill
          value={grouping.unit}
          onChange={(event) => onChange({
            ...grouping,
            unit: event.currentTarget.value as typeof grouping.unit,
            size: undefined
          })}
        >
          {units.map((unit) => <option key={unit} value={unit}>{i18n.t(`logic.queryObjectsConfig.unit.${unit}`)}</option>)}
        </HTMLSelect>
      </FormGroup>
      {supportsSize ? (
        <FormGroup helperText={i18n.t("logic.queryObjectsConfig.bucketSizeHelp")} label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupBucketSize" : "logic.queryObjectsConfig.segmentBucketSize")}>
          <NumericInput
            aria-label={i18n.t(labelPrefix === "Group" ? "logic.queryObjectsConfig.groupBucketSize" : "logic.queryObjectsConfig.segmentBucketSize")}
            disabled={disabled}
            fill
            min={1}
            max={10_000}
            value={grouping.size ?? 1}
            onValueChange={(size) => onChange({ ...grouping, size })}
          />
        </FormGroup>
      ) : null}
    </>
  );
}
