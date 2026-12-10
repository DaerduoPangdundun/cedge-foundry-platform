import type {AipModelAccessContext} from "../../aip_control/aip_control.js";
import type {PlatformPrincipal} from "#shared/identity";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {ModelAuthorityCredentialReference, ModelAuthorityCredentialSnapshot} from "../../platform/identity/credentials/platform_model_authority_credential.js";
import type {PlatformLongTurnMemoryChunk, PlatformLongTurnMemoryIngestRequest, PlatformLongTurnMemoryAccessScope} from "#shared/memory";
export interface MemoryRuntimeAuthorityOptions {
  projects(): PlatformProjectService | undefined;
  authorizeIndexOwner?(scope: PlatformLongTurnMemoryAccessScope, consumer: AipModelAccessContext, write: boolean): Promise<void>;
  authorizeIndexDeletion?(scope: PlatformLongTurnMemoryAccessScope, consumer: AipModelAccessContext): Promise<void>;
  authorizeIndexMaintenanceDeletion?(scope: PlatformLongTurnMemoryAccessScope, datasetId: string, capability: object): Promise<{vectorNamespace: string}>;
  readAgentSessionFile?(selection: {organizationId: string; spaceId: string; projectId: string; agentResourceId: string; agentId: string; sessionId: string; fileId: string}, consumer: AipModelAccessContext): Promise<{sha256: string; sizeBytes: number; text: string}>;
  resolveCredential?(reference: ModelAuthorityCredentialReference): Promise<ModelAuthorityCredentialSnapshot | null | undefined>;
}
export interface MemoryInvocationOptions {
  modelAccess?: AipModelAccessContext;
  sourceResourceId?: string;
  credential?: ModelAuthorityCredentialSnapshot;
  runtimeAuthority?: MemoryRuntimeAuthorityOptions;
  signal?: AbortSignal;
  authorizeJob?: (job: {authority?: MemoryIngestAdmission; request?: PlatformLongTurnMemoryIngestRequest}) => Promise<boolean>;
  indexMaintenanceDeletion?: object;
}
export type MemorySourceOrigin =
  | {kind: "agent_session_file"; agentResourceId: string; agentId: string; sessionId: string; fileId: string; fileSha256: string; sizeBytes: number; documentSha256: string}
  | {kind: "authored_text"; ownerId: string; visibility: "project" | "owner"; documentSha256: string}
  | {kind: "project_file"; sourceResourceId: string; fileId: string; branchName: string; transactionId: string; fileSha256: string; sizeBytes: number; documentSha256: string; maxPreviewBytes: number; extractorVersion: "memory-source-text-v1"}
  | {kind: "notepad"; sourceResourceId: string; documentVersion: string; sourceSha256: string; documentSha256: string};
export interface MemoryDocumentSourceProof {
  schemaVersion: "memory-document-origin-v1"; namespace: string; organizationId: string; spaceId: string; projectId: string;
  documentId: string; origin: MemorySourceOrigin;
}
export interface MemoryChunkSourceProof {
  schemaVersion: "memory-chunk-origin-v1"; namespace: string; organizationId: string; spaceId: string; projectId: string;
  resourceId?: string; resourceType?: string; indexId?: string; datasetId: string; createdBy: string; documentId: string; chunkId: string; chunkIndex: number; entryScope: string; textSha256: string; origin: MemorySourceOrigin;
}
export interface MemorySourceSeal<T = MemoryChunkSourceProof> {body: T; signature: string}
const chunkAuthority: unique symbol = Symbol("memory.chunk.origin");
export type GovernedMemoryChunk = PlatformLongTurnMemoryChunk & {[chunkAuthority]?: {seal?: MemorySourceSeal; scope: string}};
export const memoryChunkAuthority = (chunk: GovernedMemoryChunk) => chunk[chunkAuthority];
export const bindMemoryChunkAuthority = <T extends PlatformLongTurnMemoryChunk>(chunk: T, authority: {seal?: MemorySourceSeal; scope: string}): T & GovernedMemoryChunk => Object.assign(chunk, {[chunkAuthority]: authority});
export interface MemoryIngestAdmission {
  schemaVersion: "memory-ingest-admission-v1"; actor: string; credential: ModelAuthorityCredentialReference; principal: PlatformPrincipal;
  requestSha256: string; embeddingRevision?: string; origins: MemorySourceOrigin[];
}
export interface MemoryIngestSourceContext {
  modelAccess: AipModelAccessContext;
  origins: MemorySourceOrigin[];
  embeddingRevision?: string;
  admission?: Omit<MemoryIngestAdmission, "requestSha256">;
  authorize(): Promise<void>;
  authorizeReplacement?(chunk: GovernedMemoryChunk): Promise<boolean>;
  sealChunk(input: Omit<MemoryChunkSourceProof, "schemaVersion" | "namespace" | "organizationId" | "spaceId" | "projectId" | "origin" | "createdBy">, documentIndex: number): MemorySourceSeal;
}
export type MemoryIngestOptions = MemoryInvocationOptions & {sourceContext?: MemoryIngestSourceContext};
export interface MemoryRetrievalOptions extends MemoryInvocationOptions {
  authorizeChunk?: (chunk: GovernedMemoryChunk) => Promise<boolean>;
  authorize?: () => Promise<void>;
  retrievalMode?: "keyword" | "hybrid";
  collectionName?: string;
  vectorNamespace?: string;
}
