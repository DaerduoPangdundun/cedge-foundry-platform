import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";

export type MapLinkedEvent = {
  id: string;
  linkTypeId: string;
  objectType: ObjectType;
  record: PlatformObjectRecord;
  start: number;
  end: number;
  intent?: string;
};

export function mapLinkedEventRecords(
  records: readonly PlatformObjectRecord[],
  objectType: ObjectType,
  linkTypeId: string
): MapLinkedEvent[] {
  const event = objectType.event;
  if (!event) return [];
  return records.flatMap((record) => {
    if (record.objectTypeId !== objectType.id) return [];
    const start = timestampValue(record.properties[event.startTimePropertyId]);
    const end = event.endTimePropertyId
      ? timestampValue(record.properties[event.endTimePropertyId])
      : start;
    if (start === null || end === null || end < start) return [];
    const rawIntent = event.intentPropertyId
      ? record.properties[event.intentPropertyId]
      : undefined;
    const intent = scalarText(rawIntent);
    return [{
      id: `${linkTypeId}:${record.objectTypeId}:${record.objectId}`,
      linkTypeId,
      objectType,
      record,
      start,
      end,
      ...(intent ? { intent } : {})
    }];
  }).sort((left, right) => (
    right.start - left.start
    || left.record.objectId.localeCompare(right.record.objectId)
  ));
}

export function mapLinkedEventIsActive(
  event: Pick<MapLinkedEvent, "start" | "end">,
  selectedTime: number | null
): boolean {
  return selectedTime !== null
    && Number.isFinite(selectedTime)
    && event.start <= selectedTime
    && event.end >= selectedTime;
}

function timestampValue(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function scalarText(value: unknown): string | undefined {
  if (
    typeof value !== "string"
    && typeof value !== "number"
    && typeof value !== "boolean"
  ) return undefined;
  const normalized = String(value).trim();
  return normalized || undefined;
}
