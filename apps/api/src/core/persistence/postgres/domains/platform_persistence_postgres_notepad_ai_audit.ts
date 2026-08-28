import pg from "pg";
import type {
  NotepadAiApplicationAuditRecord,
  NotepadAiApplicationPreparationRecord,
  NotepadAiProposalAuditRecord
} from "#shared/notepad-ai";
import {
  NOTEPAD_AI_AUDIT_AREA,
  type PlatformNotepadAiAuditPersistence,
  type PlatformNotepadAiAuditPersistenceScope
} from "../../../../notepad_ai/audit/platform_notepad_ai_audit_persistence.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";

type NotepadAiAuditRecordType = "proposal" | "application-preparation" | "application";

export class PostgresPlatformNotepadAiAuditPersistence implements PlatformNotepadAiAuditPersistence {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ready: () => Promise<void>
  ) {}

  async getProposal(
    scope: PlatformNotepadAiAuditPersistenceScope,
    proposalId: string
  ): Promise<NotepadAiProposalAuditRecord | null> {
    await this.ready();
    return this.getImmutable<NotepadAiProposalAuditRecord>(scope, "proposal", proposalId);
  }

  async insertProposal(
    scope: PlatformNotepadAiAuditPersistenceScope,
    record: NotepadAiProposalAuditRecord
  ): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        await insertPostgresNotepadAiProposalAudit(client, tenant, scope.namespace, record);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async getApplicationPreparation(
    scope: PlatformNotepadAiAuditPersistenceScope,
    applicationId: string
  ): Promise<NotepadAiApplicationPreparationRecord | null> {
    await this.ready();
    return this.getImmutable<NotepadAiApplicationPreparationRecord>(scope, "application-preparation", applicationId);
  }

  async getApplication(
    scope: PlatformNotepadAiAuditPersistenceScope,
    applicationId: string
  ): Promise<NotepadAiApplicationAuditRecord | null> {
    await this.ready();
    return this.getImmutable<NotepadAiApplicationAuditRecord>(scope, "application", applicationId);
  }

  async insertApplicationPreparation(
    scope: PlatformNotepadAiAuditPersistenceScope,
    record: NotepadAiApplicationPreparationRecord
  ): Promise<void> {
    await this.ready();
    await this.insertImmutable(scope, "application-preparation", record.applicationId, record, {
      projectId: record.projectId,
      documentId: record.documentId,
      proposalId: record.proposalId,
      actorId: record.actorId,
      eventType: "notepad-ai.application-prepared",
      payload: {
        proposalId: record.proposalId,
        projectId: record.projectId,
        documentId: record.documentId,
        actorId: record.actorId,
        acceptedOperationIds: record.acceptedOperationIds,
        baseRevision: record.baseRevision
      }
    });
  }

  async insertApplication(
    scope: PlatformNotepadAiAuditPersistenceScope,
    record: NotepadAiApplicationAuditRecord
  ): Promise<void> {
    await this.ready();
    await this.insertImmutable(scope, "application", record.applicationId, record, {
      projectId: record.projectId,
      documentId: record.documentId,
      proposalId: record.proposalId,
      actorId: record.actorId,
      eventType: "notepad-ai.application-recorded",
      payload: {
        proposalId: record.proposalId,
        projectId: record.projectId,
        documentId: record.documentId,
        actorId: record.actorId,
        acceptedOperationIds: record.acceptedOperationIds,
        appliedRevision: record.appliedRevision
      }
    });
  }

  async listProposals(
    scope: PlatformNotepadAiAuditPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiProposalAuditRecord[]> {
    await this.ready();
    return this.listImmutable<NotepadAiProposalAuditRecord>(scope, "proposal", projectId, documentId, limit);
  }

  async listApplicationPreparations(
    scope: PlatformNotepadAiAuditPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiApplicationPreparationRecord[]> {
    await this.ready();
    return this.listImmutable<NotepadAiApplicationPreparationRecord>(
      scope, "application-preparation", projectId, documentId, limit
    );
  }

  async listApplications(
    scope: PlatformNotepadAiAuditPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiApplicationAuditRecord[]> {
    await this.ready();
    return this.listImmutable<NotepadAiApplicationAuditRecord>(scope, "application", projectId, documentId, limit);
  }

  private async getImmutable<T>(
    scope: PlatformNotepadAiAuditPersistenceScope,
    recordType: NotepadAiAuditRecordType,
    recordId: string
  ): Promise<T | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: T }>(
        `select payload from platform_notepad_ai_audit_records
         where organization_id = $1 and space_id = $2 and namespace = $3
           and record_type = $4 and record_id = $5`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, recordType, recordId]
      );
      return result.rows[0]?.payload ?? null;
    });
  }

  private async listImmutable<T>(
    scope: PlatformNotepadAiAuditPersistenceScope,
    recordType: NotepadAiAuditRecordType,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<T[]> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: T }>(
        `select payload from platform_notepad_ai_audit_records
         where organization_id = $1 and space_id = $2 and namespace = $3
           and record_type = $4 and project_id = $5 and document_id = $6
         order by recorded_at desc, record_id desc limit $7`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, recordType, projectId, documentId, limit]
      );
      return result.rows.map((row) => row.payload);
    });
  }

  private async insertImmutable(
    scope: PlatformNotepadAiAuditPersistenceScope,
    recordType: NotepadAiAuditRecordType,
    recordId: string,
    payload: unknown,
    event: {
      projectId: string;
      documentId: string;
      proposalId: string;
      actorId: string;
      eventType: string;
      payload: unknown;
    }
  ): Promise<void> {
    const encodedPayload = serializedPostgresJsonbValue(payload, {
      valueLabel: `Notepad AI ${recordType} audit record`
    }).json;
    const encodedEvent = serializedPostgresJsonbValue(event.payload, {
      valueLabel: `Notepad AI ${recordType} event`
    }).json;
    await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const recordedAt = new Date().toISOString();
        const inserted = await client.query(
          `insert into platform_notepad_ai_audit_records
            (organization_id, space_id, namespace, record_type, record_id, project_id, document_id,
             proposal_id, actor_id, payload, recorded_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::timestamptz)
           on conflict (organization_id, space_id, namespace, record_type, record_id) do nothing`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, recordType, recordId,
            event.projectId, event.documentId, event.proposalId, event.actorId, encodedPayload, recordedAt]
        );
        if (inserted.rowCount !== 1) throw new Error(`Notepad AI audit record already exists: ${recordId}`);
        await client.query(
          `insert into platform_events
            (organization_id, space_id, namespace, area, event_type, record_id, payload, created_at)
           values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, NOTEPAD_AI_AUDIT_AREA, event.eventType, recordId, encodedEvent, recordedAt]
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }
}

export async function insertPostgresNotepadAiProposalAudit(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  record: NotepadAiProposalAuditRecord
): Promise<void> {
  const proposal = record.proposal;
  const encodedRecord = serializedPostgresJsonbValue(record, {
    valueLabel: "Notepad AI proposal audit record"
  }).json;
  const eventPayload = {
    projectId: proposal.projectId,
    documentId: proposal.documentId,
    actorId: record.actorId,
    operationIds: proposal.operations.map((operation) => operation.operationId),
    evidenceIds: proposal.evidence.map((evidence) => evidence.evidenceId)
  };
  const encodedEvent = serializedPostgresJsonbValue(eventPayload, {
    valueLabel: "Notepad AI proposal event"
  }).json;
  const inserted = await client.query(
    `insert into platform_notepad_ai_audit_records
      (organization_id, space_id, namespace, record_type, record_id, project_id, document_id,
       proposal_id, actor_id, payload, recorded_at)
     values ($1, $2, $3, 'proposal', $4, $5, $6, $4, $7, $8::jsonb, $9::timestamptz)
     on conflict (organization_id, space_id, namespace, record_type, record_id) do nothing`,
    [tenant.organizationId, tenant.spaceId, namespace, proposal.proposalId,
      proposal.projectId, proposal.documentId, record.actorId, encodedRecord, record.recordedAt]
  );
  if (inserted.rowCount !== 1) {
    throw new Error(`Notepad AI audit record already exists: ${proposal.proposalId}`);
  }
  await client.query(
    `insert into platform_events
      (organization_id, space_id, namespace, area, event_type, record_id, payload, created_at)
     values ($1, $2, $3, $4, 'notepad-ai.proposal-recorded', $5, $6::jsonb, $7::timestamptz)`,
    [tenant.organizationId, tenant.spaceId, namespace, NOTEPAD_AI_AUDIT_AREA, proposal.proposalId,
      encodedEvent,
      record.recordedAt]
  );
}
