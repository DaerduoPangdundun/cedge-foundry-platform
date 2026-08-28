import type { ObjectType } from "../../../shared/types";

export function isDocumentChunkObjectType(objectType: ObjectType): boolean {
  const objectText = [
    objectType.id,
    objectType.name,
    objectType.pluralName,
    objectType.displayField
  ].filter(Boolean).join(" ").toLocaleLowerCase();
  const propertyIds = new Set(
    objectType.properties.map((property) => property.id.toLocaleLowerCase())
  );
  const propertyText = objectType.properties
    .flatMap((property) => [
      property.id,
      property.name,
      searchableLocalizedText(property.label),
      property.type
    ])
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  const hasText = propertyIds.has("extracted_text")
    || propertyIds.has("text")
    || propertyText.includes("extracted text");
  const hasEmbedding = propertyIds.has("embedding") || propertyText.includes("embedding");
  const hasSource = propertyIds.has("media_reference")
    || propertyIds.has("media_item_rid")
    || propertyIds.has("path")
    || propertyText.includes("media reference");
  const namedLikeChunk = objectText.includes("chunk")
    || objectText.includes("document")
    || objectText.includes("faa");
  return hasText && hasEmbedding && hasSource && namedLikeChunk;
}

function searchableLocalizedText(value: ObjectType["properties"][number]["label"]): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return [value.default, ...Object.values(value.translations ?? {})].filter(Boolean).join(" ");
}
