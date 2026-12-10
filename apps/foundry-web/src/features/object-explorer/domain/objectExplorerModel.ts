import { matchesPlatformObjectSearch, type PlatformObjectRecord } from "#shared/objects";
import { ontologyScopedResourceKey } from "#shared/ontology";
import type { ObjectType, OntologyGroup } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";

export type ObjectExplorerView = "overview" | "objects" | "objectTypes" | "artifacts";

export type ObjectTypeCardModel = {
  key: string;
  id: string;
  label: string;
  description: string;
  icon: string;
  color: string;
  count?: number;
  countStatus: ObjectType["objectCountStatus"];
  groupIds: string[];
  propertyCount: number;
  source: ObjectType;
};

export type ObjectTypeGroupModel = {
  id: string;
  label: string;
  description: string;
  objectTypes: ObjectTypeCardModel[];
};

const fallbackColors = ["#238551", "#2d72d2", "#8f398f", "#c87619", "#0f9960", "#5c7080"];

function stableColor(id: string): string {
  const hash = [...id].reduce((sum, character) => sum + character.charCodeAt(0), 0);
  return fallbackColors[hash % fallbackColors.length]!;
}

export function objectTypeCard(objectType: ObjectType, locale: string): ObjectTypeCardModel {
  return {
    key: ontologyScopedResourceKey(objectType),
    id: objectType.id,
    label: localizedText(objectType.label, locale) ?? objectType.name ?? objectType.id,
    description: localizedText(objectType.description, locale) ?? objectType.id,
    icon: objectType.icon || "cube",
    color: objectType.iconColor || stableColor(objectType.id),
    count: objectType.objectCount ?? objectType.sampleCount,
    countStatus: objectType.objectCountStatus,
    groupIds: objectType.groups ?? [],
    propertyCount: objectType.properties?.length ?? 0,
    source: objectType
  };
}

export function objectTypeGroups(
  objectTypes: ObjectType[],
  groups: OntologyGroup[],
  locale: string
): ObjectTypeGroupModel[] {
  const cards = objectTypes.map((objectType) => objectTypeCard(objectType, locale));
  const configured = groups
    .map((group) => {
      const configuredIds = new Set(group.objectTypeIds ?? []);
      const members = cards.filter((card) => configuredIds.has(card.id) || card.groupIds.includes(group.id));
      return {
        id: group.id,
        label: localizedText(group.label, locale) ?? group.name ?? group.id,
        description: localizedText(group.description, locale) ?? "",
        objectTypes: members
      };
    })
    .filter((group) => group.objectTypes.length > 0);
  const configuredKeys = new Set(configured.flatMap((group) => group.objectTypes.map((objectType) => objectType.key)));
  const ungrouped = cards.filter((card) => !configuredKeys.has(card.key));
  if (ungrouped.length) {
    configured.push({ id: "ungrouped", label: "Other", description: "", objectTypes: ungrouped });
  }
  if (!configured.length && cards.length) {
    configured.push({ id: "all-object-types", label: "Object types", description: "", objectTypes: cards });
  }
  return configured;
}

export function filterObjectTypeGroups(
  groups: ObjectTypeGroupModel[],
  query: string,
  activeGroupId: string
): ObjectTypeGroupModel[] {
  const search = query.trim();
  return groups
    .filter((group) => activeGroupId === "all" || group.id === activeGroupId)
    .map((group) => ({
      ...group,
      objectTypes: group.objectTypes.filter((objectType) => {
        if (!search) return true;
        const properties = objectType.source.properties?.map((property) =>
          typeof property.label === "string" ? property.label : property.label?.default ?? property.id
        ) ?? [];
        return matchesPlatformObjectSearch(search, [
          objectType.id,
          objectType.label,
          objectType.description,
          ...properties
        ]);
      })
    }))
    .filter((group) => group.objectTypes.length > 0);
}

export const OBJECT_EXPLORER_DEFAULT_COLUMN_LIMIT = 7;

export function recordColumns(objectType: ObjectType, records: PlatformObjectRecord[], limit = OBJECT_EXPLORER_DEFAULT_COLUMN_LIMIT): string[] {
  const discovered = new Set<string>();
  if (objectType.displayField) discovered.add(objectType.displayField);
  for (const property of objectType.properties ?? []) discovered.add(property.id);
  for (const record of records) {
    for (const propertyId of Object.keys(record.properties ?? {})) discovered.add(propertyId);
  }
  return [...discovered].slice(0, limit);
}

export function displayRecordValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(displayRecordValue).join(", ");
  return JSON.stringify(value);
}
