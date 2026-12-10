import type { PlatformObjectRecord } from "#shared/objects";
import { ontologyScopedResourceKey } from "#shared/ontology";
import type { PlatformSearchResponse } from "../../../shared/types";
import type { ObjectTypeCardModel, ObjectTypeGroupModel } from "./objectExplorerModel";
import { objectExplorerTypeForRecord } from "./objectExplorerSelection";

export type ObjectExplorerPlatformResult = PlatformSearchResponse["results"][number];

export function uniqueObjectTypeCards(groups: ObjectTypeGroupModel[]): ObjectTypeCardModel[] {
  const cards = new Map<string, ObjectTypeCardModel>();
  for (const group of groups) {
    for (const card of group.objectTypes) {
      if (!cards.has(card.key)) cards.set(card.key, card);
    }
  }
  return [...cards.values()];
}

export function uniqueArtifactResults(results: ObjectExplorerPlatformResult[]): ObjectExplorerPlatformResult[] {
  const artifacts = new Map<string, ObjectExplorerPlatformResult>();
  for (const result of results) {
    if (result.kind === "ontology_object_type" || result.kind === "application") continue;
    const key = `${result.kind}:${result.id}`;
    if (!artifacts.has(key)) artifacts.set(key, result);
  }
  return [...artifacts.values()];
}

export function objectExplorerSearchCounts(options: {
  groups: ObjectTypeGroupModel[];
  objectTotal: number;
  platformResults: ObjectExplorerPlatformResult[];
}) {
  const objectTypes = uniqueObjectTypeCards(options.groups).length;
  const artifacts = uniqueArtifactResults(options.platformResults).length;
  return {
    all: options.objectTotal + objectTypes + artifacts,
    objects: options.objectTotal,
    objectTypes,
    artifacts
  };
}

export function objectExplorerSearchFacets(options: {
  groups: ObjectTypeGroupModel[];
  objectRecords: PlatformObjectRecord[];
  platformResults: ObjectExplorerPlatformResult[];
}) {
  const cards = uniqueObjectTypeCards(options.groups);
  const objectTypes = cards.map(card => card.source);
  const recordCounts = new Map<string, number>();
  for (const record of options.objectRecords) {
    const objectType = objectExplorerTypeForRecord(objectTypes, record);
    if (!objectType) continue;
    const key = ontologyScopedResourceKey(objectType);
    recordCounts.set(key, (recordCounts.get(key) ?? 0) + 1);
  }

  const artifactCounts = new Map<string, number>();
  for (const result of uniqueArtifactResults(options.platformResults)) {
    artifactCounts.set(result.kind, (artifactCounts.get(result.kind) ?? 0) + 1);
  }

  return {
    objectTypes: cards
      .map((card) => ({
        key: card.key,
        source: card.source,
        label: card.label,
        count: recordCounts.get(card.key) ?? 0
      }))
      .filter((objectType) => objectType.count > 0)
      .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label)),
    groups: options.groups.map((group) => ({
      id: group.id,
      label: group.label,
      count: group.objectTypes.length
    })),
    artifacts: [...artifactCounts.entries()]
      .map(([id, count]) => ({
        id,
        label: id
          .split("_")
          .map((part) => part ? `${part[0]!.toUpperCase()}${part.slice(1)}` : part)
          .join(" "),
        count
      }))
      .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
  };
}
