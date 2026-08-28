import type {
  MapPointLabelRow,
  MapPointLabelStyle
} from "../shared/mapTypes";
import { parseMapFunctionValueSource } from "../functions/mapFunctionStyle";

export function parseMapResourcePointLabelStyle(
  record: Record<string, unknown>
): MapPointLabelStyle {
  const parsedRows = Array.isArray(record.rows)
    ? record.rows.flatMap(parseLabelRow).slice(0, 8)
    : [];
  const legacyPropertyId = cleanText(record.propertyId);
  const rows = parsedRows.length
    ? parsedRows
    : legacyPropertyId
      ? [{ type: "property", propertyId: legacyPropertyId } as const]
      : [{ type: "display-name" } as const];
  return {
    visibility: record.visibility === "always" || record.visibility === "hover"
      ? record.visibility
      : record.visibility === "hidden"
        ? "hidden"
        : record.visible === true
          ? "always"
          : "hidden",
    presentation: record.presentation === "card" ? "card" : "minimal",
    rows,
    enableHeader: record.enableHeader === true,
    showMissingData: record.showMissingData === true,
    zoom: parseZoomRange(record.zoom)
  };
}

function parseLabelRow(value: unknown): MapPointLabelRow[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const row = value as Record<string, unknown>;
  const presentation = parseLabelRowPresentation(row);
  if (row.type === "display-name") return [{ type: "display-name", ...presentation }];
  const propertyId = cleanText(row.propertyId);
  if (row.type === "property" && propertyId) {
    return [{ type: "property", propertyId, ...presentation }];
  }
  if (row.type === "series" && propertyId) {
    return [{ type: "series", propertyId, ...presentation }];
  }
  if (row.type === "time-series-property" && propertyId) {
    return [{ type: "time-series-property", propertyId, ...presentation }];
  }
  if (row.type === "function") {
    const valueSource = parseMapFunctionValueSource(row.valueSource);
    return valueSource ? [{ type: "function", valueSource, ...presentation }] : [];
  }
  const linkTypeId = cleanText(row.linkTypeId);
  const linkedObjectTypeId = cleanText(row.linkedObjectTypeId);
  if (
    (row.type === "active-linked-event-count" || row.type === "linked-object-count")
    && linkTypeId
    && linkedObjectTypeId
  ) {
    return [{
      type: row.type,
      linkTypeId,
      linkedObjectTypeId,
      direction: row.direction === "incoming" ? "incoming" : "outgoing",
      ...presentation
    }];
  }
  return [];
}

function parseLabelRowPresentation(row: Record<string, unknown>) {
  const displayName = cleanText(row.displayName).slice(0, 120);
  return {
    ...(displayName ? { displayName } : {}),
    ...(row.showTitle === true ? { showTitle: true } : {})
  };
}

function parseZoomRange(value: unknown): { min: number; max: number } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return (
    typeof record.min === "number"
    && typeof record.max === "number"
    && Number.isFinite(record.min)
    && Number.isFinite(record.max)
  )
    ? { min: record.min, max: record.max }
    : undefined;
}

function cleanText(value: unknown): string {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}
