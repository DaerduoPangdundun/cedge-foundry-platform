import type {DrawingDocumentRegionWorkerRequest, DrawingDocumentVisualWorkerRequest} from './binary_worker.js';

/** Display operations have no authority to create formal comparison statistics. */
export type DrawingDocumentComparisonDisplayWorkerRequest = Omit<DrawingDocumentVisualWorkerRequest, 'operation' | 'bounds' | 'pixelsPerPagePoint'> & {
  operation: 'comparison_region_display'; bounds: [number, number, number, number]; pixelsPerPagePoint: number;
};
export type DrawingDocumentComparisonBatchDisplayWorkerRequest = Omit<DrawingDocumentComparisonDisplayWorkerRequest, 'operation' | 'bounds' | 'pixelsPerPagePoint'> & {
  operation: 'comparison_region_batch_display'; tiles: Array<{bounds: [number, number, number, number]; pixelsPerPagePoint: number}>;
};
export type DrawingDocumentPageDisplayWorkerRequest = Omit<DrawingDocumentRegionWorkerRequest, 'operation' | 'maxEdge' | 'maxDpi' | 'pixelsPerPagePoint'> & {
  operation: 'page_region_display'; maxEdge: 1280; maxDpi: 4608; pixelsPerPagePoint: number;
};
export type DrawingDocumentDisplayWorkerRequest = DrawingDocumentComparisonDisplayWorkerRequest | DrawingDocumentComparisonBatchDisplayWorkerRequest | DrawingDocumentPageDisplayWorkerRequest;
