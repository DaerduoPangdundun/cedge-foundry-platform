import {
  WORKSHOP_RESOURCE_TYPE,
  type WorkshopProjectBinding
} from "#shared/workshop";
import type { FileExplorerRecord, Selection } from "../../../shared/types";
import type { WorkshopDraftPayload, WorkshopDraftRecord } from "../workshopTypes";

export type WorkshopResourceBinding = WorkshopProjectBinding & { resourceName?: string };

export function sameWorkshopResourceBinding(
  left: WorkshopResourceBinding | null | undefined,
  right: WorkshopResourceBinding | null | undefined,
): boolean {
  if (!left || !right) return left == null && right == null;
  return left.projectId === right.projectId
    && left.resourceId === right.resourceId
    && left.resourceType === right.resourceType
    && left.resourceName === right.resourceName;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function workshopBindingFromUnknown(value: unknown): WorkshopResourceBinding | null {
  const record = isRecord(value) ? value : null;
  if (!record) return null;
  const nested = isRecord(record.projectBinding) ? record.projectBinding : {};
  const resource = isRecord(record.resource) ? record.resource : {};
  const projectId = stringValue(record.projectId) ?? stringValue(nested.projectId) ?? stringValue(resource.projectId);
  const resourceId = stringValue(record.resourceId) ?? stringValue(nested.resourceId) ?? stringValue(resource.resourceId);
  const resourceType = stringValue(record.resourceType) ?? stringValue(nested.resourceType) ?? stringValue(resource.resourceType);
  if (!projectId || !resourceId || resourceType !== WORKSHOP_RESOURCE_TYPE) return null;
  const resourceName = stringValue(record.resourceName)
    ?? stringValue(nested.resourceName)
    ?? stringValue(resource.name)
    ?? stringValue(record.title);
  return {
    projectId,
    resourceId,
    resourceType: WORKSHOP_RESOURCE_TYPE,
    ...(resourceName ? { resourceName } : {})
  };
}

export function workshopBindingFromSelection(selection: Selection): WorkshopResourceBinding | null {
  if (!selection || !["projectfile", "projectCreatedResource", "projectNewResource"].includes(selection.type)) {
    return null;
  }
  return workshopBindingFromUnknown(selection.payload);
}

export function workshopBindingFromDraft(draft: Partial<WorkshopDraftPayload> | null | undefined): WorkshopResourceBinding | null {
  return workshopBindingFromUnknown(draft);
}

export function workshopBindingFromRecord(record: WorkshopDraftRecord | null | undefined): WorkshopResourceBinding | null {
  return workshopBindingFromUnknown(record);
}

export function projectDisplayPath(project: FileExplorerRecord | null | undefined, fallbackProjectId: string): string {
  const segments = [project?.portfolio, project?.name]
    .map((segment) => segment?.trim())
    .filter((segment): segment is string => Boolean(segment));
  return segments.length ? segments.join(" / ") : fallbackProjectId;
}
