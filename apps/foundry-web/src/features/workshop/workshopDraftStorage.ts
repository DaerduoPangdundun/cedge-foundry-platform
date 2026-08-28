import type { WorkshopPublishValidationResult } from "#shared/workshop";
import { ApiError } from "../../shared/api";
import {
  readStorageItem,
  WORKSHOP_ACTIVE_DRAFT_STORAGE_KEY,
  writeStorageItem
} from "../../shared/constants";

export interface WorkshopDraftStorageScope {
  projectId?: string | null;
  resourceId?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function isWorkshopPublishValidation(value: unknown): value is WorkshopPublishValidationResult {
  return isRecord(value)
    && typeof value.ok === "boolean"
    && isRecord(value.summary)
    && Array.isArray(value.issues);
}

function scopedStorageKey(baseKey: string, scope?: WorkshopDraftStorageScope | null): string {
  const projectId = stringValue(scope?.projectId);
  if (!projectId) return baseKey;
  return `${baseKey}:${encodeURIComponent(projectId)}:${encodeURIComponent(stringValue(scope?.resourceId) || "project")}`;
}

export function workshopPublishValidationFromError(error: unknown): WorkshopPublishValidationResult | null {
  if (!(error instanceof ApiError)) return null;
  const body = error.body;
  if (!isRecord(body)) return null;
  return isWorkshopPublishValidation(body.validation) ? body.validation : null;
}

export function loadActiveDraftId(scope?: WorkshopDraftStorageScope | null): string {
  return readStorageItem(scopedStorageKey(WORKSHOP_ACTIVE_DRAFT_STORAGE_KEY, scope)) ?? "";
}

export function saveActiveDraftId(draftId: string, scope?: WorkshopDraftStorageScope | null): void {
  if (!draftId) return;
  writeStorageItem(scopedStorageKey(WORKSHOP_ACTIVE_DRAFT_STORAGE_KEY, scope), draftId);
}

export function createWorkshopDraftId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return `${slug || "workshop-app"}-${Date.now().toString(36)}`;
}
