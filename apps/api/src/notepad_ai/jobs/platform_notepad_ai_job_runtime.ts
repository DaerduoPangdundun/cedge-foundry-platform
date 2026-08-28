import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import type { NotepadAiProviderAudit } from "#shared/notepad-ai";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformVectorStoreService } from "../../platform/vector-store/platform_vector_store.js";
import {
  notepadAiProposalAuditRecord
} from "../audit/platform_notepad_ai_audit_repository.js";
import { createPlatformNotepadAiJobWorker } from "./platform_notepad_ai_job_worker.js";
import {
  currentNotepadAiJobProjectAccess,
  type PlatformNotepadAiPrincipalResolver
} from "./platform_notepad_ai_job_access.js";
import {
  createAipPlatformNotepadAiInfrastructure,
  createPlatformNotepadAiOrchestrationAdapter
} from "../platform_notepad_ai_orchestration.js";
import { createPlatformNotepadAiReferenceRetrieval } from "../references/platform_notepad_ai_reference_retrieval.js";
import { createPlatformNotepadAiService } from "../platform_notepad_ai_service.js";

export function createPlatformNotepadAiRuntimeJobWorker(options: {
  appRoot: string;
  persistence: PlatformPersistenceService;
  storage: PlatformStorageOptions;
  projects: PlatformProjectService;
  vectorStore?: PlatformVectorStoreService;
  tenant: Required<PlatformTenantScope>;
  resolveObjectSecurityPrincipal?: PlatformNotepadAiPrincipalResolver;
}) {
  const providerAudits = new Map<string, Partial<NotepadAiProviderAudit>>();
  let resolveObjectSecurityPrincipal = options.resolveObjectSecurityPrincipal;
  const accessFor = (job: Parameters<typeof currentNotepadAiJobProjectAccess>[0]): Promise<PlatformProjectAccessOptions> =>
    currentNotepadAiJobProjectAccess(job, options.tenant, resolveObjectSecurityPrincipal);
  const worker = createPlatformNotepadAiJobWorker({
    persistence: options.persistence.notepadAiJobs!,
    reauthorize: async (job) => {
      if (!options.projects.authorizeResource || !options.projects.getResource) {
        throw new Error("Notepad AI job project authorization is unavailable");
      }
      const access = await accessFor(job);
      await options.projects.authorizeResource(job.projectId, job.documentId, "read", access);
      const { resource } = await options.projects.getResource(job.projectId, job.documentId, access);
      if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
        throw new Error("Notepad AI job target is no longer a Notepad document");
      }
    },
    generateProposal: async (job, hooks) => {
      const access = await accessFor(job);
      const referenceRetrieval = job.request.allowPlatformTools && options.vectorStore
        ? createPlatformNotepadAiReferenceRetrieval({
            appRoot: options.appRoot,
            access,
            organizationId: options.tenant.organizationId,
            spaceId: options.tenant.spaceId,
            projects: options.projects,
            vectorStore: options.vectorStore,
            persistence: options.persistence,
            storage: options.storage
          })
        : undefined;
      if (job.request.allowPlatformTools && !referenceRetrieval) {
        throw new Error("Notepad AI durable job reference retrieval is unavailable");
      }
      const infrastructure = createAipPlatformNotepadAiInfrastructure({
        appRoot: options.appRoot,
        actor: { userId: job.requestedBy },
        tenant: options.tenant,
        persistence: options.persistence,
        storage: options.storage,
        referenceRetrieval,
        onAudit: (audit) => { providerAudits.set(job.jobId, audit); }
      });
      return createPlatformNotepadAiService(
        createPlatformNotepadAiOrchestrationAdapter(infrastructure)
      ).generateProposal(job.request, hooks);
    },
    completeWithProposal: async (job, proposal, succeeded, expected) => {
      try {
        const proposalRecord = notepadAiProposalAuditRecord({
          proposal,
          request: job.request,
          actorId: job.requestedBy,
          ...(providerAudits.get(job.jobId) ? { provider: providerAudits.get(job.jobId) } : {})
        });
        return await options.persistence.notepadAiJobs!.completeJobWithProposal(
          {
            namespace: options.storage.namespace ?? "foundry-platform",
            ...options.tenant
          },
          succeeded,
          expected,
          proposalRecord
        );
      } finally {
        providerAudits.delete(job.jobId);
      }
    }
  });
  return {
    ...worker,
    attachObjectSecurityPrincipalResolver: (resolver: PlatformNotepadAiPrincipalResolver) => {
      resolveObjectSecurityPrincipal = resolver;
    }
  };
}
