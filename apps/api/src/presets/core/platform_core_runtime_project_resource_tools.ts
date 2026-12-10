import {createStructuredDocumentTextExtraction, type ProjectResourceFileTextExtraction} from "../../platform/projects/files/platform_project_file_text_extraction.js";
import {sanitizePreviewText} from "../../platform/projects/files/platform_project_file_text_common.js";
export {createStructuredDocumentTextExtraction, type ProjectResourceFileTextExtraction} from "../../platform/projects/files/platform_project_file_text_extraction.js";
import type { WorkbookCellWindowRequest } from "./platform_core_workbook_cell_window.js";

import type { PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL, PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL } from "./platform_core_runtime_seed.js";
import type { PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import {
  booleanValue,
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  recordValue,
  resourceTypeFromAgentInput,
  statusFilterValue,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";
import { settlePlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";

function fileIdFromAgentInput(input: unknown): string | undefined {
  const record = recordValue(input);
  return firstStringValue(record.fileId, record.projectResourceFileId, record.resourceFileId);
}

const DEFAULT_RESOURCE_FILE_PREVIEW_BYTES = 256_000;
const MAX_RESOURCE_FILE_PREVIEW_BYTES = 512_000;
const RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT = 100;
const RESOURCE_FILE_RESOLUTION_MAX_RESOURCES = 1_000;
const RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT = 50;
const RESOURCE_FILE_RESOLUTION_MAX_FILE_PAGES_PER_RESOURCE = 20;
function fileMaxBytes(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_RESOURCE_FILE_PREVIEW_BYTES;
  return Math.max(256, Math.min(Math.floor(value), MAX_RESOURCE_FILE_PREVIEW_BYTES));
}

function looksTextualMimeType(value: string | undefined): boolean {
  if (!value) return true;
  if (/openxmlformats|pdf|octet-stream/i.test(value)) return false;
  return /^text\//i.test(value) ||
    /json|csv|xml|yaml|markdown|javascript|typescript|sql|html|plain/i.test(value);
}

function createFileContentPreview(content: Buffer, mimeType: string | undefined, encoding: string | undefined, maxBytes: number) {
  const truncated = content.length > maxBytes;
  const preview = content.subarray(0, maxBytes);
  const mode = encoding === "base64" || (encoding !== "text" && !looksTextualMimeType(mimeType))
    ? "base64"
    : "text";
  return {
    encoding: mode,
    truncated,
    previewBytes: preview.length,
    ...(mode === "base64"
      ? { base64Preview: preview.toString("base64") }
      : { textPreview: sanitizePreviewText(preview.toString("utf8")) })
  };
}

function projectResourceKey(projectId: string, resourceId: string): string {
  return `${projectId}:${resourceId}`;
}

function projectResourceFileSummary(file: PlatformProjectResourceFileRecord) {
  return {
    projectId: file.projectId,
    resourceId: file.resourceId,
    fileId: file.fileId,
    fileName: file.fileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    createdAt: file.createdAt,
    createdBy: file.createdBy
  };
}

function projectResourceSummary(
  resource: PlatformProjectResourceRecord,
  fileInventory?: { total: number; files: PlatformProjectResourceFileRecord[] }
) {
  return {
    projectId: resource.projectId,
    resourceId: resource.resourceId,
    name: resource.name,
    resourceType: resource.resourceType,
    section: resource.section,
    kind: resource.kind,
    status: resource.status,
    icon: resource.icon,
    updatedAt: resource.updatedAt,
    tags: resource.tags,
    ...(fileInventory
      ? {
          fileTotal: fileInventory.total,
          files: fileInventory.files.map(projectResourceFileSummary)
        }
      : {})
  };
}

async function resolveProjectResourceFileByFileId(
  projects: PlatformProjectService,
  projectId: string,
  fileId: string,
  access: PlatformProjectAccessOptions,
  requestedResourceType?: string
): Promise<{ resourceId: string; resourceType?: string; file: PlatformProjectResourceFileRecord } | undefined> {
  const seenResourceCursors = new Set<string>();
  let resourceCursor: string | undefined;
  let visitedResourceCount = 0;
  do {
    const response = projects.searchResources
      ? await projects.searchResources({
          projectId,
          limit: RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT,
          status: "active",
          ...(requestedResourceType ? { resourceType: requestedResourceType } : {}),
          ...(resourceCursor ? { cursor: resourceCursor } : {}),
          ...access
        })
      : await projects.listResources(projectId, {
          limit: RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT,
          status: "active",
          ...(resourceCursor ? { cursor: resourceCursor } : {}),
          ...access
        });
    for (const resource of response.items) {
      visitedResourceCount += 1;
      const file = await resolveFileFromResource(projects, projectId, resource, fileId, access);
      if (file) return { resourceId: resource.resourceId, resourceType: resource.resourceType, file };
      if (visitedResourceCount >= RESOURCE_FILE_RESOLUTION_MAX_RESOURCES) {
        throw new Error("project resource file resolution exceeded the resource scan limit");
      }
    }
    const nextCursor = response.page.nextCursor;
    if (!nextCursor) break;
    if (seenResourceCursors.has(nextCursor)) {
      throw new Error("project resource file resolution pagination cursor did not advance");
    }
    seenResourceCursors.add(nextCursor);
    resourceCursor = nextCursor;
  } while (resourceCursor);
  return undefined;
}

async function resolveFileFromResource(
  projects: PlatformProjectService,
  projectId: string,
  resource: PlatformProjectResourceRecord,
  fileId: string,
  access: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceFileRecord | undefined> {
  const seenFileCursors = new Set<string>();
  let fileCursor: string | undefined;
  let pageCount = 0;
  do {
    pageCount += 1;
    const response = await projects.listResourceFiles(projectId, resource.resourceId, {
      limit: RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT,
      ...(fileCursor ? { cursor: fileCursor } : {}),
      ...access
    });
    const file = response.items.find((candidate) => candidate.fileId === fileId);
    if (file) return file;
    const nextCursor = response.page.nextCursor;
    if (!nextCursor) break;
    if (seenFileCursors.has(nextCursor)) {
      throw new Error("project resource file pagination cursor did not advance");
    }
    if (pageCount >= RESOURCE_FILE_RESOLUTION_MAX_FILE_PAGES_PER_RESOURCE) {
      throw new Error("project resource file resolution exceeded the file page limit");
    }
    seenFileCursors.add(nextCursor);
    fileCursor = nextCursor;
  } while (fileCursor);
  return undefined;
}

function projectInventorySummary(
  project: PlatformProjectRecord,
  resources: PlatformProjectResourceRecord[],
  filesByResourceKey: Map<string, { total: number; files: PlatformProjectResourceFileRecord[] }>
) {
  return {
    projectId: project.projectId,
    name: project.name,
    status: project.status,
    role: project.effectiveAccess?.role ?? "viewer",
    resourceCount: resources.length,
    resources: resources.map((resource) =>
      projectResourceSummary(resource, filesByResourceKey.get(projectResourceKey(resource.projectId, resource.resourceId)))
    )
  };
}

export async function createListProjectResourcesToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const projects = dependencies.projects?.();
  const requestedProjectId = projectIdFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project" || !requestedProjectId;
  const scopeLabel = accountScope ? "account" : "current_project";
  const projectLimit = numberLimit(record.projectLimit, accountScope ? 8 : 1, 20);
  const resourceLimit = numberLimit(record.resourceLimit ?? record.limit, 30, 100);
  const fileLimit = numberLimit(record.fileLimit, 8, 20);
  const includeFiles = booleanValue(record.includeFiles);
  const requestedResourceType = firstStringValue(record.filterResourceType, record.resourceTypeFilter);
  const projectStatus = statusFilterValue(record.status, "active");
  const resourceStatus = statusFilterValue(record.status, null);
  const access = projectAccessFromAgentInput(input);

  if (!projects) {
    return {
      tool: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL, input, "Project resource inventory is unavailable for this runtime."),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: "core.projects unavailable"
      }
    };
  }

  try {
    let projectRecords: PlatformProjectRecord[];
    if (accountScope) {
      projectRecords = (await projects.listProjects({ limit: projectLimit, status: projectStatus, ...access })).items.slice(0, projectLimit);
    } else {
      const projectResponse = await projects.getProject(requestedProjectId!, access);
      projectRecords = projectResponse.project ? [projectResponse.project] : [];
    }
    throwIfAborted(runOptions.signal);

    const notes: string[] = [];
    const resourcesByProjectId = new Map<string, PlatformProjectResourceRecord[]>();
    let loadedResources = false;
    if (accountScope) {
      if (projects.searchResources) {
        const response = await projects.searchResources({
          limit: Math.min(500, Math.max(resourceLimit, projectLimit * resourceLimit)),
          projectIds: projectRecords.map((project) => project.projectId),
          status: resourceStatus,
          ...(requestedResourceType ? { resourceType: requestedResourceType } : {}),
          ...access
        });
        for (const resource of response.items) {
          const group = resourcesByProjectId.get(resource.projectId) ?? [];
          if (group.length < resourceLimit) {
            group.push(resource);
            resourcesByProjectId.set(resource.projectId, group);
          }
        }
      } else {
        notes.push("Project resource projection search unavailable: project-resource projection search is not attached");
      }
      loadedResources = true;
      throwIfAborted(runOptions.signal);
    }

    if (!loadedResources) {
      const resourceResults = await settlePlatformCoreCatalogFanout(projectRecords, async (project) => {
        const response = await projects.listResources(project.projectId, {
          limit: resourceLimit,
          status: resourceStatus,
          ...access
        });
        return {
          projectId: project.projectId,
          resources: response.items
            .filter((resource) => !requestedResourceType || resource.resourceType === requestedResourceType)
            .slice(0, resourceLimit)
        };
      });
      throwIfAborted(runOptions.signal);

      for (const result of resourceResults) {
        if (result.status === "fulfilled") {
          resourcesByProjectId.set(result.value.projectId, result.value.resources);
        } else {
          notes.push(`Project resources unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        }
      }
    }

    const filesByResourceKey = new Map<string, { total: number; files: PlatformProjectResourceFileRecord[] }>();
    if (includeFiles) {
      const fileTargets = [...resourcesByProjectId.values()].flat().slice(0, projectLimit * resourceLimit);
      const fileResults = await settlePlatformCoreCatalogFanout(fileTargets, async (resource) => {
        const response = await projects.listResourceFiles(resource.projectId, resource.resourceId, {
          limit: fileLimit,
          ...access
        });
        return {
          key: projectResourceKey(resource.projectId, resource.resourceId),
          total: typeof response.total === "number" ? response.total : response.items.length,
          files: response.items.slice(0, fileLimit)
        };
      });
      throwIfAborted(runOptions.signal);
      for (const result of fileResults) {
        if (result.status === "fulfilled") {
          filesByResourceKey.set(result.value.key, {
            total: result.value.total,
            files: result.value.files
          });
        } else {
          notes.push(`Project resource files unavailable: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
        }
      }
    }

    const projectSummaries = projectRecords.map((project) =>
      projectInventorySummary(project, resourcesByProjectId.get(project.projectId) ?? [], filesByResourceKey)
    );
    const resourceCount = projectSummaries.reduce((total, project) => total + project.resourceCount, 0);
    const fileCount = [...filesByResourceKey.values()].reduce((total, inventory) => total + inventory.files.length, 0);
    return {
      tool: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
      call: toolCall(
        PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
        input,
        `Listed ${resourceCount} visible resource(s) across ${projectSummaries.length} project(s).`
      ),
      result: {
        ok: true,
        scope: scopeLabel,
        projectId: requestedProjectId,
        projectCount: projectSummaries.length,
        resourceCount,
        ...(includeFiles ? { filePreviewCount: fileCount } : {}),
        ...(requestedResourceType ? { filterResourceType: requestedResourceType } : {}),
        projects: projectSummaries,
        ...(notes.length ? { notes } : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL,
      call: toolCall(PLATFORM_AGENT_LIST_PROJECT_RESOURCES_TOOL, input, `Project resource inventory failed: ${message}`),
      result: {
        ok: false,
        scope: scopeLabel,
        projectId: requestedProjectId,
        error: message
      }
    };
  }
}

export async function createReadResourceFileToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const projects = dependencies.projects?.();
  const projectId = projectIdFromAgentInput(input);
  const explicitResourceId = firstStringValue(record.resourceId);
  const bindingResourceId = firstStringValue(recordValue(record.projectBinding).resourceId);
  let resourceId = explicitResourceId ?? bindingResourceId;
  const resourceType = resourceTypeFromAgentInput(input);
  const fileId = fileIdFromAgentInput(input);
  const access = projectAccessFromAgentInput(input);
  const notes: string[] = [];
  let resolvedResourceType: string | undefined;
  const shouldResolveAmbientResource = Boolean(
    projects &&
    (
      typeof (projects as { searchResources?: unknown }).searchResources === "function" ||
      typeof (projects as { listResources?: unknown }).listResources === "function"
    ) &&
    projectId &&
    fileId &&
    (!resourceId || resourceId === bindingResourceId || resourceType === "runtime-agent")
  );
  if (projects && projectId && fileId && shouldResolveAmbientResource) {
    const resolved = await resolveProjectResourceFileByFileId(
      projects,
      projectId,
      fileId,
      access,
      resourceType === "runtime-agent" ? undefined : resourceType
    );
    if (resolved) {
      if (resourceId && resourceId !== resolved.resourceId) {
        notes.push(`Resolved fileId ${fileId} to resource ${resolved.resourceId} instead of ambient resource ${resourceId}.`);
      } else {
        notes.push(`Resolved fileId ${fileId} to resource ${resolved.resourceId}.`);
      }
      resourceId = resolved.resourceId;
      resolvedResourceType = resolved.resourceType;
    }
  }
  throwIfAborted(runOptions.signal);
  if (!projects || !projectId || !resourceId || !fileId) {
    const missing = [
      !projects ? "core.projects unavailable" : "",
      !projectId ? "projectId" : "",
      !resourceId ? "resourceId" : "",
      !fileId ? "fileId" : ""
    ].filter(Boolean);
    return {
      tool: PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
        input,
        `Project resource file read requires ${missing.join(", ")}.`
      ),
      result: {
        ok: false,
        projectId,
        resourceId,
        resourceType,
        fileId,
        error: `missing ${missing.join(", ")}`
      }
    };
  }
  try {
    const response = await projects.readResourceFile(projectId, resourceId, fileId, access);
    throwIfAborted(runOptions.signal);
    const maxBytes = fileMaxBytes(record.maxBytes);
    const preview = createFileContentPreview(response.content, response.file.mimeType, stringValue(record.encoding), maxBytes);
    let window: WorkbookCellWindowRequest | undefined;
    if(record.sheetName!==undefined||record.cellRange!==undefined||record.headerRange!==undefined) {
      const sheetName=stringValue(record.sheetName),cellRange=stringValue(record.cellRange);
      if(!sheetName||!cellRange) throw new Error("Cell evidence requires both sheetName and cellRange; headerRange is optional.");
      window={sheetName,cellRange,headerRange:stringValue(record.headerRange)};
    }
    const structuredExtraction = await createStructuredDocumentTextExtraction(response.content, response.file, maxBytes, window);
    const contentPreview = structuredExtraction
      ? {
          encoding: "text",
          previewBytes: structuredExtraction.previewBytes,
          truncated: window ? structuredExtraction.truncated : preview.truncated || structuredExtraction.truncated,
          textPreview: structuredExtraction.textPreview,
          extraction: {
            format: structuredExtraction.format,
            ...(structuredExtraction.quality ? { quality: structuredExtraction.quality } : {}),
            ...(structuredExtraction.parser ? { parser: structuredExtraction.parser } : {}),
            ...(structuredExtraction.pages !== undefined ? { pages: structuredExtraction.pages } : {}),
            ...(structuredExtraction.itemCount !== undefined ? { itemCount: structuredExtraction.itemCount } : {}),
            ...(structuredExtraction.tableCount !== undefined ? { tableCount: structuredExtraction.tableCount } : {}),
            ...(structuredExtraction.tableRowCount !== undefined ? { tableRowCount: structuredExtraction.tableRowCount } : {}),
            ...(structuredExtraction.derivedTableCount !== undefined ? { derivedTableCount: structuredExtraction.derivedTableCount } : {}),
            ...(structuredExtraction.derivedColumnCount !== undefined
              ? { derivedColumnCount: structuredExtraction.derivedColumnCount }
              : {}),
            sourceEncoding: preview.encoding,
            rawPreviewBytes: preview.previewBytes,
            ...(structuredExtraction.notes?.length ? { notes: structuredExtraction.notes } : {})
          }
        }
      : preview;
    const finalProjectId = response.file.projectId || projectId;
    const finalResourceId = response.file.resourceId || resourceId;
    const finalResourceType = resolvedResourceType ??
      (resourceId === bindingResourceId ? resourceType : undefined);
    return {
      tool: PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
      call: toolCall(
        PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
        input,
        `Read ${response.file.fileName} (${response.content.length} byte(s)) from resource ${finalResourceId}.`
      ),
      result: {
        ok: true,
        projectId: finalProjectId,
        resourceId: finalResourceId,
        resourceType: finalResourceType,
        file: response.file,
        sizeBytes: response.content.length,
        sha256: response.file.sha256,
        ...contentPreview,
        ...(notes.length || structuredExtraction?.notes?.length
          ? { notes: [...notes, ...(structuredExtraction?.notes ?? [])] }
          : {})
      }
    };
  } catch (error) {
    if (runOptions.signal?.aborted) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      tool: PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL,
      call: toolCall(PLATFORM_AGENT_READ_RESOURCE_FILE_TOOL, input, `Project resource file read failed: ${message}`),
      result: {
        ok: false,
        projectId,
        resourceId,
        resourceType,
        fileId,
        error: message
      }
    };
  }
}
