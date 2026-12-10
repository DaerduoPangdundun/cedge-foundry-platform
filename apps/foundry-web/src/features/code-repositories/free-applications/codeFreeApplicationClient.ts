import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import { apiPost } from "../../../shared/api";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import type { FileExplorerRecord, PlatformProjectResourceRecord, PlatformProjectResourceResponse } from "../../../shared/types";
import { freeApplicationStarter } from "../../free-application/editor/freeApplicationStarter";

export async function loadCodeFreeApplications(projectId: string, signal?: AbortSignal) {
  if (!projectId) return [];
  const resources = await loadAllProjectResources({
    projectId,
    signal,
    context: "code-free-applications",
    filters: { resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE }
  });
  return resources.filter(resource => resource.projectId === projectId
    && resource.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE && resource.status !== "archived")
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export async function createCodeFreeApplication({ projectId, title, description }: {
  projectId: string;
  title: string;
  description: string;
}): Promise<PlatformProjectResourceRecord> {
  const name = title.trim();
  if (!projectId || !name) throw new Error("A project and application title are required");
  const sourceFiles = freeApplicationStarter(name, description.trim());
  const files = sourceFiles.map(file => {
    const bytes = new TextEncoder().encode(file.content);
    return {
      fileName: file.path,
      mimeType: file.path.endsWith(".css") ? "text/css" : "text/plain",
      sizeBytes: bytes.byteLength,
      contentBase64: btoa(Array.from(bytes, value => String.fromCharCode(value)).join(""))
    };
  });
  const result = await apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(projectId)}/resources`, {
    name,
    kind: "workspace",
    resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,
    status: "draft",
    section: "code",
    icon: "code",
    files,
    metadata: {
      source: "code-free-application",
      freeApplicationDraft: {
        slug: `app-${crypto.randomUUID().slice(0, 8)}`,
        title: name,
        description: description.trim(),
        entryPoint: "App.tsx",
        maturity: "controlled_trial",
        bridge: { tools: [], resourceIds: [] }
      }
    }
  });
  if (result.resource.projectId !== projectId || result.resource.resourceType !== PLATFORM_FREE_APPLICATION_RESOURCE_TYPE) {
    throw new Error("Created application did not match the selected project");
  }
  return result.resource;
}

export function codeFreeApplicationPublication(resource: PlatformProjectResourceRecord): { slug: string; version: number } | null {
  const value = resource.metadata?.freeApplicationPublication;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const publication = value as Record<string, unknown>;
  return typeof publication.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(publication.slug)
    && typeof publication.version === "number" && Number.isSafeInteger(publication.version) && publication.version > 0
    ? { slug: publication.slug, version: publication.version }
    : null;
}

export function codeFreeApplicationSourceFiles(resource: PlatformProjectResourceRecord): string[] {
  return (resource.fileNames ?? []).filter(name => !name.startsWith(".free-app/"));
}

export function codeFreeApplicationWorkspacePath(resource: PlatformProjectResourceRecord, slug: string): string {
  return `/foundry/?${new URLSearchParams({ section: "workshop", projectId: resource.projectId, freeApp: slug })}`;
}

export function codeFreeApplicationEditorBinding(projectContext: FileExplorerRecord | null, search: string): { projectId: string; resourceId: string } | null {
  const query = new URLSearchParams(search);
  const resourceId = query.get("freeApplicationResourceId")?.trim();
  if (!resourceId || projectContext?.kind !== "project" || query.get("projectId") !== projectContext.id) return null;
  return { projectId: projectContext.id, resourceId };
}
