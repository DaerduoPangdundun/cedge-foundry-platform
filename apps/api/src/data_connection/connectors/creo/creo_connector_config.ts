export const CREO_CONNECTOR_ID = "platform.creo";
export const CREO_SOURCE_TYPE_ID = "ptc-creo";
export const CREO_SOURCE_ID = "source-ptc-creo-local-session";
export const CREO_AGENT_ID = "agent-creo-connector-service";
export const CREO_MODEL_SYNC_ID = "sync-creo-model-structure";
export const CREO_PARAMETER_SYNC_ID = "sync-creo-parameters";
export const CREO_BOM_SYNC_ID = "sync-creo-bom";
export const CREO_RESULTS_SYNC_ID = "sync-creo-derived-results";
export const CREO_ICON_URL = "/assets/data-connection/creo.svg";

export interface CreoConnectorConfig {
  serviceEndpoint?: string;
  publicEndpoint?: string;
  nativeBridgePath?: string;
}

export function creoConnectorConfig(env: NodeJS.ProcessEnv = process.env): CreoConnectorConfig {
  return {
    serviceEndpoint: firstEnv(env, "CREO_CONNECTOR_SERVICE_URL", "PLATFORM_CREO_CONNECTOR_SERVICE_URL"),
    publicEndpoint: firstEnv(env, "CREO_CONNECTOR_PUBLIC_ENDPOINT", "PLATFORM_CREO_CONNECTOR_PUBLIC_ENDPOINT"),
    nativeBridgePath: firstEnv(env, "CREO_NATIVE_BRIDGE_PATH", "PLATFORM_CREO_NATIVE_BRIDGE_PATH")
  };
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}
