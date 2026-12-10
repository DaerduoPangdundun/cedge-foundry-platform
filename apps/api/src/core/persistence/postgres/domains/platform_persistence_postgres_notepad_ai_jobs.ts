import { randomUUID } from "node:crypto";
import pg from "pg";
import type { NotepadAiJobRecord, NotepadAiProposalAuditRecord } from "#shared/notepad-ai";
import { claimNotepadAiJob, assertNotepadAiExpiredInterruption } from "../../../../notepad_ai/jobs/platform_notepad_ai_job_model.js";
import {
  NOTEPAD_AI_JOB_AREA,
  type PlatformNotepadAiJobPersistence,
  type PlatformNotepadAiJobPersistenceScope
} from "../../../../notepad_ai/jobs/platform_notepad_ai_job_persistence.js";
import { writeBatchTransactionGuardStatements } from "../platform_persistence_postgres_model.js";
import { serializedPostgresJsonbValue } from "../platform_persistence_postgres_jsonb_batches.js";
import { withPostgresTenantClient } from "../platform_persistence_postgres_tenant.js";
import { insertPostgresNotepadAiProposalAudit } from "./platform_persistence_postgres_notepad_ai_audit.js";

export class PostgresPlatformNotepadAiJobPersistence implements PlatformNotepadAiJobPersistence {
  constructor(private readonly pool: pg.Pool, private readonly ready: () => Promise<void>) {}

  async insertJob(scope: PlatformNotepadAiJobPersistenceScope, job: NotepadAiJobRecord): Promise<void> {
    await this.ready();
    await withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const inserted = await client.query(
          `insert into platform_notepad_ai_jobs
            (organization_id, space_id, namespace, job_id, project_id, document_id, status, attempt,
             worker_id, lease_token, lease_until, cancellation_requested_at, requested_at, started_at,
             finished_at, updated_at, max_attempts, next_attempt_at, payload)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz,
                   $13::timestamptz, $14::timestamptz, $15::timestamptz, $16::timestamptz,
                   $17, $18::timestamptz, $19::jsonb)
           on conflict (organization_id, space_id, namespace, job_id) do nothing`,
          jobParams(tenant, scope.namespace, job)
        );
        if (inserted.rowCount !== 1) throw new Error(`Notepad AI job already exists: ${job.jobId}`);
        await appendJobEvent(client, tenant, scope.namespace, job.jobId, "notepad-ai.job-queued", job);
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async getJob(scope: PlatformNotepadAiJobPersistenceScope, jobId: string): Promise<NotepadAiJobRecord | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiJobRecord }>(
        `select payload from platform_notepad_ai_jobs
         where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, jobId]
      );
      return result.rows[0]?.payload ?? null;
    });
  }

  async getDocumentJobByProposalId(scope: PlatformNotepadAiJobPersistenceScope, projectId: string, documentId: string, proposalId: string): Promise<NotepadAiJobRecord | null> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const response = await client.query<{payload: NotepadAiJobRecord}>(
        `select payload from platform_notepad_ai_jobs where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and document_id = $5 and payload->>'proposalId' = $6 limit 2`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, projectId, documentId, proposalId]);
      if (response.rows.length > 1) throw new Error("Notepad AI proposal has conflicting job ownership");
      return response.rows[0]?.payload ?? null;
    });
  }

  async listDocumentJobs(
    scope: PlatformNotepadAiJobPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiJobRecord[]> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiJobRecord }>(
        `select payload from platform_notepad_ai_jobs
         where organization_id = $1 and space_id = $2 and namespace = $3
           and project_id = $4 and document_id = $5
         order by updated_at desc, job_id desc limit $6`,
        [tenant.organizationId, tenant.spaceId, scope.namespace, projectId, documentId, limit]
      );
      return result.rows.map((row) => row.payload);
    });
  }

  async claimNextJob(
    scope: PlatformNotepadAiJobPersistenceScope,
    options: { workerId: string; leaseMs: number; now?: string }
  ): Promise<NotepadAiJobRecord | null> {
    await this.ready();
    const now = options.now ?? new Date().toISOString();
    const leaseUntil = new Date(Date.parse(now) + Math.max(5_000, Math.min(options.leaseMs, 600_000))).toISOString();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const selected = await client.query<{ payload: NotepadAiJobRecord }>(
          `select payload
           from platform_notepad_ai_jobs
           where organization_id = $1 and space_id = $2 and namespace = $3
             and status in ('queued', 'running') and cancellation_requested_at is null
             and attempt < max_attempts
             and (next_attempt_at is null or next_attempt_at <= $4::timestamptz)
             and (status = 'queued' or lease_until <= $4::timestamptz)
           order by requested_at asc, job_id asc
           for update skip locked
           limit 1`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, now]
        );
        const current = selected.rows[0]?.payload;
        if (!current) {
          await client.query("commit");
          return null;
        }
        const claimed = claimNotepadAiJob(current, options.workerId, `notepad-ai-lease-${randomUUID()}`, now, leaseUntil);
        await client.query(
          `update platform_notepad_ai_jobs set status = $5, attempt = $6, worker_id = $7,
             lease_token = $8, lease_until = $9::timestamptz, cancellation_requested_at = $10::timestamptz,
             started_at = $11::timestamptz, finished_at = $12::timestamptz,
             updated_at = $13::timestamptz, max_attempts = $14, next_attempt_at = $15::timestamptz,
             payload = $16::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
          mutableJobParams(tenant, scope.namespace, claimed)
        );
        await appendJobEvent(client, tenant, scope.namespace, claimed.jobId, "notepad-ai.job-claimed", claimed);
        await client.query("commit");
        return claimed;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async renewJobLease(
    scope: PlatformNotepadAiJobPersistenceScope,
    options: { jobId: string; workerId: string; leaseToken: string; leaseMs: number; now?: string }
  ): Promise<NotepadAiJobRecord | null> {
    await this.ready();
    const now = options.now ?? new Date().toISOString();
    const leaseUntil = new Date(Date.parse(now) + Math.max(5_000, Math.min(options.leaseMs, 600_000))).toISOString();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      const result = await client.query<{ payload: NotepadAiJobRecord }>(
        `update platform_notepad_ai_jobs
         set lease_until = $7::timestamptz,
             payload = jsonb_set(payload, '{leaseUntil}', to_jsonb($7::text), true)
         where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
           and status = 'running' and cancellation_requested_at is null
           and worker_id = $5 and lease_token = $6
           and lease_until > $8::timestamptz
         returning payload`,
        [
          tenant.organizationId,
          tenant.spaceId,
          scope.namespace,
          options.jobId,
          options.workerId,
          options.leaseToken,
          leaseUntil,
          now
        ]
      );
      return result.rows[0]?.payload ?? null;
    });
  }

  async interruptExpiredJob(scope: PlatformNotepadAiJobPersistenceScope, job: NotepadAiJobRecord,
    expected: {updatedAt: string; leaseToken: string; expiredAt: string}): Promise<boolean> {
    assertNotepadAiExpiredInterruption(job, expected);
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const result = await client.query(
          `update platform_notepad_ai_jobs set status = $5, attempt = $6, worker_id = $7,
             lease_token = $8, lease_until = $9::timestamptz, cancellation_requested_at = $10::timestamptz,
             started_at = $11::timestamptz, finished_at = $12::timestamptz,
             updated_at = $13::timestamptz, max_attempts = $14, next_attempt_at = $15::timestamptz, payload = $16::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
             and status = 'running' and updated_at = $17::timestamptz and lease_token = $18
             and lease_until <= $19::timestamptz and project_id = $20 and document_id = $21
             and payload->>'requestedBy' = $22 and payload->'request' = $23::jsonb`,
          [...mutableJobParams(tenant, scope.namespace, job), expected.updatedAt, expected.leaseToken, expected.expiredAt,
            job.projectId, job.documentId, job.requestedBy, serializedPostgresJsonbValue(job.request, {valueLabel: "Notepad expired job request"}).json]);
        if (result.rowCount === 1) await appendJobEvent(client, tenant, scope.namespace, job.jobId, "notepad-ai.job-interrupted", job);
        await client.query("commit"); return result.rowCount === 1;
      } catch (error) {await client.query("rollback"); throw error;}
    });
  }

  async updateJob(
    scope: PlatformNotepadAiJobPersistenceScope,
    job: NotepadAiJobRecord,
    expected: { updatedAt: string; leaseToken?: string }
  ): Promise<boolean> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const result = await client.query(
          `update platform_notepad_ai_jobs set status = $5, attempt = $6, worker_id = $7,
             lease_token = $8, lease_until = $9::timestamptz, cancellation_requested_at = $10::timestamptz,
             started_at = $11::timestamptz, finished_at = $12::timestamptz,
             updated_at = $13::timestamptz, max_attempts = $14, next_attempt_at = $15::timestamptz,
             payload = $16::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
             and updated_at = $17::timestamptz
             and ($18::text is null or (lease_token = $18 and lease_until > $13::timestamptz))`,
          [...mutableJobParams(tenant, scope.namespace, job), expected.updatedAt, expected.leaseToken ?? null]
        );
        if (result.rowCount === 1) {
          await appendJobEvent(client, tenant, scope.namespace, job.jobId, `notepad-ai.job-${job.status}`, job);
        }
        await client.query("commit");
        return result.rowCount === 1;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async completeJobWithProposal(
    scope: PlatformNotepadAiJobPersistenceScope,
    job: NotepadAiJobRecord,
    expected: { updatedAt: string; leaseToken: string },
    proposal: NotepadAiProposalAuditRecord,
    beforeCommit?: () => Promise<void>
  ): Promise<boolean> {
    await this.ready();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        await beforeCommit?.();
        const result = await client.query(
          `update platform_notepad_ai_jobs set status = $5, attempt = $6, worker_id = $7,
             lease_token = $8, lease_until = $9::timestamptz, cancellation_requested_at = $10::timestamptz,
             started_at = $11::timestamptz, finished_at = $12::timestamptz,
             updated_at = $13::timestamptz, max_attempts = $14, next_attempt_at = $15::timestamptz,
             payload = $16::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
              and status = 'running' and cancellation_requested_at is null
             and updated_at = $17::timestamptz and lease_token = $18
             and lease_until > $13::timestamptz`,
          [...mutableJobParams(tenant, scope.namespace, job), expected.updatedAt, expected.leaseToken]
        );
        if (result.rowCount !== 1) {
          await client.query("commit");
          return false;
        }
        await insertPostgresNotepadAiProposalAudit(client, tenant, scope.namespace, proposal);
        await appendJobEvent(client, tenant, scope.namespace, job.jobId, "notepad-ai.job-succeeded", job);
        await beforeCommit?.();
        await client.query("commit");
        return true;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }

  async requestCancellation(
    scope: PlatformNotepadAiJobPersistenceScope,
    jobId: string,
    requestedNow?: string
  ): Promise<NotepadAiJobRecord | null> {
    await this.ready();
    const now = requestedNow ?? new Date().toISOString();
    return withPostgresTenantClient(this.pool, scope, async (client, tenant) => {
      await client.query("begin");
      try {
        for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);
        const selected = await client.query<{ payload: NotepadAiJobRecord }>(
          `select payload from platform_notepad_ai_jobs
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4
           for update`,
          [tenant.organizationId, tenant.spaceId, scope.namespace, jobId]
        );
        const current = selected.rows[0]?.payload;
        if (!current) {
          await client.query("commit");
          return null;
        }
        if (["succeeded", "failed", "canceled"].includes(current.status)) {
          await client.query("commit");
          return current;
        }
        let canceled: NotepadAiJobRecord;
        if (current.status === "queued") {
          const { nextAttemptAt: _nextAttemptAt, ...queued } = current;
          canceled = { ...queued, status: "canceled", cancellationRequestedAt: now, finishedAt: now, updatedAt: now };
        } else {
          canceled = { ...current, cancellationRequestedAt: current.cancellationRequestedAt ?? now, updatedAt: now };
        }
        await client.query(
          `update platform_notepad_ai_jobs set status = $5, attempt = $6, worker_id = $7,
             lease_token = $8, lease_until = $9::timestamptz, cancellation_requested_at = $10::timestamptz,
             started_at = $11::timestamptz, finished_at = $12::timestamptz,
             updated_at = $13::timestamptz, max_attempts = $14, next_attempt_at = $15::timestamptz,
             payload = $16::jsonb
           where organization_id = $1 and space_id = $2 and namespace = $3 and job_id = $4`,
          mutableJobParams(tenant, scope.namespace, canceled)
        );
        await appendJobEvent(client, tenant, scope.namespace, jobId, "notepad-ai.job-cancellation-requested", canceled);
        await client.query("commit");
        return canceled;
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    });
  }
}

function jobParams(
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  job: NotepadAiJobRecord
): unknown[] {
  return [tenant.organizationId, tenant.spaceId, namespace, job.jobId, job.projectId, job.documentId,
    job.status, job.attempt, job.workerId ?? null, job.leaseToken ?? null, job.leaseUntil ?? null,
    job.cancellationRequestedAt ?? null, job.requestedAt, job.startedAt ?? null, job.finishedAt ?? null,
    job.updatedAt, job.maxAttempts ?? 1, job.nextAttemptAt ?? null,
    serializedPostgresJsonbValue(job, { valueLabel: "Notepad AI job" }).json];
}

function mutableJobParams(
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  job: NotepadAiJobRecord
): unknown[] {
  return [tenant.organizationId, tenant.spaceId, namespace, job.jobId, job.status, job.attempt,
    job.workerId ?? null, job.leaseToken ?? null, job.leaseUntil ?? null, job.cancellationRequestedAt ?? null,
    job.startedAt ?? null, job.finishedAt ?? null, job.updatedAt, job.maxAttempts ?? 1, job.nextAttemptAt ?? null,
    serializedPostgresJsonbValue(job, { valueLabel: "Notepad AI job" }).json];
}

async function appendJobEvent(
  client: pg.PoolClient,
  tenant: { organizationId: string; spaceId: string },
  namespace: string,
  jobId: string,
  eventType: string,
  job: NotepadAiJobRecord
): Promise<void> {
  await client.query(
    `insert into platform_events (organization_id, space_id, namespace, area, event_type, record_id, payload, created_at)
     values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)`,
    [tenant.organizationId, tenant.spaceId, namespace, NOTEPAD_AI_JOB_AREA, eventType, jobId,
      serializedPostgresJsonbValue(
        { status: job.status, attempt: job.attempt, workerId: job.workerId, proposalId: job.proposalId },
        { valueLabel: "Notepad AI job event" }
      ).json,
      job.updatedAt]
  );
}
