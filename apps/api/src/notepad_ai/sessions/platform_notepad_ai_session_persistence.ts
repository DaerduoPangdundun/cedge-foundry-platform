import type {
  NotepadAiSessionMessageRecord,
  NotepadAiSessionRecord,
  NotepadAiSessionSummary
} from "#shared/notepad-ai";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export const NOTEPAD_AI_SESSION_AREA = "notepad-ai-session";
export const NOTEPAD_AI_SESSION_RECORD_TYPE = "notepad-ai-session";
export const NOTEPAD_AI_SESSION_MESSAGE_RECORD_TYPE = "notepad-ai-session-message";

export interface PlatformNotepadAiSessionPersistenceScope extends PlatformTenantScope {
  namespace: string;
}

export interface PlatformNotepadAiSessionPersistence {
  createSession(scope: PlatformNotepadAiSessionPersistenceScope, session: NotepadAiSessionRecord): Promise<void>;
  getSession(scope: PlatformNotepadAiSessionPersistenceScope, sessionId: string): Promise<NotepadAiSessionRecord | null>;
  listDocumentSessions(
    scope: PlatformNotepadAiSessionPersistenceScope,
    projectId: string,
    documentId: string,
    createdBy: string,
    limit: number
  ): Promise<NotepadAiSessionRecord[]>;
  appendMessage(
    scope: PlatformNotepadAiSessionPersistenceScope,
    input: Omit<NotepadAiSessionMessageRecord, "sequence">
  ): Promise<{ session: NotepadAiSessionRecord; message: NotepadAiSessionMessageRecord }>;
  listMessages(
    scope: PlatformNotepadAiSessionPersistenceScope,
    sessionId: string,
    afterSequence: number,
    limit: number
  ): Promise<NotepadAiSessionMessageRecord[]>;
  updateSummary(
    scope: PlatformNotepadAiSessionPersistenceScope,
    sessionId: string,
    expectedUpdatedAt: string,
    summary: NotepadAiSessionSummary
  ): Promise<NotepadAiSessionRecord | null>;
  archiveSession(
    scope: PlatformNotepadAiSessionPersistenceScope,
    sessionId: string,
    actorId: string,
    archivedAt: string
  ): Promise<NotepadAiSessionRecord | null>;
}
