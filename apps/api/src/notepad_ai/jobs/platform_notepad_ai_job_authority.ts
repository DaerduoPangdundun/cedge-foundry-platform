import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {NativeOperationCredentialAuthority,NativeOperationCredentialAdmission} from "../../platform/operations/platform_operation_native_credential.js";
import {resolveNotepadNativeAuthority,type NotepadAiNativeOrigin} from "./platform_notepad_ai_native_authority.js";
import type {PlatformPrincipal} from "#shared/identity";
import type {NotepadAiJobRecord, NotepadAiRequest} from "#shared/notepad-ai";
import {createAipLlmProviderConfig} from "../../aip_control/aip_control.js";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {projectPrincipalRole} from "../../platform/projects/model/platform_project_model.js";
import {notepadAuthorityDigest as hash, notepadDocumentError, resolveNotepadDocumentAuthority, resolveNotepadReferenceAuthority, type NotepadDocumentPin, type NotepadReferencePin} from "../../notepad/documents/platform_notepad_document_authority.js";
import type {PlatformNotepadAiPrincipalResolver} from "./platform_notepad_ai_job_access.js";
export const NOTEPAD_JOB_AUTHORITY_KIND = "notepad-ai.job-admission";
export interface NotepadAiJobAdmission {
  version?:"notepad-ai-admission-v2";origin?:NotepadAiNativeOrigin;nativeCredential?:NativeOperationCredentialAdmission;originalJobId?:string;expectedAttempt?:1;
  actor: string; principal: PlatformPrincipal; requestDigest: string; request: NotepadAiRequest; document: NotepadDocumentPin; references: NotepadReferencePin[];
  model: {modelId: string; revision: string}; requestedAt: string; phase: "admitted" | "dispatching" | "finished";
}
export type NotepadAiJobAuthorityScope = {namespace: string; organizationId: string; spaceId: string};
export async function resolveNotepadAiModelAuthority(options: {appRoot: string; persistence: PlatformPersistenceService; scope: NotepadAiJobAuthorityScope; actor: string; principal?: PlatformPrincipal; resolvePrincipal?: PlatformNotepadAiPrincipalResolver}) {
  const value = await createAipLlmProviderConfig({appRoot: options.appRoot, persistence: options.persistence, storage: {namespace: options.scope.namespace},
    tenant: options.scope, actor: {userId: options.actor},
    modelAccess: options.principal && options.resolvePrincipal ? {actorId: options.actor, ...options.scope, principal: options.principal, resolvePrincipal: options.resolvePrincipal} : undefined});
  if (!value.selectedModel) throw notepadDocumentError("A registered authorized Notepad AI model is required.", 409);
  const policy = value.settings?.registeredModelAccess;
  const {authorizeRequest: _authorize, ...config} = value.config;
  return {modelId: value.selectedModel.id, revision: hash({selectedModel: value.selectedModel, config, policy})};
}
export async function readNotepadAiJobAdmission(persistence: PlatformPersistenceService, scope: NotepadAiJobAuthorityScope, jobId: string) {
  const record = await persistence.executions?.getExecution<NotepadAiJobAdmission>(scope.namespace, `notepad-ai-admission:${jobId}`, scope);
  if (record && record.kindId !== NOTEPAD_JOB_AUTHORITY_KIND) throw notepadDocumentError(); return record;
}
export async function createNotepadAiJobAdmission(persistence: PlatformPersistenceService, scope: NotepadAiJobAuthorityScope, job: NotepadAiJobRecord, admission: NotepadAiJobAdmission) {
  if (admission.actor !== job.requestedBy || admission.principal.id !== admission.actor || admission.principal.source !== "verified_session"
    || admission.requestDigest !== hash(job.request) || admission.requestDigest !== hash(admission.request) || admission.document.documentId !== job.documentId) throw notepadDocumentError();
  const kernel = persistence.executions; if (!kernel?.compareAndSetExecution) throw notepadDocumentError("Notepad admission persistence is unavailable.", 503);
  await kernel.registerKind({...scope, kindId: NOTEPAD_JOB_AUTHORITY_KIND, displayName: "Notepad AI server admission proof", scope: "project", lifecycle: "run",
    allowedStatuses: ["admitted", "dispatching", "finished"], terminalStatuses: ["finished"], defaultMaxAttempts: 1});
  const existing = await readNotepadAiJobAdmission(persistence, scope, job.jobId);
  if (existing) {
    if(existing.body.version!==admission.version||existing.body.version!=="notepad-ai-admission-v2"||hash(existing.body.origin)!==hash(admission.origin))throw notepadDocumentError("Notepad admission authority cannot be replaced.",409);
    if (existing.body.actor !== admission.actor || existing.body.requestDigest !== admission.requestDigest || hash(existing.body.document) !== hash(admission.document)
      || hash(existing.body.references) !== hash(admission.references) || hash(existing.body.model) !== hash(admission.model)) throw notepadDocumentError("Job key already binds another document, model or request.", 409);
    return existing;
  }
  const saved = await kernel.compareAndSetExecution({...scope, executionId: `notepad-ai-admission:${job.jobId}`, kindId: NOTEPAD_JOB_AUTHORITY_KIND,
    projectId: job.projectId, resourceId: job.documentId, status: "admitted", attempt: 1, maxAttempts: 1, queuedAt: job.requestedAt, startedAt: job.requestedAt,
    changedAt: job.requestedAt, changedBy: job.requestedBy, body: admission}, null);
  if (!saved) throw notepadDocumentError("Job admission changed concurrently.", 409); return saved;
}
export async function authorizeManagedNotepadAiJob(options: {persistence: PlatformPersistenceService; scope: NotepadAiJobAuthorityScope; projects: PlatformProjectService;
  appRoot: string; resolvePrincipal?: PlatformNotepadAiPrincipalResolver; requireWrite?: boolean; principalCeiling?: PlatformPrincipal;credentials?:NativeOperationCredentialAuthority;presentedAccess?:PlatformObjectSetAccessRequest;requireOriginal?:boolean;operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined}, job: NotepadAiJobRecord) {
  const stored = await readNotepadAiJobAdmission(options.persistence, options.scope, job.jobId); if (!stored) return undefined;
  const admission = stored.body;
  if (!options.resolvePrincipal || admission.actor !== job.requestedBy || admission.requestDigest !== hash(job.request) || admission.requestDigest !== hash(admission.request)
    || stored.projectId !== job.projectId || stored.resourceId !== job.documentId) throw notepadDocumentError();
  const native=admission.version==="notepad-ai-admission-v2"
    ?await resolveNotepadNativeAuthority(options.credentials,options.scope,job,admission,options.presentedAccess,options.requireWrite,options.operations):undefined;
  if(!native&&(options.requireWrite||options.requireOriginal))throw notepadDocumentError("Legacy Notepad jobs have no original credential proof and cannot execute or control work.",409);
  const current=native?.principal??await options.resolvePrincipal(job.requestedBy,options.scope);if(!current||current.id!==job.requestedBy)throw notepadDocumentError();
  const admittedPrincipal=intersectPlatformPrincipal(current,admission.principal);
  const principal=options.principalCeiling?intersectPlatformPrincipal(admittedPrincipal,options.principalCeiling):admittedPrincipal;
  const access = {...options.scope, actor: job.requestedBy, actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds,
    ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(job.requestedBy) : {})};
  const document = await resolveNotepadDocumentAuthority(options.projects, job.projectId, job.documentId, access);
  if (options.requireWrite) {
    const project = (await options.projects.getProject(job.projectId, access)).project;
    const role = project ? projectPrincipalRole(project, {actor: job.requestedBy, groups: principal.groups ?? []}) : undefined;
    if (!project || project.status !== "active" || !(role === "owner" || role === "member" || principal.permissions?.includes("project.manage"))) throw notepadDocumentError("Current Notepad proposal execution access was revoked.");
  }
  const references = await resolveNotepadReferenceAuthority(options.projects, job.projectId, admission.references.map(item => item.resourceId), access);
  const model = await resolveNotepadAiModelAuthority({...options, actor: job.requestedBy, principal,resolvePrincipal:native?async(actor,tenant)=>{const fresh=await native.consumer.resolvePrincipal(actor,tenant);return fresh??null;}:options.resolvePrincipal});
  if (hash(document.pin) !== hash(admission.document) || hash(references.map(item => item.pin)) !== hash(admission.references) || hash(model) !== hash(admission.model)) throw notepadDocumentError("Pinned document, references or model authority changed.", 409);
  // Model resolution is asynchronous; it cannot leave earlier document/reference grants valid for delivery.
  const finalDocument=await resolveNotepadDocumentAuthority(options.projects,job.projectId,job.documentId,access);
  const finalReferences=await resolveNotepadReferenceAuthority(options.projects,job.projectId,admission.references.map(item=>item.resourceId),access);
  if(hash(finalDocument.pin)!==hash(admission.document)||hash(finalReferences.map(item=>item.pin))!==hash(admission.references))throw notepadDocumentError("Notepad sources changed during model authority IO.",409);
  if(native){const after=await native.consumer.resolvePrincipal(job.requestedBy,options.scope);
    const final=after&&(options.principalCeiling?intersectPlatformPrincipal(after,options.principalCeiling):after);
    if(!final||hash(final)!==hash(principal))throw notepadDocumentError("Notepad original or presented authority changed during source IO.");}
  return {stored, admission, access, document, references, model,modelAccess:native?.consumer};
}
export async function markNotepadAiJobDispatched(persistence: PlatformPersistenceService, scope: NotepadAiJobAuthorityScope, job: NotepadAiJobRecord) {
  const record = await readNotepadAiJobAdmission(persistence, scope, job.jobId); if (!record||record.body.version!=="notepad-ai-admission-v2") throw notepadDocumentError("Original Notepad dispatch authority is unavailable.",409);
  if (record.body.phase !== "admitted" || !persistence.executions?.compareAndSetExecution) throw notepadDocumentError("An earlier model dispatch has an uncertain outcome; automatic replay is disabled.", 409);
  const saved = await persistence.executions.compareAndSetExecution({...scope, executionId: record.executionId, kindId: NOTEPAD_JOB_AUTHORITY_KIND,
    projectId: job.projectId, resourceId: job.documentId, status: "dispatching", attempt: 1, maxAttempts: 1, queuedAt: record.queuedAt, startedAt: record.startedAt ?? record.queuedAt,
    changedAt: new Date().toISOString(), changedBy: job.requestedBy, body: {...record.body, phase: "dispatching" as const}}, record.revision);
  if (!saved) throw notepadDocumentError("Model dispatch authority changed concurrently.", 409);
}
