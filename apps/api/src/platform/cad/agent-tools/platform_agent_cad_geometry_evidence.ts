import {recordValue} from "../../agents/runtime/platform_agent_runtime_values.js";

// Retain native facts when full vertex arrays do not fit the model context.
// No endpoint comparison or area calculation belongs in this projection.
export function cadGeometryEvidenceForModel(row: Record<string, unknown>): Record<string, unknown> {
  let geometry: Record<string, unknown>;
  try {
    geometry = recordValue(typeof row.geometryJson === "string" ? JSON.parse(row.geometryJson) : row.geometryJson);
  } catch { return {}; }
  if (geometry.type !== "LWPOLYLINE") return {};
  const evidence = recordValue(geometry.closureEvidence);
  return {
    geometryEvidence: {
      type: geometry.type,
      ...(typeof geometry.closed === "boolean" ? {sourceClosedFlag: geometry.closed} : {}),
      ...(evidence.methodVersion === "lwpolyline-source-closure-v1" ? {closureEvidence: evidence} : {}),
      interpretation: "The DXF closed flag requests an implicit closing edge. A false flag does not prove separated endpoints. Use native sourceEndpointsExactlyCoincident when present; otherwise endpoint closure is unknown in this preview. Endpoint coincidence does not certify a simple boundary, area or installation quantity."
    }
  };
}
