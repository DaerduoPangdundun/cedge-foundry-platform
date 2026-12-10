import type {
  ActionDetailTab,
  FunctionDetailTab,
  LinkDetailTab,
  ObjectDetailTab,
  OntologyManagerView,
  OntologyResourceCategory
} from "./types";
import type { OntologyResourceBinding } from "#shared/ontology";

export const ONTOLOGY_WORKSPACE_PATH = "/workspace/ontology";
export const ONTOLOGY_BRANCH_ROUTE_PARAM = "ontologyBranchId";
export const ONTOLOGY_ACTION_OBJECT_TYPE_PARAM = "gothamFocusObjectTypeId";
export const ONTOLOGY_ACTION_OBJECT_ID_PARAM = "gothamFocusObjectId";

export function ontologyActionObjectFocusFromSearch(params: URLSearchParams): { objectTypeId: string; objectId: string } | null {
  const objectTypeId = params.get(ONTOLOGY_ACTION_OBJECT_TYPE_PARAM)?.trim();
  const objectId = params.get(ONTOLOGY_ACTION_OBJECT_ID_PARAM)?.trim();
  return objectTypeId && objectId ? { objectTypeId, objectId } : null;
}

export const ontologyResourceCollections = {
  objectType: "object-types",
  actionType: "action-types",
  function: "functions",
  linkType: "link-types",
  ontologyProperty: "properties",
  ontologySharedProperty: "shared-properties",
  ontologyGroup: "groups",
  ontologyInterface: "interfaces",
  ontologyValueType: "value-types",
  ontologyCodeRepository: "code-repositories",
  sourceMapping: "source-mappings"
} as const;

export type OntologyCanonicalResourceType = keyof typeof ontologyResourceCollections;
export type OntologyCanonicalCollection = typeof ontologyResourceCollections[OntologyCanonicalResourceType];
export type OntologyCanonicalPage = ObjectDetailTab | ActionDetailTab | FunctionDetailTab | LinkDetailTab;

export type OntologyCanonicalRoute = {
  projectId?: string;
  resourceType?: OntologyCanonicalResourceType;
  resourceId?: string;
  binding?: OntologyResourceBinding;
  page?: string;
  view?: OntologyManagerView;
  category?: OntologyResourceCategory;
};

export type OntologyLinkReturnTarget = {
  objectTypeId: string;
  tab: ObjectDetailTab;
  binding?: OntologyResourceBinding;
};

const objectDetailTabs: ObjectDetailTab[] = [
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
];

export function parseOntologyObjectDetailTab(page: string | null | undefined): ObjectDetailTab {
  return objectDetailTabs.find(tab => tab === page) ?? "overview";
}

export function ontologyLinkReturnTargetForRoute(urlLike: string | URL): OntologyLinkReturnTarget | null {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  if (parseOntologyCanonicalRoute(url)?.resourceType !== "linkType") return null;
  const objectTypeId = url.searchParams.get("fromObjectType")?.trim();
  if (!objectTypeId) return null;
  const resourceId = url.searchParams.get("fromObjectBindingId")?.trim();
  const resourceType = url.searchParams.get("fromObjectBindingType")?.trim();
  return {
    objectTypeId,
    tab: parseOntologyObjectDetailTab(url.searchParams.get("fromObjectTab")),
    ...(resourceId ? { binding: { resourceId, ...(resourceType ? { resourceType } : {}) } } : {})
  };
}

const resourceTypeByCollection = new Map<OntologyCanonicalCollection, OntologyCanonicalResourceType>(
  Object.entries(ontologyResourceCollections).map(([resourceType, collection]) => [
    collection,
    resourceType as OntologyCanonicalResourceType
  ])
);

function usesOntologyResourceBinding(resourceType: OntologyCanonicalResourceType): boolean {
  return resourceType === "objectType" || resourceType === "linkType" || resourceType === "ontologyProperty";
}

export function parseOntologyCanonicalRoute(urlLike: string | URL): OntologyCanonicalRoute | null {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  const segments = url.pathname.split("/").filter(Boolean).map(decodeSegment);
  if (segments[0] !== "workspace" || segments[1] !== "ontology") return null;
  if (segments.length === 2) return {};
  if (segments[2] !== "projects" || !segments[3]) return null;

  const projectId = segments[3];
  if (segments.length === 4) return { projectId };
  if (segments[4] === "views" && segments[5] && segments.length === 6) {
    return { projectId, view: segments[5] as OntologyManagerView };
  }
  if (segments[4] === "categories" && segments[5] && segments.length === 6) {
    return { projectId, category: segments[5] as OntologyResourceCategory };
  }

  const resourceType = resourceTypeByCollection.get(segments[4] as OntologyCanonicalCollection);
  if (!resourceType || !segments[5] || segments.length > 7) return null;
  const bindingId = usesOntologyResourceBinding(resourceType)
    ? url.searchParams.get("bindingId")?.trim()
    : undefined;
  const bindingType = bindingId ? url.searchParams.get("bindingType")?.trim() : undefined;
  return {
    projectId,
    resourceType,
    resourceId: segments[5],
    ...(bindingId ? { binding: { resourceId: bindingId, ...(bindingType ? { resourceType: bindingType } : {}) } } : {}),
    ...(segments[6] ? { page: segments[6] } : {})
  };
}

export function ontologyWorkspacePath(projectId?: string | null): string {
  const normalizedProjectId = projectId?.trim();
  return normalizedProjectId
    ? `${ONTOLOGY_WORKSPACE_PATH}/projects/${encodeURIComponent(normalizedProjectId)}`
    : ONTOLOGY_WORKSPACE_PATH;
}

export function ontologyBranchScopeForRoute(urlLike: string | URL): { projectId: string; branchId: string } | null {
  const url = typeof urlLike === "string" ? new URL(urlLike, "http://foundry.local") : urlLike;
  const projectId = parseOntologyCanonicalRoute(url)?.projectId;
  const branchId = url.searchParams.get(ONTOLOGY_BRANCH_ROUTE_PARAM)?.trim();
  return projectId && branchId && branchId.toLowerCase() !== "main" ? { projectId, branchId } : null;
}

export function ontologyRoutePathWithBranch(href: string, branchId?: string | null): string {
  const url = new URL(href, "http://foundry.local");
  const branch = branchId?.trim();
  if (branch && branch.toLowerCase() !== "main" && parseOntologyCanonicalRoute(url)?.projectId) {
    url.searchParams.set(ONTOLOGY_BRANCH_ROUTE_PARAM, branch);
  } else {
    url.searchParams.delete(ONTOLOGY_BRANCH_ROUTE_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function ontologyReviewRoutePath(currentHref: string, draftId?: string | null): string {
  const url = new URL(currentHref, "http://foundry.local");
  if (!parseOntologyCanonicalRoute(url)) url.pathname = ontologyWorkspacePath();
  url.searchParams.set("review", draftId?.trim() || "all");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function ontologyResourcePath(options: {
  projectId: string;
  resourceType: OntologyCanonicalResourceType;
  resourceId: string;
  binding?: OntologyResourceBinding;
  page?: string | null;
}): string {
  const projectId = requiredSegment(options.projectId, "projectId");
  const resourceId = requiredSegment(options.resourceId, "resourceId");
  const page = options.page?.trim();
  const base = `${ontologyWorkspacePath(projectId)}/${ontologyResourceCollections[options.resourceType]}/${encodeURIComponent(resourceId)}`;
  const path = page ? `${base}/${encodeURIComponent(page)}` : base;
  const bindingId = options.binding?.resourceId?.trim();
  if (!usesOntologyResourceBinding(options.resourceType) || !bindingId) return path;
  const params = new URLSearchParams({ bindingId });
  const bindingType = options.binding?.resourceType?.trim();
  if (bindingType) params.set("bindingType", bindingType);
  return `${path}?${params.toString()}`;
}

export function ontologyManagerViewPath(projectId: string, view: OntologyManagerView): string {
  const base = ontologyWorkspacePath(requiredSegment(projectId, "projectId"));
  return view === "discover" || view === "resources"
    ? base
    : `${base}/views/${encodeURIComponent(view)}`;
}

export function ontologyCategoryPath(projectId: string, category: OntologyResourceCategory): string {
  return `${ontologyWorkspacePath(requiredSegment(projectId, "projectId"))}/categories/${encodeURIComponent(category)}`;
}

function requiredSegment(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`Ontology canonical route requires ${label}`);
  return normalized;
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
