export const CAD_TAKEOFF_CONNECTOR_ID = "platform.cad-takeoff-open-source";
export const CAD_TAKEOFF_SOURCE_TYPE_ID = "cad-drawing-open-source";
export const CAD_TAKEOFF_SOURCE_ID = "source-cad-takeoff-open-source";
export const CAD_TAKEOFF_SYNC_ID = "sync-cad-takeoff-extraction";
export const CAD_TAKEOFF_SUMMARY_SYNC_ID = "sync-cad-takeoff-summary";
export const CAD_TAKEOFF_AGENT_ID = "agent-cad-takeoff-connector-service";

export interface CadTakeoffConnectorConfig {
  serviceEndpoint?: string;
  publicEndpoint?: string;
  serviceToken?: string;
  sourceRootConfigured: boolean;
  artifactRootConfigured: boolean;
  dwgreadConfigured: boolean;
  httpTimeoutMs: number;
}

export function cadTakeoffConnectorConfig(env: NodeJS.ProcessEnv = process.env): CadTakeoffConnectorConfig {
  return {
    serviceEndpoint: firstEnv(env, "CAD_CONNECTOR_SERVICE_URL", "PLATFORM_CAD_CONNECTOR_SERVICE_URL"),
    publicEndpoint: firstEnv(env, "CAD_CONNECTOR_PUBLIC_ENDPOINT", "PLATFORM_CAD_CONNECTOR_PUBLIC_ENDPOINT"),
    serviceToken: firstEnv(env, "CAD_CONNECTOR_SERVICE_TOKEN", "PLATFORM_CAD_CONNECTOR_SERVICE_TOKEN"),
    sourceRootConfigured: Boolean(firstEnv(env, "CAD_CONNECTOR_SOURCE_ROOT", "PLATFORM_CAD_CONNECTOR_SOURCE_ROOT")),
    artifactRootConfigured: Boolean(firstEnv(env, "CAD_CONNECTOR_ARTIFACT_ROOT", "PLATFORM_CAD_CONNECTOR_ARTIFACT_ROOT")),
    dwgreadConfigured: Boolean(firstEnv(env, "CAD_CONNECTOR_DWGREAD_PATH", "PLATFORM_CAD_CONNECTOR_DWGREAD_PATH")),
    httpTimeoutMs: boundedInt(firstEnv(env, "CAD_CONNECTOR_HTTP_TIMEOUT_MS"), 120_000, 1_000, 15 * 60_000)
  };
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function boundedInt(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}
