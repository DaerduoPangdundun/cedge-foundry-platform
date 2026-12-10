import {createHash} from 'node:crypto';
import {runDrawingDocumentBinaryWorkerFromSource} from './binary_worker.js';
import type {DrawingDocumentDisplayWorkerRequest} from './display_types.js';
import {resolveDrawingDocumentRuntime, type DrawingDocumentEngineConfiguration} from './native_runtime.js';
import {DRAWING_DOCUMENT_MAX_BYTES} from './memory.js';

/** Metadata-only, one-shot adapter for hosts that already own the native slot.
 * Source authorization and final result validation remain with that host. */
export function prepareDrawingDocumentDisplayExecution(loadContent: () => Promise<Buffer>, expectedBytes: number,
  request: DrawingDocumentDisplayWorkerRequest, configuration: DrawingDocumentEngineConfiguration = {}, signal?: AbortSignal) {
  const captured = structuredClone(request), runtime = resolveDrawingDocumentRuntime(configuration), load = loadContent;
  if (!['page_region_display', 'comparison_region_display', 'comparison_region_batch_display'].includes(captured.operation)
    || !Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > DRAWING_DOCUMENT_MAX_BYTES)
    throw new Error('Invalid integrated PDF display request.');
  if (captured.operation === 'comparison_region_batch_display' && runtime.memoryLimitMiB > 192)
    throw new Error('Comparison display batches retain their fixed 192 MiB ceiling.');
  let consumed = false;
  return async () => {
    if (consumed) throw new Error('The prepared PDF display execution cannot be reused.');
    consumed = true; signal?.throwIfAborted();
    const response = await runDrawingDocumentBinaryWorkerFromSource(async () => {
      const bytes = await load(); signal?.throwIfAborted();
      if (!Buffer.isBuffer(bytes) || bytes.byteLength !== expectedBytes) throw new Error('The PDF display source byte count changed.');
      const sources = captured.operation === 'page_region_display'
        ? [{sizeBytes: expectedBytes, sourceSha256: captured.sourceSha256}] : captured.sources;
      if (sources.length !== (captured.operation === 'page_region_display' ? 1 : 2)) throw new Error('Invalid PDF display source count.');
      let offset = 0;
      for (const source of sources) {
        if (!Number.isSafeInteger(source.sizeBytes) || source.sizeBytes < 1 || offset + source.sizeBytes > expectedBytes
          || !/^[a-f0-9]{64}$/u.test(source.sourceSha256)
          || createHash('sha256').update(bytes.subarray(offset, offset + source.sizeBytes)).digest('hex') !== source.sourceSha256)
          throw new Error('The PDF changed during its authorized display read.');
        offset += source.sizeBytes;
      }
      if (offset !== expectedBytes) throw new Error('The PDF display sources do not cover the input.');
      return bytes;
    }, expectedBytes, captured, runtime, signal);
    if (response.metadata.displayOnly !== true || response.metadata.quantityEligible !== false
      || captured.operation !== 'page_region_display' && response.metadata.parentStatisticsUnchanged !== true)
      throw new Error('The PDF display renderer returned non-display evidence.');
    return response;
  };
}
