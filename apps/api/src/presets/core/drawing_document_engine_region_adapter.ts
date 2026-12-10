import {prepareDrawingDocumentRegionExecution,
  DrawingDocumentCapacityError as SharedDrawingDocumentCapacityError} from "@foundry-platform/drawing-document-engine";
import {DrawingDocumentCapacityError, type DrawingDocumentRegionWorkerRequest,
  type DrawingDocumentWorkerResponse} from "./platform_core_runtime_drawing_document_worker.js";

/** Capture the server runtime and source/request before the host queues. This
 * metadata-only factory acquires no admission and reads no source bytes. The
 * one-shot result must execute inside Foundry's existing heavy-worker lease. */
export function prepareDrawingDocumentSharedRegionWorkerFromSource(loadContent: () => Promise<Buffer>, expectedBytes: number,
  request: DrawingDocumentRegionWorkerRequest, signal?: AbortSignal): () => Promise<DrawingDocumentWorkerResponse> {
  const configured = Number(process.env.FOUNDRY_DRAWING_DOCUMENT_MAX_MEMORY_MIB ?? 192);
  const memoryLimitMiB = Number.isInteger(configured) && configured >= 128 && configured <= 512 ? configured : 192;
  const pythonExecutable = process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim() || (process.platform === "win32" ? "python" : "python3");
  const {operation: _operation, sourceSha256, ...options} = request;
  const execute = prepareDrawingDocumentRegionExecution({sourceSha256, sizeBytes: expectedBytes, loadContent},
    options, {pythonExecutable, memoryLimitMiB}, signal);
  return async () => {
    try {return await execute();}
    catch (error) {
      // Preserve the current API capability tuple; never classify arbitrary
      // messages as capacity or expose native paths through a replacement DTO.
      if (error instanceof SharedDrawingDocumentCapacityError) throw new DrawingDocumentCapacityError(error.message);
      throw error;
    }
  };
}

/** Compatibility port for already-admitted callers. Preparing before the host
 * queue is required when the caller itself owns metadata-only waiters. */
export async function runDrawingDocumentSharedRegionWorkerFromSource(loadContent: () => Promise<Buffer>, expectedBytes: number,
  request: DrawingDocumentRegionWorkerRequest, signal?: AbortSignal): Promise<DrawingDocumentWorkerResponse> {
  return prepareDrawingDocumentSharedRegionWorkerFromSource(loadContent, expectedBytes, request, signal)();
}
