import {memoryChunkAuthority} from "./memory_runtime_authority.js";
import type {PlatformLongTurnMemoryDocumentInput, PlatformLongTurnMemoryIngestRequest, PlatformLongTurnMemoryAccessScope} from "#shared/memory";
import type {AipModelAccessContext} from "../../aip_control/aip_control.js";
import {notepadContentPlainText} from "#shared/notepad";
import type {PlatformProjectAccessOptions} from "../../platform/projects/platform_project_contract.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {projectPrincipalRole} from "../../platform/projects/model/platform_project_model.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {resolveProjectFileSnapshot} from "../../platform/projects/files/platform_file_snapshot.js";
import {readVerifiedProjectFileContent, decodeProjectFileUtf8Window} from "../../platform/projects/files/platform_file_verified_read.js";
import {createStructuredDocumentTextExtraction} from "../../platform/projects/files/platform_project_file_text_extraction.js";
import {resolveNotepadDocumentAuthority} from "../../notepad/documents/platform_notepad_document_authority.js";
import {cleanLongText} from "../memory_core.js";
import {MemoryError} from "../memory_errors.js";
import {createMemorySourceSealer, memorySourceDigest as hash} from "./memory_source_seal.js";
import {projectFileIngestText} from "./memory_project_file_document.js";
import type {MemoryDocumentSourceProof, MemoryChunkSourceProof, MemorySourceOrigin, MemoryRuntimeAuthorityOptions, MemoryIngestOptions, MemoryIngestSourceContext, MemoryInvocationOptions, GovernedMemoryChunk, MemoryIngestAdmission} from "./memory_runtime_authority.js";

const denied = (message = "Memory source or current consumer authority is unavailable.", status = 403): never => {throw new MemoryError(message, status);};
export async function resolveMemoryConsumer(runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope, consumer: AipModelAccessContext | undefined, write = false) {
  if (!consumer || consumer.actorId !== consumer.principal.id || consumer.organizationId !== scope.organizationId || consumer.spaceId !== scope.spaceId) return denied();
  const current = await consumer.resolvePrincipal(consumer.actorId, {organizationId: scope.organizationId, spaceId: scope.spaceId});
  if (!current || current.id !== consumer.actorId) return denied();
  const principal = intersectPlatformPrincipal(current, consumer.principal), projects = runtime.projects(); if (!projects) return denied("Memory source services are unavailable.", 503);
  const access: PlatformProjectAccessOptions = {organizationId: scope.organizationId, spaceId: scope.spaceId, actor: consumer.actorId, actorGroups: principal.groups ?? [],
    actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [], ...(principal.permissions?.includes("project.manage") ? projectManageAccessElevation(consumer.actorId) : {})};
  const project = (await projects.getProject(scope.projectId, access)).project;
  if (!project || project.status !== "active" || project.metadata?.directoryVisibility === "internal") return denied();
  if (scope.resourceId) {
    if (scope.resourceType === "runtime-agent-session") {
      if (!scope.resourceId.startsWith("agent-session:") || !runtime.authorizeIndexOwner) return denied();
      await runtime.authorizeIndexOwner(scope, consumer, write);
    } else {
    const target = (await projects.getResource!(scope.projectId, scope.resourceId, access)).resource;
    if (target.status !== "active" || scope.resourceType && target.resourceType !== scope.resourceType) return denied();
    if (target.resourceType === "runtime-notepad") await resolveNotepadDocumentAuthority(projects, scope.projectId, target.resourceId, access);
    else if (target.resourceType !== "upload-files") {if (!runtime.authorizeIndexOwner) return denied("This memory index requires its application's current owner policy.", 409); await runtime.authorizeIndexOwner(scope, consumer, write);}
    }
  }
  if (write && !["owner", "member"].includes(projectPrincipalRole(project, {actor: consumer.actorId, groups: principal.groups ?? []}) ?? "") && !principal.permissions?.includes("project.manage")) return denied();
  return {projects, access, principal, actor: consumer.actorId, project};
}

/** Canonical extraction is shared with the existing UI and Agent reader; bytes are verified to EOF before signing provenance. */
export async function prepareMemoryProjectFileDocument(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope,
  selection: {sourceResourceId: string; fileId: string; maxPreviewBytes?: number}, options: MemoryInvocationOptions) {
  const current = await resolveMemoryConsumer(runtime, scope, options.modelAccess, true), maxPreviewBytes = Math.max(256, Math.min(512000, Math.floor(selection.maxPreviewBytes ?? 256000)));
  const snapshot = await resolveProjectFileSnapshot(current.projects, scope.projectId, selection.sourceResourceId, current.access);
  const read = await readVerifiedProjectFileContent(snapshot, selection.fileId, 16 * 1024 * 1024, options.signal);
  const extraction = await createStructuredDocumentTextExtraction(read.bytes, read.file, maxPreviewBytes);
  let text = extraction && extraction.quality !== "unreadable" ? extraction.textPreview.trim() : undefined;
  if (!extraction) {
    try {text = decodeProjectFileUtf8Window(read.bytes.subarray(0, maxPreviewBytes), read.bytes.length <= maxPreviewBytes).content.trim();}
    catch {return denied("Memory source is not readable UTF-8 text or a supported document.", 422);}
  }
  if (!text || text.length < 8) return denied("Memory source requires readable text or an appropriate OCR/transcription owner.", 422);
  const documentId = `project-resource-file:${scope.projectId}:${selection.sourceResourceId}:${selection.fileId}`;
  const documentText = projectFileIngestText(read.file, extraction, text);
  const origin: MemorySourceOrigin = {kind: "project_file", sourceResourceId: selection.sourceResourceId, fileId: selection.fileId, branchName: snapshot.branchName,
    transactionId: snapshot.transactionId, fileSha256: read.file.sha256, sizeBytes: read.file.sizeBytes, documentSha256: hash(cleanLongText(documentText)), maxPreviewBytes, extractorVersion: "memory-source-text-v1"};
  const proof: MemoryDocumentSourceProof = {schemaVersion: "memory-document-origin-v1", namespace, organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId, documentId, origin};
  const resource = (await current.projects.getResource!(scope.projectId, selection.sourceResourceId, current.access)).resource;
  const finalConsumer = await resolveMemoryConsumer(runtime, scope, options.modelAccess, true);
  const fresh = await resolveProjectFileSnapshot(current.projects, scope.projectId, selection.sourceResourceId, finalConsumer.access);
  if (fresh.catalogSha256 !== snapshot.catalogSha256) return denied("Memory source file snapshot changed during extraction.", 409);
  const document: PlatformLongTurnMemoryDocumentInput = {documentId, title: `${resource.name} / ${read.file.fileName}`, text: documentText,
    sourceUri: `project-resource-file:/${encodeURIComponent(selection.sourceResourceId)}/${encodeURIComponent(selection.fileId)}`,
    tags: ["project-file", resource.resourceType, selection.sourceResourceId, read.file.fileName],
    metadata: {projectId: scope.projectId, resourceId: selection.sourceResourceId, resourceType: resource.resourceType, fileId: read.file.fileId, fileName: read.file.fileName,
      sha256: read.file.sha256, sizeBytes: read.file.sizeBytes, ...(read.file.mimeType ? {mimeType: read.file.mimeType} : {}), ...(extraction ? {extraction} : {}),
      memoryDocumentOrigin: createMemorySourceSealer(appRoot).seal(proof)}};
  return {document, origin};
}

export async function prepareMemoryNotepadDocument(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope,
  selection: {sourceResourceId: string}, options: MemoryInvocationOptions) {
  const current = await resolveMemoryConsumer(runtime, scope, options.modelAccess, true);
  const source = await resolveNotepadDocumentAuthority(current.projects, scope.projectId, selection.sourceResourceId, current.access);
  const text = cleanLongText(notepadContentPlainText(source.content)); if (!text) return denied("Notepad source has no readable text.", 422);
  const origin: MemorySourceOrigin = {kind: "notepad", sourceResourceId: selection.sourceResourceId, documentVersion: source.pin.version, sourceSha256: source.pin.sha256, documentSha256: hash(text)};
  const documentId = `notepad:${scope.projectId}:${selection.sourceResourceId}`;
  const proof: MemoryDocumentSourceProof = {schemaVersion: "memory-document-origin-v1", namespace, organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId, documentId, origin};
  await authorizeOrigin(runtime, scope, options.modelAccess!, origin, true);
  const document: PlatformLongTurnMemoryDocumentInput = {documentId, title: source.resource.name, text, sourceUri: `project-notepad:/${encodeURIComponent(selection.sourceResourceId)}`,
    tags: ["notepad-source"], metadata: {memoryDocumentOrigin: createMemorySourceSealer(appRoot).seal(proof)}};
  return {document, origin};
}

async function authorizeOrigin(runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope, consumer: AipModelAccessContext, origin: MemorySourceOrigin, write = false) {
  const current = await resolveMemoryConsumer(runtime, scope, consumer, write);
  if (origin.kind === "authored_text") {
    if (origin.visibility === "owner" && origin.ownerId !== current.actor || write && origin.ownerId !== current.actor) return denied();
    return hash({project: current.project.projectId, origin});
  }
  if (origin.kind === "agent_session_file") {
    if (!runtime.readAgentSessionFile) return denied("Agent session source authority is unavailable.", 409);
    const actual = await runtime.readAgentSessionFile({...scope, agentResourceId: origin.agentResourceId, agentId: origin.agentId, sessionId: origin.sessionId, fileId: origin.fileId}, consumer);
    if (actual.sha256 !== origin.fileSha256 || actual.sizeBytes !== origin.sizeBytes || hash(cleanLongText(actual.text)) !== origin.documentSha256) return denied("Agent session source changed.", 409);
    return hash(origin);
  }
  if (origin.kind === "notepad") {
    const source = await resolveNotepadDocumentAuthority(current.projects, scope.projectId, origin.sourceResourceId, current.access);
    if (source.pin.version !== origin.documentVersion || source.pin.sha256 !== origin.sourceSha256) return denied("Memory Notepad source changed; re-index its current version.", 409);
    return hash(source.pin);
  }
  if (origin.kind !== "project_file" || origin.extractorVersion !== "memory-source-text-v1") return denied();
  const snapshot = await resolveProjectFileSnapshot(current.projects, scope.projectId, origin.sourceResourceId, current.access, {branchName: origin.branchName});
  const file = snapshot.catalog.find(item => item.fileId === origin.fileId);
  if (!file || file.sha256 !== origin.fileSha256 || file.sizeBytes !== origin.sizeBytes) return denied("Memory source file changed; reconcile or re-index the current source.", 409);
  return hash({source: origin.sourceResourceId, file, branchHead: snapshot.branchHead});
}

export async function prepareMemoryIngestSourceContext(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, request: PlatformLongTurnMemoryIngestRequest,
  options: MemoryIngestOptions): Promise<MemoryIngestSourceContext> {
  const scope = {organizationId: request.organizationId!, spaceId: request.spaceId!, projectId: request.projectId!}, consumer = options.modelAccess;
  const current = await resolveMemoryConsumer(runtime, scope, consumer, true), sealer = createMemorySourceSealer(appRoot), origins: MemorySourceOrigin[] = [];
  for (const document of request.documents) {
    const raw = document.metadata?.memoryDocumentOrigin;
    if (raw !== undefined) {
      if (!sealer.verify<MemoryDocumentSourceProof>(raw, "memory-document-origin-v1") || raw.body.namespace !== namespace || raw.body.organizationId !== scope.organizationId
        || raw.body.spaceId !== scope.spaceId || raw.body.projectId !== scope.projectId || raw.body.documentId !== document.documentId || raw.body.origin.documentSha256 !== hash(cleanLongText(document.text))) return denied("Memory document source seal is invalid.");
      await authorizeOrigin(runtime, scope, consumer!, raw.body.origin, true); origins.push(raw.body.origin);
    } else {
      if (/^project-resource-file:|^project-notepad:|^agent-session-file:/u.test(document.sourceUri ?? "")) return denied("An unsealed source URI is not proof. Prepare or reconcile the actual source first.", 409);
      origins.push({kind: "authored_text", ownerId: current.actor, visibility: request.scope === "user" ? "owner" : "project", documentSha256: hash(cleanLongText(document.text))});
    }
  }
  const authorize = async () => {await resolveMemoryConsumer(runtime, scope, consumer, true); for (const origin of origins) await authorizeOrigin(runtime, scope, consumer!, origin, true);};
  await authorize();
  const credential = options.credential;
  if (credential && (credential.reference.actor !== current.actor || credential.reference.organizationId !== scope.organizationId || credential.reference.spaceId !== scope.spaceId || credential.principal.id !== current.actor)) return denied();
  const existingSources = createMemoryReadSourceContext(appRoot, namespace, runtime, scope, options);
  return {origins, modelAccess: consumer!, authorize, authorizeReplacement: async chunk => {await existingSources.authorize(); return existingSources.authorizeChunk(chunk);},
    ...(credential ? {admission: {schemaVersion: "memory-ingest-admission-v1", actor: current.actor, credential: credential.reference, principal: intersectPlatformPrincipal(current.principal, credential.principal), origins}} : {}),
    sealChunk: (input, index) => sealer.seal({schemaVersion: "memory-chunk-origin-v1", namespace, ...scope, ...input, createdBy: current.actor, origin: origins[index]!})};
}

/** No origin URI, caller metadata or vector row is an authority proof. Every read checks the original consumer and current owner policy. */
export function createMemoryReadSourceContext(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope, options: MemoryInvocationOptions) {
  const sealer = createMemorySourceSealer(appRoot), sources = new Map<string, Promise<string>>();
  const authorize = async () => {await resolveMemoryConsumer(runtime, scope, options.modelAccess);};
  const authorizeChunk = async (chunk: GovernedMemoryChunk): Promise<boolean> => {
    const seal = memoryChunkAuthority(chunk)?.seal;
    if (!sealer.verify<MemoryChunkSourceProof>(seal, "memory-chunk-origin-v1")) return false;
    const body = seal.body;
    if (options.sourceResourceId && (!("sourceResourceId" in body.origin) || body.origin.sourceResourceId !== options.sourceResourceId)) return false;
    if (memoryChunkAuthority(chunk)?.scope !== body.entryScope) return false;
    if (body.entryScope === "user" && body.createdBy !== options.modelAccess?.actorId) return false;
    if (body.namespace !== namespace || body.organizationId !== scope.organizationId || body.spaceId !== scope.spaceId || body.projectId !== scope.projectId
      || body.resourceId !== chunk.resourceId || body.resourceType !== chunk.resourceType || body.indexId !== chunk.indexId
      || body.datasetId !== chunk.datasetId || body.documentId !== chunk.documentId || body.chunkId !== chunk.chunkId || body.chunkIndex !== chunk.chunkIndex || body.textSha256 !== hash(chunk.text)) return false;
    try {
      if (chunk.resourceId) await resolveMemoryConsumer(runtime, {...scope, resourceId: chunk.resourceId, resourceType: chunk.resourceType}, options.modelAccess);
      const key = hash(body.origin); let proof = sources.get(key);
      if (!proof) {proof = authorizeOrigin(runtime, scope, options.modelAccess!, body.origin); sources.set(key, proof);} await proof;
      return true;
    } catch (error) {const status = (error as {status?: number})?.status; if ([403,404,409,410].includes(status ?? 0)) return false; throw error;}
  };
  const reauthorize = async () => {await authorize(); sources.clear();};
  return {authorize: reauthorize, authorizeChunk};
}

/** Deleting a private index during owner-controlled session cleanup does not grant access to its source content. */
export function createMemoryDeleteSourceContext(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope,
  options: MemoryInvocationOptions & {collectionName?: string; vectorNamespace?: string}, datasetId: string) {
  if (options.indexMaintenanceDeletion && scope.resourceType !== "runtime-agent-session") return denied();
  if (scope.resourceType !== "runtime-agent-session") return createMemoryReadSourceContext(appRoot, namespace, runtime, scope, options);
  const sealer = createMemorySourceSealer(appRoot);
  const authorize = async () => {
    if (options.indexMaintenanceDeletion) {
      if (!runtime.authorizeIndexMaintenanceDeletion || !scope.indexId || !scope.resourceId?.startsWith("agent-session:")) return denied();
      const current = await runtime.authorizeIndexMaintenanceDeletion(scope, datasetId, options.indexMaintenanceDeletion);
      if (!current.vectorNamespace || options.vectorNamespace !== current.vectorNamespace || options.collectionName && options.collectionName !== current.vectorNamespace) return denied();
      return;
    }
    if (!scope.resourceId?.startsWith("agent-session:") || !runtime.authorizeIndexDeletion || !options.modelAccess) return denied();
    await resolveMemoryConsumer(runtime, {organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId}, options.modelAccess, true);
    await runtime.authorizeIndexDeletion(scope, options.modelAccess);
  };
  const authorizeChunk = async (chunk: GovernedMemoryChunk) => {
    await authorize(); const seal = memoryChunkAuthority(chunk)?.seal;
    if (!sealer.verify<MemoryChunkSourceProof>(seal, "memory-chunk-origin-v1")) return false;
    const proof = seal.body;
    return proof.namespace === namespace && proof.organizationId === scope.organizationId && proof.spaceId === scope.spaceId && proof.projectId === scope.projectId
      && proof.resourceId === scope.resourceId && proof.resourceType === scope.resourceType && proof.indexId === chunk.indexId && (!scope.indexId || scope.indexId === proof.indexId)
      && proof.resourceId === chunk.resourceId && proof.resourceType === chunk.resourceType && proof.datasetId === chunk.datasetId && proof.chunkId === chunk.chunkId
      && proof.documentId === chunk.documentId && proof.chunkIndex === chunk.chunkIndex && proof.textSha256 === hash(chunk.text)
      && proof.entryScope === memoryChunkAuthority(chunk)?.scope && (Boolean(options.indexMaintenanceDeletion) || proof.entryScope !== "user" || proof.createdBy === options.modelAccess!.actorId);
  };
  return {authorize, authorizeChunk};
}

/** The existing native queue retains an opaque canonical credential reference, not a token or an actor-only delegation. */
export async function restoreMemoryIngestSourceContext(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions,
  request: PlatformLongTurnMemoryIngestRequest, admission: MemoryIngestAdmission | undefined): Promise<MemoryIngestSourceContext> {
  if (!admission || admission.schemaVersion !== "memory-ingest-admission-v1" || admission.requestSha256 !== hash(request)
    || admission.actor !== admission.principal.id || !runtime.resolveCredential) return denied("Original Memory ingestion credential proof is unavailable.");
  const reference = structuredClone(admission.credential), ceiling = structuredClone(admission.principal);
  const modelAccess: AipModelAccessContext = {actorId: admission.actor, organizationId: reference.organizationId, spaceId: reference.spaceId, principal: ceiling,
    resolvePrincipal: async (actor, tenant) => {
      if (actor !== admission.actor || tenant.organizationId !== reference.organizationId || tenant.spaceId !== reference.spaceId) return denied();
      const current = await runtime.resolveCredential!(reference);
      if (!current || hash(current.reference) !== hash(reference) || current.principal.id !== actor) return denied();
      return intersectPlatformPrincipal(current.principal, ceiling);
    }};
  const context = await prepareMemoryIngestSourceContext(appRoot, namespace, runtime, request, {modelAccess});
  if (hash(context.origins) !== hash(admission.origins)) return denied("Memory ingestion source proof changed.", 409);
  return context;
}

export function createMemoryJobAuthorizer(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope, options: MemoryInvocationOptions): NonNullable<MemoryInvocationOptions["authorizeJob"]> {
  return async job => {
    await resolveMemoryConsumer(runtime, scope, options.modelAccess);
    if (!job.authority || !job.request || job.authority.actor !== options.modelAccess?.actorId) return false;
    try {
      const source = await restoreMemoryIngestSourceContext(appRoot, namespace, runtime, job.request, job.authority);
      await source.authorize();
      return true;
    } catch (error) {if ([401,403,404,409,410].includes(Number((error as {status?: number})?.status))) return false; throw error;}
  };
}

export async function prepareMemoryAgentSessionFileDocument(appRoot: string, namespace: string, runtime: MemoryRuntimeAuthorityOptions, scope: PlatformLongTurnMemoryAccessScope,
  selection: {agentResourceId: string; agentId: string; sessionId: string; fileId: string}, options: MemoryInvocationOptions) {
  await resolveMemoryConsumer(runtime, scope, options.modelAccess, true);
  if (!runtime.readAgentSessionFile) return denied("Agent session source authority is unavailable.", 409);
  const actual = await runtime.readAgentSessionFile({...scope, ...selection}, options.modelAccess!);
  const text = cleanLongText(actual.text); if (!text || !/^[a-f0-9]{64}$/u.test(actual.sha256)) return denied("Agent session file proof is invalid.");
  const origin: MemorySourceOrigin = {kind: "agent_session_file", ...selection, fileSha256: actual.sha256, sizeBytes: actual.sizeBytes, documentSha256: hash(text)};
  const documentId = `agent-session-file:${selection.agentResourceId}:${selection.sessionId}:${selection.fileId}`;
  const proof: MemoryDocumentSourceProof = {schemaVersion: "memory-document-origin-v1", namespace, organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId, documentId, origin};
  await authorizeOrigin(runtime, scope, options.modelAccess!, origin, true);
  return {document: {documentId, title: selection.fileId, text, sourceUri: `agent-session-file:/${encodeURIComponent(selection.sessionId)}/${encodeURIComponent(selection.fileId)}`,
    metadata: {memoryDocumentOrigin: createMemorySourceSealer(appRoot).seal(proof)}}, origin};
}
