import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import type {
  PlatformProjectResourceRecord
} from "../../../shared/types";
import {
  notepadContentToPlainText,
  requireNotepadContent
} from "../runtime/notepadDocument";

export interface NotepadKnowledgeSource {
  id: string;
  sourceType: "notepad";
  title: string;
  subtitle?: string;
  subtitleKey?: "agentStudio.notepadDocumentation";
  datasetId: string;
  projectId: string;
  resourceId: string;
  resourceType: string;
  description?: string;
  body: string;
}

const NOTEPAD_KNOWLEDGE_SOURCE_PAGE_LIMIT = 100;

export function notepadKnowledgeSourceFromResource(resource: PlatformProjectResourceRecord): NotepadKnowledgeSource | null {
  if (booleanValue(plainRecord(resource.metadata).aipAssist) !== true) return null;
  return notepadReferenceCandidateFromResource(resource);
}

// Agent Studio presents accessible documents for explicit binding. This picker
// must not depend on the legacy AI-assistance flag; listing is not injection.
export function notepadReferenceCandidateFromResource(resource: PlatformProjectResourceRecord): NotepadKnowledgeSource | null {
  if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE || resource.status === "archived") return null;
  const metadata = plainRecord(resource.metadata);
  const title = textValue(metadata.documentationTitle) ?? textValue(metadata.title) ?? resource.name;
  const content = requireNotepadContent(metadata.content, `Notepad knowledge source ${resource.resourceId}`);
  return {
    id: `notepad:${resource.projectId}:${resource.resourceId}`,
    sourceType: "notepad",
    title,
    subtitleKey: "agentStudio.notepadDocumentation",
    datasetId: `notepad:${resource.projectId}:${resource.resourceId}`,
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    resourceType: resource.resourceType,
    ...(textValue(metadata.description) ? { description: textValue(metadata.description) } : {}),
    body: notepadContentToPlainText(content)
  };
}

export async function loadNotepadKnowledgeSources(
  projectId: string,
  signal?: AbortSignal
): Promise<NotepadKnowledgeSource[]> {
  const resources = await loadNotepadKnowledgeSourceResourcePages(projectId, signal);
  return resources
    .map(notepadKnowledgeSourceFromResource)
    .filter((source): source is NotepadKnowledgeSource => Boolean(source));
}

async function loadNotepadKnowledgeSourceResourcePages(
  projectId: string,
  signal?: AbortSignal
): Promise<PlatformProjectResourceRecord[]> {
  return loadAllProjectResources({
    context: "Notepad knowledge resources",
    filters: { resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE },
    pageSize: NOTEPAD_KNOWLEDGE_SOURCE_PAGE_LIMIT,
    projectId,
    signal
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
