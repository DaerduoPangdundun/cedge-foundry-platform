import type {
  ActionType,
  LinkType,
  LogicFunctionDefinition,
  ObjectType,
  OntologyCatalogHealthIssue,
  OntologyInterface,
  OntologySourceMapping,
  Selection
} from "../../../shared/types";

export function sourceMappingForHealthIssue(
  issue: OntologyCatalogHealthIssue,
  sourceMappings: OntologySourceMapping[]
): OntologySourceMapping | undefined {
  if (issue.resourceKind !== "source_mapping") return undefined;
  return sourceMappings.find((mapping) => mapping.id === issue.resourceId);
}

export function ontologyDataConnectionSchemaReviewPath(
  href: string,
  sourceId: string,
  projectId?: string
): string | null {
  const normalizedSourceId = sourceId.trim();
  if (!normalizedSourceId) return null;
  try {
    const url = new URL(href);
    url.searchParams.set("section", "dataConnection");
    url.searchParams.set("sourceId", normalizedSourceId);
    url.searchParams.set("sourceTab", "virtualTables");
    url.searchParams.delete("sourceCatalog");
    url.searchParams.delete("syncId");
    if (projectId?.trim()) url.searchParams.set("projectId", projectId.trim());
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function orderedOntologySourceMappings(
  sourceMappings: OntologySourceMapping[],
  focusedMappingId?: string | null
): OntologySourceMapping[] {
  if (!focusedMappingId) return sourceMappings;
  const focusedIndex = sourceMappings.findIndex((mapping) => mapping.id === focusedMappingId);
  if (focusedIndex <= 0) return sourceMappings;
  return [
    sourceMappings[focusedIndex]!,
    ...sourceMappings.slice(0, focusedIndex),
    ...sourceMappings.slice(focusedIndex + 1)
  ];
}

export function ontologyHealthIssueResourceSelection({
  actionTypes,
  functions,
  interfaces,
  issue,
  links,
  objectTypes
}: {
  actionTypes: ActionType[];
  functions: LogicFunctionDefinition[];
  interfaces: OntologyInterface[];
  issue: OntologyCatalogHealthIssue;
  links: LinkType[];
  objectTypes: ObjectType[];
}): Selection {
  if (issue.resourceKind === "object_type") {
    const objectType = objectTypes.find((item) => item.id === issue.resourceId);
    return objectType ? { type: "objectType", id: objectType.id, payload: objectType } : null;
  }
  if (issue.resourceKind === "link_type") {
    const link = links.find((item) => item.id === issue.resourceId);
    return link ? { type: "link", id: link.id, payload: link } : null;
  }
  if (issue.resourceKind === "interface") {
    const ontologyInterface = interfaces.find((item) => item.id === issue.resourceId);
    return ontologyInterface
      ? { type: "ontologyInterface", id: ontologyInterface.id, payload: ontologyInterface }
      : null;
  }
  if (issue.resourceKind === "action_type") {
    const actionType = actionTypes.find((item) => item.id === issue.resourceId);
    return actionType ? { type: "actionType", id: actionType.id, payload: actionType } : null;
  }
  if (issue.resourceKind === "function") {
    const definition = functions.find((item) => item.id === issue.resourceId);
    return definition ? { type: "function", id: definition.id, payload: definition } : null;
  }
  return null;
}
