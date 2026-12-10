import { ontologyDefinitionScope, ontologyScopedResourceKey, parseOntologyProjectDatasetDataSourceId, type OntologyProjectScope } from "#shared/ontology";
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

export function ontologySourceMappingReviewLink(
  mapping: Pick<OntologySourceMapping, "sourceId" | "dataSourceId" | "mirrorGovernance" | "projectId" | "projectBinding">,
  projectId?: string
): { href: string; section: "datasetPreview" | "dataConnection" } | undefined {
  const sourceId = mapping.sourceId.trim();
  if (mapping.mirrorGovernance?.source === "data_connection_mirror" && sourceId) {
    const section = "dataConnection";
    const query = new URLSearchParams({ section, sourceId, sourceTab: "virtualTables" });
    const owner = ontologyDefinitionScope(mapping).projectId ?? projectId;
    if (owner) query.set("projectId", owner);
    return { href: `/foundry/?${query}`, section };
  }
  const dataset = parseOntologyProjectDatasetDataSourceId(mapping.dataSourceId);
  if (!dataset) return undefined;
  const section = "datasetPreview";
  const query = new URLSearchParams({ section, projectId: dataset.projectId, resourceId: dataset.resourceId });
  return { href: `/foundry/?${query}`, section };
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
  if (issue.code === "duplicate_api_name" || issue.code === "duplicate_semantic_id") return null;
  function target<T extends OntologyProjectScope & { id: string }>(definitions: readonly T[]): T | undefined {
    const scopedKey = issue.resourceScope && ontologyScopedResourceKey({ id: issue.resourceId, ...issue.resourceScope });
    const matches = definitions.filter(item => item.id === issue.resourceId && (!scopedKey || ontologyScopedResourceKey(item) === scopedKey));
    return matches.length === 1 ? matches[0] : undefined;
  }
  if (issue.resourceKind === "object_type") {
    const objectType = target(objectTypes);
    return objectType ? { type: "objectType", id: objectType.id, payload: objectType } : null;
  }
  if (issue.resourceKind === "link_type") {
    const link = target(links);
    return link ? { type: "link", id: link.id, payload: link } : null;
  }
  if (issue.resourceKind === "interface") {
    const ontologyInterface = target(interfaces);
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
