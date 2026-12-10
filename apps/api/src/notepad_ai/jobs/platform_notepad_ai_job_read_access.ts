import {isNotepadAiJobRecord} from "#shared/notepad-ai";
import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {NativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import type {PlatformPrincipal} from "#shared/identity";
import type {NotepadAiAuditListResponse} from "#shared/notepad-ai";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {notepadAuthorityDigest as hash, notepadDocumentError, resolveNotepadDocumentAuthority} from "../../notepad/documents/platform_notepad_document_authority.js";
import {authorizeManagedNotepadAiJob, readNotepadAiJobAdmission, type NotepadAiJobAuthorityScope} from "./platform_notepad_ai_job_authority.js";
import type {PlatformNotepadAiPrincipalResolver} from "./platform_notepad_ai_job_access.js";

export interface NotepadAiPersonalJobReadAuthority {scope: NotepadAiJobAuthorityScope; actor: string; projectId: string; documentId: string;
  projectAccess: PlatformProjectAccessOptions; principal?: PlatformPrincipal;access?:PlatformObjectSetAccessRequest}
/** One native read boundary for old HTTP payloads and managed operations. Legacy compatibility never creates a new admission proof. */
export async function readPersonalNotepadAiJob(options: {persistence: PlatformPersistenceService; projects: PlatformProjectService; appRoot?: string;
  resolvePrincipal?: PlatformNotepadAiPrincipalResolver;credentials?:NativeOperationCredentialAuthority;operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined}, authority: NotepadAiPersonalJobReadAuthority, jobId: string,
  policy: {allowLegacy?: boolean; content?: boolean} = {}) {
  const job = await options.persistence.notepadAiJobs?.getJob(authority.scope, jobId);
  if (!job || !isNotepadAiJobRecord(job) || job.requestedBy !== authority.actor || job.projectId !== authority.projectId || job.documentId !== authority.documentId)
    throw notepadDocumentError("Personal Notepad AI job is unavailable.", 404);
  await resolveNotepadDocumentAuthority(options.projects, authority.projectId, authority.documentId, authority.projectAccess);
  const stored = await readNotepadAiJobAdmission(options.persistence, authority.scope, jobId);
  if (!stored) {if (!policy.allowLegacy) throw notepadDocumentError("Legacy job has no server admission proof.", 409);}
  else {
    if (stored.body.actor !== authority.actor || stored.body.requestDigest !== hash(job.request) || stored.projectId !== job.projectId || stored.resourceId !== job.documentId)
      throw notepadDocumentError();
    if (policy.content) {
      if (!options.appRoot || !options.resolvePrincipal || !authority.principal) throw notepadDocumentError("Managed Notepad job read authority is unavailable.", 503);
      await authorizeManagedNotepadAiJob({...options, appRoot: options.appRoot, scope: authority.scope, principalCeiling: authority.principal,presentedAccess:authority.access}, job);
    }
  }
  // An asynchronous proof lookup cannot leave a now-revoked document grant usable for delivery.
  await resolveNotepadDocumentAuthority(options.projects, authority.projectId, authority.documentId, authority.projectAccess);
  return job;
}

/** Shared quick/session review history remains collaborative; native durable-job inputs and proposals remain requester-private. */
export async function filterPrivateNotepadAiJobAudit(options: Parameters<typeof readPersonalNotepadAiJob>[0], authority: NotepadAiPersonalJobReadAuthority,
  audit: NotepadAiAuditListResponse): Promise<NotepadAiAuditListResponse> {
  const jobs = options.persistence.notepadAiJobs;
  if (!jobs?.getDocumentJobByProposalId) throw notepadDocumentError("Native Notepad job ownership lookup is unavailable.", 503);
  const decisions = new Map<string, Promise<boolean>>();
  const allowed = (proposalId: string) => {
    const cached = decisions.get(proposalId); if (cached) return cached;
    const decision = (async () => {
      const job = await jobs.getDocumentJobByProposalId!(authority.scope, authority.projectId, authority.documentId, proposalId);
      if (!job) return true;
      if (job.requestedBy !== authority.actor) return false;
      try {
        const current = await readPersonalNotepadAiJob(options, authority, job.jobId, {allowLegacy: true, content: true});
        return current.proposalId === proposalId;
      } catch (error) {if ([403,404,409].includes((error as {status?: number}).status ?? 0)) return false; throw error;}
    })();
    decisions.set(proposalId, decision); return decision;
  };
  const proposals = [], applicationPreparations = [], applications = [];
  for (const proposal of audit.proposals) if (await allowed(proposal.proposal.proposalId)) proposals.push(proposal);
  for (const preparation of audit.applicationPreparations) if (await allowed(preparation.proposalId)) applicationPreparations.push(preparation);
  for (const application of audit.applications) if (await allowed(application.proposalId)) applications.push(application);
  return {...audit, proposals, applicationPreparations, applications};
}
