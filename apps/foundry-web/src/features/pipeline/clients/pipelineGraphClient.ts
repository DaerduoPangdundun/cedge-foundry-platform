import type {
  PipelineGraphRequest,
  PipelineGraphResponse,
  PipelinePreviewRequest,
  PipelinePreviewResponse
} from "#shared/pipeline";
import { apiPost } from "../../../shared/api";
import type { ScopedPipelineUrl } from "./pipelineApiClient";

export function loadPipelineGraph(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelineGraphRequest,
  signal?: AbortSignal
): Promise<PipelineGraphResponse> {
  return apiPost<PipelineGraphResponse>(scopedPipelineUrl("/api/pipeline/graph"), request, { signal });
}

export function loadPipelinePreview(
  scopedPipelineUrl: ScopedPipelineUrl,
  request: PipelinePreviewRequest,
  signal?: AbortSignal
): Promise<PipelinePreviewResponse> {
  return apiPost<PipelinePreviewResponse>(scopedPipelineUrl("/api/pipeline/preview"), request, { signal });
}

export async function loadPipelineJoinPreview(
  scopedPipelineUrl: ScopedPipelineUrl,
  graphRequest: PipelineGraphRequest,
  previewNodeId: string,
  signal?: AbortSignal
): Promise<PipelinePreviewResponse | null> {
  const graphResponse = await loadPipelineGraph(scopedPipelineUrl, graphRequest, signal);
  const request = graphResponse.nodes.find((node) => node.id === previewNodeId)?.previewRequest;
  return request ? loadPipelinePreview(scopedPipelineUrl, request, signal) : null;
}
