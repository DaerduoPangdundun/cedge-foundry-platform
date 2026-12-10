import type {NativeWorkflowCredentialAdmission,NativeWorkflowCredentialAuthority} from "../operations/platform_operation_native_workflow_credential.js";
import type {NativeApplicationCredentialAdmission,NativeApplicationCredentialAuthority} from "../operations/platform_operation_native_application_credential.js";
import type {DrawingDocumentEngine,DrawingDocumentEngineConfiguration,PdfRegionOptions} from "@foundry-platform/drawing-document-engine";
import type {PlatformOperationIdentity,PlatformOperationJobRef} from "#shared/platform-operations";
import type {PlatformPersistenceService} from "../../core/persistence/platform_persistence_service.js";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {PlatformStorageOptions} from "../../core/persistence/platform_storage.js";
import type {PlatformExecutionKernelPersistence,PlatformExecutionRecord} from "../executions/platform_execution_kernel.js";
import type {NativeOperationCredentialAdmission,NativeOperationCredentialAuthority} from "../operations/platform_operation_native_credential.js";
import type {PlatformOperationContext,PlatformOperationRegistry} from "../operations/platform_operation_registry.js";
import type {PlatformAuthService} from "../identity/platform_auth.js";
import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {ResolvedPlatformTenantScope} from "../tenancy/platform_tenant_scope.js";

export const DRAWING_WORKFLOW_EXECUTE_OPERATION="platform.drawing-documents.workflow.execute.v1";
export const DRAWING_APPLICATION_EXECUTE_OPERATION="platform.drawing-documents.application.execute.v1";
export const DRAWING_EXECUTE_OPERATION="platform.drawing-documents.jobs.execute.v1";
export const DRAWING_JOB_KIND="platform.drawing-documents.v1",DRAWING_JOB_PROVIDER="platform.drawing-documents.v1";
export const DRAWING_JOB_OPERATIONS={page:"platform.drawing-documents.page.submit.v1",region:"platform.drawing-documents.region.submit.v1",index:"platform.drawing-documents.index.submit.v1"};
export const DRAWING_CHUNK_BYTES=192*1024,DRAWING_SOURCE_BYTES=32*1024*1024;
export interface DrawingReadPins {expectedCatalogSha256:string;engineRevision:string;branchName:string;transactionId:string}
export interface DrawingFileSelection {fileId:string;sourceSha256:string}
export interface DrawingJobRequest extends DrawingReadPins,DrawingFileSelection {action:"page"|"region"|"index";pageNumber:number;rotation?:0|90|180|270;idempotencyKey:string;region?:Omit<PdfRegionOptions,"pageNumber"|"rotation">}
export interface DrawingJobInput extends DrawingReadPins {jobId:string}
export interface DrawingJobCancel extends DrawingJobInput {expectedRevision:number}
export interface DrawingIndexQuery extends DrawingJobInput {expectedIndexSha256:string;startOrdinal?:number;limit?:number;kinds?:Array<"vector"|"text"|"image"|"clip"|"context">;text?:string}
export interface DrawingArtifact {blobRef:string;sha256:string;sizeBytes:number;mediaType:string}
export interface DrawingSourceSeal extends DrawingReadPins,DrawingFileSelection {organizationId:string;spaceId:string;projectId:string;resourceId:string;resourceType:"upload-files";sizeBytes:number}
export interface DrawingJobBody {version:1|2|3|4;attempt?:1;submissionOperation?:Omit<PlatformOperationIdentity,"generation">;actor:string;source:DrawingSourceSeal;request:Omit<DrawingJobRequest,"idempotencyKey">;requestSha256:string;
  operation:Omit<PlatformOperationIdentity,"generation">;surface:"http"|"mcp"|"application"|"workflow";admission:NativeOperationCredentialAdmission;
  delegatedAdmission?:NativeApplicationCredentialAdmission;delegationPartition?:string;nativeCreatedAt?:string;
  workflowAdmission?:NativeWorkflowCredentialAdmission;workflowPartition?:string;workflowRequestSha256?:string;workflowIdempotencyKey?:string;
  lease?:{id:string;expiresAt:number};nativeClosed?:boolean;artifact?:DrawingArtifact;metadata?:DrawingPublicMetadata;error?:"authority_unavailable"|"unknown_outcome"}
export type DrawingJobRecord=PlatformExecutionRecord<DrawingJobBody>;
export interface DrawingPublicMetadata {pageCount?:number;pageNumber?:number;width?:number;height?:number;rotation?:number;pixelWidth?:number;pixelHeight?:number;
  coordinateFrame?:{coordinateSystem:"page-points-y-up";pageNumber:number;width:number;height:number;rotation:0|90|180|270;cropBox:[number,number,number,number]};
  index?:{recordCount:number;textCount:number;pathCount:number;complete:boolean;geometryComplete:boolean;textComplete:boolean;clippingComplete:boolean};quantityEligible:false}
export interface DrawingPublicJob {job:PlatformOperationJobRef;revision:number;action:"page"|"region"|"index";source:DrawingSourceSeal;metadata?:DrawingPublicMetadata;artifact?:{artifactId:string;sha256:string;sizeBytes:number;mediaType:string};engineStopConfirmed:boolean}
export interface DrawingPublicArtifact {artifactId:string;sha256:string;sizeBytes:number;mediaType:string;source:DrawingSourceSeal;metadata:DrawingPublicMetadata}
export interface DrawingDocumentServiceOptions {appRoot:string;namespace:string;storage?:PlatformStorageOptions;persistence:PlatformPersistenceService;kernel:PlatformExecutionKernelPersistence;
  blobStore?:PlatformBlobStore;auth():PlatformAuthService|undefined;projects():PlatformProjectService|undefined;operations?():Pick<PlatformOperationRegistry,"assertContract"|"assertTaskContract"|"assertResultOriginContract">|undefined;
  credentials?:NativeOperationCredentialAuthority;delegatedCredentials?:NativeApplicationCredentialAuthority;workflowCredentials?:NativeWorkflowCredentialAuthority;engine?:DrawingDocumentEngine;engineConfiguration?:DrawingDocumentEngineConfiguration;supportedTenants?:readonly ResolvedPlatformTenantScope[];
  dispatchMode?:"background"|"manual";maxJobsPerTick?:number;leaseMs?:number;now?():number}
export interface DrawingTaskRequestPin {source:DrawingSourceSeal;requestSha256:string;action:"page"|"region"|"index"}
export interface DrawingTaskBuild extends DrawingPublicJob {failure?:{code:NonNullable<DrawingJobBody["error"]>}}
export interface DrawingTaskBinding {build:DrawingTaskBuild;authorityExpiresAt:string;request:DrawingTaskRequestPin}
export interface DrawingTaskRecoveredAdmission {admission:{phase:"admitted";job:PlatformOperationJobRef;build:DrawingPublicJob};authorityContext:PlatformOperationContext;authorityExpiresAt:string}
export interface DrawingTaskResultWindow {job:PlatformOperationJobRef;artifact:DrawingPublicArtifact;offset:number;returnedBytes:number;totalBytes:number;contentBase64:string;eof:boolean;nextOffset:number|null}
export interface DrawingTaskIndexProjection {job:PlatformOperationJobRef;projection:Readonly<Record<string,unknown>>}
/** Internal, call-owned native reader. Never serialized or persisted as authority. */
export interface DrawingWorkflowTaskRead {
 binding:DrawingTaskBinding;
 resultWindow(window:{offset?:number;limit?:number}):Promise<DrawingTaskResultWindow>;
 indexProjection(window:Pick<DrawingIndexQuery,"startOrdinal"|"limit"|"kinds"|"text">):Promise<DrawingTaskIndexProjection>;
 revalidate():Promise<void>;
 close():void;
}
export interface PlatformDrawingDocumentService {
  applicationDelegationAvailable():boolean;
  workflowDelegationAvailable():boolean;
  openWorkflowTaskRead?(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:DrawingTaskRequestPin):Promise<DrawingWorkflowTaskRead>;
  taskBinding(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:DrawingJobRequest|DrawingTaskRequestPin):Promise<DrawingTaskBinding>;
  recoverTaskAdmission(context:PlatformOperationContext,input:DrawingJobRequest):Promise<DrawingTaskRecoveredAdmission|null>;
  taskResultWindow(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:DrawingTaskRequestPin,window?:{offset?:number;limit?:number}):Promise<DrawingTaskResultWindow>;
  taskIndexProjection(context:PlatformOperationContext,reference:PlatformOperationJobRef,request:DrawingTaskRequestPin,window?:Pick<DrawingIndexQuery,"startOrdinal"|"limit"|"kinds"|"text">):Promise<DrawingTaskIndexProjection>;
  authorize(context:PlatformOperationContext,write?:boolean):Promise<void>;
  read(context:PlatformOperationContext,request:Partial<DrawingReadPins>&{action:"files"|"inspect";fileId?:string;sourceSha256?:string}):Promise<unknown>;
  resolvePins(context:PlatformOperationContext,branchName?:string):Promise<DrawingReadPins>;
  submit(context:PlatformOperationContext,request:DrawingJobRequest):Promise<DrawingPublicJob>;
  getJob(context:PlatformOperationContext,input:DrawingJobInput):Promise<DrawingPublicJob>;
  cancel(context:PlatformOperationContext,input:DrawingJobCancel):Promise<DrawingPublicJob>;
  result(context:PlatformOperationContext,input:DrawingJobInput&{offset?:number;limit?:number}):Promise<DrawingPublicArtifact&{offset:number;nextOffset:number;eof:boolean;contentBase64:string}>;
  artifact(context:PlatformOperationContext,input:DrawingJobInput):Promise<DrawingPublicArtifact>;
  indexQuery(context:PlatformOperationContext,input:DrawingIndexQuery):Promise<unknown>;
  drain(tenant:ResolvedPlatformTenantScope):Promise<number>;start(options:{tenants:readonly ResolvedPlatformTenantScope[];pollIntervalMs?:number}):void;stop():Promise<void>;
}
