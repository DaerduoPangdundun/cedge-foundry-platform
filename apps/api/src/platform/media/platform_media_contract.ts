import type {AipMediaArtifact, AipSpeechSynthesisRequest} from "#shared/aip-control";
import type {PlatformOperationIdentity,PlatformOperationJobRef} from "#shared/platform-operations";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformStorageOptions} from "../../core/persistence/platform_storage.js";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {PlatformExecutionKernelPersistence, PlatformExecutionRecord} from "../executions/platform_execution_kernel.js";
import type {PlatformAuthService} from "../identity/platform_auth.js";
import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {PlatformModelResourceRegistryService} from "../model-resources/platform_model_resource_registry.js";
import type {NativeOperationCredentialAdmission, NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import type {PlatformOperationContext,PlatformOperationRegistry} from "../operations/platform_operation_registry.js";
import type {ResolvedPlatformTenantScope} from "../tenancy/platform_tenant_scope.js";

export const MEDIA_JOB_KIND = "platform.media.speech.v1";
export const MEDIA_JOB_PROVIDER = "platform.media.v1";
export const MEDIA_EXECUTE_OPERATION="platform.media.speech.execute.v1";
export const MEDIA_SUBMIT_OPERATION = "platform.media.speech.submit.v1";
export const MEDIA_CHUNK_MAX_BYTES = 192 * 1024;
export type MediaJobStatus = "queued" | "running" | "cancel_requested" | "canceled" | "completed" | "failed" | "interrupted";
export interface MediaSpeechInput extends AipSpeechSynthesisRequest {modelId: string; modelRevision: string; input: string; idempotencyKey: string}
/** Native payload only: never export the credential admission, text or blob reference as a public result. */
export interface MediaJobBody {
  version: 1|2;
  attempt?:1;
  submissionOperation?:Omit<PlatformOperationIdentity,"generation">;
  providerStopConfirmed?:boolean;
  actor: string;
  request: Omit<MediaSpeechInput,"idempotencyKey">;
  requestSha256: string;
  admission: NativeOperationCredentialAdmission;
  operation: Omit<PlatformOperationIdentity,"generation">;
  surface: "http"|"mcp";
  lease?: {id: string; expiresAt: number};
  artifact?: AipMediaArtifact;
  error?: "authority_unavailable" | "provider_failure" | "unknown_outcome";
}
export type MediaJobRecord = PlatformExecutionRecord<MediaJobBody>;
export interface PublicMediaJob {
  job: PlatformOperationJobRef;
  revision: number;
  modelId: string;
  modelRevision: string;
  artifactId?: string;
}
export interface PublicMediaArtifact {
  artifactId: string; kind: "audio"; contentType: string; sizeBytes: number; sha256: string; modelId: string; modelRevision: string;
}
export interface PublicSpeechModel {modelId: string; modelRevision: string; displayName: string; kind: "speech"; formats: string[]}
export interface PlatformMediaServiceOptions {
  appRoot: string; namespace: string; storage?: PlatformStorageOptions; persistence: PlatformPersistenceService;
  kernel: PlatformExecutionKernelPersistence; blobStore?: PlatformBlobStore;
  auth(): PlatformAuthService | undefined;
  projects(): PlatformProjectService | undefined;
  modelResources?(): Pick<PlatformModelResourceRegistryService,"registry"> | undefined;
  credentials?: NativeOperationCredentialAuthority;
  operations?(): Pick<PlatformOperationRegistry,"assertContract"|"assertTaskContract"> | undefined;
  now?(): number;
  leaseMs?: number;
  /** Trusted host scheduling boundary; never extended from a submitted request. */
  supportedTenants?: readonly ResolvedPlatformTenantScope[];
  dispatchMode?: "background" | "manual";
  maxJobsPerTick?: number;
}
export interface MediaModelInput {modelId: string; modelRevision?: string}
export interface MediaJobInput {jobId: string; modelId: string; modelRevision: string}
export interface MediaCancelInput extends MediaJobInput {expectedRevision: number}
export interface MediaChunkInput extends MediaJobInput {offset: number; limit?: number}
export interface MediaTaskRequestPin {modelId:string;modelRevision:string;requestSha256:string}
export interface MediaTaskBuild extends PublicMediaJob {providerStopConfirmed:boolean;failure?:{code:NonNullable<MediaJobBody["error"]>}}
export interface MediaTaskBinding {build:MediaTaskBuild;authorityExpiresAt:string;request:MediaTaskRequestPin}
export interface MediaTaskRecoveredAdmission {admission:{phase:"admitted";job:PlatformOperationJobRef;build:PublicMediaJob};authorityContext:PlatformOperationContext;authorityExpiresAt:string}
export interface MediaTaskResultWindow {job:PlatformOperationJobRef;artifact:PublicMediaArtifact;offset:number;returnedBytes:number;totalBytes:number;contentBase64:string;eof:boolean;nextOffset:number|null}
export interface PlatformMediaService {
  taskBinding(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:MediaSpeechInput|MediaTaskRequestPin):Promise<MediaTaskBinding>;
  recoverTaskAdmission(context:PlatformOperationContext,input:MediaSpeechInput):Promise<MediaTaskRecoveredAdmission|null>;
  taskResultWindow(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:MediaTaskRequestPin,window?:{offset?:number;limit?:number}):Promise<MediaTaskResultWindow>;
  authorize(context: PlatformOperationContext, write?: boolean): Promise<void>;
  models(context: PlatformOperationContext): Promise<{items: PublicSpeechModel[]; catalogSha256: string}>;
  model(input: MediaModelInput, context: PlatformOperationContext): Promise<PublicSpeechModel>;
  submit(input: MediaSpeechInput, context: PlatformOperationContext): Promise<PublicMediaJob>;
  status(input: MediaJobInput, context: PlatformOperationContext): Promise<PublicMediaJob>;
  cancel(input: MediaCancelInput, context: PlatformOperationContext): Promise<PublicMediaJob>;
  artifact(input: MediaJobInput, context: PlatformOperationContext): Promise<PublicMediaArtifact>;
  chunk(input: MediaChunkInput, context: PlatformOperationContext): Promise<PublicMediaArtifact & {offset: number; nextOffset: number; eof: boolean; contentBase64: string}>;
  drain(tenant: ResolvedPlatformTenantScope): Promise<number>;
  start(options: {tenants: readonly ResolvedPlatformTenantScope[]; pollIntervalMs?: number}): void;
  stop(): Promise<void>;
}
