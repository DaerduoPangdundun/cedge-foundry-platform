export const CAD_DXF_REPAIR_MAX_BYTES = 8 * 1024 * 1024;
export const CAD_DWG_REPAIR_MAX_BYTES = 16 * 1024 * 1024;

export function cadDrawingRepairByteLimit(kind: "dwg" | "dxf") {
  return kind === "dwg" ? CAD_DWG_REPAIR_MAX_BYTES : CAD_DXF_REPAIR_MAX_BYTES;
}
