import { CAD_TABLES } from "./cad_table_registry.js";
import type { CadBridgeDispatch } from "./bridge_contract.js";
import { cadExecutionContext } from "./bridge_execution.js";
import { withCadNativeCompute } from "./native_work_scheduler.js";

export interface CadNativeProductionDispatchOptions {
  native: CadBridgeDispatch;
  nativeDwg?: CadBridgeDispatch;
}

export const NATIVE_CAD_TABLES = new Set<string>(CAD_TABLES);

/** Production router: every governed format/table is native or fails closed. */
export function createCadNativeProductionDispatch(
  options: CadNativeProductionDispatchOptions
): CadBridgeDispatch {
  return async (request) => {
    if (request.operation === "probe") return await options.native(request);
    const inherited = cadExecutionContext.getStore()?.signal;
    const signal = inherited && request.signal && inherited !== request.signal
      ? AbortSignal.any([inherited, request.signal]) : request.signal ?? inherited;
    const compute = (dispatch: CadBridgeDispatch) => withCadNativeCompute(() => dispatch(request), signal);
    // Context algorithms execute inside the same C++ production kernel.
    // No DWG conversion or independent tools executable is involved.
    if (request.operation === "context_evidence") return await compute(options.native);
    const lowerFile = request.file?.toLocaleLowerCase("en-US") ?? "";
    const dxf = lowerFile.endsWith(".dxf");
    const dwg = lowerFile.endsWith(".dwg");
    const exchangeOrMesh = /\.(?:glb|gltf|ifc|obj|ply|step|stp|stl)$/iu.test(lowerFile);
    const nativeEligible = (
      ((request.operation === "inspect" || request.operation === "preview")
        && request.table !== undefined && NATIVE_CAD_TABLES.has(request.table))
      || ((request.operation === "preview_bundle" || request.operation === "extract")
        && Array.isArray(request.tables) && request.tables.length > 0
        && request.tables.every((table) => NATIVE_CAD_TABLES.has(table)))
    );
    if (nativeEligible && (dxf || exchangeOrMesh)) return await compute(options.native);
    if (nativeEligible && dwg && options.nativeDwg) return await compute(options.nativeDwg);
    return {
      ok: false,
      operation: request.operation,
      runtimeLanguage: "C++20",
      error: {
        code: "CAD_NATIVE_ROUTE_REQUIRED",
        type: "UnsupportedOperation",
        message: "CAD production runtime supports only governed native formats and tables."
      }
    };
  };
}
