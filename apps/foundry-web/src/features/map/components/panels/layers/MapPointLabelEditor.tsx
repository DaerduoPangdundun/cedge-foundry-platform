import { Button, Callout, HTMLSelect } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { localizedLogicText } from "../../../../../shared/ontology-function-model";
import {
  linkDisplayName,
  objectTypeDisplayName,
  propertyDisplayName
} from "../../../../../shared/foundry-model";
import type { ObjectType } from "../../../../../shared/types";
import type { MapRelatedLink } from "../../../model/data/mapData";
import {
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../model/functions/mapFunctionStyle";
import {
  mapLinkedEventCountCandidates,
  mapLinkedObjectCountCandidates,
  mapLinkedEventCountRowKey
} from "../../../model/events/mapEventLabels";
import type {
  MapPointLabelRow,
  MapPointLabelStyle
} from "../../../model/shared/mapTypes";
import { MapZoomRangeEditor } from "./MapZoomRangeEditor";

export function MapPointLabelEditor({
  currentZoom,
  label,
  relatedLinks = [],
  properties,
  timeSeriesProperties = [],
  functionStyleCandidates = [],
  functionStyleErrors,
  onChange
}: {
  currentZoom: number;
  label: MapPointLabelStyle;
  relatedLinks?: readonly MapRelatedLink[];
  properties: ObjectType["properties"];
  timeSeriesProperties?: NonNullable<ObjectType["timeSeriesProperties"]>;
  functionStyleCandidates?: readonly MapFunctionStyleCandidate[];
  functionStyleErrors?: Readonly<Record<string, string>>;
  onChange: (label: MapPointLabelStyle) => void;
}) {
  const i18n = useI18n();
  const [draggedRowIndex, setDraggedRowIndex] = useState<number | null>(null);
  const linkedCandidates = mapLinkedObjectCountCandidates(relatedLinks);
  const eventCandidates = mapLinkedEventCountCandidates(relatedLinks);
  const rowDisplayName = (row: MapPointLabelRow) => {
    if (row.displayName?.trim()) return row.displayName.trim();
    if (row.type === "display-name") return i18n.t("map.objectDisplayName");
    if (row.type === "property" || isSeriesLabelRow(row)) {
      const property = properties.find((candidate) => candidate.id === row.propertyId);
      const name = property ? propertyDisplayName(property, i18n) : row.propertyId;
      return isSeriesLabelRow(row)
        ? `${name} · ${i18n.t("map.series")}`
        : name;
    }
    if (row.type === "function") {
      const candidate = functionStyleCandidates.find((item) => (
        mapFunctionValueSourceKey(mapFunctionValueSource(item))
        === mapFunctionValueSourceKey(row.valueSource)
      ));
      return candidate
        ? localizedLogicText(candidate.definition.title, i18n, candidate.definition.id)
        : row.valueSource.functionId;
    }
    const candidates = row.type === "active-linked-event-count"
      ? eventCandidates.map((related) => ({ related, row: linkedEventRow(related) }))
      : linkedCandidates.map((related) => ({ related, row: linkedObjectRow(related) }));
    const candidate = candidates.find((item) => (
      linkedRowValue(item.row) === linkedRowValue(row)
    ))?.related;
    return candidate
      ? i18n.t(row.type === "active-linked-event-count"
          ? "map.activeLinkedEventCount"
          : "map.linkedObjectCount", {
          link: linkDisplayName(candidate.link, i18n),
          objectType: objectTypeDisplayName(candidate.targetObjectType, i18n)
        })
      : row.linkedObjectTypeId;
  };
  return (
    <>
      <label className="map-application__layer-style-label">
        <span>{i18n.t("map.labelVisibility")}</span>
        <HTMLSelect
          fill
          onChange={(event) => onChange({
            ...label,
            visibility: event.currentTarget.value as MapPointLabelStyle["visibility"]
          })}
          value={label.visibility}
        >
          <option value="always">{i18n.t("map.labelVisibilityAlways")}</option>
          <option value="hover">{i18n.t("map.labelVisibilityHover")}</option>
          <option value="hidden">{i18n.t("map.labelVisibilityHidden")}</option>
        </HTMLSelect>
      </label>
      {label.visibility !== "hidden" ? (
        <>
          {label.visibility === "always" ? (
            <label className="map-application__layer-style-label">
              <span>{i18n.t("map.labelStyle")}</span>
              <HTMLSelect
                fill
                onChange={(event) => onChange({
                  ...label,
                  presentation: event.currentTarget.value as MapPointLabelStyle["presentation"]
                })}
                value={label.presentation}
              >
                <option value="card">{i18n.t("map.labelStyleCard")}</option>
                <option value="minimal">{i18n.t("map.labelStyleMinimal")}</option>
              </HTMLSelect>
            </label>
          ) : null}
          <div className="map-application__layer-style-stack">
            <span>{i18n.t("map.labelContent")}</span>
            {label.rows.map((row, index) => (
              <div
                className="map-application__layer-style-row"
                key={`${row.type}-${index}`}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (draggedRowIndex === null || draggedRowIndex === index) return;
                  onChange({
                    ...label,
                    rows: moveLabelRow(label.rows, draggedRowIndex, index)
                  });
                  setDraggedRowIndex(null);
                }}
              >
                <span
                  aria-label={i18n.t("map.reorderLabelRow", { row: index + 1 })}
                  className="map-application__label-row-drag-handle"
                  draggable
                  onDragEnd={() => setDraggedRowIndex(null)}
                  onKeyDown={(event) => {
                    const targetIndex = event.key === "ArrowUp"
                      ? index - 1
                      : event.key === "ArrowDown"
                        ? index + 1
                        : index;
                    if (targetIndex === index || targetIndex < 0 || targetIndex >= label.rows.length) {
                      return;
                    }
                    event.preventDefault();
                    onChange({
                      ...label,
                      rows: moveLabelRow(label.rows, index, targetIndex)
                    });
                  }}
                  onDragStart={() => setDraggedRowIndex(index)}
                  role="button"
                  tabIndex={0}
                >
                  ⋮⋮
                </span>
                <HTMLSelect
                  fill
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    const linkedCandidate = linkedCandidates.find(
                      (candidate) => linkedRowValue(linkedObjectRow(candidate)) === value
                    );
                    const eventCandidate = eventCandidates.find(
                      (candidate) => linkedRowValue(linkedEventRow(candidate)) === value
                    );
                    const timeSeriesPropertyId = parseTimeSeriesRowValue(value);
                    const functionCandidate = functionStyleCandidates.find((candidate) => (
                      functionRowValue(mapFunctionValueSource(candidate)) === value
                    ));
                    const nextRow: MapPointLabelRow = value === "__display_name__"
                      ? { type: "display-name" }
                      : eventCandidate
                        ? linkedEventRow(eventCandidate)
                      : linkedCandidate
                        ? linkedObjectRow(linkedCandidate)
                        : functionCandidate
                          ? { type: "function", valueSource: mapFunctionValueSource(functionCandidate) }
                          : timeSeriesPropertyId
                            ? { type: "series", propertyId: timeSeriesPropertyId }
                            : { type: "property", propertyId: value };
                    const presentation = {
                      ...(row.displayName ? { displayName: row.displayName } : {}),
                      ...(row.showTitle ? { showTitle: true } : {})
                    };
                    onChange({
                      ...label,
                      rows: label.rows.map((candidate, candidateIndex) => (
                        candidateIndex === index
                          ? { ...nextRow, ...presentation }
                          : candidate
                      ))
                    });
                  }}
                  value={rowValue(row)}
                >
                  <option value="__display_name__">{i18n.t("map.objectDisplayName")}</option>
                  {properties.map((property) => (
                    <option key={property.id} value={property.id}>
                      {propertyDisplayName(property, i18n)}
                    </option>
                  ))}
                  {timeSeriesProperties.map(({ propertyId }) => {
                    const property = properties.find((candidate) => candidate.id === propertyId);
                    return (
                      <option key={timeSeriesRowValue(propertyId)} value={timeSeriesRowValue(propertyId)}>
                        {`${property ? propertyDisplayName(property, i18n) : propertyId} · ${i18n.t("map.series")}`}
                      </option>
                    );
                  })}
                  {row.type === "function" && !functionStyleCandidates.some((candidate) => (
                    mapFunctionValueSourceKey(mapFunctionValueSource(candidate))
                    === mapFunctionValueSourceKey(row.valueSource)
                  )) ? (
                    <option value={functionRowValue(row.valueSource)}>
                      {`${row.valueSource.functionId} · ${row.valueSource.version} · ${i18n.t("map.function")}`}
                    </option>
                  ) : null}
                  {functionStyleCandidates.map((candidate) => {
                    const source = mapFunctionValueSource(candidate);
                    return (
                      <option key={functionRowValue(source)} value={functionRowValue(source)}>
                        {`${localizedLogicText(
                          candidate.definition.title,
                          i18n,
                          candidate.definition.id
                        )} · ${candidate.definition.version} · ${i18n.t("map.function")}`}
                      </option>
                    );
                  })}
                  {linkedCandidates.map((candidate) => {
                    const linkedRow = linkedObjectRow(candidate);
                    return (
                      <option
                        key={linkedRowValue(linkedRow)}
                        value={linkedRowValue(linkedRow)}
                      >
                        {i18n.t("map.linkedObjectCount", {
                          link: linkDisplayName(candidate.link, i18n),
                          objectType: objectTypeDisplayName(
                            candidate.targetObjectType,
                            i18n
                          )
                        })}
                      </option>
                    );
                  })}
                  {eventCandidates.map((candidate) => {
                    const eventRow = linkedEventRow(candidate);
                    return (
                      <option key={linkedRowValue(eventRow)} value={linkedRowValue(eventRow)}>
                        {i18n.t("map.activeLinkedEventCount", {
                          link: linkDisplayName(candidate.link, i18n),
                          objectType: objectTypeDisplayName(candidate.targetObjectType, i18n)
                        })}
                      </option>
                    );
                  })}
                </HTMLSelect>
                <Button
                  aria-label={i18n.t("map.removeLabelRow")}
                  disabled={label.rows.length <= 1}
                  icon="trash"
                  minimal
                  onClick={() => onChange({
                    ...label,
                    rows: label.rows.filter((_, candidateIndex) => candidateIndex !== index)
                  })}
                />
                <label className="map-application__layer-style-label">
                  <span>{i18n.t("map.labelRowDisplayName")}</span>
                  <input
                    aria-label={i18n.t("map.labelRowDisplayName")}
                    maxLength={120}
                    onChange={(event) => onChange({
                      ...label,
                      rows: label.rows.map((candidate, candidateIndex) => (
                        candidateIndex === index
                          ? { ...candidate, displayName: event.currentTarget.value }
                          : candidate
                      ))
                    })}
                    type="text"
                    value={row.displayName ?? rowDisplayName(row)}
                  />
                </label>
                <MapLabelToggle
                  checked={row.showTitle === true}
                  label={i18n.t("map.labelRowShowTitle")}
                  onChange={(showTitle) => onChange({
                    ...label,
                    rows: label.rows.map((candidate, candidateIndex) => (
                      candidateIndex === index ? { ...candidate, showTitle } : candidate
                    ))
                  })}
                />
                {row.type === "function"
                  && functionStyleErrors?.[mapFunctionValueSourceKey(row.valueSource)] ? (
                    <Callout intent="danger">
                      {functionStyleErrors[mapFunctionValueSourceKey(row.valueSource)]}
                    </Callout>
                  ) : null}
              </div>
            ))}
            <Button
              disabled={label.rows.length >= 8}
              icon="add"
              minimal
              onClick={() => onChange({
                ...label,
                rows: [...label.rows, nextLabelRow(
                  label.rows,
                  properties.map(({ id }) => id),
                  timeSeriesProperties.map(({ propertyId }) => propertyId),
                  functionStyleCandidates.map((candidate) => mapFunctionValueSource(candidate))
                )]
              })}
              text={i18n.t("map.addLabelRow")}
            />
          </div>
          {label.visibility === "always" ? (
            <MapLabelToggle
              checked={label.enableHeader}
              label={i18n.t("map.labelEnableHeader")}
              onChange={(enableHeader) => onChange({ ...label, enableHeader })}
            />
          ) : null}
          <MapLabelToggle
            checked={label.showMissingData}
            label={i18n.t("map.labelShowMissingData")}
            onChange={(showMissingData) => onChange({ ...label, showMissingData })}
          />
          <MapZoomRangeEditor
            currentZoom={currentZoom}
            onChange={(zoom) => onChange({ ...label, zoom })}
            value={label.zoom ?? { min: 0, max: 24 }}
          />
        </>
      ) : null}
    </>
  );
}

function linkedObjectRow(
  related: MapRelatedLink
): Extract<MapPointLabelRow, { type: "linked-object-count" }> {
  return {
    type: "linked-object-count",
    linkTypeId: related.link.id,
    linkedObjectTypeId: related.targetObjectType.id,
    direction: related.direction
  };
}

function linkedEventRow(
  related: MapRelatedLink
): Extract<MapPointLabelRow, { type: "active-linked-event-count" }> {
  return {
    type: "active-linked-event-count",
    linkTypeId: related.link.id,
    linkedObjectTypeId: related.targetObjectType.id,
    direction: related.direction
  };
}

function linkedRowValue(
  row: Extract<MapPointLabelRow, {
    type: "linked-object-count" | "active-linked-event-count"
  }>
): string {
  return `__linked_object_count__:${mapLinkedEventCountRowKey(row)}`;
}

function rowValue(row: MapPointLabelRow): string {
  if (row.type === "display-name") return "__display_name__";
  if (row.type === "property") return row.propertyId;
  if (isSeriesLabelRow(row)) return timeSeriesRowValue(row.propertyId);
  if (row.type === "function") return functionRowValue(row.valueSource);
  return linkedRowValue(row);
}

function isSeriesLabelRow(
  row: MapPointLabelRow
): row is Extract<MapPointLabelRow, { type: "series" | "time-series-property" }> {
  return row.type === "series" || row.type === "time-series-property";
}

function functionRowValue(source: Extract<MapPointLabelRow, { type: "function" }>["valueSource"]): string {
  return `__function__:${mapFunctionValueSourceKey(source)}`;
}

function timeSeriesRowValue(propertyId: string): string {
  return `__time_series_property__:${encodeURIComponent(propertyId)}`;
}

function parseTimeSeriesRowValue(value: string): string | null {
  const prefix = "__time_series_property__:";
  if (!value.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(value.slice(prefix.length)).trim() || null;
  } catch {
    return null;
  }
}

function MapLabelToggle({
  checked,
  label,
  onChange
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="map-application__label-toggle">
      <input
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
        type="checkbox"
      />
      <span aria-hidden="true" />
      <strong>{label}</strong>
    </label>
  );
}

export function nextLabelRow(
  rows: readonly MapPointLabelRow[],
  propertyIds: readonly string[],
  timeSeriesPropertyIds: readonly string[] = [],
  functionSources: readonly Extract<MapPointLabelRow, { type: "function" }>["valueSource"][] = []
): MapPointLabelRow {
  const used = new Set(rows.flatMap((row) => (
    row.type === "property" ? [row.propertyId] : []
  )));
  const propertyId = propertyIds.find((candidate) => !used.has(candidate));
  if (propertyId) return { type: "property", propertyId };
  const usedTimeSeries = new Set(rows.flatMap((row) => (
    isSeriesLabelRow(row) ? [row.propertyId] : []
  )));
  const timeSeriesPropertyId = timeSeriesPropertyIds.find(
    (candidate) => !usedTimeSeries.has(candidate)
  );
  if (timeSeriesPropertyId) {
    return { type: "series", propertyId: timeSeriesPropertyId };
  }
  const usedFunctions = new Set(rows.flatMap((row) => (
    row.type === "function" ? [mapFunctionValueSourceKey(row.valueSource)] : []
  )));
  const functionSource = functionSources.find(
    (candidate) => !usedFunctions.has(mapFunctionValueSourceKey(candidate))
  );
  return functionSource
    ? { type: "function", valueSource: functionSource }
    : { type: "display-name" };
}

export function moveLabelRow(
  rows: readonly MapPointLabelRow[],
  fromIndex: number,
  toIndex: number
): MapPointLabelRow[] {
  if (
    fromIndex < 0
    || toIndex < 0
    || fromIndex >= rows.length
    || toIndex >= rows.length
    || fromIndex === toIndex
  ) return [...rows];
  const next = [...rows];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return [...rows];
  next.splice(toIndex, 0, moved);
  return next;
}
