import pg from "pg";
import type {
  NotepadAiSessionMessageRecord,
  NotepadAiSessionRecord,
  NotepadAiSessionSummary
} from "#shared/notepad-ai";
import {
  type PlatformNotepadAiSessionPersistence,
  type PlatformNotepadAiSessionPersistenceScope
} from "../../../../notepad_ai/sessions/platform_notepad_ai_session_persistence.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";

export class PostgresPlatformNotepadAiSessionPersistence implements PlatformNotepadAiSessionPersistence {
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) {}

  async createSession(scope: PlatformNotepadAiSessionPersistenceScope, session: NotepadAiSessionRecord): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query(
        `insert into platform_notepad_ai_sessions
          (organization_id, space_id, namespace, session_id, project_id, document_id, title, status,
           created_by, next_sequence, summary, payload, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb,
                 $13::timestamptz, $14::timestamptz)
         on conflict (organization_id, space_id, namespace, session_id) do nothing`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, session.sessionId, session.projectId,
          session.documentId, session.title, session.status, session.createdBy, session.nextSequence,
          session.summary
            ? serializedPostgresJsonbValue(session.summary, { valueLabel: "Notepad AI session summary" }).json
            : null,
          serializedPostgresJsonbValue(session, { valueLabel: "Notepad AI session" }).json,
          session.createdAt, session.updatedAt]
      );
      if (result.rowCount !== 1) throw new Error(`Notepad AI session already exists: ${session.sessionId}`);
    });
  }

  async getSession(scope: PlatformNotepadAiSessionPersistenceScope, sessionId: string): Promise<NotepadAiSessionRecord | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiSessionRecord }>(
        `select payload from platform_notepad_ai_sessions
         where organization_id = $1 and space_id = $2 and namespace = $3 and session_id = $4`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, sessionId]
      );
      return result.rows[0]?.payload ?? null;
    });
  }

  async listDocumentSessions(
    scope: PlatformNotepadAiSessionPersistenceScope,
    projectId: string,
    documentId: string,
    createdBy: string,
    limit: number
  ): Promise<NotepadAiSessionRecord[]> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiSessionRecord }>(
        `select payload from platform_notepad_ai_sessions
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and document_id = $5 and created_by = $6
         order by updated_at desc, session_id desc limit $7`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, projectId, documentId, createdBy, limit]
      );
      return result.rows.map((row) => row.payload);
    });
  }

  async appendMessage(
    scope: PlatformNotepadAiSessionPersistenceScope,
    input: Omit<NotepadAiSessionMessageRecord, "sequence">
  ): Promise<{ session: NotepadAiSessionRecord; message: NotepadAiSessionMessageRecord }> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const selected = await client.query<{ payload: NotepadAiSessionRecord }>(
          `select payload from platform_notepad_ai_sessions
           where organization_id = $1 and space_id = $2 and namespace = $3 and session_id = $4 for update`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, input.sessionId]
        );
        const current = selected.rows[0]?.payload;
        if (!current) throw new Error(`Notepad AI session not found: ${input.sessionId}`);
        if (current.status !== "active") throw new Error(`Notepad AI session is archived: ${input.sessionId}`);
        if (current.projectId !== input.projectId || current.documentId !== input.documentId) {
          throw new Error("Notepad AI session message escaped its document scope");
        }
        const message: NotepadAiSessionMessageRecord = { ...input, sequence: current.nextSequence };
        const next: NotepadAiSessionRecord = {
          ...current,
          nextSequence: current.nextSequence + 1,
          updatedAt: input.createdAt
        };
        await client.query(
          `insert into platform_notepad_ai_session_messages
            (organization_id, space_id, namespace, session_id, sequence, project_id, document_id,
             role, actor_id, proposal_id, payload, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::timestamptz)`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, message.sessionId, message.sequence,
            message.projectId, message.documentId, message.role, message.actorId, message.proposalId ?? null,
            serializedPostgresJsonbValue(message, { valueLabel: "Notepad AI session message" }).json,
            message.createdAt]
        );
        await client.query(
          `update platform_notepad_ai_sessions
           set next_sequence = $5, payload = $6::jsonb, updated_at = $7::timestamptz
           where organization_id = $1 and space_id = $2 and namespace = $3 and session_id = $4`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, next.sessionId,
            next.nextSequence,
            serializedPostgresJsonbValue(next, { valueLabel: "Notepad AI session" }).json,
            next.updatedAt]
        );
        await client.query("commit");
        return { session: next, message };
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async listMessages(
    scope: PlatformNotepadAiSessionPersistenceScope,
    sessionId: string,
    afterSequence: number,
    limit: number
  ): Promise<NotepadAiSessionMessageRecord[]> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiSessionMessageRecord }>(
        `select payload from platform_notepad_ai_session_messages
         where organization_id = $1 and space_id = $2 and namespace = $3
           and session_id = $4 and sequence > $5
         order by sequence asc limit $6`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, sessionId, afterSequence, limit]
      );
      return result.rows.map((row) => row.payload);
    });
  }

  async updateSummary(
    scope: PlatformNotepadAiSessionPersistenceScope,
    sessionId: string,
    expectedUpdatedAt: string,
    summary: NotepadAiSessionSummary
  ): Promise<NotepadAiSessionRecord | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiSessionRecord }>(
        `update platform_notepad_ai_sessions
         set summary = $5::jsonb,
             payload = jsonb_set(jsonb_set(payload, '{summary}', $5::jsonb), '{updatedAt}', to_jsonb($6::text)),
             updated_at = $6::timestamptz
         where organization_id = $1 and space_id = $2 and namespace = $3 and session_id = $4
           and updated_at = $7::timestamptz
         returning payload`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, sessionId,
          serializedPostgresJsonbValue(summary, { valueLabel: "Notepad AI session summary" }).json,
          summary.updatedAt, expectedUpdatedAt]
      );
      return result.rows[0]?.payload ?? null;
    });
  }

  async archiveSession(
    scope: PlatformNotepadAiSessionPersistenceScope,
    sessionId: string,
    actorId: string,
    archivedAt: string
  ): Promise<NotepadAiSessionRecord | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiSessionRecord }>(
        `update platform_notepad_ai_sessions
         set status = 'archived',
             payload = jsonb_set(jsonb_set(payload, '{status}', '"archived"'::jsonb), '{updatedAt}', to_jsonb($5::text)),
             updated_at = $5::timestamptz
         where organization_id = $1 and space_id = $2 and namespace = $3 and session_id = $4
           and created_by = $6
         returning payload`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, sessionId, archivedAt, actorId]
      );
      return result.rows[0]?.payload ?? null;
    });
  }
}
