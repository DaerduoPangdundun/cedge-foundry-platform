import { DATA_PIPELINE_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import { PIPELINE_LAYOUT_STORAGE_KEY } from "../../../shared/constants";
import type { Selection } from "../../../shared/types";

export type PipelineResourceBinding = {
  projectId: string;
  resourceId: string;
  resourceType: typeof DATA_PIPELINE_RESOURCE_TYPE;
  resourceName?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function pipelineBindingFromUnknown(value: unknown): PipelineResourceBinding | null {
  const record = isRecord(value) ? value : null;
  if (!record) return null;

  const resource = isRecord(record.resource) ? record.resource : {};
  const projectBinding = isRecord(record.projectBinding) ? record.projectBinding : {};
  const projectId = stringValue(record.projectId) ?? stringValue(projectBinding.projectId) ?? stringValue(resource.projectId);
  const resourceId = stringValue(record.resourceId) ?? stringValue(projectBinding.resourceId) ?? stringValue(resource.resourceId);
  const resourceType = stringValue(record.resourceType) ?? stringValue(projectBinding.resourceType) ?? stringValue(resource.resourceType);

  if (!projectId || !resourceId || resourceType !== DATA_PIPELINE_RESOURCE_TYPE) return null;

  const resourceName = stringValue(record.resourceName) ??
    stringValue(projectBinding.resourceName) ??
    stringValue(resource.name) ??
    stringValue(record.name);

  return {
    projectId,
    resourceId,
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    ...(resourceName ? { resourceName } : {})
  };
}

export function pipelineBindingFromSelection(
  selection: Selection,
  currentProjectId?: string | null
): PipelineResourceBinding | null {
  if (
    !selection ||
    (
      selection.type !== "projectfile" &&
      selection.type !== "projectCreatedResource" &&
      selection.type !== "projectNewResource"
    )
  ) {
    return null;
  }

  const binding = pipelineBindingFromUnknown(selection.payload);
  if (!binding) return null;
  if (currentProjectId && binding.projectId !== currentProjectId) return null;
  return binding;
}

export function pipelineBindingFromUrl(href: string, currentProjectId?: string | null): PipelineResourceBinding | null {
  const url = new URL(href, "http://localhost");
  const projectId = stringValue(url.searchParams.get("projectId"));
  const resourceId = stringValue(url.searchParams.get("resourceId"));
  const resourceType = stringValue(url.searchParams.get("resourceType"));
  const resourceName = stringValue(url.searchParams.get("resourceName"));
  if (!projectId || !resourceId || resourceType !== DATA_PIPELINE_RESOURCE_TYPE) return null;
  if (currentProjectId && projectId !== currentProjectId) return null;
  return {
    projectId,
    resourceId,
    resourceType: DATA_PIPELINE_RESOURCE_TYPE,
    ...(resourceName ? { resourceName } : {})
  };
}

export function pipelineUrlWithResourceBinding(href: string, binding: PipelineResourceBinding): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.delete("sourceId");
  url.searchParams.delete("sourceTab");
  url.searchParams.delete("syncId");
  url.searchParams.set("projectId", binding.projectId);
  url.searchParams.set("resourceId", binding.resourceId);
  url.searchParams.set("resourceType", binding.resourceType);
  if (binding.resourceName) {
    url.searchParams.set("resourceName", binding.resourceName);
  } else {
    url.searchParams.delete("resourceName");
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

function storageKeySegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9:_-]+/g, "-").slice(0, 96) || "default";
}

export function pipelineLayoutStorageKey(
  projectId?: string | null,
  resourceId?: string | null
): string {
  const base = PIPELINE_LAYOUT_STORAGE_KEY;
  if (!projectId) return base;
  if (!resourceId) return `${base}:project:${storageKeySegment(projectId)}`;
  return `${base}:resource:${storageKeySegment(projectId)}:${storageKeySegment(resourceId)}`;
}
