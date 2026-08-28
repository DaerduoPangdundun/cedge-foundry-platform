import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import type {
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse
} from "../../../../shared/types";
import {
  normalizeSourceWizardDraftSnapshot,
  type SourceWizardDraftSnapshot
} from "./sourceWizardDraftPersistence";

const DRAFT_RESOURCE_TYPE = "data-connection-source-wizard-draft";
const DRAFT_RESOURCE_KIND = "data_connection_source_wizard_draft";
const DRAFT_RESOURCE_VERSION = 5;
const DRAFT_RESOURCE_TAG = "source-wizard-draft";

interface SourceWizardProjectDraftResourceMetadata {
  draft: SourceWizardDraftSnapshot;
  kind: typeof DRAFT_RESOURCE_KIND;
  sourceTypeId: string;
  version: typeof DRAFT_RESOURCE_VERSION;
}

export function sourceWizardProjectDraftResourceId({
  projectId,
  sourceTypeId
}: {
  projectId: string;
  sourceTypeId: string;
}): string {
  return `data-connection-source-draft:${projectId}:${sourceTypeId}`;
}

export function sourceWizardDraftFromProjectResource(
  resource: PlatformProjectResourceRecord | null | undefined,
  sourceTypeId: string
): SourceWizardDraftSnapshot | null {
  if (!resource || resource.resourceType !== DRAFT_RESOURCE_TYPE || resource.status === "archived") return null;
  const metadata = sourceWizardProjectDraftResourceMetadata(resource.metadata);
  if (!metadata || metadata.sourceTypeId !== sourceTypeId) return null;
  return normalizeSourceWizardDraftSnapshot(metadata.draft);
}

export function sourceWizardProjectDraftResource(
  resources: readonly PlatformProjectResourceRecord[],
  request: {
    projectId: string;
    sourceTypeId: string;
  }
): PlatformProjectResourceRecord | null {
  const resourceId = sourceWizardProjectDraftResourceId(request);
  return resources.find((resource) => resource.resourceId === resourceId && sourceWizardDraftFromProjectResource(resource, request.sourceTypeId))
    ?? resources.find((resource) => resource.tags.includes(DRAFT_RESOURCE_TAG) && sourceWizardDraftFromProjectResource(resource, request.sourceTypeId))
    ?? null;
}

export function newerSourceWizardDraft(
  left: SourceWizardDraftSnapshot | null,
  right: SourceWizardDraftSnapshot | null
): SourceWizardDraftSnapshot | null {
  if (!left) return right;
  if (!right) return left;
  return Date.parse(right.savedAt) >= Date.parse(left.savedAt) ? right : left;
}

export async function readSourceWizardProjectDraft({
  projectId,
  sourceTypeId
}: {
  projectId: string | null;
  sourceTypeId: string;
}): Promise<SourceWizardDraftSnapshot | null> {
  if (!projectId) return null;
  const resource = await readSourceWizardProjectDraftResource({ projectId, sourceTypeId });
  return sourceWizardDraftFromProjectResource(resource, sourceTypeId);
}

export async function writeSourceWizardProjectDraft({
  draft,
  projectId,
  sourceName,
  sourceTypeId
}: {
  draft: SourceWizardDraftSnapshot;
  projectId: string | null;
  sourceName: string;
  sourceTypeId: string;
}): Promise<PlatformProjectResourceRecord | null> {
  if (!projectId) return null;
  const body = sourceWizardProjectDraftResourceBody({
    draft,
    projectId,
    sourceName,
    sourceTypeId
  });
  const resourcePath = sourceWizardProjectDraftResourcePath({ projectId, sourceTypeId });
  try {
    const response = await apiPatch<PlatformProjectResourceResponse>(resourcePath, body);
    return response.resource;
  } catch (error) {
    if (!isMissingProjectResource(error)) throw error;
    const response = await apiPost<PlatformProjectResourceResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/resources`,
      body
    );
    return response.resource;
  }
}

export async function clearSourceWizardProjectDraft({
  projectId,
  sourceTypeId
}: {
  projectId: string | null;
  sourceTypeId: string;
}): Promise<void> {
  if (!projectId) return;
  try {
    await apiDelete<PlatformProjectResourceResponse>(sourceWizardProjectDraftResourcePath({ projectId, sourceTypeId }), {});
  } catch (error) {
    if (!isMissingProjectResource(error)) throw error;
  }
}

async function readSourceWizardProjectDraftResource(request: {
  projectId: string;
  sourceTypeId: string;
}): Promise<PlatformProjectResourceRecord | null> {
  try {
    const response = await apiGet<PlatformProjectResourceResponse>(sourceWizardProjectDraftResourcePath(request));
    return response.resource;
  } catch (error) {
    if (isMissingProjectResource(error)) return null;
    throw error;
  }
}

function sourceWizardProjectDraftResourcePath(request: {
  projectId: string;
  sourceTypeId: string;
}): string {
  return `/api/projects/${encodeURIComponent(request.projectId)}/resources/${encodeURIComponent(sourceWizardProjectDraftResourceId(request))}`;
}

function isMissingProjectResource(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function sourceWizardProjectDraftResourceBody({
  draft,
  projectId,
  sourceName,
  sourceTypeId
}: {
  draft: SourceWizardDraftSnapshot;
  projectId: string;
  sourceName: string;
  sourceTypeId: string;
}) {
  return {
    resourceId: sourceWizardProjectDraftResourceId({ projectId, sourceTypeId }),
    name: sourceName.trim() || draft.sourceName.trim() || `${sourceTypeId} source draft`,
    kind: "file",
    resourceType: DRAFT_RESOURCE_TYPE,
    icon: "floppy-disk",
    status: "draft",
    section: "dataConnection",
    tags: ["data-connection", DRAFT_RESOURCE_TAG, `source-type:${sourceTypeId}`],
    metadata: sourceWizardProjectDraftResourceMetadataEnvelope(draft)
  };
}

function sourceWizardProjectDraftResourceMetadataEnvelope(
  draft: SourceWizardDraftSnapshot
): SourceWizardProjectDraftResourceMetadata {
  return {
    draft,
    kind: DRAFT_RESOURCE_KIND,
    sourceTypeId: draft.sourceTypeId,
    version: DRAFT_RESOURCE_VERSION
  };
}

function sourceWizardProjectDraftResourceMetadata(value: unknown): SourceWizardProjectDraftResourceMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Partial<SourceWizardProjectDraftResourceMetadata>;
  if (record.kind !== DRAFT_RESOURCE_KIND || record.version !== DRAFT_RESOURCE_VERSION) return null;
  if (typeof record.sourceTypeId !== "string" || !record.sourceTypeId) return null;
  if (!normalizeSourceWizardDraftSnapshot(record.draft)) return null;
  return record as SourceWizardProjectDraftResourceMetadata;
}
