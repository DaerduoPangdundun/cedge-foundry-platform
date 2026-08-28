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
}

export interface DataConnectionMirrorGenerationStageRowsInput extends DataConnectionMirrorGenerationIdentity {
  events: DataConnectionMirroredDatasetRowEventRecord[];
}

export interface DataConnectionMirrorGenerationStageRowsResult {
  acceptedRows: number;
  insertedRows: number;
  updatedRows: number;
  unchangedRows: number;
  publishEvents: DataConnectionMirroredDatasetRowEventRecord[];
}

export interface DataConnectionMirrorGenerationDeleteCursor {
  rowId: string;
}

export interface DataConnectionMirrorGenerationStageDeletesInput extends DataConnectionMirrorGenerationIdentity {
  limit?: number;
  cursor?: DataConnectionMirrorGenerationDeleteCursor;
  deletedAt: string;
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

export interface DataConnectionMirrorGenerationPersistence {
  begin(input: DataConnectionMirrorGenerationBeginInput): Promise<DataConnectionMirrorGenerationBeginResult>;
  stageRows(input: DataConnectionMirrorGenerationStageRowsInput): Promise<DataConnectionMirrorGenerationStageRowsResult>;
  stageDeletes(input: DataConnectionMirrorGenerationStageDeletesInput): Promise<DataConnectionMirrorGenerationStageDeletesResult>;
  seal(input: DataConnectionMirrorGenerationSealInput): Promise<DataConnectionMirrorGenerationSummary>;
  abort(input: DataConnectionMirrorGenerationAbortInput): Promise<void>;
}
