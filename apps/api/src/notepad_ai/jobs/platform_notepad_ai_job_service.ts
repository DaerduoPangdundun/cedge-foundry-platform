import {managedNotepadAiJobId,publicNotepadAiJob} from "./platform_notepad_ai_job_identity.js";
export {managedNotepadAiJobId,publicNotepadAiJob} from "./platform_notepad_ai_job_identity.js";
import {createNotepadAiTaskPorts} from "./platform_notepad_ai_task_ports.js";
import {rebuildNotepadNativeSelectors,notepadNativeSelectorIdentity,type NotepadNativeRequestOptions} from "./platform_notepad_ai_native_request.js";
import {notepadDocumentSnapshotRevision} from "../../notepad/documents/platform_notepad_document_context.js";
import {NOTEPAD_AI_JOB_KIND, NOTEPAD_AI_PROTOCOL_VERSION, NOTEPAD_AI_REQUEST_KIND, isNotepadAiJobRecord, isNotepadAiProposal, type NotepadAiIntent, type NotepadAiJobRecord, type NotepadAiRequest} from "#shared/notepad-ai";
import {copyPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {NativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {notepadAiCredentialBinding,resolveNotepadNativeAuthority,type NotepadAiNativeOrigin} from "./platform_notepad_ai_native_authority.js";
import type {NotepadAiJobAdmission} from "./platform_notepad_ai_job_authority.js";
import type {PlatformPrincipal} from "#shared/identity";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformProjectAccessOptions, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {createPlatformNotepadAiDocumentReader} from "../documents/platform_notepad_ai_document_reader.js";
import {notepadAuthorityDigest as hash, notepadDocumentError, resolveNotepadDocumentAuthority, resolveNotepadReferenceAuthority, type NotepadDocumentPin} from "../../notepad/documents/platform_notepad_document_authority.js";
import {authorizeManagedNotepadAiJob, createNotepadAiJobAdmission, readNotepadAiJobAdmission, resolveNotepadAiModelAuthority, type NotepadAiJobAuthorityScope} from "./platform_notepad_ai_job_authority.js";
import type {PlatformNotepadAiPrincipalResolver} from "./platform_notepad_ai_job_access.js";
import {transitionNotepadAiJob} from "./platform_notepad_ai_job_model.js";
import {readPersonalNotepadAiJob} from "./platform_notepad_ai_job_read_access.js";
export interface NotepadAiJobServiceAuthority {scope: NotepadAiJobAuthorityScope; actor: string; principal: PlatformPrincipal; projectId: string; documentId: string; projectAccess: PlatformProjectAccessOptions;access?:PlatformObjectSetAccessRequest;origin?:NotepadAiNativeOrigin}
export interface NotepadAiJobSubmitInput {pin: NotepadDocumentPin; instruction: string; intent: NotepadAiIntent; idempotencyKey: string; nodeIds?: string[]; referenceResourceIds?: string[]; locale?: string; modelId?: string}
export function createManagedNotepadAiJobService(options: {persistence: PlatformPersistenceService; projects: PlatformProjectService; appRoot: string;
  resolvePrincipal: PlatformNotepadAiPrincipalResolver;credentials?:NativeOperationCredentialAuthority;operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined; workerAvailable: () => boolean}) {
  const jobs = options.persistence.notepadAiJobs;
  const personal = (authority: NotepadAiJobServiceAuthority, jobId: string) => readPersonalNotepadAiJob(options, authority, jobId);
  const status = async (authority: NotepadAiJobServiceAuthority, jobId: string) => {
    let job = await personal(authority, jobId);
    const admission = await readNotepadAiJobAdmission(options.persistence, authority.scope, jobId);
    if (job.status === "running" && job.leaseUntil && job.leaseUntil <= new Date().toISOString() && admission?.body.phase === "dispatching") {
      // Recovery mutates the native row: reject a different original credential before the CAS, not only before delivery.
      const recovery=await authorizeManagedNotepadAiJob({...options,scope:authority.scope,principalCeiling:authority.principal,presentedAccess:authority.access,requireOriginal:true},job);
      if(!recovery)throw notepadDocumentError("Original Notepad recovery proof is unavailable.",409);
      const failed = transitionNotepadAiJob(job, "failed", new Date().toISOString(), {error: "native_unknown_dispatch_outcome"});
      if (!jobs!.interruptExpiredJob || !job.leaseToken) throw notepadDocumentError("Native expired-lease recovery is unavailable.", 503);
      if (!await jobs!.interruptExpiredJob(authority.scope, failed, {updatedAt: job.updatedAt, leaseToken: job.leaseToken, expiredAt: failed.updatedAt})) throw notepadDocumentError("Job lease changed during recovery.", 409);
      job = failed;
    }
    return job;
  };
  const managed = async (authority: NotepadAiJobServiceAuthority, jobId: string) => {
    const job = await status(authority, jobId);
    const proof = await authorizeManagedNotepadAiJob({...options, scope: authority.scope, principalCeiling: authority.principal,presentedAccess:authority.access}, job); if (!proof) throw notepadDocumentError("Legacy job has no server admission proof.", 409);
    return {job, proof};
  };
  async function submit(authority: NotepadAiJobServiceAuthority, input: NotepadAiJobSubmitInput, retryOf?: NotepadAiJobRecord,nativeOptions?:NotepadNativeRequestOptions) {
    if (!authority.access||!authority.origin||!options.credentials)throw notepadDocumentError("Verified original Notepad admission capability is required.");
    if (authority.principal.source !== "verified_session" || authority.principal.id !== authority.actor) throw notepadDocumentError("A verified user session is required for a Notepad AI task.");
    if (authority.origin.kind==="operation"&&!options.operations?.())throw notepadDocumentError("Notepad original operation verifier is unavailable.",503);
    if (!jobs || !options.persistence.withAdvisoryLock || !options.workerAvailable()) throw notepadDocumentError("Native Notepad AI worker is unavailable.", 503);
    const document = await resolveNotepadDocumentAuthority(options.projects, authority.projectId, authority.documentId, authority.projectAccess);
    if (hash(input.pin) !== hash(document.pin)) throw notepadDocumentError("Document changed; inspect its current version before submitting.", 409);
    const references = await resolveNotepadReferenceAuthority(options.projects, authority.projectId, input.referenceResourceIds ?? [], authority.projectAccess);
    const model = await resolveNotepadAiModelAuthority({...options, scope: authority.scope, actor: authority.actor, principal: authority.principal});
    if (input.modelId && input.modelId !== model.modelId) throw notepadDocumentError("Only the currently registered Notepad writing model is available.", 409);
    const allowedOperations:NotepadAiRequest["allowedOperations"]=nativeOptions?[...new Set(nativeOptions.allowedOperations.filter(operation=>["insertBlocks","replaceText"].includes(operation)))]:["insertBlocks","replaceText"];
    if(!allowedOperations.length)throw notepadDocumentError("No supported Notepad writing operation was permitted.",422);
    const maxProposalOperations=nativeOptions?.maxProposalOperations??8,allowPlatformTools=references.length>0&&(nativeOptions?.allowPlatformTools??true);
    const jobId = managedNotepadAiJobId(authority, input.idempotencyKey, retryOf?.jobId), identity = jobId.slice("notepad-ai-".length);
    const oldAdmission = await readNotepadAiJobAdmission(options.persistence, authority.scope, jobId);
    if(oldAdmission&&oldAdmission.body.version!=="notepad-ai-admission-v2")throw notepadDocumentError("Legacy job keys cannot receive a new original credential proof.",409);
    const sameRequest = (request: NotepadAiRequest) => (!nativeOptions||hash(request.revision)===hash(nativeOptions.revision)&&hash(request.allowedOperations)===hash(allowedOperations)
      &&hash(notepadNativeSelectorIdentity(request))===hash(notepadNativeSelectorIdentity(nativeOptions))&&request.maxProposalOperations===maxProposalOperations&&request.allowPlatformTools===allowPlatformTools&&hash({yjsField:request.selection.yjsField,sectionId:request.selection.sectionId,from:request.selection.from,to:request.selection.to})===hash(nativeOptions.selection))&&request.intent === input.intent && request.instruction === input.instruction && request.locale === (input.locale ?? "zh-CN")
      && hash(request.selection.nodeIds) === hash(input.nodeIds ?? []) && hash((request.referencedResources ?? []).map(item => item.resourceId).sort()) === hash([...(input.referenceResourceIds ?? [])].sort());
    if (oldAdmission && !sameRequest(oldAdmission.body.request)) throw notepadDocumentError("Job key binds another request.", 409);
    const context = await createPlatformNotepadAiDocumentReader(document.content).read({nodeIds: input.nodeIds ?? []});
    if (context.missingNodeIds.length) throw notepadDocumentError("Selected document nodes are unavailable.", 422);
    const request: NotepadAiRequest = oldAdmission?.body.request ?? rebuildNotepadNativeSelectors((retryOf ? {...retryOf.request, requestId: jobId} : {
      kind: NOTEPAD_AI_REQUEST_KIND, protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION, requestId: nativeOptions?.requestId??jobId, projectId: authority.projectId, documentId: authority.documentId,
      runMode: "job", intent: input.intent, instruction: input.instruction, locale: input.locale ?? "zh-CN",
      revision:nativeOptions?.revision??notepadDocumentSnapshotRevision(document.content, document.pin.version),
      selection: {...(nativeOptions?.selection??{yjsField:"default",sectionId:"root",from:0,to:0}), nodeIds: input.nodeIds ?? [], selectedText: context.nodes.map(node => node.text).join("\n").slice(0, 20000), truncated: context.nodes.map(node => node.text).join("\n").length > 20000},
      nearbyText: [context.nearbyText, ...references.map(reference => `[Authorized reference ${reference.resource.resourceId}: ${reference.resource.name}]\n${reference.text.slice(0, 10000)}`)].join("\n").slice(0, 40000),
      outline: context.outline, targetNodes: context.nodes, referencedResources: references.map(reference => ({projectId: authority.projectId, resourceId: reference.resource.resourceId,
        resourceType: reference.resource.resourceType, title: reference.resource.name})), allowedOperations,allowPlatformTools,maxProposalOperations
    }),nativeOptions);
    return options.persistence.withAdvisoryLock(`${authority.scope.namespace}:${authority.scope.organizationId}:${authority.scope.spaceId}:notepad-admission:${identity}`, async () => {
      const previous = await jobs.getJob(authority.scope, jobId);
      if (previous) {
        await managed(authority, jobId);
        if (!sameRequest(previous.request)) throw notepadDocumentError("Job key binds another request.", 409);
        return previous;
      }
      const now = new Date().toISOString();
      const job: NotepadAiJobRecord = {kind: NOTEPAD_AI_JOB_KIND, protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION, jobId, projectId: authority.projectId, documentId: authority.documentId,
        status: "queued", attempt: 0, maxAttempts: 1, request, requestedBy: authority.actor, requestedAt: now, updatedAt: now};
      const proof:NotepadAiJobAdmission={version:"notepad-ai-admission-v2",origin:structuredClone(authority.origin!),originalJobId:job.jobId,expectedAttempt:1,
        actor:authority.actor,principal:structuredClone(authority.principal),requestDigest:hash(request),request,document:document.pin,references:references.map(item=>item.pin),model,requestedAt:now,phase:"admitted"};
      if(oldAdmission){await resolveNotepadNativeAuthority(options.credentials,authority.scope,job,oldAdmission.body,authority.access,true,options.operations);}
      else{proof.nativeCredential=await options.credentials!.capture(authority.access!,notepadAiCredentialBinding(authority.scope,job,proof));proof.principal=structuredClone(proof.nativeCredential.ceiling);}
      const admitted=await createNotepadAiJobAdmission(options.persistence,authority.scope,job,oldAdmission?.body??proof);
      const existing = await jobs.getJob(authority.scope, jobId);
      if (existing) {await managed(authority, jobId); return existing;}
      const queued = {...job, requestedAt: admitted.body.requestedAt, updatedAt: admitted.body.requestedAt};
      await authorizeManagedNotepadAiJob({...options, scope: authority.scope, requireWrite: true,presentedAccess:authority.access}, queued);
      await jobs.insertJob(authority.scope, queued); return queued;
    }, {timeoutMs: 10000});
  }
  async function result(authority: NotepadAiJobServiceAuthority, jobId: string) {
      const {job, proof} = await managed(authority, jobId);
      if(!authority.access)throw notepadDocumentError();
      if(proof.admission.version==="notepad-ai-admission-v2")await resolveNotepadNativeAuthority(options.credentials,authority.scope,job,proof.admission,authority.access,false,options.operations);
      if (job.status !== "succeeded" || !job.proposalId) throw notepadDocumentError("Job has no completed proposal.", 409);
      const record = await options.persistence.notepadAiAudit?.getProposal(authority.scope, job.proposalId);
      if (!record || record.actorId !== authority.actor || !isNotepadAiProposal(record.proposal) || record.proposal.requestId !== job.request.requestId
        || record.proposal.projectId !== job.projectId || record.proposal.documentId !== job.documentId || hash(record.proposal.baseRevision) !== hash(job.request.revision)) throw notepadDocumentError();
      for (const evidence of record.proposal.evidence) {
        const allowed = [job.documentId, ...proof.admission.references.map(item => item.resourceId)];
        if (evidence.sourceType === "toolResult" || !allowed.some(id => evidence.sourceRef === id || evidence.sourceRef.startsWith(`project://${job.projectId}/resources/${id}#`))) throw notepadDocumentError("Proposal contains an unproven reference source.", 409);
      }
      await managed(authority, jobId);
      return {proposalId: record.proposal.proposalId, summary: record.proposal.summary, operations: record.proposal.operations, evidence: record.proposal.evidence,
        requiresReview: true, document: proof.admission.document};
  }
  return {submit, managed, personal, status,
    list: async (authority: NotepadAiJobServiceAuthority, limit: number) => {
      const records = await jobs?.listDocumentJobs(authority.scope, authority.projectId, authority.documentId, 100) ?? [], visible = [];
      for (const job of records) if (job.requestedBy === authority.actor && await readNotepadAiJobAdmission(options.persistence, authority.scope, job.jobId)) {
        try {visible.push(await status(authority, job.jobId));} catch (error) {if (![403,404,409].includes((error as {status?: number}).status ?? 0)) throw error;}
      }
      return {items: visible.slice(0, limit), complete: records.length < 100 && visible.length <= limit};
    },
    cancel: async (authority: NotepadAiJobServiceAuthority, jobId: string) => {if (authority.principal.source !== "verified_session") throw notepadDocumentError();
      const existing=await personal(authority,jobId),stored=await readNotepadAiJobAdmission(options.persistence,authority.scope,jobId);
      if(!stored||!authority.access)throw notepadDocumentError("Original Notepad control proof is unavailable.",409);
      await resolveNotepadNativeAuthority(options.credentials,authority.scope,existing,stored.body,authority.access,true,options.operations,"control");
      const job = await jobs?.requestCancellation(authority.scope, jobId); if (!job) throw notepadDocumentError();
      await resolveNotepadNativeAuthority(options.credentials,authority.scope,job,stored.body,authority.access,true,options.operations,"control");
      await personal(authority,jobId);return job;},
    retry: async (authority: NotepadAiJobServiceAuthority, jobId: string, key: string) => {
      const {job, proof} = await managed(authority, jobId);
      if(!authority.access)throw notepadDocumentError();
      const original=await resolveNotepadNativeAuthority(options.credentials,authority.scope,job,proof.admission,authority.access,true,options.operations);
      if (job.status !== "failed" || proof.admission.phase !== "admitted") throw notepadDocumentError("Only a proven failure before model dispatch can be retried.", 409);
      const retryAccess={...authority.access,principal:original.principal};copyPlatformModelAccessContext(authority.access,retryAccess);
      const retryAuthority={...authority,principal:original.principal,access:retryAccess,projectAccess:{actor:authority.actor,organizationId:authority.scope.organizationId,spaceId:authority.scope.spaceId,
        actorGroups:original.principal.groups??[],actorPermissions:original.principal.permissions??[],actorMarkingIds:original.principal.markingIds??[],
        ...(original.principal.permissions?.includes("project.manage")?projectManageAccessElevation(authority.actor):{})}};
      return submit(retryAuthority, {pin: proof.admission.document, intent: job.request.intent, instruction: job.request.instruction, idempotencyKey: key,
        nodeIds: job.request.selection.nodeIds, referenceResourceIds: proof.admission.references.map(item => item.resourceId), locale: job.request.locale}, job);
    },
    result, ...createNotepadAiTaskPorts(options, {managed, submit, result})};
}
