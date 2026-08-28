import { randomUUID } from "node:crypto";
import {
  NOTEPAD_AI_PROTOCOL_VERSION,
  NOTEPAD_AI_SESSION_KIND,
  NOTEPAD_AI_SESSION_MESSAGE_KIND,
  isNotepadAiSessionMessageRecord,
  isNotepadAiSessionRecord,
  type NotepadAiSessionMessageRecord,
  type NotepadAiSessionRecord
} from "#shared/notepad-ai";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { compactNotepadAiSessionContext } from "./platform_notepad_ai_session_context.js";

const NOTEPAD_AI_CONTEXT_MESSAGE_PAGE_SIZE = 500;

export class PlatformNotepadAiSessionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "PlatformNotepadAiSessionError";
  }
}

export interface PlatformNotepadAiSessionRepository {
  create(input: { projectId: string; documentId: string; title: string; actorId: string }): Promise<NotepadAiSessionRecord>;
  getOwned(sessionId: string, actorId: string): Promise<NotepadAiSessionRecord>;
  listOwned(projectId: string, documentId: string, actorId: string, limit?: number): Promise<NotepadAiSessionRecord[]>;
  history(sessionId: string, actorId: string, limit?: number): Promise<{
    session: NotepadAiSessionRecord;
    messages: NotepadAiSessionMessageRecord[];
  }>;
  appendUser(sessionId: string, actorId: string, text: string): Promise<NotepadAiSessionMessageRecord>;
  appendAssistant(sessionId: string, actorId: string, text: string, proposalId: string): Promise<NotepadAiSessionMessageRecord>;
  context(sessionId: string, actorId: string): Promise<string>;
  archive(sessionId: string, actorId: string): Promise<NotepadAiSessionRecord>;
}

export function createPlatformNotepadAiSessionRepository(
  persistence: PlatformPersistenceService,
  storage: PlatformStorageOptions,
  tenant: PlatformTenantScope
): PlatformNotepadAiSessionRepository {
  const store = persistence.notepadAiSessions;
  if (!store) throw new PlatformNotepadAiSessionError("Notepad AI session persistence is unavailable", 503);
  const sessionStore = store;
  const scope = {
    namespace: storage.namespace ?? "foundry-platform",
    organizationId: tenant.organizationId,
    spaceId: tenant.spaceId
  };

  async function owned(sessionId: string, actorId: string): Promise<NotepadAiSessionRecord> {
    const session = await sessionStore.getSession(scope, sessionId);
    if (!session || session.createdBy !== actorId) {
      throw new PlatformNotepadAiSessionError("Notepad AI writing session was not found", 404);
    }
    if (!isNotepadAiSessionRecord(session)) {
      throw new PlatformNotepadAiSessionError("Stored Notepad AI writing session is invalid", 500);
    }
    return session;
  }

  async function compactedContext(session: NotepadAiSessionRecord) {
    let summary = session.summary;
    let pending: NotepadAiSessionMessageRecord[] = [];
    let afterSequence = summary?.throughSequence ?? 0;
    const seenCursors = new Set<number>();
    let compacted = compactNotepadAiSessionContext(summary, pending);

    while (true) {
      const page = await sessionStore.listMessages(
        scope,
        session.sessionId,
        afterSequence,
        NOTEPAD_AI_CONTEXT_MESSAGE_PAGE_SIZE
      );
      if (page.some((message) => !isNotepadAiSessionMessageRecord(message))) {
        throw new PlatformNotepadAiSessionError("Stored Notepad AI session context is invalid", 500);
      }
      if (!page.length) break;
      const nextCursor = page[page.length - 1]!.sequence;
      if (nextCursor <= afterSequence || seenCursors.has(nextCursor)) {
        throw new PlatformNotepadAiSessionError("Notepad AI session message pagination cursor did not advance", 500);
      }
      seenCursors.add(nextCursor);
      pending.push(...page);
      compacted = compactNotepadAiSessionContext(summary, pending);
      if (compacted.nextSummary) summary = compacted.nextSummary;
      pending = compacted.recentMessages.filter((message) => message.sequence > (summary?.throughSequence ?? 0));
      afterSequence = nextCursor;
      if (page.length < NOTEPAD_AI_CONTEXT_MESSAGE_PAGE_SIZE) break;
    }

    return compacted;
  }

  return {
    async create({ projectId, documentId, title, actorId }) {
      const now = new Date().toISOString();
      const session: NotepadAiSessionRecord = {
        kind: NOTEPAD_AI_SESSION_KIND,
        protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
        sessionId: `notepad-ai-session-${randomUUID()}`,
        projectId,
        documentId,
        title: boundedText(title, 500, "Notepad writing session"),
        status: "active",
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
        nextSequence: 1
      };
      await sessionStore.createSession(scope, session);
      return session;
    },

    getOwned: owned,

    async listOwned(projectId, documentId, actorId, requestedLimit = 50) {
      const sessions = await sessionStore.listDocumentSessions(
        scope, projectId, documentId, actorId, Math.max(1, Math.min(100, requestedLimit))
      );
      if (sessions.some((session) => !isNotepadAiSessionRecord(session))) {
        throw new PlatformNotepadAiSessionError("Stored Notepad AI writing session list is invalid", 500);
      }
      return sessions;
    },

    async history(sessionId, actorId, requestedLimit = 100) {
      const session = await owned(sessionId, actorId);
      const messages = await sessionStore.listMessages(scope, sessionId, 0, Math.max(1, Math.min(500, requestedLimit)));
      if (messages.some((message) => !isNotepadAiSessionMessageRecord(message))) {
        throw new PlatformNotepadAiSessionError("Stored Notepad AI session history is invalid", 500);
      }
      return { session, messages };
    },

    async appendUser(sessionId, actorId, text) {
      const session = await owned(sessionId, actorId);
      if (session.status !== "active") throw new PlatformNotepadAiSessionError("Notepad AI writing session is archived", 409);
      return (await sessionStore.appendMessage(scope, {
        kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
        protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
        sessionId,
        projectId: session.projectId,
        documentId: session.documentId,
        role: "user",
        actorId,
        text: boundedText(text, 20_000),
        createdAt: new Date().toISOString()
      })).message;
    },

    async appendAssistant(sessionId, actorId, text, proposalId) {
      const session = await owned(sessionId, actorId);
      if (session.status !== "active") throw new PlatformNotepadAiSessionError("Notepad AI writing session is archived", 409);
      return (await sessionStore.appendMessage(scope, {
        kind: NOTEPAD_AI_SESSION_MESSAGE_KIND,
        protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
        sessionId,
        projectId: session.projectId,
        documentId: session.documentId,
        role: "assistant",
        actorId: "platform-notepad-ai",
        text: boundedText(text, 20_000),
        proposalId: boundedText(proposalId, 200),
        createdAt: new Date().toISOString()
      })).message;
    },

    async context(sessionId, actorId) {
      let session = await owned(sessionId, actorId);
      let compacted = await compactedContext(session);
      if (!compacted.nextSummary) return compacted.context;
      const updated = await sessionStore.updateSummary(scope, sessionId, session.updatedAt, compacted.nextSummary);
      if (!updated) {
        session = await owned(sessionId, actorId);
        compacted = await compactedContext(session);
        if (compacted.nextSummary) {
          await sessionStore.updateSummary(scope, sessionId, session.updatedAt, compacted.nextSummary);
        }
      }
      return compacted.context;
    },

    async archive(sessionId, actorId) {
      await owned(sessionId, actorId);
      const archived = await sessionStore.archiveSession(scope, sessionId, actorId, new Date().toISOString());
      if (!archived) throw new PlatformNotepadAiSessionError("Notepad AI writing session was not found", 404);
      return archived;
    }
  };
}

function boundedText(value: string, limit: number, fallback?: string): string {
  const normalized = String(value ?? "").trim();
  const effective = normalized || fallback;
  if (!effective) throw new PlatformNotepadAiSessionError("Notepad AI session text is required");
  return effective.length <= limit ? effective : effective.slice(0, limit);
}
