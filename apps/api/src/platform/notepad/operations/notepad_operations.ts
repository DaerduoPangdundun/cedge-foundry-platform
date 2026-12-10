import {resolveNotepadOperationAuthority} from "./notepad_operation_authority.js";
import {notepadExecuteOperations} from "./notepad_execute_operation.js";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import type {PlatformOperationDefinition, PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot} from "#shared/platform-operations";
import {RUNTIME_NOTEPAD_RESOURCE_TYPE} from "#shared/notepad";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution, type PlatformOperationOwnerContribution,type PlatformOperationRegistry} from "../../operations/platform_operation_registry.js";
import {type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {createPlatformOperationCursor} from "../../operations/platform_operation_cursor.js";
import {notepadAuthorityDigest as hash, resolveNotepadDocumentAuthority, resolveNotepadReferenceAuthority, notepadDocumentError} from "../../../notepad/documents/platform_notepad_document_authority.js";
import {createPlatformNotepadAiDocumentReader} from "../../../notepad_ai/documents/platform_notepad_ai_document_reader.js";
import {managedNotepadAiJobId, publicNotepadAiJob, type NotepadAiJobSubmitInput} from "../../../notepad_ai/jobs/platform_notepad_ai_job_service.js";
import {NOTEPAD_OPERATIONS, notepadMutation, notepadOperationInput, notepadOperationOutput, type NotepadOperationAction} from "./notepad_operation_contract.js";
export {NOTEPAD_OPERATIONS} from "./notepad_operation_contract.js";
export interface NotepadOperationServices extends PlatformOperationAuthorityServices {persistence(): PlatformPersistenceService | undefined; namespace(): string; appRoot(): string; workerAvailable(): boolean;operations?():Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined}
type OperationData = {authorityFingerprint: string; value?: Record<string, unknown>; job?: ReturnType<typeof publicNotepadAiJob>};
export function notepadOperationContributions(services: NotepadOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "notepad", version: "1.0.0"}, cursors = createPlatformOperationCursor();
  const authority=(context:PlatformOperationContext,input:Readonly<Record<string,unknown>>,write=false)=>resolveNotepadOperationAuthority(services,context,input,write);
  const documentDto = (document: Awaited<ReturnType<typeof resolveNotepadDocumentAuthority>>) => ({...document.pin, title: document.resource.name, status: document.resource.status});
  const requirePin = (document: Awaited<ReturnType<typeof resolveNotepadDocumentAuthority>>, input: Readonly<Record<string, unknown>>) => {
    if ((input.version !== undefined || input.sha256 !== undefined) && (input.version !== document.pin.version || input.sha256 !== document.pin.sha256)) throw notepadDocumentError("Document version changed.", 409);
  };
  async function read(action: NotepadOperationAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<OperationData> {
    const current = await authority(context, input);
    if (action === "documents") {
      const key = hash({action, current: current.fingerprint, limit: input.limit ?? 25}), limit = input.limit as number | undefined ?? 25;
      const native = input.cursor ? cursors.decode(key, input.cursor as string) : undefined;
      const page = await services.projects()!.listResources(current.projectId, {...current.projectAccess, limit, ...(native ? {cursor: native} : {})});
      const items = [];
      for (const resource of page.items) {
        if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) continue;
        try {items.push(documentDto(await resolveNotepadDocumentAuthority(services.projects()!, current.projectId, resource.resourceId, current.projectAccess)));}
        catch (error) {if (![403,404,409].includes((error as {status?: number}).status ?? 0)) throw error;}
      }
      return {authorityFingerprint: current.fingerprint, value: {items, page: {limit, nextCursor: page.page?.nextCursor ? cursors.encode(key, page.page.nextCursor) : null}}};
    }
    const document = await resolveNotepadDocumentAuthority(services.projects()!, current.projectId, current.documentId, current.projectAccess); requirePin(document, input);
    let value: Record<string, unknown> | undefined, job: ReturnType<typeof publicNotepadAiJob> | undefined;
    if (action === "inspect") value = documentDto(document);
    else if (action === "content") {
      const content = await createPlatformNotepadAiDocumentReader(document.content).read({nodeIds: input.nodeIds as string[] | undefined ?? []});
      if (content.missingNodeIds.length) throw notepadDocumentError("Selected nodes are unavailable.", 422);
      value = {document: document.pin, outline: content.outline, nodes: content.nodes, nearbyText: content.nearbyText};
    } else if (action === "references") {
      const references = await resolveNotepadReferenceAuthority(services.projects()!, current.projectId, input.referenceResourceIds as string[] | undefined ?? [], current.projectAccess);
      value = {items: references.map(reference => ({...reference.pin, title: reference.resource.name}))};
    } else {
      if (!current.jobService) throw notepadDocumentError("Notepad jobs are unavailable.", 503);
      if (action === "status") job = publicNotepadAiJob(await current.jobService.status(current, String(input.jobId)));
      else if (action === "list") {const page = await current.jobService.list(current, input.limit as number | undefined ?? 25); value = {items: page.items.map(publicNotepadAiJob), coverage: {nativeLimit: 100, complete: page.complete}};}
      else if (action === "result") value = await current.jobService.result(current, String(input.jobId));
      else throw notepadDocumentError("Unsupported Notepad read.", 422);
    }
    const fresh = await authority(context, input), after = await resolveNotepadDocumentAuthority(services.projects()!, current.projectId, current.documentId, fresh.projectAccess);
    if (fresh.fingerprint !== current.fingerprint || hash(document.pin) !== hash(after.pin)) throw notepadDocumentError("Document authority changed during the read.", 409);
    return {authorityFingerprint: current.fingerprint, ...(value ? {value} : {job})};
  }
  async function mutate(action: NotepadOperationAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<OperationData & {job: ReturnType<typeof publicNotepadAiJob>}> {
    const current = await authority(context, input, true); if (!current.jobService) throw notepadDocumentError("Notepad jobs are unavailable.", 503);
    const record = action === "submit" ? await current.jobService.submit(current, {...input, pin: {documentId: current.documentId, version: input.version, sha256: input.sha256}} as unknown as NotepadAiJobSubmitInput)
      : action === "retry" ? await current.jobService.retry(current, String(input.jobId), String(input.idempotencyKey)) : await current.jobService.cancel(current, String(input.jobId));
    return {authorityFingerprint: current.fingerprint, job: publicNotepadAiJob(record)};
  }
  async function sdkGrant(action: NotepadOperationAction, target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    const current = await authority(context, target.kind === "project_resource" ? {documentId: target.resourceId} : {});
    let snapshot: PlatformOperationSdkAuthoritySnapshot;
    if (action === "documents") {if (target.kind !== "project") throw notepadDocumentError(); snapshot = {provider: "platform.notepad.project.v1", revision: current.fingerprint, values: {projectId: current.projectId}};}
    else {
      if (target.kind !== "project_resource" || target.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) throw notepadDocumentError();
      const document = await resolveNotepadDocumentAuthority(services.projects()!, current.projectId, target.resourceId, current.projectAccess);
      snapshot = {provider: "platform.notepad.document.v1", revision: hash(document.pin), values: {...document.pin}};
    }
    if (requested && hash(requested) !== hash(snapshot)) throw notepadDocumentError("SDK document version changed.", 409); return snapshot;
  }
  return {owner, operations: (Object.keys(NOTEPAD_OPERATIONS) as NotepadOperationAction[]).map((action): PlatformOperationContribution => {
    const mutation = notepadMutation(action), admission = action === "submit" || action === "retry", apiName = `platform.notepad.${NOTEPAD_OPERATIONS[action]}.v1`;
    const sdk: PlatformOperationDefinition["sdk"] = action === "documents" ? {target: "project", authority: {provider: "platform.notepad.project.v1"}, requestPins: {}}
      : ["inspect", "content"].includes(action) ? {target: "project_resource", resourceStates: ["active", "draft"], authority: {provider: "platform.notepad.document.v1"}, requestPins: {documentId: "documentId", version: "version", sha256: "sha256"}} : undefined;
    return {definition: {operationId: apiName.replace(/\.v1$/, ""), apiName, version: "1.0.0", owner, title: titles[action], description: descriptions[action],
      scope: "project", projectAccess: mutation ? "write" : "read", resultAccess: "custom", effect: admission ? "execute" : action === "cancel" ? "cancel" : "read", execution: admission ? "job" : "sync",
      ...(mutation ? {job: {provider: "platform.notepad-ai.v1", action: action === "retry" ? "retry" : action === "cancel" ? "cancel" : "submit"}} : {}),
      allowedPrincipalSources: mutation||action==="result" ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"], requiredPermissions: [], surfaces: mutation||action==="result" ? ["http", "mcp"] : ["http", "mcp", "agent", "workflow", "application"],
      ...(sdk ? {sdk} : {}), inputSchema: notepadOperationInput(action), outputSchema: notepadOperationOutput(action)},
      isReady: () => Boolean(services.projects() && services.auth()?.resolveObjectSecurityPrincipal && (!admission || services.operations?.() && services.workerAvailable() && services.persistence()?.notepadAiJobs)),
      authorize: async (input, context) => {await authority(context, input, mutation);},
      ...(sdk ? {authorizeTarget: async (target, context) => {await sdkGrant(action, target, undefined, context);}, resolveSdkGrant: (target, requested, context) => sdkGrant(action, target, requested, context)} : {}),
      ...(admission ? {admit: (input, context) => safe(() => mutate(action, input, context))} : {execute: (input, context) => safe(() => mutation ? mutate(action, input, context) : read(action, input, context))}),
      authorizeResult: (input, output, context) => safe(async () => {
        const saved = output as OperationData;
        if (mutation) {
          const current = await authority(context, input, true); if (!current.jobService || !saved.job || current.fingerprint !== saved.authorityFingerprint) throw notepadDocumentError();
          const job = action === "cancel" ? await current.jobService.personal(current, saved.job.jobId) : (await current.jobService.managed(current, saved.job.jobId)).job;
          if (action !== "cancel" && job.jobId !== managedNotepadAiJobId(current, String(input.idempotencyKey), action === "retry" ? String(input.jobId) : undefined)) throw notepadDocumentError();
          if (action === "submit" && (job.request.instruction !== input.instruction || job.request.intent !== input.intent)) throw notepadDocumentError();
          if (action === "cancel" && job.jobId !== input.jobId) throw notepadDocumentError();
        } else {
          const current = await read(action, input, context);
          const comparable = (value: OperationData) => {const cloned = structuredClone(value), page = cloned.value?.page as {nextCursor?: unknown} | undefined;
            if (typeof page?.nextCursor === "string") page.nextCursor = cursors.decode(hash({action, current: value.authorityFingerprint, limit: input.limit ?? 25}), page.nextCursor); return cloned;};
          if (hash(comparable(current)) !== hash(comparable(saved))) throw notepadDocumentError("Notepad content, job or current source authority changed; refresh this result.", 409);
        }
      })};
  }).concat(notepadExecuteOperations(services,owner))};
}
async function safe<T>(work: () => Promise<T>) {try {const result = await work(); return result === undefined ? result : JSON.parse(JSON.stringify(result)) as T;} catch (error) {if (error instanceof PlatformOperationError) throw error;
  const status = (error as {status?: number})?.status; throw new PlatformOperationError("notepad_unavailable", "Notepad document, job or current source authority is unavailable.", status && status >= 400 && status <= 599 ? status : 409);}}
const titles: Record<NotepadOperationAction,string> = {documents: "List saved Notepad documents", inspect: "Inspect a saved document version", content: "Read authorized document nodes", references: "Inspect authorized reference sources",
  submit: "Generate a Notepad writing proposal", list: "List personal Notepad AI jobs", status: "Read a personal Notepad AI job", cancel: "Stop a personal Notepad AI job", retry: "Retry a proven pre-dispatch failure", result: "Read a completed writing proposal"};
const descriptions: Record<NotepadOperationAction,string> = Object.fromEntries(Object.entries(titles).map(([key,title]) => [key, `${title} using current document and reference permissions, a server-owned version/SHA and registered model authority. AI output remains a reviewable proposal.`])) as Record<NotepadOperationAction,string>;
