import type {
  NotepadAiApplicationAuditRecord,
  NotepadAiApplicationPreparationRecord,
  NotepadAiProposalAuditRecord
} from "#shared/notepad-ai";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export const NOTEPAD_AI_AUDIT_AREA = "notepad-ai";
export const NOTEPAD_AI_PROPOSAL_RECORD_TYPE = "notepad-ai-proposal";
export const NOTEPAD_AI_APPLICATION_PREPARATION_RECORD_TYPE = "notepad-ai-application-preparation";
export const NOTEPAD_AI_APPLICATION_RECORD_TYPE = "notepad-ai-application";

export interface PlatformNotepadAiAuditPersistenceScope extends PlatformTenantScope {
  namespace: string;
}

export interface PlatformNotepadAiAuditPersistence {
  getProposal(
    scope: PlatformNotepadAiAuditPersistenceScope,
    proposalId: string
  ): Promise<NotepadAiProposalAuditRecord | null>;
  insertProposal(
    scope: PlatformNotepadAiAuditPersistenceScope,
    record: NotepadAiProposalAuditRecord
  ): Promise<void>;
  getApplicationPreparation(
    scope: PlatformNotepadAiAuditPersistenceScope,
    applicationId: string
  ): Promise<NotepadAiApplicationPreparationRecord | null>;
  getApplication(
    scope: PlatformNotepadAiAuditPersistenceScope,
    applicationId: string
  ): Promise<NotepadAiApplicationAuditRecord | null>;
  insertApplicationPreparation(
    scope: PlatformNotepadAiAuditPersistenceScope,
    record: NotepadAiApplicationPreparationRecord
  ): Promise<void>;
  insertApplication(
    scope: PlatformNotepadAiAuditPersistenceScope,
    record: NotepadAiApplicationAuditRecord
  ): Promise<void>;
  listProposals(
    scope: PlatformNotepadAiAuditPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiProposalAuditRecord[]>;
  listApplicationPreparations(
    scope: PlatformNotepadAiAuditPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiApplicationPreparationRecord[]>;
  listApplications(
    scope: PlatformNotepadAiAuditPersistenceScope,
    projectId: string,
    documentId: string,
    limit: number
  ): Promise<NotepadAiApplicationAuditRecord[]>;
}
