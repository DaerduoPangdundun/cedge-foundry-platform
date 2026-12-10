import type { I18nApi } from "../../../i18n";
import { ontologyObjectTypeReference, ontologyScopedResourceKey, type OntologyObjectTypeReference } from "#shared/ontology";
import { isRelatedLink, objectRecordCount, objectRecordCountStatus } from "../../../shared/ontology-relations";
import { localizedText } from "../../../shared/localized-text";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigWorkspaceResponse,
  LinkType,
  ObjectType,
  OntologyGroup,
  OntologyVersionsResponse
} from "../../../shared/types";
import { objectTypeDescription, objectTypeDisplayName, objectTypePropertyIds } from "../../../shared/foundry-model";
import { sortObjectTypesForDiscover } from "../../../shared/ontology-model";
import type { ActionType, LogicFunctionDefinition } from "../../../shared/types";

export const ONTOLOGY_DISCOVER_PREVIEW_LIMIT = 6;

export type OntologyDiscoverGroups = {
  sortedObjectTypes: ObjectType[];
  pendingDraftObjectTypes: ObjectType[];
  recentRuntimeObjectTypes: ObjectType[];
  recentlyViewedObjectTypes: ObjectType[];
};

export type OntologyDiscoverAuxiliaryGroups = {
  recentActionTypes: ActionType[];
  recentFunctions: LogicFunctionDefinition[];
};

export function favoriteOntologyGroups(
  groups: OntologyGroup[],
  favoriteGroupIds: string[]
): OntologyGroup[] {
  const groupById = new Map(groups.map((group) => [group.id, group]));
  return favoriteGroupIds
    .map((id) => groupById.get(id))
    .filter((group): group is OntologyGroup => Boolean(group));
}

export type OntologyDiscoverCardModel = {
  className: string;
  dependencyLabel: string;
  description?: string;
  displayName: string;
  groupBadges: Array<{ count?: number; label: string }>;
  propertyLabel: string;
  sampleLabel: string;
  sourceCount: number;
  sourceLabel: string;
  status: string;
};

export type OntologyHistoryRow = {
  id: string;
  draftId?: string;
  title: string;
  detail: string;
  status: string;
  updatedAt?: string;
  payload: FoundryConfigDraftRecord | ObjectType;
};

export function buildOntologyDiscoverGroups(
  objectTypes: ObjectType[],
  foundryConfig: FoundryConfigWorkspaceResponse | null,
  recentObjectTypeIds: string[] = [],
  recentObjectTypes?: OntologyObjectTypeReference[],
  registryObjectTypes?: ObjectType[]
): OntologyDiscoverGroups {
  const sortedObjectTypes = sortObjectTypesForDiscover(objectTypes, foundryConfig);
  const runtimeObjectTypes = sortedObjectTypes.filter((objectType) => !objectType.localDraft);
  const recentCandidates = registryObjectTypes?.filter(objectType => !objectType.localDraft) ?? runtimeObjectTypes;
  return {
    sortedObjectTypes,
    pendingDraftObjectTypes: sortedObjectTypes.filter((objectType) => objectType.localDraft),
    recentRuntimeObjectTypes: runtimeObjectTypes.slice(0, ONTOLOGY_DISCOVER_PREVIEW_LIMIT),
    recentlyViewedObjectTypes: ontologyDiscoverObjectTypes(recentCandidates, recentObjectTypes, recentObjectTypeIds)
      .slice(0, ONTOLOGY_DISCOVER_PREVIEW_LIMIT)
  };
}

export function ontologyDiscoverObjectTypes(
  objectTypes: ObjectType[],
  references: OntologyObjectTypeReference[] | undefined,
  legacyIds: string[] = []
): ObjectType[] {
  const byKey = new Map(objectTypes.map(objectType => [ontologyScopedResourceKey(ontologyObjectTypeReference(objectType)), objectType]));
  if (references) return references.flatMap(ref => {
    const objectType = byKey.get(ontologyScopedResourceKey(ref));
    return objectType ? [objectType] : [];
  });
  const byId = new Map<string, ObjectType | null>();
  for (const objectType of byKey.values()) byId.set(objectType.id, byId.has(objectType.id) ? null : objectType);
  return legacyIds.flatMap(id => {
    const objectType = byId.get(id);
    return objectType ? [objectType] : [];
  });
}

export function buildOntologyDiscoverAuxiliaryGroups(
  actionTypes: ActionType[],
  logicFunctions: LogicFunctionDefinition[],
  limit = ONTOLOGY_DISCOVER_PREVIEW_LIMIT
): OntologyDiscoverAuxiliaryGroups {
  return {
    recentActionTypes: stableNewestFirst(actionTypes, (actionType) => actionType.editedAt).slice(0, limit),
    recentFunctions: stableNewestFirst(logicFunctions, (definition) => definition.updatedAt).slice(0, limit)
  };
}

function stableNewestFirst<T>(items: T[], timestamp: (item: T) => string | undefined): T[] {
  return items
    .map((item, index) => ({ index, item, timestamp: timestampValue(timestamp(item)) }))
    .sort((left, right) => right.timestamp - left.timestamp || left.index - right.index)
    .map(({ item }) => item);
}

function timestampValue(value: string | undefined): number {
  if (!value) return 0;
  return Date.parse(value) || 0;
}

export function buildOntologyDiscoverCardModel({
  i18n,
  links,
  groups = [],
  objectType
}: {
  i18n: I18nApi;
  links: LinkType[];
  groups?: OntologyGroup[];
  objectType: ObjectType;
}): OntologyDiscoverCardModel {
  const dependents = links.filter((link) => isRelatedLink(objectType, link)).length;
  const propertyCount = objectTypePropertyIds(objectType).length;
  const sourceCount = objectType.dataSources?.length ?? 0;
  const status = objectResourceStatus(objectType);
  return {
    className: [
      "ontology-discover-card",
      objectType.localDraft ? "is-draft" : null,
      !objectType.localDraft ? `is-${status}` : null
    ].filter(Boolean).join(" "),
    dependencyLabel: i18n.t("ontology.discover.dependents", { count: i18n.number(dependents) }),
    description: objectTypeDescription(objectType, i18n),
    displayName: objectTypeDisplayName(objectType, i18n),
    groupBadges: objectGroupBadges(objectType, groups, i18n.locale),
    propertyLabel: i18n.t("common.properties", { count: i18n.number(propertyCount) }),
    sampleLabel: objectRecordCountLabel(objectType, i18n),
    sourceCount,
    sourceLabel: i18n.t("common.sources", { count: i18n.number(sourceCount) }),
    status
  };
}

function objectGroupBadges(objectType: ObjectType, groups: OntologyGroup[], locale: string): Array<{ count?: number; label: string }> {
  const objectGroupIds = new Set(objectType.groups ?? []);
  const configuredGroups = groups
    .filter((group) => objectGroupIds.has(group.id) || group.objectTypeIds.includes(objectType.id))
    .map((group) => ({
      count: group.objectTypeIds.length,
      label: localizedText(group.label, locale) ?? group.name ?? group.id
    }));
  if (configuredGroups.length) {
    return configuredGroups.filter((group, index, values) => values.findIndex((candidate) => candidate.label === group.label) === index).slice(0, 2);
  }
  return objectType.category ? [{ label: objectType.category }] : [];
}

export function objectResourceStatus(objectType: ObjectType): string {
  if (objectType.localDraft) return objectType.draftStatus ?? "draft";
  if (!objectTypePropertyIds(objectType).length) return "planned";
  if (!objectType.dataSources?.length) return "partial";
  return "ready";
}

function objectRecordCountLabel(objectType: ObjectType, i18n: I18nApi): string {
  const count = objectRecordCount(objectType);
  if (count !== undefined) return i18n.t("common.objects", { count: i18n.number(count) });
  if (objectType.localDraft) return i18n.t("ontology.objectIndex.pendingPublication");
  return i18n.t(`ontology.objectIndex.${objectRecordCountStatus(objectType)}`);
}

export function buildOntologyHistoryRows({
  foundryConfig,
  i18n,
  limit = 8,
  objectTypes
}: {
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  i18n: I18nApi;
  limit?: number;
  objectTypes: ObjectType[];
}): OntologyHistoryRow[] {
  const drafts = foundryConfig?.drafts ?? [];
  if (drafts.length) {
    return drafts.slice(0, limit).map((draft) => ({
      id: draft.draftId,
      ...(draft.status !== "published" && draft.status !== "rejected" ? { draftId: draft.draftId } : {}),
      title: draft.title,
      detail: draft.kind,
      status: draft.status,
      updatedAt: draft.updatedAt,
      payload: draft
    }));
  }
  return objectTypes.slice(0, limit).map((objectType) => ({
    id: objectType.id,
    title: objectTypeDisplayName(objectType, i18n),
    detail: i18n.t("ontology.objectTypes"),
    status: objectType.localDraft ? "draft" : "ready",
    updatedAt: objectType.editedAt ?? foundryConfig?.generatedAt,
    payload: objectType
  }));
}

export function restorableObjectTypeResources(
  version: OntologyVersionsResponse["versions"][number]
): OntologyVersionsResponse["versions"][number]["affectedResources"] {
  if (version.state === "active") return [];
  return version.affectedResources.filter((resource) => resource.kind === "object_type" && !resource.deleted);
}

export function formatOntologySyncTimestamp(value: string | undefined, i18n: Pick<I18nApi, "locale">): string | null {
  return value ? new Date(value).toLocaleString(i18n.locale, { dateStyle: "short", timeStyle: "short" }) : null;
}

export function formatHistoryTimestamp(value: string | undefined, i18n: Pick<I18nApi, "locale" | "status">): string {
  if (!value) return i18n.status("unknown");
  const timestamp = Date.parse(value);
  if (!timestamp) return i18n.status("unknown");
  return new Date(timestamp).toLocaleString(i18n.locale, { dateStyle: "short", timeStyle: "short" });
}
