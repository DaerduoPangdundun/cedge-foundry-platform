import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  notepadContentPlainText,
  parseNotepadDocumentContentEnvelope,
  type NotepadDocumentContentEnvelope
} from "#shared/notepad";
import {
  notepadContentFromYjsUpdate,
  notepadContentToYjsUpdate
} from "#notepad-runtime/transformer";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import { PlatformProjectError } from "../../platform/projects/model/platform_project_errors.js";
import { PlatformPersistenceConflictError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformNotepadCollaborationContext } from "./platform_notepad_collaboration_server.js";

const MAX_PROJECTION_ATTEMPTS = 4;

export async function initializePlatformNotepadCollaborationDocument(
  projects: PlatformProjectService,
  context: PlatformNotepadCollaborationContext
): Promise<Uint8Array> {
  const resource = await projectNotepadResource(projects, context);
  return notepadContentToYjsUpdate(
    requireProjectNotepadContent(resource.metadata?.content, context.documentId)
  );
}

export async function projectPlatformNotepadCollaborationDocument(
  projects: PlatformProjectService,
  context: PlatformNotepadCollaborationContext,
  loadSnapshot: () => Promise<Uint8Array | null>
): Promise<void> {
  if (context.access !== "write") return;
  for (let attempt = 1; attempt <= MAX_PROJECTION_ATTEMPTS; attempt += 1) {
    const current = await projectNotepadResource(projects, context);
    // Read the authority after the resource version. Competing projections
    // must then either publish a newer snapshot or retry the version check.
    const snapshot = await loadSnapshot();
    if (!snapshot) return;
    const content = requireProjectNotepadContent(current.metadata?.content, context.documentId);
    const nextContent = notepadContentFromYjsUpdate(snapshot, content);
    const plainText = notepadContentPlainText(nextContent);
    const snapshotSha256 = createHash("sha256").update(snapshot).digest("hex");
    const previousProjection = plainRecord(current.metadata?.collaborationProjection);
    if (previousProjection.snapshotSha256 === snapshotSha256
      && current.metadata?.plainText === plainText && isDeepStrictEqual(content, nextContent)) return;

    const projectedAt = new Date().toISOString();
    try {
      await projects.updateResource(context.projectId, context.documentId, {
        ...notepadProjectAccess(context),
        expectedUpdatedAt: current.updatedAt,
        metadataPatch: {
          content: nextContent,
          plainText,
          updatedAt: projectedAt,
          collaborationProjection: {
            protocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
            projectedAt,
            snapshotSha256
          }
        }
      });
      return;
    } catch (error) {
      const staleVersion = error instanceof PlatformPersistenceConflictError
        || (error instanceof PlatformProjectError && error.status === 409);
      if (!staleVersion || attempt === MAX_PROJECTION_ATTEMPTS) throw error;
    }
  }
}

async function projectNotepadResource(
  projects: PlatformProjectService,
  context: PlatformNotepadCollaborationContext
) {
  if (!projects.getResource) throw new Error("Project resource lookup service is unavailable");
  const { resource } = await projects.getResource(
    context.projectId,
    context.documentId,
    notepadProjectAccess(context)
  );
  if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
    throw new Error(`Project resource ${context.documentId} is not a Notepad document`);
  }
  return resource;
}

function requireProjectNotepadContent(
  value: unknown,
  documentId: string
): NotepadDocumentContentEnvelope {
  const normalized = parseNotepadDocumentContentEnvelope(value);
  if (!normalized) {
    throw new Error(`Project Notepad document ${documentId} has invalid content`);
  }
  return normalized;
}

function notepadProjectAccess(
  context: PlatformNotepadCollaborationContext
): PlatformProjectAccessOptions {
  return {
    actor: context.principalId,
    actorGroups: [...context.actorGroups],
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    ...(context.projectManage ? projectManageAccessElevation(context.principalId) : {})
  };
}

function plainRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
