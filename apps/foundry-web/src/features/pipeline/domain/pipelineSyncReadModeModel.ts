import type { PipelinePreviewRequest } from "#shared/pipeline";
import type {
  PipelineSyncReadMode,
  PipelineSyncTransactionType
} from "../core/pipelineTypes";
import { defaultPipelineSyncReadMode } from "../core/pipelineTypes";

export function setPipelineSyncReadMode(
  readModes: Record<string, PipelineSyncReadMode>,
  syncId: string,
  mode: PipelineSyncReadMode
): Record<string, PipelineSyncReadMode> {
  if (!syncId) return readModes;
  const current = readModes[syncId] ?? defaultPipelineSyncReadMode;
  if (current === mode) return readModes;
  const { [syncId]: _removed, ...rest } = readModes;
  return mode === defaultPipelineSyncReadMode ? rest : { ...rest, [syncId]: mode };
}

export function pipelineSyncTransactionType(readMode?: PipelineSyncReadMode): PipelineSyncTransactionType {
  return readMode === "incremental" ? "append" : "snapshot";
}

export function pipelinePreviewRequestWithSyncReadMode(
  request: PipelinePreviewRequest,
  readMode: PipelineSyncReadMode | undefined
): PipelinePreviewRequest {
  return readMode ? { ...request, syncReadMode: readMode } : request;
}
