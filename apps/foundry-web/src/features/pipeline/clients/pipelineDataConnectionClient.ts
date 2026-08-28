import { apiGet, apiPost } from "../../../shared/api";
import type {
  DataConnectionSyncRunExecutionScope,
  DataConnectionSyncRunResponse,
  DataConnectionSyncRunsResponse
} from "../../../shared/types";
import type { PipelineSyncTransactionType } from "../core/pipelineTypes";
import type { ScopedPipelineUrl } from "./pipelineApiClient";

export function loadPipelineRuns(
  scopedPipelineUrl: ScopedPipelineUrl,
  limit = 12,
  branchName = "main",
  signal?: AbortSignal
): Promise<DataConnectionSyncRunsResponse> {
  return apiGet<DataConnectionSyncRunsResponse>(
    scopedPipelineUrl(
      `/api/data-connection/runs?limit=${encodeURIComponent(String(limit))}&branchName=${encodeURIComponent(branchName)}`
    ),
    { signal }
  );
}

export function runPipelineSyncs(
  scopedPipelineUrl: ScopedPipelineUrl,
  syncIds: string[],
  transactionType?: PipelineSyncTransactionType,
  dryRun = false,
  executionScope?: DataConnectionSyncRunExecutionScope,
  branchName = "main"
): Promise<DataConnectionSyncRunResponse> {
  return apiPost<DataConnectionSyncRunResponse>(scopedPipelineUrl("/api/data-connection/syncs/run"), {
    syncIds,
    dryRun,
    branchName,
    ...(transactionType ? { transactionType } : {}),
    ...(executionScope ? { executionScope: { ...executionScope, syncIds } } : {})
  });
}
