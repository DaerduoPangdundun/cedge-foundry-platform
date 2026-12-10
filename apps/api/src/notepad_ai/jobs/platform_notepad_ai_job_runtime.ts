import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {notepadDocumentError} from "../../notepad/documents/platform_notepad_document_authority.js";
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
  type PlatformNotepadAiPrincipalResolver
} from "./platform_notepad_ai_job_access.js";
import {
  createAipPlatformNotepadAiInfrastructure,
  createPlatformNotepadAiOrchestrationAdapter
} from "../platform_notepad_ai_orchestration.js";
import { createPlatformNotepadAiReferenceRetrieval, type PlatformNotepadAiReferenceRetrievalPort } from "../references/platform_notepad_ai_reference_retrieval.js";
import { createPlatformNotepadAiService } from "../platform_notepad_ai_service.js";
import {authorizeManagedNotepadAiJob, markNotepadAiJobDispatched} from "./platform_notepad_ai_job_authority.js";
import {createPlatformNotepadAiDocumentReader} from "../documents/platform_notepad_ai_document_reader.js";

export function createPlatformNotepadAiRuntimeJobWorker(options: {
  appRoot: string;
  persistence: PlatformPersistenceService;
  storage: PlatformStorageOptions;
  projects: PlatformProjectService;
  vectorStore?: PlatformVectorStoreService;
  tenant: Required<PlatformTenantScope>;
  resolveObjectSecurityPrincipal?: PlatformNotepadAiPrincipalResolver;
  operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined;
  resolveModelAuthorityCredential?:NonNullable<PlatformAuthService["resolveModelAuthorityCredential"]>;
}) {
  const providerAudits = new Map<string, Partial<NotepadAiProviderAudit>>();
  let resolveObjectSecurityPrincipal = options.resolveObjectSecurityPrincipal;
  let resolveModelAuthorityCredential=options.resolveModelAuthorityCredential;
  const credentials=createNativeOperationCredentialAuthority({appRoot:options.appRoot,namespace:options.storage.namespace??"foundry-platform",
    auth:()=>resolveModelAuthorityCredential?{resolveModelAuthorityCredential:reference=>resolveModelAuthorityCredential!(reference)}:undefined});
  const proofScope = {namespace: options.storage.namespace ?? "foundry-platform", ...options.tenant};
  const managedAuthority=async(job:import("#shared/notepad-ai").NotepadAiJobRecord)=>{
    const proof=await authorizeManagedNotepadAiJob({persistence:options.persistence,scope:proofScope,projects:options.projects,appRoot:options.appRoot,
      resolvePrincipal:resolveObjectSecurityPrincipal,requireWrite:true,credentials,operations:options.operations},job);
    if(!proof?.modelAccess)throw notepadDocumentError("Legacy or missing Notepad original credential proof cannot dispatch a model.",409);
    return {...proof,modelAccess:proof.modelAccess};
  };
  const accessFor = async (job: import("#shared/notepad-ai").NotepadAiJobRecord): Promise<PlatformProjectAccessOptions> =>
    (await managedAuthority(job)).access;
  const worker = createPlatformNotepadAiJobWorker({
    persistence: options.persistence.notepadAiJobs!,
    beforeGenerate:async job=>{await managedAuthority(job);await markNotepadAiJobDispatched(options.persistence,proofScope,job);await managedAuthority(job);},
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
      const managed = await managedAuthority(job);
      const referenceRetrieval: PlatformNotepadAiReferenceRetrievalPort | undefined = managed && job.request.allowPlatformTools ? {
        retrieve: async () => {
          // Managed jobs bind exact resources; never fall back to a project-wide vector search.
          const fresh = await managedAuthority(job); if (!fresh) throw new Error("Notepad reference authority is unavailable");
          return {indexedChunks: 0, reusedChunks: 0, evidence: fresh.references.map(reference => ({evidenceId: `reference-${reference.pin.sha256}`,
            sourceType: "platformResource" as const, title: reference.resource.name,
            sourceRef: `project://${job.projectId}/resources/${reference.resource.resourceId}#${reference.pin.sha256}`, excerpt: reference.text.slice(0, 4000)}))};
        }
      } : job.request.allowPlatformTools && options.vectorStore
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
        modelAccess:managed.modelAccess,
        tenant: options.tenant,
        persistence: options.persistence,
        storage: options.storage,
        referenceRetrieval,
        ...(managed ? {authorize: async () => {await managedAuthority(job);}} : {}),
        ...(managed ? {documentReader: createPlatformNotepadAiDocumentReader(managed.document.content)} : {}),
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
          proposalRecord,
          async()=>{
            const authority=await managedAuthority(job);
            const current=await options.persistence.notepadAiJobs!.getJob(proofScope,job.jobId);
            await authority.modelAccess.resolvePrincipal(job.requestedBy,options.tenant);
            if(!current||current.status!=="running"||current.leaseToken!==expected.leaseToken||current.updatedAt!==expected.updatedAt
              ||current.cancellationRequestedAt||!current.leaseUntil||Date.parse(current.leaseUntil)<=Date.now()
              ||current.requestedBy!==job.requestedBy||current.projectId!==job.projectId||current.documentId!==job.documentId)
              throw notepadDocumentError("Notepad completion lost its live original job lease.",409);
          }
        );
      } finally {
        providerAudits.delete(job.jobId);
      }
    }
  });
  return {
    ...worker,
    attachModelAuthorityCredentialResolver:(resolver:NonNullable<PlatformAuthService["resolveModelAuthorityCredential"]>)=>{resolveModelAuthorityCredential=resolver;},
    attachObjectSecurityPrincipalResolver: (resolver: PlatformNotepadAiPrincipalResolver) => {
      resolveObjectSecurityPrincipal = resolver;
    }
  };
}
