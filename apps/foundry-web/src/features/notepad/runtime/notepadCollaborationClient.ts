import {
  isNotepadCollaborationSessionDescriptor,
  type NotepadCollaborationSessionDescriptor
} from "#shared/notepad";
import { apiPost } from "../../../shared/api";

export async function createNotepadCollaborationSession(
  projectId: string,
  resourceId: string,
  signal?: AbortSignal
): Promise<NotepadCollaborationSessionDescriptor> {
  const path = `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/notepad-collaboration-session`;
  const value = signal
    ? await apiPost<unknown>(path, {}, { signal })
    : await apiPost<unknown>(path, {});
  if (!isNotepadCollaborationSessionDescriptor(value)) {
    throw new Error("Notepad collaboration session response is invalid");
  }
  return value;
}
