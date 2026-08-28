import { withProjectIdQuery } from "../shared/project-query";
import { isOntologyResourceCategory, isOntologyResourceSelectionType } from "../shared/selection-model";
import { projectBindingFromUnknown } from "../shared/project-binding-model";
import { sectionFromRouteValue } from "../shared/section-registry";
import {
  ontologyCategoryPath,
  ontologyManagerViewPath,
  ontologyResourcePath,
  ontologyWorkspacePath,
  parseOntologyCanonicalRoute,
  type OntologyCanonicalResourceType
} from "../shared/ontology-route";
import type {
  FoundryData,
  ActionType,
  ActionDetailTab,
  FunctionDetailTab,
  LinkType,
  LogicFunctionDefinition,
  LogicRegistryResponse,
  ObjectDetailTab,
  ObjectType,
  OntologyRegistryResponse,
  OntologyResourceCategory,
  OntologySourceMapping,
  OntologyManagerView,
  PlatformSearchResponse,
  SectionId,
  Selection
} from "../shared/types";

export type SearchResult = PlatformSearchResponse["results"][number];

function searchResultRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : null;
}

export function sectionForSearchResult(result: SearchResult): SectionId {
  const raw = searchResultRecord(result.raw);
  const routedSection = sectionFromRouteValue(typeof raw?.section === "string" ? raw.section : null);
  if (routedSection) return routedSection;

  const kind = result.kind.toLowerCase();
  if (kind === "project_resource") return "files";
  if (kind.startsWith("data_connection")) return "dataConnection";
  if (kind.startsWith("ontology")) return "ontology";
  if (kind.startsWith("logic")) return "aipLogic";
  if (kind === "tool" || kind === "toolbox") return "agentStudio";
  return "overview";
}

export function selectionForSearchResult(result: SearchResult): Selection {
  const kind = result.kind.toLowerCase();
  if (kind === "project_resource") {
    const raw = searchResultRecord(result.raw);
    return { type: "projectResource", id: result.id, payload: raw?.resource ?? result.raw };
  }
  if (kind === "data_connection_source") {
    return { type: "dataConnectionSource", id: result.id, payload: result.raw };
  }
  if (kind === "ontology_object_type") return { type: "objectType", id: result.id, payload: result.raw };
  if (kind === "ontology_link_type") return { type: "link", id: result.id, payload: result.raw };
  if (kind === "ontology_shared_property") return { type: "ontologySharedProperty", id: result.id, payload: result.raw };
  if (kind === "ontology_group") return { type: "ontologyGroup", id: result.id, payload: result.raw };
  if (kind === "ontology_interface") return { type: "ontologyInterface", id: result.id, payload: result.raw };
  if (kind === "ontology_value_type") return { type: "ontologyValueType", id: result.id, payload: result.raw };
  if (kind === "ontology_code_repository") return { type: "ontologyCodeRepository", id: result.id, payload: result.raw };
  if (kind === "tool" || kind === "toolbox") return { type: kind, id: result.id, payload: result.raw };
  return null;
}

export function projectIdForSearchResult(result: SearchResult): string | null {
  const raw = searchResultRecord(result.raw);
  if (typeof raw?.projectId === "string" && raw.projectId.trim()) return raw.projectId;
  const resource = searchResultRecord(raw?.resource);
  if (typeof resource?.projectId === "string" && resource.projectId.trim()) return resource.projectId;
  return null;
}

export function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Workflow Lineage opens the object type from Pipeline Builder, never the
 * pipeline resource itself. Output nodes store that identity in their
 * declared ontology output contract, while ontology selections store it at
 * the top level; keep both entry shapes in one resolver.
 */
export function workflowLineageFocusIdForSelection(
  selection: Selection | null | undefined
): string | null {
  const payload = recordValue(selection?.payload);
  const directObjectTypeId = textValue(payload?.objectTypeId);
  if (directObjectTypeId) return directObjectTypeId;
  const ontologyOutput = recordValue(payload?.ontologyOutput);
  return textValue(ontologyOutput?.objectTypeId) ?? null;
}

/**
 * A code-page selection can move from a repository to a check, commit, or
 * file. Only a repository selection is a valid Workflow Lineage focus; the
 * active repository shortcut is handled by the code shell itself.
 */
export function workflowLineageCodeRepositoryFocusIdForSelection(
  selection: Selection | null | undefined
): string | null {
  if (!selection || !["projectRepository", "foundryCodeRepository", "foundryFilerepository"].includes(selection.type)) {
    return null;
  }
  const payload = recordValue(selection.payload);
  const repository = recordValue(payload?.repo);
  return textValue(payload?.repoId)
    ?? textValue(repository?.repoId)
    ?? textValue(selection.id)
    ?? null;
}

export function selectionProjectResourceScope(selection: Selection) {
  const payload = recordValue(selection?.payload);
  const binding = projectBindingFromUnknown(selection?.payload);
  return {
    projectId: binding?.projectId,
    resourceId: binding?.resourceId ?? textValue(payload?.resourceId),
    resourceType: binding?.resourceType ?? textValue(payload?.resourceType)
  };
}

export type WorkspaceNotice = {
  message: string;
  scope?: SectionId;
  intent?: "primary" | "success" | "warning" | "danger";
};

export function projectScopedDesignJsonPath(projectId: string | null | undefined): string | null {
  const normalizedProjectId = projectId?.trim();
  return normalizedProjectId ? withProjectIdQuery("/api/ai/design", normalizedProjectId) : null;
}

export function routeProjectIdShouldYieldToCurrentProject(
  routeProjectId: string | null | undefined,
  currentProjectId: string | null | undefined,
  preferredProjectId?: string | null,
  hasExplicitResourceTarget = false
): boolean {
  const routeProject = routeProjectId?.trim();
  if (!routeProject || hasExplicitResourceTarget) return false;
  const activeProject = currentProjectId?.trim() || preferredProjectId?.trim();
  return Boolean(activeProject && activeProject !== routeProject);
}

export function unresolvedRouteProjectShouldRemainExplicit(
  routeProjectId: string | null | undefined,
  currentHref: string
): boolean {
  const normalizedRouteProjectId = routeProjectId?.trim();
  if (!normalizedRouteProjectId) return false;
  return parseOntologyCanonicalRoute(currentHref)?.projectId === normalizedRouteProjectId;
}

export function selectionForOntologyViewChange(nextView: OntologyManagerView, selection: Selection): Selection {
  if (nextView === "resources" || !selection) return selection;
  return isOntologyResourceSelectionType(selection.type) ? null : selection;
}

export function ontologyCreateSelectionMatchesRoute(
  selection: Selection,
  routeSelection: Selection
): boolean {
  if (selection?.type !== "ontologyCreateRequest" || routeSelection?.type !== "ontologyResourceCategory") {
    return false;
  }
  const payload = recordValue(selection.payload);
  return typeof payload?.category === "string" && payload.category === routeSelection.id;
}

export function ontologyObjectTypeRoutePath(
  currentHref: string,
  objectTypeId: string,
  projectId?: string | null,
  objectDetailTab: ObjectDetailTab = "overview"
): string {
  return canonicalOntologyResourceRoute(
    currentHref,
    projectId,
    "objectType",
    objectTypeId,
    objectDetailTab === "overview" ? undefined : objectDetailTab
  );
}

export function ontologyActionTypeRoutePath(
  currentHref: string,
  actionTypeId: string,
  projectId?: string | null,
  actionDetailTab: ActionDetailTab = "overview"
): string {
  return canonicalOntologyResourceRoute(
    currentHref,
    projectId,
    "actionType",
    actionTypeId,
    actionDetailTab === "overview" ? undefined : actionDetailTab
  );
}

export function ontologyFunctionRoutePath(
  currentHref: string,
  functionId: string,
  projectId?: string | null,
  functionDetailTab: FunctionDetailTab = "overview"
): string {
  return canonicalOntologyResourceRoute(
    currentHref,
    projectId,
    "function",
    functionId,
    functionDetailTab === "overview" ? undefined : functionDetailTab
  );
}

export function ontologyLinkTypeRoutePath(
  currentHref: string,
  linkTypeId: string,
  returnObjectTypeId?: string | null,
  projectId?: string | null
): string {
  const route = canonicalOntologyResourceRoute(currentHref, projectId, "linkType", linkTypeId);
  const url = workspaceUrl(route);
  const normalizedReturnObjectTypeId = returnObjectTypeId?.trim();
  if (normalizedReturnObjectTypeId) url.searchParams.set("fromObjectType", normalizedReturnObjectTypeId);
  return urlPath(url);
}

const auxiliaryResourceSelectionTypes = new Set([
  "ontologyProperty",
  "ontologySharedProperty",
  "ontologyGroup",
  "ontologyInterface",
  "ontologyValueType",
  "ontologyCodeRepository"
]);

export function ontologyAuxiliaryResourceRoutePath(
  currentHref: string,
  selectionType: string,
  resourceId: string,
  projectId?: string | null
): string {
  if (!auxiliaryResourceSelectionTypes.has(selectionType)) {
    return ontologyRoutePathWithoutResourceSelection(currentHref);
  }
  return canonicalOntologyResourceRoute(
    currentHref,
    projectId,
    selectionType as OntologyCanonicalResourceType,
    resourceId
  );
}

export function ontologyResourceCategoryRoutePath(
  currentHref: string,
  category: OntologyResourceCategory,
  projectId?: string | null
): string {
  if (!isOntologyResourceCategory(category)) return ontologyRoutePathWithoutResourceSelection(currentHref);
  const scope = ontologyRouteProjectId(currentHref, projectId);
  return scope ? canonicalOntologyPath(currentHref, ontologyCategoryPath(scope, category)) : ontologyWorkspacePath();
}

export function ontologySourceMappingRoutePath(
  currentHref: string,
  sourceMappingId: string,
  projectId?: string | null
): string {
  return canonicalOntologyResourceRoute(currentHref, projectId, "sourceMapping", sourceMappingId);
}

export function ontologyRoutePathWithoutResourceSelection(currentHref: string): string {
  const projectId = ontologyRouteProjectId(currentHref);
  return canonicalOntologyPath(currentHref, ontologyWorkspacePath(projectId));
}

const ontologyManagerViews = new Set<OntologyManagerView>([
  "discover",
  "history",
  "unsavedChanges",
  "resources",
  "cleanup",
  "cleanupFlags",
  "configuration"
]);

export function ontologyManagerViewForRoute(currentHref: string): OntologyManagerView {
  const route = parseOntologyCanonicalRoute(currentHref);
  if (route?.resourceType || route?.category) return "resources";
  const requested = route?.view;
  return requested && ontologyManagerViews.has(requested) ? requested : "discover";
}

export function ontologyManagerViewRoutePath(
  currentHref: string,
  view: OntologyManagerView,
  projectId?: string | null
): string {
  const scope = ontologyRouteProjectId(currentHref, projectId);
  return scope ? canonicalOntologyPath(currentHref, ontologyManagerViewPath(scope, view)) : ontologyWorkspacePath();
}

export function ontologyRouteHasResourceTarget(currentHref: string): boolean {
  const route = parseOntologyCanonicalRoute(currentHref);
  return Boolean(route?.resourceType || route?.category);
}

export type OntologyReviewRouteTarget = {
  open: boolean;
  draftId?: string;
};

export function ontologyReviewRouteTarget(currentHref: string): OntologyReviewRouteTarget {
  const value = workspaceUrl(currentHref).searchParams.get("review")?.trim();
  if (!value) return { open: false };
  return value === "all" ? { open: true } : { open: true, draftId: value };
}

export function ontologyReviewRoutePath(
  currentHref: string,
  draftId?: string | null
): string {
  const url = workspaceUrl(currentHref);
  if (!parseOntologyCanonicalRoute(url)) url.pathname = ontologyWorkspacePath();
  url.searchParams.set("review", draftId?.trim() || "all");
  return urlPath(url);
}

export function ontologyRoutePathWithoutReview(currentHref: string): string {
  const url = workspaceUrl(currentHref);
  url.searchParams.delete("review");
  return urlPath(url);
}

const objectDetailTabs = new Set<ObjectDetailTab>([
  "config",
  "overview",
  "properties",
  "objectViews",
  "actions",
  "links",
  "interfaces",
  "data",
  "usage",
  "security",
  "history"
]);

export function ontologyObjectDetailTabForRoute(currentHref: string): ObjectDetailTab {
  const route = parseOntologyCanonicalRoute(currentHref);
  const requested = route?.resourceType === "objectType" ? route.page as ObjectDetailTab | undefined : undefined;
  return requested && objectDetailTabs.has(requested) ? requested : "overview";
}

const actionDetailTabs = new Set<ActionDetailTab>([
  "overview",
  "rules",
  "parameters",
  "userInterface",
  "capabilities",
  "security",
  "automations",
  "history",
  "observability",
  "guardrails",
  "execution",
  "metrics",
  "audit"
]);

export function ontologyActionDetailTabForRoute(currentHref: string): ActionDetailTab {
  const route = parseOntologyCanonicalRoute(currentHref);
  const requested = route?.resourceType === "actionType" ? route.page as ActionDetailTab | undefined : undefined;
  return requested && actionDetailTabs.has(requested) ? requested : "overview";
}

const functionDetailTabs = new Set<FunctionDetailTab>([
  "overview",
  "observability",
  "performance",
  "configuration",
  "publication"
]);

export function ontologyFunctionDetailTabForRoute(currentHref: string): FunctionDetailTab {
  const route = parseOntologyCanonicalRoute(currentHref);
  const requested = route?.resourceType === "function" ? route.page as FunctionDetailTab | undefined : undefined;
  return requested && functionDetailTabs.has(requested) ? requested : "overview";
}

export function selectionForOntologyRoute(
  objectTypes: ObjectType[],
  actionTypes: ActionType[],
  linkTypes: LinkType[],
  currentHref: string,
  functions: LogicFunctionDefinition[] = [],
  registry?: OntologyRegistryResponse | null,
  sourceMappings: OntologySourceMapping[] = []
): Selection {
  const route = parseOntologyCanonicalRoute(currentHref);
  if (!route) return null;
  if (route.resourceType === "function" && route.resourceId) {
    const definition = functions.find((item) => item.id === route.resourceId);
    return definition ? { type: "function", id: definition.id, payload: definition } : null;
  }
  if (route.resourceType === "actionType" && route.resourceId) {
    const actionType = actionTypes.find((item) => item.id === route.resourceId);
    return actionType ? { type: "actionType", id: actionType.id, payload: actionType } : null;
  }
  if (route.resourceType === "linkType" && route.resourceId) {
    const linkType = linkTypes.find((item) => item.id === route.resourceId);
    return linkType ? { type: "link", id: linkType.id, payload: linkType } : null;
  }
  if (route.resourceType === "objectType" && route.resourceId) {
    const objectType = objectTypes.find((item) => item.id === route.resourceId);
    return objectType ? { type: "objectType", id: objectType.id, payload: objectType } : null;
  }
  if (route.resourceType === "sourceMapping" && route.resourceId) {
    const sourceMapping = sourceMappings.find((item) => item.id === route.resourceId);
    return sourceMapping ? { type: "sourceMapping", id: sourceMapping.id, payload: sourceMapping } : null;
  }
  const category = route.category;
  if (category && isOntologyResourceCategory(category)) {
    return { type: "ontologyResourceCategory", id: category, payload: { category } };
  }
  return auxiliarySelectionForOntologyRoute(registry, route);
}

function auxiliarySelectionForOntologyRoute(
  registry: OntologyRegistryResponse | null | undefined,
  route: ReturnType<typeof parseOntologyCanonicalRoute>
): Selection {
  if (!registry || !route) return null;
  const selectionType = route.resourceType;
  const resourceId = route.resourceId;
  if (!selectionType || !resourceId || !auxiliaryResourceSelectionTypes.has(selectionType)) return null;
  const routeProjectId = route.projectId;
  const selectCandidate = <T extends { id: string }>(items: T[]): T | undefined => {
    const candidates = items.filter((item) => item.id === resourceId);
    if (!routeProjectId) return candidates[0];
    return candidates.find((item) => projectBindingFromUnknown(item)?.projectId === routeProjectId)
      ?? candidates.find((item) => !projectBindingFromUnknown(item)?.projectId);
  };
  if (selectionType === "ontologyProperty") {
    for (const objectType of registry.objectTypes) {
      const property = objectType.properties.find((item) => `${objectType.id}.${item.id}` === resourceId);
      if (property) {
        return {
          type: selectionType,
          id: resourceId,
          payload: { objectTypeId: objectType.id, property }
        };
      }
    }
    return null;
  }
  const candidatesByType = {
    ontologySharedProperty: registry.sharedProperties ?? [],
    ontologyGroup: registry.groups ?? [],
    ontologyInterface: registry.interfaces ?? [],
    ontologyValueType: registry.valueTypes ?? [],
    ontologyCodeRepository: registry.ontologyCodeRepositories ?? []
  };
  const candidate = selectCandidate(
    candidatesByType[selectionType as keyof typeof candidatesByType] as Array<{ id: string }>
  );
  return candidate ? { type: selectionType, id: candidate.id, payload: candidate } : null;
}

function workspaceUrl(currentHref: string): URL {
  return new URL(currentHref, "http://foundry.local");
}

function urlPath(url: URL): string {
  return `${url.pathname}${url.search}${url.hash}`;
}

function ontologyRouteProjectId(
  currentHref: string,
  projectId?: string | null
): string | null {
  const explicit = projectId?.trim();
  if (explicit) return explicit;
  return parseOntologyCanonicalRoute(currentHref)?.projectId ?? null;
}

function canonicalOntologyResourceRoute(
  currentHref: string,
  projectId: string | null | undefined,
  resourceType: OntologyCanonicalResourceType,
  resourceId: string,
  page?: string
): string {
  const scope = ontologyRouteProjectId(currentHref, projectId);
  const normalizedResourceId = resourceId.trim();
  if (!scope || !normalizedResourceId) return canonicalOntologyPath(currentHref, ontologyWorkspacePath(scope));
  return canonicalOntologyPath(currentHref, ontologyResourcePath({
    projectId: scope,
    resourceType,
    resourceId: normalizedResourceId,
    page
  }));
}

function canonicalOntologyPath(currentHref: string, pathname: string): string {
  const current = workspaceUrl(currentHref);
  const next = workspaceUrl(pathname);
  const review = current.searchParams.get("review")?.trim();
  if (review) next.searchParams.set("review", review);
  return urlPath(next);
}

export function emptyFoundryData(): FoundryData {
  return {
    runtime: null,
    health: null,
    design: null,
    ontology: null,
    ontologyCatalog: null,
    actions: null,
    toolboxes: null,
    foundryConfig: null,
    dataConnection: null,
    logic: null,
    aipControl: null,
    applicationRegistry: null,
    assetGraph: null
  };
}

export function upsertLogicFunctionInRegistry(
  registry: LogicRegistryResponse | null,
  definition: LogicFunctionDefinition,
  generatedAt = new Date().toISOString()
): LogicRegistryResponse {
  const functions = [
    definition,
    ...(registry?.functions ?? []).filter((item) => item.id !== definition.id)
  ].sort((left, right) =>
    (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "") || right.id.localeCompare(left.id)
  );
  return {
    ok: true,
    generatedAt,
    version: registry?.version ?? "local-published-agent-functions",
    functions,
    evalSuites: registry?.evalSuites ?? [],
    gaps: registry?.gaps ?? [],
    nextActions: registry?.nextActions ?? []
  };
}
