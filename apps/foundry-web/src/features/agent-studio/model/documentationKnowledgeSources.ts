import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import type {
  PlatformProjectResourceRecord
} from "../../../shared/types";
import { notepadReferenceCandidateFromResource } from "../../notepad/model/notepadKnowledgeSources";

export interface DocumentationKnowledgeSource {
  id: string;
  sourceType: "notepad" | "dataset";
  title: string;
  subtitle?: string;
  subtitleKey?: "agentStudio.notepadDocumentation" | "agentStudio.datasetDocumentation" | "agentStudio.projectDocumentation";
  datasetId: string;
  projectId: string;
  resourceId: string;
  resourceType: string;
  description?: string;
  body: string;
}

const PROJECT_KNOWLEDGE_SOURCE_PAGE_LIMIT = 100;

export function projectKnowledgeSourceFromResource(resource: PlatformProjectResourceRecord): DocumentationKnowledgeSource | null {
  const notepadSource = notepadReferenceCandidateFromResource(resource);
  if (notepadSource) return notepadSource;
  if (resource.status === "archived") return null;
  const metadata = plainRecord(resource.metadata);
  if (booleanValue(metadata.aipAssist) !== true && booleanValue(metadata.agentStudioKnowledgeSource) !== true) return null;
  const body = textValue(metadata.documentationBody);
  if (!body) return null;
  const title = textValue(metadata.documentationTitle) ?? textValue(metadata.title) ?? resource.name;
  const description = textValue(metadata.description) ?? textValue(metadata.documentationDescription);
  return {
    id: `dataset:${resource.projectId}:${resource.resourceId}`,
    sourceType: "dataset",
    title,
    subtitleKey: resource.resourceType === "upload-files" ? "agentStudio.datasetDocumentation" : "agentStudio.projectDocumentation",
    datasetId: `dataset:${resource.projectId}:${resource.resourceId}`,
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    ...(description ? { description } : {}),
    body
  };
}

export async function loadProjectKnowledgeSources(
  projectId: string,
  signal?: AbortSignal
): Promise<DocumentationKnowledgeSource[]> {
  const resources = await Promise.all(["upload-files", RUNTIME_NOTEPAD_RESOURCE_TYPE].map((resourceType) =>
    loadProjectKnowledgeResourcePages(projectId, resourceType, signal)
  ));
  return uniqueResources(resources.flat())
    .map(projectKnowledgeSourceFromResource)
    .filter((source): source is DocumentationKnowledgeSource => Boolean(source));
}

async function loadProjectKnowledgeResourcePages(
  projectId: string,
  resourceType: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: `project knowledge resources (${resourceType})`,
    filters: { resourceType },
    pageSize: PROJECT_KNOWLEDGE_SOURCE_PAGE_LIMIT,
    projectId,
    signal
  });
}

function uniqueResources(resources: PlatformProjectResourceRecord[]): PlatformProjectResourceRecord[] {
  const seen = new Set<string>();
  return resources.filter((resource) => {
    const key = `${resource.projectId}:${resource.resourceId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function plainRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
