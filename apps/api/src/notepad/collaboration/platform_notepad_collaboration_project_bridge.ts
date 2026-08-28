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
import { projectManageAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";
import type { PlatformNotepadCollaborationContext } from "./platform_notepad_collaboration_server.js";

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
  update: Uint8Array
): Promise<void> {
  if (context.access !== "write") return;
  const current = await projectNotepadResource(projects, context);
  const content = requireProjectNotepadContent(current.metadata?.content, context.documentId);
  const projectedAt = new Date().toISOString();
  const nextContent = notepadContentFromYjsUpdate(update, content);
  await projects.updateResource(context.projectId, context.documentId, {
    ...notepadProjectAccess(context),
    metadata: {
      ...plainRecord(current.metadata),
      content: nextContent,
      plainText: notepadContentPlainText(nextContent),
      updatedAt: projectedAt,
      collaborationProjection: {
        protocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
        projectedAt
      }
    }
  });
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
