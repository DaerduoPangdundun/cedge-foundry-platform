import type { ParsedObjectRef } from "./service_sources.js";

export const cadWallSnapshotPreview=Symbol("CAD wall snapshot preview");
export const CAD_WALL_UNIT_FIELDS=["drawingId","sha256","unitsCode","nativeInsUnits","unitSource",
  "inferredScaleToMeters","declaredScaleToMeters","unitConflictDetected","unitConflictReason"] as const;

// A narrow, explicit projection may use the existing single-table native path.
// Unknown fields, scene requests and the default drawing view keep the bundle.
const DRAWING_METADATA_FIELDS = new Set([
  "drawingId", "fileName", "relativePath", "format", "acadVersion", "encoding",
  "unitsCode", "nativeInsUnits", "unitSource", "inferredScaleToMeters", "declaredScaleToMeters",
  "unitConflictDetected", "unitConflictReason", "modelSpaceSpan", "medianTextHeight",
  "dimensionTextScaleRatio", "scaleInferenceSampleCount", "scaleInferenceMethodVersion",
  "scaleInferenceEvidenceJson", "fileBytes", "sha256", "nativeScanStatus",
  "nativeEntityRecordCount", "nativeUniqueLayerCount", "nativeProxyEntityCount",
  "entityCount", "layoutCount", "layerCount", "blockCount", "proxyEntityCount",
  "extMinJson", "extMaxJson"
]);

export function canReadDrawingMetadataDirectly(
  drawing: Pick<ParsedObjectRef, "table" | "relativePath">,
  request: { fieldNames?: readonly string[]; filters?: Readonly<Record<string, string | string[]>> }
): boolean {
  return drawing.table === "drawings" && /\.(?:dxf|dwg)$/iu.test(drawing.relativePath)
    && Array.isArray(request.fieldNames) && request.fieldNames.length > 0
    && request.fieldNames.every(field => DRAWING_METADATA_FIELDS.has(field))
    && Object.keys(request.filters ?? {}).every(field => DRAWING_METADATA_FIELDS.has(field));
}
