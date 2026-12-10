import {cadNativeMemoryConstrained} from "./native_work_scheduler.js";

const objectScratchKey = "CEDGE_CAD_DWG_OBJECT_SCRATCH";
const producerFields = new Set([
  "CEDGE_CAD_DWG_SOURCE_INDEX", "CEDGE_CAD_DWG_SURFACE_SAB",
  "CEDGE_CAD_DWG_ACDS_EVIDENCE", "CEDGE_CAD_DWG_EXTRUDED_METADATA", objectScratchKey,
]);

/** Proof paths are owned by one checked producer invocation, never inherited.
 * Clear aliases too: environment names are case insensitive on Windows.
 */
export function cadDwgProducerEnvironment(): NodeJS.ProcessEnv {
  const env = {...process.env};
  for (const key of Object.keys(env)) {
    if (producerFields.has(key.toUpperCase())) delete env[key];
  }
  if (process.platform === "linux" && cadNativeMemoryConstrained && env.CAD_CONNECTOR_ARTIFACT_ROOT) {
    env[objectScratchKey] = env.CAD_CONNECTOR_ARTIFACT_ROOT;
  }
  return env;
}
