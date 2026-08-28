import { apiPatch, apiPost } from "../../../shared/api";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../shared/types";
import { createEmptyNotepadDocumentContent } from "#shared/notepad";
import {
  demoDocumentContent,
  requireNotepadContent,
  type NotepadDocumentContent
} from "../runtime/notepadDocument";

export type NotepadDocumentStatus = "draft" | "published";

const NOTEPAD_PROJECT_RESOURCE_PAGE_LIMIT = 100;

export interface NotepadDocument {
  id: string;
  resourceId?: string;
  title: string;
  projectId: string;
  projectName: string;
  owner: string;
  updatedAt: string;
  status: NotepadDocumentStatus;
  aipAssist: boolean;
  documentationTitle?: string;
  description?: string;
  content: NotepadDocumentContent;
}

export async function loadNotepadDocuments<TProject extends Pick<FileExplorerRecord, "id" | "name">>(
  project: TProject,
  signal?: AbortSignal
): Promise<NotepadDocument[]> {
  const resources = await loadNotepadProjectResourcePages(project.id, signal);
  return resources
    .filter((resource) => resource.resourceType === RUNTIME_NOTEPAD_RESOURCE_TYPE && resource.status !== "archived")
    .map((resource) => notepadDocumentFromResource(resource, project));
}

async function loadNotepadProjectResourcePages(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: "Notepad project resources",
    filters: { resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE },
    pageSize: NOTEPAD_PROJECT_RESOURCE_PAGE_LIMIT,
    projectId,
    signal
  });
}

export async function createNotepadDocumentResource<TProject extends Pick<FileExplorerRecord, "id" | "name">>(
  project: TProject,
  title: string,
  content = createEmptyNotepadDocumentContent()
): Promise<NotepadDocument> {
  const name = title.trim() || "Untitled document";
  const result = await apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(project.id)}/resources`, {
    name,
    kind: "file",
    resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
    icon: "document",
    status: "draft",
    section: "notepad",
    tags: ["notepad", "documentation"],
    metadata: notepadResourceMetadata({
      id: "new",
      title: name,
      projectId: project.id,
      projectName: project.name,
      owner: "Gena Coblentz",
      updatedAt: "Now",
      status: "draft",
      aipAssist: false,
      content
    })
  });
  return notepadDocumentFromResource(result.resource, project);
}

export async function updateNotepadDocumentTitle(document: NotepadDocument): Promise<NotepadDocument> {
  if (!document.resourceId) return document;
  const result = await apiPatch<PlatformProjectResourceResponse>(
    `/api/projects/${encodeURIComponent(document.projectId)}/resources/${encodeURIComponent(document.resourceId)}`,
    { name: document.title }
  );
  return notepadDocumentFromResource(result.resource, {
    id: document.projectId,
    name: document.projectName
  });
}

export function seededNotepadDocument(projectId: string, projectName: string): NotepadDocument {
  return {
    id: "company-support-policy",
    title: "Company Support Policy",
    projectId,
    projectName,
    owner: "Gena Coblentz",
    updatedAt: "Today, 10:42",
    status: "published",
    aipAssist: true,
    documentationTitle: "Company Support Policy",
    description: "Support policy guidance for refund, tone, and escalation handling.",
    content: demoDocumentContent
  };
}

export function notepadDocumentFromResource(
  resource: PlatformProjectResourceRecord,
  project: Pick<FileExplorerRecord, "id" | "name">
): NotepadDocument {
  const metadata = plainRecord(resource.metadata);
  const content = requireNotepadContent(metadata.content, `Notepad resource ${resource.resourceId}`);
  const aipAssist = booleanValue(metadata.aipAssist) ?? false;
  return {
    id: resource.resourceId,
    resourceId: resource.resourceId,
    title: resource.name,
    projectId: resource.projectId,
    projectName: textValue(metadata.projectName) ?? project.name,
    owner: textValue(metadata.owner) ?? resource.updatedBy ?? resource.createdBy,
    updatedAt: textValue(metadata.updatedAt) ?? formatUpdatedAt(resource.updatedAt),
    status: notepadStatusValue(metadata.notepadStatus) ?? (resource.status === "active" || aipAssist ? "published" : "draft"),
    aipAssist,
    ...(textValue(metadata.documentationTitle) ? { documentationTitle: textValue(metadata.documentationTitle) } : {}),
    ...(textValue(metadata.description) ? { description: textValue(metadata.description) } : {}),
    content
  };
}

export function notepadResourceMetadata(document: NotepadDocument): Record<string, unknown> {
  return {
    source: "notepad",
    title: document.title,
    projectName: document.projectName,
    owner: document.owner,
    updatedAt: document.updatedAt,
    notepadStatus: document.status,
    aipAssist: document.aipAssist,
    documentationTitle: document.documentationTitle ?? document.title,
    description: document.description ?? "",
    content: document.content
  };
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

function notepadStatusValue(value: unknown): NotepadDocumentStatus | undefined {
  return value === "draft" || value === "published" ? value : undefined;
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
