import type { NotepadAiJobRecord, NotepadAiProposalAuditRecord } from "#shared/notepad-ai";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export const NOTEPAD_AI_JOB_AREA = "notepad-ai-jobs";
export const NOTEPAD_AI_JOB_RECORD_TYPE = "notepad-ai-job";

export interface PlatformNotepadAiJobPersistenceScope extends PlatformTenantScope {
  namespace: string;
}

export interface PlatformNotepadAiJobPersistence {
  insertJob(scope: PlatformNotepadAiJobPersistenceScope, job: NotepadAiJobRecord): Promise<void>;
  getJob(scope: PlatformNotepadAiJobPersistenceScope, jobId: string): Promise<NotepadAiJobRecord | null>;
  getDocumentJobByProposalId?(scope: PlatformNotepadAiJobPersistenceScope, projectId: string, documentId: string, proposalId: string): Promise<NotepadAiJobRecord | null>;
  listDocumentJobs(
    scope: PlatformNotepadAiJobPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiJobRecord[]>;
  claimNextJob(
    scope: PlatformNotepadAiJobPersistenceScope,
    options: { workerId: string; leaseMs: number; now?: string }
  ): Promise<NotepadAiJobRecord | null>;
  renewJobLease(
    scope: PlatformNotepadAiJobPersistenceScope,
    options: { jobId: string; workerId: string; leaseToken: string; leaseMs: number; now?: string }
  ): Promise<NotepadAiJobRecord | null>;
  updateJob(
    scope: PlatformNotepadAiJobPersistenceScope,
    job: NotepadAiJobRecord,
    expected: { updatedAt: string; leaseToken?: string }
  ): Promise<boolean>;
  /** Domain recovery only: CAS an actually expired running lease into a terminal unknown-outcome failure. */
  interruptExpiredJob?(
    scope: PlatformNotepadAiJobPersistenceScope,
    failedJob: NotepadAiJobRecord,
    expected: {updatedAt: string; leaseToken: string; expiredAt: string}
  ): Promise<boolean>;
  completeJobWithProposal(
    scope: PlatformNotepadAiJobPersistenceScope,
    job: NotepadAiJobRecord,
    expected: { updatedAt: string; leaseToken: string },
    proposal: NotepadAiProposalAuditRecord,
    beforeCommit?: () => Promise<void>
  ): Promise<boolean>;
  requestCancellation(
    scope: PlatformNotepadAiJobPersistenceScope,
    jobId: string,
    now?: string
  ): Promise<NotepadAiJobRecord | null>;
}
