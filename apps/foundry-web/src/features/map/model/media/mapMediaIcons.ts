import type { ActionMediaReference } from "#shared/actions";
import type { PlatformObjectRecord } from "#shared/objects";
import type { ObjectType } from "../../../../shared/types";
import type {
  MapPointDisplay,
  MapPointIconSource
} from "../shared/mapTypes";

export type MapMediaIconReference = Pick<
  ActionMediaReference,
  "mediaSourceRid" | "mediaId"
> & Partial<Pick<ActionMediaReference, "fileName" | "contentType">>;

export function mapMediaIconReference(
  value: unknown,
  expectedMediaSourceRid?: string
): MapMediaIconReference | undefined {
  let candidate = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return undefined;
    }
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return undefined;
  }
  const record = candidate as Record<string, unknown>;
  const mediaSourceRid = cleanText(record.mediaSourceRid);
  const mediaId = cleanText(record.mediaId);
  const contentType = cleanText(record.contentType);
  if (
    record.kind !== "media_reference"
    || !mediaSourceRid
    || !mediaId
    || (expectedMediaSourceRid && mediaSourceRid !== expectedMediaSourceRid)
    || (contentType && !contentType.toLowerCase().startsWith("image/"))
  ) {
    return undefined;
  }
  return {
    mediaSourceRid,
    mediaId,
    ...(cleanText(record.fileName) ? { fileName: cleanText(record.fileName)! } : {}),
    ...(contentType ? { contentType } : {})
  };
}

export function mapFixedMediaIconReference(
  source: MapPointIconSource | undefined
): MapMediaIconReference | undefined {
  if (source?.type !== "media") return undefined;
  return mapMediaIconReference({
    kind: "media_reference",
    ...source
  });
}

export function mapPointDisplayUsesMedia(
  display: Pick<MapPointDisplay, "type" | "iconSource">,
  propertyType: (propertyId: string) => string | undefined
): boolean {
  if (display.type !== "icon") return false;
  if (display.iconSource?.type === "media") return true;
  return display.iconSource?.type === "property"
    && propertyType(display.iconSource.propertyId) === "media_reference";
}

export function mapPointMediaIconReference(
  record: PlatformObjectRecord | undefined,
  display: Pick<MapPointDisplay, "type" | "iconSource">,
  objectType: Pick<ObjectType, "properties">
): MapMediaIconReference | undefined {
  if (display.type !== "icon") return undefined;
  const fixed = mapFixedMediaIconReference(display.iconSource);
  if (fixed) return fixed;
  if (display.iconSource?.type !== "property") return undefined;
  const propertyId = display.iconSource.propertyId;
  const property = objectType.properties.find(
    (candidate) => candidate.id === propertyId
  );
  if (property?.type !== "media_reference") return undefined;
  return mapMediaIconReference(
    record?.properties[property.id],
    property.mediaSourceRid
  );
}

export function mapMediaIconImageName(
  reference: MapMediaIconReference
): string {
  return `map-media-${encodeURIComponent(reference.mediaSourceRid)}-${encodeURIComponent(reference.mediaId)}`;
}

function cleanText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
