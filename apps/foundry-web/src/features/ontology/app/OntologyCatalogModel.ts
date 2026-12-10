import { ontologyScopedResourceKey } from "#shared/ontology";
import type { I18nApi } from "../../../i18n/core";
import { ontologyPropertyDefinitionCandidates, ontologyPropertyLocator } from "../../../shared/ontology-definition-selection";
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";
import { selectedLinkForSelection } from "../../../shared/selection-model";
import type {
  LinkType,
  LocalizedText,
  ObjectType,
  OntologyProperty,
  OntologyRegistryResponse,
  OntologyResourceCategory,
  Selection
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceEditorKind } from "../../../shared/ontology-auxiliary-resource-model";

export type OntologyCatalogEntry = {
  id: string;
  key?: string;
  title: string;
  description: string;
  category: OntologyResourceCategory;
  icon: string;
  status: string;
  stats: string[];
  detailRows?: Array<{ label: string; value: string }>;
  selectionType: string;
  payload: unknown;
};

export function selectedOntologyCatalogEntry({
  data,
  i18n,
  links,
  projectId,
  selection
}: {
  data: OntologyRegistryResponse;
  i18n: I18nApi;
  links: LinkType[];
  projectId?: string;
  selection: Selection;
}): OntologyCatalogEntry | null {
  if (!selection) return null;
  if (selection.type === "link") {
    const link = selectedLinkForSelection(links, selection);
    return link ? ontologyLinkEntries([link], i18n)[0] ?? null : null;
  }
  if (selection.type === "ontologyProperty") {
    const scope = projectBindingFromUnknown(selection.payload) ?? { projectId };
    const candidates = ontologyPropertyDefinitionCandidates(data.objectTypes, selection.id, scope);
    const candidate = candidates.length === 1 ? candidates[0] : undefined;
    return candidate ? ontologyPropertyEntry(candidate.objectType, candidate.property, i18n) : null;
  }
  const entries = auxiliaryEntries(data, links, i18n);
  return entries.find((entry) => entry.selectionType === selection.type && entry.id === selection.id) ?? null;
}

export function ontologyPropertyEntries(objectTypes: ObjectType[], i18n: I18nApi): OntologyCatalogEntry[] {
  return objectTypes.flatMap((objectType) =>
    objectType.properties.map((property) => ontologyPropertyEntry(objectType, property, i18n))
  );
}

function ontologyPropertyEntry(objectType: ObjectType, property: OntologyProperty, i18n: I18nApi): OntologyCatalogEntry {
  const { id, payload } = ontologyPropertyLocator(objectType, property);
  const binding = payload.projectBinding;
  const source = binding?.resourceId ? binding.resourceName || binding.resourceId : undefined;
  const title = `${localizedText(objectType.label ?? objectType.name ?? objectType.id, i18n, objectType.id)} / ${localizedText(property.label ?? property.name ?? property.id, i18n, property.id)}`;
  return {
    id,
    key: ontologyScopedResourceKey({ ...binding, id }),
    title,
    description: localizedText(property.description, i18n, property.sourceField ?? property.id),
    category: "properties",
    icon: "properties",
    status: property.required ? "ready" : "partial",
    stats: [
      String(property.type ?? "string"),
      property.required ? i18n.t("detail.required") : i18n.t("ontology.catalog.optional"),
      objectType.id,
      ...(source ? [source] : [])
    ],
    detailRows: compactDetailRows([
      { label: i18n.t("detail.apiName"), value: property.id },
      { label: i18n.t("detail.propertySource"), value: property.sourceField },
      { label: i18n.t("detail.backingDatasource"), value: source },
      { label: i18n.t("ontology.auxEditor.valueTypeId"), value: property.valueTypeId },
      { label: i18n.t("createMenu.sharedProperty.title"), value: property.sharedPropertyId }
    ]),
    selectionType: "ontologyProperty",
    payload
  };
}

export function ontologyLinkEntries(links: LinkType[], i18n: I18nApi): OntologyCatalogEntry[] {
  return links.map((link) => {
    const binding = projectBindingFromUnknown(link);
    return {
      id: link.id,
      key: ontologyScopedResourceKey(link),
      title: localizedText(link.label ?? link.name ?? link.id, i18n, link.id),
      description: localizedText(link.description, i18n, `${link.from} -> ${link.to}`),
      category: "linkTypes",
      icon: "git-merge",
      status: link.implemented ? "ready" : link.status ?? "planned",
      stats: [i18n.t(`detail.cardinality.${link.cardinality}`), `${link.from} -> ${link.to}`,
        i18n.t("common.sources", { count: i18n.number(link.dataSources.length) }),
        ...(binding?.resourceId ? [binding.resourceName || binding.resourceId] : [])],
      detailRows: compactDetailRows([
        { label: i18n.t("detail.apiName"), value: link.id },
        { label: i18n.t("detail.linkDirection"), value: `${link.from} -> ${link.to}` },
        { label: i18n.t("common.sources", { count: i18n.number(link.dataSources.length) }), value: link.dataSources.join(", ") }
      ]),
      selectionType: "link",
      payload: link
    };
  });
}

export function ontologySharedPropertyEntries(
  sharedProperties: NonNullable<OntologyRegistryResponse["sharedProperties"]>,
  i18n: I18nApi
): OntologyCatalogEntry[] {
  return sharedProperties.map((property) => ({
    id: property.id,
    title: localizedText(property.label ?? property.name ?? property.id, i18n, property.id),
    description: localizedText(property.description, i18n, property.id),
    category: "sharedProperties",
    icon: "globe-network",
    status: property.status,
    stats: [
      String(property.type),
      i18n.t("common.objectTypes", { count: i18n.number(property.objectTypeIds.length) }),
      i18n.t("common.properties", { count: i18n.number(property.propertyIds.length) })
    ],
    detailRows: compactDetailRows([
      { label: i18n.t("detail.apiName"), value: property.apiName },
      { label: i18n.t("detail.visibility"), value: property.visibility },
      { label: i18n.t("detail.properties"), value: shortList(property.propertyIds) },
      { label: i18n.t("detail.required"), value: i18n.number(property.requiredCount) },
      { label: i18n.t("ontology.auxEditor.metadataFields"), value: property.metadataFields?.join(", ") },
      { label: i18n.t("ontology.auxEditor.valueTypeId"), value: property.valueTypeId }
    ]),
    selectionType: "ontologySharedProperty",
    payload: property
  }));
}

export function ontologyGroupEntries(
  groups: NonNullable<OntologyRegistryResponse["groups"]>,
  i18n: I18nApi
): OntologyCatalogEntry[] {
  return groups.map((group) => ({
    id: group.id,
    title: localizedText(group.label ?? group.name ?? group.id, i18n, group.id),
    description: localizedText(group.description, i18n, group.id),
    category: "groups",
    icon: "applications",
    status: group.status,
    stats: [i18n.t("common.objectTypes", { count: i18n.number(group.objectTypeIds.length) })],
    detailRows: compactDetailRows([
      { label: i18n.t("detail.apiName"), value: group.apiName },
      { label: i18n.t("detail.visibility"), value: group.visibility },
      { label: i18n.t("common.objectTypes", { count: i18n.number(group.objectTypeIds.length) }), value: shortList(group.objectTypeIds) },
      { label: i18n.t("ontology.auxEditor.searchable"), value: group.searchable ? i18n.t("ontology.auxEditor.searchable") : undefined },
      { label: i18n.t("ontology.auxEditor.filterable"), value: group.filterable ? i18n.t("ontology.auxEditor.filterable") : undefined }
    ]),
    selectionType: "ontologyGroup",
    payload: group
  }));
}

export function ontologyInterfaceEntries(
  interfaces: NonNullable<OntologyRegistryResponse["interfaces"]>,
  i18n: I18nApi
): OntologyCatalogEntry[] {
  return interfaces.map((item) => ({
    id: item.id,
    title: localizedText(item.label ?? item.name ?? item.id, i18n, item.id),
    description: localizedText(item.description, i18n, item.id),
    category: "interfaces",
    icon: "widget",
    status: item.status,
    stats: [
      i18n.t("common.objectTypes", { count: i18n.number(item.implementedBy.length) }),
      i18n.t("common.properties", { count: i18n.number(item.propertyIds.length) }),
      i18n.t("detail.links")
    ],
    detailRows: compactDetailRows([
      { label: i18n.t("detail.apiName"), value: item.apiName },
      { label: i18n.t("detail.visibility"), value: item.visibility },
      { label: i18n.t("ontology.auxEditor.implementedBy"), value: shortList(item.implementedBy) },
      { label: i18n.t("detail.required"), value: shortList((item.propertyRequirements ?? []).filter((property) => property.required).map((property) => property.propertyId)) },
      { label: i18n.t("ontology.catalog.optionalProperties"), value: shortList((item.propertyRequirements ?? []).filter((property) => !property.required).map((property) => property.propertyId)) },
      { label: i18n.t("ontology.auxEditor.linkTypeConstraints"), value: shortList((item.linkTypeConstraints ?? []).map((constraint) => `${constraint.targetId} (${constraint.fulfilledByLinkTypeIds.join(", ")})`)) }
    ]),
    selectionType: "ontologyInterface",
    payload: item
  }));
}

export function ontologyValueTypeEntries(
  valueTypes: NonNullable<OntologyRegistryResponse["valueTypes"]>,
  i18n: I18nApi
): OntologyCatalogEntry[] {
  return valueTypes.map((valueType) => ({
    id: valueType.id,
    title: localizedText(valueType.label ?? valueType.name ?? valueType.id, i18n, valueType.id),
    description: localizedText(valueType.description, i18n, valueType.id),
    category: "valueTypes",
    icon: "numerical",
    status: valueType.status,
    stats: [
      String(valueType.baseType),
      i18n.t("common.properties", { count: i18n.number(valueType.usedByProperties.length) }),
      ...valueType.constraints.slice(0, 2)
    ],
    detailRows: compactDetailRows([
      { label: i18n.t("detail.apiName"), value: valueType.apiName },
      { label: i18n.t("ontology.auxEditor.version"), value: valueType.version },
      { label: i18n.t("ontology.auxEditor.baseType"), value: String(valueType.baseType) },
      { label: i18n.t("ontology.auxEditor.constraints"), value: shortList(valueType.constraints) },
      { label: i18n.t("ontology.auxEditor.previewValue"), value: valueType.previewValue === undefined ? undefined : String(valueType.previewValue) },
      { label: i18n.t("detail.properties"), value: shortList(valueType.usedByProperties) }
    ]),
    selectionType: "ontologyValueType",
    payload: valueType
  }));
}

export function ontologyCodeRepositoryEntries(
  repositories: NonNullable<OntologyRegistryResponse["ontologyCodeRepositories"]>,
  i18n: I18nApi
): OntologyCatalogEntry[] {
  return repositories.map((repository) => ({
    id: repository.id,
    title: localizedText(repository.label ?? repository.name ?? repository.id, i18n, repository.id),
    description: localizedText(repository.description, i18n, repository.repositoryId ?? repository.id),
    category: "ontologyCode",
    icon: "code",
    status: repository.status,
    stats: [
      repository.source,
      repository.branch ?? "main",
      i18n.t("ontology.catalog.fileCount", { count: i18n.number(repository.filePaths.length) })
    ],
    detailRows: compactDetailRows([
      { label: i18n.t("detail.apiName"), value: repository.apiName },
      { label: i18n.t("ontology.auxEditor.repositoryId"), value: repository.repositoryId },
      { label: i18n.t("ontology.auxEditor.branch"), value: repository.branch },
      { label: i18n.t("ontology.auxEditor.imports"), value: formatOntologyImports(repository.ontologyImports, i18n) },
      { label: i18n.t("ontology.auxEditor.filePaths"), value: shortList(repository.filePaths) }
    ]),
    selectionType: "ontologyCodeRepository",
    payload: repository
  }));
}

export function categoryTitle(category: OntologyResourceCategory, i18n: I18nApi): string {
  const labels: Record<OntologyResourceCategory, string> = {
    objectTypes: i18n.t("managerNav.objectTypes"),
    sourceMappings: i18n.t("managerNav.sourceMappings"),
    health: i18n.t("catalog.health"),
    properties: i18n.t("managerNav.properties"),
    sharedProperties: i18n.t("managerNav.sharedProperties"),
    linkTypes: i18n.t("managerNav.linkTypes"),
    actionTypes: i18n.t("managerNav.actionTypes"),
    groups: i18n.t("managerNav.groups"),
    interfaces: i18n.t("managerNav.interfaces"),
    functions: i18n.t("managerNav.functions"),
    valueTypes: i18n.t("managerNav.valueTypes"),
    ontologyCode: i18n.t("createMenu.ontologyCode.title")
  };
  return labels[category];
}

export function ontologyResourceCategoryFromAuxiliaryKind(
  kind: OntologyAuxiliaryResourceEditorKind
): Extract<OntologyResourceCategory, "linkTypes" | "sharedProperties" | "groups" | "interfaces" | "valueTypes" | "ontologyCode"> {
  if (kind === "linkType") return "linkTypes";
  if (kind === "sharedProperty") return "sharedProperties";
  if (kind === "group") return "groups";
  if (kind === "interface") return "interfaces";
  if (kind === "ontologyCode") return "ontologyCode";
  return "valueTypes";
}

function auxiliaryEntries(
  data: OntologyRegistryResponse,
  links: LinkType[],
  i18n: I18nApi
): OntologyCatalogEntry[] {
  return [
    ...ontologyLinkEntries(links, i18n),
    ...ontologySharedPropertyEntries(data.sharedProperties ?? [], i18n),
    ...ontologyGroupEntries(data.groups ?? [], i18n),
    ...ontologyInterfaceEntries(data.interfaces ?? [], i18n),
    ...ontologyValueTypeEntries(data.valueTypes ?? [], i18n),
    ...ontologyCodeRepositoryEntries(data.ontologyCodeRepositories ?? [], i18n)
  ];
}

function compactDetailRows(rows: Array<{ label: string; value: string | undefined }>): Array<{ label: string; value: string }> {
  return rows.flatMap((row) => {
    const value = row.value?.trim();
    return value ? [{ label: row.label, value }] : [];
  });
}

function shortList(values: string[] | undefined, limit = 6): string {
  const filtered = (values ?? []).map((value) => value.trim()).filter(Boolean);
  if (!filtered.length) return "";
  const visible = filtered.slice(0, limit);
  const remaining = filtered.length - visible.length;
  return remaining > 0 ? `${visible.join(", ")} +${remaining}` : visible.join(", ");
}

function formatOntologyImports(
  imports: NonNullable<NonNullable<OntologyRegistryResponse["ontologyCodeRepositories"]>[number]["ontologyImports"]> | undefined,
  i18n: I18nApi
): string | undefined {
  if (!imports) return undefined;
  return [
    i18n.t("common.objectTypes", { count: i18n.number(imports.objectTypeIds.length) }),
    `${i18n.number(imports.linkTypeIds.length)} ${i18n.t("detail.links")}`,
    `${i18n.number(imports.interfaceIds.length)} ${i18n.t("detail.interfaces")}`
  ].join(", ");
}

function localizedText(value: unknown, i18n: I18nApi, fallback = ""): string {
  if (typeof value === "string") return value.trim() || fallback;
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const text = value as LocalizedText;
  if (typeof text === "string") return text.trim() || fallback;
  return text.translations?.[i18n.locale]?.trim()
    || text.default?.trim()
    || fallback;
}
