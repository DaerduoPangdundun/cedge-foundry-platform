import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

export interface DataConnectionMirrorGenerationIdentity extends PlatformTenantScope {
  namespace: string;
  mirrorId: string;
  generationId: string;
}

export interface DataConnectionMirrorGenerationBeginInput extends DataConnectionMirrorGenerationIdentity {
  runId: string;
  targetDatasetId: string;
  targetObjectTypeId?: string;
  expectedRowCount: number;
  artifactSha256?: string;
  artifactSizeBytes?: number;
  createdAt: string;
  expiresAt: string;
}

export interface DataConnectionMirrorGenerationBeginResult {
  generationId: string;
  baseGenerationId?: string;
  status: Exclude<DataConnectionMirrorGenerationSummary["status"], "aborted">;
  publishEventCount: number;
}

export interface DataConnectionMirrorGenerationStageRowsInput extends DataConnectionMirrorGenerationIdentity {
  events: DataConnectionMirroredDatasetRowEventRecord[];
}

export interface DataConnectionMirrorGenerationStageRowsResult {
  acceptedRows: number;
  insertedRows: number;
  updatedRows: number;
  unchangedRows: number;
  /** Newly staged upserts, including current observations of unchanged rows whose prior event is unavailable. */
  publishEvents: DataConnectionMirroredDatasetRowEventRecord[];
}

export interface DataConnectionMirrorGenerationDeleteCursor {
  rowId: string;
}

export interface DataConnectionMirrorGenerationStageDeletesInput extends DataConnectionMirrorGenerationIdentity {
  limit?: number;
  cursor?: DataConnectionMirrorGenerationDeleteCursor;
  deletedAt: string;
  /** Supplied by the publishing snapshot, even when it contains no upserts. */
  publicationSchema?: Pick<DataConnectionMirroredDatasetRowEventRecord, "schemaVersion" | "schemaDigest" | "provenance">;
}

export interface DataConnectionMirrorGenerationStageDeletesResult {
  deletedRows: number;
  publishEvents: DataConnectionMirroredDatasetRowEventRecord[];
  nextCursor?: DataConnectionMirrorGenerationDeleteCursor;
}

export interface DataConnectionMirrorGenerationSealInput extends DataConnectionMirrorGenerationIdentity {
  activeViewContentDigest: string;
  sealedAt: string;
}

export interface DataConnectionMirrorGenerationSummary {
  generationId: string;
  baseGenerationId?: string;
  expectedRowCount: number;
  stagedRowCount: number;
  publishEventCount: number;
  status: "staging" | "sealed" | "published" | "retired" | "aborted";
  artifactSha256?: string;
  artifactSizeBytes?: number;
  activeViewContentDigest?: string;
  rowEventRecordIdsDigest?: string;
}

export interface DataConnectionMirrorGenerationActivateOperation
  extends DataConnectionMirrorGenerationIdentity {
  kind: "data-connection.mirror-generation.activate";
  expectedBaseGenerationId?: string;
  activatedAt: string;
}

export interface DataConnectionMirrorGenerationAbortInput extends DataConnectionMirrorGenerationIdentity {
  abortedAt: string;
}

export interface DataConnectionMirrorGenerationChanges {
  insertedRows: number;
  updatedRows: number;
  unchangedRows: number;
  deletedRows: number;
}

export interface DataConnectionMirrorGenerationPersistence {
  begin(input: DataConnectionMirrorGenerationBeginInput): Promise<DataConnectionMirrorGenerationBeginResult>;
  read(input: DataConnectionMirrorGenerationIdentity): Promise<DataConnectionMirrorGenerationSummary | null>;
  summarizeChanges(input: DataConnectionMirrorGenerationIdentity & { deletedAt: string }): Promise<DataConnectionMirrorGenerationChanges>;
  stageRows(input: DataConnectionMirrorGenerationStageRowsInput): Promise<DataConnectionMirrorGenerationStageRowsResult>;
  verifySealedRows(input: DataConnectionMirrorGenerationStageRowsInput): Promise<void>;
  stageDeletes(input: DataConnectionMirrorGenerationStageDeletesInput): Promise<DataConnectionMirrorGenerationStageDeletesResult>;
  seal(input: DataConnectionMirrorGenerationSealInput): Promise<DataConnectionMirrorGenerationSummary>;
  abort(input: DataConnectionMirrorGenerationAbortInput): Promise<void>;
}
