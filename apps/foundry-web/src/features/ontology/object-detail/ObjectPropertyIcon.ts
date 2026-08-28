import type { IconName } from "@blueprintjs/core";
import type { ObjectPropertyRow } from "./ObjectTypeDetailModel";

const propertyTypeIcons: Record<string, IconName> = {
  array: "array",
  attachment: "paperclip",
  boolean: "tick-circle",
  byte: "numerical",
  cipher: "lock",
  date: "calendar",
  decimal: "numerical",
  double: "numerical",
  datetime: "time",
  enum: "tag",
  float: "numerical",
  geopoint: "map-marker",
  geoshape: "polygon-filter",
  geotemporal_series: "timeline-events",
  integer: "numerical",
  long: "numerical",
  marking: "shield",
  media_reference: "media",
  number: "numerical",
  object: "cube",
  short: "numerical",
  string: "citation",
  struct: "cube",
  time_series: "series-configuration",
  timestamp: "time",
  vector: "vector"
};

export function objectPropertyIcon(property: Pick<ObjectPropertyRow, "derived" | "primary" | "type">): IconName {
  if (property.primary) return "key";
  if (property.derived) return "series-derived";
  return propertyTypeIcons[property.type.trim().toLowerCase()] ?? "properties";
}
