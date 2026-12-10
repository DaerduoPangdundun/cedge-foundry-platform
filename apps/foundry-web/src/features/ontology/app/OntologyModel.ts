import type { I18nApi } from "../../../i18n";
import { codeRepositoryResourcePath } from "../../../shared/code-repository-route";
import { selectedLinkForSelection, selectedObjectTypeForSelection } from "../../../shared/selection-model";
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";
import { ontologyPropertyDefinitionCandidates } from "../../../shared/ontology-definition-selection";
import { localizedLogicText } from "../../../shared/ontology-function-model";
import { objectRecordCount, objectRecordCountStatus, objectTypeMatchesEndpoint, relatedOntologyLinks } from "../../../shared/ontology-relations";
import type {
  ActionType,
  FoundryConfigDraftRecord,
  LinkType,
  ObjectType,
  OntologyCatalogHealthIssue,
  OntologyCatalogResponse,
  OntologyRegistryResponse,
  OntologyResourceCategory,
  OntologySourceMapping,
  Selection
} from "../../../shared/types";
import { matchesQuery } from "../../../shared/utils";
import { objectTypeDescription, objectTypeDisplayName, objectTypePropertyIds } from "../../../shared/foundry-model";
import type {
  OntologyAuxiliaryUsageModel,
  OntologyAuxiliaryUsageRow
} from "../../../shared/ontology-usage-model";
import {
  canonicalOntologySharedPropertyId,
  ontologyScopedResourceKey,
  ontologySharedPropertyIdsEqual,
  resolveOntologyLinkObjectType
} from "#shared/ontology";

export type OntologyViewState = {
  allLinks: LinkType[];
  allObjectTypes: ObjectType[];
  draftObjectTypes: ObjectType[];
  healthIssues: OntologyCatalogHealthIssue[];
  objectTypes: ObjectType[];
  selectedObjectType: ObjectType | null;
  sourceMappings: OntologySourceMapping[];
  visibleLinks: LinkType[];
};

export type OntologyCatalogRowModel = {
  description: string;
  displayName: string;
  relatedLinkKeys: string[];
  sourceLabel?: string;
  linkLabel: string;
  propertyLabel: string;
  sampleLabel: string;
  status: string;
};

export function buildOntologyViewState({
  catalog,
  registryObjectTypes,
  query,
  selection
}: {
  catalog?: OntologyCatalogResponse | null;
  registryObjectTypes?: ObjectType[];
  query: string;
  selection: Selection;
}): OntologyViewState {
  const allLinks = catalog?.links ?? [];
  const catalogModel = catalog ?? {
    canonicalObjectTypes: [],
    draftObjectTypes: [],
    sourceMappings: [],
    healthIssues: []
  };
  const allObjectTypes = [...catalogModel.draftObjectTypes, ...catalogModel.canonicalObjectTypes];
  const selectableObjectTypes = registryObjectTypes
    ? [...catalogModel.draftObjectTypes, ...registryObjectTypes]
    : allObjectTypes;
  const objectTypes = catalogModel.canonicalObjectTypes.filter((objectType) => matchesQuery(query, objectType));
  return {
    allLinks,
    allObjectTypes,
    draftObjectTypes: catalogModel.draftObjectTypes.filter((objectType) => matchesQuery(query, objectType)),
    healthIssues: catalogModel.healthIssues,
    objectTypes,
    selectedObjectType: selectedObjectTypeForSelection(selectableObjectTypes, selection),
    sourceMappings: catalogModel.sourceMappings.filter((mapping) =>
      (selection?.type === "sourceMapping" && mapping.id === selection.id) || matchesQuery(query, mapping)),
    visibleLinks: allLinks.filter((link) => linkConnectsObjectTypes(link, objectTypes))
  };
}

export function linkConnectsObjectTypes(link: LinkType, objectTypes: ObjectType[]): boolean {
  return objectTypes.some((objectType) => objectTypeMatchesEndpoint(objectType, link.from))
    && objectTypes.some((objectType) => objectTypeMatchesEndpoint(objectType, link.to));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  return typeof value === "string" ? value.trim() : "";
}

export function pendingOntologyCatalogResources(drafts: readonly FoundryConfigDraftRecord[] = []): {
  pendingOntologyDrafts: FoundryConfigDraftRecord[];
  pendingObjectTypeIds: string[];
  pendingLinkTypeIds: string[];
} {
  const pendingOntologyDrafts = drafts.filter((draft) => draft.status !== "published" && draft.status !== "rejected");
  return {
    pendingOntologyDrafts,
    pendingObjectTypeIds: pendingOntologyDrafts.flatMap((draft) => [
      ...(draft.kind === "ontology_object_type" ? ontologyPayloadIds([draft.payload]) : []),
      ...ontologyPayloadIds(draft.payload.objectTypes)
    ]),
    pendingLinkTypeIds: pendingOntologyDrafts.flatMap((draft) => ontologyPayloadIds(draft.payload.links))
  };
}

function ontologyPayloadIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isRecord).map((resource) => stringField(resource, "id")).filter(Boolean) : [];
}

export function contextualAuxiliaryCreateObjectTypeId(selection: Selection): string | null {
  if (selection?.type !== "ontologyCreateRequest" || !isRecord(selection.payload) || selection.payload.kind !== "linkType") return null;
  return stringField(selection.payload, "initialObjectTypeId") || null;
}

function stringArrayField(record: Record<string, unknown>, field: string): string[] {
  const value = record[field];
  if (!Array.isArray(value)) return [];
  return value.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean);
}

export function buildOntologyCatalogRowModel({
  i18n,
  links,
  objectType,
  objectTypes = [objectType],
  projectId
}: {
  i18n: I18nApi;
  links: LinkType[];
  objectType: ObjectType;
  objectTypes?: readonly ObjectType[];
  projectId?: string | null;
}): OntologyCatalogRowModel {
  const propertyCount = objectTypePropertyIds(objectType).length;
  const relatedLinkKeys = Array.from(new Set(relatedOntologyLinks(objectType, objectTypes, links, projectId)
    .map(ontologyScopedResourceKey)));
  const binding = projectBindingFromUnknown(objectType);
  return {
    description: objectTypeDescription(objectType, i18n) || objectType.id,
    displayName: objectTypeDisplayName(objectType, i18n),
    relatedLinkKeys,
    ...(binding?.resourceId ? { sourceLabel: binding.resourceName || binding.resourceId } : {}),
    linkLabel: i18n.t("ontology.discover.dependents", { count: i18n.number(relatedLinkKeys.length) }),
    propertyLabel: i18n.t("common.properties", { count: i18n.number(propertyCount) }),
    sampleLabel: objectRecordCountLabel(objectType, i18n),
    status: catalogObjectStatus(objectType, propertyCount)
  };
}

function objectRecordCountLabel(objectType: ObjectType, i18n: I18nApi): string {
  const count = objectRecordCount(objectType);
  if (count !== undefined) return i18n.t("common.objects", { count: i18n.number(count) });
  if (objectType.localDraft) return i18n.t("ontology.objectIndex.pendingPublication");
  return i18n.t(`ontology.objectIndex.${objectRecordCountStatus(objectType)}`);
}

export function catalogObjectStatus(objectType: ObjectType, propertyCount = objectTypePropertyIds(objectType).length): string {
  if (objectType.localDraft) return objectType.draftStatus ?? "draft";
  return propertyCount ? "ready" : "planned";
}

export type OntologyObjectCatalogFilters = {
  backing: "all" | "backed" | "multi" | "unbacked";
  index: "all" | "ready" | "indexing" | "stale" | "unavailable";
  status: "all" | "ready" | "planned" | "draft" | "in_review";
};

export function filterOntologyObjectTypes(
  objectTypes: ObjectType[],
  filters: OntologyObjectCatalogFilters
): ObjectType[] {
  return objectTypes.filter((objectType) => {
    const status = catalogObjectStatus(objectType);
    if (filters.status !== "all"
      && !(filters.status === "draft" && objectType.localDraft)
      && status !== filters.status) return false;
    const datasourceCount = objectType.dataSources?.length ?? 0;
    if (filters.backing === "backed" && datasourceCount === 0) return false;
    if (filters.backing === "unbacked" && datasourceCount > 0) return false;
    if (filters.backing === "multi" && datasourceCount <= 1) return false;
    return filters.index === "all" || objectRecordCountStatus(objectType) === filters.index;
  });
}

export function ontologyAuxiliaryResourceIsEditable({
  category,
  payload
}: {
  category: OntologyResourceCategory;
  payload?: unknown;
}): boolean {
  if (category === "valueTypes" && isRecord(payload) && payload.editableInProject === false) return false;
  if (category !== "ontologyCode") return true;
  return isRecord(payload) && stringField(payload, "source") === "code_repository";
}

export function buildOntologyAuxiliaryUsageModel({
  category,
  id,
  i18n,
  payload,
  registry
}: {
  category: OntologyResourceCategory;
  id: string;
  i18n: I18nApi;
  payload?: unknown;
  registry: OntologyRegistryResponse;
}): OntologyAuxiliaryUsageModel {
  const rows: OntologyAuxiliaryUsageRow[] = [];
  const pushRow = uniqueUsageRowPusher(rows);
  const objectTypes = registry.objectTypes ?? [];
  const links = registry.links ?? [];
  const queryPatterns = registry.queryPatterns ?? [];
  const sharedProperties = registry.sharedProperties ?? [];
  const interfaces = registry.interfaces ?? [];
  const valueTypes = registry.valueTypes ?? [];
  const repositories = registry.ontologyCodeRepositories ?? [];
  const payloadRecord = isRecord(payload) ? payload : {};
  const payloadPropertyIds = new Set(stringArrayField(payloadRecord, "propertyIds"));
  const payloadUsedByProperties = new Set(stringArrayField(payloadRecord, "usedByProperties"));
  const payloadImports = isRecord(payloadRecord.ontologyImports) ? payloadRecord.ontologyImports : {};

  if (category === "linkTypes") {
    const link = selectedLinkForSelection(links, { type: "link", id, payload });
    const linkRecord = isRecord(link) ? link : payloadRecord;
    const from = stringField(linkRecord, "from");
    const to = stringField(linkRecord, "to");
    if (from && to) {
      const scope = link ?? projectBindingFromUnknown(payloadRecord) ?? {};
      const fromObject = resolveOntologyLinkObjectType(objectTypes, scope, from);
      const toObject = resolveOntologyLinkObjectType(objectTypes, scope, to);
      pushRow({
        id: `endpoint:${from}:${to}`,
        icon: "layout-auto",
        kind: i18n.t("common.objectTypes", { count: i18n.number(2) }),
        label: `${fromObject ? objectTypeDisplayName(fromObject, i18n) : from} -> ${toObject ? objectTypeDisplayName(toObject, i18n) : to}`,
        detail: i18n.t("ontology.usage.linkEndpoints"),
        references: [stringField(linkRecord, "cardinality")]
      });
    }
    for (const pattern of queryPatterns.filter((pattern) => pattern.traverses.includes(id))) {
      pushRow(queryPatternUsageRow(pattern, i18n));
    }
    for (const item of interfaces) {
      const constraints = (item.linkTypeConstraints ?? []).filter((constraint) => constraint.fulfilledByLinkTypeIds.includes(id));
      if (constraints.length) pushRow(interfaceUsageRow(item, i18n, constraints.map((constraint) => `${constraint.targetKind}:${constraint.targetId}`)));
    }
    for (const repository of repositories.filter((repository) => repository.ontologyImports?.linkTypeIds.includes(id))) {
      pushRow(codeRepositoryUsageRow(repository, i18n));
    }
  } else if (category === "sharedProperties") {
    for (const item of objectTypes) {
      const properties = item.properties.filter((property) =>
        ontologySharedPropertyIdsEqual(property.sharedPropertyId, id)
        || payloadPropertyIds.has(`${item.id}.${property.id}`)
      );
      if (properties.length) pushRow(objectTypeUsageRow(item, i18n, properties.map((property) => property.id)));
    }
    for (const item of interfaces) {
      const requirements = (item.propertyRequirements ?? []).filter((requirement) =>
        ontologySharedPropertyIdsEqual(requirement.sharedPropertyId, id)
      );
      if (requirements.length) pushRow(interfaceUsageRow(item, i18n, requirements.map((requirement) => requirement.propertyId)));
    }
    const valueTypeId = stringField(payloadRecord, "valueTypeId");
    const valueType = valueTypes.find((item) => item.id === valueTypeId);
    if (valueType) pushRow(valueTypeUsageRow(valueType, i18n));
  } else if (category === "groups") {
    const group = registry.groups?.find((candidate) => candidate.id === id);
    const memberIds = new Set(group?.objectTypeIds ?? stringArrayField(payloadRecord, "objectTypeIds"));
    for (const item of objectTypes.filter((objectType) => memberIds.has(objectType.id))) {
      pushRow(objectTypeUsageRow(item, i18n, [id]));
    }
  } else if (category === "interfaces") {
    const implementedBy = new Set([
      ...stringArrayField(payloadRecord, "implementedBy"),
      ...objectTypes.filter((objectType) => (objectType.interfaces ?? []).includes(id)).map((objectType) => objectType.id)
    ]);
    for (const item of objectTypes.filter((objectType) => implementedBy.has(objectType.id))) {
      pushRow(objectTypeUsageRow(item, i18n, [id]));
    }
    for (const item of interfaces.filter((item) => item.extendsInterfaceIds?.includes(id))) {
      pushRow(interfaceUsageRow(item, i18n, [i18n.t("ontology.usage.extendsInterface")]));
    }
    for (const item of interfaces) {
      const constraints = (item.linkTypeConstraints ?? []).filter((constraint) => constraint.targetKind === "interface" && constraint.targetId === id);
      if (constraints.length) pushRow(interfaceUsageRow(item, i18n, constraints.map((constraint) => constraint.id)));
    }
    for (const actionTypeId of stringArrayField(payloadRecord, "actionTypeIds")) {
      pushRow({
        id: `action:${actionTypeId}`,
        icon: "endorsed",
        kind: i18n.t("managerNav.actionTypes"),
        label: actionTypeId,
        detail: i18n.t("ontology.usage.interfaceActionBinding"),
        references: [id]
      });
    }
    for (const repository of repositories.filter((repository) => repository.ontologyImports?.interfaceIds.includes(id))) {
      pushRow(codeRepositoryUsageRow(repository, i18n));
    }
  } else if (category === "valueTypes") {
    for (const item of objectTypes) {
      const properties = item.properties.filter((property) =>
        property.valueTypeId === id || payloadUsedByProperties.has(`${item.id}.${property.id}`)
      );
      if (properties.length) pushRow(objectTypeUsageRow(item, i18n, properties.map((property) => property.id)));
    }
    for (const property of sharedProperties.filter((property) => property.valueTypeId === id)) {
      pushRow(sharedPropertyUsageRow(property, i18n, property.propertyIds.slice(0, 6)));
    }
    for (const item of interfaces) {
      const requirements = (item.propertyRequirements ?? []).filter((requirement) => requirement.valueTypeId === id);
      if (requirements.length) pushRow(interfaceUsageRow(item, i18n, requirements.map((requirement) => requirement.propertyId)));
    }
    for (const valueType of valueTypes) {
      const constraints = (valueType.constraintDefinitions ?? []).filter((constraint) =>
        constraint.nestedValueTypeId === id || Object.values(constraint.fieldValueTypeIds ?? {}).includes(id)
      );
      if (constraints.length) pushRow(valueTypeUsageRow(valueType, i18n, constraints.map((constraint) => constraint.kind)));
    }
  } else if (category === "ontologyCode") {
    const imported = [i18n.t("ontology.usage.importedByCode")];
    for (const objectTypeId of stringArrayField(payloadImports, "objectTypeIds")) {
      const objectType = objectTypes.find((item) => item.id === objectTypeId);
      const row = objectTypeUsageRow(objectType ?? fallbackObjectType(objectTypeId), i18n, imported);
      pushRow(objectType ? row : { ...row, target: undefined });
    }
    for (const linkTypeId of stringArrayField(payloadImports, "linkTypeIds")) {
      const link = links.find((item) => item.id === linkTypeId);
      pushRow({
        id: `link:${linkTypeId}`,
        icon: "git-merge",
        kind: i18n.t("managerNav.linkTypes"),
        label: localizedLogicText(link?.label, i18n, linkTypeId),
        detail: link ? `${link.from} -> ${link.to}` : linkTypeId,
        references: imported,
        ...(link ? { target: { type: "link", id: link.id } } : {})
      });
    }
    for (const interfaceId of stringArrayField(payloadImports, "interfaceIds")) {
      const item = interfaces.find((candidate) => candidate.id === interfaceId);
      const row = interfaceUsageRow(item ?? {
        id: interfaceId,
        label: interfaceId,
        description: interfaceId,
        propertyIds: [],
        actionTypeIds: [],
        implementedBy: [],
        status: "planned"
      }, i18n, imported);
      pushRow(item ? row : { ...row, target: undefined });
    }
    const projectBinding = isRecord(payloadRecord.projectBinding) ? payloadRecord.projectBinding : {};
    const projectId = stringField(payloadRecord, "projectId") || stringField(projectBinding, "projectId");
    const repoId = stringField(payloadRecord, "repositoryId");
    const branch = stringField(payloadRecord, "branch");
    const hasCodeWorkspace = stringField(payloadRecord, "source") === "code_repository" && projectId && repoId && branch;
    for (const filePath of stringArrayField(payloadRecord, "filePaths")) {
      pushRow({
        id: `file:${filePath}`,
        icon: "document",
        kind: i18n.t("ontology.usage.codeFile"),
        label: filePath,
        detail: i18n.t("ontology.usage.codeFileDetail"),
        references: [branch || "main"],
        ...(hasCodeWorkspace ? { href: codeRepositoryResourcePath({ projectId, repoId, branch, filePath }) } : {})
      });
    }
  } else if (category === "properties") {
    const candidates = ontologyPropertyDefinitionCandidates(objectTypes, id, projectBindingFromUnknown(payload) ?? {});
    const { objectType, property } = candidates.length === 1 ? candidates[0]! : {};
    if (objectType && property) pushRow(objectTypeUsageRow(objectType, i18n, [property.id]));
    const sharedProperty = sharedProperties.find((item) =>
      ontologySharedPropertyIdsEqual(item.id, property?.sharedPropertyId)
    );
    if (sharedProperty) {
      pushRow(sharedPropertyUsageRow(sharedProperty, i18n, [id]));
    }
    const valueType = valueTypes.find((item) => item.id === (property?.valueTypeId ?? sharedProperty?.valueTypeId));
    if (valueType) pushRow(valueTypeUsageRow(valueType, i18n, [id]));
    for (const item of interfaces.filter((candidate) =>
      candidate.propertyIds.includes(id) || (candidate.propertyRequirements ?? []).some((requirement) => requirement.propertyId === id)
    )) {
      pushRow(interfaceUsageRow(item, i18n, [id]));
    }
  }

  return {
    rows,
    stats: usageStats(rows, i18n),
    summary: rows.length
      ? i18n.t("ontology.usage.summary", { count: i18n.number(rows.length) })
      : i18n.t("ontology.usage.noReferences")
  };
}

function uniqueUsageRowPusher(rows: OntologyAuxiliaryUsageRow[]): (row: OntologyAuxiliaryUsageRow) => void {
  const seen = new Set<string>();
  return (row) => {
    if (seen.has(row.id)) return;
    seen.add(row.id);
    rows.push({
      ...row,
      references: row.references.map((reference) => reference.trim()).filter(Boolean)
    });
  };
}

function usageStats(rows: OntologyAuxiliaryUsageRow[], i18n: I18nApi): OntologyAuxiliaryUsageModel["stats"] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([label, count]) => ({
      id: label,
      label,
      value: i18n.number(count)
    }));
}

function objectTypeUsageRow(
  objectType: ObjectType,
  i18n: I18nApi,
  references: string[] = []
): OntologyAuxiliaryUsageRow {
  const binding = projectBindingFromUnknown(objectType);
  const description = objectTypeDescription(objectType, i18n) || objectType.id;
  return {
    id: `object:${binding?.resourceId ? ontologyScopedResourceKey(objectType) : objectType.id}`,
    icon: "cube",
    kind: i18n.t("managerNav.objectTypes"),
    label: objectTypeDisplayName(objectType, i18n),
    detail: [description, binding?.resourceId && (binding.resourceName || binding.resourceId)].filter(Boolean).join(" · "),
    references,
    target: {
      type: "objectType",
      id: objectType.id,
      ...(binding ? { binding } : {})
    }
  };
}

function queryPatternUsageRow(
  pattern: OntologyRegistryResponse["queryPatterns"][number],
  i18n: I18nApi
): OntologyAuxiliaryUsageRow {
  return {
    id: `query-pattern:${pattern.id}`,
    icon: "diagram-tree",
    kind: i18n.t("detail.queryPatterns"),
    label: localizedLogicText(pattern.label, i18n, pattern.id),
    detail: localizedLogicText(pattern.description, i18n, pattern.id),
    references: pattern.traverses
  };
}

function interfaceUsageRow(
  item: NonNullable<OntologyRegistryResponse["interfaces"]>[number],
  i18n: I18nApi,
  references: string[] = []
): OntologyAuxiliaryUsageRow {
  return {
    id: `interface:${item.id}`,
    icon: "widget",
    kind: i18n.t("managerNav.interfaces"),
    label: localizedLogicText(item.label, i18n, item.id),
    detail: localizedLogicText(item.description, i18n, item.id),
    references,
    target: { type: "ontologyInterface", id: item.id }
  };
}

function sharedPropertyUsageRow(
  property: NonNullable<OntologyRegistryResponse["sharedProperties"]>[number],
  i18n: I18nApi,
  references: string[]
): OntologyAuxiliaryUsageRow {
  const id = canonicalOntologySharedPropertyId(property.id);
  return {
    id,
    icon: "globe-network",
    kind: i18n.t("managerNav.sharedProperties"),
    label: localizedLogicText(property.label, i18n, id),
    detail: localizedLogicText(property.description, i18n, id),
    references,
    target: { type: "ontologySharedProperty", id: property.id }
  };
}

function valueTypeUsageRow(
  valueType: NonNullable<OntologyRegistryResponse["valueTypes"]>[number],
  i18n: I18nApi,
  references: string[] = valueType.usedByProperties
): OntologyAuxiliaryUsageRow {
  return {
    id: `value-type:${valueType.id}`,
    icon: "numerical",
    kind: i18n.t("managerNav.valueTypes"),
    label: localizedLogicText(valueType.label, i18n, valueType.id),
    detail: localizedLogicText(valueType.description, i18n, valueType.id),
    references,
    target: { type: "ontologyValueType", id: valueType.id }
  };
}

function codeRepositoryUsageRow(
  repository: NonNullable<OntologyRegistryResponse["ontologyCodeRepositories"]>[number],
  i18n: I18nApi
): OntologyAuxiliaryUsageRow {
  return {
    id: `ontology-code:${repository.id}`,
    icon: "code",
    kind: i18n.t("createMenu.ontologyCode.title"),
    label: localizedLogicText(repository.label, i18n, repository.id),
    detail: repository.repositoryId ?? localizedLogicText(repository.description, i18n, repository.id),
    references: repository.filePaths,
    target: { type: "ontologyCodeRepository", id: repository.id }
  };
}


function fallbackObjectType(id: string): ObjectType {
  return {
    id,
    label: id,
    name: id,
    description: id,
    category: "unknown",
    primaryKey: "",
    displayField: "",
    dataSources: [],
    tools: [],
    properties: []
  };
}
