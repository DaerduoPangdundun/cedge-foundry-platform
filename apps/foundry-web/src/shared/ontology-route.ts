import type {
  ActionDetailTab,
  FunctionDetailTab,
  ObjectDetailTab,
  OntologyManagerView,
  OntologyResourceCategory
} from "./types";

export const ONTOLOGY_WORKSPACE_PATH = "/workspace/ontology";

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
export type OntologyCanonicalPage = ObjectDetailTab | ActionDetailTab | FunctionDetailTab;

export type OntologyCanonicalRoute = {
  projectId?: string;
  resourceType?: OntologyCanonicalResourceType;
  resourceId?: string;
  page?: string;
  view?: OntologyManagerView;
  category?: OntologyResourceCategory;
};

const resourceTypeByCollection = new Map<OntologyCanonicalCollection, OntologyCanonicalResourceType>(
  Object.entries(ontologyResourceCollections).map(([resourceType, collection]) => [
    collection,
    resourceType as OntologyCanonicalResourceType
  ])
);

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
  return {
    projectId,
    resourceType,
    resourceId: segments[5],
    ...(segments[6] ? { page: segments[6] } : {})
  };
}

export function ontologyWorkspacePath(projectId?: string | null): string {
  const normalizedProjectId = projectId?.trim();
  return normalizedProjectId
    ? `${ONTOLOGY_WORKSPACE_PATH}/projects/${encodeURIComponent(normalizedProjectId)}`
    : ONTOLOGY_WORKSPACE_PATH;
}

export function ontologyResourcePath(options: {
  projectId: string;
  resourceType: OntologyCanonicalResourceType;
  resourceId: string;
  page?: string | null;
}): string {
  const projectId = requiredSegment(options.projectId, "projectId");
  const resourceId = requiredSegment(options.resourceId, "resourceId");
  const page = options.page?.trim();
  const base = `${ontologyWorkspacePath(projectId)}/${ontologyResourceCollections[options.resourceType]}/${encodeURIComponent(resourceId)}`;
  return page ? `${base}/${encodeURIComponent(page)}` : base;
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
