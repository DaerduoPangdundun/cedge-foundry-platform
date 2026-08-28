import { Button, FormGroup, HTMLSelect, InputGroup, NumericInput, Switch, TextArea } from "@blueprintjs/core";
import "../../../../../styles/vendor/blueprint-deferred-forms.scss";
import { type ChangeEvent, useEffect, useState } from "react";
import type {
  PlatformObjectAggregationGroupBy,
  PlatformObjectAggregationMetric
} from "#shared/objects";
import type { LogicBlockDefinition, LogicParameterDefinition } from "../../../../../shared/types";
import type { OntologyRegistryResponse } from "../../../../../shared/types";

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
        setFilterError("Filter expression must be a JSON object.");
        return;
      }
      setFilterError("");
      update({ filterExpression: parsed as typeof query.filterExpression });
    } catch (error) {
      setFilterError(error instanceof Error ? error.message : "Invalid JSON filter expression.");
    }
  };

  return (
    <div className="logic-builder-query-objects-configuration">
      <FormGroup label="Ontology object type">
        <HTMLSelect
          aria-label="Query objects object type"
          disabled={disabled}
          fill
          value={query.objectTypeId}
          onChange={(event) => update(
            { objectTypeId: event.currentTarget.value, searchAround: undefined, orderBy: undefined, filterExpression: undefined },
            { objectTypeId: event.currentTarget.value }
          )}
        >
          <option value="">Select a published object type</option>
          {unknownOption(query.objectTypeId, ontology?.objectTypes.map((candidate) => candidate.id) ?? [])}
          {(ontology?.objectTypes ?? []).map((candidate) => (
            <option key={candidate.id} value={candidate.id}>{ontologyLabel(candidate.label, candidate.id)}</option>
          ))}
        </HTMLSelect>
      </FormGroup>
      {query.resultMode !== "aggregation" ? (
        <Switch
          checked={Boolean(query.searchAround)}
          disabled={disabled}
          label="Search Around an input ObjectSet"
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
          <FormGroup label="Source object or ObjectSet">
            <InputGroup
              aria-label="Query objects Search Around source"
              disabled={disabled}
              placeholder="Input or prior block output"
              value={query.searchAround.sourceRef}
              onChange={(event) => update({
                searchAround: {
                  ...query.searchAround!,
                  sourceRef: event.currentTarget.value
                }
              })}
            />
          </FormGroup>
          <FormGroup label="Ontology link type">
            <HTMLSelect
              aria-label="Query objects Search Around link type"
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
              <option value="">Select an implemented link</option>
              {unknownOption(query.searchAround.linkTypeId, linkOptions.map((link) => link.id))}
              {linkOptions.map((link) => (
                <option key={link.id} value={link.id}>{ontologyLabel(link.label, link.id)}</option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label="Direction">
            <HTMLSelect
              aria-label="Query objects Search Around direction"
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
              <option value="outgoing">Outgoing</option>
              <option value="incoming">Incoming</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup helperText="Execution fails closed if the source exceeds this bound." label="Source object limit">
            <NumericInput
              aria-label="Query objects Search Around source limit"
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
      <FormGroup label="Result">
        <HTMLSelect
          aria-label="Query objects result mode"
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
          <option value="records">ObjectSet records</option>
          <option value="first">First object</option>
          <option value="aggregation">Indexed aggregation</option>
        </HTMLSelect>
      </FormGroup>
      {query.resultMode === "aggregation" ? (
        <div className="logic-builder-query-objects-aggregation">
          <FormGroup label="Group mode">
            <HTMLSelect
              aria-label="Query objects aggregation group mode"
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
              <option value="scalar">Scalar metric</option>
              <option value="values">Values</option>
              <option value="ranges">Numeric ranges</option>
              <option value="fixed_width">Numeric fixed width</option>
              <option value="temporal">Date or timestamp</option>
            </HTMLSelect>
          </FormGroup>
          {groupBy ? (
            <FormGroup helperText="The grouping property must be searchable in the Ontology." label="Group by property">
              <OntologyPropertySelect
                aria-label="Query objects aggregation group property"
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
              helperText="Top values is capped at 1,000 buckets; exact values supports up to 10,000."
              label="Value selection"
            >
              <HTMLSelect
                aria-label="Query objects aggregation value selection"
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
                <option value="top">Top values</option>
                <option value="exact">Exact values</option>
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {rangeGroupBy ? (
            <FormGroup helperText="Ranges use inclusive min and exclusive max boundaries." label="Ranges">
              <div className="logic-builder-query-objects-ranges">
                {rangeGroupBy.ranges.map((range, index) => (
                  <div className="logic-builder-query-objects-range-row" key={index}>
                    <NumericInput
                      aria-label={`Query objects aggregation range ${index + 1} minimum`}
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
                      aria-label={`Query objects aggregation range ${index + 1} maximum`}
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
                      aria-label={`Query objects aggregation range ${index + 1} label`}
                      disabled={disabled}
                      placeholder="Optional label"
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
                      aria-label={`Remove Query objects aggregation range ${index + 1}`}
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
                  text="Add range"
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
          <FormGroup label="Metric">
            <HTMLSelect
              aria-label="Query objects aggregation metric"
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
              <option value="count">Count</option>
              <option value="sum">Sum</option>
              <option value="average">Average</option>
              <option value="min">Minimum</option>
              <option value="max">Maximum</option>
              <option value="cardinality">Cardinality</option>
            </HTMLSelect>
          </FormGroup>
          {aggregation.metric.operation !== "count" ? (
            <FormGroup label="Metric property">
              <OntologyPropertySelect
                aria-label="Query objects aggregation metric property"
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
              helperText="Date and timestamp reducers return the same Ontology value type."
              label="Metric value type"
            >
              <HTMLSelect
                aria-label="Query objects aggregation metric value type"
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
                <option value="number">Number</option>
                <option value="date">Date</option>
                <option value="timestamp">Timestamp</option>
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {groupBy ? (
            <>
              <Switch
                checked={Boolean(aggregation.segmentBy)}
                disabled={disabled}
                label="Segment by a second property"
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
        <FormGroup label={query.resultMode === "aggregation" ? "Bucket limit" : "Result limit"}>
          <NumericInput
            aria-label="Query objects result limit"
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
        <FormGroup label="Governed scan limit">
          <NumericInput
            aria-label="Query objects scan limit"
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
        <FormGroup helperText="Applied after Search Around and before the result limit." label="Order by">
        <div className="logic-builder-query-objects-order">
          {(query.orderBy ?? []).map((order, index) => (
            <div className="logic-builder-query-objects-order-row" key={`${index}-${order.propertyPath}`}>
              <OntologyPropertySelect
                aria-label={`Query objects order property ${index + 1}`}
                disabled={disabled}
                includeRecordFields
                properties={propertyOptions}
                value={order.propertyPath}
                onChange={(event) => updateOrder(index, { propertyPath: event.currentTarget.value })}
              />
              <HTMLSelect
                aria-label={`Query objects order direction ${index + 1}`}
                disabled={disabled}
                value={order.direction}
                onChange={(event) => updateOrder(index, {
                  direction: event.currentTarget.value as "ascending" | "descending"
                })}
              >
                <option value="ascending">Ascending</option>
                <option value="descending">Descending</option>
              </HTMLSelect>
              <HTMLSelect
                aria-label={`Query objects order nulls ${index + 1}`}
                disabled={disabled}
                value={order.nulls ?? "last"}
                onChange={(event) => updateOrder(index, {
                  nulls: event.currentTarget.value as "first" | "last"
                })}
              >
                <option value="first">Nulls first</option>
                <option value="last">Nulls last</option>
              </HTMLSelect>
              <Button
                aria-label={`Remove Query objects order ${index + 1}`}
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
            text="Add order"
          />
        </div>
        </FormGroup>
      ) : null}
      <FormGroup
        helperText={filterError || "Use the system ObjectSet filter-expression contract, including spatial_point filters."}
        intent={filterError ? "danger" : "none"}
        label="Filter expression"
      >
        <TextArea
          aria-label="Query objects filter expression"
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
  const valueGrouping = grouping.kind === "values" ? grouping : undefined;
  const rangeGrouping = grouping.kind === "ranges" ? grouping : undefined;
  const ranges = rangeGrouping?.ranges;
  return (
    <div className="logic-builder-query-objects-segment">
      <FormGroup label="Segment mode">
        <HTMLSelect
          aria-label="Query objects aggregation segment mode"
          disabled={disabled}
          fill
          value={grouping.kind}
          onChange={(event) => onChange(defaultObjectAggregationGrouping(
            event.currentTarget.value,
            grouping.propertyId,
            grouping.kind === "values" ? grouping.selection : undefined
          ))}
        >
          <option value="values">Values</option>
          <option value="ranges">Numeric ranges</option>
          <option value="fixed_width">Numeric fixed width</option>
          <option value="temporal">Date or timestamp</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label="Segment property">
        <OntologyPropertySelect
          aria-label="Query objects aggregation segment property"
          disabled={disabled}
          properties={properties}
          value={grouping.propertyId}
          onChange={(event) => onChange({ ...grouping, propertyId: event.currentTarget.value })}
        />
      </FormGroup>
      {valueGrouping ? (
        <FormGroup label="Segment value selection">
          <HTMLSelect
            aria-label="Query objects aggregation segment value selection"
            disabled={disabled}
            fill
            value={valueGrouping.selection}
            onChange={(event) => onChange({
              ...valueGrouping,
              selection: event.currentTarget.value as "top" | "exact"
            })}
          >
            <option value="top">Top values</option>
            <option value="exact">Exact values</option>
          </HTMLSelect>
        </FormGroup>
      ) : null}
      {ranges ? (
        <FormGroup label="Segment ranges">
          <div className="logic-builder-query-objects-ranges">
            {ranges.map((range, index) => (
              <div className="logic-builder-query-objects-range-row" key={index}>
                <NumericInput
                  aria-label={`Query objects aggregation segment range ${index + 1} minimum`}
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
                  aria-label={`Query objects aggregation segment range ${index + 1} maximum`}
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
                  aria-label={`Query objects aggregation segment range ${index + 1} label`}
                  disabled={disabled}
                  placeholder="Optional label"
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
                  aria-label={`Remove Query objects aggregation segment range ${index + 1}`}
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
              text="Add segment range"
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
  const values = [
    ...(includeRecordFields ? ["objectId", "displayName", "updatedAt"] : []),
    ...properties.map((property) => property.id)
  ];
  return (
    <HTMLSelect aria-label={ariaLabel} disabled={disabled} fill value={value} onChange={onChange}>
      <option value="">Select a published property</option>
      {unknownOption(value, values)}
      {includeRecordFields ? (
        <optgroup label="Object record fields">
          <option value="objectId">Object ID</option>
          <option value="displayName">Display name</option>
          <option value="updatedAt">Updated at</option>
        </optgroup>
      ) : null}
      <optgroup label="Ontology properties">
        {properties.map((property) => (
          <option key={property.id} value={property.id}>{ontologyLabel(property.label, property.id)}</option>
        ))}
      </optgroup>
    </HTMLSelect>
  );
}

function unknownOption(value: string, available: readonly string[]) {
  return value && !available.includes(value)
    ? <option value={value}>{value} (unavailable)</option>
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
  if (grouping.kind === "fixed_width") {
    return (
      <FormGroup
        helperText="Buckets are anchored at zero and use inclusive min, exclusive max."
        label={`${labelPrefix} width`}
      >
        <NumericInput
          aria-label={`Query objects aggregation ${labelPrefix.toLowerCase()} fixed width`}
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
      <FormGroup label={`${labelPrefix} temporal type`}>
        <HTMLSelect
          aria-label={`Query objects aggregation ${labelPrefix.toLowerCase()} temporal type`}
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
          <option value="date">Date</option>
          <option value="timestamp">Timestamp</option>
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={`${labelPrefix} temporal unit`}>
        <HTMLSelect
          aria-label={`Query objects aggregation ${labelPrefix.toLowerCase()} temporal unit`}
          disabled={disabled}
          fill
          value={grouping.unit}
          onChange={(event) => onChange({
            ...grouping,
            unit: event.currentTarget.value as typeof grouping.unit,
            size: undefined
          })}
        >
          {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
        </HTMLSelect>
      </FormGroup>
      {supportsSize ? (
        <FormGroup helperText="Optional bucket width; defaults to one unit." label={`${labelPrefix} bucket size`}>
          <NumericInput
            aria-label={`Query objects aggregation ${labelPrefix.toLowerCase()} temporal size`}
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
