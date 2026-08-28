import type { PlatformObjectFilterExpression } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import type { MapRelatedLink } from "../data/mapData";
import type { MapPointLabelRow } from "../shared/mapTypes";

export type MapActiveLinkedEventCountRow = Extract<
  MapPointLabelRow,
  { type: "active-linked-event-count" }
>;
export type MapLinkedObjectCountRow = Extract<
  MapPointLabelRow,
  { type: "linked-object-count" | "active-linked-event-count" }
>;

export type MapLinkedEventCounts = Readonly<
  Record<string, Readonly<Record<string, number>>>
>;

export function mapActiveLinkedEventCountRows(
  rows: readonly MapPointLabelRow[]
): MapActiveLinkedEventCountRow[] {
  return rows.filter(
    (row): row is MapActiveLinkedEventCountRow => (
      row.type === "active-linked-event-count"
    )
  );
}

export function mapLinkedObjectCountRows(
  rows: readonly MapPointLabelRow[]
): MapLinkedObjectCountRow[] {
  return rows.filter(
    (row): row is MapLinkedObjectCountRow => (
      row.type === "linked-object-count" || row.type === "active-linked-event-count"
    )
  );
}

export function mapLinkedEventCountRowKey(
  row: MapLinkedObjectCountRow
): string {
  return [
    ...(row.type === "linked-object-count" ? [row.type] : []),
    row.direction,
    row.linkTypeId,
    row.linkedObjectTypeId
  ].map(encodeURIComponent).join(":");
}

export function mapLinkedEventCountProperty(
  row: MapLinkedObjectCountRow
): string {
  return `linkedEventCount:${mapLinkedEventCountRowKey(row)}`;
}

export function mapLinkedEventCountCandidates(
  relatedLinks: readonly MapRelatedLink[]
): MapRelatedLink[] {
  return relatedLinks.filter((related) => Boolean(
    related.targetObjectType.event
  ));
}

export function mapLinkedObjectCountCandidates(
  relatedLinks: readonly MapRelatedLink[]
): MapRelatedLink[] {
  return [...relatedLinks];
}

export function mapActiveLinkedEventFilter(
  targetObjectType: ObjectType,
  selectedTime: number
): PlatformObjectFilterExpression | null {
  if (!Number.isFinite(selectedTime) || !targetObjectType.event) return null;
  const { startTimePropertyId, endTimePropertyId } = targetObjectType.event;
  const startProperty = targetObjectType.properties.find(
    (property) => property.id === startTimePropertyId
  );
  if (!startProperty) return null;
  const startValue = temporalFilterValue(startProperty.type, selectedTime);
  if (!startValue) return null;
  if (!endTimePropertyId) {
    return {
      kind: "property",
      propertyId: startTimePropertyId,
      operator: "equals",
      value: startValue
    };
  }
  const endProperty = targetObjectType.properties.find(
    (property) => property.id === endTimePropertyId
  );
  const endValue = endProperty
    ? temporalFilterValue(endProperty.type, selectedTime)
    : null;
  if (!endValue) return null;
  return {
    kind: "group",
    operator: "and",
    clauses: [
      {
        kind: "property",
        propertyId: startTimePropertyId,
        operator: "lte",
        value: startValue
      },
      {
        kind: "property",
        propertyId: endTimePropertyId,
        operator: "gte",
        value: endValue
      }
    ]
  };
}

function temporalFilterValue(type: string, selectedTime: number): string | null {
  const iso = new Date(selectedTime).toISOString();
  if (type === "date") return iso.slice(0, 10);
  return type === "datetime" || type === "timestamp" ? iso : null;
}
