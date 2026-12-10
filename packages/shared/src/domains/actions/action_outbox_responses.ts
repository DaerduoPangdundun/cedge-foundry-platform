import type {WriteExecutionOutboxRecord,WriteProposalRecord,WriteExecutorRevertResult} from '../../actions.js';
export interface WriteExecutionOutboxDrainRequest {
  limit?: number;
  force?: boolean;
}

export interface WriteExecutionOutboxDrainSummary {
  requested: number;
  processed: number;
  rescheduled: number;
  executed: number;
  failed: number;
  skipped: number;
  realWriteEnabled: boolean;
  executorAttached: boolean;
}

export interface WriteExecutionOutboxDrainResponse {
  ok: boolean;
  kind: "write_execution_outbox_drain";
  drainedAt: string;
  summary: WriteExecutionOutboxDrainSummary;
  outbox: WriteExecutionOutboxRecord[];
}

export interface WriteExecutionOutboxRetryRequest {
  reason: string;
  externalReviewConfirmed?: boolean;
}

export interface WriteExecutionOutboxRetryResponse {
  ok: boolean;
  kind: "write_execution_outbox_retry";
  retriedAt: string;
  outbox: WriteExecutionOutboxRecord;
}

export interface WriteExecutionRevertRequest {
  attestation?: "revert_as_current_principal";
  reason?: string;
}

export interface WriteExecutionRevertResponse {
  ok: true;
  kind: "write_execution_revert";
  revertedAt: string;
  proposal: WriteProposalRecord;
  outbox: WriteExecutionOutboxRecord;
  result: WriteExecutorRevertResult;
}
