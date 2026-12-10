/**
 * Native CAD bridge facade.
 *
 * Keep this production entry point deliberately policy-only: protocol types,
 * bounded native process execution, DWG canonicalization, and fail-closed
 * routing live in separate modules. Reference parsers belong to tests and are
 * never exported from this entry point.
 */
export type {
  CadBridgeArtifact,
  CadBridgeDispatch,
  CadBridgeRequest,
  CadBridgeResponse,
  CadBridgeSchemaField
} from "./bridge_contract.js";
export {
  createCadNativeRuntimeProcessDispatch,
  type CadNativeRuntimeProcessOptions
} from "./bridge_process.js";
export {
  createCadNativeDwgDispatch,
  type CadNativeDwgDispatchOptions
} from "./bridge_dwg.js";
export {
  createCadNativeProductionDispatch,
  NATIVE_CAD_TABLES,
  type CadNativeProductionDispatchOptions
} from "./bridge_routing.js";
