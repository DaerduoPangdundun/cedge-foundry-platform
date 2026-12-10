import type {DrawingDocumentBounds} from "./drawing_document_index.js";
import type {DrawingDocumentRevisionAlignment, DrawingDocumentRevisionIndexReference} from "./drawing_document_revision.js";

export interface DrawingDocumentVisualComparisonOptions {
  mode: "visual";
  secondary: DrawingDocumentRevisionIndexReference;
  sheetPairing: {mode: "manual"; confirmed: boolean; note: string};
  alignment: DrawingDocumentRevisionAlignment;
  bounds?: DrawingDocumentBounds;
  excludedBounds?: DrawingDocumentBounds[];
  pixelTolerance?: number;
  registrationTolerancePixels?: number;
  minRegionPixels?: number;
  /** Fixed target density: finite >0 and <=4. Exceeding this comparison's
   * raster budget is rejected; omission preserves automatic sampling. */
  pixelsPerPagePoint?: number;
}
export interface DrawingDocumentVisualDifferenceRegion {
  id: string;
  bounds: DrawingDocumentBounds;
  pixelBounds: DrawingDocumentBounds;
  status: "added_ink" | "removed_ink" | "changed_pixels";
  removedPixels: number;
  addedPixels: number;
  quantityEligible: false;
  requiresHumanReview: true;
}
