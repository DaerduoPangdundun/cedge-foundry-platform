export type GovernedExternalTaskRunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type GovernedExternalTaskWorkerStatus = "online" | "offline";
export type GovernedExternalTaskWorkerDesiredState = "active" | "draining" | "disabled";
export type GovernedExternalTaskAlertKind =
  | "worker_offline"
  | "worker_disabled"
  | "worker_heartbeat_stale"
  | "run_failed"
  | "queue_age_exceeded";
export type GovernedExternalTaskAlertSeverity = "warning" | "critical";
export type GovernedExternalTaskAlertAction = "opened" | "resolved";

export interface GovernedExternalTaskAlertThresholds {
  workerHeartbeatStaleAfterMs: number;
  queueAgeWarningMs: number;
}

export interface GovernedExternalTaskAlertRecord {
  alertId: string;
  kind: GovernedExternalTaskAlertKind;
  severity: GovernedExternalTaskAlertSeverity;
  subjectId: string;
  active: boolean;
  message: string;
  firstOpenedAt: string;
  lastChangedAt: string;
  resolvedAt?: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface GovernedExternalTaskAlertEvent {
  eventId: string;
  alertId: string;
  kind: GovernedExternalTaskAlertKind;
  severity: GovernedExternalTaskAlertSeverity;
  subjectId: string;
  action: GovernedExternalTaskAlertAction;
  message: string;
  timestamp: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface GovernedExternalTaskAlertResponse {
  ok: true;
  kind: "governed_external_task_alerts";
  generatedAt: string;
  thresholds: GovernedExternalTaskAlertThresholds;
  activeAlerts: GovernedExternalTaskAlertRecord[];
  summary: Record<GovernedExternalTaskAlertSeverity, number>;
  events: GovernedExternalTaskAlertEvent[];
}

export interface PlatformPostgresBackupPolicy {
  directory: string;
  retainCount: number;
  maxAgeDays: number;
  requireVerificationBeforeDelete: boolean;
  requireEncryptedBackups: boolean;
  minimumVerifiedCopies: number;
  targetRpoHours: number;
  targetRtoMinutes: number;
}

export interface PlatformPostgresBackupVerification {
  verifiedAt: string;
  sha256: string;
  applicationTables: number;
  reconciliationChecks: number;
  allMatched: boolean;
  networkMode: string;
  publishedPorts: number;
  storage: string;
  encrypted?: boolean;
  durationSeconds?: number;
  sourceDatabaseBytes?: number;
  restoredDatabaseBytes?: number;
  continuityStatus?: "baseline_required" | "verified" | "regressed";
  continuityMatched?: boolean;
  continuityChecks?: number;
  evidencePath: string;
}

export interface PlatformPostgresBackupRecord {
  filename: string;
  relativePath: string;
  bytes: number;
  createdAt: string;
  encrypted: boolean;
  verified: boolean;
  sha256?: string;
  retentionEligible: boolean;
  verification?: PlatformPostgresBackupVerification;
}

export interface PlatformPostgresBackupInventoryResponse {
  ok: true;
  kind: "platform_postgres_backup_inventory";
  generatedAt: string;
  policy: PlatformPostgresBackupPolicy;
  summary: {
    total: number;
    verified: number;
    unverified: number;
    encrypted: number;
    plaintext: number;
    retentionEligible: number;
    totalBytes: number;
    latestBackupAt: string | null;
    backupAgeHours: number | null;
    backupFutureSkewHours: number | null;
    rpoCompliant: boolean;
    latestRestoreVerifiedAt: string | null;
    latestRestoreDurationSeconds: number | null;
    restoreEvidenceFutureSkewHours: number | null;
    clockSkewCompliant: boolean;
    rtoCompliant: boolean | null;
    minimumVerifiedCopiesMet: boolean;
    encryptionCompliant: boolean;
    latestContinuityStatus: "baseline_required" | "verified" | "regressed" | null;
    continuityCompliant: boolean;
    protectionReady: boolean;
  };
  backups: PlatformPostgresBackupRecord[];
}

export interface GovernedExternalTaskWorkerRecord {
  kind: "governed_external_task_worker";
  workerId: string;
  principalId: string;
  status: GovernedExternalTaskWorkerStatus;
  desiredState: GovernedExternalTaskWorkerDesiredState;
  supportedTaskIds: string[];
  routingBindings?: GovernedExternalTaskWorkerRoutingBinding[];
  startedAt: string;
  lastHeartbeatAt: string;
  offlineAfterMs: number;
  version?: string;
  hostname?: string;
  processId?: number;
  activeRunId?: string;
  capacity: number;
  activeRunCount: number;
  availableCapacity: number;
  lifecycleChangedAt?: string;
  lifecycleChangedBy?: string;
  lifecycleReason?: string;
}

export interface GovernedExternalTaskRouting {
  projectId: string;
  resourceType: string;
  resourceId: string;
  providerBindingId?: string;
}

export interface GovernedExternalTaskWorkerRoutingBinding extends GovernedExternalTaskRouting {
  taskId: string;
}

export interface GovernedExternalTaskSchedulingPolicyRecord {
  taskId: string;
  maxConcurrentRuns: number;
  eligibleWorkers: number;
  activeRuns: number;
  queuedRuns: number;
  effectiveCapacity: number;
  availableCapacity: number;
}

export interface GovernedExternalTaskFleetCapacity {
  registeredWorkers: number;
  onlineWorkers: number;
  activeWorkers: number;
  totalSlots: number;
  usedSlots: number;
  availableSlots: number;
}

export interface GovernedExternalTaskRunRecord {
  kind: "governed_external_task_run";
  runId: string;
  taskId: string;
  idempotencyKey: string;
  approvalId: string;
  approvalSource?: "control_panel" | "write_proposal";
  status: GovernedExternalTaskRunStatus;
  requestedBy: string;
  approvedBy: string;
  parameters: Record<string, unknown>;
  routing?: GovernedExternalTaskRouting;
  requestDigest?: string;
  attempt: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  workerId?: string;
  leaseToken?: string;
  leaseUntil?: string;
  lastHeartbeatAt?: string;
  exitCode?: number;
  summary?: string;
  artifactRefs?: string[];
  result?: Record<string, unknown>;
  error?: string;
  cancellationRequestedAt?: string;
  cancellationRequestedBy?: string;
  cancellationReason?: string;
  cancellationCompletedAt?: string;
  retryOfRunId?: string;
  retryRequestedAt?: string;
  retryRequestedBy?: string;
  retryReason?: string;
}

export interface GovernedExternalTaskEnqueueRequest {
  taskId: string;
  idempotencyKey: string;
  approvalId: string;
  parameters?: Record<string, unknown>;
  routing?: GovernedExternalTaskRouting;
  maxAttempts?: number;
}

export interface GovernedExternalTaskClaimRequest {
  workerId: string;
  supportedTaskIds: string[];
  leaseMs?: number;
}

export interface GovernedExternalTaskHeartbeatRequest {
  workerId: string;
  leaseToken: string;
  leaseMs?: number;
}

export interface GovernedExternalTaskWorkerHeartbeatRequest {
  workerId: string;
  supportedTaskIds: string[];
  startedAt: string;
  offlineAfterMs?: number;
  version?: string;
  hostname?: string;
  processId?: number;
}

export interface GovernedExternalTaskWorkerLifecycleRequest {
  desiredState: GovernedExternalTaskWorkerDesiredState;
  reason: string;
  routingBindings?: GovernedExternalTaskWorkerRoutingBinding[];
}

export interface GovernedExternalTaskCompleteRequest {
  workerId: string;
  leaseToken: string;
  status: "succeeded" | "failed" | "cancelled";
  retryable?: boolean;
  exitCode?: number;
  summary?: string;
  artifactRefs?: string[];
  result?: Record<string, unknown>;
  error?: string;
}

export interface GovernedExternalTaskCancelRequest {
  reason: string;
}

export interface GovernedExternalTaskRetryRequest {
  reason: string;
}

export interface GovernedExternalTaskListResponse {
  ok: true;
  kind: "governed_external_task_runs";
  generatedAt: string;
  runs: GovernedExternalTaskRunRecord[];
  summary: Record<GovernedExternalTaskRunStatus, number>;
  workers: GovernedExternalTaskWorkerRecord[];
  workerSummary: Record<GovernedExternalTaskWorkerStatus, number>;
  workerLifecycleSummary: Record<GovernedExternalTaskWorkerDesiredState, number>;
  fleetCapacity: GovernedExternalTaskFleetCapacity;
  schedulingPolicies: GovernedExternalTaskSchedulingPolicyRecord[];
}

export interface GovernedExternalTaskEnqueueResponse {
  ok: true;
  kind: "governed_external_task_enqueue";
  generatedAt: string;
  created: boolean;
  run: GovernedExternalTaskRunRecord;
}

export interface GovernedExternalTaskClaimResponse {
  ok: true;
  kind: "governed_external_task_claim";
  generatedAt: string;
  claimed: boolean;
  run: GovernedExternalTaskRunRecord | null;
}

export interface GovernedExternalTaskRunResponse {
  ok: true;
  kind: "governed_external_task_run";
  generatedAt: string;
  run: GovernedExternalTaskRunRecord;
}


export interface GovernedExternalTaskWorkerHeartbeatResponse {
  ok: true;
  kind: "governed_external_task_worker_heartbeat";
  generatedAt: string;
  worker: GovernedExternalTaskWorkerRecord;
}

export interface GovernedExternalTaskWorkerLifecycleResponse {
  ok: true;
  kind: "governed_external_task_worker_lifecycle";
  generatedAt: string;
  worker: GovernedExternalTaskWorkerRecord;
}

export interface GovernedExternalTaskWorkerLifecycleAuditRecord {
  eventId: string;
  workerId: string;
  previousState?: GovernedExternalTaskWorkerDesiredState;
  nextState: GovernedExternalTaskWorkerDesiredState;
  changedBy: string;
  reason: string;
  changedAt: string;
}

export interface GovernedExternalTaskWorkerLifecycleAuditResponse {
  ok: true;
  kind: "governed_external_task_worker_lifecycle_audit";
  generatedAt: string;
  events: GovernedExternalTaskWorkerLifecycleAuditRecord[];
}

export interface GovernedExternalTaskWorkerResponse {
  ok: true;
  kind: "governed_external_task_worker";
  generatedAt: string;
  worker: GovernedExternalTaskWorkerRecord;
}
