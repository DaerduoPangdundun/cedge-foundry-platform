export type PlatformMobilePushProvider = "apns" | "fcm";
export type PlatformMobilePushEnvironment = "production" | "sandbox";
export type PlatformMobilePushRegistrationStatus = "active" | "revoked";

export interface PlatformMobilePushRegistrationRequest {
  deviceId: string;
  appId: string;
  provider: PlatformMobilePushProvider;
  environment: PlatformMobilePushEnvironment;
  token: string;
  appVersion?: string;
  locale?: string;
  timeZone?: string;
  topics?: string[];
}

export interface PlatformMobilePushRegistration {
  registrationId: string;
  userId: string;
  deviceId: string;
  appId: string;
  provider: PlatformMobilePushProvider;
  environment: PlatformMobilePushEnvironment;
  status: PlatformMobilePushRegistrationStatus;
  tokenFingerprint: string;
  appVersion?: string;
  locale?: string;
  timeZone?: string;
  topics: string[];
  createdAt: string;
  updatedAt: string;
  revokedAt?: string;
}

export interface PlatformMobilePushRegistrationResponse {
  ok: true;
  kind: "platform_mobile_push_registration";
  registration: PlatformMobilePushRegistration;
}

export interface PlatformMobilePushRegistrationsResponse {
  ok: true;
  kind: "platform_mobile_push_registrations";
  registrations: PlatformMobilePushRegistration[];
}

export interface PlatformMobilePushUnregisterRequest {
  expectedUpdatedAt: string;
}

export type PlatformMobileUploadStatus = "uploading" | "completed" | "cancelled";

export interface PlatformMobileUploadInitiateRequest {
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  sha256: string;
  chunkSizeBytes?: number;
}

export interface PlatformMobileUploadChunk {
  index: number;
  sizeBytes: number;
  sha256: string;
}

export interface PlatformMobileUpload {
  uploadId: string;
  userId: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  sha256: string;
  chunkSizeBytes: number;
  chunkCount: number;
  receivedBytes: number;
  nextChunkIndex: number;
  chunks: PlatformMobileUploadChunk[];
  status: PlatformMobileUploadStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  completedAt?: string;
  cancelledAt?: string;
  blobRef?: string;
}

export interface PlatformMobileUploadResponse {
  ok: true;
  kind: "platform_mobile_upload";
  upload: PlatformMobileUpload;
}

export type PlatformMobileMutationKind =
  | "mobile.push_registration.upsert"
  | "mobile.push_registration.revoke"
  | "mobile.upload.cancel";

export interface PlatformMobileMutation {
  mutationId: string;
  idempotencyKey: string;
  kind: PlatformMobileMutationKind;
  payload: Record<string, unknown>;
}

export interface PlatformMobileMutationBatchRequest {
  batchId: string;
  mutations: PlatformMobileMutation[];
}

export type PlatformMobileMutationResultStatus = "applied" | "duplicate" | "conflict" | "rejected" | "retryable";

export interface PlatformMobileMutationResult {
  mutationId: string;
  idempotencyKey: string;
  kind: PlatformMobileMutationKind;
  status: PlatformMobileMutationResultStatus;
  code?: string;
  message?: string;
  resourceVersion?: string;
  result?: Record<string, unknown>;
}

export interface PlatformMobileMutationBatchResponse {
  ok: true;
  kind: "platform_mobile_mutation_batch";
  batchId: string;
  results: PlatformMobileMutationResult[];
  summary: Record<PlatformMobileMutationResultStatus, number>;
}

export type PlatformMobileWorkspaceProvisioningStatus =
  | "not_started"
  | "pending"
  | "installing"
  | "blocked"
  | "failed"
  | "ready";

export type PlatformMobileWorkspaceProvisioningBlockCode =
  | "provisioning_disabled"
  | "app_not_entitled"
  | "product_unavailable"
  | "product_version_unavailable"
  | "installation_preflight_blocked"
  | "installation_activation_blocked"
  | "installation_failed";

/**
 * Durable, server-owned state for an app-specific workspace entitlement.
 * Product and project selection are deliberately absent from the request
 * contract: a native client may start or resume only its configured product.
 */
export interface PlatformMobileWorkspaceProvisioning {
  provisioningId: string;
  status: PlatformMobileWorkspaceProvisioningStatus;
  appId: string;
  productId: string;
  version: string;
  userId: string;
  organizationId: string;
  spaceId: string;
  projectId?: string;
  projectName?: string;
  installationId?: string;
  installationStatus?: string;
  blockCode?: PlatformMobileWorkspaceProvisioningBlockCode;
  message?: string;
  issues?: Array<{ code: string; message: string }>;
  attempt: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformMobileWorkspaceProvisioningResponse {
  ok: true;
  kind: "platform_mobile_workspace_provisioning";
  provisioning: PlatformMobileWorkspaceProvisioning;
}
