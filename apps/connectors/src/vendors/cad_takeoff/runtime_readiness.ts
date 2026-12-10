import type { CadBridgeResponse } from "./bridge_contract.js";

interface CadRuntimeReleasePolicy {
  version: string;
  tableCount: number;
  requiredNativeCapabilities: readonly string[];
}

/** Extra native tables may be experimental; every advertised service table must work. */
export function assessCadRuntimeContract(
  response: CadBridgeResponse,
  policy: CadRuntimeReleasePolicy,
  serviceTables: readonly string[]
) {
  const nativeTables = Array.isArray(response.tables) ? response.tables : [];
  const validNativeTables = nativeTables.length > 0
    && nativeTables.every((table) => typeof table === "string" && table.length > 0)
    && new Set(nativeTables).size === nativeTables.length;
  const tableSet = new Set(nativeTables);
  const capabilities = new Set(
    typeof response.nativeGeometryVersion === "string"
      ? response.nativeGeometryVersion.split(/\s+/u).filter(Boolean) : []
  );
  const missingNativeTables = serviceTables.filter((table) => !tableSet.has(table));
  const missingNativeCapabilities = policy.requiredNativeCapabilities.filter(
    (capability) => !capabilities.has(capability)
  );
  const serviceTableContractValid = serviceTables.length === policy.tableCount
    && new Set(serviceTables).size === serviceTables.length;
  return {
    runtimeContractValid: serviceTableContractValid && validNativeTables
      && missingNativeTables.length === 0 && missingNativeCapabilities.length === 0,
    releaseVersion: policy.version,
    serviceTableContractValid,
    nativeTableInventoryValid: validNativeTables,
    serviceTableCount: serviceTables.length,
    nativeTableCount: nativeTables.length,
    nativeSchemaVersion: response.schemaVersion ?? null,
    missingNativeTables,
    missingNativeCapabilities
  };
}
