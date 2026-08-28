import type {
  NotepadAiApplicationAuditRecord,
  NotepadAiApplicationAuditRequest,
  NotepadAiApplicationPreparationRecord,
  NotepadAiApplicationPreparationRequest,
  NotepadAiAuditListResponse,
  NotepadAiProposal,
  NotepadAiProposalAuditRecord,
  NotepadAiProviderAudit,
  NotepadAiRequest
} from "#shared/notepad-ai";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";

export interface PlatformNotepadAiAuditScope {
  organizationId: string;
  spaceId: string;
}

export interface PlatformNotepadAiAuditRepository {
  storeProposal(input: {
    proposal: NotepadAiProposal;
    request: NotepadAiRequest;
    actorId: string;
    provider?: Partial<NotepadAiProviderAudit>;
  }): Promise<NotepadAiProposalAuditRecord>;
  storeApplication(input: {
    request: NotepadAiApplicationAuditRequest;
    actorId: string;
  }): Promise<NotepadAiApplicationAuditRecord>;
  storeApplicationPreparation(input: {
    request: NotepadAiApplicationPreparationRequest;
    actorId: string;
  }): Promise<NotepadAiApplicationPreparationRecord>;
  listDocumentAudit(projectId: string, documentId: string, limit?: number): Promise<NotepadAiAuditListResponse>;
}

export function notepadAiProposalAuditRecord(
  input: {
    proposal: NotepadAiProposal;
    request: NotepadAiRequest;
    actorId: string;
    provider?: Partial<NotepadAiProviderAudit>;
  },
  recordedAt = new Date().toISOString()
): NotepadAiProposalAuditRecord {
  const { proposal, request, actorId, provider } = input;
  return {
    proposal,
    actorId,
    intent: request.intent,
    instruction: request.instruction,
    allowPlatformTools: request.allowPlatformTools,
    referencedResources: request.referencedResources ?? [],
    provider: {
      toolNames: provider?.toolNames ?? [],
      ...(provider?.modelId ? { modelId: provider.modelId } : {}),
      ...(provider?.provider ? { provider: provider.provider } : {}),
      ...(provider?.inputTokens !== undefined ? { inputTokens: provider.inputTokens } : {}),
      ...(provider?.outputTokens !== undefined ? { outputTokens: provider.outputTokens } : {}),
      ...(provider?.estimatedCostUsd !== undefined ? { estimatedCostUsd: provider.estimatedCostUsd } : {})
    },
    recordedAt
  };
}

export function createPlatformNotepadAiAuditRepository(
  persistence: PlatformPersistenceService,
  storage: PlatformStorageOptions,
  scope: PlatformNotepadAiAuditScope
): PlatformNotepadAiAuditRepository {
  const keyScope = {
    namespace: storage.namespace ?? "foundry-platform",
    organizationId: scope.organizationId,
    spaceId: scope.spaceId
  };
  const auditPersistence = persistence.notepadAiAudit;
  if (!auditPersistence) throw new Error("Notepad AI dedicated audit persistence is unavailable");
  return {
    async storeProposal({ proposal, request, actorId, provider }) {
      const payload = notepadAiProposalAuditRecord({ proposal, request, actorId, provider });
      await auditPersistence.insertProposal(keyScope, payload);
      return payload;
    },

    async storeApplicationPreparation({ request, actorId }) {
      const proposalRecord = await auditPersistence.getProposal(keyScope, request.proposalId);
      if (!proposalRecord) throw new Error("Notepad AI proposal audit record was not found");
      validateAcceptanceAgainstProposal(proposalRecord.proposal, request, "preparation");
      const existing = await auditPersistence.getApplicationPreparation(keyScope, request.applicationId);
      if (existing) return matchingPreparation(existing, request, actorId);
      const recordedAt = new Date().toISOString();
      const payload: NotepadAiApplicationPreparationRecord = { ...request, actorId, recordedAt };
      try {
        await auditPersistence.insertApplicationPreparation(keyScope, payload);
      } catch (cause) {
        const raced = await auditPersistence.getApplicationPreparation(keyScope, request.applicationId);
        if (raced) return matchingPreparation(raced, request, actorId);
        throw cause;
      }
      return payload;
    },

    async storeApplication({ request, actorId }) {
      const proposalRecord = await auditPersistence.getProposal(keyScope, request.proposalId);
      if (!proposalRecord) throw new Error("Notepad AI proposal audit record was not found");
      validateAcceptanceAgainstProposal(proposalRecord.proposal, request, "audit");
      const preparation = await auditPersistence.getApplicationPreparation(keyScope, request.applicationId);
      if (!preparation) throw new Error("Notepad AI application preparation was not found");
      if (preparation.actorId !== actorId
        || preparation.proposalId !== request.proposalId
        || preparation.projectId !== request.projectId
        || preparation.documentId !== request.documentId
        || !isTextSubset(request.acceptedOperationIds, preparation.acceptedOperationIds)
        || !sameRevision(preparation.baseRevision, request.baseRevision)) {
        throw new Error("Notepad AI application audit does not match its preparation");
      }
      const existing = await auditPersistence.getApplication(keyScope, request.applicationId);
      if (existing) return matchingApplication(existing, request, actorId);
      const recordedAt = new Date().toISOString();
      const payload: NotepadAiApplicationAuditRecord = { ...request, actorId, recordedAt };
      try {
        await auditPersistence.insertApplication(keyScope, payload);
      } catch (cause) {
        const raced = await auditPersistence.getApplication(keyScope, request.applicationId);
        if (raced) return matchingApplication(raced, request, actorId);
        throw cause;
      }
      return payload;
    },

    async listDocumentAudit(projectId, documentId, requestedLimit = 50) {
      const limit = Number.isFinite(requestedLimit)
        ? Math.max(1, Math.min(200, Math.trunc(requestedLimit)))
        : 50;
      const [proposals, applicationPreparations, applications] = await Promise.all([
        auditPersistence.listProposals(keyScope, projectId, documentId, limit),
        auditPersistence.listApplicationPreparations(keyScope, projectId, documentId, limit),
        auditPersistence.listApplications(keyScope, projectId, documentId, limit)
      ]);
      return {
        ok: true,
        kind: "foundry.notepad.ai.audit-list",
        projectId,
        documentId,
        proposals,
        applicationPreparations,
        applications
      };
    }
  };
}

function validateAcceptanceAgainstProposal(
  proposal: NotepadAiProposal,
  request: Pick<NotepadAiApplicationAuditRequest, "projectId" | "documentId" | "acceptedOperationIds" | "baseRevision">,
  label: "audit" | "preparation"
): void {
  if (proposal.projectId !== request.projectId || proposal.documentId !== request.documentId) {
    throw new Error(`Notepad AI application ${label} escaped its proposal resource scope`);
  }
  const operationIds = new Set(proposal.operations.map((operation) => operation.operationId));
  if (request.acceptedOperationIds.some((operationId) => !operationIds.has(operationId))) {
    throw new Error(`Notepad AI application ${label} contains an operation outside the proposal`);
  }
  if (!sameRevision(proposal.baseRevision, request.baseRevision)) {
    throw new Error(`Notepad AI application ${label} does not match the proposal base revision`);
  }
}

function isTextSubset(candidate: readonly string[], allowed: readonly string[]): boolean {
  return candidate.every((value) => allowed.includes(value));
}

function sameTextSet(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function matchingPreparation(
  existing: NotepadAiApplicationPreparationRecord,
  request: NotepadAiApplicationPreparationRequest,
  actorId: string
): NotepadAiApplicationPreparationRecord {
  if (existing.actorId === actorId
    && existing.proposalId === request.proposalId
    && existing.projectId === request.projectId
    && existing.documentId === request.documentId
    && sameTextSet(existing.acceptedOperationIds, request.acceptedOperationIds)
    && sameRevision(existing.baseRevision, request.baseRevision)
    && existing.preparedAt === request.preparedAt) return existing;
  throw new Error("Notepad AI application preparation id was already used with different content");
}

function matchingApplication(
  existing: NotepadAiApplicationAuditRecord,
  request: NotepadAiApplicationAuditRequest,
  actorId: string
): NotepadAiApplicationAuditRecord {
  if (existing.actorId === actorId
    && existing.proposalId === request.proposalId
    && existing.projectId === request.projectId
    && existing.documentId === request.documentId
    && sameTextSet(existing.acceptedOperationIds, request.acceptedOperationIds)
    && sameRevision(existing.baseRevision, request.baseRevision)
    && sameRevision(existing.appliedRevision, request.appliedRevision)
    && existing.appliedAt === request.appliedAt) return existing;
  throw new Error("Notepad AI application audit id was already used with different content");
}

function sameRevision(
  left: NotepadAiProposal["baseRevision"],
  right: NotepadAiProposal["baseRevision"]
): boolean {
  return left.editorSchemaVersion === right.editorSchemaVersion
    && left.collaborationProtocolVersion === right.collaborationProtocolVersion
    && left.yjsStateVector === right.yjsStateVector;
}
